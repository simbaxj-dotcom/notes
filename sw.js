// 让阅读器外壳断网也能打开。只缓存外壳文件；d/ 下的数据由应用自己存进本机数据库，这里不管。
// 不做后台同步、不做定时任务、不收推送。
const VERSION = "932db3c582";
const FILES = ["app.css", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "index.html", "js/article.js", "js/ask.js", "js/box.js", "js/db.js", "js/dom.js", "js/home.js", "js/main.js", "js/pages.js", "js/store.js", "js/sync.js", "manifest.webmanifest"];
const CACHE = "shell-" + VERSION;

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  const scope = new URL(self.registration.scope).pathname;
  const rel = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) : null;
  if (rel === null || rel.startsWith("d/")) return;
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req.mode === "navigate" ? "index.html" : req, { ignoreSearch: true });
      return hit || fetch(req);
    })
  );
});
