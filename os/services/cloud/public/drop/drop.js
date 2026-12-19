import { randomDigits, randomCode, cleanCode, deriveShortSecretKey, openTunnel } from '/crypto.js';

const $ = id => document.getElementById(id);
const CHUNK = 64 * 1024; // 64 KB encrypted pass-through frames
let activeTunnel = null;

function parseHash() {
  const h = location.hash.slice(1).trim();
  const m = /^(\d{6})-([A-Za-z0-9]{8})$/.exec(h);
  if (m) {
    $('recvRoom').value = m[1].slice(0, 3) + ' ' + m[1].slice(3);
    $('recvSecret').value = m[2].toUpperCase().slice(0, 4) + '-' + m[2].toUpperCase().slice(4);
  }
}
parseHash();
window.addEventListener('hashchange', parseHash);

$('btnCancelSend').addEventListener('click', () => {
  activeTunnel?.close();
  activeTunnel = null;
  $('sendBox').hidden = true;
  $('btnStartSend').disabled = false;
});

$('btnStartSend').addEventListener('click', async () => {
  const file = $('dropFile').files?.[0];
  const note = ($('dropNote').value || '').trim();
  if (!file && !note) {
    $('sendBox').hidden = false;
    $('sendCodeOut').textContent = 'Pick a file or enter text first';
    return;
  }

  activeTunnel?.close();
  const room = randomDigits(6);
  const secret = randomCode(8);
  const prettyCode = `${room.slice(0, 3)} ${room.slice(3)}  ·  ${secret.slice(0, 4)}-${secret.slice(4)}`;
  const link = `${location.origin}/drop/#${room}-${secret}`;

  $('btnStartSend').disabled = true;
  $('sendBox').hidden = false;
  $('sendCodeOut').textContent = prettyCode;
  $('sendStatus').textContent = 'Deriving key & opening pass-through room…';

  $('btnCopyLink').onclick = () => {
    navigator.clipboard?.writeText(link);
    $('btnCopyLink').textContent = 'Copied!';
    setTimeout(() => { $('btnCopyLink').textContent = 'Copy secret link'; }, 1600);
  };

  const psk = await deriveShortSecretKey(room, secret, 'doodle-drop');
  activeTunnel = await openTunnel({
    path: `/v1/drop/${room}`,
    role: 'sender',
    peerRole: 'receiver',
    firstRole: 'sender',
    preSharedKey: psk,
    domain: 'doodle-drop',
    onReady: async () => {
      $('sendStatus').textContent = 'Receiver verified! Streaming encrypted chunks…';
      if (file) {
        const total = file.size;
        await activeTunnel.sendJson({ kind: 'file', name: file.name, mime: file.type || 'application/octet-stream', size: total, note });
        for (let off = 0; off < total; off += CHUNK) {
          const sliceBuf = new Uint8Array(await file.slice(off, Math.min(total, off + CHUNK)).arrayBuffer());
          await activeTunnel.sendBytes(sliceBuf);
          const pct = Math.min(100, Math.round(((off + sliceBuf.byteLength) / Math.max(1, total)) * 100));
          $('sendStatus').textContent = `Streaming ${file.name}… ${pct}%`;
        }
        await activeTunnel.sendJson({ kind: 'eof' });
      } else {
        await activeTunnel.sendJson({ kind: 'note', note });
      }
      $('sendStatus').textContent = 'Delivered end-to-end! Zero bytes left on server.';
    },
    onJson: msg => {
      if (msg.kind === 'done') {
        $('sendStatus').textContent = 'Receiver confirmed complete! Closing room.';
        activeTunnel?.close();
        $('btnStartSend').disabled = false;
      }
    },
    onClose: why => {
      if (!$('sendStatus').textContent.includes('confirmed') && !$('sendStatus').textContent.includes('Delivered')) {
        $('sendStatus').textContent = why;
      }
      $('btnStartSend').disabled = false;
    },
  });
  $('sendStatus').textContent = 'Waiting for receiver to enter the code…';
});

$('btnStartRecv').addEventListener('click', async () => {
  const room = ($('recvRoom').value || '').replace(/\D/g, '');
  const secret = cleanCode($('recvSecret').value);
  if (room.length !== 6 || secret.length !== 8) {
    $('recvStatus').textContent = 'Enter all 6 digits and 8 letters.';
    return;
  }

  $('btnStartRecv').disabled = true;
  $('recvResult').hidden = true;
  $('recvResult').replaceChildren();
  $('recvStatus').textContent = 'Verifying sender & opening encrypted stream…';

  let meta = null;
  let chunks = [];
  let received = 0;

  const psk = await deriveShortSecretKey(room, secret, 'doodle-drop');
  const tun = await openTunnel({
    path: `/v1/drop/${room}`,
    role: 'receiver',
    peerRole: 'sender',
    firstRole: 'sender',
    preSharedKey: psk,
    domain: 'doodle-drop',
    onReady: () => {
      $('recvStatus').textContent = 'Connected! Receiving encrypted stream…';
    },
    onJson: async msg => {
      if (msg.kind === 'note') {
        showNote(msg.note);
        await tun.sendJson({ kind: 'done' });
        $('recvStatus').textContent = 'Received encrypted note (zero server storage).';
        $('btnStartRecv').disabled = false;
      } else if (msg.kind === 'file') {
        meta = msg;
        chunks = [];
        received = 0;
        if (msg.note) showNote(msg.note);
      } else if (msg.kind === 'eof' && meta) {
        const blob = new Blob(chunks, { type: meta.mime });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.className = 'btn sun';
        link.href = url;
        link.download = meta.name || 'doodle-drop.bin';
        link.textContent = `Save ${meta.name} (${Math.max(1, Math.round(meta.size / 1024))} KB)`;
        $('recvResult').hidden = false;
        $('recvResult').append(link);
        link.click();
        await tun.sendJson({ kind: 'done' });
        $('recvStatus').textContent = 'File decrypted in browser! Room closed & wiped.';
        $('btnStartRecv').disabled = false;
      }
    },
    onBinary: chunk => {
      chunks.push(new Uint8Array(chunk));
      received += chunk.byteLength;
      if (meta?.size) {
        const pct = Math.min(100, Math.round((received / meta.size) * 100));
        $('recvStatus').textContent = `Decrypting ${meta.name}… ${pct}%`;
      }
    },
    onClose: why => {
      if (!$('recvStatus').textContent.includes('decrypted') && !$('recvStatus').textContent.includes('Received')) {
        $('recvStatus').textContent = why;
      }
      $('btnStartRecv').disabled = false;
    },
  });
});

function showNote(text) {
  const pre = document.createElement('pre');
  pre.className = 'cmd-block';
  pre.style.marginTop = '0';
  pre.textContent = text;
  $('recvResult').hidden = false;
  $('recvResult').append(pre);
}
