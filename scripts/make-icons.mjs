// Draws the NetNeedle icon and writes every size the web app, stores and desktop need.
// Pure Node, no dependencies:  node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'icons');
mkdirSync(out, { recursive: true });

// Design, in a 0..1 square.
const C = { x: 0.5, y: 0.54 };
const R = 0.28, TH = 0.075, FILL_T = 0.68, NEEDLE = 0.22, NEEDLE_W = 0.042, HUB = 0.06;
const TOP = [47, 179, 159], BOTTOM = [42, 111, 160]; // teal → blue
const deg = (t) => 225 - 270 * t;
const pt = (t, r) => {
  const a = (deg(t) * Math.PI) / 180;
  return { x: C.x + r * Math.cos(a), y: C.y - r * Math.sin(a) };
};

// ---- PNG rasteriser (signed distance fields + 1px anti-aliasing) ----
const len = (x, y) => Math.hypot(x, y);
function segDist(px, py, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const h = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / (vx * vx + vy * vy)));
  return len(px - a.x - vx * h, py - a.y - vy * h);
}
function arcDist(px, py, t1) {
  const ang = (Math.atan2(-(py - C.y), px - C.x) * 180) / Math.PI;
  const t = (((225 - ang) % 360) + 360) % 360 / 270;
  const ring = Math.abs(len(px - C.x, py - C.y) - R) - TH / 2;
  if (t <= t1) return ring;
  const a = pt(0, R), b = pt(t1, R);
  return Math.min(len(px - a.x, py - a.y), len(px - b.x, py - b.y)) - TH / 2;
}
function roundRect(px, py, rad) {
  const qx = Math.abs(px - 0.5) - (0.5 - rad), qy = Math.abs(py - 0.5) - (0.5 - rad);
  return len(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}

// Options:
//   rounded  pre-rounded corners          bg / fg   draw background / gauge
//   zoom     shrink the gauge (adaptive-icon safe zone)
//   page, k  draw the icon at k × size in the middle of a solid `page` colour (splash screens)
function render(size, { rounded = false, bg = true, fg = true, zoom = 1, page = null, k = 1 } = {}) {
  const px = Buffer.alloc(size * size * 4);
  const iconPx = size * k;
  const cov = (d) => Math.max(0, Math.min(1, 0.5 - d * iconPx));
  const tip = pt(FILL_T, NEEDLE);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      if (page) { [r, g, b] = page; a = 1; }
      const x0 = ((i + 0.5) / size - 0.5) / k + 0.5, y0 = ((j + 0.5) / size - 0.5) / k + 0.5;
      if (x0 < -0.01 || x0 > 1.01 || y0 < -0.01 || y0 > 1.01) {
        const o = (j * size + i) * 4;
        px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = Math.round(a * 255);
        continue;
      }
      const x = (x0 - 0.5) / zoom + 0.5, y = (y0 - 0.5) / zoom + 0.5;
      const over = (cr, cg, cb, ca) => { // "source over" compositing
        const na = ca + a * (1 - ca);
        if (na === 0) return;
        r = (cr * ca + r * a * (1 - ca)) / na; g = (cg * ca + g * a * (1 - ca)) / na; b = (cb * ca + b * a * (1 - ca)) / na; a = na;
      };
      const mask = rounded ? cov(roundRect(x0, y0, 0.22)) : (x0 >= 0 && x0 <= 1 && y0 >= 0 && y0 <= 1 ? 1 : 0);
      if (bg) {
        const m = Math.max(0, Math.min(1, y0));
        over(TOP[0] + (BOTTOM[0] - TOP[0]) * m, TOP[1] + (BOTTOM[1] - TOP[1]) * m, TOP[2] + (BOTTOM[2] - TOP[2]) * m, mask);
      }
      if (fg) {
        const s = 1 / zoom; // keep edges crisp when the gauge is shrunk
        over(255, 255, 255, 0.28 * cov(arcDist(x, y, 1) / s) * mask);
        over(255, 255, 255, cov(arcDist(x, y, FILL_T) / s) * mask);
        over(255, 255, 255, cov((segDist(x, y, C, tip) - NEEDLE_W / 2) / s) * mask);
        over(255, 255, 255, cov((len(x - C.x, y - C.y) - HUB) / s) * mask);
      }
      const o = (j * size + i) * 4;
      px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = Math.round(a * 255);
    }
  }
  return png(size, px);
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const t = Buffer.from(type), l = Buffer.alloc(4), c = Buffer.alloc(4);
  l.writeUInt32BE(data.length); c.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([l, t, data, c]);
}
function png(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Full-bleed square: app stores, Android adaptive/maskable, iOS (the OS rounds the corners).
for (const s of [1024, 512, 192]) writeFileSync(join(out, `icon-${s}.png`), render(s));
writeFileSync(join(out, 'apple-touch-icon.png'), render(180));
// Pre-rounded: desktop PWA installs and the desktop app.
for (const s of [512, 192]) writeFileSync(join(out, `icon-rounded-${s}.png`), render(s, { rounded: true }));
writeFileSync(join(out, 'icon-rounded-1024.png'), render(1024, { rounded: true }));

// Sources for `npm run mobile:assets` (Capacitor generates every iOS/Android size from these).
const assets = join(out, '..', '..', 'assets');
mkdirSync(assets, { recursive: true });
writeFileSync(join(assets, 'icon-only.png'), render(1024));
writeFileSync(join(assets, 'icon-background.png'), render(1024, { fg: false }));
writeFileSync(join(assets, 'icon-foreground.png'), render(1024, { bg: false, zoom: 0.62 }));
writeFileSync(join(assets, 'splash.png'), render(2732, { rounded: true, page: [244, 242, 238], k: 0.16 }));
writeFileSync(join(assets, 'splash-dark.png'), render(2732, { rounded: true, page: [17, 19, 22], k: 0.16 }));

// SVG version for the favicon and in-app logo.
const f = (n) => (n * 100).toFixed(2);
const s0 = pt(0, R), s1 = pt(1, R), sf = pt(FILL_T, R), tip = pt(FILL_T, NEEDLE);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(${TOP})"/><stop offset="1" stop-color="rgb(${BOTTOM})"/></linearGradient></defs>
<rect width="100" height="100" rx="22" fill="url(#b)"/>
<g fill="none" stroke="#fff" stroke-linecap="round" stroke-width="${f(TH)}">
<path d="M${f(s0.x)} ${f(s0.y)}A${f(R)} ${f(R)} 0 1 1 ${f(s1.x)} ${f(s1.y)}" stroke-opacity=".28"/>
<path d="M${f(s0.x)} ${f(s0.y)}A${f(R)} ${f(R)} 0 ${FILL_T * 270 > 180 ? 1 : 0} 1 ${f(sf.x)} ${f(sf.y)}"/>
<path d="M${f(C.x)} ${f(C.y)}L${f(tip.x)} ${f(tip.y)}" stroke-width="${f(NEEDLE_W)}"/>
</g>
<circle cx="${f(C.x)}" cy="${f(C.y)}" r="${f(HUB)}" fill="#fff"/>
</svg>
`;
writeFileSync(join(out, 'icon.svg'), svg);
console.log('Icons written to', out);
