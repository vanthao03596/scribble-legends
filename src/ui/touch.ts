// Stick and buttons for fingers. Every button presses the same key the keyboard would, so the game rules stay in one place.
import type { Input } from '../core/input';
import type { Match } from '../game/match';
import { KEYS, type Player } from '../game/player';
import { insets, local, touch, vp } from '../core/screen';
import { save } from '../core/save';
import { ULT_LEVEL } from '../game/defs';
import { clamp, clamp01 } from '../core/math';
import { BLUE, box, circle, GREEN, hatch, icon, INK, line, paper, path, RED, seed, text, YELLOW, type G2 } from './sketch';

/** Size of one drawing unit of the touch layout, made for a screen of 800 x 375. */
export const hand = () => clamp(Math.min(vp.w / 800, vp.h / 375), 0.7, 1.6);
interface Btn { name: string; act: 'attack' | 'skill' | 'tap' | 'board'; code: string; label: string; x: number; y: number; r: number; w: number; every: number; due: number; sig: string; el: HTMLCanvasElement; g: G2; state(): string; show?(): boolean; face(g: G2, b: Btn): void; on: boolean }
interface Finger { kind: 'stick' | 'look' | 'btn'; b: Btn | null; x0: number; y0: number; x: number; y: number }

export class TouchPad {
  readonly root = document.createElement('div'); board = false; s = 1; private btns: Btn[] = []; private fingers = new Map<number, Finger>(); private time = 0; private frame = 0; private atkOff = 0; private pinch = 0; private stick = { x: 0, y: 0, r: 52, rx: 0, ry: 0, kx: 0, ky: 0 }; private cancel = { x: 0, y: 0, r: 30 }; private ready = [9, 9, 9, 9]; private atk = false; live = true;
  constructor(ui: HTMLElement, readonly m: Match, readonly pl: Player, readonly I: Input) {
    this.root.className = 'pad panel'; ui.append(this.root); const P = m.P, g0 = m.g;
    this.add('attack', 'attack', 'Mouse0', 'Đánh thường', 40, 0.3, () => '', (g, b) => { this.disc(g, b, '#f7e3b0', 3.6); icon(g, 'attack', -25, -25, 50, this.frame); });
    KEYS.forEach((k, i) => this.add('skill' + (i + 1), 'skill', k, P.def!.skills[i].name, i === 3 ? 30 : 27, 0.16, () => { const s = P.skills[i]; return `${g0.ready(P, i)}${Math.ceil(s.cd)}${s.charges}${s.count}${P.level < ULT_LEVEL}${P.mode}`; }, (g, b) => this.skill(g, b, i)));
    this.add('dodge', 'tap', 'ShiftLeft', 'Né', 26, 0.2, () => String(Math.floor(P.dodge)), (g, b) => { this.disc(g, b, P.dodge < 1 ? '#dcd6c6' : '#dceaf8'); icon(g, 'dodge', -16, -19, 32, this.frame, P.dodge < 1); for (let i = 0; i < 2; i++) { const x = i ? 8 : -8, full = P.dodge > i, k = Math.floor(P.dodge) === i ? clamp01(P.dodgeCd / 3.4) : full ? 1 : 0; g.fillStyle = '#fcf7e8'; g.beginPath(); g.arc(x, 17, 5, 0, 7); g.fill(); g.fillStyle = full ? BLUE : '#9ab8dc'; g.beginPath(); g.moveTo(x, 17); g.arc(x, 17, 5, -1.57, -1.57 + 6.283 * k); g.fill(); g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.arc(x, 17, 5, 0, 7); g.stroke(); } });
    this.add('jump', 'tap', 'Space', 'Nhảy', 23, 0.6, () => '', (g, b) => { this.disc(g, b); path(g, 'M0,-15 L11,-2 L4,-2 L4,7 L-4,7 L-4,-2 L-11,-2 Z', { fill: '#9ad0f4', w: 2.4 }); line(g, -11, 13, 11, 12, INK, 2.4, 2); });
    this.add('pause', 'tap', 'KeyP', 'Tạm dừng', 17, 1.2, () => '', (g, b) => { this.disc(g, b); path(g, 'M-6,-7 L-2,-7 L-2,7 L-6,7 Z M2,-7 L6,-7 L6,7 L2,7 Z', { fill: INK, w: 1.6 }); });
    this.add('board', 'board', '', 'Bản đồ và bảng điểm', 17, 1.2, () => String(this.board), (g, b) => { this.disc(g, b, this.board ? YELLOW : undefined); path(g, 'M-9,-7 L-3,-9 L3,-7 L9,-9 L9,7 L3,9 L-3,7 L-9,9 Z', { fill: '#d6ecc8', w: 2 }); path(g, 'M-3,-9 L-3,7 M3,-7 L3,9', { w: 1.6 }); });
    this.add('target', 'tap', 'KeyX', 'Mục tiêu kế tiếp', 17, 1.2, () => String(!!pl.lock), (g, b) => { this.disc(g, b, pl.lock ? '#f8c8c0' : undefined); circle(g, 0, 0, 8, RED, 2.4); path(g, 'M0,-13 L0,-5 M0,5 L0,13 M-13,0 L-5,0 M5,0 L13,0', { w: 2.4, line: RED }); });
    this.add('view', 'tap', 'KeyV', 'Đổi góc nhìn', 17, 1.2, () => String(pl.tactical), (g, b) => { this.disc(g, b, pl.tactical ? '#cfe2f6' : undefined); path(g, 'M-12,0 Q0,-11 12,0 Q0,11 -12,0 Z', { fill: '#ffffff', w: 2.2 }); circle(g, 0, 0, 3.6, INK, 2, BLUE); });
    this.add('use', 'tap', 'KeyF', 'Dùng', 19, 0.5, () => g0.interactable()?.label ?? '', (g, b) => { const t = g0.interactable()?.label; if (!t) return; this.slab(g, b, b.on ? '#fbe48a' : '#d6ecc8'); let px = 17; g.font = `700 ${px}px "Mali"`; while (g.measureText(t).width > b.w * 2 - 22 && px > 10) g.font = `700 ${--px}px "Mali"`; text(g, t, 0, 1, px, INK, 'center', true); }, 92); this.btns[this.btns.length - 1].show = () => !!g0.interactable();
    this.add('shop', 'tap', 'KeyB', 'Cửa hàng', 18, 0.3, () => `${Math.floor(P.gold)}${P.items.length}${g0.canShop}`, (g, b) => { const open = g0.canShop; this.slab(g, b, b.on ? '#fbe48a' : open ? '#cfe2f6' : undefined, open ? BLUE : INK); for (let i = 0; i < 4; i++) { const x = -88 + i * 25; box(g, x, -11, 22, 22, '#6a6478', 1.4, '#f3ecd8'); const it = P.items[i]; if (it) icon(g, it.id, x + 1.5, -9.5, 19, this.frame); } icon(g, 'gold', 14, -9, 18, this.frame); text(g, String(Math.floor(P.gold)), 35, 1, 16, '#8a6208', 'left', true); if (open) text(g, 'Mua', 78, 1, 15, '#1f5aa0', 'center', true); }, 98);
    const o = { passive: false }; const R = this.root; for (const t of ['touchstart', 'touchmove', 'touchend']) R.addEventListener(t, e => { if (e.cancelable) e.preventDefault(); }, o); R.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') this.down(e); }); R.addEventListener('pointermove', e => this.move(e)); R.addEventListener('pointerup', e => this.up(e.pointerId, false)); R.addEventListener('pointercancel', e => this.up(e.pointerId, true)); this.resize();
  }
  private add(name: string, act: Btn['act'], code: string, label: string, r: number, every: number, state: Btn['state'], face: Btn['face'], w = r) { const el = document.createElement('canvas'); el.dataset.name = 'pad-' + name; el.setAttribute('role', 'button'); el.setAttribute('aria-label', label); this.root.append(el); this.btns.push({ name, act, code, label, x: 0, y: 0, r, w, every, due: 0, sig: '', el, g: el.getContext('2d')!, state, face, on: false }); }
  destroy() { this.release(); this.root.remove(); }

  // ------------------------------------------------------------- layout: units of `s`, measured from the corners
  resize() {
    const s = (this.s = hand()), i = insets(), L = i.l, T = i.t, R = vp.w - i.r, B = vp.h - i.b; const at: Record<string, [number, number]> = { attack: [R - 70 * s, B - 66 * s], skill1: [R - 164 * s, B - 46 * s], skill2: [R - 155 * s, B - 111 * s], skill3: [R - 106 * s, B - 156 * s], skill4: [R - 40 * s, B - 158 * s], dodge: [R - 226 * s, B - 42 * s], jump: [R - 214 * s, B - 101 * s], pause: [R - 134 * s, T + 23 * s], board: [R - 134 * s, T + 63 * s], target: [R - 84 * s, T + 134 * s], view: [R - 38 * s, T + 134 * s], shop: [vp.w / 2 - 14 * s, B - 22 * s], use: [vp.w / 2 - 14 * s, B - 64 * s] };
    const dpr = Math.min(3, devicePixelRatio || 1); for (const b of this.btns) { [b.x, b.y] = at[b.name]; const w = b.w + 7, h = b.r + 7; b.el.width = Math.ceil(w * 2 * s * dpr); b.el.height = Math.ceil(h * 2 * s * dpr); b.el.style.cssText = `left:${b.x - w * s}px;top:${b.y - h * s}px;width:${w * 2 * s}px;height:${h * 2 * s}px`; b.sig = ''; b.due = 0; }
    const S = this.stick; S.r = 50 * s; S.rx = L + 96 * s; S.ry = B - 84 * s; S.x = S.rx; S.y = S.ry; S.kx = S.ky = 0; this.cancel = { x: R - 262 * s, y: B - 196 * s, r: 29 * s }; this.release();
  }

  // ------------------------------------------------------------- fingers
  private hit(x: number, y: number): Btn | null { let best: Btn | null = null, bd = 1; for (const b of this.btns) { if (b.show && !b.show()) continue; const s = this.s; let d: number; if (b.w > b.r) d = Math.max(Math.abs(x - b.x) / ((b.w + 4) * s), Math.abs(y - b.y) / ((b.r + 5) * s)); else d = Math.hypot(x - b.x, y - b.y) / ((b.r < 20 ? b.r + 7 : b.r + 5) * s); if (d < bd) { bd = d; best = b; } } return best; }
  private down(e: PointerEvent) {
    e.preventDefault(); const [x, y] = local(e.clientX, e.clientY); if (!this.live || this.fingers.has(e.pointerId)) return; if (this.board) { this.board = false; return; } const b = this.hit(x, y); const f: Finger = { kind: b ? 'btn' : 'look', b, x0: x, y0: y, x, y }; this.fingers.set(e.pointerId, f); const { I } = this;
    if (b) { b.on = true; b.due = 0; b.sig = ''; if (b.act === 'attack') { this.atk = true; this.atkOff = 0; I.down('Mouse0'); } else if (b.act === 'skill') { I.drag[b.code] = null; I.cancel = false; I.down(b.code); } else if (b.act === 'board') this.board = true; else { I.down(b.code); I.up(b.code); } return; }
    if (x < vp.w * 0.42 && ![...this.fingers.values()].some(q => q.kind === 'stick')) { f.kind = 'stick'; const S = this.stick, m = S.r * 0.72; S.x = clamp(x, m, vp.w); S.y = clamp(y, m, vp.h - m); this.push(x, y); } else this.pinch = 0;
  }
  private push(x: number, y: number) { const S = this.stick, I = this.I; let dx = x - S.x, dy = y - S.y, l = Math.hypot(dx, dy); if (l > S.r) { const k = (l - S.r) / l; S.x += dx * k; S.y += dy * k; dx = x - S.x; dy = y - S.y; l = S.r; } S.kx = dx; S.ky = dy; const q = l / S.r, m = q < 0.18 ? 0 : clamp((q - 0.18) / 0.45, 0.4, 1); I.ax = m ? (dx / l) * m : 0; I.ay = m ? (-dy / l) * m : 0; }
  private move(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId); if (!f) return; const [x, y] = local(e.clientX, e.clientY), dx = x - f.x, dy = y - f.y; f.x = x; f.y = y; const { I, s } = this;
    if (f.kind === 'stick') this.push(x, y); else if (f.kind === 'look') { const two = [...this.fingers.values()].filter(q => q.kind === 'look'); if (two.length > 1) { const d = Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y); if (this.pinch) I.wheel += (this.pinch - d) / (24 * s); this.pinch = d; } else { I.dx += dx; I.dy += dy; } }
    else if (f.b!.act === 'attack') { if (!this.pl.tactical) { I.dx += dx; I.dy += dy; } } else if (f.b!.act === 'skill') { const X = x - f.x0, Y = y - f.y0, l = Math.hypot(X, Y), R = 54 * s; I.drag[f.b!.code] = l < 13 * s ? null : { x: X / Math.max(R, l), y: -Y / Math.max(R, l) }; I.cancel = Math.hypot(x - this.cancel.x, y - this.cancel.y) < this.cancel.r + 9 * s; }
  }
  private up(id: number, lost: boolean) {
    const f = this.fingers.get(id); if (!f) return; this.fingers.delete(id); const { I } = this; if (f.kind === 'stick') { const S = this.stick; S.x = S.rx; S.y = S.ry; S.kx = S.ky = 0; I.ax = I.ay = 0; return; } if (f.kind === 'look') { this.pinch = 0; return; } const b = f.b!; b.on = false; b.sig = ''; b.due = 0;
    if (b.act === 'attack') { this.atk = false; this.atkOff = 0.09; } else if (b.act === 'skill') { if (lost || I.cancel) I.drop(b.code); else I.up(b.code); I.cancel = false; }
  }
  /** Forget every finger, for example when the game pauses. */
  release() { for (const id of [...this.fingers.keys()]) this.up(id, true); this.I.drop('Mouse0'); this.I.looking = false; this.atk = false; this.atkOff = 0; for (const b of this.btns) b.on = false; }

  // ------------------------------------------------------------- once per drawn frame
  tick(dt: number, playing: boolean) {
    const v = touch.on && playing; if (v !== this.live) { this.live = v; this.root.style.display = v ? '' : 'none'; if (!v) { this.release(); this.board = false; } } if (!v) return; this.time += dt; this.frame = Math.floor(this.time * 5); const { I, pl } = this;
    if (this.atkOff > 0 && !this.atk) { this.atkOff -= dt; if (this.atkOff <= 0) I.up('Mouse0'); } let look = false; for (const f of this.fingers.values()) if (f.kind === 'look' || (f.b?.act === 'attack' && !pl.tactical && Math.hypot(f.x - f.x0, f.y - f.y0) > 9)) look = true; I.looking = look; this.m.P.skills.forEach((q, i) => { if (q.cd > 0 && q.charges <= 0) this.ready[i] = 0; else this.ready[i] += dt; });
    const late: Btn[] = []; for (const b of this.btns) { const on = (!b.show || b.show()) && (!this.board || b.act === 'board'); if ((b.el.style.display === 'none') === on) b.el.style.display = on ? '' : 'none'; if (!on) continue; b.due -= dt; const q = b.state(); if (q !== b.sig) { b.sig = q; b.due = Math.min(b.due, 0) - 1; } if (b.due <= 0) late.push(b); } late.sort((a, b) => a.due - b.due).slice(0, 3).forEach(b => { b.due = b.every; this.paint(b); }); // the longest waiting first, a few per frame
  }
  private paint(b: Btn) { const g = b.g, k = b.el.width / ((b.w + 7) * 2); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, b.el.width, b.el.height); g.setTransform(k, 0, 0, k, b.el.width / 2, b.el.height / 2); seed(b.name.length * 13 + b.r + (this.frame % 3) * 7); b.face(g, b); }
  private disc(g: G2, b: Btn, tint = '#f6eed8', w = 2.8) { g.save(); g.globalAlpha = 0.94; circle(g, 0, 0, b.r, INK, 0.1, b.on ? '#fbe48a' : tint); g.restore(); g.save(); g.beginPath(); g.arc(0, 0, b.r - 1, 0, 7); g.clip(); g.globalAlpha = 0.4; hatch(g, -b.r, b.r * 0.25, b.r * 2, b.r * 0.8, '#c9bd9c', 0.8, 0.28, 0.8); g.restore(); circle(g, 0, 0, b.r, INK, b.on ? w + 1.4 : w); }
  private slab(g: G2, b: Btn, tint?: string, c = INK) { paper(g, -b.w, -b.r, b.w * 2, b.r * 2, { sd: b.w, tint, grid: 12 }); box(g, -b.w + 1, -b.r + 1, b.w * 2 - 2, b.r * 2 - 2, c, 2.2); }
  private skill(g: G2, b: Btn, i: number) {
    const P = this.m.P, d = P.def!, s = d.skills[i], st = P.skills[i], r = this.m.g.ready(P, i), R = b.r; const locked = i === 3 && P.level < ULT_LEVEL, cd = st.cd > 0 && st.charges <= 0, z = R * 1.4; this.disc(g, b, i === 3 ? '#f6dc9a' : undefined, i === 3 ? 3.4 : 2.8); g.save(); g.beginPath(); g.arc(0, 0, R - 1.5, 0, 7); g.clip(); icon(g, s.id, -z / 2, -z / 2, z, this.frame, locked || r === 'mana' || r === 'silence');
    if (cd && !locked) { const k = clamp01(st.cd / st.max); g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.closePath(); g.clip(); g.fillStyle = 'rgba(247,240,221,.45)'; g.fillRect(-R, -R, R * 2, R * 2); hatch(g, -R, -R, R * 2, R * 2, '#3c3848', 0.8, 0.42); } g.restore();
    if (locked) icon(g, 'lock', -11, -12, 23, this.frame); else if (cd) text(g, st.cd >= 1 ? String(Math.ceil(st.cd)) : st.cd.toFixed(1).replace('.', ','), 0, 1, 24, INK, 'center', true, true); else if (r === 'silence') path(g, `M${-R * 0.6},${-R * 0.6} L${R * 0.6},${R * 0.6} M${R * 0.6},${-R * 0.6} L${-R * 0.6},${R * 0.6}`, { line: RED, w: 4.4 }); else if (this.ready[i] < 0.5) circle(g, 0, 0, R + 3, '#e8a020', 4); if (r === 'mana' && !locked && !cd) text(g, 'mana', 0, R * 0.52, 13, RED, 'center', true, true);
    if (st.charges > 0) for (let q = 0; q < st.charges; q++) circle(g, -10 + q * 10, R - 6, 4, INK, 1.4, '#e86aa0'); if (d.id === 'kaze' && i === 0) for (let q = 0; q < 2; q++) circle(g, -5 + q * 10, R - 5, 3.8, INK, 1.4, q < st.count ? '#4a8fd0' : '#fcf7e8');
  }

  /** Stick, drag line and cancel circle, drawn on the free layer. */
  over(g: G2) {
    if (!this.live || this.board) return; const { s, I, pl } = this, S = this.stick, used = [...this.fingers.values()].some(f => f.kind === 'stick'); g.save(); g.lineCap = 'round'; seed(60 + (this.frame % 3)); g.globalAlpha = used ? 0.85 : 0.5; circle(g, S.x, S.y, S.r, INK, 2.6 * s, 'rgba(250,244,226,.6)'); g.globalAlpha = used ? 0.6 : 0.4; for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2, c = Math.cos(a), q = Math.sin(a), r = S.r * 0.8; line(g, S.x + c * r - (c + q) * 5 * s, S.y + q * r - (q - c) * 5 * s, S.x + c * r, S.y + q * r, INK, 2.4 * s, 1); line(g, S.x + c * r - (c - q) * 5 * s, S.y + q * r - (q + c) * 5 * s, S.x + c * r, S.y + q * r, INK, 2.4 * s, 1); }
    g.globalAlpha = used ? 1 : 0.7; circle(g, S.x + S.kx, S.y + S.ky, 22 * s, INK, 3 * s, used ? '#8ab8ea' : '#dce8f4'); g.globalAlpha = 1;
    for (const f of this.fingers.values()) { if (f.b?.act !== 'skill' || save.set.quick) continue; const slot = KEYS.indexOf(f.b.code); if (pl.hold !== slot) continue; const D = I.drag[f.b.code], C = this.cancel, hot = I.cancel; circle(g, C.x, C.y, C.r + (hot ? 4 * s : 0), hot ? RED : INK, (hot ? 4.4 : 2.8) * s, hot ? '#f8b8b0' : '#fbeee4'); path(g, `M${C.x - 8 * s},${C.y - 14 * s} L${C.x + 8 * s},${C.y + 2 * s} M${C.x + 8 * s},${C.y - 14 * s} L${C.x - 8 * s},${C.y + 2 * s}`, { line: RED, w: 4 * s }); text(g, 'Hủy', C.x, C.y + 15 * s, 15 * s, hot ? '#8a1822' : INK, 'center', true);
      const b = f.b, R = (b.r + 26) * s; circle(g, b.x, b.y, R, hot ? RED : BLUE, 2.4 * s); if (D) { const x = b.x + D.x * R, y = b.y - D.y * R; line(g, b.x, b.y, x, y, hot ? RED : BLUE, 4 * s, 2); circle(g, x, y, 9 * s, INK, 2.4 * s, hot ? '#f8b8b0' : GREEN); } }
    g.restore();
  }
}
