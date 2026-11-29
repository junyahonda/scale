import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('precaches the shell, opens it offline and keeps the share POST on-device', async () => {
  const root = 'https://scale.example/';
  const handlers = new Map();
  const cache = new Map();
  const deleted = [];
  const script = await readFile(new URL('../site/sw.js', import.meta.url), 'utf8');
  const build = 'deploy-123';
  runInNewContext(script.replace('__SCALE_BUILD__', build), {
    URL, URLSearchParams, Request, Response,
    fetch() { assert.fail('the cached app or share must not make a network request'); },
    self: {
      location: new URL('sw.js', root),
      addEventListener: (type, handler) => handlers.set(type, handler),
      skipWaiting() {},
      clients: { claim() {} },
    },
    caches: {
      open: async (name) => {
        assert.equal(name, 'scale-shell-' + build);
        return {
          match: async (url) => cache.get(url),
          addAll: async (requests) => {
            for (const request of requests) {
              assert.equal(request.cache, 'reload');
              cache.set(request.url, new Response('cached ' + new URL(request.url).pathname));
            }
          },
        };
      },
      keys: async () => ['unrelated', 'scale-shell-old', 'scale-shell-' + build],
      delete: async (name) => deleted.push(name),
    },
  });
  let lifecycle;
  for (const type of ['install', 'activate']) {
    handlers.get(type)({ waitUntil(promise) { lifecycle = promise; } });
    await lifecycle;
  }
  assert.deepEqual(deleted, ['scale-shell-old']);
  const shell = ['/', '/index.html', '/app.mjs', '/recipe.mjs', '/import.mjs', '/import-worker.mjs', '/style.css',
    '/scale.svg', '/manifest.webmanifest', '/scale-192.png', '/scale-512.png'];
  assert.deepEqual([...cache.keys()].map((url) => new URL(url).pathname), shell);

  const request = (req) => new Promise((resolve) => handlers.get('fetch')({ request: req, respondWith: resolve }));
  assert.equal(await (await request({ url: root + '?home=1', method: 'GET', mode: 'navigate' })).text(), 'cached /');
  assert.equal(await (await request(new Request(root + 'index.html'))).text(), 'cached /index.html');
  assert.equal(await (await request(new Request(root + 'app.mjs'))).text(), 'cached /app.mjs');
  const url = 'https://recipe.example/pie';
  const shared = await request(new Request(root + 'share', { method: 'POST', body: new URLSearchParams({ url }) }));
  assert.equal(shared.status, 303);
  assert.equal(new URLSearchParams(new URL(shared.headers.get('Location')).hash.slice(1)).get('url'), url);
});
