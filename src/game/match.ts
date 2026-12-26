// One mission in progress: objectives, revives, rival and ally champions, score and stars.
import { Game, type Audio3, type GameEvent } from './game';
import { ChampAI, MinionAI, TurretAI, type Goal } from './ai';
import { Unit, isMinion } from './unit';
import { CHAMPS, DIFF, type Difficulty } from './defs';
import type { MapScene } from '../maps/kit';
import type { Section } from './world';
import { distXZ, hex, rand, yawOf } from '../core/math';
import { COL } from './fx';

export interface Task { id: string; txt: string; n: number; max: number; done: boolean; bonus: boolean; failed: boolean; show: boolean; time?: boolean }
export interface Mark { x: number; z: number; r: number; on: () => boolean; col: 'gold' | 'blue' | 'red' }
export interface MissionDef { id: string; name: string; map: 'rift' | 'city' | 'bridge' | 'ruins'; mood: string; place: string; brief: string; goal: string; revives: number; level: number; gold: number; par: number; stars: [string, string, string]; star: [(m: Match) => boolean, (m: Match) => boolean, (m: Match) => boolean]; ambience?: string; setup(m: Match): void }
interface Rival { u: Unit; back: number; t: number; x: number; z: number; lvl: number; warnT: number }
export interface Result { win: boolean; stars: number; ok: boolean[]; score: number; time: number; mission: MissionDef; champ: string; diff: Difficulty; stats: Unit['stats']; falls: number; reason: string; record: boolean; best: number; wave?: number }

export class Match {
  g: Game; tasks: Task[] = []; marks: Mark[] = []; t = 0; falls = 0; state: 'play' | 'won' | 'lost' = 'play'; endT = 0; reason = ''; hint = ''; hintT = 0; clock = ''; bossU: Unit | null = null; rivals: Rival[] = []; allies: Rival[] = []; ticks: ((dt: number) => void)[] = []; onCast: ((slot: number) => void)[] = []; onLift: ((u: Unit) => void)[] = []; onKill: ((u: Unit, k: Unit | null) => void)[] = []; onDodge: (() => void)[] = []; respawnT = 0; botGoal: () => Goal | null = () => null; data: Record<string, number> = {}; lives: number; extra: ((d: import('../render/draw').Ink, t: number) => void)[] = []; P!: Unit;
  constructor(readonly def: MissionDef, readonly M: MapScene, audio: Audio3, readonly champ: string, readonly diff: Difficulty) {
    const g = (this.g = new Game(M.world, audio, diff)); this.lives = def.revives; const b = M.spots.blue; g.spawn = { x: b.x, z: b.z, yaw: b.yaw ?? Math.PI }; if (M.spots.shop) g.shopAt = { x: M.spots.shop.x, z: M.spots.shop.z, r: 16 };
    g.listeners.push(e => this.event(e)); def.setup(this); if (!g.player) this.player(g.spawn.x, g.spawn.z, g.spawn.yaw); g.wind = M.mood.weather === 'blizzard' ? 2.6 : 1;
  }
  // ----------------------------------------------------------- building blocks for the missions
  player(x: number, z: number, yaw: number) { const u = this.g.champ(this.champ, 0, x, z, { level: this.def.level, ai: false, yaw }); this.g.player = u; this.P = u; u.gold = this.def.gold; u.data.redraw = 0.8; return u; }
  task(id: string, txt: string, max = 1, o: { bonus?: boolean; show?: boolean; time?: boolean } = {}) { const t: Task = { id, txt, n: 0, max, done: false, bonus: !!o.bonus, failed: false, show: o.show ?? true, time: o.time }; this.tasks.push(t); return t; }
  get(id: string) { return this.tasks.find(t => t.id === id)!; }
  add(id: string, n = 1) { const t = this.get(id); if (!t || t.done || t.failed) return; t.n = Math.min(t.max, t.n + n); if (t.n >= t.max) this.done(id); }
  done(id: string) { const t = this.get(id); if (!t || t.done || t.failed) return; t.n = t.max; t.done = true; t.show = true; this.g.sound('scribble', this.P.pos, 0.9); this.g.emit({ e: 'msg', txt: 'Xong: ' + t.txt }); }
  fail(id: string) { const t = this.get(id); if (t && !t.done) t.failed = true; }
  say(txt: string, d = 7) { this.hint = txt; this.hintT = d; }
  announce(txt: string, sub = '', col = '#2f74c8') { this.g.emit({ e: 'announce', txt, sub, col, big: true }); }
  win(reason = '') { if (this.state !== 'play') return; this.state = 'won'; this.reason = reason; this.end(); }
  lose(reason: string) { if (this.state !== 'play') return; this.state = 'lost'; this.reason = reason; this.end(); }
  private end() { this.g.over = true; this.endT = 0; this.g.waves.on = false; this.g.slowmo = 1.4; this.announce(this.state === 'won' ? 'CHIẾN THẮNG!' : 'THẤT BẠI...', this.reason, this.state === 'won' ? '#2f8a48' : '#c8303a'); this.g.audio.play(this.state === 'won' ? 'win' : 'lose'); for (const u of this.g.units) { u.wantAtk = false; u.move.x = u.move.z = 0; if (u.ctrl instanceof ChampAI || u.ctrl instanceof MinionAI) u.ctrl = null; } if (this.state === 'won' && !this.P.dead) this.P.play('pose'); }
  turrets(pick: (t: MapScene['turretAt'][number]) => boolean, o: { hp?: number; passive?: boolean } = {}) {
    const out: Unit[] = []; for (const t of this.M.turretAt) { if (!pick(t)) continue; const nm = { mid: 'đường giữa', west: 'đường tây', east: 'đường đông' }[t.lane] ?? ''; const u = this.g.struct('turret', t.team, t.x, t.z, (o.hp ?? 4200) * (t.team === 1 ? (0.8 + this.g.diff.hp * 0.2) : 1), `Trụ ${t.team ? 'mực đỏ' : 'bút chì'} ${nm}`.trim(), t.sections); u.range = 14; u.data.tier = t.tier; u.passive = !!o.passive; u.bounty = 150; u.ctrl = new TurretAI(this.g, u); out.push(u); } return out;
  }
  /** Turrets that no mission uses are left as plain scenery owned by nobody. */
  core(team: 0 | 1, hp = 7500) { const s = team ? this.M.spots.coreR : this.M.spots.coreB; const u = this.g.struct('core', team, s.x, s.z, hp, team ? 'Lõi Mực Đỏ' : 'Lõi Bút Chì'); u.bounty = 200; return u; }
  rival(id: string, x: number, z: number, o: { lvl?: number; back?: number; hp?: number; dmg?: number; yaw?: number; lane?: string; goal?: () => Goal | null; leash?: number; dive?: boolean; retreats?: boolean; aggro?: number } = {}) {
    const g = this.g; const u = g.champ(id, 1, x, z, { level: Math.max(1, this.P.level + (o.lvl ?? 0)), hp: o.hp, dmg: o.dmg, yaw: o.yaw }); u.name = CHAMPS[id].name; const ai = u.ctrl as ChampAI; ai.leash = o.leash ?? 0; ai.dive = !!o.dive; if (o.retreats === false) ai.retreats = false; if (o.aggro) ai.aggro = o.aggro; if (o.lane) ai.lane = [...this.M.lanes[o.lane]].reverse(); if (o.goal) ai.goal = o.goal; u.data.redraw = 0.8; const r: Rival = { u, back: o.back ?? 0, t: 0, x, z, lvl: o.lvl ?? 0, warnT: 0 }; this.rivals.push(r); return u;
  }
  ally(id: string, x: number, z: number, o: { back?: number; lane?: string; goal?: () => Goal | null } = {}) { const g = this.g; const u = g.champ(id, 0, x, z, { level: this.P.level }); u.name = CHAMPS[id].name; const ai = u.ctrl as ChampAI; if (o.lane) ai.lane = this.M.lanes[o.lane]; if (o.goal) ai.goal = o.goal; u.gold = this.def.gold; this.allies.push({ u, back: o.back ?? 14, t: 0, x, z, lvl: 0, warnT: 0 }); return u; }
  otherChamp(...pref: string[]) { return pref.find(p => p !== this.champ)!; }
  camps(f: (c: MapScene['camps'][number]) => boolean = () => true) { const list = this.M.camps.filter(f).map(c => ({ c, t: 0, us: [] as Unit[] })); const fill = (q: (typeof list)[number]) => { for (let i = 0; i < q.c.n; i++) { const a = (i / q.c.n) * 6.28 + 0.6, r = q.c.n > 1 ? 2.2 : 0; const p = this.M.world.freeNear(q.c.x + Math.cos(a) * r, q.c.z + Math.sin(a) * r, 5); const u = this.g.monster(q.c.kind, p.x, p.z); q.us.push(u); } }; list.forEach(fill); this.ticks.push(dt => { for (const q of list) if (q.us.every(u => u.dead)) { q.t += dt; if (q.t > 70 && Math.hypot(this.P.pos.x - q.c.x, this.P.pos.z - q.c.z) > 30) { q.t = 0; q.us = []; fill(q); } } }); }
  squad(kinds: ('soldier' | 'mage' | 'cart')[], team: 0 | 1, lane: { x: number; z: number }[], grow = 0, spread = 2.4) { const out: Unit[] = []; const a = lane[0], b = lane[Math.min(1, lane.length - 1)]; const y = yawOf(b.x - a.x, b.z - a.z); kinds.forEach((k, i) => { const u = this.g.minion(k, team, lane, grow); const row = Math.floor(i / 3), col = (i % 3) - 1; const p = this.M.world.freeNear(a.x + Math.cos(y) * col * spread - Math.sin(y) * row * 2.2, a.z - Math.sin(y) * col * spread - Math.cos(y) * row * 2.2, 8); u.pos.x = p.x; u.pos.z = p.z; u.pos.y = this.M.world.ground(p.x, p.z); u.prev.copy(u.pos); u.home = { ...p }; u.rig?.teleport(0, 0, 0); out.push(u); }); return out; }
  /** Minions that have nowhere left to march keep looking for someone to fight. */
  hunt(u: Unit, to: () => Unit | null) { if (u.dead || !(isMinion(u.kind) || u.data.hunt)) return; if (u.wp >= u.lane.length - 1) { const t = to(); if (t) { u.lane = [{ x: t.pos.x + rand(-2, 2), z: t.pos.z + rand(-2, 2) }]; u.wp = 0; } } }
  setLevel(u: Unit, l: number) { u.level = Math.min(10, Math.max(1, l)); u.refresh(); u.hp = u.maxHp; u.mana = u.maxMana; }
  mark(x: number, z: number, r: number, on: () => boolean, col: Mark['col'] = 'gold') { const m = { x, z, r, on, col }; this.marks.push(m); return m; }
  sections(id: string): Section[] { return this.M.extra[id] ?? []; }
  dist(x: number, z: number) { return Math.hypot(this.P.pos.x - x, this.P.pos.z - z); }

  // ----------------------------------------------------------- events and stepping
  private event(e: GameEvent) {
    if (e.e === 'cast' && e.u === this.P) for (const f of this.onCast) f(e.slot); if (e.e === 'lift') for (const f of this.onLift) f(e.u); if (e.e === 'dodge') for (const f of this.onDodge) f();
    if (e.e === 'kill') { for (const f of this.onKill) f(e.victim, e.killer); if (e.victim === this.P && this.state === 'play') { this.falls++; if (this.falls > this.lives) this.lose(this.lives ? 'Đã hết lượt vẽ lại.' : 'Ở nhiệm vụ này bạn chỉ có một mạng.'); else this.respawnT = 5; } }
  }
  step(dt: number) {
    const g = this.g; if (this.state !== 'play') { this.endT += dt; g.step(dt); return; } if (g.freeze > 0) { g.step(dt); return; } this.t += dt; if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) this.hint = ''; } g.step(dt); for (const f of this.ticks) if (this.state === 'play') f(dt);
    if (this.P.dead && this.state === 'play') { this.respawnT -= dt; if (this.respawnT <= 0) { g.revive(this.P, g.spawn.x, g.spawn.z, g.spawn.yaw); this.P.data.redraw = 0.8; this.P.iframes = 1.5; g.sound('scribble', this.P.pos, 1); this.say('Bạn đã được vẽ lại. Còn ' + (this.lives - this.falls) + ' lượt.', 4); } }
    for (const r of [...this.rivals, ...this.allies]) if (r.u.dead && r.back > 0) { r.t += dt; if (r.t >= r.back) { r.t = 0; g.revive(r.u, r.x, r.z, r.u.home ? yawOf(-r.x, -r.z) : 0); const l = Math.max(r.u.level, this.P.level + r.lvl); if (l !== r.u.level) this.setLevel(r.u, l); r.u.data.redraw = 0.8; const ai = r.u.ctrl as ChampAI; if (ai) { ai.li = 0; ai.mode = 'push'; ai.target = null; } } }
  }
  result(best: number): Result {
    const s = this.P.stats; const win = this.state === 'won'; const ok = this.def.star.map(f => win && f(this)); const stars = ok.filter(Boolean).length; const bonus = this.tasks.filter(t => t.bonus && t.done).length; const wave = this.data.wave; let sc = s.kills * 320 + s.minions * 30 + s.turrets * 450 + s.dealt * 0.06 + bonus * 400 + (win ? 1500 : 0) + stars * 350 - this.falls * 250 + s.bestCombo * 12 + (wave ? wave * 420 : 0); if (win && !wave) sc += Math.max(0, this.def.par * 1.6 - this.t) * 4; const score = Math.max(0, Math.round((sc * DIFF[this.diff].score) / 10) * 10); return { win, stars, ok, score, time: this.t, mission: this.def, champ: this.champ, diff: this.diff, stats: { ...s }, falls: this.falls, reason: this.reason, record: score > best, best: Math.max(best, score), wave };
  }
  /** Marks for objectives: a hatched ring with a bobbing arrow above it. */
  draw(ink: import('../render/draw').Ink, t: number) { for (const m of this.marks) { if (!m.on()) continue; const y = this.M.world.ground(m.x, m.z); const c = m.col === 'gold' ? hex(0xe0a020) : m.col === 'red' ? COL.red : COL.blue; ink.decal('circle', m.x, m.z, t * 0.3, m.r * 2, m.r * 2, c, 0.25 + 0.2 * Math.sin(t * 3), 0.05); const Y = y + 4.4 + Math.sin(t * 3) * 0.35; ink.shape('cone', m.x, Y, m.z, 1.1, 1.3, 1.1, [1, 0, 0, 0], c, 215, 0.6); ink.shape('cyl', m.x, Y + 1.1, m.z, 0.45, 1, 0.45, [0, 0, 0, 1], c, 215, 0.6); } for (const f of this.extra) f(ink, t); }
}
export { distXZ };
