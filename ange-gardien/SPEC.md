# Ange gardien — project specification

Status: v1.7 (2026-12-21) — implemented: M1–M10 + M11 + M11b pickups/FX (§9.3);
ambient frames still deferred (owner decision 2026-12-20);
planned: M12–M13 (§13). The dated development history lives in `devlog.html`.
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
  plain grass, and the no-item rule still applies there. It forms **one or several large
  blocks** (not scattered cells), drawn recessed and darker than normal grass, lit from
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
  walkable and eaten like a carrot; the cut rule still refuses items there, A16).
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
  2026-12-19; a carrot on cut grass refuses items too — the cut rule wins; A18).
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

1. **Intro** — title, pixel Toudou + halo, "Jouer" button, homage disclaimer line.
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
  - **intro**: title "Ange gardien", pixel Toudou + halo, "Jouer" button, homage
    disclaimer line; music starts on first gesture (existing `AGAudio.unlock`).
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
  data-URI) and **`var SPRITES`** (the frames table, name → `{x, y, w, h}` in the
  atlas) — the one and only sprite map, no fallback (§9.1).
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
  `bush-a` / `bush-b` / `bush-c` (three 24×36 bush variants — « touffes » big
  clumps, « feuilles » small leaves, « mixte » both; each bush cell picks one
  deterministically via `bush_sprite_index(map.seed, x, y)` in the engine, so a
  map keeps its bushes across restarts while a new seed reshuffles them),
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
  strip's bottom edge) with the 2-frame water shimmer. The bottom tile (rows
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
  disappears with the coin.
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
  inventory note); the two tilted ones (mais, aubergine) are asymmetric, so the
  per-cell flip mechanism could be extended to them later if wanted.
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
  (frames table name → `{x, y, w, h}` — sizes included, so no separate meta file:
  the pre-M10 `sprites-pixel-meta.js` was dropped in M10, its palette half had no
  readers and its sizes duplicate the frames table). PNG is lossless, decodes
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
  (including a carrot growing on cut grass, CELL_CARROT_CUT — the engine's canonical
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

### 9.3 Complete animations — M11 + M11b (Toudou 2026-12-20, pickups/FX 2026-12-21; ambient deferred)

Sprites were static (plus Toudou's basic frame strips); M11 makes every
sprite fully animated, all frames authored as `.px` at native size and driven by
the `ANIMS` system — frame swaps only, no sub-pixel scaling (a scale effect is
replaced by pre-made frames, keeping pixels sharp; §9.1).

**Done (2026-12-20, owner scope decision: Toudou only):** the `ANIMS` data
module (`ange-gardien-anims.js` — `ANIMS = { name: { frames, fps, loop, dirs? } }`
+ `anim_frames` / `anim_frame` / `anim_duration` pure helpers; it did not exist
before, the ad-hoc animator was migrated onto it) and the full Toudou set
(24 new frames; 36 ANIMS frame slots — the land one-shot aliases the hop
landing frame `toudou-air-f4`):

- **Toudou:** idle ×2 (breathing), blink, anticipation lean, **running/hop cycle ×4**
  per direction (ear flop, body stretch mid-air — the 4 frames map to the
  quarters of the kept procedural hop arc, owner decision: arc + frame cycle,
  not baked frames), land frame (squash — the run-end one-shot reuses the hop
  cycle's landing frame `toudou-air-f4`, no duplicate file) + dust-puff
  particles, turn tick (arrow turns and bush bounces), eat ×2, dizzy ×3
  (X / plus / ring eyes), win/celebrate ×3 (jump stretch + land squash over the
  kept procedural win pulse), poof ×3 (surprised → big cloud → dissipating
  cloud; the cloud plays where Toudou stood while the engine has already moved
  him back to the start).
- **Directions (owner decision 2026-12-20):** the new one-shots (anticipate,
  turn, eat, poof) and the idle/dizzy/win extra frames are FRONT-view only;
  the hop cycle keeps its per-direction frames (`-up` back view, `-right`/
  `-left` 3/4 views, left = mirror of right).
- **Frame naming:** the unsuffixed sprite is frame 1 of its family, extra
  frames take `-f2`/`-f3`/`-f4`; dir suffix comes before the frame suffix
  (`toudou-air-up-f2`). Authoring source of truth: `graphics-lab/gen_toudou.gjs`
  (35 unique frames, seal-checked; 36 ANIMS frame slots — the land one-shot
  aliases `toudou-air-f4`; `TOUDOU_EMIT=1` emits).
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
  discrete 2px steps every 60 ms. Wall dust removed (owner decision: replaced
  by particles later). Authoring: `graphics-lab/gen_fx.gjs` +
  `gen_coin_spin.gjs` (`FX_EMIT=1` / `COIN_SPIN_EMIT=1`), contact-sheet review
  per slice; the generator ↔ ANIMS ↔ `.px` correspondence test covers every
  family pixel-exact.
- **Still deferred (owner decision 2026-12-20):** ambient frames
  (tufts/flowers 2-frame sway, drifting clouds, sun 2-frame ray shimmer) —
  candidates for M12 polish.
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
  buses (solo/mute apply immediately, even to already-scheduled notes) and one
  shared `note_voices` emission for the scheduler and the dev motif pump;
  debug-audio.html's `refresh()` is scoped to the player rows (the voice
  mixer M buttons are no longer overwritten) and both piano-roll strips share
  one builder.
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
│                                 quantized motion, tweens, particles, floating texts, pixel font, Toudou animator
├── ange-gardien-audio.js         WebAudio SFX + music box
├── ange-gardien-ui.js            M9: in-canvas screen state machine (intro/levels/game/shop/
│                                 settings/help + modals) drawn via renderer.ui_draw, widget hit
│                                 rects, pointer+keyboard input (pick()), sr-only aria mirror,
│                                 wiring engine ↔ render ↔ audio, persistence via ../storage.js
├── ange-gardien.test.js          gjs test runner: loads the pure sources above, runs the case files
├── ange-gardien.test-*.js        test cases: generation (tiers, A16/A17), run (movement,
│                                 placement, timer, scoring, A14/A15/A20), Jackpotager (A18),
│                                 boutique (A19), save schema + migrations, audio
├── sprites-pixel/                source .px pixel maps + autotile/ primitives (no .svg — the pack goes .px → PNG direct)
├── tools/px_pack.js              gjs packer: sprites-pixel/*.px → ONE atlas PNG + frames table → sprites-pixel-data.js
├── tools/png_lib.js              gjs PNG encoder (.px/atlas → PNG bytes: indexed PLTE+tRNS or RGBA, Gio deflate)
├── tools/px_lib.js               pure .px parse/serialize (+ px_to_svg for lab scratch sheets)
├── manifest.webmanifest          French name/description, icons 192/512/maskable
├── sw.js                         versioned CACHE, network-first, APP_SHELL incl. ../ shared files
│                                 and sprites-pixel-data.js
├── icons/                        icon-180/192/512 + maskable-512 PNG
├── test-render.html              dev-only visual smoke harness (§12)
├── test-ui.html                  dev-only end-to-end smoke via the #debug hook (§12)
├── debug.html                    dev-only debug index (linked from the game's top bar)
├── debug-sprites.html            dev-only sprite + tile gallery (§12)
├── debug-autotile.html           dev-only autotiling showcase + 47-variant situations (§12)
└── debug-audio.html              dev-only SFX board + music/motif players (§12)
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
  (valid / corrupt / missing / v1 migration).
- Visual smoke: `test-render.html` (dev-only harness, not linked) mounts the renderer with a
  fixed seed, solves the map, draws frames, then writes into the DOM: loaded sprite count, atlas
  size, final run state, and a pixel checksum of the canvas readback; verified with
  `chromium-browser --headless --disable-gpu --dump-dom file://…/ange-gardien/test-render.html`.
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
here but not started; **planned** = roadmap only. The dated history (verification runs,
iteration notes) lives in `devlog.html`, not in this file.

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
  `ANIMS` data module + player, the full Toudou frame set (24 new frames,
  4-frame hop cycle per direction) and the animator migration; pickups/FX +
  ambient frames deferred (owner decision).
- **M11b — pickups/FX animations** (done 2026-12-21, §9.3). World-FX animator
  backbone (`play_fx`, two-pass z-order) + the pickup/FX frame set listed in
  §9.3; ambient frames still deferred (owner decision).
- **M12 — Polish + PWA + accessibility** (planned). Manifest/SW/icons, home-page entry,
  accessibility pass, touch support, help/rules content.
  - **Mobile full screen (owner decision 2026-12-19)**: true immersive full screen via the
    PWA — `manifest.webmanifest` with `display: "standalone"` + icons, iOS
    `apple-mobile-web-app-capable` / `apple-mobile-web-app-status-bar-style:
    black-translucent` metas, and `env(safe-area-inset-*)` padding for notched phones
    (`viewport-fit=cover` is already set), so Add-to-Home-Screen launches with no browser
    chrome. Plus the in-browser edge-to-edge layout on phones: `@media (max-width: 480px)`
    hides the site header and lets the canvas-wrap take `100dvw`, centered in `100dvh` on a
    dark background (the 544×416 canvas keeps its aspect ratio — portrait phones letterbox
    rather than crop the board; landscape phones fill nearly the whole screen).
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
  the pickups/FX frames landed in M11b; the deferred ambient frames (§9.3)
  will extend it.
