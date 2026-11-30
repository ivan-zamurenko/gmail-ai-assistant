import test from 'node:test';
import assert from 'node:assert/strict';

test('driver GET is same-origin, bounded and exports only complete dated route/driver pairs', async t => {
  const { depotDriverRoutes } = await import('../../src/depot/driverRoutes.js');
  const keys = ['window','DOMParser','fetch']; const saved = keys.map(k => globalThis[k]);
  t.after(() => keys.forEach((k,i) => { if (saved[i] === undefined) delete globalThis[k]; else globalThis[k] = saved[i]; }));
  const row = values => ({ cells: values.map(textContent => ({ textContent })) });
  let count = 2;
  const table = { rows: [row(['Route','Driver','Customer']),row(['03','DEMO_A','private']),row(['103','DEMO_B','private'])] };
  globalThis.window = { location: { href: 'http://test.interlink.local/start?session=synthetic&UID=synthetic' } };
  globalThis.DOMParser = class { parseFromString() { return {
    body: { textContent: `Depot 22 Driver Routes - 30/11/2026 Drivers Routes ${count}` },
    querySelector: () => null, querySelectorAll: () => [table],
  }; } };
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++; assert.equal(new globalThis.URL(url).origin, 'http://test.interlink.local');
    assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'error');
    return new globalThis.Response('synthetic response', { headers: { 'content-type': 'text/html' } });
  };
  const result = await depotDriverRoutes();
  assert.deepEqual(result.snapshot, { version: 1, depot: '22', date: '2026-11-30', rows: [{ route:'03',driver:'DEMO_A' },{ route:'103',driver:'DEMO_B' }] });
  assert.doesNotMatch(JSON.stringify(result), /private|session|UID|http/);
  count = 3; assert.equal((await depotDriverRoutes()).ok, false);
  count = 2; table.rows[2] = row(['03','DEMO_B','private']); assert.equal((await depotDriverRoutes()).ok, false);
  globalThis.window.location.href = 'https://example.com/';
  const before = calls; assert.equal((await depotDriverRoutes()).ok, false); assert.equal(calls,before);
});
