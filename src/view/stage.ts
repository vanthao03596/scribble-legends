// Menu backdrop: the chosen champion comes alive on a notebook page lying on a desk.
import type { Renderer, Mood } from '../render/renderer';
import { HeightField } from '../render/scenery';
import { StaticWorld, type Prim } from '../render/geo';
import { rawMat } from '../render/draw';
import * as S from '../render/shaders';
import { Rig, type Motion } from '../anim/rig';
import { CARRY, CLIPS } from '../anim/clips';
import { FIGURES, Pen, setInkTime, type FigureDef } from '../anim/figures';
import { CHAMPS } from '../game/defs';
import { phone } from '../core/screen';
import { clamp, damp, hex, qAxis, qMul, rand, type RGB } from '../core/math';

const MOOD: Mood = { sunYaw: 0.75, sunPitch: 0.86, sun: 0.7, amb: 0.46, sunCol: 0xfff4dc, shade: 0x6c6ca6, fog: 0xf7f0dd, fogNear: 22, fogFar: 60, skyTop: 0xf7f0dd, skyLow: 0xf7f0dd, skyTone: 0.0, paper: 0xf7f0dd };
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; d: number; r: number; c: RGB }

export class Stage {
  private stat: StaticWorld; private hf = new HeightField(); private pen: Pen; private rig!: Rig; private fig!: FigureDef; id = ''; time = 0; yaw = 0; private yawV = 0; drag = false; private flairT = 3; private enter = 1; private bits: Bit[] = []; private y = 0; private vy = 0; private first = true;
  constructor(readonly R: Renderer) {
    this.pen = new Pen(R.ink); this.hf.fill(() => 0); this.hf.upload(); const st = (this.stat = new StaticWorld(rawMat(S.STATIC_VS, S.STATIC_FS, R.u))); const c = (h: number) => hex(h); const p = (g: Prim['g'], x: number, y: number, z: number, sx: number, sy: number, sz: number, col: number, o: Partial<Prim> = {}): Prim => ({ g, x, y, z, sx, sy, sz, c: c(col), ...o });
    // notebook: a stack of pages, ruled squares, a red margin and a wire spiral
    st.add([p('box', 0, -0.55, 4, 90, 0.5, 90, 0xd9b483)], -1, 11); st.add([p('box', 0, -0.17, 0, 17.4, 0.26, 21, 0x4a82c4)], -1, 40); st.add([p('box', 0.1, -0.025, 0, 16.6, 0.05, 20.2, 0xfbf6e6)], -1, 60); const lines: Prim[] = []; for (let i = -10; i <= 10; i++) if (Math.abs(i * 0.8) < 8.2) lines.push(p('box', 0.1 + i * 0.8, 0.002, 0, 0.03, 0.012, 20, 0x9cc4ea, { lw: 0 })); for (let j = -12; j <= 12; j++) lines.push(p('box', 0.1, 0.002, j * 0.8, 16.4, 0.012, 0.03, 0x9cc4ea, { lw: 0 })); lines.push(p('box', -6.35, 0.004, 0, 0.05, 0.014, 20, 0xe07a80, { lw: 0 })); st.add(lines, -1, 60);
    for (let j = 0; j < 22; j++) st.add([p('torus', -8.35, 0.02, -9.5 + j * 0.9, 0.62, 0.62, 0.62, 0x9aa2ae)], -1, 80 + (j % 5));
    // desk clutter far larger than the figure
    const lay = (x: number, z: number, yaw: number, col: number, L: number, r: number, id: number) => { const s = Math.sin(yaw), k = Math.cos(yaw), q = qMul(qAxis(0, 1, 0, yaw), qAxis(1, 0, 0, Math.PI / 2)); const at = (d: number, g: Prim['g'], l: number, w: number, cc: number, o: Partial<Prim> = {}) => p(g, x + s * d, r, z + k * d, w, l, w, cc, { q, ...o }); st.add([at(0, 'cyl6', L, r * 2, col), at(-L / 2 - 0.22, 'cyl', 0.44, r * 2.04, 0xc8ccd4), at(-L / 2 - 0.68, 'cyl', 0.5, r * 1.9, 0xe98a96), at(L / 2 + 0.55, 'cone', 1.1, r * 1.96, 0xf0d6a8), at(L / 2 + 0.95, 'cone', 0.36, r * 0.66, 0x33303c)], -1, id); };
    lay(4.6, -5.6, -1.12, 0xf2b63a, 8, 0.44, 100); lay(-4.7, -4.4, 0.85, 0x3f7fc4, 7, 0.4, 120); lay(5.6, 3.8, 0.42, 0xd6404a, 6, 0.36, 140); st.add([p('box', -4.9, 0.55, 2.7, 1.9, 1.1, 3.0, 0xf4f0ec, { yaw: 0.5 }), p('box', -4.62, 0.55, 3.2, 1.96, 1.16, 1.8, 0x4a82c4, { yaw: 0.5 })], -1, 160); st.add([p('cyl', 2.5, 1.0, -8.2, 2.5, 2.0, 2.5, 0x2c3e86), p('cyl', 2.5, 2.2, -8.2, 1.5, 0.5, 1.5, 0x35303f), p('cyl', 2.5, 0.95, -8.2, 2.56, 0.9, 2.56, 0xf6f0dc)], -1, 180); for (let i = 0; i < 16; i++) { const a = rand(0, 6.28), r = rand(2.2, 6.5); st.add([p('blob', Math.cos(a) * r, 0.04, Math.sin(a) * r, rand(0.08, 0.2), 0.08, rand(0.07, 0.14), i % 3 ? 0xe8a0a8 : 0x8a8694)], -1, 200 + i); } st.finalize();
  }
  /** Bind this scene to the renderer again after a mission. */
  use() { const R = this.R; R.setMood(MOOD); R.u.tHeight.value = this.hf.tex; R.setLights([]); this.stat.dirty = true; R.cam.fov = 33; R.cam.updateProjectionMatrix(); R.flash = 0; }
  /** Shadows were set up anew: draw them again. */
  redo() { this.stat.dirty = true; }
  set(id: string) { if (this.id === id) return; this.id = id; const f = FIGURES[id]; this.fig = f; this.rig = new Rig(f.body, CARRY[f.carry], f.chains); this.y = this.first ? 0 : 1.6; this.vy = 0; this.enter = this.first ? 0 : 1; this.yaw = 0.18; this.yawV = 0; this.flairT = this.first ? 1.2 : 5.5; if (this.first) this.rig.play(CLIPS[f.clips].pose, 1, 'pose'); this.first = false; }
  private burst(n: number) { const col = hex(parseInt(CHAMPS[this.id].color.slice(1), 16)); for (let i = 0; i < n; i++) { const a = rand(0, 6.28), v = rand(1, 4.4); this.bits.push({ x: Math.cos(a) * 0.3, y: 0.1, z: Math.sin(a) * 0.3, vx: Math.cos(a) * v, vy: rand(1, 4), vz: Math.sin(a) * v, t: 0, d: rand(0.4, 0.9), r: rand(0.012, 0.03), c: i % 3 ? col : hex(0x3b3944) }); } }
  turn(dx: number) { this.yawV = dx * 0.55; this.yaw += dx * 0.009; }
  poke() { if (this.rig.clip) return; this.rig.play(CLIPS[this.fig.clips].pose, 1, 'pose'); this.flairT = 5; }
  frame(dt: number) {
    this.time += dt; const { R, rig, fig } = this, t = this.time; if (!this.drag) { this.yaw += this.yawV * dt * 0.4; this.yawV *= Math.exp(-dt * 3); if (Math.abs(this.yawV) < 0.05) this.yaw += (0.18 + Math.sin(t * 0.35) * 0.14 - this.yaw) * damp(0.9, dt); }
    if (this.enter) { this.vy -= 22 * dt; this.y += this.vy * dt; if (this.y <= 0) { this.y = 0; this.enter = 0; rig.play(CLIPS[fig.clips].pose, 1, 'pose'); this.burst(26); } } this.flairT -= dt; if (this.flairT < 0 && !rig.clip && !this.enter) { rig.play(CLIPS[fig.clips].flair, 1, 'flair'); this.flairT = 6 + rand(0, 3); }
    const steps = Math.max(1, Math.min(4, Math.round(dt * 60))); for (let i = 0; i < steps; i++) { const m: Motion = { x: 0, y: this.y, z: 0, vx: 0, vy: this.enter ? this.vy : 0, vz: 0, grounded: !this.enter, yaw: this.yaw, pitch: 0, moving: false, ground: () => 0, time: t + i / 60, wind: 1.1 }; rig.update(dt / steps, m); }
    const s = fig.body.s, H = rig.height, L = clamp(H * 1.0, 1.75, 2.6), aspect = R.cam.aspect; const D = (L / (2 * Math.tan((33 * Math.PI) / 360))) * (phone() ? 2.02 : 1.72) * clamp(1.72 / aspect, 1, 1.5); const sway = Math.sin(t * 0.23) * 0.05; const px = ((phone() ? 6 : 4) / 160) * 2 * Math.tan((33 * Math.PI) / 360) * aspect * D; R.cam.position.set(Math.sin(sway) * D - px, L * 0.86 + 0.35, Math.cos(sway) * D); R.cam.lookAt(-px, L * (phone() ? 0.27 : 0.47), 0); R.cam.updateMatrixWorld();
    const ink = R.ink; setInkTime(t); ink.begin(); const o = rig.interp(1); const opt = { id: 24, t, flash: 0, hole: 0, look: fig.look, lod: 0, ext: null }; this.pen.use(o, opt, s); fig.draw(this.pen, rig, opt); ink.decal('ring', 0, 0, this.yaw, Math.max(1.5, s * 1.6), Math.max(1.5, s * 1.6), hex(0x2f74c8), 1);
    for (const b of this.bits) { b.t += dt; b.vy -= 9 * dt; b.x += b.vx * dt; b.y = Math.max(0.03, b.y + b.vy * dt); b.z += b.vz * dt; const k = 1 - b.t / b.d; if (k > 0) ink.limb(b.x, b.y, b.z, b.x - b.vx * 0.05, b.y - b.vy * 0.05, b.z - b.vz * 0.05, b.r * k, b.r * 0.3 * k, b.c, 210, b.r * 99, 0.3, 0.6); } this.bits = this.bits.filter(b => b.t < b.d);
    const st = this.stat; R.render(t, [st.scene], null, { x: 0, y: 0, z: 0 }, 12, st.dirty ? st.scene : null); st.dirty = false;
  }
}
