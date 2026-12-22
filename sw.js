/* Preparation Univ Relizane — safe offline support.
   Never cache admin pages, sessions, or non-public API responses. */
'use strict';

/* Increment this value whenever the offline asset set or cache policy changes. */
const CACHE_VERSION = 'prepa-relizane-v3';
const STATIC_CACHE = CACHE_VERSION + '-static';
const DATA_CACHE = CACHE_VERSION + '-public-data';
const FILE_CACHE = CACHE_VERSION + '-opened-files';

const APP_FILES = [
  '/', '/index.html', '/matieres.html', '/modules.html', '/annales.html', '/quizzes.html',
  '/videos.html', '/calendar.html', '/request.html', '/offline.html',
  '/manifest.webmanifest', '/assets/css/style.css', '/assets/css/dark.css',
  '/assets/js/theme.js', '/assets/js/language.js', '/assets/js/catalogue.js',
  '/assets/js/announcements.js', '/assets/js/exams.js', '/assets/js/learning.js',
  '/assets/js/site.js', '/assets/js/calendar.js', '/assets/js/modules.js', '/assets/js/quizzes.js', '/assets/js/chatbot.js',
  '/assets/js/pwa.js', '/assets/js/motion.js',
  '/assets/images/preparation-logo.svg'
];

const PUBLIC_DATA = new Set([
  '/api/public/catalogue',
  '/api/public/announcements',
  '/api/public/exams'
]);

function isPrivatePath(path) {
  return path.startsWith('/api/') && !PUBLIC_DATA.has(path) ||
    /(^|\/)(admin|admin-login|profile)(\.html)?$/i.test(path) ||
    path.startsWith('/admin-') || path.startsWith('/profile');
}

async function saveSmallPublicFile(request, response) {
  if (!response || !response.ok || response.status !== 200) return;
  const length = Number(response.headers.get('content-length') || 0);
  if (length > 18 * 1024 * 1024) return;
  const cache = await caches.open(FILE_CACHE);
  await cache.put(request, response.clone());
  const keys = await cache.keys();
  while (keys.length > 25) await cache.delete(keys.shift());
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await Promise.all(APP_FILES.map(async path => {
      try {
        const response = await fetch(path, { cache: 'reload' });
        if (response.ok) await cache.put(path, response);
      } catch {
        /* A failed precache must not prevent the new worker from installing. */
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set([STATIC_CACHE, DATA_CACHE, FILE_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('prepa-relizane-') && !keep.has(name)).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isPrivatePath(url.pathname)) return;

  if (PUBLIC_DATA.has(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(DATA_CACHE);
      const cached = await cache.match(request);
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok) await cache.put(request, response.clone()).catch(() => {});
        return response;
      } catch {
        return cached || new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
      }
    })());
    return;
  }

  if (url.pathname.startsWith('/fichiers/')) {
    event.respondWith((async () => {
      const cache = await caches.open(FILE_CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) await saveSmallPublicFile(request, response.clone()).catch(() => {});
        return response;
      } catch {
        return (await cache.match(request)) || new Response('Ce document n’a pas encore été ouvert avec une connexion Internet.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
          const cache = await caches.open(STATIC_CACHE);
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch {
        const cache = await caches.open(STATIC_CACHE);
        return (await cache.match(request, { ignoreSearch: true })) ||
          (await cache.match('/offline.html')) ||
          new Response('Vous êtes hors ligne.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest') {
    /* Network-first: new deployments are visible immediately; cached files are offline fallback only. */
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok) cache.put(request, response.clone()).catch(() => {});
        return response;
      } catch {
        return (await cache.match(request)) || Response.error();
      }
    })());
  }
});
