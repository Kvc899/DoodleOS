// The dock surface (moved out of dock.html so pages can run only DoodleOS's own script files).
import { $, $$, api, on, esc, appIcon, tile, followLook, host } from '../ui/kit.js';
followLook();
let cfg = { pinned: [], size: 52 }, wins = [], apps = {};

async function load() {
  (await api('apps').catch(() => [])).forEach(a => apps[a.id] = a);
  const d = await api('dock').catch(() => ({}));
  cfg = d; wins = d.windows || [];
  draw();
}
function items() {
  const running = [...new Set(wins.filter(w => !w.system).map(w => w.app || w.app_id))].filter(Boolean);
  const list = cfg.pinned.filter(id => apps[id]).map(id => ({ id, pinned: true }));
  running.filter(id => !cfg.pinned.includes(id)).forEach(id => list.push({ id, pinned: false }));
  return list;
}
function draw() {
  $('#dock').style.setProperty('--s', (cfg.size || 52) + 'px');
  $('#dock').classList.toggle('hide', !!cfg.autohide && !hovering);
  const list = items();
  $('#dock').innerHTML = list.map(it => {
    const a = apps[it.id] || { id: it.id, name: it.id, icon: it.id };
    const open = wins.some(w => (w.app || w.app_id) === it.id);
    return `<button class="d${open ? ' on' : ''}" data-id="${esc(it.id)}" data-pinned="${it.pinned}" aria-label="${esc(a.name)}">${appIcon(a, cfg.size || 52)}<span class="tip">${esc(a.name)}</span></button>`;
  }).join('') + `<span class="sep"></span><button class="d" data-id="launchpad" aria-label="All apps">${tile('doodle-launchpad')}<span class="tip">All apps</span></button>`;
  requestAnimationFrame(sendInput);
}
// Only the dock itself takes clicks; the rest of this strip lets clicks through to windows.
function sendInput() { const r = $('#dock').getBoundingClientRect(); host({ type: 'input', rects: [[r.x, r.y - 4, r.width, r.height + 12]] }); }
addEventListener('resize', sendInput);
let hovering = false;
$('#dock').addEventListener('mouseenter', () => { hovering = true; $('#dock').classList.remove('hide'); });
$('#dock').addEventListener('mouseleave', () => { hovering = false; if (cfg.autohide) $('#dock').classList.add('hide'); });

$('#dock').addEventListener('click', e => {
  const b = e.target.closest('.d'); if (!b) return;
  const id = b.dataset.id;
  if (id === 'launchpad') return api('shell', { cmd: 'launchpad' });
  const mine = wins.filter(w => (w.app || w.app_id) === id);
  if (!mine.length) { b.classList.add('bounce'); setTimeout(() => b.classList.remove('bounce'), 1300); return api('launch', { id }); }
  const front = mine.find(w => w.activated && !w.minimized);
  if (front && mine.length === 1) return api('window', { action: 'minimize', id: front.id });
  const next = front ? mine[(mine.indexOf(front) + 1) % mine.length] : mine[mine.length - 1];
  api('window', { action: 'activate', id: next.id });
});
$('#dock').addEventListener('contextmenu', e => {
  const b = e.target.closest('.d'); if (!b || b.dataset.id === 'launchpad') return;
  e.preventDefault();
  const id = b.dataset.id, r = b.getBoundingClientRect();
  api('shell', { cmd: 'dock-menu', arg: { id, name: apps[id]?.name || id, pinned: b.dataset.pinned === 'true', x: r.x + r.width / 2,
    windows: wins.filter(w => (w.app || w.app_id) === id).map(w => ({ id: w.id, title: w.title })) } });
});
on('windows', d => { wins = d.windows || []; draw(); });
on('dock', load); on('apps', load);
on('settings', d => { if (d.section === 'dock') load(); });
load();
host({ type: 'ready' });
