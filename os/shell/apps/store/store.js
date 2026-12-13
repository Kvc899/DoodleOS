// App Store: browse Flathub, install per user (no password), open and remove.  Routes: #, #installed, #cat/ID, #search/Q, #app/ID
import { $, $$, api, on, ic, esc, followLook, host } from '../../ui/kit.js';
import { doodle } from './doodle.js';
import { themes } from './themes.js';

// An app's website from the catalog, only if it's a real web address (never javascript: or anything else).
function webLink(url) {
  let u; try { u = new URL(url); } catch { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  return `<a class="fact" href="${esc(u.href)}" style="color:inherit;text-decoration:none"><small>Website</small>${esc(u.hostname)}</a>`;
}
followLook();

let jobs = {}, installed = new Set(), cats = [];
const view = $('#view');
const num = n => n == null ? '' : n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
const safeImg = u => (/^https:\/\/dl\.flathub\.org\//.test(u || '') ? esc(u) : '../../ui/app.svg');

function button(id, big) {
  const j = jobs[id];
  if (j && j.state === 'running') return `<span class="ring" style="--p:${j.pct || 0}" title="${j.phase === 'checking' ? 'Checking for malware…' : `${j.action === 'install' ? 'Installing' : 'Removing'} ${j.pct || 0}%`}" aria-label="${j.pct || 0}%"></span>`;
  if (installed.has(id)) return `<button class="btn get${big ? ' big' : ''}" data-open="${esc(id)}">Open</button>`;
  return `<button class="btn primary get${big ? ' big' : ''}" data-get="${esc(id)}">Get</button>`;
}
const card = a => `<div class="card" data-app="${esc(a.id)}" role="link" tabindex="0"><img src="${safeImg(a.icon)}" alt="" loading="lazy">
  <span class="lbl"><b>${esc(a.name)}</b><small>${esc(a.summary || '')}</small></span>${button(a.id)}</div>`;
const grid = list => list.length ? `<div class="grid">${list.map(card).join('')}</div>` : '<p class="empty">Nothing here.</p>';
const loading = () => { view.innerHTML = '<p class="empty"><span class="spin"></span></p>'; };
const fail = e => { view.innerHTML = `<h1>Can’t load the App Store</h1><p class="muted">${esc(e.message)}</p><button class="btn" style="margin-top:14px" id="retry">Try again</button>`; $('#retry').onclick = route; };

const ROUTES = {
  '': async () => {
    const d = await api('store/home');
    cats = d.categories; drawCats(); d.installed.forEach(a => installed.add(a.id));
    view.innerHTML = `<h1>Discover</h1><p class="muted">Thousands of apps, each in its own safe sandbox.</p>
      <div id="made"></div><h2>Popular</h2>${grid(d.popular.slice(0, 18))}
      <h2>Browse</h2><div class="cats">${d.categories.map(c => `<button class="cat" data-cat="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>
      <h2>New</h2>${grid(d.new.slice(0, 12))}
      <div class="note">${ic('window')}<span><b>Have a Windows program?</b> Just open the .exe file. It asks before it runs, and runs in a sandbox.<br><span class="muted small">For Windows games, get Steam here: it includes Proton, the best game translator.</span></span></div>`;
    D.some('Made for DoodleOS', 6).then(h => { const m = $('#made'); if (m) m.innerHTML = h; });
  },
  installed: async () => {
    const [list, ours] = await Promise.all([api('store/installed'), D.rows().catch(() => '')]);
    installed = new Set(list.map(a => a.id));
    view.innerHTML = `<h1>Installed</h1><p class="muted">Apps you got from the App Store. Updates come through Settings → Software Update.</p><div style="margin-top:18px">${list.length || ours ? `<div class="group">${ours}${list.map(a =>
      `<div class="item"><img src="/api/icon?name=${encodeURIComponent(a.id)}&size=64" alt="" style="width:32px;height:32px"><span class="lbl">${esc(a.name)}<small>${esc(a.version || '')}${a.where === 'system' ? ' · for everyone' : ''}</small></span>
       <button class="btn" data-open="${esc(a.id)}">Open</button><button class="btn ghost" data-remove="${esc(a.id)}">Remove</button></div>`).join('')}</div>` : '<p class="empty">Nothing yet. Find something in Discover.</p>'}</div>`;
  },
  cat: async id => { const d = await api('store/category?c=' + encodeURIComponent(id)); view.innerHTML = `<h1>${esc(d.name)}</h1>${grid(d.apps)}`; },
  search: async q => { $('#q').value = q; const d = await api('store/search?q=' + encodeURIComponent(q)); const ours = await D.some('Made for DoodleOS', 6, 'popular', q); view.innerHTML = `<h1>Results for “${esc(q)}”</h1>${ours}${ours ? '<h2>More apps</h2>' : ''}${grid(d.apps)}`; },
  app: async id => {
    const a = await api('store/app?id=' + encodeURIComponent(id));
    if (a.installed) installed.add(a.id);
    if (a.job) jobs[a.id] = a.job;
    view.innerHTML = `<div class="hero"><img class="icon" src="${safeImg(a.icon)}" alt=""><span class="lbl"><h1>${esc(a.name)}</h1><div class="muted">${esc(a.developer || '')}${a.verified ? ` <span class="badge y">${ic('check')} Verified</span>` : ''}</div>
        <div style="margin-top:6px">${esc(a.summary || '')}</div></span><span class="row" id="act">${button(a.id, true)}${installed.has(a.id) ? `<button class="btn ghost" data-remove="${esc(a.id)}">Remove</button>` : ''}</span></div>
      ${a.screenshots.length ? `<div class="shots">${a.screenshots.map(s => `<img src="${safeImg(s.src)}" alt="${esc(s.caption)}" loading="lazy">`).join('')}</div>` : ''}
      <div class="desc" style="margin-top:18px">${describe(a.description)}</div>
      <div class="facts">${[['Version', a.version], ['Downloads', num(a.installs)], ['License', a.free ? 'Free and open source' : (a.license || 'Proprietary')], ['Sandbox', 'Runs in its own sandbox']].filter(f => f[1]).map(([k, v]) =>
        `<div class="fact"><small>${k}</small>${esc(v)}</div>`).join('')}${webLink(a.website)}</div>`;
  },
};
function describe(blocks) {
  let out = '', list = false;
  for (const b of blocks) {
    if (b.kind === 'li' && !list) { out += '<ul>'; list = true; }
    if (b.kind !== 'li' && list) { out += '</ul>'; list = false; }
    out += b.kind === 'li' ? `<li>${esc(b.text)}</li>` : `<p>${esc(b.text)}</p>`;
  }
  return out + (list ? '</ul>' : '');
}
function drawCats() {
  $('#catnav').innerHTML = cats.map(c => `<a href="#cat/${esc(encodeURIComponent(c.id))}" data-r="cat/${esc(c.id)}">${esc(c.name)}</a>`).join('');
  markNav();
}
function markNav() { const r = location.hash.slice(1); $$('nav a').forEach(a => a.classList.toggle('on', a.dataset.r === r)); }

async function route() {
  let h = decodeURIComponent(location.hash.slice(1));
  const m = h.match(/^appstream:\/*(.+)$/);              // links like appstream://org.gimp.GIMP from the browser
  if (m) { location.replace('#app/' + m[1]); return; }
  const [r, ...rest] = h.split('/');
  markNav(); loading();
  try { await (ROUTES[r] || ROUTES[''])(rest.join('/')); } catch (e) { fail(e); }
  $('main').scrollTop = 0;
}

view.addEventListener('click', e => {
  const t = e.target.closest('[data-get],[data-open],[data-remove],[data-cat],[data-app]'); if (!t) return;
  if (t.dataset.get) {
    e.stopPropagation();
    const id = t.dataset.get;
    jobs[id] = { state: 'running', pct: 0, action: 'install' };
    refresh(id);
    api('store/install', { id }).catch(err => { delete jobs[id]; refresh(id); alert(`Couldn’t install the app: ${err.message}`); });
    return;
  }
  if (t.dataset.open) { e.stopPropagation(); api('store/open', { id: t.dataset.open }); return; }
  if (t.dataset.remove) {
    e.stopPropagation();
    const id = t.dataset.remove;
    if (confirm('Remove this app? Its settings and files stay, in case you get it again.')) {
      jobs[id] = { state: 'running', pct: 0, action: 'uninstall' };
      refresh(id);
      api('store/remove', { id }).catch(err => { delete jobs[id]; refresh(id); alert(`Couldn’t remove the app: ${err.message}`); });
    }
    return;
  }
  if (t.dataset.cat) location.hash = 'cat/' + t.dataset.cat;
  else if (t.dataset.app) location.hash = 'app/' + t.dataset.app;
});
view.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.app) location.hash = 'app/' + e.target.dataset.app; });
let qt;
$('#q').addEventListener('input', e => { clearTimeout(qt); const v = e.target.value.trim(); qt = setTimeout(() => { location.hash = v ? 'search/' + encodeURIComponent(v) : ''; }, 300); });

// Swap only the buttons of the app whose state changed, so scrolling and typing aren't disturbed.
function refresh(id) {
  $$(`[data-app="${CSS.escape(id)}"] .get, [data-app="${CSS.escape(id)}"] .ring`).forEach(el => { el.outerHTML = button(id); });
  const act = $('#act');
  if (act && location.hash === '#app/' + id) act.innerHTML = button(id, true) + (installed.has(id) ? `<button class="btn ghost" data-remove="${esc(id)}">Remove</button>` : '');
}
on('store', d => {
  jobs[d.id] = d.job;
  if (d.job.state === 'done') { d.job.action === 'install' ? installed.add(d.id) : installed.delete(d.id); delete jobs[d.id]; if (location.hash === '#installed') route(); }
  if (d.job.state === 'error') { delete jobs[d.id]; alert(`Couldn’t ${d.job.action === 'install' ? 'install' : 'remove'} the app: ${d.job.error}`); }
  refresh(d.id);
});
const D = doodle({ view, num, fail });
ROUTES.doodle = () => D.list(); ROUTES.themes = themes({ view }).list; ROUTES.dapp = D.app;
addEventListener('hashchange', route);
api('store/installed').then(l => l.forEach(a => installed.add(a.id))).catch(() => {});
if (!cats.length) api('store/home').then(d => { cats = d.categories; drawCats(); }).catch(() => {});
route();
host({ type: 'ready', title: 'App Store' });
