// What each stick figure wears and carries. Bodies are plain graphite strokes; character comes from
// hair or headgear, weapon, one piece of cloth and one accent colour.
import type { Ink } from '../render/draw';
import { hex, mixRGB, TAU, clamp01, type RGB, qAxis, qMul, type Quat, lerp } from '../core/math';
import { BODY, J, Rig, type Body, type ChainDef } from './rig';
import { CARRY } from './clips';

export interface Look { body: RGB; accent: RGB; cloth: RGB; metal: RGB; eye: RGB; red: boolean }
export interface DrawOpt { id: number; t: number; flash: number; hole: number; look: Look; scale?: number; mode?: string; spin?: number; ext?: [number, number, number] | null; glow?: number; charge?: number; open?: number; lod?: number }
export interface FigureDef { body: Body; carry: keyof typeof CARRY; clips: string; chains: ChainDef[]; look: Look; draw: (c: Pen, r: Rig, o: DrawOpt) => void }

export const GRAPHITE: RGB = hex(0x3b3944); const WHITE: RGB = [0.97, 0.96, 0.93]; const STEEL = hex(0xd5dae0); const RED_INK = hex(0xa8202a);
const look = (accent: number, cloth: number, metal = 0xd5dae0): Look => ({ body: GRAPHITE, accent: hex(accent), cloth: hex(cloth), metal: hex(metal), eye: WHITE, red: false });
/** Rivals are the same drawings redone in red ink. */
export const redInk = (l: Look): Look => ({ body: RED_INK, accent: mixRGB(l.accent, hex(0xe0303a), 0.62), cloth: mixRGB(l.cloth, hex(0xc01828), 0.7), metal: mixRGB(l.metal, hex(0xf0a0a0), 0.45), eye: hex(0xfff0c8), red: true });

/** Thin wrapper that draws relative to joints, with hit flash and stealth applied. */
export class Pen {
  o!: Float32Array; id = 0; flash = 0; hole = 0; s = 1; seed = 0;
  constructor(readonly ink: Ink) {}
  use(o: Float32Array, d: DrawOpt, s: number) { this.o = o; this.id = d.id; this.flash = d.flash; this.hole = d.hole; this.s = s; this.seed = (d.id % 89) * 0.37; return this; }
  col(c: RGB): RGB { return this.flash > 0 ? mixRGB(c, [1, 0.93, 0.86], this.flash) : c; }
  p(j: number): [number, number, number] { const o = this.o, k = j * 3; return [o[k], o[k + 1], o[k + 2]]; }
  dir(a: number, b: number): [number, number, number] { const p = this.p(a), q = this.p(b); const x = q[0] - p[0], y = q[1] - p[1], z = q[2] - p[2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }
  /** right / up / forward axes of the head or chest */
  frame(kind: 'head' | 'chest' | 'pelvis') { const c = kind === 'head' ? J.HED : kind === 'chest' ? J.CHE : J.PEL; const f = this.dir(c, kind === 'head' ? J.HFW : kind === 'chest' ? J.CFW : J.PFW); let u = kind === 'head' ? this.dir(c, J.HUP) : this.dir(J.PEL, J.CHE); const d = f[0] * u[0] + f[1] * u[1] + f[2] * u[2]; u = [u[0] - f[0] * d, u[1] - f[1] * d, u[2] - f[2] * d]; const l = Math.hypot(...u) || 1; u = [u[0] / l, u[1] / l, u[2] / l]; const r: [number, number, number] = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]]; return new Frame(this, this.p(c), r, u, f); }
  line(a: number[], b: number[], ra: number, rb: number, c: RGB, sd = 0, em = 0) { this.ink.curve(a[0], a[1], a[2], b[0], b[1], b[2], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, ra * this.s, rb * this.s, this.col(c), this.id, this.seed + sd, em, 1, 0, this.hole); }
  bow(a: number[], c: number[], b: number[], ra: number, rb: number, col: RGB, sd = 0, em = 0, pat = 0) { this.ink.curve(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], ra * this.s, rb * this.s, this.col(col), this.id, this.seed + sd, em, 1, pat, this.hole); }
  ball(p: number[], r: number, c: RGB, em = 0, pat = 0, sub = 0) { const d = r * 2 * this.s; this.ink.shape('sphere', p[0], p[1], p[2], d, d, d, [0, 0, 0, 1], this.col(c), this.id + sub, em, 1, pat, this.hole); }
  /** Smooth stroke through a cloth chain. */
  strand(pts: Float32Array, n: number, r0: number, r1: number, c: RGB, tip?: RGB, sd = 0) {
    for (let i = 0; i + 2 < n || i === 0; i += 2) { const e = Math.min(n - 1, i + 2), m = Math.min(n - 1, i + 1), t0 = i / (n - 1), t1 = e / (n - 1); const g = (k: number, q: number) => pts[k * 3 + q]; const cx = [0, 1, 2].map(q => 2 * g(m, q) - (g(i, q) + g(e, q)) / 2); const col = tip && t1 > 0.85 ? tip : c; this.ink.curve(g(i, 0), g(i, 1), g(i, 2), g(e, 0), g(e, 1), g(e, 2), cx[0], cx[1], cx[2], lerp(r0, r1, t0) * this.s, lerp(r0, r1, t1) * this.s, this.col(col), this.id + 3 + sd, this.seed + sd + i, 0, 0.9, 0, this.hole); if (e >= n - 1) break; }
  }
  /** Flat cloth band following a chain; `side` is its width direction. */
  band(pts: Float32Array, n: number, w0: number, w1: number, side: number[], c: RGB, sub = 5) {
    if (this.hole > 0.3) return; const ink = this.ink, col = this.col(c); ink.ribStart();
    for (let i = 0; i < n; i++) { const w = lerp(w0, w1, i / (n - 1)) * this.s * 0.5, k = i * 3; const th = 0.85 + Math.sin(i * 0.8 - ink_t * 5) * 0.35, a = Math.cos(th), b = Math.sin(th); const x = side[0] * a, y = side[1] * a + b, z = side[2] * a; ink.ribPt(pts[k] - x * w, pts[k + 1] - y * w, pts[k + 2] - z * w, pts[k] + x * w, pts[k + 1] + y * w, pts[k + 2] + z * w, col, this.id + sub, i * 0.16, 0); }
  }
}
let ink_t = 0; export const setInkTime = (t: number) => { ink_t = t; };

export class Frame {
  constructor(readonly c: Pen, readonly o: number[], readonly r: number[], readonly u: number[], readonly f: number[]) {}
  at(x: number, y: number, z: number): [number, number, number] { const s = this.c.s, { o, r, u, f } = this; return [o[0] + (r[0] * x + u[0] * y + f[0] * z) * s, o[1] + (r[1] * x + u[1] * y + f[1] * z) * s, o[2] + (r[2] * x + u[2] * y + f[2] * z) * s]; }
  /** Axis-aligned solid in this frame; optional tilt about the right axis (a) and forward axis (b). */
  solid(g: Parameters<Ink['shape']>[0], x: number, y: number, z: number, sx: number, sy: number, sz: number, c: RGB, o: { em?: number; pat?: number; a?: number; b?: number; sub?: number; lw?: number } = {}) {
    const s = this.c.s, { r, u, f } = this; const p = this.at(x, y, z); let X = [-r[0], -r[1], -r[2]], Y = u, Z = f; const mix = (a: number[], b: number[], ca: number, sa: number) => [a[0] * ca + b[0] * sa, a[1] * ca + b[1] * sa, a[2] * ca + b[2] * sa];
    if (o.a) { const ca = Math.cos(o.a), sa = Math.sin(o.a); const y2 = mix(Y, Z, ca, sa), z2 = mix(Z, Y, ca, -sa); Y = y2; Z = z2; } if (o.b) { const ca = Math.cos(o.b), sa = Math.sin(o.b); const x2 = mix(X, Y, ca, sa), y2 = mix(Y, X, ca, -sa); X = x2; Y = y2; }
    this.c.ink.shapeB(g, p[0], p[1], p[2], X.map(v => v * sx * s), Y.map(v => v * sy * s), Z.map(v => v * sz * s), this.c.col(c), this.c.id + (o.sub ?? 1), o.em ?? 0, o.lw ?? 1, o.pat ?? 0, this.c.hole);
  }
}

/** The plain stick body every figure shares. */
function stick(c: Pen, r: Rig, k: Look, o: { legs?: boolean; head?: boolean; rarm?: boolean; larm?: boolean; spine?: boolean; eyes?: boolean; thick?: number } = {}) {
  const b = r.b, R = b.r * (o.thick ?? 1), B = k.body; const pel = c.p(J.PEL), mid = c.p(J.MID), che = c.p(J.CHE), hed = c.p(J.HED);
  if (o.spine !== false) { const m = [0, 1, 2].map(q => 2 * mid[q] - (pel[q] + che[q]) / 2); c.bow(pel, m, che, R * 1.12, R * 1.22, B, 1); c.line(che, hed, R * 0.95, R * 0.8, B, 2); }
  if (o.legs !== false) for (const [h, kn, f, t, q] of [[J.HIR, J.KNR, J.FTR, J.TOR, 3], [J.HIL, J.KNL, J.FTL, J.TOL, 6]] as const) { c.line(c.p(h), c.p(kn), R * 1.12, R * 0.98, B, q); c.line(c.p(kn), c.p(f), R * 0.98, R * 0.76, B, q + 1); c.line(c.p(f), c.p(t), R * 0.86, R * 0.66, B, q + 2); }
  for (const [s, e, h, q, on] of [[J.SHR, J.ELR, J.HAR, 9, o.rarm], [J.SHL, J.ELL, J.HAL, 12, o.larm]] as const) { if (on === false) continue; c.line(che, c.p(s), R * 1.05, R * 0.95, B, q + 7); c.line(c.p(s), c.p(e), R * 0.95, R * 0.82, B, q); c.line(c.p(e), c.p(h), R * 0.82, R * 0.62, B, q + 1); c.ball(c.p(h), R * 1.05, B); }
  if (o.head !== false) { c.ball(hed, b.head, B); if (o.eyes !== false) eyes(c, b.head, k.eye); }
}
function eyes(c: Pen, r: number, col: RGB, w = 0.36, y = 0.12, size = 0.17, em = 0.6) { const f = c.frame('head'); for (const s of [-1, 1]) f.solid('sphere', s * r * w, r * y, r * 0.9, r * size * 1.5, r * size * 2.4, r * size * 1.2, col, { em, sub: 1 }); }
/** Blade in the right hand, using the rig's weapon direction and edge points. */
function heldBlade(c: Pen, g: 'blade' | 'sword', jh: number, jt: number, len: number, w: number, th: number, col: RGB, grip: number, gripCol: RGB, guard: RGB, gw: number) {
  const h = c.p(jh), d = c.dir(jh, jt), e0 = c.dir(jh, jt === J.WTR ? J.WER : J.WER); const dt = d[0] * e0[0] + d[1] * e0[1] + d[2] * e0[2]; let e = [e0[0] - d[0] * dt, e0[1] - d[1] * dt, e0[2] - d[2] * dt]; const l = Math.hypot(e[0], e[1], e[2]); e = l < 0.05 ? (Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]) : e.map(v => v / l); const z = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]], s = c.s; const at = (k: number) => [h[0] + d[0] * k * s, h[1] + d[1] * k * s, h[2] + d[2] * k * s];
  c.line(at(-grip), at(0.05), 0.028, 0.026, gripCol, 21); const g0 = at(0.06); c.line([g0[0] - e[0] * gw * s, g0[1] - e[1] * gw * s, g0[2] - e[2] * gw * s], [g0[0] + e[0] * gw * s, g0[1] + e[1] * gw * s, g0[2] + e[2] * gw * s], 0.026, 0.026, guard, 22); const p = at(0.07);
  c.ink.shapeB(g, p[0], p[1], p[2], e.map(v => v * w * s), d.map(v => v * len * s), z.map(v => v * th * s), c.col(col), c.id + 9, 0.12, 1, 0, c.hole);
}
/** Spring drawn as a zig-zag coil. */
export function spring(c: Pen, a: number[], b: number[], r: number, col: RGB, turns = 6) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]) || 1e-3; const t = d.map(v => v / l); const ref = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; const x = [ref[1] * t[2] - ref[2] * t[1], ref[2] * t[0] - ref[0] * t[2], ref[0] * t[1] - ref[1] * t[0]]; const xl = Math.hypot(x[0], x[1], x[2]); x.forEach((_, i) => (x[i] /= xl)); const y = [t[1] * x[2] - t[2] * x[1], t[2] * x[0] - t[0] * x[2], t[0] * x[1] - t[1] * x[0]]; const n = turns * 4; const P = (i: number) => { const k = i / n, an = i * TAU / 4, q = r * c.s * Math.min(1, k * 8, (1 - k) * 8); return [0, 1, 2].map(m => a[m] + d[m] * k + (x[m] * Math.cos(an) + y[m] * Math.sin(an)) * q); }; for (let i = 0; i < n; i++) c.line(P(i), P(i + 1), 0.022, 0.022, col, 30 + i * 0.3);
}
/** Piston's oversized metal hand, also used as a projectile. */
export function bigHand(c: Pen, p: number[], fw: number[], open: number, col: RGB, scale = 1) {
  const up0 = Math.abs(fw[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]; const r = [fw[1] * up0[2] - fw[2] * up0[1], fw[2] * up0[0] - fw[0] * up0[2], fw[0] * up0[1] - fw[1] * up0[0]]; const rl = Math.hypot(r[0], r[1], r[2]); r.forEach((_, i) => (r[i] /= rl)); const u = [r[1] * fw[2] - r[2] * fw[1], r[2] * fw[0] - r[0] * fw[2], r[0] * fw[1] - r[1] * fw[0]]; const f = new Frame(c, p, r, u, fw), k = scale, dk = mixRGB(col, [0.35, 0.22, 0.1], 0.35);
  f.solid('cyl', 0, 0, -0.12 * k, 0.22 * k, 0.16 * k, 0.22 * k, dk, { a: Math.PI / 2, pat: 0, sub: 11 }); f.solid('box', 0, 0, 0.10 * k, 0.42 * k, 0.40 * k, 0.30 * k, col, { pat: 6, sub: 12 });
  for (let i = 0; i < 3; i++) { const y = (i - 1) * 0.145 * k; const a = [0.10, 0.12, 0.10][i]; f.solid('box', open * 0.10 * k * (i === 1 ? 0 : 1) * 0, y * (1 + open * 0.7), (0.32 + open * 0.09) * k, 0.36 * k * (1 - open * 0.55), a * k, (0.17 + open * 0.24) * k, mixRGB(col, WHITE, 0.12), { sub: 13 + i }); }
  f.solid('box', -0.25 * k - open * 0.07 * k, 0, (0.14 + open * 0.14) * k, 0.10 * k, 0.14 * k, 0.28 * k, dk, { sub: 17 });
}

const rad = (n: number, i: number) => (i / n) * TAU;
const X = (a: number, w: number, z: number): [number, number, number] => [Math.sin(a) * w, z, -Math.cos(a) * w];

export const FIGURES: Record<string, FigureDef> = {
  kaze: {
    body: BODY({}), carry: 'kaze', clips: 'kaze', look: look(0x2f74c8, 0x2f74c8),
    chains: [{ n: 9, seg: 0.17, at: 'neck', off: [0.05, 0.04, -0.09], rest: [0.12, -0.35, -0.9], stiff: 0.05, grav: 7, drag: 0.03, wave: 2.2 }, { n: 8, seg: 0.15, at: 'neck', off: [-0.05, 0.03, -0.09], rest: [-0.18, -0.5, -0.85], stiff: 0.05, grav: 7, drag: 0.03, wave: 2.4, phase: 1.7 }, { n: 5, seg: 0.09, at: 'crown', off: [0, 0.2, -0.12], rest: [0, 0.5, -0.85], stiff: 0.22, grav: 5, drag: 0.08, wave: 0.8 }],
    draw(c, r, o) {
      const k = o.look; stick(c, r, k); const h = c.frame('head'), hair = k.red ? hex(0x5c1018) : hex(0x23273a); const R = r.b.head;
      h.solid('dome', 0, R * 0.42, -R * 0.16, R * 2.1, R * 1.35, R * 2.1, hair, { a: -0.35 }); // hair cap
      for (let i = 0; i < 9; i++) { const a = -1.9 + i * 0.48; const p = h.at(Math.sin(a) * R * 0.92, R * 0.42, Math.cos(a) * R * 0.92 * (i > 2 && i < 6 ? 0.95 : 0.9)); const q = h.at(Math.sin(a + 0.25) * R * 1.32, R * (0.05 + 0.24 * Math.sin(i * 2.4)), Math.cos(a + 0.25) * R * 1.18); c.line(p, q, 0.034, 0.008, hair, 40 + i); }
      c.ball(h.at(0, R * 1.18, -R * 0.62), 0.062, hair); for (let i = 0; i < 5; i++) { const a = rad(5, i); const p = h.at(0, R * 1.2, -R * 0.66); c.line(p, h.at(Math.sin(a) * 0.13, R * 1.2 + 0.13 + 0.05 * Math.cos(a * 2), -R * 0.7 - 0.10 + Math.cos(a) * 0.08), 0.03, 0.006, hair, 55 + i); }
      c.strand(r.chains[2].out, 5, 0.042, 0.008, hair, undefined, 9); const f = c.frame('chest'); f.solid('torus', 0, 0.05, 0, 0.36, 0.36, 0.62, k.cloth, { a: Math.PI / 2 - 0.15, sub: 5 }); f.solid('torus', 0, 0.0, 0.01, 0.31, 0.31, 0.5, mixRGB(k.cloth, WHITE, 0.18), { a: Math.PI / 2 + 0.2, sub: 6 });
      c.band(r.chains[0].out, 9, 0.2, 0.13, f.r, k.cloth, 5); c.band(r.chains[1].out, 8, 0.18, 0.11, f.r, mixRGB(k.cloth, WHITE, 0.2), 6);
      heldBlade(c, 'blade', J.HAR, J.WTR, 1.12, 0.062, 0.022, k.metal, 0.16, k.accent, hex(0x8a6a30), 0.07);
    },
  },
  kitsu: {
    body: BODY({ s: 0.97, r: 0.038, head: 0.185, hipW: 0.05 }), carry: 'kitsu', clips: 'kitsu', look: look(0xe86aa0, 0xf4a8c4),
    chains: Array.from({ length: 9 }, (_, i) => { const a = (i - 4) * 0.36; return { n: 7, seg: 0.17, at: 'pelvis' as const, off: [Math.sin(a) * 0.05, 0.02, -0.05] as [number, number, number], rest: [Math.sin(a) * 1.05, 0.42 + 0.35 * Math.cos(a * 1.4), -0.85] as [number, number, number], stiff: 0.12, grav: 2, drag: 0.06, wave: 1.5, phase: i * 0.9, curl: 0.05 }; }),
    draw(c, r, o) {
      const k = o.look; r.chains.forEach((t, i) => c.strand(t.out, 7, 0.062, 0.016, i % 2 ? k.accent : mixRGB(k.accent, k.cloth, 0.55), [1, 0.93, 0.92], i * 2)); stick(c, r, k); const h = c.frame('head'), R = r.b.head, hair = k.red ? hex(0x7a1424) : hex(0xb8467c);
      h.solid('dome', 0, R * 0.34, -R * 0.12, R * 2.12, R * 1.5, R * 2.14, hair, { a: -0.3 }); for (const s of [-1, 1]) { h.solid('cone', s * R * 0.62, R * 1.32, -R * 0.05, 0.15, 0.27, 0.09, hair, { b: s * 0.28, sub: 7 }); h.solid('cone', s * R * 0.62, R * 1.27, R * 0.10, 0.08, 0.18, 0.05, [1, 0.88, 0.88], { b: s * 0.28, sub: 8 }); c.line(h.at(s * R * 0.9, R * 0.35, R * 0.35), h.at(s * R * 1.02, -R * 0.75, R * 0.2), 0.034, 0.01, hair, 60 + s); }
      for (let i = 0; i < 3; i++) c.line(h.at((i - 1) * R * 0.5, R * 0.75, R * 0.72), h.at((i - 1) * R * 0.62 + 0.03, R * 0.34, R * 0.98), 0.036, 0.01, hair, 64 + i);
      const p = c.frame('pelvis'); p.solid('tent', 0, -0.05, 0, 0.34, 0.26, 0.34, k.cloth, { sub: 5 }); const f = c.frame('chest'); f.solid('torus', 0, -0.02, 0, 0.26, 0.26, 0.5, k.cloth, { a: Math.PI / 2, sub: 5 });
      if (o.mode !== 'noorb') { const hr = c.p(J.HAR), d = c.dir(J.ELR, J.HAR); const q = [hr[0] + d[0] * 0.13, hr[1] + d[1] * 0.10 + 0.10 + Math.sin(o.t * 2.6) * 0.02, hr[2] + d[2] * 0.13]; c.ball(q, 0.105, hex(k.red ? 0xffa0a0 : 0x9ad8f4), 0.75, 0, 9); c.ink.sprite('swirl', q[0], q[1], q[2], 0.34, 0.34, o.t * 3, k.red ? hex(0xc02030) : hex(0x3f7fc4), null, 0.1); }
    },
  },
  dyna: {
    body: BODY({ s: 0.95, r: 0.037, head: 0.19 }), carry: 'dyna', clips: 'dyna', look: look(0xf08a24, 0x2f9c94, 0x9aa4b0),
    chains: [-1, 1].map(s => ({ n: 11, seg: 0.155, at: 'head' as const, off: [s * 0.16, 0.05, -0.08] as [number, number, number], rest: [s * 0.4, -0.75, -0.5] as [number, number, number], stiff: 0.05, grav: 13, drag: 0.025, wave: 1.0, phase: s })),
    draw(c, r, o) {
      const k = o.look, hair = k.red ? hex(0xb02a20) : k.accent; stick(c, r, k); const h = c.frame('head'), R = r.b.head;
      h.solid('dome', 0, R * 0.36, -R * 0.1, R * 2.14, R * 1.5, R * 2.16, hair, { a: -0.22 }); for (let i = 0; i < 6; i++) { const a = -0.95 + i * 0.38; c.line(h.at(Math.sin(a) * R * 0.8, R * 0.8, Math.cos(a) * R * 0.72), h.at(Math.sin(a - 0.24) * R * 1.12, R * 0.26, Math.cos(a - 0.24) * R * 1.06), 0.042, 0.01, hair, 70 + i); }
      c.line(h.at(0, R * 1.1, 0), h.at(0.09, R * 1.72, -0.06), 0.03, 0.006, hair, 77); c.line(h.at(0, R * 1.1, 0), h.at(-0.07, R * 1.6, 0.05), 0.028, 0.006, hair, 78);
      for (const [ci, ch] of r.chains.entries()) { const p = ch.out; for (let i = 0; i < 10; i++) { const a = i * 3, x = p[a], y = p[a + 1], z = p[a + 2], x2 = p[a + 3], y2 = p[a + 4], z2 = p[a + 5]; const w = 0.030 * (1 - i * 0.03) * c.s, sd = i & 1 ? 1 : -1; c.line([x + h.r[0] * w * sd, y, z + h.r[2] * w * sd], [x2 - h.r[0] * w * sd, y2, z2 - h.r[2] * w * sd], 0.046 - i * 0.002, 0.044 - i * 0.002, i & 1 ? hair : mixRGB(hair, WHITE, 0.2), 80 + i + ci * 20); } const e = 10 * 3; c.ball([p[e], p[e + 1], p[e + 2]], 0.045, k.cloth, 0, 0, 6); for (let q = 0; q < 3; q++) c.line([p[e], p[e + 1], p[e + 2]], [p[e] + (q - 1) * 0.05, p[e + 1] - 0.13, p[e + 2] + (q % 2) * 0.05], 0.03, 0.006, hair, 95 + q); }
      const f = c.frame('chest'); f.solid('torus', 0, 0.02, 0, 0.27, 0.27, 0.6, k.cloth, { a: Math.PI / 2 + 0.2, sub: 5 }); const p = c.frame('pelvis'); p.solid('torus', 0, 0.03, 0, 0.26, 0.26, 0.6, k.cloth, { a: Math.PI / 2, sub: 5 });
      const a = c.p(J.HAR), d = c.dir(J.HAR, J.WTR), up = Math.abs(d[1]) < 0.92 ? [0, 1, 0] : [0, 0, 1]; const rr = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]]; const rl = Math.hypot(rr[0], rr[1], rr[2]); rr.forEach((_, i) => (rr[i] /= rl)); const uu = [rr[1] * d[2] - rr[2] * d[1], rr[2] * d[0] - rr[0] * d[2], rr[0] * d[1] - rr[1] * d[0]];
      const gun = (w: Frame) => { const m = k.metal, dk = mixRGB(m, [0.2, 0.2, 0.28], 0.45), sp = o.spin ?? 0; w.solid('box', 0, 0.06, 0.02, 0.17, 0.2, 0.42, k.accent, { pat: 6, sub: 20 }); w.solid('cyl', 0, 0.06, 0.28, 0.22, 0.08, 0.22, dk, { a: Math.PI / 2, sub: 21 }); w.solid('cyl', 0, 0.06, 0.80, 0.21, 0.06, 0.21, dk, { a: Math.PI / 2, sub: 22 }); for (let i = 0; i < 5; i++) { const q = rad(5, i) + sp; c.line(w.at(Math.cos(q) * 0.062, 0.06 + Math.sin(q) * 0.062, 0.28), w.at(Math.cos(q) * 0.062, 0.06 + Math.sin(q) * 0.062, 0.93), 0.026, 0.026, m, 100 + i); } w.solid('cyl', 0.0, -0.10, 0.06, 0.2, 0.17, 0.2, dk, { b: Math.PI / 2, sub: 23 }); };
      const rocket = (w: Frame) => { const red = k.red ? hex(0x8c1a22) : hex(0xd8443c), cr = hex(0xf6ead0); for (let i = 0; i < 6; i++) w.solid('cyl', 0, 0.1, -0.75 + i * 0.33, 0.30, 0.34, 0.30, i & 1 ? cr : red, { a: Math.PI / 2, sub: 24 + i }); w.solid('cyl', 0, 0.1, 1.13, 0.40, 0.16, 0.40, k.accent, { a: Math.PI / 2, sub: 31 }); w.solid('cyl', 0, 0.1, 1.215, 0.27, 0.02, 0.27, hex(0x2a2630), { a: Math.PI / 2, sub: 32 }); w.solid('cone', 0, 0.1, -1.02, 0.42, 0.24, 0.42, k.accent, { a: Math.PI / 2, sub: 33 }); for (const s of [-1, 1]) w.solid('sphere', s * 0.15, 0.2, 0.86, 0.09, 0.12, 0.09, WHITE, { em: 0.4, sub: 34 }); w.solid('box', 0, -0.10, 0.0, 0.05, 0.14, 0.1, k.metal, { sub: 35 }); };
      const w = new Frame(c, a, rr, uu, d); if (o.mode === 'rocket') { rocket(w); const b = c.frame('chest'); gun(new Frame(c, b.at(0.14, -0.1, -0.17), b.r, b.f, [b.u[0] * -0.9 + b.r[0] * 0.4, b.u[1] * -0.9 + b.r[1] * 0.4, b.u[2] * -0.9 + b.r[2] * 0.4])); } else { gun(w); const b = c.frame('chest'); const nd = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]); return v.map(q => q / l); }; const dd = nd([b.u[0] * 0.9 - b.r[0] * 0.42, b.u[1] * 0.9 - b.r[1] * 0.42, b.u[2] * 0.9 - b.r[2] * 0.42]); rocket(new Frame(c, b.at(0.02, -0.2, -0.30), nd([b.r[0] * 0.9 + b.u[0] * 0.42, b.r[1] * 0.9 + b.u[1] * 0.42, b.r[2] * 0.9 + b.u[2] * 0.42]), b.f, dd)); }
    },
  },
  piston: {
    body: BODY({ s: 1.18, hip: 0.72, thigh: 0.40, shin: 0.38, spine: 0.74, neck: 0.06, head: 0.15, r: 0.040, shW: 0.36, hipW: 0.15, uarm: 0.30, farm: 0.34 }), carry: 'piston', clips: 'piston', look: look(0xf2c22e, 0xc8503c, 0xc07a44),
    chains: [{ n: 5, seg: 0.12, at: 'neck', off: [-0.1, 0.0, -0.34], rest: [-0.1, -0.6, -0.7], stiff: 0.08, grav: 8, drag: 0.04, wave: 1.6 }],
    draw(c, r, o) {
      const k = o.look, m = k.metal, dk = mixRGB(m, [0.25, 0.16, 0.14], 0.45); stick(c, r, k, { head: false, spine: false, rarm: false }); const f = c.frame('chest'), z = -0.30;
      f.solid('cyl', 0, z, 0, 0.74, 0.62, 0.70, m, { pat: 6, sub: 1 }); f.solid('dome', 0, 0.07, 0, 0.74, 0.30, 0.70, mixRGB(m, WHITE, 0.12), { sub: 2 }); f.solid('dome', 0, z - 0.36, 0, 0.7, 0.24, 0.66, dk, { b: Math.PI, sub: 3 }); f.solid('torus', 0, 0.0, 0, 0.90, 0.86, 0.6, dk, { a: Math.PI / 2, sub: 4 }); f.solid('torus', 0, z - 0.28, 0, 0.90, 0.86, 0.6, dk, { a: Math.PI / 2, sub: 4 });
      f.solid('cyl', 0, z + 0.03, 0.345, 0.32, 0.05, 0.32, hex(0x2b2630), { a: Math.PI / 2, sub: 5 }); f.solid('cyl', 0, z + 0.03, 0.352, 0.25, 0.05, 0.25, hex(0xff9a3c), { a: Math.PI / 2, em: 0.9, sub: 6 }); for (let i = -1; i <= 1; i++) c.line(f.at(i * 0.07, z - 0.09, 0.385), f.at(i * 0.07, z + 0.15, 0.385), 0.013, 0.013, hex(0x2b2630), 110 + i);
      f.solid('cyl', -0.2, 0.36, -0.2, 0.13, 0.42, 0.13, dk, { sub: 7 }); f.solid('cyl', -0.2, 0.58, -0.2, 0.19, 0.07, 0.19, mixRGB(m, WHITE, 0.1), { sub: 8 }); f.solid('dome', 0, 0.25, 0.05, 0.30, 0.20, 0.28, dk, { sub: 9 }); for (const s of [-1, 1]) f.solid('sphere', s * 0.065, 0.28, 0.185, 0.075, 0.095, 0.05, hex(k.red ? 0xffd0a0 : 0xfff2b0), { em: 1, sub: 10 });
      f.solid('torus', 0, 0.12, 0, 0.62, 0.62, 0.9, k.cloth, { a: Math.PI / 2 + 0.08, sub: 5 }); c.band(r.chains[0].out, 5, 0.18, 0.10, f.r, k.cloth, 5);
      const sh = c.p(J.SHR), ha = c.p(J.HAR); c.ball(sh, 0.10, dk, 0, 0, 7); if (o.ext) { spring(c, sh, o.ext, 0.075, hex(0x55515e), 16); bigHand(c, o.ext, normTo(sh, o.ext), o.open ?? 1, k.accent, 1.05); } else { spring(c, sh, ha, 0.085, hex(0x55515e), 5); const d = c.dir(J.HAR, J.WTR), e = normTo(sh, ha); const q = [d[0] * 0.55 + e[0] * 0.45, d[1] * 0.55 + e[1] * 0.45, d[2] * 0.55 + e[2] * 0.45]; const l = Math.hypot(q[0], q[1], q[2]) || 1; bigHand(c, ha, q.map(v => v / l), o.open ?? 0, k.accent, 1.05); }
    },
  },
  valor: {
    body: BODY({ s: 1.04, r: 0.045, head: 0.17, shW: 0.12 }), carry: 'valor', clips: 'valor', look: look(0xd8a92c, 0xc83232, 0xc9d2dc),
    chains: [-1, 0, 1].map(s => ({ n: 6, seg: 0.125, at: 'back' as const, off: [s * 0.15, 0.03, -0.07] as [number, number, number], rest: [s * 0.22, -0.9, -0.42] as [number, number, number], stiff: 0.07, grav: 9, drag: 0.035, wave: 1.3, phase: s * 0.4 })),
    draw(c, r, o) {
      const k = o.look, m = k.metal; stick(c, r, k, { head: false }); const h = c.frame('head'), dk = hex(0x2a2832);
      h.solid('box', 0, 0.0, 0, 0.34, 0.37, 0.35, m, { pat: 0, sub: 1 }); h.solid('box', 0, 0.045, 0.172, 0.27, 0.045, 0.03, dk, { sub: 2 }); h.solid('box', 0, -0.07, 0.176, 0.04, 0.2, 0.02, dk, { sub: 2 }); for (const s of [-1, 1]) h.solid('sphere', s * 0.07, 0.045, 0.186, 0.05, 0.035, 0.02, k.eye, { em: 1, sub: 3 }); h.solid('box', 0, 0.195, 0, 0.385, 0.05, 0.39, k.accent, { sub: 4 }); h.solid('box', 0, -0.17, 0, 0.37, 0.05, 0.38, k.accent, { sub: 4 });
      for (let i = 0; i < 4; i++) c.bow(h.at(0, 0.21, 0.08 - i * 0.05), h.at(0, 0.42, 0.02 - i * 0.05), h.at(0, 0.40 - i * 0.05, -0.18 - i * 0.05), 0.034, 0.012, k.cloth, 120 + i);
      const f = c.frame('chest'); for (const s of [-1, 1]) f.solid('dome', s * 0.17, 0.02, 0, 0.21, 0.15, 0.22, m, { b: -s * 0.4, sub: 5 }); f.solid('box', 0, 0.03, 0.09, 0.12, 0.06, 0.05, k.accent, { sub: 6 }); const col = c.col(k.cloth);
      if (c.hole < 0.3) { const [A, B, C] = r.chains.map(q => q.out); for (const [p, q, w] of [[A, B, 0], [B, C, 1]] as const) { c.ink.ribStart(); for (let i = 0; i < 6; i++) { const t = i * 3, e = 1 + i * 0.10; const m0 = [(A[t] + C[t]) / 2, (A[t + 1] + C[t + 1]) / 2, (A[t + 2] + C[t + 2]) / 2]; const g = (v: Float32Array, n: number) => m0[n] + (v[t + n] - m0[n]) * e; c.ink.ribPt(g(p, 0), g(p, 1), g(p, 2), g(q, 0), g(q, 1), g(q, 2), w ? mixRGB(col, WHITE, 0.08) : col, c.id + 5, i * 0.13, 0); } } }
      heldBlade(c, 'sword', J.HAR, J.WTR, 1.58, 0.21, 0.05, k.metal, 0.30, hex(0x6a4630), k.accent, 0.21);
    },
  },
  spore: {
    body: BODY({ s: 0.56, r: 0.062, head: 0.25, spine: 0.46, hip: 0.80 }), carry: 'spore', clips: 'spore', look: look(0x5aa83c, 0xd8b04a), chains: [],
    draw(c, r, o) {
      const k = o.look; stick(c, r, k, {}); const h = c.frame('head'); const hat = k.red ? mixRGB(hex(0x5aa83c), hex(0xb02838), 0.12) : k.accent; h.solid('dome', 0, 0.33, -0.03, 1.12, 0.62, 1.12, hat, { a: -0.12, pat: 0, sub: 2 }); h.solid('cyl', 0, 0.10, -0.01, 1.0, 0.04, 1.0, hex(0xf0e2c0), { a: -0.12, sub: 3 }); for (const [x, z, q] of [[0.26, 0.24, 0.2], [-0.3, 0.12, 0.24], [0.05, -0.36, 0.22], [0.02, 0.05, 0.2], [-0.12, 0.42, 0.14], [0.40, -0.12, 0.16]]) h.solid('sphere', x, 0.55 - (x * x + z * z) * 0.85, z, q, q * 0.4, q, WHITE, { a: z * 0.9, b: -x * 0.9, sub: 4 });
      c.frame('chest').solid('torus', 0, 0, 0, 0.4, 0.4, 0.8, k.cloth, { a: Math.PI / 2, sub: 5 }); const a = c.p(J.HAR), d = c.dir(J.HAR, J.WTR); c.line([a[0] - d[0] * 0.12, a[1] - d[1] * 0.12, a[2] - d[2] * 0.12], [a[0] + d[0] * 0.5, a[1] + d[1] * 0.5, a[2] + d[2] * 0.5], 0.05, 0.05, hex(0xc09a5c), 130);
    },
  },
  umbra: {
    body: BODY({ s: 1.02, r: 0.040 }), carry: 'umbra', clips: 'umbra', look: { ...look(0x7a4fc0, 0x4a3a70), body: hex(0x25222e) },
    chains: [-1, 1].map(s => ({ n: 7, seg: 0.16, at: 'neck' as const, off: [s * 0.06, 0.04, -0.08] as [number, number, number], rest: [s * 0.3, -0.4, -0.85] as [number, number, number], stiff: 0.06, grav: 5, drag: 0.04, wave: 2.2, phase: s })),
    draw(c, r, o) {
      const k = o.look; stick(c, r, k, { eyes: false }); const h = c.frame('head'), R = r.b.head; h.solid('dome', 0, R * 0.35, -R * 0.25, R * 2.4, R * 2.1, R * 2.3, k.cloth, { a: -0.55, sub: 2 }); h.solid('sphere', 0, -R * 0.02, R * 0.46, R * 1.55, R * 1.75, R * 1.15, hex(0xece6da), { sub: 3 }); for (const s of [-1, 1]) h.solid('box', s * R * 0.36, R * 0.16, R * 1.02, R * 0.5, R * 0.16, R * 0.14, k.red ? hex(0xd02030) : k.accent, { b: s * 0.38, em: 1, sub: 4 }); h.solid('cone', 0, R * 1.35, -R * 0.75, 0.13, 0.34, 0.13, k.cloth, { a: -1.05, sub: 2 });
      const f = c.frame('chest'); r.chains.forEach((q, i) => c.band(q.out, 7, 0.15, 0.03, f.r, i ? k.cloth : k.accent, 5 + i)); f.solid('torus', 0, 0.03, 0, 0.32, 0.32, 0.6, k.cloth, { a: Math.PI / 2, sub: 5 }); heldBlade(c, 'blade', J.HAR, J.WTR, 0.62, 0.075, 0.02, k.metal, 0.05, k.accent, k.accent, 0.05); heldBlade(c, 'blade', J.HAL, J.WTL, 0.62, 0.075, 0.02, k.metal, 0.05, k.accent, k.accent, 0.05);
    },
  },
  warden: {
    body: BODY({ s: 1.22, r: 0.046, hunch: 0.30, float: 0.16, head: 0.17 }), carry: 'warden', clips: 'warden', look: { ...look(0x4fc878, 0x3c5a52), body: hex(0x2c3a38) },
    chains: [-1.2, -0.45, 0.45, 1.2].map((a, i) => ({ n: 5, seg: 0.2, at: 'pelvis' as const, off: [Math.sin(a) * 0.15, -0.05, -0.05 - Math.cos(a) * 0.08] as [number, number, number], rest: X(a, 0.5, -0.8), stiff: 0.06, grav: 3, drag: 0.06, wave: 2, phase: i })),
    draw(c, r, o) {
      const k = o.look; stick(c, r, k, { legs: false }); const h = c.frame('head'), R = r.b.head; h.solid('dome', 0, R * 0.4, -R * 0.35, R * 2.7, R * 2.6, R * 2.7, k.cloth, { a: -0.7, sub: 2 }); eyes(c, R, hex(k.red ? 0xffb0a0 : 0xb0ffc0), 0.38, 0.1, 0.2, 1);
      const p = c.frame('pelvis'), f = c.frame('chest'); p.solid('tent', 0, -0.02, 0, 0.62, 0.92, 0.56, k.cloth, { pat: 3, sub: 3 }); f.solid('tent', 0, -0.06, -0.02, 0.66, 0.5, 0.56, mixRGB(k.cloth, WHITE, 0.1), { sub: 4 }); r.chains.forEach((q, i) => c.band(q.out, 5, 0.20, 0.03, i % 2 ? p.f : p.r, k.cloth, 5));
      const l = c.p(J.HAL), y = l[1] - 0.34, sw = Math.sin(o.t * 2) * 0.05; c.line(l, [l[0] + sw, y + 0.16, l[2]], 0.014, 0.014, hex(0x55515e), 140); lantern(c, l[0] + sw, y, l[2], 0.2, k.red ? hex(0xff8a6a) : hex(0x7dffa0)); // hooked chain from the right hand
      const a = c.p(J.HAR), d = c.dir(J.HAR, J.WTR); if (o.mode !== 'nohook') { chainHook(c, a, [a[0] + d[0] * 0.75, a[1] + d[1] * 0.75, a[2] + d[2] * 0.75], hex(0x77717e)); }
    },
  },
  boulder: {
    body: BODY({ s: 2.05, r: 0.055, hip: 0.70, thigh: 0.38, shin: 0.37, spine: 0.62, neck: 0.1, head: 0.17, shW: 0.36, hipW: 0.17, uarm: 0.34, farm: 0.36, hunch: 0.16 }), carry: 'boulder', clips: 'boulder', look: { ...look(0xd87a3a, 0x8a6a4a, 0x9a8f86), body: hex(0x453e42) }, chains: [],
    draw(c, r, o) {
      const k = o.look, st = k.red ? hex(0xa8786e) : k.metal, d2 = mixRGB(st, [0.3, 0.26, 0.28], 0.35); stick(c, r, k, { head: false, spine: false }); const f = c.frame('chest'), p = c.frame('pelvis'), h = c.frame('head');
      f.solid('rock', 0, -0.08, -0.03, 1.05, 0.72, 0.78, st, { pat: 9, sub: 1 }); f.solid('rock', 0, -0.42, 0.0, 0.72, 0.5, 0.6, d2, { pat: 9, sub: 2 }); p.solid('rock', 0, 0.0, 0, 0.5, 0.36, 0.44, st, { sub: 3 }); for (const s of [-1, 1]) f.solid('rock', s * 0.5, 0.10, -0.04, 0.46, 0.44, 0.46, mixRGB(st, WHITE, 0.08), { a: s, sub: 4 }); f.solid('rock', 0.1, 0.22, -0.3, 0.4, 0.4, 0.36, d2, { sub: 5 });
      h.solid('rock', 0, -0.04, 0.02, 0.38, 0.34, 0.36, st, { sub: 6 }); h.solid('box', 0, 0.07, 0.12, 0.32, 0.07, 0.14, d2, { sub: 7 }); for (const s of [-1, 1]) h.solid('sphere', s * 0.075, 0.0, 0.17, 0.06, 0.05, 0.05, k.red ? hex(0xffe080) : hex(0xffb050), { em: 1, sub: 8 }); f.solid('blob', -0.3, 0.32, 0.0, 0.36, 0.14, 0.34, hex(0x7ea85a), { pat: 4, sub: 9 }); f.solid('box', 0, -0.02, 0.36, 0.5, 0.06, 0.04, k.accent, { b: 0.5, sub: 10 });
      for (const [e, w] of [[J.ELR, J.HAR], [J.ELL, J.HAL]] as const) { const a = c.p(w), d = c.dir(e, w); const q = [a[0] + d[0] * 0.12, a[1] + d[1] * 0.12, a[2] + d[2] * 0.12]; c.ink.shape('rock', q[0], q[1], q[2], 0.9, 0.82, 0.9, qAxis(d[0], d[1], d[2], 0.6), c.col(st), c.id + 11, 0, 1, 9, c.hole); }
    },
  },
  soldier: {
    body: BODY({ s: 0.72, r: 0.055, head: 0.22 }), carry: 'soldier', clips: 'soldier', look: look(0x3f7fc4, 0x3f7fc4), chains: [],
    draw(c, r, o) { const k = o.look; stick(c, r, k, { eyes: (o.lod ?? 0) < 1 }); const h = c.frame('head'); h.solid('dome', 0, 0.13, -0.01, 0.52, 0.3, 0.52, k.accent, { sub: 2 }); if ((o.lod ?? 0) < 2) { c.line(h.at(0, 0.27, 0), h.at(0, 0.42, -0.06), 0.05, 0.02, k.accent, 150); const a = c.p(J.HAR), d = c.dir(J.HAR, J.WTR); c.line([a[0] - d[0] * 0.06, a[1] - d[1] * 0.06, a[2] - d[2] * 0.06], [a[0] + d[0] * 0.62, a[1] + d[1] * 0.62, a[2] + d[2] * 0.62], 0.05, 0.022, STEEL, 151); const l = c.p(J.HAL), g = c.dir(J.CHE, J.CFW); c.ink.shape('cyl', l[0] + g[0] * 0.05, l[1], l[2] + g[2] * 0.05, 0.36, 0.05, 0.36, alignY(g), c.col(k.accent), c.id + 4, 0, 1, 0, c.hole); } },
  },
  mage: {
    body: BODY({ s: 0.70, r: 0.052, head: 0.22 }), carry: 'mage', clips: 'mage', look: look(0x3f7fc4, 0x3f7fc4), chains: [],
    draw(c, r, o) { const k = o.look; stick(c, r, k, { eyes: (o.lod ?? 0) < 1 }); const h = c.frame('head'); h.solid('cone', 0, 0.34, -0.03, 0.46, 0.52, 0.46, k.accent, { a: -0.18, sub: 2 }); h.solid('cyl', 0, 0.11, 0, 0.66, 0.04, 0.66, k.accent, { sub: 2 }); const a = c.p(J.HAR), d = c.dir(J.HAR, J.WTR); c.line([a[0] - d[0] * 0.5, a[1] - d[1] * 0.5, a[2] - d[2] * 0.5], [a[0] + d[0] * 0.5, a[1] + d[1] * 0.5, a[2] + d[2] * 0.5], 0.036, 0.04, hex(0x8a6a44), 152); c.ball([a[0] + d[0] * 0.56, a[1] + d[1] * 0.56, a[2] + d[2] * 0.56], 0.11, mixRGB(k.accent, WHITE, 0.5), 0.8, 0, 5); },
  },
  golem: {
    body: BODY({ s: 1.35, r: 0.06, hip: 0.66, thigh: 0.36, shin: 0.35, spine: 0.55, shW: 0.30, hipW: 0.14, hunch: 0.14 }), carry: 'golem', clips: 'golem', look: { ...look(0x6fae58, 0x8d9a78, 0x9ca08e), body: hex(0x4a4c48) }, chains: [],
    draw(c, r, o) { const k = o.look, st = k.metal; stick(c, r, k, { head: false, spine: false }); const f = c.frame('chest'), h = c.frame('head'); f.solid('rock', 0, -0.12, 0, 0.86, 0.7, 0.66, st, { pat: 9, sub: 1 }); f.solid('blob', 0, 0.2, -0.06, 0.7, 0.24, 0.56, k.accent, { pat: 4, sub: 2 }); h.solid('rock', 0, -0.05, 0.04, 0.4, 0.34, 0.36, st, { sub: 3 }); for (const s of [-1, 1]) h.solid('sphere', s * 0.08, -0.02, 0.2, 0.07, 0.08, 0.05, hex(0xfff0a0), { em: 1, sub: 4 }); for (const w of [J.HAR, J.HAL]) { const a = c.p(w); c.ink.shape('rock', a[0], a[1], a[2], 0.56, 0.52, 0.56, [0, 0, 0, 1], c.col(st), c.id + 5, 0, 1, 9, c.hole); } },
  },
};
function normTo(a: number[], b: number[]) { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }
/** Quaternion turning +Y onto direction d. */
export function alignY(d: number[]): Quat { const [x, y, z] = d; if (y < -0.9999) return [1, 0, 0, 0]; const w = 1 + y; const l = Math.hypot(z, 0, -x, w); return [z / l, 0, -x / l, w / l]; }
export function lantern(c: Pen, x: number, y: number, z: number, s: number, col: RGB) { c.ink.shape('cyl6', x, y, z, s * 1.05, s * 1.3, s * 1.05, [0, 0, 0, 1], col, c.id + 30, 1, 1, 13); c.ink.shape('cone', x, y + s * 0.95, z, s * 1.5, s * 0.6, s * 1.5, [0, 0, 0, 1], hex(0x3a3640), c.id + 31); c.ink.shape('cyl', x, y - s * 0.72, z, s * 1.25, s * 0.18, s * 1.25, [0, 0, 0, 1], hex(0x3a3640), c.id + 31); }
export function chainHook(c: Pen, a: number[], b: number[], col: RGB) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(2, Math.min(60, Math.round(l / 0.17))); const d = normTo(a, b); const q = alignY(d); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; c.ink.shape('torus', a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + (n > 6 ? Math.sin(t * Math.PI) * -0.15 : 0), a[2] + (b[2] - a[2]) * t, 0.12, 0.22, 0.16, qMul(q, qAxis(0, 1, 0, i & 1 ? 1.57 : 0)), col, c.id + 20 + (i & 3)); }
  const side = Math.abs(d[1]) < 0.9 ? [d[2], 0, -d[0]] : [1, 0, 0]; const P = (u: number, v: number) => [b[0] + d[0] * u + side[0] * v, b[1] + d[1] * u + side[1] * v, b[2] + d[2] * u + side[2] * v]; c.bow(P(0, 0), P(0.55, 0.02), P(0.3, 0.32), 0.05, 0.04, col, 160); c.bow(P(0.3, 0.32), P(0.1, 0.46), P(-0.02, 0.26), 0.04, 0.008, col, 161);
}
export const clampHole = clamp01;
