// Generates build/icon.png (1024x1024) with no dependencies, so the repo
// carries no binary assets. electron-builder converts it to .ico/.icns.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 1024;
const pixels = Buffer.alloc(SIZE * SIZE * 4);

function setPixel(x, y, [r, g, b, a]) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const offset = (y * SIZE + x) * 4;
  pixels[offset] = r;
  pixels[offset + 1] = g;
  pixels[offset + 2] = b;
  pixels[offset + 3] = a;
}

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

// Rounded-square purple gradient background.
const radius = 220;
const top = [170, 145, 255];
const bottom = [116, 84, 215];
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    const dx = Math.max(radius - x, x - (SIZE - 1 - radius), 0);
    const dy = Math.max(radius - y, y - (SIZE - 1 - radius), 0);
    if (dx * dx + dy * dy > radius * radius) continue;
    const t = (x + y) / (2 * SIZE);
    setPixel(x, y, [lerp(top[0], bottom[0], t), lerp(top[1], bottom[1], t), lerp(top[2], bottom[2], t), 255]);
  }
}

// Bold white "N": two stems and a diagonal.
const white = [255, 255, 255, 255];
const stemWidth = 118;
const left = 262;
const right = SIZE - 262 - stemWidth;
const topY = 252;
const bottomY = SIZE - 252;
for (let y = topY; y < bottomY; y += 1) {
  for (let x = left; x < left + stemWidth; x += 1) setPixel(x, y, white);
  for (let x = right; x < right + stemWidth; x += 1) setPixel(x, y, white);
  const t = (y - topY) / (bottomY - topY);
  const diagX = Math.round(left + t * (right - left));
  for (let x = diagX; x < diagX + stemWidth; x += 1) setPixel(x, y, white);
}

// Minimal PNG encoder.
const crcTable = [];
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y += 1) {
  raw[y * (SIZE * 4 + 1)] = 0; // filter: none
  pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // colour type RGBA

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

const destination = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, png);
console.log(`Wrote ${destination} (${png.length} bytes)`);
