// The hero: a small, live DoodleOS desktop. It plays itself like a video (Spotlight, instant answers,
// Launchpad, Control Center, dark mode); click or type in it and it's yours to try.
(() => {
  const root = document.getElementById('demo');
  if (!root) return;
  const $ = s => root.querySelector(s), $$ = s => [...root.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const G = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    spark: '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
    bag: '<path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>',
    camera: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8.5 7l1.5-3h4l1.5 3"/><circle cx="12" cy="13.5" r="3.5"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    pencil: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
    term: '<path d="M5 8l4 4-4 4M12 17h7"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>',
    doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
    play: '<path d="M8 5.5v13l11-6.5z"/>',
    disk: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 14h.01M11 14h.01"/>',
    grid: '<rect x="4" y="4" width="6" height="6" rx="1.6"/><rect x="14" y="4" width="6" height="6" rx="1.6"/><rect x="4" y="14" width="6" height="6" rx="1.6"/><rect x="14" y="14" width="6" height="6" rx="1.6"/>',
    wifi: '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/>',
    bt: '<path d="M7 7l10 10-5 4V3l5 4L7 17"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4"/>',
    moon: '<path d="M20 13.5A8 8 0 1 1 10.5 4a6.5 6.5 0 0 0 9.5 9.5z"/>',
    shot: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/>',
    vol: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    clip: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    power: '<path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0"/>',
  };
  const svg = (k, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${G[k] || ''}</svg>`;

  const APPS = [
    { id: 'store', name: 'App Store', g: 'bag', kw: 'apps install get flathub games' },
    { id: 'calc', name: 'Calculator', g: 'calc', kw: 'math sum numbers' },
    { id: 'camera', name: 'Camera', g: 'camera', kw: 'photo webcam selfie' },
    { id: 'browser', name: 'Chromium', g: 'globe', kw: 'web browser internet chrome' },
    { id: 'files', name: 'Files', g: 'folder', kw: 'documents explorer finder folders' },
    { id: 'editor', name: 'Text Editor', g: 'pencil', kw: 'notes write text notepad' },
    { id: 'terminal', name: 'Terminal', g: 'term', kw: 'shell command console' },
    { id: 'settings', name: 'Settings', g: 'gear', sub: 'Wi-Fi, displays, sound, AI and everything else', kw: 'preferences control panel options' },
    { id: 'images', name: 'Image Viewer', g: 'image', kw: 'photos pictures gallery' },
    { id: 'papers', name: 'Papers', g: 'doc', kw: 'pdf documents reader' },
    { id: 'video', name: 'Showtime', g: 'play', kw: 'video movies player' },
    { id: 'disks', name: 'Disks', g: 'disk', kw: 'drive usb format partition' },
  ];
  const SETTINGS = [
    ['Wi-Fi', 'wifi wi-fi wireless network internet'], ['Bluetooth', 'bluetooth headphones speaker'],
    ['Appearance', 'dark light mode theme wallpaper look night'], ['Dock & Bar', 'dock bar menu'],
    ['Notifications', 'notifications do not disturb'], ['AI', 'ai gemma model assistant chat'],
    ['Displays', 'display screen brightness resolution night light monitor'], ['Sound', 'sound volume speaker microphone audio'],
    ['Battery & Power', 'battery power sleep'], ['Mouse & Trackpad', 'mouse trackpad touchpad scroll'],
    ['Keyboard', 'keyboard shortcuts language layout'], ['Date & Time', 'date time clock timezone'],
    ['Privacy & Security', 'privacy security firewall app check encryption secure boot sandbox'],
    ['Virus Protection', 'virus antivirus scan quarantine malware protection'], ['Software Update', 'update upgrade undo snapshot'],
  ];

  // ---- safe calculator for instant answers (no eval)
  function calc(src) {
    const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
    if (!/^[\d.+\-*/^%()]+$/.test(s) || !/\d/.test(s) || !/[+\-*/^%]/.test(s.replace(/^-/, ''))) return null;
    let i = 0;
    const peek = () => s[i];
    function num() {
      if (peek() === '(') { i++; const v = add(); if (s[i++] !== ')') throw 0; return v; }
      if (peek() === '-') { i++; return -num(); }
      const m = /^\d*\.?\d+/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length;
      let v = parseFloat(m[0]); if (peek() === '%') { i++; v /= 100; } return v;
    }
    function pow() { let v = num(); while (peek() === '^') { i++; v = Math.pow(v, num()); } return v; }
    function mul() { let v = pow(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const r = pow(); v = o === '*' ? v * r : v / r; } return v; }
    function add() { let v = mul(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const r = mul(); v = o === '+' ? v + r : v - r; } return v; }
    try { const v = add(); if (i !== s.length || !isFinite(v)) return null; return +v.toPrecision(12); } catch { return null; }
  }

  function search(q) {
    const t = q.trim().toLowerCase(); if (!t) return [];
    const out = [], v = calc(q);
    if (v !== null) out.push({ group: 'Instant answer', title: `${q.trim().replace(/\*/g, '×')} = ${v.toLocaleString('en-US')}`, sub: 'No AI needed', glyph: 'bolt', act: 'instant', val: v });
    const hit = (name, kw) => name.toLowerCase().startsWith(t) || name.toLowerCase().includes(' ' + t) || kw.split(' ').some(w => w.startsWith(t));
    APPS.filter(a => hit(a.name, a.kw)).slice(0, 3).forEach(a => out.push({ group: 'Apps', title: a.name, sub: a.sub || 'App', app: a, act: 'app' }));
    SETTINGS.filter(([n, kw]) => hit(n, kw)).slice(0, 2).forEach(([n]) => out.push({ group: 'Settings', title: n, sub: 'Settings', glyph: 'sun', act: 'setting' }));
    out.push({ group: 'Ask AI', title: `Ask “${q.trim()}”`, sub: 'Answered on this computer', glyph: 'spark', act: 'ai' });
    out.push({ group: 'Web', title: `Search the web for “${q.trim()}”`, sub: 'Opens your browser', glyph: 'globe', act: 'web' });
    return out;
  }

  // ---- building the screen
  const scr = $('.dm-screen'), input = $('#dm-q'), res = $('.dm-res'), spot = $('.dm-spot'), ans = $('.dm-ans');
  const lp = $('.dm-lp'), lpq = $('.dm-lpq'), grid = $('.dm-grid'), cc = $('.dm-cc'), toastEl = $('.dm-toast'), ptr = $('.dm-ptr');
  const appIcon = a => `<span class="dm-ai ic-${a.id}">${svg(a.g)}</span>`;
  $('.dm-dock').innerHTML = ['files', 'browser', 'terminal', 'settings', 'store'].map(id => APPS.find(a => a.id === id))
    .map(a => `<button class="dm-di" data-app="${a.id}" aria-label="${a.name}">${appIcon(a)}</button>`).join('') +
    `<span class="dm-sep"></span><button class="dm-di" data-open="lp" aria-label="Launchpad"><span class="dm-ai ic-lp">${svg('grid')}</span></button>`;
  grid.innerHTML = APPS.map((a, i) => `<button class="dm-la" data-app="${a.id}" data-i="${i}">${appIcon(a)}<span>${a.name}</span></button>`).join('');
  $$('.dm-la').forEach(b => b.style.setProperty('--i', b.dataset.i));
  $('.dm-qi').innerHTML = svg('search');
  $('.dm-tray').innerHTML = `<button data-open="clip" aria-label="Clipboard">${svg('clip')}</button><button data-open="spot" aria-label="Search">${svg('search')}</button>` +
    `<button data-open="cc" aria-label="Control Center">${svg('wifi')}${svg('vol')}</button><span class="dm-clock"></span>`;
  const tiles = [['wifi', 'Wi-Fi', 'Home', true], ['bt', 'Bluetooth', 'On', true], ['bell', 'Do Not Disturb', 'Off', false],
    ['moon', 'Dark mode', 'Off', false, 'dark'], ['spark', 'AI', 'Gemma 4 E4B', true], ['shot', 'Screenshot', 'Super+Shift+S', false]];
  cc.innerHTML = `<div class="dm-tiles">${tiles.map(([g, n, s, on, k]) => `<button class="dm-tile${on ? ' on' : ''}" ${k ? `data-k="${k}"` : ''}><span class="dm-ti">${svg(g)}</span><span><b>${n}</b><small>${s}</small></span></button>`).join('')}</div>` +
    `<div class="dm-snd"><b>${svg('vol')} Sound</b><div class="dm-sl"><i></i></div></div>` +
    `<div class="dm-ccb"><span>${svg('gear')} Settings</span><span>${svg('lock')}</span><span>${svg('power')}</span></div>`;
  const darkTile = $('.dm-tile[data-k=dark]');

  const clock = () => {
    const d = new Date();
    $('.dm-clock').textContent = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ' ' +
      d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };
  clock(); setInterval(clock, 20000);

  let sel = 0, items = [];
  function render(q) {
    items = search(q); sel = 0;
    ans.hidden = true;
    let g = '';
    res.innerHTML = items.map((r, i) => (r.group !== g ? `<div class="dm-grp">${esc(g = r.group)}</div>` : '') +
      `<button class="dm-it${i === 0 ? ' sel' : ''}" data-i="${i}">${r.app ? appIcon(r.app) : `<span class="dm-gl">${svg(r.glyph)}</span>`}` +
      `<span class="dm-t"><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span><kbd>Enter</kbd></button>`).join('');
    spot.classList.toggle('has', items.length > 0);
  }
  function pick(i) {
    if (!items.length) return;
    sel = (i + items.length) % items.length;
    $$('.dm-it').forEach((b, j) => b.classList.toggle('sel', j === sel));
  }
  function setDark(on) {
    scr.classList.toggle('dark', on);
    darkTile.classList.toggle('on', on); darkTile.querySelector('small').textContent = on ? 'On' : 'Off';
  }
  let toastT;
  function toast(t) { toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 2600); }
  function act(r) {
    if (!r) return;
    if (r.act === 'instant') { res.innerHTML = ''; ans.hidden = false; ans.innerHTML = `<span class="dm-badge">${svg('bolt')} Instant · no AI</span><b>${r.val.toLocaleString('en-US')}</b>`; return; }
    if (r.act === 'ai') { res.innerHTML = ''; ans.hidden = false; ans.innerHTML = `<span class="dm-badge y">${svg('spark')} AI · on this computer</span><p>On DoodleOS, the AI on your own computer answers this right here. This website can’t run it, but <a href="#ai">see how it works</a>.</p>`; return; }
    if (r.act === 'setting' && r.title === 'Appearance') { setDark(!scr.classList.contains('dark')); close(); toast(scr.classList.contains('dark') ? 'Dark mode is on' : 'Light mode is on'); return; }
    close();
    if (r.act === 'app') toast(`Opening ${r.title}…`);
    else if (r.act === 'setting') toast(`Opening Settings › ${r.title}`);
    else toast('Opening your browser…');
  }
  const open = which => {
    spot.hidden = which !== 'spot'; lp.hidden = which !== 'lp'; cc.hidden = which !== 'cc';
    scr.classList.toggle('dim', which === 'spot' || which === 'lp');
  };
  function close() { open(''); input.value = ''; res.innerHTML = ''; ans.hidden = true; spot.classList.remove('has'); lpq.value = ''; filterLp(''); }
  function filterLp(q) {
    const t = q.trim().toLowerCase();
    $$('.dm-la').forEach(b => { const a = APPS.find(x => x.id === b.dataset.app); b.classList.toggle('out', !!t && !(a.name.toLowerCase().includes(t) || a.kw.includes(t))); });
  }

  // ---- the "video": scenes that play by themselves
  let run = 0, playing = false, live = false;
  const chapters = $$('.dm-ch');
  const sleep = (ms, my) => new Promise((ok, no) => setTimeout(() => (my === run ? ok() : no(new Error('stopped'))), ms));
  async function typeIn(el, text, my, onInput) {
    for (const ch of text) { el.value += ch; onInput(el.value); await sleep(reduce ? 40 : 70 + Math.random() * 60, my); }
  }
  async function pointTo(el, my) {
    const a = scr.getBoundingClientRect(), b = el.getBoundingClientRect();
    ptr.classList.add('on');
    ptr.style.left = ((b.left + b.width * 0.55 - a.left) / a.width * 100) + '%';
    ptr.style.top = ((b.top + b.height * 0.6 - a.top) / a.height * 100) + '%';
    await sleep(reduce ? 200 : 750, my);
    ptr.classList.add('tap'); await sleep(180, my); ptr.classList.remove('tap');
  }
  const hint = async (text, my) => { const h = $('.dm-kbd'); h.innerHTML = text; h.classList.add('on'); await sleep(1100, my); h.classList.remove('on'); };

  const SCENES = [
    async my => {          // Spotlight
      await hint('<kbd>Super</kbd> + <kbd>Space</kbd>', my);
      open('spot'); await sleep(350, my);
      await typeIn(input, 'wifi', my, render); await sleep(900, my);
      pick(1); await sleep(800, my); pick(0); await sleep(700, my);
      close(); toast('Opening Settings › Wi-Fi'); await sleep(1400, my);
    },
    async my => {          // instant answers
      open('spot'); await sleep(300, my);
      await typeIn(input, '12*8', my, render); await sleep(800, my);
      act(items[0]); await sleep(1500, my);
      input.value = ''; render(''); await typeIn(input, '(250+120)*3', my, render); await sleep(700, my);
      act(items[0]); await sleep(1600, my); close(); await sleep(300, my);
    },
    async my => {          // Launchpad
      await hint('<kbd>Super</kbd> + <kbd>A</kbd>', my);
      open('lp'); lp.classList.remove('pop'); void lp.offsetWidth; lp.classList.add('pop'); await sleep(1500, my);
      await typeIn(lpq, 'cal', my, filterLp); await sleep(1300, my);
      close(); toast('Opening Calculator…'); await sleep(1200, my);
    },
    async my => {          // Control Center and dark mode
      await pointTo($('.dm-tray [data-open=cc]'), my);
      open('cc'); await sleep(900, my);
      await pointTo(darkTile, my); setDark(true); await sleep(1900, my);
      await pointTo(darkTile, my); setDark(false); await sleep(900, my);
      ptr.classList.remove('on'); close(); await sleep(700, my);
    },
  ];
  let scene = 0;
  async function play(from = scene) {
    const my = ++run; playing = true; live = false; root.classList.remove('live'); input.readOnly = lpq.readOnly = true;
    try {
      for (scene = from; ; scene = (scene + 1) % SCENES.length) {
        chapters.forEach((c, i) => { c.classList.toggle('on', i === scene); c.classList.remove('done'); if (i < scene) c.classList.add('done'); });
        close(); setDark(false); ptr.classList.remove('on');
        await SCENES[scene](my);
      }
    } catch { /* stopped */ }
  }
  function stop() { run++; playing = false; ptr.classList.remove('on'); }
  function takeOver() {
    if (live) return;
    stop(); live = true; root.classList.add('live'); input.readOnly = lpq.readOnly = false;
    chapters.forEach(c => c.classList.remove('on', 'done'));
    close(); setDark(false); ptr.classList.remove('on');      // start clean: nothing half-typed from the autoplay
  }

  // ---- trying it yourself
  input.addEventListener('input', () => { if (live) render(input.value); });
  input.addEventListener('keydown', e => {
    if (!live) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); pick(sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); pick(sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); act(items[sel]); }
    else if (e.key === 'Tab') { e.preventDefault(); if (input.value.trim()) act(items.find(r => r.act === 'ai')); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  lpq.addEventListener('input', () => { if (live) filterLp(lpq.value); });
  res.addEventListener('click', e => { const b = e.target.closest('.dm-it'); if (b && live) act(items[+b.dataset.i]); });
  scr.addEventListener('pointerdown', e => {
    const wasLive = live; takeOver();
    const o = e.target.closest('[data-open]'), app = e.target.closest('[data-app]'), tile = e.target.closest('.dm-tile');
    if (o) { e.preventDefault(); const w = o.dataset.open; if (w === 'clip') { close(); toast('Clipboard history: Super + V'); return; } open(spot.hidden === false && w === 'spot' ? '' : w); if (w === 'spot') setTimeout(() => input.focus({ preventScroll: true }), 0); if (w === 'lp') { lp.classList.remove('pop'); void lp.offsetWidth; lp.classList.add('pop'); setTimeout(() => lpq.focus({ preventScroll: true }), 0); } return; }
    if (tile) { if (!wasLive) open('cc'); if (tile === darkTile) setDark(!scr.classList.contains('dark')); else tile.classList.toggle('on'); return; }
    if (app) { const a = APPS.find(x => x.id === app.dataset.app); close(); toast(`Opening ${a.name}…`); return; }
    if (wasLive && e.target.closest('.dm-spot,.dm-lp,.dm-cc')) return;
    if (!wasLive || spot.hidden) { open('spot'); setTimeout(() => input.focus({ preventScroll: true }), 0); }
    else close();
  });
  $('.dm-try').addEventListener('click', () => { takeOver(); open('spot'); input.focus({ preventScroll: true }); });
  $('.dm-replay').addEventListener('click', () => play(0));
  chapters.forEach((c, i) => c.addEventListener('click', () => play(i)));

  // play only while it's on screen
  new IntersectionObserver(([e]) => { if (e.isIntersecting) { if (!playing && !live) play(); } else if (playing) stop(); }, { threshold: 0.35 }).observe(root);
})();
