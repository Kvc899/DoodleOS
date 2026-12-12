(function(){
  // 1. Auto copy button on every <pre> code block
  document.querySelectorAll('.art-body pre').forEach(pre => {
    const wrap = document.createElement('div');
    wrap.className = 'art-pre';
    pre.parentNode.insertBefore(wrap, pre);
    wrap.appendChild(pre);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'art-copy';
    btn.textContent = 'Copy';
    btn.addEventListener('click', () => {
      const code = pre.textContent || '';
      navigator.clipboard.writeText(code).then(() => {
        btn.textContent = 'Copied!';
        btn.classList.add('done');
        setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('done'); }, 1800);
      }).catch(() => {});
    });
    wrap.appendChild(btn);
  });

  // 2. Auto "On this page" sticky TOC on wide desktop screens
  const body = document.querySelector('.art-body');
  const main = document.querySelector('.art-wrap');
  if (body && main) {
    const hs = Array.from(body.querySelectorAll('h2'));
    if (hs.length >= 3) {
      const aside = document.createElement('aside');
      aside.className = 'art-toc';
      aside.setAttribute('aria-label', 'On this page');
      let html = '<b>On this page</b><ul>';
      hs.forEach((h, i) => {
        if (!h.id) h.id = 'sec-' + (i + 1);
        html += `<li><a href="#${h.id}">${h.textContent}</a></li>`;
      });
      html += '</ul>';
      aside.innerHTML = html;
      main.classList.add('has-toc');
      main.insertBefore(aside, main.firstChild);

      const links = Array.from(aside.querySelectorAll('a'));
      const obs = new IntersectionObserver(entries => {
        entries.forEach(en => {
          if (en.isIntersecting) {
            links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id));
          }
        });
      }, { rootMargin: '-20% 0px -70% 0px' });
      hs.forEach(h => obs.observe(h));
    }
  }

  // 3. CSP-safe reading progress bar (<progress> element, zero inline styles)
  const old = document.getElementById('prog');
  if (old) {
    const p = document.createElement('progress');
    p.className = 'blog-prog-el';
    p.max = 100;
    p.value = 0;
    p.setAttribute('aria-hidden', 'true');
    old.replaceWith(p);
    window.addEventListener('scroll', () => {
      const h = document.documentElement;
      const denom = Math.max(1, h.scrollHeight - h.clientHeight);
      p.value = Math.min(100, Math.max(0, (h.scrollTop / denom) * 100));
    }, { passive: true });
  }
})();
