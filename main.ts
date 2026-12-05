// Cutest Cat Photo Contest — entry program (make.fun).
//
// Node 22, standard library only (node:fs / node:path / node:zlib). No
// third-party imports, no network, no file reads besides this program.
// Draws one 1024x1024 PNG to $MAKEFUN_OUTPUT_DIR/entry.png.
//
// The scene: a tiny orange tabby kitten with huge round amber eyes peeking
// over a soft cream knitted blanket, one small paw raised with pink toe
// beans, a small orange butterfly hovering upper-right just out of reach,
// a tiny red yarn ball bottom-left, warm sunlit windowsill with light rays
// and dust motes, warm cream/amber/honey palette, soft vignette. The cat
// fills ~55% of the canvas, centred. No text in the image.
//
// How it works: everything is drawn into an RGB pixel buffer at 2x
// supersampling (2048x2048) with scanline ellipse/polygon fills, thick
// lines and sampled arcs, then box-downscaled to 1024x1024. Soft things
// (sun glow, light rays, blanket fold shadows, paw shadow) are drawn on
// separate RGBA layers, separable-box-blurred, and composited. The PNG is
// encoded by hand: raw RGB rows, zlib deflate, CRC32 per chunk.
//
// Deterministic: --seed N (default 2) drives the seeded PRNG; the same
// seed always writes byte-identical output.

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32). The seed only moves the dust motes; the layout
// is identical for every seed, so seed 2 is the reference composition.
// ---------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseSeed(): number {
  const i = process.argv.indexOf('--seed');
  if (i >= 0 && i + 1 < process.argv.length) {
    const n = Math.floor(Number(process.argv[i + 1]));
    if (Number.isFinite(n)) return n;
  }
  return 2;
}

const SEED = parseSeed();

// ---------------------------------------------------------------------------
// PNG encoder: raw RGB rows (filter 0), zlib level 9, CRC32 per chunk.
// ---------------------------------------------------------------------------
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}

function encodePNG(w: number, h: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Canvas: RGB buffer at 2x supersampling. All public coordinates are in
// 1024-space; they are scaled by SS inside the primitives.
// ---------------------------------------------------------------------------
const SS = 2;
const W = 1024;
const H = 1024;
const SW = W * SS;
const SH = H * SS;

type RGB = [number, number, number];
type Pt = [number, number];

const ORANGE: RGB = [245, 165, 74];
const ORANGE_D: RGB = [222, 128, 43];
const ORANGE_L: RGB = [252, 196, 120];
const CREAM: RGB = [255, 244, 222];
const PINK: RGB = [247, 178, 160];
const NOSE: RGB = [240, 130, 130];
const BROWN: RGB = [150, 84, 44];
const DARK: RGB = [43, 26, 18];
const AMBER: RGB = [232, 134, 46];
const AMBER_L: RGB = [244, 164, 62];
const AMBER_RIM: RGB = [176, 96, 26];
const WHITE: RGB = [255, 255, 255];
const WHISKER: RGB = [255, 246, 228];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

class Canvas {
  readonly buf: Uint8Array;
  constructor() {
    this.buf = new Uint8Array(SW * SH * 3);
  }
  // Blend colour c with alpha a (0..1) over pixel (x, y) in SS space.
  blend(x: number, y: number, c: RGB, a: number): void {
    if (x < 0 || y < 0 || x >= SW || y >= SH || a <= 0) return;
    const i = (y * SW + x) * 3;
    if (a >= 1) {
      this.buf[i] = c[0];
      this.buf[i + 1] = c[1];
      this.buf[i + 2] = c[2];
      return;
    }
    const inv = 1 - a;
    this.buf[i] = clamp255(this.buf[i]! * inv + c[0] * a);
    this.buf[i + 1] = clamp255(this.buf[i + 1]! * inv + c[1] * a);
    this.buf[i + 2] = clamp255(this.buf[i + 2]! * inv + c[2] * a);
  }
  // Fill a horizontal run on one SS row.
  fillRow(y: number, x0: number, x1: number, c: RGB, a: number): void {
    if (y < 0 || y >= SH) return;
    if (x0 < 0) x0 = 0;
    if (x1 >= SW) x1 = SW - 1;
    if (x1 < x0) return;
    if (a >= 1) {
      for (let x = x0; x <= x1; x++) {
        const i = (y * SW + x) * 3;
        this.buf[i] = c[0];
        this.buf[i + 1] = c[1];
        this.buf[i + 2] = c[2];
      }
      return;
    }
    const inv = 1 - a;
    for (let x = x0; x <= x1; x++) {
      const i = (y * SW + x) * 3;
      this.buf[i] = clamp255(this.buf[i]! * inv + c[0] * a);
      this.buf[i + 1] = clamp255(this.buf[i + 1]! * inv + c[1] * a);
      this.buf[i + 2] = clamp255(this.buf[i + 2]! * inv + c[2] * a);
    }
  }
  // Filled ellipse, centre/radii in 1024-space.
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
    const CX = Math.round(cx * SS);
    const CY = Math.round(cy * SS);
    const RX = Math.max(1, Math.round(rx * SS));
    const RY = Math.max(1, Math.round(ry * SS));
    for (let dy = -RY; dy <= RY; dy++) {
      const t = 1 - (dy * dy) / (RY * RY);
      if (t < 0) continue;
      const dx = Math.floor(RX * Math.sqrt(t));
      this.fillRow(CY + dy, CX - dx, CX + dx, c, a);
    }
  }
  // Filled polygon, points in 1024-space (scanline, even-odd).
  polygon(pts: Pt[], c: RGB, a = 1): void {
    const p = pts.map(([x, y]) => [Math.round(x * SS), Math.round(y * SS)] as Pt);
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const [, y] of p) {
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }
    yMin = Math.max(0, yMin);
    yMax = Math.min(SH - 1, yMax);
    for (let y = yMin; y <= yMax; y++) {
      const xs: number[] = [];
      for (let i = 0; i < p.length; i++) {
        const [x0, y0] = p[i]!;
        const [x1, y1] = p[(i + 1) % p.length]!;
        if (y0 === y1) continue;
        const lo = Math.min(y0, y1);
        const hi = Math.max(y0, y1);
        if (y < lo || y >= hi) continue;
        xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        this.fillRow(y, Math.ceil(xs[k]!), Math.floor(xs[k + 1]!), c, a);
      }
    }
  }
  // Thick straight line as a quad, width in 1024-space.
  line(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) {
      this.ellipse(x0, y0, w / 2, w / 2, c, a);
      return;
    }
    const nx = (-dy / len) * (w / 2);
    const ny = (dx / len) * (w / 2);
    this.polygon(
      [
        [x0 + nx, y0 + ny],
        [x1 + nx, y1 + ny],
        [x1 - nx, y1 - ny],
        [x0 - nx, y0 - ny],
      ],
      c,
      a,
    );
  }
  // Arc stroke: angles in degrees, 0 = 3 o'clock, increasing clockwise
  // (screen coords, y down). Sampled as short thick segments.
  arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number, c: RGB, a = 1): void {
    const span = a1 - a0;
    const steps = Math.max(8, Math.ceil(Math.abs(span) / 4));
    let px = cx + rx * Math.cos((a0 * Math.PI) / 180);
    let py = cy + ry * Math.sin((a0 * Math.PI) / 180);
    for (let s = 1; s <= steps; s++) {
      const ang = a0 + (span * s) / steps;
      const qx = cx + rx * Math.cos((ang * Math.PI) / 180);
      const qy = cy + ry * Math.sin((ang * Math.PI) / 180);
      this.line(px, py, qx, qy, w, c, a);
      px = qx;
      py = qy;
    }
  }
  // Full ellipse outline via sampled arc.
  ellipseOutline(cx: number, cy: number, rx: number, ry: number, w: number, c: RGB, a = 1): void {
    this.arc(cx, cy, rx, ry, 0, 360, w, c, a);
  }
}

// ---------------------------------------------------------------------------
// Layer: RGBA buffer for soft shapes. Drawn, separable-box-blurred, then
// composited over the canvas. Same 1024-space coordinates as Canvas.
// ---------------------------------------------------------------------------
class Layer {
  readonly data: Uint8Array;
  constructor() {
    this.data = new Uint8Array(SW * SH * 4);
  }
  // Source-over a solid colour with alpha a at SS pixel (x, y).
  private put(x: number, y: number, c: RGB, a: number): void {
    if (x < 0 || y < 0 || x >= SW || y >= SH || a <= 0) return;
    const i = (y * SW + x) * 4;
    const sa = a;
    const da = this.data[i + 3]! / 255;
    const oa = sa + da * (1 - sa);
    if (oa <= 0) return;
    this.data[i] = clamp255((c[0] * sa + this.data[i]! * da * (1 - sa)) / oa);
    this.data[i + 1] = clamp255((c[1] * sa + this.data[i + 1]! * da * (1 - sa)) / oa);
    this.data[i + 2] = clamp255((c[2] * sa + this.data[i + 2]! * da * (1 - sa)) / oa);
    this.data[i + 3] = clamp255(oa * 255);
  }
  private fillRow(y: number, x0: number, x1: number, c: RGB, a: number): void {
    if (y < 0 || y >= SH) return;
    if (x0 < 0) x0 = 0;
    if (x1 >= SW) x1 = SW - 1;
    for (let x = x0; x <= x1; x++) this.put(x, y, c, a);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a: number): void {
    const CX = Math.round(cx * SS);
    const CY = Math.round(cy * SS);
    const RX = Math.max(1, Math.round(rx * SS));
    const RY = Math.max(1, Math.round(ry * SS));
    for (let dy = -RY; dy <= RY; dy++) {
      const t = 1 - (dy * dy) / (RY * RY);
      if (t < 0) continue;
      const dx = Math.floor(RX * Math.sqrt(t));
      this.fillRow(CY + dy, CX - dx, CX + dx, c, a);
    }
  }
  polygon(pts: Pt[], c: RGB, a: number): void {
    const p = pts.map(([x, y]) => [Math.round(x * SS), Math.round(y * SS)] as Pt);
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const [, y] of p) {
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }
    yMin = Math.max(0, yMin);
    yMax = Math.min(SH - 1, yMax);
    for (let y = yMin; y <= yMax; y++) {
      const xs: number[] = [];
      for (let i = 0; i < p.length; i++) {
        const [x0, y0] = p[i]!;
        const [x1, y1] = p[(i + 1) % p.length]!;
        if (y0 === y1) continue;
        const lo = Math.min(y0, y1);
        const hi = Math.max(y0, y1);
        if (y < lo || y >= hi) continue;
        xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        this.fillRow(y, Math.ceil(xs[k]!), Math.floor(xs[k + 1]!), c, a);
      }
    }
  }
  // Separable box blur, radius in SS pixels (sliding window, clamped edges).
  blur(radius: number): void {
    if (radius < 1) return;
    const tmp = new Uint8Array(SW * SH * 4);
    const w = 2 * radius + 1;
    // Horizontal pass.
    for (let y = 0; y < SH; y++) {
      const row = y * SW;
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      let s3 = 0;
      for (let k = -radius; k <= radius; k++) {
        const x = Math.min(SW - 1, Math.max(0, k));
        const i = (row + x) * 4;
        s0 += this.data[i]!;
        s1 += this.data[i + 1]!;
        s2 += this.data[i + 2]!;
        s3 += this.data[i + 3]!;
      }
      for (let x = 0; x < SW; x++) {
        const o = (row + x) * 4;
        tmp[o] = Math.round(s0 / w);
        tmp[o + 1] = Math.round(s1 / w);
        tmp[o + 2] = Math.round(s2 / w);
        tmp[o + 3] = Math.round(s3 / w);
        const xa = Math.min(SW - 1, Math.max(0, x - radius));
        const xb = Math.min(SW - 1, Math.max(0, x + radius + 1));
        const ia = (row + xa) * 4;
        const ib = (row + xb) * 4;
        s0 += this.data[ib]! - this.data[ia]!;
        s1 += this.data[ib + 1]! - this.data[ia + 1]!;
        s2 += this.data[ib + 2]! - this.data[ia + 2]!;
        s3 += this.data[ib + 3]! - this.data[ia + 3]!;
      }
    }
    // Vertical pass (tmp -> data).
    for (let x = 0; x < SW; x++) {
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      let s3 = 0;
      for (let k = -radius; k <= radius; k++) {
        const y = Math.min(SH - 1, Math.max(0, k));
        const i = (y * SW + x) * 4;
        s0 += tmp[i]!;
        s1 += tmp[i + 1]!;
        s2 += tmp[i + 2]!;
        s3 += tmp[i + 3]!;
      }
      for (let y = 0; y < SH; y++) {
        const o = (y * SW + x) * 4;
        this.data[o] = Math.round(s0 / w);
        this.data[o + 1] = Math.round(s1 / w);
        this.data[o + 2] = Math.round(s2 / w);
        this.data[o + 3] = Math.round(s3 / w);
        const ya = Math.min(SH - 1, Math.max(0, y - radius));
        const yb = Math.min(SH - 1, Math.max(0, y + radius + 1));
        const ia = (ya * SW + x) * 4;
        const ib = (yb * SW + x) * 4;
        s0 += tmp[ib]! - tmp[ia]!;
        s1 += tmp[ib + 1]! - tmp[ia + 1]!;
        s2 += tmp[ib + 2]! - tmp[ia + 2]!;
        s3 += tmp[ib + 3]! - tmp[ia + 3]!;
      }
    }
  }
  composite(cv: Canvas): void {
    for (let y = 0; y < SH; y++) {
      for (let x = 0; x < SW; x++) {
        const i = (y * SW + x) * 4;
        const a = this.data[i + 3]! / 255;
        if (a > 0) cv.blend(x, y, [this.data[i]!, this.data[i + 1]!, this.data[i + 2]!], a);
      }
    }
  }
}

// Rotate a 1024-space point around a centre by degrees (clockwise on screen).
function rot(px: number, py: number, cx: number, cy: number, deg: number): Pt {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = px - cx;
  const dy = py - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

// ---------------------------------------------------------------------------
// The scene. Coordinates are in 1024-space; the reference composition is:
// head centre (512, 468), ears to y~200, eyes at y~462, blanket from y~716,
// paw at (716, ~694), butterfly at (790, 252), yarn ball at (176, 928).
// ---------------------------------------------------------------------------
function render(): Uint8Array {
  const rand = mulberry32(SEED);
  const cv = new Canvas();

  // --- warm wall: vertical gradient, cream -> honey -------------------------
  const top: RGB = [255, 247, 228];
  const bottom: RGB = [244, 205, 150];
  for (let y = 0; y < SH; y++) {
    const t = y / (SH - 1);
    const c: RGB = [
      Math.round(top[0] + (bottom[0] - top[0]) * t),
      Math.round(top[1] + (bottom[1] - top[1]) * t),
      Math.round(top[2] + (bottom[2] - top[2]) * t),
    ];
    cv.fillRow(y, 0, SW - 1, c, 1);
  }

  // --- sun glow, upper left (soft, blurred) ---------------------------------
  {
    const glow = new Layer();
    glow.ellipse(180, 180, 440, 440, [255, 244, 190], 150 / 255);
    glow.blur(160);
    glow.composite(cv);
  }

  // --- soft light rays from upper left --------------------------------------
  {
    const rays = new Layer();
    const bands: [number, number, number][] = [
      [60, 200, 26],
      [330, 430, 18],
      [560, 640, 12],
    ];
    for (const [x0, x1, a] of bands) {
      rays.polygon(
        [
          [x0, 0],
          [x1, 0],
          [x1 + 260, 1024],
          [x0 + 260, 1024],
        ],
        [255, 252, 235],
        a / 255,
      );
    }
    rays.blur(36);
    rays.composite(cv);
  }

  // --- dust motes drifting in the light --------------------------------------
  for (let i = 0; i < 14; i++) {
    const x = 80 + rand() * 540;
    const y = 120 + rand() * 520;
    const r = 2.0 + rand() * 2.5;
    cv.ellipse(x, y, r, r, [255, 250, 225], 110 / 255);
  }

  // --- butterfly, upper right, just out of reach ----------------------------
  {
    const bx = 790;
    const by = 252;
    const wing: RGB = [255, 158, 61];
    const wing2: RGB = [255, 196, 110];
    for (const sgn of [-1, 1]) {
      cv.ellipse(bx + sgn * 26, by - 12, 30, 20, wing);
      cv.ellipse(bx + sgn * 22, by + 16, 22, 15, wing2);
      cv.ellipse(bx + sgn * 14, by - 8, 12, 8, [255, 226, 160]);
    }
    cv.ellipse(bx, by, 6, 20, [96, 58, 32]);
    cv.line(bx - 3, by - 18, bx - 14, by - 38, 3, [96, 58, 32]);
    cv.line(bx + 3, by - 18, bx + 14, by - 38, 3, [96, 58, 32]);
    cv.ellipse(bx - 14, by - 38, 3, 3, [96, 58, 32]);
    cv.ellipse(bx + 14, by - 38, 3, 3, [96, 58, 32]);
  }

  // --- kitten head -----------------------------------------------------------
  const cx = 512;
  const cy = 468;
  // Ears (pointed triangles, pink inner).
  cv.polygon(
    [
      [cx - 168, cy - 108],
      [cx - 196, cy - 268],
      [cx - 52, cy - 168],
    ],
    ORANGE,
  );
  cv.polygon(
    [
      [cx + 168, cy - 108],
      [cx + 196, cy - 268],
      [cx + 52, cy - 168],
    ],
    ORANGE,
  );
  cv.polygon(
    [
      [cx - 146, cy - 128],
      [cx - 162, cy - 228],
      [cx - 78, cy - 160],
    ],
    PINK,
  );
  cv.polygon(
    [
      [cx + 146, cy - 128],
      [cx + 162, cy - 228],
      [cx + 78, cy - 160],
    ],
    PINK,
  );
  // Head: wide cheeks, slightly flattened top, plus cheek tufts.
  cv.ellipse(cx, cy, 218, 196, ORANGE);
  cv.ellipse(cx - 150, cy + 40, 62, 78, ORANGE);
  cv.ellipse(cx + 150, cy + 40, 62, 78, ORANGE);
  // Forehead tabby stripes (small cap arcs sitting on the forehead).
  for (const [dx, ln] of [
    [-78, 40],
    [0, 50],
    [78, 40],
  ] as [number, number][]) {
    cv.arc(cx + dx, cy - 178 + ln, 24, ln, 200, 340, 7, ORANGE_D);
  }
  // Cheek stripes.
  for (const sgn of [-1, 1]) {
    cv.line(cx + sgn * 178, cy + 6, cx + sgn * 214, cy + 22, 7, ORANGE_D);
    cv.line(cx + sgn * 182, cy + 44, cx + sgn * 216, cy + 58, 7, ORANGE_D);
  }
  // Muzzle: pale cream patch.
  cv.ellipse(cx, cy + 92, 118, 74, CREAM);
  cv.ellipse(cx - 62, cy + 96, 46, 40, CREAM);
  cv.ellipse(cx + 62, cy + 96, 46, 40, CREAM);

  // --- huge round amber eyes (the cuteness hinge) ---------------------------
  for (const sgn of [-1, 1]) {
    const ex = cx + sgn * 96;
    const ey = cy - 6;
    cv.ellipse(ex, ey, 56, 58, WHITE); // eye white rim
    cv.ellipse(ex, ey, 50, 52, AMBER); // amber iris
    cv.ellipseOutline(ex, ey, 50, 52, 4, AMBER_RIM); // iris rim
    cv.ellipse(ex, ey - 6, 34, 36, AMBER_L); // iris glow
    cv.ellipse(ex, ey + 2, 21, 30, DARK); // pupil
    cv.ellipse(ex - 16, ey - 20, 15, 15, WHITE); // big highlight
    cv.ellipse(ex + 14, ey + 18, 6, 6, WHITE); // sparkle
    // Upper lash line.
    cv.arc(ex, ey - 6, 52, 52, 200, 340, 6, [120, 66, 30]);
  }

  // Nose: tiny pink rounded triangle.
  cv.polygon(
    [
      [cx - 24, cy + 62],
      [cx + 24, cy + 62],
      [cx, cy + 92],
    ],
    NOSE,
  );
  cv.ellipse(cx, cy + 64, 24, 10, NOSE);
  // Mouth: small "w".
  cv.arc(cx - 17, cy + 105, 17, 17, 20, 160, 5, BROWN);
  cv.arc(cx + 17, cy + 105, 17, 17, 20, 160, 5, BROWN);
  // Whiskers.
  for (const sgn of [-1, 1]) {
    const rows: [number, number][] = [
      [66, 6],
      [88, 26],
      [108, 48],
    ];
    for (const [dy, drop] of rows) {
      cv.line(cx + sgn * 96, cy + dy, cx + sgn * 208, cy + dy + drop, 4, WHISKER, 210 / 255);
    }
  }

  // --- chest fur peeking over the blanket ------------------------------------
  cv.ellipse(512, 700, 150, 90, ORANGE);
  cv.ellipse(512, 690, 120, 62, ORANGE_L);
  for (const dx of [-64, 0, 64]) {
    cv.arc(512 + dx, 686, 18, 18, 200, 340, 6, ORANGE_D);
  }

  // --- cream knitted blanket, draped over the sill ---------------------------
  {
    const wave = (x: number): number => 716 + 14 * Math.sin(x / 150);
    const topPts: Pt[] = [];
    for (let x = 0; x <= 1024; x += 32) topPts.push([x, wave(x)]);
    cv.polygon([...topPts, [1024, 1024], [0, 1024]], [255, 253, 246]);
    // Fold shadows: soft arcs following the drape (blurred layer).
    const folds = new Layer();
    for (const [fx, fw] of [
      [180, 260],
      [512, 320],
      [830, 260],
    ] as [number, number][]) {
      folds.ellipse(fx, 835, fw / 2, 58, [224, 192, 148], 62 / 255);
    }
    folds.blur(60);
    folds.composite(cv);
    // Knit texture: rows of tiny smile stitches, sparse and low contrast.
    for (let row = 0; row < 5; row++) {
      const y = 792 + row * 46;
      const off = (row % 2) * 23;
      for (let x = 30 + off; x < 1000; x += 46) {
        cv.arc(x, y, 8, 8, 20, 160, 3, [238, 214, 178], 80 / 255);
      }
    }
    // Blanket top edge highlight.
    let px = 0;
    let py = wave(0);
    for (let x = 16; x <= 1024; x += 16) {
      const qy = wave(x);
      cv.line(px, py, x, qy, 6, WHITE);
      px = x;
      py = qy;
    }
  }

  // --- one small paw raised over the blanket edge (tilted -14 deg) -----------
  {
    const px = 716;
    const py = 694;
    const at = (lx: number, ly: number): Pt => rot(px + lx, py + ly, px, py, -14);
    const [mx, my] = at(0, 0);
    cv.ellipse(mx, my, 66, 52, ORANGE);
    const [ix, iy] = at(0, -6);
    cv.ellipse(ix, iy, 54, 40, ORANGE_L);
    for (const dx of [-30, 0, 30]) {
      const [tx, ty] = at(dx, -44);
      cv.ellipse(tx, ty, 20, 16, ORANGE);
    }
    for (const dx of [-26, 0, 26]) {
      const [bx2, by2] = at(dx, -34);
      cv.ellipse(bx2, by2, 9, 12, PINK);
    }
    const [dx0, dy0] = at(0, 6);
    cv.ellipse(dx0, dy0, 22, 14, PINK);
    // Soft shadow under the raised paw on the blanket.
    const sh = new Layer();
    sh.ellipse(720, 771, 80, 29, [150, 100, 50], 70 / 255);
    sh.blur(24);
    sh.composite(cv);
  }

  // --- tiny yarn ball on the sill, bottom left -------------------------------
  {
    const yx = 176;
    const yy = 928;
    cv.ellipse(yx, yy, 52, 52, [214, 92, 74]);
    // Wrap lines, clipped to the ball's circle: sample the arc and draw
    // only the segments whose endpoints stay inside the circle.
    for (let k = -2; k <= 2; k++) {
      const ccx = yx;
      const ccy = yy + k * 20;
      let px = ccx + 52 * Math.cos((300 * Math.PI) / 180);
      let py = ccy + 52 * Math.sin((300 * Math.PI) / 180);
      for (let a = 304; a <= 420; a += 4) {
        const qx = ccx + 52 * Math.cos((a * Math.PI) / 180);
        const qy = ccy + 52 * Math.sin((a * Math.PI) / 180);
        const inP = Math.hypot(px - yx, py - yy) <= 52;
        const inQ = Math.hypot(qx - yx, qy - yy) <= 52;
        if (inP && inQ) cv.line(px, py, qx, qy, 5, [176, 66, 52]);
        px = qx;
        py = qy;
      }
    }
    // Loose string trailing up-right.
    cv.line(yx + 40, yy - 20, yx + 96, yy - 52, 5, [214, 92, 74]);
    cv.ellipse(yx + 96, yy - 52, 6, 6, [214, 92, 74]);
  }

  // --- downscale 2x (box average) to 1024x1024 ------------------------------
  const out = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const oi = (y * W + x) * 3;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const si = ((y * SS + dy) * SW + (x * SS + dx)) * 3;
          r += cv.buf[si]!;
          g += cv.buf[si + 1]!;
          b += cv.buf[si + 2]!;
        }
      }
      out[oi] = Math.round(r / (SS * SS));
      out[oi + 1] = Math.round(g / (SS * SS));
      out[oi + 2] = Math.round(b / (SS * SS));
    }
  }

  // --- gentle warm vignette to hold the centre -------------------------------
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x - W / 2) / (W / 2);
      const dy = (y - H / 2) / (H / 2);
      const rr = Math.sqrt(dx * dx + dy * dy);
      if (rr <= 0.62) continue;
      const f = (rr - 0.62) / 0.38;
      const a = 0.1 * f * f;
      const i = (y * W + x) * 3;
      out[i] = clamp255(out[i]! * (1 - a) + 122 * a);
      out[i + 1] = clamp255(out[i + 1]! * (1 - a) + 72 * a);
      out[i + 2] = clamp255(out[i + 2]! * (1 - a) + 22 * a);
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Entry point: write exactly one image to MAKEFUN_OUTPUT_DIR/entry.png.
// ---------------------------------------------------------------------------
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
const rgb = render();
const png = encodePNG(W, H, rgb);
const outPath = join(outDir, 'entry.png');
writeFileSync(outPath, png);
chmodSync(outPath, 0o644);
if (png.length > 1048576) {
  console.error(`main.ts: entry.png is ${png.length} bytes (gate cap 1048576)`);
  process.exitCode = 1;
} else {
  console.error(`main.ts: wrote entry.png, ${png.length} bytes, 1024x1024, seed ${SEED}`);
}
