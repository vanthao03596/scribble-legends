// Terrain, water and grass meshes. Height and colour come from the map builders.
import * as THREE from 'three';
import * as S from './shaders';
import { rawMat } from './draw';
import { Rng, type RGB } from '../core/math';

export const GRID = 641, WORLD = 320; // half-metre height grid over 320 m

/** Final walkable height field shared by physics, decals and the terrain mesh. */
export class HeightField {
  readonly h = new Float32Array(GRID * GRID);
  tex: THREE.DataTexture;
  constructor() { this.tex = new THREE.DataTexture(new Uint16Array(GRID * GRID), GRID, GRID, THREE.RedFormat, THREE.HalfFloatType); this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; }
  fill(f: (x: number, z: number) => number) { const s = WORLD / (GRID - 1); for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) this.h[j * GRID + i] = f(i * s - WORLD / 2, j * s - WORLD / 2); }
  at(x: number, z: number) {
    const s = (GRID - 1) / WORLD, fx = (x + WORLD / 2) * s, fz = (z + WORLD / 2) * s; const i = Math.max(0, Math.min(GRID - 2, fx | 0)), j = Math.max(0, Math.min(GRID - 2, fz | 0)); const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j)), k = j * GRID + i, h = this.h;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + GRID] * (1 - u) + h[k + GRID + 1] * u) * v;
  }
  upload() { const d = this.tex.image.data as unknown as Uint16Array; for (let i = 0; i < this.h.length; i++) d[i] = THREE.DataUtils.toHalfFloat(Math.max(-90, this.h[i])); this.tex.needsUpdate = true; }
}

export interface GroundPaint { color: HTMLCanvasElement; kind: Uint8Array; kindSize: number }

export function buildTerrain(hf: HeightField, paint: GroundPaint, u: Record<string, THREE.IUniform>, step = 3, cut = -30) {
  const n = Math.floor((GRID - 1) / step), s = (WORLD / (GRID - 1)) * step, w = n + 1; const pos = new Float32Array(w * w * 3), nor = new Float32Array(w * w * 3), idx: number[] = [];
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    const x = i * s - WORLD / 2, z = j * s - WORLD / 2, k = (j * w + i) * 3, h = hf.at(x, z), e = 0.7; pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
    const dx = hf.at(x + e, z) - hf.at(x - e, z), dz = hf.at(x, z + e) - hf.at(x, z - e); const l = Math.hypot(dx, 2 * e, dz); nor[k] = -dx / l; nor[k + 1] = (2 * e) / l; nor[k + 2] = -dz / l;
    if (i < n && j < n) { const a = j * w + i; if (Math.min(pos[k + 1], hf.at(x + s, z), hf.at(x, z + s), hf.at(x + s, z + s)) > cut) idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  const ct = new THREE.CanvasTexture(paint.color); ct.flipY = false; ct.colorSpace = THREE.NoColorSpace; ct.generateMipmaps = true; ct.minFilter = THREE.LinearMipmapLinearFilter; ct.anisotropy = 4;
  const kt = new THREE.DataTexture(paint.kind, paint.kindSize, paint.kindSize, THREE.RedFormat, THREE.UnsignedByteType); kt.needsUpdate = true; kt.minFilter = kt.magFilter = THREE.NearestFilter; kt.unpackAlignment = 1;
  const m = new THREE.Mesh(g, rawMat(S.TERRAIN_VS, S.TERRAIN_FS, { ...u, tGround: { value: ct }, tKind: { value: kt } })); m.frustumCulled = false; m.matrixAutoUpdate = false; return m;
}
export function buildWater(level: number, color: number, u: Record<string, THREE.IUniform>, x0: number, z0: number, x1: number, z1: number) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([x0, level, z0, x0, level, z1, x1, level, z1, x1, level, z0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const c = new THREE.Color().setHex(color, THREE.LinearSRGBColorSpace);
  const m = new THREE.Mesh(g, rawMat(S.WATER_VS, S.WATER_FS, { ...u, uWater: { value: new THREE.Vector3(c.r, c.g, c.b) }, tGround: { value: null } })); m.frustumCulled = false; m.matrixAutoUpdate = false; return m;
}

export interface Tuft { x: number; y: number; z: number; s: number; c: RGB }
/** Instanced pencil grass, split in cells so only nearby cells are drawn. */
export class Grass {
  readonly scene = new THREE.Scene(); private cells: { m: THREE.Mesh; x: number; z: number; tall: boolean }[] = []; readonly push: THREE.Vector4[]; private mats: THREE.RawShaderMaterial[] = []; density = 1;
  constructor(u: Record<string, THREE.IUniform>, short: Tuft[], tall: Tuft[]) {
    this.push = Array.from({ length: 6 }, () => new THREE.Vector4()); const pu = { value: this.push };
    const blade = (n: number, h: number, w: number, seed: number, spread: number) => { const r = new Rng(seed), p: number[] = []; for (let i = 0; i < n; i++) { const a = r.next() * 6.28, q = r.next() * spread, x = Math.cos(a) * q, z = Math.sin(a) * q, b = r.next() * 3.14, bx = Math.cos(b) * w, bz = Math.sin(b) * w, hh = h * r.range(0.65, 1.1), lx = r.range(-0.3, 0.3) * hh, lz = r.range(-0.3, 0.3) * hh; const mx = x + lx * 0.35, mz = z + lz * 0.35, my = hh * 0.55; p.push(x - bx, 0, z - bz, x + bx, 0, z + bz, mx + bx * 0.7, my, mz + bz * 0.7, x - bx, 0, z - bz, mx + bx * 0.7, my, mz + bz * 0.7, mx - bx * 0.7, my, mz - bz * 0.7, mx - bx * 0.7, my, mz - bz * 0.7, mx + bx * 0.7, my, mz + bz * 0.7, x + lx, hh, z + lz); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return g; };
    const mk = (list: Tuft[], base: THREE.BufferGeometry, fade: number, tl: number) => {
      const mat = rawMat(S.GRASS_VS, S.GRASS_FS, { ...u, uPush: pu, uFade: { value: fade }, uTall: { value: tl } }, { side: THREE.DoubleSide }); this.mats.push(mat); const cs = 24, map = new Map<string, Tuft[]>();
      for (const t of list) { const k = Math.floor(t.x / cs) + ',' + Math.floor(t.z / cs); let a = map.get(k); if (!a) map.set(k, (a = [])); a.push(t); }
      const r = new Rng(3);
      for (const [k, a] of map) { const [cx, cz] = k.split(',').map(Number); const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', base.getAttribute('position')); const P = new Float32Array(a.length * 4), C = new Float32Array(a.length * 4); a.forEach((t, i) => { P.set([t.x, t.y, t.z, t.s], i * 4); const q = r.range(0.88, 1.12); C.set([t.c[0] * q, t.c[1] * q, t.c[2] * q, r.next()], i * 4); }); g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iCol', new THREE.InstancedBufferAttribute(C, 4)); g.instanceCount = a.length; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.userData.n = a.length; this.scene.add(m); this.cells.push({ m, x: (cx + 0.5) * cs, z: (cz + 0.5) * cs, tall: tl > 0.5 }); }
    };
    mk(short, blade(6, 0.42, 0.028, 4, 0.34), 62, 0); mk(tall, blade(9, 1.75, 0.055, 9, 0.62), 170, 1);
  }
  cull(cam: THREE.PerspectiveCamera, far = 1) {
    const f = new THREE.Vector3(); cam.getWorldDirection(f); const p = cam.position; this.mats.forEach((m, i) => { m.uniforms.uFade.value = (i ? 170 : 62) * far; });
    for (const c of this.cells) { const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz), R = (c.tall ? 172 : 62) * far + 17; c.m.visible = d < R && (d < 40 || dx * f.x + dz * f.z > -d * 0.1 - 17); (c.m.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(c.m.userData.n * (c.tall ? 1 : this.density)); }
  }
  dispose() { for (const c of this.cells) c.m.geometry.dispose(); this.scene.clear(); }
}
