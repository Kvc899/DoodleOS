(function(){
  // 1. Local AI Model Recommender
  const aiRoot = document.getElementById('airec');
  if (aiRoot) {
    const MODELS = {
      '8': {
        tag: 'Recommended for 8 GB RAM',
        name: 'Gemma 4 E2B',
        desc: 'Snappy, lightweight, and leaves plenty of memory free for your browser and apps. Ideal for quick Spotlight answers, spelling fixes, and email summaries.',
        dl: '3.4 GB',
        ram: '~4 GB while active',
        best: 'Fast everyday Q&A'
      },
      '16': {
        tag: 'Recommended for 12–16 GB RAM',
        name: 'Gemma 4 E4B or 12B',
        desc: 'The sweet spot for most modern laptops. Sharp writing, screen vision questions (Super + Shift + A), and solid code explanations—completely offline.',
        dl: '5.2 – 7.2 GB',
        ram: '~6–9 GB while active',
        best: 'Writing, vision & coding'
      },
      '32': {
        tag: 'Recommended for 24–32 GB RAM',
        name: 'Gemma 4 26B-A4B',
        desc: 'Mixture-of-Experts architecture: deep knowledge with surprisingly fast token speeds. Great for summarizing long PDFs and complex developer questions.',
        dl: '15 GB',
        ram: '~18 GB while active',
        best: 'Long docs & deep reasoning'
      },
      '64': {
        tag: 'Recommended for 64 GB+ RAM',
        name: 'Gemma 4 31B',
        desc: 'Maximum on-device intelligence. Full flagship reasoning right on your own desk—still unloads automatically when idle so your RAM stays free.',
        dl: '18 GB',
        ram: '~22 GB while active',
        best: 'Flagship local reasoning'
      }
    };
    const pills = Array.from(aiRoot.querySelectorAll('.airec-pill'));
    const tagEl = document.getElementById('ai-r-tag');
    const nameEl = document.getElementById('ai-r-name');
    const descEl = document.getElementById('ai-r-desc');
    const dlEl = document.getElementById('ai-r-dl');
    const ramEl = document.getElementById('ai-r-ram');
    const bestEl = document.getElementById('ai-r-best');

    function pick(k){
      const m = MODELS[k];
      if (!m) return;
      pills.forEach(p => {
        const on = p.dataset.ram === k;
        p.classList.toggle('on', on);
        p.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      tagEl.textContent = m.tag;
      nameEl.textContent = m.name;
      descEl.textContent = m.desc;
      dlEl.textContent = m.dl;
      ramEl.textContent = m.ram;
      bestEl.textContent = m.best;
    }
    pills.forEach(p => p.addEventListener('click', () => pick(p.dataset.ram)));
  }

  // 2. Interactive Keyboard Shortcuts Showcase
  const kRoot = document.getElementById('kstrip');
  if (kRoot) {
    const KEYS = {
      spot: {
        keys: ['Super', 'Space'],
        title: 'Spotlight finds anything in one breath',
        body: 'Open apps, search your files, do instant math or unit conversions, start a timer, or press Tab to ask your local AI—without touching the mouse.',
        tip: '<strong>Tip:</strong> Ctrl + Space also works if your keyboard doesn’t have a Super key.'
      },
      vision: {
        keys: ['Super', 'Shift', 'A'],
        title: 'Ask the AI about anything on your screen',
        body: 'Drag a box around an error message, a chart, or a foreign-language receipt and ask a question. Everything stays 100% on your computer.',
        tip: '<strong>Privacy:</strong> Screenshot Q&A only runs when you trigger it and never uploads images.'
      },
      clip: {
        keys: ['Super', 'V'],
        title: 'Clipboard History that respects passwords',
        body: 'See the last 200 things you copied, pin snippets you reuse, or run local AI summarize/translate on copied text. Password managers are skipped automatically.',
        tip: '<strong>Auto-clean:</strong> Clipboard items can be set to forget themselves automatically in Settings.'
      },
      print: {
        keys: ['Super', 'P'],
        title: 'Print cleanly—even from dark mode',
        body: 'Every DoodleOS app supports native printing with automatic light-paper styling, so you never waste black ink printing a dark-mode window.',
        tip: '<strong>Driverless:</strong> Works out of the box with AirPrint and IPP Everywhere printers.'
      },
      ctrl: {
        keys: ['Super', 'C'],
        title: 'Control Center in a single tap',
        body: 'Toggle Wi-Fi, Bluetooth, Dark Mode, Night Light, or Do Not Disturb without losing focus on what you’re writing.',
        tip: '<strong>Shortcuts:</strong> See all 10 everyday shortcuts in our Blog guide.'
      }
    };
    const btns = Array.from(kRoot.querySelectorAll('.kbtn'));
    const kEl = document.getElementById('kv-keys');
    const tEl = document.getElementById('kv-title');
    const bEl = document.getElementById('kv-body');
    const tipEl = document.getElementById('kv-tip');

    function show(id){
      const d = KEYS[id];
      if (!d) return;
      btns.forEach(b => {
        const on = b.dataset.k === id;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      kEl.innerHTML = d.keys.map(x => `<kbd>${x}</kbd>`).join('');
      tEl.textContent = d.title;
      bEl.textContent = d.body;
      tipEl.innerHTML = d.tip;
    }
    btns.forEach(b => b.addEventListener('click', () => show(b.dataset.k)));
  }

  // 3. Copy buttons for SHA-256 verification commands (with execCommand fallback)
  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(text); return true; } catch {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'skip';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }
  document.querySelectorAll('.chk-copy').forEach(btn => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.chk-cmd')?.querySelector('code')?.textContent?.trim() || '';
      if (!code || !(await copyText(code))) return;
      btn.textContent = 'Copied!';
      btn.classList.add('done');
      setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('done'); }, 1800);
    });
  });
})();
