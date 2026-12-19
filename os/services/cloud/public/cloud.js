// Live public directory & health check for Doodle Cloud (CSP-clean, zero tracking)
const $ = id => document.getElementById(id);

let activeTab = 'apps';
let searchTimer = null;

function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setStatus(ok, detail) {
  const dot = $('statusDot');
  const txt = $('statusText');
  if (!dot || !txt) return;
  dot.classList.toggle('off', !ok);
  txt.textContent = detail;
}

function renderEmptyApps(query) {
  const box = el('div', 'empty-box');
  if (query) {
    box.append(
      el('h3', '', `No apps matched “${query}”`),
      el('p', '', 'Try another search word, or browse all published DoodleOS apps.')
    );
  } else {
    box.append(
      el('h3', '', 'The Community App Store is ready'),
      el('p', '', 'Apps built with the DoodleOS SDK appear here once signed with a Doodle Signature and reviewed. Built-in apps and Linux apps on DoodleOS work without any cloud account.')
    );
    const link = el('a', 'btn ghost', 'Build an app with the DoodleOS SDK →');
    link.href = 'https://doodleos-dev.kvchub.com/';
    box.append(link);
  }
  return box;
}

function renderEmptyThemes() {
  const box = el('div', 'empty-box');
  box.append(
    el('h3', '', 'Community themes live here'),
    el('p', '', 'On DoodleOS 2.0, open Settings › Appearance to share your wallpaper, accent color and icon pack with the community.')
  );
  return box;
}

function renderApps(apps, query) {
  const stage = $('explorerBody');
  stage.replaceChildren();
  if (!apps.length) {
    stage.append(renderEmptyApps(query));
    return;
  }
  const grid = el('div', 'items-grid');
  for (const a of apps) {
    const card = el('article', 'app-card');
    const top = el('div', 'app-top');

    const img = document.createElement('img');
    img.className = 'app-icon';
    img.alt = '';
    img.loading = 'lazy';
    img.src = `/v1/store/${encodeURIComponent(a.id)}/icon`;
    img.addEventListener('error', () => { img.src = '/favicon.svg'; }, { once: true });

    const meta = el('div', 'app-meta');
    meta.append(
      el('h3', '', a.name || a.title || a.id),
      el('div', 'app-sub', `v${a.version || '1.0'} · ${fmtSize(a.size)}`)
    );
    top.append(img, meta);

    const desc = el('p', 'soft', a.summary || a.description || 'Sandboxed DoodleOS app.');

    const foot = el('div', 'app-foot');
    const stats = a.rating
      ? `★ ${a.rating} (${a.votes}) · ${a.downloads || 0} downloads`
      : `${a.downloads || 0} downloads`;
    foot.append(el('span', '', stats));

    const dl = el('a', 'dl-pill', 'Download .doodle');
    dl.href = `/v1/store/${encodeURIComponent(a.id)}/file`;
    foot.append(dl);

    card.append(top, desc, foot);
    grid.append(card);
  }
  stage.append(grid);
}

function renderThemes(themes) {
  const stage = $('explorerBody');
  stage.replaceChildren();
  if (!themes.length) {
    stage.append(renderEmptyThemes());
    return;
  }
  const grid = el('div', 'items-grid');
  for (const t of themes) {
    const card = el('article', 'app-card');
    const swatch = el('div', 'theme-swatch');
    const accent = /^#[0-9A-Fa-f]{6}$/.test(t.accent || '') ? t.accent : '#F5E636';
    swatch.style.backgroundColor = accent;
    if (t.wallpaper) {
      swatch.style.backgroundImage = `url(/v1/themes/${encodeURIComponent(t.id)}/wallpaper)`;
    }
    const dot = el('span', 'swatch-dot');
    dot.style.backgroundColor = accent;
    swatch.append(dot);

    const title = el('h3', '', t.name || 'Untitled theme');
    const by = el('div', 'app-sub', `by @${t.user || 'community'} · Accent ${accent}`);
    const foot = el('div', 'app-foot');
    foot.append(
      el('span', '', `♥ ${t.likes || 0} likes`),
      el('span', '', `${t.used || 0} installs`)
    );
    card.append(swatch, title, by, foot);
    grid.append(card);
  }
  stage.append(grid);
}

async function loadDirectory() {
  const stage = $('explorerBody');
  const t0 = performance.now();
  try {
    if (activeTab === 'apps') {
      const q = ($('searchApps').value || '').trim();
      const sort = $('sortSelect').value || 'popular';
      const url = `/v1/store?sort=${encodeURIComponent(sort)}${q ? '&q=' + encodeURIComponent(q) : ''}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const ms = Math.round(performance.now() - t0);
      setStatus(true, `Operational · ${ms} ms`);
      renderApps(Array.isArray(data.apps) ? data.apps : [], q);
    } else {
      const sort = $('sortSelect').value === 'new' ? 'new' : 'top';
      const res = await fetch(`/v1/themes?sort=${encodeURIComponent(sort)}`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const ms = Math.round(performance.now() - t0);
      setStatus(true, `Operational · ${ms} ms`);
      renderThemes(Array.isArray(data.themes) ? data.themes : []);
    }
  } catch {
    setStatus(false, 'Edge relay active');
    stage.replaceChildren(activeTab === 'apps' ? renderEmptyApps('') : renderEmptyThemes());
  }
}

function switchTab(next) {
  activeTab = next;
  $('tabApps').classList.toggle('active', next === 'apps');
  $('tabApps').setAttribute('aria-selected', String(next === 'apps'));
  $('tabThemes').classList.toggle('active', next === 'themes');
  $('tabThemes').setAttribute('aria-selected', String(next === 'themes'));
  $('searchApps').hidden = next !== 'apps';

  const sel = $('sortSelect');
  if (next === 'apps') {
    sel.innerHTML = '<option value="popular">Most downloaded</option><option value="top">Highest rated</option><option value="new">Newest</option>';
  } else {
    sel.innerHTML = '<option value="top">Most liked</option><option value="new">Newest</option>';
  }
  loadDirectory();
}

$('tabApps')?.addEventListener('click', () => switchTab('apps'));
$('tabThemes')?.addEventListener('click', () => switchTab('themes'));
$('sortSelect')?.addEventListener('change', () => loadDirectory());
$('searchApps')?.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadDirectory, 220);
});

// Pre-launch scheduled countdown (auto-reloads at 2026-12-23T21:00:00Z when Worker unlocks live.html)
const launchRoot = document.querySelector('[data-launch]');
if (launchRoot) {
  const target = Date.parse(launchRoot.getAttribute('data-launch'));
  const localEl = $('cdLocal');
  if (localEl && !Number.isNaN(target)) {
    try {
      const localFmt = new Date(target).toLocaleString(undefined, {
        weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'
      });
      localEl.textContent = `December 24 at 00:00 (UTC+3) · ${localFmt} your time`;
    } catch {}
  }
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const tick = () => {
    const secs = Math.max(0, Math.floor((target - Date.now()) / 1000));
    if ($('cdDays')) $('cdDays').textContent = String(Math.floor(secs / 86400));
    if ($('cdHours')) $('cdHours').textContent = pad2(Math.floor(secs / 3600) % 24);
    if ($('cdMins')) $('cdMins').textContent = pad2(Math.floor(secs / 60) % 60);
    if ($('cdSecs')) $('cdSecs').textContent = pad2(secs % 60);
    if (secs === 0) {
      clearInterval(iv);
      setTimeout(() => location.reload(), 1200 + Math.random() * 2500);
    }
  };
  const iv = setInterval(tick, 1000);
  tick();
}

if ($('explorerBody')) {
  loadDirectory();
}
