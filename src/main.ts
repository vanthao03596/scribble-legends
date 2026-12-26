// Boot, the game loop and the flow between menu, mission and results.
import './ui/style.css';
import { Renderer } from './render/renderer';
import { MOODS } from './maps/moods';
import { buildRift } from './maps/rift';
import { buildCity } from './maps/city';
import { buildBridge } from './maps/bridge';
import { buildRuins } from './maps/ruins';
import type { MapScene } from './maps/kit';
import { MISSIONS } from './game/missions';
import { Match, type MissionDef } from './game/match';
import { Wyrm } from './game/boss';
import { Player } from './game/player';
import { Bot } from './game/bot';
import { PLAYABLE, type Difficulty } from './game/defs';
import { View } from './view/view';
import { Stage } from './view/stage';
import { Hud } from './ui/hud';
import { fitRoot, paintAll, ui } from './ui/dom';
import { controlsDialog, type Layer, loading, Menu, pauseDialog, resultsPage, settingsDialog, shopDialog, turnPage } from './ui/screens';
import { Input } from './core/input';
import { load, save, store } from './core/save';
import { measure, touch, upright } from './core/screen';
import { TouchPad } from './ui/touch';
import { GameAudio } from './audio/audio';

const STEP = 1 / 60;
const view = document.getElementById('view') as HTMLCanvasElement, overlay = document.getElementById('overlay') as HTMLCanvasElement;

interface Play { m: Match; M: MapScene; V: View; pl: Player; hud: Hud; pad: TouchPad; bot: Bot | null; acc: number; shown: boolean }

/** Phones and tablets start with the light drawing; the settings page can override it. */
const lightDrawing = () => (save.set.gfx === 'auto' ? touch.on : save.set.gfx === 'light');

class App {
  R = new Renderer(view, lightDrawing()); input = new Input(view); audio = new GameAudio(); stage: Stage; menu: Menu | null = null; play: Play | null = null; layers: Layer[] = []; mode: 'menu' | 'busy' | 'play' | 'pause' | 'shop' | 'results' = 'busy'; last = 0; hidden = false; errors = 0;
  constructor() {
    this.stage = new Stage(this.R); this.apply(); ui.hover = () => this.audio.ui('hover', 0.7); ui.click = () => { this.audio.unlock(); this.audio.ui('click'); }; const wake = () => this.audio.unlock(); addEventListener('pointerdown', wake); addEventListener('pointerup', wake); addEventListener('keydown', wake); this.fingers();
    addEventListener('resize', () => this.resize()); addEventListener('keydown', e => this.key(e)); this.input.onUnlock = () => { if (this.mode === 'play') this.pause(); }; addEventListener('blur', () => { if (this.mode === 'play') this.pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'play') this.pause(); });
    view.addEventListener('webglcontextlost', e => { e.preventDefault(); if (this.mode === 'play') this.pause(); }); addEventListener('mousedown', e => { if (this.mode === 'play' && !this.input.locked && e.target instanceof Element && !e.target.closest('.panel')) this.input.lock(); });
  }
  /** Whatever was used last decides: a finger brings up the stick and buttons, a mouse puts them away. */
  private fingers() {
    const flip = (v: boolean) => { if (touch.on === v) return; touch.on = v; this.input.clear(); if (v) this.input.unlock(); this.apply(); this.resize(); };
    addEventListener('pointerdown', e => { if (e.pointerType !== 'pen') flip(e.pointerType === 'touch'); }, true); addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) flip(false); }, true); addEventListener('gesturestart', e => e.preventDefault());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 300)); turnPage(() => void this.sideways());
  }
  /** Phones: use the whole screen and lie down, where the browser allows it. */
  private async full() { if (!document.fullscreenEnabled) return false; try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await (screen.orientation as unknown as { lock(o: string): Promise<void> }).lock('landscape'); return true; } catch { return false; } }
  /** The phone will not turn: lock it to landscape, or else draw the page sideways. */
  private async sideways() { if (await this.full()) { this.resize(); return; } save.set.side = true; store(); this.resize(); }
  apply() { const s = save.set; this.audio.setVolume(s.sound, s.muted); this.R.boilAmt = s.boil; if (this.R.setLight(lightDrawing())) { this.stage.redo(); if (this.play) this.play.M.world.stat.dirty = true; } }
  resize() { measure(); fitRoot(); this.R.resize(); this.play?.hud.resize(); this.play?.pad.resize(); for (const l of this.layers) paintAll(l.el); if (upright() && this.mode === 'play') this.pause(); if (this.mode === 'menu' && this.menu) { const top = this.layers.length > 0; this.menu.close(); this.menu = this.makeMenu(); if (top) for (const l of this.layers) l.el.parentElement?.append(l.el); this.R.cam.fov = 33; this.R.cam.updateProjectionMatrix(); } }
  private key(e: KeyboardEvent) {
    if (e.repeat || e.ctrlKey || e.metaKey) return; const c = e.code; if (this.mode === 'play') return; if (c === 'KeyM') { this.mute(); return; } const top = this.layers[this.layers.length - 1];
    if (c === 'Escape' || (this.mode === 'pause' && c === 'KeyP') || (this.mode === 'shop' && c === 'KeyB')) { const b = top?.el.querySelector<HTMLElement>('[data-name="close"],[data-name="resume"]'); b?.click(); return; }
    if (top) { if (c === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) top.el.querySelector<HTMLElement>('[data-name="close"],[data-name="resume"],[data-name="next"],[data-name="again"]')?.click(); return; }
    if (this.mode === 'menu' && this.menu) { if (c === 'Enter' || c === 'NumpadEnter') { e.preventDefault(); this.fight(); } else if (c === 'KeyA' || c === 'ArrowLeft') this.menu.step(-1); else if (c === 'KeyD' || c === 'ArrowRight') this.menu.step(1); else if (c === 'ArrowDown' || c === 'KeyS') this.menu.pick(save.mission + 1); else if (c === 'ArrowUp' || c === 'KeyW') this.menu.pick(save.mission - 1); else return; this.audio.ui('click', 0.7); }
  }
  mute() { save.set.muted = !save.set.muted; store(); this.apply(); this.play?.hud.msg(save.set.muted ? 'Đã tắt âm thanh' : 'Đã bật âm thanh'); }

  // ----------------------------------------------------------- menu
  private push(l: Layer) { this.layers.push(l); return l; }
  private pop(l: Layer) { l.close(); this.layers = this.layers.filter(q => q !== l); }
  private makeMenu() { return new Menu({ fight: () => this.fight(), champ: id => this.stage.set(id), controls: () => this.controls(), settings: () => this.settings(), dragTurn: d => this.stage.turn(d), poke: () => this.stage.poke(), dragging: v => { this.stage.drag = v; } }); }
  private controls() { const l = this.push(controlsDialog(() => { this.layers = this.layers.filter(q => q !== l); })); }
  private settings() { const before = [...this.layers]; const open = settingsDialog(() => this.apply(), () => { this.layers = before; }); this.push(open); }
  openMenu() { this.endPlay(); this.stage.use(); this.stage.set(save.champ); this.menu?.close(); this.menu = this.makeMenu(); this.mode = 'menu'; document.body.classList.remove('nocursor'); this.input.enabled = false; this.audio.pause(false); this.audio.ambience('menu'); }

  // ----------------------------------------------------------- mission
  fight() { if (this.mode !== 'menu' && this.mode !== 'results' && this.mode !== 'pause') return; if (touch.on) void this.full(); this.input.lock(); void this.start(MISSIONS[save.mission], save.champ, save.diff); }
  async start(def: MissionDef, champ: string, diff: Difficulty, bot = false) {
    this.mode = 'busy'; for (const l of this.layers) l.close(); this.layers = []; const wait = loading(def.name); this.menu?.close(); this.menu = null; this.endPlay(); await new Promise<void>(r => requestAnimationFrame(() => setTimeout(r, 30)));
    try {
      const mood = MOODS[def.mood], R = this.R; const M = def.map === 'rift' ? buildRift(R, mood) : def.map === 'city' ? buildCity(R, mood) : def.map === 'bridge' ? buildBridge(R, mood, { turrets: def.id === 'bridge' }) : buildRuins(R, mood); const m = new Match(def, M, this.audio, champ, diff); const V = new View(R, M, m.g); V.extra = (ink, t) => m.draw(ink, t); for (const u of m.g.units) if (u.ctrl instanceof Wyrm) V.wyrm = u.ctrl; let hud: Hud | null = null;
      const pl = new Player(m, V, this.input, { msg: (t, k) => { hud?.msg(t, k); if (k === 'deny') this.audio.ui('deny'); }, shop: () => this.shop(), pause: () => this.pause(), toggleHud: () => { hud!.setHidden(!hud!.hidden); V.hideHud = hud!.hidden; }, mute: () => this.mute(), hitMark: () => {} }); hud = new Hud(document.getElementById('ui')!, overlay, m, V, pl); this.play = { m, M, V, pl, hud, pad: (hud.pad = new TouchPad(document.getElementById('ui')!, m, pl, this.input)), bot: bot ? new Bot(m) : null, acc: 0, shown: false }; this.audio.ambience(def.ambience ?? M.ambience); this.audio.pause(false); this.input.enabled = true; this.input.clear(); this.mode = 'play'; document.body.classList.add('nocursor'); pl.frame(0.016, 1); V.render(1, 0.016, 0);
    } finally { wait.close(); }
  }
  private endPlay() { const p = this.play; if (!p) return; this.play = null; p.hud.destroy(); p.pad.destroy(); p.M.dispose(); this.input.enabled = false; this.input.clear(); document.body.classList.remove('nocursor'); }
  pause() { const p = this.play; if (!p || this.mode !== 'play' || p.m.state !== 'play') return; this.mode = 'pause'; this.free(); this.audio.pause(true); const l: Layer = this.push(pauseDialog(p.m.def.name, { resume: () => { this.pop(l); this.resume(); }, restart: () => { this.pop(l); this.input.lock(); void this.start(p.m.def, p.m.champ, p.m.diff); }, settings: () => this.settings(), controls: () => this.controls(), quit: () => { this.pop(l); this.openMenu(); } })); }
  private free() { this.input.unlock(); this.input.enabled = false; this.input.clear(); document.body.classList.remove('nocursor'); }
  private resume() { this.mode = 'play'; this.input.enabled = true; this.input.clear(); this.input.lock(); this.audio.pause(false); document.body.classList.add('nocursor'); }
  shop() { const p = this.play; if (!p || this.mode !== 'play') return; this.mode = 'shop'; this.free(); const l: Layer = this.push(shopDialog(p.m.g, n => { this.audio.ui(n); p.hud.refresh(); }, () => { this.layers = this.layers.filter(q => q !== l); this.resume(); })); this.audio.ui('scribble', 0.6); }
  private results() {
    const p = this.play!; this.mode = 'results'; this.free(); const id = p.m.def.id, old = save.best[id]; const r = p.m.result(old?.score ?? 0); if (r.win && (!old || r.score > old.score || r.stars > old.stars)) save.best[id] = r.score > (old?.score ?? -1) ? { score: r.score, stars: Math.max(r.stars, old?.stars ?? 0), time: r.time, champ: r.champ, diff: r.diff } : { ...old, stars: Math.max(r.stars, old.stars) }; store(); this.audio.ui(r.win ? 'win' : 'lose'); this.push(resultsPage(r, { again: () => { this.input.lock(); void this.start(p.m.def, p.m.champ, p.m.diff); }, menu: () => { for (const l of this.layers) l.close(); this.layers = []; this.openMenu(); }, next: () => { save.mission = MISSIONS.indexOf(p.m.def) + 1; store(); this.input.lock(); void this.start(MISSIONS[save.mission], p.m.champ, p.m.diff); } }, n => this.audio.ui(n)));
  }

  // ----------------------------------------------------------- loop
  tick = (now: number) => {
    requestAnimationFrame(this.tick); const ms = now - this.last; this.last = now; if (ms <= 0) return; const dt = Math.min(0.1, ms / 1000);
    try { this.frame(dt); } catch (e) { if (this.errors++ < 5) console.error(e); } if (this.mode === 'menu' || this.mode === 'play') this.R.tune(ms); this.input.flush();
  };
  frame(dt: number) {
    if (this.mode === 'menu') { this.stage.frame(dt); this.menu?.tick(dt); this.audio.tick(dt); return; } const p = this.play; if (!p || this.mode === 'busy') return; const live = this.mode === 'play' || this.mode === 'results'; if (live) this.advance(p, dt); this.draw(p, live ? dt : 0);
    if (p.m.state !== 'play' && p.m.endT > 2.6 && !p.shown && this.mode === 'play') { p.shown = true; this.results(); }
  }
  /** Fixed 60 Hz physics; whatever is left over becomes the blend factor for drawing. */
  advance(p: Play, dt: number) { const g = p.m.g; let k = 1; if (g.slowmo > 0) { g.slowmo -= dt; k = 0.32; } p.acc += dt * k; let n = 0; while (p.acc >= STEP && n++ < 6) { p.acc -= STEP; if (p.bot) p.bot.update(STEP); else p.pl.step(STEP); p.m.step(STEP); } if (n >= 6) p.acc = 0; }
  draw(p: Play, dt: number) { const g = p.m.g; const a = g.freeze > 0 ? 1 : p.acc / STEP; p.pl.frame(dt, a); const P = p.m.P; this.audio.listener(P.pos.x, P.pos.y, P.pos.z, p.pl.tactical ? Math.PI : p.pl.yaw); if (dt) this.audio.tick(dt); p.V.render(a, dt, g.freeze); p.pad.tick(dt || 0.016, this.mode === 'play' && p.m.state === 'play'); p.hud.tab = this.mode === 'play' && (this.input.is('Tab') || p.pad.board); p.hud.update(dt); if (this.mode === 'results') p.hud.root.style.display = 'none'; }
}

async function boot() {
  load(); if (!PLAYABLE.includes(save.champ)) save.champ = 'kaze'; measure(); fitRoot(); const fonts = Promise.all(['400 20px "Patrick Hand"', '700 20px "Mali"'].flatMap(f => [document.fonts.load(f, 'Abc'), document.fonts.load(f, 'ếựđ')])).catch(() => []); await Promise.race([fonts, new Promise(r => setTimeout(r, 3000))]); let app: App;
  try { app = new App(); } catch (e) { console.error(e); const d = document.createElement('div'); d.className = 'load'; d.textContent = 'Trình duyệt này không hỗ trợ WebGL2 nên không thể vẽ trò chơi. Hãy bật tăng tốc phần cứng hoặc dùng trình duyệt khác.'; d.style.cssText = 'padding:4rem;text-align:center;font-size:3rem'; document.getElementById('ui')!.append(d); return; }
  if (import.meta.env.DEV) { (window as unknown as Record<string, unknown>).APP = app; const { harness } = await import('./dev'); if (await harness(app)) { app.last = performance.now(); return; } } app.openMenu(); app.last = performance.now(); requestAnimationFrame(app.tick);
}
export type { App };
void boot();
