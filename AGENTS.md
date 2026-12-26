# Agent guide — Ange Gardien

This guide applies to the Ange Gardien app in `ange-gardien/`. The other top-level
directories are independent static apps with their own code and conventions.

Read [the product specification](ange-gardien/SPEC.md) before changing game rules,
progression, controls, accessibility, or presentation. Ange Gardien is a French-language,
non-commercial homage with original art and audio; do not introduce Prizee assets or
trademarks.

## Run locally

There is no application build step and there are no runtime package dependencies. Serve
the repository root with any static HTTP server, for example:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/ange-gardien/>.

## Test

Node 18 or newer is required for the unit tests and for every generator/packer script
(GJS is not required anywhere), and `npm install` is not needed.

```bash
# From the repository root
node --test ange-gardien/tests/test.js

# Or from ange-gardien/
cd ange-gardien
npm test
```

The suite covers game rules and generation, saves, layout, gestures, rendering, audio,
PNG encoding/decoding, generator correspondence, and the service worker. Keep it fully
green. Do not skip PNG or generator tests; they are expected to run in Node too.

`tests/test.js` loads every case file listed in its `CASE_FILES` array. Register
new test files there. Browser scripts are evaluated as classic scripts with `new Function`;
return the symbols a test needs explicitly. The shared helpers are `read_src`, `test`,
`assertEqual`, `assertTrue`, and `assertDeepEqual`.

For browser-level checks, use:

- `ange-gardien/tests/test-ui.html` for the UI flow;
- `ange-gardien/tests/test-render.html` for rendering;
- `ange-gardien/debug.html`, `debug-sprites.html`, `debug-autotile.html`,
  `debug-particles.html`, and `debug-transitions.html` for focused visual
  debugging (each reports a self-check on its RESULT line).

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

| File | Responsibility |
| --- | --- |
| `ange-gardien-engine.js` | Canonical game rules, run state, placement, scoring, and levels |
| `ange-gardien-gen.js` | Seeded, solvable map generation |
| `ange-gardien-guide.js` | Paged onboarding content, first-appearance triggers, and illustrative scenes |
| `ange-gardien-save.js` | Save validation, migration, and persistence |
| `ange-gardien-layout.js` | Responsive widget geometry, scroll metrics, modal fitting, and pure view geometry (`inset_frame`, `canvas_insets`, `reclaim_bottom` — the bottom-inset reclaim policy, `chrome_rects`, canvas↔frame converters, `pick_widget`) |
| `ange-gardien-gestures.js` | Explicit scroll/pan state machines and motion physics |
| `ange-gardien-render.js` | Renderer, camera, frame loop, and board composition |
| `ange-gardien-frame.js` | Viewport frame wiring: the safe-area probe (`AGFrame.read_safe_insets`), canvas-relative insets, `compute_ui_layout`, and `draw_ui_framed` — the single UI-draw transform choke point every UI-draw path uses |
| `ange-gardien-render-*.js` | Focused drawing, animation, background, and effect modules |
| `ange-gardien-transition.js` | Screen-transition state machine (dithered fade, iris wipe, parallax menu push), Bayer dither tiles, content-layer capture, and the `Renderer.prototype.draw` wrap that composites the frames |
| `ange-gardien-version.js` | Build version — single source for the sw cache name (via `importScripts`) and the title-screen version line |
| `ange-gardien-ui.js` | Screens, widgets, DOM events, accessibility text, and app orchestration |
| `ange-gardien-audio.js` | Synthesized effects and generative music |
| `sw.js` | Offline application-shell caching |

Keep game-rule decisions in the engine rather than duplicating them in UI or rendering.
Prefer focused modules over adding substantial new responsibilities to `ange-gardien-ui.js`
or `ange-gardien-render.js`, which are already large.

## Development conventions

- Production code uses classic browser scripts and shared globals such as `AGLayout`,
  `AGGuide`, `AGGestures`, `Renderer`, and `AGAUDIO`; do not introduce a bundler or ES-module loading
  without a deliberate migration. Follow the local `var`/function/prototype style in
  production files. Tests use modern JavaScript.
- Gameplay uses a fixed 544×384 framebuffer and a 15×10 grid of 32×32 tiles, scaled with
  nearest-neighbor sampling. Use `AGLayout` for UI geometry and `Renderer.camera_bounds()`
  for camera limits instead of hardcoding viewport-specific positions. Check small screens.
- Gesture changes must preserve explicit ownership and cancellation on new pointers,
  `pointercancel`, screen/map changes, follow mode, and reduced-motion changes. Add
  regression tests for interrupted drags, flings, and snap-back.
- Preserve keyboard operation, visible focus, the screen-reader board mirror, polite live
  announcements, touch targets, safe-area handling (top/side insets kept; the bottom inset
  is reclaimed per SPEC §8 — `AGLayout.reclaim_bottom`, applied in `Renderer.resize`), and
  `prefers-reduced-motion` behavior.
- Text uses two pixel fonts that share one charset (`FONT_CHARSET` in
  `ange-gardien-render-text.js`): the small `font` for body text and the dedicated
  `font-big` for titles and prominent text (pass `big` to the draw helpers; button
  widgets take `big: true`). Glyphs live in `sprites-pixel/font.px` and
  `sprites-pixel/font-big.px`. Keep every display string inside the charset — the font
  tests audit the string literals of every runtime script (both quote styles) against
  FONT_CHARSET and fail on any missing glyph; non-display literals (ids, colors,
  separators) sit in an explicit per-file allowlist in `tests/test-font.js`.
- If the save shape changes, update validation and migration in `ange-gardien-save.js` and
  test compatible older saves. Do not discard valid progress.

## Scripts and generated assets

When adding or moving a runtime script, update all relevant HTML loaders, test source
arrays, and `APP_SHELL` in `ange-gardien/sw.js`. Bump the service-worker `CACHE` version
when the cached shell changes.

`ange-gardien/sprites-pixel-data.js` is generated by `tools/px_pack.js`; do not edit it by
hand. Edit the `.px` sources or their generators and regenerate instead. The raw
`sprites-atlas.png` and graphics-lab preview outputs are development artifacts and are
gitignored.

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

The graphics-lab sprite generators and the icon generators run in Node the same way.
A plain run prints ASCII previews and writes the gitignored `graphics-lab/.sheet/` PNGs;
set the `*_EMIT` environment variable documented in each script to also write the
`sprites-pixel/*.px` sources, then re-run the packer:

```bash
node graphics-lab/gen_fx.js                 # preview only
FX_EMIT=1 node graphics-lab/gen_fx.js       # also emit sprites-pixel/*.px
node tools/gen_home_icon.js                 # writes images/ange-gardien.png
node tools/gen_pwa_icons.js                 # writes ange-gardien/icons/icon-*.png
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
safe circle. The home-page card image (`images/ange-gardien.png`) is the same
grid emitted at 448×448 (16×, and 448 = lcm(28, 64)) so the browser's
pixelated downscale is an exact integer ratio at both card display sizes
(32px desktop, 64px phones — see the `.icon` rules in `index.css`).
`tests/test-icons.js` pins the grid composition and verifies the checked-in
PNGs against the generators pixel-exact.

It regenerates the autotile `.px` variants, then packs every top-level
`sprites-pixel/*.px` into the atlas. `PX_PACK.build(PX_PACK.makeIo(root))` runs the whole
build in memory without writing files; the unit tests use it to verify that the checked-in
atlas and the generated autotile files stay in sync with their sources. Every output is
written atomically (tmp file + rename, cleaned up on failure) through the injectable
`io` object, so a crashed run never leaves a half-regenerated `sprites-pixel/` behind.

## Backlog

- [x] Increase the glow radius of the vegetables.
- [x] Fix the iOS vegetable glow on the game board (it overflowed its box as a square,
  while level select looked correct). Root cause: `sprite_glow`'s cached path baked at
  CALLER resolution with the blur already multiplied by `effScale`, then drew the cached
  canvas under the CTM — live canvas shadows ignore the CTM (backing px) but baked images
  scale with it, so the blur was double-scaled and the nearest-neighbor upscale turned the
  soft halo into square blocks (menus looked correct on iPhone only because their draw
  scale is 1 there). Fix (v40): bake at BACKING resolution (sprite and blur × `effScale`)
  and blit back 1:1 (dest size = baked size / `effScale`), reproducing the direct
  live-shadow path exactly; padding sized in the same baked px (2×blur+2) so offscreen
  shadow clipping (WebKit included) cannot square off the halo. Pinned in
  tests/test-render.js; verify on a real iPhone (game board and level select).
- [x] Fix the iOS vegetable glow still rendering as a square after the v40 bake-resolution
  fix, now also on level select. Root cause: `sprite_glow` computed the blit position from
  the scale alone (`round(dx * effScale) / effScale`), ignoring the CTM translation
  components — fractional camera offset on the board, fractional safe-area frame offset on
  level select. The blit landed on a half-pixel boundary and nearest-neighbor sampling
  blockified the halo. Fix (v43): read the full CTM via `ctx.getTransform()` and snap the
  device-space dest rect to whole backing px (same strategy as `_snap_rect_to_backing` in
  `sprite()`); the baked sprite size also follows the CTM (`round(m.a * dw)`) so glow and
  sprite stay pixel-aligned. Without `getTransform` the legacy scale-only path is kept.
  Pinned in tests/test-render.js; verify on a real iPhone (game board and level select).
- [x] Fix the iOS vegetable glow rendering as a blurred SQUARE (root cause, v44). Device
  screenshots showed the identical square on the baked path and the live-shadow reference,
  so neither bake clipping nor blit scaling was the cause: WebKit was casting the shadow
  of the sprite's whole RECT. The atlas PNG was colorType 3 (palette) with a 1-byte tRNS
  chunk — binary transparency, no alpha channel in IHDR — and WebKit ignores tRNS when
  computing canvas shadows with `imageSmoothingEnabled = false` (Chrome/Firefox honor it,
  which is why desktop was always correct). Fix: `tools/px_pack.js` now forces
  `{ color_type: 'rgba' }` for the atlas (real alpha channel, colorType 6), regenerated
  via `node ange-gardien/tools/px_pack.js`. Verified pixel-identical atlas, identical
  frame positions, 443 tests green, +~14 KB PNG. On-device A/B proof in
  `debug-shadow.html` (variant A paletted = square, variant B RGBA = silhouette; offscreen
  canvas extraction also works). Do not switch the atlas back to 'auto'/indexed without
  re-checking iOS shadows. Note: `getImageData` readback on iOS returned all zeros in
  `debug-glow.html` (desktop reads fine) — prefer screenshots for on-device pixel checks.
- [x] Fix the desktop « pixel line on one sprite edge » when a sprite is scaled by a
  non-integer factor. Two changes (v41): (1) `resize()` now picks `renderScale = dpr`
  for integer dpr, so both resampling steps — the in-canvas `baseScale = dpr/renderScale`
  and the CSS `image-rendering: pixelated` upscale (factor `renderScale`) — are whole
  numbers; fractional dpr (Windows display scaling) falls back to `renderScale = 1`
  (device-px backing store, no CSS resampling). (2) `sprite()` snaps its dest rect to
  the backing-pixel grid via `ctx.getTransform()` (`_snap_rect_to_backing`): nearest-
  neighbor sampling then never sits on a half-texel offset (which duplicated one edge
  column) nor exits the gutter-less atlas source rect (which bled the adjacent frame).
  Rotated/skewed CTMs and missing `getTransform` keep the legacy caller-unit rounding.
  Pinned in tests/test-render.js. Known remaining cases: `sprite_rot` (rotation),
  `sprite_flat`, text blits.
- [x] Fix the blue flash on resize: assigning `canvas.width/height` clears the bitmap,
  and the old code resized in a standalone rAF that ran AFTER the frame's draw, so one
  composited frame presented the cleared (transparent) canvas — the `#board-canvas` CSS
  background (`#3f8fd2`) showed through. Fix (v42): the renderer owns a `resize_pending`
  flag (`request_resize()`); `frame()` consumes it at its top, BEFORE `draw()`, so the
  reset and the repaint happen in the same animation-frame task and the cleared state is
  never composited. `schedule_resize` in `ange-gardien-ui.js` now just calls
  `renderer.request_resize()`. Pinned in tests/test-render.js (reset and repaint ordered
  within one `frame()` call; no reset without a pending request).
- [x] Make the title screen a full-screen meadow.
- [ ] Zoom out the game board so the whole grid fits on small screens while preserving
  readability and correct camera bounds.
- [x] Fix game-board panning on touch screens so inertia reliably continues after finger
  lift instead of sometimes stopping immediately.
- [x] Add rubber-band over-scroll when a list or the map reaches an edge during inertial
  scrolling or panning.
- [x] Fade scrolling-edge gradients progressively as the scroll position approaches a
  boundary instead of showing and hiding them abruptly when overflow starts or ends.
- [ ] Improve the settings page layout, including margins, colors, and spacing.
- [x] Add a transition effect between screens (dithered fade through the panel cream on title ↔ level select, ordered 8×8 Bayer dither; pointer/keyboard input is gated while the overlay runs; reduced motion switches instantly).
- [x] Add an iris-wipe transition when entering a level (black circle grows from the pressed button — level button or win/fail modal action, canvas center as fallback — then the level opens as a visible circle growing from Toudou's cell; the placement timer and run simulation pause during the overlay so it never costs time).
- [x] Add a level-exit iris transition (level -> select via Niveaux/Esc/modal; black grows from the pressed button, or from Toudou when there is no button; slower phases: ~640 ms out, ~480 ms in).
- [x] Show the build version on the title screen (« beta build vNN » under the title, small font; version lives in `ange-gardien-version.js`, the sw cache name derives from it).
- [x] Add a parallax menu push between the level select, the boutique and the settings (old content captured as a transparent layer via a ctx swap; live background gliding at a fraction of the content speed at constant scale, baked side bleed in the menu bg absorbing the sway so no edge is exposed, and KEEPING its new resting offset after each push; shelf order settings · levels · boutique, so settings pushes come from the left).
- [x] Refine transitions: the iris holds ~200 ms on full black between the two circles, and iris + push progress use ease-in-out (smootherstep, quintic).
- [x] Make help less verbose and add illustrations; open a paged guide on level entry and
  persist the seen/dismissed state so it does not reopen unexpectedly. Separate one-time
  guides introduce cut grass, the interrupteur and walls, mines, and the katana on their
  first levels; old saves migrate with independent flags unset and receive missed guides
  on a later level where the mechanic is present.
- [x] Add lowercase characters to the font and audit uppercase-only text transforms.
- [x] Add a dedicated font for large text.
- [x] Fix the shop's purchased-item bullets overlapping the text below them; add a layout
  regression test.
- [x] Remake the app icon: grass background like a level tile, with a carrot in the
  center.
- [x] Move the unit test files to a dedicated folder.
- [x] Add a debug page for particles.
- [x] Add a debug page for the transitions (debug-transitions.html: neutral A/B/C screens driven by the real transition engine over the real menu background, one button per style/direction, reduced-motion toggle, self-check on the RESULT line).
- [x] Fix the iOS Home-Screen app layout (canvas not reaching the bottom, page draggable in the black band): the canvas is now full-bleed at every size — no more `env(safe-area-inset-*)` padding in the CSS — and the renderer reads the insets itself (`AGFrame.read_safe_insets` probe, in `ange-gardien-frame.js`) to lay out and draw all UI inside the safe frame (`renderer.ui_frame`, `AGLayout.inset_frame`) while menu and title artwork paints edge to edge (on the game screen the outside-frame strips are painted as chrome); the game world occupies the frame minus the HUD bar and `AGLayout.chrome_rects` paints the HUD bar plus the outside-frame strips so the screen reads as one continuous frame. The app shell is sized with `100vh` (not `100dvh`) under `@media (display-mode: standalone), (display-mode: fullscreen)` because iOS starts a `black-translucent` Home-Screen app one status bar short in portrait and paints an undrawable band at the bottom (WebKit bug 254868) — a 100vh ROOT makes iOS grow the app to the full screen. `html.game-page`/`body.game-page` also get `overflow: hidden` + `overscroll-behavior: none` so the page cannot be rubber-band dragged. Insets are made canvas-relative (`AGLayout.canvas_insets` subtracts the canvas viewport offset) so a visible DOM header cannot double-count the top inset (iPad standalone). Long-press selection and the iOS callout are disabled page-wide (`user-select` / `-webkit-touch-callout`: none). `pick()` gates the world region on BOTH axes — a tap drifting outside the canvas horizontally no longer places a cell (deliberate change from the pre-full-bleed vertical-only gate). Geometry and shell contracts are pinned by tests/test-safe-area.js and tests/test-shell.js; on a real iPhone, verify the band is gone and the UI clears the status bar/home indicator.
