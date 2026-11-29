const root = new URL('./', self.location.href);
const share = new URL('share', root);
const cacheName = 'scale-shell-v1';
const shell = ['./', 'app.mjs', 'recipe.mjs', 'import.mjs', 'style.css', 'scale.svg',
  'manifest.webmanifest', 'scale-192.png', 'scale-512.png'].map((file) => new URL(file, root).href);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith('scale-shell-') && key !== cacheName).map((key) => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

async function receiveShare(request) {
  const form = await request.formData();
  const params = new URLSearchParams();
  for (const key of ['url', 'text']) {
    const value = form.get(key);
    if (typeof value === 'string') params.set(key, value);
  }
  if (!params.size) params.set('url', '');
  return Response.redirect(root.href + '#' + params, 303);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.href === share.href) {
    event.respondWith(receiveShare(event.request));
    return;
  }
  if (event.request.method !== 'GET') return;
  const navigation = event.request.mode === 'navigate' && url.origin === root.origin && url.pathname === root.pathname;
  const shellUrl = navigation ? root.href : url.href;
  if (!shell.includes(shellUrl)) return;

  event.respondWith(fetch(shellUrl, { referrerPolicy: 'no-referrer' }).then(async (response) => {
    if (response.ok) {
      const cache = await caches.open(cacheName);
      await cache.put(shellUrl, response.clone()).catch(() => {});
    }
    return response;
  }).catch(async () => (await caches.match(shellUrl)) ?? Response.error()));
});
