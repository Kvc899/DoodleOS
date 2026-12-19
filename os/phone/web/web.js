// Doodle Phone Connect in the browser: the same pages as the apps (../android/assets), this is what they call `Phone`.
// The link goes straight to the computer over WebRTC; services/doodled/phoneweb.py is the other side and explains it.
// This page never loads or sends anything elsewhere: see Content-Security-Policy in index.html.
(() => {
  const K = 'doodle.', PIECE = 16000, APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const home = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''), b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
  const sha = b => crypto.subtle.digest('SHA-256', b), text = s => new TextEncoder().encode(s);
  const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, put = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  let known = get('computers', {}), target = null, searching = false, error = '', on = get('on', true), does = { clipboard: true, ...get('does', {}) };
  let pc, ch, me, pub, key, link = null, asked = null, media = {}, files = [], waiting = {}, paste = null, seen = get('seen', null), trying = false, inbox = '', streams = {}, no = 0, timer;

  // ---- our key: made once, and the browser never gives it away
  const db = f => new Promise((ok, bad) => { const o = indexedDB.open('doodle', 1); o.onupgradeneeded = () => o.result.createObjectStore('k'); o.onerror = () => bad(o.error); o.onsuccess = () => { const q = f(o.result.transaction('k', 'readwrite').objectStore('k')); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); }; });
  async function who() {
    if (me) return;
    key = await db(s => s.get('key'));
    if (!key) { key = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']); await db(s => s.put(key, 'key')); navigator.storage?.persist?.(); }
    pub = await crypto.subtle.exportKey('spki', key.publicKey);
    me = hex(await sha(pub)).slice(0, 32);
  }
  const name = () => /iPad/.test(navigator.userAgent) || APPLE && navigator.platform === 'MacIntel' ? 'iPad (browser)' : APPLE ? 'iPhone (browser)' : /Android/.test(navigator.userAgent) ? 'Android phone (browser)' : 'Phone (browser)';

  // ---- the link behind the button on the computer's page
  function read(u) {
    const q = new URLSearchParams(u.slice(u.indexOf('#') + 1)), h = q.get('h') || '', f = q.get('f') || '', m = q.get('m') || '';
    if (!/^(10|127|192\.168|172\.(1[6-9]|2\d|3[01])|169\.254)\.[\d.]{3,11}$/.test(h) || !/^[\w-]{43}$/.test(f) || !/^\d{4,5}$/.test(q.get('p') || '')) return null;
    return { h, f, p: +q.get('p'), m: /^[\w-]{1,63}$/.test(m) ? m : '', name: (q.get('n') || 'Computer').slice(0, 40) };
  }

  // ---- calling
  function over() { try { ch?.close(); pc?.close(); } catch { /* closed */ } pc = ch = null; }
  function lost() { over(); link = asked = null; inbox = ''; for (const w of Object.values(waiting)) w(new Error('The computer went away.')); waiting = {}; for (const i in streams) { files = files.filter(f => f !== streams[i].file); } streams = {}; changed(); }
  async function call(t) {
    if (trying || ch || !on || document.hidden) return;
    trying = true;
    try {
      await who();
      const c = pc = new RTCPeerConnection({ iceServers: [] }), d = ch = c.createDataChannel('doodle'), f = hex(Uint8Array.from(atob(t.f.replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0)));
      d.binaryType = 'arraybuffer';
      const o = await c.createOffer();
      await c.setLocalDescription(o);
      const ours = /a=fingerprint:sha-256 ([0-9A-F:]+)/i.exec(o.sdp)[1].replace(/:/g, '').toLowerCase(), mid = /a=mid:(\S+)/.exec(o.sdp)[1];
      const hosts = [t.h, ...(t.m ? [t.m + '.local'] : [])];
      await c.setRemoteDescription({ type: 'answer', sdp: ['v=0', 'o=- 1 1 IN IP4 0.0.0.0', 's=-', 't=0 0', 'a=group:BUNDLE ' + mid, 'a=ice-lite', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=mid:' + mid,
        'a=ice-ufrag:' + f.slice(0, 8), 'a=ice-pwd:' + f.slice(8, 40), 'a=fingerprint:sha-256 ' + f.match(/../g).join(':').toUpperCase(), 'a=setup:passive', 'a=sctp-port:5000', 'a=max-message-size:65536',
        ...hosts.map((h, i) => `a=candidate:${i + 1} 1 udp ${2113937151 - i} ${h} ${t.p} typ host`), 'a=end-of-candidates', ''].join('\r\n') });
      c.onconnectionstatechange = () => { if (pc === c && ['failed', 'closed', 'disconnected'].includes(c.connectionState)) lost(); };
      d.onclose = () => { if (ch === d) lost(); };
      let first = true;
      d.onmessage = async e => {
        if (typeof e.data !== 'string') return piece(e.data);
        inbox += e.data;
        const l = inbox.split('\n'); inbox = l.pop();
        for (const x of l) {
          const p = JSON.parse(x);
          if (!first) { try { await got(p); } catch (z) { console.error(z); } continue; }
          first = false;
          const b = p.body, sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, text(`doodle-web-1|${b.nonce}|${f}|${ours}`));      // f is what we really talk to: DTLS checked it
          link = { id: b.deviceId, name: String(b.deviceName || t.name).slice(0, 40), ip: t.h, f, t, state: {} };
          send('identity', { deviceId: me, deviceName: name(), protocolVersion: 1, deviceType: /iPad/.test(name()) ? 'tablet' : 'phone', os: 'web', pub: b64(pub), sig: b64(sig), incomingCapabilities: ['ask', 'answer', 'event', 'clipboard', 'clipboard.image', 'share.request', 'findmyphone.request', 'ping', 'mpris'] });
          if (known[link.id] && known[link.id].f !== t.f) delete known[link.id];
          if (known[link.id]) linked(); else if (!searching) { searching = true; }
          changed();
        }
      };
      await Promise.race([new Promise(r => { d.onopen = r; }), new Promise(r => setTimeout(r, 12000))]);
      if (d.readyState !== 'open' && pc === c) { over(); if (target) error = `${t.name} doesn’t answer. Is this phone in the same Wi-Fi, and is “Connect a phone” open on the computer?`; changed(); }
    } catch (e) { console.error(e); error = e.message; over(); changed(); }
    trying = false;
  }
  function retry() { if (ch || !on || document.hidden) return; const t = target || (searching ? null : Object.values(known).sort((a, b) => (b.last || 0) - (a.last || 0))[0]); if (t) call(t); }
  const paired = () => link && known[link.id];
  function linked() { const l = link; known[l.id] = { ...l.t, name: l.name, last: Date.now() }; put('computers', known); target = null; searching = false; error = ''; changed(); ask('info', {}).then(d => { l.state = d; changed(); }, () => {}); copied(); }

  // ---- messages
  function send(kind, body, more) { if (ch?.readyState !== 'open') throw new Error('The computer isn’t connected.'); const s = JSON.stringify({ id: Date.now(), type: K + kind, body, ...more }) + '\n'; for (let i = 0; i < s.length; i += PIECE / 2) ch.send(s.slice(i, i + PIECE / 2)); }
  const ask = (what, body, n = 'w' + ++no, secs = 30) => new Promise((ok, bad) => {
    const t = setTimeout(() => done(new Error('The computer didn’t answer.')), secs * 1000), done = waiting[n] = a => { clearTimeout(t); delete waiting[n]; a instanceof Error ? bad(a) : a.ok ? ok(a.data) : bad(new Error(a.error || 'That didn’t work.')); };
    try { send('ask', { ...body, n, what }); } catch (e) { done(e); }
  });
  const letters = async t => { const a = Uint8Array.from(link.f.match(/../g), x => parseInt(x, 16)), b = new Uint8Array(pub); let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; const l = (a[i] ?? -1) > (b[i] ?? -1) ? [a, b] : [b, a]; return hex(await sha(await new Blob([...l, String(t)]).arrayBuffer())).slice(0, 8).toUpperCase(); };
  async function got(p) {
    const b = p.body || {}, k = String(p.type).slice(K.length);
    if (k === 'bye') { const t = link?.t; if (t && known[link.id]) { delete known[link.id]; put('computers', known); } error = 'The computer doesn’t know this phone yet. Open Settings › Phone › Connect a phone on it.'; target = null; searching = true; return lost(); }
    if (k === 'pair') {
      if (!b.pair) { if (known[link.id]) { delete known[link.id]; put('computers', known); } else if (asked) error = 'The computer said no.'; asked = null; return changed(); }
      if (asked && !asked.them) { asked = null; return linked(); }
      if (Math.abs(b.timestamp - Date.now() / 1000) > 1800) { error = 'The clocks of the phone and the computer don’t match.'; send('pair', { pair: false }); return changed(); }
      delete known[link.id]; asked = { key: await letters(b.timestamp), stamp: b.timestamp, them: true }; return changed();
    }
    if (!paired()) return;
    if (k === 'answer') waiting[b.n]?.(b);
    else if (k === 'ask') send('answer', { n: b.n, ok: false, error: 'The phone’s browser can’t do that. The app can.' });
    else if (k === 'event') { if (b.what === 'ai') window.ai?.(JSON.stringify({ n: b.n, t: b.t })); }
    else if (k === 'clipboard') { if (does.clipboard && typeof b.content === 'string') take({ text: b.content }); }
    else if (k === 'share.request') {
      if (b.text) return take({ text: b.text });
      if (b.url) { if (/^https?:\/\//.test(b.url) && confirm(`Open this page?\n\n${b.url}`)) window.open(b.url, '_blank', 'noopener'); return; }
      const f = { id: 'f' + ++no, name: String(b.filename).slice(0, 120), size: p.payloadSize, pct: 0 };
      streams[p.payloadTransferInfo.stream] = { file: f, n: 0, l: [], clip: b.to === 'clipboard' };
      if (b.to !== 'clipboard') { files = [f, ...files].slice(0, 12); changed(); }
    } else if (k === 'findmyphone.request') ring();
    else if (k === 'ping') window.toast?.(b.message || 'Ping! The link works.');
    else if (k === 'mpris') { if (b.playerList) media = { ...media, list: b.playerList }; else if (b.player) media = { ...media, now: b }; changed(); }
  }
  function piece(d) {
    const s = streams[new DataView(d).getUint32(0)]; if (!s) return;
    s.l.push(d.slice(4)); s.n += d.byteLength - 4;
    const pct = Math.floor(s.n * 100 / s.file.size);
    if (s.n >= s.file.size) {
      delete streams[new DataView(d).getUint32(0)];
      const e = s.file.name.split('.').pop().toLowerCase(), type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', txt: 'text/plain', mp4: 'video/mp4', mp3: 'audio/mpeg' }[e] || 'application/octet-stream';
      s.file.pct = 100; s.file.blob = new Blob(s.l, { type });
      if (s.clip) { if (does.clipboard) take({ blob: s.file.blob }); } else window.toast?.(`${s.file.name} arrived.`);
      changed();
    } else if (pct >= s.file.pct + 5) { s.file.pct = pct; if (!s.clip) changed(); }
  }
  async function offer(f, more = {}) {
    const n = ++no; let at = 0;
    send('share.request', { filename: f.name || 'File', ...(f.lastModified ? { lastModified: f.lastModified } : {}), ...more }, { payloadSize: f.size, payloadTransferInfo: { stream: n } });
    while (at < f.size) {
      const part = new Uint8Array(await f.slice(at, at + (1 << 20)).arrayBuffer());
      for (let i = 0; i < part.length; i += PIECE) {
        while (ch && ch.bufferedAmount > 1 << 20) await new Promise(r => setTimeout(r, 10));
        if (ch?.readyState !== 'open') throw new Error('The computer went away.');
        const d = new Uint8Array(4 + Math.min(PIECE, part.length - i)); new DataView(d.buffer).setUint32(0, n); d.set(part.subarray(i, i + PIECE), 4); ch.send(d);
      }
      at += part.length;
    }
    while (ch?.bufferedAmount) await new Promise(r => setTimeout(r, 20));
    if (ch?.readyState !== 'open') throw new Error('The computer went away.');
  }

  // ---- clipboard: browsers only allow it while the page is in front, and iPhones only after a tap
  const saw = m => { seen = m; put('seen', m); };                              // only a mark of it, not what was copied
  async function look() {
    const i = (await navigator.clipboard.read())[0], k = i?.types.find(t => /^image\/(png|jpeg|webp)$/.test(t));
    const pic = k && await i.getType(k), t = !pic && i?.types.includes('text/plain') ? await (await i.getType('text/plain')).text() : '';
    return { pic, t, mark: hex(await sha(pic ? await pic.arrayBuffer() : text(t))).slice(0, 16) };
  }
  async function take(c, tapped) {
    if (!tapped && c.text != null && hex(await sha(text(c.text))).slice(0, 16) === seen) return;      // after coming back the computer says it once more
    try { if (c.text != null) await navigator.clipboard.writeText(c.text); else await navigator.clipboard.write([new ClipboardItem({ [c.blob.type]: c.blob })]); paste = null; saw(c.text != null ? hex(await sha(text(c.text))).slice(0, 16) : await look().then(x => x.mark).catch(() => null)); if (tapped) window.toast?.('Copied.'); }
    catch { paste = c; if (tapped) window.toast?.('The browser didn’t allow it.'); }
    changed();
  }
  async function copied(tapped) {
    if (!paired() || !does.clipboard && !tapped || APPLE && !tapped || paste && !tapped) return;
    if (!tapped && (await navigator.permissions?.query({ name: 'clipboard-read' }).catch(() => null))?.state === 'denied') return;
    try {
      const { pic, t, mark } = await look();
      if (!pic && !t) { if (tapped) window.toast?.('There’s nothing on the clipboard.'); return; }
      if (mark === seen && !tapped) return;
      saw(mark);
      if (pic) await offer(new File([pic], 'Clipboard.' + pic.type.split('/')[1]), { to: 'clipboard' }); else send('clipboard', { content: t.slice(0, 1 << 20) });
      window.toast?.('It’s on the computer’s clipboard.');
    } catch { if (tapped) window.toast?.('The browser didn’t allow it.'); }
  }
  let sound;
  function ring() {
    navigator.vibrate?.([400, 200, 400, 200, 400]);
    try { sound ??= new AudioContext(); sound.resume(); for (let i = 0; i < 12; i++) { const o = sound.createOscillator(), g = sound.createGain(); o.frequency.value = 1900; g.gain.value = 0.6; o.connect(g).connect(sound.destination); o.start(sound.currentTime + i * 0.4); o.stop(sound.currentTime + i * 0.4 + 0.2); } } catch { /* no sound */ }
    window.toast?.('Here I am!');
  }
  addEventListener('pointerdown', () => { try { sound ??= new AudioContext(); sound.resume(); } catch { /* no sound */ } }, { once: true });      // sound is only allowed after a first tap

  function pick() {
    const i = document.createElement('input'); i.type = 'file'; i.multiple = true;
    i.onchange = async () => { const l = [...i.files]; try { for (const f of l) await offer(f, { numberOfFiles: l.length }); window.toast(l.length === 1 ? 'It’s on the computer.' : `${l.length} files are on the computer.`); } catch { window.toast('It didn’t arrive. Try again.'); } };
    i.click();
  }
  async function save(id) {
    const f = files.find(x => x.id === id); if (!f?.blob) return;
    const x = new File([f.blob], f.name, { type: f.blob.type });
    if (APPLE && navigator.canShare?.({ files: [x] })) { try { await navigator.share({ files: [x] }); } catch { return; } }      // "Save to Files", or straight into another app
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(f.blob); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    files = files.filter(y => y !== f); changed();
  }

  const changed = () => window.changed?.();
  const ACT = {
    search: b => { searching = !!b.on; if (!b.on) { target = null; error = ''; if (!paired()) over(), link = null; } retry(); }, again: () => { error = ''; retry(); }, fresh: () => { target = null; error = ''; lost(); },
    address: b => { const t = read(b.host || ''); if (!t) { error = 'That isn’t the link from the computer.'; return; } error = ''; target = t; lost(); retry(); },
    pair: async () => { const t = Math.floor(Date.now() / 1000); if (asked?.them) return ACT.answer({ yes: true }); asked = { key: await letters(t), stamp: t, them: false }; send('pair', { pair: true, timestamp: t }); changed(); setTimeout(() => { if (asked?.stamp === t) { asked = null; error = 'The computer didn’t answer in time. Try again.'; changed(); } }, 30000); },
    answer: b => { const a = asked; asked = null; if (a) send('pair', { pair: !!b.yes }); if (a?.them && b.yes) linked(); },
    forget: b => { const here = link?.id === b.id; if (here) { try { send('pair', { pair: false }); } catch { /* gone */ } } delete known[b.id]; put('computers', known); if (here) setTimeout(lost, 200); },
    use: b => { if (!known[b.id]) return; known[b.id].last = Date.now(); put('computers', known); lost(); retry(); },
    on: b => { on = b.on; put('on', on); on ? retry() : lost(); }, switch: b => { does[b.key] = b.on; put('does', does); if (b.on) copied(); },
    open: b => { if (/^https?:\/\//.test(b.url)) window.open(b.url, '_blank', 'noopener'); },
    files: pick, clipboard: () => copied(true), take: () => paste && take(paste, true), save: b => save(b.id), send: b => send(b.kind, b.body),
  };
  window.Phone = {
    state: () => JSON.stringify({ web: true, ios: false, me: name(), on, searching: searching || !!target && !paired(), target: target?.name || '', error, network: '', media, files: files.map(({ blob, ...f }) => f), paste: paste ? paste.text?.slice(0, 80) ?? 'A picture' : '',
      install: home ? '' : APPLE ? (paired() ? 'To keep it: tap Share, then “Add to Home Screen”. The icon connects once more.' : 'Want to keep it? First tap Share, then “Add to Home Screen”, and connect from that icon.') : 'To keep it: open the browser’s menu ⋮ and tap “Add to Home screen” or “Install app”.',
      link: paired() ? { id: link.id, name: link.name, ip: link.ip, state: link.state } : undefined, known: Object.entries(known).map(([id, k]) => ({ id, name: k.name, here: paired() && link.id === id })),
      found: link && !paired() ? [{ id: link.id, name: link.name, ask: asked || undefined }] : [], can: { battery: true, quiet: true, clipboard: true }, does }),
    act: (w, j) => { const b = JSON.parse(j); if (w !== 'send') error = w === 'address' ? error : ''; Promise.resolve().then(() => ACT[w]?.(b)).catch(e => { error = e.message; }).then(() => { if (w !== 'send') changed(); }); },
    ask: (n, w, j) => { ask(w, JSON.parse(j), n, w === 'ai' ? 600 : 30).then(d => window.answered(JSON.stringify({ n, ok: true, data: d })), e => window.answered(JSON.stringify({ n, ok: false, error: e.message }))); },
  };

  target = read(location.hash);                                                 // on an iPhone the # stays in the address, so the icon on the home screen has it too
  if (target && Object.values(known).some(k => k.f === target.f)) { for (const k of Object.values(known)) if (k.f === target.f) Object.assign(k, { h: target.h, p: target.p, last: Date.now() }); target = null; }
  addEventListener('hashchange', () => { const t = read(location.hash); if (t) { target = t; error = ''; lost(); retry(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { retry(); if (paired()) copied(); } });
  addEventListener('focus', () => copied());
  timer = setInterval(retry, 5000); setTimeout(retry, 0);
  if (!APPLE) { const m = document.createElement('link'); m.rel = 'manifest'; m.href = 'manifest.webmanifest'; document.head.append(m); }
  navigator.serviceWorker?.register('sw.js').catch(() => {});
})();
