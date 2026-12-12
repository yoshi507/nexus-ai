// Generates the Nexus AI app icon with no dependencies, so the repo
// carries no binary assets. Design: a "nexus" of connected nodes (the
// hub where your AI websites meet) on a liquid-glass indigo squircle —
// deliberately not a letter, and legible at 16px because the shapes
// are few and bold. Outputs build/icon.png (1024, used for the window
// and converted to .ico/.icns by electron-builder) plus a multi-size
// set in build/icons/ for the Linux desktop entry / start menu.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 1024;
const pixels = Buffer.alloc(SIZE * SIZE * 4);

function blend(x, y, [r, g, b], alpha) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || alpha <= 0) return;
  const offset = (y * SIZE + x) * 4;
  const a = Math.min(1, alpha);
  pixels[offset] = Math.round(r * a + pixels[offset] * (1 - a));
  pixels[offset + 1] = Math.round(g * a + pixels[offset + 1] * (1 - a));
  pixels[offset + 2] = Math.round(b * a + pixels[offset + 2] * (1 - a));
  pixels[offset + 3] = Math.max(pixels[offset + 3], Math.round(255 * a));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mix(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

// Glass squircle: indigo -> violet -> blue diagonal gradient, a soft
// aurora glow bottom-right, and a specular highlight along the top.
const radius = 228;
const stops = [
  [0, [86, 64, 196]],
  [0.55, [116, 84, 224]],
  [1, [52, 120, 246]]
];
function gradient(t) {
  for (let i = 1; i < stops.length; i += 1) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      return mix(c0, c1, (t - t0) / (t1 - t0));
    }
  }
  return stops[stops.length - 1][1];
}
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    const dx = Math.max(radius - x, x - (SIZE - 1 - radius), 0);
    const dy = Math.max(radius - y, y - (SIZE - 1 - radius), 0);
    const corner = Math.sqrt(dx * dx + dy * dy);
    const edge = Math.min(1, Math.max(0, radius - corner + 0.5));
    if (edge <= 0) continue;
    let colour = gradient((x * 0.65 + y * 0.35) / SIZE);
    const glow = Math.max(0, 1 - Math.hypot(x - 800, y - 850) / 620);
    colour = mix(colour, [255, 110, 199], glow * glow * 0.35);
    const sheen = Math.max(0, 1 - y / (SIZE * 0.42));
    colour = mix(colour, [255, 255, 255], sheen * sheen * 0.20);
    blend(x, y, colour, edge);
  }
}

// Connections first (under the nodes): thick rounded lines.
const centre = [512, 512];
const nodes = [
  { at: [252, 300], r: 74, colour: [207, 230, 255] },
  { at: [782, 272], r: 64, colour: [255, 215, 242] },
  { at: [806, 742], r: 78, colour: [201, 255, 241] },
  { at: [238, 760], r: 60, colour: [255, 233, 189] }
];
function distanceToSegment(x, y, [x1, y1], [x2, y2]) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (x1 + t * vx), y - (y1 + t * vy));
}
for (const node of nodes) {
  const [x1, y1] = node.at;
  const minX = Math.floor(Math.min(x1, centre[0]) - 60);
  const maxX = Math.ceil(Math.max(x1, centre[0]) + 60);
  const minY = Math.floor(Math.min(y1, centre[1]) - 60);
  const maxY = Math.ceil(Math.max(y1, centre[1]) + 60);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const d = distanceToSegment(x, y, node.at, centre);
      blend(x, y, [255, 255, 255], Math.min(1, Math.max(0, 30 - d)) * 0.88);
    }
  }
}

// Orbit ring around the hub.
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    const d = Math.abs(Math.hypot(x - centre[0], y - centre[1]) - 196);
    if (d < 13) blend(x, y, [255, 255, 255], Math.min(1, 13 - d) * 0.35);
  }
}

// Nodes: soft halo, solid core, white centre dot on the hub.
function disc([cx, cy], r, colour, alpha) {
  for (let y = Math.floor(cy - r - 2); y <= cy + r + 2; y += 1) {
    for (let x = Math.floor(cx - r - 2); x <= cx + r + 2; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      blend(x, y, colour, Math.min(1, Math.max(0, r - d + 0.5)) * alpha);
    }
  }
}
for (const node of nodes) {
  disc(node.at, node.r * 1.55, node.colour, 0.20);
  disc(node.at, node.r, node.colour, 1);
  disc([node.at[0] - node.r * 0.3, node.at[1] - node.r * 0.35], node.r * 0.34, [255, 255, 255], 0.75);
}
disc(centre, 190, [255, 255, 255], 0.18);
disc(centre, 118, [255, 255, 255], 1);
disc([centre[0] - 36, centre[1] - 42], 40, [226, 216, 255], 0.9);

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
function encodePng(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
// Box-downscale the 1024 master to each shipped size.
function downscale(size) {
  const out = Buffer.alloc(size * size * 4);
  const scale = SIZE / size;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const totals = [0, 0, 0, 0];
      let count = 0;
      for (let sy = Math.floor(y * scale); sy < Math.floor((y + 1) * scale); sy += 1) {
        for (let sx = Math.floor(x * scale); sx < Math.floor((x + 1) * scale); sx += 1) {
          const offset = (sy * SIZE + sx) * 4;
          for (let channel = 0; channel < 4; channel += 1) totals[channel] += pixels[offset + channel];
          count += 1;
        }
      }
      const offset = (y * size + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        out[offset + channel] = Math.round(totals[channel] / count);
      }
    }
  }
  return out;
}

const buildDir = path.join(__dirname, '..', 'build');
const iconsDir = path.join(buildDir, 'icons');
fs.mkdirSync(iconsDir, { recursive: true });
const master = encodePng(SIZE, pixels);
fs.writeFileSync(path.join(buildDir, 'icon.png'), master);
console.log(`Wrote build/icon.png (${master.length} bytes)`);
for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
  const png = encodePng(size, downscale(size));
  fs.writeFileSync(path.join(iconsDir, `${size}x${size}.png`), png);
  console.log(`Wrote build/icons/${size}x${size}.png (${png.length} bytes)`);
}
