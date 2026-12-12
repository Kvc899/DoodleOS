// Voice control, the writing helper, and the cards that ask before the AI changes something.
import { $, $$, api, on, ic, esc, fmtBytes } from '../ui/kit.js';

// ---------------------------------------------------------------- the confirm card
const waiting = new Set();                       // cards nobody has answered yet: closing the panel means no
export function refuseAll() { for (const f of [...waiting]) f(false); }
export function confirmCard(c, into) {
  const el = document.createElement('div');
  el.className = 'askc' + (c.danger ? ' danger' : ''); el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', c.title);
  el.innerHTML = `<b>${esc(c.title)}</b>${c.lines.map(l => `<small>${esc(l)}</small>`).join('')}<div class="row"><button class="btn primary" data-a="1">${esc(c.yes || 'Do it')}</button><button class="btn" data-a="0">Cancel</button></div>`;
  let over = false;
  const answer = ok => {
    if (over) return; over = true; waiting.delete(answer);
    api('ai/confirm', { id: c.id, ok }).catch(() => {});
    el.remove();
  };
  waiting.add(answer);
  el.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && e.isTrusted) answer(b.dataset.a === '1'); });
  into.append(el);
  // Enter says yes, but not the Enter that was on its way when the card appeared.
  setTimeout(() => { if (!over) $(c.danger ? '[data-a="0"]' : '[data-a="1"]', el)?.focus(); }, 450);
  el.scrollIntoView({ block: 'nearest' });
  return { answer };
}
export function stepLine(s, into) {
  const p = document.createElement('div'); p.className = 'stepl' + (s.ok ? '' : ' no'); p.innerHTML = `${ic(s.ok ? 'check' : 'x')} <span>${esc(s.text)}</span>`;
  into.append(p); p.scrollIntoView({ block: 'nearest' });
}

export function install(ui) {
  const { open, close, toast, stream, CMDS, onClose } = ui;
  const say = e => toast(e.message || String(e));

  // ---------------------------------------------------------------- voice
  const V = { on: false, seq: 0, history: [], last: '' };
  function drawTalk(state, line = '') {
    $('#talk').innerHTML = `<div class="mic ${state}">${ic(state === 'thinking' ? 'ai' : 'mic')}<i></i></div>
      <h2>${esc({ listening: 'Listening…', thinking: 'One moment…', idle: V.last ? `“${V.last}”` : 'Say what you want', get: 'Voice control needs a small download' }[state])}</h2>
      <p class="muted">${line}</p><div id="talkans"></div>
      <div class="row talkb">${state === 'listening' ? '<button class="btn" data-t="stop">Done</button>' : state === 'idle' ? `<button class="btn primary" data-t="again">${ic('mic')} Speak</button>${V.last ? '<button class="btn" data-t="type">Type it into the app</button>' : ''}` : ''}</div>`;
  }
  async function listen() {
    const my = ++V.seq; V.on = true;
    drawTalk('listening', 'Try “open Files”, “remind me in ten minutes”, or ask anything');
    let r;
    try { r = await api('voice/listen', {}); } catch (e) { if (my === V.seq && ui.mode() === 'talk') { V.last = ''; drawTalk('idle', esc(e.message)); } return; } finally { V.on = false; }
    if (my !== V.seq || ui.mode() !== 'talk' || r.cancelled) return;
    if (r.need_model) {
      drawTalk('get', `It’s ${fmtBytes(r.size)}, once. After that it works without the internet, and nothing you say leaves this computer.`);
      $('.talkb', $('#talk')).innerHTML = '<button class="btn primary" data-t="get">Download</button><button class="btn" data-t="close">Not now</button>';
      return;
    }
    if (!r.text) { V.last = ''; return drawTalk('idle', r.silent ? 'I didn’t hear anything. Is the microphone on?' : 'I couldn’t make out any words.'); }
    V.last = r.text;
    doIt(r.text);
  }
  async function doIt(text) {
    drawTalk('thinking'); $('h2', $('#talk')).textContent = `“${text}”`;
    const clean = text.replace(/[.!?]+$/, '');
    const now = await api('act', { act: { type: 'instant', q: clean } }).catch(() => ({}));
    const show = () => { const keep = [...$('#talkans').childNodes]; drawTalk('idle'); $('#talkans').append(...keep); };
    if (now && now.text) { show(); $('#talkans').textContent = now.error || now.text; if (now.action === 'open_app') setTimeout(close, 500); return; }
    if (!ui.aiOn()) { show(); $('#talkans').textContent = 'For that I need the AI. You can turn it on in Settings › AI.'; return; }
    const out = document.createElement('div'); $('#talkans').append(out);
    const prior = V.history.slice(-6); V.history.push({ role: 'user', content: text });
    stream({ prompt: text, history: prior }, out, t => { V.history.push({ role: 'assistant', content: t || '' }); if (ui.mode() === 'talk') show(); }, { onCard: spokenYes });
  }
  // A card came up after a spoken question: "yes" or "no" may be said too.
  async function spokenYes(card) {
    const h = document.createElement('small'); h.className = 'muted'; h.textContent = 'Say yes or no, or click'; $('#talkans').append(h);
    const r = await api('voice/yes-no', {}).catch(() => ({}));
    h.remove();
    if (r.ok === true || r.ok === false) card.answer(r.ok);
  }
  on('voice', d => {
    if (ui.mode() !== 'talk') return;
    const m = $('#talk .mic'); if (!m) return;
    if (d.state === 'thinking' && V.on) { m.className = 'mic thinking'; $('#talk h2').textContent = 'One moment…'; }
    m.style.setProperty('--lv', d.level || 0);
  });
  on('model', d => {
    if (ui.mode() !== 'talk' || d.id !== 'voice' || !d.job) return;
    if (d.job.state === 'done') return listen();
    const p = $('#talk p'); if (p) p.textContent = d.job.error || (d.job.state === 'verifying' ? 'Checking the download…' : `${Math.round(100 * d.job.done / d.job.total)}%`);
  });
  $('#talk').addEventListener('click', e => {
    const t = e.target.closest('[data-t]')?.dataset.t; if (!t) return;
    if (t === 'stop') api('voice/stop', {}).catch(() => {});
    if (t === 'again') listen();
    if (t === 'close') close();
    if (t === 'get') { api('voice/get', {}).catch(say); $('.talkb', $('#talk')).innerHTML = ''; $('#talk p').textContent = 'Starting…'; }
    if (t === 'type') { const x = V.last; close(); api('writer/paste', { text: x }).catch(say); }
  });
  onClose.talk = () => { V.seq++; refuseAll(); if (V.on) api('voice/stop', { cancel: true }).catch(() => {}); };
  CMDS.voice = () => { if (ui.mode() === 'talk') return V.on ? api('voice/stop', {}).catch(() => {}) : listen(); V.history = []; V.last = ''; open('talk'); listen(); };

  // ---------------------------------------------------------------- writing helper
  const K = { text: '', out: '', can: true, lang: 'English', app: '', name: '' };
  const LANGS = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Dutch', 'Polish', 'Turkish', 'Ukrainian', 'Russian', 'Arabic', 'Hindi', 'Chinese', 'Japanese', 'Korean', 'Vietnamese', 'Indonesian', 'Swedish', 'Czech', 'Greek', 'Romanian', 'Hungarian', 'Danish', 'Finnish', 'Norwegian'];
  const JOBS = [['fix', 'check', 'Fix'], ['shorten', 'minus', 'Shorten'], ['friendly', 'heart', 'Friendlier'], ['formal', 'user', 'More formal'], ['summarize', 'file', 'Summarize'], ['explain', 'info', 'Explain']];
  function writer(arg) {
    if (ui.mode() === 'writer') return close();
    const w = $('#writer'); K.out = '';
    const head = `<div class="row wh">${ic('pen')}<b>Writing helper</b><span class="muted small">${esc(arg.name || '')}</span><button class="mini" data-w="close" aria-label="Close" style="margin-left:auto">${ic('x')}</button></div>`;
    if (arg.none) w.innerHTML = head + '<p>Select some text in an app first, then press Super + W.</p>';
    else if (arg.refused) w.innerHTML = head + `<p>The writing helper isn’t allowed to read text in ${esc(arg.name)}.</p><div class="row"><button class="btn" data-w="allow" data-app="${esc(arg.app)}">Allow it</button></div>`;
    else if (arg.ask) w.innerHTML = head + `<h2 style="margin:6px 0">Let it read what you select in ${esc(arg.name)}?</h2><p class="muted">Only the text you selected, and only when you press Super + W. It stays on this computer. You can change this in Settings › AI.</p>
        <div class="row" style="margin-top:14px"><button class="btn primary" data-w="allow" data-app="${esc(arg.app)}">Allow</button><button class="btn" data-w="deny" data-app="${esc(arg.app)}">Don’t allow</button></div>`;
    else return ready(arg);
    open('writer'); setTimeout(() => $('#writer .btn.primary')?.focus(), 60);
  }
  function ready(d) {
    Object.assign(K, { text: d.text || '', can: d.can_paste !== false, lang: d.language || 'English', app: d.app, name: d.name, out: '' });
    const w = $('#writer');
    w.innerHTML = `<div class="row wh">${ic('pen')}<b>Writing helper</b><span class="muted small">${esc(K.name || '')}</span><button class="mini" data-w="close" aria-label="Close" style="margin-left:auto">${ic('x')}</button></div>
      <textarea class="field" id="wtext" rows="3" aria-label="Your text" placeholder="No text was selected. Type or paste it here.">${esc(K.text)}</textarea>
      <div class="wjobs">${JOBS.map(([id, i, t]) => `<button class="btn" data-job="${id}">${ic(i)} ${t}</button>`).join('')}
        <span class="wtr"><button class="btn" data-job="translate">${ic('globe')} Translate to</button><select class="field" id="wlang" aria-label="Language">${[...new Set([K.lang, ...LANGS])].map(l => `<option ${l === K.lang ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></span></div>
      <form id="whow"><input class="field" id="whowt" placeholder="Or say how to change it, like “make it rhyme”" aria-label="How to change it" autocomplete="off"></form>
      <div id="wout" aria-live="polite"></div><div class="row" id="wacts"></div>`;
    open('writer'); setTimeout(() => $(K.text ? '[data-job=fix]' : '#wtext', w)?.focus(), 60);
  }
  function runJob(task) {
    const text = $('#wtext').value.trim(); if (!text) return $('#wtext').focus();
    const out = $('#wout'); out.className = 'on'; $('#wacts').innerHTML = '';
    stream({ writer: true, task, prompt: text, lang: $('#wlang').value, how: $('#whowt').value }, out, t => {
      K.out = t.trim(); if (!K.out || ui.mode() !== 'writer') return;
      $('#wacts').innerHTML = `${K.can && !['summarize', 'explain'].includes(task) ? '<button class="btn primary" data-w="replace">Replace my text</button>' : ''}<button class="btn" data-w="copy">${ic('clip')} Copy</button><button class="btn" data-w="more">Change it again</button>`;
      $('#wacts .btn').focus();
    });
  }
  $('#writer').addEventListener('submit', e => { e.preventDefault(); if ($('#whowt').value.trim()) runJob('custom'); });
  $('#writer').addEventListener('change', e => { if (e.target.id === 'wlang') api('writer/settings', { language: e.target.value }).catch(() => {}); });
  $('#writer').addEventListener('click', e => {
    const j = e.target.closest('[data-job]'); if (j) return runJob(j.dataset.job);
    const b = e.target.closest('[data-w]'); if (!b) return;
    const w = b.dataset.w;
    if (w === 'close') close();
    if (w === 'deny') { api('writer/allow', { app: b.dataset.app, allow: false }).catch(say); close(); }
    if (w === 'allow') api('writer/allow', { app: b.dataset.app, allow: true }).then(d => d.app ? ready(d) : close()).catch(say);
    if (w === 'replace') { const t = K.out; close(); api('writer/paste', { text: t }).catch(say); }
    if (w === 'copy') navigator.clipboard.writeText(K.out).then(() => toast('Copied'), () => toast('Couldn’t copy'));
    if (w === 'more') { $('#wtext').value = K.out; $('#wout').className = ''; $('#wout').textContent = ''; $('#wacts').innerHTML = ''; $('#whowt').focus(); }
  });
  CMDS.writer = writer;
}
