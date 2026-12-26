// Unit building blocks. The static world and all moving props are assembled from these hand-wobbled primitives.
import * as THREE from 'three';
import { Rng, TAU, V3, type Quat, type RGB, qAxis, qRot } from '../core/math';

export const GEO_NAMES = ['sphere', 'rock', 'blob', 'box', 'cyl', 'cone', 'wedge', 'frus', 'pyr', 'torus', 'gear', 'crys', 'dome', 'arch', 'blade', 'sword', 'cyl6', 'tent'] as const;
export type GeoName = (typeof GEO_NAMES)[number];
export interface Geo { pos: Float32Array; nor: Float32Array; idx: Uint16Array }

/** One solid piece of the world. Sizes are full extents in metres. */
export interface Prim {
  g: GeoName; x: number; y: number; z: number; sx: number; sy: number; sz: number;
  c: RGB; yaw?: number; q?: Quat; em?: number; lw?: number; pat?: number;
}

function fromThree(g: THREE.BufferGeometry, flat = false): Geo {
  let b = g; if (flat && g.index) b = g.toNonIndexed();
  if (flat) b.computeVertexNormals();
  const pos = new Float32Array(b.getAttribute('position').array), nor = new Float32Array(b.getAttribute('normal').array);
  const n = pos.length / 3;
  const idx = b.index ? new Uint16Array(b.index.array) : new Uint16Array(Array.from({ length: n }, (_, i) => i));
  return { pos, nor, idx };
}
function fromTris(tris: number[][][]): Geo { // list of polygons (fans)
  const p: number[] = [], n: number[] = [], ix: number[] = [];
  for (const poly of tris) {
    const [a, b, c] = poly;
    const u = new V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), v = new V3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const m = new V3().cross(u, v).norm(); const base = p.length / 3;
    for (const q of poly) { p.push(...q); n.push(m.x, m.y, m.z); }
    for (let i = 1; i < poly.length - 1; i++) ix.push(base, base + i, base + i + 1);
  }
  return { pos: new Float32Array(p), nor: new Float32Array(n), idx: new Uint16Array(ix) };
}
function lathe(prof: [number, number][], n = 16): Geo {
  const g = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), n); g.computeVertexNormals(); return fromThree(g);
}
function lumpy(detail: number, amp: number, seed: number, flat: boolean, freq = 2.2): Geo {
  const g = new THREE.IcosahedronGeometry(0.5, detail); const p = g.getAttribute('position'); const rng = new Rng(seed);
  const o = [rng.next() * 9, rng.next() * 9, rng.next() * 9];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = 1 + amp * (Math.sin(x * freq * 4 + o[0]) * Math.cos(y * freq * 3.4 + o[1]) + Math.sin(z * freq * 4.4 + o[2]) * 0.8);
    p.setXYZ(i, x * s, y * s, z * s);
  }
  if (flat) { g.computeVertexNormals(); return fromThree(g, false); }
  // smooth normals on a non-indexed icosphere: approximate by position direction plus lump
  const r = fromThree(g); for (let i = 0; i < r.pos.length; i += 3) { const l = Math.hypot(r.pos[i], r.pos[i + 1], r.pos[i + 2]); r.nor[i] = r.pos[i] / l; r.nor[i + 1] = r.pos[i + 1] / l; r.nor[i + 2] = r.pos[i + 2] / l; }
  return r;
}
function prismY(poly: [number, number][], y0: number, y1: number, topScale = 1): Geo { // extrude XZ polygon (counter-clockwise from above)
  const f: number[][][] = [], n = poly.length;
  f.push(poly.map(([x, z]) => [x * topScale, y1, z * topScale]).reverse()); f.push(poly.map(([x, z]) => [x, y0, z]));
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; f.push([[a[0], y0, a[1]], [a[0] * topScale, y1, a[1] * topScale], [b[0] * topScale, y1, b[1] * topScale], [b[0], y0, b[1]]]); }
  return fromTris(f);
}
const ngon = (n: number, r = 0.5, off = 0): [number, number][] => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + off; return [Math.cos(a) * r, Math.sin(a) * r]; });

function buildAll(): Record<GeoName, Geo> {
  const h = 0.5;
  const wedge = fromTris([
    [[-h, -h, h], [h, -h, h], [h, h, 0], [-h, h, 0]], [[h, -h, -h], [-h, -h, -h], [-h, h, 0], [h, h, 0]],
    [[h, -h, h], [h, -h, -h], [h, h, 0]], [[-h, -h, -h], [-h, -h, h], [-h, h, 0]], [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]],
  ]);
  const sq: [number, number][] = [[h, h], [-h, h], [-h, -h], [h, -h]];
  const gearPoly: [number, number][] = [];
  for (let i = 0; i < 12; i++) for (const [o, r] of [[-0.32, 0.4], [-0.2, 0.5], [0.2, 0.5], [0.32, 0.4]] as const) { const a = ((i + o) / 12) * TAU; gearPoly.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const arch: number[][][] = []; const seg = 8;
  for (let i = 0; i < seg; i++) { // half ring, opening downward, unit width, depth along z
    const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI; const ro = 0.5, ri = 0.34;
    const p = (r: number, a: number, z: number) => [Math.cos(a) * r, Math.sin(a) * r, z];
    arch.push([p(ro, a0, h), p(ro, a1, h), p(ri, a1, h), p(ri, a0, h)], [p(ri, a0, -h), p(ri, a1, -h), p(ro, a1, -h), p(ro, a0, -h)],
      [p(ro, a0, -h), p(ro, a1, -h), p(ro, a1, h), p(ro, a0, h)], [p(ri, a0, h), p(ri, a1, h), p(ri, a1, -h), p(ri, a0, -h)]);
  }
  // blades run along +Y from 0 to 1, edge along X, flat along Z
  const bladeStrip = (pts: [number, number, number][]): Geo => { // [y, xBack, xEdge]
    const f: number[][][] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [y0, b0, e0] = pts[i], [y1, b1, e1] = pts[i + 1]; const m0 = (b0 + e0) / 2, m1 = (b1 + e1) / 2;
      f.push([[b0, y0, 0], [m0, y0, h], [m1, y1, h], [b1, y1, 0]], [[m0, y0, h], [e0, y0, 0], [e1, y1, 0], [m1, y1, h]], [[m0, y0, -h], [b0, y0, 0], [b1, y1, 0], [m1, y1, -h]], [[e0, y0, 0], [m0, y0, -h], [m1, y1, -h], [e1, y1, 0]]);
    }
    return fromTris(f.map(q => q.reverse()));
  };
  const cv = (y: number) => -0.5 * y * y * 1.4;
  return {
    sphere: fromThree(new THREE.SphereGeometry(0.5, 18, 12)),
    rock: lumpy(1, 0.10, 5, true),
    blob: lumpy(3, 0.055, 8, false, 3.0),
    box: fromThree(new THREE.BoxGeometry(1, 1, 1)),
    cyl: fromThree(new THREE.CylinderGeometry(0.5, 0.5, 1, 16)),
    cone: fromThree(new THREE.ConeGeometry(0.5, 1, 16)),
    wedge,
    frus: prismY(sq, -0.5, 0.5, 0.72),
    pyr: prismY(sq, -0.5, 0.5, 0.02),
    torus: fromThree(new THREE.TorusGeometry(0.42, 0.08, 8, 24)),
    gear: prismY(gearPoly, -0.5, 0.5),
    crys: fromTris((() => { const r = ngon(6, 0.5), f: number[][][] = []; for (let i = 0; i < 6; i++) { const a = r[i], b = r[(i + 1) % 6]; f.push([[a[0], -0.1, a[1]], [a[0] * 0.9, 0.12, a[1] * 0.9], [b[0] * 0.9, 0.12, b[1] * 0.9], [b[0], -0.1, b[1]]], [[a[0] * 0.9, 0.12, a[1] * 0.9], [0, 0.5, 0], [b[0] * 0.9, 0.12, b[1] * 0.9]], [[b[0], -0.1, b[1]], [0, -0.5, 0], [a[0], -0.1, a[1]]]); } return f; })()),
    dome: lathe([[0.001, -0.5], [0.42, -0.42], [0.5, -0.3], [0.47, -0.05], [0.36, 0.24], [0.2, 0.42], [0.001, 0.5]]),
    arch: fromTris(arch),
    blade: bladeStrip([[0, -0.35, 0.35], [0.3, -0.4 + cv(0.3), 0.42 + cv(0.3)], [0.6, -0.42 + cv(0.6), 0.42 + cv(0.6)], [0.85, -0.45 + cv(0.85), 0.25 + cv(0.85)], [1, cv(1) - 0.45, cv(1) - 0.42]]),
    sword: bladeStrip([[0, -0.42, 0.42], [0.25, -0.46, 0.46], [0.82, -0.5, 0.5], [1, -0.02, 0.02]]),
    cyl6: prismY(ngon(6), -0.5, 0.5),
    tent: lathe([[0.001, -0.5], [0.5, -0.5], [0.3, 0.02], [0.13, 0.3], [0.001, 0.5]], 14),
  };
}
let cache: Record<GeoName, Geo> | null = null;
export const GEOS = () => (cache ??= buildAll());

export const primQuat = (p: Prim): Quat => p.q ?? (p.yaw ? qAxis(0, 1, 0, p.yaw) : [0, 0, 0, 1]);

interface Chunk { pos: number[]; nor: number[]; col: number[]; ex: number[]; idx: number[]; mesh?: THREE.Mesh }

/** Whole-map geometry merged into square chunks. Pieces can be knocked out later. */
export class StaticWorld {
  readonly scene = new THREE.Scene();
  private chunks = new Map<string, Chunk>();
  private ranges = new Map<number, { c: Chunk; a: number; b: number }[]>();
  dirty = true;
  constructor(private mat: THREE.Material, private size = 60) {}

  add(prims: Prim[], section = -1, id = 0) {
    const rng = new Rng((section + 5) * 7919 + ((prims[0]?.x ?? 0) * 31 | 0) + ((prims[0]?.z ?? 0) * 17 | 0));
    const oid = id || 10 + Math.floor(rng.next() * 244);
    const v = new V3(), n = new V3();
    prims.forEach((p, pi) => {
      const key = Math.floor(p.x / this.size) + ',' + Math.floor(p.z / this.size);
      let c = this.chunks.get(key); if (!c) this.chunks.set(key, (c = { pos: [], nor: [], col: [], ex: [], idx: [] }));
      const g = GEOS()[p.g], base = c.pos.length / 3, q = primQuat(p);
      const isBox = p.g === 'box' || p.g === 'wedge' || p.g === 'frus';
      const j = isBox ? Math.min(0.05, Math.min(p.sx, p.sy, p.sz) * 0.05) : 0; // tiny crookedness
      const jit = Array.from({ length: 8 }, () => [rng.range(-j, j), rng.range(-j, j) * 0.6, rng.range(-j, j)]);
      const k = rng.range(0.965, 1.035);
      const yaw = p.yaw ?? (p.q ? Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[2] * q[2])) : 0);
      const ey = (((yaw / TAU) % 1) + 1) % 1;
      for (let i = 0; i < g.pos.length; i += 3) {
        const ci = (g.pos[i] > 0 ? 1 : 0) | (g.pos[i + 1] > 0 ? 2 : 0) | (g.pos[i + 2] > 0 ? 4 : 0);
        v.set(g.pos[i] * p.sx + jit[ci][0], g.pos[i + 1] * p.sy + jit[ci][1], g.pos[i + 2] * p.sz + jit[ci][2]); qRot(q, v, v);
        n.set(g.nor[i] / p.sx, g.nor[i + 1] / p.sy, g.nor[i + 2] / p.sz).norm(); qRot(q, n, n);
        c.pos.push(v.x + p.x, v.y + p.y, v.z + p.z); c.nor.push(n.x * 127, n.y * 127, n.z * 127);
        c.col.push(Math.min(255, p.c[0] * k * 255), Math.min(255, p.c[1] * k * 255), Math.min(255, p.c[2] * k * 255), 10 + ((oid + pi * 37) % 244));
        c.ex.push((p.em ?? 0) * 255, (p.lw ?? 0.8) * 255, p.pat ?? 0, ey * 255);
      }
      const a = c.idx.length; for (const i of g.idx) c.idx.push(base + i);
      if (section >= 0) { let r = this.ranges.get(section); if (!r) this.ranges.set(section, (r = [])); r.push({ c, a, b: c.idx.length }); }
    });
  }
  finalize() {
    for (const c of this.chunks.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(c.nor), 3, true));
      g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(c.col), 4, true));
      g.setAttribute('aEx', new THREE.BufferAttribute(new Uint8Array(c.ex), 4, true));
      const ia = new THREE.BufferAttribute(new Uint32Array(c.idx), 1); ia.setUsage(THREE.DynamicDrawUsage); g.setIndex(ia); g.computeBoundingSphere();
      c.mesh = new THREE.Mesh(g, this.mat); c.mesh.matrixAutoUpdate = false; this.scene.add(c.mesh);
      c.pos = c.nor = c.col = c.ex = c.idx = [];
    }
    this.dirty = true;
  }
  remove(section: number) {
    const r = this.ranges.get(section); if (!r) return; this.ranges.delete(section);
    for (const { c, a, b } of r) { const ia = c.mesh!.geometry.index!; (ia.array as Uint32Array).fill(0, a, b); ia.addUpdateRange(a, b - a); ia.needsUpdate = true; }
    this.dirty = true;
  }
  dispose() { for (const c of this.chunks.values()) c.mesh?.geometry.dispose(); this.chunks.clear(); this.ranges.clear(); this.scene.clear(); }
}
