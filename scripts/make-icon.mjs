// Draws the app icon (violet→pink rounded square, white play button, small spark) and writes
// assets/studio.ico (16-256 px) + assets/studio.png. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lerp = (a, b, t) => a + (b - a) * t;
const C1 = [139, 92, 246], C2 = [236, 72, 153];

function inRoundRect(x, y, s) { const r = s * .22, m = s * .04, a = m, b = s - m;
  const cx = Math.min(Math.max(x, a + r), b - r), cy = Math.min(Math.max(y, a + r), b - r);
  return x >= a && x <= b && y >= a && y <= b && (x - cx) ** 2 + (y - cy) ** 2 <= r * r; }
function inTri(x, y, s) { // play triangle
  const p = [[s * .40, s * .30], [s * .40, s * .70], [s * .72, s * .50]];
  const d = (a, b, c) => (a[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (a[1] - c[1]);
  const q = [x, y], d1 = d(q, p[0], p[1]), d2 = d(q, p[1], p[2]), d3 = d(q, p[2], p[0]);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); }
function inSpark(x, y, s) { const cx = s * .76, cy = s * .24, r = s * .09; const dx = Math.abs(x - cx), dy = Math.abs(y - cy);
  return dx * dy < r * r * .06 && dx < r && dy < r; }

function render(s) {
  const px = Buffer.alloc(s * s * 4), SS = 4;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let bg = 0, fg = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const X = x + (i + .5) / SS, Y = y + (j + .5) / SS;
      if (inRoundRect(X, Y, s)) { bg++; if (inTri(X, Y, s) || (s >= 32 && inSpark(X, Y, s))) fg++; }
    }
    const t = (x + y) / (2 * s), a = bg / (SS * SS), f = bg ? fg / bg : 0;
    const col = C1.map((c, k) => lerp(lerp(c, C2[k], t), 255, f));
    const o = (y * s + x) * 4; px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2]; px[o + 3] = Math.round(a * 255);
  }
  return px;
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); }
function png(s) {
  const raw = render(s), rows = Buffer.alloc((s * 4 + 1) * s);
  for (let y = 0; y < s; y++) { rows[y * (s * 4 + 1)] = 0; raw.copy(rows, y * (s * 4 + 1) + 1, y * s * 4, (y + 1) * s * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(s, 0); ihdr.writeUInt32BE(s, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const sizes = [256, 64, 48, 32, 16], imgs = sizes.map(png);
const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length; const dir = [];
sizes.forEach((s, i) => { const e = Buffer.alloc(16); e[0] = s >= 256 ? 0 : s; e[1] = s >= 256 ? 0 : s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
  e.writeUInt32LE(imgs[i].length, 8); e.writeUInt32LE(offset, 12); offset += imgs[i].length; dir.push(e); });
fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'assets', 'studio.ico'), Buffer.concat([head, ...dir, ...imgs]));
fs.writeFileSync(path.join(ROOT, 'assets', 'studio.png'), imgs[0]);
console.log('assets/studio.ico written');
