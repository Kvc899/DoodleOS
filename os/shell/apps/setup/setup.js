// First-login setup: network → look → AI model → privacy → tips. Every step works offline: the internet and
// the AI are both optional ("Not now" leaves the AI off; Settings › AI adds it later). A chosen model only
// has to be started here; it keeps downloading in the background afterwards.
import { $, $$, api, on, ic, esc, fmtBytes, followLook, host, SHOT } from '../../ui/kit.js';
followLook();

const STEPS = ['hello', 'network', 'look', 'ai', 'privacy', 'tips'];
let at = 0, wifi = null, models = null, look = null, ai = null, clip = null, user = '', choice = null, picked = false, openPw = -1;

const bars = s => `<span class="bars">${[20, 45, 70, 90].map((t, i) => `<i class="${s >= t ? 'f' : ''}" style="height:${4 + i * 3}px"></i>`).join('')}</span>`;
const sw = (k, on) => `<input type="checkbox" class="switch" data-k="${k}" ${on ? 'checked' : ''} aria-label="${k}">`;
const online = () => wifi && (wifi.online || (wifi.connections || []).some(c => c.type === 'Wired'));
const started = () => models && models.models.some(m => m.installed || (m.job && ['downloading', 'verifying', 'done'].includes(m.job.state)));
// No AI: "Not now" was picked here, or (Setup reopened later) the AI is switched off and no model was started.
const noAI = () => (choice === 'none' || (choice == null && ai?.enabled === false)) && !started();
const WP = { glow: 'radial-gradient(70% 70% at 85% 10%,#F5E636aa,transparent 62%),radial-gradient(60% 60% at 5% 100%,#FFF8A8,transparent 60%),#F2F1E6',
  sunrise: 'linear-gradient(170deg,#FFF8A8,#F2F1E6 55%)', dots: 'radial-gradient(circle at 1px 1px,rgba(64,58,27,.18) 1.2px,transparent 0) 0 0/10px 10px,#F2F1E6', plain: '#F2F1E6' };

const VIEW = {
  hello: () => `<div class="step hello"><div class="sun">${ic('sun')}</div><h1>Welcome${user ? `, ${esc(user)}` : ''}</h1>
    <p class="lead">A few quick choices and your computer is ready. It takes about a minute.</p></div>`,

  network: () => {
    if (!wifi) return `<h1>Get online</h1><p class="lead"><span class="spin"></span> Looking for networks…</p>`;
    if (online()) return `<h1>You’re online</h1><p class="lead">${wifi.networks?.find(n => n.connected) ? `Connected to ${esc(wifi.networks.find(n => n.connected).ssid)}.` : 'Connected with a cable.'} You’re all set.</p>`;
    return `<h1>Get online</h1><p class="lead">For updates, apps and the optional AI. You can skip this and connect any time from the top bar.</p>` +
      (!wifi.available ? `<div class="group"><div class="item"><span class="lbl">No Wi-Fi found<small>Plug in a network cable. This page updates by itself.</small></span></div></div>` :
      wifi.on === false ? `<div class="group"><div class="item"><span class="lbl">Wi-Fi is off<small>Turn it on to see networks near you, or plug in a cable.</small></span><button class="btn" data-wifi-on>Turn on</button></div></div>` :
      `<div class="group netlist">${(wifi.networks || []).map((n, i) => `<div class="item"><span class="lbl">${esc(n.ssid)}</span>${n.secure ? ic('lock') : ''}${bars(n.signal)}
        <button class="btn" data-join="${i}">Join</button></div><div class="pw${openPw === i ? ' on' : ''}" id="pw${i}"><input class="field" type="password" placeholder="Password" id="pwi${i}" aria-label="Password for ${esc(n.ssid)}"><button class="btn primary" data-go="${i}">Join</button></div>`).join('') ||
        '<div class="item"><span class="lbl"><span class="spin"></span> Looking for networks…</span></div>'}</div>`) + '<p class="err" id="neterr"></p>';
  },

  look: () => `<h1>Choose your look</h1><p class="lead">You can change this any time in Settings.</p>
    <div class="themes" role="radiogroup" aria-label="Style">${[['light', 'Light', '#F2F1E6', '#ffffff', '#403A1B'], ['dark', 'Dark', '#1C1A0C', '#2d2914', '#F2F1E6'], ['auto', 'Auto', 'linear-gradient(90deg,#F2F1E6 50%,#1C1A0C 50%)', 'linear-gradient(90deg,#fff 50%,#2d2914 50%)', '#F5E636']].map(([v, t, bg, win, bar]) =>
      `<button class="theme" role="radio" data-theme-pick="${v}" aria-checked="${look.theme === v}"><div class="pv" style="background:${bg}"><i style="background:${win}"></i><b style="background:${bar};opacity:.85"></b></div>${t}${v === 'auto' ? '<div class="muted small">Dark from 7 pm</div>' : ''}</button>`).join('')}</div>
    <div class="gtitle" style="margin-top:22px">Wallpaper</div><div class="wps" role="radiogroup" aria-label="Wallpaper">${Object.entries(WP).map(([k, bg]) => `<button role="radio" aria-label="${k}" data-wp="${k}" aria-checked="${look.wallpaper === k}" style="background:${bg}"></button>`).join('')}</div>`,

  ai: () => {
    if (!models || !wifi) return `<h1>Your built-in AI</h1><p class="lead"><span class="spin"></span></p>`;
    const have = models.models.some(m => m.installed), canGet = online() || have;
    // Until the person picks, the suggestion follows the connection: the best model when online, "Not now" when not.
    if (!picked) choice = models.models.find(m => m.installed)?.id || (online() && models.recommended) || 'none';
    const going = models.models.find(m => m.job && ['downloading', 'verifying'].includes(m.job.state));
    const j = going?.job, pct = j && j.total ? Math.round(100 * j.done / j.total) : 0;
    return `<h1>Your built-in AI</h1><p class="lead">It runs entirely on this computer, so nothing you ask leaves it. It’s optional: pick a model, or add one later.</p>
      <div class="choices" role="radiogroup" aria-label="Model">${models.models.map(m => `<button class="choice" role="radio" data-m="${m.id}" aria-checked="${choice === m.id}" ${going || !(m.installed || online()) ? 'disabled' : ''}><span class="radio"></span>
        <span class="lbl"><b>${m.name}</b> ${m.id === models.recommended ? '<span class="badge y">Best for this computer</span>' : ''}${m.installed ? ' <span class="badge o">Downloaded</span>' : ''}
        <small>${m.desc} ${m.installed ? '' : `${fmtBytes(m.size)} download.`}${!m.fits ? ' <b>Probably too big for this computer.</b>' : ''}</small></span></button>`).join('')}
        <button class="choice" role="radio" data-m="none" aria-checked="${choice === 'none'}" ${going ? 'disabled' : ''}><span class="radio"></span>
          <span class="lbl"><b>Not now</b><small>Use DoodleOS without the AI. Search, maths, timers and everything else still work. Add it any time in Settings › AI.</small></span></button></div>
      ${going ? `<div class="dl"><div class="row"><b>Downloading ${going.name}</b><span class="grow"></span><span class="muted small">${j.state === 'verifying' ? 'Checking…' : `${pct}% · ${fmtBytes(j.done)} of ${fmtBytes(j.total)}`}</span></div><div class="meter" style="margin-top:8px"><i style="width:${pct}%"></i></div>
        <div class="muted small" style="margin-top:6px">You can continue. It keeps downloading in the background, and the AI turns on by itself when it’s ready.</div></div>` : ''}
      ${!canGet ? `<p class="muted small" style="margin-top:12px">You’re offline, so a model can’t download now. Continue without it and add one later in Settings › AI, or go back to “Get online”.</p>` : ''}
      ${models.models.find(m => m.job?.state === 'error') ? `<p class="err">${esc(models.models.find(m => m.job?.state === 'error').job.error)}. Try again.</p>` : ''}`;
  },

  privacy: () => `<h1>Your privacy</h1><p class="lead">Everything below stays on this computer. Nothing is sent to us or anyone else.</p>
    <div class="group">
      <div class="item"><span class="lbl">Clipboard history<small>Remembers what you copy so you can paste it again with Super + V. Skips passwords.</small></span>${sw('clip', clip.enabled)}</div>
      ${noAI() ? '' : `<div class="item"><span class="lbl">Let the AI see screenshots you share<small>Only when you choose to ask about your screen. Downloads a small extra part.</small></span>${sw('vision', ai.vision)}</div>
      <div class="item"><span class="lbl">Let apps use the AI<small>Apps can ask the on-device model for help, like summarising a document.</small></span>${sw('apps', ai.apps_may_use_ai)}</div>`}
    </div>
    <p class="muted small" style="margin-top:14px">Programs made for Windows or Mac always ask before they can use your files, the internet or your camera.</p>`,

  tips: () => `<h1>You’re all set</h1><p class="lead">A few things worth knowing:</p><div class="tips">
    <div class="tip"><span class="k"><kbd>Super</kbd><kbd>Space</kbd></span><b>${noAI() ? 'Search' : 'Search and ask'}</b><small>Find apps, files and settings, do quick maths${noAI() ? ', convert units or set a timer.' : ', or ask the AI anything.'}</small></div>
    <div class="tip"><span class="k"><kbd>Super</kbd><kbd>A</kbd></span><b>All your apps</b><small>Every app in one place. Right-click one to keep it in the Dock.</small></div>
    <div class="tip"><span class="k"><kbd>Super</kbd><kbd>V</kbd></span><b>Clipboard history</b><small>Paste anything you copied before${noAI() ? '.' : ', or have the AI fix or translate it.'}</small></div>
    ${noAI() ? `<div class="tip"><span class="k">${ic('ai')}</span><b>Add the AI later</b><small>Settings › AI downloads a model whenever you’re ready. It runs on this computer only.</small></div>`
      : `<div class="tip"><span class="k"><kbd>Super</kbd><kbd>Shift</kbd><kbd>A</kbd></span><b>Ask about your screen</b><small>Select part of the screen and ask the AI about it.</small></div>`}</div>`,
};

function draw() {
  const s = STEPS[at];
  $('#dots').innerHTML = STEPS.map((_, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('');
  const keep = document.activeElement?.id, val = keep && $('#' + keep)?.value;
  $('#step').className = 'step' + (s === 'hello' ? ' hello' : '');
  $('#step').innerHTML = VIEW[s]();
  if (keep && $('#' + keep)) { $('#' + keep).value = val; $('#' + keep).focus(); }
  $('#back').classList.toggle('hidden', at === 0);
  const next = $('#next');
  next.textContent = { hello: 'Get started', tips: 'Start using my computer', network: online() ? 'Continue' : 'Skip for now',
    ai: started() ? 'Continue' : choice === 'none' ? 'Continue without AI' : 'Download and continue' }[s] || 'Continue';
  next.disabled = s === 'ai' && (!models || !wifi || (!started() && choice !== 'none' && !online()));
  const pick = models?.models.find(m => m.id === choice);
  $('#hint').textContent = s === 'ai' && !started() && pick ? fmtBytes(pick.size) : '';
}

async function go(d) {
  const s = STEPS[at];
  if (d > 0 && s === 'ai' && !started()) {
    $('#next').disabled = true;
    try {
      if (choice === 'none') ai = await api('settings/ai', { enabled: false });      // no "Ask AI" anywhere until it's added
      else {
        ai = await api('settings/ai', { enabled: true });
        models = await api('models', { action: 'download', id: choice, activate: true });
        if (!started()) models = await api('models');
      }
    } catch (e) { $('#hint').textContent = e.message; $('#next').disabled = false; return; }
  }
  if (d > 0 && s === 'tips') {
    await api('setup/done', {});
    return host({ type: 'close' });
  }
  at = Math.max(0, Math.min(STEPS.length - 1, at + d));
  if (STEPS[at] === 'network' && d > 0 && online() && !SHOT) { /* still show it briefly so people know they're connected */ }
  draw();
  $('#next').focus();
}

// ---------------------------------------------------------------- events
$('#next').onclick = () => go(1);
$('#back').onclick = () => go(-1);
$('#step').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.join != null) {
    const i = +t.dataset.join, n = wifi.networks[i];
    if (n.secure && !n.saved) { openPw = i; draw(); $('#pwi' + i).focus(); return; }
    t.innerHTML = '<span class="spin"></span>';
    wifi = await api('sys/wifi', { action: 'connect', ssid: n.ssid }).catch(err => (($('#neterr').textContent = err.message), wifi));
    draw();
  }
  if (t.dataset.go != null) {
    const i = +t.dataset.go; t.innerHTML = '<span class="spin"></span>';
    try { wifi = await api('sys/wifi', { action: 'connect', ssid: wifi.networks[i].ssid, password: $('#pwi' + i).value }); openPw = -1; draw(); }
    catch (err) { draw(); $('#neterr').textContent = 'Couldn’t join. Check the password and try again.'; }
  }
  if (t.dataset.wifiOn != null) {
    t.innerHTML = '<span class="spin"></span>';
    wifi = await api('sys/wifi', { action: 'toggle', on: true }).catch(err => (($('#neterr').textContent = err.message), wifi));
    draw();
  }
  if (t.dataset.themePick) { look = await api('settings/look', { theme: t.dataset.themePick }); draw(); }
  if (t.dataset.wp) { look = await api('settings/look', { wallpaper: t.dataset.wp }); draw(); }
  if (t.dataset.m) { choice = t.dataset.m; picked = true; draw(); }
});
$('#step').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id?.startsWith('pwi')) $(`[data-go="${e.target.id.slice(3)}"]`).click(); });
$('#step').addEventListener('change', e => {
  const k = e.target.dataset.k, v = e.target.checked;
  if (k === 'clip') api('settings/clipboard', { enabled: v }).then(x => (clip = x));
  if (k === 'vision') api('settings/ai', { vision: v }).then(x => (ai = x));
  if (k === 'apps') api('settings/ai', { apps_may_use_ai: v }).then(x => (ai = x));
});
addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === document.body) go(1); });

on('model', d => { const m = models?.models.find(x => x.id === d.id); if (m) { m.job = d.job; if (STEPS[at] === 'ai') draw(); } });
on('models', async () => { models = await api('models'); if (STEPS[at] === 'ai') draw(); });
on('sys', async d => { if (d.section === 'wifi') { wifi = await api('sys/wifi'); if (STEPS[at] === 'network') draw(); } });

// Re-scan for networks while the network step is showing and we're offline.
setInterval(async () => { if (STEPS[at] === 'network' && !online() && openPw < 0) { wifi = await api('sys/wifi').catch(() => wifi); draw(); } }, 5000);

// Draw straight away; each piece of information fills in when it arrives (some system tools are slow on first use).
look = {}; ai = {}; clip = {};
{
  const want = new URLSearchParams(location.search).get('step');
  if (want && STEPS.includes(want)) at = STEPS.indexOf(want);
}
draw(); $('#next').focus();
host({ type: 'ready', title: 'Welcome' });
const fill = (path, set, steps) => api(path).then(v => { set(v); if (steps.includes(STEPS[at])) draw(); }).catch(() => {});
fill('setup', v => { user = v.name || ''; }, ['hello']);
fill('settings/look', v => { look = v; }, ['look']);
fill('settings/ai', v => { ai = v; }, ['privacy', 'tips']);
fill('settings/clipboard', v => { clip = v; }, ['privacy']);
fill('models', v => { models = v; }, ['ai', 'privacy', 'tips']).then(() => { if (!models) { models = { models: [], recommended: null }; choice = 'none'; if (STEPS[at] === 'ai') draw(); } });
api('sys/wifi').then(v => { wifi = v; }).catch(() => { wifi = { available: false, networks: [] }; }).then(() => { if (['network', 'ai'].includes(STEPS[at])) draw(); });

