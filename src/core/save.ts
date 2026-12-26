// Settings and best scores, kept in localStorage when the browser allows it.
import type { Difficulty } from '../game/defs';
export interface Settings { sound: number; sens: number; invert: boolean; quick: boolean; shake: number; boil: number; muted: boolean; tactical: boolean; gfx: Gfx; side: boolean }
/** auto: light on phones, full elsewhere. side: draw the page sideways on a phone that will not turn. */
export type Gfx = 'auto' | 'high' | 'light';
export interface Best { score: number; stars: number; time: number; champ: string; diff: Difficulty }
export interface SaveData { set: Settings; best: Record<string, Best>; champ: string; mission: number; diff: Difficulty }
const KEY = 'scribble-legends-v1';
export const DEFAULTS: Settings = { sound: 0.8, sens: 1, invert: false, quick: false, shake: 1, boil: 0.7, muted: false, tactical: false, gfx: 'auto', side: false };
export const save: SaveData = { set: { ...DEFAULTS }, best: {}, champ: 'kaze', mission: 0, diff: 'normal' };
const num = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<SaveData> | null; if (!d || typeof d !== 'object') return; const s = (d.set ?? {}) as Partial<Settings>;
    save.set = { sound: num(s.sound, 0, 1, DEFAULTS.sound), sens: num(s.sens, 0.2, 3, 1), invert: !!s.invert, quick: !!s.quick, shake: num(s.shake, 0, 1, 1), boil: num(s.boil, 0, 1, DEFAULTS.boil), muted: !!s.muted, tactical: !!s.tactical, gfx: s.gfx === 'high' || s.gfx === 'light' ? s.gfx : 'auto', side: !!s.side };
    if (d.best && typeof d.best === 'object') for (const [k, b] of Object.entries(d.best)) if (b && typeof b === 'object') save.best[k] = { score: num(b.score, 0, 1e9, 0), stars: num(b.stars, 0, 3, 0), time: num(b.time, 0, 1e6, 0), champ: String(b.champ ?? 'kaze'), diff: b.diff === 'easy' || b.diff === 'hard' ? b.diff : 'normal' };
    if (typeof d.champ === 'string') save.champ = d.champ; save.mission = Math.round(num(d.mission, 0, 8, 0)); if (d.diff === 'easy' || d.diff === 'hard') save.diff = d.diff;
  } catch { /* storage blocked or damaged: play with defaults */ }
}
export function store() { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage blocked */ } }
