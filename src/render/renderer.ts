// Frame pipeline: shadow maps -> scene (pigment + line data) -> page compositing -> smoothing upscale.
import * as THREE from 'three';
import * as S from './shaders';
import { Ink, rawMat } from './draw';
import { makeHatchTexture, makeNoiseTexture, makeSpriteAtlas } from './textures';
import { clamp, type RGB, hex } from '../core/math';
import { vp } from '../core/screen';

export interface Mood { // light and weather preset
  sunYaw: number; sunPitch: number; sun: number; amb: number; sunCol: number; shade: number; fog: number; fogNear: number; fogFar: number;
  skyTop: number; skyLow: number; skyTone: number; deep?: number; abyss?: boolean; paper: number; line?: number; snow?: number; moon?: boolean; sunSprite?: boolean; stars?: boolean; clouds?: number; cloudCol?: number; sat?: number;
  weather?: 'none' | 'leaves' | 'snow' | 'blizzard' | 'ash' | 'dust' | 'fireflies'; night?: boolean; water?: number;
}
export interface PointLight { x: number; y: number; z: number; r: number; col: RGB; k: number }

const v3 = (h: number) => { const c = hex(h); return new THREE.Vector3(c[0], c[1], c[2]); };

export class Renderer {
  readonly gl: THREE.WebGLRenderer; readonly cam = new THREE.PerspectiveCamera(58, 1, 0.25, 700); readonly ink: Ink;
  readonly u: Record<string, THREE.IUniform>; readonly sky = new THREE.Scene(); readonly skyFx: Ink['fx'];
  private gbuf!: THREE.WebGLRenderTarget; private page!: THREE.WebGLRenderTarget; private shS!: THREE.WebGLRenderTarget; private shD!: THREE.WebGLRenderTarget;
  private camS = new THREE.OrthographicCamera(-165, 165, 165, -165, 1, 520); private camD = new THREE.OrthographicCamera(-30, 30, 30, -30, 1, 160);
  private comp: THREE.RawShaderMaterial; private fxaa: THREE.RawShaderMaterial; private quad = new THREE.Scene(); private quadMesh: THREE.Mesh; private qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private skyMat: THREE.RawShaderMaterial; private stDepth: THREE.RawShaderMaterial;
  scale = 1; private maxDpr = 1.5; width = 1; height = 1; boilAmt = 0.6; edge = 1; grid = 1; flash = 0; mood!: Mood; heightTex: THREE.DataTexture;
  /** Light drawing for phones: smaller shadow maps, fewer pixels, blades of grass, flakes and lamps. */
  light: boolean; private frameMs = 14; private settle = 0; private before = 0; private floor = 0.45; private stuck = 0; private retry = 0; adaptive = true; forcedScale = 0; readonly sunDir = new THREE.Vector3(0.4, 0.8, 0.3); boilFrame = 0;

  constructor(canvas: HTMLCanvasElement, light = false) {
    this.light = light; if (light) this.maxDpr = 1.25;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false });
    this.gl.autoClear = false; this.gl.outputColorSpace = THREE.LinearSRGBColorSpace; this.gl.info.autoReset = false;
    const flat = new Uint16Array(4); this.heightTex = new THREE.DataTexture(flat, 2, 2, THREE.RedFormat, THREE.HalfFloatType); this.heightTex.needsUpdate = true;
    this.shadows();
    const hatch = makeHatchTexture(), noise = makeNoiseTexture();
    const vecs = () => Array.from({ length: S.MAX_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 1));
    this.u = {
      uPaper: { value: v3(0xf7f0dd) }, uSunDir: { value: this.sunDir }, uSunCol: { value: v3(0xffffff) }, uShade: { value: v3(0x5a5a90) }, uFogCol: { value: v3(0xf7f0dd) }, uCamPos: { value: this.cam.position },
      uSun: { value: 0.75 }, uAmb: { value: 0.35 }, uFogNear: { value: 80 }, uFogFar: { value: 300 }, uPix: { value: 0.001 }, uTime: { value: 0 }, uBoil: { value: 0 }, uBoilAmt: { value: 0.6 }, uSnow: { value: 0 },
      tHatch: { value: hatch }, tNoise: { value: noise }, tShS: { value: this.shS.depthTexture }, tShD: { value: this.shD.depthTexture }, tHeight: { value: this.heightTex }, mShS: { value: new THREE.Matrix4() }, mShD: { value: new THREE.Matrix4() },
      uLP: { value: vecs() }, uLC: { value: vecs() }, uNL: { value: 0 },
    };
    this.ink = new Ink(this.u, makeSpriteAtlas()); this.skyFx = this.ink.fx;
    this.skyMat = rawMat(S.SKY_VS, S.SKY_FS, { ...this.u, uSkyTop: { value: v3(0x9cc6ea) }, uSkyLow: { value: v3(0xdcecf5) }, uDeep: { value: v3(0x3a4a70) }, uSkyTone: { value: 0.6 }, uAbyss: { value: 0 } }, { side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth });
    const sm = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), this.skyMat); sm.frustumCulled = false; this.sky.add(sm);
    this.stDepth = rawMat(S.STATIC_DEPTH_VS, S.DEPTH_FS, {}, { side: THREE.DoubleSide });
    this.comp = rawMat(S.SCREEN_VS, S.COMPOSITE_FS, { tCol: { value: null }, tDat: { value: null }, tDepth: { value: null }, tHatch: { value: hatch }, tNoise: { value: noise }, uRes: { value: new THREE.Vector2() }, uPaper: this.u.uPaper, uLine: { value: v3(0x262433) }, uNear: { value: this.cam.near }, uFar: { value: this.cam.far }, uBoil: this.u.uBoil, uBoilAmt: this.u.uBoilAmt, uS: { value: 1 }, uEdge: { value: 1 }, uGrid: { value: 1 }, uFlash: { value: 0 }, uLineFar: { value: 0.42 } }, { depthTest: false, depthWrite: false });
    this.fxaa = rawMat(S.SCREEN_VS, S.FXAA_FS, { tCol: { value: null }, uRes: { value: new THREE.Vector2() }, uSat: { value: 1.1 } }, { depthTest: false, depthWrite: false });
    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.comp); this.quadMesh.frustumCulled = false; this.quad.add(this.quadMesh);
    this.resize();
  }

  private shadows() {
    const mk = (n: number) => { const t = new THREE.WebGLRenderTarget(n, n, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); t.depthTexture = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); return t; };
    for (const t of [this.shS, this.shD]) if (t) { t.depthTexture?.dispose(); t.dispose(); } this.shS = mk(this.light ? 2048 : 4096); this.shD = mk(this.light ? 1024 : 2048); if (this.u) { this.u.tShS.value = this.shS.depthTexture; this.u.tShD.value = this.shD.depthTexture; }
  }
  /** Returns true when the shadow of the scenery has to be drawn again. */
  setLight(v: boolean) { if (v === this.light) return false; this.light = v; this.maxDpr = v ? 1.25 : 1.5; this.scale = 1; this.floor = 0.45; this.before = this.stuck = 0; this.shadows(); this.resize(); return true; }

  resize() {
    const w = Math.max(320, vp.w), h = Math.max(200, vp.h), dpr = Math.min(this.maxDpr, window.devicePixelRatio || 1);
    this.width = w; this.height = h; this.gl.setPixelRatio(dpr); this.gl.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.alloc();
  }
  private alloc() {
    const dpr = this.gl.getPixelRatio(), w = Math.max(64, Math.round(this.width * dpr * this.scale)), h = Math.max(64, Math.round(this.height * dpr * this.scale));
    if (this.gbuf && this.gbuf.width === w && this.gbuf.height === h) return;
    this.gbuf?.depthTexture?.dispose(); this.gbuf?.dispose(); this.page?.dispose();
    this.gbuf = new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    this.gbuf.textures[1].minFilter = this.gbuf.textures[1].magFilter = THREE.NearestFilter;
    this.gbuf.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.page = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }
  setMood(m: Mood) {
    this.mood = m; const u = this.u; const cp = Math.cos(m.sunPitch);
    this.sunDir.set(Math.sin(m.sunYaw) * cp, Math.sin(m.sunPitch), Math.cos(m.sunYaw) * cp).normalize();
    u.uSun.value = m.sun; u.uAmb.value = m.amb; u.uSunCol.value = v3(m.sunCol); u.uShade.value = v3(m.shade); u.uFogCol.value = v3(m.fog); u.uFogNear.value = m.fogNear; u.uFogFar.value = m.fogFar; u.uPaper.value.copy(v3(m.paper)); u.uSnow.value = m.snow ?? 0;
    const s = this.skyMat.uniforms; s.uSkyTop.value = v3(m.skyTop); s.uSkyLow.value = v3(m.skyLow); s.uSkyTone.value = m.skyTone; s.uDeep.value = v3(m.deep ?? 0x3a4a70); s.uAbyss.value = m.abyss ? 1 : 0;
    this.comp.uniforms.uLine.value = v3(m.line ?? 0x262433); this.fxaa.uniforms.uSat.value = m.sat ?? 1.1;
    this.camS.position.copy(this.sunDir).multiplyScalar(260); this.camS.up.set(0, 1, 0.01); this.camS.lookAt(0, 0, 0); this.camS.updateMatrixWorld(); this.camS.updateProjectionMatrix();
    u.mShS.value.multiplyMatrices(this.camS.projectionMatrix, this.camS.matrixWorldInverse);
  }
  setLights(l: PointLight[]) {
    const n = Math.min(l.length, this.light ? 4 : S.MAX_LIGHTS), P = this.u.uLP.value as THREE.Vector4[], C = this.u.uLC.value as THREE.Vector4[];
    for (let i = 0; i < n; i++) { P[i].set(l[i].x, l[i].y, l[i].z, l[i].r); C[i].set(l[i].col[0], l[i].col[1], l[i].col[2], l[i].k); } this.u.uNL.value = n;
  }
  bakeStatic(scene: THREE.Scene) {
    const old = scene.overrideMaterial; scene.overrideMaterial = this.stDepth; this.gl.setRenderTarget(this.shS); this.gl.clear(true, true, false); this.gl.render(scene, this.camS); scene.overrideMaterial = old;
  }
  /** World pixel size at distance 1, in virtual 1080p pixels: keeps strokes the same on every display. */
  private pix() { return (2 * Math.tan((this.cam.fov * Math.PI) / 360)) / 1080; }

  render(time: number, statics: THREE.Scene[], grass: THREE.Scene | null, focus: { x: number; y: number; z: number }, shadowR = 30, castStatic: THREE.Scene | null = null) {
    const gl = this.gl, u = this.u; gl.info.reset();
    u.uTime.value = time; this.boilFrame = Math.floor(time * 8) % 240; u.uBoil.value = this.boilFrame; u.uBoilAmt.value = this.boilAmt; u.uPix.value = this.pix();
    this.cam.updateMatrixWorld();
    if (castStatic) this.bakeStatic(castStatic);
    // moving casters, snapped to whole texels so edges do not crawl
    const cd = this.camD, tx = (shadowR * 2) / this.shD.width; cd.left = -shadowR; cd.right = shadowR; cd.top = shadowR; cd.bottom = -shadowR; cd.updateProjectionMatrix(); cd.up.set(0, 1, 0.01); cd.position.copy(this.sunDir).multiplyScalar(80); cd.lookAt(0, 0, 0); cd.updateMatrixWorld();
    const R = new THREE.Vector3().setFromMatrixColumn(cd.matrixWorld, 0), U = new THREE.Vector3().setFromMatrixColumn(cd.matrixWorld, 1), f = new THREE.Vector3(focus.x, focus.y, focus.z);
    const a = f.dot(R), b = f.dot(U); f.addScaledVector(R, Math.round(a / tx) * tx - a).addScaledVector(U, Math.round(b / tx) * tx - b);
    cd.position.add(f); cd.updateMatrixWorld(); u.mShD.value.multiplyMatrices(cd.projectionMatrix, cd.matrixWorldInverse);
    this.ink.flush(); this.ink.depthMode(true); gl.setRenderTarget(this.shD); gl.clear(true, true, false); gl.render(this.ink.solid, cd); this.ink.depthMode(false);
    gl.setRenderTarget(this.gbuf); gl.setClearColor(0x000000, 0); gl.clear(true, true, false);
    for (const s of statics) gl.render(s, this.cam);
    gl.render(this.ink.solid, this.cam); if (grass) gl.render(grass, this.cam);
    gl.render(this.ink.decals, this.cam); gl.render(this.sky, this.cam); gl.render(this.ink.fx, this.cam);
    const c = this.comp.uniforms; c.tCol.value = this.gbuf.textures[0]; c.tDat.value = this.gbuf.textures[1]; c.tDepth.value = this.gbuf.depthTexture; c.uRes.value.set(this.gbuf.width, this.gbuf.height); c.uS.value = this.gbuf.height / Math.max(620, Math.min(1080, this.height)); c.uEdge.value = this.edge; c.uGrid.value = this.grid; c.uFlash.value = this.flash;
    this.quadMesh.material = this.comp; gl.setRenderTarget(this.page); gl.render(this.quad, this.qcam);
    this.fxaa.uniforms.tCol.value = this.page.texture; this.fxaa.uniforms.uRes.value.set(this.page.width, this.page.height); this.quadMesh.material = this.fxaa; gl.setRenderTarget(null); gl.render(this.quad, this.qcam);
  }

  /** Adaptive resolution: ease the internal size toward a steady 60 FPS. */
  tune(ms: number) {
    if (this.forcedScale) { if (this.scale !== this.forcedScale) { this.scale = this.forcedScale; this.alloc(); } return; }
    if (!this.adaptive || ms > 250) return;
    this.frameMs += (ms - this.frameMs) * 0.06; this.settle += ms; if (this.settle < 700) return;
    let s = this.scale; if (this.frameMs > 19) s *= this.frameMs > 28 ? 0.82 : 0.91; else if (this.frameMs < 17.2 && s < 1) s *= 1.05;
    if (this.light) {
      // phones that save power run at a fixed 30 frames whatever we draw: when fewer pixels do not help, give the sharpness back
      if (s < this.scale) { this.stuck = this.before && this.frameMs > this.before * 0.93 ? this.stuck + 1 : 0; this.before = this.frameMs; if (this.stuck >= 2) { this.floor = 0.8; this.stuck = 0; this.retry = 60; } } else this.before = 0;
      if (this.floor > 0.45 && --this.retry <= 0) { this.floor = 0.45; this.before = 0; } s = Math.max(s, this.floor);
    }
    s = clamp(s, 0.45, 1); if (Math.abs(s - this.scale) > 0.02 || (s === 1 && this.scale !== 1)) { this.scale = s; this.alloc(); this.settle = 0; } else this.settle = 400;
  }
  get fps() { return 1000 / this.frameMs; }
}
