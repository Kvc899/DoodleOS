// Browser side of DoodleOS Family (100% compatible with os/services/family/doodle-family code_keys + seal/unseal)
import { derivePairingKeys, sealJson, unsealJson } from '/crypto.js';

const $ = id => document.getElementById(id);
let session = null; // { box, key }

async function loadState() {
  if (!session) return;
  const res = await fetch(`/v1/box/${session.box}/child`);
  if (!res.ok) {
    throw new Error(res.status === 404 ? 'No mailbox found for that code. Check the 20-character code on the parent computer.' : 'Could not reach mailbox.');
  }
  const { letters } = await res.json();
  let latest = null;
  for (const item of letters) {
    try {
      const d = await unsealJson(session.key, 'child', item.data);
      if (!latest || d.at >= latest.at) latest = d;
    } catch {}
  }

  $('famPanel').hidden = false;
  if (!latest || !latest.state) {
    $('childTitle').textContent = 'Paired Mailbox Ready';
    $('childStats').textContent = 'No status letter arrived yet — you can already send bonus time or limits below.';
    return;
  }

  const st = latest.state;
  const childName = st.name || st.full || st.user || 'Child’s DoodleOS';
  $('childTitle').textContent = childName;
  const used = Math.round(st.used || 0);
  const left = st.left != null ? Math.max(0, Math.round(st.left)) + ' min left today' : 'Limits active';
  $('childStats').textContent = `Used ${used} min today · ${left}`;
  if (st.cfg?.daily?.mon != null) $('limitMins').value = st.cfg.daily.mon;
  else if (st.weekday) $('limitMins').value = st.weekday;
  if (st.cfg?.bed?.from) $('bedStart').value = st.cfg.bed.from;
  else if (st.bed?.[0]) $('bedStart').value = st.bed[0];

  const asksBox = $('asksBox');
  asksBox.replaceChildren();
  const openAsks = (st.asks || []).filter(a => a.state === 'open');
  for (const a of openAsks) {
    const row = document.createElement('div');
    row.className = 'app-card';
    const label = document.createElement('div');
    label.textContent = a.kind === 'app' ? `${childName} wants to open ${a.name || a.app}` : `${childName} asked for more screen time`;
    const btns = document.createElement('div');
    btns.className = 'actions';
    btns.style.justifyContent = 'flex-start';

    const yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'dl-pill';
    yes.style.border = '0';
    yes.style.cursor = 'pointer';
    yes.textContent = a.kind === 'app' ? 'Allow app' : 'Approve +30 min';
    yes.onclick = () => sendParentLetter({ do: 'answer', id: a.id, yes: true, minutes: 30 }, 'Approved request!');

    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'dl-pill';
    no.style.border = '0';
    no.style.cursor = 'pointer';
    no.style.background = 'var(--card2)';
    no.style.color = 'var(--ink)';
    no.textContent = 'Not now';
    no.onclick = () => sendParentLetter({ do: 'answer', id: a.id, yes: false, minutes: 0 }, 'Declined request.');

    btns.append(yes, no);
    row.append(label, btns);
    asksBox.append(row);
  }
}

async function sendParentLetter(payload, okText) {
  if (!session) return;
  $('actionMsg').textContent = 'Encrypting & sending…';
  try {
    const sealed = await sealJson(session.key, 'parent', { ...payload, at: Date.now() / 1000 });
    const res = await fetch(`/v1/box/${session.box}/parent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: sealed }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    $('actionMsg').textContent = okText;
  } catch (e) {
    $('actionMsg').textContent = e.message || 'Could not send encrypted letter.';
  }
}

$('btnFamOpen').addEventListener('click', async () => {
  $('famStatus').textContent = 'Deriving scrypt key locally (code stays in your browser)…';
  $('btnFamOpen').disabled = true;
  try {
    const { channelId, rawKey } = await derivePairingKeys($('famCode').value, 'doodle-family');
    session = { box: channelId, key: rawKey };
    await loadState();
    $('famStatus').textContent = 'Unlocked end-to-end.';
  } catch (e) {
    $('famStatus').textContent = e.message || 'Invalid code.';
    $('famPanel').hidden = true;
  } finally {
    $('btnFamOpen').disabled = false;
  }
});

document.querySelectorAll('[data-more]').forEach(btn => {
  btn.addEventListener('click', () => {
    const mins = Number(btn.getAttribute('data-more'));
    sendParentLetter({ do: 'more', minutes: mins }, `Sent +${mins} minutes (locked end-to-end).`);
  });
});

$('btnSavePatch').addEventListener('click', () => {
  const mins = Math.max(15, Math.min(720, Number($('limitMins').value) || 120));
  const wknd = Math.min(720, mins + 60);
  const bed = $('bedStart').value || '21:00';
  sendParentLetter(
    {
      do: 'set',
      patch: {
        on: true,
        daily: { mon: mins, tue: mins, wed: mins, thu: mins, fri: mins, sat: wknd, sun: wknd },
        bed: { on: true, from: bed, to: '07:00' },
      },
    },
    'Updated daily screen-time limit & bedtime!'
  );
});
