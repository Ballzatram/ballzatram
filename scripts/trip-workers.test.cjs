const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const trip = 'travel/ireland-scotland-2026/';
const root = path.join(__dirname, '..', trip);
const app = path.join(root, 'private');
const read = file => fs.readFileSync(path.join(app, file), 'utf8');
const scripts = ['itinerary.js', 'app-core.js', 'app-render.js', 'app-ui.js'];
const modulesV15 = [...scripts, 'theme.css', 'polish.css'].map(file => './' + file + '?v=15');
const assets = ['./index.html', './manifest.webmanifest', ...modulesV15, './hero-art.svg', './app-icon-180.png'];

test('the original URL boots the tour directly and serves only the current modules', () => {
  const html = read('index.html');
  const ui = read('app-ui.js');
  const code = [html, ...scripts.map(read), read('sw.js')].join('\n');
  const expected = new Set([...scripts, 'sw.js']);
  const actual = fs.readdirSync(app).filter(name => /\.m?js$/i.test(name));
  assert.ok(actual.length === expected.size && actual.every(name => expected.has(name)), 'Unexpected script in the trip directory');
  assert.ok(!/vault|password|decrypt|credential|\blogin\b|\bprompt\s*\(|<input\b|id=["'](?:unlock|pw|lock|remember|lockTrip|forget)["']/i.test(code), 'Retired login or protected data detected');
  assert.ok(/<section\b[^>]*id="app"[^>]*>/.test(html) && !/<section[^>]*id="app"[^>]*\bhidden\b/.test(html));
  assert.ok(ui.includes('A.renderTrip(globalThis.CELTIC_ITINERARY)') && ui.includes('showApp();'));
  const links = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g), match => match[1]);
  assert.ok(JSON.stringify(links) === JSON.stringify(modulesV15.slice(0, scripts.length)), 'Trip module URLs or load order changed');
  assert.ok(modulesV15.every(url => html.includes('"' + url + '"')));
  assert.ok(read('app-core.js').includes("VERSION='15'"));
  assert.ok(assets.every(url => ui.includes("'" + url + "'")) && ui.includes("caches.open('celtic-trip-v15')"));
  assert.ok(ui.includes("serviceWorker.register('./sw.js'") && html.includes('href="./manifest.webmanifest"'));
});

test('the itinerary contains only travel fields, eight days, 78 events and 42 map routes', () => {
  // Parse plain data without executing it. Avoid logging any failed value in public CI.
  const raw = read('itinerary.js').trim();
  const match = /^globalThis\.CELTIC_ITINERARY\s*=\s*([\s\S]+);$/.exec(raw);
  assert.ok(match, 'Itinerary assignment missing');
  let data;
  try { data = JSON.parse(match[1]); } catch { assert.fail('Trip data must be plain JSON'); }
  function fields(row, allowed) {
    assert.ok(row && typeof row === 'object' && !Array.isArray(row));
    assert.ok(Object.keys(row).every(key => allowed.includes(key)), 'Unapproved trip data field');
  }
  function checkText(text) {
    assert.ok(typeof text === 'string' && text.trim(), 'Missing trip text');
    const sensitive = /@|https?:|\d{4,}|\b(?:passports?|passengers?|loyalty|frequent flyer|record locator|confirmation|credentials?|pin|e-?ticket)\b|\b(?:booking|reservation|seat|room|member|reference)\s*(?:code|number|no\.|id|#|:|\d)/i;
    assert.ok(!sensitive.test(text) && !/\b[A-Z0-9]{5,}\b|(?:\d[ ().+-]*){7,}/.test(text), 'Review trip data for personal identifiers');
  }
  fields(data, ['days']);
  assert.ok(Array.isArray(data.days) && data.days.length === 8);
  let events = 0, routes = 0;
  for (const day of data.days) {
    fields(day, ['date', 'city', 'events', 'sections']);
    checkText(day.date);
    checkText(day.city);
    assert.ok(('events' in day) !== ('sections' in day));
    const parts = day.sections ?? [{events: day.events}];
    assert.ok(Array.isArray(parts) && parts.length);
    for (const part of parts) {
      fields(part, ['name', 'events']);
      if (day.sections) checkText(part.name);
      assert.ok(Array.isArray(part.events) && part.events.length);
      for (const event of part.events) {
        fields(event, ['title', 'time', 'details', 'route']);
        checkText(event.title);
        checkText(event.time);
        assert.ok(Array.isArray(event.details));
        event.details.forEach(checkText);
        events++;
        if (!('route' in event)) continue;
        const route = event.route;
        fields(route, ['mode', 'origin', 'destination', 'waypoints']);
        assert.ok(['walking', 'driving'].includes(route.mode));
        checkText(route.origin);
        checkText(route.destination);
        if ('waypoints' in route) {
          assert.ok(Array.isArray(route.waypoints));
          route.waypoints.forEach(checkText);
        }
        routes++;
      }
    }
  }
  assert.equal(events, 78);
  assert.equal(routes, 42);
});

test('the home screen launch stays in scope with the 180px PNG icon', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  for (const key of ['start_url', 'scope', 'id']) assert.equal(manifest[key], './');
  const icon = manifest.icons[0];
  assert.equal(icon.src, './app-icon-180.png');
  assert.equal(icon.sizes, '180x180');
  assert.equal(icon.type, 'image/png');
  assert.ok(read('index.html').includes('rel="apple-touch-icon" href="' + icon.src + '"'));
  const png = fs.readFileSync(path.join(app, icon.src));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(png.readUInt32BE(16), 180);
  assert.equal(png.readUInt32BE(20), 180);
});

function setup(folder = '', offline = false) {
  const scope = 'https://example.test/' + trip + folder;
  const events = {};
  const deleted = [];
  const installed = new Map();
  const self = {
    registration: {scope},
    location: new URL('sw.js', scope),
    addEventListener: (event, fn) => { events[event] = fn; },
    clients: {claim() {}},
    skipWaiting() {},
  };
  const caches = {
    keys: async () => ['ireland-scotland-2026-v1', 'ireland-scotland-2026-v2',
      'private-trip-v14-final', 'celtic-trip-v14', 'celtic-trip-v15', 'other-app'],
    delete: key => deleted.push(key),
    open: async name => ({
      match: async request => ({name, url: new URL(request.url || request, scope).href}),
      addAll: async requests => {
        if (offline) throw new Error('offline');
        assert.ok(requests.every(request => request.cache === 'reload'));
        installed.set(name, Array.from(requests, request => request.url).sort());
      },
    }),
  };
  const source = fs.readFileSync(path.join(root, folder, 'sw.js'), 'utf8');
  vm.runInNewContext(source, {self, caches, Request, URL});
  function fire(type, request = {}) {
    let result;
    const capture = promise => { result = promise; };
    events[type]({request, waitUntil: capture, respondWith: capture});
    return result;
  }
  const url = relative => new URL(relative, scope).href;
  const get = (relative, mode) => fire('fetch', {method: 'GET', url: url(relative), mode});
  return {fire, get, deleted, installed, url};
}

test('the public tour caches its own assets and ignores the nested companion', async () => {
  const {fire, get, deleted, installed, url} = setup();
  const name = 'ireland-scotland-2026-v2';
  await fire('install');
  assert.deepEqual(installed.get(name), ['./index.html', './manifest.webmanifest', './icon.svg'].map(url).sort());
  await fire('activate');
  assert.deepEqual(deleted, ['ireland-scotland-2026-v1']);
  assert.deepEqual(await get('./?open=1'), {name, url: url('./index.html')});
  for (const file of ['private/', 'private/app-ui.js?v=15', '../', 'https://example.org/icon.svg'])
    assert.equal(get(file), undefined);
});

test('the companion installs the complete v15 bundle and serves old home screen URLs', async () => {
  const {fire, get, deleted, installed, url} = setup('private/');
  const name = 'celtic-trip-v15';
  await fire('install');
  assert.deepEqual(installed.get(name), assets.map(url).sort());
  await fire('activate');
  assert.deepEqual(deleted, ['private-trip-v14-final', 'celtic-trip-v14']);
  assert.deepEqual(await get('./?swv=14', 'navigate'), {name, url: url('./index.html')});
  for (const file of assets) {
    assert.ok(fs.existsSync(path.join(app, file.split('?')[0])));
    assert.deepEqual(await get(file), {name, url: url(file)});
  }
  for (const file of ['../', './app-ui.js?v=14', './vault-v2.js?v=14', 'https://example.org/'])
    assert.equal(get(file), undefined);
});

test('a failed companion refresh preserves the last usable cache', async () => {
  const {fire, get, deleted, installed, url} = setup('private/', true);
  await assert.rejects(fire('install'), /offline/);
  assert.deepEqual(deleted, []);
  assert.equal(installed.size, 0);
  const file = './app-ui.js?v=15';
  assert.deepEqual(await get(file), {name: 'celtic-trip-v15', url: url(file)});
});
