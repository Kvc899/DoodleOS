// The beginner's guide: copy buttons, and the chapter you're in. The page reads fine without this file.
(() => {
  document.querySelectorAll('.lrn-code .copy').forEach(b => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.parentElement.querySelector('pre').textContent); } catch { return; }
    b.classList.add('done'); b.setAttribute('aria-label', 'Copied');
    setTimeout(() => { b.classList.remove('done'); b.setAttribute('aria-label', 'Copy the code'); }, 1600);
  }));
  const links = [...document.querySelectorAll('.lrn-toc a')], parts = links.map(a => document.getElementById(a.hash.slice(1)));
  const mark = () => {
    let on = -1;
    parts.forEach((p, i) => { if (p.getBoundingClientRect().top < 140) on = i; });
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) on = parts.length - 1;
    links.forEach((a, i) => { a.classList.toggle('on', i === on); if (i === on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  };
  addEventListener('scroll', mark, { passive: true }); addEventListener('resize', mark); mark();
})();
