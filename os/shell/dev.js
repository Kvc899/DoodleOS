// Development preview only: frames the shell surfaces like the compositor would.
const ov = document.getElementById('ov'), dock = document.getElementById('dock');
addEventListener('message', e => {
  const m = e.data && e.data.doodleHost; if (!m) return;
  if (m.type === 'overlay') ov.classList.toggle('on', !!m.show);
  if (m.type === 'input' && e.source === dock.contentWindow) dock.style.pointerEvents = 'auto';
});
const p = new URLSearchParams(location.search);
if (p.get('theme')) document.documentElement.style.colorScheme = p.get('theme');
if (p.get('nowin')) document.getElementById('fakewin').remove();
if (p.get('open')) ov.addEventListener('load', () => setTimeout(() => ov.contentWindow.postMessage({ doodleShell: { cmd: p.get('open'), arg: p.get('arg') ? JSON.parse(p.get('arg')) : p.get('q') ? { q: p.get('q') } : undefined } }, '*'), 400));
