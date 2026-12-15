const CACHE_NAME = 'pix-do-bingo-public-v33';
const urlsToCache = [
  '/', '/index.html', '/espera.html', '/jogo.html', '/dashboard.html',
  '/style.css', '/jogo.css', '/dashboard.css',
  '/menu-mobile.js', '/acesso-cliente.js', '/script.js', '/espera.js', '/jogo.js', '/dashboard.js',
  '/anuncie.html', '/anuncie.css', '/anuncie.js', '/manifest.json',
  '/imagens/pix-bingo-pwa-2026-192.png', '/imagens/pix-bingo-pwa-2026-512.png'
];

// Lista explícita de arquivos públicos. Rotas, APIs e URLs com parâmetros não entram.
const PUBLIC_FILES = new Set([
  ...urlsToCache, '/branding.js', '/dashboard-pwa.js', '/manifest-dashboard.json',
  "/imagens/anuncio-video.mp4",
  "/imagens/anuncios/anuncio-01.jpeg",
  "/imagens/bingo-machine-neon.svg",
  "/imagens/icon-192.png",
  "/imagens/icon-512.png",
  "/imagens/seu-anuncio-espera.gif",
  "/imagens/seu-anuncio-espera.jpg",
  "/imagens/seu-anuncio-espera1.jpg",
]);

function podeUsarCache(request) {
  const url = new URL(request.url);
  return request.method === 'GET' && url.origin === self.location.origin &&
    !url.search && !request.headers.has('range') && PUBLIC_FILES.has(url.pathname);
}

function respostaPublica(response) {
  return response && response.status === 200 && response.type === 'basic' &&
    !response.redirected && !/\b(no-store|private)\b/i.test(response.headers.get('cache-control') || '');
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(urlsToCache.map(async path => {
      try {
        const url = new URL(path, self.location.origin).href;
        const response = await fetch(url, { credentials: 'omit', cache: 'no-store' });
        if (respostaPublica(response)) await cache.put(url, response);
      } catch (e) {
        // Uma falha de rede não libera conteúdo privado como alternativa.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Remove as versões anteriores, que podiam conter respostas privadas.
    await Promise.all((await caches.keys()).filter(name => name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    const cache = await caches.open(CACHE_NAME);
    await Promise.all((await cache.keys()).filter(request => !podeUsarCache(request))
      .map(request => cache.delete(request)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname === '/socket.io' || url.pathname.startsWith('/socket.io/')) return;

  if (!podeUsarCache(request)) {
    // Somente rede: nem lê caches antigos nem grava a resposta, inclusive no cache HTTP.
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  event.respondWith((async () => {
    try {
      const response = await fetch(request, { cache: 'no-store' });
      if (respostaPublica(response)) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy))
          .catch(() => {}));
      }
      return response;
    } catch (e) {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(request)) || Response.error();
    }
  })());
});

