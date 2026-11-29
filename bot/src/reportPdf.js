/** Local PDF rendering only. No remote fonts, HTML, customer files or provider calls. */
import { fileURLToPath, URL } from 'node:url';
import { reportDetails } from './driverReport.js';

const FONT = fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url));
const BOLD = fileURLToPath(new URL('../assets/fonts/NotoSans-Bold.ttf', import.meta.url));
const LOGO = fileURLToPath(new URL('../assets/dpd-logo.svg', import.meta.url));
let logoPromise;
const logoImage = () => logoPromise ??= import('sharp').then(({ default: sharp }) => sharp(LOGO).resize(1000).png().toBuffer());
const MAX_BYTES = 8 * 1024 * 1024;
const INK = '#182544', MUTED = '#596579', BLUE = '#285BE8', LINE = '#DCE2EC';

async function safeImage(input) {
  if (!Buffer.isBuffer(input) || !input.length || input.length > MAX_BYTES) return null;
  try {
    const { default: sharp } = await import('sharp');
    const source = sharp(input, { limitInputPixels: 20_000_000, failOn: 'warning' });
    const meta = await source.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) !== 1) return null;
    return await source.rotate().resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).timeout({ seconds: 2 }).toBuffer();
  } catch { return null; }
}

export async function composeReportPdf(report, { eircode, media = {} } = {}) {
  const data = reportDetails(report, { eircode });
  if (JSON.stringify(data).length > 16000) throw new Error('Report text too large');
  const [map, pod, logo] = await Promise.all([safeImage(media.map), safeImage(media.pod), logoImage()]);
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ size: 'A4', margins: { top: 36, bottom: 48, left: 36, right: 36 }, bufferPages: true,
    info: { Title: 'Parcel recovery & redelivery', Author: 'Depot Assistant', Creator: 'Depot Assistant' } });
  doc.registerFont('regular', FONT); doc.registerFont('bold', BOLD);
  const chunks = []; let size = 0;
  const finished = new Promise((resolve, reject) => {
    doc.on('data', chunk => { size += chunk.length; if (size > MAX_BYTES) doc.destroy(new Error('PDF too large')); else chunks.push(chunk); });
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', () => reject(new Error('PDF generation unavailable')));
  });
  // Attach a rejection handler even if layout itself throws before awaiting the stream.
  void finished.catch(() => {});
  const x = 36, width = doc.page.width - 72;
  let y = 36, pages = 1;
  function watermark() {
    const savedX = doc.x, savedY = doc.y;
    const logoWidth = 420, logoHeight = logoWidth * 850.39 / 1942.48;
    doc.save().opacity(0.2).image(logo, (doc.page.width - logoWidth) / 2,
      (doc.page.height - logoHeight) / 2, { width: logoWidth }).restore();
    doc.x = savedX; doc.y = savedY;
  }
  doc.on('pageAdded', () => { if (++pages > 16) throw new Error('Report too long'); watermark(); });
  const ensure = height => { if (y + height > doc.page.height - 48) { doc.addPage(); y = 36; } };
  function text(value, { bold = false, size = 11, color = INK, after = 4 } = {}) {
    doc.font(bold ? 'bold' : 'regular').fontSize(size).fillColor(color);
    const options = { width, lineGap: 2 };
    const height = doc.heightOfString(value, options);
    if (height <= doc.page.height - 84) ensure(height);
    doc.text(value, x, y, options);
    y = doc.y + after;
  }
  function section(number, title) {
    ensure(65);
    doc.moveTo(x, y).lineTo(x + width, y).lineWidth(0.7).strokeColor(LINE).stroke();
    y += 14;
    doc.roundedRect(x, y, 25, 22, 4).fill('#EAF0FF');
    doc.font('bold').fontSize(10).fillColor(BLUE).text(number, x + 6, y + 4, { lineBreak: false });
    doc.font('bold').fontSize(12).fillColor(INK).text(title, x + 36, y + 2, { lineBreak: false });
    y += 30;
  }
  function link(label, url, icon) {
    ensure(30);
    doc.font('bold').fontSize(11).fillColor(BLUE);
    const textWidth = doc.widthOfString(label), top = y;
    doc.text(label, x, top, { lineBreak: false });
    doc.moveTo(x, top + 16).lineTo(x + textWidth, top + 16).lineWidth(0.5).strokeColor(BLUE).stroke();
    // Small vector pin/house: portable PDF icons without missing emoji glyphs.
    doc.save().translate(x + textWidth + 7, top + 1);
    if (icon === 'house') {
      doc.path('M0 7 L7 0 L14 7 L12 7 L12 14 L2 14 L2 7 Z').fill('#347D68');
      doc.rect(6, 9, 3, 5).fill('#FFFFFF');
    } else {
      doc.path('M7 15 C5 12 1 8 1 5 C1 -2 13 -2 13 5 C13 8 9 12 7 15 Z').fill('#DC0032');
      doc.circle(7, 5, 2).fill('#FFFFFF');
    }
    doc.restore();
    doc.link(x, top, textWidth + 24, 19, url);
    y += 31;
  }
  function picture(bytes, height, unavailable) {
    if (!bytes) { text(unavailable, { color: MUTED, after: 10 }); return; }
    ensure(height + 12);
    // fit, never cover: all POD pixels and map attribution remain visible.
    doc.image(bytes, x, y, { fit: [width, height], align: 'center', valign: 'center' });
    y += height + 12;
  }
  try {
    watermark();
    text('DRIVER REPORT', { bold: true, size: 23, after: 3 });
    text('Parcel recovery & redelivery', { size: 12, color: MUTED, after: 14 });
    text(`Consignment: ${data.consNumber}  /  Parcel ${data.parcel}`, { bold: true, after: 16 });
    section('01', data.attempted ? 'ATTEMPTED DELIVERY' : 'RECORDED DELIVERY');
    text(`${data.date}  ·  ${data.time}`);
    if (!data.attempted && data.signature) text(`Signed for by: ${data.signature}`);
    if (data.attempted) text('Parcel not confirmed at this location.', { color: MUTED });
    picture(map, 110, 'Map unavailable');
    if (map) text('Red S: scanned point  ·  Blue D: delivery address', { size: 8, color: MUTED, after: 8 });
    if (data.pointUrl) link(data.attempted ? 'View attempted delivery point' : 'Collect your parcel from this point', data.pointUrl, 'pin');
    else text('Location unavailable', { color: MUTED, after: 14 });
    section('02', 'DELIVER TO');
    if (data.contact) text(data.contact, { bold: true });
    if (data.company && data.company !== data.contact) text(data.company);
    for (const line of data.address) text(line);
    text(`Eircode: ${data.destination}`, { bold: true });
    if (data.mobile) {
      const phone = data.mobile.replace(/[\s().-]/g, '');
      doc.font('regular').fontSize(11);
      const label = `Phone: ${data.mobile}`, h = doc.heightOfString(label, { width, lineGap: 2 });
      ensure(h); const top = y, page = pages;
      text(label);
      if (/^\+?\d{7,15}$/.test(phone) && page === pages) doc.link(x, top, Math.min(width, doc.widthOfString(label)), h, `tel:${phone}`);
    }
    if (data.incomplete) text('Address incomplete; verify before redelivery.', { color: MUTED });
    y += 3;
    link('Deliver to this address', data.destinationUrl, 'house');
    ensure(pod ? 14 + 30 + 135 + 12 : 75);
    section('03', 'DELIVERY PHOTO');
    picture(pod, 135, 'Delivery photo unavailable');
    const range = doc.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index++) {
      doc.switchToPage(index);
      const bottom = doc.page.height - 29;
      doc.moveTo(x, bottom - 9).lineTo(x + width, bottom - 9).strokeColor(LINE).lineWidth(0.6).stroke();
      doc.font('regular').fontSize(8).fillColor(MUTED).text(`Depot Assistant  ·  ${index + 1} / ${range.count}`, x, bottom, { lineBreak: false });
    }
    doc.end();
    return await finished;
  } catch {
    doc.destroy();
    throw new Error('PDF generation unavailable');
  }
}
