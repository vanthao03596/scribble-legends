// Keyboard and mouse. Works with pointer lock and, when the browser refuses it, with a plain cursor.
// The touch buttons in ui/touch.ts press the same keys, so the rest of the game does not care where a press came from.
import { touch, vp } from './screen';
export class Input {
  keys = new Set<string>(); pressed: string[] = []; released: string[] = []; dx = 0; dy = 0; wheel = 0; mx = 0; my = 0; locked = false; lockRefused = false; inside = true; onUnlock: (() => void) | null = null; enabled = false; private wantUnlock = false;
  /** Touch only: the stick (x right, y forward, up to 1), a finger turning the view, and where each held skill button was dragged. */
  ax = 0; ay = 0; looking = false; cancel = false; drag: Record<string, { x: number; y: number } | null> = {};
  constructor(readonly el: HTMLElement) {
    this.mx = vp.w / 2; this.my = vp.h / 2; const down = (c: string) => this.down(c), up = (c: string) => this.up(c);
    addEventListener('keydown', e => { if (e.target instanceof HTMLInputElement && e.target.type === 'range' && e.code.startsWith('Arrow')) return; if (this.enabled && (e.code === 'Tab' || e.code === 'Space' || e.code === 'Quote' || e.code === 'Slash' || (e.altKey && !e.ctrlKey))) e.preventDefault(); if (e.ctrlKey || e.metaKey) return; if (e.repeat) return; down(e.code); });
    addEventListener('keyup', e => up(e.code)); addEventListener('blur', () => { for (const k of [...this.keys]) up(k); }); addEventListener('mousedown', e => { if (touch.on) return; if (this.enabled && e.target instanceof Element && !e.target.closest('.panel')) { e.preventDefault(); down('Mouse' + e.button); } }); addEventListener('mouseup', e => up('Mouse' + e.button));
    addEventListener('mousemove', e => { if (touch.on) return; if (this.locked) { this.dx += clampMove(e.movementX); this.dy += clampMove(e.movementY); } else { const ox = this.mx, oy = this.my; this.mx = e.clientX; this.my = e.clientY; this.dx += e.clientX - ox; this.dy += e.clientY - oy; } }); addEventListener('wheel', e => { if (this.enabled) { e.preventDefault(); this.wheel += Math.sign(e.deltaY); } }, { passive: false }); addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { const l = document.pointerLockElement === this.el; const was = this.locked; this.locked = l; if (l) { this.lockRefused = false; } else if (was && !this.wantUnlock) this.onUnlock?.(); this.wantUnlock = false; }); document.addEventListener('pointerlockerror', () => { this.lockRefused = true; });
  }
  down(c: string) { if (!this.keys.has(c)) { this.keys.add(c); this.pressed.push(c); } }
  up(c: string) { if (this.keys.delete(c)) this.released.push(c); }
  /** Let go without the release counting: a cancelled skill. */
  drop(c: string) { this.keys.delete(c); this.pressed = this.pressed.filter(k => k !== c); }
  lock() { if (this.locked || touch.on) return; try { const r = this.el.requestPointerLock?.() as unknown as Promise<void> | undefined; r?.catch?.(() => { this.lockRefused = true; }); if (!this.el.requestPointerLock) this.lockRefused = true; } catch { this.lockRefused = true; } }
  unlock() { if (this.locked) { this.wantUnlock = true; document.exitPointerLock?.(); this.mx = vp.w / 2; this.my = vp.h / 2; } }
  is(...c: string[]) { return c.some(k => this.keys.has(k)); }
  flush() { this.pressed.length = 0; this.released.length = 0; this.dx = this.dy = this.wheel = 0; }
  clear() { this.keys.clear(); this.ax = this.ay = 0; this.looking = this.cancel = false; this.drag = {}; this.flush(); }
}
const clampMove = (v: number) => (Math.abs(v) > 400 ? 0 : v); // some browsers report one huge jump after locking
