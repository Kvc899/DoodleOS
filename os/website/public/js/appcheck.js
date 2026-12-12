// App Check, hands on: pick a file, watch DoodleOS check it, and see what happens when it's opened.
(() => {
  for (const root of document.querySelectorAll('.ac')) {
    const slot = root.querySelector('.ac-slot'), checks = [...root.querySelectorAll('.ac-checks li')], verdict = root.querySelector('.ac-verdict');
    const CASES = {
      store: { name: 'Notes', from: 'from the App Store', res: ['ok', 'ok', 'ok'], who: 'Flathub, a store DoodleOS trusts', kind: 'good',
        title: 'Opens straight away', text: 'Apps from the App Store come from Flathub and run in their own sandbox. No questions.' },
      signed: { name: 'Sketchbook.doodle', from: 'with a Doodle Signature', res: ['ok', 'ok', 'ok'], who: 'Doodle Signature: the notary scanned this exact package', kind: 'good',
        title: 'Opens straight away', text: 'The Doodle Signature is checked on the computer, offline. Change one byte of the app and it no longer counts.' },
      web: { name: 'free-game.exe', from: 'downloaded from the web', res: ['ok', 'ok', 'ask'], who: 'Nobody DoodleOS can vouch for', kind: 'ask',
        title: 'Waits for you', text: 'It’s clean, but DoodleOS can’t tell who made it. It opens once you choose Open Anyway. Change the file and it asks again.' },
      bad: { name: 'invoice.pdf.exe', from: 'an email attachment', res: ['ok', 'bad', 'skip'], who: '', kind: 'bad',
        title: 'Blocked and sealed in quarantine', text: 'Doodle Antivirus found a Trojan disguised as a PDF. It’s encrypted in quarantine, so it can’t run. Erase it for good with one click.' },
    };
    let busy = 0;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    async function go(k) {
      const my = ++busy, c = CASES[k];
      root.querySelectorAll('.ac-file').forEach(b => b.classList.toggle('on', b.dataset.k === k));
      verdict.className = 'ac-verdict'; verdict.innerHTML = '';
      checks.forEach(li => { li.className = ''; li.querySelector('small').textContent = ''; });
      slot.className = 'ac-slot'; void slot.offsetWidth; slot.className = 'ac-slot in ' + k; slot.querySelector('b').textContent = c.name; slot.querySelector('small').textContent = c.from;
      root.classList.add('scanning');
      for (let i = 0; i < checks.length; i++) {
        checks[i].classList.add('run'); await wait(620); if (my !== busy) return;
        const r = c.res[i]; checks[i].classList.remove('run'); checks[i].classList.add(r);
        checks[i].querySelector('small').textContent =
          i === 0 ? 'Every file matches what was signed' :
          i === 1 ? (r === 'bad' ? 'Trojan found by DoodleOS heuristics' : 'ClamAV and DoodleOS heuristics: clean') :
          (r === 'skip' ? 'Not needed: it never gets this far' : c.who);
        if (r === 'bad') break;
      }
      await wait(250); if (my !== busy) return;
      root.classList.remove('scanning');
      verdict.className = 'ac-verdict on ' + c.kind;
      verdict.innerHTML = `<b>${c.title}</b><p>${c.text}</p>` + (c.kind === 'ask' ? '<button class="btn sun small ac-allow">Open Anyway</button>' : '') +
        (c.kind === 'bad' ? '<span class="ac-sealed" aria-hidden="true"></span>' : '');
      const allow = verdict.querySelector('.ac-allow');
      if (allow) allow.addEventListener('click', () => {
        verdict.className = 'ac-verdict on good';
        verdict.innerHTML = '<b>Allowed: it opens from now on</b><p>You chose this once, in Settings › Privacy &amp; Security. If the file ever changes, DoodleOS asks again.</p>';
      });
    }
    root.querySelectorAll('.ac-file').forEach(b => b.addEventListener('click', () => go(b.dataset.k)));
    let started = false;
    new IntersectionObserver(([e]) => { if (e.isIntersecting && !started) { started = true; setTimeout(() => go('web'), 400); } }, { threshold: 0.4 }).observe(root);
  }
})();
