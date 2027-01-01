# Agent guide — Ange Gardien

This guide applies to the Ange Gardien app in this directory. See the
[repository guide](../AGENTS.md) for cross-project conventions and shared root files.

Read [the product specification](SPEC.md) before changing game rules,
progression, controls, accessibility, or presentation. Ange Gardien is a French-language,
non-commercial homage with original art and audio; do not introduce Prizee assets or
trademarks.

## Run locally

There is no application build step and there are no runtime package dependencies. From the
repository root, serve the site with any static HTTP server, for example:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/ange-gardien/>.

## Test

Node 26 or newer is required for the unit tests and for every generator/packer script,
and `npm install` is not needed. The recommended LTS
version is pinned in `.nvmrc`; run `nvm use` from this directory if you use nvm.

```bash
# From the repository root
node --test ange-gardien/tests/test.mjs

# Or from ange-gardien/
cd ange-gardien
npm test
```

The suite covers game rules and generation, saves, layout, gestures, rendering, audio,
PNG encoding/decoding, generator correspondence, and the service worker. Keep it fully
green. Do not skip PNG or generator tests; they are expected to run in Node too.

`tests/test.mjs` loads every case file listed in its `CASE_FILES` array. Register
new test files there. The harness builds the flat `E` environment from real ES module
imports (no source transformation). Browser scripts are evaluated with `new Function`;
return the symbols a test needs explicitly. The shared helpers are `read_src`, `test`,
`assertEqual`, `assertTrue`, and `assertDeepEqual`.

`tests/test-app.js` is the composition smoke test: it boots the real
`src/ui/app.mjs` in Node against a fake browser (Proxy 2D context, fake DOM,
Map-backed localStorage, classic scripts loaded with `vm.runInThisContext` in
index.html order) and drives a full flow — title, level select, guide,
solution placement, launch, win — through the hash-gated `window.__AG`
harness. It catches wiring and load-order regressions the isolated unit
cases cannot see; keep it registered last in `CASE_FILES` (it installs and
then removes its fake globals).

For browser-level checks, use:

- `tests/test-ui.html` for the UI flow;
- `tests/test-render.html` for rendering;
- `tests/test-seasonal-button-cache.html` for real-canvas seasonal cache, raw-clip, transition-capture, and scale/phase regressions;
- `tests/test-grass-field.html` for real-canvas grass baking, RNG/fallback compatibility, and renderer cache identity — it also bakes a visible meadow/autumn/winter grass strip on its canvas (the checks themselves are pixel-exact and draw nothing on screen);
- `debug/index.html` for the debug-page index and browser harness links;
- `debug/sprites.html`, `debug/autotile.html`, `debug/audio.html`,
  `debug/particles.html`, `debug/transitions.html`, `debug/glow.html`,
  `debug/themes.html`, `debug/levels.html`, and `debug/font.html` for focused visual debugging
  (each reports a self-check on its RESULT line). `debug/font.html` tries arbitrary text with the
  current proportional rendering (both fonts always shown) and inspects the per-glyph metrics.
  `debug/levels.html` is an interactive level generator: pick a tier, seed, and optional vegetable,
  then inspect the map, solution path, arrow budget, and constraint checks.
  `debug/audio.html` auditions the SFX (each button shows its waveform, rendered offline through
  the engine into an `OfflineAudioContext` — see `render_sound` in `debug/audio-debug.mjs` — plus
  its duration) and every music score (three looping arrangements plus
  the one-shot win fanfare) with per-voice solo/mute; clicking a score strip restarts that score
  from the clicked beat (`set_context(name, fromBeat)` / `play_fanfare(fromBeat)` seek by shifting
  the transport origin). The voice board follows the engine's voice list (`_music.voiceNames`) and
  can audition each instrument through its recipe (`_dev.audition` — the demo phrase plays through
  the music path, echo and vibrato included, without ever starting a score transport).

All of these pages must be served over HTTP from the repository root
(`python3 -m http.server 8000 --bind 127.0.0.1`, then
<http://127.0.0.1:8000/ange-gardien/tests/...>): ES modules are CORS-blocked
on `file://`, which leaves a page stuck on its `pending` placeholder. Each
page reports `RESULT PASS` / `RESULT FAIL` in its `#result` div. The simple
server sends no `Cache-Control`, so browsers may heuristically serve a stale
copy after an edit — hard-refresh or append a query string when iterating.
`tests/test-seasonal-button-cache.html` is the heaviest page (many canvas
readbacks — expect seconds, and Chromium can be slower than Firefox); its
traced-alpha assertions compare with a tolerance because Firefox reads
`globalAlpha` back at float32 precision (0.34999999403953355 for 0.35) while
Chromium uses float64 — the rendered pixels are byte-identical either way.
The page also pins every 2D canvas to the CPU backend (`willReadFrequently`)
before any canvas is created: the byte-exact oracle comparisons are only
stable on one rasterizer, because GPU backends round premultiplied-alpha
round-trips and fractional-CTM nearest-neighbor sampling differently, and the
tracer's mid-draw `getImageData` readbacks can demote GPU canvases mid-test
(desktop GPU runs failed with max=1..64 pixel deltas, often from frame 3 on,
while software runs pass). Expect roughly 1.5-3 GB peak memory — the page
compares full-canvas pixels across ~100 cases; it is a dev tool, not a leak.

Append `#debug` to the app URL to expose `window.__AG`, which provides frame stepping,
tapping, keyboard input, widget inspection, and state inspection helpers.

Browser-flow caveat: `tests/test-ui.html` rolls a random map per load (pin it with `#s=<seed>`
in the URL hash, e.g. `tests/test-ui.html#debug&s=5`) and drives the game with hardcoded
544×384 framebuffer coordinates, so it is seed- and window-size sensitive. Open it at
exactly 544×384 (the header auto-hides at that height, making the canvas exactly
544×384 CSS px); at other sizes its blind taps miss. Some seeds also poof before the
win check when the follow camera has panned (start cell near the bottom rows) — a
harness limitation, not a game bug; retry with another seed. `#debug&s=5` completes
the whole flow end to end.

## Architecture

Browser runtime scripts live in `src/`, grouped into `core/`, `ui/`, `render/`,
`audio/`, and `generated/`. `sw.mjs` remains at the app root for service-worker
scope; Node tools, tests, and standalone debug pages stay outside `src/`.

| File | Responsibility |
| --- | --- |
| `src/core/levels.mjs` | Pure data tables: `LEVELS`, `VEGETABLES`, `VEGETABLE_BY_ID` — leaf module, zero imports |
| `src/core/release-notes.mjs` | Pure data: published build versions with brief change notes for the settings release-notes modal (`RELEASE_NOTES` newest first, `RELEASE_NOTES_CAP`) — leaf module, zero imports |
| `src/core/engine.mjs` | Canonical game rules, run state, placement, scoring, cell constants, RNG, grid helpers |
| `src/core/run-loop.mjs` | Native run-loop factory with injected engine timer/step dependencies |
| `src/core/map-generator.mjs` | Seeded, solvable map generation (`generate_map`, `roll_vegetable_levels`) |
| `src/core/autotile.mjs` | Autotile mask/kind/sprite-name computation |
| `src/core/storage.mjs` | Native local-storage helpers re-exported from the shared root `storage.mjs` |
| `src/ui/guide.mjs` | Native guide factory with injected level data, cell constants and `CELL`; owns the canonical preview scene geometry — `scene()` stamps `w`/`h` + `worldW`/`worldH` once, consumers read the stamped contract |
| `src/ui/guide-flow.mjs` | Native guide queue, page layout/navigation, modal lifecycle, and seen-state persistence with explicit shared-state adapters |
| `src/ui/modal-flow.mjs` | Native generic modal layout (re-derived when the frame or UI scale changes), content scrolling through the shared `AGGestures.create_scroll` physics (dedicated `modal` channel), focus, button activation, iris origins, and keep-open behavior with explicit shared-state adapters |
| `src/ui/navigation.mjs` | Native screen transitions, Escape back-policy, guide/status cleanup, cache invalidation, renderer/audio screen resets, and environment-theme re-scoping (`sync_theme_to_screen`) |
| `src/ui/attempt-flow.mjs` | Native attempt creation, run-state progression, rewards, loss/win modals, and delayed win delivery with explicit shared-state adapters |
| `src/ui/frame-flow.mjs` | Native UI dispatch and frame loop owning frame timestamps, scroll/run-loop advancement, auto-launch, guide retries, and delayed wins |
| `src/ui/menu-actions.mjs` | Native save loading/persistence, seeded starts, sound/music/timer toggles, reset, purchases, and central action dispatch |
| `src/ui/debug-flow.mjs` | Native header-logo slicing and hash-gated `window.__AG` debug harness with explicit DOM, renderer, state, and event adapters |
| `src/core/save.mjs` | Native save factory for creation, validation, migration, and rewards, with injected game-data dependencies |
| `src/ui/layout.mjs` | Responsive widget geometry, scroll metrics, modal fitting, and pure view geometry (`inset_frame`, `canvas_insets`, `reclaim_bottom` — the bottom-inset reclaim policy, `chrome_rects`, canvas↔frame converters, `pick_widget`) |
| `src/ui/intro-layout.mjs` | Title-screen (intro) layout split from `layout.mjs` (`AGIntroLayout`): ui scale, title position, the canonical Jouer button band, sprite fit, word wrap and the full `intro_screen` geometry, reusing the `AGLayout` primitives |
| `src/ui/gestures.mjs` | Explicit scroll/pan state machines and motion physics |
| `src/render/clip-state.mjs` | Generic canvas clip-state ownership: trusted context registration, raw-clip fallback, rectangular CTM tracking, and reset/restore handling |
| `src/render/renderer.mjs` | Renderer constructor, frame presentation, board composition, shared constants (`RENDER_W`, `RENDER_H`, `CELL`, etc.), `angle_for_dir`, `ease_in_out`, environment-theme resolution (`sync_theme_to_screen` — the single screen/map → theme boundary); a live run must be driven through the frame flow's simulation callback — `frame()` without it warns once per run |
| `src/render/camera.mjs` | Visibility, camera bounds/follow/pan, keyboard cursor reveal (`reveal_cell` — leads the arrow-key cursor by up to two tiles so the camera pans before the selector reaches the view edge), screen-to-world conversion, and the board zoom: range (`min_board_zoom`, `max_board_zoom` = S + 1), detents (`board_zoom_detents`), anchor-preserving apply (`apply_board_zoom`, `set_board_zoom`), animated steps/snap (`step_board_zoom_detent`, `snap_board_zoom`, `animate_board_zoom`, `update_zoom_anim`), clamping and reset (extends `Renderer.prototype`) |
| `src/render/sprites.mjs` | Atlas loading, sprite drawing/tinting, glow/ground-shadow caches, and the environment-theme atlas bake (`set_theme`, `_theme_atlas` — extends `Renderer.prototype`) |
| `src/ui/frame.mjs` | Viewport frame wiring: the safe-area probe (`AGFrame.read_safe_insets`), canvas-relative insets, `compute_ui_layout`, and `draw_ui_framed` — the single UI-draw transform choke point every UI-draw path uses (extends `Renderer.prototype`) |
| `src/render/animations.mjs` | Sprite animation timing and frame selection (`ANIMS`, `anim_frame`, `anim_frames`, `anim_duration`) |
| `src/render/grass.mjs` | Procedural grass and meadow field bakers and color ladders; `bake_grass_field_canvas` owns the fresh-canvas accelerated route, while context/RNG callers retain legacy `bake_grass_field` |
| `src/render/themes.mjs` | Pure data: environment themes (meadow/autumn/winter per 6-level band, SPEC §3.4), `theme_for_tier`, per-sprite-rect recolor rules — leaf module, zero imports |
| `src/render/` — `background.mjs`, `board.mjs`, `text.mjs`, `ui.mjs`, `particles.mjs`, `toudou.mjs`, `butterfly.mjs`, `effects.mjs` | Focused drawing and effect modules (extend `Renderer.prototype`) |
| `src/render/seasonal-button-cache.mjs` | Seasonal level-button artwork, clip-safe bounded raster caches, and wood-face presentation policy |
| `src/render/transition.mjs` | Screen-transition state machine (dithered fade, iris wipe, parallax menu push), Bayer dither tiles, content-layer capture, `AGTransition`, and the `Renderer.prototype.draw` wrap that composites the frames |
| `src/core/version.mjs` | Build-version single source for the service-worker cache and title text |
| `src/generated/sprites-pixel-data.mjs` | Generated native module exporting `SPRITES_ATLAS` and `SPRITES` |
| `src/ui/input.mjs` | Native input factory for event timestamps, coordinate conversion, UI/world hit-testing, wheel-scroll orchestration, and board-zoom wheel steps |
| `src/ui/keyboard.mjs` | Native keyboard mapping, modal/game navigation, cursor movement, and board zoom keys with explicit event state and action callbacks |
| `src/ui/pointer.mjs` | Native pointer, pan/scroll drag, pinch-to-zoom (multi-pointer tracking with dropped-finger ownership and independent UI presses for non-gesture fingers), hover, cancellation, and context-menu orchestration with owned transient tracking |
| `src/ui/widgets.mjs` | Native widget factory for geometry, state, lookup, focus, scrollability, and iris anchors |
| `src/ui/widget-flow.mjs` | Native layout/widget coordinator owning layout and widget caches, text wrapping, scrolling, lookup, and focus reveal |
| `src/ui/accessibility.mjs` | Native live announcements, level instructions, vegetable labels, and screen-reader board mirror text |
| `src/ui/menu-screens.mjs` | Native intro, level-select, shop, and settings rendering with explicit state, widget, layout, and scaling dependencies |
| `src/ui/overlay-screens.mjs` | Native guide and modal rendering with explicit modal, page, focus, and scaling dependencies |
| `src/ui/game-screen.mjs` | Native game chrome and deck rendering with explicit run, map, selection, widget, and scaling dependencies |
| `src/ui/game-actions.mjs` | Native placement, launch, and stop orchestration with explicit run, selection, renderer, engine, audio, and state-change dependencies |
| `src/ui/app.mjs` | Event wiring, boot, and app composition — imports all runtime modules |
| `src/audio/score-data.mjs` | Pure score data, no functions and no state, organized in two parts: shared tables drawn on by every score (note table `SEMI`, voice list `VOICE_NAMES` and recipes `VOICES` — adding an instrument means a recipe plus a name here — chord dictionary `CHORDS`, the shared chord `PROGRESSION`, percussion/echo recipe numbers) and the `SCORES` catalog — one self-contained block per score (`navigation`, `placing`, `running`, `fanfare`) with its label, playback policy (`loop`), tempo, lead articulation, mix, voice overrides, length, and note material (composed lines, generated-track styles, or `extra` composed tracks for more instruments) |
| `src/audio/score.mjs` | Score compiler, no Web Audio and no state: the common score parser (`parseScore` — one `NOTE:beats` token reader shared by every score), note utilities (`note_freq`), and generic builders that read each score's own catalog block with no per-score branching, producing score events (`CONTEXTS` — the looping arrangements; `FANFARE_SCORE` — the one-shot win fanfare) |
| `src/audio/engine.mjs` | Native audio factory with injectable audio-context and timer dependencies: Web Audio graph (echo bus, voice buses), the shared transport start (`start_score` — fresh echo chain, per-voice vibrato LFOs, echo sends; looping scores run the lookahead scheduler, one-shot scores schedule all events up front; an optional `fromBeat` seeks by shifting the origin), synthesis (`tone` SFX path with the single mute boundary, `music_tone`, `noise_hit`, pulse waves), context switching, and the win fanfare (`play_fanfare` plays `FANFARE_SCORE` once — after it, music stays silent until the next context selection resumes). Every sound effect — UI and game-event alike — plays through the single `sfx(kind, ev)` entry point; `event(kind, ev)` routes game events to music contexts and delegates their sounds to `sfx`. The composite `move` event (one per game step, carrying every side effect) is a thin fan-out to atomic kinds (`step`, `turn`, `carrot`, `coin`, `vegetable`, `aimant`, `mine_arm`, `toggle`, `cut`), each auditionable on its own. Imports sound data from `score-data.mjs` and compiled scores from `score.mjs` |
| `sw.mjs` | Offline application-shell caching |

Keep game-rule decisions in the engine rather than duplicating them in UI or rendering.
Prefer focused modules over adding substantial new responsibilities to `src/ui/app.mjs`
or `src/render/renderer.mjs`, which are already large.

## Development conventions

- Production runs on native ES modules without a bundler. All runtime code lives in
  `.mjs` files with explicit imports; `src/ui/app.mjs` is the composition root that
  imports every module. `src/core/storage.mjs` re-exports the shared root `storage.mjs`,
  `src/generated/sprites-pixel-data.mjs` is packer output, and `src/core/version.mjs`
  is the service-worker version source. Follow the local `var`/function/prototype style
  in runtime modules. Tests use modern JavaScript.
- Gameplay uses a fixed 544×384 framebuffer and a 15×10 grid of 32×32 tiles, scaled with
  nearest-neighbor sampling. Use `AGLayout` for UI geometry and `Renderer.camera_bounds()`
  for camera limits instead of hardcoding viewport-specific positions. Check small screens.
- **Uniform pixel scaling** (SPEC §7.1): one global integer scale S per resize —
  `Renderer.zoom` and `uiLayout.scale` are the same value (`compute_ui_scale`). One
  virtual pixel is S CSS px everywhere in UI space. The game world renders at the
  BOARD zoom `Renderer.boardZoom` (camera.mjs): it defaults to S — the legible
  zoomed-in view — and the user can zoom on demand (wheel over the world
  viewport, two-finger pinch on the board, +/- keys; SPEC §4.6) within
  [min_board_zoom(), max_board_zoom() = S + 1]. Resting zoom snaps to detents
  (integer levels plus both bounds): wheel notches and key presses step one
  detent each (animated ~180ms), the pinch is continuous and snaps to the
  nearest detent on release; reduced motion applies everything instantly.
  Screen switches and level entries reset it to S (navigation.show_screen);
  poofs and map rerolls keep it. Between detents it is fractional. Every
  world-space consumer uses `boardZoom` (draw transform, camera
  bounds/follow/pan, `screen_to_world`/`pick`, iris anchors, debug
  `tap_world`, the glow no-CTM fallback); menu/intro bakes keep S. Board
  floating text draws in frame space at an integer scale derived from
  `boardZoom` so glyphs stay on the UI grid. New rasterized elements must snap to this grid:
  bake at virtual-pixel resolution and upscale by an integer factor (see `wood_texture`,
  `sprite_glow`); backgrounds bake at the visible world size and draw at S with integer
  offsets (`menu_view_geometry`, `compute_intro_transform`); layout sizes that draw
  sampled content snap to whole multiples of S (guide preview scenes). Do not introduce
  fractional cover scales or fixed-CSS-px raster detail. Named exceptions (SPEC §7.1):
  the fractional board zoom between detents, guide/intro modals cap their
  local scale by viewport height (integer, never above S), reduced `Rendu` policies
  may use a final fractional CSS upscale with uneven pixels, seasonal button ink is
  omitted for non-integer axis-aligned CTM scale or explicit reduced presentation
  (wood and dynamic chrome remain; locked buttons retain legacy padded geometry and
  disabled alpha), and the per-font text shadow stays flat/unscaled.
- **Softened chrome corners** (SPEC §7.1): procedural UI frames (buttons,
  panels, cards, checkboxes, the guide preview frame) knock `UI_CORNER_R`
  virtual pixels out of each corner via `fill_soft_rect` / `fill_soft_ring`
  and the wood-bake notch in `src/render/ui.mjs`. Overlays that follow a
  frame (disabled veil, hover wash, selected ring) must skip the corners the
  same way, with DISJOINT rects so translucent fills are never
  double-painted. Sprite-drawn chrome (the deck slots), the timer/HUD bars
  and the focus rings stay square. Geometry pinned in `tests/test-render.js`.
- Background caches are per kind (`renderer.bgCache`, initialized in
  `src/render/renderer.mjs`; builders, inputs/keys and dispatch in `src/render/background.mjs`):
  menu, intro, game-water and island each keep their own key/canvas/clouds/glints, and
  `active_bg_kind()` is the single dispatch owner, derived ONLY from `screen_name` + `map`
  (intro → meadow, game → island or map-less water, every other screen → menu water) —
  there is no secondary flag to desync it. Builders self-guard on their kind's key and
  publish their cache entry atomically, so alternating screens never rebake a fresh kind
  and no kind's clouds/glints can clobber another's. Every draw path calls the
  self-guarded builders directly (lazy ensure): navigation builds nothing on screen
  switches and `set_map` still builds eagerly for the new map, so a direct or map-less
  game entry still gets its background on the first frame. The shared draw helpers
  (`draw_sky`, `draw_water_glints`) take the owning kind's lists explicitly — there are
  no shared mutable background slots. While a window drag is active (the viewport
  geometry actually changing on consecutive frames, tracked as `renderer.resize_streak` —
  `resize()` returns whether anything changed, so duplicate notifications at an unchanged
  viewport never count), the intro meadow bakes at reduced density (`INTRO_DRAG_DENSITY`,
  part of the intro key via `intro_bg_density()`); the first quiet frame rebakes at full
  density. One-off resizes keep the full bake. The island grass field has a separate
  one-entry `grassFieldCache` keyed by seed/theme/dimensions: `set_map` publishes
  successful bakes atomically, while navigation only clears or restores a key-matching
  exposure through `sync_grass_field_to_screen()` and never bakes.
- Gesture changes must preserve explicit ownership and cancellation on new pointers,
  `pointercancel`, screen/map changes, follow mode, and reduced-motion changes. Add
  regression tests for interrupted drags, flings, and snap-back.
- Preserve keyboard operation, visible focus, the screen-reader board mirror, polite live
  announcements, touch targets, safe-area handling (top/side insets kept; the bottom inset
  is reclaimed per SPEC §8 — `AGLayout.reclaim_bottom`, applied in `Renderer.resize`), and
  `prefers-reduced-motion` behavior.
- Text uses two pixel fonts that share one charset (`FONT_CHARSET` in
  `src/render/text.mjs`): the small `font` for body text and the dedicated
  `font-big` for titles and prominent text (pass `big` to the draw helpers; button
  widgets take `big: true`). Glyphs live in `sprites-pixel/font.px` and
  `sprites-pixel/font-big.px`. Keep every display string inside the charset — the font
  tests audit the string literals of every runtime script (both quote styles) against
  FONT_CHARSET and fail on any missing glyph; non-display literals (ids, colors,
  separators) sit in an explicit per-file allowlist in `tests/test-font.js`.
- If the save shape changes, update validation and migration in `src/core/save.mjs` and
  test compatible older saves. Do not discard valid progress.
- Environment themes (SPEC §3.4) are data in `src/render/themes.mjs`. `set_map` derives
  the theme from `map.tier` directly — it is a game-screen operation whose callers
  enter through `show_screen('game')` first; `sync_theme_to_screen` (renderer.mjs,
  called by navigation.show_screen) is the screen-switch boundary: non-game screens
  always resolve to the meadow. `set_theme` (sprites.mjs, id-only) swaps
  `renderer.atlas` to a cached per-theme variant baked by per-sprite-rect remaps —
  never atlas-wide, so a hex shared with a gameplay-critical sprite (the carrot tops
  share the bush greens) only changes inside listed sprites — and clears the
  pixel-derived caches. Ambient policies live with their owners (the butterfly gates
  itself in butterfly.mjs, flowers in build_decor); the cell-shade color is one shared
  helper (board.mjs `cell_shade_color`) used by both the board and the guide preview.
  Gameplay-critical sprites must never match a recolor rule (audited in
  `tests/test-themes.js`, which also pins the tile-grass↔ladder and leaf↔bush color
  relationships role-exactly). The bake functions take optional palette parameters
  defaulting to the meadow constants; the golden bake tests pin those defaults
  byte-identical.

## Scripts and generated assets

When adding or moving a runtime script, update all relevant HTML loaders, test source
arrays, and `APP_SHELL` in `sw.mjs`. Locally tested incremental slices can keep the same
`AG_VERSION`; bump `src/core/version.mjs` for a release or when offline clients must
invalidate an existing cached shell. The service-worker `CACHE` name and title text follow
that version automatically.

`src/generated/sprites-pixel-data.mjs` is generated by `tools/px_pack.js`; do not edit it by
hand. Edit the `.px` sources or their generators and regenerate instead. The raw
`sprites-atlas.png` and graphics-lab preview outputs are development artifacts and are
gitignored. See `sprites-pixel/README.md` for the ownership and regeneration command for
each primitive and computed `.px` family.

From `ange-gardien/`, the recurring workflows are:

```bash
npm run verify               # full tests + git diff --check
npm run generate             # pixels + icons
npm run generate:primitives  # grass/cut/wall primitive sources
npm run generate:pixels      # primitives + computed variants + atlas
npm run generate:icons       # home and PWA icons
```

From the repository root, use `npm --prefix ange-gardien run <script>`.

The unit tests evaluate generator logic in Node through `new Function`, which provides
neither `require` nor `module`: generator top levels must stay free of Node-only
references, and `.js` entrypoint guards must remain safe there (guard on
`typeof module !== 'undefined' && require.main === module`). Generators load
`gen_shared.js`/`pxdraw.js` through a short-circuiting idiom that only touches `require`
when the lib global is not already defined; all side effects (file writes, previews,
`*_EMIT` reads) live inside `main()`. Node-only code paths load `tools/png_lib.js`
through `tools/png_node.js` (`loadPng`), which injects the `PX_ZLIB_DEFLATE`
implementation (zlib level 9). `gen_shared.js` stays platform-free: its `encodeSheet`
takes the writer as an injected parameter. Deflate bytes can vary across Node/zlib
versions, but the packer chooses shelf layouts from uncompressed sizes only, so frame
positions are deterministic and pinned exactly by the tests.

The sprite packer runs in Node, from `ange-gardien/` or the repository root:

```bash
node tools/px_pack.js                    # from ange-gardien/
node ange-gardien/tools/px_pack.js       # from the repository root
```

From `ange-gardien/`, the graphics-lab sprite generators and the icon generators run in
Node the same way.
A plain run prints ASCII previews and writes the gitignored `graphics-lab/.sheet/` PNGs;
set the `*_EMIT` environment variable documented in each script to also write the
`sprites-pixel/*.px` sources, then re-run the packer:

```bash
node graphics-lab/gen_fx.js                 # preview only
FX_EMIT=1 node graphics-lab/gen_fx.js       # also emit sprites-pixel/*.px
node tools/gen_home_icon.js                 # writes icons/ange-gardien.png
node tools/gen_pwa_icons.js                 # writes icons/icon-*.png
```

Both icon generators share `tools/icon_grid.js` (pure grid building via
`AGIconGrid.build_source`) and get their injected deps from
`PNG_NODE.loadIconDeps` in `tools/png_node.js`: the icon is a centered 28×28
zoom into one board cell — the game's own `bake_grass_field` grass (fixed
seed, baked at the native 32×32 cell) with the `carrot.px` sprite centered
like `cell_sprite()` centers it, then cropped to the middle 28×28 window. The
crop is a plain zoom (no source pixel is resampled), so the carrot fills more
of the icon while every source pixel stays native. The final PNGs are
rescaled nearest-neighbor only; 28 divides neither 192 nor 512, so those
output upscales are non-integer and pixel blocks vary by ±1px (still sharp —
the 180px icon has always worked this way). All sizes are full-bleed grass;
the maskable variant relies on the centered carrot staying inside the 0.8
safe circle. The home-page card image (`icons/ange-gardien.png`) is the same
grid emitted at 448×448 (16×, and 448 = lcm(28, 64)) so the browser's
pixelated downscale is an exact integer ratio at both card display sizes
(32px desktop, 64px phones — see the `.icon` rules in `../index.css`).
`tests/test-icons.js` pins the grid composition and verifies the checked-in
PNGs against the generators pixel-exact.

The packer regenerates the computed top-level `tile-*.px` variants and `wall-down.px`,
then packs every top-level `sprites-pixel/*.px` into the atlas.
`PX_PACK.build(PX_PACK.makeIo(root))` runs the whole build in memory without writing files;
the unit tests use it to verify that the checked-in atlas and the generated autotile files
stay in sync with their sources. Every output is
written atomically (tmp file + rename, cleaned up on failure) through the injectable
`io` object, so a crashed run never leaves a half-regenerated `sprites-pixel/` behind.

## Release workflow

Ange Gardien releases follow a per-version branch workflow:

1. Each release increments the version exactly once (e.g. `v57`). The bump to
   `src/core/version.mjs` and the `RELEASE_NOTES` entry happen in the
   version-branch-to-`main` pull request. Feature PRs do not touch
   `src/core/version.mjs` or `src/core/release-notes.mjs`: they describe their
   user-facing changes in the PR body, and the release PR compiles the notes
   from the merged feature PRs.
2. Each version is prepared on a fresh branch created on top of `main` and named
   after the version (e.g. `ange-gardien-staging-v57`). Branches are cheap: create a new one
   for each version so every release's history stays self-contained.
3. Each feature developed for the version lives on its own branch and merges
   into the version branch through a pull request.
4. Every feature pull request must be reviewed by a review agent (e.g. the
   thermos skill) before merging. Address its findings or record explicitly why
   they are waived. Only feature pull requests need this pass: the release pull
   request is gated by the real-device test and sign-off in point 6 instead.
5. The version branch also takes direct commits for small fixes and release
   preparation (review findings, merging `main` back in); features still go
   through pull requests.
6. Once all features for the version have merged into the version branch, open a
   pull request from the version branch to `main` — it carries the version bump,
   the compiled release notes and any pending doc updates — and test the app on
   a real device. The repository owner is responsible for sign-off: the release
   PR description carries the tickbox below, and checking it means the app has
   been tested on a real device and signed off. Merge only once it is checked.
   (Sign-off cannot rely on a review approval: GitHub does not let the PR
   author approve their own pull request, and the release PR is opened from
   the owner's identity.)

   ```markdown
   - [ ] Tested on a real device and signed off by the repository owner
   ```

Hotfixes are out of scope for now: bugs are corrected in regular versions.
No git tags: this repository delivers several apps and the deployed version is
stated only in the code.

## Backlog

- [ ] Sounds: add a few variations to the click and arrow effects that are selected randomly when used.
- [ ] Music: rework the music engine to have an atmosphere reminiscent to the Super NES.
