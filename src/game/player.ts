// Turns keys and mouse into movement, aim and skills, and flies the two cameras.
import type { Input } from '../core/input';
import type { Match } from './match';
import type { View } from '../view/view';
import type { CastResult } from './game';
import { Unit, isStruct } from './unit';
import { save } from '../core/save';
import { touch, vp } from '../core/screen';
import { ULT_LEVEL } from './defs';
import { angleLerp, clamp, damp, distXZ, lerp, wrapAngle, yawOf } from '../core/math';

export const KEYS = ['Mouse2', 'KeyQ', 'KeyE', 'KeyR'];
export interface PlayerUi { msg(t: string, kind?: 'deny' | 'info'): void; shop(): void; pause(): void; toggleHud(): void; mute(): void; hitMark(crit: boolean, kill: boolean): void }

export class Player {
  yaw: number; pitch = -0.16; dist = 6.2; high = 25; tactical: boolean; private look = { yaw: 0, pitch: 0 }; free = false; aim = { x: 0, y: 0, z: 0 }; under: Unit | null = null; lock: Unit | null = null; private turnTo: number | null = null; hold = -1; holdOk = false; private buf: { slot: number; t: number } | null = null; private cam = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, set: false }; curX = 0; curY = 0; range = 0; inRange = false; shakeT = 0; private camK = 1; private dodgeBuf = 0; enabled = true; private atkHot = 0; private lookT = 0; denied: Record<string, number> = {}; fired: Record<string, number> = {};
  constructor(readonly m: Match, readonly V: View, readonly input: Input, readonly ui: PlayerUi) { this.yaw = m.g.spawn.yaw; this.tactical = save.set.tactical; this.curX = vp.w / 2; this.curY = vp.h / 2; }

  /** Once per drawn frame: read input, move the camera, work out where we aim. */
  frame(dt: number, a: number) {
    const { m, input: I } = this, g = m.g, P = m.P; const s = save.set; const W = vp.w, H = vp.h, hand = touch.on; const sens = (hand ? 5.6 / Math.max(W, H) : 0.0023) * s.sens;
    this.free = I.is('KeyC') || (hand && this.tactical && I.looking); if (hand) { this.curX = W / 2; this.curY = H / 2; } else if (I.locked) { this.curX = clamp(this.curX + I.dx * s.sens, 4, W - 4); this.curY = clamp(this.curY + I.dy * s.sens, 4, H - 4); } else { this.curX = I.mx; this.curY = I.my; }
    if (!this.tactical) {
      const inv = s.invert ? -1 : 1; let dx = I.dx, dy = I.dy; if (hand) { dy *= 0.72; this.follow(dt); } else if (!I.locked) { const ex = (I.mx - W / 2) / (W / 2), ey = (I.my - H / 2) / (H / 2); const e = (v: number) => Math.sign(v) * Math.max(0, Math.abs(v) - 0.72) * 3.2; dx += e(ex) * 640 * dt; dy += e(ey) * 260 * dt; } // without pointer lock the screen edges keep turning the view
      if (dx || dy) this.turnTo = null; if (this.free) { this.look.yaw -= dx * sens; this.look.pitch = clamp(this.look.pitch - dy * sens * inv, -0.9, 0.7); } else { this.yaw = wrapAngle(this.yaw - dx * sens); this.pitch = clamp(this.pitch - dy * sens * inv, -1.15, 0.62); const d = damp(14, dt); this.look.yaw -= this.look.yaw * d; this.look.pitch -= this.look.pitch * d; }
      if (this.turnTo !== null) { this.yaw = angleLerp(this.yaw, this.turnTo, damp(12, dt)); if (Math.abs(wrapAngle(this.turnTo - this.yaw)) < 0.02) this.turnTo = null; }
    } else if (this.free) { this.look.yaw -= I.dx * sens; } else this.look.yaw -= this.look.yaw * damp(10, dt);
    if (I.wheel) { if (this.tactical) this.high = clamp(this.high * (1 + I.wheel * 0.1), 13, 44); else this.dist = clamp(this.dist * (1 + I.wheel * 0.1), 3, 13); }
    for (const c of I.pressed) this.press(c); for (const c of I.released) this.release(c); if (this.hold >= 0 && !I.is(KEYS[this.hold])) this.hold = -1;
    if (this.lock && (this.lock.dead || this.lock.gone || distXZ(this.lock.pos, P.pos) > 42)) this.lock = null; this.camera(dt, a); this.aiming(); this.V.indicator = null;
    if (this.hold >= 0 && !P.dead && !I.cancel) { const r = g.ready(P, this.hold); this.holdOk = r === 'ok' || r === 'busy'; const A = this.aimFor(this.hold); this.V.indicator = { slot: this.hold, x: A.x, z: A.z, yaw: A.yaw, ok: this.holdOk }; }
  }
  private press(c: string) {
    const { m } = this, g = m.g, P = m.P; const k = KEYS.indexOf(c); if (k >= 0) { this.skillDown(k); return; }
    switch (c) { case 'Space': if (!P.dead) g.jump(P); break; case 'ShiftLeft': case 'ShiftRight': this.dodge(); break; case 'KeyF': { const i = g.interactable(); if (i) i.use(); else if (!P.dead) this.ui.msg('Ở đây không có gì để nhặt', 'deny'); break; } case 'KeyB': if (g.canShop) this.ui.shop(); else this.ui.msg(P.dead ? 'Đang chờ được vẽ lại' : 'Cửa hàng chỉ mở ở căn cứ hoặc giữa các đợt', 'deny'); break; case 'KeyX': this.next(); break; case 'KeyV': this.tactical = !this.tactical; save.set.tactical = this.tactical; this.cam.set = false; this.look.yaw = this.look.pitch = 0; if (this.tactical) { this.curX = vp.w / 2; this.curY = vp.h * 0.4; } this.ui.msg(this.tactical ? (touch.on ? 'Góc nhìn chiến thuật' : 'Góc nhìn chiến thuật: ngắm bằng con trỏ') : 'Góc nhìn sau lưng', 'info'); break; case 'KeyM': this.ui.mute(); break; case 'KeyH': this.ui.toggleHud(); break; case 'KeyP': this.ui.pause(); break; case 'Escape': this.ui.pause(); break; }
  }
  private dodge() { const { m } = this, P = m.P; if (P.dead) { this.ui.msg('Đang chờ được vẽ lại', 'deny'); return; } const d = this.moveDir(); if (m.g.tryDodge(P, d.x, d.z)) return; if (P.dodge < 1) this.ui.msg('Chưa hồi lượt né', 'deny'); else if (P.has('root')) this.ui.msg('Bạn đang bị trói chân', 'deny'); else if (P.helpless) this.ui.msg('Đang bị khống chế', 'deny'); else this.dodgeBuf = 0.25; }
  /** Every press answers: cast, preview, or a short reason why not. */
  private skillDown(k: number) { const g = this.m.g, P = this.m.P; const r = P.dead ? 'stun' : g.ready(P, k); if (r !== 'ok' && r !== 'busy') { this.deny(k, r); if (r === 'locked' || P.dead) return; this.hold = save.set.quick ? -1 : k; return; } if (save.set.quick) this.cast(k); else { this.hold = k; g.audio.play('scratch', undefined, undefined, undefined, 0.35); } }
  private release(c: string) { const k = KEYS.indexOf(c); if (k < 0 || this.hold !== k) return; this.hold = -1; this.cast(k, true); }
  private cast(k: number, quiet = false) { const g = this.m.g, P = this.m.P; if (P.dead) return; const r = g.tryCast(P, k, this.aimFor(k)); if (r === 'ok') { this.fired[k] = (this.fired[k] ?? 0) + 1; return; } if (r === 'busy') { this.buf = { slot: k, t: 0.45 }; return; } if (!quiet) this.deny(k, r); }
  private deny(k: number, r: CastResult) { const P = this.m.P, s = P.skills[k], d = P.def!.skills[k]; this.denied[r] = (this.denied[r] ?? 0) + 1; const t = P.dead ? 'Đang chờ được vẽ lại' : r === 'cd' ? `${d.name}: còn ${s.cd.toFixed(1).replace('.', ',')} giây` : r === 'mana' ? 'Không đủ mana' : r === 'silence' ? 'Bạn đang bị câm lặng' : r === 'locked' ? `Chiêu cuối mở ở cấp ${ULT_LEVEL}` : 'Đang bị khống chế'; this.ui.msg(t, 'deny'); }
  private next() { const { m } = this, g = m.g, P = m.P; const T = g.units.filter(u => g.enemies(P, u) && distXZ(u.pos, P.pos) < 32 && (u.seen || !u.hidden) && !(u.team === 2 && !u.data.angry && distXZ(u.pos, P.pos) > 12)).sort((a, b) => (a.isChamp ? 0 : 1) - (b.isChamp ? 0 : 1) || distXZ(a.pos, P.pos) - distXZ(b.pos, P.pos)); if (!T.length) { this.ui.msg('Không thấy mục tiêu nào ở gần', 'deny'); this.lock = null; return; } const i = this.lock ? T.indexOf(this.lock) : -1; if (touch.on && i === T.length - 1) { this.lock = null; this.ui.msg('Đã bỏ khóa mục tiêu', 'info'); return; } this.lock = T[(i + 1) % T.length]; if (!this.tactical) this.turnTo = yawOf(this.lock.pos.x - P.pos.x, this.lock.pos.z - P.pos.z); g.audio.play('click', undefined, undefined, undefined, 0.6); }

  /** Touch: with a locked target the view turns after it by itself, unless a finger is turning it. */
  private follow(dt: number) { const P = this.m.P, L = this.lock; this.lookT = this.input.looking ? 0.7 : this.lookT - dt; if (!L || L.dead || P.dead || this.lookT > 0 || this.hold >= 0) return; const w = yawOf(L.pos.x - P.pos.x, L.pos.z - P.pos.z); if (distXZ(L.pos, P.pos) > 1.2) this.yaw = angleLerp(this.yaw, w, damp(3.2, dt)); }
  /** Screen direction (right, up) to a direction on the ground. */
  private ground(r: number, f: number) { const y = this.tactical ? Math.PI + this.look.yaw : this.yaw, s = Math.sin(y), c = Math.cos(y); return { x: s * f - c * r, z: c * f + s * r }; }

  moveDir() { const I = this.input; if (touch.on && (I.ax || I.ay)) return this.ground(I.ax, I.ay); const f = (I.is('KeyW', 'ArrowUp') ? 1 : 0) - (I.is('KeyS', 'ArrowDown') ? 1 : 0), r = (I.is('KeyD', 'ArrowRight') ? 1 : 0) - (I.is('KeyA', 'ArrowLeft') ? 1 : 0); if (!f && !r) return { x: 0, z: 0 }; const y = this.tactical ? Math.PI + this.look.yaw : this.yaw; const l = Math.hypot(f, r); const s = Math.sin(y), c = Math.cos(y); return { x: (s * f - c * r) / l, z: (c * f + s * r) / l }; }
  /** Once per physics step, before the simulation moves. */
  step(dt: number) {
    const { m, input: I } = this, g = m.g, P = m.P; if (m.state !== 'play' || !this.enabled) { P.move.x = P.move.z = 0; P.wantAtk = false; return; } const d = this.moveDir(); P.move.x = d.x; P.move.z = d.z; if (P.dead) { P.wantAtk = false; this.buf = null; return; }
    this.atkHot = I.is('Mouse0') ? 0.5 : this.atkHot - dt; const A = this.aimFor(-1); P.aim = A; P.pitch = lerp(P.pitch, clamp(this.tactical ? 0 : this.pitch + 0.12, -0.6, 0.5), damp(14, dt)); const skillCast = P.cast && P.cast.skill && !P.cast.fired; if (!P.helpless && !P.dash && !skillCast && !P.has('spin')) { const w = P.combatT < 2.2 || I.is('Mouse0') || this.hold >= 0 || !this.tactical || !(d.x || d.z) ? A.yaw : yawOf(d.x, d.z); if (!this.free || I.is('Mouse0')) P.yaw = angleLerp(P.yaw, w, damp(20, dt)); }
    P.wantAtk = I.is('Mouse0'); if (this.dodgeBuf > 0) { this.dodgeBuf -= dt; if (g.tryDodge(P, d.x, d.z)) this.dodgeBuf = 0; } if (this.buf) { this.buf.t -= dt; const r = g.tryCast(P, this.buf.slot, this.aimFor(this.buf.slot)); if (r === 'ok') { this.fired[this.buf.slot] = (this.fired[this.buf.slot] ?? 0) + 1; this.buf = null; } else if (r !== 'busy' || this.buf.t <= 0) { if (r !== 'busy') this.deny(this.buf.slot, r); this.buf = null; } }
  }

  // ------------------------------------------------------------- aiming
  private ray(sx: number, sy: number) { const c = this.V.R.cam; const e = c.matrixWorld.elements; const t = Math.tan((c.fov * Math.PI) / 360), X = sx * t * c.aspect, Y = sy * t; const x = e[0] * X + e[4] * Y - e[8], y = e[1] * X + e[5] * Y - e[9], z = e[2] * X + e[6] * Y - e[10], l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; }
  private aiming() {
    const { m, V } = this, g = m.g, P = m.P, W = g.world, C = V.R.cam.position; const nx = this.tactical ? (this.curX / vp.w) * 2 - 1 : 0, ny = this.tactical ? 1 - (this.curY / vp.h) * 2 : 0; if (this.free && !this.tactical) return; if (touch.on && this.tactical) { this.ahead(); return; } const r = this.ray(nx, ny); const pd = Math.hypot(P.pos.x - C.x, P.pos.y + 1.2 - C.y, P.pos.z - C.z);
    let t = 90; const L = 90; for (let k = 1; k <= 60; k++) { const q = (k / 60) * (k / 60) * L; if (q < pd * 0.6) continue; if (C.y + r.y * q < W.ground(C.x + r.x * q, C.z + r.z * q)) { let a = ((k - 1) / 60) ** 2 * L, b = q; for (let i = 0; i < 8; i++) { const h = (a + b) / 2; if (C.y + r.y * h < W.ground(C.x + r.x * h, C.z + r.z * h)) b = h; else a = h; } t = b; break; } }
    if (!this.tactical) { const h = W.cast(C.x + r.x * pd, C.y + r.y * pd, C.z + r.z * pd, C.x + r.x * t, C.y + r.y * t, C.z + r.z * t, 0.05, c => c.sec?.matter === 'leaf'); if (h) t = pd + (t - pd) * h.t; }
    // the unit closest to the aim line, with a little help for small targets
    let best: Unit | null = null, bs = 1; for (const u of g.units) { if (!g.enemies(P, u) || (u.hidden && !u.seen)) continue; const ox = u.pos.x - C.x, oy = u.pos.y + u.height * 0.55 - C.y, oz = u.pos.z - C.z; const al = ox * r.x + oy * r.y + oz * r.z; if (al < pd * 0.5 || al > 80 || (al > t + 3 + u.radius && !this.tactical)) continue; const e = Math.sqrt(Math.max(0, ox * ox + oy * oy + oz * oz - al * al)); const lim = (Math.max(u.radius, u.height * 0.4) + 0.35 + al * 0.018) * (touch.on ? 1.7 : 1); let s = e / lim; if (u === this.lock) s *= 0.4; if (u.isChamp) s *= 0.85; if (s < bs) { bs = s; best = u; } }
    this.under = best; if (best) { this.aim.x = best.pos.x; this.aim.y = best.pos.y; this.aim.z = best.pos.z; } else { this.aim.x = C.x + r.x * t; this.aim.y = C.y + r.y * t; this.aim.z = C.z + r.z * t; const dx = this.aim.x - P.pos.x, dz = this.aim.z - P.pos.z; if (!this.tactical && Math.hypot(dx, dz) < 5) { this.aim.x = P.pos.x + Math.sin(this.yaw) * 6; this.aim.z = P.pos.z + Math.cos(this.yaw) * 6; } }
    this.range = P.def?.range ?? 3; const T = best; this.inRange = !!T && distXZ(T.pos, P.pos) - T.radius < this.range;
  }
  /** Tactical view on touch: there is no cursor, so aim where the figure faces and mark whoever is close. */
  private ahead() { const P = this.m.P, d = this.moveDir(); const y = d.x || d.z ? yawOf(d.x, d.z) : P.yaw; this.aim.x = P.pos.x + Math.sin(y) * 6; this.aim.z = P.pos.z + Math.cos(y) * 6; this.aim.y = P.pos.y; this.range = P.def?.range ?? 3; this.under = this.auto(this.range + 5); this.inRange = !!this.under && distXZ(this.under.pos, P.pos) - this.under.radius < this.range; }
  /** Touch aim help: the most sensible enemy within reach, in front of the camera or anywhere around in the tactical view. */
  private auto(reach: number): Unit | null {
    const { m } = this, g = m.g, P = m.P; let best: Unit | null = null, bs = 1e9; for (const u of g.units) { if (!g.enemies(P, u) || u.dead || u.invuln || (u.hidden && !u.seen)) continue; const d = distXZ(u.pos, P.pos) - u.radius; if (d > reach) continue; const a = Math.abs(wrapAngle(yawOf(u.pos.x - P.pos.x, u.pos.z - P.pos.z) - this.yaw)); if (!this.tactical && a > 1.15 && d > 2.2) continue;
      let s = d + (this.tactical ? 0 : a * 5); if (u === this.lock) s -= 30; if (u.isChamp || u.kind === 'boss' || u.kind === 'heart') s -= 3; if (isStruct(u.kind) && u.kind !== 'heart') s += 5; if (u.team === 2 && !u.data.angry) s += 12; if (s < bs) { bs = s; best = u; } } return best;
  }
  aimFor(slot: number) {
    const { m } = this, g = m.g, P = m.P; let x = this.aim.x, z = this.aim.z, T = this.under; const d = slot >= 0 ? P.def!.skills[slot] : null;
    if (touch.on) {
      const reach = d ? (d.range > 60 ? 45 : d.range || 6) : P.range; const D = d ? this.input.drag[KEYS[slot]] : null; if (D) { const l = Math.min(1, Math.hypot(D.x, D.y)), q = this.ground(D.x, D.y), k = (Math.max(0.12, l) * reach) / (Math.hypot(q.x, q.z) || 1); x = P.pos.x + q.x * k; z = P.pos.z + q.z * k; const near = d!.shape === 'target' ? g.nearest(x, z, 5.5, u => g.enemies(P, u) && !isStruct(u.kind) && (u.seen || !u.hidden)) : null; return near ? g.aimAt(P, near.pos.x, near.pos.z, near) : g.aimAt(P, x, z, null); }
      if ((slot >= 0 || this.atkHot > 0) && (!T || distXZ(T.pos, P.pos) - T.radius > reach + 1)) { const n = this.auto(reach + 1); if (n) { T = n; x = n.pos.x; z = n.pos.z; } }
    }
    if (this.lock && !T && g.enemies(P, this.lock)) { const a = Math.abs(wrapAngle(yawOf(this.lock.pos.x - P.pos.x, this.lock.pos.z - P.pos.z) - yawOf(x - P.pos.x, z - P.pos.z))); if (a < 0.45) { T = this.lock; x = T.pos.x; z = T.pos.z; } }
    // sword swings lean towards somebody within reach instead of cutting air
    if (slot < 0 && !P.def!.ranged && (!T || distXZ(T.pos, P.pos) > P.range + 2.5)) { const y = yawOf(x - P.pos.x, z - P.pos.z); let b: Unit | null = null, bs = 1.05; for (const u of g.units) { if (!g.enemies(P, u) || distXZ(u.pos, P.pos) - u.radius > P.range + 0.6) continue; const a = Math.abs(wrapAngle(yawOf(u.pos.x - P.pos.x, u.pos.z - P.pos.z) - y)); if (a < bs) { bs = a; b = u; } } if (b) { T = b; x = b.pos.x; z = b.pos.z; } }
    if (d?.shape === 'target' && !T) { const n = g.nearest(x, z, 5.5, u => g.enemies(P, u) && !isStruct(u.kind)); if (n) { T = n; x = n.pos.x; z = n.pos.z; } } if (T && d && (d.shape === 'line' || d.shape === 'global') && !isStruct(T.kind) && !this.tactical) { /* the crosshair stays honest: no lead is added for the player */ } const a = g.aimAt(P, x, z, T && !T.dead ? T : null); return a;
  }

  // ------------------------------------------------------------- cameras
  private camera(dt: number, a: number) {
    const { m, V } = this, P = m.P, W = m.g.world, c = this.cam, cam = V.R.cam; const px = lerp(P.prev.x, P.pos.x, a), pz = lerp(P.prev.z, P.pos.z, a); let py = lerp(P.prev.y, P.pos.y, a); if (P.floor > -20 && P.lifted) py = lerp(py, P.floor, 0.6); if (P.dead) py = Math.max(py, -4); const h = (P.rig?.height ?? 1.8); const k = c.set ? damp(P.lifted ? 7 : 16, dt) : 1; c.tx = lerp(c.tx, px, c.set ? damp(24, dt) : 1); c.tz = lerp(c.tz, pz, c.set ? damp(24, dt) : 1); c.ty = lerp(c.ty, py, k);
    let ex: number, ey: number, ez: number, lx: number, ly: number, lz: number;
    if (this.tactical) { const y = Math.PI + this.look.yaw, H = this.high; const ox = -Math.sin(y) * H * 0.62, oz = -Math.cos(y) * H * 0.62; const ax = clamp((this.curX / vp.w) * 2 - 1, -1, 1), ay = clamp((this.curY / vp.h) * 2 - 1, -1, 1); const sx = -Math.cos(y) * ax * H * 0.07 - Math.sin(y) * ay * H * 0.07, sz = Math.sin(y) * ax * H * 0.07 - Math.cos(y) * ay * H * 0.07; lx = c.tx + sx - ox * 0.06; ly = c.ty + 0.8; lz = c.tz + sz - oz * 0.06; ex = c.tx + ox + sx; ey = c.ty + H; ez = c.tz + oz + sz; }
    else { const y = this.yaw + this.look.yaw, p = clamp(this.pitch + this.look.pitch, -1.25, 0.75), cp = Math.cos(p), sp = Math.sin(p); const fx = Math.sin(y) * cp, fy = sp, fz = Math.cos(y) * cp; const sh = 0.42 + this.dist * 0.055, D = this.dist * (P.radius > 0.6 ? 1.12 : 1); const ax = c.tx - Math.cos(y) * sh, az = c.tz + Math.sin(y) * sh, ay = c.ty + h * 0.94 + 0.18 + D * 0.045; const bx = ax - fx * D, by = ay - fy * D + 0.1, bz = az - fz * D; const t = W.camRay(c.tx, ay, c.tz, bx, by, bz); this.camK = t < this.camK ? t : lerp(this.camK, t, damp(5, dt)); const q = this.camK; ex = lerp(c.tx, bx, q); ey = lerp(ay, by, q); ez = lerp(c.tz, bz, q); const g = W.ground(ex, ez) + 0.35; if (ey < g && g > -10) ey = g; lx = ex + fx * 10; ly = ey + fy * 10; lz = ez + fz * 10; }
    const sk = m.g.shake * m.g.shake * save.set.shake; if (sk > 0.001) { this.shakeT += dt; const T = this.shakeT * 46, A = sk * (this.tactical ? 0.5 : 0.22); const jx = Math.sin(T) * A, jy = Math.sin(T * 1.31 + 1) * A; ex += jx; ey += jy; lx += jx * 1.6; ly += jy * 1.8; } c.set = true; cam.position.set(ex, ey, ez); cam.up.set(0, 1, 0); cam.lookAt(lx, ly, lz); const run = P.has('haste') || P.dash ? 4 : 0; const fov = (this.tactical ? 46 : 60) + run; if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = lerp(cam.fov, fov, damp(8, dt)); cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
  }
}
