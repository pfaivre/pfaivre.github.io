# Ange gardien — project specification

Status: v1.1 (refined 2026-12-14) — implementation not started.
Change from v1.0: technical departure from the sibling games — canvas-rendered, sprite-based,
fully animated (see §8–§9). Game rules unchanged.

## 1. Vision

A faithful, non-commercial web homage to **Ange gardien**, the grid-puzzle game from
the defunct prizee.com (closed 2017). You play the guardian angel: you place arrows
on a grid to steer **Toudou the rabbit** over every carrot before the timer runs out.

The look is **elaborate and cute**, in the spirit of the original: a chibi white rabbit with
a halo, pastel meadow, juicy animations. Hard constraints inherited from the source material:

- **No Prizee assets or trademarks.** All art (Toudou, carrot, arrows, bush, coins, scenery)
  is original SVG authored by us. The name is used as an explicit homage with a footer
  disclaimer: "hommage non officiel au jeu Ange gardien de Prizee".
- **No money, Bubz, shop, or prize economy.** Score is local only.

## 2. Reference material and assumptions

prizee.com is gone; the rules below come from fan archives and playthrough videos:

gagnerkdo.free.fr/angegardien.htm, astuce.prizee.free.fr/angegardien.html,
studio-prizee.forum-actif.net/t11, quetedugroslot.wordpress.com (2008),
YouTube: "Prizee - Ange Gardien - Niveau 18 - AstuFlash" (oW6iPXfvy8U),
"Prizee : Anciens jeux" compilation (pv5haBeNVKE).

Assumptions from the fan sources, validated during M1 (status after research, 2026-12-14):

- A1. Toudou starts on a marked cell with an initial facing; **space** (or a button) launches him. (confirmed)
- A2. He moves one cell per step in his current direction; stepping on a player arrow turns him. (confirmed)
- A3. **Bush = bounce** (demi-tour, no cell entered); **wall = level lost** ("toucher un mur
  provoque un échec"). Confirmed by multiple fan sources; implemented as lost reason `mur`.
- A4. Leaving the grid = level lost. Revisiting the same (cell, facing) state = lost ("boucle"). (confirmed)
- A5. The level is validated the moment the **last carrot** is collected (run ends immediately). (confirmed)
- A6. The **timer starts at the beginning of the attempt** (placement included; the original's base
  was one minute); expiry = lost. (confirmed)
- A7. Maps are **random per attempt** within a level; a "card replacement" rerolls the map of the
  current level. Failing a level sends you **back to level 1** (owner decision: kept).
- A8. Arrow stock is limited **per direction**, the count shown under each arrow in the palette. (confirmed)
- A9. Coins on the path are bonus: green / blue / red tiers of increasing value. (confirmed)
- A10. 18 levels of increasing difficulty; level 18 grants a completion bonus. (confirmed)
- A11. **All levels are the same size, 15×10**; difficulty comes from object counts.
  Level 18: dense bushes (~73), 6 walls, 6 mines. (owner feedback, 2026-12-14)
- A12. **Katana is a placed object**: the player puts it on a walkable cell (own stock,
  one per cell, like an arrow); when Toudou lands on it, the katana is consumed and cuts
  the bushes on the 3 cells in front of him — front, front-left diagonal, front-right
  diagonal relative to his facing after any arrow turn. Confirmed by fan sources
  ("Toudou marche dessus… coupe les buissons devant lui sur trois cases", "une fois
  utilisé, le katana disparaît").
- A13. **Mine**: walking NEXT TO a mine (4-neighborhood — orthogonal vs diagonal not
  pinned down by sources, orthogonal chosen) arms it on the first pass; a second
  adjacent pass makes it explode (level lost). Stepping on the mine cell also loses.
  Confirmed by fan sources ("passe une première fois à côté… s'active… repasse une
  deuxième fois… elle explose").

## 3. Core rules (as specced)

### 3.1 Board

- Rectangular grid, **15×10 for every level** (A11).
- Cell types: empty, wall, bush, carrot, coin (tier 1/2/3), mine, start cell (with facing).
  Arrows and katanas placed by the player occupy walkable cells as two separate layers
  (an arrow and a katana cannot share a cell).
- Border of the grid is implicitly "off-grid": stepping out = lost (A4).

### 3.2 Placement phase

- Palette of 4 arrows (up/down/left/right), each with its remaining count, plus a
  **katana** with its own stock: selecting it and clicking a free walkable cell places a
  katana object there; clicking a placed katana removes it (stock refunded).
- Click/tap a walkable cell → place the selected arrow. Click a placed arrow → remove it
  (stock refunded). Right-click also removes. Cannot place on walls/bushes/mines/start.
- Timer runs during placement (A6).

### 3.3 Run phase

- Launch with Space/Enter or the "Lancer" button.
- Fixed-step simulation (initial: 220 ms/cell ≈ 4.5 cells/s), deterministic, decoupled from
  rendering (see §8.3) so motion is fluid regardless of frame rate.
- Each step: target = next cell in current direction.
  - Off-grid → **lost** (reason: `sortie`).
  - Bush → **bounce**: direction reverses, no cell entered (A3).
  - Wall → **lost** (reason: `mur`); mine cell → **lost** (reason: `mine`, explosion).
  - Otherwise enter the cell:
    - arrow present → direction changes to the arrow's (the arrow stays on the map);
    - katana present → the katana is consumed and cuts the bushes on the 3 cells in
      front of Toudou's post-arrow facing (front + both front diagonals) (A12);
    - carrot → collected; if it was the last one → **won** immediately (A5);
    - coin → collected, score added;
    - each mine in the 4-neighborhood of the entered cell arms on first adjacency and
      **explodes** (lost, reason `mine`) on the second (A13); mines adjacent to the
      start arm at launch;
    - if (cell, direction) was already visited → **lost** (reason: `boucle`).
- Run ends in `won` or `lost`; back to placement is not possible mid-run — "Recommencer"
  resets the run (same map), "Nouvelle carte" rerolls the map of the current level (A7).

### 3.4 Failure and progression

- On `lost`: the player returns to **level 1** (faithful rule, owner decision 2026-12-14).
  The fail modal offers: retry level 1, or go to the level-select screen. "Nouvelle carte"
  before launching rerolls the current level's map and counts as a fresh attempt of that level.
- On `won`: next level unlocks. Completing level 18 = game completed (completion bonus).

## 4. Levels and procedural generation

The original dealt a **fresh random map per attempt** within each of its 18 levels
(that is why cheat "solvers" existed). Faithfulness = reproducing the **18-tier procedural
structure** (owner decision):

- Each of the 18 levels is a **difficulty tier**: grid size, carrot count, obstacle counts,
  arrow budget, time limit (initial values below — tuned during M1/M2 playtests).
- `generate_map(tier, seed)` uses a seeded RNG (mulberry32) so every map is reproducible
  and testable. "Nouvelle carte" = new seed, same tier.
- **Solvable by construction**: the generator first walks a valid route from an interior
  start (a few bushes/walls are pre-placed so the route can bounce off a bush and run
  alongside a wall). The walk scores fresh cells and unvisited neighbors (spread) with a
  mild straight bonus and a turn bonus — the route **zigzags across the 15×10 map** and
  the **carrots (evenly spaced along the route in walk order) scatter over both axes**
  instead of aligning on a line. Checklists reject candidates whose carrots are collinear
  or whose solution has too few turns (≥ max(3, min(carrots, 5)) arrows). Then: a
  **katana is placed on a route cell**
  with bushes in front of it to cut; **mines** go on off-route cells adjacent to at most
  one route entry (at least one mine sits next to the route so the path arms it exactly
  once — a second adjacency would explode); remaining walls/bushes are placed as **line
  segments** (length 1–4) on off-route cells — they form corridors around the path — with
  leftover budget filled as single cells so tier counts are exact. Arrow budget =
  required + slack (0–2 per direction); katana stock = tier count.
- **Feature checklist**: when a tier has bushes/walls/mines/katanas, the recorded solution
  must bounce off or cut a bush, run alongside a wall, arm a mine, and step on a katana —
  at least one of each object type is taken into account in the expected path — and the
  path must be complex (turn count + non-collinear carrots, see above).
- Every accepted candidate is verified by simulating it (including mines and katana cuts)
  with the shared `advance_core`; the test suite proves solvability for all 18 tiers × 25
  seeds by playing each map's recorded solution to a win, plus scatter and feature tests.

All 18 levels are **15×10** (A11); only the counts change:

| Level | Carrots | Bushes | Walls | Mines | Katanas | Time (s) |
|------:|--------:|-------:|------:|------:|--------:|---------:|
| 1     | 2       | 30     | 0     | 0     | 0       | 60       |
| 2     | 2       | 30     | 0     | 0     | 0       | 60       |
| 3     | 3       | 31     | 1     | 0     | 0       | 55       |
| 4     | 3       | 31     | 2     | 0     | 1       | 55       |
| 5     | 3       | 32     | 2     | 0     | 1       | 50       |
| 6     | 4       | 34     | 3     | 1     | 1       | 50       |
| 7     | 4       | 36     | 4     | 1     | 1       | 45       |
| 8     | 4       | 38     | 4     | 1     | 1       | 45       |
| 9     | 5       | 40     | 5     | 2     | 1       | 40       |
| 10    | 5       | 43     | 5     | 2     | 2       | 40       |
| 11    | 5       | 46     | 6     | 3     | 2       | 40       |
| 12    | 6       | 49     | 6     | 3     | 2       | 35       |
| 13    | 6       | 52     | 6     | 4     | 2       | 35       |
| 14    | 6       | 56     | 6     | 4     | 3       | 30       |
| 15    | 7       | 60     | 6     | 5     | 3       | 30       |
| 16    | 7       | 64     | 6     | 5     | 3       | 30       |
| 17    | 8       | 68     | 6     | 6     | 3       | 25       |
| 18    | 8       | 73     | 6     | 6     | 3       | 25       |

Bushes are dense from the start — 30–32 on the first levels (owner feedback) — growing to
73 on level 18, which matches the original (6 walls, 6 mines there too).

## 5. Controls

- Pointer: palette click selects arrow type; click/tap a cell to place; click a placed arrow
  (or right-click) to remove. Coordinates mapped from client space to grid cells.
- Keyboard: `1–4` select arrow, arrow keys move a **grid cursor** (drawn as a pulsing ring on
  the canvas), `Enter` place/remove, `Space` launch, `R` restart level (same map), `N` new map,
  `Esc` back/close modal, `M` mute.
- All shortcuts documented in an sr-only `#kbd-help` block (mastermind pattern).

## 6. Scoring, stars, persistence

- Coin values (score points): green 10, blue 25, red 50 (A9; money values dropped).
- Win score = coins collected + time bonus (remaining seconds × 5) + completion bonus (100 × level);
  level 18 adds a flat game-completion bonus.
- Stars per level (best kept): 1 star for completing; +1 if all coins collected; +1 if ≥ 30 %
  of the time was left. Max 3.
- Persistence via shared `../storage.js` under key `ange-gardien-save-v1`:

```json
{
  "version": 1,
  "unlocked_level": 3,
  "stars": { "1": 3, "2": 2 },
  "best": { "1": 1520 },
  "total_score": 4000,
  "settings": { "sound": true }
}
```

- `validate_save()` in the engine checks version/types/ranges; anything corrupt or missing →
  fresh game, never throws (storage.js already guards unavailable storage).

## 7. Screens and UI flow

Single `index.html`; site chrome stays shared (`../index.css`, `../components.css`, header
with back link + SVG logo + h1 "Ange gardien"). The game itself is a **hybrid**: a `<canvas>`
playfield plus DOM HUD/controls around it (keeps buttons accessible and styleable).

1. **Level select** — DOM screen: 18 buttons with stars and best score, total score,
   buttons: Règles, Réglages, Réinitialiser la sauvegarde.
2. **Game** — canvas playfield + DOM HUD: aria-live status line ("Niveau 3 — placez vos
   flèches puis lancez Toudou"), arrow palette (4 buttons with SVG arrow icons + count
   badges), timer bar, score, level label; buttons: **Lancer** (primary), Nouvelle carte,
   Recommencer.
3. **Modals** (rummikub-modal focus pattern, DOM): win (score breakdown, stars, "Niveau
   suivant"), fail (reason: temps écoulé / sorti du plateau / boucle — then level 1 per §3.4),
   help/rules, settings (sound + music on/off).
4. Footer disclaimer: unofficial homage to the Prizee game.

## 8. Rendering and animation (the technical departure)

This is where ange-gardien deliberately departs from mastermind/ataxx/rummikub (DOM grids +
CSS transitions + fx.js): **everything visible in the playfield is drawn on a 2D canvas**,
driven by its own small animation engine.

### 8.1 Canvas setup

- One `<canvas>` for the playfield, logical resolution 960×600, CSS-scaled to fit the
  container, backing store at `devicePixelRatio` capped at 2.
- The game canvas uses a fixed cheerful pastel palette (the original's look); the surrounding
  site chrome keeps following `prefers-color-scheme` light/dark as today.

### 8.2 Sprite pipeline

- Sprites are authored as individual **SVG files** in `sprites/` (easy to edit/preview).
- A tiny packer, `tools/pack_sprites.js` (run with `gjs` when sprites change, output
  committed — no build step at deploy time), reads `sprites/*.svg` and generates
  `sprites-data.js`: a `{ name: "data:image/svg+xml,..." }` map.
- At boot, each data-URI is decoded into an `Image` and packed into an offscreen **atlas**
  canvas; drawing uses frame rects from the atlas. Data-URIs keep the canvas untainted, so
  pixel readback works under `file://` (needed by the visual smoke test, §12) and there is
  no fetch/CORS issue on `file://` or GitHub Pages.
- Animations are frame lists: `ANIMS = { toudou_hop: { frames: [...], fps, loop } }`.
- If a sprite fails to decode, a colored placeholder rect is drawn instead (never a crash).

### 8.3 Loop and timing

- `requestAnimationFrame` loop; simulation uses a **fixed timestep** (220 ms per cell,
  accumulated from frame deltas, clamped) and rendering **interpolates** between the previous
  and current cell, so movement is fluid at any refresh rate. The engine stays pure/deterministic;
  interpolation is render-only.
- Layers: (1) background prerendered to an offscreen canvas per map (sky gradient, hills,
  sun) with clouds drifting per-frame and flowers swaying via `sin(t)`; (2) static board layer
  prerendered on map/arrow/pickup change (cells, walls, bushes, carrots, coins, arrows);
  (3) dynamic layer each frame (Toudou, particles, floating texts, cursor ring, effects).

### 8.4 Animation system

- Tiny tween/easing library (ease-out cubic, elastic, etc.) + a **particle system**
  (position/velocity/life, shapes: circle/star/square, optional gravity) + floating score
  texts + optional tiny screen shake.
- Toudou is a real animated character: idle (breathing + blink frames), anticipation lean before
  launch, **hop arc** between cells (parabolic y-offset), squash & stretch on landing, rotation
  tween on direction changes, eat animation on carrot, spin/dizzy on loop or off-grid, celebrate
  (jump + halo shine) on win.
- Juice elsewhere: arrows pop in with a jelly scale on placement and shrink out on removal;
  carrot pickup = scale-up + sparkle burst + floating "+10"; coin pickup = spin + chime + sparkle;
  bounce = squash + dust puff + "boing"; win = confetti burst; fail = slide-off/fade + sad slide.
- `prefers-reduced-motion`: hops become instant moves, no particles/screen shake/squash;
  the game remains fully playable.

### 8.5 Accessibility with a canvas playfield

- The canvas has `role="img"` plus a DOM **text mirror** of the board (sr-only list, updated on
  every state change: grid contents, Toudou position/facing, arrows left) so screen readers
  get the full state; the DOM status line is `aria-live="polite"` and announces events
  ("Flèche posée en C3", "Carotte récoltée, 2/5", "Niveau réussi !").
- Keyboard grid cursor is rendered on the canvas (§5); focus stays on real DOM controls.
- Contrast and 44 px touch targets for all DOM controls.

## 9. Art direction and sprite list (all original)

Cute pastel meadow, chibi style, soft outlines, big shiny eyes. Sprite inventory (frame
counts finalized in M2):

- `toudou-*.svg` — idle ×2, blink, hop ×3, turn, eat ×2, dizzy, celebrate ×2 (white rabbit,
  big ears, tiny halo).
- `carrot.svg`, `coin-1/2/3.svg` (spin via scaleX), `arrow.svg` (rotated per direction),
  `bush.svg`, `wall.svg`, `mine.svg`, `katana.svg`, `start.svg`, `tile-a/b.svg`,
  `tuft.svg`, `flower-1/2.svg`, `cloud-1/2.svg`, `sun.svg`, `star.svg` (particle),
  `halo.svg` (logo/header motif).
- Home-page icon `../images/ange-gardien.svg` (Toudou face with halo).

## 10. Audio

- WebAudio synth only, no audio files. SFX: place (soft pop), remove (blip), launch (whoosh),
  hop tick, bounce (boing), collect carrot (crunch + sparkle chime), collect coin (coin chime,
  pitch by tier), turn (tick), win (little arpeggio), fail (descending slide), button click.
- Optional **music box**: a through-composed ~2-minute piece (420 notes, 462 beats at
  ~0.26 s/beat = 120 s) built from four hand-written 8-bar motifs played as 16 sections with
  transpositions (A A B A′ C D B′ …), plus a bass note on every bar; then it loops.
  WebAudio triangle lead + sine bass, toggleable in settings.
- Settings (sound, music) persisted in the save (§6); `M` mutes.

## 11. Technical architecture

Still: static GitHub Pages, **no build step at deploy, no frameworks, no CDN**, plain
scripts in one shared global scope (ES5-style `var` like the sibling files), French `fr-FR`
UI, headless-safe engine (UI boot only when `document` exists), gjs-runnable tests:

```
ange-gardien/
├── SPEC.md                       this file
├── devlog.html                   development log (same article layout as ataxx/devlog.html)
├── index.html                    single page; loads ../storage.js, engine, sprites-data.js,
│                                 render, audio, ui; SW registration inline
├── ange-gardien.css              HUD/screens/modals styling (site components + game chrome)
├── ange-gardien-engine.js        pure logic, no DOM, no canvas: mulberry32 RNG, LEVELS tiers,
│                                 generate_map (solvable by construction), run state machine,
│                                 place/remove arrow with stock, step simulation, scoring, validate_save
├── sprites-data.js               GENERATED by tools/pack_sprites.js from sprites/*.svg (committed)
├── ange-gardien-render.js        canvas renderer: atlas loader, layers, rAF loop, fixed-timestep
│                                 interpolation, tweens, particles, floating texts, Toudou animator
├── ange-gardien-audio.js         WebAudio SFX + music box
├── ange-gardien-ui.js            DOM screens/HUD/modals, pointer+keyboard input, aria mirror,
│                                 wiring engine ↔ render ↔ audio, persistence via ../storage.js
├── ange-gardien.test.js          gjs node:test-style suite (engine + validate_save)
├── sprites/                      source SVG art (edited here, packed into sprites-data.js)
├── tools/pack_sprites.js         gjs packer: sprites/*.svg → sprites-data.js
├── manifest.webmanifest          French name/description, icons 192/512/maskable
├── sw.js                         versioned CACHE, network-first, APP_SHELL incl. ../ shared files
│                                 and sprites-data.js
└── icons/                        icon-180/192/512 + maskable-512 PNG
images/ange-gardien.svg           home-page link-button icon
index.html (root)                 new link-button in the "Jeux" section
```

Engine API sketch: `make_rng(seed)`, `LEVELS[18]`, `generate_map(tierIndex, seed)`,
`new_run(map)`, `place_arrow(run,x,y,dir)` / `remove_arrow(run,x,y)`, `step_run(run)` →
events, `run.state` / `run.lost_reason`, `score_run(map, run, secondsLeft)`, `validate_save(obj)`.
Note: `../fx.js` is **not** used — its CSS hover/jelly effects are replaced by the canvas
tween system; `../storage.js` is still used.

## 12. Testing and verification

- `gjs ange-gardien/ange-gardien.test.js` from the repo root (sibling-suite pattern:
  `test`/`assert` shimmed, render stubbed). Coverage: movement, turn on arrow, bounce on
  bush/wall, off-grid lost, loop lost, carrot/coin collection, last-carrot instant win, arrow
  stock + refund, timer expiry, state transitions, scoring/stars, seed determinism,
  **simulate the constructed solution of generated maps → every map solvable**, validate_save
  (valid / corrupt / missing).
- Visual smoke: `test-render.html` (dev-only harness, not linked) mounts the renderer with a
  fixed seed, solves the map, draws frames, then writes into the DOM: loaded sprite count, atlas
  size, final run state, and a pixel checksum of the canvas readback; verified with
  `chromium-browser --headless --disable-gpu --dump-dom file://…/ange-gardien/test-render.html`.
- End-to-end smoke: `test-ui.html#debug` boots the real page scripts, places the recorded solution
  through the real input path (ui.js exposes `window.__AG` only with `#debug` in the URL),
  launches, drives frames manually, and reports the terminal state + modal; same chromium
  invocation. Note: `--dump-dom` captures right after load, so harnesses drive themselves from
  image-onload / MutationObserver callbacks, not from timers.
- Page smoke: same chromium invocation on `index.html` (title + HUD + status present).
- Manual checklist: touch play, keyboard-only play, PWA install + offline via sw.js,
  reduced-motion, contrast, small screens, 60 fps feel on a modest laptop.

## 13. Milestones

- **M1 — done 2026-12-14**: engine + procedural generator + green gjs suite (21 tests,
  incl. solvability proof for 18 tiers × 25 seeds). Assumptions A1–A10 validated (§2).
- **M2 — done 2026-12-14**: art + rendering core. 24 original SVG sprites in `sprites/`, packed
  by `tools/pack_sprites.js` into committed `sprites-data.js` (data-URIs keep the canvas
  untainted under file://); `ange-gardien-render.js` with atlas, layered drawing, fixed-timestep
  loop + interpolation, tweens/particles/floating texts, animated Toudou (idle/blink/air/eat/
  dizzy/win + halo); `index.html` + `ange-gardien.css` + `ange-gardien-ui.js` play one animated
  level (place/launch/win/fail modal, HUD, aria-live status + sr-only board mirror, keyboard
  cursor, #debug hook `window.__AG` for harnesses). Verified: test-render.html (24/24 sprites,
  solved map renders to won, pixel checksum) and test-ui.html#debug (full win through the real
  input path, modal shown) under headless chromium; gjs suite still 21/21.
- **M3b — done 2026-12-14: complex-path map generation.** The route is built deterministically:
  farthest-point waypoints sampled over the 15×10 grid, connected in nearest-neighbor order
  from the start with **BFS paths** over enterable unvisited cells, then padded with a short
  random zigzag that prefers turning. Arrows are derived from the route's direction changes and
  the route is replayed with `advance_core`, so the recorded solution is exact. Measured over
  20 seeds/tier: 16–19 turns per solution, ~47 steps, waypoint coverage ~5/6, carrot bounding
  box 0.48–0.92 of each axis, zero collinear-carrot maps. Tests assert turn count, waypoint
  coverage, spans, non-collinearity, and solvability (18×25).
- **M3 — done 2026-12-14**: full game loop. Two screens (level select with 18 buttons, stars,
  records, total score / game), save persisted via `../storage.js` under `ange-gardien-save-v1`
  and normalized by the engine's `validate_save`; win unlocks the next level and records
  stars/best/total, loss returns to level 1 per the faithful rule; win/fail/help/settings modals;
  two-step save reset; `ange-gardien-audio.js` synthesizes all SFX (WebAudio oscillators, wired via
  `renderer.on_event`) plus a music-box loop, with sound/music toggles persisted in settings.
  Verified: test-ui.html#debug plays a full win through the real input path, clicks "Niveau
  suivant" into level 2, checks the persisted save (unlocked=2, stars, total), then drives the
  fail path to the "sortie" modal; index.html smoke shows 18 level buttons; gjs suite 21/21.
- **M4** — polish: full juice (particles, confetti, floating texts), music box, help/settings,
  manifest/sw/icons, home-page entry + SVG icon, accessibility pass (aria mirror, keyboard
  cursor, reduced motion, contrast), mobile touch.
- **M5** — verification: gjs suite green, chromium smokes (page + test-render), manual
  checklist, spec updated to final.

## 14. Out of scope for v1

Hint/auto-solve ("Toudousolver"-style) — owner decision: excluded from v1; the constructed
solution can power a hint later. Also excluded: WebGL/3D, frameworks/CDN assets, accounts/
leaderboards, any monetization, the cross-run "quête de la soupe"/Jackpotager, original
Prizee art/assets, non-French locales.

## 15. Open items

- A1–A10 validated against fan archives during M1 (see §2); the YouTube playthroughs remain
  the fallback reference if a rule ever looks wrong in play.
- Difficulty table in §4 is a starting point; tune with playtests.
- Sprite frame counts and the exact palette land in M2.
