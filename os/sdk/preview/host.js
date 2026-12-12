// The browser preview's side of window.doodle. It answers the calls runtime/bridge.js makes the way doodle-run does
// on DoodleOS: the same checks, the same questions and the same words when something isn't allowed.
const $ = s => document.querySelector(s);
const raw = JSON.parse($('#config').textContent);
let conf = raw;
const win = $('#win'), frame = $('#frame');
const CLIP_FREE = 500, MAX_READ = 64 << 20;
const grants = new Map();          // what you answered, until you reload this page
const handles = new Map();         // files you gave the app: id → { name, file, fs }
const launched = [];
const pressed = [];            // shortcuts pressed while the app was closed or still starting
let ready = false;
let app = null, nextId = 1, shown = '';

class Refused extends Error {}
const declared = p => Object.hasOwn(conf.permissions, p);
const need = p => { if (!declared(p)) throw new Refused(`This app hasn't asked for "${p}". Add it to "permissions" in doodle.json.`); };
const emit = (type, data) => app && app.__doodleEvent && app.__doodleEvent(type, data);

async function server(method, args) {
  const r = await fetch('/_doodle/call', { method: 'POST', headers: { 'X-Doodle-Preview': conf.token }, body: JSON.stringify({ method, args }) });
  if (!r.ok) throw new Refused('The preview stopped. Start doodle-sdk run again.');
  const d = await r.json();
  if ('error' in d) throw new Refused(d.error);
  return d.ok;
}

// ---- permissions
let asking = Promise.resolve();
function ask(p) {
  if (grants.has(p)) return Promise.resolve(grants.get(p));
  if (p === 'files' || p === 'network') return Promise.resolve(true);
  return asking = asking.then(() => grants.has(p) ? grants.get(p) : new Promise(done => {
    const d = $('#ask'), info = conf.permissions[p];
    d.querySelector('h2').textContent = `Let “${conf.name}” ${info.text[0].toLowerCase()}${info.text.slice(1)}?`;
    d.querySelector('p').textContent = info.purpose;
    d.returnValue = 'no';
    for (const b of d.querySelectorAll('button')) b.onclick = () => d.close(b.value);
    d.onclose = () => { const ok = d.returnValue === 'yes'; grants.set(p, ok); done(ok); };
    d.showModal();
  }));
}
function state(p) {
  if (!['network', 'ai', 'files', 'camera', 'microphone', 'notifications', 'clipboard'].includes(p)) throw new Refused(`There's no permission called '${p}'.`);
  if (!declared(p)) return 'undeclared';
  if (p === 'files' || p === 'network') return 'granted';
  return grants.has(p) ? (grants.get(p) ? 'granted' : 'denied') : 'prompt';
}

// ---- files: real ones where the browser can (Chrome, Edge), else a picker and a download
const b64 = async blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(blob); });
const bytes = a => a.encoding === 'base64' ? Uint8Array.from(atob(a.data), c => c.charCodeAt(0)) : new TextEncoder().encode(String(a.data ?? ''));
const accept = types => (Array.isArray(types) ? types : []).map(t => ({ description: String(t.name || 'Files'), accept: { 'application/octet-stream': (t.extensions || []).map(e => '.' + e) } })).filter(t => t.accept['application/octet-stream'].length);
const cancelled = e => e && e.name === 'AbortError';
async function info(id, as) {
  const h = handles.get(id), f = h.fs ? await h.fs.getFile() : h.file;
  const out = { handle: id, name: h.name, size: f.size, modified: f.lastModified || Date.now(), type: f.type || 'application/octet-stream', writable: declared('files') };
  if (as === 'text' || as === 'bytes') {
    if (f.size > MAX_READ) throw new Refused(`${h.name} is larger than ${MAX_READ >> 20} MB, too big to read at once.`);
    if (as === 'text') Object.assign(out, { encoding: 'text', data: await f.text() });
    else Object.assign(out, { encoding: 'base64', data: await b64(f) });
  }
  return out;
}
const give = h => { const id = 'preview-' + nextId++; handles.set(id, h); return id; };
async function pick(multiple, types) {
  if (window.showOpenFilePicker) {
    try {
      const got = await window.showOpenFilePicker({ multiple, ...(accept(types).length ? { types: accept(types) } : {}) });
      return got.map(fs => give({ name: fs.name, fs }));
    } catch (e) { if (cancelled(e)) return []; throw e; }
  }
  return new Promise(done => {
    const i = Object.assign(document.createElement('input'), { type: 'file', multiple, accept: accept(types).flatMap(t => Object.values(t.accept).flat()).join(',') });
    i.onchange = () => done([...i.files].map(file => give({ name: file.name, file })));
    i.oncancel = () => done([]);
    i.click();
  });
}
function download(name, data) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([data])), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function put(h, data) {
  if (h.fs) { const w = await h.fs.createWritable(); await w.write(data); await w.close(); return; }
  h.file = new File([data], h.name);
  download(h.name, data);
  toast(`Saved ${h.name}`, 'It’s in your downloads: this browser can’t change files in place.');
}
const held = a => { if (!handles.has(a.handle)) throw new Refused("The app doesn't have that file (handles last until the app closes; ask the person again with files.open)."); return handles.get(a.handle); };

// ---- the AI: yours if you started with --ai, else a sample answer that streams like the real one
async function chat(a) {
  need('ai');
  if (!Array.isArray(a.messages) || !a.messages.length) throw new Refused("ai.chat takes a list of messages: [{ role: 'user', content: 'Hello' }].");
  for (const m of a.messages) {
    if (!m || !['system', 'user', 'assistant'].includes(m.role)) throw new Refused('Each message needs a role (system, user or assistant) and content.');
    if (typeof m.content !== 'string' && !Array.isArray(m.content)) throw new Refused("A message's content is text, or a list of parts.");
  }
  if (!await ask('ai')) throw new Refused("This app isn't allowed to use the AI. The person can change that in Settings › Privacy.");
  const token = text => emit('ai.token', { stream: a.stream, text });
  if (!conf.ai) {
    const said = a.json ? '{"sample": true, "note": "The preview has no AI. DoodleOS answers with the one on the computer."}'
      : 'This is a sample answer from the preview.\n\nOn DoodleOS, the AI on the person’s computer answers here. To try a real one now, start the preview with --ai and the address of a local AI.';
    for (const w of said.match(/\S+\s*/g)) { await new Promise(r => setTimeout(r, 35)); token(w); }
    return said;
  }
  const r = await fetch('/_doodle/call', { method: 'POST', headers: { 'X-Doodle-Preview': conf.token }, body: JSON.stringify({ method: 'ai.chat', args: a }) });
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let rest = ''; ;) {
    const { value, done } = await reader.read();
    const lines = (rest + (value || '')).split('\n');
    rest = lines.pop();
    for (const l of lines.filter(Boolean)) {
      const d = JSON.parse(l);
      if ('t' in d) token(d.t); else if ('error' in d) throw new Refused(d.error); else return d.ok;
    }
    if (done) throw new Refused('The AI stopped answering.');
  }
}
async function embed(a) {
  need('ai');
  if (!Array.isArray(a.input) || a.input.length > 256 || !a.input.every(x => typeof x === 'string')) throw new Refused('ai.embed takes text, or a list of up to 256 texts.');
  if (!await ask('ai')) throw new Refused("This app isn't allowed to use the AI. The person can change that in Settings › Privacy.");
  if (conf.ai) return server('ai.embed', a);
  return a.input.map(text => {                 // words hashed into a vector: close texts come out close
    const v = new Array(256).fill(0);
    for (const w of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) { let h = 7; for (const c of w) h = (h * 31 + c.codePointAt(0)) >>> 0; v[h % 256] += 1; }
    const n = Math.hypot(...v) || 1;
    return v.map(x => x / n);
  });
}

// ---- the window
function toast(title, body = '') {
  const t = document.createElement('div'); t.className = 'toast';
  t.append(Object.assign(document.createElement('b'), { textContent: title }), Object.assign(document.createElement('span'), { textContent: body }));
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 6000);
}
const setTitle = t => { $('#title').textContent = String(t || '').slice(0, 120) || conf.name; };
const away = gone => { win.hidden = gone; $('#dock').hidden = !gone; };
const look = () => ({ dark: $('#dark').getAttribute('aria-pressed') === 'true', textSize: $('#large').getAttribute('aria-pressed') === 'true' ? 'large' : 'normal',
  highContrast: matchMedia('(prefers-contrast: more)').matches, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });

const methods = {
  'perm.query': a => state(String(a.name)),
  'perm.request': a => { if (state(String(a.name)) === 'undeclared') need(String(a.name)); return ask(String(a.name)); },
  'look.get': look,
  'window.title': a => setTitle(a.title),
  'window.close': () => { close(); },
  'window.minimize': () => away(true),
  'window.maximize': () => { win.classList.toggle('max'); },
  'window.fullscreen': a => { win.classList.toggle('full', a.on !== false); if (a.on !== false) toast('Full screen', 'Press Esc here to leave it.'); },
  'files.open': async a => { need('files'); const ids = await pick(!!a.multiple, a.types); return Promise.all(ids.map(i => info(i, a.as))); },
  'files.save': async a => {
    need('files');
    const name = String(a.name || 'Untitled').split(/[/\\]/).pop().slice(0, 200) || 'Untitled', data = bytes(a);
    if (window.showSaveFilePicker) {
      try {
        const fs = await window.showSaveFilePicker({ suggestedName: name }), h = { name: fs.name, fs };
        await put(h, data);
        return info(give(h));
      } catch (e) { if (cancelled(e)) return null; throw e; }
    }
    const h = { name };
    await put(h, data);
    return info(give(h));
  },
  'files.read': a => { held(a); return info(a.handle, a.as === 'bytes' || a.as === 'none' ? a.as : 'text'); },
  'files.write': async a => { const h = held(a); if (!declared('files')) throw new Refused('The app can only read this file. (It needs the "files" permission to save.)'); await put(h, bytes(a)); return info(a.handle); },
  'files.launched': () => launched,
  'shortcut.ready': () => { ready = true; return pressed.splice(0); },
  async notify(a) {
    need('notifications');
    if (!await ask('notifications')) throw new Refused("Notifications aren't allowed for this app. The person can allow them in Settings › Privacy.");
    toast(String(a.title || '').slice(0, 120) || conf.name, String(a.body || '').slice(0, 600));
    return true;
  },
  'clipboard.write': async a => {
    const text = String(a.text ?? '');
    if (text.length > CLIP_FREE) {
      if (!declared('clipboard')) throw new Refused(`Apps can copy up to ${CLIP_FREE} characters. To copy more, add "clipboard" to permissions in doodle.json.`);
      if (!await ask('clipboard')) throw new Refused("Copying that much isn't allowed for this app. The person can allow it in Settings › Privacy.");
    }
    app.focus();
    await app.navigator.clipboard.writeText(text);
    return true;
  },
  'clipboard.read': async () => {
    need('clipboard');
    if (!await ask('clipboard')) throw new Refused("Reading the clipboard isn't allowed for this app. The person can allow it in Settings › Privacy.");
    app.focus();
    return app.navigator.clipboard.readText();
  },
  print: () => { app.focus(); app.print(); return true; },    // a browser doesn't say whether the person cancelled
  'ai.status': () => ({ permission: state('ai') }),
  'ai.chat': chat,
  'ai.embed': embed,
};
for (const m of ['storage.get', 'storage.set', 'storage.remove', 'storage.keys', 'storage.clear', 'open.url']) methods[m] = a => server(m, a);

window.__doodleHost = {
  declared, ask,
  attach(w) {
    app = w;
    w.addEventListener('focus', () => emit('focus', {}));
    w.addEventListener('blur', () => emit('blur', {}));
  },
  async call(s) {
    const { method, args } = JSON.parse(s);
    if (!Object.hasOwn(methods, method)) throw new Error(`doodle has no ${method}().`);
    try {
      const out = await methods[method](args || {});
      return out === undefined ? '' : JSON.stringify(out);
    } catch (e) {
      if (!(e instanceof Refused)) console.error(`doodle.${method}:`, e);
      throw new Error(e.message || 'Something went wrong in the preview.');
    }
  },
};

// ---- opening, closing, reloading when a file is saved
function open() {
  $('#problems').hidden = !conf.errors.length;
  $('#problems ul').replaceChildren(...conf.errors.map(t => Object.assign(document.createElement('li'), { textContent: t })));
  handles.clear(); launched.length = 0;
  setTitle(conf.name);
  if (conf.errors.length) frame.src = 'about:blank';
  else frame.contentWindow.location.replace('/' + conf.entry.split('/').map(encodeURIComponent).join('/'));
  away(false);
  $('#openfile').hidden = !conf.fileTypes.length;
  win.classList.toggle('minimal', conf.window.titlebar === 'minimal');
  win.classList.toggle('fixed', conf.window.resizable === false);
}
function close() { frame.src = 'about:blank'; win.classList.remove('full'); away(true); }
function size() {
  const w = conf.window;
  win.style.width = (w.width || 960) + 'px';
  win.style.height = (w.height || 680) + 40 + 'px';
}
$('#min').onclick = () => away(true);
$('#max').onclick = () => win.classList.toggle('max');
$('#close').onclick = close;
$('#dock').onclick = () => (frame.src.endsWith('about:blank') || frame.contentWindow.location.href === 'about:blank') ? open() : away(false);
addEventListener('keydown', e => { if (e.key === 'Escape') win.classList.remove('full'); });
$('#grip').onpointerdown = e => {
  e.target.setPointerCapture(e.pointerId);
  document.body.classList.add('dragging');
  const r = win.getBoundingClientRect(), w = conf.window, x = e.clientX, y = e.clientY;
  e.target.onpointermove = m => {             // the window is centred, so it grows on both sides
    win.style.width = Math.max(w.min_width || 240, r.width + 2 * (m.clientX - x)) + 'px';
    win.style.height = Math.max((w.min_height || 160) + 40, r.height + 2 * (m.clientY - y)) + 'px';
  };
  e.target.onpointerup = () => { e.target.onpointermove = null; document.body.classList.remove('dragging'); };
};
function toggle(b, on) {
  b.setAttribute('aria-pressed', on);
  const l = look();
  document.documentElement.dataset.theme = l.dark ? 'dark' : 'light';
  document.documentElement.toggleAttribute('data-large', l.textSize === 'large');
  emit('look', l);
}
for (const id of ['#dark', '#large']) $(id).onclick = e => toggle(e.target, e.target.getAttribute('aria-pressed') !== 'true');
toggle($('#dark'), matchMedia('(prefers-color-scheme: dark)').matches);
$('#forget').onclick = async () => { await server('storage.clear', {}); localStorage.clear(); grants.clear(); open(); toast('Started fresh', 'Saved data and permission answers are gone.'); };
$('#openfile').onclick = async () => {
  const ids = await pick(true, conf.fileTypes), files = await Promise.all(ids.map(i => info(i)));
  if (files.length) { launched.push(...files); emit('open', files); }
};
function keys() {                             // the browser doesn't get Super from every system, so they're buttons too
  $('#keys').replaceChildren(...(conf.shortcuts || []).map(s => {
    const b = Object.assign(document.createElement('button'), { className: 'btn', textContent: s.title, title: 'What the shortcut does' });
    b.append(Object.assign(document.createElement('kbd'), { textContent: s.keys }));
    b.onclick = () => {
      if (win.hidden) open();
      if (ready && app) emit('shortcut', s); else pressed.push(s);
    };
    return b;
  }));
}
keys();
frame.onload = () => {
  shown = '';
  let w; try { w = frame.contentWindow.location.href; } catch { w = ''; }
  if (w && w !== 'about:blank') { app = frame.contentWindow; emit('look', look()); }
};
setInterval(() => {                           // the window's title is the page's, when it changes
  let t = ''; try { t = frame.contentDocument.title; } catch { /* closed */ }
  if (t && t !== shown) { shown = t; setTitle(t); }
}, 400);
let lost = false;
setInterval(async () => {
  try {
    const n = await (await fetch('/_doodle/preview/state')).json();
    if (lost || n.token !== conf.token) return location.reload();
    const changed = n.stamp !== conf.stamp, resized = JSON.stringify(n.window) !== JSON.stringify(conf.window);
    conf = n;
    if (changed) { keys(); if (resized) size(); if (!win.hidden) open(); }
  } catch { if (!lost) toast('The preview stopped', 'Start it again in your terminal: doodle-sdk run'); lost = true; }
}, 800);
size();
open();
