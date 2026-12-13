/* Service worker : catalogue consultable hors ligne / avec une mauvaise connexion.
   Stratégie : réseau d'abord (4 s maximum), sinon la copie mémorisée.
   Jamais mis en cache : l'API, l'espace administrateur, les vidéos. */
const VERSION = 'relizane-v3';
const SHELL = [
  'index.html', 'matieres.html', 'modules.html', 'annales.html', 'videos.html', 'request.html', 'calendar.html', 'viewer.html', 'offline.html',
  'assets/css/style.css', 'assets/css/dark.css',
  'assets/js/language.js', 'assets/js/theme.js', 'assets/js/catalogue.js', 'assets/js/announcements.js', 'assets/js/site.js',
  'assets/js/modules.js', 'assets/js/request.js', 'assets/js/learning.js', 'assets/js/calendar.js', 'assets/js/exams.js', 'assets/js/viewer.js',
  'assets/js/chatbot.js', 'assets/js/pwa.js', 'assets/js/motion.js',
  'manifest.webmanifest', 'assets/images/icon-192.png'
];
const NETWORK_TIMEOUT = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => null)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

function excluded(url, request) {
  const p = url.pathname;
  return url.origin !== self.location.origin || request.method !== 'GET' || request.headers.has('range')
    || p.startsWith('/api/') || p.startsWith('/data/') || /^\/(admin|profile)/.test(p) || /\.mp4$/i.test(p) || /\/assets\/js\/admin/.test(p);
}

function fromNetwork(request) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT);
    fetch(request).then((response) => { clearTimeout(timer); resolve(response); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (excluded(url, request)) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const response = await fromNetwork(request);
      if (response && response.status === 200 && response.type === 'basic') cache.put(request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === 'navigate') return (await cache.match('offline.html')) || (await cache.match('index.html')) || Response.error();
      return Response.error();
    }
  })());
});