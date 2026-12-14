// Сервіс-воркер сайту ліцею: дозволяє встановити сайт як додаток і відкривати його без інтернету.
// Сторінки й дані — спершу з мережі (завжди свіжі), а без зв'язку — остання збережена копія.
// Логотип та іконки — з кешу, оновлюються у фоні.
const CACHE = "lyceum-v1";
const CORE = ["./", "index.html", "manifest.webmanifest", "brand/logo-192.png", "brand/logo.png", "favicon.ico"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

function put(req, res) {
  if (res && res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/admin/")) return; // адмін-панель працює лише онлайн
  const isPage = req.mode === "navigate";
  const isData = /\.(json|ics)$/.test(url.pathname);
  if (isPage || isData) {
    // мережа першою; без мережі — копія з кешу (для сторінки — головна)
    e.respondWith(fetch(req).then((r) => put(isPage ? new Request(url.pathname.endsWith("/") ? "./" : req.url) : req, r))
      .catch(() => caches.match(req, { ignoreSearch: true }).then((m) => m || (isPage ? caches.match("./") : Response.error()))));
    return;
  }
  // логотип та іконки: кеш першим, паралельно оновлюємо; решту (фото новин тощо) браузер вантажить як звичайно
  if (!/\/brand\/|favicon\.ico$|manifest\.webmanifest$/.test(url.pathname)) return;
  e.respondWith(caches.match(req).then((m) => {
    const net = fetch(req).then((r) => put(req, r)).catch(() => m);
    return m || net;
  }));
});
