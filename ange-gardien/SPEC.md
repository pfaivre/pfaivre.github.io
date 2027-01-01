# Ange gardien — product specification

## 1. Purpose and scope

Ange gardien is a French-language, non-commercial web homage to the grid-puzzle game
from Prizee. The player guides Toudou, a white rabbit with a halo, across a meadow and
collects every carrot to complete each level.

The game has 18 levels, procedurally generated maps, a vegetable collection, and a
boutique powered exclusively by coins earned in play. It has no accounts, real-money
payments, prizes, or online leaderboards.

All artwork and audio are original. The game must not use Prizee assets or trademarks.
The page displays the disclaimer « hommage non officiel au jeu Ange gardien de Prizee ».

## 2. Game rules

### 2.1 Board

Every level uses a 15×10 grid. A cell can contain:

- ordinary grass or cut grass;
- a raised or lowered wall;
- a bush, carrot, coin, mine, or Jackpotager vegetable;
- a wall toggle or Toudou's start cell.

Carrots and bushes can also grow on cut grass. Cut grass is walkable but never accepts
player-placed items, including when it contains a carrot or bush.

The start cell marks Toudou's initial position and facing. During placement, a band of
arrow heads marks the way he faces: static, tight against the edge of the
first-step cell nearest Toudou, pointing into that cell. Each head's point fills the
next one's notch, so the band is continuous with no gaps between heads. An opacity wave
travels along the band in the pointed direction (at rest under reduced motion). The band
keeps a color distinct from the terrain in every environment — white on the meadow and
autumn, ice blue on the winter snow (§3.4) — and no carrot can sit under it: carrots
never grow on cells orthogonally adjacent to the start (§3.1). The band hides when
the run starts (the hop frames show the direction then) and when the player places
an arrow in that cell. Leaving the grid is a failure, not a separate playable area.

### 2.2 Placement

Each attempt begins in the placement phase with a fresh timer, unless the player has
enabled the persisted untimed accessibility mode. The player has:

- a limited stock of up, right, down, and left arrows;
- any joker arrows granted by the boutique;
- a separate katana stock.

Arrows and katanas are placed on ordinary grass, carrot cells, or vegetable cells. They
cannot be placed on cut grass, walls, bushes, mines, toggles, or the start cell. An arrow
and a katana cannot occupy the same cell.

Clicking an object with its own tool selected removes it and refunds its stock. Selecting
the other tool on an occupied cell swaps the objects when the selected tool has stock;
the removed object is refunded. A failed swap leaves the cell unchanged.

Direction-specific arrow stock is spent first. Joker arrows are spent only when the
selected direction has no stock left, and removing an arrow refunds the pool that paid
for it.

In timed mode, the timer runs during placement. When it reaches zero, Toudou launches
automatically with the current placement. In untimed mode, placement and running have no
countdown and Toudou never launches automatically.

### 2.3 Movement and objects

Toudou moves one cell per step in his current direction at a consistent speed.

- **Arrow:** entering the cell turns Toudou in the arrow's direction and consumes the
  arrow.
- **Bush:** Toudou reverses direction without entering the cell.
- **Raised wall:** entering it is impossible and causes a failure.
- **Lowered wall:** walkable.
- **Wall toggle:** entering the cell flips every raised wall to lowered and every lowered
  wall to raised. The new state applies from the next step.
- **Mine:** stepping on a mine causes an explosion. The first orthogonal adjacency arms
  a mine; a second adjacency makes it explode. Mines adjacent to the start are armed at
  launch.
- **Katana:** entering its cell consumes it and cuts the bush directly in front of
  Toudou, using his facing after any arrow turn on that cell. Cutting a plain bush leaves
  ordinary grass; cutting a bush on cut grass leaves cut grass. If there is no bush in
  that cell, only the katana is consumed.
- **Carrot:** collected on entry. Collecting the last carrot wins immediately, even if
  the same step would otherwise trigger an armed mine.
- **Coin:** collected on entry and added to the attempt's score. Each coin can be
  collected only once per run.
- **Vegetable:** collected on entry but is not a win condition. It can be collected only
  once per run.

With the Aimant upgrade, entering a cell also collects uncollected coins in its eight
surrounding cells.

Revisiting the same cell with the same facing is a loop and causes a failure. Carrots,
coins, and the vegetable may be encountered again with another facing, but are not
collected twice.

### 2.4 Failure, stopping, and time-out

While time remains, leaving the grid, hitting a raised wall or mine, and looping cause a
poof back to the start. The attempt returns to placement on the same map with:

- the original map state restored, including walls, bushes, and pickups;
- the placement from the last launch restored;
- the remaining time unchanged.

The **Stop** action has the same effect while time remains. It does not reset the timer.
In untimed mode, failures and **Stop** always return to placement and never cause a
time-out loss.

Once the timer reaches zero, the current run is final. Any failure during that run loses
the level. Pressing **Stop** during a zero-time run also forfeits and loses the level.
The clock reaching zero is not itself a loss: Toudou can still win the final run.

A lost level offers a return to level 1 or the level-select screen. Previously unlocked
levels remain unlocked.

### 2.5 Winning and progression

Collecting the last carrot ends the run immediately in a win. Winning unlocks the next
level and awards score, stars, coins, and any eligible vegetable. Completing level 18
completes the game and grants its completion bonus.

## 3. Levels and map generation

### 3.1 Attempts and difficulty

Each level is a difficulty tier with a fixed time limit and ranges for its object counts.
Counts are rolled randomly for each map. All levels have the same grid size; difficulty
comes from object density, object combinations, arrow budgets, available time, and route
complexity. Route complexity is tier-scaled: early tiers get short, simple routes (2
arrows and minimal waypoint coverage at tier 1), ramping up to full-length winding
routes (up to 5 arrows and a third of the waypoints) by the last tier. The every-coin
star is therefore sometimes unattainable early on; boutique upgrades (Aimant, Flèche +,
Sablier) are what make it reachable later.

Every attempt uses a reproducible seeded map. A poof retries the same map. **Nouvelle
carte** rerolls the current level and starts a fresh attempt.

Maps are solvable by construction. Their intended route:

- collects every carrot;
- collects the vegetable before the last carrot on vegetable levels;
- accounts for wall toggles, mines, and required katana cuts;
- includes the object types introduced by the tier;
- turns often enough for its tier (2 arrows at tier 1, up to 5 at tier 18) and distributes
  carrots across the grid rather than aligning them;
- never places a carrot on a cell orthogonally adjacent to the start (none next to Toudou).

The arrow budget covers the intended route plus at most one spare arrow. Katana stock
covers the intended cuts plus at most one spare, within the tier's rolled count.

### 3.2 Level table

Object counts are inclusive ranges. Walls are shown as raised/lowered.

| Level | Carrots | Bushes | Walls | Mines | Katanas | Cut grass | Time |
|------:|--------:|-------:|------:|------:|--------:|----------:|-----:|
| 1 | 2 | 30–32 | 0/0 | 0 | 0 | 0 | 60 s |
| 2 | 2–3 | 34–39 | 0/0 | 0 | 0 | 0 | 60 s |
| 3 | 3 | 29–33 | 1/0 | 0 | 0 | 24 | 60 s |
| 4 | 3 | 2–4 | 0/0 | 0 | 0 | 30–40 | 60 s |
| 5 | 3–4 | 8–12 | 1–2/0 | 0 | 0 | 20–30 | 60 s |
| 6 | 4 | 16–22 | 2/1 | 0 | 0 | 10–20 | 60 s |
| 7 | 4 | 24–30 | 2–3/1 | 1–2 | 0 | 0–10 | 60 s |
| 8 | 4–5 | 30–36 | 3/1 | 1–2 | 0 | 0 | 60 s |
| 9 | 5 | 34–40 | 3/2 | 0 | 0 | 0 | 60 s |
| 10 | 5 | 38–44 | 3/2 | 0 | 0 | 0 | 60 s |
| 11 | 5–6 | 42–48 | 4/2 | 0 | 1 | 0 | 60 s |
| 12 | 6 | 46–52 | 4/2 | 2–3 | 1–2 | 0 | 75 s |
| 13 | 6 | 50–56 | 4/2 | 3–4 | 2 | 0 | 75 s |
| 14 | 6–7 | 54–60 | 4/2 | 4 | 2 | 0 | 90 s |
| 15 | 7 | 58–64 | 4/2 | 5 | 3 | 0 | 90 s |
| 16 | 7–8 | 62–68 | 4/2 | 5 | 3 | 0 | 105 s |
| 17 | 8 | 66–72 | 4/2 | 6 | 3 | 0 | 105 s |
| 18 | 8 | 70–76 | 4/2 | 6 | 3 | 0 | 120 s |

When lowered walls are present, raised walls and a reachable toggle are also present.
Cut grass forms large coherent blocks rather than scattered single cells.

### 3.3 Jackpotager

Eight of the 18 levels carry one vegetable each: tomato, radish, leek, cauliflower,
corn, yellow pepper, red pepper, or eggplant. The eight levels and their vegetables are
selected once per save, used without repetition, and persisted.

On a vegetable level, the intended route collects the vegetable before the last carrot.
The vegetable is added to the save only when that run is won. A poof or lost run awards
nothing. Once earned, a vegetable is no longer placed when its level is replayed.

Collecting all eight vegetables completes the Jackpotager achievement.

### 3.4 Environment bands

Every 6 levels the map environment changes — purely cosmetic, like the zones of the
classic Sonic games:

| Levels | Environment |
|--------|-------------|
| 1–6 | Meadow (the original look) |
| 7–12 | Autumn — golden dry grass, orange bushes, walls keep their green moss |
| 13–18 | Winter — snow field, snow-dusted cool-green bushes, icy water, snow-capped walls |

A theme recolors the procedural bakes (grass field, island fringe and cliff, pond
water, water glints) and listed sprite families only (bushes, tufts, flowers, the
grass/cut/wall autotiles, the lowered-wall slab). Gameplay-critical sprites — carrots,
mines, coins, vegetables, Toudou, arrows, katanas, the halo, UI — never change color,
so every object stays readable on every terrain; the recolor audit in the tests pins
this. Recolors apply per sprite rect, never atlas-wide (the carrot tops share the bush
greens, so an atlas-wide swap would recolor them too).

Winter grows no flowers and has no butterfly; bush hits poof snow instead of leaves,
and the start-direction band (§2.1) turns ice blue to stay distinct from the snow.
Screen switches re-scope the theme (navigation → `renderer.sync_theme_to_screen`):
non-game screens always resolve to the meadow, so a retained themed atlas, grass field
or shadow palette never leaks into menus, the title or map-less guides; the game screen
derives from the current map's tier. `set_map` is a game-screen operation — its callers
enter through `show_screen('game')` first — and derives the theme from the new map's
tier directly. In-game guide previews follow the board's theme through the shared grass
field and the shared cell-shade color.

## 4. Controls

### 4.1 Pointer and touch

- Select a tool in the palette, then select a cell to place it.
- Select a placed object with the same tool to remove it.
- Right-click removes an arrow.
- Selecting a cell containing the other tool swaps the objects when possible.
- Use the on-canvas buttons for launching, stopping, navigation, purchases, and settings.
- Pinch with two fingers on the board to zoom out/in (§4.6); a finger on the HUD keeps its button press.

A hover or focus indicator shows whether the current cell can accept the selected action.

### 4.2 Keyboard

- **1–4:** select an arrow direction.
- **5:** select the katana.
- **Arrow keys:** move the grid cursor or navigate the current screen.
  Moving the grid cursor pans the camera to keep up to two tiles of view
  ahead of the cursor cell: the camera starts moving when the cursor enters
  a two-tile margin at the view edge instead of waiting for the edge
  itself (§4.4, §4.6) — the keyboard counterpart of the pointer pan;
  during a run the camera keeps following Toudou instead.
- **Tab:** move focus between on-canvas controls.
- **Enter:** place, remove, or activate the focused control.
- **Space:** launch or stop during a level; key auto-repeat is ignored.
- **N:** generate a new map.
- **+ / -:** zoom the board one detent in / out (§4.6; also = / _).
- **Esc:** go back or close a modal.
- **M:** mute or unmute sound.

All controls have a visible focus indicator and a keyboard-equivalent action.

### 4.3 Menu scrolling

Level select, shop, and settings use a clipped vertical viewport when their content
overflows. Each screen has a current offset and a target offset. The target is clamped to
`[0, maxScroll]`; the current offset may temporarily overscroll during direct manipulation.
Entering a screen resets its scroll state.

- **Wheel:** scrolling over an overflowing viewport updates its target. Line-based deltas
  are multiplied by 16 px and page-based deltas by the viewport height. Wheel input outside
  the viewport, on the introduction screen, or when content does not overflow is not
  captured; on the game screen the wheel over the world viewport zooms the board (§4.6)
  and stays inert elsewhere; while a modal is open the wheel only scrolls its overflowing
  content region (below).
- **Focus reveal:** Tab navigation brings an offscreen focused widget into view. Reveal is
  calculated in target-offset coordinates, including while an earlier scroll animation is
  still running. Focus movement on scrollable widgets cancels a fling even when no target
  change is needed.
- **Animated targets:** the offset approaches its target by 25% of the remaining distance
  per 60 Hz frame, with exponential adjustment for the actual frame duration. A remaining
  distance below 0.5 px is snapped to the target.
- **Direct dragging:** vertical movement greater than 8 px from a press inside the viewport
  starts a drag. In-bounds movement is 1:1. Overscroll uses 0.35 resistance beyond either
  edge; content with `maxScroll = 0` remains fixed. Releasing an overscrolled view animates
  back to the clamped edge instead of starting a fling.
- **Fling:** pointer velocity is an exponential moving average (0.6 previous + 0.4 current
  sample). Release starts a fling when speed is at least 0.3 px/ms and the last movement
  was within 100 ms. Velocity decays by 0.95 per 60 Hz frame, adjusted for frame duration,
  and stops below 0.02 px/ms or when further movement would cross an edge.

A new pointer gesture or `pointercancel` stops active dragging, fling, or snap-back and
clamps overscroll. Wheel input and focus movement on scrollable widgets cancel fling;
changing screens resets scroll state. Reduced motion makes target
changes and snap-back immediate and suppresses fling.

The gesture keeps a raw fractional offset for its physics, but the draw path reads it
snapped to the virtual pixel grid (whole multiples of the UI scale): the draw primitives
round differently (wood faces snap to the grid, text and buttons round to whole frame px,
panels draw at exact coordinates), so an unsnapped offset would make them advance in
different step sizes and visibly desync — text and background must scroll exactly 1:1
together. The rest positions (0 and maxScroll) keep the raw offset so content at rest
draws exactly as before, and overscroll offsets still draw past the edges (the rubber
band), in grid steps. Widget hit targets are built from the same snapped offset, so what
is drawn is what is clickable.

Generic modals (win, fail, reset, release notes) draw their content left-aligned below the
title, 12 virtual px from the panel's side edges. When the content is taller than the region
between the header and the button row, it scrolls inside that region instead of being
truncated: the region is clipped, edge fades hint at the hidden ends, and the title and
buttons stay fixed. Scrolling reuses the menu-screen gesture physics of §4.3 through
`AGGestures.create_scroll` — the wheel over the content region and PageUp/PageDown (one
viewport) / Home/End (the ends) set animated targets, vertical drags past the 8 px threshold
run 1:1 with 0.35 rubber-band resistance past the edges, and the release flings or springs
back (it does not click through) — while the arrow keys keep moving button focus. A new
pointer down or `pointercancel` stops modal scroll motion and clamps overscroll like the
screens (§4.3), and closing the modal mid-drag drops the gesture instead of stranding it.
The modal re-derives its geometry when the frame or UI scale changes (window resize): any
in-flight scroll gesture is dropped and the scroll position clamps to the new range. Content
that fits keeps a zero scroll range and draws exactly as before; a frame too short to host
any content region (button row above the header) reports a zero scroll range so no input
scrolls an invisible offset. Words wider than the region are split across lines rather than
clipped. Version tags in the release notes carry a paragraph margin above them.

### 4.4 Game camera pan

A pointer drag greater than 8 px on the game screen enters manual camera pan. Movement is
absolute from the drag start, with screen deltas divided by the board zoom (§4.6). In-bounds
dragging is 1:1. Each axis uses `Renderer.camera_bounds()` independently; an axis where
the world fits the viewport remains fixed and centered — at the default zoom this is the
usual zoomed-in panning view, and zoomed all the way out (§4.6) both axes rest centered.

Overscroll uses 0.35 resistance independently per axis. Releasing an overscrolled camera
animates both targets back through `update_camera` and finishes when both axes are within
0.5 world unit of their targets. Reduced motion snaps back immediately.

An in-bounds release can fling when either axis reaches 0.3 px/ms, using the same 100 ms
window, velocity averaging, 0.95 decay, and 0.02 px/ms stop threshold as menu scrolling.
Screen velocity is converted to world units using the board zoom. An axis that reaches its edge
stops while the other axis can continue.

Follow mode, screen changes, new maps, new pointer gestures, and `pointercancel` cancel
active pan motion and restore clamped camera bounds — and the interrupted gesture never
turns into a click on release. Reduced motion suppresses fling while
leaving direct dragging available.

### 4.5 Guide pop-up

Entering a level opens the general guide when it has not been seen, before placement
starts. Separate one-time guides introduce cut grass, the interrupteur and walls, mines,
and the katana on the first levels where those mechanics appear (currently levels 3, 6, 7,
and 11, derived from the level table). An older save that is already past an introduction
level receives a missed mechanic guide on the first later level where it is present.
Guides due on the same level are queued rather than overlapping.

Each page presents one concept under the **Ange gardien** title and a concept subtitle.
Every page has a fixed 4×3 illustrative scene on a 4:3 preview (128×96 world px),
containing only the
relevant sprites and no board crop or highlight squares. Scenes use the board's procedural
grass texture, autotile edges, cell shading, sprite anchors, and ground/cast shadows. The
general pages cover the goal, arrows, and bushes; the arrow example places Toudou directly
above a right-pointing arrow leading toward the carrot. The switch guide has separate
**Les murs** and **L'interrupteur** pages, with the second showing the mirrored thrown
switch and the raised/lowered walls swapped. The cut-grass page is **L'herbe coupée** and
shows a Toudou-free 2×2 patch with coherent board autotile edges. The katana page uses the
text « Il coupe le buisson devant Toudou ». **Précédent** and **Suivant** navigate the pages,
with **Compris** on the last page.
Left/Right change pages, Home/End jump to the first/last page, Enter/Space activates the
focused button, and Escape dismisses the guide. The modal blocks board placement and camera
panning while it is open, and pauses the placing timer and run simulation so reading never
costs time.

Dismissing an automatic guide persists its own seen flag, so it never reopens automatically.
The general flag and the cut-grass, katana, mine, and interrupteur flags are independent.
The settings **Guide** link opens the complete guide manually; dismissing it records only
the topic groups actually viewed. Guide scaling is capped by viewport height with an
integer cap (whole UI pixels only); short wide screens place the scene beside the text.
The preview scene snaps to whole multiples of the UI pixel scale (128·m·S × 96·m·S for
the 4×3-cell scene, integer m ≥ 1 — m = 1 shows it exactly like in-game) and is omitted
when even one multiple does not fit, rather than drawn off-grid.

### 4.6 Board zoom

The board defaults to the UI scale S — the legible zoomed-in view, exactly as before —
and the player can zoom on demand within [min, S + 1]: the lower bound min is the scale
at which the whole 15×10 grid fits the world viewport ABOVE the HUD bar
(`min(S, worldW/544, worldH/384)`), so nothing hides behind the HUD; the upper bound is
one integer level above the default. Resting zoom snaps to DETENTS — every integer level
in range plus both bounds — so integer levels stay pixel-crisp while the whole-grid view
remains reachable on phones:

- **Mouse wheel** over the world viewport: one detent per notch (100 normalized px,
  wheel down = out), animated (~180 ms, ease-in-out), anchored at the cursor. Over the
  HUD bar or outside the world viewport the wheel stays inert. Small deltas accumulate
  across consecutive wheel events; handling the wheel anywhere else, blocked input, or
  any pointer/key press resets the remainder.
- **Touch pinch** on the board (both fingers over the world viewport): CONTINUOUS during
  the gesture — zoom follows the finger distance ratio, anchored at the midpoint, and the
  midpoint drag also pans. On release or interruption (either finger lifts or is
  cancelled, a modal opens, the screen changes or a transition starts) the zoom snaps,
  animated, to the nearest detent. A finger on the HUD keeps its button press (whatever
  the down order) and never engages a pinch; a second finger cancels a running pan or
  scroll (§4.4) and the interrupted gesture never clicks through. The pinch owns both
  fingers — no placement, pan or click-through — and remaining fingers stay dropped until
  they lift.
- **Keyboard + / -** (also = / _, without Ctrl/Cmd — modified presses stay with the
  browser's own zoom shortcuts): one detent per press, animated, anchored at the
  viewport center.

Every change keeps the world point under the anchor fixed on screen and clamps the
camera into its bounds; steps chain from the running animation's target so rapid inputs
each advance a level. User zoom yields follow mode (like a pan starts one), and a resize
or a reduced-motion change finishes a running step instantly at its target. Reduced
motion applies steps and snaps instantly. Screen switches
and level entries reset the zoom to S; poofs and map rerolls (N) keep it. Between
detents (mid-gesture or mid-animation) the board scale is fractional: sprites snap to
the backing-pixel grid and board floating text rides the integer UI grid (§7.1). Wheel,
pinch and keys are inert while a modal or transition is open.

## 5. Score, rewards, and persistence

### 5.1 Score and stars

Coin values are:

| Coin | Value |
|---|---:|
| Green | 10 |
| Blue | 25 |
| Red | 50 |

A won attempt scores:

```text
collected coin values
+ 5 × whole seconds remaining
+ 100 × level number
+ 500 when completing level 18
```

The time bonus is zero after time-out and in untimed mode, so untimed scores remain
finite. Stars are awarded per level, with the best result kept:

1. one star for winning;
2. one additional star for collecting every coin;
3. one additional star for finishing with at least 30% of the attempt's total time left;
   this star is automatically satisfied in untimed mode.

### 5.2 Coin wallet and boutique

Coins collected during a won attempt also credit the local coin wallet. Lost attempts
award no wallet currency. The wallet is the only boutique currency.

| Upgrade | Maximum | Prices | Effect |
|---|---:|---:|---|
| Flèche + | 3 levels | 50 / 100 / 200 | +1 joker arrow per purchased level |
| Katana + | 3 levels | 50 / 100 / 200 | +1 katana per purchased level |
| Katana ∞ | 1 | 1000 | Unlimited katana stock |
| Sablier | 4 levels | 150 / 300 / 600 / 1200 | +15 seconds per purchased level |
| Aimant | 1 | 150 | Collect coins in the eight neighboring cells |

Upgrades are permanent for the save and apply at the start of each attempt. Purchases
are deducted immediately and cannot exceed the available wallet balance.

### 5.3 Local save

The game persists locally:

- unlocked levels;
- best stars and best score per level;
- total accumulated score;
- coin wallet and owned upgrades;
- Jackpotager level assignments, collected vegetables, and achievement state;
- sound, music, and opt-in untimed-mode settings;
- general guide seen state and independent cut-grass, katana, mine, and interrupteur guide flags.

Compatible older saves are migrated without discarding valid progress. Invalid or
incompatible save data starts a fresh game rather than breaking the page. Resetting the
save requires confirmation and returns to the title screen. Saves from older versions migrate with the guide flags unset,
so the general guide opens on their first level entry and each missed mechanic guide can
appear on its introduction level or a later level where the mechanic is present.

## 6. Screens and user interface

The complete game is presented in one canvas, with separate accessible text equivalents
outside it.

1. **Introduction:** the title emblem (a giant hand-drawn-style carrot
   lying flat behind the gold « Ange gardien » lettering, tilted slightly
   clockwise with about half of it overflowing above the text,
   `sprites-pixel/title.px` baked by `graphics-lab/gen_title.js`) with a
   small build-version line under it
   (« beta build vNN », the version the service-worker cache name derives
   from), animated meadow and Toudou, **Jouer**, and the homage disclaimer.
2. **Level select:** 18 level buttons with stars and best scores, Jackpotager
   progress, and access to settings, boutique, and save reset. The header shows
   the title and the Jackpotager block only — no total-score or coin-wallet
   readouts (the wallet stays visible in the boutique) — and its height hugs
   the remaining content in every tier.
3. **Game:** board, tool palette and remaining stocks, joker count, timer (or an infinity
   symbol and full bar in untimed mode), level vegetable,
   and **Lancer/Stop** and **Niveaux** actions. Win and fail modals show the relevant
   result and navigation actions. Onboarding guides open as paged pop-ups on level entry.
4. **Boutique:** wallet balance and one row per upgrade with its icon, level, price, and
   purchase state; the cards column is capped at 480 virtual px and centered on wide
   frames (narrower frames keep the full-width column), and **Retour** stays fixed at
   the bottom, outside the scroll region, sized like the level-select nav buttons
   (100×32 virtual px, 12 px above the bottom edge). The narrow header reclaims the
   slot the old top Retour left; without a status message the header hugs the title
   and wallet (the list starts one small gap below the coin), and the status reserve
   exists only while a message is shown. On frames too short to show one full card row
   above the button, the header compacts (smaller title, tighter wallet/status) until
   one full row fits. The wallet coin stays vertically centered on the « Pièces » text.
5. **Settings:** one panel that respects frame margins and shrinks on narrow screens holds
   all the content stacked vertically — the sound, music, and **Minuteur désactivé**
   toggles and the **Guide** / **Notes de version** links are 24 virtual px tall with
   small-font labels and sit 2
   virtual px apart (rows hug their 14 px checkbox/label content), the links aligned with
   the checkboxes (same color as the row labels, always underlined so they read as links,
   full-width click targets, the rows' focus ring), then a red-tinted **Réinitialiser**
   button 6 virtual px below with side margins inside the panel as the last element (with
   save-reset confirmation); **Retour** stays fixed at the bottom, outside the scroll
   region, sized like the other pages' nav buttons (100×32 virtual px, 12 px above the
   bottom edge — identical geometry to the boutique's Retour), and returns to the level
   select. Labels never spill past the panel or a button
   face: on narrow screens each label drops to the largest integer text scale that fits
   (minimum 1, so glyphs stay on the pixel grid), text and underline shrinking together.
   The Guide link opens the complete paged guide
   manually; the Notes de version link opens a modal listing the last published build
   versions with brief change notes (newest first, capped at 8).

The win modal shows the score breakdown and stars. The fail modal announces time-out and
offers level 1 or level select.

## 7. Presentation

### 7.1 Visual direction

The game uses original, cute pastel pixel art: a chibi rabbit, a meadow island surrounded
by water, soft outlines, and a shared limited palette. Gameplay takes place in a fixed
544×384 framebuffer with a 15×10 board of 32×32 tiles. The display scales with nearest
neighbor sampling so pixels remain sharp.

The map environment changes every 6 levels (§3.4) — meadow, autumn, winter. Themes are
data-driven (`src/render/themes.mjs`): per-theme palettes drive the procedural bakes,
and per-sprite-rect recolor maps bake a cached atlas variant per theme (`set_theme` in
`src/render/sprites.mjs`); the meadow keeps the original atlas untouched.

**Uniform pixel scaling.** The whole game renders on ONE global integer pixel scale S,
derived from the safe frame on every resize (S = max(min, floor(min(frameW/544,
frameH/384))), min = 1 on desktop, 2 on touch). One virtual pixel is S CSS px on every
screen and in every UI space. Every rasterized element snaps to this grid: sprites,
text and particles draw in world/UI units under the integer scale; the wood texture
and the vegetable glow bake at virtual-pixel resolution and upscale by an integer
factor; menu and title backgrounds bake at the visible world size and draw at S with
integer offsets; guide preview scenes snap to whole multiples of S; dither cells snap
to S. **Board zoom.** The game world renders at the board zoom Z, which DEFAULTS to S (the
legible zoomed-in view) and which the player can zoom on demand (§4.6) within
[min, S + 1], resting on detents (integer levels plus both bounds). Between detents —
mid-pinch or mid-animation — Z is fractional: sprites snap to the backing-pixel grid
under the fractional transform, and board floating text detaches from the world
transform to ride the integer UI grid at an integer scale derived from Z (never below
1), so glyphs stay crisp. Deliberate exceptions: the fractional board zoom between
detents; transition motion (iris edge, content slides) stays smooth; fractional
device-pixel-ratio displays cannot factor into whole numbers (`Natif` falls back to
device-pixel rendering there; reduced policies use the CSS upscale below); guide and intro modals cap their local scale by
viewport height (integer cap, never above S) so short frames stay readable; and the
per-font text shadow keeps a flat unscaled offset/blur (1px small font, 2px big font) —
finer than the glyph grid at S > 1, a deliberate look.

The `Rendu` setting selects the presentation policy. `Automatique` is the default for
fresh saves and for existing saves whose saved value is missing or invalid; explicit
`Natif` and `Performance` choices are preserved. `Natif` preserves the rules above.
`Performance` forces reduced presentation on every DPR; `Automatique` applies that
reduction only for non-integer DPR above 1 and otherwise preserves `Natif`. For DPR >= 1,
reduced presentation uses `renderScale = dpr`, hence a CSS-pixel backing store and
`baseScale = 1`; the final CSS upscale may be fractional and pixel widths may be uneven.
This is an explicit usability-over-eye-candy exception, not a change to gameplay geometry,
pointer mapping, text content, or dynamic chrome.

Seasonal level-button snow and leaf ink has a usability exception: when the button's
supported axis-aligned CTM has a non-integer x or y scale, or when reduced presentation
is explicit, only the wood face and dynamic chrome are drawn. The artwork theme and
legacy disabled geometry are retained; locked buttons use the same padded scratch
composite with seasonal detail dispatch omitted. Under `Natif`, integer-scale and
fractional-translation behavior is unchanged; unknown and rotated CTMs retain their
legacy fallback path under every policy.

**Softened corners.** Every procedural UI frame — buttons, panels, modal and
shop cards, checkboxes, the guide preview frame — leaves its four corner
pixels unpainted so the background shows through: a one-virtual-pixel radius
on the same grid as everything else (`UI_CORNER_R`, `fill_soft_rect` and
`fill_soft_ring` in `src/render/ui.mjs`; the wood bake notches its corner
texels). Overlays that follow a frame (the disabled veil, the hover wash,
the selected ring) skip the corners the same way, with disjoint rects so
translucent fills are never double-painted. Sprite-drawn chrome (the game's
deck slots), the timer and HUD bars, and the focus rings keep square corners.

The board has a subtle alternating-tile shading aid. Tall objects overflow into the tile
above and occlude objects behind them in row-major order. Placed items, pickups, Toudou,
and scenery use consistent contact or cast shadows.

Menus use sky, clouds, hills, and water. The introduction instead uses a
full-screen perspective grass meadow with a strolling Toudou under the same
drifting clouds as the menu screens: the scene covers the whole viewport edge
to edge (no letterbox), top-anchored whenever the ground line allows so the
drifting sky stays visible even on ultrawide screens; the ground line itself
is visible on every aspect ratio. While a window drag is actively resizing the
viewport, the meadow bakes at reduced density (sparser blades, coarser dither)
to keep the drag responsive, and returns to full density on the first quiet
frame. The title emblem draws at an integer scale fitted to the text column
width, the desired scale, and the free band above Toudou's worst-case halo
top — the emblem is much taller than plain text, so the band cap keeps it
from covering him on short frames; when the **Jouer** button cannot take its
bottom slot (below Toudou) the cap reserves the button's band too, so a
non-grazing slot exists whenever the viewport allows one. The **Jouer** button
is bottom-aligned, just
above the homage disclaimer; on short screens where that would cover Toudou it
moves up between the title and his halo, and never covers him — when the free
band cannot fit the button it grazes the title instead, and the title UI scale
is capped by viewport height so short landscape phones keep everything
readable. The disclaimer never covers Toudou either: when the bottom-anchored
slot would cross his band it moves up just above his halo, under the button.
In portrait orientation the title drops below the sky strip and the disclaimer
wraps onto several lines rather than shrinking below a readable size; in
landscape it wraps too when even the smallest size would overflow. Under
`prefers-reduced-motion` the sky is static on every screen (clouds, sun,
Toudou's stroll). Gameplay includes procedural grass, calm animated
water, swaying plants, drifting clouds, and a butterfly that may fly over water but lands
only on board tiles.

### 7.2 Animation and feedback

Animation communicates game state:

- Toudou idles, blinks, hops, turns, lands, eats, becomes dizzy, poofs, and celebrates.
- Arrows and katanas appear, disappear, bob, and are consumed with visible feedback.
- Carrots, coins, and vegetables have pickup animations and sound.
- Wall toggles animate every affected wall and emit dust.
- Bush hits shake the bush and eject leaves; cut bushes also eject leaves.
- Leaving the grid produces a jump: water edges end in a plunge and splash, while on
  short frames the south edge can disappear behind the HUD.
- Menu scrolling and camera panning provide direct manipulation, animated target tracking,
  fling inertia, and rubber-band edge feedback as specified in sections 4.3–4.4.
- Floating text, particles, confetti, and screen shake reinforce pickups and outcomes.
- The title ↔ level select switch plays a dithered fade through the panel cream:
  the old screen's last frame is snapshotted, an ordered 8×8 Bayer dither of
  cream pixels (cells snapped to the pixel grid, ≈4 CSS px) grows to full
  coverage over ~320 ms, then shrinks away over ~320 ms to reveal the new screen.
- Entering or leaving a level plays a black iris wipe. Entering (from the
  level select or the win/fail modals): a black circle grows from the pressed
  button over ~640 ms until it covers the old screen, a ~200 ms hold pauses
  on full black between the two circles, then the new level opens as a
  visible circle growing from Toudou's cell over ~480 ms, the black receding
  outside it. Leaving (Niveaux, Esc, or the modals' Niveaux): the black grows
  from the pressed button — from Toudou when there is no button (Esc) — and
  the level select opens from the canvas center. Iris and push progress are
  ease-in-out (smootherstep, quintic). While any transition overlay runs, pointer and
  keyboard input are ignored and the placement timer and run simulation
  pause, so a transition never costs time.
- The level select, boutique and settings screens sit on a horizontal shelf
  (settings left of the select, boutique right) and switch with a parallax
  push (~360 ms, single phase, ease-in-out smootherstep): the old screen's content —
  captured as a transparent layer, background excluded — slides out one side
  while the new screen's live content slides in from the other, over the
  live menu background, which glides at a fraction of the content speed to a
  new resting offset and STAYS there after the push (constant integer scale,
  sway quantized to whole world pixels; the menu bg bakes at the visible world
  size and carries baked bleed on each side that absorbs the sway, so no
  edge is ever exposed and nothing is stretched or zoomed). Moving right along the
  shelf (toward the boutique) pushes the content left; moving left (toward
  the settings) pushes it right.

Reduced-motion mode removes travel and ambient animation, uses static frames and instant
movement, switches screens without any transition, and suppresses or reduces shaking,
particles, and other nonessential motion.
Menu target changes and snap-back are immediate, fling is disabled, and direct dragging
remains available with rubber-band feedback. Gameplay and feedback remain available.

### 7.3 Audio

All sound effects and music are synthesized; no recorded audio assets are required.
Effects cover movement, turning, pickups, cutting, bouncing, toggles, launching, poofs,
explosions, wins, losses, and UI actions. Every effect — UI sounds and game-event
sounds alike — plays through the audio module's single `sfx(kind, ev)` entry point;
the game-event router `event(kind, ev)` additionally switches the music context and
delegates the event's sound to `sfx` (the launch whoosh rides this path). One game
step arrives as a single composite `move` event carrying every side effect, so its
sound case only fans out to atomic kinds (`step`, `turn`, `carrot`, `coin`,
`vegetable`, `aimant`, `mine_arm`, `toggle`, `cut`) — each effect stays independently auditionable.

Generative music has navigation, placement, and running arrangements. Running music uses
a faster arrangement aligned with Toudou's movement. The navigation theme layers a
square-wave counter-melody (half notes answering the lead) and a sustained pad (chord
roots and fifths) over the lead, arpeggio and bass via the score's `extra` tracks.
Audio starts only after user
interaction. Sound and music can be controlled independently and their settings persist.

The music engine is SPC700-style: lead and harmony voices play duty-cycle pulse waves
(12.5% / 25%, cached Fourier PeriodicWaves), notes carry ADSR envelopes, the lead adds
vibrato from a shared per-voice LFO fading into each note's detune, and a filtered
feedback delay on the music bus gives per-voice echo sends with a delay time of one
eighth note per arrangement. Running percussion mixes a pitched kick with a pitch drop
and filtered noise snares and hats from a shared white-noise buffer. Voice recipes live
in the score data module's (`src/audio/score-data.mjs`) `VOICES` table with per-score
overrides in each `SCORES` catalog block and are
resolved at emission time from the active arrangement — score entries stay pure
pitch/rhythm data. The voice system is extensible: an instrument is a recipe in
`VOICES` plus a name in `VOICE_NAMES`, and a score adds composed tracks for more
instruments through its `extra` list (one `{ voice, lines, gate }` entry per voice,
volume from the score's `mix` block); the debug gallery auditions every instrument. The echo chain is rebuilt on every arrangement start (no stale tails)
and faded out on mute. Sound effects keep the plain oscillator path.

Winning a level plays a composed one-shot fanfare (C major, three bars, 2.4 s) through
the music voices — pulse lead with vibrato, harmony, bass, and a snare roll into the
final hit — over a fresh echo chain, while the background music stops. The fanfare is
compiled as a score like the arrangements (same token format, same event shape, same
voice recipes), except `loop: false`: the shared transport start schedules all its
events up front instead of running the lookahead loop. After the
fanfare the music stays silent: the next music plays only when the level is closed —
the next context selection (leaving the game screen, replaying, launching) resumes it.
The fanfare is governed by the music toggle like any music.

## 8. Accessibility and platforms

- The full game is playable by keyboard with visible focus.
- A screen-reader text mirror exposes the board row by row, including objects, pickups,
  placements, Toudou's position and facing, the keyboard cursor, remaining stocks, timer
  state, and wall states. It refreshes after placement, removal, and cursor movement,
  and whenever the displayed whole second changes.
- The **Minuteur désactivé** setting is an explicit, persisted opt-in for players who need
  untimed play. It disables the countdown, automatic launch, and time-out losses; the HUD
  and screen-reader mirror expose the untimed state. It is never inferred automatically.
- A polite live region announces cursor coordinates, placements, pickups, toggles,
  timer-setting changes, time-out, wins, and losses.
- Pointer and touch targets remain usable at the displayed scale.
- Reduced-motion preferences are respected without removing game information.
- The layout adapts to desktop and mobile screens: the top and side safe-area
  insets are respected (status bar, notch, rounded corners), while the bottom
  inset is reclaimed — the UI frame runs to the bottom edge of the screen, so
  the HUD bar, menus and modals use the home-indicator space.
- The installable PWA launches standalone and caches its application shell for offline
  play.

## 9. Scope exclusions

Version 1 does not include solution hints or an auto-solver, accounts, online leaderboards, a
real-money or prize economy, Prizee assets, non-French locales, 3D/WebGL rendering, or
the original cross-run « quête de la soupe » mechanic.
