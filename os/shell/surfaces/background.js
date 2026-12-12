// The background surface (moved out of background.html so pages can run only DoodleOS's own script files).
import { $, api, on, followLook, host } from '../ui/kit.js';
followLook();
const show = l => {
  const w = l.wallpaper || 'glow';
  if (w.startsWith('/')) { $('#w').className = 'img'; $('#w').style.backgroundImage = `url("/api/wallpaper?v=${Date.now()}")`; }
  else { $('#w').className = ['glow', 'sunrise', 'plain', 'dots'].includes(w) ? w : 'glow'; $('#w').style.backgroundImage = ''; }
};
api('settings/look').then(show).catch(() => {});
on('look', d => show(d.look));
import('./widgets.js').then(m => m.start(/[?&]widgets=1/.test(location.search)));
host({ type: 'ready' });
