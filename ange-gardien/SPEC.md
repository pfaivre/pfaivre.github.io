# Ange gardien — project specification

Status: v1.21 (2026-12-22) — implemented: M1–M10 + M11 + M11b pickups/FX + M12 slice 1
ambient frames & wall dust + slice 2 calm pond water + slice 3 bush hit + slice 4
plunge into the water + slice 5 procedural grass field (§9.3) + slice 6 map cast
shadows (§9.4) + slice 7 Toudou ground shadow (§9.5) + slice 7b static lift
(§9.5) + slice 8 deeper landing squash (§9.3) + slice 7c–7e lift 3→7 px (§9.5) + slice 7f coins lift 3→7 px (§9.1) + slice 9 lighter grass darks (§9.3) + slice 10 interpolated poof shrink + reduced runtime smoke (§9.3) + slice 11 PWA (manifest, sw.js, icons, iOS metas, mobile full-screen §13) + slice 12 title meadow + Toudou stroll (§7.6, §9.1) + slice 12 rev 2–5 perspective blade meadow, denser, no horizon line, black blurred title shadow (§7.6, §9.1) + slice 12 rev 6 thermos review fixes (map-independent title clouds, frame-clock stroll with carried overshoot, render-grass.js extraction, sw cache v2) (§7.6, §9.1, §13) + slice 13 roaming butterfly (§9.3, sw cache v3) + slice 13 rev 2 slower flight (60 px/s), slower rest flap (1 fps), tile-only landings (§9.3) + slice 13 rev 3 resting time x4, 3.6–10.8 s (§9.3) + katana rule amended to the single front cell (A12) + bushes on cut grass (CELL_BUSH_CUT) (§2, §3.3, §4) + slice 13 rev 4 thermos review fixes (recorded solution katana anchored as a route katana+bush pair with a verify cut assertion, singular katana_front_cell, rules/help text, empty-cut FX gating, test-ui frame clock, butterfly 1 fps metadata) (§4, §9.3, §13);
planned: M13 (§13).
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
  is original, authored by us as `.px` pixel maps (§9). The name is used as an explicit
  homage with a footer disclaimer: "hommage non officiel au jeu Ange gardien de Prizee".
- **No real money, Bubz, or prize economy.** Score is local only. The single exception is a
  **local boutique** paid exclusively with coin points (§6, §7) — no real-money anything.

## 2. Reference material and assumptions

prizee.com is gone; the rules below come from fan archives and playthrough videos:

gagnerkdo.free.fr/angegardien.htm, astuce.prizee.free.fr/angegardien.html,
studio-prizee.forum-actif.net/t11, quetedugroslot.wordpress.com (2008),
YouTube: "Prizee - Ange Gardien - Niveau 18 - AstuFlash" (oW6iPXfvy8U),
"Prizee : Anciens jeux" compilation (pv5haBeNVKE).

Assumptions from the fan sources, validated against the archives:

- A1. Toudou starts on a marked cell with an initial facing; **space** (or a button) launches him. (confirmed)
- A2. He moves one cell per step in his current direction; stepping on a player arrow turns
  him (and consumes the arrow, A14). (confirmed)
- A3. **Bush = bounce** (demi-tour, no cell entered); **wall = poof** back to start (fan
  sources said "toucher un mur provoque un échec", but owner decision 2026-12-18: wall,
  mine and off-grid are a stop-like restart, not a loss).
- A4. Revisiting the same (cell, facing) state ("boucle" — "Toudou tourne en rond !") and
  leaving the grid are both **stop-like, not a loss**: Toudou poofs back to his start cell
  and the attempt continues (owner decisions 2026-12-18 — the fan sources said "lost", but
  the owner remembers a poof/retry on going off screen, and wants the loop treated like
  any other failure: back to the base).
- A5. The level is validated the moment the **last carrot** is collected (run ends immediately). (confirmed)
- A6. The **timer starts at the beginning of the attempt** (placement included; the original's base
  was one minute). Expiry does **not** lose the level instantly — see A15 (amended
  2026-12-18: the auto-launched run at 0 s is final; if it fails, the level is lost).
- A7. Maps are **random per attempt** within a level; a "card replacement" rerolls the map of the
  current level. Failing a level sends you **back to level 1** (original rule — owner
  decision 2026-12-18).
- A8. Arrow stock is limited **per direction**, the count shown under each arrow in the palette. (confirmed)
- A9. Coins on the path are bonus: green / blue / red tiers of increasing value. (confirmed)
- A10. 18 levels of increasing difficulty; level 18 grants a completion bonus. (confirmed)
- A11. **All levels are the same size, 15×10**; difficulty comes from object count
  **ranges** rolled per map (owner decision 2026-12-17). Level 18: dense bushes (70–76),
  6 walls, 6 mines. (owner feedback, 2026-12-14, ranges amended 2026-12-17)
- A12. **Katana is a placed object**: the player puts it on a walkable cell (own stock,
  one per cell, like an arrow); when Toudou lands on it, the katana is consumed and cuts
  the bush on the cell directly in front of him, relative to his facing after any arrow
  turn. Confirmed by fan sources ("Toudou marche dessus… coupe les buissons devant lui",
  "une fois utilisé, le katana disparaît"). The katana **first appears at level 11 with
  a stock of 1**; before that the player can only get katanas from the boutique (A19).
  (owner decision 2026-12-17; amended 2026-12-21: single front cell, not 3)
- A13. **Mine**: walking NEXT TO a mine (4-neighborhood — orthogonal vs diagonal not
  pinned down by sources, orthogonal chosen) arms it on the first pass; a second
  adjacent pass makes it explode (poof back to start, like off-grid — owner decision
  2026-12-18). Stepping on the mine cell also poofs.
  Confirmed by fan sources ("passe une première fois à côté… s'active… repasse une
  deuxième fois… elle explose").
- A14. **Arrows are consumed**: when Toudou walks on a player arrow, the arrow turns him
  AND disappears from the board (owner decision 2026-12-17; consistent with the original
  where a used arrow no longer remains).
- A15. **Time-up is not an instant loss, but once the clock is out the run in progress is
  final**: when the timer reaches 0 while placing, Toudou simply starts running — exactly
  as if the player had pressed "Lancer" with the current placement — at most once per
  attempt (no repeated auto-launch at 0 s; time bonus is 0). From 0 s on, any failure
  in the run in progress (the auto-launched run, or a manually launched run still running
  at 0 s) ends the level **lost** (reason `temps` — game over: fail modal, back to
  level 1, unlocks kept). While time remains, failures are stop-like poofs (A3/A4).
  Confirmed by fan sources ("temps écoulé… Toudou se met à courir"). Owner decisions
  2026-12-17 (normal speed, once per attempt) and 2026-12-18 (a failed time-out run is a
  game over — the player may not continue the level afterwards).
- A16. **Cut grass** ("herbe tondue"): a portion of the grass which Toudou can walk on
  normally but on which **no item may be placed** (owner decision 2026-12-19 —
  placing an arrow on cut grass was reported as a bug; the M8 review had briefly
  allowed items). **Carrots can grow on cut grass** (CELL_CARROT_CUT, owner
  request 2026-12-20): the cell stays walkable, the carrot is eaten like on
  plain grass, and the no-item rule still applies there. **Bushes can grow on
  cut grass too** (CELL_BUSH_CUT, owner request 2026-12-21): the bush bounces
  Toudou like on plain grass, a katana cut leaves the cut grass behind
  (CELL_CUT_GRASS, not empty), and the no-item rule still applies there.
  It forms **one or several large blocks** (not scattered cells), drawn
  recessed and darker than normal grass, lit from
  the top with grass stems on the far rim. 24 cells on level 3; levels 1–2 have none;
  the §4 table fixes the other levels (owner decision 2026-12-17).
- A17. **Walls are toggleable** ("case herse" in fan sources): each level defines a number
  of **raised** walls and **lowered** walls. A lowered wall is walkable; a raised wall poofs
  on touch (A3/A20). If lowered = 0, no toggle is placed (walls behave as plain walls). If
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
  confirmation 2026-12-18). A vegetable is **earned only on a won run** (owner decision
  2026-12-20): eating it mid-run gives feedback only; the save is credited when the run
  ends won with the vegetable taken — a poof or a time-out loss earns nothing (the engine
  restores the vegetable on a poof, so it can be eaten again on the next attempt). Once a
  vegetable has been collected it is **no longer placed** on
  its level when replayed (owner decision 2026-12-18; the original's replay behavior is not
  pinned down by the fan sources). Collecting all 8 vegetables across the 18 levels is a
  special achievement, persisted in the save.
- A19. **Boutique options** (from astuce.prizee.free.fr/angegardien.html and
  gagnerkdo.free.fr/angegardien.htm, originally 2 Bubz each): **Flèche+** (3 levels, +1
  joker arrow per level, spendable in any direction), **Katana** (extra katana stock),
  **Katana infini**, **Sablier** (4 levels, +15 s per level on every level), **Aimant**
  (coins within 1 cell are auto-collected).
  Here they are permanent per-save unlocks bought with the **coin wallet** (§6) — the
  only shop currency, fed exclusively by coin pickups (owner decision 2026-12-17).
- A20. **The only loss is the time-out** (owner decision 2026-12-18): while time remains,
  loop / wall / mine / off-grid are all stop-like poofs back to the start cell ("back to
  the base", the attempt continues — even the loop "Toudou tourne en rond !", even though
  fan sources said wall/loop = "échec, retour au niveau 1"). When the clock runs out, the
  run in progress is final (auto-launched per A15, or a manual launch still running at
  0 s): if it fails, the run ends `lost` (reason `temps`) and the fail modal offers
  "Niveau 1" (back to level 1) or the level-select screen. Level
  progression is never reset (`unlocked_level` kept). The deck's **Lancer**
  button becomes **Stop** while Toudou runs: a voluntary poof back to the
  start cell (same path as a wall poof — timer NOT reset; owner decision
  2026-12-20, replaces the old "Recommencer" button whose instant same-map
  retry with a fresh timer made the game too easy). Once the clock is out,
  **Stop forfeits the final run** — the same `lost`/`temps` game over as any
  failure at 0 s (owner decision 2026-12-20, thermos review: an escapable
  final run allowed endless zero-clock planning/retries).
  "Nouvelle carte" (N) rerolls.

## 3. Core rules (as specced)

### 3.1 Board

- Rectangular grid, **15×10 for every level** (A11).
- Cell types: empty, **cut grass** (walkable, no item placement, A16), wall
  (**raised** or **lowered** — a map-level toggle state, A17), bush, carrot, coin
  (tier 1/2/3), mine, **vegetable** (Jackpotager, at most one per level, A18), **toggle
  cell** (present iff the level has lowered walls, A17), start cell (with facing),
  **carrot on cut grass** (CELL_CARROT_CUT — a carrot growing on a cut-grass cell,
  walkable and eaten like a carrot; the cut rule still refuses items there, A16),
  **bush on cut grass** (CELL_BUSH_CUT — a bush growing on a cut-grass cell,
  bounces like a bush; a katana cut leaves the cut grass behind; the cut rule
  still refuses items there, A16, owner request 2026-12-21).
  Arrows and katanas placed by the player occupy walkable cells as two separate layers
  (an arrow and a katana cannot share a cell). Selecting one tool and clicking a cell
  that holds the **other** object **swaps** them: the previous object is removed and
  refunded to its own stock pool, the selected one is placed (owner request
  2026-12-20; a swap refused for lack of stock leaves the cell untouched).
- Border of the grid is implicitly "off-grid": stepping out = poof back to start, not a loss (A4).

### 3.2 Placement phase

- Palette of 4 arrows (up/down/left/right), each with its remaining count, plus a
  **katana** with its own stock: selecting it and clicking a free walkable cell places a
  katana object there; clicking a placed katana removes it (stock refunded).
- Click/tap a walkable cell → place the selected arrow. Click a placed arrow → remove it
  (stock refunded). Right-click also removes. Clicking a cell that holds the other
  object type (katana with an arrow selected, or vice versa) **swaps** them — the old
  object is refunded, the new one placed (owner request 2026-12-20). Cannot place on
  walls (raised or lowered),
  bushes, mines, toggle, start, cut grass — only plain empty, carrot and vegetable
  cells accept placed items (A16: cut grass takes no item, owner decision
  2026-12-19; a carrot or a bush on cut grass refuses items too — the cut rule wins; A18).
- Timer runs during placement (A6). **At 0 s the run auto-launches** with the current
  placement (A15) — "time up" is never itself a loss reason.
- Boutique options owned (A19) modify the stocks/time at attempt start: Flèche+ adds
  joker arrows (any direction), Katana/Katana infini add/∞ the katana stock, Sablier adds
  +15 s per level to the level's time.

### 3.3 Run phase

- Launch with Space/Enter or the "Lancer" button — or **automatically when the timer
  reaches 0** during placement (A15). Loss reasons never include "time".
- Fixed-step simulation (initial: 220 ms/cell ≈ 4.5 cells/s), deterministic, decoupled from
  rendering (§8.3); motion rendering is quantized to whole cells (§9.1).
- Each step: target = next cell in current direction.
  - Off-grid → **poof** back to start (reason: `sortie`, not a loss; A4).
  - Bush → **bounce**: direction reverses, no cell entered (A3).
  - Raised wall → **poof** back to start (reason: `mur`, stop-like); lowered wall →
    **walkable**, enter normally (A17); mine cell → **poof** (reason: `mine`, explosion).
  - Otherwise enter the cell:
    - arrow present → direction changes to the arrow's and **the arrow is consumed**
      (removed from the board) (A14);
    - katana present → the katana is consumed and cuts the bush on the cell directly
      in front of Toudou's post-arrow facing (A12);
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
    - if (cell, direction) was already visited → **poof** back to start (reason: `boucle`, stop-like — A4).
- Any of those poofs (`sortie` / `mur` / `mine` / `boucle` — stop-like, not a loss; A4/A20)
  returns to placement on the same map: placed items restored, map restored to its original
  state, timer unaffected.
- Run ends in `won` (terminal), or poofs back to placement (any failure while time
  remains, or the voluntary **Stop** button — reason `stop`, while time remains;
  at 0 s Stop forfeits, see A15), or — only when the
  clock is out — in `lost` (reason `temps`, game over, fail modal).
  "Nouvelle carte" (N) rerolls the map of the current level (A7).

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
- `generate_map(tier, seed, vegetableId?)` uses a seeded RNG (mulberry32) so every map is
  reproducible and testable. "Nouvelle carte" = new seed, same tier. Separately,
  `roll_vegetable_levels(saveSeed)` picks the 8 levels carrying a Jackpotager vegetable,
  once per save (A18).
- **Solvable by construction**: the generator first walks a valid route from an interior
  start (a few bushes/walls are pre-placed so the route runs alongside them). The walk
  scores fresh cells and unvisited neighbors (spread) with a
  mild straight bonus and a turn bonus — the route **zigzags across the 15×10 map** and
  the **carrots (evenly spaced along the route in walk order) scatter over both axes**
  instead of aligning on a line. Checklists reject candidates whose carrots are collinear
  or whose solution has too few turns (≥ max(3, min(carrots, 5)) arrows). Then: a
  **katana+bush pair is anchored on the route** (A12 amended 2026-12-21, thermos review
  2026-12-22): the bush sits on the cell directly ahead of a route cell and the katana on
  that route cell — landing on the katana consumes it and cuts the bush BEFORE Toudou
  enters it, so without the katana he would bounce off that bush and the recorded
  solution genuinely requires it (with the single-front-cell rule the front cell of a
  route cell is always the next route cell, so the pair anchors at FIRST landings, the
  bush cell never entered before the cut); **mines** go on off-route cells adjacent to at most
  one route entry (at least one mine sits next to the route so the path arms it exactly
  once — a second adjacency would explode); **walls are placed as two clusters** — one
  cluster of raised walls, one of lowered walls (A17) — on off-route cells, plus a
  **toggle cell on a route cell** when the tier has lowered walls, so the recorded
  solution steps on it and the replay accounts for the wall flips (a lowered-wall cell
  may be entered; a raised one would lose); **cut grass** is placed as **one or several
  large rectangular blocks** (largest-first search) on cells that never require a placed
  item (off-route, or route cells the path crosses straight through) (A16) — a block
  may cover carrot or bush cells, converting them to CELL_CARROT_CUT / CELL_BUSH_CUT
  (owner requests 2026-12-20 / 2026-12-21);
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
  toggle flips) with the shared `advance_core` — a recorded solution katana only verifies
  if the replay consumes it AND cuts at least one bush with it (thermos review 2026-12-22);
  the test suite proves solvability for all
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
  (or right-click) to remove. Clicking a cell that holds the **other** object type
  **swaps** them — the old object is refunded to its own stock pool, the selected one
  is placed (owner request 2026-12-20; a swap refused for lack of stock leaves the cell
  untouched). Coordinates mapped from client space to grid cells.
  Hovering a cell where the selected object can be placed — or an existing one removed —
  draws a steady, partly transparent cream frame + soft wash on that cell (`renderer.hover_cell`, set by
  `on_pointer_move` through `placeable_at()`, which mirrors `try_place`'s accept
  conditions incl. remaining stock; re-evaluated on tool switch even if the pointer
  rests, cleared on pointer leave / new map / non-placing states).
- Keyboard: `1–4` select arrow, `5` katana, arrow keys move a **grid cursor** (drawn as a
  pulsing ring on the canvas), `Enter` place/remove, `Space` launch/stop (stop = voluntary
  poof while time remains, forfeit at 0 s — A15), `N` new map, `Esc` back/close modal,
  `M` mute. Space auto-repeat is ignored (holding the key must not toggle launch/stop).
- Leaving a level (any exit: `Esc`, deck button, modal) resets the status message so a
  run's last announcement cannot leak into other screens (the boutique draws it), and
  freezes any run still in progress: the simulation only advances on the game screen
  (`Renderer.frame` steps only when `screen_name === 'game'`, like the UI's timer
  tick). Coming back always goes through `start_level` → `new_attempt`, so a frozen
  run is discarded, never resumed.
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
  `fleche_plus` (0–3), `katana_plus` (0–3), `katana_infini` (bool), `sablier` (0–4),
  `aimant` (bool). Buying spends from `coin_wallet`; effects apply at attempt start
  (§3.2). Prices in coin points are defined in `BUYABLES` in the engine (starting point:
  flèche+ level 50/100/200, katana+ 50/100/200, katana infini 1000, sablier
  150/300/600/1200, aimant 150 — tuned in playtests).
- Persistence via shared `../storage.js` under key `ange-gardien-save-v1`:

```json
{
  "version": 3,
  "unlocked_level": 3,
  "stars": { "1": 3, "2": 2 },
  "best": { "1": 1520 },
  "total_score": 4000,
  "coin_wallet": 120,
  "vegetable_levels": { "5": "radis", "9": "mais", "...": "..." },
  "vegetables": ["radis"],
  "jackpotager": false,
  "options": { "fleche_plus": 1, "katana_plus": 0, "katana_infini": false, "sablier": 0, "aimant": false },
  "settings": { "sound": true }
}
```

- `validate_save()` in ange-gardien-save.js checks version/types/ranges. Current schema
  is **version 3** (above, all fields). The Jackpotager fields (`vegetable_levels` /
  `vegetables` / `jackpotager`) are optional in v1 saves: they validate with defaults and
  the UI rolls the 8 vegetable levels once at load. v2 adds `coin_wallet` / `options`
  together with the `migrate_save_v1` branch, which keeps every v1 field and defaults
  the new ones. v3 makes the sablier a leveled option (0–4, +15 s per level) via
  `migrate_save_v2` (a v2 boolean `sablier: true` becomes level 1 at the new rate).
  Anything corrupt or missing → fresh game,
  never throws (storage.js already guards unavailable storage). Bump `SAVE_VERSION`
  only together with a migration branch in `validate_save`; a foreign version resets
  to a fresh save. The storage key stays `ange-gardien-save-v1` so old saves are found.

## 7. Screens and UI flow

Single `index.html`; site chrome stays shared (`../index.css`, `../components.css`, header
with back link + SVG logo + h1 "Ange gardien"). Since **M9 the entire game is in the one
canvas** (§7.6): intro, level select, game, boutique, settings — no DOM element needed to
play; the page keeps only the header, the canvas, the sr-only mirror + aria-live status and
the footer disclaimer.

1. **Intro** — title, pixel Toudou + halo strolling on a grass meadow (M12 slice 12),
   "Jouer" button, homage disclaimer line.
2. **Level select** — 18 level buttons (stars, best score), total score, coin wallet,
   Jackpotager progress, buttons Règles / Réglages / **Boutique** / Réinitialiser la
   sauvegarde (two-step confirm modal).
3. **Game** — board + HUD deck + win/fail modals (win: score breakdown, stars, "Suivant";
   fail: "Temps écoulé !" → back to level 1, A20).
4. **Boutique** — one row per `BUYABLES` entry (A19): icon, pips, price, buy/owned state.
5. **Settings / help** — sound + music toggles, rules, save-reset confirm.
6. **Footer** — DOM-only homage disclaimer.

Each in-canvas screen's content, layout and input are specified in §7.6.

### 7.6 The entire game in one canvas screen — M9 (done; its only dependency is M7's pixel font/icons)

Goal: **the whole game lives in the single 544×384 canvas** (review 2026-12-21: reduced
by one tile from 544×416) — intro, level select, game
(board + HUD deck + modals), boutique, settings/help — so the game rectangle is fully
self-contained and no DOM element is needed to play. The page keeps only the shared site
chrome (header/back link/h1), the footer disclaimer, and the sr-only board mirror +
aria-live status for screen readers (§8.5 — not visual UI).

- **Screen state machine in the UI layer** (renderer-adjacent): `intro → levels → game →
  shop → settings` (help/rules as a screen or a settings section), all drawn in the same
  framebuffer with a shared pixel-font text renderer and pixel button component (icon +
  label, hit rect, focus ring, pressed state):
  - **intro**: title "Ange gardien", pixel Toudou + halo strolling on the title
    meadow (M12 slice 12 — a few gentle steps, a pause, a few more steps,
    turning around at the meadow edges; reduced motion stands him at the
    center), "Jouer" button, homage disclaimer line; music starts on first
    gesture (existing `AGAudio.unlock`).
  - **levels**: 18 level buttons in a grid (number + stars + best), total score, coin
    wallet, Jackpotager progress (8 veg icons — owner request 2026-12-20: pending ones
    are translucent black silhouettes (`rgba(0,0,0,0.35)` via `sprite_flat`), earned ones
    full color with the same shape-fitting `sprite_glow` halo as in the level), buttons
    Règles / Réglages / Boutique / Réinitialiser (two-step confirm modal).
  - **game**: as below (board + HUD deck + in-canvas win/fail modals).
  - **shop**: one row per `BUYABLES` (icon, name, pips, price/owned, buy hit rect), wallet
    line, back button; purchases persist immediately (§6).
  - **settings**: sound on/off, music on/off (pixel checkboxes), back button. The dev
    sprite/sound galleries stay separate DOM pages (`debug-sprites.html`, `debug-audio.html`,
    dev-only, reached from the game's top bar via `debug.html`).
- **Game screen layout** (framebuffer 544×384): the bottom tile (rows 352–383) is the
  **HUD row** (review 2026-12-21: UI elements moved one tile up from rows 384–415;
  the deck band covers only the LOWER half of the row, rows 368–383, so the south
  reef of the island shows behind the upper half — one continuous wooden plank
  since 2026-12-20, owner decision ("fine straight grain" walnut): dithered
  lengthwise tone modulation, long drifting grain lines, sap streaks, fine
  speckle, one small knot, cliff-dirt palette): left = tool palette (4 arrow icons + katana, 16 px
  pixel icons, count badges in the pixel font showing each direction's OWN
  stock — owner decision 2026-12-21: the A19 joker pool gets its own indicator
  (the half-size golden arrow `arrow-small` + "+N" in gold) on the free deck
  space after the timer, hidden at 0, so spending one joker no longer moves
  all four direction counters at once;
  selected slot framed — outlines/rings are
  drawn in a second pass on top of neighbours, slots being 28 px wide on a 27 px pitch);
  the item buttons are wooden since 2026-12-20 (owner decision, "smooth polished"
  maple so they stay distinct from the deck's walnut): the
  `ui-slot-wood` sprite (dark wood frame + dithered top-lit maple face with grain
  streaks, speckle and one subtle knot — authored source `sprites-pixel/ui-slot-wood.px`,
  repack the atlas with `tools/px_pack.js` after any edit);
  hover lightens the wood under the icon, disabled slots keep the dark overlay; center = timer bar
  (pixel bar with border, shrinking, red under 10 s; auto-launch flash at 0, A15); right =
  vegetable icon when the level has one (centered in the free space; the carrot/coin
  counters were removed — owner decision, the coin total stays as SCORE in the top
  strip) + action buttons **Lancer / Niveaux** — Lancer becomes **Stop** while
  Toudou runs (voluntary poof back to start while time remains, forfeit at 0 s,
  owner decision 2026-12-20; ONE stable widget action so keyboard focus survives
  the toggle).
  Left/right margins stay water;
  in-level the top strip is water too (island, §9.1), menus keep the sky
  horizon; board at (32,32). Sky/water/board per §9.1.
- **Rendering**: every screen drawn in the framebuffer each frame (544×384 is tiny);
  all integer coords, pixel font for all text, smoothing off (§9.1). Depends on M7's
  pixel bitmap font + pixel icons (§9.1).
- **In-canvas modals**: dim overlay rect + panel + pixel-font text + pixel buttons with
  hit rects (win: score breakdown/stars/"Niveau suivant"/"Niveaux"; fail: "Temps écoulé !"
  → "Niveau 1"/"Niveaux" per A20; save-reset confirm).
- **Input**: `pick()` maps pointer coords to board cells *or* hit rects of the current
  screen (`{type:'cell',x,y}` / `{type:'ui',action:…}`); the UI routes them to the game
  handlers. Keyboard: arrows/Tab move the in-canvas focus ring, Enter activates,
  Esc goes back; in the game screen §5 shortcuts apply (1–5 tool, space launch/stop).
  Canvas gets `tabindex` + `role="application"`; the focus ring is drawn in-canvas.
  The `window.__AG` debug hook keeps its API (test-ui#debug drives canvas hits / screen nav
  instead of DOM clicks).
- **Markup**: `index.html` is header + canvas-wrap (+ sr-only mirror + status) + a
  full-width `<footer>` with the homage disclaimer; all DOM screens/HUD removed.
  PWA (M12) is page-level and unaffected.
- **Details**: the pixel font includes the ★ ☆ ● ○ ∞ glyphs (font.px cells 53–57); rating
  stars are dedicated sprites (`ui-star` / `ui-star-off`, 16×16 — drawn at 16 px in level
  buttons and nearest-neighbour-upscaled to 32 px in the win modal — review 2026-12-20:
  tiling repeated the star 2×2; round-2 redraw, regular
  5-point polygon with rounded tips, source of truth `graphics-lab/gen_star.gjs`,
  adopted via `UISTAR_EMIT=1`); interactive widgets get a hover highlight
  (brighter face + sheen, pointer cursor). Hit areas are specified in §8.5.
- **Acceptance criteria**: gjs suite green; chromium smokes green (index, test-render,
  test-ui#debug via canvas hits incl. shop buy + settings toggles, debug-sprites,
  debug-autotile, debug-audio); manual checklist: keyboard-only full loop (intro→level→win→shop→settings),
  focus ring visible, sr-only mirror + aria-live still announce everything,
  `prefers-reduced-motion` unaffected.

## 8. Rendering and animation (the technical departure)

This is where ange-gardien deliberately departs from mastermind/ataxx/rummikub (DOM grids +
CSS transitions + fx.js): **everything visible in the playfield is drawn on a 2D canvas**,
driven by its own small animation engine.

### 8.1 Canvas setup

- One `<canvas>` for the whole game; its logical resolution, CSS scaling and backing store
  are the pixel framebuffer of §9.1 (544×384, `image-rendering: pixelated`, integer-only
  drawing).
- The game canvas uses a fixed cheerful pastel palette (the original's look); the surrounding
  site chrome keeps following `prefers-color-scheme` light/dark as today.

### 8.2 Sprite pipeline

- Sprites are authored as `.px` pixel maps and packed by `tools/px_pack.js` into
  `sprites-pixel-data.js`, which defines **`var SPRITES_ATLAS`** (ONE atlas PNG
  data-URI) and **`var SPRITES`** (the frames table, name →
  `{x, y, w, h, t, b, bot}` in the atlas — `t`/`b` the opaque row range, `bot`
  the per-column lowest opaque row, M12 slice 6 shadow metadata §9.4) — the
  one and only sprite map, no fallback (§9.1).
- At boot, `load_sprites` decodes the single atlas data-URI into one `Image` and
  draws the pack-time frame rects straight from it (no boot-time atlas rebuild,
  M10). Data-URIs keep the canvas untainted, so pixel readback works under
  `file://` (needed by the visual smoke test, §12) and there is no fetch/CORS
  issue on `file://` or GitHub Pages.
- Animations are frame lists: `ANIMS = { toudou_hop: { frames: [...], fps, loop } }`.
- If a sprite fails to decode, a colored placeholder rect is drawn instead (never a crash).
- **M10 — Sprite pipeline efficiency** (done 2026-12-20). Two pack-path changes,
  no authoring-format change (`.px` stays the source of truth, phase-1 autotile
  composition unchanged):
  (a) **Indexed-color PNG output** in `tools/png_lib.js` — 8-bit palette (color type 3,
  PLTE + tRNS) instead of RGBA8 whenever the image's palette fits (≤ 256 unique
  colors) and the indexed encoding is strictly smaller, with automatic RGBA
  fallback when it doesn't; plus the missing Paeth/Average scanline filters (all
  five PNG filters are now tried per row, libpng heuristic). Pre-M10 sample
  measurement: 24–43% smaller on tiles and large sprites, but tiny sprites can
  regress (PLTE fixed cost) — hence the per-image fallback, decided by encoded size.
  (b) **Pack-time atlas** — `tools/px_pack.js` shelf-packs all sprites into ONE atlas
  PNG plus a frames table in `sprites-pixel-data.js`, instead of one data-URI per
  sprite; `load_sprites` then decodes 1 image instead of 190 and no longer rebuilds
  the atlas canvas at boot. A single zlib stream across all sprites also exploits
  cross-sprite redundancy (the 47 tile variants share large identical regions that
  independent per-sprite streams cannot). The shelf width is chosen by encoded size
  among fixed candidates, deterministically, within a **dimension budget of
  4096×4096** (thermos review): multi-row 2D layouts only, the single-row layout is
  a candidate only when it fits, and packing fails loudly when no layout fits —
  so the atlas always decodes/draws on 4096-class GPU-backed canvases, with
  headroom for M11's animation frames.
  Measured results (2026-12-20, 190 sprites, true UTF-8 byte counts):
  `sprites-pixel-data.js` 136,191 → **27,984 bytes (−79.5%)**; the winning atlas is
  **2048×116** (multi-row), PNG payload 12,492 bytes (pre-M10 baseline: 92.7KB of
  per-sprite payloads + ~10.8KB chunk overhead); the atlas encodes as indexed color
  type 3 with a 105-entry palette (the whole sprite set shares 104 unique colors);
  1 `Image` decode at boot instead of 190 — the header logo is sliced from
  `renderer.atlas` in the UI boot callback, so the whole page shares that one
  decode; full repack ~1.7s including the autotile phase and the candidate
  encodes (dev-side only, no caching needed). Data-URIs stay (canvas untainted
  under `file://`, needed by the §12 pixel readback smokes); `px_pack` also emits
  a gitignored `sprites-atlas.png` dev artifact, byte-identical to the data-URI
  payload. Pixel-exactness remains covered by the §12 suite
  (`ange-gardien.test-png.js` decodes the atlas and slices every frame back to its
  `.px` source). Follow-up (thermos review, same day): the home-page icon
  `images/ange-gardien.png` was regenerated with the new encoder — pixel-identical,
  389 → 285 bytes (indexed) — then re-themed (owner decision, same day) from pond
  water to the authored meadow-grass palette (`grass-fill.px`: #5cb544 base +
  hand-placed tufts), sprite pixels unchanged, 304 bytes; generator:
  `tools/gen_home_icon.gjs`.

### 8.3 Loop and timing

- `requestAnimationFrame` loop; simulation uses a **fixed timestep** (220 ms per cell,
  accumulated from frame deltas, clamped). The engine stays pure/deterministic; motion
  rendering is render-only and quantized to whole cells (§9.1).
- Layers: (1) background (sky strip + water margin, §9.1) prerendered to an offscreen canvas
  per map, clouds drifting per-frame; (2) static board layer prerendered on
  map/arrow/pickup change (cells, walls, bushes, carrots, coins, arrows); (3) dynamic layer
  each frame (Toudou, particles, floating texts, cursor ring, effects).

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
  court !" status; win = confetti burst; loss = descending slide jingle (the run ends
  `lost`, A20).
- `prefers-reduced-motion`: hops become instant moves, no particles/screen shake/squash;
  the game remains fully playable.

### 8.5 Accessibility with a canvas playfield

- The canvas has `role="application"` + `tabindex` (since M9, the in-canvas UI is interactive) plus a DOM **text mirror** of the board (sr-only, updated on
  every state change: grid contents incl. wall raised/lowered state and toggle, vegetable,
  Toudou position/facing, arrows left, katana stock) so screen readers
  get the full state; the DOM status line is `aria-live="polite"` and announces events
  ("Flèche posée en C3", "Carotte récoltée, 2/5", "Murs basculés", "Légume récolté",
  "Temps écoulé, Toudou court !", "Niveau réussi !").
- Keyboard grid cursor is rendered on the canvas (§5); since M9 the whole app is in-canvas
  and the keyboard drives it (arrows/Tab + Enter to activate, Esc back; in the game screen
  §5 shortcuts apply) with the focus ring drawn on the canvas; no DOM controls remain.
- Contrast and 44 px touch targets for all DOM controls (since M9: ≥ 32×32 framebuffer px hit
  areas on the canvas, scaled up by the integer CSS factor).

## 9. Art direction and sprite list (all original)

Cute pastel meadow, chibi style, soft outlines, big shiny eyes. Sprite inventory (final
frame counts; `.px` sources in `sprites-pixel/`, packed per §9.1 — names without extension):

- `toudou-*` — idle, blink, air (hop), dizzy, win (white rabbit, big ears, tiny halo).
  Review 2026-12-19: the halo ring baked into the sprite was removed (only the
  animated `halo` floats above him), and facing is done with dedicated sprites, no
  runtime rotation: `toudou-<anim>` is the FRONT view (facing the camera);
  **idle / win / dizzy always use it** (they face the camera in every direction);
  **blink / air** have `-up` (seen from his back, face erased), `-right` / `-left`
  (3/4 views, left = mirror of right); down = the base front view. **eat has no
  special frames** (it renders as idle).
  Review 2026-12-20: variant D « original+ » adopted for all 11 frames
  (source of truth `graphics-lab/gen_toudou.gjs`, adopted via `TOUDOU_EMIT=1`) —
  keeps the M7 quirks (rounded-rectangle head, tiny straight ears shifted left,
  pink on the right column of both ears) with a sealed silhouette (the M7 1px
  breaches at the head's bottom corners are gone), a small round body with leg
  shading, back views with a fluffy tail, X-eyes dizzy and ^^ win frames.
- `carrot` (24×24, lying horizontally — redrawn in the graphics lab, variant D
  « couchée », source of truth `graphics-lab/gen_carrot.gjs`; each carrot cell is
  mirrored horizontally or not, deterministically via `carrot_flipped(map.seed, x, y)`
  in the engine, like the bush variants), `coin-1/2/3` (spin frames),
  `arrow` (rotated in 90° steps),
  `bush-a` / `bush-b` / `bush-c` / `bush-d` (four 24×36 bush variants —
  « touffes » big clumps, « feuilles » small leaves, « mixte » both, « dôme »
  single central peak + leaf-fringed edges, added 2026-12-21 on owner request;
  the first draft was a smooth topiary ball, rejected by the owner as not
  blending — rebuilt from the same clump/leaf building blocks; each bush cell
  picks one deterministically via `bush_sprite_index(map.seed, x, y)` in the
  engine, so a map keeps its bushes across restarts while a new seed
  reshuffles them),
  `wall-up` / `wall-down` (raised wall = autotiled `tile-wall-blobNN` 32×40,
  « mossy stone » style — light stone with moss patches, graphics-lab
  `gen_wall.gjs`; lowered wall = flat 32×32 slab with the SAME pixel pattern as the raised lone-wall
  variant's top face (`tile-wall-blob00` rows 0..31, chamfer included), every color
  blended 50% toward grass green — flush to the ground, toggleable, A17),
  `toggle` (the case-herse toggle cell — review 2026-12-20: round-2 redraw,
  source of truth `graphics-lab/gen_toggle2.gjs`, adopted via
  `TOGGLE2_EMIT=1`: flat plate with a vertical fold, device palette
  grey with a beige/brown tint — west half flush to the ground, east half
  raised as a continuous staircase (sticking outward, grass gap growing
  underneath toward the raised end), sharp corners; the renderer mirrors the
  sprite horizontally once the switch has been thrown (`toggleFlipped`,
  alternated on each toggle step, reset on launch/poof) so the raised end
  swaps side with the wall state), `tile-cut-blobNN` (cut-grass terrain variants —
  recessed pits, darker than normal grass, A16/§9.2),
  `mine` / `mine-armed` (review 2026-12-20: round-2 redraw, source of truth
  `graphics-lab/gen_mine2.gjs`, adopted via `MINE2_EMIT=1` — thick disc
  in the game's oblique view like the walls (true-shape circular top face +
  the cylinder's side wall as a skirt below its bottom arc), grey with a
  beige/brown tint, red light indicator in the center of the top face: dark
  red idle (`mine`), bright red armed (`mine-armed` — M11b: armed cells blink
  via the `mine_blink` anim, `mine-armed` <-> `mine` light phases drawn over
  the baked mine — identical alpha geometry, so the overlay covers
  seamlessly; reduced motion collapses to the steady bright frame; the old
  procedural pulsing red halo is gone),
  `katana`, `start`, `tile-a/b`,
  `tuft`, `flower-1/2`, `cloud-1/2`, `sun`, `star` (burst particle — review
  2026-12-20: round-2 redraw « sparkle », symmetric 4-point with white core and
  orange tips, `graphics-lab/gen_star.gjs` via `STAR_EMIT=1`),
  `halo` (logo/header motif).
- Jackpotager vegetables (A18): `veg-tomate`, `veg-radis`, `veg-poireau`,
  `veg-chou-fleur`, `veg-mais`, `veg-poivron-jaune`, `veg-poivron-rouge`,
  `veg-aubergine`. Review 2026-12-20: all eight redrawn feature-first in the
  graphics lab (round 2, source of truth `graphics-lab/gen_veg2.gjs`, adopted
  via `VEG2_EMIT=1` — sprite names unchanged, no engine change):
  glossy round tomate with curved (spherical) shadow bands + star calyx;
  pink round radis with curved shadow bands + white tip; extra-long thin 45°
  diagonal poireau with spread fan and root hairs; chou-fleur with leaves
  wrapping the whole base; peeled ovoid mais tilted 45° (kernels + silk, husk
  folded down); blocky poivrons with curved shadow bands, 3 carved bottom
  lobes + vertical highlight lines; aubergine with oversized calyx hat on an
  exact 45° tilt.
- Boutique icons (A19): `shop-fleche`, `shop-katana`, `shop-katana-infini`,
  `shop-sablier`, `shop-aimant` (reuse `coin-1` for the wallet).
- Home-page icon `../images/ange-gardien.svg` (Toudou face with halo; DOM-side, not packed).

### 9.1 Definitive graphics — M7 pixel-art overhaul (done)

The definitive look is **pixel art** for the whole game screen, in the spirit of 16-bit
console games: colorful, detailed, cartoonish — and *sharp*.

**Screen and sharpness.**

- The playfield canvas becomes a fixed **low-definition framebuffer of 544×384** (12
  tiles tall; review 2026-12-21 reduced it by one tile from 544×416): the 15×10 board
  at **32 px tiles** (480×320) sits at (32,32), surrounded by a **1-tile water margin**
  on the left, right and top — the board is an *island on a pond*, and that water ring
  is where Toudou visually falls when he leaves the grid (off-grid poof, A4; southward
  he now falls behind the HUD row). **In a level the top
  32 px strip is water too** (review 2026-12-21, owner-approved island rework —
  `build_island_bg`): the board is an island with water on all four sides, a
  granular grass fringe sticking out on the north/west/east edges (cut-grass-tile
  style — rapid per-pixel depth variation, speckled tones, deterministic per map
  seed), and on the south the island's earth sticking into the water (grass lip,
  dirt strata, dark bottom edge, thin light liseré at the water frontier, grass
  hanging over the dirt). The water is variant A « ondulations lentes »: calm base
  with sparse swell dashes + a deeper band near the deck, plus wave dashes that
  sway smoothly (sinusoidal ±1.5 px x / ±1 px y, per-dash phase, drawn per-frame
  under the board, skipped under reduced motion). **Menu screens keep the
  sky horizon** (banded sky, pixel sun, drifting clouds, hills silhouette along the
  strip's bottom edge) with the 2-frame water shimmer — **except the title
  screen** (M12 slice 12, owner request 2026-12-22, rev 2–3 same day): it keeps
  the sky-horizon strip (sun + clouds included; hills hazed toward the sky
  color, NO horizon line since rev 3 — the hazed hills meet the hazy meadow
  directly) but trades the open water below the horizon
  for a **perspective blade meadow** (`bake_meadow_field`, render-grass.js —
  Slynyrd Pixelblog #62 « Landscape Backgrounds »: atmospheric perspective
  with a per-row dithered gradient along a haze→shade tone ladder, plus
  vertical 1px blades in five depth zones whose height/cluster scale grows
  toward the bottom — 1px speckle at the horizon, 8–14px tipped blades in
  the nearest zone) baked with FIXED seeds (meadow + drifting clouds,
  map-independent, so the title always looks the same), no water glints —
  and Toudou strolls on it (§7.6). The bottom tile (rows
  352–383) is the **HUD row** (palette, timer, vegetable icon, buttons — UI elements
  span the full row; the wooden deck band (ONE continuous plank: dithered tone
  modulation, drifting grain lines, sap streaks, speckle, one knot — owner
  decision 2026-12-20, "fine straight grain" walnut) + its dark top/bottom edges cover only its
  lower half, rows 368–383, leaving the south reef visible behind the upper half).
- Canvas `width`/`height` attributes stay at 544×384; CSS scales the element with
  **`image-rendering: pixelated`**. The wrap is
  `width:100%; max-width:min(1632px, (100dvh-110px)*544/384)` — the canvas grows with
  the screen up to an integer ×3 (1632 px) and never taller than the viewport — and the
  page widens its `main` to 1712 px on ≥1200 px screens so the canvas can actually use
  the space. `ctx.imageSmoothingEnabled = false` on the main context and every
  offscreen layer (M10: the atlas is a decoded `Image`, drawn 1:1 — no atlas
  canvas anymore). No dpr backing-store scaling — the nearest-neighbour upscale
  stays sharp on hidpi too.
- All drawing happens in framebuffer pixels: integer coordinates only; pixel sprites are
  drawn 1:1 from the atlas (integer ×1 scale only). Rotations are restricted to multiples
  of 90° (arrows, Toudou facing; mirror flips via negative scale are pixel-exact and
  allowed) — free-angle spins become frame swaps (coin spin frames, dizzy face).
  One baked exception: the M12 slice-6 map-shadow projection (§9.4) samples silhouette
  columns through a fractional vertical scale into quantized whole-pixel destination
  rects — offscreen bake only, never per-frame entity drawing.
- Motion quantization: the rAF interpolation between cells (§8.3) is dropped for
  entities — Toudou hops in whole-cell steps with an **integer** parabolic y-offset
  (e.g. 0,−4,−8,−4,0); particles, floating texts and screen shake use integer offsets
  (shake ±1–3 px). Tweens keep their timing; positions are rounded to the pixel.
  The `prefers-reduced-motion` path is unchanged.
- Layered drawing (bg / board / dynamic offscreen canvases) is kept, all at 544×416.

**Sizes.**

- Tiles **32×32** (grass, cut grass, wall cells, start pad — all seamless and uniform; the
  board pattern comes from the renderer, which very slightly darkens **every other tile
  ((x+y) odd)** — a strict alternation, so the player can count tiles — with a pixel-pure
  ~8% dark overlay).
- Objects inside tiles: small props (coin, tuft, flower, sparkle, star)
  **16×16**; medium objects (carrot, mine, toggle, vegetables, katana) **24×24**; **Toudou 24×24**;
  HUD icons 16×16. Review 2026-12-20: the five **boutique icons** were reworked
  from 16×16 to **24×24** (source of truth `graphics-lab/gen_shop.gjs`, adopted
  via `SHOP_EMIT=1`) — they reuse
  the emitted arrow/katana grids with symmetric bare white plus / gold infinity
  badges, plus from-scratch hourglass (wood caps, gold sand, bare plus badge)
  and fully rounded U-magnet (pole tips clipped to the body); `draw_shop` draws
  them at (36, row+11) 24×24.
  Review 2026-12-19: the player **arrow** was reworked from
  16×16 to **24×24** (variant A « refined golden », source of truth
  `graphics-lab/gen_arrow.gjs`, adopted via `ARROW_EMIT=1`) — golden reads best on
  grass. Review 2026-12-20: the **katana** was redrawn from 16×16 to **24×24**
  (variant B, procedural source of truth `graphics-lab/gen_katana.gjs`, adopted
  via `KATANA_EMIT=1`) — curved blade with the polished white edge on the convex
  side, elliptical gold tsuba, red wrapped handle; diagonal orientation kept,
  single un-rotated sprite. Review 2026-12-20: placed arrows **hover above the ground** — the arrow is
  drawn per-frame in `draw()` (raised a few px, gentle whole-pixel bob ±2 px with
  per-cell phase, skipped under reduced motion) while its **ground shadow is baked
  into the board layer** in `redraw_board` (soft blurred ellipse, radial gradient
  squashed vertically). Baking the shadow row-major keeps tall sprites one row below
  in front of it (bushes overflow 12 px, walls 8 px into the cell's bottom band).
  The per-frame entities (arrows, coins) are occluded **pixel-precisely** by
  re-blitting the tall sprites' top overflow strips — recorded during
  `redraw_board` (`this.overflowTops`, filled by `cell_sprite`) and re-drawn in
  `draw()` after arrows/coins — so only actual sprite pixels occlude (rounded bush
  tops don't over-cut; a rectangular bottom clip was tried and rejected for cutting
  too much). Arrows are drawn after coins in `draw()`, so an arrow placed on a coin
  cell stays in front of it (owner decision). Review 2026-12-20: **katanas get
  the same hover treatment as the arrows** (owner decision) — baked ground
  shadow (rx 8, ry 4, same as the arrow), per-frame whole-pixel bob with its own
  phase, top-row lift reflected at the board's top edge (`hover_lift`, owner
  report 2026-12-20: a flat clamp froze top-tile items), drawn after the
  arrows in `draw()` (an arrow and a katana never share a cell) and occluded by
  the same overflow-strip re-blit. Review 2026-12-20: **coins get
  the same treatment** — smaller baked ground shadow (rx 6 vs 8), per-frame bob;
  coin pickup events (walked-on and Aimant) redraw the board so the baked shadow
  disappears with the coin. Revision 2026-12-21 (owner): coin sprite AND shadow
  lifted `COIN_LIFT` (3 px) above the tile center — the coin body was centered
  but the shadow hugged its bottom edge, so the pair read as sitting low in the
  tile; lifting both by the same amount re-centers the pair (static positioning,
  applies under reduced motion too — only the bob is skipped there).
  Revision 2026-12-22 (owner, M12 slice 7f): `COIN_LIFT` 3 → 7 px to match
  `TOUDOU_LIFT` (« raise also the coins ») — both pairs were centered at
  +2.5 px at lift 0, so equal lifts keep coins and Toudou at the same height.
  The pickup sparkle/`coin_fx` stays cell-centered (unchanged).
  Review 2026-12-20: **Toudou is occluded by the same overflow-strip re-blit**
  (owner request) — the re-blit moved after his draw in `draw()`, so a bush or
  wall in the tile below him covers his feet pixel-precisely, like the arrows.
  Review 2026-12-20: the **Jackpotager vegetable floats** (owner request) — baked
  ground shadow (rx 9, ry 4) in `redraw_board`, per-frame whole-pixel bob with
  top-row lift reflected at the board's top edge (`hover_lift`), and a luminous glow behind it that fits its shape: the
  sprite silhouette itself, `ctx.filter` blur(2px) + brightness + saturate,
  drawn slightly larger (not a blurred circle). The vegetable icon was removed
  from the bottom deck bar (owner request); the level's vegetable stays
  announced in the sr-only mirror.
  Review 2026-12-20: the **carrot** was redrawn from a thin vertical sprite to a bold
  horizontal one (variant D « couchée », source of truth `graphics-lab/gen_carrot.gjs`,
  adopted via `CARROT_EMIT=1`) — chunky tapered body with ridge notches,
  three-blade tuft, veg-family shading (mid orange `#f7941e` kept so the collect
  particle burst still matches). Each carrot cell is **mirrored horizontally or not**
  at render time (`cell_sprite` flip parameter + `carrot_flipped(map.seed, x, y)`,
  deterministic per map like the bush variants) — variety without extra sprites.
  Review 2026-12-20: the eight **Jackpotager vegetables** were redrawn the same
  way (feature-first designs, `graphics-lab/gen_veg2.gjs` round 2 — see the §9
  inventory note); the two tilted ones (mais, aubergine) are asymmetric, but the
  per-cell flip mechanism will NOT be extended to them (owner decision
  2026-12-21: no vegetable flipping).
- **Tall elements overflow into the tile above**: pixel sprites taller than the cell are
  bottom-anchored in their cell (walls **32×40**, bushes **24×36**), so their top sticks out
  over the upper tile; sprites ≤ cell height are centered. (See skew below.)
  Review 2026-12-19: bushes are drawn with a **1/4-cell lift** (`cell_sprite` lift
  parameter, 8 px) so their base sits a quarter cell above the bottom edge instead of
  on it — they read as sitting back on the tile. Their sprite base is cut along a
  circular arc (gen_bush.gjs `roundBase`) so it reads as a round ball with a dark
  under-rim. Consequence (accepted): row-0 bushes overlap the sky strip by ~12 px, like
  row-0 walls already do by 8 px.
- Sky strip (32 px tall, full 544 width): banded sky (3 flat color bands, optional 2×2
  checker dither), pixel sun, drifting cloud sprites (16–24 px wide), hills silhouette
  along the strip's bottom edge, 1 px darker edge between sky and water.
- Water margin (1 tile = 32 px around the board's left/right/bottom): a 32×32 water tile
  (deep-blue base + lighter wave speckles; 2-frame shimmer), with a 1 px
  foam/shore line on water cells adjacent to the board (full shore autotiling: §9.2) and a
  1 px dark frame around the board edge.

**Camera skew (slight 3/4 view), level 1/4.** The view is top-down but tilted just enough to
show the **front face of tall elements**: each tall sprite (wall, bush, mine, toggle base,
start pad, Toudou's base) is drawn as a top face plus a front face, **bottom-anchored in
its cell** — the front face is **1/4 of the tile height (8 px of 32)**, so a wall is a
32×40 sprite (32×32 top face over a 32×8 front face) whose top 8 px overflow into the tile
above; bushes are 24×36. This keeps the framebuffer at 544×416 and the grid pixel-aligned:
**no global affine transform** (it would shimmer/blur pixels). Flat elements (grass, cut
grass, arrows, coins, flowers, tufts) stay flat and centered. Front faces use a darker shade
of the top color with a 1 px darker bottom edge; tall sprites may add a 1–2 px cast shadow
on the tile's bottom/right rows. `sprites-pixel/autotile/wall-fill.px` (+ `wall-front.px`)
fix the look: stone top with staggered brick joints and bevel highlight, dark overhang
line, darker dithered brick front face (composed into the `tile-wall-blobNN` variants, §9.2).

**Authoring pipeline (text-first pixel art).**

- Sprites are authored as **`.px` ASCII pixel maps** in `sprites-pixel/`: a `palette:`
  block (`<char> = #rrggbb | none`) then a `rows:` block of equal-length strings.
- `tools/px_pack.js` (gjs, run on change, output committed — no build step at deploy;
  a failed run never rewrites the pack: it is written atomically at the end and loudly
  flagged otherwise) shelf-packs every `.px` into **ONE atlas PNG** via
  `tools/png_lib.js` (M10: 8-bit indexed color PLTE+tRNS when it wins on encoded
  size, else RGBA; all five scanline filters per row, libpng heuristic; zlib deflate
  through `Gio.ZlibCompressor`) — no SVG intermediate, no inkscape, no temp files, no
  session bus needed — and writes `sprites-pixel-data.js`, which defines
  **`var SPRITES_ATLAS`** (the atlas `data:image/png;base64,…`) and **`var SPRITES`**
  (frames table name → `{x, y, w, h, t, b, bot}` — sizes plus the M12 slice 6
  opaque-range/per-column-bottom metadata §9.4 included, so no separate meta
  file: the pre-M10 `sprites-pixel-meta.js` was dropped in M10, its palette
  half had no readers and its sizes duplicate the frames table). PNG is
  lossless, decodes
  through the standard
  `Image` pipeline, and keeps the canvas untainted under `file://` (§8.2). This file
  is the **only** sprite map — no SVG fallback — so the renderer, the debug-sprites
  gallery and the DOM HUD icons all read `SPRITES`/`SPRITES_ATLAS` directly.
  Review 2026-12-19: the per-sprite `sprites-pixel/*.svg` intermediates were
  dropped (disposable). M10 2026-12-20: the header logo is sliced from
  `renderer.atlas` in the UI boot callback (`slice_header_logo` in
  `ange-gardien-ui.js`, canvas + `toDataURL`) — one shared atlas decode for the
  whole page. Verified
  pixel-identical to the old inkscape pack on all sprites (only fully-transparent
  pixels' RGB differs, alpha 0 both sides) and ~19% smaller (M7 measurement).
- The pure `.px` parse/serialize helpers live in `tools/px_lib.js`, loaded by both
  `tools/px_pack.js` and the gjs test suite — one parser, no duplication
  (`px_to_svg` survives there only for the graphics-lab scratch sheets).
- Palette discipline: ≤ 16 colors per sprite incl. one dark outline; shared meadow
  palette (sky blues, 4–5 grass greens, warm accents: carrot orange, coin gold, Toudou
  white/pink, halo gold); 1 px dark outline on characters/objects; 2-tone cel shading +
  highlight cluster; big eyes with a white shine pixel; pink cheek dots; sparse 2×2
  checker dithering for sky/shadow gradients AND for object texture (foliage, stone).
  Sprites respect the real form of the object (mine = spiky sea mine with horn contacts,
  toggle = base plate + lever switch, carrot = tapered root + ridges…). Tiles must repeat
  seamlessly (pattern period divides 32).

**Scope.**

- All sprites of §9 redrawn in pixel art (same names and frame counts; `tile-a`/`tile-b`
  alias to `tile-grass-blob46`), plus the
  sky-strip elements and a **5×7 pixel bitmap font** for all canvas text: authored as
  `sprites-pixel/font.px`, a 96×32 sheet of 5×7 glyphs in 6×8 cells (53 glyphs:
  A–Z, 0–9, punctuation, É È À Ç; white on transparent), packed like every sprite.
  The renderer blits glyph sub-rects from the atlas at integer scale (×2, ×3 for
  "Miam !"/"BOUM !"), tinting the sheet per color via a cached `source-in` offscreen
  canvas; lowercase maps to uppercase, accents to uppercase glyphs. Floating texts
  ("+10", "Coupé !") get a chunky offset shadow in `#5b4636`. No `fillText` remains
  on the canvas. Particles become 2×2 / 3×3 pixel squares/stars.
- Scope: `ange-gardien-render.js` (544×416 framebuffer, cell=32, origin (32,32), quantized
  motion, pixel font, smoothing off), `ange-gardien.css`, canvas attributes and the test
  pages; engine, generator, save, audio and UI logic unaffected.

**Pipeline check.** `debug-sprites.html` (all packed sprites in pixelated grids,
headless `#result`) verifies that every frame of the pack-time atlas loads and
draws at its native size; pixel-exactness of each atlas frame against its `.px`
source is covered by the gjs suite (`ange-gardien.test-png.js`).

**Acceptance criteria.** All sprites of §9 + sky strip + the 5×7 pixel font sheet packed
from `sprites-pixel/*.px` by `tools/px_pack.js` (the only packer — no SVG fallback remains,
§8.2); gjs suite green; chromium smokes green (index, test-render at 544×416 with the font
check `glyphs_empty=0`, test-ui#debug, debug-sprites); pixels sharp at
×1/×2/×3 and on hidpi (manual checklist).

### 9.2 Auto-tiling — M8 (done)

With real pixel tiles, a flat a/b checker plus full-cell sprites shows seams: cut-grass
blocks and wall clusters read as pasted squares instead of continuous ground/blocks.

- **Technique: 8-neighbour blob autotiling.** For each terrain cell, build a bitmask over
  N NE E SE S SW W NW (bit set = neighbour of the **same kind**), canonicalize the 256
  masks to the 47 blob variants, and draw sprite `tile-<kind>-<blobNN>` (kind = `grass`,
  `cut`, `wall`). The mask→variant mapping is a pure function `autotile_index(mask)` in
  a new shared `ange-gardien-autotile.js`, loaded by both the page and the gjs suite, so it
  is unit-tested (all 256 masks → canonical variant, N↔S / E↔W symmetry,
  determinism, every used variant has a packed sprite).
- **Kinds that autotile:** grass (vs. nothing — plain field), cut grass, walls (merge
  with wall neighbours: front/side shading only where the neighbour is not a wall, so
  wall clusters read as one continuous block with the 1/4 skew). Out-of-board neighbours
  count as "same kind" for grass (no artificial border; the 1 px frame of §9.1 stays)
  and as "different" for cut grass and walls (they show their edge at the board border).
  Review 2026-12-19: cut grass zones read as **recessed pits lit from the top** (the
  camera skew is in front of the objects): the far (N) rim shows grass stems
  overhanging the hole (`grass-fill` rows 0..1) above a deep shadow (3 px), the near
  (S) edge gets a 1 px lit lip, the E/W sides get no treatment; outer corners are
  2px-chamfered (transparent, the grass layer drawn under shows through) and inner
  junctions stay seamless. For grass a cut neighbour counts as the same field (no rim
  on the grass side). Walls get the same 2px chamfered rounded outer corners, and the
  every-other-tile darkening is applied to the grass layer only, so adjacent wall/cut
  cells keep identical brightness.
  Style review 2026-12-19: the cut art was redone as **« terre » (soil)** — prototypes
  in graphics-lab/gen_cut.gjs (tonte/terre/fosse, user picked terre): brown pebbly
  soil floor with root strands, jagged grass roots overhanging the N rim above a soil
  shadow band, lit soil lip on the S edge, E/W sides still untreated, same 3px chamfer
  corners. Primitives repainted procedurally via `CUT_EMIT=terre`; the N-edge test
  assertions were updated for the jagged roots.
  Style review 2026-12-19 (bis): « terre » was then redone as **« lisière »** (grass
  edge around bare soil, `CUT_EMIT=lisiere`): the N rim keeps its jagged grass roots,
  and the S/W/E edges get grass fringes too, so every side of a cut zone reads as a
  grass edge around bare dirt. Outer corners are rounded over an **8×8 region**
  instead of the old 3px chamfer; inner junctions stay seamless with a grass tuft at
  the corner point. Cut corner regions in `tools/px_pack.js compose_variant` are 8×8 at
  (0,0),(24,0),(24,24),(0,24) — wall corners stay 4×4 at the tile extremes.
  Style review 2026-12-19 (ter): lisière revised for a **recessed look** (the grass
  around is a dense floor elevated above the soil; camera from the south): the S rim
  carries **no shadow strip** (jagged blades at the outer rows meet the dirt
  directly), the W/E rims carry a **single 1px SOIL.dark shadow line**, and the N rim
  keeps its deep shadow band. Outer corners use a pure arc model in the 8×8 region
  (local frame, arc centre (8,8), dirt inside d8≤3.2): the shadow band **hugs the
  arc** — 1px at the W/E tangency, deepening toward N on far corners, tapering to 0
  toward S on near corners — grass blades wrap outside the band and the field shows
  through (null) beyond, so no brown pixel ever floats outside the rounded
  silhouette. Inner junctions keep a grass tuft poking in from the diagonal grass
  cell at **all four** corner orientations (2026-12-19 fix: `gen_cut.gjs innerBuild`
  used to mirror only the test coords, leaving the NE/SE/SW primitives empty and
  collapsing 27 cut variants into 11 identical-art groups; regression-tested in
  `ange-gardien.test-autotile.js`).
- **Variant tilesets are generated, still .px.** The 47 variants per kind are composed by
  the packer (`tools/px_pack.js` gains an autotile generator) from a small set of authored
  primitives — fill, N/E/S/W edge, 4 outer corners, 4 inner corners — each primitive a
  32×32 `.px`; the composed variants are written as ordinary `sprites-pixel/*.px` files,
  so any variant can still be hand-tuned and diffed.
- **Renderer:** the board layer computes the mask per cell from `map.cells` plus dynamic
  state (wall up/down after a toggle, cut grass) and redraws the changed cell **and its
  8 neighbours** (a toggle flips masks around it). Sprite lookup stays name-based; no
  draw-time cost. Board layer rebuild on map load / toggle / cut-grass change. Terrain,
  objects and placed items are drawn in **one row-major pass**: tall sprites overflow
  into the cell above and lower rows are nearer the viewer, so a wall one tile below a
  bush draws over it (review 2026-12-19: bushes above a wall read behind it). Cut/wall
  cells draw the grass variant underneath (`autotile_cell_mask(..., 'grass')`) so the
  chamfered corners show grass; the darkening overlay lands on the grass layer only.
- **Generated tilesets and kind mapping:** `wall` = raised wall, `cut` = cut grass
  (including a carrot or a bush growing on cut grass, CELL_CARROT_CUT /
  CELL_BUSH_CUT — the engine's canonical
  `is_cut_cell` predicate), `grass` = everything else (lowered walls and all objects sit on the field). Primitives
  live in `sprites-pixel/autotile/<kind>-{fill,n,e,s,w,oXX,iXX}.px` (32×32) plus
  `wall-front.px` (32×8 front-face middle strip, wrap-periodic in x) and
  `wall-frontw.px` / `wall-fronte.px` (32×8 rounded front end caps; wall variants are
  32×40 and merge the front face away when the S neighbour is a wall); the packer
  deterministically writes the composed `sprites-pixel/tile-<kind>-blobNN.px` variants on
  every run (outer-corner primitives clear their 4×4 square first, so chamfer pixels
  composite to transparent).
  Post-review 2026-12-19: wall outer corners are 2px-chamfered (rounded), cut edges are
  recessed inner-wall shading with 2px-chamfered outer corners, and
  `autotile_cell_mask` counts cut neighbours as same-field for grass.
  Border review 2026-12-19 (F1): for **walls and cut** an outer corner applies only
  when **both** adjacent cardinals are open — with exactly one open, the open side's
  full-length edge runs straight through the junction (seamless clusters/zones, no
  chamfer notches or pinched waists); grass keeps the M8 rule. The wall front face is
  the wrap-periodic middle
  strip plus the rounded end caps on open W/E sides only, so adjacent walls merge without
  a seam and open ends read as vertical rounded edges continuing the top face (the caps'
  bottom rim notches stay transparent, showing the grass layer under). The top-face south
  chamfer notches are filled with the rounded-edge surface (continuous silhouette); the
  north corners keep their grass notches. The top-face fill texture is not wrap-periodic,
  so a faint pattern discontinuity remains at junctions (accepted).
- **Acceptance criteria:** gjs tests green (mask canonicalization, symmetry, sprite
  presence); chromium smokes green (test-render checksum; `debug-sprites.html` sprite grid
  sharpness); manual look-check at ×2.

### 9.3 Complete animations — M11 + M11b + M12 slice 1 (Toudou 2026-12-20, pickups/FX 2026-12-21, ambient + wall dust 2026-12-21)

Sprites were static (plus Toudou's basic frame strips); M11 makes every
sprite fully animated, all frames authored as `.px` at native size and driven by
the `ANIMS` system — frame swaps only, no sub-pixel scaling (a scale effect is
replaced by pre-made frames, keeping pixels sharp; §9.1).

**Done (2026-12-20, owner scope decision: Toudou only):** the `ANIMS` data
module (`ange-gardien-anims.js` — `ANIMS = { name: { frames, fps, loop, dirs? } }`
+ `anim_frames` / `anim_frame` / `anim_duration` pure helpers; it did not exist
before, the ad-hoc animator was migrated onto it) and the full Toudou set
(26 new frames; 38 ANIMS frame slots — the land one-shot aliases the hop
landing frame `toudou-air-f4`):

- **Toudou:** idle ×2 (breathing), blink, anticipation lean, **running/hop cycle ×4**
  per direction (ear flop, body stretch mid-air — the 4 frames map to the
  quarters of the kept procedural hop arc, owner decision: arc + frame cycle,
  not baked frames), land frame (squash — the run-end one-shot reuses the hop
  cycle's landing frame `toudou-air-f4`, no duplicate file) + dust-puff
  particles, turn tick (arrow turns and bush bounces), eat ×2, dizzy ×3
  (X / plus / ring eyes), win/celebrate ×3 (jump stretch + land squash over the
  kept procedural win pulse), poof ×5 (surprised → big cloud → two
  interpolated shrinking poses → small dissipating cloud; slice 10 inserted
  f3/f4 between the original cloud endpoints, extending the shrink rather than
  adding a tail; the cloud plays where Toudou stood while the engine has already
  moved him back to the start).
- **Directions (owner decision 2026-12-20):** the new one-shots (anticipate,
  turn, eat, poof) and the idle/dizzy/win extra frames are FRONT-view only;
  the hop cycle keeps its per-direction frames (`-up` back view, `-right`/
  `-left` 3/4 views, left = mirror of right).
- **Frame naming:** the unsuffixed sprite is frame 1 of its family, extra
  frames take `-f2`/`-f3`/`-f4`/`-f5`; dir suffix comes before the frame suffix
  (`toudou-air-up-f2`). Authoring source of truth: `graphics-lab/gen_toudou.gjs`
  (37 unique frames, seal-checked; 38 ANIMS frame slots — the land one-shot
  aliases `toudou-air-f4`; `TOUDOU_EMIT=1` emits).
- **Revision 2026-12-22 (owner, M12 slice 8): the landing squash is deepened.**
  `toudou-air-f4` (all 4 directions, aliased by `toudou_land`) and
  `toudou-win-f3` now use a dedicated `land` body mode in `gen_toudou.gjs` —
  wider + one row flatter than the old `squash` (white rows 18-20, legs
  splayed wider, back-view tail tucked 1 row higher to keep peeking through
  the bottom outline) — and the `flop` ears are pressed flat: a single wide
  splayed row (3 cells, spread 1px further out) instead of the old 2-row
  droop, pink kept on the right column of both ears (M7 quirk). The
  anticipate crouch keeps the old `squash` mode (unchanged). Re-emitted via
  `TOUDOU_EMIT=1` + `tools/px_pack.js`; pinned semantically in
  `ange-gardien.test-anims.js` (ears pressed down, body wider, front views
  overall flatter vs idle) + zoomed headless before/after probes.
- **Revision 2026-12-22 (owner, M12 slice 10): two interpolated poof shrink
  frames.** `toudou_poof` grows from 3 to 5 frames — `toudou-poof-f3` and
  `toudou-poof-f4` are generated at `t=1/3` and `t=2/3` between the original
  big cloud (f2) and small dissipating cloud (now f5), with lobe centers and
  radii linearly interpolated by `dPoofCloud(t)` in `gen_toudou.gjs`
  (seal-checked). The wisp/specks tail is removed: at the kept 10 fps,
  **duration 300 → 500 ms** now extends the round-blob shrink itself. The
  endpoint pixels are preserved (f2 unchanged; original f3 moved to f5).
  Re-emitted + re-packed (255 sprites); `ange-gardien.test-anims.js` pins the
  frame order and monotonically decreasing cloud area, and the poof-clear test
  derives its timing from `anim_duration`; verified with a ×6 headless probe
  of all five frames (`probe-poof.png`, temporary).
- **Done (2026-12-21, M11b, owner scope: pickups/FX):** world-FX animator
  backbone (`play_fx` one-shots driven by ANIMS, expiry via `anim_duration`,
  two-pass z-order — ground FX under Toudou, energy bursts over, the layer
  declared per anim via ANIMS `layer` metadata) and the
  frames: coin spin ×4 (6 fps, owner-tuned), pickup sparkle ×4 (f2 aliases
  `star.px`), carrot pop ×3 (derived from `carrot.px`, mirrors on
  `carrot_flipped` cells), vegetable golden burst ×4 (expanding ring), katana
  slash arc ×3, mine explosion ×3, armed-mine blink ×2 (aliases `mine.px` —
  identical geometry, zero new frames), toggle throw ×3 (f3 = exact mirror),
  arrow pop-in/shrink ×2 (share `arrow-small`, entity-clocked — they replace
  the placed arrow's draw at its hovered position — rotate per direction via
  `sprite_rot`), win confetti ×2 (particle burst kept); floating texts rise in
  discrete 2px steps every 60 ms. Wall dust removed in M11b (owner decision),
  replaced by particles in M12 slice 1 (below). Authoring: `graphics-lab/gen_fx.gjs` +
  `gen_coin_spin.gjs` (`FX_EMIT=1` / `COIN_SPIN_EMIT=1`), contact-sheet review
  per slice; the generator ↔ ANIMS ↔ `.px` correspondence test covers every
  family pixel-exact.
- **Done (2026-12-21, M12 slice 1, owner decisions): ambient frames + wall
  dust.** The previously deferred ambient set landed, authored in
  `graphics-lab/gen_ambient.gjs` (`AMBIENT_EMIT=1`) — every derived frame is
  DERIVED from the committed M7 f1 sprite (shear/pixel ops, so the geometry
  cannot drift):
  - **Tufts/flowers sway on the plain grass cells ONLY** (owner revision
    2026-12-21: an earlier same-day decision had also placed them on the
    island fringe leaning over the water — removed). Deterministic per map
    seed, ~23% of empty coin-free cells (tuft share doubled on owner request
    2026-12-21), integer in-cell offsets, per-decoration clock offset.
    (Thermos review 2026-12-21: the per-frame cell re-check was dead logic —
    no mid-run mutation can make a decorated cell non-EMPTY — removed.) The **tuft sway is 4 frames** (owner request
    2026-12-21): `tuft-f4` tips-only right lean, `tuft-f2` full right lean,
    `tuft-f3` full left lean, played as [f1, f4, f2, f3] — a gust that leans
    in progressively and whips back through center. The tuft **palette was
    lightened then toned down a notch** (owner requests 2026-12-21: the M7
    greens blended into the grass, the first lightening overshot; final body
    #94e183, tips #c6eea9, base #4a9c38) and the **blades shortened by 2
    rows** (owner request 2026-12-21, base row unchanged; the generator's
    shear ranges derive from the content top so the sway follows the new
    geometry) — the derived sway frames re-derive from the re-drawn
    tuft.px. Flowers keep their
    2-frame sway. ANIMS `ambient_tuft` / `ambient_flower_1` /
    `ambient_flower_2`, entity-clocked loops drawn directly in draw() like
    the coin spins.
  - **Clouds — four sprites, one fixed sprite per drifting cloud** (menu
    screens; owner decision 2026-12-21, clarified same day: "static" meant
    each cloud KEEPS its sprite — no frame anim — while the clouds DRIFT as
    before; an intermediate same-day version had removed the drift too).
    All four procedural sprites are kept and each drives one cloud
    (`CLOUD_SPRITES` in render-bg.js; the correspondence test covers their
    frames through that list since they left ANIMS). REGENERATED PROCEDURALLY
    in `gen_ambient.gjs` after web research: union of overlapping circles cut
    flat at a baseline; shading revisited after a second research pass —
    light from the UPPER LEFT, shadow under each bump and on the lower-right
    (smooth global gradient + under-bump boost), one checkerboard-dithered
    transition band, deepest tone on the base row. Two mechanical silhouette
    checks fail loudly while tuning: every opaque pixel must be SUPPORTED
    from below (no ledges/floating drips) and no horizontally ISOLATED
    pixels (no 1px antennas/notches).
  - **Sun 2-frame ray shimmer** (menu screens): the detached orthogonal ray
    tips blink out while diagonal tips light up (`ambient_sun`).
  - **Roaming butterfly** (M12 slice 13, owner request 2026-12-22, rev 2 same
    day: slower flight, slower rest flap, tile-only landings; rev 3 same day:
    resting time x4): a small
    minimalist butterfly (9x7, two frames authored in
    `graphics-lab/gen_butterfly.gjs`, `BUTTERFLY_EMIT=1` — lavender wings,
    dark body, outline-less with connectivity + horizontal-symmetry hygiene
    checks) roams the game screen as a pure decoration —
    `ange-gardien-render-butterfly.js` (`update_butterfly` advanced once per
    frame from `Renderer.frame` on the game screen only, `draw_butterfly`
    presentational, drawn over the board scene under the particles). Two
    states on ONE phase accumulator with carried overshoot (the title-stroll
    pattern, injectable rng): FLY darts to random targets at 60 px/s (rev 2:
    slowed from 100; linear glide + perpendicular sine wobble running an
    integer number of cycles per leg, so the path never jumps at leg
    boundaries; a target is always at least 40 px away — an outward aim at
    an edge retries the opposite direction), REST stops moving entirely
    (3.6–10.8 s — rev 3: resting time x4, was 0.9–2.7 s). ONE shared flap cycle at two speeds — ANIMS
    `ambient_butterfly_fly` (14 fps, fast flutter) /
    `ambient_butterfly_rest` (1 fps, slow open/close — rev 2: slowed from
    2). **Landing rule (rev 2, owner request: « butterflies can fly over the
    water, but should only land in the tiles of the game »)**: the rest
    decision is rolled at the leg START (`butterfly_start_leg` rolls
    `legRests` first, 35 % chance) — a rest leg targets the LANDING bounds
    (the board tiles inset 6 px, derived from the loaded map, clamped to the
    roam bounds), a plain flight leg targets the whole roam area (water
    allowed); the initial perch is on the tiles too. Roam bounds: the whole
    framebuffer EXCEPT the HUD row. Reduced motion: no roam — it stands at
    `BUTTERFLY_HOME` (on the tiles) on the flap cycle's first frame
    (standing invariant). gjs coverage in `ange-gardien.test-butterfly.js`
    plus the generator correspondence in `ange-gardien.test-anims.js`.
  - **Wall dust particles**: when the toggle is thrown, small soft dust motes
    (cream/tan circles, low speed, short life) spawn at every FLIPPING WALL
    CELL — walls only, nothing at the toggle plate, which keeps its throw
    anim (owner decision 2026-12-21, with same-day revisions: around the base
    radially away, smaller + more motes, ring around the base, then final
    correction — the base IS the square tile the wall sits on: motes spawn
    uniformly on the tile's square perimeter, ALL FOUR edges, so the puff
    surrounds the tile completely — top-edge motes read on the wall's face
    since the sprite rises above the tile — and drift radially away from the
    tile center with a slight rise; 10 motes per wall). Reduced motion caps
    the puff like `burst` does.
  - All ambient loops collapse to their first frame under
    `prefers-reduced-motion` (the standing invariant).
- **Data:** `debug-sprites.html` plays every ANIMS entry in a loop.
- **Invariants:** `prefers-reduced-motion` collapses every animation to its first frame
  (existing mechanism, unchanged); all positions integer; smoothing off.
- **Exit criteria (met for M11 + M11b):** gjs suite asserts every ANIMS
  frame exists in the packed data with matching sizes
  (`ange-gardien.test-anims.js`), and the generator ↔ ANIMS ↔ `.px`
  correspondence test is bidirectional (every ANIMS slot is generator-checked
  or a declared alias; every generated frame is referenced by ANIMS);
  chromium smokes green (debug-sprites plays
  all anims, RESULT counts, test-ui#debug samples the animator states:
  anticipate/turn/eat in run, land+win on the win path, poof visual on fail);
  visual look-check via the graphics-lab contact sheet. A manual playtest
  feel-check remains open.
- **Post-review 2026-12-20 (thermos double review):** one-shot lifetimes are
  DERIVED from `ANIMS` via `anim_duration()` (no second timing table); the
  animator clocks advance in `frame()` BEFORE engine events (a one-shot started
  this frame is drawn at t=0); the final carrot's eat one-shot chains into win
  via `animThen` instead of being discarded by the same-batch `won` event; the
  poof cloud plays at Toudou's last DRAWN position (mid-glide STOP); the
  debug-sprites player loops one-shots (`t % anim_duration`); gjs coverage of
  the animator state machine lives in `ange-gardien.test-render.js`.
- **Post-review 2026-12-21 (thermos double review of M11b):** arrow pop/shrink
  are ENTITY-clocked (the renderer's `arrowFx` list) and REPLACE the placed
  arrow's draw at its hovered position (same lift/bob/rotation — no more
  double-drawn arrow at the cell center); shrink plays on EVERY removal path
  (click, right-click, katana swap, consumed mid-run); the toggle throw
  SUPPRESSES the baked toggle sprite while it plays (`play_fx` `cell` option +
  `fx_active_at`; expiry re-marks the board dirty) so old and new states never
  composite through each other's transparency; world FX age AFTER draw
  (UI-created FX get their t=0 frame instead of being pre-aged); poof/launch
  drop pre-batch world FX (batch-boundary invalidation) while keeping
  same-batch FX (the mine_boom of a [mine_boom, poof] batch); `play_fx`
  rejects looping anims and takes its z-layer from ANIMS `layer` metadata;
  the FX correspondence test is bidirectional with a mine/mine-armed
  alpha-mask invariant; the sprite generators share `graphics-lab/gen_shared.js`
  and ONE `fxManifest` (contact sheet + emission + test), with bounds-checked
  blits and wrapped true-size strips; the audio mixer uses per-voice gain
  buses (solo/mute apply immediately, even to already-sounding notes).
  debug-audio.html draws each context as a fixed pixels-per-beat piano roll
  (160 px/beat) inside a horizontal scroller, so the shortest notes keep
  usable width and unclipped labels, with self-checks that measure rendered
  note widths (thermos review 2026-12-22).
- **Post-review 2026-12-21 (thermos follow-up):** one-shot expiry now derives
  from the ANIMS `loop` flag itself (the `TOUDOU_ONESHOTS` registry is gone);
  `td.anim` holds full ANIMS keys (no `'toudou_' + state` reconstruction);
  ALL poof effects (cloud, burst, text) play at the last drawn position; the
  hop arc picks its frames via `anim_frame_phase`; `anim_duration(name,
  dirName)` is dir-aware; the generator defines each hop pose once and expands
  it per direction (`dirRows`); and `ange-gardien.test-anims.js` checks the
  generator ↔ ANIMS ↔ `.px` correspondence pixel-exact (Toudou family tests
  moved there from `test-autotile.js`, derived from ANIMS instead of
  hardcoded family tables).
- **M12 slice 2 — calm pond water (owner request 2026-12-21):** the water is
  redone as a calm pond with dense small wavelets reflecting the sun, after
  web research (technique consensus: Slynyrd Pixelblog #10 « Water in
  Motion », Wolthera « Animating Water Tiles », pixel-editor « Rendering
  8-Bit Pixel Water » — short HORIZONTAL dashes only; calm water = dense
  low-contrast dashes in close tones; sun reflection = a glitter path of
  broken near-white dashes in a column under the sun, widening with
  distance from the horizon; animation = slow drift + highlights alternating
  over a multi-phase loop). Implementation: `bake_pond_water` (render-bg.js)
  bakes loose horizontal ripple rows (2–5 px crest dashes, 1–4 px gaps, rows
  every 3–5 px, 25 % darker trough 1 px below; palette `W_BASE #3f8fd2`,
  `W_DEEP #3584c8`, `W_CREST #4f9cda`, `W_CREST_HI #5aa8e0`) into the baked
  bg on both menu and in-level screens; the per-frame animation is
  `waterGlints` — pure generators `gen_glitter_column` (menu: column under
  the sun, half-width 4 px at the horizon → 34 px at the bottom) and
  `gen_ambient_glints` (sparse glints on the open water, exclusion envelope
  so they never paint over the board/fringe/cliff/deck; in-level has NO
  column since no sun is visible there — owner-visible choice, reversible)
  — drawn in `draw()` as 3 phase sets turning every ~380 ms (one set shines
  `W_GLINT #d8f0ff` / rare `W_GLINT_HI #ffffff`, the next glows dim
  `W_GLINT_DIM #6cbce8`, the last rests) with a gentle ±1 px sinusoidal
  drift; reduced motion holds the first frame (standing invariant). The old
  M9 2-frame `shimmer` speckles and the in-level swaying `waterDashes` are
  removed. gjs coverage in `ange-gardien.test-render-fx.js` (bake geometry +
  determinism, column envelope/widening, ambient density/exclusion, draw
  phase turning + reduced motion); `render-bg.js` is load-time DOM-free so
  the gjs scope loads it for these tests.
  **Thermos review 2026-12-21:** the jittered ambient dashes are clamped
  inside their region AND the framebuffer (`gen_ambient_glints` — the raw
  jitter could emit out-of-frame glints, e.g. y=384 on a 384 px canvas),
  and the ±1 px draw-time drift is clamped so an edge glint never leaves
  the framebuffer (tested).
  **Revision 2026-12-21 (owner: « the animation is too sudden » + « ripple
  rows too regular, aligned on the same lines »):** the glints no longer
  switch in lockstep 3-set ticks — each glint runs its OWN ~3.1 s
  brighten/dim cycle (`water_glint_level(t, ph)`, pure, render.js),
  quantized to 5 on-palette steps `W_GLINT_STEPS` (hidden → `#6cbce8` →
  `#a5d8f2` → `#d8f0ff` → `#ffffff`); since frame dt is capped at 100 ms
  and |ds/dt| ≤ 1/500 per ms, a glint changes AT MOST ONE palette step per
  drawn frame (tested) — a true fade that never leaves the palette. The
  baked ripple rows gained ±1 px per-dash vertical jitter, 2–5 px row
  spacing and run-breaking gaps (runs of 2–4 dashes) so no continuous ruled
  lines form (tested via distinct-y spread). Reduced motion holds the t=0
  frame (standing invariant).
- **M12 slice 5 — procedural grass field:** the plain field used to be the
  hand-authored `grass-fill.px` speckle (a visibly repeating ~7 px diagonal
  motif stamped on every cell). Hybrid approach, same architecture as the
  calm pond: the autotile grass blobs keep ONLY their rims toward walls/cut
  (`grass-fill.px` is now transparent; the edge/corner primitives were
  already rim-only) and the field interior is baked once per map by
  `bake_grass_field` (render-bg.js) into a board-sized offscreen canvas
  (`build_grass_field`, called from `set_map`), blitted as ONE flat ground
  layer at the top of `redraw_board` (the ground is the bottom of the
  z-stack, so the row-major occlusion order is preserved). Base tones form
  large dithered patches driven by fBm value noise (3 octaves, lattice cells
  96/48/24 px — The Book of Shaders §13, Inigo Quilez « fbm »; aperiodic),
  with detail passes whose density and tone follow the same patch noise:
  1px speckle dots (jittered 2px grid), horizontal clump-shadow dashes 2–4px
  (jittered 7px grid, `GRASS_DEEP` in shade pockets else `GRASS_SHADE`),
  blade dashes on a sparse jittered 5px grid (kept sparse so they don't
  fight the M7 checkerboard counting aid) and tiny baked tuft fans (3px
  center blade + two 2px side blades, jittered 11px grid). Palette: nine
  greens (`GRASS_LADDER` dark→light `#438935 #4a9739 #51a53c #56ad41 #5cb544
  #65bd4c #6ec653 #79ce5a #85d561`, compressed 25 % toward the base green,
  the four dark tones a further 15 % — revision slice 9 below; authored
  sprites (.px fringe, decor) keep their original hex values, the grass rims
  share the field's dark tones via `gen_grass.gjs` `TONES`, only the
  procedural field uses the ladder), patch thresholds ±0.55 with
  the dither probability capped at 0.75 (patch centers keep ≥25 % base
  pixels), and a per-pixel tonal-jitter grain along the ladder (stateless
  `grass_hash2`, mixed one/two-step jumps: 6 % two + 12 % one each way,
  64 % unchanged). Deterministic per map seed (`make_rng(seed ^ 0x6a55)`):
  a given map always grows the same field (poof/STOP retry, URL #seed), a
  new seed (reroll, next attempt) bakes a fresh one. The M7 every-other-tile
  darkening counting aid is untouched. `wall-down.px` (A17) blends 50 %
  with the constant `WALL_DOWN_GRASS_TONE` in `tools/px_pack.js` (must equal
  `GRASS_BASE`; guarded by the gjs suite) and rounds its south corners too
  (mirror of the north chamfer: bottom row 2px notch, row above 1px notch).
  The grass-* primitives are generated by `graphics-lab/gen_grass.gjs`
  (darker grass-like rim, transparent parts kept, 1px halftone transition
  with the transparent part; idempotent re-runs — run `GRASS_EMIT=1 gjs
  graphics-lab/gen_grass.gjs` then `gjs tools/px_pack.js`); the cut-zone
  lisière (tile-cut-*) keeps its authored style. gjs coverage:
  `ange-gardien.test-render-fx.js` (baker invariants — region bounds,
  on-palette, full coverage, blade geometry, grain, patch coherence,
  determinism — plus the `set_map` → bake → `redraw_board` wiring) and
  `ange-gardien.test-autotile.js` (rim-only grass blobs across all 47
  variants, wall-down blend tone + corner radius, gen_grass.gjs output
  correspondence). Technique references: Slynyrd Pixelblog « Top Down
  Tiles » parts 1–2, Stardew-style tileset guides, 80.lv « Building
  procedural 2D grass ».
  Revision 2026-12-22 (owner, M12 slice 9, « lighten a bit the dark grass
  blobs » — confirmed to mean the fbm shade patches): the four dark ladder
  tones compressed a further 0.85 toward `GRASS_BASE` (`#3f8132`→`#438935`,
  `#479237`→`#4a9739`, `#4fa23b`→`#51a53c`, `#55ab40`→`#56ad41`, Math.round
  per channel) — shade patches, clump-shadow dashes, dark speckle, dark
  blade dashes and dark grain steps all read from these; the grass rims
  follow via `gen_grass.gjs` `TONES` (re-emitted `GRASS_EMIT=1` + re-pack,
  correspondence test green). Chosen from a ×4 headless probe comparing
  k=1.00/0.85/0.70 on the same region (`probe-grass.png`, temporary);
  0.85 = « a bit », 0.70 available if the owner wants more.
- **M12 slice 3 — bush hit: shake + ejected leaves (owner request
  2026-12-21):** when Toudou bounces on a bush, the HIT bush shakes and
  ejects leaves that flutter slowly down to the tile ground, rest, then fade
  out. The engine's `bounce` event now carries the hit bush cell
  (`bush: {x, y}`). The shake is entity-clocked (`bushFx` list, like the
  arrow one-shots): `bush_shake_dx(t)` (pure, tested) is a ±3 px oscillation
  damping linearly to 0 over `BUSH_SHAKE_MS` (350 ms); while it plays,
  `redraw_board` draws the bush ITSELF at its row-major position with the
  entry's current integer offset (`bushFx[].dx`, overflow strip recorded
  with the same offset) and `update_fx_anims` re-marks the board dirty
  whenever that offset changes, so the bake stays current; expiry re-marks
  the board dirty so the bush is baked back at rest (same hand-back as the
  toggle throw).
  **Thermos review 2026-12-21 (occlusion fix):** the first implementation
  suppressed the bake and re-drew the full sprite per-frame in `draw()`
  AFTER Toudou and every overflow strip — a bush above Toudou covered him
  and vertically adjacent bushes reversed their row-major order for the
  350 ms shake. Baking the shake keeps the canonical z-order. The same
  review made the shakes attempt-scoped: a katana cut cancels the shake on
  the cut cell (the bush is gone — no ghost on the now-empty cell), and
  launch/poof drop every shake (the engine restored the map). The leaves
  are a new `leaf` particle shape (`leaf_burst`, 10 leaves, reduced motion
  3): ejected up/out, slow flutter fall (gravity 0.0004 capped at terminal
  velocity 0.045 px/ms + horizontal sway), land exactly on the cell bottom
  edge, rest 400–700 ms, then a 200 ms fade-out; drawn as a small rotating
  ellipse with a dark rim (`LEAF_RIM`) so it reads against bush and grass —
  in flight only: landed leaves rest FLAT and reduced motion never rotates
  (thermos review 2026-12-21) — the first bush-green palette was invisible
  in the visual check and was
  replaced by light-catching yellow-greens/creams. Replaces the old generic
  4-particle burst at Toudou's cell. Reduced motion: no shake, fewer
  leaves, no sway. gjs coverage in `ange-gardien.test-render-fx.js` (shake
  lifecycle + expiry re-bake, shake curve, bounce wiring incl. reduced
  motion, full leaf physics driven through `draw()`) and
  `ange-gardien.test-run.js` (bounce carries the bush cell).
  **Revision 2026-12-21 (owner tweaks):** leaf colors are the BUSH palette
  itself (shared by all four bush .px variants: `#58b368`, `#6cc47a`,
  `#a5e3ae`, `#3f7d46`) with the rim in the bush's own outline color
  (`#2e4a26`); `bush_fx` marks the board dirty at shake START (previously
  the baked bush stayed visible behind the shaking sprite — the suppression
  only applied on the next rebuild, which never came); the leaf fade alpha
  is clamped to [0,1] (during the rest `1 - fade` exceeds 1 and canvas
  IGNORES out-of-range globalAlpha assignments, leaving leaves at a
  previous particle's alpha); each leaf gets its own groundY (up to 12 px
  above the cell bottom) and a tighter horizontal drift (vx ±0.015, spawn
  ±8 px, sway 0.02), so landed leaves form a loose cluster around the bush
  base instead of a single far-stretching row. **Revision 2026-12-21
  (owner): the same leaf burst now fires when a bush is CUT** — the katana
  branch of the fx handler spawns `leaf_burst` per cut cell (`ev.katana.cut`
  contains only bush cells, an engine invariant, so no engine change was
  needed); no shake on a cut (the bush is gone). Verified by gjs
  (cut-bush leaves test) and headless captures of a 3-bush vertical cut
  (slash arcs + "COUPÉ !" + leaves ejecting, drifting, spreading).
- **M12 slice 4 — jump over the edge (owner request 2026-12-21, revised same
  day):** when Toudou walks over ANY edge he visibly jumps. Over a WATER
  edge (top/left/right) he plunges: `start_plunge` begins an entity-clocked
  sequence from his LAST DRAWN position (mid-glide rule) to an impact point
  28 px beyond the edge cell center (~12 px into the open-water margin,
  past the top edge's grass fringe; revised again same day: 36 px — the
  geometric maximum without screen-border clipping, Toudou sprites are
  24x24 so the sprite exactly touches the border at impact). `plunge_pos(t)` (pure, tested) is a
  LINEAR glide (constant speed — the ease-in "slowed down" at takeoff) +
  a 10 px hop arc over `PLUNGE_HOP_MS` (200 ms, revised from 260 — "feels
  too slow"), then a 14 px sink over `PLUNGE_SINK_MS` (150 ms, from 180) whose fade is DELAYED (full alpha for the
  first 35% — the splash covers the impact; "fades too early"), then gone.
  At impact `splash` fires once:
  14 droplets fanning upward + one expanding surface ring (new `ring`
  particle shape, flattened ellipse); reduced motion: 5 droplets, no ring,
  no arc. Revision 2026-12-21 (owner): droplets smaller (size 0.8–1.8 with
  a 0.35 radius floor via the optional `radd` field, below the shared 1px
  default) and colored straight from the pond palette — `SPLASH_COLORS`
  references `W_BASE` + `W_GLINT_STEPS` (no duplicated hex), ring color
  `W_GLINT_STEPS[3]`. Over
  the SOUTH edge (cliff + deep-water strip + HUD deck) he jumps down and
  disappears BEHIND the deck: draw() clips him at `DECK_TOP_Y`
  (RENDER_H - 16, the deck band top), no splash, gone right after the hop.
  The poof event of the same engine batch DEFERS its reappear visuals
  (`pendingPoof`; the resync/dirty parts still apply immediately) until
  the sequence ends (`PLUNGE_BEAT_MS` 140 ms later, from 260 — dead time
  staring at empty water), then he poofs back at
  the start cell as usual — the poof visuals are factored into
  `poof_visual(px, py)`. draw() overrides Toudou's position/alpha from the
  plunge clock (mid-air hop pose) and skips him entirely once sunk/gone.
  The halo is skipped whenever it would clip at the screen top (the impact
  point sits exactly at the border).
  **Thermos review 2026-12-21 (lifecycle fixes):** the plunge and its
  deferred poof are ATTEMPT-scoped — a relaunch during the jump (the engine
  is already back in `placing`) cancels the old sequence instead of letting
  it inject a stale poof into the new run; a zero-clock `[off_grid, lost]`
  batch (NO poof event) marks the plunge final, so Toudou stays sunk
  (`toudouHidden`, draw() skips him) instead of reappearing inland from the
  stale interpolation pair; and under reduced motion the splash fires WITH
  the impact at t=0 (plunge_pos jumps straight to the impact point — the
  old code fired it 200 ms later, visibly desynchronized). All three paths
  are covered by regression tests in `ange-gardien.test-render-fx.js`.
  **Poof smoke revision 2026-12-21 (owner):** the poof particles are a new
  `smoke` shape via `smoke_burst` (used by `poof_visual` and the forfeit
  path; the radial `burst` is untouched for confetti/coins/landing): very
  low initial velocity (vx ±0.01, vy −0.008..−0.018), the upward drift
  DECELERATES to exactly 0 (grav +0.00002, vy clamped at 0 so puffs never
  sink back) — just a few pixels of rise (≈2–8px) — plus horizontal sway,
  and puffs that GROW (0.7→1.2× size) as they drift while fading out over
  700–1200 ms. Revised same day (owner: "just a few pixels upwards"): the
  first version had buoyancy (grav −0.00001, rise capped at 0.06 px/ms)
  and floated 30–50px away. Reduced motion: 6 puffs, no sway. The poof
  cloud sprite anim (`toudou_poof`) is unchanged.
  **Poof smoke count revision 2026-12-22 (owner):** runtime smoke is reduced
  from 26 to 12 puffs per poof (reduced motion 6 → 3), keeping the cloud
  readable without changing its physics. The four baked cloud dots and the
  slice-10 five-frame, 500 ms interpolated sprite animation are untouched.
  **Float texts 1x (owner request 2026-12-21):** `float_text` defaults to
  scale 1 (was 2) and the explicit 3x on « Miam ! » / « BOUM ! » is
  removed — all floating texts (« Miam ! », « Poof ! », « BOUM ! »,
  « Coupé ! », coin values…) render at 1x; an explicit scale argument is
  still honored.

### 9.4 Map cast shadows — M12 slice 6

- **Light model.** Due **top of the screen, no lateral drift** — the direction
  the art establishes (cut-grass pits shadow their far N rim under a lit S
  lip). Shadows therefore fall straight **south**, toward the viewer.
- **Technique.** Each caster's alpha silhouette is tinted
  `SHADOW_COLOR` (`rgba(25,45,18,0.28)` — the `ground_shadow` blob tone
  family) and projected **per column**: in this oblique view the art's lower
  border curve encodes ground depth (each border pixel sits at its own
  depth), so each column `x` is anchored on its own lowest opaque row
  `bots[x]` — the column's shadow strip starts exactly at the bottom edge of
  its border pixel, making the band's top edge follow the lower border curve
  pixel-perfectly — and extends south proportionally to the column's height,
  **quantized to whole pixels** (`Lp = max(1, round(SHADOW_LEN * Hp / spanH))`)
  so every destination rect stays on the §8.4 integer grid; tall columns cast
  farther. The strip
  content is the column's silhouette rows flipped (border row at the strip
  top). The per-column bottoms are **pack-time metadata**: `tools/px_pack.js`
  emits them as the `bot` string in the frames table (one char per column,
  charCode = 48 + row), alongside the global opaque range `t`/`b` (fully
  transparent sprite → full-frame fallback); `ange-gardien.test-png.js`
  asserts every frame's `t`/`b`/`bot` against its `.px`.
  `shadow_band` (render-board.js) returns `{cv, top}` — the band canvas
  (height = the lowest quantized strip bottom; for integer `SHADOW_LEN` the
  column at `rBot` gets the full length, so this equals border-curve range +
  `SHADOW_LEN`) and the frame-local y of band row 0 — built lazily per sprite
  name (+ mirror flag) and cached on the renderer; a cache entry validates
  the tuning knobs, so changing `SHADOW_LEN`/`SHADOW_COLOR` rebuilds. The
  silhouette tint reuses the canonical `tinted_frame` helper in a dedicated
  no-eviction cache (the helper's key includes the color). Mirrored bands
  derive geometry AND pixels from the same source column. Nearest-neighbor
  sampling on integer destination rects keeps the edges hard and pixel-crisp;
  no `ctx.shadowBlur` anywhere (MDN: far too expensive per frame). Missing
  frame/atlas → no shadow, same failure shape as the sprites.
- **Casters.** Raised walls (their autotile variant sprite, 32×40,
  bottom-anchored), bushes (24×36 with the 1/4-cell lift), mines
  (`mine`/`mine-armed`), the toggle (mirrored when thrown), the start pad
  (28×28 centered — M12 rework, source of truth `graphics-lab/gen_start.gjs`)
  and **carrots** (plain and
  on-cut-grass, mirrored per cell like the sprite, present only while
  uncollected: a collected carrot is deleted from `this.carrots` and the
  re-bake drops its shadow with it, the pop FX playing separately). Each
  caster's band is anchored per column on its own lower border, so
  bushes' shadows land on their OWN cell's bottom band and follow their round
  base. Lowered walls, cut grass, coins, the Jackpotager vegetable and placed
  items cast nothing (items keep their centered `ground_shadow` blobs);
  **Toudou** casts no §9.4 band either (he moves per-frame, nothing is baked
  for him) — he gets a per-frame ground blob instead (§9.5).
- **Bake integration.** `redraw_board` carries each caster's shadow through
  the single row-major pass — one `cell_object_at`
  selector owns presence, FX suppression, flip, lift and shake offset for
  both the sprite and its shadow, and a shared `sprite_top_y` helper places
  frames identically in both: the band portion inside the caster's own cell
  is painted at its cell's shadow point, the portion past its bottom edge is
  carried into the pass of the cell below (clipped to the board — no shadow
  on the water margin or the HUD deck). Each cell paints its shadow ops
  **after its ground layer, before its own sprites** — the ground layer being
  the grass blob, or the OPAQUE cut-soil variant for cut cells —
  so row-major occlusion stays canonical: a tall sprite one row below draws
  over a shadow above it, a cell's own object draws over the shadow it
  receives, and a raised-wall variant is drawn over the shadows it receives.
  **Zero drift** ⇒ a receiving cell's top band gets at most ONE caster's
  shadow (the cell directly north), so translucent blits never compound and
  adjacent wall shadows tile seamlessly into one continuous strip.
- **Automatic consistency.** Toggle flips, katana cuts, mine arming and bush
  shakes all re-mark the board dirty, so the shadows follow in the same bake:
  a shaking bush's shadow shakes with it (same integer dx), a toggle mid-throw
  FX casts nothing (like its suppressed sprite), a cut bush stops casting.
  Static under reduced motion (nothing moves). Cost: no shadow work while the
  board is clean; a shake re-bake re-runs caster discovery, geometry and
  blitting, with the projection canvases served from cache.
- **Tuning knobs.** `SHADOW_LEN` (6 px) and `SHADOW_COLOR` (alpha 0.28) at
  the top of render-board.js — subtle, to protect grid
  readability (the every-other-tile darkening is a counting aid; cut grass is
  already deliberately darker).
- **Acceptance criteria.** gjs suite green (per-column projection draws vs
  packed `bot` data, caster geometry computed from the packed art, own/below
  split, board clipping, FX suppression, shake offset, cut removal, seamless
  adjacent walls, no-atlas no-op, mirror equivalence, cut-soil paint order,
  integer effective geometry — `ange-gardien.test-render-shadows.js` through
  the transform-aware fake DOM; `test-png.js` asserts every frame's
  `t`/`b`/`bot` against its `.px`) + chromium smokes (`test-render.html`
  checksum, `index.html`, `test-ui.html#debug`) + zoomed visual probes.

### 9.5 Toudou's ground shadow — M12 slice 7

- **Owner request 2026-12-22.** Toudou gets a soft contact shadow under him —
  the missing piece that made him read as pasted on the grass next to the
  items (which all keep baked `ground_shadow` blobs) and the §9.4 casters.
- **Technique.** The shared `Renderer.ground_shadow` blob (radial gradient,
  squashed vertically — the ONE tone family, extracted from `redraw_board`
  where the baked item shadows live, which now delegate to it) painted
  **per-frame in `draw()`** on the **ground point**: the glide interpolation
  WITHOUT the hop-arc / win-pulse lift, centered at his drawn feet
  (`py + lift + ts2/2`, rounded to the §8.4 integer grid). Drawn under him
  and before the overflow-strip re-blit, so a tall sprite one row below
  occludes the blob like it occludes him. No board clip needed: the blob
  (`rx ≤ TOUDOU_SHADOW_RX` < cell/2, bottom rim one `TOUDOU_LIFT` above the
  cell's bottom edge, where the gradient is fully transparent) never inks
  outside the board — pinned on a corner cell.
- **Height response.** The blob stays on the ground while Toudou rises and
  shrinks + fades with height: `shK = min(1, lift / hopPeak)` (lift = hop +
  win pulse; `hopPeak` = the arc's peak `cell * 0.38`, hoisted to ONE shared
  local in `draw_toudou()` (render-toudou.js) so the arc and the shadow cannot drift apart), radii ×
  `(1 − TOUDOU_SHADOW_SHRINK·shK)`, alpha × `(1 − TOUDOU_SHADOW_FADE·shK)`.
  Reduced motion: lift is always 0 → full-size static blob (the standing
  invariant).
- **Skips.** No blob during the poof visual (he is a cloud), the plunge (he
  leaves the ground, over water) or when hidden after a final plunge.
- **Tuning knobs.** `TOUDOU_SHADOW_RX` (10), `TOUDOU_SHADOW_RY` (4),
  `TOUDOU_SHADOW_SHRINK` (0.4), `TOUDOU_SHADOW_FADE` (0.5) at the top of
  render.js — subtle, like the §9.4 shadows, to protect grid readability.
- **Revision 2026-12-22 (owner, M12 slice 7b): the whole pair is raised
  `TOUDOU_LIFT`** — same pattern as `COIN_LIFT` for the coins: his
  feet + the shadow rim used to hug the tile's bottom edge, which read as
  sitting low. The static lift is subtracted once from the drawn `py`
  (`py -= hop + winPulse + TOUDOU_LIFT`), so the sprite, the shadow (its
  ground-point formula carries the lift through `py`), the halo (positioned
  relative to `py`) and the derived positions (poof cloud, plunge takeoff via
  `last_drawn_px`) all rise together; the win-landing dust burst keeps its
  feet offset minus the lift. Static positioning, not motion: applies under
  reduced motion too and to every anim frame. At the owner-tuned lift 7 the
  pair (figure top to shadow bottom rim) sits 5 px ABOVE the tile center
  (drawn bounds cp−19 .. cp+9; exact centering would need lift 2 — the owner
  kept raising past center; thermos review 2026-12-22 corrected the old
  "centers on the tile" claim); the halo straddles the tile's top edge
  like the game's other tall sprites. Pinned by the slice-7b test (sprite,
  shadow and halo raised by exactly the knob, shadow still at his drawn feet)
  + a zoomed headless probe (temporary page, deleted after).
- **Revision 2026-12-22 (owner, M12 slice 7c/7d/7e): `TOUDOU_LIFT` 3 → 5 → 6 → 7 px**
  ("raise his sprite a bit more", then "one pixel more" twice). A ×6 headless
  probe compared 3/4/5/6 side by side on the same fixed cell region
  (`probe-lifts.png`, temporary); the owner kept stepping up. The knob is one
  line if they want another value; most slice-7/7b expectations still derive
  from the knob, but the owner-tuned 7 is pinned LITERALLY in dedicated
  assertions (slice-7b pair test, corner invariant, coin sprite, poof
  fallbacks) so a retune fails deliberately (thermos review 2026-12-22).
- **Revision 2026-12-22 (thermos review follow-up).** (a) Every derived
  position that starts from a grid cell now goes through the ONE canonical
  `toudou_rest_px` helper (cell center − `TOUDOU_LIFT`): the poof fallback in
  `last_drawn_px`, the deferred plunge reappear (`update_plunge`) and the
  plunge takeoff fallback sat one lift LOW — cloud/smoke/text below his drawn
  sprite; expectations updated in test-render.js / test-render-fx.js.
  (b) The ground blob is skipped when no frame is decoded: the cell×1.28
  placeholder size pushed its bottom rim past the board's bottom edge on the
  south row (no-clip invariant broken) — pinned by a no-atlas corner test.
  (c) render.js crossed 1k lines → Toudou's knobs, animator, geometry and
  drawing moved verbatim to `ange-gardien-render-toudou.js` (`draw_toudou`);
  every script list + gjs loader updated, pixel checksum unchanged.
  (d) `test-render.html` seeds a deterministic PRNG (blink/shake/particles
  draw from `Math.random`) — the pixel checksum is now reproducible run-to-run.
- **Acceptance criteria.** gjs suite green
  (`ange-gardien.test-render-toudou-shadow.js` through the transform-aware
  fake DOM — the recording context now also logs arc/fill/radial gradients
  with effective transform-applied geometry, and save/restore stacks
  globalAlpha/fillStyle faithfully so a blob cannot leak state into the
  calls that follow it; a runtime mutation check confirmed the pins bite) +
  chromium smokes (`test-render.html` checksum, `index.html`,
  `test-ui.html#debug`) + zoomed visual probes.

## 10. Audio

- WebAudio synth only, no audio files. SFX (all synthesized — `AGAudio.sfx(kind, ev)` for
  game events + the UI one-shots click/place/remove/launch/cut/buy): hop tick + turn tick,
  carrot crunch + sparkle chime, coin chime pitched by tier (+ the aimant's swept coins),
  vegetable jingle (A18), katana cut, bounce (boing), wall toggle (clunk, A17),
  launch/auto-launch whoosh (A15), poof slide, wall/off-grid/loop slide, mine boom,
  win arpeggio, fail descending slide, button click, boutique buy (cha-ching).
- Optional **generative score**: THREE looping contexts sharing ONE 16-bar harmonic
  score — an 8-bar statement (C / Am / F / G / C / Am / Dm–G / C) then its varied
  repeat — 4 beats per bar, 64 beats per loop, all position counters wrapping
  together (seamless loops):
  - **navigation** (menus / level select): 0.88 s/beat (~68 bpm), 56.32 s loop — full
    theme lead (triangle), slow root–fifth–third–fifth arpeggio (sine), held bass
    per chord segment.
  - **placing** (arrow placement in a level): same tempo, sparser lead (rests between
    phrases), arpeggio only at the head of each 4-bar phrase, held bass.
  - **running** (during a run): double tempo 0.44 s/beat (~136 bpm), 28.16 s loop —
    the running eighth note is 220 ms, exactly the simulation's one-cell step
    (SIM_STEP_MS); eighth-note lead over rests, eighth-note arpeggio (square),
    bass every two beats, discreet kick (beats 1/3) + hat (offbeats) percussion.
  Contexts are selected by game events (`AGAudio.event`: launch/auto_launch → running,
  poof → placing, won/lost → navigation; `set_level(true/false)` → placing/navigation);
  switching stops and restarts the score from the top of the new context. Four
  per-voice gain buses (lead / harmony / tick / bass) feed the music gain — the dev
  mixer applies immediately, even to already-sounding notes.
- Lookahead scheduler: a 100 ms timer emits score events up to a 0.7 s horizon; after a
  suspended context resumes, late events are skipped instead of bursting into the
  present, and whole expired loops are discarded arithmetically on large clock jumps
  (thermos review 2026-12-22 — previously catch-up advanced one event at a time and
  stayed silent for several pumps). The AudioContext is created at title boot or on
  the first user gesture (`AGAudio.unlock()` — autoplay policy allows nothing earlier;
  pointer/key handlers retry `resume()`); music starts only once the context is running.
- Settings (sound, music) persisted in the save (§6); `M` mutes.

## 11. Technical architecture

Still: static GitHub Pages, **no build step at deploy, no frameworks, no CDN**, plain
scripts in one shared global scope (ES5-style `var` like the sibling files), French `fr-FR`
UI, headless-safe engine (UI boot only when `document` exists), gjs-runnable tests:

```
ange-gardien/
├── SPEC.md                       this file
├── index.html                    single page; loads ../storage.js, engine, sprites-pixel-data.js,
│                                 render, audio, ui; SW registration inline
├── ange-gardien.css              page chrome only (canvas frame + footer); in-canvas UI is drawn, not styled
├── ange-gardien-engine.js        pure logic, no DOM, no canvas (loaded first): constants, mulberry32
│                                 RNG, step simulation, run state machine, place/remove arrow+katana
│                                 with stock, timer, scoring
├── ange-gardien-gen.js           map generation, solvable by construction: LEVELS tiers,
│                                 roll_counts, build_candidate, verify_map, generate_map
├── ange-gardien-save.js          save schema + validate_save (SAVE_VERSION, SAVE_KEY)
├── ange-gardien-autotile.js      M8 blob autotiling: masks, canonical variants, sprite names (§9.2); shared page + gjs
├── sprites-pixel-data.js         GENERATED by tools/px_pack.js from sprites-pixel/*.px — the one
│                                 and only sprite map (var SPRITES_ATLAS = ONE atlas PNG data-URI +
│                                 var SPRITES = frames table; committed)
├── sprites-atlas.png             GENERATED dev artifact (gitignored): the raw atlas PNG, byte-identical
│                                 to the SPRITES_ATLAS payload — inspection/external tooling only,
│                                 the game never loads it (file:// would taint the canvas, §8.2)
├── ange-gardien-render.js        canvas renderer: atlas loader, layers, rAF loop, fixed-timestep
│                                 quantized motion, tweens, floating texts, pixel font
├── ange-gardien-render-toudou.js  Toudou's module (thermos review 2026-12-22): shadow knobs +
│                                 TOUDOU_LIFT, facing, M11 animator state machine, per-frame
│                                 drawing (draw_toudou) — extracted verbatim from render.js
├── ange-gardien-render-particles.js  the particle system (constructors + per-shape update/draw
│                                 lifecycles) — extracted from render.js / render-fx.js (thermos
│                                 review 2026-12-21)
├── ange-gardien-audio.js         WebAudio SFX + the three-context generative score (§10)
├── ange-gardien-ui.js            M9: in-canvas screen state machine (intro/levels/game/shop/
│                                 settings/help + modals) drawn via renderer.ui_draw, widget hit
│                                 rects, pointer+keyboard input (pick()), sr-only aria mirror,
│                                 wiring engine ↔ render ↔ audio, persistence via ../storage.js
├── ange-gardien.test.js          gjs test runner: loads the pure sources above, runs the case files
├── ange-gardien.test-*.js        test cases: generation (tiers, A16/A17), run (movement,
│                                 placement, timer, scoring, A14/A15/A20), Jackpotager (A18),
│                                 boutique (A19), save schema + migrations, audio, renderer core
│                                 (test-render.js) + M12 FX suites (test-render-fx.js)
├── sprites-pixel/                source .px pixel maps + autotile/ primitives (no .svg — the pack goes .px → PNG direct)
├── tools/px_pack.js              gjs packer: sprites-pixel/*.px → ONE atlas PNG + frames table → sprites-pixel-data.js
├── tools/png_lib.js              gjs PNG encoder (.px/atlas → PNG bytes: indexed PLTE+tRNS or RGBA, Gio deflate)
├── tools/px_lib.js               pure .px parse/serialize (+ px_to_svg for lab scratch sheets)
├── tools/gen_home_icon.gjs       gjs: regenerates ../images/ange-gardien.png (home-page icon, 32×32)
├── tools/gen_pwa_icons.gjs       gjs: regenerates icons/icon-{180,192,512,maskable-512}.png from the same 32×32 composite
├── manifest.webmanifest          French name/description, icons 192/512/maskable
├── sw.js                         versioned CACHE, network-first, APP_SHELL incl. ../ shared files
│                                 and sprites-pixel-data.js
├── icons/                        icon-180/192/512 + maskable-512 PNG (generated by tools/gen_pwa_icons.gjs, committed)
├── test-render.html              dev-only visual smoke harness (§12)
├── test-ui.html                  dev-only end-to-end smoke via the #debug hook (§12)
├── debug.html                    dev-only debug index (linked from the game's top bar)
├── debug-sprites.html            dev-only sprite + tile gallery (§12)
├── debug-autotile.html           dev-only autotiling showcase + 47-variant situations (§12)
└── debug-audio.html              dev-only SFX board + context piano-roll + voice mixer (§12)
ange-gardien/sprites-pixel/toudou-idle.px   header logo source (frame sliced from the SPRITES_ATLAS atlas at runtime)
index.html (root)                 link-button in the "Jeux" section
```

Engine API sketch: `make_rng(seed)`, `LEVELS[18]`, `generate_map(tierIndex, seed, vegetableId?)`,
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
  consumed after use (A14)**, bounce on bush, wall/mine/off-grid/loop poof (stop-like, not a loss — A4/A20), carrot/coin
  collection, last-carrot instant win, arrow stock + refund, **timer expiry auto-launches
  instead of losing; loss only via usual causes (A15)**, **cut grass: walkable, no item
  placement (A16, owner decision 2026-12-19)**, **wall toggle: flip on step, lowered wall walkable, raised wall poofs
  (stop-like); generator solutions respect toggle state (A17)**, **Jackpotager: vegetable on the solution
  path before the last carrot on all vegetable levels × seeds (A18)**, vegetable/coin
  wallet accounting, `buy_option` (funds check, level pips, effects via `apply_options`),
  **loss = level lost → back to level 1 (A20, original rule), once-per-attempt
  auto-launch, no re-collect of carrots/coins on cell re-entry, tight budgets (required + ≤1)**, state transitions, scoring/stars, seed determinism,
  **simulate the constructed solution of generated maps → every map solvable**, validate_save
  (valid / corrupt / missing / v1 migration), sw.js lifecycle against a fake CacheStorage
  (atomic install, app-scoped offline match, awaited cache writes — `ange-gardien.test-sw.js`).
- Visual smoke: `test-render.html` (dev-only harness, not linked) mounts the renderer with a
  fixed seed, solves the map, draws frames, then writes into the DOM: loaded sprite count, atlas
  size, final run state, and a pixel checksum of the canvas readback; verified with
  `chromium-browser --headless --disable-gpu --dump-dom file://…/ange-gardien/test-render.html`.
  The harness seeds a deterministic PRNG (thermos review 2026-12-22 — blink, shake and
  particle randomness all draw from `Math.random`), so the checksum is reproducible
  run-to-run.
- End-to-end smoke: `test-ui.html#debug` boots the real page scripts, then drives everything through
  canvas hits / keyboard via `window.__AG` (exposed only with `#debug` in the URL): intro→levels
  (Tab+Enter), level start by tapping the level button, the recorded solution placed by tapping
  tool slots + cell centers, launch via the deck button, win modal, fail poof, shop buy,
  settings toggles, vegetable replay, time-out loss — reporting the terminal states + save;
  same chromium invocation. Note: `--dump-dom` captures right after load, so harnesses drive
  themselves from image-onload / MutationObserver callbacks, not from timers/rAF.
- Page smoke: same chromium invocation on `index.html` (title + canvas + sr-only status/mirror present).
- Debug pages: `debug.html` (dev-only index, linked from the game's top bar) lists the dev
  pages — `debug-sprites.html` (every sprite + tile in pixelated grids, Toudou frame strip),
  `debug-autotile.html` (showcase board + the 47 blob variants × 3 kinds, each rendered in
  its real 3×3 situation) and `debug-audio.html` (one button per SFX, one player per music
  piece and per melody motif); each verified headless via its `RESULT …` line.
- Manual checklist: touch play, keyboard-only play, PWA install + offline via sw.js,
  mobile full screen (standalone launch + edge-to-edge small-screen layout, M12),
  reduced-motion, contrast, small screens, 60 fps feel on a modest laptop.

## 13. Milestones

Build increments in delivery order — the scope each one adds and where it is specified in
this document. **Done** = implemented and covered by the §12 suite; **specified** = specced
here but not started; **planned** = roadmap only.

- **M1 — Engine + procedural generator** (done). Headless pure-logic engine and the
  seeded, solvable-by-construction map generator (§3, §4, §11); gjs suite.
- **M2 — Art + rendering core** (done). Sprite pipeline, canvas renderer, animation
  engine; one fully playable level with HUD, keyboard cursor and the sr-only mirror
  (§7–§9).
- **M3 — Full game loop** (done). Level select, progression, persistence, modals, audio
  (§6, §7, §10), including the complex zigzag route generation of §4.
- **M4 — Advanced mechanics** (done). Consumed arrows, time-up auto-launch, cut grass,
  wall toggle, fail → back to level 1 (A14–A17, A20); per-level item ranges and tight
  budgets (§4).
- **M5 — Jackpotager** (done). 8 vegetables spread over 8 levels once per save, 8/8
  achievement (A18, §6).
- **M6 — Boutique** (done). Coin wallet and the five permanent upgrades paid in coin
  points (A19, §6–§7).
- **M7 — Definitive pixel-art graphics** (done, §9.1). 544×416 island framebuffer, `.px`
  authoring + PNG pack pipeline, all sprites and the 5×7 pixel font.
- **M8 — Auto-tiling** (done, §9.2). 8-neighbour blob autotiling for grass, cut grass
  and walls via a shared gjs-tested `ange-gardien-autotile.js` (`autotile_index`, 47
  canonical variants); `tools/px_pack.js` composes the `tile-<kind>-blobNN` tilesets from
  authored primitives in `sprites-pixel/autotile/`; the renderer picks each cell's
  variant from the live cells grid (toggle flips and katana cuts included).
- **M9 — Entire game in one canvas** (done, §7.6). All screens, the HUD deck and the
  modals drawn in the single 544×416 framebuffer (depends only on M7, so it precedes M8).
- **M10 — Sprite pipeline efficiency** (done, §8.2). Indexed-color PNG output
  (PLTE + tRNS with per-image RGBA fallback, all five scanline filters) and a
  pack-time atlas (one atlas PNG + frames table instead of 190 per-sprite
  data-URIs; 1 `Image` decode at boot instead of 190; 4096×4096 dimension budget
  with multi-row layouts). Measured results in §8.2 (pack file −79.5%);
  `.px` authoring unchanged.
- **M11 — Complete animations** (Toudou portion done 2026-12-20, §9.3). The
  `ANIMS` data module + player, the full Toudou frame set (26 new frames,
  4-frame hop cycle per direction) and the animator migration; pickups/FX +
  ambient frames deferred (owner decision).
- **M11b — pickups/FX animations** (done 2026-12-21, §9.3). World-FX animator
  backbone (`play_fx`, two-pass z-order) + the pickup/FX frame set listed in
  §9.3; ambient frames deferred at the time (owner decision), landed in M12
  slice 1.
- **M12 slice 1 — ambient frames + wall dust** (done 2026-12-21, §9.3). The
  deferred ambient set (tufts/flowers sway on the grass cells only, cloud
  billow, sun ray shimmer; 4-frame tuft gust) and the wall-dust particles at
  the flipping wall cells.
- **M12 slice 2 — calm pond water** (done 2026-12-21, §9.3). Dense small
  wavelets reflecting the sun: baked ripple-row texture + animated sun
  glints (glitter path under the menu sun, sparse glints in-level).
- **M12 slice 3 — bush hit** (done 2026-12-21, §9.3). The hit bush shakes
  (±3 px decaying oscillation, baked sprite suppressed while it plays) and
  ejects leaves that flutter slowly to the ground, rest, then fade out.
- **M12 slice 4 — jump over the edge** (done 2026-12-21, §9.3). Every edge
  jumps: water edges plunge with a splash at impact (droplets + surface
  ring) and a delayed-fade sink; the south edge jumps down behind the HUD
  deck (clipped at the deck top). The poof reappear is deferred until the
  sequence ends.
- **M12 — Polish + PWA + accessibility** (done 2026-12-22: slice 1 ambient frames +
  wall dust + slice 2 calm pond water + slice 3 bush hit + slice 4 plunge
  done 2026-12-21, §9.3 + slice 5 procedural grass field + slice 6 map cast
  shadows done 2026-12-21, §9.4 + slice 7 Toudou ground shadow done
  2026-12-22, §9.5 + slice 7b static lift done 2026-12-22, §9.5 + slice 8
  deeper landing squash done 2026-12-22, §9.3 + slice 7c–7e lift 3→7 px done
  2026-12-22, §9.5 + slice 7f coins lift 3→7 px done 2026-12-22, §9.1 + slice 9 lighter grass darks done 2026-12-22, §9.3 + slice 10 interpolated poof shrink + reduced runtime smoke done 2026-12-22, §9.3 + slice 11 PWA done 2026-12-22 — manifest.webmanifest, sw.js (network-first, versioned cache), icons 180/192/512/maskable (tools/gen_pwa_icons.gjs), iOS metas, SW registration, mobile full-screen dual @media (max-width: 480px)/(max-height: 500px) + safe-area insets; home-page entry, accessibility pass, touch support, help/rules content already in place from M9 + slice 12 title meadow + Toudou stroll done 2026-12-22, §7.6/§9.1 + slice 13 roaming butterfly done 2026-12-22, §9.3).
  - **M12 slice 12 — title meadow + Toudou stroll (owner request 2026-12-22):** the
    title screen trades the open water for a grass meadow and Toudou strolls on
    it instead of floating. Background: `build_bg`'s new `intro_grass` branch
    (render-bg.js, flag set by `show_screen('intro')` in ange-gardien-ui.js)
    keeps the sky-horizon strip — factored into the shared `bake_sky_strip(c,
    horizon)` helper (water menus keep the blue horizon line, the meadow gets a
    deep-green one) — and bakes the M12 slice 5 fbm grass field below the
    horizon with a FIXED seed (`0x51ab1e ^ 0x6a55`), so the title meadow is
    map-independent; no water glints; the field is baked AFTER the strip so it
    covers the hills' below-horizon spill (the hill silhouette height goes
    negative at a few x positions — pre-existing quirk documented on the
    helper). Sun + clouds keep drifting in the strip. Stroll:
    `update_intro_stroll(dt, rng?)` + `draw_intro_toudou(ctx)` in
    render-toudou.js — a closure-free state machine on `renderer.introToudou`:
    pauses of 1.3–2.8 s alternate with bursts of 2–4 gentle steps (340 ms,
    20 px each, 6 px hop arc — vs the in-game 220 ms/32 px/12 px), easing
    `ease_in_out` per step, the in-game `toudou_hop` frame lists mapped to the
    step phase via `anim_frame_phase` (left/right lists by direction), the
    ground-shadow knobs scaled ×2 for the title's 2× sprite (shrinking + fading
    with the hop like in-game) and the halo bobbing above his head; pure
    `intro_step_target(x, dir)` clamps steps at the meadow edges and turns him
    around when stuck; 25 % chance to flip direction at a burst start. Reduced
    motion: no stroll — he stands at the center on the idle first frame
    (standing invariant). gjs coverage in `ange-gardien.test-intro.js`
    (step-target sweep, burst/pause transitions with a scripted rng, 10-minute
    range/cycle invariant, reduced-motion no-op, draw geometry pins, meadow
    bake: no water/glints, fixed-seed map-independence, water-menu
    regression).
  - **M12 slice 12 rev 2 — perspective blade meadow** (owner request
    2026-12-22: « a field filled with vertical blades of grass, lush, smaller
    as we look up the screen »): the title field is reworked from the top-down fbm
    patches to a perspective meadow, after web research — technique
    reference Slynyrd Pixelblog #62 « Landscape Backgrounds » (atmospheric
    perspective: nearest plane most saturated with the strongest contrast,
    receding planes lighter/less saturated/hue-shifted toward the sky;
    grass = single-pixel-wide short vertical streaks, consistency in
    clustering and scale). Implementation: `bake_meadow_field(c, rng, x0,
    y0, w, h)` (render-bg.js) — (1) a per-row DITHERED base gradient along
    `MEADOW_LADDER` (6 tones, haze `#9bd5ab` → shade `#51a53c`, each the
    field greens mixed toward the horizon sky `#cfefff`; per-pixel dither
    between adjacent tones, equal-tone runs merged — continuous receding
    plane, no striped bands); (2) blades in five depth zones
    (`MEADOW_BANDS`: cell/density/height-range per zone — 1px speckle at
    the horizon → 7–12px blades nearest) on jittered clustering grids, with
    sun-caught tip pixels (h ≥ 3), dark ground-gap dashes in the near
    zones, 2px-thick blades and 1px tip leans nearest; `meadow_blade`
    clamps every mark inside the region. `bake_sky_strip` gained optional
    hill tones so the title's hills are hazed (`MEADOW_HILL_A/B`) while
    water menus keep their saturated greens (defaults). **Rev 3 (owner:
    « 1px grey line at the horizon » + « blades still a bit sparse,
    especially in the foreground »):** the horizon line is dropped entirely
    for the title (`bake_sky_strip(c, null, …)` — the parameter is now
    optional; water menus keep their blue line) and the zone table is
    densified (smaller cells + higher densities, foreground cell 7→5 px at
    0.96 density). **Rev 4 (owner: « let's try to increase it
    further »):** another density step — near zones on 3–4 px cells at 0.97
    density, foreground blades 8–14 px tall (≈19k tall blades on the title
    field, ~105k bake marks, ~19 ms one-time bake). **Rev 5 (owner: « the
    text has still its blue shadow »):** the intro texts (title + homage
    line, `draw_intro` in ange-gardien-ui.js) switch from the water-blue
    `#2f6ea8` shadow to a BLACK BLURRED one — `draw_text_sh(…, '#000000',
    3, 0.7)` on the scale-4 title, `(…, '#000000', 1, 0.7)` on the scale-1
    homage (blur via `ctx.filter`, explicit opacity — `text_shadow_pass`);
    other screens keep the blue shadow, it sits on water there. The in-game
    board keeps the top-down fbm
    field (`bake_grass_field`, unchanged). gjs coverage in
    `ange-gardien.test-intro.js` (determinism/region/palette pins,
    vertical-blade + gradient pins, far-vs-near quarter height ratio,
    lush density).
  - **Post-review 2026-12-22 (thermos double review of slice 12):** fix pass
    on the staged slice 12 — (a) the title is now fully map-independent:
    the drifting clouds use a fixed seed too (`INTRO_CLOUD_SEED`, the
    no-map base seed, so the no-map title is byte-identical), not just the
    meadow (`MEADOW_SEED`, named next to the meadow config); (b) the
    background branch is DERIVED from `renderer.screen_name === 'intro'`
    in `build_bg` — the separate `intro_grass` flag is gone (no second
    screen state to keep in sync); (c) the stroll advances from
    `Renderer.frame` (the frame clock, like the animator) instead of the
    draw path, on ONE phase accumulator (`phaseT`/`phaseDur`) that CARRIES
    the overshoot past phase boundaries into the next phase — step/pause
    durations stay exact under any frame size — and settles the pose
    (x, hop, frame) for a presentational draw; standing collapses to the
    idle FIRST frame even at nonzero elapsed; (d) shared pose geometry:
    `hop_pose` (arc lift + hop-cycle frame) and `toudou_shadow_metrics`
    (shrink/fade vs peak, sprite scale) used by both the in-game draw and
    the title stroll, `HALO_BOB_*` constants shared, `INTRO_CENTER_X`
    derived from `RENDER_W`; (e) the procedural ground bakers moved to
    `ange-gardien-render-grass.js` (palettes, fbm field, meadow) with a
    shared `emit_tone_row` row-run emitter, uniform `MEADOW_BANDS` zone
    records (`darkChance` in the zone data), `meadow_blade` taking
    blade/region descriptors, `rand_int` reuse, and the test-owned
    expected palette (no production `MEADOW_TONES` global);
    `bake_sky_strip` gained an explicit `spill` option — water menus keep
    the historical below-horizon hill pixels (pinned), the title clips its
    hills to the sky region; (f) sw.js `CACHE` bumped to `ange-gardien-v2`
    with `render-grass.js` added to `APP_SHELL` (the shell changed);
    (g) `INTRO_TEXT_SHADOW` policy for the title texts. Regression pins:
    golden hashes keeping the water menus, the meadow bake and the fbm
    field byte-identical (ange-gardien.test-intro.js), map-independent
    title clouds, overshoot-carry timing with non-multiple frames,
    frame()-vs-draw() stroll wiring, direct `bake_sky_strip` /
    `meadow_blade` / `emit_tone_row` tests, per-pixel meadow coverage,
    fake-DOM `ctx.filter` recording, real-controller intro wiring in
    test-ui.html, and an APP_SHELL sync pin in ange-gardien.test-sw.js.
    Suite: 233 passed, 0 failed.
  - **Katana rule amended + bushes on cut grass (owner requests 2026-12-21):** A12
    narrowed to the single cell directly in front (was front + both front diagonals)
    and CELL_BUSH_CUT (cell value 11) lets bushes grow on cut grass — the bush
    bounces Toudou like on plain grass, a katana cut leaves CELL_CUT_GRASS behind
    (plain bush leaves CELL_EMPTY), and the cut rule still refuses player items
    there. Canonical `is_bush_cell` predicate alongside `is_carrot_cell` /
    `is_cut_cell`, generator `cut_safe`/`cover_with_cut`, autotile 'cut' kind
    mapping, render-board draws the bush sprite over the opaque cut soil, poof
    restores the bush. Suite pins: bounce/placement/katana-cut/poof-restore tests
    on hand-built maps, generated-map count exactness and solvability across the
    cut-grass tiers.
  - **M12 slice 13 — roaming butterfly (owner request 2026-12-22):** a small
    minimalist butterfly roams the game screen as a pure decoration (§9.3) —
    two states on one phase accumulator with carried overshoot (FLY: darting
    legs to random in-bounds targets with a perpendicular sine wobble, integer
    cycles per leg; REST: stops moving entirely, 0.9–2.7 s, 35 % chance at a
    leg end), ONE shared two-frame flap cycle at two speeds (ANIMS
    `ambient_butterfly_fly` 14 fps / `ambient_butterfly_rest` 2 fps),
    advanced once per frame from `Renderer.frame` on the game screen with an
    injectable rng; reduced motion stands it at `BUTTERFLY_HOME` on the first
    frame. Sprites (9x7, lavender wings + dark body) authored in
    `graphics-lab/gen_butterfly.gjs` with connectivity + horizontal-symmetry
    hygiene checks; new module `ange-gardien-render-butterfly.js` wired into
    render.js (constructor/set_map/frame/draw), the 4 HTML loaders, both gjs
    test scope lists and sw.js (CACHE bumped to `ange-gardien-v3`, APP_SHELL
    gained the module). gjs coverage: `ange-gardien.test-butterfly.js`
    (target/leg helpers, scripted-rng state machine, overshoot carry with
    non-multiple frames, long-run bounds sweep, frame()-vs-draw() wiring,
    draw pins) + the generator correspondence in `ange-gardien.test-anims.js`
    + real-controller wiring in test-ui.html (`butterfly_init` /
    `butterfly_advances` / `butterfly_mode` via `__AG.state()`); two
    pre-existing draw-sequence pins in `ange-gardien.test-render-fx.js`
    stub the orthogonal butterfly draw out. Suite: 244 passed, 0 failed;
    chromium smokes green (test-render.html checksum 125946, test-ui.html#debug
    UIRESULT pass with butterfly_init=true butterfly_advances=true
    butterfly_mode=rest, forced reduced-motion boot butterfly_init=false).
  - **M12 slice 13 rev 2 — slower, tile-only landings (owner request
    2026-12-22):** flight slowed to 60 px/s (was 100) and the rest flap to
    1 fps (was 2); above all the landing rule — « butterflies can fly over
    the water, but should only land in the tiles of the game » — implemented
    by moving the rest decision to the leg START (`butterfly_start_leg`
    rolls `legRests` first): a rest leg targets the landing bounds (the
    board tiles inset 6 px, derived from the loaded map, clamped to the
    roam bounds so landing ⊆ roam), a plain flight leg targets the whole
    roam area (water allowed); the initial perch is on the tiles too.
    Regression pins: landing-target sweeps from water and board origins,
    `butterfly_landing_bounds` derivation/clamp pins, scripted-rng
    state-machine scenarios with the new roll order, and a 320 s seeded run
    asserting every rest sample inside the landing bounds AND flight samples
    outside them (over the water). Suite: 245 passed, 0 failed; chromium
    smokes green (test-render.html checksum 126131, test-ui.html#debug
    UIRESULT pass with butterfly_init=true butterfly_advances=true
    butterfly_mode=rest; visual check: flown then perched on the grass).
  - **M12 slice 13 rev 3 — resting time x4 (owner request 2026-12-22):**
    `BUTTERFLY_REST_MS` 900 → 3600 and `BUTTERFLY_REST_RAND_MS` 1800 → 7200,
    so rests last 3.6–10.8 s (was 0.9–2.7 s); the wing flap at rest stays at
    1 fps. Regression pins: a dedicated constants pin (rev 3 test) plus the
    scripted-rng scenarios re-timed to the new rest durations (carry
    assertions updated). Suite: 246 passed, 0 failed; chromium smokes green
    (test-render.html checksum 126031, test-ui.html#debug UIRESULT pass with
    butterfly_init=true butterfly_advances=true butterfly_mode=rest).
  - **M12 slice 13 rev 4 — thermos review fixes (2026-12-22):** the double review
    found the recorded solution katana was a systematic no-op under the one-cell
    rule — the front cell of any route cell is always the next on-route cell, so
    the old off-route diagonal placement never fired (verified 0/320 cuts on
    tiers 10–17 while all 320 replays still won). Fixes: the generator anchors a
    katana+bush pair on the route at FIRST landings (§4) and `verify_map` refuses
    candidates whose replay does not consume the katana and cut ≥ 1 bush;
    `katana_front_cells` collapsed to the singular `katana_front_cell` ({x, y});
    the help text and screen-reader announcement no longer teach the removed
    3-cell behavior; an empty cut no longer floats « Coupé ! » or shakes (gated
    on `cut.length`, like the audio); the test-ui.html run segment continues the
    monotonic frame clock (the new butterfly frames had made `var ts = 0` feed a
    negative dt to the renderer and the butterfly phase accumulator); the
    butterfly rest-flap metadata says 1 fps everywhere (generator, .px header,
    test comment). Regression pins: a test-gen replay test asserting every
    recorded solution katana on tiers 10–17 is consumed and cuts (verification
    sweep: 320/320 maps with a solution katana, 320/320 cuts, 0 fallbacks), an
    empty-cut render-fx test, singular front-cell pins. Suite: 252 passed,
    0 failed; chromium smokes green (test-render.html checksum 125281,
    test-ui.html#debug UIRESULT complete — no UIERR — with butterfly_init=true
    butterfly_advances=true butterfly_mode=rest, state=won).
  - **Mobile full screen (owner decision 2026-12-19, done 2026-12-22)**: true immersive full screen via the
    PWA — `manifest.webmanifest` with `display: "standalone"` + icons, iOS
    `apple-mobile-web-app-capable` / `apple-mobile-web-app-status-bar-style:
    black-translucent` metas, and `env(safe-area-inset-*)` padding for notched phones
    (`viewport-fit=cover` is already set), so Add-to-Home-Screen launches with no browser
    chrome. Plus the in-browser edge-to-edge layout on phones: `@media (max-width: 480px), (max-height: 500px)`
    (owner decision 2026-12-22: the dual query catches BOTH orientations — `max-width:480px`
    for portrait phones, `max-height:500px` for landscape phones which are 568–932px wide
    but only 320–430px tall; the game's 544×384 aspect ratio makes landscape the primary
    mobile orientation) hides the site header and lets the canvas-wrap take the full
    viewport width, centered in `100dvh` on a dark background (the 544×384 canvas keeps
    its aspect ratio — portrait phones letterbox rather than crop the board; landscape
    phones fill nearly the whole screen).
  - **Post-review 2026-12-22 (thermos double review of slice 11):** sw.js now
    installs the shell atomically (`cache.addAll` — one missing file fails the
    install instead of activating a half-usable offline app), matches offline
    fallbacks inside its own cache only (a global `caches.match()` could serve
    a sibling app's stale copy of the shared `../index.css`/`../storage.js`),
    and awaits runtime cache writes inside the `respondWith` chain (a write
    failure is logged but no longer discards the network response); the mobile
    full-screen rules are scoped to `body.game-page` so the dev pages keep
    their header, with `align-content: center` pinned against the shared phone
    rule. Regression pins: `ange-gardien.test-sw.js` (fake CacheStorage).
- **M13 — Verification** (planned). Full §12 suite (gjs + chromium smokes + manual
  checklist) on the finished build; this spec updated to final.

## 14. Out of scope for v1

Hint/auto-solve ("Toudousolver"-style) — owner decision: excluded from v1; the constructed
solution can power a hint later. Also excluded: WebGL/3D, frameworks/CDN assets, accounts/
leaderboards, any real-money economy (the boutique uses coin points only, A19), the original
cross-run "quête de la soupe" mechanic (replaced by the all-8-vegetables Jackpotager
achievement, A18), original Prizee art/assets, non-French locales.

## 15. Open items

- The YouTube playthroughs (§2) remain the fallback reference if a rule ever looks wrong
  in play.
- Difficulty table in §4 is a starting point; tune with playtests — in particular the
  per-level ranges (only level 3 cut grass = 24, level 4 = 2–4 bushes / 30–40 cut grass and
  the level-2 example are fixed by the owner), and the `BUYABLES` prices (§6).
- Confirm in playtests the katana introduction at level 11 (stock 1; before that only via
  the boutique, A12/A19) and the 120 s on level 18 (§4).
- The sprite inventory of §9 is complete: base set, Jackpotager vegetables (A18) and
  boutique icons (A19); palette is final. The Toudou frame set is final (M11);
  the pickups/FX frames landed in M11b; the ambient frames landed in M12
  slice 1 (§9.3) — the frame set is now complete (the roaming butterfly
  joined in M12 slice 13, §9.3).
