import { URL } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { composeReportImage } from '../../bot/src/reportImage.js';
const sharp = createRequire(new URL('../../bot/package.json', import.meta.url))('sharp');

test('report image preserves complete map/POD, strips metadata and survives missing or invalid media', async () => {
  const map = await sharp({ create: { width: 600, height: 300, channels: 3, background: '#ff0000' } })
    .composite([{ input: { create: { width: 600, height: 30, channels: 3, background: '#00ff00' } }, top: 270, left: 0 }]).png().toBuffer();
  const pod = await sharp({ create: { width: 300, height: 600, channels: 3, background: '#0000ff' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const result = await composeReportImage({ map, pod });
  assert.ok(result.length < 8 * 1024 * 1024);
  const meta = await sharp(result).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.width, 1600);
  assert.equal(meta.height, 864, 'two square panels beneath one legend');
  assert.equal(meta.exif, undefined);
  const { data, info } = await sharp(result).raw().toBuffer({ resolveWithObject: true });
  let red = 0, green = 0, blue = 0;
  let leftRed = 0, rightBlue = 0;
  const blueBounds = { minX: Infinity, maxX: 0, minY: Infinity, maxY: 0 };
  for (let byteOffset = 0; byteOffset < data.length; byteOffset += info.channels) {
    const x = (byteOffset / info.channels) % info.width;
    const y = Math.floor(byteOffset / info.channels / info.width);
    if (data[byteOffset] > 200 && data[byteOffset + 1] < 60 && data[byteOffset + 2] < 60) { red++; if (x < 800) leftRed++; }
    if (data[byteOffset + 1] > 200 && data[byteOffset] < 60 && data[byteOffset + 2] < 60) green++;
    if (data[byteOffset + 2] > 200 && data[byteOffset] < 60 && data[byteOffset + 1] < 60) {
      blue++; if (x >= 800) rightBlue++;
      blueBounds.minX = Math.min(blueBounds.minX, x); blueBounds.maxX = Math.max(blueBounds.maxX, x);
      blueBounds.minY = Math.min(blueBounds.minY, y); blueBounds.maxY = Math.max(blueBounds.maxY, y);
    }
  }
  assert.ok(red > 10000 && green > 1000 && blue > 10000, 'both images and map bottom attribution strip must survive');
  assert.ok(leftRed > 10000 && rightBlue > 10000, 'map left and POD right');
  assert.ok(blueBounds.maxX - blueBounds.minX > blueBounds.maxY - blueBounds.minY, 'EXIF orientation applied');
  for (const input of [{}, { map: Buffer.from('broken'), pod: Buffer.from('broken') }, { pod: Buffer.alloc(8 * 1024 * 1024 + 1) }]) {
    assert.equal((await sharp(await composeReportImage(input)).metadata()).format, 'jpeg');
  }
});
