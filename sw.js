/* Service worker de Hábitos: funciona sin conexión y se actualiza solo.
 * - Navegación: primero la red (así cada actualización publicada llega al abrir la app);
 *   sin conexión o si el servidor responde con error, la última versión guardada.
 * - Resto (iconos, fuentes): caché primero.
 * 1.6.4 lo sustituye build.mjs con la versión de package.json. */
const CACHE = 'habitos-1.6.4';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Safari muestra una página en blanco si el service worker entrega una respuesta que vino de una redirección.
const clean = (res) => (res && res.redirected
  ? res.blob().then((b) => new Response(b, { status: res.status, statusText: res.statusText, headers: res.headers }))
  : res);

const keep = (e, p) => { try { e.waitUntil(p); } catch (_) { /* Safari puede no permitirlo aquí: no es grave */ } };

// Solo la propia app (la raíz o index.html) se guarda como copia sin conexión.
const isAppPage = (url) => {
  const root = new URL('./', self.registration.scope).pathname;
  return url.pathname === root || url.pathname === root + 'index.html';
};

const cachedApp = () => caches.match('./index.html').then(clean);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    // Si la red tarda más de 3 s (o está bloqueada), se abre la copia guardada; la red sigue actualizando la copia por detrás.
    const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }); // pide siempre la versión publicada más reciente
    const timeout = new Promise((resolve) => setTimeout(resolve, 3000)).then(() => cachedApp()).then((c) => c || net);
    e.respondWith(Promise.race([
      net
        .then((res) => {
          if (!res.ok && isAppPage(url)) return cachedApp().then((c) => c || res);
          const html = (res.headers.get('content-type') || '').includes('text/html');
          if (res.ok && html && isAppPage(url)) {
            const copy = res.clone();
            keep(e, caches.open(CACHE).then((c) => c.put('./index.html', copy)));
          }
          return clean(res);
        })
        .catch(() => cachedApp().then((c) => c || Response.error())),
      timeout,
    ]));
    return;
  }
  const cacheable = url.origin === self.location.origin || url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com');
  if (!cacheable) return;
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') {
        const copy = res.clone();
        keep(e, caches.open(CACHE).then((c) => c.put(req, copy)));
      }
      return res;
    })),
  );
});
