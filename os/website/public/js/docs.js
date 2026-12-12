// The documentation: search, copy buttons, and the part you're reading. The pages read fine without this file.
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  $$('.lrn-code .copy').forEach(b => b.addEventListener('click', async () => {
    let text = b.parentElement.querySelector('pre').textContent;
    if (/Terminal|PowerShell/.test(b.parentElement.querySelector('span')?.textContent || '')) text = text.split('\n').map(l => l.replace(/\s+# .*$/, '')).join('\n');
    try { await navigator.clipboard.writeText(text); } catch { return; }
    b.classList.add('done'); b.setAttribute('aria-label', 'Copied');
    setTimeout(() => { b.classList.remove('done'); b.setAttribute('aria-label', 'Copy the code'); }, 1600);
  }));

  const menu = $('.doc-menu');
  menu.addEventListener('click', () => menu.setAttribute('aria-expanded', $('.lrn-toc').classList.toggle('open')));

  const links = $$('.lrn-toc .sub a'), parts = links.map(a => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  const mark = () => {
    let on = -1;
    parts.forEach((p, i) => { if (p && p.getBoundingClientRect().top < 140) on = i; });
    links.forEach((a, i) => a.classList.toggle('on', i === on));
  };
  addEventListener('scroll', mark, { passive: true }); mark();

  // every word has to be in a part of a page; words in its heading count most
  const find = $('#find'), hits = $('#hits');
  let index = null;
  const norm = s => s.toLowerCase().replace(/-/g, '');        // "wifi" finds Wi-Fi
  async function search() {
    const words = norm(find.value).split(/\s+/).filter(Boolean);
    hits.classList.toggle('on', words.length > 0);
    if (!words.length) return;
    try { index ||= (await (await fetch('/docs/search.json')).json()).map(([url, page, head, text]) => ({ url, page, head, text, h: norm(head || page), all: norm(`${page} ${head} ${text}`) })); }
    catch { hits.innerHTML = '<p>The search didn’t load. Check your internet connection.</p>'; return; }
    const found = index.filter(x => words.every(w => x.all.includes(w)))
      .map(x => ({ ...x, n: words.reduce((n, w) => n + (x.h === w ? 8 : x.h.includes(w) ? 4 : 0) + (norm(x.page).includes(w) ? 2 : 0), 0) })).sort((a, b) => b.n - a.n).slice(0, 8);
    hits.innerHTML = found.map(x => {
      const at = Math.max(0, x.text.toLowerCase().indexOf(words[0]) - 50);
      return `<a href="${x.url}"><b>${esc(x.head || x.page)}</b><small>${esc(x.page)} · ${at ? '…' : ''}${esc(x.text.slice(at, at + 140))}…</small></a>`;
    }).join('') || `<p>Nothing found for “${esc(find.value)}”. Try one other word.</p>`;
    scrollTo({ top: 0, behavior: 'instant' });
  }
  find.addEventListener('input', search);
  find.addEventListener('keydown', e => {
    if (e.key === 'Enter') hits.querySelector('a')?.click();
    if (e.key === 'Escape') { find.value = ''; search(); }
  });
  hits.addEventListener('click', e => { if (e.target.closest('a')) { find.value = ''; hits.classList.remove('on'); } });
})();
