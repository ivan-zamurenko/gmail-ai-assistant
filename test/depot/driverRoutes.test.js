import test from 'node:test';
import assert from 'node:assert/strict';

test('driver GET is same-origin, bounded and exports only complete dated route/driver pairs', async testContext => {
  const { depotDriverRoutes } = await import('../../src/depot/driverRoutes.js');
  const keys = ['window','document','DOMParser','fetch']; const saved = keys.map(globalKey => globalThis[globalKey]);
  testContext.after(() => keys.forEach((globalKey,globalIndex) => { if (saved[globalIndex] === undefined) delete globalThis[globalKey]; else globalThis[globalKey] = saved[globalIndex]; }));
  const row = values => ({ cells: values.map(textContent => ({ textContent })) });
  let count = 2;
  const table = { rows: [row(['Route','Driver','Customer']),row(['03','DEMO_A','private']),row(['103','DEMO_B','private'])] };
  globalThis.document = { querySelectorAll: () => [{ href:'http://test.interlink.local/scripts/cgiip.exe/WService=wsInterlink/woDashboardMonitorRoutes.p?session=synthetic&UID=target' }] };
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
  count = 3; assert.equal((await depotDriverRoutes()).ok, true, 'menu count is not the number of assignments');
  count = 2; table.rows[2] = row(['03','DEMO_B','private']); assert.equal((await depotDriverRoutes()).ok, false);
  globalThis.window.location.href = 'https://example.com/';
  const before = calls; assert.equal((await depotDriverRoutes()).ok, false); assert.equal(calls,before);
});

test('roster uses actual target URL and charset, combines separate seven-column row tables', async testContext => {
  const { depotDriverRoutes } = await import('../../src/depot/driverRoutes.js');
  const keys=['window','document','DOMParser','fetch']; const saved=keys.map(globalKey=>globalThis[globalKey]);
  testContext.after(()=>keys.forEach((globalKey,globalIndex)=>{if(saved[globalIndex]===undefined)delete globalThis[globalKey];else globalThis[globalKey]=saved[globalIndex];}));
  const endpoint='http://demo.interlink.local/scripts/cgiip.exe/WService=wsInterlink/woDashboardMonitorRoutes.p';
  globalThis.window={location:{href:'http://demo.interlink.local/start?session=synthetic&UID=referrer'}};
  let links=[{href:endpoint+'?session=synthetic&UID=target'}];
  globalThis.document={querySelectorAll:()=>links};
  const row=values=>({cells:values.map(textContent=>({textContent}))});
  const header=row(['Route','Driver','Time','Predict Time','Collection/Delivery','Customer','Consignor/Consignee']);
  const dataRow=(route,driver)=>row([route,driver,'12:00','12:00','PRIVATE','PRIVATE','PRIVATE']);
  let tables=[{rows:[header]},{rows:[dataRow('03','DEMO_A')]},{rows:[dataRow('103','DEMO_B')]}];
  globalThis.DOMParser=class { parseFromString(html) {
    assert.equal(html,'café', 'decode the declared single-byte charset');
    return {body:{textContent:'Depot 22 Driver Routes - 30/11/2026 Drivers Routes 2'},querySelector:()=>null,querySelectorAll:()=>tables};
  } };
  const calls=[];
  globalThis.fetch=async(url,options)=>{calls.push(url);assert.equal(options.redirect,'error');return new globalThis.Response(new Uint8Array([99,97,102,233]),{headers:{'content-type':'text/html; charset=ISO-8859-1'}});};
  let result=await depotDriverRoutes();
  assert.equal(result.ok,true);
  assert.equal(new globalThis.URL(calls[0]).searchParams.get('UID'),'target');
  assert.deepEqual(result.snapshot.rows,[{route:'03',driver:'DEMO_A'},{route:'103',driver:'DEMO_B'}]);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|synthetic|referrer|target|http/);
  tables=[{rows:[header]},{rows:[dataRow('03','DEMO_A')]}];
  assert.equal((await depotDriverRoutes()).ok,true, 'archive all observed assignments rather than infer completeness from menu');
  tables.push({rows:[dataRow('104','   ')]});
  const withBlank = await depotDriverRoutes();
  assert.equal(withBlank.ok,true,'blank Driver does not reject other valid assignments');
  assert.deepEqual(withBlank.snapshot.rows,[{route:'03',driver:'DEMO_A'}]);
  tables.push({rows:[dataRow('104','DEMO_C')]});
  assert.equal((await depotDriverRoutes()).code,'ROSTER_ROWS','duplicate route still rejected even when first Driver is blank');
  tables=[{rows:[header]},{rows:[dataRow('03','DEMO_A')]},{rows:[dataRow('104','not a driver code')]}];
  assert.equal((await depotDriverRoutes()).code,'ROSTER_ROWS','nonempty invalid driver remains an error');
  tables=[{rows:[header]},{rows:[dataRow('03','')]}];
  assert.equal((await depotDriverRoutes()).ok,false,'all-blank snapshot cannot imply an archive clear');
  tables=[{rows:[header]},{rows:[dataRow('03','DEMO_A')]}];
  tables.push({rows:[dataRow('03','DEMO_B')]});
  assert.equal((await depotDriverRoutes()).code,'ROSTER_ROWS');
  links=[];const before=calls.length;
  assert.equal((await depotDriverRoutes()).code,'ROSTER_LINK');assert.equal(calls.length,before,'never fabricate target UID');
  links=[{href:endpoint+'?session=synthetic&UID=target'},{href:endpoint+'?session=synthetic&UID=other'}];
  assert.equal((await depotDriverRoutes()).code,'ROSTER_LINK');assert.equal(calls.length,before);
  links=[{href:endpoint.replace('demo.interlink.local','evil.example')+'?session=synthetic&UID=target'}];
  assert.equal((await depotDriverRoutes()).code,'ROSTER_LINK');assert.equal(calls.length,before);
  globalThis.window.location.href=endpoint+'?session=synthetic&UID=already-open';
  tables=[{rows:[header]},{rows:[dataRow('Q01','DEMO.A')]},{rows:[dataRow('103','DEMO_B')]}];
  const alphaResult = await depotDriverRoutes();
  assert.equal(alphaResult.ok,true);
  assert.equal(alphaResult.snapshot.rows[0].route,'Q01');
  assert.equal(alphaResult.snapshot.rows[0].driver,'DEMO.A');
  assert.equal(new globalThis.URL(calls.at(-1)).searchParams.get('UID'),'already-open');
});
