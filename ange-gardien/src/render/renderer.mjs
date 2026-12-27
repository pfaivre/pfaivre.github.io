import {
    CELL_EMPTY, CELL_VEGETABLE, DIR_NAMES, DX, DY,
    is_carrot_cell, make_rng, rand_int
} from '../core/engine.mjs';
import { VEGETABLE_BY_ID } from '../core/levels.mjs';
import { AGLayout } from '../ui/layout.mjs';
import { AGGestures } from '../ui/gestures.mjs';
import { anim_frame, anim_duration, ANIMS } from './animations.mjs';

// angle_for_dir is defined here (moved from toudou.js) since it is used by
// renderer.js, toudou.js and effects.js — renderer.mjs is the foundation
// module that all render extensions import from.
export function angle_for_dir(dir) { return dir * 90 - 90; }


const RENDER_W = 544;
const RENDER_H = 384;
const CELL = 32;
const SKY_H = 32;
const BOARD_OX = 32;
const BOARD_OY = 32;
const DECK_TOP_Y = RENDER_H - 16;

const MIN_ZOOM = 1;
const TOUCH_MIN_ZOOM = 2;
// Maximum menu push-transition background sway, as a fraction of the viewport
// width. Canonical value for the menu background bleed (background.mjs
// menu_view_geometry); transition.mjs carries the same value as a literal
// (it loads standalone in tests, like W_BASE) cross-pinned by test-render.js.
const MENU_SWAY_FRAC = 0.05;
const W_BASE = '#3f8fd2', W_DEEP = '#3584c8', W_CREST = '#4f9cda', W_CREST_HI = '#5aa8e0';
// W_BASE is also the #board-canvas CSS background (ange-gardien.css) and is
// hardcoded in src/render/transition.js capture() (which loads standalone
// in Node). Cross-pinned by test-render.js: 'capture() fill color matches W_BASE'.
// Sun-glint fade steps, index 0 = hidden (never drawn). Each glint brightens
// and dims on its OWN clock, one on-palette step at a time — the fade never
// leaves the palette and no two glints jump in lockstep.
const W_GLINT_STEPS = [null, '#6cbce8', '#a5d8f2', '#d8f0ff', '#ffffff'];

export function water_glint_level(tMs, ph) {
    var s = Math.sin(tMs / 500 + ph);
    if (s < -0.55) { return 0; }
    if (s < -0.05) { return 1; }
    if (s < 0.45) { return 2; }
    if (s < 0.85) { return 3; }
    return 4;
}


export function ease_in_out(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

// hover lift for a per-frame entity (arrows, katanas, vegetables): base + bob,
// but REFLECTED at the board's top edge (maxLift) instead of clamped flat — a
// top-row item keeps its full bob instead of freezing against the clamp.
// Never pokes above the board, never negative.
export function hover_lift(base, bob, maxLift) {
    if (maxLift <= 0) { return 0; }
    var v = base + bob;
    if (v > maxLift) { v = 2 * maxLift - v; }
    return v < 0 ? 0 : v;
}

const COIN_LIFT = 7;

export function arrow_angle_for(dir) { return dir * 90; }

// Start-direction hint: a band of white arrow heads on the edge of the
// first-step cell nearest Toudou, pointing the way he faces. Static
// position; the color wave travels along the band in the pointed
// direction. Each segment's point exactly fills the next segment's notch,
// so the band is continuous — no gaps between segments — and every pixel
// is drawn exactly once, so the wave never double-composites. All segments
// use the same art. Distances in world px (the cell is 32). The art frame
// is 16x6 (even, so blits stay pixel-crisp): a 3-row point (half-widths
// 1, 3, 6) directly backed by a 3-row notch with the matching empty
// profiles, so spacing = shape depth - point depth = 3 pairs each point
// row exactly with the next segment's notch row. The band straddles the
// shared edge: the nearest drawn pixel sits 1px inside Toudou's tile.
// White keeps the band distinct from the terrain; opacity never exceeds
// START_HINT_ALPHA_MAX.
const START_HINT_CHEVRONS = 4;
const START_HINT_INSET = -2;    // seg 0 frame origin; nearest pixel 1px into Toudou's tile
const START_HINT_DEPTH = 6;     // art frame depth along the direction
const START_HINT_SPACING = 3;   // center-to-center = shape depth - point depth
const START_HINT_WAVE_MS = 1000; // color wave period
const START_HINT_PHASE = 1.1;   // radians of phase offset per segment
const START_HINT_ALPHA_MIN = 0.1;
const START_HINT_ALPHA_MAX = 0.95; // opacity cap; reduced motion rests at the cap

export function shortest_angle_delta(from, to) {
    var d = (to - from) % 360;
    if (d > 180) { d -= 360; }
    if (d < -180) { d += 360; }
    return d;
}


// Minimum imports to construct a Renderer:
//   import { Renderer } from './renderer.mjs';
//   import '../ui/frame.mjs';    // read_insets, compute_ui_layout (resize calls them)
//   import '../render/camera.mjs'; // clamp_camera, clamp_board_zoom (resize calls them)
// The constructor calls this.resize(), which invokes those prototype methods.
// Pages that also call frame(), set_map(), or draw() need the full extension
// set (sprites, text, particles, effects, toudou, butterfly, board, background,
// ui, transition) — see src/ui/app.mjs for the canonical import list.
export function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.frames = null;
    this.atlas = null;
    this.map = null;
    this.run = null;
    this.cell = CELL;
    this.ox = BOARD_OX;
    this.oy = BOARD_OY;
    // Per-kind background caches — background.mjs owns the builders, the
    // keys and the kind dispatch (active_bg_kind). Each kind keeps its own
    // key/canvas/geometry/clouds/glints, so alternating screens (title <->
    // levels, menu <-> game) never rebake a still-fresh kind; the old single
    // last-build-wins bgKey forced a rebake on every kind switch and let one
    // kind's clouds/glints clobber another's (thermos review).
    this.bgCache = {
        menu: { key: null, canvas: null, worldW: 0, bleed: 0, clouds: [], glints: [] },
        intro: { key: null, canvas: null, clouds: [], glints: [] },
        gamewater: { key: null, canvas: null, clouds: [], glints: [] },
        island: { key: null, canvas: null, clouds: [], glints: [] }
    };
    this.board = null;
    this.boardDirty = false;
    this.coins = [];
    this.overflowTops = []; // top overflow strips of tall sprites (re-blit in draw)
    this.carrots = {};
    this.vegetables = {};
    this.armedMines = {};
    this.toggleFlipped = false;
    this.particles = [];
    this.texts = [];
    this.fxAnims = [];
    this.arrowFx = [];
    this.bushFx = [];
    this.plunge = null;
    this.pendingPoof = false;
    this.toudouHidden = false;
    this.move_progress = 0;
    this.sim_warned_run = null;
    this.lastTs = -1;
    this.elapsed = 0;
    this.toudou = { fx: 0, fy: 0, tx: 0, ty: 0, angle: 0, targetAngle: 0,
        anim: 'toudou_idle', animT: 0, animThen: null, blinkAt: 2000, landed: false, poof: null,
        lastX: null, lastY: null };
    this.cursor = null;
    this.hover_cell = null;
    this.shakeT = 0;
    this.shakeMag = 0;
    this.on_event = null;
    this.screen_name = 'game';
    this.introToudou = null;
    this.butterfly = null;
    this.ui_draw = null;
    this.guide_open = false;
    this.transition = null; // screen-transition state, driven by src/render/transition.js
    this.menuBgSway = 0;    // persistent menu-background offset (CSS px): a push
                            // leaves the background where its sway ended, and the
                            // regular frames keep drawing it there (the menu bg's
                            // baked side bleed absorbs the offset)
    this.deck_flash = 0;
    this.decor = [];
    this.grassField = null;
    // Reduced-motion: read once, then track changes live via a single
    // MediaQueryList. A transition in flight when the OS setting flips must
    // cancel instantly (the transition module re-reads this.reduced every
    // frame in AGTransition.update).
    if (typeof matchMedia === 'function') {
        var self = this;
        var mqReduced = matchMedia('(prefers-reduced-motion: reduce)');
        this.reduced = mqReduced.matches;
        var onReducedChange = function(e) { self.reduced = e.matches; };
        if (mqReduced.addEventListener) { mqReduced.addEventListener('change', onReducedChange); }
        else if (mqReduced.addListener) { mqReduced.addListener(onReducedChange); }
    } else {
        this.reduced = false;
    }

    this.viewW = 0;
    this.viewH = 0;
    // Set by request_resize(); consumed at the top of frame(), BEFORE the
    // draw, so the backing-store reset (assigning canvas.width/height clears
    // the bitmap) and the repaint happen in the SAME animation-frame task.
    // A composited frame in between would present the cleared — transparent —
    // bitmap, i.e. the canvas CSS background: the blue flash on resize.
    this.resize_pending = false;
    this.resize_streak = 0; // consecutive frames with a consumed resize request (drag detection, background.mjs)
    // Safe-area insets (CSS px, canvas-relative, bottom reclaimed per
    // SPEC §8) and the UI frame derived from them — derivation lives in
    // src/ui/frame.js + AGLayout.reclaim_bottom. The canvas is
    // full-bleed; the interactive UI (menus, HUD, modals) is laid out and drawn
    // inside ui_frame, and the game world occupies the frame minus the HUD bar,
    // so no cell or button ever hides under the status bar, the notch or the
    // rounded corners (the bottom edge is deliberately used). Menu and title
    // artwork paints edge to edge; on the game screen the strips outside the
    // frame are painted as chrome (AGLayout.chrome_rects), not artwork.
    this.insets = { top: 0, right: 0, bottom: 0, left: 0 };
    this.ui_frame = { x: 0, y: 0, w: 0, h: 0 };
    this.dpr = 1;
    this.renderScale = 1;
    this.zoom = 1;
    this.boardZoom = 1; // world scale; defaults to zoom, user can zoom out (camera.mjs)
    this.zoomAnim = null; // running detent step / snap animation (camera.mjs)
    this.camera = { x: 0, y: 0, targetX: 0, targetY: 0, mode: 'manual' };
    this.pan_gesture = AGGestures.create_pan();
    this.hudLayout = null;
    // Fully populated by compute_ui_layout (src/ui/frame.js); test fakes
    // must provide worldX/worldY/worldW/worldH as well — no defensive guards
    // here, the contract is defined once.
    this.uiLayout = { scale: 1, worldX: 0, worldY: 0, worldW: RENDER_W, worldH: RENDER_H };
    this.isTouch = (typeof matchMedia === 'function') &&
        matchMedia('(pointer: coarse)').matches;

    this.resize();
}

// Default no-op: src/render/transition.js overrides this when loaded.
// Defining it here lets every caller invoke transition_active() unconditionally
// instead of guarding each call site with `renderer.transition_active &&`.
Renderer.prototype.transition_active = function() { return false; };

// Guide modals and transition overlays pause the app-owned run loop.
// Input is gated under each overlay as well.
Renderer.prototype.simulation_paused = function() {
    return this.guide_open || this.transition_active();
};

// ONE global integer pixel scale for the UI (backlog "inconsistent pixel
// definition"): S is derived from the frame exactly like the zoom always
// was. A virtual pixel is S frame px in every UI space, and every UI bake
// (wood, glow, backgrounds) rasterizes at virtual resolution and upscales by
// an integer factor. The game WORLD renders at the board zoom
// (Renderer.boardZoom, camera.mjs), which defaults to S but can differ while
// the user is zoomed (SPEC §4.6/§7.1). S is uncapped (the old UI-scale cap
// of 4 diverged from the uncapped zoom on very large screens); the touch
// minimum stays 2 so the board remains readable.
// Consequence: the touch UI scale is now integer (phones go from 1.5 to 2).
Renderer.prototype.compute_ui_scale = function(w, h) {
    var fit = Math.min(w / RENDER_W, h / RENDER_H);
    var minScale = this.isTouch ? TOUCH_MIN_ZOOM : MIN_ZOOM;
    return Math.max(minScale, Math.floor(fit));
};

Renderer.prototype.resize = function() {
    var rect;
    try {
        rect = this.canvas.getBoundingClientRect();
    } catch (e) {
        rect = { width: RENDER_W, height: RENDER_H };
    }
    if (!rect || !rect.width || !rect.height) {
        rect = { width: RENDER_W, height: RENDER_H };
    }
    var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    var w = Math.max(1, Math.round(rect.width));
    var h = Math.max(1, Math.round(rect.height));

    // Full-bleed canvas: env() insets are viewport-relative, so read_insets
    // makes them canvas-relative (AGLayout.canvas_insets subtracts the
    // canvas's own viewport offset — the DOM header on large screens) before
    // they shrink the UI frame. Product policy (SPEC §8): the BOTTOM inset is
    // then reclaimed (AGLayout.reclaim_bottom) — the frame runs to the canvas
    // bottom edge, so the HUD bar, menu content and modals use the
    // home-indicator space; the top and side insets are kept. Applied HERE,
    // after read_insets, so every insets source — including test stubs — goes
    // through the same policy. Zoom and UI scale come from the frame. The
    // inset probe is a forced style recalc: callers coalesce resize events
    // (schedule_resize in src/ui/app.mjs) so it runs once per frame
    // at most, before this early-out. Returns whether the geometry actually
    // changed — frame() bases the window-drag streak on it (a duplicate
    // notification at an unchanged viewport is not a drag).
    var insets = AGLayout.reclaim_bottom(this.read_insets(rect));
    var F = AGLayout.inset_frame(w, h, insets);

    // One global integer scale S (see compute_ui_scale): zoom IS the UI scale.
    var zoom = this.compute_ui_scale(F.w, F.h);
    // Board zoom (SPEC §4.6): the WORLD scale defaults to S — the legible
    // zoomed-in view, exactly as before — and the user can zoom on demand
    // (wheel, pinch, +/- keys) within [min_board_zoom(), max_board_zoom()].
    // A renderer at the default follows S across resizes; a user-zoomed
    // renderer keeps its zoom, re-clamped into the new range below once the
    // fresh uiLayout exists.
    var wasDefaultZoom = this.boardZoom === this.zoom;
    var boardZoom = wasDefaultZoom ? zoom : this.boardZoom;

    var renderScale = 1;
    if (typeof window !== 'undefined') {
        // Integer resampling chain (the desktop "pixel line on one sprite
        // edge" bug): the in-canvas scale baseScale = dpr/renderScale and the
        // CSS upscale of the canvas (factor renderScale, via image-rendering:
        // pixelated) must BOTH be whole numbers — otherwise nearest-neighbor
        // sampling lands on half-texel offsets and duplicates one edge column.
        // renderScale = dpr gives baseScale = 1 (backing store = CSS px, the
        // CSS upscales by the integer dpr): the smallest backing store with an
        // all-integer chain, and exactly what iOS already used. A fractional
        // dpr (Windows display scaling) cannot be factored into whole numbers:
        // renderScale = 1 renders at device px (no CSS resampling at all);
        // sprite() still snaps dest rects to the backing grid (below).
        var rdpr = Math.round(dpr);
        renderScale = (dpr >= 1 && dpr === rdpr) ? rdpr : 1;
    }

    if (w === this.viewW && h === this.viewH && dpr === this.dpr &&
        renderScale === this.renderScale && zoom === this.zoom &&
        boardZoom === this.boardZoom &&
        F.x === this.ui_frame.x && F.y === this.ui_frame.y &&
        F.w === this.ui_frame.w && F.h === this.ui_frame.h) { return false; }
    this.viewW = w;
    this.viewH = h;
    this.insets = insets;
    this.ui_frame = F;
    this.dpr = dpr;
    this.renderScale = renderScale;
    this.zoom = zoom;
    this.boardZoom = boardZoom;
    this.canvas.width = Math.max(1, Math.round(w * dpr / renderScale));
    this.canvas.height = Math.max(1, Math.round(h * dpr / renderScale));
    this.ctx.imageSmoothingEnabled = false;
    this.compute_ui_layout();
    // A running step/snap cannot survive a resize: its anchor and range are
    // stale. Cancel it — a renderer at the default zoom simply follows the
    // new S; a user-zoomed renderer completes the step instantly at its
    // target, re-clamped into the new range (the target is a detent, and the
    // range bounds are detents too, so the zoom still rests on a detent).
    if (this.zoomAnim) {
        var zoomTarget = this.zoomAnim.to;
        this.zoomAnim = null;
        if (!wasDefaultZoom) {
            this.boardZoom = Math.max(this.min_board_zoom(),
                Math.min(this.max_board_zoom(), zoomTarget));
        }
    } else {
        this.clamp_board_zoom();
    }
    this.clamp_camera();
    return true;
};

// set_map additionally calls: resync_pickups, build_decor, build_bg (background.mjs),
// build_grass_field (grass.mjs/board.mjs), redraw_board (board.mjs),
// visible_world_w/h and clamp_camera (camera.mjs). Import the full extension
// set before calling set_map.
Renderer.prototype.set_map = function(map, run) {
    this.pan_gesture.cancel();
    this.map = map;
    this.run = run;
    this.resync_pickups();
    this.build_decor();
    this.build_bg();
    this.build_grass_field();
    var p = this.cell_px(map.start.x, map.start.y);
    this.toudou.fx = this.toudou.tx = p.x;
    this.toudou.fy = this.toudou.ty = p.y;
    this.toudou.angle = this.toudou.targetAngle = angle_for_dir(map.start.dir);
    this.toudou.anim = 'toudou_idle';
    this.toudou.animT = 0;
    this.toudou.animThen = null;
    this.toudou.landed = false;
    this.toudou.poof = null;
    this.toudou.blinkAt = 2000;
    this.toudou.lastX = null;
    this.toudou.lastY = null;
    this.move_progress = 0;
    this.lastTs = -1;
    this.particles = [];
    this.texts = [];
    this.fxAnims = [];
    this.arrowFx = [];
    this.bushFx = [];
    this.plunge = null;
    this.pendingPoof = false;
    this.toudouHidden = false;
    this.butterfly = null;
    this.shakeT = 0;
    this.armedMines = {};
    this.toggleFlipped = false;
    this.cursor = null;
    this.hover_cell = null;
    this.redraw_board();
    this.boardDirty = false;

    this.camera.mode = 'manual';
    this.camera.x = this.camera.targetX = p.x - this.visible_world_w() / 2;
    this.camera.y = this.camera.targetY = p.y - this.visible_world_h() / 2;
    this.clamp_camera();
};

Renderer.prototype.cell_px = function(x, y) {
    return { x: this.ox + (x + 0.5) * this.cell, y: this.oy + (y + 0.5) * this.cell };
};

// Cell the start-direction hint anchors to: during placement, the cell
// Toudou will enter first, with the direction he faces — the chevron set
// draws on
// that cell's edge nearest Toudou. Null when no hint should draw — no
// run/map, run already started (the hop frames show the direction then),
// first step off the grid, or the player already placed an arrow in that
// cell (their arrow takes over the cell's direction language).
Renderer.prototype.start_hint_cell = function() {
    if (!this.run || !this.map || this.run.state !== 'placing') { return null; }
    var d = this.run.dir;
    if (d < 0 || d > 3) { return null; }
    var x = this.run.x + DX[d], y = this.run.y + DY[d];
    if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) { return null; }
    if (this.run.arrows[y][x] >= 0) { return null; }
    return { x: x, y: y, dir: d };
};
Renderer.prototype.pick = function(clientX, clientY) {
    var r;
    try {
        r = this.canvas.getBoundingClientRect();
    } catch (e) {
        r = { left: 0, top: 0, width: this.viewW, height: this.viewH };
    }
    var sx = clientX - r.left;
    var sy = clientY - r.top;
    var w = this.screen_to_world(sx, sy);
    var x = Math.floor((w.x - this.ox) / this.cell);
    var y = Math.floor((w.y - this.oy) / this.cell);
    if (!this.map || x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) { return null; }
    return { x: x, y: y };
};

Renderer.prototype.set_cursor = function(x, y) {
    this.cursor = (x === null || x === undefined) ? null : { x: x, y: y };
};

// (re)build the pickup lists (carrots, vegetable, coins) from the map — called on
// set_map and again on every poof, because a poof restores the map's original state
Renderer.prototype.resync_pickups = function() {
    var map = this.map;
    this.carrots = {};
    this.coins = [];
    this.vegetables = {};
    for (var y = 0; y < map.h; y++) {
        for (var x = 0; x < map.w; x++) {
            if (is_carrot_cell(map.cells[y][x])) { this.carrots[x + ',' + y] = true; }
            if (map.cells[y][x] === CELL_VEGETABLE) { this.vegetables[x + ',' + y] = true; }
            if (map.coins[y][x] > 0) {
                this.coins.push({ x: x, y: y, tier: map.coins[y][x], phase: (x * 7 + y * 13) % 6,
                    spinOff: ((x * 7 + y * 13) % 6) * 90 });
            }
        }
    }
};

Renderer.prototype.build_decor = function() {
    var map = this.map;
    this.decor = [];
    if (!map) { return; }
    var rng = make_rng((map.seed >>> 0) ^ 0xdec0de);
    for (var y = 0; y < map.h; y++) {
        for (var x = 0; x < map.w; x++) {
            if (map.cells[y][x] !== CELL_EMPTY || map.coins[y][x] > 0) { continue; }
            var r = rng();
            var anim = null;
            if (r < 0.20) { anim = 'ambient_tuft'; }
            else if (r < 0.23) { anim = rng() < 0.5 ? 'ambient_flower_1' : 'ambient_flower_2'; }
            if (!anim) { continue; }
            this.decor.push({
                x: x, y: y, anim: anim,
                ox: ((rng() * 13) | 0) - 6,
                oy: ((rng() * 13) | 0) - 6,
                ph: (rng() * 2600) | 0
            });
        }
    }
};

Renderer.prototype.sync = function() {
    this.redraw_board();
    this.boardDirty = false;
};

Renderer.prototype.mark_board_dirty = function() { this.boardDirty = true; };

Renderer.prototype.flush_board = function() {
    if (this.boardDirty) { this.redraw_board(); this.boardDirty = false; }
};


// Coalesced resize request: repeated calls just set the flag, which the next
// frame() consumes at its top (before the draw) — never in a separate task.
Renderer.prototype.request_resize = function() { this.resize_pending = true; };

Renderer.prototype.frame = function(ts, on_simulation) {
    if (this.resize_pending) {
        this.resize_pending = false;
        // Consecutive frames with a REAL geometry change = an active window
        // drag (ResizeObserver + window resize fire per frame while dragging);
        // background.mjs bakes the intro meadow at reduced density while the
        // streak lasts and returns to full density on the first quiet frame.
        // resize() reports whether anything actually changed: a duplicate
        // notification at an unchanged viewport neither extends nor resets
        // the streak — it must not flip the meadow density and rebake.
        if (this.resize()) { this.resize_streak++; }
    } else {
        this.resize_streak = 0;
    }
    if (this.lastTs < 0) { this.lastTs = ts; }
    var dt = Math.min(ts - this.lastTs, 100);
    this.lastTs = ts;
    this.elapsed += dt;
    this.update_toudou_anim(dt, this.toudou_dir_name());
    if (this.screen_name === 'intro') { this.update_intro_stroll(dt); }
    if (this.screen_name === 'game' && this.map) { this.update_butterfly(dt); }
    if (on_simulation) { on_simulation(dt); }
    else if (this.run && this.screen_name === 'game' && !this.simulation_paused()
            && this.sim_warned_run !== this.run) {
        // Run advancement is owned by the frame flow (src/ui/frame-flow.mjs):
        // presenting a live run without the simulation callback would freeze
        // it silently (the classic scripts stepped the run inside frame()).
        // Warn once per run so a rAF loop cannot spam; a new run re-arms it.
        this.sim_warned_run = this.run;
        console.warn('Renderer.frame: live run without simulation callback - the run stays frozen; drive frames through the frame flow');
    }
    this.check_toudou_landing();
    this.update_zoom_anim(dt);
    this.update_camera(dt);
    this.draw(dt);
    this.update_fx_anims(dt);
};

// Full-screen title: the meadow scene covers the whole viewport edge to edge
// (backlog) — no black letterbox, no border box. Uniform pixel scaling
// (phase 2): the scene bakes at the visible world size (compute_intro_transform
// in src/render/toudou.mjs) and draws at the global integer scale S — one
// world px = S CSS px, integer offsets, so the whole title stays on the same
// pixel grid as everything else. The visible world x-range feeds the stroll
// clamp in update_intro_stroll so Toudou never walks off the visible meadow
// on cropped (portrait) viewports.
Renderer.prototype.draw_intro_screen = function(ctx, dt) {
    var baseScale = this.dpr / this.renderScale;
    var W = this.viewW, H = this.viewH;
    this.build_intro_bg(); // self-guarded: no-op while the intro key is fresh
    var t = this.compute_intro_transform();
    var st = this.bgCache.intro;
    var bg = st.canvas;

    ctx.save();
    if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }

    this.introVisX0 = -t.offsetX / t.scale;
    this.introVisX1 = (W - t.offsetX) / t.scale;

    if (ctx.translate) { ctx.translate(t.offsetX, t.offsetY); }
    if (ctx.scale) { ctx.scale(t.scale, t.scale); }

    // bg pixel i represents world (t.bakeX0 + i); drawn at t.bakeX0, world
    // wx lands at scaled-unit wx, i.e. CSS t.offsetX + wx * t.scale.
    if (bg && ctx.drawImage) { ctx.drawImage(bg, t.bakeX0, 0); }

    // Sun + drifting clouds, shared with the menu screens (draw_sky) so the
    // title clouds move exactly like the level select instead of freezing.
    this.draw_sky(ctx, t.worldW, t.bakeX0, st.clouds);

    this.draw_intro_toudou(ctx);

    ctx.restore();
};

// Draw the animated water glints, batched by brightness level. The naive
// loop set ctx.fillStyle once per glint (~110 state changes/frame); here we
// compute every glint's level in one pass, then draw level by level so
// fillStyle is set at most 4 times (levels 1-4; level 0 is hidden). Draw
// order within a level is irrelevant: glints are 1px rows at distinct y and
// never overlap. The per-level Int8Array is reused across frames.
// `worldW` is the width of the world space the glints live in (the visible
// menu world on menu screens, the canonical RENDER_W on the board) — the
// horizontal drift wraps inside it. `glints` is the owning background kind's
// list (renderer.bgCache) — no shared mutable slot.
Renderer.prototype.draw_water_glints = function(ctx, worldW, glints) {
    worldW = worldW || RENDER_W;
    glints = glints || [];
    var n = glints.length;
    if (!n || !ctx.fillRect) { return; }
    if (!this._glintLevels || this._glintLevels.length < n) {
        this._glintLevels = new Int8Array(n);
    }
    var levels = this._glintLevels;
    var wt = this.reduced ? 0 : this.elapsed;
    var xoffT = this.elapsed / 900;
    var i, wg, lvl;
    for (i = 0; i < n; i++) {
        levels[i] = water_glint_level(wt, glints[i].ph);
    }
    for (lvl = 1; lvl <= 4; lvl++) {
        var style = W_GLINT_STEPS[lvl];
        var styleSet = false;
        for (i = 0; i < n; i++) {
            if (levels[i] !== lvl) { continue; }
            wg = glints[i];
            if (!styleSet) { ctx.fillStyle = style; styleSet = true; }
            var wgx = this.reduced ? 0 : Math.round(Math.sin(xoffT + wg.ph));
            wgx = Math.max(-wg.x, Math.min(worldW - wg.x - wg.len, wgx));
            ctx.fillRect(wg.x + wgx, wg.y, wg.len, 1);
        }
    }
};

// Sun + drifting clouds over the sky strip, shared by the menu screens, the
// title screen and the map-less game backdrop so the three never diverge.
// Clouds wrap around the world width and drift on this.elapsed, exactly like
// the level select screen always has — except under prefers-reduced-motion,
// where the drift clock freezes (same pattern as the water glints) so every
// screen keeps a static sky in that mode.
// `worldW`/`worldX0` describe the world space the sky lives in: the visible
// menu world on menu screens (worldX0 = 0), the visible title world on the
// intro (worldX0 = the bake's left edge), the canonical RENDER_W board world
// on the game backdrop (defaults). The formulas reduce exactly to the
// historical ones at the defaults. `clouds` is the owning background kind's
// list (renderer.bgCache).
Renderer.prototype.draw_sky = function(ctx, worldW, worldX0, clouds) {
    worldW = worldW || RENDER_W;
    worldX0 = worldX0 || 0;
    clouds = clouds || [];
    var sunName = anim_frame('ambient_sun', null, this.elapsed, this.reduced) || 'sun';
    var sf = this.frames && this.frames[sunName];
    var sw = sf ? sf.w : 16;
    this.sprite(sunName, worldX0 + worldW - 8 - sw, Math.max(2, SKY_H - 6 - sw), sw, sw);
    var t = this.reduced ? 0 : this.elapsed;
    for (var i = 0; i < clouds.length; i++) {
        var cl = clouds[i];
        var cx = worldX0 + ((cl.x - worldX0 + cl.speed * t / 1000) % (worldW + 80)) - 40;
        var cf = this.frames && this.frames[cl.sprite];
        this.sprite(cl.sprite, cx, cl.y, cf ? cf.w : 44, cf ? cf.h : 18);
    }
};
// Per-frame animation side effects (particles, floating-text life, Toudou
// angle interpolation). Extracted so every compositing pipeline — the
// regular draw and the transition module's scroll frame — advances them
// through one shared path instead of re-implementing a subset that drifts.
Renderer.prototype.update_frame_animations = function(dt) {
    this.update_particles(dt);
    var i;
    for (i = this.texts.length - 1; i >= 0; i--) {
        var t = this.texts[i];
        t.life += dt;
        if (t.life >= t.max) { this.texts.splice(i, 1); }
    }
    var td = this.toudou;
    var da = shortest_angle_delta(td.angle, td.targetAngle);
    td.angle += da * Math.min(1, dt / 90);
};

Renderer.prototype.draw = function(dt) {
    var ctx = this.ctx;
    this.update_frame_animations(dt);
    var i;

    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    var baseScale = this.dpr / this.renderScale;

    if (this.screen_name === 'intro') {
        this.draw_intro_screen(ctx, dt);
        if (this.ui_draw) {
            ctx.save();
            if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
            this.draw_ui_framed(dt);
            ctx.restore();
        }
        return;
    }

    if (this.screen_name !== 'game') {
        this.draw_menu_screen(ctx, dt, this.menuBgSway);
        if (this.ui_draw) {
            ctx.save();
            if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
            this.draw_ui_framed(dt);
            ctx.restore();
        }
        return;
    }

    ctx.save();
    if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
    if ((this.uiLayout.worldX !== 0 || this.uiLayout.worldY !== 0) && ctx.translate) {
        ctx.translate(this.uiLayout.worldX, this.uiLayout.worldY);
    }
    if (this.boardZoom !== 1 && ctx.scale) { ctx.scale(this.boardZoom, this.boardZoom); }
    if ((this.camera.x !== 0 || this.camera.y !== 0) && ctx.translate) {
        ctx.translate(-Math.round(this.camera.x), -Math.round(this.camera.y));
    }
    if (this.shakeT > 0) {
        this.shakeT -= dt;
        var m = this.shakeMag * (this.shakeT > 0 ? 1 : 0);
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * m), Math.round((Math.random() - 0.5) * 2 * m));
    }
    // The game backdrop ensures itself lazily (self-guarded builders): no
    // caller — navigation, set_map — must have built it ahead of the draw,
    // so a direct or map-less game entry still gets its background.
    var kind = this.active_bg_kind();
    this.build_bg();
    var gst = this.bgCache[kind];
    if (gst.canvas) { ctx.drawImage(gst.canvas, 0, 0); }
    this.draw_water_glints(ctx, RENDER_W, gst.glints);
    // Sky only on the map-less water backdrop: island maps bake no clouds,
    // so guarding the whole helper loses nothing (sun + clouds together).
    if (kind === 'gamewater') { this.draw_sky(ctx, RENDER_W, 0, gst.clouds); }
    var in_game = this.screen_name === 'game';
    if (in_game) { this.flush_board(); }
    if (in_game && this.board) { ctx.drawImage(this.board, 0, 0); }
    if (in_game && this.map) {
        for (i = 0; i < this.decor.length; i++) {
            var dc = this.decor[i];
            var dframe = anim_frame(dc.anim, null, this.elapsed + dc.ph, this.reduced);
            if (!dframe) { continue; }
            var dp = this.cell_px(dc.x, dc.y);
            var dfr = this.frames && this.frames[dframe];
            var dw2 = dfr ? dfr.w : 16, dh2 = dfr ? dfr.h : 16;
            this.sprite(dframe, dp.x + dc.ox - dw2 / 2, dp.y + dc.oy - dh2 / 2, dw2, dh2);
        }
    }
    if (in_game && this.hover_cell && this.run && this.run.state === 'placing') {
        var hcx = this.ox + this.hover_cell.x * this.cell;
        var hcy = this.oy + this.hover_cell.y * this.cell;
        ctx.fillStyle = 'rgba(255, 246, 226, 0.10)';
        ctx.fillRect(hcx + 2, hcy + 2, this.cell - 4, this.cell - 4);
        ctx.strokeStyle = 'rgba(91, 70, 54, 0.35)';
        ctx.lineWidth = 2;
        ctx.strokeRect(hcx + 1, hcy + 1, this.cell - 2, this.cell - 2);
        ctx.strokeStyle = 'rgba(255, 246, 226, 0.55)';
        ctx.strokeRect(hcx + 3, hcy + 3, this.cell - 6, this.cell - 6);
    }
    for (var mk in (in_game ? this.armedMines : {})) {
        var parts = mk.split(',');
        var mpx = this.cell_px(+parts[0], +parts[1]);
        var mframe = anim_frame('mine_blink', null, this.elapsed, this.reduced) || 'mine-armed';
        var mf = this.frames && this.frames[mframe];
        var mw = mf ? mf.w : 24, mh = mf ? mf.h : 24;
        this.sprite(mframe, mpx.x - mw / 2, mpx.y - mh / 2, mw, mh);
    }
    for (i = 0; in_game && i < this.coins.length; i++) {
        var cn = this.coins[i];
        cn.phase += dt * 0.004;
        var pp2 = this.cell_px(cn.x, cn.y);
        var cname = anim_frame('coin_spin_' + cn.tier, null, this.elapsed + cn.spinOff, this.reduced)
            || ('coin-' + cn.tier);
        var cf2 = this.frames && this.frames[cname];
        var cw = cf2 ? cf2.w : this.cell * 0.62;
        var chh = cf2 ? cf2.h : this.cell * 0.62;
        var bob = this.reduced ? 0 : Math.round(Math.sin(cn.phase * 0.7) * 2);
        this.sprite(cname, pp2.x - cw / 2, pp2.y - chh / 2 + bob - COIN_LIFT, cw, chh);
    }
    if (in_game && this.run) {
        for (var ay = 0; ay < this.run.arrows.length; ay++) {
            for (var ax = 0; ax < this.run.arrows[ay].length; ax++) {
                var adir = this.run.arrows[ay][ax];
                if (adir < 0) { continue; }
                var ap = this.cell_px(ax, ay);
                var abob = this.reduced ? 0
                    : Math.round(Math.sin(this.elapsed / 300 + ax * 3 + ay * 5) * 1.5);
                var lift = hover_lift(5, abob, ap.y - 12 - this.oy);
                this.sprite_rot(this.arrow_sprite_at(ax, ay), ap.x, ap.y - lift, arrow_angle_for(adir));
            }
        }
        // Start-direction hint: a band of white arrow heads on the edge of
        // the first-step cell nearest Toudou, pointing the way he faces.
        // Static position (no hover); the color wave travels along the band
        // in the pointed direction and rests under reduced motion. Segments
        // interlock point-into-notch with no gaps and no shared pixels, all
        // using the same art. Dedicated art (start-chevron), so it never
        // reads as a placed arrow or a carrot. Drawn with the per-frame
        // entities so the overflow-strip re-blit occludes it like every
        // other board object.
        var hint = this.start_hint_cell();
        if (hint) {
            var hc = this.cell_px(hint.x, hint.y);
            var hdx = DX[hint.dir], hdy = DY[hint.dir];
            // Near edge of the first-step cell (the edge shared with
            // Toudou's cell), then step into the cell along the direction.
            // Centers stay integer so the rotated blits stay pixel-crisp.
            var hEdgeX = hc.x - hdx * this.cell / 2;
            var hEdgeY = hc.y - hdy * this.cell / 2;
            var hrot = arrow_angle_for(hint.dir);
            ctx.save();
            for (var hi = 0; hi < START_HINT_CHEVRONS; hi++) {
                var hstep = START_HINT_INSET + START_HINT_DEPTH / 2
                    + hi * START_HINT_SPACING;
                var halpha = START_HINT_ALPHA_MAX;
                if (!this.reduced) {
                    // Peak travels toward higher i — along the pointed
                    // direction, away from Toudou.
                    var hwave = 0.5 + 0.5 * Math.sin(
                        this.elapsed * 2 * Math.PI / START_HINT_WAVE_MS - hi * START_HINT_PHASE);
                    halpha = START_HINT_ALPHA_MIN
                        + (START_HINT_ALPHA_MAX - START_HINT_ALPHA_MIN) * hwave;
                }
                ctx.globalAlpha = halpha;
                this.sprite_rot('start-chevron',
                    hEdgeX + hdx * hstep, hEdgeY + hdy * hstep, hrot);
            }
            ctx.restore();
        }
        for (var fi = 0; fi < this.arrowFx.length; fi++) {
            var afx = this.arrowFx[fi];
            if (afx.anim !== 'fx_arrow_shrink') { continue; }
            var sfp = this.cell_px(afx.gx, afx.gy);
            var sbob = this.reduced ? 0
                : Math.round(Math.sin(this.elapsed / 300 + afx.gx * 3 + afx.gy * 5) * 1.5);
            var slift = hover_lift(5, sbob, sfp.y - 12 - this.oy);
            var sframe = anim_frame(afx.anim, null, afx.t, this.reduced);
            if (sframe) { this.sprite_rot(sframe, sfp.x, sfp.y - slift, arrow_angle_for(afx.dir)); }
        }
    }
    if (in_game && this.run) {
        var kfr = this.frames && this.frames['katana'];
        var kw = kfr ? kfr.w : 16, kh = kfr ? kfr.h : 16;
        for (var ky = 0; ky < this.run.katanas.length; ky++) {
            for (var kx = 0; kx < this.run.katanas[ky].length; kx++) {
                if (!this.run.katanas[ky][kx]) { continue; }
                var kp = this.cell_px(kx, ky);
                var kbob = this.reduced ? 0
                    : Math.round(Math.sin(this.elapsed / 340 + kx * 5 + ky * 3) * 1.5);
                var klift = hover_lift(5, kbob, kp.y - kh / 2 - this.oy);
                this.sprite('katana', kp.x - kw / 2, kp.y - kh / 2 - klift, kw, kh);
            }
        }
    }
    if (in_game && this.map && this.map.vegetable) {
        for (var vk in this.vegetables) {
            var vxy = vk.split(',');
            var vgx = +vxy[0], vgy = +vxy[1];
            var vp = this.cell_px(vgx, vgy);
            var vname = VEGETABLE_BY_ID[this.map.vegetable.id].sprite;
            var vf = this.frames && this.frames[vname];
            var vw = vf ? vf.w : 24, vh = vf ? vf.h : 24;
            var vbob = this.reduced ? 0
                : Math.round(Math.sin(this.elapsed / 380 + vgx * 4 + vgy * 6) * 2);
            var vlift = hover_lift(6, vbob, vp.y - vh / 2 - this.oy);
            var vx0 = Math.round(vp.x - vw / 2), vy0 = Math.round(vp.y - vh / 2 - vlift);
            this.sprite_glow(vname, vx0, vy0, vw, vh, 1, this.boardZoom);
            this.sprite(vname, vx0, vy0, vw, vh);
        }
    }
    if (in_game) { this.draw_fx_anims(true); }
    this.draw_toudou(ctx, in_game);
    // re-blit the top overflow strips of tall sprites (bushes, walls) recorded
    // during redraw_board: they rise into the row above and must stay in front
    // of the per-frame hovering entities (coins, arrows, katanas, vegetables)
    // AND of Toudou — a bush or wall in the tile below him covers him.
    // Pixel-precise: only actual sprite pixels occlude, so rounded bush tops
    // don't over-cut.
    if (in_game && this.atlas) {
        for (i = 0; i < this.overflowTops.length; i++) {
            var ot = this.overflowTops[i];
            ctx.drawImage(this.atlas, ot.sx, ot.sy, ot.sw, ot.sh, ot.dx, ot.dy, ot.sw, ot.sh);
        }
    }
    if (in_game) { this.draw_fx_anims(false); }
    if (in_game && this.map) { this.draw_butterfly(); }
    this.draw_particles();
    ctx.globalAlpha = 1;
    if (in_game && this.cursor && this.run && this.run.state === 'placing') {
        var cp2 = this.cell_px(this.cursor.x, this.cursor.y);
        var pulse = this.reduced ? 0.9 : 0.75 + 0.25 * Math.sin(this.elapsed / 180);
        ctx.strokeStyle = 'rgba(255, 255, 255, ' + pulse + ')';
        ctx.lineWidth = 4;
        ctx.strokeRect(this.ox + this.cursor.x * this.cell + 3, this.oy + this.cursor.y * this.cell + 3,
            this.cell - 6, this.cell - 6);
        ctx.strokeStyle = 'rgba(91, 70, 54, 0.8)';
        ctx.lineWidth = 2;
        ctx.strokeRect(this.ox + this.cursor.x * this.cell + 3, this.oy + this.cursor.y * this.cell + 3,
            this.cell - 6, this.cell - 6);
    }
    ctx.restore();
    // Floating texts ride the integer UI pixel grid (board zoom-out): under
    // a fractional board zoom the world CTM would resample the baked glyph
    // canvases off-grid, so they draw in frame space at an integer scale
    // derived from the board zoom, anchored at their world position through
    // the same transform the world draw used (camera rounded to world px) —
    // float_text_frame_pos (text.mjs) keeps the world-space rounding order,
    // so at boardZoom == S the draw is pixel-identical to the old world-space
    // path. They no longer inherit the screen shake — static text stays
    // readable.
    if (this.texts.length) {
        ctx.save();
        if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
        for (i = 0; i < this.texts.length; i++) {
            var t = this.texts[i];
            var ta = 1 - t.life / t.max;
            var ty = Math.round(t.y - Math.floor(t.life / 60) * 2);
            var pos = this.float_text_frame_pos(t, ty, t.scale || 1);
            ctx.globalAlpha = ta;
            this.draw_text_left(pos.x + pos.off, pos.y + pos.off, t.text, '#5b4636', pos.ss);
            this.draw_text_left(pos.x, pos.y, t.text, t.color, pos.ss);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
    }
    if (this.ui_draw) {
        ctx.save();
        if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
        this.draw_ui_framed(dt);
        ctx.restore();
    }
};

export {
    RENDER_W, RENDER_H, CELL, SKY_H, BOARD_OX, BOARD_OY, DECK_TOP_Y,
    MIN_ZOOM, TOUCH_MIN_ZOOM, MENU_SWAY_FRAC,
    W_BASE, W_DEEP, W_CREST, W_CREST_HI, W_GLINT_STEPS,
    COIN_LIFT
};
