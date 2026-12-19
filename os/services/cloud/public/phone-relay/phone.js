import { derivePairingKeys, openTunnel } from '/crypto.js';

const $ = id => document.getElementById(id);
let tun = null;
let incomingFile = null;
let fileChunks = [];

$('btnPhoneConnect').addEventListener('click', async () => {
  $('phoneStatus').textContent = 'Deriving scrypt tunnel key locally…';
  $('btnPhoneConnect').disabled = true;
  tun?.close();

  try {
    const { channelId, rawKey } = await derivePairingKeys($('phoneCode').value, 'doodle-phone-relay');
    tun = await openTunnel({
      path: `/v1/phone/${channelId}`,
      role: 'phone',
      peerRole: 'computer',
      firstRole: 'computer',
      preSharedKey: rawKey,
      domain: 'doodle-phone-relay',
      onReady: async () => {
        $('phoneStatus').textContent = 'Connected end-to-end (zero server storage).';
        $('consolePanel').hidden = false;
        await tun.sendJson({ type: 'hello', from: 'Phone Browser' });
      },
      onJson: msg => {
        if (msg.type === 'hello' && msg.name) {
          $('pcName').textContent = msg.name;
        } else if (msg.type === 'clipboard') {
          $('clipText').value = msg.text || '';
          $('phoneStatus').textContent = 'Received clipboard from home computer.';
        } else if (msg.type === 'ai_reply') {
          $('aiAnswer').hidden = false;
          $('aiAnswer').textContent = msg.text || '(empty reply)';
        } else if (msg.type === 'files' && Array.isArray(msg.items)) {
          const box = $('filesOut');
          box.replaceChildren();
          for (const f of msg.items) {
            const row = document.createElement('div');
            row.className = 'app-card';
            row.style.flexDirection = 'row';
            row.style.alignItems = 'center';
            row.style.justifyContent = 'space-between';
            const span = document.createElement('span');
            span.textContent = f.name;
            const grab = document.createElement('button');
            grab.type = 'button';
            grab.className = 'dl-pill';
            grab.style.border = '0';
            grab.style.cursor = 'pointer';
            grab.textContent = 'Stream';
            grab.onclick = () => tun.sendJson({ type: 'get_file', name: f.name });
            row.append(span, grab);
            box.append(row);
          }
        } else if (msg.type === 'file_start') {
          incomingFile = msg;
          fileChunks = [];
        } else if (msg.type === 'file_end' && incomingFile) {
          const blob = new Blob(fileChunks, { type: incomingFile.mime || 'application/octet-stream' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = incomingFile.name || 'file';
          a.click();
          incomingFile = null;
          fileChunks = [];
        }
      },
      onBinary: chunk => {
        if (incomingFile) fileChunks.push(new Uint8Array(chunk));
      },
      onClose: why => {
        $('phoneStatus').textContent = why;
        $('consolePanel').hidden = true;
        $('btnPhoneConnect').disabled = false;
      },
    });
  } catch (e) {
    $('phoneStatus').textContent = e.message || 'Invalid pairing code.';
    $('btnPhoneConnect').disabled = false;
  }
});

$('btnSendClip').addEventListener('click', () => {
  const text = $('clipText').value || '';
  tun?.sendJson({ type: 'set_clipboard', text });
  $('phoneStatus').textContent = 'Sent encrypted clipboard to home PC.';
});

$('btnPullClip').addEventListener('click', () => {
  tun?.sendJson({ type: 'get_clipboard' });
});

$('btnListDesk').addEventListener('click', () => {
  tun?.sendJson({ type: 'list_files' });
});

$('btnAskAi').addEventListener('click', () => {
  const prompt = ($('aiPrompt').value || '').trim();
  if (!prompt) return;
  $('aiAnswer').hidden = false;
  $('aiAnswer').textContent = 'Thinking on your home computer…';
  tun?.sendJson({ type: 'ask_ai', prompt });
});
