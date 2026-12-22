const PREFIX = "bk-shift-" + self.registration.scope + "-";
const CACHE = PREFIX + "v6";
const SHELL = [
  "./",
  "index.html",
  "old.html",
  "assets/styles.css",
  "assets/js/app.js",
  "assets/js/motion.js",
  "assets/js/cloud.js",
  "assets/icon.svg",
  "assets/valley.svg",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  // Refresh the complete shell together, including new module dependencies.
  const files = SHELL.map(path => new Request(new URL(path, self.registration.scope), {cache: "reload"}));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (!req.url.startsWith(self.registration.scope)) return;
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req).then((hit) => hit || caches.match("index.html"))),
    );
    return;
  }
  event.respondWith(
    fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || new Response("Offline", { status: 503 }))),
  );
});
