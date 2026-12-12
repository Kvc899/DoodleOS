// The DoodleOS cloud: accounts and sync, the Doodle Store, shared themes, family messages and the remote-help relay.
//
// What it can't do matters as much as what it does:
//   * It never gets a password. The computer turns the password into two keys; one signs in (kept here only as a hash), the
//     other never leaves the computer and locks everything that's synced. Synced data and family messages arrive locked.
//   * Remote help passes locked pictures and key presses along and keeps none of them.
//   * Apps and themes are shown to others only after the owner has looked at them (admin routes), and DoodleOS itself checks
//     every app's Doodle Signature again before it installs.
//   * No email addresses, names or IP addresses are stored. Limits use a hash of the address that's useless after a day.
const JSON_H = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;
const MAX = { item: 400_000, letter: 40_000, app: 10 * 1024 * 1024, picture: 2_500_000, icons: 1_500_000 };

class Stop extends Error { constructor(status, message) { super(message); this.status = status; } }
const json = (d, status = 200, h = {}) => new Response(JSON.stringify(d), { status, headers: { ...JSON_H, ...h } });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async (x) => hex(await crypto.subtle.digest('SHA-256', typeof x === 'string' ? new TextEncoder().encode(x) : x));
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const need = (ok, message, status = 400) => { if (!ok) throw new Stop(status, message); };
const str = (v, min, max, what) => { need(typeof v === 'string' && v.length >= min && v.length <= max, `${what} isn't right`); return v; };
const B64 = /^[A-Za-z0-9+/_=-]+$/;
const key = (v, what) => { need(typeof v === 'string' && v.length >= 40 && v.length <= 2000 && B64.test(v), `${what} isn't right`); return v; };
const USER = /^[a-z][a-z0-9_]{2,19}$/;
const TAKEN = new Set(['admin', 'administrator', 'doodle', 'doodleos', 'root', 'system', 'support', 'help', 'official', 'moderator', 'gemma', 'kvchub', 'everyone', 'anyone', 'null', 'undefined']);
const APP = /^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*){1,5}$/;

async function body(req, most = 500_000) {
  need(+(req.headers.get('Content-Length') || 0) <= most, 'That is too big', 413);
  const b = await req.arrayBuffer();
  need(b.byteLength <= most, 'That is too big', 413);
  return b;
}
async function read(req, most) {
  try { const d = JSON.parse(new TextDecoder().decode(await body(req, most))); need(d && typeof d === 'object', 'Bad request'); return d; }
  catch (e) { if (e instanceof Stop) throw e; throw new Stop(400, 'Bad request'); }
}

// Slows down guessing and flooding: at most `n` times per `secs` for one key.
async function limit(env, k, n, secs) {
  const t = now(), r = await env.DB.prepare('insert into rates(k, n, until) values (?1, 1, ?2) on conflict(k) do update set n = case when until < ?3 then 1 else n + 1 end, until = case when until < ?3 then ?2 else until end returning n, until').bind(k, t + secs, t).first();
  if (r.n > n) throw new Stop(429, `Too many tries. Wait ${Math.max(1, Math.ceil((r.until - t) / 60))} minutes.`);
}
async function who(req, env) {           // a hash of the network address that changes every day and can't be turned back
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  return (await sha(`${Math.floor(now() / DAY)}|${env.PEPPER || 'local'}|${ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip}`)).slice(0, 24);
}
async function account(req, env, must = true) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') || '');
  const s = m && await env.DB.prepare('select s.token, s.account, s.seen, a.user, a.blocked from sessions s join accounts a on a.id = s.account where s.token = ?').bind(await sha(m[1])).first();
  if (!s) { need(!must, 'Sign in first', 401); return null; }
  need(!s.blocked, 'This account is blocked', 403);
  if (now() - s.seen > 3600) await env.DB.prepare('update sessions set seen = ? where token = ?').bind(now(), s.token).run();
  return s;
}
async function session(env, id, device) {
  const token = random(32), t = now();
  await env.DB.batch([env.DB.prepare('insert into sessions values (?, ?, ?, ?, ?)').bind(await sha(token), id, String(device || 'A computer').slice(0, 60), t, t),
    env.DB.prepare('delete from sessions where account = ?1 and token not in (select token from sessions where account = ?1 order by seen desc limit 20)').bind(id)]);
  return token;
}
const admin = (req, env) => need(env.ADMIN_KEY && same(req.headers.get('Authorization') || '', 'Bearer ' + env.ADMIN_KEY), 'Not found', 404);

const R = [];
const on = (method, path, fn) => R.push([method, new RegExp('^/v1' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn]);

// ---------------------------------------------------------------- accounts
on('POST', '/account/new', async (req, env) => {
  const d = await read(req), user = str(d.user, 3, 20, 'The user name').toLowerCase();
  need(USER.test(user), 'A user name has 3 to 20 letters, digits or _, and starts with a letter');
  need(!TAKEN.has(user) && !user.startsWith('doodle'), 'That user name is taken', 409);
  await limit(env, 'new|' + await who(req, env), 5, DAY);
  const id = random(12), salt = random(16), rsalt = await sha(salt);
  const r = await env.DB.prepare('insert or ignore into accounts(id, user, auth, salt, wrap, rauth, rwrap, made) values (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, user, await sha(salt + key(d.auth, 'The key')), salt, key(d.wrap, 'The key'), await sha(rsalt + key(d.rauth, 'The recovery key')), key(d.rwrap, 'The recovery key'), now()).run();
  need(r.meta.changes === 1, 'That user name is taken', 409);
  return json({ token: await session(env, id, d.device), user });
});
async function enter(req, env, d, col) {
  const user = str(d.user, 1, 40, 'The user name').toLowerCase().trim();
  await limit(env, 'in|' + user, 12, 900);
  await limit(env, 'in|' + await who(req, env), 40, 3600);
  const a = await env.DB.prepare('select * from accounts where user = ?').bind(user).first();
  const salt = a ? (col === 'rauth' ? await sha(a.salt) : a.salt) : 'nobody', got = await sha(salt + key(d[col], 'The key'));
  need(a && same(got, a[col]), col === 'rauth' ? 'That user name and recovery code don’t belong together' : 'That user name and password don’t belong together', 403);
  need(!a.blocked, 'This account is blocked', 403);
  return a;
}
on('POST', '/account/in', async (req, env) => { const d = await read(req), a = await enter(req, env, d, 'auth'); return json({ token: await session(env, a.id, d.device), user: a.user, wrap: a.wrap }); });
on('POST', '/account/recover', async (req, env) => {        // the recovery code opens the account; the same request sets the new password
  const d = await read(req), a = await enter(req, env, d, 'rauth');
  if (!d.auth) return json({ rwrap: a.rwrap });
  await env.DB.batch([env.DB.prepare('update accounts set auth = ?, wrap = ? where id = ?').bind(await sha(a.salt + key(d.auth, 'The key')), key(d.wrap, 'The key'), a.id), env.DB.prepare('delete from sessions where account = ?').bind(a.id)]);
  return json({ token: await session(env, a.id, d.device), user: a.user });
});
on('POST', '/account/password', async (req, env) => {
  const s = await account(req, env), d = await read(req), a = await env.DB.prepare('select * from accounts where id = ?').bind(s.account).first();
  await limit(env, 'pw|' + s.account, 10, 3600);
  need(same(await sha(a.salt + key(d.old, 'The key')), a.auth), 'The old password isn’t right', 403);
  await env.DB.batch([env.DB.prepare('update accounts set auth = ?, wrap = ? where id = ?').bind(await sha(a.salt + key(d.auth, 'The key')), key(d.wrap, 'The key'), a.id), env.DB.prepare('delete from sessions where account = ? and token != ?').bind(a.id, s.token)]);
  return json({ ok: true });
});
on('GET', '/account', async (req, env) => {
  const s = await account(req, env), l = await env.DB.prepare('select token, device, made, seen from sessions where account = ? order by seen desc').bind(s.account).all();
  return json({ user: s.user, devices: l.results.map(x => ({ id: x.token.slice(0, 16), device: x.device, made: x.made, seen: x.seen, here: x.token === s.token })) });
});
on('POST', '/account/out', async (req, env) => {            // this computer, or {id} for another one
  const s = await account(req, env), d = await read(req);
  await env.DB.prepare('delete from sessions where account = ? and substr(token, 1, 16) = ?').bind(s.account, d.id ? str(d.id, 16, 16, 'The computer') : s.token.slice(0, 16)).run();
  return json({ ok: true });
});
on('POST', '/account/delete', async (req, env) => {         // everything goes, also reviews and themes; published apps stay up without an owner only until the admin takes them down
  const s = await account(req, env), d = await read(req), a = await env.DB.prepare('select * from accounts where id = ?').bind(s.account).first();
  need(same(await sha(a.salt + key(d.auth, 'The key')), a.auth), 'The password isn’t right', 403);
  const themes = await env.DB.prepare('select id from themes where account = ?').bind(a.id).all();
  const voted = await env.DB.prepare('select app from reviews where account = ?').bind(a.id).all();
  for (const t of themes.results) await Promise.all([env.FILES.delete(`theme/${t.id}/wallpaper`), env.FILES.delete(`theme/${t.id}/icons`)]);
  await env.DB.batch([...['sessions', 'items', 'reviews', 'themes', 'likes', 'reports', 'uploads'].map(t => env.DB.prepare(`delete from ${t} where account = ?`).bind(a.id)),
    env.DB.prepare('delete from letters where box in (select id from boxes where account = ?)').bind(a.id), env.DB.prepare('delete from boxes where account = ?').bind(a.id), env.DB.prepare("update apps set state = 'gone' where account = ?").bind(a.id), env.DB.prepare('delete from accounts where id = ?').bind(a.id)]);
  for (const v of voted.results) await recount(env, v.app);
  return json({ ok: true });
});

// ---------------------------------------------------------------- sync: small locked blobs with a version, so two computers don't overwrite each other
on('GET', '/sync', async (req, env) => {
  const s = await account(req, env), since = +(new URL(req.url).searchParams.get('since') || 0), l = await env.DB.prepare('select name, v, at, data from items where account = ? and at > ?').bind(s.account, since).all();
  return json({ items: l.results });
});
on('PUT', '/sync/:name', async (req, env, p) => {
  const s = await account(req, env), d = await read(req, MAX.item + 1000);
  need(/^[a-z][a-z0-9-]{0,40}$/.test(p.name), 'Bad name'); need(Number.isInteger(d.v) && d.v >= 0, 'Bad version');
  str(d.data, 1, MAX.item, 'The data'); await limit(env, 'sync|' + s.account, 600, 3600);
  const n = await env.DB.prepare('select count(*) c from items where account = ? and name != ?').bind(s.account, p.name).first(); need(n.c < 30, 'Too many things are synced', 413);
  const r = await env.DB.prepare('insert into items values (?1, ?2, ?3, ?4, ?5) on conflict(account, name) do update set v = ?3, data = ?4, at = ?5 where v = ?3 - 1').bind(s.account, p.name, d.v + 1, d.data, now()).run();
  if (!r.meta.changes) return json({ error: 'newer', item: await env.DB.prepare('select name, v, at, data from items where account = ? and name = ?').bind(s.account, p.name).first() }, 409);
  return json({ v: d.v + 1 });
});

// ---------------------------------------------------------------- family: locked letters between a parent's computer and a child's
on('POST', '/box', async (req, env) => {
  const s = await account(req, env), n = await env.DB.prepare('select count(*) c from boxes where account = ?').bind(s.account).first(); need(n.c < 20, 'Too many computers');
  const id = random(16); await env.DB.prepare('insert into boxes values (?, ?, ?)').bind(id, s.account, now()).run(); return json({ id });
});
const box = async (env, id) => { need(/^[0-9a-f]{32}$/.test(id) && await env.DB.prepare('select 1 from boxes where id = ?').bind(id).first(), 'This computer isn’t connected any more', 404); };
on('POST', '/box/:id/:lane', async (req, env, p) => {
  need(['child', 'parent'].includes(p.lane), 'Bad lane'); await limit(env, 'box|' + p.id, 400, 3600); await box(env, p.id);
  const d = await read(req, MAX.letter + 1000);
  await env.DB.batch([env.DB.prepare('insert into letters(box, lane, data, at) values (?, ?, ?, ?)').bind(p.id, p.lane, str(d.data, 1, MAX.letter, 'The letter'), now()),
    env.DB.prepare('delete from letters where box = ?1 and lane = ?2 and n not in (select n from letters where box = ?1 and lane = ?2 order by n desc limit 60)').bind(p.id, p.lane)]);
  return json({ ok: true });
});
on('GET', '/box/:id/:lane', async (req, env, p) => {
  await box(env, p.id);
  const l = await env.DB.prepare('select n, data, at from letters where box = ? and lane = ? and n > ? order by n limit 60').bind(p.id, p.lane, +(new URL(req.url).searchParams.get('after') || 0)).all();
  return json({ letters: l.results });
});
on('DELETE', '/box/:id', async (req, env, p) => { const s = await account(req, env); await env.DB.batch([env.DB.prepare('delete from letters where box in (select id from boxes where id = ? and account = ?)').bind(p.id, s.account), env.DB.prepare('delete from boxes where id = ? and account = ?').bind(p.id, s.account)]); return json({ ok: true }); });

// ---------------------------------------------------------------- the Doodle Store
const card = a => ({ ...JSON.parse(a.listing), id: a.id, version: a.version, size: a.size, sha256: a.sha256, changed: a.changed, downloads: a.downloads, rating: a.votes ? Math.round(10 * a.stars / a.votes) / 10 : null, votes: a.votes });
async function recount(env, app) { await env.DB.prepare('update apps set stars = (select coalesce(sum(stars), 0) from reviews where app = ?1 and hidden = 0), votes = (select count(*) from reviews where app = ?1 and hidden = 0) where id = ?1').bind(app).run(); }
on('GET', '/store', async (req, env) => {
  const q = new URL(req.url).searchParams, s = (q.get('q') || '').trim().slice(0, 60).toLowerCase(), sort = { new: 'made desc', top: '(stars + 12.0) / (votes + 4) desc, votes desc', popular: 'downloads desc' }[q.get('sort')] || 'downloads desc';
  const like = '%' + s.replace(/[\\%_]/g, '\\$&') + '%';
  const l = await env.DB.prepare(`select * from apps where state = 'ok' and (?1 = '%%' or lower(listing) like ?1 escape '\\' or id like ?1 escape '\\') order by ${sort} limit 60`).bind(like).all();
  return json({ apps: l.results.map(card) }, 200, { 'Cache-Control': 'public, max-age=120' });
});
on('GET', '/store/mine', async (req, env) => { const s = await account(req, env), l = await env.DB.prepare('select app, version, state, note, at from uploads where account = ? order by at desc limit 50').bind(s.account).all(); return json({ uploads: l.results }); });
on('GET', '/store/:id', async (req, env, p) => {
  const a = await env.DB.prepare("select * from apps where id = ? and state = 'ok'").bind(p.id).first(); need(a, 'That app isn’t in the Doodle Store', 404);
  const s = await account(req, env, false), l = await env.DB.prepare('select user, stars, body, version, at, account from reviews where app = ? and hidden = 0 order by at desc limit 50').bind(p.id).all();
  return json({ ...card(a), reviews: l.results.map(({ account: x, ...r }) => ({ ...r, mine: !!s && x === s.account })) });
});
on('GET', '/store/:id/icon', async (req, env, p) => picture(await env.FILES.getWithMetadata(`app/${p.id}/icon`, 'arrayBuffer')));
on('GET', '/store/:id/file', async (req, env, p) => {
  const a = await env.DB.prepare("select * from apps where id = ? and state = 'ok'").bind(p.id).first(); need(a, 'That app isn’t in the Doodle Store', 404);
  const f = await env.FILES.get(`app/${p.id}/${a.version}`, 'arrayBuffer'); need(f, 'The app’s file is missing', 404);
  try { await limit(env, `dl|${p.id}|${await who(req, env)}`, 1, DAY); await env.DB.prepare('update apps set downloads = downloads + 1 where id = ?').bind(p.id).run(); } catch { /* counted today already */ }
  return new Response(f, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${p.id}.doodle"`, 'X-Content-Type-Options': 'nosniff' } });
});
on('PUT', '/store/:id/:version', async (req, env, p) => {    // `doodle publish`: it waits until the owner has looked at it
  const s = await account(req, env); need(APP.test(p.id) && p.id.length <= 80, 'That app id isn’t right'); need(/^\d{1,5}(\.\d{1,5}){0,3}$/.test(p.version), 'That version isn’t right');
  await limit(env, 'up|' + s.account, 10, DAY);
  const mine = await env.DB.prepare('select account from apps where id = ? union select account from uploads where app = ?').bind(p.id, p.id).all(); need(mine.results.every(x => x.account === s.account), 'Somebody else has that app id', 409);
  need(!await env.DB.prepare("select 1 from uploads where app = ? and version = ? and state = 'ok'").bind(p.id, p.version).first(), 'That version is out already. Raise the version.', 409);
  const f = await body(req, MAX.app); need(f.byteLength > 100, 'The app’s file is empty');
  const wait = await env.DB.prepare("select count(*) c from uploads where state = 'pending' and account = ? and not (app = ? and version = ?)").bind(s.account, p.id, p.version).first(); need(wait.c < 5, 'Five of your apps are waiting already');
  const sum = await sha(f); await env.FILES.put(`wait/${p.id}/${p.version}`, f, { expirationTtl: 60 * DAY });
  await env.DB.prepare("insert into uploads(app, version, account, sha256, size, listing, state, at) values (?, ?, ?, ?, ?, '{}', 'pending', ?) on conflict(app, version) do update set sha256 = excluded.sha256, size = excluded.size, state = 'pending', note = null, at = excluded.at").bind(p.id, p.version, s.account, sum, f.byteLength, now()).run();
  return json({ ok: true, sha256: sum, state: 'pending' });
});
on('POST', '/store/:id/review', async (req, env, p) => {
  const s = await account(req, env), d = await read(req), a = await env.DB.prepare("select version, account from apps where id = ? and state = 'ok'").bind(p.id).first(); need(a, 'That app isn’t in the Doodle Store', 404);
  need(a.account !== s.account, 'You can’t review your own app', 403); await limit(env, 'rev|' + s.account, 20, DAY);
  if (d.remove) await env.DB.prepare('delete from reviews where app = ? and account = ?').bind(p.id, s.account).run();
  else { need([1, 2, 3, 4, 5].includes(d.stars), 'Pick 1 to 5 stars');
    await env.DB.prepare('insert into reviews(app, account, user, stars, body, version, at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7) on conflict(app, account) do update set stars = ?4, body = ?5, version = ?6, at = ?7').bind(p.id, s.account, s.user, d.stars, str(d.text || '', 0, 1000, 'The review').trim(), a.version, now()).run(); }
  await recount(env, p.id); return json({ ok: true });
});
on('POST', '/report', async (req, env) => {                 // three different people: hidden until the owner has looked
  const s = await account(req, env), d = await read(req); need(['app', 'review', 'theme'].includes(d.what), 'Bad report'); await limit(env, 'rep|' + s.account, 20, DAY);
  const id = str(d.id, 1, 120, 'The report'); await env.DB.prepare('insert or ignore into reports values (?, ?, ?, ?, ?)').bind(d.what, id, s.account, str(d.why || '', 0, 500, 'The reason'), now()).run();
  const n = await env.DB.prepare('select count(*) c from reports where what = ? and id = ?').bind(d.what, id).first();
  if (n.c >= 3 && d.what === 'review') { const i = id.indexOf('/'); await env.DB.prepare('update reviews set hidden = 1 where app = ? and user = ?').bind(id.slice(0, i), id.slice(i + 1)).run(); await recount(env, id.slice(0, i)); }
  if (n.c >= 3 && d.what === 'theme') await env.DB.prepare("update themes set state = 'pending' where id = ?").bind(id).run();
  return json({ ok: true });
});

// ---------------------------------------------------------------- themes
function kind(b) {                                          // what the first bytes say it is, not what it's called
  const u = new Uint8Array(b.slice(0, 16)), t = String.fromCharCode(...u);
  return t.startsWith('\x89PNG\r\n') ? 'image/png' : u[0] === 0xff && u[1] === 0xd8 ? 'image/jpeg' : t.startsWith('RIFF') && t.slice(8, 12) === 'WEBP' ? 'image/webp' : null;
}
const picture = r => { const t = r.value && kind(r.value); need(t, 'Not there', 404); return new Response(r.value, { headers: { 'Content-Type': t, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } }); };
on('GET', '/themes', async (req, env) => {
  const q = new URL(req.url).searchParams, l = await env.DB.prepare(`select id, user, name, accent, wallpaper, icons, at, likes, used from themes where state = 'ok' order by ${q.get('sort') === 'new' ? 'at desc' : 'likes desc, used desc, at desc'} limit 60`).all();
  const s = await account(req, env, false), mine = s ? new Set((await env.DB.prepare('select theme from likes where account = ?').bind(s.account).all()).results.map(x => x.theme)) : new Set();
  return json({ themes: l.results.map(t => ({ ...t, liked: mine.has(t.id) })) });
});
on('GET', '/themes/mine', async (req, env) => { const s = await account(req, env), l = await env.DB.prepare('select id, name, accent, wallpaper, icons, state, at, likes, used from themes where account = ? order by at desc').bind(s.account).all(); return json({ themes: l.results }); });
on('POST', '/themes', async (req, env) => {                 // a form: name, accent, wallpaper (picture), icons (zip of SVGs)
  const s = await account(req, env); await limit(env, 'theme|' + s.account, 8, DAY); need(+(req.headers.get('Content-Length') || 0) < MAX.picture + MAX.icons + 10000, 'That is too big', 413);
  const f = await req.formData(), name = str(String(f.get('name') || '').trim(), 2, 30, 'The name'), accent = String(f.get('accent') || ''); need(/^#[0-9A-Fa-f]{6}$/.test(accent), 'That colour isn’t right');
  const w = f.get('wallpaper'), i = f.get('icons'), id = random(8); let wt = null, ih = null;
  if (w && w.size) { need(w.size <= MAX.picture, 'The picture can be 2.5 MB at most', 413); const b = await w.arrayBuffer(); wt = kind(b); need(wt, 'Use a PNG, JPEG or WebP picture'); wt = wt.slice(6); await env.FILES.put(`theme/${id}/wallpaper`, b); }
  if (i && i.size) { need(i.size <= MAX.icons, 'The icons can be 1.5 MB at most', 413); const b = await i.arrayBuffer(); need(new Uint8Array(b)[0] === 0x50 && new Uint8Array(b)[1] === 0x4b, 'The icons must be a zip'); ih = await sha(b); await env.FILES.put(`theme/${id}/icons`, b); }
  await env.DB.prepare('insert into themes(id, account, user, name, accent, wallpaper, icons, at) values (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, s.account, s.user, name, accent.toUpperCase(), wt, ih, now()).run();
  return json({ ok: true, id, state: 'pending' });
});
on('GET', '/themes/:id/wallpaper', async (req, env, p) => picture(await env.FILES.getWithMetadata(`theme/${p.id}/wallpaper`, 'arrayBuffer')));
on('GET', '/themes/:id/icons', async (req, env, p) => { const b = await env.FILES.get(`theme/${p.id}/icons`, 'arrayBuffer'); need(b, 'Not there', 404); return new Response(b, { headers: { 'Content-Type': 'application/zip', 'X-Content-Type-Options': 'nosniff' } }); });
on('POST', '/themes/:id/like', async (req, env, p) => {
  const s = await account(req, env), d = await read(req);
  need(await env.DB.prepare("select 1 from themes where id = ? and state = 'ok'").bind(p.id).first(), 'Not there', 404);
  await env.DB.prepare(d.on ? 'insert or ignore into likes values (?, ?)' : 'delete from likes where theme = ? and account = ?').bind(p.id, s.account).run();
  await env.DB.prepare('update themes set likes = (select count(*) from likes where theme = ?1) where id = ?1').bind(p.id).run(); return json({ ok: true });
});
on('POST', '/themes/:id/used', async (req, env, p) => { await limit(env, `use|${p.id}|${await who(req, env)}`, 1, DAY).then(() => env.DB.prepare('update themes set used = used + 1 where id = ?').bind(p.id).run()).catch(() => {}); return json({ ok: true }); });
on('DELETE', '/themes/:id', async (req, env, p) => { const s = await account(req, env), r = await env.DB.prepare('delete from themes where id = ? and account = ?').bind(p.id, s.account).run(); if (r.meta.changes) await Promise.all([env.FILES.delete(`theme/${p.id}/wallpaper`), env.FILES.delete(`theme/${p.id}/icons`), env.DB.prepare('delete from likes where theme = ?').bind(p.id).run()]); return json({ ok: true }); });

// ---------------------------------------------------------------- the owner's routes (cloud-admin.py)
on('GET', '/admin/queue', async (req, env) => { admin(req, env); const [a, b, c] = await env.DB.batch([env.DB.prepare("select u.app, u.version, u.sha256, u.size, u.at, a.user from uploads u join accounts a on a.id = u.account where u.state = 'pending' order by u.at"), env.DB.prepare("select id, user, name, accent, wallpaper, icons, at from themes where state = 'pending' order by at"), env.DB.prepare('select what, id, count(*) n, group_concat(why, \' | \') why from reports group by what, id order by n desc limit 100')]); return json({ apps: a.results, themes: b.results, reports: c.results }); });
on('GET', '/admin/app/:id/:version', async (req, env, p) => { admin(req, env); const f = await env.FILES.get(`wait/${p.id}/${p.version}`, 'arrayBuffer'); need(f, 'Not there', 404); return new Response(f); });
on('POST', '/admin/app/:id/:version', async (req, env, p) => {   // {ok, note, listing, icon}: the listing was read from the app itself by cloud-admin.py, after checking its signature
  admin(req, env); const d = await read(req, 2_000_000), u = await env.DB.prepare('select * from uploads where app = ? and version = ?').bind(p.id, p.version).first(); need(u, 'Not there', 404);
  if (!d.ok) { await env.DB.prepare("update uploads set state = 'no', note = ? where app = ? and version = ?").bind(String(d.note || '').slice(0, 500), p.id, p.version).run(); await env.FILES.delete(`wait/${p.id}/${p.version}`); return json({ ok: true }); }
  const f = await env.FILES.get(`wait/${p.id}/${p.version}`, 'arrayBuffer'); need(f && await sha(f) === u.sha256 && d.sha256 === u.sha256, 'The file changed since you looked at it', 409);
  const old = await env.DB.prepare('select version from apps where id = ?').bind(p.id).first(), t = now();
  await env.FILES.put(`app/${p.id}/${p.version}`, f);
  if (d.icon) await env.FILES.put(`app/${p.id}/icon`, Uint8Array.from(atob(d.icon), c => c.charCodeAt(0)));
  await env.DB.batch([env.DB.prepare("insert into apps(id, account, state, version, listing, sha256, size, made, changed) values (?1, ?2, 'ok', ?3, ?4, ?5, ?6, ?7, ?7) on conflict(id) do update set state = 'ok', version = ?3, listing = ?4, sha256 = ?5, size = ?6, changed = ?7").bind(p.id, u.account, p.version, JSON.stringify(d.listing), u.sha256, u.size, t),
    env.DB.prepare("update uploads set state = 'ok', note = null where app = ? and version = ?").bind(p.id, p.version)]);
  await env.FILES.delete(`wait/${p.id}/${p.version}`); if (old && old.version !== p.version) await env.FILES.delete(`app/${p.id}/${old.version}`);
  return json({ ok: true });
});
on('POST', '/admin/do', async (req, env) => {               // {what: app|theme|review|user|report, id, to}
  admin(req, env); const d = await read(req), id = String(d.id);
  if (d.what === 'app') await env.DB.prepare('update apps set state = ? where id = ?').bind(d.to === 'ok' ? 'ok' : 'gone', id).run();
  if (d.what === 'theme') await env.DB.prepare('update themes set state = ? where id = ?').bind(d.to === 'ok' ? 'ok' : 'no', id).run();
  if (d.what === 'review') { const i = id.indexOf('/'); await env.DB.prepare('update reviews set hidden = ? where app = ? and user = ?').bind(d.to === 'ok' ? 0 : 1, id.slice(0, i), id.slice(i + 1)).run(); await recount(env, id.slice(0, i)); }
  if (d.what === 'user') await env.DB.prepare('update accounts set blocked = ? where user = ?').bind(d.to === 'ok' ? 0 : 1, id).run();
  if (d.what === 'report' || d.to === 'ok') await env.DB.prepare('delete from reports where id = ?').bind(id).run();
  return json({ ok: true });
});

// ---------------------------------------------------------------- remote help: one room, two people, nothing kept
// The computer that shares makes the room; the helper joins with the first half of the code. Everything that goes through is
// locked with a key made from the second half, which this server never sees.
on('GET', '/help/:room', async (req, env, p) => {
  need(/^[0-9]{6}$/.test(p.room), 'That code isn’t right'); need(req.headers.get('Upgrade') === 'websocket', 'Use a WebSocket', 426);
  const role = new URL(req.url).searchParams.get('role'); need(['host', 'viewer'].includes(role), 'Bad role');
  await limit(env, `help|${role}|${await who(req, env)}`, role === 'host' ? 30 : 20, 900);
  if (role === 'viewer') { const o = req.headers.get('Origin'); need(!o || new URL(o).host === new URL(req.url).host, 'Bad origin', 403); }
  return env.ROOMS.get(env.ROOMS.idFromName(p.room)).fetch(req);
});
export class Room {
  constructor(state) { this.state = state; }
  async fetch(req) {
    const role = new URL(req.url).searchParams.get('role'), there = this.state.getWebSockets(role), host = this.state.getWebSockets('host');
    if (role === 'host' && there.length) return json({ error: 'busy' }, 409);
    if (role === 'viewer' && !host.length) return json({ error: 'Nobody is sharing with that code. Ask for a new one.' }, 404);
    if (role === 'viewer' && there.length) return json({ error: 'Somebody is helping already.' }, 409);
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server, [role]);
    if (role === 'viewer') for (const w of host) w.send('{"relay":"joined"}');
    else await this.state.storage.setAlarm(Date.now() + 4 * 3600_000);       // a session ends after four hours at the latest
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, m) {
    if ((typeof m === 'string' ? m.length : m.byteLength) > 900_000) return ws.close(1009, 'Too big');
    const [role] = this.state.getTags(ws);
    for (const o of this.state.getWebSockets(role === 'host' ? 'viewer' : 'host')) { try { o.send(m); } catch { /* it just left */ } }
  }
  webSocketClose(ws) {
    const [role] = this.state.getTags(ws);
    for (const o of this.state.getWebSockets(role === 'host' ? 'viewer' : 'host')) { try { o.send('{"relay":"left"}'); if (role === 'host') o.close(1000, 'Sharing ended'); } catch { /* gone too */ } }
  }
  webSocketError(ws) { this.webSocketClose(ws); }
  alarm() { for (const w of this.state.getWebSockets()) w.close(1000, 'Time is up'); }
}

// ----------------------------------------------------------------
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' ws: wss:; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    try {
      if (u.pathname.startsWith('/v1/')) {
        for (const [m, re, fn] of R) { const g = m === req.method && re.exec(u.pathname); if (g) return await fn(req, env, g.groups || {}); }
        return json({ error: 'Not found' }, 404);
      }
      if (u.pathname === '/') return json({ name: 'DoodleOS cloud', about: 'https://doodleos.kvchub.com/' });
      const r = new Response((await env.PAGES.fetch(req)).body, await env.PAGES.fetch(req)); r.headers.set('Content-Security-Policy', CSP); r.headers.set('Referrer-Policy', 'no-referrer'); r.headers.set('X-Content-Type-Options', 'nosniff');
      return r;
    } catch (e) {
      if (e instanceof Stop) return json({ error: e.message }, e.status);
      console.error(e.stack || e); return json({ error: 'Something went wrong on the server.' }, 500);
    }
  },
  async scheduled(_e, env) {                                 // every night: old letters, old limits, computers that haven't been seen for half a year
    const t = now();
    await env.DB.batch([env.DB.prepare('delete from letters where at < ?').bind(t - 14 * DAY), env.DB.prepare('delete from rates where until < ?').bind(t), env.DB.prepare('delete from sessions where seen < ?').bind(t - 180 * DAY)]);
  },
};
