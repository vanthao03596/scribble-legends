// The drawing area, and whether fingers are in charge. On a phone that will not turn, the page itself is drawn sideways.
import { save } from './save';
export const vp = { w: innerWidth, h: innerHeight, side: false };
export const touch = { on: matchMedia('(pointer: coarse)').matches };
/** Small touch screens get larger lettering and the compact instruments. */
export const phone = () => touch.on && Math.min(vp.w, vp.h) < 560;
/** Held upright: the notebook asks to be turned first. */
export const upright = () => touch.on && !vp.side && vp.h > vp.w * 1.02;
export function measure() {
  const W = innerWidth, H = innerHeight, s = touch.on && save.set.side && H > W * 1.02; vp.side = s; vp.w = s ? H : W; vp.h = s ? W : H; const g = document.getElementById('game')!;
  g.style.cssText = touch.on ? `width:${vp.w}px;height:${vp.h}px;right:auto;bottom:auto;` + (s ? `transform-origin:0 0;transform:translateX(${W}px) rotate(90deg)` : '') : '';
  const c = document.body.classList; c.toggle('touch', touch.on); c.toggle('phone', phone()); c.toggle('upright', upright());
}
/** Page position to a position in the drawing area. */
export const local = (x: number, y: number): [number, number] => (vp.side ? [y, innerWidth - x] : [x, y]);
/** Where an element sits in the drawing area. */
export function place(e: Element) { const r = e.getBoundingClientRect(); if (!vp.side) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; const [left, bottom] = [r.top, innerWidth - r.left]; return { left, top: innerWidth - r.right, right: r.bottom, bottom, width: r.height, height: r.width }; }
/** Room taken by notches and the home bar. */
export function insets() { const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'; document.body.append(d); const s = getComputedStyle(d), n = (v: string) => parseFloat(v) || 0; const [t, r, b, l] = [n(s.paddingTop), n(s.paddingRight), n(s.paddingBottom), n(s.paddingLeft)]; d.remove(); return vp.side ? { l: t, r: b, t: r, b: l } : { l, r, t, b }; }
