const SHELL_CACHE = 'ain-korea-shell-v25';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.caches
        .keys()
        .then((keys) =>
          Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => self.caches.delete(k))),
        )
        .catch(() => {}),
      self.clients.claim(),
    ]),
  );
});

const NO_CACHE_PATHS = new Set(['/sw.js', '/manifest.json', '/manifest.webmanifest']);
const CACHE_FIRST_EXT_RE = /\.(js|css|jpg|jpeg|png|webp|svg|ico|woff2?)$/i;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (NO_CACHE_PATHS.has(url.pathname)) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/')),
    );
    return;
  }
  if (CACHE_FIRST_EXT_RE.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok && res.status === 200) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      }),
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'AIN Shop · Thông báo đơn mới',
    body: 'Bạn có đơn đặt hàng hoặc tin nhắn mới từ khách.',
    tag: 'ain-order-alert',
    url: '/?admin=notifications',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    } catch {
      try {
        const text = event.data.text();
        if (text) data.body = text;
      } catch {
        // fallback to defaults
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/images/ain-logo.jpg?v=da4',
      badge: '/images/ain-logo.jpg?v=da4',
      vibrate: [260, 120, 260, 120, 320],
      tag: data.tag || 'ain-order-alert',
      renotify: true,
      requireInteraction: true,
      data: { url: data.url || '/?admin=notifications' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/?admin=notifications';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        try {
          const clientOrigin = new URL(client.url).origin;
          if (clientOrigin === self.location.origin) {
            if ('navigate' in client) {
              return client.navigate(targetUrl).then(() => client.focus());
            }
            return client.focus();
          }
        } catch {
          // ignore
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
