// Settings › Sync: makes another computer the same as this one, straight from one to the other. Up to three backups, each with a key.
import { $, api, ic, esc, fmtBytes } from '../../ui/kit.js';
import { define } from './more.js';

const when = t => new Date(t * 1000).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
let mode = 'send', key = '', near = null, to = null;        // key: the one that's shown big.  near: computers that have Sync open
const short = l => l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', ');

export const joinCard = j => j.state === 'running' ? `<div class="item col"><div class="row"><b>Making this computer the same</b><span class="grow"></span><span class="muted small">${j.pct || 0}%</span></div><span class="meter" style="margin:8px 0"><i style="width:${j.pct || 0}%"></i></span><div class="row"><span class="muted small grow">${esc(j.what || '')}${j.total && j.pct < 70 ? ` · ${fmtBytes(j.done)} of ${fmtBytes(j.total)}` : ''}</span><button class="btn small" data-k="sy_stop">Stop</button></div><p class="muted small">Keep both computers on. After a restart it goes on by itself.</p></div>`
  : j.state === 'done' ? `<div class="item"><span class="sq">${ic('check')}</span><span class="lbl"><b>This computer is now like ${esc(j.source)}</b><small>${j.files} files copied${j.kept ? `, ${j.kept} stayed because they’re newer here` : ''}.${j.missing?.length ? ` Not in the stores any more: ${esc(short(j.missing))}.` : ''}${j.failed?.length ? ` Couldn’t be copied: ${esc(short(j.failed))}.` : ''}</small></span><button class="btn" data-k="sy_stop">OK</button></div>`
  : j.state === 'error' ? `<div class="item"><span class="lbl"><b>It didn’t finish</b><small>${esc(j.error)}</small></span>${j.again ? '<button class="btn primary" data-k="sy_again">Go on</button>' : ''}<button class="btn ghost" data-k="sy_stop">Cancel</button></div>` : '';

export const joinForm = () => `<div class="item col form"><p>On the other computer, open Settings › Sync and press <b>Sync with another computer</b>. Then pick it here.</p>
  ${near === null ? '<div class="row muted"><span class="spin"></span> Looking for computers nearby…</div>' : near.map((c, i) => `<button class="btn${to?.address === c.address ? ' primary' : ''}" data-k="sy_to" data-v="${i}" aria-pressed="${to?.address === c.address}">${ic('display')} ${esc(c.name)}</button>`).join('') || '<p class="muted">None found. Both have to be on the same Wi-Fi or cable.</p>'}
  ${near !== null ? `<div class="row" style="gap:8px"><button class="btn ghost small" data-k="sy_look">Look again</button><input class="field" id="sy-addr" placeholder="Or type its address, like 192.168.1.20" value="${esc(to && !near.includes(to) ? to.address : '')}"></div>` : ''}
  <input class="field code" id="sy-key" placeholder="Key, like 4F7K-9QXM-2B8T-HN3C" autocomplete="off" spellcheck="false" autocapitalize="characters" maxlength="24">
  <label class="row"><input type="checkbox" class="switch" id="sy-files" checked><span>My files</span></label><label class="row"><input type="checkbox" class="switch" id="sy-app" checked><span>What apps saved, like games and projects</span></label>
  <div class="row"><span class="muted small grow">Files here that are newer stay. Nothing here is deleted.</span><button class="btn primary" data-k="sy_join">Make this computer the same</button></div></div>`;

// Also used by the welcome app. go(promise) shows what came back.
export function joinActs(render, err, done) {
  const go = (action, b = {}) => api('sys/builds', { action, ...b }).then(done).catch(err);
  const keep = fn => (...a) => { const k = $('#sy-key')?.value, f = [$('#sy-files')?.checked, $('#sy-app')?.checked]; fn(...a); if (k !== undefined && $('#sy-key')) { $('#sy-key').value = k; $('#sy-files').checked = f[0]; $('#sy-app').checked = f[1]; } };
  const look = () => { near = null; keep(render)(); api('builds/look').then(r => { near = r.computers; if (near.length === 1) to = near[0]; keep(render)(); }).catch(e => { near = []; render(); err(e); }); };
  return { look, sy_look: look, sy_to: keep(i => { to = near[i]; render(); }), sy_again: () => go('again'), sy_stop: () => go('stop'),
    sy_join: () => { const a = $('#sy-addr')?.value.trim() || to?.address; if (!a) return err(new Error('Pick the other computer first.')); go('join', { address: a, key: $('#sy-key').value, files: $('#sy-files').checked, appdata: $('#sy-app').checked }); } };
}

define('sync', {
  title: 'Sync', icon: 'restart', after: 'bluetooth', keys: 'sync another computer copy clone key new computer move transfer same settings apps files build',
  load: () => api('sys/builds'),
  draw: (d, { row, group }) => {
    const busy = d.join.state !== 'idle' ? group('', joinCard(d.join)) : '';
    if (d.join.state === 'running') return busy;
    const tabs = `<p class="muted" style="margin:-8px 4px 14px">Makes another computer the same as this one: settings, look, apps and files. They talk straight to each other over your network, and nothing goes online.</p>` +
      `<div class="chips" style="padding:0 4px;margin:0 0 14px">${[['send', 'Copy from this computer'], ['get', 'Copy to this computer']].map(([k, t]) => `<button class="btn${mode === k ? ' primary' : ''}" data-k="sy_mode" data-v="${k}" aria-pressed="${mode === k}">${t}</button>`).join('')}</div>`;
    if (mode === 'get') return busy + tabs + group('', joinForm());
    const big = d.open && key && d.builds.some(b => b.key === key);
    return busy + tabs + group('', big ? `<div class="item col"><p>On the other computer, open Settings › Sync › <b>Copy to this computer</b>, pick <b>${esc(d.name)}</b> and type this key:</p><p class="code">${esc(key)}</p><div class="row" style="gap:8px"><span class="muted small grow">${d.builds.find(b => b.key === key).copying.length ? `${esc(d.builds.find(b => b.key === key).copying.join(', '))} is copying…` : 'Waiting for the other computer'}${d.addresses.length ? ` · ${esc(d.addresses.join(', '))}` : ''}</span><button class="btn ghost" data-k="sy_copy">${ic('clip')} Copy</button><button class="btn" data-k="sy_close">Close Sync</button></div></div>`
        : row('Sync with another computer', d.builds.length < d.most ? 'Makes a new backup of this computer and shows its key' : 'You have three backups. Delete one, or use one of them', `<button class="btn primary" data-k="sy_open" ${d.builds.length < d.most ? '' : 'disabled'}>Sync</button>`) + (d.open ? row('Sync is open', 'Other computers can find this one', '<button class="btn" data-k="sy_close">Close Sync</button>') : '')) +
      group(`Backups (${d.builds.length} of ${d.most})`, d.builds.map(b => `<div class="item"><span class="lbl"><span class="kbd">${esc(b.key)}</span><small>${when(b.made)} · ${b.apps} apps${b.copying.length ? ` · ${esc(b.copying.join(', '))} is copying now` : b.devices.length ? ` · on ${esc(b.devices.map(x => x.name).join(', '))}` : ''}</small></span>${b.key === key && d.open ? '' : `<button class="btn" data-k="sy_open" data-v="${esc(b.key)}">Use</button>`}<button class="btn ghost" data-k="sy_del" data-v="${esc(b.key)}" ${b.copying.length ? 'disabled title="A computer is still copying from it"' : ''}>Delete</button></div>`).join('') || row('No backups yet', 'Each one keeps your settings, look and app list as they are right now'),
        d.builds.length < d.most ? '<button class="btn" data-k="sy_make">Back up now</button>' : '') +
      `<p class="muted small" style="margin:12px 4px">Files are copied the way they are when you sync. For old versions of files, use Backup. Wi-Fi passwords and what you’re signed in to in the browser are not copied. Deleting a backup changes nothing on computers made from it.</p>`;
  },
  act: ({ err, show, render, data }) => {
    const done = r => { if (r.key) key = r.key; Object.assign(data(), r); render(); };
    const go = (action, b = {}) => api('sys/builds', { action, ...b }).then(done).catch(err), J = joinActs(render, err, done);
    return { ...J, sy_mode: m => { mode = m; render(); if (m === 'get') J.look(); }, sy_open: k => go('open', k ? { key: k } : {}), sy_make: () => go('make'), sy_close: () => go('close'), sy_copy: () => navigator.clipboard.writeText(key),
      sy_del: k => confirm('Delete this backup? Computers that were made from it stay as they are.') && go('delete', { key: k }) };
  },
  live: ['builds'],
});
