// Everything that can be hit: champions, minions, monsters, turrets, crystals and the boss.
import { Rig, type Motion } from '../anim/rig';
import { CARRY, CLIPS } from '../anim/clips';
import { FIGURES, redInk, type FigureDef, type Look } from '../anim/figures';
import { type ChampDef, ITEMS, type ItemDef, MAX_LEVEL, type SkillDef, type StatusType, ULT_LEVEL, xpFor } from './defs';
import type { Section } from './world';
import { V3, clamp } from '../core/math';

export type Team = 0 | 1 | 2; // blue pencil, red ink, wild
export type Kind = 'champ' | 'soldier' | 'mage' | 'cart' | 'wolf' | 'golem' | 'lizard' | 'turret' | 'core' | 'crystal' | 'totem' | 'obelisk' | 'boss' | 'heart' | 'dummy' | 'trap' | 'shadow' | 'searchlight';
export interface Status { t: StatusType; d: number; max: number; v: number; src: Unit | null }
export interface Aim { x: number; y: number; z: number; yaw: number; pitch: number; target: Unit | null }
export interface Cast { skill: SkillDef | null; slot: number; t: number; hit: number; end: number; fired: boolean; aim: Aim; move: number }
export interface SkillState { cd: number; max: number; charges: number; window: number; count: number; cool: number }
export interface Dash { x: number; z: number; speed: number; left: number; hits: Set<Unit>; onTick?: (u: Unit) => boolean; onEnd?: (u: Unit) => void; phase: boolean; t: number }
export const isStruct = (k: Kind): boolean => k === 'turret' || k === 'core' || k === 'crystal' || k === 'totem' || k === 'obelisk' || k === 'heart';
export const isMinion = (k: Kind): boolean => k === 'soldier' || k === 'mage' || k === 'cart';
let nextId = 1;

export class Unit {
  id = nextId++; pos = new V3(); vel = new V3(); prev = new V3(); yaw = 0; pyaw = 0; pitch = 0; radius = 0.42; height = 1.8; hp = 100; maxHp = 100; mana = 0; maxMana = 0; dead = false; gone = false; deadT = 0;
  atk = 50; armor = 20; ms = 8; as = 1; range = 2; amp = 1; crit = 0; ls = 0; cdr = 0; regen = 0; baseHp = 100; level = 1; xp = 0; gold = 0; items: ItemDef[] = [];
  shields: { v: number; d: number; tag: string }[] = []; status: Status[] = []; skills: SkillState[] = []; cast: Cast | null = null; atkCd = 0; combo = 0; comboT = 0; dash: Dash | null = null; kb = new V3(); grounded = true; floor = 0; airT = 0; downT = 0; lifted = false; iframes = 0; dodge = 2; dodgeCd = 0; stunClip = false;
  move = { x: 0, z: 0 }; aim: Aim = { x: 0, y: 0, z: 1, yaw: 0, pitch: 0, target: null }; wantAtk = false; combatT = 99; reveal = 0; flash = 0; hidden = false; seen = true; lastHitBy: Unit | null = null; hurtT = 9; atkT = 9;
  rig: Rig | null = null; fig: FigureDef | null = null; look: Look | null = null; def: ChampDef | null = null; spin = 0; mode = ''; ext: V3 | null = null; ramp = 0; energy = 0; windShield = false; passiveCd = 0; scale = 1; dmgMul = 1; ctrl: { update(u: Unit, dt: number): void } | null = null; owner: Unit | null = null;
  target: Unit | null = null; sections: Section[] = []; stacks = 0; lane: { x: number; z: number }[] = []; wp = 0; home = { x: 0, z: 0 }; name = ''; bounty = 0; xpv = 0; stats = { kills: 0, minions: 0, turrets: 0, dealt: 0, taken: 0, gold: 0, deaths: 0, bestCombo: 0, healed: 0 }; comboHits = 0; comboHitT = 0; tag = ''; invuln = false; data: Record<string, number> = {}; lod = 0; footT = 0; trail: number[][] = []; mood = 0; life = Infinity; passive = false;

  constructor(readonly kind: Kind, public team: Team) {}
  get isChamp() { return this.kind === 'champ'; }
  get hostile() { return !this.dead && !this.passive; }

  setChampion(def: ChampDef, red: boolean, level = 1) {
    this.def = def; this.name = def.name; this.radius = def.radius; this.setFigure(def.id, red); this.maxMana = def.mana; this.skills = def.skills.map(() => ({ cd: 0, max: 1, charges: 0, window: 0, count: 0, cool: 0 })); this.level = level; this.refresh(); this.hp = this.maxHp; this.mana = this.maxMana; this.bounty = 200; if (def.id === 'dyna') this.mode = 'gun'; return this;
  }
  setFigure(id: string, red: boolean) { const f = FIGURES[id]; this.fig = f; this.look = red ? redInk(f.look) : f.look; this.rig = new Rig(f.body, CARRY[f.carry], f.chains); this.height = this.rig.height; return this; }
  /** Recompute stats from level and items. */
  refresh() {
    const d = this.def; if (!d) return; const L = this.level - 1, it = this.items; const sum = (k: keyof ItemDef) => it.reduce((a, i) => a + ((i[k] as number) || 0), 0); const f = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    this.maxHp = Math.round((d.hp * (1 + L * 0.13) + sum('hp')) * this.scale); this.hp = clamp(this.maxHp * f, 0, this.maxHp); this.atk = d.atk + L * 5.5 + sum('atk'); this.armor = d.armor + L * 3 + sum('armor'); this.ms = d.ms * (1 + sum('ms')); this.as = d.as * (1 + L * 0.022 + sum('as')); this.crit = sum('crit'); this.ls = sum('ls'); this.cdr = Math.min(0.45, sum('cdr')); this.amp = 1 + sum('amp'); this.maxMana = d.mana ? d.mana + L * 32 + sum('mana') : 0; this.regen = 1.6 + L * 0.35 + sum('regen'); this.range = d.range;
  }
  rank(slot: number) { return slot === 3 ? (this.level >= 10 ? 3 : this.level >= 7 ? 2 : this.level >= ULT_LEVEL ? 1 : 0) : Math.min(5, 1 + Math.floor((this.level - 1) / 2)); }
  gainXp(v: number) { if (!this.def || this.level >= MAX_LEVEL) return 0; this.xp += v; let n = 0; while (this.level < MAX_LEVEL && this.xp >= xpFor(this.level)) { this.xp -= xpFor(this.level); this.level++; n++; } if (n) { const h = this.maxHp; this.refresh(); this.hp = Math.min(this.maxHp, this.hp + (this.maxHp - h) + this.maxHp * 0.12); this.mana = Math.min(this.maxMana, this.mana + this.maxMana * 0.25); } return n; }
  has(t: StatusType) { for (const s of this.status) if (s.t === t) return true; return false; }
  get(t: StatusType) { return this.status.find(s => s.t === t) ?? null; }
  val(t: StatusType) { let v = 0; for (const s of this.status) if (s.t === t) v = Math.max(v, s.v); return v; }
  drop(t: StatusType) { this.status = this.status.filter(s => s.t !== t); }
  get airborne() { return this.lifted; }
  get helpless() { return this.lifted || this.downT > 0 || this.has('stun') || this.has('charm'); }
  get canCast() { return !this.dead && !this.helpless && !this.has('silence') && !this.dash; }
  get canMove() { return !this.dead && !this.lifted && this.downT <= 0 && !this.has('stun') && !this.has('root') && !this.dash; }
  get speed() { let v = this.ms * (1 - this.val('slow')) * (1 + this.val('haste')); if (this.cast) v *= this.cast.move; if (this.has('brace')) v *= 0.8; return v; }
  get shield() { let v = 0; for (const s of this.shields) v += s.v; return v; }
  get cx() { return this.pos.x; } get cy() { return this.pos.y + this.height * 0.55; } get cz() { return this.pos.z; }
  play(name: string, speed = 1) { const c = this.fig && CLIPS[this.fig.clips]?.[name]; if (c && this.rig && this.rig.mode === 'anim') this.rig.play(c, speed, name); }
  playHit(name: string, castTime: number) { const c = this.fig && CLIPS[this.fig.clips]?.[name]; if (c) this.play(name, c.hit > 0 && castTime > 0.01 ? clamp(c.hit / castTime, 0.35, 4.5) : 1); }
  motion(time: number, ground: Motion['ground'], wind: number): Motion { return { x: this.pos.x, y: this.pos.y, z: this.pos.z, vx: this.vel.x, vy: this.vel.y, vz: this.vel.z, grounded: this.grounded, yaw: this.yaw, pitch: this.pitch, moving: true, ground, time, wind }; }
  buyable(i: ItemDef) { return this.gold >= i.cost && this.items.length < 4 && !this.items.includes(i); }
}
export const itemById = (id: string) => ITEMS.find(i => i.id === id)!;
