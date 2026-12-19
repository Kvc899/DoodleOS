// Settings › Doodle Drop: stream a file or note end-to-end with zero cloud storage.
import { $, api, ic, esc, fmtBytes } from '../../ui/kit.js';
import { define } from './more.js';

let noteDraft = '', recvCode = '', recvKey = '';
document.addEventListener('input', e => {
  if (e.target.id === 'dp-note') noteDraft = e.target.value;
  if (e.target.id === 'dp-code') recvCode = e.target.value;
  if (e.target.id === 'dp-key') recvKey = e.target.value;
});

define('drop', {
  title: 'Doodle Drop', icon: 'cloud', after: 'nearby',
  keys: 'doodle drop send receive stream file link qr wormhole airdrop transfer encrypted pass through',
  load: () => api('sys/drop'),
  draw: (d, { row, group }) => {
    if (!d.cloud) return group('', row('Coming soon', 'Doodle Drop opens together with the DoodleOS cloud'));
    const err = d.error ? `<p class="err">${esc(d.error)}</p>` : '';
    const a = d.active;

    const activeCard = a ? group(a.way === 'send' ? 'Sending live' : 'Receiving live',
      `<div class="item col">
        <div class="row" style="gap:14px;align-items:center">
          <div class="grow">
            <p><b>${esc(a.name)}</b> ${a.size ? `<span class="muted">(${fmtBytes(a.size)})</span>` : ''}</p>
            ${a.way === 'send' ? `<p class="muted small">Open <b>${esc((d.page || '').replace(/^https?:\/\//, ''))}</b> on the other device (or scan the QR code) and enter:</p>
              <p class="code">${esc(a.code)} &nbsp; ${esc(a.secret)}</p>` : ''}
            ${a.status === 'streaming' || a.pct > 0 ? `<span class="meter" style="margin:8px 0"><i style="width:${a.pct}%"></i></span>` : ''}
            <div class="row" style="gap:8px;margin-top:8px">
              <span class="spin"></span>
              <span class="muted small grow">${a.status === 'waiting' ? 'Waiting for receiver · zero bytes stored on server' : `Streaming encrypted chunks… ${a.pct}%`}</span>
              ${a.link ? `<button class="btn" data-k="dp_copy" data-v="${esc(a.link)}">Copy secret link</button>` : ''}
              <button class="btn danger" data-k="dp_stop">Cancel</button>
            </div>
          </div>
          ${a.qr ? `<img class="qr" src="${esc(a.qr)}" alt="QR code for Doodle Drop">` : ''}
        </div>
      </div>`) : '';

    const sendCard = !a ? group('Send from this computer',
      row('Stream a file live', 'Encrypted end-to-end in memory. Nothing is saved on the server.', '<button class="btn primary" data-k="dp_pick">Choose file…</button>') +
      `<div class="item col"><label class="small muted" for="dp-note">Or beam a quick note / link</label>
        <div class="row" style="gap:8px;margin-top:6px"><input class="field grow" id="dp-note" maxlength="4000" placeholder="Paste a link or short note…" value="${esc(noteDraft)}"><button class="btn" data-k="dp_note">Send note</button></div></div>`) : '';

    const recvCard = !a ? group('Receive onto this computer',
      `<div class="item col"><p class="small muted">Type the 6 digits and 8 letters (or paste the entire <code>#</code> link into the first box):</p>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <input class="field sm" id="dp-code" placeholder="482 913 or #link" value="${esc(recvCode)}" aria-label="6-digit room or link">
          <input class="field sm" id="dp-key" placeholder="KTRX-9PWM" value="${esc(recvKey)}" aria-label="8-letter key" style="text-transform:uppercase">
          <button class="btn primary" data-k="dp_recv">Receive</button>
        </div></div>`) : '';

    const hist = d.history?.length ? group('Recent in this session',
      d.history.map(h => `<div class="item"><span class="sq">${ic(h.way === 'recv' ? 'download' : 'cloud')}</span>
        <span class="lbl"><b>${esc(h.name)}</b><small>${h.way === 'recv' ? 'Saved in Downloads' : 'Delivered end-to-end'}${h.size ? ` · ${fmtBytes(h.size)}` : ''}</small>
        ${h.note ? `<pre>${esc(h.note)}</pre>` : ''}</span>
        ${h.way === 'recv' && h.path ? `<button class="btn" data-k="dp_open" data-v="${esc(h.path)}">Open</button>` : ''}</div>`).join('') +
      row('', '', '<button class="btn ghost small" data-k="dp_clear">Clear list</button>')) : '';

    return err + activeCard + sendCard + recvCard + hist +
      `<p class="muted small" style="margin:12px 4px">Tip: You can also right-click any file in <b>Files › Scripts › Send with Doodle Drop</b>.</p>`;
  },
  act: ({ sys, err, show }) => ({
    dp_pick: () => api('sys/drop', { action: 'send' }).then(show).catch(e => /No file picked/.test(e.message) || err(e)),
    dp_note: () => {
      const t = ($('#dp-note')?.value || '').trim();
      if (!t) return;
      api('sys/drop', { action: 'send', note: t }).then(() => { noteDraft = ''; show(true); }).catch(err);
    },
    dp_recv: () => {
      recvCode = $('#dp-code')?.value || '';
      recvKey = $('#dp-key')?.value || '';
      api('sys/drop', { action: 'receive', code: recvCode, secret: recvKey }).then(() => { recvCode = ''; recvKey = ''; show(true); }).catch(err);
    },
    dp_stop: () => sys('drop', 'stop'),
    dp_clear: () => sys('drop', 'clear'),
    dp_copy: link => navigator.clipboard?.writeText(link),
    dp_open: path => api('open', { path }).catch(err),
  }),
  live: ['drop'],
});
