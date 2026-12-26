// Development only: ?m=<mission>&c=<champion>&d=<difficulty> starts a mission played by the bot (used by tools/play.mjs).
import type { App } from './main';
import { MISSIONS } from './game/missions';
import type { Difficulty } from './game/defs';
export async function harness(app: App) {
  const q = new URLSearchParams(location.search); if (q.get('scale')) { app.R.forcedScale = Number(q.get('scale')); app.R.tune(16); } const def = MISSIONS.find(m => m.id === q.get('m')); if (!def) return false; const live = q.get('live') === '1'; await app.start(def, q.get('c') ?? 'kaze', (q.get('d') ?? 'normal') as Difficulty, !live); const p = app.play!, m = p.m; const log: string[] = []; if (new Set(m.g.units).size !== m.g.units.length) console.error('unit registered twice');
  m.g.listeners.push(e => { const t = m.t.toFixed(0) + 's '; if (e.e === 'announce') log.push(t + e.txt + ' | ' + (e.sub ?? '')); if (e.e === 'msg') log.push(t + '- ' + e.txt); if (e.e === 'level' && e.u === m.P) log.push(t + 'level ' + m.P.level); });
  const run = (sec: number) => { const t0 = performance.now(); let n = 0; while (n < sec * 60 && !(m.state !== 'play' && m.endT > 3)) { p.bot?.update(1 / 60); m.step(1 / 60); m.g.slowmo = 0; n++; if (performance.now() - t0 > 25000) break; } return { t: +m.t.toFixed(1), state: m.state, end: m.endT, ms: Math.round(performance.now() - t0), steps: n, hp: Math.round(m.P.hp), lvl: m.P.level, pos: [Math.round(m.P.pos.x), Math.round(m.P.pos.z)], tasks: m.tasks.map(t => t.id + ':' + t.n + (t.done ? '✓' : t.failed ? 'x' : '')).join(' '), units: m.g.units.length, falls: m.falls, stats: m.P.stats, log: log.splice(0) }; };
  const shot = (yaw?: number, pitch?: number, dist?: number) => { const L = p.pl; L.yaw = yaw ?? m.P.yaw; if (pitch !== undefined) L.pitch = pitch; if (dist) L.dist = dist; for (let i = 0; i < 40; i++) L.frame(1 / 60, 1); p.V.render(1, 1 / 60, 0); for (let i = 0; i < 12; i++) p.hud.update(1 / 60); return [app.R.gl.info.render.triangles, app.R.gl.info.render.calls]; };
  (window as unknown as Record<string, unknown>).T = { m, run, shot, app, p }; if (live) { app.last = performance.now(); requestAnimationFrame(app.tick); } return true;
}
