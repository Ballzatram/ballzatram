const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const trip = 'travel/ireland-scotland-2026/';

function setup(folder = '') {
  const scope = 'https://example.test/' + trip + folder;
  const events = {};
  const deleted = [];
  const self = {
    registration: {scope},
    location: new URL('sw.js', scope),
    addEventListener: (event, fn) => { events[event] = fn; },
    clients: {claim() {}, matchAll: async () => []},
  };
  const caches = {
    keys: async () => ['ireland-scotland-2026-v1', 'private-trip-v14-final', 'other-app'],
    delete: key => deleted.push(key),
    open: async name => ({
      match: async () => name,
      addAll: async () => { throw new Error('offline'); },
    }),
  };
  const source = fs.readFileSync(path.join(__dirname, '..', trip, folder, 'sw.js'), 'utf8');
  vm.runInNewContext(source, {self, caches, Request, URL});
  function fire(type, request = {}) {
    let result;
    const capture = promise => { result = promise; };
    events[type]({request, waitUntil: capture, respondWith: capture});
    return result;
  }
  const get = relative => fire('fetch', {method: 'GET', url: new URL(relative, scope).href});
  return {fire, get, deleted};
}

test('public tour updates preserve unrelated apps and ignore the nested companion', async () => {
  const {fire, get, deleted} = setup();
  await fire('activate');
  assert.deepEqual(deleted, ['ireland-scotland-2026-v1']);
  assert.equal(await get('./?open=1'), 'ireland-scotland-2026-v2');
  assert.equal(get('private/'), undefined);
  assert.equal(get('private/app-ui.js?v=14'), undefined);
  assert.equal(get('../'), undefined);
  assert.equal(get('https://example.org/icon.svg'), undefined);
});

test('a failed refresh preserves the last usable companion and reads only its cache', async () => {
  const {fire, get, deleted} = setup('private/');
  await assert.rejects(fire('install'), /offline/);
  assert.deepEqual(deleted, []);
  assert.equal(await get('./app-ui.js?v=14'), 'private-trip-v14-final');
  assert.equal(get('../'), undefined);
});
