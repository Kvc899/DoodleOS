// DoodleOS Developers: the small interactive pieces. The page reads fine without this file.
(() => {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---- page basics: top bar, scroll progress, reveal, tilt, copy, tabs
  const top = $('#top'), sp = $('.sp');
  const onScroll = () => {
    top.classList.toggle('scrolled', scrollY > 8);
    sp.style.setProperty('--sp', Math.min(1, scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)).toFixed(4));
  };
  addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll); onScroll();
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -40px 0px' });
    $$('.rv').forEach(el => io.observe(el));
  } else $$('.rv').forEach(el => el.classList.add('in'));
  if (matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) {
    $$('.tilt').forEach(el => {
      el.addEventListener('pointermove', e => {
        const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        el.style.rotate = `${-y} ${x} 0 ${(Math.hypot(x, y) * 8).toFixed(2)}deg`;
        el.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%'); el.style.setProperty('--my', ((y + 0.5) * 100).toFixed(1) + '%');
      });
      el.addEventListener('pointerleave', () => { el.style.rotate = ''; });
    });
  }
  const copyText = async (b, text) => {
    const label = b.getAttribute('aria-label');
    try { await navigator.clipboard.writeText(text); } catch { return false; }
    b.classList.add('done'); if (label) b.setAttribute('aria-label', 'Copied');
    setTimeout(() => { b.classList.remove('done'); if (label) b.setAttribute('aria-label', label); }, 1600);
    return true;
  };
  $$('.copy').forEach(b => b.addEventListener('click', () => {
    const src = $('#' + b.dataset.copy);
    copyText(b, [...src.childNodes].filter(n => n.nodeType === 3 || n.tagName !== 'BUTTON').map(n => n.textContent).join('')
      .split('\n').map(l => l.replace(/\s+#.*$/, '').trimEnd()).join('\n').trim());
  }));
  if (/Win/.test(navigator.platform)) setTimeout(() => $('#t-sdk-win').click());   // the install line for this computer
  $$('[role=tablist]').forEach(list => {
    const tabs = $$('[role=tab]', list);
    const show = t => tabs.forEach(x => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $('#' + x.getAttribute('aria-controls')).hidden = !on; });
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => show(t));
      t.addEventListener('keydown', e => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; show(n); n.focus(); e.preventDefault(); }
      });
    });
  });

  // ---- the hero film: new → run → the AI asks → pack. Real doodle-sdk output.
  const film = $('#film');
  if (film) {
    const out = $('.fl-out', film), res = $('.fl-res', film), chs = $$('.fl-chs span', film);
    const BULLETS = ['The trip moves from Friday to Monday.', 'Buses leave at 8:15: arrive by 8, with a packed lunch and a rain jacket.', 'Permission slips are due Thursday.'];
    const SCRIPT = [
      { ch: 0, cmd: 'doodle-sdk new summarize --template ai', out: ['Made Summarize in summarize/', '  Try it:      doodle-sdk run summarize', '  Package it:  doodle-sdk keygen   (once), then  doodle-sdk pack summarize'] },
      { ch: 1, cmd: 'doodle-sdk run summarize', out: [], then: 'app' },
      { ch: 3, cmd: 'doodle-sdk keygen', out: ['Your developer key: ~/.config/doodle/developer/signing-key.pem', 'Fingerprint: 2752 1AF8 25F8 3DCF   (people see this when they install your apps)', 'Back it up somewhere safe. Updates to your apps must be signed with this same key.'] },
      { ch: 3, cmd: 'doodle-sdk pack summarize', out: ['~/com.example.Summarize-1.0.doodle  (Summarize 1.0, signed by 2752 1AF8 25F8 3DCF)', 'Optional: doodle-sdk notarize ~/com.example.Summarize-1.0.doodle   adds a Doodle Signature, so it opens without the extra step.'], then: 'pack' },
    ];
    let run = 0, playing = false, html = '';
    const sleep = (ms, my) => new Promise((ok, no) => setTimeout(() => (my === run ? ok() : no(new Error('stopped'))), ms));
    const paint = (cursor = true) => { out.innerHTML = html + (cursor ? '<span class="cur"></span>' : ''); out.scrollTop = out.scrollHeight; };
    const chapter = i => chs.forEach((c, j) => { c.classList.toggle('on', j === i); c.classList.toggle('done', j < i); });
    const reset = () => { html = ''; paint(); res.innerHTML = ''; film.className = 'film'; chapter(-1); };
    async function app(my) {
      film.classList.add('p-run'); await sleep(1200, my);
      chapter(2); film.classList.add('p-press'); await sleep(200, my); film.classList.remove('p-press'); await sleep(250, my);
      film.classList.add('p-ask'); await sleep(1700, my);
      film.classList.add('p-allow'); await sleep(350, my); film.classList.remove('p-ask', 'p-allow'); await sleep(400, my);
      for (const b of BULLETS) {
        const li = document.createElement('li'); res.append(li);
        for (const w of b.split(/(\s+)/)) { li.textContent += w; if (w.trim()) await sleep(55, my); }
        await sleep(120, my);
      }
      await sleep(1300, my);
    }
    async function play() {
      const my = ++run; playing = true;
      try {
        for (;;) {
          reset(); await sleep(500, my);
          for (const step of SCRIPT) {
            chapter(step.ch);
            html += '<span class="p">$</span> '; paint();
            for (const c of step.cmd) { html += esc(c); paint(); await sleep(38 + Math.random() * 40, my); }
            html += '\n'; paint(); await sleep(350, my);
            for (const l of step.out) { html += `<span class="${l.startsWith('Made') || l.startsWith('~/') ? 'g' : 'o'}">${esc(l)}</span>\n`; paint(); await sleep(140, my); }
            await sleep(500, my);
            if (step.then === 'app') await app(my);
            if (step.then === 'pack') { film.classList.add('p-pack'); chapter(4); await sleep(4200, my); }
          }
        }
      } catch { /* stopped */ }
    }
    const stop = () => { run++; playing = false; };
    if (reduce) {
      html = SCRIPT.map(s => `<span class="p">$</span> ${esc(s.cmd)}\n` + s.out.map(l => `<span class="o">${esc(l)}</span>\n`).join('')).join('');
      paint(false); res.innerHTML = BULLETS.map(b => `<li>${esc(b)}</li>`).join(''); film.classList.add('p-run', 'p-pack'); chapter(4);
    } else {
      new IntersectionObserver(([e]) => { if (e.isIntersecting) { if (!playing) play(); } else if (playing) stop(); }, { threshold: 0.25 }).observe(film);
      document.addEventListener('visibilitychange', () => { if (document.hidden && playing) stop(); });
    }
  }

  // ---- inside a .doodle file: a real package, and what changing one byte does
  const pkgEl = $('#pkg'), P = window.DOODLE_PKG;
  if (pkgEl && P) {
    const code = $('.pkg-code', pkgEl), title = $('.pkg-title', pkgEl), verdict = $('.pkg-verdict', pkgEl), tamperBtn = $('.pkg-tamper', pkgEl);
    const T = P.tamper, short = h => h.slice(0, 8) + '…' + h.slice(-4);
    let cur = 'CONTENTS', tampered = false;
    function view() {
      $$('button', pkgEl).forEach(b => { if (b.dataset.f) { b.classList.toggle('on', b.dataset.f === cur); b.setAttribute('aria-pressed', b.dataset.f === cur); } });
      $('[data-f="app.js"]', pkgEl).classList.toggle('bad', tampered);
      let h = '';
      if (cur === 'CONTENTS') {
        title.textContent = 'META-INF/CONTENTS';
        h = '<span class="cm"># sha256, size and path of every file. The developer signs this list.</span>\n' +
          P.contents.trimEnd().split('\n').map(l => tampered && l.endsWith(' ' + T.file) ? `<mark>${esc(l)}</mark>\n<span class="cm">#  ↳ the app.js inside now hashes to ${T.sha}</span>` : esc(l)).join('\n');
      } else if (cur === 'SIGNATURE') {
        title.textContent = 'META-INF/SIGNATURE';
        h = '<span class="cm"># Ed25519, over CONTENTS. "key" is the developer key (fingerprint 2752 1AF8 25F8 3DCF).</span>\n' + esc(P.signature) +
          (tampered ? '\n\n<span class="cm"># Still a valid signature of CONTENTS. But CONTENTS no longer matches app.js.</span>' : '');
      } else if (cur === 'NOTARY') {
        title.textContent = 'META-INF/NOTARY';
        h = '<span class="cm"># Not in this file yet: doodle-sdk notarize adds META-INF/NOTARY and NOTARY.sig.\n# The ticket names the exact package by the SHA-256 of CONTENTS:</span>\n' +
          `<mark class="ok">${P.contentsSha}</mark>` + (tampered ? '\n<span class="cm"># A changed app.js means a different package: the ticket would no longer count.</span>' : '');
      } else {
        title.textContent = cur;
        let t = esc(P.files[cur]);
        if (cur === T.file && tampered) t = t.replace(esc(T.from), `<mark>${esc(T.to)}</mark>`);
        h = t;
      }
      code.innerHTML = h;
      if (cur === T.file && tampered) { const m = $('mark', code); if (m) code.scrollTop = m.offsetTop - 80; } else code.scrollTop = 0;
      verdict.className = 'pkg-verdict' + (tampered ? ' bad' : '');
      verdict.innerHTML = tampered
        ? `<div>Install refused: app.js doesn’t match what was signed.<small>Expected ${short(P.contents.split('\n')[0].split(' ')[0])}, found ${short(T.sha)}. The install stops and nothing is installed.</small></div>`
        : '<div>Signature valid. All 5 files match CONTENTS.<small>Checked on the computer, offline, before anything is installed.</small></div>';
    }
    $$('button[data-f]', pkgEl).forEach(b => b.addEventListener('click', () => { cur = b.dataset.f; view(); }));
    tamperBtn.addEventListener('click', () => {
      tampered = !tampered; tamperBtn.textContent = tampered ? 'Undo the change' : 'Change one byte in app.js';
      if (tampered && cur !== 'CONTENTS') cur = T.file;
      view();
    });
    view();
  }

  // ---- doodle.json, live: permissions in, install sheet out (the same words DoodleOS uses)
  const man = $('#man');
  if (man) {
    const ORDER = ['network', 'ai', 'files', 'notifications', 'camera', 'microphone', 'clipboard'];
    const WORDS = { network: 'Connect to the internet', ai: 'Use the AI on this computer', files: 'Open and save files you choose', camera: 'Use the camera',
      microphone: 'Use the microphone', notifications: 'Send notifications', clipboard: 'Read what you copy' };
    const PURPOSE = { network: 'Sync your summaries between your devices', ai: 'Summarize the text you paste, on this computer', files: 'Open the documents you want summarized',
      notifications: 'Tell you when a long summary is ready', camera: 'Read text from a photo of a page', microphone: 'Summarize what you say', clipboard: 'Summarize what you copied, when you press Paste' };
    const ASKS = new Set(['camera', 'microphone', 'notifications', 'clipboard', 'ai']);
    const json = $('.man-json', man), perms = $('.sh-perms', man), priv = $('.sh-priv', man), sig = $('.sh-sig', man), inst = $('.sh-inst', man);
    let last = null, signed = 'notary';
    const on = k => $(`input[data-p="${k}"]`, man).checked, pv = k => $(`input[data-v="${k}"]`, man).checked;
    function highlight(txt) {
      return esc(txt).replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false|\d+(?:\.\d+)?)\b/g,
        (m, s, colon, lit) => s ? (colon ? `<span class="k">${s}</span>${colon}` : `<span class="s">${s}</span>`) : `<span class="n">${lit}</span>`);
    }
    function render() {
      const p = {};
      ORDER.forEach(k => { if (on(k)) p[k] = k === 'network' ? { hosts: ['api.example.com'], purpose: PURPOSE.network } : PURPOSE[k]; });
      const m = { id: 'com.example.Summarize', name: 'Summarize', version: '1.0', developer: 'Your Name',
        description: 'Paste text, get a short summary. Runs on the AI built into DoodleOS: nothing leaves the computer.', entry: 'index.html', icon: 'icon.svg',
        permissions: p, privacy: { collects: pv('usage') ? ['usage'] : [], tracking: pv('tracking') } };
      const lines = highlight(JSON.stringify(m, null, 2)).split('\n');
      if (last) { const i = lines.findIndex(l => l.includes(`&quot;${last}&quot;</span>:`)); if (i >= 0) lines[i] = `<span class="hl">${lines[i]}</span>`; }
      json.innerHTML = lines.join('\n');
      const online = 'network' in p;
      perms.innerHTML = ORDER.filter(k => k in p).map(k =>
        `<li><b>${esc(k === 'network' ? 'Connect to api.example.com' : WORDS[k])}${ASKS.has(k) ? '<em>Asks first</em>' : ''}</b><small>${esc(PURPOSE[k])}</small></li>`).join('') +
        (online ? '' : '<li class="off"><b>No internet access</b><small>DoodleOS keeps this app offline, so it can’t send anything anywhere.</small></li>');
      const kinds = online && pv('usage') ? ['Usage data'] : [];
      priv.textContent = (kinds.length ? 'Collects: ' + kinds.join(', ') : 'Doesn’t collect data') + (online && pv('tracking') ? ' · Tracks you across apps and websites' : '') +
        (!online && (pv('usage') || pv('tracking')) ? ' (it’s offline, so it couldn’t)' : '');
      sig.className = 'sh-sig ' + (signed === 'notary' ? 'g' : 'y');
      sig.textContent = signed === 'notary' ? '✓ Doodle Signature: scanned and signed' : 'Not notarized: opens after Open Anyway';
      inst.className = 'sh-inst ' + (signed === 'notary' ? 'y' : 'anyway');
      inst.textContent = signed === 'notary' ? 'Install' : 'Install Anyway';
    }
    $$('input', man).forEach(i => i.addEventListener('change', () => { last = i.dataset.p || (i.dataset.v === 'usage' ? 'collects' : 'tracking'); render(); }));
    $$('.seg button', man).forEach(b => b.addEventListener('click', () => {
      signed = b.dataset.s; $$('.seg button', man).forEach(x => x.setAttribute('aria-checked', x === b)); render();
    }));
    render();
  }

  // ---- palette: click to copy
  $$('.swatches button').forEach(b => b.addEventListener('click', async () => {
    const s = $('span', b), was = s.textContent;
    if (await copyText(b, b.dataset.c)) { s.textContent = 'Copied'; setTimeout(() => { s.textContent = was; }, 1400); }
  }));

  // ---- the checklist
  const ship = $('#ship-list');
  if (ship) {
    const boxes = $$('input', ship), bar = $('.ship-bar', ship), done = $('.ship-done', ship);
    const upd = () => {
      const n = boxes.filter(b => b.checked).length;
      bar.style.setProperty('--done', n / boxes.length);
      done.textContent = n === boxes.length ? 'Ready to ship. Go make someone’s day.' : n ? `${n} of ${boxes.length} done` : '';
    };
    boxes.forEach(b => b.addEventListener('change', upd)); upd();
  }
})();
