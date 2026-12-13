// Doodle Store: only the apps made for DoodleOS, in a window of its own. The App Store shows the same apps among all others.
// Routes: # (popular), #top, #new, #themes, #search/Q, #installed, #mine, #dapp/ID
import { $, $$, esc, followLook, host } from '../../ui/kit.js';
import { doodle } from '../store/doodle.js';
import { themes } from '../store/themes.js';
followLook();
const view = $('#view');
const num = n => n == null ? '' : n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
const fail = e => { view.innerHTML = `<h1>Can’t load the Doodle Store</h1><p class="muted">${esc(e.message)}</p><button class="btn" style="margin-top:14px" id="retry">Try again</button>`; $('#retry').onclick = route; };
const D = doodle({ view, num, fail });
const ROUTES = { '': () => D.list('popular', '', 'Doodle Store'), top: () => D.list('top', '', 'Best rated'), new: () => D.list('new', '', 'New'), search: q => D.list('popular', q, `Results for “${q}”`), installed: D.installed, mine: D.mine, themes: themes({ view }).list, dapp: D.app };
async function route() {
  const h = decodeURIComponent(location.hash.slice(1)), [r, ...rest] = h.split('/');
  $$('nav a').forEach(a => a.classList.toggle('on', a.dataset.r === h));
  if (r !== 'search' && document.activeElement !== $('#q')) $('#q').value = '';
  view.innerHTML = '<p class="empty"><span class="spin"></span></p>';
  try { await (ROUTES[r] || ROUTES[''])(rest.join('/')); } catch (e) { fail(e); }
  $('main').scrollTop = 0;
}
let w;
$('#q').addEventListener('input', e => { clearTimeout(w); const v = e.target.value.trim(); w = setTimeout(() => { location.hash = v ? 'search/' + encodeURIComponent(v) : ''; }, 300); });
addEventListener('hashchange', route);
route();
host({ type: 'ready', title: 'Doodle Store' });
