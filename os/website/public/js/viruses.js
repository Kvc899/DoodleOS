// Doodle Antivirus at work: doodle viruses fly at a DoodleOS laptop, the shield zaps them and seals them in the
// quarantine jar. Tap a virus to zap it yourself; switch protection off to see what it's stopping.
(() => {
  const stage = document.getElementById('av');
  if (!stage) return;
  const cv = stage.querySelector('canvas'), ctx = cv.getContext('2d');
  const sw = stage.querySelector('.av-switch'), nBlocked = stage.querySelector('.av-blocked'), nJar = stage.querySelector('.av-jar'),
    logEl = stage.querySelector('.av-log'), warn = stage.querySelector('.av-warn');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLORS = ['#E5484D', '#8E4EC6', '#30A46C', '#F76B15', '#3E63DD', '#D6409F'];
  const THREATS = [['invoice.pdf.exe', 'Trojan'], ['free-game-crack.exe', 'Trojan'], ['bonus.xlsm', 'Macro virus'], ['miner.sh', 'Coin miner'],
    ['flash-update.exe', 'Adware'], ['photo.jpg.scr', 'Disguised program'], ['keygen.exe', 'Trojan'], ['report.docm', 'Macro virus'],
    ['driver-fix.msi', 'Dropper'], ['wallpaper.lnk', 'Shortcut attack'], ['receipt.pdf', 'PDF exploit'], ['startup.desktop', 'Autostart program']];
  let W = 0, H = 0, cx = 0, cy = 0, R = 0, coreR = 0, jar = { x: 0, y: 0, w: 0, h: 0 };
  let on = true, blocked = 0, infected = 0, t = 0, spawnIn = 0.6, running = false, last = 0, wave = -1;
  const vs = [], parts = [], bolts = [], hits = [], floats = [], inJar = [];

  function size() {
    const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    W = r.width; H = r.height; cv.width = Math.round(W * d); cv.height = Math.round(H * d); ctx.setTransform(d, 0, 0, d, 0, 0);
    cx = W * 0.5; cy = H * 0.5; R = Math.min(W, H) * 0.27; coreR = R * 0.55;
    jar.w = Math.max(70, Math.min(110, W * 0.11)); jar.h = jar.w * 1.25;
    jar.x = W - jar.w - Math.max(16, W * 0.03); jar.y = H - jar.h - 24;
    inJar.forEach(m => { m.x = jar.x + jar.w * (0.2 + Math.random() * 0.6); m.y = jar.y + jar.h * (0.4 + Math.random() * 0.45); });
  }

  function spawn() {
    const a = Math.random() * Math.PI * 2, far = Math.hypot(W, H) * 0.55, [label, kind] = THREATS[(Math.random() * THREATS.length) | 0];
    vs.push({ x: cx + Math.cos(a) * far, y: cy + Math.sin(a) * far, r: 13 + Math.random() * 9, col: COLORS[(Math.random() * COLORS.length) | 0],
      sp: (reduce ? 30 : 48) + Math.random() * 40, ph: Math.random() * 7, spikes: 8 + ((Math.random() * 4) | 0), label, kind, st: 'fly', k: 0 });
  }
  function log(text) {
    const li = document.createElement('li'); li.textContent = text; logEl.prepend(li);
    while (logEl.children.length > 3) logEl.lastChild.remove();
  }
  function capture(v, how, fx, fy) {
    if (v.st !== 'fly' && v.st !== 'stuck') return;
    if (v.st === 'stuck') infected = Math.max(0, infected - 1);
    v.st = 'zap'; v.k = 0; v.sx = v.x; v.sy = v.y;
    const a = Math.atan2(v.y - cy, v.x - cx);
    const from = how === 'click' ? [fx, fy] : [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
    bolts.push({ x1: from[0], y1: from[1], x2: v.x, y2: v.y, k: 0 });
    if (how !== 'click') hits.push({ a, k: 0 });
    if (!reduce) for (let i = 0; i < 14; i++) { const b = Math.random() * 6.28, s = 40 + Math.random() * 140; parts.push({ x: v.x, y: v.y, vx: Math.cos(b) * s, vy: Math.sin(b) * s, k: 0, col: i % 3 ? '#F5E636' : v.col }); }
    floats.push({ x: v.x, y: v.y - v.r - 8, text: how === 'click' ? 'Zapped!' : 'Blocked', k: 0 });
    blocked++; nBlocked.textContent = blocked;
    log(`Blocked ${v.kind} in ${v.label}`);
  }

  function update(dt) {
    t += dt;
    if ((spawnIn -= dt) <= 0 && vs.filter(v => v.st === 'fly').length < (reduce ? 5 : 10)) { spawn(); spawnIn = (reduce ? 1.8 : 0.75) + Math.random() * 0.9; }
    for (const v of vs) {
      if (v.st === 'fly') {
        const dx = cx - v.x, dy = cy - v.y, d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d, wob = Math.sin(t * 2.2 + v.ph) * 26;
        v.x += (ux * v.sp - uy * wob * 0.9) * dt; v.y += (uy * v.sp + ux * wob * 0.9) * dt;
        if (on && d <= R + v.r * 0.6) capture(v, 'shield');
        else if (!on && d <= coreR + v.r * 0.4) {
          v.st = 'stuck'; v.ang = Math.atan2(v.y - cy, v.x - cx); infected++;
          log(`${v.kind} got in: ${v.label}`);
        }
      } else if (v.st === 'stuck') {
        v.ang += dt * 0.7; v.x = cx + Math.cos(v.ang) * (coreR + v.r * 0.3); v.y = cy + Math.sin(v.ang) * (coreR * 0.75 + v.r * 0.3);
      } else if (v.st === 'zap') {
        v.k += dt; if (v.k > 0.35) { v.st = 'jar'; v.k = 0; v.sx = v.x; v.sy = v.y; }
      } else if (v.st === 'jar') {
        v.k += dt * 0.9; const e = 1 - Math.pow(1 - Math.min(1, v.k), 3), tx = jar.x + jar.w / 2, ty = jar.y + jar.h * 0.55;
        v.x = v.sx + (tx - v.sx) * e; v.y = v.sy + (ty - v.sy) * e - Math.sin(e * Math.PI) * 80;
        if (v.k >= 1) {
          v.st = 'gone';
          inJar.push({ x: jar.x + jar.w * (0.25 + Math.random() * 0.5), y: jar.y + jar.h * (0.45 + Math.random() * 0.4), vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, col: v.col, ph: Math.random() * 7 });
          if (inJar.length > 40) inJar.shift();
          nJar.textContent = blocked;
        }
      }
    }
    if (wave >= 0) {
      wave += dt * Math.max(W, H) * 0.9;
      for (const v of vs) if ((v.st === 'stuck' || v.st === 'fly') && Math.hypot(v.x - cx, v.y - cy) < wave) capture(v, 'shield');
      if (wave > Math.hypot(W, H)) wave = -1;
    }
    for (let i = vs.length - 1; i >= 0; i--) if (vs[i].st === 'gone') vs.splice(i, 1);
    for (const p of parts) { p.k += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; }
    for (const arr of [parts, bolts, hits, floats]) for (let i = arr.length - 1; i >= 0; i--) { if (arr !== parts) arr[i].k += dt; if (arr[i].k > (arr === hits ? 0.6 : 0.7)) arr.splice(i, 1); }
    for (const m of inJar) {
      m.x += m.vx * dt; m.y += m.vy * dt;
      if (m.x < jar.x + 12 || m.x > jar.x + jar.w - 12) m.vx *= -1;
      if (m.y < jar.y + jar.h * 0.32 || m.y > jar.y + jar.h - 12) m.vy *= -1;
      m.x = Math.min(Math.max(m.x, jar.x + 12), jar.x + jar.w - 12); m.y = Math.min(Math.max(m.y, jar.y + jar.h * 0.32), jar.y + jar.h - 12);
    }
    warn.classList.toggle('on', infected > 0);
  }

  // ---- drawing
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  function sun(x, y, s, col) {
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = s * 0.09; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, s * 0.2, 0, 7); ctx.stroke();
    ctx.save(); ctx.translate(x, y); ctx.rotate(reduce ? 0 : t * 0.4);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * s * 0.33, Math.sin(a) * s * 0.33); ctx.lineTo(Math.cos(a) * s * 0.45, Math.sin(a) * s * 0.45); ctx.stroke(); }
    ctx.restore(); ctx.restore();
  }
  function laptop() {
    const w = coreR * 1.55, h = w * 0.64, x = cx - w / 2, y = cy - h * 0.62, sick = infected > 0, j = sick && !reduce ? Math.sin(t * 40) * 1.5 : 0;
    ctx.save(); ctx.translate(j, 0);
    ctx.fillStyle = '#3a3519'; rr(x - 6, y - 6, w + 12, h + 12, 12); ctx.fill();
    ctx.fillStyle = sick ? `rgba(229,72,77,${0.55 + Math.sin(t * 6) * 0.2})` : '#F2F1E6'; rr(x, y, w, h, 7); ctx.fill();
    if (!sick) {
      const g = ctx.createRadialGradient(x + w * 0.8, y + h * 0.1, 2, x + w * 0.8, y + h * 0.1, w * 0.6);
      g.addColorStop(0, 'rgba(245,230,54,.8)'); g.addColorStop(1, 'rgba(245,230,54,0)'); ctx.fillStyle = g; rr(x, y, w, h, 7); ctx.fill();
      ctx.fillStyle = '#F5E636'; rr(cx - w * 0.11, y + h * 0.28, w * 0.22, w * 0.22, w * 0.06); ctx.fill();
      sun(cx, y + h * 0.28 + w * 0.11, w * 0.22, '#403A1B');
      ctx.fillStyle = 'rgba(64,58,27,.12)'; rr(cx - w * 0.22, y + h - 16, w * 0.44, 9, 5); ctx.fill();
    } else {
      ctx.fillStyle = '#fff'; ctx.font = `700 ${w * 0.16}px Outfit, Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', cx, y + h * 0.42); ctx.font = `600 ${Math.max(10, w * 0.07)}px Inter, sans-serif`; ctx.fillText('Files at risk', cx, y + h * 0.72);
    }
    ctx.fillStyle = '#4a4422'; ctx.beginPath(); ctx.moveTo(x - w * 0.12, y + h + 8); ctx.lineTo(x + w * 1.12, y + h + 8); ctx.lineTo(x + w * 1.03, y + h + 22); ctx.lineTo(x - w * 0.03, y + h + 22); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function shield() {
    ctx.save();
    if (on) {
      const pulse = reduce ? 0.85 : 0.75 + Math.sin(t * 3) * 0.12;
      const g = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.08);
      g.addColorStop(0, 'rgba(245,230,54,0)'); g.addColorStop(0.85, `rgba(245,230,54,${0.10 * pulse})`); g.addColorStop(1, 'rgba(245,230,54,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.1, 0, 7); ctx.fill();
      ctx.shadowColor = '#F5E636'; ctx.shadowBlur = 18; ctx.strokeStyle = `rgba(245,230,54,${pulse})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
      ctx.setLineDash([4, 10]); ctx.lineDashOffset = reduce ? 0 : -t * 30; ctx.strokeStyle = 'rgba(245,230,54,.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, R + 12, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      for (const h of hits) {
        const k = h.k / 0.6; ctx.strokeStyle = `rgba(255,255,240,${1 - k})`; ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(cx, cy, R, h.a - 0.35, h.a + 0.35); ctx.stroke();
      }
    } else {
      ctx.setLineDash([3, 9]); ctx.strokeStyle = 'rgba(242,241,230,.18)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
    if (wave >= 0) { ctx.strokeStyle = `rgba(245,230,54,${Math.max(0, 1 - wave / Math.hypot(W, H))})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(cx, cy, wave, 0, 7); ctx.stroke(); }
    ctx.restore();
  }
  function virus(x, y, r, col, ph, spikes, look, mood) {
    ctx.save(); ctx.translate(x, y);
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Math.max(2, r * 0.16); ctx.lineCap = 'round';
    for (let i = 0; i < spikes; i++) {
      const a = i / spikes * Math.PI * 2 + ph + (reduce ? 0 : Math.sin(t * 2 + ph) * 0.1), l = r * (1.32 + 0.06 * Math.sin(t * 5 + i));
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); ctx.lineTo(Math.cos(a) * l, Math.sin(a) * l); ctx.stroke();
      ctx.beginPath(); ctx.arc(Math.cos(a) * l, Math.sin(a) * l, r * 0.16, 0, 7); ctx.fill();
    }
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2, rr2 = r * (1 + 0.07 * Math.sin(a * 5 + t * 4 + ph)); i ? ctx.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2) : ctx.moveTo(Math.cos(a) * rr2, Math.sin(a) * rr2); }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(-r * 0.35, -r * 0.4, r * 0.28, 0, 7); ctx.fill();
    const ex = Math.cos(look) * r * 0.12, ey = Math.sin(look) * r * 0.12;
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(s * r * 0.36, -r * 0.08, r * 0.27, r * 0.3, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#1C1A0C'; ctx.beginPath(); ctx.arc(s * r * 0.36 + ex, -r * 0.06 + ey, r * 0.13, 0, 7); ctx.fill();
      ctx.strokeStyle = '#1C1A0C'; ctx.lineWidth = Math.max(1.5, r * 0.1);
      ctx.beginPath(); ctx.moveTo(s * r * 0.62, -r * (mood ? 0.55 : 0.48)); ctx.lineTo(s * r * 0.14, -r * (mood ? 0.38 : 0.46)); ctx.stroke();
    }
    ctx.strokeStyle = '#1C1A0C'; ctx.lineWidth = Math.max(1.5, r * 0.1); ctx.beginPath();
    if (mood) ctx.arc(0, r * 0.52, r * 0.22, Math.PI * 1.15, Math.PI * 1.85); else ctx.arc(0, r * 0.3, r * 0.2, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    ctx.restore();
  }
  function bolt(b) {
    const k = b.k / 0.7, n = 7; ctx.save(); ctx.globalAlpha = 1 - k;
    for (const [w, c] of [[6, 'rgba(245,230,54,.6)'], [2, '#fffbe0']]) {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(b.x1, b.y1);
      for (let i = 1; i < n; i++) { const f = i / n, j = (Math.random() - 0.5) * 18; ctx.lineTo(b.x1 + (b.x2 - b.x1) * f + j, b.y1 + (b.y2 - b.y1) * f - j); }
      ctx.lineTo(b.x2, b.y2); ctx.stroke();
    }
    ctx.restore();
  }
  function drawJar() {
    const { x, y, w, h } = jar;
    ctx.save();
    ctx.fillStyle = 'rgba(242,241,230,.07)'; ctx.strokeStyle = 'rgba(242,241,230,.5)'; ctx.lineWidth = 2;
    rr(x, y + h * 0.2, w, h * 0.8, 16); ctx.fill(); ctx.stroke();
    ctx.save(); rr(x + 2, y + h * 0.2 + 2, w - 4, h * 0.8 - 4, 14); ctx.clip();
    for (const m of inJar) virus(m.x, m.y, 7, m.col, m.ph, 8, t + m.ph, false);
    ctx.restore();
    ctx.fillStyle = '#F5E636'; rr(x - 4, y + h * 0.08, w + 8, h * 0.14, 6); ctx.fill();
    ctx.strokeStyle = '#403A1B'; ctx.lineWidth = 2; const lx = x + w / 2, ly = y + h * 0.15;
    rr(lx - 6, ly - 2, 12, 9, 2); ctx.stroke(); ctx.beginPath(); ctx.arc(lx, ly - 2, 4, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = 'rgba(242,241,230,.75)'; ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Quarantine', x + w / 2, y + h + 16);
    ctx.restore();
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.7);
    g.addColorStop(0, infected ? 'rgba(229,72,77,.16)' : 'rgba(245,230,54,.10)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    shield(); laptop(); drawJar();
    for (const v of vs) {
      if (v.st === 'gone') continue;
      const s = v.st === 'jar' ? 1 - v.k * 0.6 : v.st === 'zap' ? 1 + Math.sin(v.k * 40) * 0.08 : 1;
      if (v.st === 'zap' || v.st === 'jar') { ctx.save(); ctx.globalAlpha = 0.9; }
      virus(v.x, v.y, v.r * s, v.st === 'zap' ? '#F5E636' : v.col, v.ph, v.spikes, Math.atan2(cy - v.y, cx - v.x), v.st === 'fly' || v.st === 'stuck');
      if (v.st === 'zap' || v.st === 'jar') ctx.restore();
      if (v.st === 'fly' && W > 520) {
        ctx.font = '600 11px Inter, sans-serif'; ctx.textAlign = 'center'; const tw = ctx.measureText(v.label).width + 12;
        ctx.fillStyle = 'rgba(28,26,12,.75)'; rr(v.x - tw / 2, v.y + v.r * 1.5 + 2, tw, 18, 9); ctx.fill();
        ctx.fillStyle = '#F2F1E6'; ctx.fillText(v.label, v.x, v.y + v.r * 1.5 + 15);
      }
    }
    for (const b of bolts) bolt(b);
    for (const p of parts) { ctx.globalAlpha = Math.max(0, 1 - p.k / 0.7); ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
    for (const f of floats) {
      ctx.globalAlpha = Math.max(0, 1 - f.k / 0.7); ctx.fillStyle = '#F5E636'; ctx.font = '700 14px Outfit, Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y - f.k * 30);
    }
    ctx.globalAlpha = 1;
  }
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
    update(dt); draw(); requestAnimationFrame(frame);
  }
  let seeded = false;
  function start() {
    if (running) return;
    if (!seeded && W > 0) {      // a few already on their way, so it's lively from the first look
      seeded = true;
      for (let i = 0; i < (reduce ? 3 : 6); i++) { spawn(); const v = vs[vs.length - 1], k = 0.42 + Math.random() * 0.4; v.x = cx + (v.x - cx) * k; v.y = cy + (v.y - cy) * k; }
    }
    running = true; last = performance.now(); requestAnimationFrame(frame);
  }
  function pause() { running = false; }

  cv.addEventListener('pointerdown', e => {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 1e9;
    for (const v of vs) if (v.st === 'fly' || v.st === 'stuck') { const d = Math.hypot(v.x - x, v.y - y); if (d < Math.max(30, v.r * 1.9) && d < bd) { bd = d; best = v; } }
    if (best) capture(best, 'click', x, y);
  });
  sw.addEventListener('click', () => {
    on = !on; sw.setAttribute('aria-checked', on); stage.classList.toggle('off', !on);
    if (on) { wave = R * 0.4; log(infected ? 'Protection on: cleaning up…' : 'Real-time protection is on'); }
    else log('Real-time protection is off');
  });
  addEventListener('resize', size);
  new ResizeObserver(size).observe(cv);
  size();
  new IntersectionObserver(([e]) => (e.isIntersecting ? start() : pause()), { threshold: 0.1 }).observe(stage);
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : stage.getBoundingClientRect().top < innerHeight && start()));
})();
