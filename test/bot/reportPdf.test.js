import test from 'node:test';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { composeReportPdf } from '../../bot/src/reportPdf.js';

const report = { version: 1, state: 'ready', consNumber: '123456789', event: { parcel: '1', type: 'Delivered',
  date: '29/11/2026', time: '10:42', coords: { lat: 53, lng: -6 } },
address: { contact: 'Zoë Тестова', mobile: '+353 000 000 000', lines: ['1 Example Street'], postCode: 'D02AF30' } };

test('actual PDF contains navigation and telephone links, embedded Unicode fonts and paginated full text', async testContext => {
  const sharp = createRequire(new URL('../../bot/package.json', import.meta.url))('sharp');
  const png = await sharp({ create: { width: 1000, height: 330, channels: 3, background: '#dddddd' } }).png().toBuffer();
  const PDF = createRequire(new URL('../../bot/package.json', import.meta.url))('pdfkit');
  const originalRect = PDF.prototype.roundedRect, originalLabel = PDF.prototype.text, originalPicture = PDF.prototype.image;
  const frames = [], labels = [], positions = [], pictures = [], accents = [];
  const originalAccent = PDF.prototype.rect;
  testContext.mock.method(PDF.prototype,'rect',function(x,y,width,height) {
    if(width===3 && height===14)accents.push({x,y});
    return originalAccent.call(this,x,y,width,height);
  });
  testContext.mock.method(PDF.prototype, 'roundedRect', function(x, y, width, height, ...args) {
    if (width > 100) frames.push({ width, height });
    return originalRect.call(this, x, y, width, height, ...args);
  });
  testContext.mock.method(PDF.prototype, 'text', function(value, ...args) {
    labels.push(value); positions.push({ value, x: args[0], y: args[1], page: this.bufferedPageRange().count });
    return originalLabel.call(this, value, ...args);
  });
  testContext.mock.method(PDF.prototype, 'image', function(bytes, x, y, options) {
    pictures.push({ x, y, options, page: this.bufferedPageRange().count });
    return originalPicture.call(this, bytes, x, y, options);
  });
  const complete = await composeReportPdf({ ...report, event: { ...report.event, signature: 'Synthetic signer' }, address: { ...report.address, town: 'Dublin' } }, { media: { map: png, pod: png } });
  assert.equal((complete.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 1, 'typical complete report fits one page');
  assert.match(complete.toString('latin1'), /\/Subtype \/Image/);
  assert.doesNotMatch(complete.toString('latin1'), /\/ca 0\.2\b/, 'approved variant4 has no watermark');
  const mediaPictures = pictures.filter(picture => picture.options.fit);
  assert.equal(mediaPictures.length, 2);
  const event = positions.find(textFragment => textFragment.value === 'RECORDED DELIVERY');
  const destination = positions.find(textFragment => textFragment.value === 'DELIVER TO');
  assert.ok(mediaPictures[0].x > event.x + 150 && Math.abs(mediaPictures[0].y - event.y) < 10, 'POD is alongside event facts');
  assert.ok(mediaPictures[1].x > destination.x + 150 && Math.abs(mediaPictures[1].y - destination.y) < 10, 'map is alongside recipient details');
  assert.ok(mediaPictures[1].y > mediaPictures[0].y + mediaPictures[0].options.fit[1]);
  assert.ok(pictures.filter(picture => !picture.options.fit).every(picture => picture.options.width <= 80), 'only a small header logo');
  assert.deepEqual(frames, [], 'no filled navigation buttons or media frames');
  assert.ok(labels.includes('Collect your parcel from this point'));
  assert.ok(labels.includes('Powered by Ivan Zamurenko'));
  assert.ok(labels.includes('IRELAND'), 'header matches the approved Ireland image identity');
  assert.ok(labels.includes('DPD Assistance · Ireland'), 'report has the same brand footer');
  assert.equal(accents.length,2);
  const credit=positions.find(fragment=>fragment.value==='Powered by Ivan Zamurenko');
  assert.ok(credit.x>200 && credit.x<300 && credit.y>800,'small centered footer below body');
  assert.match(complete.toString('latin1'), /https:\/\/github.com\/ivan-zamurenko/);
  assert.ok(labels.includes('Deliver to this address'));
  labels.length = 0;
  await composeReportPdf({ ...report, event: { ...report.event, type: 'Carded' } });
  assert.ok(labels.includes('Open attempted location'));
  assert.ok(!labels.includes('Collect your parcel from this point'), 'attempted scan must not imply collection');

  const pdf = await composeReportPdf(report, { eircode: 'D01A1F2', media: { map: null, pod: null } });
  const raw = pdf.toString('latin1');
  assert.match(raw, /^%PDF-/); assert.match(raw, /\/ToUnicode/); assert.ok(pdf.length < 8*1024*1024);
  assert.match(raw, /\/URI \(https:\/\/www.google.com\/maps\/dir\/\?api=1&destination=53%2C-6/);
  assert.match(raw, /destination=D01A1F2/); assert.doesNotMatch(raw, /destination=D02AF30/);
  assert.match(raw, /\/URI \(tel:\+353000000000\)/);
  assert.equal((raw.match(/\/Type \/Page\b/g) ?? []).length, 1);
  const fragments = [];
  const originalFragment = PDF.prototype._fragment;
  testContext.mock.method(PDF.prototype, '_fragment', function(value, x, y, options) {
    if (x === 36 && !value.startsWith('Consignment:') && !value.startsWith('Depot Assistant') && value !== 'DPD Assistance · Ireland') {
      fragments.push({ value, x, y, width: this.widthOfString(value), size: this._fontSize });
    }
    return originalFragment.call(this, value, x, y, options);
  });
  const long = await composeReportPdf({ ...report, address: { ...report.address, contact: '', mobile: '', lines: [...Array(15).fill('Long synthetic address '.repeat(20)), 'ENDOFADDRESS'] } }, { media: { map: Buffer.from('bad'), pod: Buffer.from('bad') } });
  assert.ok((long.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length > 1);
  assert.doesNotMatch(long.toString('latin1'), /\/URI \(tel:/);
  assert.equal((long.toString('latin1').match(/https:\/\/github.com\/ivan-zamurenko/g)??[]).length,(long.toString('latin1').match(/\/Type \/Page\b/g)??[]).length,'author link on every page');
  assert.ok(fragments.some(textFragment => textFragment.value.includes('ENDOFADDRESS')), 'last address text reaches the actual PDF text engine');
  assert.ok(fragments.every(textFragment => textFragment.x + textFragment.width <= 246.1), 'left-column text never reaches the media column');
  assert.ok(fragments.every(textFragment => textFragment.y >= 36 && textFragment.y + textFragment.size <= 793.9), 'long text stays inside page body');
  await assert.rejects(() => composeReportPdf(report, { eircode: 'invalid' }));
});
