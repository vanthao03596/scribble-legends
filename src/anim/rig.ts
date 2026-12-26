// Procedural stick-figure rig: planted feet with IK, layered action clips, hit springs, ragdoll and dangling cloth.
// The whole figure is described by a list of points, so drawing, interpolation and ragdolls share one format.
import { clamp, clamp01, damp, ease, lerp, smooth, wrapAngle, angleLerp, TAU, type EaseName, rand } from '../core/math';

export const J = { PEL: 0, MID: 1, CHE: 2, HED: 3, SHR: 4, ELR: 5, HAR: 6, SHL: 7, ELL: 8, HAL: 9, HIR: 10, KNR: 11, FTR: 12, TOR: 13, HIL: 14, KNL: 15, FTL: 16, TOL: 17, WTR: 18, WER: 19, WTL: 20, HFW: 21, HUP: 22, CFW: 23, PFW: 24 } as const;
export const NJ = 25;

export interface Body {
  s: number; hip: number; thigh: number; shin: number; spine: number; neck: number; head: number; uarm: number; farm: number; hipW: number; shW: number; r: number; hunch: number; foot: number; float?: number;
}
export const BODY = (o: Partial<Body> = {}): Body => ({ s: 1, hip: 0.86, thigh: 0.46, shin: 0.45, spine: 0.52, neck: 0.10, head: 0.185, uarm: 0.31, farm: 0.32, hipW: 0.06, shW: 0.075, r: 0.042, hunch: 0, foot: 0.13, ...o });

// Pose parameters. Hands are offsets from the chest in aim space: x right, y up, z forward.
export const PK = ['px', 'py', 'pz', 'pit', 'twi', 'rol', 'hp', 'hy', 'rx', 'ry', 'rz', 'lx', 'ly', 'lz', 'er', 'el', 'wx', 'wy', 'wz', 'ux', 'uy', 'uz', 'vx', 'vy', 'vz', 'frx', 'fry', 'frz', 'frw', 'flx', 'fly', 'flz', 'flw', 'fp', 'fy', 'fr', 'grip'] as const;
export type PKey = (typeof PK)[number];
const PI_ = Object.fromEntries(PK.map((k, i) => [k, i])) as Record<PKey, number>;
export type PoseSpec = Partial<Record<PKey, number>>;
export type PoseVec = Float32Array;
export const poseVec = (p: PoseSpec, base?: PoseVec): PoseVec => { const v = base ? new Float32Array(base) : new Float32Array(PK.length); for (const k in p) v[PI_[k as PKey]] = p[k as PKey]!; return v; };

export interface Clip { dur: number; hit: number; smear?: [number, number]; loop?: boolean; full?: boolean; out: number; tracks: { i: number; t: number[]; v: number[]; e: EaseName[] }[] }
type Key = [number, PoseSpec, EaseName?];
export function clip(dur: number, hit: number, keys: Key[], o: { smear?: [number, number]; loop?: boolean; full?: boolean; out?: number } = {}): Clip {
  const m = new Map<number, { i: number; t: number[]; v: number[]; e: EaseName[] }>();
  for (const [t, p, e] of keys) for (const k in p) { const i = PI_[k as PKey]; let tr = m.get(i); if (!tr) m.set(i, (tr = { i, t: [], v: [], e: [] })); tr.t.push(t); tr.v.push(p[k as PKey]!); tr.e.push(e ?? 'io'); }
  return { dur, hit, tracks: [...m.values()], out: o.out ?? 0.14, ...o };
}

export interface RunStyle { lean: number; bounce: number; stride: number; lift: number; swing: number; roll: number; twist: number }
export interface Carry { idle: PoseSpec; run: PoseSpec; style: RunStyle; twoHand?: number; air?: PoseSpec }
export const STYLE = (o: Partial<RunStyle> = {}): RunStyle => ({ lean: 0.26, bounce: 1, stride: 1, lift: 1, swing: 0.34, roll: 0.05, twist: 0.22, ...o });

export interface ChainDef { n: number; seg: number; at: 'neck' | 'head' | 'pelvis' | 'back' | 'crown'; off: [number, number, number]; rest: [number, number, number]; stiff: number; grav: number; drag: number; wave?: number; phase?: number; curl?: number }
export class Chain {
  cur: Float32Array; prev: Float32Array; old: Float32Array; out: Float32Array; ready = false;
  constructor(readonly d: ChainDef) { this.cur = new Float32Array(d.n * 3); this.prev = new Float32Array(d.n * 3); this.old = new Float32Array(d.n * 3); this.out = new Float32Array(d.n * 3); }
}

export interface Motion { x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: boolean; yaw: number; pitch: number; moving: boolean; ground: (x: number, z: number) => number; time: number; wind: number }

interface Foot { x: number; y: number; z: number; tx: number; tz: number; ox: number; oy: number; oz: number; swing: number; dur: number; stance: boolean; yaw: number; lift: number; k: number }
const newFoot = (): Foot => ({ x: 0, y: 0, z: 0, tx: 0, tz: 0, ox: 0, oy: 0, oz: 0, swing: 0, dur: 0.2, stance: true, yaw: 0, lift: 0, k: 0 }); // k: 0 planted, 1 running swing, 2 corrective step, 3 airborne

export class Rig {
  cur = new Float32Array(NJ * 3); prev = new Float32Array(NJ * 3); out = new Float32Array(NJ * 3); private old = new Float32Array(NJ * 3); private from = new Float32Array(NJ * 3);
  chains: Chain[]; private idleP: PoseVec; private runP: PoseVec; private airP: PoseVec; private pose = new Float32Array(PK.length); private act = new Float32Array(PK.length);
  private feet: [Foot, Foot] = [newFoot(), newFoot()]; private phase = 0; pelYaw = 0; private moveW = 0; private lean = [0, 0]; private leanV = [0, 0]; private pv = [0, 0]; private gy = 0; private airW = 0; private squash = 0; private squashV = 0;
  mode: 'anim' | 'rag' | 'getup' = 'anim'; private ragT = 0; private getupDur = 0.4; private init = false; private sticks: [number, number, number, number][] = []; ragSpin: [number, number, number] = [0, 0, 0];
  clip: Clip | null = null; clipT = 0; clipSpeed = 1; private clipW = 0; private hold = false; private fade: { v: Float32Array; m: Uint8Array; w: number; k: number } | null = null; clipName = '';
  /** springy offsets where the figure was struck: pelvis, belly, chest, head */
  private hits = new Float32Array(12); private hitV = new Float32Array(12);
  /** dodge roll: the tucked body tumbles once around an axis across the dash direction */
  private tum: { t: number; dur: number; dx: number; dz: number; turns: number } | null = null;
  tumble(dx: number, dz: number, dur: number, turns = 1) { const l = Math.hypot(dx, dz) || 1; this.tum = { t: 0, dur, dx: dx / l, dz: dz / l, turns }; }
  onStep: ((x: number, z: number, yaw: number, side: number, v: number) => void) | null = null; breathe = Math.random() * 6; spd = 0; two: number;

  constructor(readonly b: Body, readonly carry: Carry, chains: ChainDef[] = []) {
    this.idleP = poseVec(carry.idle); this.runP = poseVec(carry.run, this.idleP); this.airP = poseVec(carry.air ?? { rx: 0.4, ry: 0.05, rz: 0.1, lx: -0.42, ly: 0.08, lz: 0.05 }, this.idleP); this.chains = chains.map(c => new Chain(c)); this.two = carry.twoHand ?? 0;
    const s = b.s, L = (a: number, c: number, l: number, soft = 1) => this.sticks.push([a, c, l * s, soft]);
    L(J.PEL, J.CHE, b.spine); L(J.CHE, J.HED, b.neck + b.head); L(J.CHE, J.SHR, b.shW); L(J.CHE, J.SHL, b.shW); L(J.SHR, J.SHL, b.shW * 2); L(J.SHR, J.ELR, b.uarm); L(J.ELR, J.HAR, b.farm); L(J.SHL, J.ELL, b.uarm); L(J.ELL, J.HAL, b.farm); L(J.PEL, J.HIR, b.hipW); L(J.PEL, J.HIL, b.hipW); L(J.HIR, J.HIL, b.hipW * 2); L(J.HIR, J.KNR, b.thigh); L(J.KNR, J.FTR, b.shin); L(J.HIL, J.KNL, b.thigh); L(J.KNL, J.FTL, b.shin); L(J.FTR, J.TOR, b.foot); L(J.FTL, J.TOL, b.foot);
  }
  get height() { const b = this.b; return (b.hip + b.spine + b.neck + b.head * 2) * b.s + (b.float ?? 0); }

  play(c: Clip, speed = 1, name = '') {
    if (this.clip && this.clipW > 0.02) this.snapFade(0.09);
    this.clip = c; this.clipT = 0; this.clipSpeed = speed; this.clipW = 0; this.clipName = name; this.hold = false;
  }
  stop(k = 0.12) { if (this.clip) { this.snapFade(k); this.clip = null; this.clipName = ''; } }
  private snapFade(k: number) { const m = new Uint8Array(PK.length); for (const t of this.clip!.tracks) m[t.i] = 1; this.fade = { v: new Float32Array(this.act), m, w: this.clipW, k }; }

  /** World-space impulse at height h above the feet: the body folds where it was hit. */
  hitAt(h: number, ix: number, iy: number, iz: number) {
    const s = this.b.s, hs = [this.b.hip * s, (this.b.hip + this.b.spine * 0.5) * s, (this.b.hip + this.b.spine) * s, this.height - this.b.head * s];
    for (let i = 0; i < 4; i++) { const w = Math.exp(-Math.pow((h - hs[i]) / (0.32 * s), 2)) * (i === 0 ? 0.35 : 1); this.hitV[i * 3] += ix * w; this.hitV[i * 3 + 1] += iy * w; this.hitV[i * 3 + 2] += iz * w; }
    if (this.mode === 'rag') for (let i = 0; i < 18; i++) { const dy = this.cur[i * 3 + 1] - this.cur[1] - (h - this.b.hip * s); const w = Math.exp(-dy * dy * 6) * 0.02; this.old[i * 3] -= ix * w; this.old[i * 3 + 1] -= (iy + 2) * w; this.old[i * 3 + 2] -= iz * w; }
  }
  startRag(vx: number, vy: number, vz: number, spin: number) {
    if (this.mode !== 'rag') { this.old.set(this.cur); }
    this.mode = 'rag'; this.ragT = 0; const dt = 1 / 60; const l = Math.hypot(vx, vz) || 1; const ax = -vz / l, az = vx / l; // spin axis across the push direction
    for (let i = 0; i < 18; i++) { const k = i * 3, rx = this.cur[k] - this.cur[0], ry = this.cur[k + 1] - this.cur[1], rz = this.cur[k + 2] - this.cur[2]; const wx = ax * spin, wz = az * spin, wy = rand(-2, 2); this.old[k] = this.cur[k] - (vx + (wy * rz - wz * ry)) * dt; this.old[k + 1] = this.cur[k + 1] - (vy + (wz * rx - wx * rz)) * dt; this.old[k + 2] = this.cur[k + 2] - (vz + (wx * ry - wy * rx)) * dt; }
    this.clip = null; this.fade = null;
  }
  endRag(dur = 0.42) { if (this.mode === 'rag') { this.mode = 'getup'; this.ragT = 0; this.getupDur = dur; this.from.set(this.cur); this.init = false; } }
  land(v: number) { this.squashV -= Math.min(6, v * 0.45); }

  update(dt: number, m: Motion) {
    this.prev.set(this.cur); for (const c of this.chains) c.prev.set(c.cur);
    if (this.mode === 'rag') { this.simRag(dt, m); this.simChains(dt, m); return; }
    this.animate(dt, m);
    if (this.mode === 'getup') {
      this.ragT += dt; const t = clamp01(this.ragT / this.getupDur), w = smooth(t);
      for (let i = 0; i < NJ * 3; i++) this.cur[i] = lerp(this.from[i], this.cur[i], w);
      // push up through a crouch instead of sliding through the floor
      const up = Math.sin(t * Math.PI) * 0.1 * this.b.s; for (const j of [J.PEL, J.MID, J.CHE, J.HED]) this.cur[j * 3 + 1] += up; this.fixLengths(3);
      if (t >= 1) this.mode = 'anim';
    }
    if (!Number.isFinite(this.cur[0])) { this.init = false; this.cur.fill(0); }
    this.simChains(dt, m);
  }
  private fixLengths(it: number) { const c = this.cur; for (let k = 0; k < it; k++) for (const [a, b, l] of this.sticks) { const i = a * 3, j = b * 3; const dx = c[j] - c[i], dy = c[j + 1] - c[i + 1], dz = c[j + 2] - c[i + 2], d = Math.hypot(dx, dy, dz) || 1e-4, f = ((d - l) / d); c[j] -= dx * f; c[j + 1] -= dy * f; c[j + 2] -= dz * f; } }

  private sample(c: Clip, t: number) {
    for (const tr of c.tracks) {
      const n = tr.t.length; let v: number;
      if (t <= tr.t[0]) v = tr.v[0]; else if (t >= tr.t[n - 1]) v = tr.v[n - 1];
      else { let i = 1; while (tr.t[i] < t) i++; const u = (t - tr.t[i - 1]) / (tr.t[i] - tr.t[i - 1]); v = lerp(tr.v[i - 1], tr.v[i], ease[tr.e[i]](u)); }
      this.act[tr.i] = v;
    }
  }

  private animate(dt: number, m: Motion) {
    const b = this.b, s = b.s, st = this.carry.style, cur = this.cur, P = this.pose;
    const v = Math.hypot(m.vx, m.vz); this.spd = v; const run = smooth(v / (6.5 * Math.sqrt(s))); this.breathe += dt;
    if (!this.init) { this.init = true; this.pelYaw = m.yaw; this.gy = m.y; for (const [i, f] of this.feet.entries()) { const sd = i ? -1 : 1; const x = m.x - Math.cos(m.yaw) * 0.12 * sd * s, z = m.z + Math.sin(m.yaw) * 0.12 * sd * s; f.x = f.tx = x; f.z = f.tz = z; f.y = m.ground(x, z); f.stance = true; f.yaw = m.yaw; } this.lean[0] = this.lean[1] = 0; }
    this.moveW += ((v > 0.6 ? 1 : 0) - this.moveW) * damp(14, dt); this.airW += ((m.grounded ? 0 : 1) - this.airW) * damp(m.grounded ? 22 : 12, dt);
    // hips follow the walking direction, chest follows the aim
    let rel = 0; let back = 1; if (v > 0.6) { rel = wrapAngle(Math.atan2(m.vx, m.vz) - m.yaw); if (Math.abs(rel) > 1.95) { rel = wrapAngle(rel + Math.PI); back = -1; } }
    if (v > 0.6) this.pelYaw = angleLerp(this.pelYaw, m.yaw + clamp(rel, -1.25, 1.25), damp(16, dt)); else { const d = wrapAngle(m.yaw - this.pelYaw); if (Math.abs(d) > 0.5) this.pelYaw += (Math.abs(d) - 0.35) * Math.sign(d) * damp(14, dt); }
    // springy lean into acceleration and turns
    const ax = (m.vx - this.pv[0]) / dt, az = (m.vz - this.pv[1]) / dt; this.pv[0] = m.vx; this.pv[1] = m.vz;
    const tx = clamp(ax * 0.011, -0.42, 0.42) + m.vx * 0.012 * st.lean * 4 * 0.6, tz = clamp(az * 0.011, -0.42, 0.42) + m.vz * 0.012 * st.lean * 4 * 0.6;
    for (let i = 0; i < 2; i++) { const t = i ? tz : tx; this.leanV[i] += ((t - this.lean[i]) * 190 - this.leanV[i] * 21) * dt; this.lean[i] += this.leanV[i] * dt; }
    this.squashV += (-this.squash * 260 - this.squashV * 20) * dt; this.squash = clamp(this.squash + this.squashV * dt, -0.34, 0.12);
    for (let i = 0; i < 12; i++) { this.hitV[i] += (-this.hits[i] * 230 - this.hitV[i] * 15) * dt; this.hits[i] = clamp(this.hits[i] + this.hitV[i] * dt, -0.5 * s, 0.5 * s); }

    // ---- gait: phase advances with distance, stance feet stay nailed to the ground
    const stride = lerp(1.25, 3.5, clamp01(v / 9)) * st.stride * Math.pow(s, 0.75), reach = (b.thigh + b.shin) * s;
    const duty = v < 0.6 ? 1 : clamp((reach * 0.98) / stride, 0.26, 0.6); const cyc = v / stride;
    if (v > 0.6 && m.grounded) this.phase = (this.phase + cyc * dt) % 1;
    const dirx = v > 0.1 ? m.vx / v : 0, dirz = v > 0.1 ? m.vz / v : 0; const cp = Math.cos(this.pelYaw), sp = Math.sin(this.pelYaw);
    const hipY = b.hip * s; let footLow = Infinity;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], sd = i ? -1 : 1; const w = (0.115 - 0.05 * run) * s; const hx = m.x - cp * w * sd, hz = m.z + sp * w * sd; // spot under this hip
      if (!m.grounded) { // airborne: legs trail and tuck
        const tuck = clamp(m.vy * 0.03, -0.12, 0.16) + 0.16; const fx = hx + sp * (i ? 0.26 : -0.10) * s + (-m.vx * 0.018), fz = hz + cp * (i ? 0.26 : -0.10) * s + (-m.vz * 0.018), fy = m.y + (tuck + (i ? 0.22 : 0.0)) * s; const k = damp(18, dt); f.x = lerp(f.x, fx, k) + m.vx * dt * (1 - k); f.z = lerp(f.z, fz, k) + m.vz * dt * (1 - k); f.y = lerp(f.y, fy, k) + m.vy * dt * (1 - k); f.stance = false; f.k = 3; f.lift = 0.2; f.yaw = this.pelYaw; continue;
      }
      if (v > 0.6) {
        const ph = (this.phase + (i ? 0.5 : 0)) % 1; const inStance = ph < duty;
        if (inStance) {
          if (!f.stance) { f.stance = true; f.k = 0; const a = duty * stride * 0.5 * (1 - (ph / duty) * 2); const lx = hx + dirx * a, lz = hz + dirz * a; f.x = lx; f.z = lz; f.y = m.ground(lx, lz); f.yaw = this.pelYaw; this.onStep?.(lx, lz, f.yaw, i, v); }
        } else {
          if (f.k !== 1) { f.stance = false; f.k = 1; f.ox = f.x - m.x; f.oz = f.z - m.z; f.oy = f.y; }
          const u = (ph - duty) / (1 - duty), e = u < 1 ? smooth(u * 0.94 + 0.03) : 1; const a = duty * stride * 0.5; const lx = hx + dirx * a, lz = hz + dirz * a;
          f.x = lerp(m.x + f.ox, lx, e); f.z = lerp(m.z + f.oz, lz, e); const g = m.ground(f.x, f.z); const hgt = (0.09 + 0.40 * run * (back > 0 ? 1 : 0.55)) * st.lift * s; const arc = Math.sin(Math.PI * Math.pow(u, 0.72)) * hgt; f.y = lerp(Math.min(f.oy, g + 0.4 * s), g, Math.min(1, u * 2)) + arc; f.yaw = angleLerp(f.yaw, this.pelYaw, damp(20, dt)); f.lift = arc;
        }
        const dx = f.x - hx, dz = f.z - hz; if (f.stance && Math.hypot(dx, dz) > reach * 0.8) { f.stance = false; f.k = 1; f.ox = f.x - m.x; f.oz = f.z - m.z; f.oy = f.y; }
      } else { // standing: small corrective steps, one foot at a time
        const wx = m.x - cp * 0.14 * sd * s + sp * (i ? 0.13 : -0.07) * s, wz = m.z + sp * 0.14 * sd * s + cp * (i ? 0.13 : -0.07) * s; const o = this.feet[1 - i];
        if (f.stance) { f.lift = 0; const d = Math.hypot(f.x - wx, f.z - wz), dy = Math.abs(wrapAngle(f.yaw - this.pelYaw)); if ((d > 0.21 * s || dy > 0.65) && (o.stance || o.swing > 0.55)) { f.stance = false; f.k = 2; f.swing = 0; f.dur = 0.17; f.ox = f.x; f.oz = f.z; f.oy = f.y; } }
        else { if (f.k !== 2) { f.k = 2; f.swing = 0; f.dur = 0.15; f.ox = f.x; f.oz = f.z; f.oy = f.y; } f.swing += dt / f.dur; const u = clamp01(f.swing); const e = smooth(u); f.x = lerp(f.ox, wx, e); f.z = lerp(f.oz, wz, e); const g = m.ground(f.x, f.z); f.lift = Math.sin(u * Math.PI) * 0.12 * s; f.y = lerp(f.oy, g, e) + f.lift; f.yaw = angleLerp(f.yaw, this.pelYaw, e); if (u >= 1) { f.stance = true; f.k = 0; f.swing = 0; this.onStep?.(f.x, f.z, f.yaw, i, 1.5); } }
      }
      footLow = Math.min(footLow, f.stance ? f.y : m.ground(f.x, f.z));
    }
    this.gy = m.grounded ? lerp(this.gy, footLow === Infinity ? m.y : clamp(footLow, m.y - 0.45 * s, m.y + 0.1 * s), damp(16, dt)) : m.y;

    // ---- pose: carry -> run/air blend -> action clip on top
    const sw = Math.sin(this.phase * TAU) * back, arm = st.swing * run; const br = Math.sin(this.breathe * 2.1);
    for (let i = 0; i < PK.length; i++) P[i] = lerp(lerp(this.idleP[i], this.runP[i], this.moveW * Math.min(1, 0.35 + run)), this.airP[i], this.airW * 0.8);
    P[PI_.rz] -= sw * arm * 0.9; P[PI_.ry] += Math.abs(sw) * arm * 0.22; P[PI_.lz] += sw * arm * 0.9; P[PI_.ly] += Math.abs(sw) * arm * 0.22; P[PI_.twi] += sw * st.twist * run * -1; P[PI_.ry] += br * 0.012; P[PI_.ly] += br * 0.012; P[PI_.py] += br * 0.008 * (1 - run);
    if (this.fade) { this.fade.w -= dt / this.fade.k; if (this.fade.w <= 0) this.fade = null; else for (let i = 0; i < PK.length; i++) if (this.fade.m[i]) P[i] = lerp(P[i], this.fade.v[i], smooth(this.fade.w)); }
    if (this.clip) {
      const c = this.clip; this.clipT += dt * this.clipSpeed; if (c.loop) this.clipT %= c.dur; this.clipW = Math.min(1, this.clipW + dt / 0.05);
      let w = smooth(this.clipW); if (!c.loop && !this.hold) w *= clamp01((c.dur - this.clipT) / (c.out * Math.max(0.5, this.clipSpeed)));
      this.sample(c, this.clipT); for (const tr of c.tracks) P[tr.i] = lerp(P[tr.i], this.act[tr.i], w); if (!c.loop && this.clipT >= c.dur) { this.clip = null; this.clipName = ''; }
    }
    let tuA = 0, tuck = 0; if (this.tum) { const T = this.tum; T.t += dt; const u = T.t / T.dur; if (u >= 1) this.tum = null; else { tuA = smooth(u) * TAU * T.turns; tuck = Math.sin(Math.min(1, u * 1.08) * Math.PI); P[1] -= 0.26 * tuck; P[PI_.pit] += 1.15 * tuck; P[PI_.hp] += 0.6 * tuck; for (const [k, v2] of [['frx', 0.1], ['fry', 0.42], ['frz', 0.2], ['flx', -0.1], ['fly', 0.42], ['flz', 0.2]] as const) P[PI_[k]] = lerp(P[PI_[k]], v2, tuck); P[PI_.frw] = Math.max(P[PI_.frw], tuck); P[PI_.flw] = Math.max(P[PI_.flw], tuck); } }
    // ---- pelvis and spine
    const bob = this.moveW * (1 - this.airW) * st.bounce * run * (Math.cos((this.phase * 2 - duty) * TAU) * -0.045 - 0.035) * s;
    const cy = Math.cos(m.yaw + P[PI_.fy]), sy = Math.sin(m.yaw + P[PI_.fy]); const fwx = sy, fwz = cy, rtx = -cy, rtz = sy; // forward / right in aim space
    let px = m.x + (rtx * P[0] + fwx * P[2]) * s, pz = m.z + (rtz * P[0] + fwz * P[2]) * s, py = lerp(this.gy, m.y, this.airW) + hipY + P[1] * s + bob + this.squash * s + (b.float ?? 0) + (b.float ? Math.sin(this.breathe * 1.7) * 0.08 : 0);
    px -= this.lean[0] * 0.10 * s; pz -= this.lean[1] * 0.10 * s;
    const H = this.hits; px += H[0]; py += H[1] * 0.4; pz += H[2];
    const set = (j: number, x: number, y: number, z: number) => { cur[j * 3] = x; cur[j * 3 + 1] = y; cur[j * 3 + 2] = z; };
    // spine direction: hunch + action pitch along the aim + world-space lean
    const pitch = b.hunch + P[PI_.pit] + clamp(-m.pitch, -0.7, 0.7) * 0.22, roll = P[PI_.rol] + Math.sin(this.phase * TAU) * st.roll * run; const sn = Math.sin(pitch), cs = Math.cos(pitch), sr = Math.sin(roll);
    let dx = fwx * sn + rtx * sr + this.lean[0], dz = fwz * sn + rtz * sr + this.lean[1], dy = cs; { const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l; }
    const sl = b.spine * s; let chx = px + dx * sl + H[6], chy = py + dy * sl + H[7] * 0.5, chz = pz + dz * sl + H[8];
    const bend = 0.10 * pitch * sl; const mx = (px + chx) / 2 - fwx * bend + H[3] * 1.3, my = (py + chy) / 2 + H[4] * 0.3, mz = (pz + chz) / 2 - fwz * bend + H[5] * 1.3;
    // chest frame: up = spine, yaw = aim + twist
    const tw = P[PI_.twi], cyw = Math.cos(m.yaw + P[PI_.fy] + tw), syw = Math.sin(m.yaw + P[PI_.fy] + tw); let Fx = syw, Fz = cyw, Fy = 0; { const d = Fx * dx + Fz * dz; Fx -= dx * d; Fy -= dy * d; Fz -= dz * d; const l = Math.hypot(Fx, Fy, Fz) || 1; Fx /= l; Fy /= l; Fz /= l; }
    const Rx = Fy * dz - Fz * dy, Ry = Fz * dx - Fx * dz, Rz = Fx * dy - Fy * dx; // right = forward x up
    const shW = b.shW * s; set(J.PEL, px, py, pz); set(J.MID, mx, my, mz); set(J.CHE, chx, chy, chz); set(J.SHR, chx + Rx * shW, chy + Ry * shW - 0.03 * s, chz + Rz * shW); set(J.SHL, chx - Rx * shW, chy - Ry * shW - 0.03 * s, chz - Rz * shW); set(J.CFW, chx + Fx * 0.2, chy + Fy * 0.2, chz + Fz * 0.2);
    // head looks along the aim, eased by body pitch
    { const hy = m.yaw + P[PI_.fy] * 1 + P[PI_.hy], hp = -m.pitch * 0.55 + P[PI_.hp]; const nl = (b.neck + b.head) * s; const ux = dx * 0.6, uy = dy * 0.6 + 0.4, uz = dz * 0.6; const l = Math.hypot(ux, uy, uz); const hx = chx + (ux / l) * nl + H[9] * 1.4, hyy = chy + (uy / l) * nl + H[10] * 0.4, hz = chz + (uz / l) * nl + H[11] * 1.4; set(J.HED, hx, hyy, hz); const c = Math.cos(hp), q = Math.sin(hp); const fx = Math.sin(hy) * c, fz = Math.cos(hy) * c, fy = -q; set(J.HFW, hx + fx * 0.2, hyy + fy * 0.2, hz + fz * 0.2); const vx = ux / l * 0.7 + H[9] * 1.5, vy = uy / l, vz = uz / l * 0.7 + H[11] * 1.5; const dt2 = vx * fx + vy * fy + vz * fz; const ax2 = vx - fx * dt2, ay2 = vy - fy * dt2, az2 = vz - fz * dt2, l2 = Math.hypot(ax2, ay2, az2) || 1; set(J.HUP, hx + (ax2 / l2) * 0.2, hyy + (ay2 / l2) * 0.2, hz + (az2 / l2) * 0.2); }
    // arms. Hand offsets follow the chest frame, softened toward level so aiming stays readable
    const hand = (jS: number, jE: number, jH: number, x: number, y: number, z: number, swv: number, side: number) => {
      const k = s; let hx = chx + (Rx * x + dx * y + Fx * z) * k, hy = chy + (Ry * x + dy * y + Fy * z) * k, hz = chz + (Rz * x + dz * y + Fz * z) * k; const a = swv; // elbow pole: out and down by default
      const ox = Rx * side * (0.6 + a) - Fx * 0.5, oy = Ry * side * (0.6 + a) - 0.9 - Fy * 0.5, oz = Rz * side * (0.6 + a) - Fz * 0.5; this.ik(jS, jE, jH, hx, hy, hz, b.uarm * s, b.farm * s, ox, oy, oz);
    };
    hand(J.SHR, J.ELR, J.HAR, P[PI_.rx], P[PI_.ry], P[PI_.rz], P[PI_.er], 1);
    // weapon frame in aim space (independent of spine pitch, so cuts go where the mouse points)
    const wv = (jh: number, jt: number, x: number, y: number, z: number) => { const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; const cp2 = Math.cos(m.pitch * 0.8), sp2 = Math.sin(m.pitch * 0.8); const zz = z * cp2 - y * sp2, yy = y * cp2 + z * sp2; const Frx = syw, Frz = cyw, Rrx = -cyw, Rrz = syw; const ex = Rrx * x + Frx * zz, ez = Rrz * x + Frz * zz; const o = jh * 3; set(jt, cur[o] + ex, cur[o + 1] + yy, cur[o + 2] + ez); };
    wv(J.HAR, J.WTR, P[PI_.wx], P[PI_.wy], P[PI_.wz]); wv(J.HAR, J.WER, P[PI_.ux], P[PI_.uy], P[PI_.uz]);
    hand(J.SHL, J.ELL, J.HAL, P[PI_.lx], P[PI_.ly], P[PI_.lz], P[PI_.el], -1);
    const grip = this.two ? 1 - clamp01(P[PI_.grip]) : 0;
    if (grip > 0.01) { const o = J.HAR * 3, t = J.WTR * 3, l = J.HAL * 3, k = this.two * s; const g = (q: number) => lerp(cur[l + q], cur[o + q] + (cur[t + q] - cur[o + q]) * k, grip); this.ik(J.SHL, J.ELL, J.HAL, g(0), g(1), g(2), b.uarm * s, b.farm * s, -Rx * 0.7 - Fx * 0.2, -0.9, -Rz * 0.7 - Fz * 0.2); }
    wv(J.HAL, J.WTL, P[PI_.vx], P[PI_.vy], P[PI_.vz]);
    // legs
    const pyw = this.pelYaw + P[PI_.fy], cpw = Math.cos(pyw), spw = Math.sin(pyw), hw = b.hipW * s; set(J.PFW, px + spw * 0.2, py, pz + cpw * 0.2);
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], sd = i ? -1 : 1, jh = i ? J.HIL : J.HIR, jk = i ? J.KNL : J.KNR, jf = i ? J.FTL : J.FTR, jt = i ? J.TOL : J.TOR; set(jh, px - cpw * hw * sd, py - 0.01 * s, pz + spw * hw * sd);
      const wi = i ? PI_.flw : PI_.frw, w = clamp01(P[wi]); const ox = P[wi - 3], oy = P[wi - 2], oz = P[wi - 1]; let fx = f.x, fy = f.y, fz = f.z;
      if (w > 0) { fx = lerp(fx, m.x + (rtx * ox + fwx * oz) * s, w); fy = lerp(fy, m.y + oy * s + (b.float ?? 0), w); fz = lerp(fz, m.z + (rtz * ox + fwz * oz) * s, w); }
      const heel = f.stance && v > 1.5 ? clamp01(((fx - px) * -dirx + (fz - pz) * -dirz) / (0.5 * s)) * 0.11 * s : 0; const ankle = 0.035 * s + heel;
      this.ik(jh, jk, jf, fx, fy + ankle, fz, b.thigh * s, b.shin * s, spw * 1.0, 0.25, cpw * 1.0); const toeDown = f.stance ? heel : f.lift * 0.35; const cf = Math.cos(f.yaw + P[PI_.fy]), sf = Math.sin(f.yaw + P[PI_.fy]); const o = jf * 3, fl = b.foot * s; const ty = clamp(-toeDown * 0.9, -fl * 0.9, fl * 0.4), hf = Math.sqrt(Math.max(0.01, fl * fl - ty * ty)); set(jt, cur[o] + sf * hf, cur[o + 1] + ty - 0.005, cur[o + 2] + cf * hf);
    }
    if (tuA && this.tum) this.spin(px, py - 0.02 * s, pz, tuA, 0, -this.tum.dz, this.tum.dx, 0, 0);
    // whole-body tumble for flips
    const fp = P[PI_.fp], fr = P[PI_.fr]; if (Math.abs(fp) > 0.001 || Math.abs(fr) > 0.001) this.spin(px, py + 0.1 * s, pz, fp, fr, rtx, rtz, fwx, fwz);
  }
  private spin(cx: number, cy: number, cz: number, a: number, r: number, rx: number, rz: number, fx: number, fz: number) {
    const c = this.cur; // rotate about the right axis, then the forward axis (Rodrigues)
    const rot = (k: number, ux: number, uz: number, an: number) => { const co = Math.cos(an), si = Math.sin(an); const x = c[k] - cx, y = c[k + 1] - cy, z = c[k + 2] - cz; const d = ux * x + uz * z; c[k] = cx + x * co + (0 * z - uz * y) * si * 1 + ux * d * (1 - co); c[k + 1] = cy + y * co + (uz * x - ux * z) * si; c[k + 2] = cz + z * co + (ux * y) * si + uz * d * (1 - co); };
    for (let i = 0; i < NJ; i++) { if (a) rot(i * 3, -rx, -rz, a); if (r) rot(i * 3, fx, fz, r); }
  }

  /** Two-bone IK from joint a to a target; writes middle and end joints. */
  private ik(ja: number, jm: number, je: number, tx: number, ty: number, tz: number, l1: number, l2: number, px: number, py: number, pz: number) {
    const c = this.cur, a = ja * 3; const ax = c[a], ay = c[a + 1], az = c[a + 2]; let dx = tx - ax, dy = ty - ay, dz = tz - az; let d = Math.hypot(dx, dy, dz) || 1e-4; const mx = (l1 + l2) * 0.998, mn = Math.abs(l1 - l2) + 0.02; const dd = clamp(d, mn, mx); dx /= d; dy /= d; dz /= d; const ex = ax + dx * dd, ey = ay + dy * dd, ez = az + dz * dd; const q = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), h = Math.sqrt(Math.max(0, l1 * l1 - q * q));
    const pd = px * dx + py * dy + pz * dz; let ox = px - dx * pd, oy = py - dy * pd, oz = pz - dz * pd; const ol = Math.hypot(ox, oy, oz) || 1e-4; ox /= ol; oy /= ol; oz /= ol;
    const m = jm * 3, e = je * 3; c[m] = ax + dx * q + ox * h; c[m + 1] = ay + dy * q + oy * h; c[m + 2] = az + dz * q + oz * h; c[e] = ex; c[e + 1] = ey; c[e + 2] = ez;
  }

  private simRag(dt: number, m: Motion) {
    const c = this.cur, o = this.old, s = this.b.s; this.ragT += dt; const g = 24 * dt * dt; this.clip = null;
    const pin = m.y + (m.grounded ? 0.14 * s : 0.62 * s); // pelvis is carried by the simulated body
    for (let i = 0; i < 18; i++) { if (i === J.MID) continue; const k = i * 3; const vx = (c[k] - o[k]) * 0.985, vy = (c[k + 1] - o[k + 1]) * 0.985, vz = (c[k + 2] - o[k + 2]) * 0.985; o[k] = c[k]; o[k + 1] = c[k + 1]; o[k + 2] = c[k + 2]; c[k] += clamp(vx, -0.5, 0.5); c[k + 1] += clamp(vy, -0.5, 0.5) - g; c[k + 2] += clamp(vz, -0.5, 0.5); }
    const pk = damp(m.grounded ? 14 : 30, dt); c[0] = lerp(c[0], m.x, pk); c[1] = lerp(c[1], pin, pk); c[2] = lerp(c[2], m.z, pk);
    for (let it = 0; it < 5; it++) {
      for (const [a, b, l] of this.sticks) { const i = a * 3, j = b * 3; const dx = c[j] - c[i], dy = c[j + 1] - c[i + 1], dz = c[j + 2] - c[i + 2], d = Math.hypot(dx, dy, dz) || 1e-4; const wa = a === J.PEL ? 0.1 : 0.5, f = (d - l) / d; c[i] += dx * f * wa; c[i + 1] += dy * f * wa; c[i + 2] += dz * f * wa; c[j] -= dx * f * (1 - wa); c[j + 1] -= dy * f * (1 - wa); c[j + 2] -= dz * f * (1 - wa); }
      for (const [a, b, l] of [[J.HED, J.PEL, 0.5], [J.FTR, J.HIR, 0.42], [J.FTL, J.HIL, 0.42], [J.KNR, J.KNL, 0.16], [J.FTR, J.FTL, 0.2], [J.HAR, J.HAL, 0.2], [J.HAR, J.CHE, 0.25], [J.HAL, J.CHE, 0.25], [J.KNR, J.CHE, 0.34], [J.KNL, J.CHE, 0.34]] as const) { const i = a * 3, j = b * 3, L = l * s; const dx = c[j] - c[i], dy = c[j + 1] - c[i + 1], dz = c[j + 2] - c[i + 2], d = Math.hypot(dx, dy, dz) || 1e-4; if (d < L) { const f = ((d - L) / d) * 0.5; c[i] += dx * f; c[i + 1] += dy * f; c[i + 2] += dz * f; c[j] -= dx * f; c[j + 1] -= dy * f; c[j + 2] -= dz * f; } }
      for (let i = 0; i < 18; i++) { const k = i * 3; const gy = m.ground(c[k], c[k + 2]) + (i === J.HED ? this.b.head * s : 0.05 * s); if (c[k + 1] < gy) { c[k + 1] = gy; o[k] = lerp(o[k], c[k], 0.4); o[k + 2] = lerp(o[k + 2], c[k + 2], 0.4); } }
    }
    this.derive();
  }
  /** Rebuild helper points (weapon, facing) from the loose ragdoll joints. */
  private derive() {
    const c = this.cur; const v = (a: number, b: number) => { const i = a * 3, j = b * 3, x = c[j] - c[i], y = c[j + 1] - c[i + 1], z = c[j + 2] - c[i + 2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }; const set = (j: number, b: number, q: number[], k: number) => { c[j * 3] = c[b * 3] + q[0] * k; c[j * 3 + 1] = c[b * 3 + 1] + q[1] * k; c[j * 3 + 2] = c[b * 3 + 2] + q[2] * k; };
    const up = v(J.PEL, J.CHE), rt = v(J.SHL, J.SHR); const f = [up[1] * rt[2] - up[2] * rt[1], up[2] * rt[0] - up[0] * rt[2], up[0] * rt[1] - up[1] * rt[0]]; const hu = v(J.CHE, J.HED); set(J.CFW, J.CHE, f, 0.2); set(J.HFW, J.HED, f, 0.2); set(J.HUP, J.HED, hu, 0.2); set(J.PFW, J.PEL, f, 0.2);
    for (let q = 0; q < 3; q++) c[J.MID * 3 + q] = (c[J.PEL * 3 + q] + c[J.CHE * 3 + q]) / 2 - f[q] * 0.03; const ar = v(J.ELR, J.HAR), al = v(J.ELL, J.HAL); set(J.WTR, J.HAR, ar, 1); set(J.WER, J.HAR, f, 1); set(J.WTL, J.HAL, al, 1);
  }

  private anchor(c: Chain, o: [number, number, number], r: [number, number, number]) {
    const p = this.cur, s = this.b.s, d = c.d; const head = d.at === 'head' || d.at === 'crown'; const pel = d.at === 'pelvis'; const j = head ? J.HED : pel ? J.PEL : J.CHE; const k = j * 3;
    let fx: number, fy: number, fz: number, ux: number, uy: number, uz: number;
    if (head) { fx = (p[J.HFW * 3] - p[k]) * 5; fy = (p[J.HFW * 3 + 1] - p[k + 1]) * 5; fz = (p[J.HFW * 3 + 2] - p[k + 2]) * 5; ux = (p[J.HUP * 3] - p[k]) * 5; uy = (p[J.HUP * 3 + 1] - p[k + 1]) * 5; uz = (p[J.HUP * 3 + 2] - p[k + 2]) * 5; }
    else { const q = (pel ? J.PFW : J.CFW) * 3; fx = (p[q] - p[k]) * 5; fy = (p[q + 1] - p[k + 1]) * 5; fz = (p[q + 2] - p[k + 2]) * 5; ux = p[6] - p[0]; uy = p[7] - p[1]; uz = p[8] - p[2]; const l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l; }
    const rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux; const [a, b, e] = d.off; o[0] = p[k] + (rx * a + ux * b + fx * e) * s; o[1] = p[k + 1] + (ry * a + uy * b + fy * e) * s; o[2] = p[k + 2] + (rz * a + uz * b + fz * e) * s; const [m, n, w] = d.rest; r[0] = rx * m + ux * n + fx * w; r[1] = ry * m + uy * n + fy * w; r[2] = rz * m + uz * n + fz * w;
  }
  private simChains(dt: number, m: Motion) {
    const a: [number, number, number] = [0, 0, 0], r: [number, number, number] = [0, 0, 0], s = this.b.s;
    for (const c of this.chains) {
      const d = c.d, p = c.cur, o = c.old, seg = d.seg * s; this.anchor(c, a, r);
      if (!c.ready || Math.hypot(p[0] - a[0], p[2] - a[2]) > 4) { for (let i = 0; i < d.n; i++) for (let q = 0; q < 3; q++) p[i * 3 + q] = o[i * 3 + q] = c.prev[i * 3 + q] = a[q] + r[q] * seg * i; c.ready = true; }
      p[0] = a[0]; p[1] = a[1]; p[2] = a[2]; const g = d.grav * dt * dt; const t = m.time, wv = d.wave ?? 0;
      for (let i = 1; i < d.n; i++) { const k = i * 3; for (let q = 0; q < 3; q++) { const v = clamp(p[k + q] - o[k + q], -0.45, 0.45) * (1 - d.drag); o[k + q] = p[k + q]; p[k + q] += v; } p[k + 1] -= g; const ph = t * 3.2 + (d.phase ?? 0) - i * 0.55; p[k] += (Math.sin(ph) * wv + m.wind * 0.6) * dt * dt * 9; p[k + 2] += (Math.cos(ph * 0.83) * wv + m.wind * 0.25) * dt * dt * 9; p[k + 1] += Math.sin(ph * 1.21) * wv * dt * dt * 7;
        // ease toward the drawn rest shape
        const st = d.stiff * Math.pow(1 - i / d.n, 0.7), cu = (d.curl ?? 0) * i; p[k] += (p[k - 3] + r[0] * seg - p[k]) * st; p[k + 1] += (p[k - 2] + (r[1] + cu) * seg - p[k + 1]) * st; p[k + 2] += (p[k - 1] + r[2] * seg - p[k + 2]) * st; }
      for (let it = 0; it < 3; it++) for (let i = 1; i < d.n; i++) { const k = i * 3, dx = p[k] - p[k - 3], dy = p[k + 1] - p[k - 2], dz = p[k + 2] - p[k - 1], l = Math.hypot(dx, dy, dz) || 1e-4, f = (l - seg) / l, w = i === 1 ? 1 : 0.6; p[k] -= dx * f * w; p[k + 1] -= dy * f * w; p[k + 2] -= dz * f * w; if (i > 1) { p[k - 3] += dx * f * (1 - w); p[k - 2] += dy * f * (1 - w); p[k - 1] += dz * f * (1 - w); } }
      for (let i = 1; i < d.n; i++) { const k = i * 3, gy = m.ground(p[k], p[k + 2]) + 0.05; if (p[k + 1] < gy) { p[k + 1] = gy; } }
    }
  }
  teleport(dx: number, dy: number, dz: number, keepChains = true) { const mv = (a: Float32Array) => { for (let i = 0; i < a.length; i += 3) { a[i] += dx; a[i + 1] += dy; a[i + 2] += dz; } }; mv(this.cur); mv(this.prev); mv(this.old); for (const f of this.feet) { f.x += dx; f.y += dy; f.z += dz; f.tx += dx; f.tz += dz; if (f.k === 2) { f.ox += dx; f.oz += dz; f.oy += dy; } } this.gy += dy; if (keepChains) for (const c of this.chains) { mv(c.cur); mv(c.prev); mv(c.old); } }
  reset() { this.init = false; this.mode = 'anim'; this.clip = null; this.fade = null; this.hits.fill(0); this.hitV.fill(0); for (const c of this.chains) c.ready = false; }
  interp(a: number) { const o = this.out, p = this.prev, c = this.cur; for (let i = 0; i < o.length; i++) o[i] = p[i] + (c[i] - p[i]) * a; for (const h of this.chains) for (let i = 0; i < h.out.length; i++) h.out[i] = h.prev[i] + (h.cur[i] - h.prev[i]) * a; return o; }
  sync() { this.prev.set(this.cur); for (const c of this.chains) c.prev.set(c.cur); }
}
