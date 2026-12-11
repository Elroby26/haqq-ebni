/* خدمة العمل أوفلاين — بتخلي التطبيق يفتح من غير إنترنت.

   v3: التنضيف بقى على كاش التطبيق ده بس (haqq-ebni-*) بدل كل الكاش على النطاق،
   لأن كل التطبيقات على نفس النطاق (elroby26.github.io)، فالمسح القديم كان
   بيمسح كاش مُيَسِّر وموديله (85 ميجا) لما الـservice worker ده يتثبت.
   وملفات التطبيق بقت الشبكة الأول والكاش بديل، عشان أي تصحيح في النص يوصل
   للي زار قبل كده من غير ما يمسح حاجة. */
const CACHE = "haqq-ebni-v3";
const FILES = [
  "./",
  "index.html",
  "styles.css",
  "app.js",
  "legal.js",
  "pdfbuild.js",
  "vendor/pdf-lib.min.js",
  "manifest.webmanifest",
  "icon.svg",
];
/* ملفات التطبيق اللي بتتغير: الشبكة الأول، والكاش بديل وقت انقطاع النت */
const APP_FILE = /(\/|^)(index\.html|styles\.css|app\.js|legal\.js|pdfbuild\.js|manifest\.webmanifest)$/;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      /* بنمسح نسخنا القديمة بس، مش كاش تطبيقات تانية على نفس النطاق */
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf("haqq-ebni-") === 0 && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  const isPage = e.request.mode === "navigate";
  const fresh = isPage || APP_FILE.test(url.pathname);

  if (fresh) {
    // الشبكة الأول، ولو مفيش نت نفتح النسخة المحفوظة
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          if (r && r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
          }
          return r;
        })
        .catch(() => caches.match(e.request).then((r) => r || caches.match("index.html")))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    }))
  );
});
