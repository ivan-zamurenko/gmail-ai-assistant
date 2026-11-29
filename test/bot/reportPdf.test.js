import test from 'node:test';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { composeReportPdf } from '../../bot/src/reportPdf.js';

const report = { version: 1, state: 'ready', consNumber: '123456789', event: { parcel: '1', type: 'Delivered',
  date: '29/11/2026', time: '10:42', coords: { lat: 53, lng: -6 } },
address: { contact: 'Zoë Тестова', mobile: '+353 000 000 000', lines: ['1 Example Street'], postCode: 'D02AF30' } };

test('actual PDF contains navigation and telephone links, embedded Unicode fonts and paginated full text', async t => {
  const sharp = createRequire(new URL('../../bot/package.json', import.meta.url))('sharp');
  const png = await sharp({ create: { width: 1000, height: 330, channels: 3, background: '#dddddd' } }).png().toBuffer();
  const PDF = createRequire(new URL('../../bot/package.json', import.meta.url))('pdfkit');
  const originalRect = PDF.prototype.roundedRect, originalLabel = PDF.prototype.text;
  const frames = [], labels = [];
  t.mock.method(PDF.prototype, 'roundedRect', function(x, y, width, height, ...args) {
    if (width > 100) frames.push({ width, height });
    return originalRect.call(this, x, y, width, height, ...args);
  });
  t.mock.method(PDF.prototype, 'text', function(value, ...args) { labels.push(value); return originalLabel.call(this, value, ...args); });
  const complete = await composeReportPdf({ ...report, event: { ...report.event, signature: 'Synthetic signer' }, address: { ...report.address, town: 'Dublin' } }, { media: { map: png, pod: png } });
  assert.equal((complete.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 1, 'typical complete report fits one page');
  assert.match(complete.toString('latin1'), /\/Subtype \/Image/);
  assert.match(complete.toString('latin1'), /\/ca 0\.2\b/, 'watermark opacity is20percent');
  assert.deepEqual(frames, [], 'no filled navigation buttons or media frames');
  assert.ok(labels.includes('Collect your parcel from this point'));
  assert.ok(labels.includes('Deliver to this address'));
  labels.length = 0;
  await composeReportPdf({ ...report, event: { ...report.event, type: 'Carded' } });
  assert.ok(labels.includes('View attempted delivery point'));
  assert.ok(!labels.includes('Collect your parcel from this point'), 'attempted scan must not imply collection');

  const PDFDocument = createRequire(new URL('../../bot/package.json', import.meta.url))('pdfkit');
  const originalText = PDFDocument.prototype.text, originalImage = PDFDocument.prototype.image;
  let photoHeadingPage, photoPage;
  t.mock.method(PDFDocument.prototype, 'text', function(value, ...args) {
    if (value === 'DELIVERY PHOTO') photoHeadingPage = this.bufferedPageRange().count;
    return originalText.call(this, value, ...args);
  });
  t.mock.method(PDFDocument.prototype, 'image', function(...args) {
    photoPage = this.bufferedPageRange().count;
    return originalImage.apply(this, args);
  });
  await composeReportPdf({ ...report, event: { ...report.event, signature: 'Synthetic signer' },
    address: { ...report.address, lines: ['1 Example Street', 'Example Business Park'], town: 'Dublin', county: 'County Dublin' } }, { media: { map: png, pod: png } });
  assert.equal(photoHeadingPage, photoPage, 'photo heading travels with its image across a page break');

  const pdf = await composeReportPdf(report, { eircode: 'D01A1F2', media: { map: null, pod: null } });
  const raw = pdf.toString('latin1');
  assert.match(raw, /^%PDF-/); assert.match(raw, /\/ToUnicode/); assert.ok(pdf.length < 8*1024*1024);
  assert.match(raw, /\/URI \(https:\/\/www.google.com\/maps\/dir\/\?api=1&destination=53%2C-6/);
  assert.match(raw, /destination=D01A1F2/); assert.doesNotMatch(raw, /destination=D02AF30/);
  assert.match(raw, /\/URI \(tel:\+353000000000\)/);
  assert.equal((raw.match(/\/Type \/Page\b/g) ?? []).length, 1);
  const long = await composeReportPdf({ ...report, address: { ...report.address, contact: '', mobile: '', lines: Array(15).fill('Long synthetic address '.repeat(20)) } }, { media: { map: Buffer.from('bad'), pod: Buffer.from('bad') } });
  assert.ok((long.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length > 1);
  assert.doesNotMatch(long.toString('latin1'), /\/URI \(tel:/);
  await assert.rejects(() => composeReportPdf(report, { eircode: 'invalid' }));
});
