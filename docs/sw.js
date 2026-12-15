// 앱 파일을 기기에 저장해 인터넷 없이도 열리게 한다.
// 앱 파일을 고치면 VERSION을 올린다. 새 버전은 앱을 완전히 닫았다가 다시 열 때 적용된다.
const VERSION = "2";
const CACHE = "english-note-" + VERSION;
const FILES = ["./", "index.html", "style.css", "passages.js",
  "passages/mind-space.js", "passages/crime-ai.js", "passages/nature-history.js", "passages/body-culture.js",
  "ink.js", "app.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (e) => {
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
