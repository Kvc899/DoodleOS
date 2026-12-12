// The DoodleOS app API (window.doodle). doodle-run puts this into every app page before the page's own code
// runs. Each call goes to the app's host process, which checks the app's permissions before doing anything.
// The host fills in __APP__ (the app's id, name and version) when it loads this file.
(() => {
  'use strict';
  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.doodle;
  if (!handler || window.doodle) return;
  const APP = Object.freeze(__APP__);
  const post = handler.postMessage.bind(handler);

  async function call(method, args) {
    let raw;
    try {
      raw = await post(JSON.stringify({ method, args: args || {} }));
    } catch (e) {
      const err = new Error(String(e && e.message || e).replace(/^Error:\s*/, ''));
      err.name = 'DoodleError';
      throw err;
    }
    return raw === undefined || raw === null || raw === '' ? undefined : JSON.parse(raw);
  }

  // ---- events from the host (look changes, files opened with the app, AI tokens)
  const listeners = new Map();
  const streams = new Map();
  let asked = false;
  function emit(type, data) {
    for (const fn of listeners.get(type) || []) {
      try { fn(data); } catch (e) { console.error(e); }
    }
  }
  Object.defineProperty(window, '__doodleEvent', {
    value(type, data) {
      if (type === 'ai.token') { const s = streams.get(data.stream); if (s) s(data.text); return; }
      emit(type, data);
    },
    enumerable: false, configurable: false, writable: false,
  });

  // ---- bytes ↔ base64 (files travel as text or base64)
  const toB64 = bytes => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  async function encode(data) {
    if (typeof data === 'string') return { data, encoding: 'text' };
    if (data instanceof Blob) data = await data.arrayBuffer();
    if (data instanceof ArrayBuffer) data = new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return { data: toB64(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)), encoding: 'base64' };
    return { data: JSON.stringify(data, null, 2), encoding: 'text' };
  }
  const decodeFile = f => {
    if (f && f.encoding === 'base64') { f.bytes = fromB64(f.data); delete f.data; }
    else if (f && f.encoding === 'text') { f.text = f.data; delete f.data; }
    if (f) delete f.encoding;
    return f;
  };
  const as = opts => (opts && opts.as) || 'text';

  let nextStream = 1;
  const doodle = {
    /** This app: { id, name, version, dev } */
    app: APP,
    /** Listen for 'look' (light/dark and text size changed), 'open' (files opened with the app), 'shortcut' ({ id, keys, title }: one of
     *  doodle.json's keyboard shortcuts was pressed, even if that's what started the app), 'focus', 'blur'. Returns an unsubscribe function. */
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      if (type === 'shortcut' && !asked) {       // from now on they come as events; first, the ones pressed before
        asked = true;
        call('shortcut.ready').then(l => { for (const s of l || []) emit('shortcut', s); }).catch(() => {});
      }
      return () => listeners.get(type).delete(fn);
    },

    ai: Object.freeze({
      /** { permission: 'granted'|'denied'|'prompt'|'undeclared' } */
      status: () => call('ai.status'),
      /** Chat with the on-device model. messages: [{ role, content }]. opts: { onToken(text), temperature, maxTokens, json }. Resolves to the full reply. */
      async chat(messages, opts = {}) {
        const id = nextStream++;
        if (typeof opts.onToken === 'function') streams.set(id, opts.onToken);
        try {
          return await call('ai.chat', { stream: id, messages, temperature: opts.temperature, max_tokens: opts.maxTokens, json: !!opts.json });
        } finally { streams.delete(id); }
      },
      /** One question, one answer. */
      ask: (prompt, opts = {}) => doodle.ai.chat([...(opts.system ? [{ role: 'system', content: opts.system }] : []), { role: 'user', content: String(prompt) }], opts),
      /** Embeddings for search over your own data: number[][] */
      embed: input => call('ai.embed', { input: Array.isArray(input) ? input : [String(input)] }),
    }),

    files: Object.freeze({
      /** Ask the person to pick files. opts: { multiple, types: [{ name, extensions: ['md'] }], as: 'text'|'bytes'|'none' }. Resolves to [] if they cancel. */
      async open(opts = {}) {
        const r = await call('files.open', { multiple: !!opts.multiple, types: opts.types || [], as: as(opts) });
        return r.map(decodeFile);
      },
      /** Ask the person where to save. opts: { name, types }. Resolves to a file handle (or null if they cancel). */
      async save(data, opts = {}) {
        return call('files.save', { ...(await encode(data)), name: opts.name || 'Untitled', types: opts.types || [] });
      },
      /** Read a file the person gave the app (from open, save or 'open' events). */
      async read(file, opts = {}) { return decodeFile(await call('files.read', { handle: file.handle || file, as: as(opts) })); },
      /** Write to a file the person gave the app. */
      async write(file, data) { return call('files.write', { handle: file.handle || file, ...(await encode(data)) }); },
      /** Files the app was opened with (double-click, "Open With"). Later ones arrive as 'open' events. */
      launched: () => call('files.launched'),
    }),

    /** Small saved data, private to this app (kept until the app is removed). Values are anything JSON can hold. */
    storage: Object.freeze({
      get: (key, fallback) => call('storage.get', { key: String(key) }).then(v => (v === undefined || v === null ? fallback : v)),
      set: (key, value) => call('storage.set', { key: String(key), value }),
      remove: key => call('storage.remove', { key: String(key) }),
      keys: () => call('storage.keys'),
      clear: () => call('storage.clear'),
    }),

    /** Show a notification (asks the first time). */
    notify: (title, body = '') => call('notify', { title: String(title), body: String(body) }),

    clipboard: Object.freeze({
      /** Copy text while the app is the window in front: up to 500 characters for any app, more with "clipboard". */
      writeText: text => call('clipboard.write', { text: String(text) }),
      /** Reading asks the first time, and DoodleOS tells the person each time an app reads it. */
      readText: () => call('clipboard.read'),
    }),

    window: Object.freeze({
      setTitle: title => call('window.title', { title: String(title) }),
      close: () => call('window.close'),
      minimize: () => call('window.minimize'),
      maximize: () => call('window.maximize'),
      fullscreen: (on = true) => call('window.fullscreen', { on: !!on }),
    }),

    /** Open the print window for what the app shows now. Style the paper with CSS: @media print { … }. Resolves to true when it was
     *  sent to the printer (or saved as a PDF), false if the person cancelled. Ctrl+P and Super + P do the same in every app. */
    print: () => call('print'),

    /** Open a web page or email address in the person's own browser or mail app. */
    openURL: url => call('open.url', { url: String(url) }),

    permissions: Object.freeze({
      /** 'granted' | 'denied' | 'prompt' (will ask) | 'undeclared' (not in doodle.json) */
      query: name => call('perm.query', { name }),
      /** Ask now (for 'camera', 'microphone', 'notifications', 'clipboard'). Resolves true or false. */
      request: name => call('perm.request', { name }),
    }),

    /** { dark, textSize, highContrast, reduceMotion }. DoodleOS also sets these on <html> for CSS. */
    look: () => call('look.get'),
  };
  Object.freeze(doodle);
  Object.defineProperty(window, 'doodle', { value: doodle, enumerable: true, configurable: false, writable: false });

  // Appearance on <html>, so the UI kit (and your CSS) follow Settings: data-theme, data-text, data-contrast, data-motion.
  function applyLook(l) {
    const r = document.documentElement;
    if (!r || !l) return;
    r.dataset.theme = l.dark ? 'dark' : 'light';
    r.dataset.text = l.textSize || 'normal';
    r.dataset.contrast = l.highContrast ? 'high' : 'normal';
    r.dataset.motion = l.reduceMotion ? 'reduce' : 'normal';
  }
  doodle.on('look', applyLook);
  // Paper is white, so a dark app prints in its light look.
  addEventListener('beforeprint', () => { document.documentElement.dataset.theme = 'light'; });
  addEventListener('afterprint', () => { doodle.look().then(applyLook).catch(() => {}); });
  const first = () => doodle.look().then(applyLook).catch(() => {});
  if (document.documentElement) first(); else document.addEventListener('readystatechange', first, { once: true });
})();
