// DOM elements with a hand-drawn canvas behind them. Sizes are in rem; one rem is ten units of a 1600 x 900 page.
import { box, hatch, INK, paper, seed, line, type G2 } from './sketch';
import { clamp } from '../core/math';
import { phone, touch, vp } from '../core/screen';
type Kid = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kid[]): HTMLElementTagNameMap[K] { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k) e.append(k); return e; }
/** Phones get a smaller page (about 1150 x 560 units), so the lettering stays readable. */
export function unit() { return phone() ? clamp(Math.min(vp.w / 1150, vp.h / 560), 0.5, 1) : clamp(Math.min(vp.w / 1600, vp.h / 900), 0.42, 2.4); }
export function fitRoot() { document.documentElement.style.fontSize = unit() * 10 + 'px'; }
const dprOf = () => Math.min(2, devicePixelRatio || 1);
/** Canvas drawn in page units (tenths of a rem). */
export function cv(cls: string, w: number, ht: number, draw: (g: G2) => void) { const c = h('canvas', cls); const k = unit() * dprOf(); c.width = Math.ceil(w * k); c.height = Math.ceil(ht * k); const g = c.getContext('2d')!; g.scale(c.width / w, c.height / ht); draw(g); return c; }
export const redraw = (c: HTMLCanvasElement, w: number, ht: number, draw: (g: G2) => void) => { const g = c.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.setTransform(c.width / w, 0, 0, c.height / ht, 0, 0); draw(g); };
/** Put a sketched background behind an element once it has a size. */
export function back(el: HTMLElement, draw: (g: G2, w: number, h: number, hot: boolean) => void) { el.classList.add('sk'); const c = h('canvas', 'bg'); el.prepend(c); let hot = false; const paint = () => { const u = unit(), w = el.offsetWidth / u, H = el.offsetHeight / u; if (!w || !H) return; const k = u * dprOf(); c.width = Math.ceil(w * k); c.height = Math.ceil(H * k); const g = c.getContext('2d')!; g.scale(c.width / w, c.height / H); draw(g, w, H, hot); }; if (el instanceof HTMLButtonElement) { const s = (v: boolean) => { if (hot !== v) { hot = v; paint(); if (v && !el.disabled && !touch.on) ui.hover(); } }; el.addEventListener('pointerenter', () => s(true)); el.addEventListener('pointerleave', () => s(false)); el.addEventListener('focus', () => s(true)); el.addEventListener('blur', () => s(false)); } (el as Painted).paint = paint; return paint; }
export type Painted = HTMLElement & { paint?: () => void };
/** Paint everything under a freshly attached screen. */
export function paintAll(root: HTMLElement) { root.querySelectorAll<Painted>('.sk').forEach(e => e.paint?.()); }
export const ui = { hover: () => {}, click: () => {} };
export function button(label: string, onClick: () => void, o: { cls?: string; tint?: string; ink?: string; on?: () => boolean; sd?: number; name?: string } = {}) {
  const b = h('button', o.cls ?? '', label); b.type = 'button'; if (o.name) b.dataset.name = o.name; const sd = o.sd ?? label.length * 17 + (label.charCodeAt(0) || 3); back(b, (g, w, H, hot) => { seed(sd + (hot ? 40 : 0)); const on = o.on?.() ?? false; const tint = on ? '#f8d850' : hot ? '#fbe9a0' : o.tint ?? '#f3ead2'; g.fillStyle = '#fbf6e6'; g.fillRect(5, 5, w - 10, H - 10); box(g, 5, 5, w - 10, H - 10, o.ink ?? INK, hot || on ? 3.6 : 2.6, tint, 1.3); if (on) line(g, 12, H - 5, w - 12, H - 3, '#d8a010', 4, 2); }); b.addEventListener('click', () => { ui.click(); onClick(); }); return b;
}
export function sheet(cls: string, o: Parameters<typeof paper>[5], ...kids: Kid[]) { const d = h('div', cls + ' panel', ...kids); back(d, (g, w, H) => paper(g, 7, 7, w - 16, H - 18, o)); return d; }
export { hatch };
