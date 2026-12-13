// The overlay's tools: capture toolbar, window layouts, workspaces and focus modes.
// overlay.js hands over its helpers (open, close, toast…) and calls install() once.
import { $, $$, api, on, ic, esc, appIcon } from '../ui/kit.js';

export function install(ui) {
  const { open, close, toast, CMDS } = ui;
  const say = e => toast(e.message || String(e));

  // ---------------------------------------------------------------- screenshot and recording
  const C = { mode: 'area', record: false, sound: 'none', delay: 0, pointer: false, rect: null, windows: [], output: null };
  const MODES = [['area', 'area', 'Area'], ['window', 'window', 'Window'], ['screen', 'display', 'Screen']];
  function drawCapture() {
    const p = $('#capture'), free = C.mode === 'area';
    p.classList.toggle('off', !free);
    p.classList.toggle('sel', free && !!C.rect);
    $('#capbox').style.display = free && C.rect ? 'block' : 'none';
    $('#capbar').innerHTML = `<button class="m${C.record ? '' : ' on'}" data-r="0">${ic('camera')}Picture</button><button class="m${C.record ? ' on' : ''}" data-r="1" ${C.available === false ? 'disabled title="Get the newest update to record"' : ''}>${ic('record')}Recording</button>
      <span class="v"></span>${MODES.map(([id, i, t]) => `<button class="m${C.mode === id ? ' on' : ''}" data-mode="${id}">${ic(i)}${t}</button>`).join('')}<span class="v"></span>
      ${C.record ? `<select class="field" data-o="sound" aria-label="Sound">${[['none', 'No sound'], ['computer', 'Computer’s sound'], ['microphone', 'Microphone'], ['both', 'Both']].map(([v, t]) => `<option value="${v}" ${C.sound === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`
        : `<label class="chk small"><input type="checkbox" data-o="pointer" ${C.pointer ? 'checked' : ''}> Pointer</label>`}
      <select class="field" data-o="delay" aria-label="Wait first">${[[0, 'Right away'], [3, 'In 3 seconds'], [10, 'In 10 seconds']].map(([v, t]) => `<option value="${v}" ${C.delay === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      ${C.mode === 'screen' ? `<button class="btn primary" data-go>${C.record ? 'Record' : 'Take it'}</button>` : `<span class="small muted" style="padding:0 6px">${C.mode === 'area' ? 'Drag over what you want' : 'Pick a window'}</span>`}
      <button class="mini" data-x aria-label="Close">${ic('x')}</button>`;
    $('#capwins').classList.toggle('hidden', C.mode !== 'window');
    $('#capwins').innerHTML = C.windows.length ? C.windows.map(w => `<button class="it" data-w="${+w.id}">${w.app && APPS[w.app] ? appIcon(APPS[w.app], 28) : `<span class="gl">${ic('window')}</span>`}<span class="t"><b>${esc(w.title || 'Window')}</b></span></button>`).join('')
      : '<p class="muted" style="padding:14px">No windows are open.</p>';
  }
  let APPS = {};
  async function capture(arg) {
    const d = await api('capture').catch(() => ({}));
    if (d.recording && arg?.record) return api('capture/stop', {});
    Object.assign(C, { mode: d.mode || 'area', sound: d.sound || 'none', delay: d.delay || 0, pointer: !!d.pointer, windows: d.windows || [], available: d.available, record: !!(arg && arg.record), rect: null });
    open('capture'); drawCapture();
    if (!Object.keys(APPS).length) { (await api('apps?all=1').catch(() => [])).forEach(a => APPS[a.id] = a); if (C.mode === 'window') drawCapture(); }
  }
  function go(extra = {}) {
    const m = window.doodleMonitor || { x: 0, y: 0 };
    const body = { record: C.record, mode: C.mode, sound: C.sound, delay: C.delay, pointer: C.pointer, output: m.name, ...extra };
    if (C.rect && C.mode === 'area') body.rect = [Math.round(C.rect.x + m.x), Math.round(C.rect.y + m.y), Math.round(C.rect.w), Math.round(C.rect.h)];
    close();
    if (C.delay) toast(`In ${C.delay} seconds…`);
    api('capture', body).catch(say);
  }
  let drag = null;
  const box = () => { const r = C.rect, b = $('#capbox'); Object.assign(b.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', display: 'block' }); $('span', b).textContent = `${Math.round(r.w)} × ${Math.round(r.h)}`; };
  $('#capture').addEventListener('mousedown', e => {
    if (e.target.closest('#capbar,#capwins') || C.mode !== 'area' || e.button) return;
    drag = { x: e.clientX, y: e.clientY }; C.rect = { x: e.clientX, y: e.clientY, w: 0, h: 0 }; $('#capture').classList.add('sel'); box();
  });
  addEventListener('mousemove', e => {
    if (!drag) return;
    C.rect = { x: Math.min(drag.x, e.clientX), y: Math.min(drag.y, e.clientY), w: Math.abs(e.clientX - drag.x), h: Math.abs(e.clientY - drag.y) }; box();
  });
  addEventListener('mouseup', () => {
    if (!drag) return;
    drag = null;
    if (C.rect.w > 4 && C.rect.h > 4) return go();
    C.rect = null; drawCapture();          // a click without dragging: start over
  });
  $('#capbar').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('x' in b.dataset) return close();
    if ('go' in b.dataset) return go();
    if (b.dataset.r) C.record = b.dataset.r === '1';
    if (b.dataset.mode) { C.mode = b.dataset.mode; C.rect = null; }
    drawCapture();
  });
  $('#capbar').addEventListener('change', e => { const o = e.target.dataset.o; if (o) C[o] = o === 'pointer' ? e.target.checked : o === 'delay' ? +e.target.value : e.target.value; });
  $('#capwins').addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) go({ window: +b.dataset.w }); });
  addEventListener('keydown', e => { if (ui.mode() === 'capture' && e.key === 'Enter' && C.mode === 'screen') go(); });
  CMDS.capture = a => (ui.mode() === 'capture' && !a ? close() : capture(a));

  // ---------------------------------------------------------------- layouts for the window in front (Super + Z)
  const LAYS = [['left', 'right'], ['wide-left', 'third-right'], ['third-left', 'wide-right'], ['third-left', 'third-middle', 'third-right'],
    ['top-left', 'top-right', 'bottom-left', 'bottom-right'], ['left', 'top-right', 'bottom-right'], ['top', 'bottom'], ['middle']];
  let R = {}, keys = [];
  async function layouts() {
    const d = await api('workspaces').catch(() => null); if (!d) return;
    R = d.regions; keys = [];
    const win = (d.windows || []).find(w => w.activated && !w.minimized);
    const names = { 'top-left': 'Top left', 'top-right': 'Top right', 'bottom-left': 'Bottom left', 'bottom-right': 'Bottom right', 'wide-left': 'Wide left', 'wide-right': 'Wide right', 'third-left': 'Left third', 'third-middle': 'Middle third', 'third-right': 'Right third', left: 'Left half', right: 'Right half', top: 'Top half', bottom: 'Bottom half', middle: 'Middle' };
    $('#layouts').innerHTML = `<h3>${win ? `Where should “${esc((win.title || 'this window').slice(0, 50))}” go?` : 'No window is in front'}</h3>
      <p class="muted small" style="margin-top:4px">Click a place, or press its letter. Dragging a window with Shift held also drops it into one.</p>
      <div class="lays">${LAYS.map(l => `<div class="lay">${l.map(r => { const [x, y, w, h] = R[r]; const k = 'qwertyuiopasdfghjklzxcvbnm'[keys.length]; keys.push([k, r]);
        return `<button data-r="${r}" title="${names[r]}" aria-label="${names[r]}" style="left:calc(5px + ${x * 0.92}%);top:calc(5px + ${y * 0.88}%);width:calc(${w * 0.92}% - 3px);height:calc(${h * 0.88}% - 3px)">${k.toUpperCase()}</button>`; }).join('')}</div>`).join('')}</div>
      ${(d.workspaces || []).length > 1 ? `<div class="row" style="margin-top:14px;justify-content:center"><span class="muted small">Or move it to workspace</span>${d.workspaces.map(w => `<button class="btn small" data-ws="${w.n}" ${w.active ? 'disabled' : ''}>${w.n}</button>`).join('')}</div>` : ''}`;
    $('#layouts').dataset.win = win ? win.id : '';
    open('layouts');
  }
  const snap = body => { const id = +$('#layouts').dataset.win; close(); if (id) api('snap', { ...body, id }).catch(say); };
  $('#layouts').addEventListener('click', e => { const r = e.target.closest('[data-r]'), w = e.target.closest('[data-ws]'); if (r) snap({ region: r.dataset.r }); if (w) snap({ workspace: +w.dataset.ws }); });
  addEventListener('keydown', e => {
    if (ui.mode() !== 'layouts' || e.ctrlKey || e.altKey) return;
    const hit = keys.find(([k]) => k === e.key.toLowerCase()); if (hit) { e.preventDefault(); snap({ region: hit[1] }); }
    else if (/^[1-9]$/.test(e.key)) { e.preventDefault(); snap({ workspace: +e.key }); }
  });
  CMDS.snap = () => (ui.mode() === 'layouts' ? close() : layouts());

  // ---------------------------------------------------------------- workspaces (Super + Tab)
  let W = { workspaces: [], windows: [] };
  async function spaces(fresh) {
    W = await api('workspaces').catch(() => W);
    if (!Object.keys(APPS).length) (await api('apps?all=1').catch(() => [])).forEach(a => APPS[a.id] = a);
    const list = W.windows.filter(w => !w.system);
    $('#spaces').innerHTML = `<h3>Workspaces</h3><p class="muted small" style="margin-top:4px">Click one to go there (or press its number). Drag a window onto another to move it.</p>
      <div class="wss">${W.workspaces.map(w => `<div class="wsc${w.active ? ' on' : ''}" data-n="${w.n}"><button data-go="${w.n}">${w.n} · ${esc(w.name)}</button>${list.filter(x => (x.ws || 1) === w.n).map(x =>
        `<div class="wsw" draggable="true" data-w="${+x.id}" title="${esc(x.title)}">${x.app && APPS[x.app] ? appIcon(APPS[x.app], 20) : ic('window')}<span>${esc(x.title || x.app_id || 'Window')}</span></div>`).join('')}</div>`).join('')}</div>`;
    if (!fresh) open('spaces');
  }
  $('#spaces').addEventListener('click', e => {
    const w = e.target.closest('[data-w]'), g = e.target.closest('[data-n]');
    if (w) { close(); return api('window', { action: 'activate', id: +w.dataset.w }); }
    if (g) { close(); api('workspace', { n: +g.dataset.n }); }
  });
  $('#spaces').addEventListener('dragstart', e => { const w = e.target.closest('[data-w]'); if (w) e.dataTransfer.setData('text/plain', w.dataset.w); });
  $('#spaces').addEventListener('dragover', e => { const g = e.target.closest('.wsc'); if (g) { e.preventDefault(); $$('.wsc').forEach(x => x.classList.toggle('over', x === g)); } });
  $('#spaces').addEventListener('drop', e => {
    const g = e.target.closest('.wsc'), id = +e.dataTransfer.getData('text/plain'); if (!g || !id) return;
    e.preventDefault(); close();
    api('snap', { workspace: +g.dataset.n, id }).catch(say);
  });
  addEventListener('keydown', e => { if (ui.mode() === 'spaces' && /^[1-9]$/.test(e.key) && W.workspaces[+e.key - 1]) { close(); api('workspace', { n: +e.key }); } });
  CMDS.workspaces = () => (ui.mode() === 'spaces' ? close() : spaces());
  on('workspaces', () => ui.mode() === 'spaces' && spaces(true));

  // ---------------------------------------------------------------- Night Light in the Control Center: on/off, when and how warm
  CMDS['cc-night'] = n => {
    const box = $('#ccfocus'), set = v => { Object.assign(n, v); draw(); return api('sys/display', { action: 'night_light', ...v }).catch(say); };
    const draw = () => {
      const w = Math.round((6000 - n.night_temp) / 35);
      box.classList.remove('hidden');
      box.innerHTML = `<label class="row">${ic('sun')} Night Light <span class="grow"></span><input type="checkbox" class="switch" data-n="on" ${n.night_light ? 'checked' : ''} aria-label="Night Light"></label>
        <div class="row" style="margin-top:8px;gap:6px">${[['sunset', 'Sunset'], ['fixed', 'Set times'], ['always', 'All day']].map(([v, t]) => `<button class="btn small${n.night_when === v ? ' primary' : ''}" data-w="${v}" aria-pressed="${n.night_when === v}" style="min-height:28px;padding:0 10px;font-size:12px">${t}</button>`).join('')}</div>
        ${n.night_when === 'fixed' ? `<div class="row" style="margin-top:8px;gap:6px"><input class="field" type="time" data-n="from" value="${esc(n.night_from)}" aria-label="From" style="min-width:0"><span class="muted">to</span><input class="field" type="time" data-n="to" value="${esc(n.night_to)}" aria-label="To" style="min-width:0"></div>` : ''}
        <label style="margin-top:10px">Warmth</label><input type="range" min="0" max="100" value="${w}" data-n="warm" style="--p:${w}%" aria-label="Warmth">`;
    };
    box.onclick = e => { e.stopPropagation(); const w = e.target.closest('[data-w]'); if (w) set({ night_when: w.dataset.w, night_light: true }); };
    box.oninput = e => { if (e.target.dataset.n === 'warm') e.target.style.setProperty('--p', e.target.value + '%'); };
    box.onchange = e => { const k = e.target.dataset.n, v = e.target.value;
      if (k === 'on') set({ night_light: e.target.checked }); else if (k === 'warm') set({ night_temp: 6000 - v * 35, night_light: true }); else if (v) set({ ['night_' + k]: v }); };
    draw();
  };

  // ---------------------------------------------------------------- focus modes in the Control Center
  CMDS['cc-focus'] = async () => {
    const f = await api('sys/focus').catch(() => ({ modes: [] })), box = $('#ccfocus'); box.oninput = box.onchange = null;
    box.classList.remove('hidden');
    box.innerHTML = `<label>${ic('moon')} Focus</label>${f.modes.map(m => `<button class="it" data-m="${esc(m.id)}" data-min="0"><span class="gl">${ic(m.icon)}</span><span class="t"><b>${esc(m.name)}</b></span></button>`).join('')}
      <div class="row" style="margin-top:6px;gap:6px"><span class="muted small">For</span>${[[0, 'Until I stop'], [30, '30 min'], [60, '1 hour'], [120, '2 hours']].map(([v, t], i) => `<button class="btn small${i ? '' : ' primary'}" data-for="${v}" style="min-height:26px;padding:0 9px;font-size:12px">${t}</button>`).join('')}</div>`;
    let min = 0;
    box.onclick = async e => {
      e.stopPropagation();
      const t = e.target.closest('[data-for]'), m = e.target.closest('[data-m]');
      if (t) { min = +t.dataset.for; $$('[data-for]', box).forEach(b => b.classList.toggle('primary', b === t)); }
      if (m) { await api('sys/focus', { action: 'on', id: m.dataset.m, minutes: min }).catch(say); close(); }
    };
  };
}
