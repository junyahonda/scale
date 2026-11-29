import { test } from 'node:test';
import assert from 'node:assert/strict';

class Element extends EventTarget {
  setAttribute() {}
  focus() {}
  append() {}
  replaceChildren() {}
}

test('a shared link makes no request until submitted and cannot silently replace a recipe', async (t) => {
  const link = 'https://recipes.example/pie';
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const url = new URL('https://scale.example/');
  url.hash = new URLSearchParams({ url: link });
  let stored = JSON.stringify({ source: 'Saved cake\n1 cup flour', original: 1, target: 1 });
  let accepted = false;
  let confirmations = 0;
  let workerTerminated = false;
  const requests = [];
  const workerScope = {};
  const globals = {
    document: {
      getElementById: element, querySelectorAll: () => [], querySelector: element,
      documentElement: { dataset: {} }, createElement: () => new Element(), addEventListener() {},
    },
    location: url,
    history: { replaceState(_state, _title, next) { url.href = next; } },
    localStorage: { getItem: () => stored, setItem(_key, value) { stored = value; } },
    matchMedia: () => ({ matches: false }),
    confirm: () => { confirmations++; return accepted; },
    self: workerScope,
    Worker: class {
      constructor(script, options) {
        assert.equal(script.href, new URL('../site/import-worker.mjs', import.meta.url).href);
        assert.equal(options.type, 'module');
      }
      postMessage(data) {
        workerScope.postMessage = (result) => this.onmessage({ data: result });
        workerScope.onmessage({ data }).catch(this.onerror);
      }
      terminate() { workerTerminated = true; }
    },
    fetch: async (target) => {
      requests.push(target);
      return new Response('<script type="application/ld+json">{"@type":"Recipe","name":"New pie","recipeIngredient":["2 eggs"]}</script>');
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name));
  }

  await import('../site/import-worker.mjs');
  await import('../site/app.mjs');
  assert.equal(element('import-form').hidden, false);
  assert.equal(element('recipe-link').value, link);
  assert.equal(url.hash, '');
  assert.deepEqual(requests, []);
  assert.equal(confirmations, 0);

  element('import-form').dispatchEvent(new Event('submit', { cancelable: true }));
  assert.equal(confirmations, 1);
  assert.deepEqual(requests, []);
  assert.match(JSON.parse(stored).source, /^Saved cake/);

  accepted = true;
  element('import-form').dispatchEvent(new Event('submit', { cancelable: true }));
  await new Promise(setImmediate);
  assert.equal(confirmations, 2);
  assert.deepEqual(requests, [link]);
  assert.match(JSON.parse(stored).source, /^# New pie/);
  assert.equal(workerTerminated, true);
});
