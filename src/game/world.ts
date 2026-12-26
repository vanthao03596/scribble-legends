// The arena: walkable heights, solid colliders, breakable sections with a support graph, falling pieces and navigation.
import { HeightField } from '../render/scenery';
import { StaticWorld, type Prim, primQuat } from '../render/geo';
import type { Ink } from '../render/draw';
import { clamp, qAxis, qMul, qNorm, qRot, rand, V3, type Quat, type RGB, mixRGB } from '../core/math';

export type Matter = 'stone' | 'wood' | 'metal' | 'leaf' | 'ice' | 'crystal' | 'cloth';
export interface Collider { x: number; z: number; hx: number; hz: number; c: number; s: number; r: number; y0: number; y1: number; sec: Section | null; solid: boolean; mark: number; dead: boolean }
export interface Section {
  id: number; prims: Prim[]; x: number; y: number; z: number; size: number; hp: number; max: number; matter: Matter; heavyOnly: boolean; cols: Collider[]; below: Section[]; above: Section[]; need: number;
  topple: boolean; gone: boolean; owner?: number; shake: number; tag?: string; light?: number; onBreak?: () => void;
}
interface Falling { sec: Section; x: number; y: number; z: number; vx: number; vy: number; vz: number; q: Quat; w: V3; t: number; topple: boolean; ang: number; av: number; dir: number; base: number; done: boolean; dmg: number }
interface Debris { x: number; y: number; z: number; vx: number; vy: number; vz: number; q: Quat; ax: V3; av: number; sx: number; sy: number; sz: number; c: RGB; g: 'box' | 'rock'; life: number; max: number; rest: boolean; pat: number }

export interface WorldHooks {
  crush(x: number, y: number, z: number, r: number, dmg: number, sec: Section): void; sound(name: string, x: number, y: number, z: number, v?: number): void; dust(x: number, y: number, z: number, r: number, c: RGB): void; shake(x: number, z: number, k: number): void;
}
const HC = 8, HN = 42; // spatial hash
export const NC = 2, NN = 160; // navigation grid
export interface Pickup { kind: 'plant' | 'box' | 'ink'; x: number; y: number; z: number; ready: boolean; t: number; respawn: number; id: number }

export class World {
  hf = new HeightField(); stat: StaticWorld; sections: Section[] = []; private cells: Collider[][] = Array.from({ length: HN * HN }, () => []); private mark = 1;
  falling: Falling[] = []; debris: Debris[] = []; nav = new Uint8Array(NN * NN); private navCost = new Uint8Array(NN * NN); grassMask = new Uint8Array(320 * 320); bounds = { x0: -146, z0: -146, x1: 146, z1: 146 }; pickups: Pickup[] = []; abyss = false; hooks: WorldHooks | null = null; water = -99;
  constructor(mat: ConstructorParameters<typeof StaticWorld>[0]) { this.stat = new StaticWorld(mat); }

  /** On abyss maps anything well below the deck counts as empty air, so nobody can stand on the cliff face. */
  deck: ((z: number) => number) | null = null;
  ground = (x: number, z: number) => { const h = this.hf.at(x, z); return this.deck && h < this.deck(z) ? -60 : h; };
  private ci(v: number) { return clamp(Math.floor((v + 168) / HC), 0, HN - 1); }
  addCollider(c: Omit<Collider, 'mark' | 'dead'>): Collider {
    const k = c as Collider; k.mark = 0; k.dead = false; const e = k.r || Math.hypot(k.hx, k.hz);
    for (let i = this.ci(k.x - e); i <= this.ci(k.x + e); i++) for (let j = this.ci(k.z - e); j <= this.ci(k.z + e); j++) this.cells[j * HN + i].push(k); return k;
  }
  box(x: number, z: number, sx: number, sz: number, yaw: number, y0: number, y1: number, sec: Section | null = null, solid = true) { return this.addCollider({ x, z, hx: sx / 2, hz: sz / 2, c: Math.cos(yaw), s: Math.sin(yaw), r: 0, y0, y1, sec, solid }); }
  cyl(x: number, z: number, r: number, y0: number, y1: number, sec: Section | null = null, solid = true) { return this.addCollider({ x, z, hx: 0, hz: 0, c: 1, s: 0, r, y0, y1, sec, solid }); }
  private near(x: number, z: number, r: number, f: (c: Collider) => void) { const m = ++this.mark; for (let j = this.ci(z - r); j <= this.ci(z + r); j++) for (let i = this.ci(x - r); i <= this.ci(x + r); i++) for (const c of this.cells[j * HN + i]) if (!c.dead && c.mark !== m) { c.mark = m; f(c); } }

  /** A piece of scenery that can be knocked out. `below` are the sections that carry it. */
  section(prims: Prim[], o: { hp?: number; matter?: Matter; heavy?: boolean; below?: Section[]; need?: number; topple?: boolean; col?: 'auto' | 'none' | { r: number; h?: number }; tag?: string; id?: number; light?: number; solid?: number } = {}): Section {
    let x = 0, y = 0, z = 0, w = 0; for (const p of prims) { const v = p.sx * p.sy * p.sz; x += p.x * v; y += p.y * v; z += p.z * v; w += v; } x /= w; y /= w; z /= w; let size = 0; for (const p of prims) size = Math.max(size, Math.hypot(p.x - x, p.y - y, p.z - z) + Math.max(p.sx, p.sy, p.sz) * 0.5);
    const s: Section = { id: this.sections.length, prims, x, y, z, size, hp: o.hp ?? 200, max: o.hp ?? 200, matter: o.matter ?? 'stone', heavyOnly: o.heavy ?? (o.matter ?? 'stone') === 'stone', cols: [], below: o.below ?? [], above: [], need: o.need ?? 0.5, topple: !!o.topple, gone: false, shake: 0, tag: o.tag, light: o.light };
    for (const b of s.below) b.above.push(s); this.sections.push(s); this.stat.add(prims, s.id, o.id ?? 0);
    if (o.col !== 'none') { if (typeof o.col === 'object') s.cols.push(this.cyl(x, z, o.col.r, y - size, y - size + (o.col.h ?? size * 2), s)); else for (const p of o.solid === undefined ? prims : prims.slice(0, o.solid)) { if (Math.min(p.sx, p.sz) < 0.25 && p.sy < 0.8) continue; const q = p.yaw ?? 0; if (p.g === 'cyl' || p.g === 'cone' || p.g === 'cyl6' || p.g === 'rock' || p.g === 'blob' || p.g === 'dome' || p.g === 'sphere') s.cols.push(this.cyl(p.x, p.z, Math.min(p.sx, p.sz) * (p.g === 'rock' ? 0.46 : 0.5), p.y - p.sy / 2, p.y + p.sy / 2, s)); else s.cols.push(this.box(p.x, p.z, p.sx, p.sz, q, p.y - p.sy / 2, p.y + p.sy / 2, s)); } }
    return s;
  }
  /** Indestructible scenery. */
  fixed(prims: Prim[], col: 'none' | 'auto' = 'none', id = 0) { this.stat.add(prims, -1, id); if (col === 'auto') for (const p of prims) { if (p.g === 'box' || p.g === 'wedge' || p.g === 'frus' || p.g === 'pyr') this.box(p.x, p.z, p.sx, p.sz, p.yaw ?? 0, p.y - p.sy / 2, p.y + p.sy / 2); else this.cyl(p.x, p.z, Math.min(p.sx, p.sz) * (p.g === 'rock' ? 0.45 : 0.5), p.y - p.sy / 2, p.y + p.sy / 2); } }

  finalize() { this.hf.upload(); this.stat.finalize(); this.rebuildNav(0, 0, NN - 1, NN - 1); }
  rebuildNav(i0: number, j0: number, i1: number, j1: number) {
    const B = this.bounds; i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(NN - 1, i1); j1 = Math.min(NN - 1, j1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.5) * NC - 160, z = (j + 0.5) * NC - 160, k = j * NN + i; let bad = x < B.x0 || z < B.z0 || x > B.x1 || z > B.z1; const h = this.ground(x, z);
      if (!bad) { const e = 1.0; const hx = Math.abs(this.ground(x + e, z) - this.ground(x - e, z)), hz = Math.abs(this.ground(x, z + e) - this.ground(x, z - e)); if (h < -20 || hx > 2.6 || hz > 2.6) bad = true; }
      if (!bad) this.near(x, z, 1.2, c => { if (bad || c.y1 < h + 0.55 || c.y0 > h + 1.7) return; if (this.cover(c, x, z, 0.62)) bad = true; });
      this.nav[k] = bad ? 1 : 0;
    }
    for (let j = Math.max(1, j0 - 1); j <= Math.min(NN - 2, j1 + 1); j++) for (let i = Math.max(1, i0 - 1); i <= Math.min(NN - 2, i1 + 1); i++) { const k = j * NN + i; let n = 0; for (const d of [-1, 1, -NN, NN, -NN - 1, -NN + 1, NN - 1, NN + 1]) n += this.nav[k + d]; this.navCost[k] = n; }
  }
  private cover(c: Collider, x: number, z: number, r: number) { if (c.r) return Math.hypot(x - c.x, z - c.z) < c.r + r; const dx = x - c.x, dz = z - c.z; const lx = Math.abs(c.c * dx - c.s * dz) - c.hx, lz = Math.abs(c.s * dx + c.c * dz) - c.hz; return Math.max(lx, lz) < r; }

  /** Push a standing body out of walls. Low obstacles become steps. Returns floor height below the feet. */
  resolve(p: { x: number; y: number; z: number }, r: number, h: number, step = 0.5): number {
    let floor = this.ground(p.x, p.z);
    for (let it = 0; it < 2; it++) this.near(p.x, p.z, r + 0.2, c => {
      if (c.y0 > p.y + h || c.y1 <= p.y - 3) return;
      if (c.y1 <= p.y + step) { if (this.cover(c, p.x, p.z, r * 0.35)) floor = Math.max(floor, c.y1); return; }
      if (c.y0 > p.y + h * 0.9) return;
      if (c.r) { const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + r; if (d < m) { const k = d > 1e-4 ? (m - d) / d : 1; p.x += dx * k || 0.01; p.z += dz * k; } return; }
      const dx = p.x - c.x, dz = p.z - c.z; let lx = c.c * dx - c.s * dz, lz = c.s * dx + c.c * dz; const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz); let ox = lx - qx, oz = lz - qz; const d = Math.hypot(ox, oz);
      if (d >= r) return; if (d < 1e-5) { const ex = c.hx - Math.abs(lx), ez = c.hz - Math.abs(lz); if (ex < ez) { ox = (ex + r) * Math.sign(lx || 1); oz = 0; } else { oz = (ez + r) * Math.sign(lz || 1); ox = 0; } } else { const k = (r - d) / d; ox *= k; oz *= k; }
      p.x += c.c * ox + c.s * oz; p.z += -c.s * ox + c.c * oz;
    });
    const B = this.bounds; p.x = clamp(p.x, B.x0, B.x1); p.z = clamp(p.z, B.z0, B.z1); return floor;
  }
  /** First solid hit along a segment; returns fraction or null. */
  cast(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r = 0.1, ignore?: (c: Collider) => boolean): { t: number; col: Collider } | null {
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dz); let best = 1.0001, hit: Collider | null = null; const n = Math.max(1, Math.ceil(L / 6));
    for (let i = 0; i <= n && hit === null; i++) { const x = ax + (dx * i) / n, z = az + (dz * i) / n; this.near(x, z, 4.2 + r, c => { if (!c.solid || ignore?.(c)) return; const t = this.rayCol(c, ax, ay, az, dx, dy, dz, r); if (t !== null && t < best) { best = t; hit = c; } }); }
    return hit ? { t: best, col: hit } : null;
  }
  private rayCol(c: Collider, ax: number, ay: number, az: number, dx: number, dy: number, dz: number, r: number): number | null {
    let t0 = 0, t1 = 1;
    if (c.r) { const ox = ax - c.x, oz = az - c.z, R = c.r + r, a = dx * dx + dz * dz, b = ox * dx + oz * dz, q = ox * ox + oz * oz - R * R; if (a < 1e-9) { if (q > 0) return null; } else { const D = b * b - a * q; if (D < 0) return null; const s = Math.sqrt(D); t0 = Math.max(t0, (-b - s) / a); t1 = Math.min(t1, (-b + s) / a); } }
    else { const px = ax - c.x, pz = az - c.z; const ox = c.c * px - c.s * pz, oz = c.s * px + c.c * pz, ux = c.c * dx - c.s * dz, uz = c.s * dx + c.c * dz; for (const [o, u, h] of [[ox, ux, c.hx + r], [oz, uz, c.hz + r]]) { if (Math.abs(u) < 1e-9) { if (Math.abs(o) > h) return null; } else { let a = (-h - o) / u, b = (h - o) / u; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } } }
    const y0 = c.y0 - r, y1 = c.y1 + r; if (Math.abs(dy) < 1e-9) { if (ay < y0 || ay > y1) return null; } else { let a = (y0 - ay) / dy, b = (y1 - ay) / dy; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } return t0 <= t1 ? t0 : null;
  }
  los(ax: number, az: number, bx: number, bz: number, ha = 1.4, hb = 1.2) { return !this.cast(ax, this.ground(ax, az) + ha, az, bx, this.ground(bx, bz) + hb, bz, 0.02, c => c.sec?.matter === 'leaf' || c.y1 - c.y0 < 1); }
  /** Camera ray: how far can we go before a wall or the ground gets in the way. */
  camRay(ax: number, ay: number, az: number, bx: number, by: number, bz: number) { const h = this.cast(ax, ay, az, bx, by, bz, 0.25, c => c.sec?.matter === 'leaf' || (c.r > 0 && c.r < 0.5)); let t = h ? Math.max(0.08, h.t - 0.02) : 1; for (let i = 1; i <= 10; i++) { const k = i / 10; if (k > t) break; if (ay + (by - ay) * k < this.ground(ax + (bx - ax) * k, az + (bz - az) * k) + 0.35) { t = Math.max(0.1, k - 0.1); break; } } return t; }

  grassAt(x: number, z: number) { const i = Math.floor(x + 160), j = Math.floor(z + 160); return i < 0 || j < 0 || i >= 320 || j >= 320 ? 0 : this.grassMask[j * 320 + i]; }
  private ni(v: number) { return clamp(Math.floor((v + 160) / NC), 0, NN - 1); }
  walkable(x: number, z: number) { return !this.nav[this.ni(z) * NN + this.ni(x)]; }
  /** Straight walk without touching blocked cells. */
  clearWalk(ax: number, az: number, bx: number, bz: number) { const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.9); for (let i = 0; i <= n; i++) if (this.nav[this.ni(az + ((bz - az) * i) / n) * NN + this.ni(ax + ((bx - ax) * i) / n)]) return false; return true; }
  freeNear(x: number, z: number, max = 14): { x: number; z: number } { if (this.walkable(x, z)) return { x, z }; for (let r = 1.5; r < max; r += 1.5) for (let a = 0; a < 12; a++) { const q = (a / 12) * Math.PI * 2, X = x + Math.cos(q) * r, Z = z + Math.sin(q) * r; if (this.walkable(X, Z)) return { x: X, z: Z }; } return { x, z }; }
  private gS = new Float32Array(NN * NN); private came = new Int32Array(NN * NN); private seen = new Uint32Array(NN * NN); private run = 0; private heap = new Int32Array(NN * NN); private hf2 = new Float32Array(NN * NN);
  path(ax: number, az: number, bx: number, bz: number, limit = 9000): { x: number; z: number }[] | null {
    const a = this.freeNear(ax, az), b = this.freeNear(bx, bz); if (this.clearWalk(a.x, a.z, b.x, b.z)) return [b]; const s = this.ni(a.z) * NN + this.ni(a.x), g = this.ni(b.z) * NN + this.ni(b.x), gi = g % NN, gj = (g / NN) | 0; const run = ++this.run; const H = this.heap, F = this.hf2; let n = 0;
    const push = (k: number, f: number) => { let i = n++; F[k] = f; while (i > 0) { const p = (i - 1) >> 1; if (F[H[p]] <= f) break; H[i] = H[p]; i = p; } H[i] = k; }; const pop = () => { const r = H[0], k = H[--n], f = F[k]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && F[H[c + 1]] < F[H[c]]) c++; if (F[H[c]] >= f) break; H[i] = H[c]; i = c; } H[i] = k; return r; };
    const h = (k: number) => { const dx = Math.abs((k % NN) - gi), dz = Math.abs(((k / NN) | 0) - gj); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); }; this.gS[s] = 0; this.seen[s] = run; this.came[s] = -1; push(s, h(s)); let it = 0, best = s, bh = h(s);
    while (n && it++ < limit) { const k = pop(); if (k === g) { best = g; break; } const i = k % NN, j = (k / NN) | 0, q = this.gS[k]; const hk = h(k); if (hk < bh) { bh = hk; best = k; } for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const x = i + di, y = j + dj; if (x < 0 || y < 0 || x >= NN || y >= NN) continue; const m = y * NN + x; if (this.nav[m]) continue; if (di && dj && (this.nav[j * NN + x] || this.nav[y * NN + i])) continue; const c = q + (di && dj ? 1.414 : 1) * (1 + this.navCost[m] * 0.09); if (this.seen[m] !== run || c < this.gS[m] - 1e-4) { this.seen[m] = run; this.gS[m] = c; this.came[m] = k; push(m, c + h(m)); } } }
    if (best !== g && bh > 3) return null; const pts: { x: number; z: number }[] = []; for (let k = best; k !== -1; k = this.came[k]) pts.push({ x: ((k % NN) + 0.5) * NC - 160, z: (((k / NN) | 0) + 0.5) * NC - 160 }); pts.reverse(); const out: { x: number; z: number }[] = []; let i = 0; while (i < pts.length - 1) { let j = Math.min(pts.length - 1, i + 14); while (j > i + 1 && !this.clearWalk(pts[i].x, pts[i].z, pts[j].x, pts[j].z)) j--; out.push(pts[j]); i = j; } if (best === g && out.length) out[out.length - 1] = b; return out.length ? out : [b];
  }

  // ------------------------------------------------------------- destruction
  sectionsNear(x: number, y: number, z: number, r: number): Section[] { const out = new Set<Section>(); this.near(x, z, r, c => { if (c.sec && !c.sec.gone && c.y0 < y + r && c.y1 > y - r && this.cover(c, x, z, r)) out.add(c.sec); }); return [...out]; }
  damage(s: Section, dmg: number, heavy: boolean, dx: number, dz: number): boolean {
    if (s.gone) return false; if (s.heavyOnly && !heavy) { s.shake = 0.12; this.chips(s, 2, dx, dz); return false; } s.hp -= dmg; s.shake = 0.25; this.chips(s, 4, dx, dz); this.hooks?.sound(s.matter === 'stone' ? 'stoneHit' : s.matter === 'metal' ? 'metalHit' : 'woodHit', s.x, s.y, s.z, 0.6);
    if (s.hp <= 0) { if (s.topple) this.fall(s, dx, dz, true); else this.shatter(s, dx, dz); return true; } return false;
  }
  private release(s: Section) { s.gone = true; this.stat.remove(s.id); let e = 0; for (const c of s.cols) { c.dead = true; e = Math.max(e, c.r || Math.hypot(c.hx, c.hz)); } this.rebuildNav(this.ni(s.x - e - 3), this.ni(s.z - e - 3), this.ni(s.x + e + 3), this.ni(s.z + e + 3)); s.onBreak?.(); }
  /** Break a section into loose pieces; anything it carried comes down. */
  shatter(s: Section, dx = 0, dz = 0, quiet = false) {
    if (s.gone) return; this.release(s); this.spill(s, s.x, s.y, s.z, [0, 0, 0, 1], dx * 4, 3, dz * 4); if (!quiet) { this.hooks?.sound(s.matter === 'stone' ? 'stoneBreak' : s.matter === 'metal' ? 'metalBreak' : s.matter === 'ice' || s.matter === 'crystal' ? 'iceBreak' : 'woodBreak', s.x, s.y, s.z); this.hooks?.dust(s.x, s.y, s.z, s.size * 0.8, s.prims[0].c); }
    for (const u of s.above) if (!u.gone) { const left = u.below.filter(b => !b.gone).length; if (left / u.below.length < u.need) this.fall(u, dx + (u.x - s.x) * -0.15, dz + (u.z - s.z) * -0.15, false); }
  }
  fall(s: Section, dx: number, dz: number, topple: boolean, delay = 0) {
    if (s.gone) return; this.release(s); const l = Math.hypot(dx, dz) || 1; const base = this.ground(s.x, s.z); this.hooks?.sound(topple ? 'woodCrack' : 'stoneCrack', s.x, s.y, s.z, 0.8);
    this.falling.push({ sec: s, x: s.x, y: s.y, z: s.z, vx: topple ? 0 : dx * 0.6 + rand(-0.6, 0.6), vy: 0, vz: topple ? 0 : dz * 0.6 + rand(-0.6, 0.6), q: [0, 0, 0, 1], w: new V3(rand(-1, 1) + dz / l, rand(-0.5, 0.5), rand(-1, 1) - dx / l), t: -delay, topple, ang: 0, av: 0.25, dir: Math.atan2(dx, dz), base, done: false, dmg: 60 + s.size * 45 });
    for (const u of s.above) if (!u.gone) { const left = u.below.filter(b => !b.gone).length; if (left / u.below.length < u.need) this.fall(u, dx, dz, topple, delay + 0.06); }
  }
  collapse(list: Section[], dx = 0, dz = 0) { for (const s of list) if (!s.gone) { if (s.below.length === 0 || Math.random() < 0.25) this.shatter(s, dx, dz); else this.fall(s, dx + rand(-1, 1), dz + rand(-1, 1), false, rand(0, 0.25)); } }
  private spill(s: Section, x: number, y: number, z: number, q: Quat, vx: number, vy: number, vz: number) {
    const o = new V3(); for (const p of s.prims) { const vol = p.sx * p.sy * p.sz; const leaf = p.g === 'blob'; const n = clamp(Math.round(Math.cbrt(vol) * 3.2), 2, leaf ? 9 : 12); const e = Math.cbrt(vol / n) * (leaf ? 0.5 : 0.82); for (let i = 0; i < n; i++) { o.set(p.x - s.x + rand(-0.45, 0.45) * p.sx, p.y - s.y + rand(-0.45, 0.45) * p.sy, p.z - s.z + rand(-0.45, 0.45) * p.sz); qRot(q, o, o); this.chunk(x + o.x, y + o.y, z + o.z, vx * rand(0.3, 1) + o.x * 1.6 + rand(-1.5, 1.5), vy * rand(0.2, 1.2) + rand(0, 2.5), vz * rand(0.3, 1) + o.z * 1.6 + rand(-1.5, 1.5), e, p.c, s.matter); } }
  }
  chunk(x: number, y: number, z: number, vx: number, vy: number, vz: number, e: number, c: RGB, m: Matter = 'stone', life = rand(7, 14)) {
    if (this.debris.length > 620) this.debris.shift(); const w = m === 'wood', ax = new V3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).norm(); this.debris.push({ x, y, z, vx, vy, vz, q: qAxis(ax.x, ax.y, ax.z, rand(0, 6)), ax, av: rand(-9, 9), sx: e * (w ? 0.35 : rand(0.6, 1.2)), sy: e * (w ? rand(1.2, 2.2) : rand(0.6, 1.1)), sz: e * (w ? 0.5 : rand(0.6, 1.2)), c: mixRGB(c, [1, 0.97, 0.9], rand(0, 0.2)), g: w || m === 'metal' ? 'box' : 'rock', life, max: life, rest: false, pat: 0 });
  }
  private chips(s: Section, n: number, dx: number, dz: number) { const p = s.prims[0]; for (let i = 0; i < n; i++) this.chunk(s.x - dx * s.size * 0.4 + rand(-0.5, 0.5), Math.min(s.y, this.ground(s.x, s.z) + 1.5) + rand(-0.5, 0.5), s.z - dz * s.size * 0.4 + rand(-0.5, 0.5), -dx * 3 + rand(-2, 2), rand(1, 4), -dz * 3 + rand(-2, 2), rand(0.08, 0.2), p.c, s.matter, 2.5); }

  step(dt: number) {
    for (const f of this.falling) {
      f.t += dt; if (f.t < 0) continue; const s = f.sec;
      if (f.topple) { f.av += Math.sin(Math.max(0.12, f.ang)) * 3.6 * dt; f.ang += f.av * dt; const r = s.y - f.base; f.q = qAxis(Math.cos(f.dir), 0, -Math.sin(f.dir), f.ang); const o = qRot(f.q, new V3(0, r, 0)); f.x = s.x + o.x; f.y = f.base + o.y; f.z = s.z + o.z; if (f.ang > 1.42) f.done = true; }
      else { f.vy -= 20 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; const l = f.w.len(); if (l > 0.01) f.q = qNorm(qMul(qAxis(f.w.x / l, f.w.y / l, f.w.z / l, l * dt * 0.8), f.q)); const g = this.ground(f.x, f.z); if (f.y - s.size * 0.35 <= g || f.t > 8) { f.done = true; f.y = Math.max(f.y, g + 0.2); } }
      if (f.done) { if (f.y > -25) { const len = f.topple ? (s.y - f.base) * 1.7 : 0; if (f.topple) for (let k = 0.3; k <= 1; k += 0.35) this.hooks?.crush(s.x + Math.sin(f.dir) * len * k, f.base, s.z + Math.cos(f.dir) * len * k, 1.6, 90, s); else this.hooks?.crush(f.x, f.y, f.z, s.size * 0.8 + 0.5, f.dmg, s); this.spill(s, f.x, f.y, f.z, f.q, f.vx, 2.5, f.vz); this.hooks?.dust(f.x, f.y, f.z, s.size, s.prims[0].c); this.hooks?.sound(s.matter === 'stone' || s.matter === 'metal' ? 'stoneFall' : 'treeFall', f.x, f.y, f.z, clamp(s.size / 3, 0.4, 1)); this.hooks?.shake(f.x, f.z, clamp(s.size * 0.12, 0.1, 0.6)); } }
    }
    if (this.falling.some(f => f.done)) this.falling = this.falling.filter(f => !f.done);
    let dead = false; for (const d of this.debris) { d.life -= dt; if (d.life <= 0) { dead = true; continue; } if (d.rest) continue; d.vy -= 20 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.q = qMul(qAxis(d.ax.x, d.ax.y, d.ax.z, d.av * dt), d.q); const g = this.ground(d.x, d.z) + Math.min(d.sx, d.sy) * 0.4; if (d.y < g) { d.y = g; if (Math.abs(d.vy) < 1.6) { d.rest = true; } d.vy *= -0.32; d.vx *= 0.55; d.vz *= 0.55; d.av *= 0.5; } } if (dead) this.debris = this.debris.filter(d => d.life > 0);
    for (const p of this.pickups) if (!p.ready) { p.t -= dt; if (p.t <= 0) p.ready = true; }
  }
  draw(ink: Ink, cx: number, cz: number) {
    const o = new V3(); for (const f of this.falling) { let i = 0; for (const p of f.sec.prims) { if (f.t < 0) { ink.prim(p, 40 + ((f.sec.id + i++) % 200)); continue; } o.set(p.x - f.sec.x, p.y - f.sec.y, p.z - f.sec.z); qRot(f.q, o, o); ink.shape(p.g, f.x + o.x, f.y + o.y, f.z + o.z, p.sx, p.sy, p.sz, qMul(f.q, primQuat(p)), p.c, 40 + ((f.sec.id + i++) % 200), p.em ?? 0, p.lw ?? 0.8, p.pat ?? 0); } }
    for (const d of this.debris) { if ((d.x - cx) ** 2 + (d.z - cz) ** 2 > 90 * 90) continue; const k = d.life < 1 ? d.life : 1; ink.shape(d.g, d.x, d.y, d.z, d.sx * k, d.sy * k, d.sz * k, d.q, d.c, 60 + ((d.max * 1000) % 180 | 0), 0, 0.7, 0); }
  }
  dispose() { this.stat.dispose(); this.hf.tex.dispose(); }
}
