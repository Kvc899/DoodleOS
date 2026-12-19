import { derivePairingKeys, sealJson } from '/crypto.js';

const $ = id => document.getElementById(id);

$('btnSendLock').addEventListener('click', async () => {
  $('lockStatus').textContent = 'Deriving emergency key locally & sealing lock signal…';
  $('btnSendLock').disabled = true;

  try {
    const { channelId, rawKey } = await derivePairingKeys($('lockCode').value, 'doodle-remote-lock');
    const message = ($('lockNote').value || '').trim().slice(0, 160);
    const sealed = await sealJson(rawKey, 'lock', {
      do: 'lock',
      message,
      at: Math.floor(Date.now() / 1000),
    });

    const res = await fetch(`/v1/lock/${channelId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: sealed }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || 'HTTP ' + res.status);

    $('lockStatus').textContent = out.delivered === 'live'
      ? 'Delivered live! Your DoodleOS computer locked immediately and wiped the signal.'
      : 'Armed! The encrypted signal will lock your laptop the instant it wakes onto Wi-Fi (and self-destructs on delivery).';
  } catch (e) {
    $('lockStatus').textContent = e.message || 'Could not send lock signal.';
  } finally {
    $('btnSendLock').disabled = false;
  }
});
