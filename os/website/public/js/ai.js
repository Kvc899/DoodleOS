// The AI, streaming an answer like it does on DoodleOS. The answers are written examples (this website can't run
// a model); on DoodleOS they come from the Gemma model on the computer itself.
(() => {
  const root = document.getElementById('aid');
  if (!root) return;
  const qEl = root.querySelector('.aid-q span'), aEl = root.querySelector('.aid-a'), chips = [...root.querySelectorAll('.aid-chips button')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const QA = [
    ['Summarize this email in one line',
      'Your dentist moved Thursday’s check-up to 3 pm and asks you to reply to confirm.'],
    ['Plan a 20-minute dinner with eggs and spinach',
      'Spinach and feta omelette: wilt two handfuls of spinach in butter (3 min), pour in 4 beaten eggs, add feta, fold when set (5 min). Serve with toast and sliced tomatoes. About 15 minutes in all.'],
    ['What does a firewall do, simply?',
      'It’s a doorman for your computer: it lets in the replies to things you asked for and turns away connections nobody invited. On DoodleOS it’s on from the start.'],
  ];
  let run = 0;
  const wait = ms => new Promise(r => setTimeout(r, reduce ? ms / 3 : ms));
  async function ask(i) {
    const my = ++run, [q, a] = QA[i];
    chips.forEach((c, j) => c.classList.toggle('on', j === i));
    qEl.textContent = ''; aEl.textContent = ''; aEl.classList.add('think');
    for (const ch of q) { if (my !== run) return; qEl.textContent += ch; await wait(28); }
    await wait(500); if (my !== run) return;
    aEl.classList.remove('think');
    for (const w of a.split(/(\s+)/)) { if (my !== run) return; aEl.textContent += w; await wait(w.trim() ? 45 : 0); }
  }
  chips.forEach((c, i) => c.addEventListener('click', () => ask(i)));
  let started = false;
  new IntersectionObserver(([e]) => { if (e.isIntersecting && !started) { started = true; ask(0); } }, { threshold: 0.5 }).observe(root);
})();
