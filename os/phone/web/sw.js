// Keeps the page on the phone, so it opens without the internet. A new version replaces it all at once.
const V = 'VERSION', F = ['./', 'index.html', 'app.css', 'web.css', 'web.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(F.map(f => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())); });
addEventListener('activate', e => { e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('doodle-phone-') && k !== V).map(k => caches.delete(k)))).then(() => clients.claim())); });
addEventListener('fetch', e => { if (e.request.method === 'GET') e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request))); });
