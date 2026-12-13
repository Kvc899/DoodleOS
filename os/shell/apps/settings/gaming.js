// Settings › Gaming: Steam in one click, which games work (said honestly), the overlay, and Restart into Windows.
import { $, api, ic, esc, fmtBytes } from '../../ui/kit.js';
import { define } from './more.js';

let found = null, asked = '', t;
const badge = g => ({ yes: '<span class="badge ok">Works</span>', no: '<span class="badge no">Doesn’t work</span>', unknown: '<span class="badge">Should work</span>' }[g.works]);
const line = g => `<b>${esc(g.name)}</b><small>${esc(g.why)}${g.anticheat?.length ? ` Anti-cheat: ${esc(g.anticheat.join(', '))}.` : ''}</small>`;
const results = () => !asked ? '' : found === null ? '<div class="item"><span class="spin"></span></div>' : found.map(g => `<div class="item"><span class="lbl">${line(g)}</span>${badge(g)}</div>`).join('') || '<div class="item"><span class="lbl">No anti-cheat is known for a game with this name<small>That usually means it works. ProtonDB has reports from players.</small></span></div>';

define('gaming', {
  title: 'Gaming', icon: 'game', after: 'compat', keys: 'games steam proton play fps overlay mangohud anti-cheat performance restart windows dual boot valorant fortnite',
  load: () => api('sys/gaming'),
  draw: (d, { row, sw, group }) => {
    const j = d.job, run = j.state === 'running';
    return (j.state === 'error' ? `<p class="err">${esc(j.error)}</p>` : '') +
      group('', run ? `<div class="item"><span class="lbl"><b>${esc(j.what)}</b><small>Steam opens when it’s ready. Sign in there, and your Windows games install like any other.</small></span><span class="muted small">${j.pct || 0}%</span><span class="spin"></span></div>`
        : d.steam ? row('Steam is ready', 'Windows games run with Proton, which Steam gets by itself', '<button class="btn" data-k="gm_open">Open Steam</button>')
        : d.can ? row('Play Windows games', 'Gets Steam with Proton and the performance overlay, all in one go', '<button class="btn primary" data-k="gm_setup">Set up Steam</button>')
        : row('Steam doesn’t run on this computer', 'It only exists for Intel and AMD processors, and this one has an ARM processor')) +
      (d.games.length ? group('Your games', d.games.map(g => `<div class="item"><span class="lbl">${line(g)}</span><span class="muted small">${g.size ? fmtBytes(g.size) : ''}</span>${badge(g)}${g.ready ? `<button class="btn" data-k="gm_play" data-v="${g.id}">Play</button>` : '<span class="muted small">Still downloading</span>'}</div>`).join('')) : '') +
      group('Will it run?', `<div class="item"><input class="field" id="gm-q" type="search" placeholder="Name of a game" value="${esc(asked)}" style="flex:1" aria-label="Name of a game"></div><div id="gm-r">${results()}</div>`) +
      group('While you play', row('Performance overlay', 'Frames per second, heat and memory in the corner of Steam games. Right Shift + F12 hides it. Restart Steam after changing this.', sw('gm_overlay', d.overlay, d.steam ? '' : 'disabled')) +
        row('Full speed', 'Switches the processor to performance, and file search and backups wait', sw('gm_performance', d.performance)) + row('Gaming focus', 'Notifications wait until the game is over', sw('gm_auto_focus', d.auto_focus))) +
      (d.windows ? group('Windows on this computer', row('Restart into Windows', 'For games that only work there. The start after that is DoodleOS again.', '<button class="btn" data-k="gm_win">Restart into Windows…</button>')) : '') +
      `<p class="muted small" style="margin:12px 4px">Some games’ makers block Linux with their anti-cheat. DoodleOS tells you which and never tries to get around it, because that gets players banned. From AreWeAntiCheatYet${d.data_at ? `, ${new Date(d.data_at * 1000).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}.</p>`;
  },
  act: ({ sys, err }) => {
    const set = k => v => sys('gaming', 'set', { [k]: v });
    return { gm_setup: () => sys('gaming', 'setup'), gm_open: () => api('launch', { id: 'com.valvesoftware.Steam.desktop' }).catch(err), gm_play: id => sys('gaming', 'play', { id }), gm_overlay: set('overlay'), gm_performance: set('performance'), gm_auto_focus: set('auto_focus'),
      gm_win: () => confirm('Restart into Windows now? Save your work first: all open apps close.') && sys('gaming', 'windows') };
  },
  live: ['gaming'],
});
document.addEventListener('input', e => {
  if (e.target.id !== 'gm-q') return;
  clearTimeout(t); asked = e.target.value.trim();
  t = setTimeout(async () => { const q = asked; if (q) { const r = await api('gaming/check?q=' + encodeURIComponent(q)).catch(() => ({ games: [] })); if (q !== asked) return; found = r.games; } const x = $('#gm-r'); if (x) x.innerHTML = results(); }, 200);
});
