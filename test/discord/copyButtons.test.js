import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { attachmentUrl, readReport, imagePng } from '../../src/discord/reportCopy.js';
import { createReportControls, startDiscordCopy } from '../../src/discord/copyButtons.js';
const url = 'https://cdn.discordapp.com/ephemeral-attachments/123/456/driver-report.jpg?ex=synthetic';
const caption = 'Parcel recovery & redelivery\nConsignment: 123456789 · Parcel 1\nDeliver to\nExample Street\nhttps://www.google.com/maps/dir/?api=1&destination=D02AF30';
function rowFixture() {
  const content = { innerText: caption, querySelectorAll: () => [] };
  const link = { href: url };
  const node = () => ({ style: {}, children: [], callbacks: {}, attributes: {}, append(...children) { for (const child of children) child.parentNode = this; this.children.push(...children); }, setAttribute(propertyKey,assignedValue) { this.attributes[propertyKey]=assignedValue; }, getAttribute(propertyKey) { return this.attributes[propertyKey] ?? null; }, addEventListener(propertyKey, assignedValue) { this.callbacks[propertyKey] = assignedValue; }, remove() { this.removed = true; this.parentNode = null; } });
  const row = node(); row.isConnected = true;
  row.ownerDocument = { createElement: node };
  row.querySelectorAll = selector => selector.startsWith('[id') ? [content] : [link];
  return { row, content, link };
}

test('report copy binds one row and bounds trusted image reads before decoding', async () => {
  assert.equal(attachmentUrl(url), url);
  const named = url.replace('driver-report.jpg', '123456789_2026-11-30_143052.jpg');
  assert.equal(attachmentUrl(named), named);
  assert.equal(attachmentUrl(named.replace('_143052.jpg', '_bad.jpg')), null);

  for (const bad of ['https://evil.invalid/driver-report.jpg',url.replace('https:', 'http:'),url.replace('cdn.discordapp.com','cdn.discordapp.com.evil.invalid'),url+'#fragment',url.replace('/driver-report.jpg','/other.jpg')]) assert.equal(attachmentUrl(bad), null);
  const testHarness=rowFixture();assert.equal(readReport(testHarness.row).caption,caption);
  const navigationLink = {tagName:'A',href:caption.split('\n').at(-1),innerText:'https://www.google.com/maps/dir/'};
  testHarness.content.childNodes=[{nodeType:3,nodeValue:caption.slice(0,caption.lastIndexOf('https:'))},navigationLink];
  testHarness.content.querySelectorAll=()=>[navigationLink];
  assert.equal(readReport(testHarness.row).caption,caption,'abbreviated link expanded exactly once');
  testHarness.content.querySelectorAll=()=>[];
  testHarness.content.childNodes = [{nodeType:3,nodeValue:caption+'\n'}, {tagName:'IMG',getAttribute:()=> '📦'}, {nodeType:3,nodeValue:' Delivery recorded'}, {tagName:'BR'}, {tagName:'IMG',getAttribute:()=> '🏠'}, {nodeType:3,nodeValue:' Deliver to'}];
  assert.ok(readReport(testHarness.row).caption.endsWith('📦 Delivery recorded\n🏠 Deliver to'), 'Discord image-rendered emoji and line breaks survive copying');
  delete testHarness.content.childNodes;
  testHarness.content.innerText='Driver report attached as text';assert.equal(readReport(testHarness.row),null);
  testHarness.content.innerText=caption;testHarness.row.querySelectorAll=selector=>selector.startsWith('[id')?[testHarness.content,testHarness.content]:[testHarness.link];assert.equal(readReport(testHarness.row),null);
  const jpeg=new Uint8Array([255,216,255,192,0,11,8,0,10,0,20,1,1,17,0,255,217]);
  let request,decoded=0;
  const png=await imagePng(url,{fetchImage:async(imageUrl,requestOptions)=>{request={u: imageUrl,o: requestOptions};return new globalThis.Response(jpeg,{headers:{'content-type':'image/jpeg'}});}, decode:async()=>{decoded++;return {width:20,height:10,close(){}};}, canvas:()=>({getContext:()=>({drawImage(){}}),toBlob:blobCallback=>blobCallback(new globalThis.Blob(['png'],{type:'image/png'}))})});
  assert.equal(png.type,'image/png');assert.equal(request.o.credentials,'omit');assert.equal(request.o.redirect,'error');
  jpeg[7]=255;
  await assert.rejects(imagePng(url,{fetchImage:async()=>new globalThis.Response(jpeg,{headers:{'content-type':'image/jpeg'}}),decode:async()=>{decoded++;}}));
  assert.equal(decoded,1,'oversized JPEG rejected before bitmap allocation');
});

test('controls are unique, copy fresh paired data and reject recycled or removed messages', async () => {
 const manifest=JSON.parse(readFileSync(new globalThis.URL('../../manifest.json',import.meta.url)));
 assert.deepEqual(manifest.content_scripts,[{matches:['https://discord.com/*'],js:['src/discord/entry.js'],run_at:'document_idle'}],'bootstrap covers Discord SPA entry pages');
 assert.equal(manifest.permissions.includes('clipboardRead'),false);
 assert.equal(manifest.permissions.includes('activeTab'),false);
 assert.equal(manifest.permissions.includes('clipboardWrite'),true);
 const testHarness=rowFixture(),calls=[];
 const mount=createReportControls({copyText:async text=>calls.push(['text',text]),copyImage:async imageUrl=>calls.push(['image',imageUrl])});
 const legacy=testHarness.row.ownerDocument.createElement('div');legacy.setAttribute('data-dpd-copy','true');testHarness.row.append(legacy);
 mount(testHarness.row);mount(testHarness.row);assert.equal(testHarness.row.children.length,2);
 assert.equal(legacy.getAttribute('data-dpd-copy-obsolete'),'true','legacy controls cannot remain visible after activation');
 let controls=testHarness.row.children[1].children;
 assert.equal(controls[0].getAttribute('aria-label'),'Копіювати картинку');
 assert.equal(controls[1].getAttribute('title'),'Копіювати підпис');
 await controls[0].callbacks.click();await controls[1].callbacks.click();
 assert.deepEqual(calls,[['image',url],['text',caption.replace('Parcel recovery & redelivery','*Parcel recovery & redelivery*').replace('Consignment:','*Consignment:*').replace('Deliver to','🏠 *Deliver to*')]]);
 assert.equal(controls[0].textContent,'Картинку скопійовано');
 assert.equal(controls[1].textContent,'Підпис скопійовано');
 assert.equal(controls[1].getAttribute('title'),'Підпис скопійовано');
 testHarness.row.children[1].remove();mount(testHarness.row);assert.equal(testHarness.row.children.length,3,'restore controls removed by Discord re-render');
 controls=testHarness.row.children[2].children;
 testHarness.content.innerText='Another message';await controls[1].callbacks.click();assert.equal(calls.length,2);
 mount(testHarness.row);assert.equal(testHarness.row.children[2].removed,true);
 const keys=['document','location','MutationObserver','__dpdReportCopy'];
 const saved=keys.map(key=>globalThis[key]);
 try {
  const orphan=testHarness.row.ownerDocument.createElement('div');orphan.setAttribute('data-dpd-copy','true');
  const live=rowFixture();
  const documentContext=new globalThis.EventTarget();documentContext.body={};documentContext.createElement=live.row.ownerDocument.createElement;
  documentContext.querySelectorAll=selector=>selector==='[data-dpd-copy="true"]'
   ? [orphan,...live.row.children.filter(child=>child.parentNode===live.row)] : [live.row];
  globalThis.document=documentContext;globalThis.location={origin:'https://discord.com',pathname:'/login'};
  globalThis.MutationObserver=class { observe() {} disconnect() {} };
  let staleStopped = 0, staleScans = 0;
  globalThis.__dpdReportCopy = { version: 5, scan: () => { staleScans++; }, stop: () => { staleStopped++; } };
  startDiscordCopy();const first=globalThis.__dpdReportCopy;
  assert.ok(first, 'bootstrap survives SPA entry outside channels');
  assert.equal(live.row.children.length, 0, 'no messages inspected outside channels');
  globalThis.location.pathname='/channels/test'; first.scan();
  assert.equal(staleStopped, 1, 'replace pre-filename helper rather than reuse its old matcher');
  assert.equal(staleScans, 0);
  assert.equal(first.version, 6);
  startDiscordCopy();
  assert.equal(globalThis.__dpdReportCopy, first, 'same current version remains singleton');
  assert.equal(orphan.getAttribute('data-dpd-copy-obsolete'),'true','legacy controls outside recognized rows must be retired');
  const current=live.row.children[0];first.scan();
  assert.equal(current.getAttribute('data-dpd-copy-obsolete'),null,'current toolbar remains visible');
  const late=live.row.ownerDocument.createElement('div');late.setAttribute('data-dpd-copy','true');live.row.append(late);
  first.scan();assert.equal(late.getAttribute('data-dpd-copy-obsolete'),'true','late legacy injector is retired');
  first.stop();startDiscordCopy();
  assert.notEqual(globalThis.__dpdReportCopy,first,'explicit re-enable revives a stopped controller');
 } finally {
  globalThis.__dpdReportCopy?.stop?.();
  keys.forEach((key,globalIndex)=>{if(saved[globalIndex]===undefined)delete globalThis[key];else globalThis[key]=saved[globalIndex];});
 }

});


test('image-only previews resolve original JPEG and preserve signing parameters', () => {
  const fixture = rowFixture();
  const preview = url.replace('cdn.discordapp.com', 'media.discordapp.net') + '&format=webp&width=800';
  let images = [{ src: preview }];
  let anchors = [];
  fixture.row.querySelectorAll = selector => selector.startsWith('[id') ? [fixture.content] : selector === 'a[href]' ? anchors : images;
  assert.equal(readReport(fixture.row)?.url, url);
  anchors = [{ href: preview }];
  assert.equal(readReport(fixture.row)?.url, url, 'transformed anchor also resolves original JPEG');
  anchors = [{ href: url }];
  assert.equal(readReport(fixture.row)?.url, url);
  anchors = [];
  images = [{ src: preview }, { src: preview.replace('/456/', '/789/') }];
  assert.equal(readReport(fixture.row), null);
  images = [{ src: preview.replace('media.discordapp.net', 'evil.invalid') }];
  assert.equal(readReport(fixture.row), null);
});
