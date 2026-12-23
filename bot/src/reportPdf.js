/** Local PDF rendering only. No remote fonts, HTML, customer files or provider calls. */
import { fileURLToPath, URL } from 'node:url';
import { reportDetails } from './driverReport.js';

const FONT = fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url));
const BOLD = fileURLToPath(new URL('../assets/fonts/NotoSans-Bold.ttf', import.meta.url));
const LOGO = fileURLToPath(new URL('../assets/dpd-logo.svg', import.meta.url));
let logoPromise;
const logoImage = () => logoPromise ??= import('sharp').then(({ default: sharp }) => sharp(LOGO).resize(1000).png().toBuffer());
const MAX_BYTES = 8 * 1024 * 1024;
const INK = '#17191C', MUTED = '#596579', BLUE = '#285BE8', RED = '#DC0032', GREEN = '#00843D';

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
  const pdfDocument = new PDFDocument({ size: 'A4', margins: { top: 36, bottom: 48, left: 36, right: 36 }, bufferPages: true,
    info: { Title: 'Parcel recovery & redelivery', Author: 'Depot Assistant', Creator: 'Depot Assistant' } });
  pdfDocument.registerFont('regular', FONT); pdfDocument.registerFont('bold', BOLD);
  const chunks = []; let size = 0;
  const finished = new Promise((resolve, reject) => {
    pdfDocument.on('data', chunk => { size += chunk.length; if (size > MAX_BYTES) pdfDocument.destroy(new Error('PDF too large')); else chunks.push(chunk); });
    pdfDocument.on('end', () => resolve(Buffer.concat(chunks)));
    pdfDocument.on('error', () => reject(new Error('PDF generation unavailable')));
  });
  // Attach a rejection handler even if layout itself throws before awaiting the stream.
  void finished.catch(() => {});
  const x = 36, width = pdfDocument.page.width - 72;
  const leftWidth = 210, gutter = 24, rightX = x + leftWidth + gutter, rightWidth = width - leftWidth - gutter;
  const bottom = pdfDocument.page.height - 48;
  let y = 36, pages = 1;
  const pageBackground = () => pdfDocument.save().rect(0, 0, pdfDocument.page.width, pdfDocument.page.height).fill('#FFFFFF').restore();
  pageBackground();
  pdfDocument.on('pageAdded', () => {
    if (++pages > 16) throw new Error('Report too long');
    pageBackground();
  });
  const newPage = () => { pdfDocument.addPage(); y = 36; };
  function text(value, { bold = false, size = 11, color = INK, after = 7, link, external = false } = {}) {
    pdfDocument.font(bold ? 'bold' : 'regular').fontSize(size).fillColor(color);
    const options = { width: leftWidth, lineGap: 3, ...(link && { link, underline: true }) };
    const height = pdfDocument.heightOfString(value, options);
    if (height <= bottom - 36 && y + height > bottom) newPage();
    const top = y;
    pdfDocument.text(value, x, y, options);
    if (external) {
      const end = x + pdfDocument.widthOfString(value) + 6;
      pdfDocument.save().translate(end, top + 5).path('M0 7 L7 0 M0 0 L7 0 L7 7').lineWidth(0.8).strokeColor(BLUE).stroke().restore();
      pdfDocument.link(end - 3, top, 14, 17, link);
    }
    y = pdfDocument.y + after;
  }
  function rule() {
    pdfDocument.moveTo(x, y).lineTo(x + width, y).lineWidth(1.2).strokeColor(RED).stroke();
  }
  function mediaBlock(bytes, top, caption, missing) {
    pdfDocument.font('regular').fontSize(9).fillColor(MUTED);
    if (!bytes) {
      pdfDocument.text(missing, rightX, top, { width: rightWidth });
      return pdfDocument.y + 12;
    }
    const image = pdfDocument.openImage(bytes);
    const scale = Math.min(rightWidth / image.width, 235 / image.height);
    const height = image.height * scale;
    // Independent right column; never crop evidence or map attribution.
    pdfDocument.image(image, rightX, top, { fit: [rightWidth, 235], align: 'center', valign: 'top' });
    pdfDocument.text(caption, rightX, top + height + 8, { width: rightWidth, lineGap: 2 });
    return pdfDocument.y + 12;
  }
  function row(title, bytes, caption, missing, renderFacts) {
    // Reserve a complete media column and enough text to keep the heading attached.
    if (y + 265 > bottom) newPage();
    const top = y, startPage = pages;
    const mediaBottom = mediaBlock(bytes, top, caption, missing);
    y = top;
    pdfDocument.save().rect(x - 10, top + 1, 3, 14).fill(GREEN).restore();
    text(title, { bold: true, size: 12, after: 19 });
    renderFacts();
    y = pages === startPage ? Math.max(y, mediaBottom, top + 255) : y;
  }
  try {
    pdfDocument.image(logo, x, y, { width: 78 });
    pdfDocument.save().moveTo(x + 40, 74).lineTo(x + 78, 74).lineWidth(1.2).strokeColor(GREEN).stroke().restore();
    pdfDocument.font('bold').fontSize(8).fillColor(INK).text('IRELAND', x + 40, 77, { width: 48, characterSpacing: 0.6 });
    pdfDocument.save().moveTo(x + 94, 36).lineTo(x + 94, 89).lineWidth(1).strokeColor(RED).stroke().restore();
    pdfDocument.font('bold').fontSize(18).fillColor(INK).text('RECOVERY & REDELIVERY', x + 112, 42, { width: width - 172 });
    pdfDocument.font('regular').fontSize(10).fillColor(MUTED).text('DPD Assistance · Ireland', x + 112, 72, { width: width - 172 });
    const flagX = x + width - 45;
    pdfDocument.save().rect(flagX, 46, 15, 24).fill('#169B62')
      .rect(flagX + 15, 46, 15, 24).fill('#FFFFFF')
      .rect(flagX + 30, 46, 15, 24).fill('#FF883E')
      .rect(flagX, 46, 45, 24).lineWidth(0.3).strokeColor('#DCE2EC').stroke().restore();
    y = 110;
    pdfDocument.font('bold').fontSize(12).text(`Consignment: ${data.consNumber}  /  Parcel ${data.parcel}`, x, y, { width });
    y = pdfDocument.y + 19; rule(); y += 28;
    row(data.attempted ? 'ATTEMPTED DELIVERY' : 'RECORDED DELIVERY', pod, 'Delivery photo', 'Delivery photo unavailable', () => {
      text(`${data.date} · ${data.time}`, { bold: true, size: 13, after: 17 });
      if (!data.attempted && data.signature) text(`Signed for by: ${data.signature}`, { after: 15 });
      if (data.attempted) text('Parcel not confirmed at this location.', { color: MUTED, after: 15 });
      if (data.pointUrl) text(data.attempted ? 'Open attempted location' : 'Collect your parcel from this point', { color: BLUE, link: data.pointUrl, external: true });
      else text('Location unavailable', { color: MUTED });
    });
    y += 18;
    // Keep the row separator with the destination row; long facts retain full text.
    if (y + 294 > bottom) newPage();
    rule(); y += 28;
    row('DELIVER TO', map, 'Red S: scan · Blue D: destination', 'Map unavailable', () => {
      if (data.contact) text(data.contact, { bold: true, size: 12 });
      if (data.company && data.company !== data.contact) text(data.company);
      for (const line of data.address) text(line, { after: 3 });
      y += 9;
      text(`Eircode: ${data.destination}`, { bold: true, after: 14 });
      if (data.mobile) {
        const phone = data.mobile.replace(/[\s().-]/g, '');
        text(`Phone: ${data.mobile}`, { after: 16, ...(/^\+?\d{7,15}$/.test(phone) && { link: `tel:${phone}` }) });
      }
      if (data.incomplete) text('Address incomplete; verify before redelivery.', { color: MUTED });
      text('Deliver to this address', { color: BLUE, link: data.destinationUrl, external: true });
    });
    const range = pdfDocument.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index++) {
      pdfDocument.switchToPage(index);
      const footer = pdfDocument.page.height - 29;
      pdfDocument.moveTo(x, footer - 9).lineTo(x + width, footer - 9).strokeColor(RED).lineWidth(1.2).stroke();
      pdfDocument.font('bold').fontSize(8).fillColor(INK).text('DPD Assistance · Ireland', x, footer, {lineBreak:false});
      pdfDocument.font('regular').fontSize(8).fillColor(MUTED);
      const credit = 'Powered by Ivan Zamurenko';
      const creditWidth = pdfDocument.widthOfString(credit);
      pdfDocument.text(credit, (pdfDocument.page.width - creditWidth) / 2, footer,
        {lineBreak:false});
      pdfDocument.link((pdfDocument.page.width - creditWidth) / 2,footer,creditWidth,12,'https://github.com/ivan-zamurenko');
      pdfDocument.text(`${index + 1} / ${range.count}`, x + width - 25, footer, {lineBreak:false});
    }
    pdfDocument.end();
    return await finished;
  } catch {
    pdfDocument.destroy();
    throw new Error('PDF generation unavailable');
  }
}
