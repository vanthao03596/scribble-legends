// Immediate-mode "ink": every moving thing pushes limbs, solids, ribbons, sprites and decals each frame,
// and each kind is drawn with a single instanced call.
import * as THREE from 'three';
import type { Quat, RGB } from '../core/math';
import * as S from './shaders';
import { GEOS, GEO_NAMES, type GeoName, type Prim, primQuat } from './geo';
import { SPR, type SpriteName } from './textures';

type Uni = Record<string, THREE.IUniform>;
export function rawMat(vs: string, fs: string, uniforms: Uni, opt: Partial<THREE.ShaderMaterialParameters> = {}) {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms, ...opt });
}

class Batch {
  n = 0; readonly geo = new THREE.InstancedBufferGeometry(); readonly mesh: THREE.Mesh; readonly arr: Record<string, Float32Array> = {};
  private at: THREE.InstancedBufferAttribute[] = [];
  constructor(base: THREE.BufferGeometry, readonly cap: number, attrs: [string, number][], readonly mat: THREE.Material, readonly depth: THREE.Material | null, scene: THREE.Scene, order = 0) {
    for (const k in base.attributes) this.geo.setAttribute(k, base.attributes[k]);
    if (base.index) this.geo.setIndex(base.index);
    for (const [name, size] of attrs) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size); a.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(name, a); this.arr[name] = a.array as Float32Array; this.at.push(a); }
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = order; scene.add(this.mesh);
  }
  flush() {
    this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n) for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
}

function limbBase() {
  const rad = 8, rings: [number, number][] = [[0, -0.001], [0, 0.62], [0, 1], [0.12, 1], [0.25, 1], [0.38, 1], [0.5, 1], [0.62, 1], [0.75, 1], [0.88, 1], [1, 1], [1, 0.62], [1, 0.001]];
  const a: number[] = [], ix: number[] = [], p: number[] = [];
  rings.forEach(([t, f], i) => { for (let k = 0; k < rad; k++) { const q = (k / rad) * Math.PI * 2; a.push(Math.cos(q), Math.sin(q), t, f); p.push(0, 0, 0); if (i < rings.length - 1) { const u = i * rad + k, v = i * rad + ((k + 1) % rad); ix.push(u, v, u + rad, v, v + rad, u + rad); } } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aRing', new THREE.Float32BufferAttribute(a, 4)); g.setIndex(ix); return g;
}
const RIB_CAP = 24000;

export class Ink {
  readonly solid = new THREE.Scene(); readonly fx = new THREE.Scene(); readonly decals = new THREE.Scene();
  private limbs: Batch; private shapes = {} as Record<GeoName, Batch>; private sprites: Batch; private dec: Batch; private feet: Batch;
  private ribGeo = new THREE.BufferGeometry(); private ribMesh: THREE.Mesh; private rp = new Float32Array(RIB_CAP * 3); private rc = new Float32Array(RIB_CAP * 4); private ru = new Float32Array(RIB_CAP * 4); private ri = new Uint32Array(RIB_CAP * 3); private rn = 0; private rin = 0;
  private ribDepth: THREE.Material;

  constructor(u: Uni, atlas: THREE.Texture) {
    const uu = { ...u, uMinPx: { value: 3.2 } };
    this.limbs = new Batch(limbBase(), 9000, [['iA', 4], ['iB', 4], ['iC', 4], ['iCol', 4], ['iP', 4]], rawMat(S.LIMB_VS, S.LIMB_FS, uu), rawMat(S.LIMB_DEPTH_VS, S.DEPTH_FS, uu, { side: THREE.DoubleSide }), this.solid);
    const sm = rawMat(S.SHAPE_VS, S.SHAPE_FS, u), sd = rawMat(S.SHAPE_DEPTH_VS, S.DEPTH_FS, u, { side: THREE.DoubleSide });
    for (const name of GEO_NAMES) {
      const g = GEOS()[name], b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); b.setAttribute('normal', new THREE.BufferAttribute(g.nor, 3)); b.setIndex(new THREE.BufferAttribute(g.idx, 1));
      this.shapes[name] = new Batch(b, name === 'box' || name === 'rock' || name === 'sphere' ? 2600 : 700, [['iM0', 4], ['iM1', 4], ['iM2', 4], ['iCol', 4], ['iP', 4]], sm, sd, this.solid);
    }
    const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5], 2)); quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.sprites = new Batch(quad, 3000, [['iPos', 4], ['iSz', 4], ['iInk', 4], ['iFill', 4]], rawMat(S.SPRITE_VS, S.SPRITE_FS, { ...u, tAtlas: { value: atlas } }, { side: THREE.DoubleSide }), null, this.fx, 2);
    const grid = (n: number) => { const p: number[] = [], ix: number[] = []; for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { p.push(x / n - 0.5, y / n - 0.5); if (x < n && y < n) { const a = y * (n + 1) + x; ix.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 2)); g.setIndex(ix); return g; };
    const dm = rawMat(S.DECAL_VS, S.DECAL_FS, u, { side: THREE.DoubleSide });
    this.feet = new Batch(grid(1), 700, [['iPos', 4], ['iSh', 4], ['iCol', 4]], dm, null, this.decals, 0);
    this.dec = new Batch(grid(20), 220, [['iPos', 4], ['iSh', 4], ['iCol', 4]], dm, null, this.decals, 1);
    this.ribGeo.setAttribute('position', new THREE.BufferAttribute(this.rp, 3).setUsage(THREE.DynamicDrawUsage)); this.ribGeo.setAttribute('color', new THREE.BufferAttribute(this.rc, 4).setUsage(THREE.DynamicDrawUsage)); this.ribGeo.setAttribute('aUv', new THREE.BufferAttribute(this.ru, 4).setUsage(THREE.DynamicDrawUsage)); this.ribGeo.setIndex(new THREE.BufferAttribute(this.ri, 1).setUsage(THREE.DynamicDrawUsage));
    this.ribGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); this.ribMesh = new THREE.Mesh(this.ribGeo, rawMat(S.RIBBON_VS, S.RIBBON_FS, u, { side: THREE.DoubleSide })); this.ribMesh.frustumCulled = false; this.ribMesh.matrixAutoUpdate = false; this.solid.add(this.ribMesh);
    this.ribDepth = rawMat(S.RIBBON_DEPTH_VS, S.RIBBON_DEPTH_FS, u, { side: THREE.DoubleSide });
  }

  begin() { this.limbs.n = this.sprites.n = this.dec.n = this.feet.n = this.rn = this.rin = 0; for (const k of GEO_NAMES) this.shapes[k].n = 0; }
  flush() {
    this.limbs.flush(); this.sprites.flush(); this.dec.flush(); this.feet.flush(); for (const k of GEO_NAMES) this.shapes[k].flush();
    this.ribMesh.visible = this.rin > 0; this.ribGeo.setDrawRange(0, this.rin);
    for (const [k, n] of [['position', this.rn * 3], ['color', this.rn * 4], ['aUv', this.rn * 4]] as const) { const a = this.ribGeo.getAttribute(k) as THREE.BufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, n); a.needsUpdate = true; }
    const ia = this.ribGeo.index!; ia.clearUpdateRanges(); ia.addUpdateRange(0, this.rin); ia.needsUpdate = true;
  }
  /** Swap to depth-only materials for the shadow pass and back. */
  depthMode(on: boolean) {
    for (const b of [this.limbs, ...GEO_NAMES.map(k => this.shapes[k])]) b.mesh.material = on ? b.depth! : b.mat;
    if (on) { this.ribMesh.userData.m = this.ribMesh.material; this.ribMesh.material = this.ribDepth; } else this.ribMesh.material = this.ribMesh.userData.m;
  }

  /** Tapered pencil stroke from a to b bending through control point c. */
  curve(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, ra: number, rb: number, col: RGB, id: number, seed = 0, em = 0, minPx = 1, pat = 0, hole = 0) {
    const b = this.limbs; if (b.n >= b.cap) return; const i = b.n++ * 4, { iA, iB, iC, iCol, iP } = b.arr;
    iA[i] = ax; iA[i + 1] = ay; iA[i + 2] = az; iA[i + 3] = ra; iB[i] = bx; iB[i + 1] = by; iB[i + 2] = bz; iB[i + 3] = rb;
    iC[i] = cx; iC[i + 1] = cy; iC[i + 2] = cz; iC[i + 3] = seed; iCol[i] = col[0]; iCol[i + 1] = col[1]; iCol[i + 2] = col[2]; iCol[i + 3] = (4 + (id % 250)) / 255;
    iP[i] = em; iP[i + 1] = minPx; iP[i + 2] = pat; iP[i + 3] = hole;
  }
  limb(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number, col: RGB, id: number, seed = 0, em = 0, minPx = 1) {
    this.curve(ax, ay, az, bx, by, bz, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, ra, rb, col, id, seed, em, minPx);
  }
  shape(g: GeoName, x: number, y: number, z: number, sx: number, sy: number, sz: number, q: Quat, col: RGB, id: number, em = 0, lw = 0.98, pat = 0, hole = 0) {
    const b = this.shapes[g]; if (b.n >= b.cap) return; const i = b.n++ * 4, { iM0, iM1, iM2, iCol, iP } = b.arr; const [a, c, d, w] = q;
    const xx = a * a, yy = c * c, zz = d * d, xy = a * c, xz = a * d, yz = c * d, wx = w * a, wy = w * c, wz = w * d;
    iM0[i] = (1 - 2 * (yy + zz)) * sx; iM0[i + 1] = 2 * (xy - wz) * sy; iM0[i + 2] = 2 * (xz + wy) * sz; iM0[i + 3] = x;
    iM1[i] = 2 * (xy + wz) * sx; iM1[i + 1] = (1 - 2 * (xx + zz)) * sy; iM1[i + 2] = 2 * (yz - wx) * sz; iM1[i + 3] = y;
    iM2[i] = 2 * (xz - wy) * sx; iM2[i + 1] = 2 * (yz + wx) * sy; iM2[i + 2] = (1 - 2 * (xx + yy)) * sz; iM2[i + 3] = z;
    iCol[i] = col[0]; iCol[i + 1] = col[1]; iCol[i + 2] = col[2]; iCol[i + 3] = (4 + (id % 250)) / 255;
    iP[i] = em; iP[i + 1] = lw; iP[i + 2] = pat; iP[i + 3] = hole;
  }
  /** Orthonormal-basis variant used for swords and heads: columns are given directly. */
  shapeB(g: GeoName, x: number, y: number, z: number, X: number[], Y: number[], Z: number[], col: RGB, id: number, em = 0, lw = 0.98, pat = 0, hole = 0) {
    const b = this.shapes[g]; if (b.n >= b.cap) return; const i = b.n++ * 4, { iM0, iM1, iM2, iCol, iP } = b.arr;
    iM0[i] = X[0]; iM0[i + 1] = Y[0]; iM0[i + 2] = Z[0]; iM0[i + 3] = x; iM1[i] = X[1]; iM1[i + 1] = Y[1]; iM1[i + 2] = Z[1]; iM1[i + 3] = y; iM2[i] = X[2]; iM2[i + 1] = Y[2]; iM2[i + 2] = Z[2]; iM2[i + 3] = z;
    iCol[i] = col[0]; iCol[i + 1] = col[1]; iCol[i + 2] = col[2]; iCol[i + 3] = (4 + (id % 250)) / 255; iP[i] = em; iP[i + 1] = lw; iP[i + 2] = pat; iP[i + 3] = hole;
  }
  prim(p: Prim, id: number) { this.shape(p.g, p.x, p.y, p.z, p.sx, p.sy, p.sz, primQuat(p), p.c, id, p.em ?? 0, p.lw ?? 0.8, p.pat ?? 0); }

  /** Start a strip; then call ribPt for each cross-section. mode 0 cloth, 1 smear. */
  private rfirst = true;
  ribStart() { this.rfirst = true; }
  ribPt(lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, col: RGB, id: number, v: number, mode: 0 | 1, strength = 1) {
    if (this.rn + 2 > RIB_CAP) return; const n = this.rn, { rp, rc, ru, ri } = this;
    rp.set([lx, ly, lz, rx, ry, rz], n * 3); const a = mode ? (id % 97) / 97 : (4 + (id % 250)) / 255;
    rc.set([col[0], col[1], col[2], a, col[0], col[1], col[2], a], n * 4); ru.set([0, v, mode, strength, 1, v, mode, strength], n * 4);
    if (!this.rfirst) { const b = n - 2; ri.set([b, b + 1, n, b + 1, n + 1, n], this.rin); this.rin += 6; }
    this.rfirst = false; this.rn += 2;
  }
  /** mode 0 billboard, 1 upright, 2 flat on ground, 3 sky. */
  sprite(name: SpriteName, x: number, y: number, z: number, w: number, h: number, rot: number, ink: RGB, fill: RGB | null, dissolve = 0, mode = 0) {
    const b = this.sprites; if (b.n >= b.cap || dissolve >= 1) return; const i = b.n++ * 4, { iPos, iSz, iInk, iFill } = b.arr;
    iPos[i] = x; iPos[i + 1] = y; iPos[i + 2] = z; iPos[i + 3] = rot; iSz[i] = w; iSz[i + 1] = h; iSz[i + 2] = SPR[name]; iSz[i + 3] = mode;
    iInk[i] = ink[0]; iInk[i + 1] = ink[1]; iInk[i + 2] = ink[2]; iInk[i + 3] = dissolve; const f = fill ?? ink; iFill[i] = f[0]; iFill[i + 1] = f[1]; iFill[i + 2] = f[2]; iFill[i + 3] = fill ? 1 : 0;
  }
  private pushDecal(b: Batch, x: number, z: number, yaw: number, lift: number, sx: number, sz: number, kind: number, prog: number, col: RGB, fade: number) {
    if (b.n >= b.cap) return; const i = b.n++ * 4, { iPos, iSh, iCol } = b.arr;
    iPos[i] = x; iPos[i + 1] = z; iPos[i + 2] = yaw; iPos[i + 3] = lift; iSh[i] = sx; iSh[i + 1] = sz; iSh[i + 2] = kind; iSh[i + 3] = prog; iCol[i] = col[0]; iCol[i + 1] = col[1]; iCol[i + 2] = col[2]; iCol[i + 3] = fade;
  }
  decal(kind: keyof typeof DECAL, x: number, z: number, yaw: number, sx: number, sz: number, col: RGB, prog = 0, fade = 0, lift = 0) { this.pushDecal(this.dec, x, z, yaw, lift, sx, sz, DECAL[kind], prog, col, fade); }
  foot(x: number, z: number, yaw: number, w: number, l: number, col: RGB, fade: number) { this.pushDecal(this.feet, x, z, yaw, 0, w, l, 6, 0, col, fade); }
}
/** circle, rect, narrow cone, wide cone, foot ring, ink pool, footprint, scorch, arrow lane */
export const DECAL = { circle: 0, rect: 1, cone: 2, wide: 3, ring: 4, pool: 5, print: 6, scorch: 7, lane: 8 } as const;
