// The apps made for DoodleOS, with ratings and reviews. Used by the Doodle Store window and inside the App Store.
import { $, $$, api, on, ic, esc } from '../../ui/kit.js';

const stars = (r, n) => r == null ? '<span class="muted small">No ratings yet</span>' : `<span class="stars" aria-label="${r} of 5">${'★'.repeat(Math.round(r))}${'☆'.repeat(5 - Math.round(r))}</span> <span class="muted small">${r} · ${n}</span>`;
const img = id => `/api/dstore/icon?id=${encodeURIComponent(id)}`;
const PH = { download: 'Getting it…', checking: 'Checking its signature…' };

export function doodle({ view, num, fail }) {
  let cur = null, pick = 0;
  const apps = new Map();
  const button = (a, big) => { const c = `dget${big ? ' big' : ''}`;
    if (a.job?.state === 'running') return `<span class="row ${c}" style="gap:8px"><span class="spin"></span>${big ? `<span class="muted small">${PH[a.job.phase] || ''}</span>` : ''}</span>`;
    if (a.installed && !a.update) return `<button class="btn ${c}" data-dopen="${esc(a.id)}">Open</button>`;
    return `<button class="btn primary ${c}" data-dget="${esc(a.id)}">${a.update ? 'Update' : 'Get'}</button>`; };
  const card = a => `<div class="card" data-dapp="${esc(a.id)}" role="link" tabindex="0"><img src="${img(a.id)}" alt="" loading="lazy"><span class="lbl"><b>${esc(a.name)}</b><small>${esc(a.summary || '')}</small><small>${stars(a.rating, a.votes)}</small></span>${button(a)}</div>`;
  const get = async (sort, q) => { const d = await api(`dstore?sort=${sort}&q=${encodeURIComponent(q)}`); d.apps.forEach(a => apps.set(a.id, a)); return d; };
  const row = u => `<div class="item"><span class="lbl">${esc(u.app)} ${esc(u.version)}<small>${{ pending: 'Waiting to be looked at', ok: 'In the store', no: 'Turned down: ' + esc(u.note || '') }[u.state] || ''}</small></span></div>`;
  async function list(sort = 'popular', q = '', title = 'Made for DoodleOS') {
    const d = await get(sort, q);
    view.innerHTML = `<h1>${esc(title)}</h1><p class="muted">Each app was looked at by a person, and your computer checks its Doodle Signature before it installs.</p><div style="margin-top:16px">` +
      (!d.open ? '<p class="empty">The Doodle Store opens soon. Until then, open any .doodle file to install it.</p>' : d.apps.length ? `<div class="grid">${d.apps.map(card).join('')}</div>` : `<p class="empty">${q ? 'Nothing by that name.' : 'No apps yet. The first one could be yours.'}</p>`) + '</div>';
  }
  // For the App Store: a few of them on Discover, and the ones that match above the other results. Never holds up or breaks its page.
  const some = async (title, n, sort = 'popular', q = '') => { try { const d = await get(sort, q); return d.apps.length ? `<h2>${title}</h2><div class="grid">${d.apps.slice(0, n).map(card).join('')}</div>` : ''; } catch { return ''; } };
  const rows = async () => (await api('dstore/installed')).apps.map(a => { apps.set(a.id, a); return `<div class="item" data-dapp="${esc(a.id)}"><img src="/api/icon?name=${encodeURIComponent(a.id)}&size=64" alt="" style="width:32px;height:32px"><span class="lbl">${esc(a.name)}<small>${esc(a.installed)} · Made for DoodleOS</small></span>${button(a)}<button class="btn ghost" data-ddel="${esc(a.id)}">Remove</button></div>`; }).join('');
  async function installed() { const l = await rows(); view.innerHTML = `<h1>Installed</h1><p class="muted">Apps made for DoodleOS on this computer.</p><div style="margin-top:18px">${l ? `<div class="group">${l}</div>` : '<p class="empty">Nothing yet.</p>'}</div>`; }
  async function mine() {
    const head = '<h1>Apps you made</h1>', how = `<div class="note">${ic('code')}<span><b>Made an app?</b> Sign it with <span class="kbd">doodle-sdk notarize</span>, then send it with <span class="kbd">doodlectl publish app.doodle</span>.</span></div>`;
    try { const m = await api('dstore/mine'); view.innerHTML = head + (m.uploads.length ? `<div class="group" style="margin-top:18px">${m.uploads.map(row).join('')}</div>` : '<p class="muted">You haven’t sent an app yet.</p>') + how; }
    catch (e) { view.innerHTML = head + `<p class="muted">${esc(e.message)}</p>` + how; }
  }
  async function app(id) {
    const a = cur = await api('dstore/app?id=' + encodeURIComponent(id)); apps.set(a.id, a);
    const mine = a.reviews.find(r => r.mine); pick = mine?.stars || 0;
    view.innerHTML = `<div class="hero"><img class="icon" src="${img(a.id)}" alt=""><span class="lbl"><h1>${esc(a.name)}</h1><div class="muted">${esc(a.developer || '')} <span class="badge y">${ic('check')} Doodle Signature</span></div><div style="margin-top:6px">${stars(a.rating, a.votes)}</div></span>
        <span class="row" id="dact" style="gap:8px">${button(a, true)}${a.installed ? `<button class="btn ghost" data-ddel="${esc(a.id)}">Remove</button>` : ''}</span></div>
      <p id="derr" class="err" hidden></p><div class="desc" style="margin-top:18px"><p>${esc(a.summary || '')}</p>${(a.about || '').split(/\n\n+/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')}</div>
      <h2>What it can use</h2><ul class="perm">${a.permissions.map(p => `<li>${esc(p)}</li>`).join('')}<li>${esc(a.privacy || '')}</li></ul>
      <div class="facts">${[['Version', a.version], ['Downloads', num(a.downloads)], ['Size', Math.max(1, Math.round(a.size / 1000)) + ' KB'], ['Changed', new Date(a.changed * 1000).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })]].map(([k, v]) => `<div class="fact"><small>${k}</small>${esc(String(v))}</div>`).join('')}</div>
      <h2>Reviews</h2>${a.user ? (a.installed || mine) ? `<div class="group"><div class="item" style="flex-direction:column;align-items:stretch;gap:8px"><div class="rate" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map(n => `<button data-dstar="${n}" aria-label="${n} of 5" class="${n <= pick ? 'on' : ''}">★</button>`).join('')}</div>
        <textarea class="field" id="drev" maxlength="1000" rows="3" placeholder="What’s it like? (if you want to say more)">${esc(mine?.body || '')}</textarea><div class="row" style="gap:8px;justify-content:flex-end">${mine ? '<button class="btn ghost" data-drevdel>Delete my review</button>' : ''}<button class="btn primary" data-drevgo>${mine ? 'Change review' : 'Post review'}</button></div></div></div>` : '<p class="muted">Install the app to review it.</p>' : '<p class="muted">Sign in with your Doodle Account to review it (Settings › Doodle Account).</p>'}
      ${a.reviews.map(r => `<div class="rev"><b>${esc(r.user)}</b> <span class="stars">${'★'.repeat(r.stars)}</span> <span class="muted small">${new Date(r.at * 1000).toLocaleDateString([], { day: 'numeric', month: 'short' })} · version ${esc(r.version)}</span>${a.user && !r.mine ? `<button class="btn ghost small" data-drep="${esc(a.id + '/' + r.user)}" style="float:right">Report</button>` : ''}${r.body ? `<p>${esc(r.body)}</p>` : ''}</div>`).join('') || '<p class="muted">Be the first to say something.</p>'}
      ${a.user ? `<p style="margin-top:20px"><button class="btn ghost small" data-drepapp="${esc(a.id)}">Report this app</button></p>` : ''}`;
  }
  const say = e => { const p = $('#derr'); if (p) { p.textContent = e.message || e; p.hidden = false; } else alert(e.message || e); };
  view.addEventListener('click', async e => {
    const t = e.target.closest('button'), c = e.target.closest('[data-dapp]'), d = t?.dataset || {};
    try {
      if (d.dget) return await api('dstore/install', { id: d.dget });
      if (d.dopen) return await api('launch', { id: d.dopen + '.desktop' });
      if (d.ddel) { if (confirm('Remove the app and its data?')) await api('dstore/remove', { id: d.ddel }); return; }
      if (d.dstar) { pick = +d.dstar; $$('[data-dstar]').forEach(b => b.classList.toggle('on', +b.dataset.dstar <= pick)); return; }
      if ('drevgo' in d) { if (!pick) return say('Pick 1 to 5 stars first.'); await api('dstore/review', { id: cur.id, stars: pick, text: $('#drev').value }); return await app(cur.id); }
      if ('drevdel' in d) { await api('dstore/review', { id: cur.id, remove: true }); return await app(cur.id); }
      if (d.drep || d.drepapp) { const why = prompt('What’s wrong with it?'); if (why) { await api('dstore/report', { what: d.drep ? 'review' : 'app', id: d.drep || d.drepapp, why }); say('Thank you. Somebody will look at it.'); } return; }
      if (c && !t) location.hash = 'dapp/' + c.dataset.dapp;
    } catch (x) { say(x); }
  });
  on('dstore', d => {
    const a = apps.get(d.id); if (!a) return;
    a.job = d.job.state === 'running' ? d.job : null;
    if (d.job.state === 'done') { a.installed = d.job.action === 'install' ? a.version : null; a.update = false; }
    if (location.hash === '#installed' && d.job.state === 'done') { dispatchEvent(new Event('hashchange')); return; }
    if (location.hash === '#dapp/' + d.id && d.job.state !== 'running') app(d.id).then(() => d.job.state === 'error' && say(d.job.error)).catch(fail);
    else { $$(`[data-dapp="${CSS.escape(d.id)}"] .dget`).forEach(x => { x.outerHTML = button(a); }); const x = $('#dact .dget'); if (x && cur?.id === d.id) x.outerHTML = button(a, true); if (d.job.state === 'error') say(d.job.error); }
  });
  return { list, app, some, rows, installed, mine };
}
