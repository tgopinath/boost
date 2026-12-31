// Offline support. Network first, so a new deploy shows up at once; the cache is the
// fallback when there is no connection. Bots and pass-and-play then work offline.
// Online rooms, clubs, gifts, the Baniantree account and Firebase are never cached.
const CACHE = 'boost-v5';
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'icon.svg',
  'src/account.js',
  'src/app.js',
  'src/baniantree.js',
  'src/cards/formats.js',
  'src/cards/packs.js',
  'src/cards/patterns.js',
  'src/cards/registry.js',
  'src/cards/render.js',
  'src/cosmetics.js',
  'src/daily.js',
  'src/engine/bots.js',
  'src/engine/deck.js',
  'src/engine/difficulty.js',
  'src/engine/game.js',
  'src/engine/rng.js',
  'src/engine/rules.js',
  'src/engine/specials.js',
  'src/engine/timers.js',
  'src/engine/tournament.js',
  'src/main.js',
  'src/online/fb.js',
  'src/online/firebase-config.js',
  'src/online/host.js',
  'src/online/rooms.js',
  'src/online/store.js',
  'src/progress.js',
  'src/social.js',
  'src/storage.js',
  'src/ui/builder.js',
  'src/ui/clubs.js',
  'src/ui/extras.js',
  'src/ui/gifts.js',
  'src/ui/modal.js',
  'src/ui/online.js',
  'src/ui/profile.js',
  'src/ui/ranks.js',
  'src/ui/rules-screen.js',
  'src/ui/shop.js',
  'src/ui/signin.js',
  'src/ui/table-view.js',
  'src/ui/table.js',
  'src/util.js',
];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('boost-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (!same && !FONT_HOSTS.includes(url.hostname)) return; // rooms, account, Firebase: network only
  e.respondWith(fetch(req).then((res) => {
    if (res.ok || res.type === 'opaque') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' })
    .then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined))
    .then((hit) => hit || Response.error())));
});
