const CACHE_NAME = "jozveh-shell-v1";
const APP_SHELL = ["./", "./index.html", "./config.js", "./manifest.json"];

self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(c => c.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // درخواست‌های دیتابیس و صوت Supabase را دست نمی‌زنیم
  if (url.hostname.endsWith(".supabase.co")) return;

  // برای فایل‌های خود سایت: اول شبکه (برای گرفتن آخرین آپدیت)، اگر نت نبود از کش آفلاین
  if (url.origin === self.location.origin) {
    e.respondWith(
      fetch(req).then(res => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, clone));
        }
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match("./index.html")))
    );
    return;
  }

  // برای فونت‌ها و کتابخانه JS خارجی: اول کش، در نبودش شبکه و ذخیره در کش
  e.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      if (res && (res.ok || res.type === "opaque")) {
        const clone = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, clone));
      }
      return res;
    }).catch(() => cached))
  );
});