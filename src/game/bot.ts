// Autoplay used by the automated playthroughs (tools/play.mjs). It drives the player through the same calls as the keyboard does.
import type { Match } from './match';
import { ChampAI } from './ai';
import { ITEMS } from './defs';

export class Bot {
  ai: ChampAI; t = 0; next = 0;
  constructor(readonly m: Match) { this.ai = new ChampAI(m.g, m.P); this.ai.goal = () => m.botGoal(); this.ai.react = 0.2; this.ai.dodge = 0.75; this.ai.acc = 1; this.ai.home = { x: m.g.spawn.x, z: m.g.spawn.z }; }
  update(dt: number) {
    const m = this.m, g = m.g, P = m.P; if (m.state !== 'play' || P.dead) return; this.ai.home = { x: g.spawn.x, z: g.spawn.z }; if (m.def.revives === 0) this.ai.retreats = m.def.id !== 'duel'; this.t += dt; this.next -= dt; const step = m.tasks.find(t => t.show && !t.done && !t.bonus)?.id;
    if (m.def.id === 'training') {
      if (step === 'dodge' && this.next <= 0) { this.next = 0.8; g.tryDodge(P, 1, 0); } if (step === 'skills' && this.next <= 0) { const d = g.units.find(u => u.kind === 'dummy' && !u.dead); if (d) { const slot = [0, 1, 2, 3].find(i => g.ready(P, i) === 'ok' && !(m.data['s' + i])); if (slot !== undefined) { const a = g.aimAt(P, d.pos.x, d.pos.z, d); if (g.tryCast(P, slot, a) === 'ok') { m.data['s' + slot] = 1; this.next = 0.7; } } } P.move.x = P.move.z = 0; return; }
      if (step === 'lift' && this.next <= 0) { const i = g.interactable(); if (i) { i.use(); this.next = 2; } }
    }
    const i = g.interactable(); if (i && this.next <= 0 && (P.hp < P.maxHp * 0.6 || P.mana < P.maxMana * 0.3) && step !== 'lift') { i.use(); this.next = 1; }
    if (g.canShop && P.items.length < 4 && this.next <= 0) { this.next = 0.4; const w = ITEMS.find(q => P.buyable(q) && (P.def!.ranged ? ['pencil', 'lens', 'compass', 'case'] : ['case', 'pencil', 'eraser', 'cover']).includes(q.id)); if (w) g.buy(P, w); }
    this.ai.update(P, dt);
  }
}
