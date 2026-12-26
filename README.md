# Scribble Legends

A single-player 3D arena battle with stick-figure champions, drawn as a colored-pencil illustration on squared notebook paper. TypeScript, Three.js and WebGL2. Every model, texture, animation and sound is generated in code. The game text is in Vietnamese.

**Play: https://vanthao03596.github.io/scribble-legends/**

![Five stick-figure champions charge the Ink Wyrm at sunset](public/share.jpg)

## Run

Needs Node.js 20.19+ or 22.12+ and a browser with WebGL2, on a computer, tablet or phone.

```bash
npm install
npm run dev
```

Open the address that Vite prints (normally http://localhost:5173/). To play on a phone in the same network, run `npm run dev -- --host` and open the network address it prints.

```bash
npm run build
npm run preview
```

`npm run build` writes the finished game to `dist/`. Any static web server can host it. It makes no network requests after loading.

Every push to `main` builds the game and deploys it to GitHub Pages (`.github/workflows/deploy.yml`). If the address changes, update the links in the head of `index.html`.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Look and aim |
| Left button | Basic attack (hold to repeat) |
| Right button, Q, E, R | Skills 1 to 3 and the ultimate (level 4) |
| Space / Shift | Jump / dodge (two charges) |
| F / B / X | Interact / shop / next target |
| V / C / wheel | Tactical view / look around / camera distance |
| Tab / M / H | Score table / sound / hide instruments |
| Esc or P / Enter | Pause / start mission |

Hold a skill key to see its range and shape, release to cast. Quick cast in Settings fires on press instead. Progress and settings are saved in the browser.

### Touch

Fingers bring up on-screen controls; moving a mouse puts them away.

| Touch | Action |
| --- | --- |
| Drag on the left | Move |
| Swipe on the right | Turn the view (two fingers: camera distance) |
| Large sword button | Basic attack (hold to repeat, drag to turn the view) |
| Four skill buttons | Tap: cast at the best target. Hold and drag: aim, release to cast, or drag onto *Hủy* to cancel |
| Small buttons | Dodge, jump, pause, map and scores, lock target, tactical view |
| Gold strip / label at the bottom | Shop / pick up or use |

An upright phone is asked to turn. If it will not, the button under the message draws the page sideways. Phones and tablets use lighter graphics; *Đồ họa* in Settings overrides that.

## Source map

| Folder | Contents |
| --- | --- |
| `src/render` | Pencil shaders (`shaders.ts`), render passes and adaptive resolution (`renderer.ts`), instanced strokes and solids (`draw.ts`), scenery |
| `src/anim` | Skeleton, foot planting, ragdoll and cloth (`rig.ts`), motion clips, figure drawing |
| `src/game` | 60 Hz simulation (`game.ts`), champions, skills and items as data (`defs.ts`), skill effects (`skills.ts`), AI, the Ink Wyrm (`boss.ts`), the nine missions |
| `src/maps` | The four maps and the light and weather moods |
| `src/ui`, `src/view` | Menus, HUD, touch controls (`touch.ts`), results, and the 3D scenes |
| `src/audio` | Synthesised sounds |
| `tools` | `play.mjs` plays a mission by itself through the dev server (needs Playwright) |

To rebalance the game, edit `src/game/defs.ts`: health, damage, cooldowns, costs, items and difficulty are all there.

## Fonts

Patrick Hand and Mali are bundled under the SIL Open Font License. The licence texts are in `src/assets`.
