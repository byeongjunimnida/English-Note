// 앱 파일을 기기에 저장해 인터넷 없이도 열리게 한다.
// 앱 파일을 고치면 VERSION을 올린다. 새 버전은 받는 즉시 켜지고, 화면은 첫 화면에 있을 때 바뀐다.
const VERSION = "9";
const CACHE = "english-note-" + VERSION;
const FILES = ["./", "index.html", "style.css", "passages.js",
  "passages/mind-space.js", "passages/crime-ai.js", "passages/nature-history.js", "passages/body-culture.js",
  "ink.js", "app.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (e) => {
  self.skipWaiting();                          // 다른 탭에 옛 화면이 열려 있어도 기다리지 않는다
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith("english-note-") && k !== CACHE).map((k) => caches.delete(k)))));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request)));
});
