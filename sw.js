const CACHE_NAME = 'cobolt-v1.0.31';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  './css/tokens.css',
  './css/layout.css',
  './css/editor.css',
  './css/panels.css',
  './js/namespace.js',
  './js/samples.js',
  './js/analyzer/lexer.js',
  './js/analyzer/data-parser.js',
  './js/analyzer/proc-parser.js',
  './js/analyzer/diagnostics.js',
  './js/analyzer/index.js',
  './js/analyzer/symbols.js',
  './js/editor/highlighter.js',
  './js/editor/formatter.js',
  './js/editor/autocomplete.js',
  './js/editor/block-matcher.js',
  './js/editor/editor.js',
  './js/ui/variables-panel.js',
  './js/ui/paragraphs-panel.js',
  './js/ui/calls-sql-panel.js',
  './js/ui/problems-panel.js',
  './js/ui/flow-graph.js',
  './js/ui/overlays.js',
  './js/ui/display-settings.js',
  './js/ui/format-panel.js',
  './js/ui/diff-modal.js',
  './js/ui/results-drawer.js',
  './js/ui/memory-panel.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;
  const cacheKey = reqUrl.pathname;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
