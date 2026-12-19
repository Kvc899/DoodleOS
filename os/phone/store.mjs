// Makes the privacy policy page from the text inside the app.   node store.mjs OUT.html "14 December 2026" contact@address
import { readFileSync, writeFileSync } from 'node:fs';
const [, , out, date, contact] = process.argv, js = readFileSync(new URL('android/assets/app.js', import.meta.url), 'utf8');
const parts = new Function(js.match(/const PRIVACY = \[[\s\S]*?\n\];/)[0] + 'return PRIVACY')(), esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
writeFileSync(out, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy policy – Doodle Phone Connect</title>
<style>:root{color-scheme:light dark}body{margin:0;background:#F2F1E6;color:#403A1B;font:17px/1.6 system-ui,sans-serif}main{max-width:660px;margin:0 auto;padding:56px 24px 80px}h1{font-size:34px;line-height:1.15;margin:0 0 6px}h2{font-size:20px;margin:34px 0 6px}p{margin:0 0 12px}a{color:inherit}small{opacity:.75}@media(prefers-color-scheme:dark){body{background:#25230F;color:#F2F1E6}}</style>
<main><h1>Privacy policy</h1><p>Doodle Phone Connect for Android, iPhone and the browser<br><small>From ${esc(date)}</small></p>
${parts.map(([t, x]) => `<h2>${esc(t)}</h2>\n${x.split('\n\n').map(p => `<p>${esc(p)}</p>`).join('\n')}`).join('\n')}
<h2>Contact</h2>
<p>KvcHub, the maker of DoodleOS: ${esc(contact)}</p></main></html>\n`);
