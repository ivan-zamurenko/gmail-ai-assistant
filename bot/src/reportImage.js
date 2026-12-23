import { URL } from 'node:url';
import { readFile } from 'node:fs/promises';
/** Local presentation only. Source map/POD pixels are never cropped or generated. */
const WIDTH = 1600, HEIGHT = 1080;
const MAX_BYTES = 8 * 1024 * 1024;
const BACKGROUND = '#ffffff';
const FRAME = new URL('../assets/report-image-frame.svg', import.meta.url);
const LOGO = new URL('../assets/dpd-logo.svg', import.meta.url);
const MAP = { left: 48, top: 300, width: 800, height: 626 };
const POD = { left: 882, top: 300, width: 670, height: 626 };
let branding;

export async function composeReportImage({ map, pod } = {}) {
  // Lazy load: missing native support must not stop the bot from starting.
  const { default: sharp } = await import('sharp');
  // Cache public artwork only; customer images stay local to this invocation.
  branding ??= Promise.all([readFile(FRAME), readFile(LOGO)]).then(async ([frame, logo]) => [
    frame, await sharp(logo).resize(250).png().toBuffer(),
  ]).catch(error => { branding = undefined; throw error; });
  const [frame, logo] = await branding;
  async function prepare(input, box) {
    if (!Buffer.isBuffer(input) || !input.length || input.length > MAX_BYTES) return null;
    try {
      const image = sharp(input, { limitInputPixels: 20_000_000, failOn: 'warning' });
      const meta = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) !== 1) return null;
      return await image.rotate().resize(box.width, box.height, { fit: 'inside' })
        .flatten({ background: BACKGROUND }).png().timeout({ seconds: 2 }).toBuffer({ resolveWithObject: true });
    } catch { console.warn('[report] IMAGE_INPUT_UNAVAILABLE'); return null; }
  }
  const mapImage = await prepare(map, MAP);
  const podImage = await prepare(pod, POD);
  const layers = [{ input: frame, top: 0, left: 0 }, { input: logo, top: 52, left: 60 }];
  function panel(image, box, missing) {
    if (image) {
      layers.push({ input: image.data, top: box.top + Math.floor((box.height - image.info.height) / 2),
        left: box.left + Math.floor((box.width - image.info.width) / 2) });
    } else {
      // Only fixed labels; never interpolate customer/provider text into SVG.
      layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}"><text x="50%" y="50%" text-anchor="middle" font-family="sans-serif" font-size="30" fill="#596579">${missing}</text></svg>`),
        top: box.top, left: box.left });
    }
  }
  panel(mapImage, MAP, 'Map unavailable');
  panel(podImage, POD, 'Delivery photo unavailable');
  const output = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: BACKGROUND } })
    .composite(layers).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).timeout({ seconds: 3 }).toBuffer();
  if (output.length > MAX_BYTES) throw new Error('Report image exceeds size limit');
  return output;
}
