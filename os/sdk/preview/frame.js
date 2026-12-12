// Runs first in every page of the app in the browser preview, and puts the preview in DoodleOS's place, so that
// DoodleOS's own bridge.js (which comes right after) finds what it expects.
(() => {
  'use strict';
  if (window.top === window) { location.replace('/_doodle/preview/'); return; }
  let host;
  try { host = window.parent.__doodleHost; } catch { /* a page inside the app's page: no doodle there, as on DoodleOS */ }
  if (!host) return;
  host.attach(window);
  Object.defineProperty(window, 'webkit', { configurable: true, value: { messageHandlers: { doodle: { postMessage: s => host.call(s) } } } });

  // What the app's window does differently from a browser tab
  window.open = () => null;                                              // no pop-up windows
  document.addEventListener('click', e => {
    const t = e.target instanceof Element ? e.target : null;
    const a = t && t.closest('a[href]');
    if (a && a.origin !== location.origin) {                             // links open in the person's browser
      e.preventDefault();
      if (/^(https?|mailto):/.test(a.protocol)) host.call(JSON.stringify({ method: 'open.url', args: { url: a.href } })).catch(x => console.error(x.message));
    } else if (a && a.target) a.removeAttribute('target');
    if (t && t.matches('input[type=file]') && !host.declared('files')) {
      e.preventDefault();
      console.error('This app hasn\'t asked for "files". Add it to "permissions" in doodle.json.');
    }
  }, true);
  const md = navigator.mediaDevices;
  if (md && md.getUserMedia) {
    const real = md.getUserMedia.bind(md);
    md.getUserMedia = async (want = {}) => {
      const need = [...(want.audio ? ['microphone'] : []), ...(want.video ? ['camera'] : [])];
      for (const p of need) {
        if (!host.declared(p) || !await host.ask(p)) throw new DOMException(`This app may not use the ${p}.`, 'NotAllowedError');
      }
      return real(want);
    };
  }
})();
