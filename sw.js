// ===== Cache ke naam =====
// STATIC  : app files, libraries, covers (version badalne par naya banta hai)
// SESSION : sirf khuli hui kitabein (app ke "Exit" par saaf hoti hain)
// SAVED   : "Download" ki hui kitabein (sirf user hataye tab hatti hain) - naam kabhi na badlein
const STATIC = 'adhupath-static-v9';
const SESSION = 'adhupath-books-session';
const SAVED = 'adhupath-books-saved';
const LEGACY_STATIC = [1, 2, 3, 4, 5, 6, 7].flatMap(v => ['library-static-v' + v, 'library-cache-v' + v]);

// App ki apni files (ye sab maujood honi chahiye)
const CORE_ASSETS = [
  './',
  './index.html',
  './data.js',
  './manifest.json'
];

// Reader ke liye zaruri libraries (offline ke liye)
const CDN_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.1.5/jszip.min.js',
  'https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js'
];

// Ho sakta hai na ho (icons) - na mile to install fail nahi hona chahiye
const OPTIONAL_ASSETS = [
  './icon-192.png',
  './icon-512.png',
  './fonts/NotoSerifDevanagari.ttf'
];

const BOOK_RE = /\.(pdf|epub)$/i;

// Network-first: jinme badlav aate rehte hain
function isAppFile(url) {
  if (url.origin !== self.location.origin) return false;
  const p = url.pathname;
  return p.endsWith('/') || p.endsWith('.html') || p.endsWith('/data.js') ||
         p.endsWith('/manifest.json') || p.endsWith('/sw.js') || p.endsWith('/apps.json');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC);
    await cache.addAll(CORE_ASSETS);
    await Promise.allSettled(CDN_ASSETS.concat(OPTIONAL_ASSETS).map(u => cache.add(u)));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys
        // Sirf is app ke purane static caches hatao ('adhupath-static-' ke purane version, aur is app ke
        // purane exact naam). Doosre apps ka koi cache nahi chhuna; SESSION aur SAVED bhi nahi.
        .filter(k => (k.startsWith('adhupath-static-') || LEGACY_STATIC.includes(k)) && k !== STATIC)
        .map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Page se cover precache ka aadesh
self.addEventListener('message', (event) => {
  const d = event.data || {};
  if (d.type === 'adhupath-cache-covers' && Array.isArray(d.urls)) {
    event.waitUntil(precacheCovers(d.urls));
  }
});

async function precacheCovers(urls) {
  const cache = await caches.open(STATIC);
  for (const u of urls) {
    try {
      if (await cache.match(u, { ignoreSearch: true })) continue;
      const res = await fetch(u);
      if (res && res.status === 200) await cache.put(u, res);
    } catch (e) { /* ek cover na mile to baaki chalte rahein */ }
  }
}

// Kitab (PDF / EPUB): pehle SAVED, phir SESSION, warna network (aur SESSION mein rakho)
async function handleBook(event) {
  const req = event.request;
  const saved = await caches.open(SAVED);
  let hit = await saved.match(req, { ignoreSearch: true });
  if (hit) return hit;

  const session = await caches.open(SESSION);
  hit = await session.match(req, { ignoreSearch: true });
  if (hit) return hit;

  const res = await fetch(req);
  // Download button apna alag copy SAVED mein rakhta hai, isliye usko SESSION mein na dohrao
  const isDownloadRequest = req.headers.has('X-Adhupath-Download');
  if (res && res.status === 200 && !isDownloadRequest && (res.type === 'basic' || res.type === 'cors')) {
    event.waitUntil(session.put(req, res.clone()).catch(() => {}));
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Kitabein
  if (BOOK_RE.test(url.pathname)) {
    event.respondWith(handleBook(event));
    return;
  }

  // App files: pehle network (naya data.js/index.html turant mile), fail ho to cache
  if (isAppFile(url)) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.status === 200) {
          const cache = await caches.open(STATIC);
          cache.put(req, res.clone());
        }
        return res;
      } catch (err) {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === 'navigate') {
          const home = await caches.match('./index.html');
          if (home) return home;
        }
        throw err;
      }
    })());
    return;
  }

  // Baaki (libraries, covers, icons): pehle cache, na ho to network aur phir cache mein save
  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;

    const res = await fetch(req);
    if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
      try {
        const cache = await caches.open(STATIC);
        await cache.put(req, res.clone());
      } catch (e) {
        // storage bhar gayi ho to bhi chalne do
      }
    }
    return res;
  })());
});
