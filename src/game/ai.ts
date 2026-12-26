// Brains: champions (rivals, allies and the autoplay tester), lane minions, jungle monsters and turrets.
import type { Game } from './game';
import { Unit, isMinion, isStruct, type Aim } from './unit';
import type { SkillDef } from './defs';
import { shoot, swapShadow, teamCol } from './skills';
import { COL } from './fx';
import { angleLerp, clamp, damp, distXZ, hex, rand, wrapAngle, yawOf } from '../core/math';

type Pt = { x: number; z: number };
export interface Goal extends Pt { r: number; kill?: Unit | null; hold?: boolean }

/** Follows a navigation path and writes the wish direction into unit.move. */
class Walker {
  path: Pt[] = []; i = 0; next = 0; gx = 1e9; gz = 1e9; stuck = 0; side = 0;
  constructor(readonly g: Game) {}
  go(u: Unit, x: number, z: number, stop = 0.6, dt = 1 / 60): boolean {
    const d = Math.hypot(x - u.pos.x, z - u.pos.z); if (d < stop) { u.move.x = u.move.z = 0; return true; } const T = this.g.time;
    if (T > this.next || Math.hypot(x - this.gx, z - this.gz) > 3) { const W = this.g.world; if (W.clearWalk(u.pos.x, u.pos.z, x, z)) this.path = [{ x, z }]; else this.path = W.path(u.pos.x, u.pos.z, x, z) ?? [{ x, z }]; this.i = 0; this.gx = x; this.gz = z; this.next = T + rand(0.9, 1.5); }
    let p = this.path[this.i] ?? { x, z }; if (Math.hypot(p.x - u.pos.x, p.z - u.pos.z) < 1 && this.i < this.path.length - 1) p = this.path[++this.i]; let dx = p.x - u.pos.x, dz = p.z - u.pos.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const moved = Math.hypot(u.pos.x - (u.data.lx ?? u.pos.x), u.pos.z - (u.data.lz ?? u.pos.z)); u.data.lt = (u.data.lt ?? 0) + dt; if (u.data.lt > 0.5) { if (moved < 0.45 && u.canMove) { this.stuck += 1; this.side = Math.random() < 0.5 ? 1 : -1; this.next = 0; } else this.stuck = 0; u.data.lt = 0; u.data.lx = u.pos.x; u.data.lz = u.pos.z; }
    if (this.stuck > 0) { const c = dx; dx = dx * 0.35 + dz * this.side; dz = dz * 0.35 - c * this.side; const m = Math.hypot(dx, dz) || 1; dx /= m; dz /= m; } u.move.x = dx; u.move.z = dz; return false;
  }
}
const face = (u: Unit, yaw: number, dt: number, r = 14) => { u.yaw = angleLerp(u.yaw, yaw, damp(r, dt)); };
const moveYaw = (u: Unit) => (u.move.x || u.move.z ? yawOf(u.move.x, u.move.z) : u.yaw);

// =================================================================== champions
export class ChampAI {
  w: Walker; think = 0; target: Unit | null = null; last: { x: number; z: number; t: number } | null = null; mode: 'push' | 'fight' | 'retreat' | 'search' = 'push'; strafe = 1; strafeT = 0; seen = new Map<object, { t: number; roll: boolean }>(); castT = 0.6; lane: Pt[] = []; li = 0;
  /** Missions steer an AI by giving it a goal; without one it follows its lane. */ goal: (() => Goal | null) | null = null; leash = 0; retreats = true; dive = false; aggro = 27; buyer = true; home: Pt | null = null; cornered = 0; react: number; dodge: number; acc: number; skillUse = 1;
  constructor(readonly g: Game, u: Unit) { this.w = new Walker(g); const d = g.diff; const ally = u.team === 0; this.react = ally ? 0.26 : d.react; this.dodge = ally ? 0.5 : d.dodge; this.acc = ally ? 0.75 : d.aim; this.think = rand(0, 0.15); }

  update(u: Unit, dt: number) {
    u.wantAtk = false; if (u.helpless) { u.move.x = u.move.z = 0; return; } this.think -= dt; this.castT -= dt; this.strafeT -= dt; this.cornered -= dt; if (this.think <= 0) { this.think = 0.12; this.decide(u); if (this.buyer) this.shop(u); }
    if (this.dodgeThings(u)) { face(u, moveYaw(u), dt); return; } const t = this.target;
    if (this.mode === 'retreat') { this.flee(u, dt); return; }
    if (t && !t.dead && this.mode === 'fight') { this.fight(u, t, dt); return; }
    if (this.mode === 'search' && this.last) { if (this.w.go(u, this.last.x, this.last.z, 1.5, dt)) { this.last = null; this.mode = 'push'; } face(u, moveYaw(u), dt); return; }
    this.advance(u, dt);
  }
  private shop(u: Unit) { const g = this.g; if (u === g.player && !g.canShop) return; if (u.items.length >= 4 || u.gold < 300) return; if (u !== g.player && distXZ(u.pos, u.home) > 14) return; const pref: Record<string, string[]> = { kaze: ['pencil', 'compass', 'eraser', 'ruler'], kitsu: ['lens', 'hourglass', 'inkwell', 'pencil'], dyna: ['pencil', 'compass', 'ruler', 'eraser'], piston: ['case', 'cover', 'hourglass', 'pencil'], valor: ['case', 'pencil', 'cover', 'eraser'] }; for (const id of pref[u.def!.id] ?? ['pencil', 'case', 'cover', 'eraser']) { const it = ITEM(id); if (!u.items.includes(it)) { if (u.gold >= it.cost) g.buy(u, it); return; } } }

  private score(u: Unit, t: Unit): number {
    const g = this.g, d = distXZ(u.pos, t.pos); if (d > this.aggro) return -1; if (!g.canSee(u, t, this.aggro)) return -1; let s = 0; if (t.isChamp) s = 60 - d * 2 + (1 - t.hp / t.maxHp) * 34 + (t.lifted || t.has('root') || t.has('stun') || t.has('charm') ? 16 : 0); else if (t.kind === 'heart') s = 58 - d * 1.4 + (1 - t.hp / t.maxHp) * 18; else if (t.kind === 'boss') s = 20 - d; else if (isMinion(t.kind)) s = 32 - d * 1.5 + (1 - t.hp / t.maxHp) * 14 + (t.kind === 'cart' ? 3 : 0); else if (isStruct(t.kind)) s = 34 - d; else if (t.team === 2) s = t.hurtT < 6 || t.data.angry ? 34 - d : -1; else s = 12 - d;
    if (t.passive) s -= 20; if (t === this.target) s += 8; const gl = this.goal?.(); if (gl?.kill === t) s += 40; if (this.leash && Math.hypot(t.pos.x - u.home.x, t.pos.z - u.home.z) > this.leash) return -1;
    if (!this.dive && !isStruct(t.kind)) { const tw = this.danger(u, t.pos.x, t.pos.z); if (tw) s -= t.hp < t.maxHp * 0.2 && u.hp > u.maxHp * 0.6 ? 12 : 46; } if (isStruct(t.kind) && t.kind === 'turret' && !this.turretOk(u, t)) s -= 60; return s;
  }
  /** An enemy turret that would shoot us at this spot. */
  private danger(u: Unit, x: number, z: number): Unit | null { for (const t of this.g.units) if (t.kind === 'turret' && !t.dead && t.team !== u.team && Math.hypot(t.pos.x - x, t.pos.z - z) < t.range + 0.8 && !this.turretOk(u, t)) return t; return null; }
  /** Wait for minions (or an ally tanking) before standing under a turret. */
  private turretOk(u: Unit, t: Unit) { if (t.passive || this.dive) return true; if (t.target === u) return u.hp > u.maxHp * 0.7 && t.hp < t.maxHp * 0.3; let n = 0; for (const v of this.g.units) if (v !== u && v.team === u.team && !v.dead && (isMinion(v.kind) || v.isChamp) && distXZ(v.pos, t.pos) < t.range) n++; return n >= (t.hp < t.maxHp * 0.35 ? 1 : 2); }

  private decide(u: Unit) {
    const g = this.g; let best: Unit | null = null, bs = 0; for (const t of g.units) { if (t === u || !g.enemies(u, t)) continue; const s = this.score(u, t); if (s > bs) { bs = s; best = t; } } const foes = g.units.filter(t => g.enemies(u, t) && (t.isChamp || t.kind === 'boss') && distXZ(t.pos, u.pos) < 24 && g.canSee(u, t));
    if (this.target && !best && this.target.isChamp && !this.target.dead) { this.last = { x: this.target.pos.x, z: this.target.pos.z, t: g.time }; this.mode = 'search'; } if (this.last && g.time - this.last.t > 4) { this.last = null; if (this.mode === 'search') this.mode = 'push'; } this.target = best;
    const f = u.hp / u.maxHp; const lose = foes.reduce((a, t) => a + (t.hp + t.shield) * (0.6 + t.atk / 130), 0), win = (u.hp + u.shield) * (0.6 + u.atk / 130) + g.units.filter(t => t !== u && t.team === u.team && t.isChamp && !t.dead && distXZ(t.pos, u.pos) < 16).reduce((a, t) => a + t.hp * 0.8, 0);
    if (this.mode === 'retreat' && u.hurtT < 1 && distXZ(u.pos, this.home ?? u.home) < 9 && g.nearest(u.pos.x, u.pos.z, 9, t => g.enemies(u, t))) { this.mode = 'fight'; this.cornered = 5; } // nowhere left to run: turn and fight
    if (this.retreats && this.cornered <= 0) { if (this.mode === 'retreat') { if (f > 0.72 || (f > 0.45 && !foes.length && distXZ(u.pos, this.home ?? u.home) > 60 && u.combatT > 7)) this.mode = 'push'; } else if (f < 0.27 && (foes.length === 0 || lose > win * 0.75)) this.mode = 'retreat'; else if (f < 0.42 && foes.length && lose > win * 2.4) this.mode = 'retreat'; }
    if (this.mode !== 'retreat') { if (best) this.mode = 'fight'; else if (this.mode === 'fight') this.mode = 'push'; }
  }

  /** Spot hostile shots and hatched warnings, then sidestep or roll depending on skill level. */
  private dodgeThings(u: Unit): boolean {
    const g = this.g; if (u.dash || !u.canMove) return false; const P = u.pos; if (this.seen.size > 60) this.seen.clear();
    const notice = (o: object) => { let s = this.seen.get(o); if (!s) { s = { t: g.time, roll: Math.random() < this.dodge }; this.seen.set(o, s); } return s.roll && g.time - s.t > this.react * 0.6; };
    for (const p of g.projs) { if (p.team === u.team || p.type === 'turret' || p.type === 'atk' || p.homing || p.back || p.wait > 0) continue; const dx = P.x - p.x, dz = P.z - p.z, al = dx * p.dx + dz * p.dz; if (al < -1 || al > (p.big ? 34 : 15)) continue; const off = dx * p.dz - dz * p.dx; const w = (p.fx.boom && p.big ? 3 : p.r) + u.radius + 0.5; if (Math.abs(off) > w || !notice(p)) continue; const s = off >= 0 ? 1 : -1; const eta = al / p.speed; const X = p.dz * s, Z = -p.dx * s; const need = (w - Math.abs(off)) / u.speed; if (eta < need + 0.12 && u.dodge >= 1) { g.tryDodge(u, X, Z); return false; } u.move.x = X; u.move.z = Z; if (!g.world.walkable(P.x + X * 1.6, P.z + Z * 1.6)) { u.move.x = -X; u.move.z = -Z; } return true; }
    for (const w of g.warns) { const foe = w.src ? w.src.team !== u.team : w.c === (u.team === 0 ? COL.red : COL.blue); if (!foe || !notice(w)) continue; const dx = P.x - w.x, dz = P.z - w.z; let X = 0, Z = 0, need = 0; if (w.k === 'circle' || w.k === 'wide' || w.k === 'cone') { const r = w.sx / 2 + u.radius + 0.3, l = Math.hypot(dx, dz); if (l > r) continue; if (w.k !== 'circle' && Math.abs(wrapAngle(yawOf(dx, dz) - w.yaw)) > 1.3) continue; X = l > 0.1 ? dx / l : 1; Z = l > 0.1 ? dz / l : 0; need = r - l; } else { const sx = Math.sin(w.yaw), sz = Math.cos(w.yaw), al = dx * sx + dz * sz, off = dx * sz - dz * sx; if (Math.abs(al) > w.sz / 2 + 1 || Math.abs(off) > w.sx / 2 + u.radius + 0.4) continue; const s = off >= 0 ? 1 : -1; X = sz * s; Z = -sx * s; need = w.sx / 2 + u.radius + 0.4 - Math.abs(off); } if (!g.world.walkable(P.x + X * need, P.z + Z * need)) continue; if (need / u.speed > w.d - w.t && u.dodge >= 1 && w.d - w.t < 0.3) { g.tryDodge(u, X, Z); return false; } u.move.x = X; u.move.z = Z; return true; }
    for (const z of g.zones) { if (z.team === u.team || !z.danger) continue; const dx = P.x - z.x, dz = P.z - z.z, l = Math.hypot(dx, dz); if (l > z.r + 0.6) continue; if (!notice(z)) continue; u.move.x = dx / (l || 1); u.move.z = dz / (l || 1); return true; } return false;
  }

  private flee(u: Unit, dt: number) {
    const g = this.g; const h = this.home ?? u.home; const foe = g.nearest(u.pos.x, u.pos.z, 14, t => g.enemies(u, t) && t.isChamp && g.canSee(u, t)); const pk = g.world.pickups.filter(p => p.ready && p.kind !== 'ink' && Math.hypot(p.x - u.pos.x, p.z - u.pos.z) < 40).sort((a, b) => Math.hypot(a.x - u.pos.x, a.z - u.pos.z) - Math.hypot(b.x - u.pos.x, b.z - u.pos.z))[0];
    if (pk && Math.hypot(pk.x - u.pos.x, pk.z - u.pos.z) < 1.8) g.take(u, pk); const G = pk && Math.hypot(pk.x - u.pos.x, pk.z - u.pos.z) < distXZ(u.pos, h) ? pk : h; const there = this.w.go(u, G.x, G.z, 1.2, dt); if (there || distXZ(u.pos, h) < 8) { if (u !== g.player && u.hurtT > 1.5) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.09 * dt); if (foe) this.mode = 'fight'; }
    face(u, moveYaw(u), dt); if (foe && this.castT <= 0) { const d = distXZ(foe.pos, u.pos); for (let i = 0; i < 4; i++) { const s = u.def!.skills[i]; if (g.ready(u, i) !== 'ok') continue; const a = this.aimSkill(u, foe, s); if (s.ai.use === 'escape' || s.ai.use === 'guard' || (s.ai.use === 'trap' && d < 9) || (s.shape === 'line' && d < s.ai.max && s.cast < 0.3 && d < 8)) { g.tryCast(u, i, a); this.castT = 0.5; break; } if (s.shape === 'dash') { const y = moveYaw(u); g.tryCast(u, i, { ...a, yaw: y, x: u.pos.x + Math.sin(y) * 8, z: u.pos.z + Math.cos(y) * 8 }); this.castT = 0.5; break; } } if (foe && d < 5 && u.dodge >= 1 && Math.random() < dt * 1.5 * this.dodge) g.tryDodge(u, u.move.x, u.move.z); if (u.def!.ranged && d < u.range && d > 6) { this.aimAtk(u, foe); u.wantAtk = true; } }
  }
  private aimAtk(u: Unit, t: Unit) { const a = this.g.aimAt(u, t.pos.x, t.pos.z, t); a.pitch = Math.atan2(t.cy - u.cy, Math.max(1, distXZ(u.pos, t.pos))); u.aim = a; }
  /** Lead the target: better players predict better. */
  private aimSkill(u: Unit, t: Unit, s: SkillDef): Aim { const f = s.fx.find(q => q.k === 'proj') as { speed: number } | undefined; const d = distXZ(u.pos, t.pos); const eta = s.cast + (f ? d / f.speed : 0.1); const k = this.acc * (t.has('root') || t.has('stun') || t.lifted ? 0 : 1); const e = (1 - this.acc) * Math.min(3, d * 0.16); return this.g.aimAt(u, t.pos.x + t.vel.x * eta * k + rand(-e, e), t.pos.z + t.vel.z * eta * k + rand(-e, e), t); }

  private fight(u: Unit, t: Unit, dt: number) {
    const g = this.g, d = distXZ(u.pos, t.pos), W = g.world; const reach = u.range + t.radius * 0.9; const yaw = yawOf(t.pos.x - u.pos.x, t.pos.z - u.pos.z); const los = d < 4 || isStruct(t.kind) || t.kind === 'heart' || W.los(u.pos.x, u.pos.z, t.pos.x, t.pos.z);
    face(u, yaw, dt, 16); this.aimAtk(u, t); u.pitch = u.aim.pitch; if (this.strafeT <= 0) { this.strafeT = rand(0.6, 1.5); this.strafe = Math.random() < 0.5 ? 1 : -1; }
    if (t.kind === 'shadow') return; const rng = u.def!.ranged; const want = rng ? reach * 0.78 : reach * 0.8; const nx = (t.pos.x - u.pos.x) / (d || 1), nz = (t.pos.z - u.pos.z) / (d || 1); const foe = rng ? g.nearest(u.pos.x, u.pos.z, 7, v => g.enemies(u, v) && (v.isChamp ? !v.def!.ranged : (v.kind === 'soldier' || v.kind === 'wolf' || v.kind === 'golem') && distXZ(v.pos, u.pos) < 5)) : null; const tw = t.kind === 'turret' ? null : this.danger(u, u.pos.x, u.pos.z);
    if (tw && !this.dive) { const l = distXZ(tw.pos, u.pos) || 1; this.w.go(u, u.pos.x + ((u.pos.x - tw.pos.x) / l) * 6, u.pos.z + ((u.pos.z - tw.pos.z) / l) * 6, 0.5, dt); if (d < reach && los) u.wantAtk = true; return; }
    if (d > want || !los) { this.w.go(u, t.pos.x, t.pos.z, Math.max(0.8, want * 0.9), dt); if (!los) face(u, moveYaw(u), dt); } else if (foe && d < 11) { const l = distXZ(foe.pos, u.pos) || 1; let X = (u.pos.x - foe.pos.x) / l, Z = (u.pos.z - foe.pos.z) / l; if (!W.walkable(u.pos.x + X * 3, u.pos.z + Z * 3)) { const q = X; X = Z * this.strafe; Z = -q * this.strafe; } u.move.x = X * 0.85 + nz * this.strafe * 0.5; u.move.z = Z * 0.85 - nx * this.strafe * 0.5; if (l < 4 && u.dodge >= 1 && Math.random() < dt * 2 * this.dodge) g.tryDodge(u, X, Z); } else if (isStruct(t.kind) || t.passive) { u.move.x = u.move.z = 0; } else { const c = d < want * 0.6 ? -0.5 : d > want * 0.95 ? 0.4 : 0; const X = nz * this.strafe * (rng ? 0.75 : 0.45) + nx * c, Z = -nx * this.strafe * (rng ? 0.75 : 0.45) + nz * c; if (W.walkable(u.pos.x + X * 2, u.pos.z + Z * 2) && !this.edge(u, X, Z)) { u.move.x = X; u.move.z = Z; } else { u.move.x = nx * 0.3; u.move.z = nz * 0.3; this.strafe *= -1; } }
    if (u.has('spin')) { this.w.go(u, t.pos.x, t.pos.z, 0.6, dt); return; }
    if (d < reach && los) u.wantAtk = true; if (this.castT <= 0 && !u.cast) { const c = this.pick(u, t, d, los); if (c >= 0) { const s = u.def!.skills[c]; const r = g.tryCast(u, c, this.aimSkill(u, t, s)); this.castT = r === 'ok' ? (this.combo(u, t) ? 0.12 : rand(0.25, 0.6) + this.react * 0.8) : 0.15; } else this.castT = 0.1; }
  }
  private edge(u: Unit, X: number, Z: number) { return this.g.world.abyss && this.g.world.ground(u.pos.x + X * 3, u.pos.z + Z * 3) < -20; }
  private combo(u: Unit, t: Unit) { return t.lifted || t.has('stun') || t.has('root') || t.has('charm') || u.skills[3].charges > 0; }
  private pick(u: Unit, t: Unit, d: number, los: boolean): number {
    const g = this.g, D = u.def!, id = D.id, big = t.isChamp || t.kind === 'heart' || t.kind === 'golem' || t.kind === 'lizard'; const ok = (i: number) => g.ready(u, i) === 'ok'; const n = g.inRange(t.pos.x, t.pos.z, 4, v => g.enemies(u, v)).length; const f = t.hp / t.maxHp; const incoming = g.projs.some(p => p.team !== u.team && p.type !== 'atk' && distXZ(p, u.pos) < 13 && (u.pos.x - p.x) * p.dx + (u.pos.z - p.z) * p.dz > 0); if (Math.random() > this.skillUse) return -1;
    switch (id) {
      case 'kaze': { const air = g.units.some(v => g.enemies(u, v) && v.lifted && (v.isChamp || n > 2) && distXZ(v.pos, u.pos) < 17); if (ok(3) && (air ? big || n > 2 : t.isChamp && f < 0.55 && d < 8)) return 3; const c = u.skills[0].count >= 2; if (ok(0) && los && d < (c ? (t.isChamp ? 14 : 8) : 5.2 + t.radius)) return 0; if (ok(1) && incoming && t.isChamp) return 1; if (ok(2) && d > 3.4 && d < 9.5 && !isStruct(t.kind) && (t.isChamp ? u.hp > u.maxHp * 0.35 : n > 1) && !this.danger(u, t.pos.x, t.pos.z)) return 2; break; }
      case 'kitsu': { if (u.skills[3].charges > 0 && d < 13) return 3; if (ok(2) && los && t.isChamp && d < 12.5) return 2; if (ok(0) && los && d < 13.5 && (big || n > 1 || isStruct(t.kind))) return 0; if (ok(1) && d < 10 && (big || n > 1)) return 1; if (ok(3) && t.isChamp && d < 12 && (f < 0.75 || u.hp < u.maxHp * 0.5)) return 3; break; }
      case 'dyna': { if (u.mode === 'gun' && ok(0) && ((n >= 3 && !t.isChamp) || (d > 15.5 && d < 21))) return 0; if (u.mode === 'rocket' && ok(0) && n < 3 && d < 14) return 0; if (ok(1) && los && d < 32 && d > 5 && (t.isChamp || t.kind === 'heart')) return 1; if (ok(2) && t.isChamp && d < 9) return 2; if (ok(3) && ((t.isChamp && f < 0.45 && d > 8) || t.kind === 'heart' || (isStruct(t.kind) && f < 0.5))) return 3; break; }
      case 'piston': { if (ok(0) && los && !isStruct(t.kind) && t.kind !== 'boss' && t.isChamp && d > 4 && d < 16.5) return 0; if (ok(2) && !isStruct(t.kind) && d < 4.1 + t.radius && !t.lifted) return 2; if (ok(3) && (t.isChamp ? d < 8 : g.inRange(u.pos.x, u.pos.z, 8, v => g.enemies(u, v)).length > 3)) return 3; if (ok(1) && t.isChamp && d > 6 && d < 20) return 1; break; }
      case 'valor': { if (ok(3) && t.isChamp && f < 0.5 && d < 15) return 3; if (ok(0) && d < 9.5 && d > 1.5 && !this.danger(u, t.pos.x, t.pos.z)) return 0; if (ok(2) && d < 4.4 + t.radius && !isStruct(t.kind)) return 2; if (ok(1) && u.hurtT < 0.8 && (t.isChamp || g.targetedBy) && d < 9 && u.hp < u.maxHp * 0.85) return 1; break; }
      case 'spore': { if (ok(1) && u.hp < u.maxHp * 0.55 && u.hurtT < 2) return 1; if (ok(0) && los && d < 12.5) return 0; if (ok(3) && d < 12) return 3; if (ok(2) && d < 10) return 2; break; }
      case 'umbra': { if (ok(3) && t.isChamp && d < 11 && f < 0.8) return 3; if (ok(2) && d < 3.8) return 2; if (ok(0) && los && d < 14.5) return 0; if (ok(1) && d > 3 && d < 15 && !this.edge(u, (t.pos.x - u.pos.x) / d * 2, (t.pos.z - u.pos.z) / d * 2)) return 1; const s = g.units.find(q => q.kind === 'shadow' && q.owner === u && !q.dead); if (s && u.hp < u.maxHp * 0.4 && u.hurtT < 0.4 && distXZ(s.pos, u.pos) > 5 && Math.random() < 0.1) swapShadow(g, u, s); break; }
      case 'warden': { if (ok(3) && g.inRange(u.pos.x, u.pos.z, 6, v => g.enemies(u, v) && v.isChamp).length) return 3; if (ok(0) && los && t.isChamp && d > 4 && d < 18.5) return 0; if (ok(2) && d < 6.6) return 2; if (ok(1) && (u.hurtT < 1 || g.inRange(u.pos.x, u.pos.z, 10, v => v.team === u.team && v !== u && v.isChamp && v.hurtT < 1).length)) return 1; break; }
      case 'boulder': { if (ok(3) && d > 5 && d < 26 && los && t.isChamp && this.lineOk(u, t)) return 3; if (ok(2) && d < 6.2) return 2; if (ok(0) && los && d > 5 && d < 16) return 0; if (ok(1) && u.hurtT < 1) return 1; break; }
    } return -1;
  }
  private lineOk(u: Unit, t: Unit) { if (!this.g.world.abyss) return true; const y = yawOf(t.pos.x - u.pos.x, t.pos.z - u.pos.z); for (let k = 4; k < 30; k += 4) if (this.g.world.ground(u.pos.x + Math.sin(y) * k, u.pos.z + Math.cos(y) * k) < -20) return false; return true; }

  /** Nothing to fight: follow the goal, or walk the lane behind our own minions. */
  private advance(u: Unit, dt: number) {
    const g = this.g; const G = this.goal?.() ?? null; let x = u.home.x, z = u.home.z, r = 2; if (G) { x = G.x; z = G.z; r = G.r; const tw = G.kill?.kind === 'turret' ? G.kill : this.danger(u, x, z); if (tw && !this.turretOk(u, tw)) { const l = distXZ(tw.pos, u.pos) || 1; const k = tw.range + 3; if (l < k + 14) { x = tw.pos.x + ((u.pos.x - tw.pos.x) / l) * k; z = tw.pos.z + ((u.pos.z - tw.pos.z) / l) * k; r = 1.5; } } }
    else if (this.lane.length) { const L = this.lane; while (this.li < L.length - 1 && Math.hypot(L[this.li].x - u.pos.x, L[this.li].z - u.pos.z) < 7) this.li++; if (u.hp < u.maxHp * 0.999 && distXZ(u.pos, u.home) < 6) { let b = 0, bd = 1e9; L.forEach((p, i) => { const d = Math.hypot(p.x - u.pos.x, p.z - u.pos.z); if (d < bd) { bd = d; b = i; } }); this.li = Math.min(L.length - 1, b + 1); } x = L[this.li].x; z = L[this.li].z; const tw = this.danger(u, x, z) ?? this.danger(u, u.pos.x + Math.sin(u.yaw) * 4, u.pos.z + Math.cos(u.yaw) * 4); if (tw) { const l = distXZ(tw.pos, u.pos) || 1; if (l < tw.range + 5) { x = tw.pos.x + ((u.pos.x - tw.pos.x) / l) * (tw.range + 4); z = tw.pos.z + ((u.pos.z - tw.pos.z) / l) * (tw.range + 4); } } }
    if (u.hp < u.maxHp * 0.6) { const pk = g.world.pickups.find(p => p.ready && p.kind !== 'ink' && Math.hypot(p.x - u.pos.x, p.z - u.pos.z) < 18); if (pk) { if (this.w.go(u, pk.x, pk.z, 1.5, dt)) g.take(u, pk); face(u, moveYaw(u), dt); return; } }
    this.w.go(u, x, z, r, dt); u.pitch *= 0.9; face(u, moveYaw(u), dt, 9); u.aim = g.aimAt(u, u.pos.x + Math.sin(u.yaw) * 5, u.pos.z + Math.cos(u.yaw) * 5);
  }
}
import { itemById } from './unit';
const ITEM = (id: string) => itemById(id);

// =================================================================== lane minions
export class MinionAI {
  scan = rand(0, 0.3); target: Unit | null = null; w: Walker; hitT = -1; chase = 0;
  constructor(readonly g: Game, _u: Unit) { this.w = new Walker(g); }
  update(u: Unit, dt: number) {
    const g = this.g; if (u.helpless) { u.move.x = u.move.z = 0; this.hitT = -1; return; } this.scan -= dt; const see = u.kind === 'soldier' ? 9.5 : u.kind === 'mage' ? 11 : 14;
    if (this.scan <= 0) { this.scan = 0.3; const old = this.target; let b: Unit | null = null, bs = -1e9; for (const t of g.units) { if (t.dead || !g.enemies(u, t) || t.passive || (t.team === 2 && !t.data.hunt)) continue; const d = distXZ(t.pos, u.pos) - t.radius; if (d > see) continue; if (t.hidden && !t.seen) continue; let s = -d; if (t.isChamp) { s -= 5; if (t.combatT < 1.5 && t.target?.isChamp) s += 5; } else if (isStruct(t.kind)) s -= t.data.prio ? 0 : 4; if (t === old) s += 2.5; if (s > bs) { bs = s; b = t; } } this.target = b; }
    if (this.hitT >= 0) { this.hitT -= dt; u.move.x = u.move.z = 0; if (this.hitT < 0 && this.target && !this.target.dead) this.strike(u, this.target); if (this.target) face(u, yawOf(this.target.pos.x - u.pos.x, this.target.pos.z - u.pos.z), dt, 10); return; }
    const t = this.target; if (t && !t.dead) { const d = distXZ(t.pos, u.pos) - t.radius; face(u, yawOf(t.pos.x - u.pos.x, t.pos.z - u.pos.z), dt, 10); if (d < u.range) { u.move.x = u.move.z = 0; if (u.atkCd <= 0) { u.atkCd = (1 / u.as) * rand(0.9, 1.1); this.hitT = u.kind === 'soldier' ? 0.24 : 0.3; u.data.atk = g.time; u.play('a1'); } } else this.w.go(u, t.pos.x, t.pos.z, u.range * 0.8, dt); return; }
    const L = u.lane; if (!L.length) return; while (u.wp < L.length - 1 && Math.hypot(L[u.wp].x - u.pos.x, L[u.wp].z - u.pos.z) < 5) u.wp++; const p = L[Math.min(u.wp, L.length - 1)]; const off = ((u.id % 5) - 2) * 0.9; const dx = p.x - u.pos.x, dz = p.z - u.pos.z, l = Math.hypot(dx, dz) || 1; const k = l > 8 ? off : 0; this.w.go(u, p.x + (dz / l) * k, p.z - (dx / l) * k, 2, dt); face(u, moveYaw(u), dt, 8);
  }
  private strike(u: Unit, t: Unit) {
    const g = this.g; const near = g.player && distXZ(g.player.pos, u.pos) < 40; if (u.kind === 'soldier') { if (distXZ(t.pos, u.pos) - t.radius < u.range + 1.2) { g.hit(u, t, u.atk, { type: 'atk' }); if (near) g.fx.arc(u.pos.x, u.pos.y + 0.75, u.pos.z, u.yaw, 0.5, 1.5, -1, 1, 0.1, teamCol(u.team), 0.2); } return; }
    const cart = u.kind === 'cart'; if (near) g.sound(cart ? 'cannon' : 'zapSmall', u.pos, 0.25); const p = shoot(g, u, { k: 'proj', vis: cart ? 'shell' : 'mbolt', speed: cart ? 22 : 18, range: 20, r: 0.35, dmg: 0, ratio: 1, home: 14, boom: undefined }, -1, yawOf(t.pos.x - u.pos.x, t.pos.z - u.pos.z), u.atk, 'atk', false); p.target = t; if (cart && near) { g.fx.part('puff', u.pos.x + Math.sin(u.yaw), u.pos.y + 0.9, u.pos.z + Math.cos(u.yaw), { s0: 0.3, s1: 1, d: 0.5, ink: COL.smoke, fill: [0.95, 0.93, 0.9] }); u.kb.x -= Math.sin(u.yaw) * 2; u.kb.z -= Math.cos(u.yaw) * 2; }
  }
}

// =================================================================== jungle
export class MonsterAI {
  target: Unit | null = null; w: Walker; hitT = -1; kind = 0; scan = 0; idle = rand(0, 5); breathCd = 5;
  constructor(readonly g: Game, _u: Unit) { this.w = new Walker(g); }
  update(u: Unit, dt: number) {
    const g = this.g; if (u.helpless) { u.move.x = u.move.z = 0; this.hitT = -1; return; } this.scan -= dt; this.breathCd -= dt; const hunt = !!u.data.hunt; const leash = hunt ? 1e9 : 19;
    if (u.hurtT < 0.05 && u.lastHitBy && !u.lastHitBy.dead) { this.target = u.lastHitBy; u.data.angry = 1; if (!hunt) for (const v of g.units) if (v.team === 2 && v !== u && !v.data.angry && distXZ(v.pos, u.pos) < 12) { v.data.angry = 1; (v.ctrl as MonsterAI).target = u.lastHitBy; } }
    if (this.scan <= 0) { this.scan = 0.35; if (this.target && (this.target.dead || distXZ(this.target.pos, u.home) > leash + 8 || this.target.kind === 'shadow')) this.target = null; if (!this.target || hunt) { const see = hunt ? 26 : u.data.angry ? 14 : 4.5; const t = g.nearest(u.pos.x, u.pos.z, see, v => g.enemies(u, v) && (hunt || v.isChamp) && (v.seen || !v.hidden) && (!hunt || v.isChamp || isStruct(v.kind) || isMinion(v.kind))); if (t) this.target = t; } }
    if (this.hitT >= 0) { this.hitT -= dt; u.move.x = u.move.z = 0; if (this.hitT < 0) this.strike(u); return; } const t = this.target;
    if (t && (hunt || distXZ(u.pos, u.home) < leash)) {
      const d = distXZ(t.pos, u.pos) - t.radius; const yaw = yawOf(t.pos.x - u.pos.x, t.pos.z - u.pos.z); face(u, yaw, dt, 7); if (u.kind === 'lizard' && this.breathCd <= 0 && d < 9) { this.kind = 1; this.breathCd = 7; this.hitT = 0.75; u.data.atk = g.time; u.data.akind = 1; u.yaw = yaw; g.warns.push({ k: 'cone', x: u.pos.x, z: u.pos.z, yaw, sx: 20, sz: 20, t: 0, d: 0.75, src: u, c: COL.red, hold: 0.05 }); g.sound('growl', u.pos); return; } if (u.kind === 'golem' && this.breathCd <= 0 && d < 5) { this.kind = 2; this.breathCd = 6; this.hitT = 0.7; u.data.atk = g.time; u.data.akind = 1; u.playHit('a1', 0.7); g.warns.push({ k: 'circle', x: u.pos.x + Math.sin(yaw) * 2.5, z: u.pos.z + Math.cos(yaw) * 2.5, yaw: 0, sx: 7, sz: 7, t: 0, d: 0.7, src: u, c: COL.red, hold: 0.05 }); u.yaw = yaw; return; }
      if (d < u.range) { u.move.x = u.move.z = 0; if (u.atkCd <= 0 && Math.abs(wrapAngle(yaw - u.yaw)) < 0.6) { u.atkCd = 1 / u.as; this.kind = 0; this.hitT = u.kind === 'wolf' ? 0.2 : 0.34; u.data.atk = g.time; u.data.akind = 0; u.play('a1'); if (u.kind === 'wolf') { g.sound('growl', u.pos, 0.5); u.kb.x += Math.sin(yaw) * 5; u.kb.z += Math.cos(yaw) * 5; } } } else this.w.go(u, t.pos.x, t.pos.z, u.range * 0.7, dt); return;
    }
    if (hunt && u.lane.length) { const L = u.lane; while (u.wp < L.length - 1 && Math.hypot(L[u.wp].x - u.pos.x, L[u.wp].z - u.pos.z) < 5) u.wp++; const p = L[Math.min(u.wp, L.length - 1)]; this.w.go(u, p.x, p.z, 2, dt); face(u, moveYaw(u), dt, 7); return; }
    this.target = null; if (distXZ(u.pos, u.home) > 2) { this.w.go(u, u.home.x, u.home.z, 1, dt); face(u, moveYaw(u), dt, 7); u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.25 * dt); } else { u.move.x = u.move.z = 0; u.data.angry = 0; }
  }
  private strike(u: Unit) {
    const g = this.g, s = Math.sin(u.yaw), c = Math.cos(u.yaw); if (this.kind === 1) { g.sound('fire', u.pos); for (let i = 0; i < 22; i++) { const a = u.yaw + rand(-0.5, 0.5), v = rand(9, 20); g.fx.part('flame', u.pos.x + s * 1.8, u.pos.y + 1, u.pos.z + c * 1.8, { vx: Math.sin(a) * v, vz: Math.cos(a) * v, vy: rand(0, 2), s0: 0.5, s1: 1.7, d: rand(0.35, 0.7), rot: 0, ink: hex(0xc04a10), fill: COL.flame }); } for (const t of g.inRange(u.pos.x, u.pos.z, 10, v => g.enemies(u, v))) if (Math.abs(wrapAngle(yawOf(t.pos.x - u.pos.x, t.pos.z - u.pos.z) - u.yaw)) < 0.62) g.hit(u, t, u.atk * 1.5, { type: 'skill', st: [{ t: 'poison', d: 3, v: 16 }] }); return; }
    if (this.kind === 2) { const x = u.pos.x + s * 2.5, z = u.pos.z + c * 2.5; g.fx.dust(x, u.pos.y, z, 1.8, 10); g.fx.ring(x, z, 3.5, COL.ink, 0.35); g.sound('smash', u.pos, 0.7); g.shakeAt(x, z, 0.4); g.hitWorld(x, u.pos.y + 1, z, 2.5, 90, true, s, c); for (const t of g.inRange(x, z, 3.5, v => g.enemies(u, v))) g.hit(u, t, u.atk * 1.4, { type: 'skill', lift: 0.6, heavy: true }); return; }
    const t = this.target; if (!t || t.dead) return; if (distXZ(t.pos, u.pos) - t.radius < u.range + 1.1) { g.hit(u, t, u.atk, { type: 'atk', heavy: u.kind !== 'wolf' }); if (g.player && distXZ(g.player.pos, u.pos) < 40) g.fx.arc(u.pos.x, u.pos.y + u.height * 0.6, u.pos.z, u.yaw, u.range * 0.4, u.range + 0.5, -0.8, 0.8, 0.3, u.kind === 'lizard' ? COL.fire : COL.ink, 0.22); }
  }
}

// =================================================================== turrets
export class TurretAI {
  scan = rand(0, 0.2); lock = 0; heat = 0; heatOn: Unit | null = null;
  constructor(readonly g: Game, readonly u: Unit) {}
  /** Called when a champion hurts one of ours under the turret. */
  provoke(src: Unit) { const u = this.u; if (u.passive) return; if (u.target && u.target.isChamp && !u.target.dead) return; if (src.dead || distXZ(src.pos, u.pos) > u.range + src.radius) return; if (u.target !== src) { u.target = src; this.lock = 0.55; if (src === this.g.player) this.g.sound('turretLock', src.pos, 0.8); } }
  update(u: Unit, dt: number) {
    const g = this.g; if (u.passive) { u.target = null; return; } this.scan -= dt; const inR = (t: Unit) => !t.dead && !t.gone && distXZ(t.pos, u.pos) < u.range + t.radius && !(t.has('invis') && t.reveal <= 0) && !t.invuln;
    if (u.target && !inR(u.target)) { u.target = null; } if (!u.target && this.scan <= 0) { this.scan = 0.15; const m = g.nearest(u.pos.x, u.pos.z, u.range, t => g.enemies(u, t) && isMinion(t.kind) && inR(t)) ?? g.nearest(u.pos.x, u.pos.z, u.range, t => g.enemies(u, t) && (t.isChamp || (t.team === 2 && !!t.data.hunt) || t.kind === 'boss') && inR(t)); if (m) { u.target = m; this.lock = 0.7; if (m === g.player) g.sound('turretLock', m.pos, 0.8); } }
    const t = u.target; if (t !== this.heatOn) { this.heat = 0; this.heatOn = t; } if (!t) return; if (t === g.player) g.targetedBy = u; this.lock -= dt; u.data.lock = clamp(1 - this.lock / 0.9, 0, 1);
    if (this.lock <= 0) { this.lock = 1 / u.as; const y = u.pos.y + (u.data.muzzle || 8.4); const p = shoot(g, u, { k: 'proj', vis: 'tshot', speed: 27, range: 60, r: 0.4, dmg: 0, ratio: 1, home: 20 }, -1, yawOf(t.pos.x - u.pos.x, t.pos.z - u.pos.z), u.atk * (1 + this.heat * 0.4) * (t.isChamp ? 1 : 1.3), 'turret', false, { x: u.pos.x, y, z: u.pos.z }); p.target = t; if (t.isChamp) this.heat = Math.min(4, this.heat + 1); g.sound('turretShot', u.pos, 0.8); g.fx.part('burst', u.pos.x, y, u.pos.z, { s0: 0.6, s1: 1.8, d: 0.14, ink: teamCol(u.team), fill: [1, 0.95, 0.8] }); }
  }
}
