# Ange gardien — project specification

Status: v1.2 (refined 2026-12-17) — **M1–M6 done** (M5 and M6 on 2026-12-18). v1.2 added the
faithful mechanics researched
after M3 (A14–A20: consumed arrows, time-up auto-launch, cut grass blocks, wall toggle,
fail → back to level 1) plus per-level item ranges and tight budgets; M5 added the
Jackpotager and M6 the coin-paid boutique; M7 polish/PWA/a11y and M8 verification
remain (§13).
Change from v1.0: technical departure from the sibling games — canvas-rendered, sprite-based,
fully animated (see §8–§9).

## 1. Vision

A faithful, non-commercial web homage to **Ange gardien**, the grid-puzzle game from
the defunct prizee.com (closed 2017). You play the guardian angel: you place arrows
on a grid to steer **Toudou the rabbit** over every carrot — if the timer runs out first,
Toudou just starts running (A15).

The look is **elaborate and cute**, in the spirit of the original: a chibi white rabbit with
a halo, pastel meadow, juicy animations. Hard constraints inherited from the source material:

- **No Prizee assets or trademarks.** All art (Toudou, carrot, arrows, bush, coins, scenery)
  is original SVG authored by us. The name is used as an explicit homage with a footer
  disclaimer: "hommage non officiel au jeu Ange gardien de Prizee".
- **No real money, Bubz, or prize economy.** Score is local only. The single exception is a
  **local boutique** paid exclusively with coin points (§6, §7.4) — no real-money anything.

## 2. Reference material and assumptions

prizee.com is gone; the rules below come from fan archives and playthrough videos:

gagnerkdo.free.fr/angegardien.htm, astuce.prizee.free.fr/angegardien.html,
studio-prizee.forum-actif.net/t11, quetedugroslot.wordpress.com (2008),
YouTube: "Prizee - Ange Gardien - Niveau 18 - AstuFlash" (oW6iPXfvy8U),
"Prizee : Anciens jeux" compilation (pv5haBeNVKE).

Assumptions from the fan sources, validated during M1 (status after research, 2026-12-14):

- A1. Toudou starts on a marked cell with an initial facing; **space** (or a button) launches him. (confirmed)
- A2. He moves one cell per step in his current direction; stepping on a player arrow turns
  him (and consumes the arrow, A14). (confirmed)
- A3. **Bush = bounce** (demi-tour, no cell entered); **wall = poof** back to start (fan
  sources said "toucher un mur provoque un échec", but owner decision 2026-12-18: wall,
  mine and off-grid are a stop-like restart, not a loss).
- A4. Revisiting the same (cell, facing) state = lost ("boucle"). Leaving the grid is
  **stop-like, not a loss**: Toudou poofs back to his start cell and the attempt continues
  (owner correction 2026-12-18 — the fan sources said "lost", but the owner remembers a
  poof/retry on going off screen).
- A5. The level is validated the moment the **last carrot** is collected (run ends immediately). (confirmed)
- A6. The **timer starts at the beginning of the attempt** (placement included; the original's base
  was one minute). Expiry does **not** lose the level — see A15. (confirmed, amended 2026-12-17)
- A7. Maps are **random per attempt** within a level; a "card replacement" rerolls the map of the
  current level. Failing a level sends you **back to level 1** (original rule, restored
  2026-12-18 after review).
- A8. Arrow stock is limited **per direction**, the count shown under each arrow in the palette. (confirmed)
- A9. Coins on the path are bonus: green / blue / red tiers of increasing value. (confirmed)
- A10. 18 levels of increasing difficulty; level 18 grants a completion bonus. (confirmed)
- A11. **All levels are the same size, 15×10**; difficulty comes from object count
  **ranges** rolled per map (owner decision 2026-12-17). Level 18: dense bushes (70–76),
  6 walls, 6 mines. (owner feedback, 2026-12-14, ranges amended 2026-12-17)
- A12. **Katana is a placed object**: the player puts it on a walkable cell (own stock,
  one per cell, like an arrow); when Toudou lands on it, the katana is consumed and cuts
  the bushes on the 3 cells in front of him — front, front-left diagonal, front-right
  diagonal relative to his facing after any arrow turn. Confirmed by fan sources
  ("Toudou marche dessus… coupe les buissons devant lui sur trois cases", "une fois
  utilisé, le katana disparaît"). The katana **first appears at level 11 with a stock of
  1**; before that the player can only get katanas from the boutique (A19). (owner
  decision 2026-12-17)
- A13. **Mine**: walking NEXT TO a mine (4-neighborhood — orthogonal vs diagonal not
  pinned down by sources, orthogonal chosen) arms it on the first pass; a second
  adjacent pass makes it explode (poof back to start, like off-grid — owner decision
  2026-12-18). Stepping on the mine cell also poofs.
  Confirmed by fan sources ("passe une première fois à côté… s'active… repasse une
  deuxième fois… elle explose").
- A14. **Arrows are consumed**: when Toudou walks on a player arrow, the arrow turns him
  AND disappears from the board (owner decision 2026-12-17; consistent with the original
  where a used arrow no longer remains).
- A15. **Time-up is not an instant loss**: when the timer reaches 0, Toudou simply starts
  running — exactly as if the player had pressed "Lancer" with the current placement —
  and the level is then lost only through a loop (A4).
  Confirmed by fan sources ("temps écoulé… Toudou se met à courir"). Owner decision
  2026-12-17: run at normal speed, no extra grace clock; time bonus is 0; the auto-launch
  happens at most once per attempt (so no repeated auto-launch at 0 s).
- A16. **Cut grass** ("herbe tondue"): a portion of the grass on which **no item can be
  placed** (arrows, katanas), but which Toudou can walk on normally. It forms **one or
  several large blocks** (not scattered cells), drawn recessed and darker than normal
  grass. 24 cells on level 3; levels 1–2 have none; exact counts for levels 4–18 to be
  determined later (owner decision 2026-12-17).
- A17. **Walls are toggleable** ("case herse" in fan sources): each level defines a number
  of **raised** walls and **lowered** walls. A lowered wall is walkable; a raised wall is
  lost on touch. If lowered = 0, no toggle is placed (walls behave as plain walls). If
  lowered > 0 then raised > 0 as well, and a **toggle cell** is placed on the map: each
  time Toudou walks on it, ALL walls flip (raised↔lowered). Walls of the same kind are
  grouped together on the map (clusters). The generated solution path must take the
  toggle into account (owner decision 2026-12-17).
- A18. **Jackpotager**: 8 vegetables — tomato, radish, leek, cauliflower, corn, yellow
  pepper, red pepper, eggplant (the 8th, tomato, from fan sources; owner confirmed
  2026-12-17). 8 of the 18 levels each carry one vegetable, chosen **randomly once per
  save** and persisted (owner decision: fixed per save, not re-rolled per map). On a
  vegetable level the vegetable must lie on a path that also collects **all carrots**
  (coins not required); since the level is won on the last carrot, the vegetable sits
  on the route **before the last carrot** in walk order. The vegetable cell takes placed
  items like a carrot cell (the original allows arrows on carrot/vegetable cells — owner
  confirmation 2026-12-18). Once a vegetable has been collected it is **no longer placed** on
  its level when replayed (owner decision 2026-12-18; the original's replay behavior is not
  pinned down by the fan sources). Collecting all 8 vegetables across the 18 levels is a
  special achievement, persisted in the save.
- A19. **Boutique options** (from astuce.prizee.free.fr/angegardien.html and
  gagnerkdo.free.fr/angegardien.htm, originally 2 Bubz each): **Flèche+** (3 levels, +1
  arrow per direction per level), **Katana** (extra katana stock), **Katana infini**,
  **Sablier** (+60 s on every level), **Aimant** (coins within 1 cell are auto-collected).
  Here they are permanent per-save unlocks bought with the **coin wallet** (§6) — the
  only shop currency, fed exclusively by coin pickups (owner decision 2026-12-17).
- A20. **Loss = level lost → back to level 1**, and only a **loop** is a loss now (owner
  decisions 2026-12-18: wall / mine / off-grid are stop-like poofs — a simple restart of
  the attempt, not game over — even though fan sources said wall = "échec, retour au
  niveau 1"): a loop ends the run in state `lost` with a `lost` event; the fail modal offers
  "Niveau 1" (restarts level 1) or the level-select screen. **Deliberate departure: level
  progression is never reset** — `unlocked_level` is kept, all unlocked levels stay
  playable. There is **no stop button**; a run plays out to `won` or `lost` (wall/mine/
  off-grid poof back to placement). "Recommencer" = fresh attempt (same map, timer reset);
  "Nouvelle carte" rerolls.

## 3. Core rules (as specced)

### 3.1 Board

- Rectangular grid, **15×10 for every level** (A11).
- Cell types: empty, **cut grass** (walkable, no item placement, A16), wall
  (**raised** or **lowered** — a map-level toggle state, A17), bush, carrot, coin
  (tier 1/2/3), mine, **vegetable** (Jackpotager, at most one per level, A18), **toggle
  cell** (present iff the level has lowered walls, A17), start cell (with facing).
  Arrows and katanas placed by the player occupy walkable cells as two separate layers
  (an arrow and a katana cannot share a cell).
- Border of the grid is implicitly "off-grid": stepping out = poof back to start, not a loss (A4).

### 3.2 Placement phase

- Palette of 4 arrows (up/down/left/right), each with its remaining count, plus a
  **katana** with its own stock: selecting it and clicking a free walkable cell places a
  katana object there; clicking a placed katana removes it (stock refunded).
- Click/tap a walkable cell → place the selected arrow. Click a placed arrow → remove it
  (stock refunded). Right-click also removes. Cannot place on walls (raised or lowered),
  bushes, mines, cut grass, toggle, vegetable, start.
- Timer runs during placement (A6). **At 0 s the run auto-launches** with the current
  placement (A15) — "time up" is never itself a loss reason.
- Boutique options owned (A19) modify the stocks/time at attempt start: Flèche+ adds
  arrows per direction, Katana/Katana infini add/∞ the katana stock, Sablier adds
  +60 s to the level's time.

### 3.3 Run phase

- Launch with Space/Enter or the "Lancer" button — or **automatically when the timer
  reaches 0** during placement (A15). Loss reasons never include "time".
- Fixed-step simulation (initial: 220 ms/cell ≈ 4.5 cells/s), deterministic, decoupled from
  rendering (see §8.3) so motion is fluid regardless of frame rate.
- Each step: target = next cell in current direction.
  - Off-grid → **poof** back to start (reason: `sortie`, not a loss; A4).
  - Bush → **bounce**: direction reverses, no cell entered (A3).
  - Raised wall → **poof** back to start (reason: `mur`, stop-like); lowered wall →
    **walkable**, enter normally (A17); mine cell → **poof** (reason: `mine`, explosion).
  - Otherwise enter the cell:
    - arrow present → direction changes to the arrow's and **the arrow is consumed**
      (removed from the board) (A14);
    - katana present → the katana is consumed and cuts the bushes on the 3 cells in
      front of Toudou's post-arrow facing (front + both front diagonals) (A12);
    - toggle cell → **all walls flip** raised↔lowered (A17); the flip applies from the
      next step on;
    - carrot → collected; if it was the last one → **won** immediately (A5);
    - vegetable → collected (recorded in the save, A18); not a win condition;
    - coin → collected, score added; on a **won** attempt the collected coin values also
      feed the coin wallet (§6) — a lost attempt yields nothing;
      with the Aimant option, coins within 1 cell (8-neighborhood) of the entered cell
      are auto-collected too;
    - each mine in the 4-neighborhood of the entered cell arms on first adjacency and
      **explodes** (lost, reason `mine`) on the second (A13); mines adjacent to the
      start arm at launch;
    - if (cell, direction) was already visited → **lost** (reason: `boucle`).
- Off-grid / wall / mine → **poof** back to start (reasons `sortie` / `mur` / `mine`,
  stop-like, not a loss — owner decision 2026-12-18); the attempt continues in placement
  on the same map (placed items restored, timer unaffected).
- A **loop** ends the run in state **`lost`** (A20): the run emits a `lost` event with
  reason `boucle`; there is no way back to placement mid-run.
- Run ends in `won` or `lost` (both terminal). "Recommencer" resets the
  attempt (same map, timer reset), "Nouvelle carte" rerolls the map of the current level (A7).

### 3.4 Progression

- On `won`: next level unlocks. Completing level 18 = game completed (completion bonus).
- On `lost`: the fail modal announces the reason and offers "Niveau 1" (restarts level 1)
  or the level-select screen — the original "fail → back to level 1" rule (A20), except
  that level progression is never reset (deliberate departure: `unlocked_level` is kept,
  all unlocked levels remain playable).

## 4. Levels and procedural generation

The original dealt a **fresh random map per attempt** within each of its 18 levels
(that is why cheat "solvers" existed). Faithfulness = reproducing the **18-tier procedural
structure** (owner decision):

- Each of the 18 levels is a **difficulty tier**: grid size, item count **ranges**
  (carrots, bushes, raised/lowered walls, mines, katanas, cut grass — rolled per map),
  arrow budget, time limit (values below — tuned during playtests).
- `generate_map(tier, seed)` uses a seeded RNG (mulberry32) so every map is reproducible
  and testable. "Nouvelle carte" = new seed, same tier. Separately,
  `roll_vegetable_levels(saveSeed)` picks the 8 levels carrying a Jackpotager vegetable,
  once per save (A18).
- **Solvable by construction**: the generator first walks a valid route from an interior
  start (a few bushes/walls are pre-placed so the route runs alongside them). The walk
  scores fresh cells and unvisited neighbors (spread) with a
  mild straight bonus and a turn bonus — the route **zigzags across the 15×10 map** and
  the **carrots (evenly spaced along the route in walk order) scatter over both axes**
  instead of aligning on a line. Checklists reject candidates whose carrots are collinear
  or whose solution has too few turns (≥ max(3, min(carrots, 5)) arrows). Then: a
  **katana is placed on a route cell**
  with bushes in front of it to cut; **mines** go on off-route cells adjacent to at most
  one route entry (at least one mine sits next to the route so the path arms it exactly
  once — a second adjacency would explode); **walls are placed as two clusters** — one
  cluster of raised walls, one of lowered walls (A17) — on off-route cells, plus a
  **toggle cell on a route cell** when the tier has lowered walls, so the recorded
  solution steps on it and the replay accounts for the wall flips (a lowered-wall cell
  may be entered; a raised one would lose); **cut grass** is placed as **one or several
  large rectangular blocks** (largest-first search) on cells that never require a placed
  item (off-route, or route cells the path crosses straight through) (A16);
  **the vegetable**, when this level carries one, is placed on a route cell **before the
  last carrot** in walk order (A18); remaining bushes are placed as **line segments**
  (length 1–4) on off-route cells — they form corridors around the path — with leftover
  budget filled as single cells so the rolled counts are exact. Item budgets are **not more
  than necessary** (owner decision 2026-12-17): arrow budget = exactly the required arrows per
  direction **+ one single spare arrow** in one random direction; katana stock = solution
  need + at most 1 (capped by the rolled tier count).
- **Feature checklist**: when a tier has bushes/walls/mines/katanas/toggle/vegetable, the
  recorded solution must cut a bush or run alongside one, run alongside a wall, arm a mine, step
  on a katana, flip the toggle, and (on vegetable levels) collect the vegetable before the
  last carrot — at least one of each object type is taken into account in the expected
  path — and the path must be complex (turn count + non-collinear carrots, see above).
- Every accepted candidate is verified by simulating it (including mines, katana cuts and
  toggle flips) with the shared `advance_core`; the test suite proves solvability for all
  18 tiers × 25 seeds by playing each map's recorded solution to a win, plus scatter and
  feature tests, and that vegetable levels have the vegetable on the solution path.

All 18 levels are **15×10** (A11); only the counts change. **Every item count is a
[min, max] range rolled randomly per map** with the map's seeded RNG (owner decision
2026-12-17) — the design is intentionally **non-linear**: level 4 has few bushes to
highlight the new cut grass, mines first appear at **level 7**, are absent on levels 9–11
and come back at 12, the katana appears at **level 11 (stock 1)**, nothing before (A12).
Time is a step value, not a range: **60 s up to level 11**, then 75 / 90 / 105, **120 s on
level 18**. Walls are split into **raised / lowered** (lowered = 0 ⇒ no toggle cell;
lowered > 0 ⇒ raised > 0 and a toggle is placed). Cut grass: 0 on levels 1–2, **24 on
level 3**, 30–40 on level 4, … (as one or several large blocks). The rolled counts are
stored on the map (`map.counts`) so tests can check them exactly.

| Level | Carrots | Bushes | Walls raised/lowered | Mines | Katanas | Cut grass | Time (s) |
|------:|--------:|-------:|---------------------:|------:|--------:|----------:|---------:|
| 1     | 2–2     | 30–32  | 0/0                  | 0     | 0       | 0         | 60       |
| 2     | 2–3     | 34–39  | 0/0                  | 0     | 0       | 0         | 60       |
| 3     | 3–3     | 29–33  | 1/0                  | 0     | 0       | 24        | 60       |
| 4     | 3–3     | 2–4    | 0/0                  | 0     | 0       | 30–40     | 60       |
| 5     | 3–4     | 8–12   | 1–2/0                | 0     | 0       | 20–30     | 60       |
| 6     | 4–4     | 16–22  | 2/1                  | 0     | 0       | 10–20     | 60       |
| 7     | 4–4     | 24–30  | 2–3/1                | 1–2   | 0       | 0–10      | 60       |
| 8     | 4–5     | 30–36  | 3/1                  | 1–2   | 0       | 0         | 60       |
| 9     | 5–5     | 34–40  | 3/2                  | 0     | 0       | 0         | 60       |
| 10    | 5–5     | 38–44  | 3/2                  | 0     | 0       | 0         | 60       |
| 11    | 5–6     | 42–48  | 4/2                  | 0     | 1       | 0         | 60       |
| 12    | 6–6     | 46–52  | 4/2                  | 2–3   | 1–2     | 0         | 75       |
| 13    | 6–6     | 50–56  | 4/2                  | 3–4   | 2       | 0         | 75       |
| 14    | 6–7     | 54–60  | 4/2                  | 4     | 2       | 0         | 90       |
| 15    | 7–7     | 58–64  | 4/2                  | 5     | 3       | 0         | 90       |
| 16    | 7–8     | 62–68  | 4/2                  | 5     | 3       | 0         | 105      |
| 17    | 8–8     | 66–72  | 4/2                  | 6     | 3       | 0         | 105      |
| 18    | 8–8     | 70–76  | 4/2                  | 6     | 3       | 0         | 120      |

Bushes are dense on the first levels (30–39), dip on level 4 to highlight the cut grass, then
grow back to 70–76 on level 18, which matches the original (~73 bushes, 6 walls, 6 mines
there). Jackpotager vegetable levels are not in the table: they are rolled once per save
(A18).

## 5. Controls

- Pointer: palette click selects arrow type; click/tap a cell to place; click a placed arrow
  (or right-click) to remove. Coordinates mapped from client space to grid cells.
- Keyboard: `1–4` select arrow, arrow keys move a **grid cursor** (drawn as a pulsing ring on
  the canvas), `Enter` place/remove, `Space` launch, `R` restart attempt (same map, timer
  reset), `N` new map, `Esc` back/close modal, `M` mute. (No stop key: a run plays out to
  won or lost — A20.)
- All shortcuts documented in an sr-only `#kbd-help` block (mastermind pattern).

## 6. Scoring, stars, boutique wallet, persistence

- Coin values: green 10, blue 25, red 50 (A9; money values dropped). Coin values feed
  **two** counters: the score (below) and the **coin wallet** (`coin_wallet`), the only
  boutique currency (A19). The wallet is credited **only when the attempt is won**
  (a loss yields nothing — original rule: a failed attempt gains nothing).
- Win score = coins collected + time bonus (remaining seconds × 5; 0 if the timer hit 0
  before the win, A15) + completion bonus (100 × level); level 18 adds a flat
  game-completion bonus.
- Stars per level (best kept): 1 star for completing; +1 if all coins collected; +1 if ≥ 30 %
  of the time was left. Max 3.
- **Jackpotager (A18)**: the save records which vegetable each of the 8 vegetable levels
  carries (`vegetable_levels`: level → vegetable id, rolled once per save) and which
  vegetables have been collected (`vegetables`: list of ids). Collecting all 8 sets the
  `jackpotager` achievement flag, shown on the level-select screen.
- **Boutique (A19)**: `options` in the save records owned upgrades —
  `fleche_plus` (0–3), `katana_plus` (0–3), `katana_infini` (bool), `sablier` (bool),
  `aimant` (bool). Buying spends from `coin_wallet`; effects apply at attempt start
  (§3.2). Prices in coin points are defined in `BUYABLES` in the engine (starting point:
  flèche+ level 50/100/200, katana+ 50/100/200, katana infini 500, sablier 150,
  aimant 150 — tuned in playtests).
- Persistence via shared `../storage.js` under key `ange-gardien-save-v1`:

```json
{
  "version": 2,
  "unlocked_level": 3,
  "stars": { "1": 3, "2": 2 },
  "best": { "1": 1520 },
  "total_score": 4000,
  "coin_wallet": 120,
  "vegetable_levels": { "5": "radis", "9": "mais", "...": "..." },
  "vegetables": ["radis"],
  "jackpotager": false,
  "options": { "fleche_plus": 1, "katana_plus": 0, "katana_infini": false, "sablier": false, "aimant": false },
  "settings": { "sound": true }
}
```

- `validate_save()` in ange-gardien-save.js checks version/types/ranges. Current schema
  is **version 2** (above, all fields). The M5 Jackpotager fields (`vegetable_levels` /
  `vegetables` / `jackpotager`) were optional within v1: pre-M5 saves validate with
  defaults and the UI rolls the 8 vegetable levels once at load. M6 bumped to v2
  (`coin_wallet` / `options`) together with the `migrate_save_v1` branch, which keeps
  every v1 field and defaults the new ones. Anything corrupt or missing → fresh game,
  never throws (storage.js already guards unavailable storage). Bump `SAVE_VERSION`
  only together with a migration branch in `validate_save`; a foreign version resets
  to a fresh save. The storage key stays `ange-gardien-save-v1` so old saves are found.

## 7. Screens and UI flow

Single `index.html`; site chrome stays shared (`../index.css`, `../components.css`, header
with back link + SVG logo + h1 "Ange gardien"). The game itself is a **hybrid**: a `<canvas>`
playfield plus DOM HUD/controls around it (keeps buttons accessible and styleable).

1. **Level select** — DOM screen: 18 buttons with stars and best score, total score,
   coin wallet, Jackpotager progress (vegetables collected, e.g. "3/8 légumes"), buttons:
   Règles, Réglages, **Boutique**, Réinitialiser la sauvegarde.
2. **Game** — canvas playfield + DOM HUD: aria-live status line ("Niveau 3 — placez vos
   flèches puis lancez Toudou"), arrow palette (4 buttons with SVG arrow icons + count
   badges, counts include owned Flèche+ bonus), timer bar (auto-launch announced at 0, A15),
   score, level label, vegetable indicator when the level carries one; buttons:
   **Lancer** (primary), Nouvelle carte, Recommencer.
3. **Modals** (rummikub-modal focus pattern, DOM): win (score breakdown, stars, "Niveau
   suivant"), **fail** (reason + "back to level 1", A20 original rule), help/rules,
   settings (sound + music on/off, plus a link to the dev
   sprite/sound gallery `test-sprites.html`). "temps écoulé" never loses either (A15).
4. **Boutique** — DOM screen listing the `BUYABLES` (A19) with icon, level pips, price in
   coin points, buy/owned state; wallet balance shown; purchases persist immediately (§6).
5. Footer disclaimer: unofficial homage to the Prizee game.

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
  tween on direction changes, eat animation on carrot, spin/dizzy on loop, poof on wall/mine/off-grid, celebrate
  (jump + halo shine) on win.
- Juice elsewhere: arrows pop in with a jelly scale on placement and shrink out on removal
  **or when consumed by Toudou mid-run** (A14); carrot pickup = scale-up + sparkle burst +
  floating "+10"; coin pickup = spin + chime + sparkle; vegetable pickup = bigger sparkle
  burst + jingle (A18); toggle = walls animate raising/lowering with a clunk (A17);
  bounce = squash + dust puff + "boing"; auto-launch at time-up = launch whoosh + "Toudou
  court !" status; win = confetti burst; loss = descending slide jingle (the run ends `lost`,
  A20 — there is no poof/slide-off anymore).
- `prefers-reduced-motion`: hops become instant moves, no particles/screen shake/squash;
  the game remains fully playable.

### 8.5 Accessibility with a canvas playfield

- The canvas has `role="img"` plus a DOM **text mirror** of the board (sr-only list, updated on
  every state change: grid contents incl. wall raised/lowered state and toggle, vegetable,
  Toudou position/facing, arrows left) so screen readers
  get the full state; the DOM status line is `aria-live="polite"` and announces events
  ("Flèche posée en C3", "Carotte récoltée, 2/5", "Murs basculés", "Légume récolté",
  "Temps écoulé, Toudou court !", "Niveau réussi !").
- Keyboard grid cursor is rendered on the canvas (§5); focus stays on real DOM controls.
- Contrast and 44 px touch targets for all DOM controls.

## 9. Art direction and sprite list (all original)

Cute pastel meadow, chibi style, soft outlines, big shiny eyes. Sprite inventory (frame
counts finalized in M2):

- `toudou-*.svg` — idle ×2, blink, hop ×3, turn, eat ×2, dizzy, celebrate ×2 (white rabbit,
  big ears, tiny halo).
- `carrot.svg`, `coin-1/2/3.svg` (spin via scaleX), `arrow.svg` (rotated per direction),
  `bush.svg`, `wall-up.svg` / `wall-down.svg` (raised wall / wall buried beneath the grass in
  a darker green pattern — lowered, toggleable, A17),
  `toggle.svg` (the case-herse toggle cell), `grass-cut.svg` (cut-grass block tile —
  recessed, darker than normal grass, A16),
  `mine.svg`, `katana.svg`, `start.svg`, `tile-a/b.svg`,
  `tuft.svg`, `flower-1/2.svg`, `cloud-1/2.svg`, `sun.svg`, `star.svg` (particle),
  `halo.svg` (logo/header motif).
- Jackpotager vegetables (A18): `veg-tomate.svg`, `veg-radis.svg`, `veg-poireau.svg`,
  `veg-chou-fleur.svg`, `veg-mais.svg`, `veg-poivron-jaune.svg`, `veg-poivron-rouge.svg`,
  `veg-aubergine.svg`.
- Boutique icons (A19): `shop-fleche.svg`, `shop-katana.svg`, `shop-katana-infini.svg`,
  `shop-sablier.svg`, `shop-aimant.svg` (reuse `coin-1.svg` for the wallet).
- Home-page icon `../images/ange-gardien.svg` (Toudou face with halo).

## 10. Audio

- WebAudio synth only, no audio files. SFX: place (soft pop), remove (blip), launch (whoosh;
  also when the timer auto-launches the run, A15), hop tick, bounce (boing), collect carrot
  (crunch + sparkle chime), collect coin (coin chime, pitch by tier), collect vegetable
  (brighter chime + jingle, A18), wall toggle (mechanical clunk, A17), turn (tick), win
  (little arpeggio), fail (descending slide), button click, boutique buy (cha-ching).
- Optional **music box**, two generative pieces (both loop seamlessly — all position
  counters wrap together):
  - **menu piece** (level-select screen): a through-composed ~3-minute piece (~620 notes,
    ~687 beats at ~0.26 s/beat ≈ 180 s) built from five hand-written motifs (A main, B high,
    C minor, D rhythmic, E bridge) played as 24 sections with transpositions (A A B A′ C D
    B′ E E′ … then a return to A so the loop point is natural), plus a bass note on every
    bar, a soft harmony voice a major third below the lead, and a faint tick on each beat.
  - **game piece** (during a level): a soothing, calm piece (~160 s, slow ~0.83 s/beat ≈
    72 bpm) — three 8-bar motifs in C major / A minor with long legato notes (≥ 1 beat,
    no short notes), bass every two bars, soft harmony a fifth below, no tick, lower
    volume than the menu piece.
  WebAudio triangle lead + sine harmony/bass on a lookahead scheduler, toggleable in
  settings. The piece follows the screen: `AGAudio.set_level(true/false)` switches
  game/menu (music keeps playing across the switch); music starts on the first user
  gesture when enabled (`AGAudio.unlock()` — autoplay policy allows nothing earlier).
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
├── ange-gardien-engine.js        pure logic, no DOM, no canvas (loaded first): constants, mulberry32
│                                 RNG, step simulation, run state machine, place/remove arrow+katana
│                                 with stock, timer, scoring
├── ange-gardien-gen.js           map generation, solvable by construction: LEVELS tiers,
│                                 roll_counts, build_candidate, verify_map, generate_map
├── ange-gardien-save.js          save schema + validate_save (SAVE_VERSION, SAVE_KEY)
├── sprites-data.js               GENERATED by tools/pack_sprites.js from sprites/*.svg (committed)
├── ange-gardien-render.js        canvas renderer: atlas loader, layers, rAF loop, fixed-timestep
│                                 interpolation, tweens, particles, floating texts, Toudou animator
├── ange-gardien-audio.js         WebAudio SFX + music box
├── ange-gardien-ui.js            DOM screens/HUD/modals, pointer+keyboard input, aria mirror,
│                                 wiring engine ↔ render ↔ audio, persistence via ../storage.js
├── ange-gardien.test.js          gjs test runner: loads the 3 sources above, runs the case files
├── ange-gardien.test-gen.js      test cases: tiers + map generation + A16/A17
├── ange-gardien.test-run.js      test cases: movement, placement, timer, scoring
├── ange-gardien.test-save.js     test cases: validate_save
├── sprites/                      source SVG art (edited here, packed into sprites-data.js)
├── tools/pack_sprites.js         gjs packer: sprites/*.svg → sprites-data.js
├── manifest.webmanifest          French name/description, icons 192/512/maskable
├── sw.js                         versioned CACHE, network-first, APP_SHELL incl. ../ shared files
│                                 and sprites-data.js
└── icons/                        icon-180/192/512 + maskable-512 PNG
ange-gardien/sprites/toudou-idle.svg   home-page link-button icon
index.html (root)                 new link-button in the "Jeux" section
```

Engine API sketch: `make_rng(seed)`, `LEVELS[18]`, `generate_map(tierIndex, seed)`,
`roll_vegetable_levels(saveSeed)` → `{ levelIndex: vegetableId }` (8 entries, A18),
`VEGETABLES[8]`, `BUYABLES` (A19), `new_run(map, options?)`, `place_arrow(run,x,y,dir)` /
`remove_arrow(run,x,y)`, `place_katana` / `remove_katana`, `step_run(run)` → events
(incl. `arrow_consumed`, `toggle`, `vegetable`, `coin`…), `tick_timer(run, dt)` →
auto-launch event at 0 (A15), `run.state` / `run.lost_reason`, `score_run(map, run,
secondsLeft)`, `apply_options(options)` (arrow/katana/time bonuses),
`buy_option(save, id)` (spends `coin_wallet`), `validate_save(obj)`.
Note: `../fx.js` is **not** used — its CSS hover/jelly effects are replaced by the canvas
tween system; `../storage.js` is still used.

## 12. Testing and verification

- `gjs ange-gardien/ange-gardien.test.js` from the repo root (sibling-suite pattern:
  `test`/`assert` shimmed, render stubbed). Coverage: movement, turn on arrow, **arrow
  consumed after use (A14)**, bounce on bush, wall/mine/off-grid poof (stop-like, not a loss), loop lost, carrot/coin
  collection, last-carrot instant win, arrow stock + refund, **timer expiry auto-launches
  instead of losing; loss only via usual causes (A15)**, **cut grass: walkable, placement
  forbidden (A16)**, **wall toggle: flip on step, lowered wall walkable, raised wall lost;
  generator solutions respect toggle state (A17)**, **Jackpotager: vegetable on the solution
  path before the last carrot on all vegetable levels × seeds (A18)**, vegetable/coin
  wallet accounting, `buy_option` (funds check, level pips, effects via `apply_options`),
  **loss = level lost → back to level 1 (A20, original rule), once-per-attempt
  auto-launch, no re-collect of carrots/coins on cell re-entry, tight budgets (required + ≤1)**,,
  state transitions, scoring/stars, seed determinism,
  **simulate the constructed solution of generated maps → every map solvable**, validate_save
  (valid / corrupt / missing / v1 migration).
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
- Sprite/sound gallery: `test-sprites.html` (dev-only, linked from the settings modal) lists every sprite in
  `sprites-data.js` with its name, plays the Toudou frame strip, and offers one button per
  game sound (each SFX + the music box); verified headless via its `RESULT sprites=…
  imgs_ok=… sounds=…` line.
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
  stars/best/total; win/fail/help/settings modals; (the level-1 fail rule and the fail modal
  were dropped by the A20 amendment in M4, then restored 2026-12-18 to stay faithful)
  two-step save reset; `ange-gardien-audio.js` synthesizes all SFX (WebAudio oscillators, wired via
  `renderer.on_event`) plus a music-box loop, with sound/music toggles persisted in settings.
  Verified: test-ui.html#debug plays a full win through the real input path, clicks "Niveau
  suivant" into level 2, checks the persisted save (unlocked=2, stars, total), then drives the
  fail path to the "sortie" modal (fail modal replaced by the poof announce in M4, restored 2026-12-18);
  index.html smoke shows 18 level buttons; gjs suite 21/21.
- **M4 — done 2026-12-17**: new mechanics + rule fixes (engine, generator, render, audio, UI,
  tests)**. Consumed arrows (A14: `advance_core` removes the arrow, emits `arrow_consumed`;
  the generator replays its route on a copy of the working arrow layer), time-up auto-launch
  at most once per attempt (A15: `tick` at 0 launches instead of losing; `temps` is no longer a
  loss reason), cut grass as one or several large recessed darker blocks (A16: `CELL_CUT_GRASS`,
  walkable, placement allowed like carrots, placed only on cells that never need an item), wall toggle
  (A17: `CELL_WALL_DOWN` + `CELL_TOGGLE`, flip on step; the generator puts the toggle on a
  straight-through route cell before the last carrot with a lowered wall before and a raised
  wall after, so the win provably requires the flip; remaining walls in same-kind clusters),
  stoppable run with poof-back-to-start (A20: Stop button / `S`; a loss is never game over —
  fog poof, back to `placing` on the same map, timer unaffected, player-placed arrows/katanas
  restored from the launch snapshot, collected carrots/coins and cut bushes / flipped walls
  persist, no fail modal, "fail → level 1" dropped; **reverted 2026-12-18** — loss is `lost`
  again with the fail modal back, stop button/poof removed, original rule restored).
  Per-level [min,max] item **ranges** rolled
  per map, non-linear design (A11: level 4 dips bushes to 2–4 to highlight 30–40 cut grass,
  mines from level 7 but absent on 9–11 and back at 12, katana from level 11 stock 1);
  tight budgets (arrows = required + exactly one spare; katana = need + ≤ 1); time 60 s up to
  level 11 then 75/90/105, 120 s at 18. Also fixed: carrot/coin re-entry double-count early-win
  bug (`carrot_taken`/`coins_taken`), and music no longer starts on mere SFX play (it starts
  on level entry when enabled). New sprites (`grass-cut`, `wall-down` buried-in-grass look,
  `toggle` — 29 packed); renderer redraws on toggle/arrow-consumed/poof + fog poof animation;
  new SFX (toggle clunk, auto-launch whoosh, poof); aria mirror reports wall states + toggle;
  settings modal links the dev gallery `test-sprites.html`. Verified: gjs suite **43/43**
  (18 tiers × 25 seeds solvable, toggle-required wins, cut-grass blocks + rolled counts, poof/
  stop/restore, ranges, budgets, auto-launch), 18 × 100-seed sweep 1800/1800 solvable,
  chromium smokes green (index, test-render on several tiers incl. toggle/cut-grass/mines,
  test-ui#debug win + poof + stop paths, test-sprites `RESULT sprites=29 imgs_ok=29/29
  toudou_frames=6 sounds=23`).
- **M5 — done 2026-12-18: Jackpotager (A18)**. `VEGETABLES` (8 ids + French labels) and
  `roll_vegetable_levels(saveSeed)` in ange-gardien-gen.js — 8 of the 18 levels, all 8
  vegetables used exactly once, deterministic in the save seed, persisted as
  `save.vegetable_levels` (`{ "level": vegId }`, rolled once per save; legacy v1 saves get
  a fresh roll at load). `generate_map(tier, seed, vegetableId)` places `CELL_VEGETABLE`
  on a route cell **before the last carrot** in walk order, on a cell that needs no
  placed item; `verify_map` only accepts a vegetable map whose recorded solution
  collects the vegetable before the win. Engine: `ev.vegetable` (with the id) on entry,
  collected once per run (`run.vegetable_taken`), walkable, item placement allowed (like
  carrots), not a win condition. Save: `vegetable_levels` / `vegetables` /
  `jackpotager` normalized in `validate_save` (optional within v1; the v1→v2 bump stays
  with M6). UI: Jackpotager progress line + 8 collected/missing icons on the level
  select, vegetable indicator in the game HUD, pickup announced + persisted (8/8 sets
  `jackpotager`), aria mirror reports the vegetable. 8 original `veg-*.svg` sprites
  (37 packed), bigger sparkle burst + eat animation on pickup, brighter jingle SFX
  (`AGAudio.vegetable`). Tests: 60/60 — vegetable on the solution path before the last
  carrot on every rolled vegetable level × 20 seeds × 3 save seeds, all 18 tiers accept
  a vegetable and stay solvable, pickup once per run, placement allowed on the
  vegetable cell, save-field normalization; chromium smokes green (test-render
  `#t=17&veg=aubergine` → won + `veg_taken`, test-ui#debug → won with `map_veg=radis`,
  `saved_veg=["radis"]`, `saved_veg_levels=8`, test-sprites 37/37 sprites, 24 sounds).
- **M6 — done 2026-12-18: boutique (A19)**. `BUYABLES` (5 options, shop icon, max pips,
  escalating prices 50/100/200, 50/100/200, 500, 150, 150) + `OPTION_DEFAULTS` in the
  engine; `buy_option(save, id)` checks funds and pips, spends `coin_wallet`, stores
  leveled options as ints and one-shots as booleans, never mutates on failure.
  `apply_options(options)` → per-attempt bonuses; `new_run(map, options)`
  applies them (Flèche+ = +n arrows per direction, Katana+ / Katana infini = ∞ stock,
  Sablier = `time_total`/`time_left` +60 s, Aimant flag). Aimant auto-collects the
  8-neighborhood coins of each entered cell (`ev.aimant_coins`, once per attempt,
  counted in `coins_collected`). The collected coins of a **won** attempt feed
  `save.coin_wallet` via `credit_coin_wallet` at win time (the only boutique currency; a
  lost attempt yields nothing — A20); `stars_for`'s 30% star uses
  `run.time_total`. Save: `SAVE_VERSION` 2 + `migrate_save_v1` (v1 kept entirely,
  wallet/options defaulted; key unchanged), `coin_wallet`/`options` normalized in
  `validate_save` (options validated against `BUYABLES`, the single schema source, via
  `BUYABLE_BY_ID` / `option_level` / `default_options`). UI: boutique screen (§7.4) with
  icon/pips/price/owned + buy buttons (persist immediately, cha-ching `AGAudio.buy`),
  wallet line on the level select, katana count shows ∞. 5 `shop-*.svg` icons (42 packed),
  magnet coin FX in the renderer, aimant chime. Tests: 69/69 — buy_option funds/
  pips/prices/max/unknown/no-mutation-on-failure, apply_options effects, new_run
  integration (incl. ∞ katana), aimant pickup + once-per-attempt, wallet accounting,
  sablier star threshold, v1→v2 migration + v2 normalization; chromium smokes green
  (test-ui#debug: v1 save with wallet migrates to `saved_version=2`, win credits
  `saved_wallet`, shop buy → `shop_buy_fleche_plus=1 wallet_delta=-50`,
  test-sprites 42/42 sprites, 26 sounds).
- **Post-M6 review fixes (2026-12-18)**: thermos review + faithfulness pass — boutique schema
  unified (`BUYABLE_BY_ID` / `option_level` / `default_options`; `validate_save` driven by
  `BUYABLES`); `buy_option` never mutates on failure and can't NaN the wallet; A20 reverted
  to the original rule (loss → back to level 1, `unlocked_level` reset, stop button/poof
  removed, fail modal restored, descending-slide jingle, coin wallet credited only on a won
  attempt); aimant coins no longer burned on a discarded mine-explosion step; coin/aimant
  chimes respect the sound mute; SPEC §6 example version corrected. Two further owner
  decisions (2026-12-18): off-grid is stop-like (poof back to start, not a loss — A4
  amended), wall/mine behave like off-grid (stop-like poof, only a loop is a loss — A3/A13
  amended), and level progression is never reset on a loss (A20 departure: `unlocked_level`
  kept). Also: an already-collected Jackpotager vegetable is not placed again on replay, and
  the vegetable cell accepts placed items like a carrot cell (A18); help modal scrolls inside
  its card on short screens (close button stays visible). gjs suite 70/70, chromium smokes
  green (test-ui#debug: win + poof/lost paths + shop buy + replay without vegetable).
- **M7 — polish + PWA + accessibility**: manifest/sw/icons, home-page entry + SVG icon,
  accessibility pass (aria mirror incl. toggle state + vegetable, keyboard cursor, reduced
  motion, contrast), mobile touch, help/rules content, remaining juice polish (particles,
  confetti, floating texts are mostly in from M2/M3; vegetable/shop visuals land with M5/M6).
- **M8 — verification**: gjs suite green, chromium smokes (page + test-render + test-ui
  extended to a toggle level and a vegetable level), manual checklist, spec updated to
  final.

## 14. Out of scope for v1

Hint/auto-solve ("Toudousolver"-style) — owner decision: excluded from v1; the constructed
solution can power a hint later. Also excluded: WebGL/3D, frameworks/CDN assets, accounts/
leaderboards, any real-money economy (the boutique uses coin points only, A19), the original
cross-run "quête de la soupe" mechanic (replaced by the all-8-vegetables Jackpotager
achievement, A18), original Prizee art/assets, non-French locales.

## 15. Open items

- A1–A20 validated against fan archives during M1/v1.2 research (see §2); the YouTube
  playthroughs remain the fallback reference if a rule ever looks wrong in play.
- Difficulty table in §4 is a starting point; tune with playtests — in particular the
  per-level ranges (only level 3 cut grass = 24, level 4 = 2–4 bushes / 30–40 cut grass and
  the level-2 example are fixed by the owner), and the `BUYABLES` prices (§6).
- The step time ramp (60 s up to level 11, then 75/90/105, 120 s at level 18) is an owner
  decision (2026-12-17); level 18 = 120 s is confirmed against the original. The katana
  appears at level 11 (stock 1); before that only via the boutique (A12/A19).
- Sprite frame counts and the exact palette landed in M2; further sprites land with M5
  (vegetables) and M6 (shop icons).
