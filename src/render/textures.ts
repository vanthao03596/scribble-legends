// Every texture in the game is drawn by code at start-up: pencil strokes, paper grain, doodle sprites.
import * as THREE from 'three';
import { Rng, TAU, smooth, lerp, clamp01 } from '../core/math';

/** Remap values so that "tone > threshold" covers exactly `tone` of the surface. */
function equalize(src: Float32Array): Uint8Array {
  const bins = 4096, hist = new Uint32Array(bins);
  let mn = Infinity, mx = -Infinity;
  for (const v of src) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const k = (bins - 1) / (mx - mn || 1);
  for (const v of src) hist[((v - mn) * k) | 0]++;
  const cdf = new Float32Array(bins);
  let c = 0;
  for (let i = 0; i < bins; i++) { c += hist[i]; cdf[i] = c / src.length; }
  const out = new Uint8Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = Math.min(255, cdf[((src[i] - mn) * k) | 0] * 255);
  return out;
}

function tileNoise(size: number, cells: number, rng: Rng): Float32Array {
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rng.next();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells, y0 = Math.floor(fy), v = smooth(fy - y0);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, x0 = Math.floor(fx), u = smooth(fx - x0);
      const a = g[(y0 % cells) * cells + (x0 % cells)], b = g[(y0 % cells) * cells + ((x0 + 1) % cells)];
      const c = g[((y0 + 1) % cells) * cells + (x0 % cells)], d = g[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
      out[y * size + x] = lerp(lerp(a, b, u), lerp(c, d, u), v);
    }
  }
  return out;
}

/** Lay down pencil strokes one after another; each pixel stores the moment it was first covered. */
function strokeMap(size: number, rng: Rng, angle: number, spread: number, n: number, minL: number, maxL: number, width: number, grain: Float32Array) {
  const h = new Float32Array(size * size).fill(1.4);
  for (let i = 0; i < n; i++) {
    const order = i / n;
    let x = rng.next() * size, y = rng.next() * size;
    let a = angle + (rng.next() - 0.5) * spread;
    const bend = (rng.next() - 0.5) * 0.004;
    const len = rng.range(minL, maxL), w = width * rng.range(0.7, 1.3);
    const steps = Math.ceil(len);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const press = Math.min(1, t * 9, (1 - t) * 5) * 0.75 + 0.25;
      x += Math.cos(a); y += Math.sin(a); a += bend;
      const r = Math.ceil(w + 1);
      const cx = Math.round(x), cy = Math.round(y);
      for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) {
        const dx = cx + k - x, dy = cy + j - y;
        const d = Math.hypot(dx, dy);
        const cov = clamp01((w * press - d) / (w * 0.9) + 0.25);
        if (cov <= 0) continue;
        const idx = (((cy + j) % size + size) % size) * size + (((cx + k) % size + size) % size);
        const v = order + (1 - cov) * 0.34 + (grain[idx] - 0.5) * 0.34;
        if (v < h[idx]) h[idx] = v;
      }
    }
  }
  return h;
}

function dataTex(data: Uint8Array, size: number, aniso = 8) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

/** R: base fill strokes, G: shading strokes, B: cross-hatch strokes, A: paper tooth. */
export function makeHatchTexture(): THREE.DataTexture {
  const S = 512, rng = new Rng(77);
  const fine = tileNoise(S, 256, rng), mid = tileNoise(S, 96, rng), low = tileNoise(S, 14, rng);
  const tooth = new Float32Array(S * S);
  for (let i = 0; i < tooth.length; i++) tooth[i] = fine[i] * 0.55 + mid[i] * 0.35 + rng.next() * 0.25;
  const r = equalize(strokeMap(S, rng, -0.72, 0.32, 1500, 60, 240, 2.6, tooth));
  const gRaw = strokeMap(S, rng, -0.86, 0.26, 900, 70, 260, 1.9, tooth);
  const bRaw = strokeMap(S, rng, 0.62, 0.24, 760, 70, 230, 1.7, tooth);
  for (let i = 0; i < gRaw.length; i++) { gRaw[i] += (low[i] - 0.5) * 0.12; bRaw[i] += (low[i] - 0.5) * 0.1; }
  const g = equalize(gRaw), b = equalize(bRaw), a = equalize(tooth);
  const d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { d[i * 4] = r[i]; d[i * 4 + 1] = g[i]; d[i * 4 + 2] = b[i]; d[i * 4 + 3] = a[i]; }
  return dataTex(d, S);
}

/** RG: smooth wobble vectors, B: medium noise, A: paper fibre. */
export function makeNoiseTexture(): THREE.DataTexture {
  const S = 256, rng = new Rng(4242);
  const n1 = tileNoise(S, 16, rng), n2 = tileNoise(S, 16, rng), n3 = tileNoise(S, 32, rng), n4 = tileNoise(S, 128, rng), n5 = tileNoise(S, 40, rng);
  const d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    d[i * 4] = n1[i] * 255; d[i * 4 + 1] = n2[i] * 255; d[i * 4 + 2] = n3[i] * 255;
    d[i * 4 + 3] = clamp01(n4[i] * 0.45 + rng.next() * 0.35 + n5[i] * 0.2) * 255;
  }
  return dataTex(d, S, 1);
}

// ---------------------------------------------------------------- doodle sprite atlas

export const SPR = {
  puff: 0, scrib: 1, flame: 2, burst: 3, spark: 4, heart: 5, ring: 6, orb: 7, star: 8, bolt: 9,
  plus: 10, splat: 11, leaf: 12, cloud: 13, sun: 14, moon: 15, flake: 16, crack: 17, swirl: 18, drop: 19, blade: 20,
} as const;
export type SpriteName = keyof typeof SPR;
export const ATLAS_N = 8; // cells per row
export const SPR_VARIANTS = 3;

type Ctx = CanvasRenderingContext2D;

/** Wobbly polyline in unit coordinates. */
function scrawl(c: Ctx, pts: [number, number][], rng: Rng, w: number, jitter = 0.012, closed = false) {
  const draw = (j: number) => {
    c.lineWidth = w * rng.range(0.8, 1.15); c.beginPath();
    const P = pts.map(([x, y]) => [x + (rng.next() - 0.5) * j, y + (rng.next() - 0.5) * j]);
    if (closed) P.push(P[0], P[1]);
    c.moveTo((P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2);
    if (!closed) c.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length - 1; i++) c.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    if (!closed) c.lineTo(P[P.length - 1][0], P[P.length - 1][1]);
    c.stroke();
  };
  draw(jitter); draw(jitter * 2.2);
}
const circlePts = (cx: number, cy: number, r: number, n: number, f: (a: number) => number = () => 1): [number, number][] =>
  Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU, k = r * f(a); return [cx + Math.cos(a) * k, cy + Math.sin(a) * k]; });

function fillPts(c: Ctx, pts: [number, number][]) { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); c.fill(); }

type Painter = (ink: Ctx, fill: Ctx, r: Rng) => void;
const painters: Record<SpriteName, Painter> = {
  puff: (i, f, r) => {
    const ph = r.next() * TAU;
    const pts = circlePts(0.5, 0.5, 0.36, 40, a => 0.86 + 0.16 * Math.abs(Math.sin(a * 3.5 + ph)));
    fillPts(f, pts); scrawl(i, pts, r, 0.022, 0.012, true);
    for (let k = 0; k < 3; k++) { const a = r.next() * TAU, x = 0.5 + Math.cos(a) * 0.14, y = 0.5 + Math.sin(a) * 0.14; scrawl(i, circlePts(x, y, 0.1, 12).slice(0, 8), r, 0.013); }
  },
  scrib: (i, f, r) => {
    fillPts(f, circlePts(0.5, 0.5, 0.33, 24, a => 0.9 + 0.12 * Math.sin(a * 5)));
    const pts: [number, number][] = [];
    for (let k = 0; k < 130; k++) { const a = k * 0.62 + r.next() * 0.3, q = 0.1 + 0.3 * Math.abs(Math.sin(k * 0.37)) * r.range(0.8, 1.15); pts.push([0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q]); }
    scrawl(i, pts, r, 0.014, 0.02);
  },
  flame: (i, f, r) => {
    const L: [number, number][] = [[0.5, 0.95], [0.3, 0.9], [0.2, 0.7], [0.26, 0.5], [0.36, 0.42], [0.34, 0.26], [0.47, 0.05], [0.52, 0.24], [0.62, 0.34], [0.66, 0.22], [0.78, 0.5], [0.8, 0.72], [0.7, 0.9]];
    const j = L.map(([x, y]) => [x + (r.next() - 0.5) * 0.06, y + (r.next() - 0.5) * 0.05] as [number, number]);
    fillPts(f, j); scrawl(i, j, r, 0.026, 0.01, true);
    scrawl(i, [[0.42, 0.88], [0.36, 0.72], [0.48, 0.5], [0.5, 0.62], [0.6, 0.66], [0.6, 0.84]], r, 0.018);
  },
  burst: (i, f, r) => {
    const n = 11, pts: [number, number][] = [];
    for (let k = 0; k < n * 2; k++) { const a = (k / (n * 2)) * TAU + 0.1, q = (k & 1 ? 0.24 : r.range(0.38, 0.48)); pts.push([0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q]); }
    fillPts(f, pts); i.lineWidth = 0.022;
    for (let p = 0; p < 2; p++) { i.beginPath(); pts.forEach((q, k) => { const x = q[0] + (r.next() - 0.5) * 0.015, y = q[1] + (r.next() - 0.5) * 0.015; k ? i.lineTo(x, y) : i.moveTo(x, y); }); i.closePath(); i.stroke(); }
    for (let k = 0; k < 7; k++) { const a = r.next() * TAU; scrawl(i, [[0.5 + Math.cos(a) * 0.05, 0.5 + Math.sin(a) * 0.05], [0.5 + Math.cos(a) * 0.12, 0.5 + Math.sin(a) * 0.12], [0.5 + Math.cos(a) * 0.19, 0.5 + Math.sin(a) * 0.19]], r, 0.014); }
  },
  spark: (i, _f, r) => {
    for (let k = 0; k < 13; k++) { const a = (k / 13) * TAU + r.next() * 0.3, q0 = r.range(0.12, 0.24), q1 = r.range(0.32, 0.48); scrawl(i, [[0.5 + Math.cos(a) * q0, 0.5 + Math.sin(a) * q0], [0.5 + Math.cos(a) * (q0 + q1) / 2, 0.5 + Math.sin(a) * (q0 + q1) / 2], [0.5 + Math.cos(a) * q1, 0.5 + Math.sin(a) * q1]], r, 0.026, 0.008); }
  },
  heart: (i, f, r) => {
    const pts: [number, number][] = [];
    for (let k = 0; k < 40; k++) { const t = (k / 40) * TAU; pts.push([0.5 + 0.024 * 16 * Math.pow(Math.sin(t), 3), 0.46 - 0.024 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]); }
    fillPts(f, pts); scrawl(i, pts, r, 0.03, 0.008, true);
    scrawl(i, [[0.3, 0.42], [0.31, 0.33], [0.39, 0.29]], r, 0.02);
  },
  ring: (i, _f, r) => { for (let k = 0; k < 3; k++) scrawl(i, circlePts(0.5, 0.5, 0.4 + r.range(-0.015, 0.015), 40), r, 0.016, 0.014, true); },
  orb: (i, f, r) => {
    const pts = circlePts(0.5, 0.5, 0.34, 28); fillPts(f, pts); scrawl(i, pts, r, 0.026, 0.01, true);
    const s: [number, number][] = []; for (let k = 0; k < 26; k++) { const a = k * 0.55 + r.next() * 0.2, q = 0.25 * (1 - k / 28); s.push([0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q]); } scrawl(i, s, r, 0.018);
  },
  star: (i, f, r) => {
    const pts: [number, number][] = []; for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU - Math.PI / 2, q = k & 1 ? 0.18 : 0.42; pts.push([0.5 + Math.cos(a) * q, 0.52 + Math.sin(a) * q]); }
    fillPts(f, pts); i.lineWidth = 0.034; i.beginPath(); pts.forEach((q, k) => { const x = q[0] + (r.next() - 0.5) * 0.02, y = q[1] + (r.next() - 0.5) * 0.02; k ? i.lineTo(x, y) : i.moveTo(x, y); }); i.closePath(); i.stroke();
  },
  bolt: (i, f, r) => {
    const p: [number, number][] = [[0.5, 0.02]]; for (let k = 1; k < 8; k++) p.push([0.5 + (k & 1 ? 0.13 : -0.13) * r.range(0.5, 1.3), 0.02 + k * 0.12]); p.push([0.5, 0.98]);
    f.lineWidth = 0.09; f.beginPath(); p.forEach((q, k) => (k ? f.lineTo(q[0], q[1]) : f.moveTo(q[0], q[1]))); f.stroke();
    i.lineWidth = 0.03; i.beginPath(); p.forEach((q, k) => (k ? i.lineTo(q[0], q[1]) : i.moveTo(q[0], q[1]))); i.stroke();
  },
  plus: (i, f, r) => {
    const q: [number, number][] = [[0.38, 0.14], [0.62, 0.14], [0.62, 0.38], [0.86, 0.38], [0.86, 0.62], [0.62, 0.62], [0.62, 0.86], [0.38, 0.86], [0.38, 0.62], [0.14, 0.62], [0.14, 0.38], [0.38, 0.38]];
    fillPts(f, q); i.lineWidth = 0.035; i.beginPath(); q.forEach((p, k) => { const x = p[0] + (r.next() - 0.5) * 0.02, y = p[1] + (r.next() - 0.5) * 0.02; k ? i.lineTo(x, y) : i.moveTo(x, y); }); i.closePath(); i.stroke();
  },
  splat: (i, f, r) => {
    const ph = r.next() * 9; const pts = circlePts(0.5, 0.5, 0.27, 60, a => 1 + 0.35 * Math.pow(Math.abs(Math.sin(a * 3 + ph)), 6) + 0.22 * Math.pow(Math.abs(Math.sin(a * 4.5 + ph * 2)), 8));
    fillPts(f, pts); fillPts(i, pts);
    for (let k = 0; k < 8; k++) { const a = r.next() * TAU, q = r.range(0.34, 0.46); const d = circlePts(0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q, r.range(0.012, 0.035), 10); fillPts(f, d); fillPts(i, d); }
  },
  leaf: (i, f, r) => { const p: [number, number][] = [[0.1, 0.5], [0.3, 0.3], [0.6, 0.28], [0.9, 0.5], [0.6, 0.72], [0.3, 0.7]]; fillPts(f, p); scrawl(i, p, r, 0.04, 0.01, true); scrawl(i, [[0.1, 0.5], [0.5, 0.52], [0.85, 0.5]], r, 0.03); },
  cloud: (i, f, r) => {
    const pts: [number, number][] = []; const n = 48;
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU; const b = 0.88 + 0.14 * Math.abs(Math.sin(a * 4 + 0.7)); const y = Math.sin(a); pts.push([0.5 + Math.cos(a) * 0.45 * b, 0.56 + (y > 0 ? y * 0.14 : y * 0.3 * b)]); }
    fillPts(f, pts); scrawl(i, pts, r, 0.012, 0.01, true);
    scrawl(i, circlePts(0.38, 0.5, 0.1, 14).slice(5, 13), r, 0.008); scrawl(i, circlePts(0.62, 0.48, 0.13, 14).slice(5, 13), r, 0.008);
    for (let k = 0; k < 9; k++) { const x = 0.26 + k * 0.055; scrawl(i, [[x, 0.67], [x + 0.03, 0.64], [x + 0.05, 0.6]], r, 0.006); }
  },
  sun: (i, f, r) => {
    const pts = circlePts(0.5, 0.5, 0.2, 26); fillPts(f, pts); scrawl(i, pts, r, 0.016, 0.01, true);
    for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU + r.range(-0.05, 0.05), q1 = k & 1 ? 0.36 : 0.45; scrawl(i, [[0.5 + Math.cos(a) * 0.26, 0.5 + Math.sin(a) * 0.26], [0.5 + Math.cos(a + 0.04) * 0.32, 0.5 + Math.sin(a + 0.04) * 0.32], [0.5 + Math.cos(a) * q1, 0.5 + Math.sin(a) * q1]], r, 0.016); }
  },
  moon: (i, f, r) => {
    const pts: [number, number][] = []; for (let k = 0; k <= 20; k++) { const a = -1.9 + (k / 20) * 3.8 + Math.PI; pts.push([0.55 + Math.cos(a) * 0.36, 0.5 + Math.sin(a) * 0.36]); }
    for (let k = 20; k >= 0; k--) { const a = -1.5 + (k / 20) * 3.0 + Math.PI; pts.push([0.72 + Math.cos(a) * 0.33, 0.5 + Math.sin(a) * 0.32]); }
    fillPts(f, pts); scrawl(i, pts, r, 0.02, 0.006, true);
  },
  flake: (i, _f, r) => { for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI + 0.2; scrawl(i, [[0.5 - Math.cos(a) * 0.36, 0.5 - Math.sin(a) * 0.36], [0.5, 0.5], [0.5 + Math.cos(a) * 0.36, 0.5 + Math.sin(a) * 0.36]], r, 0.09); } },
  crack: (i, _f, r) => { for (let k = 0; k < 9; k++) { let a = (k / 9) * TAU + r.next() * 0.4, x = 0.5, y = 0.5; const p: [number, number][] = [[x, y]]; for (let s = 0; s < 4; s++) { a += r.range(-0.6, 0.6); const l = r.range(0.06, 0.13); x += Math.cos(a) * l; y += Math.sin(a) * l; p.push([x, y]); } i.lineWidth = 0.022; i.beginPath(); p.forEach((q, n) => (n ? i.lineTo(q[0], q[1]) : i.moveTo(q[0], q[1]))); i.stroke(); } },
  swirl: (i, _f, r) => { const s: [number, number][] = []; for (let k = 0; k < 34; k++) { const a = k * 0.5, q = 0.05 + 0.4 * (k / 34); s.push([0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q]); } scrawl(i, s, r, 0.024); },
  drop: (i, f, r) => { const p: [number, number][] = [[0.5, 0.06], [0.62, 0.35], [0.76, 0.62], [0.7, 0.84], [0.5, 0.93], [0.3, 0.84], [0.24, 0.62], [0.38, 0.35]]; fillPts(f, p); scrawl(i, p, r, 0.035, 0.01, true); },
  blade: (i, f, r) => { // four-point spinning blade
    const p: [number, number][] = []; for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU, q = k & 1 ? 0.13 : 0.46; p.push([0.5 + Math.cos(a + (k & 1 ? 0.25 : 0)) * q, 0.5 + Math.sin(a + (k & 1 ? 0.25 : 0)) * q]); }
    fillPts(f, p); i.lineWidth = 0.034; i.beginPath(); p.forEach((q, k) => (k ? i.lineTo(q[0] + (r.next() - 0.5) * 0.01, q[1]) : i.moveTo(q[0], q[1]))); i.closePath(); i.stroke();
    fillPts(i, circlePts(0.5, 0.5, 0.05, 10));
  },
};

/** R: ink lines, G: fill mask, B: dissolve order. */
export function makeSpriteAtlas(): THREE.CanvasTexture {
  const cell = 192, S = cell * ATLAS_N;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true })!; x.lineCap = 'round'; x.lineJoin = 'round'; return [c, x] as const; };
  const [ci, ink] = mk(), [, fill] = mk();
  ink.fillStyle = ink.strokeStyle = fill.fillStyle = fill.strokeStyle = '#fff';
  const names = Object.keys(SPR) as SpriteName[];
  for (const n of names) for (let v = 0; v < SPR_VARIANTS; v++) {
    const idx = SPR[n] * SPR_VARIANTS + v, x = (idx % ATLAS_N) * cell, y = Math.floor(idx / ATLAS_N) * cell;
    for (const c of [ink, fill]) { c.save(); c.beginPath(); c.rect(x, y, cell, cell); c.clip(); c.translate(x, y); c.scale(cell, cell); }
    painters[n](ink, fill, new Rng(idx * 97 + 5));
    ink.restore(); fill.restore();
  }
  const a = ink.getImageData(0, 0, S, S), b = fill.getImageData(0, 0, S, S);
  const rng = new Rng(9), noise = tileNoise(S, 128, rng);
  for (let i = 0; i < S * S; i++) {
    a.data[i * 4] = a.data[i * 4 + 3]; a.data[i * 4 + 1] = b.data[i * 4 + 3];
    a.data[i * 4 + 2] = clamp01(noise[i] * 0.8 + rng.next() * 0.2) * 255; a.data[i * 4 + 3] = 255;
  }
  ink.putImageData(a, 0, 0);
  const t = new THREE.CanvasTexture(ci);
  t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.flipY = false; t.premultiplyAlpha = false;
  return t;
}
