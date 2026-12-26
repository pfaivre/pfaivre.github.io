
var RENDER_W = 544;
var RENDER_H = 384;
var SIM_STEP_MS = 220;
var CELL = 32;
var SKY_H = 32;
var BOARD_OX = 32;
var BOARD_OY = 32;
var DECK_TOP_Y = RENDER_H - 16;

var MIN_ZOOM = 1;
var TOUCH_MIN_ZOOM = 2;
var W_BASE = '#3f8fd2', W_DEEP = '#3584c8', W_CREST = '#4f9cda', W_CREST_HI = '#5aa8e0';
// W_BASE is also the #board-canvas CSS background (ange-gardien.css) and is
// hardcoded in ange-gardien-transition.js capture() (which loads standalone
// in Node). Cross-pinned by test-render.js: 'capture() fill color matches W_BASE'.
// Sun-glint fade steps, index 0 = hidden (never drawn). Each glint brightens
// and dims on its OWN clock, one on-palette step at a time — the fade never
// leaves the palette and no two glints jump in lockstep.
var W_GLINT_STEPS = [null, '#6cbce8', '#a5d8f2', '#d8f0ff', '#ffffff'];

function water_glint_level(tMs, ph) {
    var s = Math.sin(tMs / 500 + ph);
    if (s < -0.55) { return 0; }
    if (s < -0.05) { return 1; }
    if (s < 0.45) { return 2; }
    if (s < 0.85) { return 3; }
    return 4;
}


function ease_in_out(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

// hover lift for a per-frame entity (arrows, katanas, vegetables): base + bob,
// but REFLECTED at the board's top edge (maxLift) instead of clamped flat — a
// top-row item keeps its full bob instead of freezing against the clamp.
// Never pokes above the board, never negative.
function hover_lift(base, bob, maxLift) {
    if (maxLift <= 0) { return 0; }
    var v = base + bob;
    if (v > maxLift) { v = 2 * maxLift - v; }
    return v < 0 ? 0 : v;
}

var COIN_LIFT = 7;

function arrow_angle_for(dir) { return dir * 90; }

function shortest_angle_delta(from, to) {
    var d = (to - from) % 360;
    if (d > 180) { d -= 360; }
    if (d < -180) { d += 360; }
    return d;
}


function load_sprites(on_done) {
    var frames = {};
    var names = Object.keys(SPRITES);
    for (var i = 0; i < names.length; i++) { frames[names[i]] = SPRITES[names[i]]; }
    if (names.length === 0 || typeof SPRITES_ATLAS === 'undefined') { on_done({}, null); return; }
    var img = new Image();
    img.onload = function() { on_done(frames, img); };
    img.onerror = function() { on_done({}, null); };
    img.src = SPRITES_ATLAS;
}


function Renderer(canvas) {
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
    this.bg = null;
    this.menuBg = null; // wider menu bg (RENDER_W + 2*MENU_BG_BLEED), built by build_bg
    this.board = null;
    this.boardDirty = false;
    this.clouds = [];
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
    this.acc = 0;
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
    this.menu_bg = false;
    this.introToudou = null;
    this.butterfly = null;
    this.ui_draw = null;
    this.guide_open = false;
    this.transition = null; // screen-transition state, driven by ange-gardien-transition.js
    this.menuBgSway = 0;    // persistent menu-background offset (CSS px): a push
                            // leaves the background where its sway ended, and the
                            // regular frames keep drawing it there (the menu bg's
                            // baked side bleed absorbs the offset)
    this.deck_flash = 0;
    this.waterGlints = [];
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
    // Safe-area insets (CSS px, canvas-relative, bottom reclaimed per
    // SPEC §8) and the UI frame derived from them — derivation lives in
    // ange-gardien-frame.js + AGLayout.reclaim_bottom. The canvas is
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
    this.camera = { x: 0, y: 0, targetX: 0, targetY: 0, mode: 'manual' };
    this.pan_gesture = AGGestures.create_pan();
    this.hudLayout = null;
    // Fully populated by compute_ui_layout (ange-gardien-frame.js); test fakes
    // must provide worldX/worldY/worldW/worldH as well — no defensive guards
    // here, the contract is defined once.
    this.uiLayout = { scale: 1, worldX: 0, worldY: 0, worldW: RENDER_W, worldH: RENDER_H };
    this.isTouch = (typeof matchMedia === 'function') &&
        matchMedia('(pointer: coarse)').matches;

    this.resize();
}

// Default no-op: ange-gardien-transition.js overrides this when loaded.
// Defining it here lets every caller invoke transition_active() unconditionally
// instead of guarding each call site with `renderer.transition_active &&`.
Renderer.prototype.transition_active = function() { return false; };

// Canonical "may the run simulation advance this frame?" policy, owned here
// so frame() and the ui tick cannot drift apart. A guide modal or a
// transition overlay both pause the run (input is gated under each).
Renderer.prototype.simulation_paused = function() {
    return this.guide_open || this.transition_active();
};

Renderer.prototype.compute_ui_scale = function(w, h) {
    var scale;
    if (this.isTouch) {
        scale = Math.max(1.5, Math.min(w / 360, h / 640));
        scale = Math.min(scale, 3);
    } else {
        scale = Math.max(1, Math.min(Math.floor(w / 544), Math.floor(h / 384)));
        scale = Math.min(scale, 4);
    }
    return scale;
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
    // (schedule_resize in ange-gardien-ui.js) so it runs once per frame
    // at most, before this early-out.
    var insets = AGLayout.reclaim_bottom(this.read_insets(rect));
    var F = AGLayout.inset_frame(w, h, insets);

    var fitZoom = Math.min(F.w / RENDER_W, F.h / RENDER_H);
    var z = Math.floor(fitZoom);
    var minZoom = this.isTouch ? TOUCH_MIN_ZOOM : MIN_ZOOM;
    var zoom = Math.max(minZoom, z);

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
        F.x === this.ui_frame.x && F.y === this.ui_frame.y &&
        F.w === this.ui_frame.w && F.h === this.ui_frame.h) { return; }
    this.viewW = w;
    this.viewH = h;
    this.insets = insets;
    this.ui_frame = F;
    this.dpr = dpr;
    this.renderScale = renderScale;
    this.zoom = zoom;
    this.canvas.width = Math.max(1, Math.round(w * dpr / renderScale));
    this.canvas.height = Math.max(1, Math.round(h * dpr / renderScale));
    this.ctx.imageSmoothingEnabled = false;
    this.compute_ui_layout();
    this.clamp_camera();
};

Renderer.prototype.visible_world_w = function() {
    return this.uiLayout.worldW / this.zoom;
};

Renderer.prototype.visible_world_h = function() {
    return this.uiLayout.worldH / this.zoom;
};

Renderer.prototype.camera_bounds = function() {
    var visW = this.visible_world_w();
    var visH = this.visible_world_h();
    var minX, maxX, minY, maxY;
    if (visW >= RENDER_W) {
        minX = maxX = (RENDER_W - visW) / 2;
    } else {
        minX = 0; maxX = RENDER_W - visW;
    }
    if (visH >= RENDER_H) {
        minY = maxY = (RENDER_H - visH) / 2;
    } else {
        minY = 0; maxY = RENDER_H - visH;
    }
    return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
};

Renderer.prototype.pan_mode = function() {
    return this.pan_gesture.mode();
};

Renderer.prototype.is_panning = function() {
    return this.pan_gesture.is_dragging();
};

Renderer.prototype.start_pan = function(pointer_start_x, pointer_start_y, current_x, current_y, time) {
    this.camera.mode = 'manual';
    this.pan_gesture.start(this.camera, pointer_start_x, pointer_start_y, current_x, current_y, time);
};

Renderer.prototype.move_pan = function(current_x, current_y, time) {
    this.pan_gesture.move(this.camera, this.camera_bounds(), this.zoom, current_x, current_y, time);
};

Renderer.prototype.end_pan = function(time, allow_fling) {
    var mode = this.pan_gesture.end(this.camera, this.camera_bounds(), time, allow_fling, this.reduced);
    if (mode === 'idle') { this.clamp_camera(); }
};

Renderer.prototype.cancel_pan = function() {
    this.pan_gesture.cancel();
    this.clamp_camera();
};

Renderer.prototype.clamp_camera = function() {
    // Dragging, snapping and flinging own the camera position — a fling may
    // legitimately over-scroll past the bounds before springing back.
    if (this.pan_gesture.owns_position()) { return; }
    var b = this.camera_bounds();
    this.camera.x = Math.max(b.minX, Math.min(b.maxX, this.camera.x));
    this.camera.y = Math.max(b.minY, Math.min(b.maxY, this.camera.y));
    this.camera.targetX = Math.max(b.minX, Math.min(b.maxX, this.camera.targetX));
    this.camera.targetY = Math.max(b.minY, Math.min(b.maxY, this.camera.targetY));
};

Renderer.prototype.update_camera = function(dt) {
    var pan = this.pan_gesture.update(this.camera, this.camera_bounds(), this.zoom, dt,
        this.reduced, this.screen_name === 'game' && this.camera.mode === 'manual');
    if (pan === 'cancelled') { this.clamp_camera(); }
    if (this.camera.mode === 'follow' && this.run) {
        var td = this.toudou;
        var t01 = this.reduced ? 1 : Math.max(0, Math.min(1, this.acc / SIM_STEP_MS));
        var e = ease_in_out(t01);
        var px = td.fx + (td.tx - td.fx) * e;
        var py = td.fy + (td.ty - td.fy) * e;
        this.camera.targetX = px - this.visible_world_w() / 2;
        this.camera.targetY = py - this.visible_world_h() / 2;
    }
    var k = Math.min(1, dt / 120);
    this.camera.x += (this.camera.targetX - this.camera.x) * k;
    this.camera.y += (this.camera.targetY - this.camera.y) * k;
    this.pan_gesture.finish_snap(this.camera);
    this.clamp_camera();
};

Renderer.prototype.screen_to_world = function(sx, sy) {
    var L = this.uiLayout;
    return {
        x: (sx - L.worldX) / this.zoom + this.camera.x,
        y: (sy - L.worldY) / this.zoom + this.camera.y
    };
};

Renderer.prototype.load = function(on_done) {
    var self = this;
    load_sprites(function(frames, atlas) {
        self.frames = frames;
        self.atlas = atlas;
        on_done(frames);
    });
};

// Snap an axis-aligned dest rect to the BACKING-pixel grid of the current
// ctx transform, returned in caller units. Nearest-neighbor sampling
// (imageSmoothingEnabled = false) maps dest px to source texels with
// floor(); when the dest rect sits on a fractional backing-px boundary —
// non-integer scale (intro/menu cover scale, fractional dpr) or fractional
// translation — one edge column is sampled twice (a duplicated pixel line on
// one edge) and the far edge can sample OUTSIDE the source rect, bleeding
// the adjacent atlas frame (the atlas is packed with no gutter). Rounding
// the rect in backing px (then mapping back to caller units) puts every edge
// on a whole backing px, so sampling never leaves the source rect. Returns
// null when the transform cannot be read, is rotated/skewed, or the rect is
// degenerate — the caller then keeps its own caller-unit rounding.
// (sprite_rot draws under rotation and is intentionally not snapped.)
Renderer.prototype._snap_rect_to_backing = function(dx, dy, dw, dh) {
    var ctx = this.ctx;
    if (!ctx || typeof ctx.getTransform !== 'function') { return null; }
    if (!(dw > 0) || !(dh > 0)) { return null; }
    var m;
    try { m = ctx.getTransform(); } catch (e) { return null; }
    if (!m || m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0)) { return null; }
    var bx = Math.round(m.a * dx + m.e);
    var by = Math.round(m.d * dy + m.f);
    var bw = Math.max(1, Math.round(m.a * dw));
    var bh = Math.max(1, Math.round(m.d * dh));
    return { x: (bx - m.e) / m.a, y: (by - m.f) / m.d,
        w: bw / m.a, h: bh / m.d };
};

Renderer.prototype.sprite = function(name, dx, dy, dw, dh) {
    var f = this.frames && this.frames[name];
    var snap = this._snap_rect_to_backing(dx, dy, dw, dh);
    if (snap) {
        dx = snap.x; dy = snap.y; dw = snap.w; dh = snap.h;
    } else {
        dx = Math.round(dx); dy = Math.round(dy); dw = Math.round(dw); dh = Math.round(dh);
    }
    if (f && this.atlas) {
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
    } else {
        this.ctx.fillStyle = '#c0c';
        this.ctx.fillRect(dx, dy, dw, dh);
    }
};

Renderer.prototype.tinted_frame = function(name, color, cache, maxEntries) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return null; }
    var key = name + '|' + color;
    if (cache[key]) { return cache[key]; }
    if (maxEntries === undefined) { maxEntries = 32; }
    if (maxEntries > 0 && Object.keys(cache).length > maxEntries) {
        for (var k in cache) { delete cache[k]; }
    }
    var cv = document.createElement('canvas');
    cv.width = f.w; cv.height = f.h;
    var c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.drawImage(this.atlas, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, f.w, f.h);
    cache[key] = cv;
    return cv;
};

Renderer.prototype.sprite_tint = function(name, color) {
    if (!this._tintCache) { this._tintCache = {}; }
    return this.tinted_frame(name, color, this._tintCache);
};

Renderer.prototype.sprite_flat = function(name, color, dx, dy, dw, dh) {
    var cv = this.sprite_tint(name, color);
    if (cv) {
        this.ctx.drawImage(cv, 0, 0, cv.width, cv.height,
            Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh));
    } else {
        this.sprite(name, dx, dy, dw, dh);
    }
};

// Glow effect behind collectible vegetables: a blurred halo in a shared
// warm yellow, baked once per (sprite, baked size, blur) into a cached
// offscreen canvas; per-call cost is a single drawImage. Uses shadowBlur
// only (supported in every modern browser) — the old ctx.filter path was
// removed along with filters_supported(). The direct path is kept as a
// fallback for DOM-less environments.
//
// UNITS INVARIANT (the iOS board bug): live canvas shadows ignore the CTM —
// shadowBlur is in backing-store px — but a baked glow canvas is an IMAGE
// and scales with the CTM like any drawImage. `effScale` is the
// caller-units -> backing-px scale of the current ctx transform (board:
// zoom * dpr/renderScale; menus: dpr/renderScale). The bake must therefore
// happen at BACKING resolution (sprite and blur multiplied by effScale) and
// be blitted back 1:1 (dest size = baked size / effScale), which reproduces
// the direct path exactly: backing blur = GLOW_SHADOW_BLUR_BASE * effScale.
// Baking at caller resolution instead double-scales the blur (once at bake
// via effScale, once at draw via the CTM) and the nearest-neighbor upscale
// turns the soft halo into square blocks — very visible on iOS where the
// board runs at zoom 2 while menus run at scale 1 (which is why level
// select always looked correct). The padding is sized in the same baked px
// as the blur (2*blur + 2) so offscreen shadow clipping — WebKit included —
// cannot cut the halo into a hard square.
//
// ROOT CAUSE of the iOS square halo (found after v40/v43 failed): WebKit
// casts the shadow of the whole source RECT when drawImage draws an atlas
// SUB-RECT with imageSmoothingEnabled=false — not a clipping or scaling
// problem. The v44 RGBA atlas re-encode alone did NOT fix it (the sub-rect
// draw remained). The fix is _glowSource below: every shadow draw uses a
// standalone extracted canvas instead of the atlas sub-rect. Debug evidence:
// debug-shadow.html (removed after use) and the v44 on-device report.
var GLOW_CACHE_MAX = 64;
var GLOW_SHADOW_COLOR = 'rgba(255, 230, 130, 1.0)';
var GLOW_SHADOW_BLUR_BASE = 7;   // px per effScale unit
var GLOW_SHADOW_BLUR_MIN = 3;
var GLOW_SHADOW_ALPHA = 1.0;

// Reference semantics for the glow: a LIVE shadow on the main ctx. Live
// shadows ignore the CTM, so shadowBlur here is already in backing px — the
// cached path in sprite_glow must reproduce exactly this blur (units
// invariant in the comment block above).
// Source autonome pour les ombres : extrait le frame de l'atlas dans un
// canvas à part (résolution native, SANS ombre), mis en cache par sprite.
// Nécessaire sur WebKit : drawImage d'un SOUS-RECT de l'atlas avec
// imageSmoothingEnabled=false caste l'ombre du rectangle entier au lieu de
// la silhouette — le halo carré iOS, qui a persisté en v44 malgré l'atlas
// RGBA car le sous-rect était le vrai déclencheur (l'encodage PNG était une
// variable confondue dans debug-shadow.html). Dessiner un canvas autonome
// COMPLET avec l'ombre caste la silhouette (variantes C/F vérifiées sur
// iPhone, y compris depuis l'ancien atlas palette+tRNS). Retourne null sans
// document : l'appelant garde alors l'ancien drawImage direct de l'atlas.
Renderer.prototype._glowSource = function(name) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return null; }
    if (typeof document === 'undefined' || !document.createElement) { return null; }
    if (!this._glowSrcCache) { this._glowSrcCache = {}; }
    var src = this._glowSrcCache[name];
    if (!src) {
        src = document.createElement('canvas');
        src.width = f.w; src.height = f.h;
        var c = src.getContext('2d');
        c.imageSmoothingEnabled = false;
        c.drawImage(this.atlas, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
        if (Object.keys(this._glowSrcCache).length >= GLOW_CACHE_MAX) { this._glowSrcCache = {}; }
        this._glowSrcCache[name] = src;
    }
    return src;
};

Renderer.prototype._sprite_glow_direct = function(name, dx, dy, dw, dh, effScale) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return; }
    var ctx = this.ctx;
    if (!ctx.drawImage || !('shadowBlur' in ctx)) { return; }
    ctx.save();
    ctx.shadowColor = GLOW_SHADOW_COLOR;
    ctx.shadowBlur = Math.max(GLOW_SHADOW_BLUR_MIN, Math.round(GLOW_SHADOW_BLUR_BASE * effScale));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.globalAlpha = GLOW_SHADOW_ALPHA;
    var src = this._glowSource(name);
    if (src) {
        ctx.drawImage(src, 0, 0, f.w, f.h,
            Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh));
    } else {
        ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h,
            Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh));
    }
    ctx.restore();
};

Renderer.prototype.sprite_glow = function(name, dx, dy, dw, dh, effScale) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return; }
    var ctx = this.ctx;
    if (!ctx.drawImage || !('shadowBlur' in ctx)) { return; }
    if (effScale === undefined) { effScale = this.zoom * (this.dpr / this.renderScale); }
    if (typeof document === 'undefined' || !document.createElement || !(effScale > 0)) {
        this._sprite_glow_direct(name, dx, dy, dw, dh, effScale);
        return;
    }
    // Read the full CTM so the blit can be snapped to the backing-pixel grid.
    // The scale-only path below ignores the CTM translation components
    // (camera, safe-area frame, world offset, shake); when any of those is
    // fractional the blit lands on a half-pixel boundary and nearest-neighbor
    // sampling blockifies the halo into a square — the iOS board and level
    // select bug. Same snap strategy as _snap_rect_to_backing (sprite()).
    var m = null;
    if (typeof ctx.getTransform === 'function') {
        try { m = ctx.getTransform(); } catch (e) { m = null; }
        if (m && (m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0))) { m = null; }
    }
    var E = m ? m.a : effScale;
    var rdw = Math.round(dw), rdh = Math.round(dh);
    if (rdw <= 0 || rdh <= 0) { return; }
    // Bake at backing resolution: the blit below lands 1:1, so the halo is
    // rasterized once at its final size — no double-scaled blur, no
    // nearest-neighbor blocks. When the CTM is known, the baked sprite size
    // matches what sprite() snaps to (round(m.a * dw)), so glow and sprite
    // stay pixel-aligned.
    var bw = m ? Math.max(1, Math.round(m.a * dw)) : Math.max(1, Math.round(rdw * E));
    var bh = m ? Math.max(1, Math.round(m.d * dh)) : Math.max(1, Math.round(rdh * E));
    var blur = Math.max(GLOW_SHADOW_BLUR_MIN, Math.round(GLOW_SHADOW_BLUR_BASE * E));
    var pad = blur * 2 + 2;
    var key = name + '|' + bw + 'x' + bh + '|' + blur + '|' + E;
    if (!this._glowCache) { this._glowCache = {}; }
    var entry = this._glowCache[key];
    if (!entry) {
        var src = this._glowSource(name);
        var cv = document.createElement('canvas');
        cv.width = bw + pad * 2;
        cv.height = bh + pad * 2;
        var c = cv.getContext('2d');
        c.imageSmoothingEnabled = false;
        c.shadowColor = GLOW_SHADOW_COLOR;
        c.shadowBlur = blur;
        c.shadowOffsetX = 0;
        c.shadowOffsetY = 0;
        c.globalAlpha = GLOW_SHADOW_ALPHA;
        if (src) {
            // Ombre castée depuis le canvas autonome complet (silhouette),
            // jamais depuis le sous-rect de l'atlas (rectangle sur WebKit).
            c.drawImage(src, 0, 0, f.w, f.h, pad, pad, bw, bh);
        } else {
            c.drawImage(this.atlas, f.x, f.y, f.w, f.h, pad, pad, bw, bh);
        }
        entry = { canvas: cv, pad: pad };
        if (Object.keys(this._glowCache).length >= GLOW_CACHE_MAX) { this._glowCache = {}; }
        this._glowCache[key] = entry;
    }
    if (m) {
        // Snap the sprite's device position to whole backing px (same target
        // sprite() hits via _snap_rect_to_backing), then place the baked
        // canvas so its inner sprite lands exactly there. Device-space dest
        // = (snapped sprite pos - pad, baked size), all integers, so the
        // blit is 1:1 regardless of fractional CTM translations.
        var sdx = Math.round(m.a * dx + m.e);
        var sdy = Math.round(m.d * dy + m.f);
        ctx.drawImage(entry.canvas,
            (sdx - entry.pad - m.e) / m.a,
            (sdy - entry.pad - m.f) / m.d,
            entry.canvas.width / m.a,
            entry.canvas.height / m.d);
    } else {
        // Fallback (no getTransform): scale-only approximation, legacy behavior.
        var bx = Math.round(dx * E) - entry.pad;
        var by = Math.round(dy * E) - entry.pad;
        ctx.drawImage(entry.canvas, bx / E, by / E,
            entry.canvas.width / E, entry.canvas.height / E);
    }
};

// Ground shadow blob: an elliptical radial gradient (dark centre fading to
// transparent). The gradient + arc + fill are baked ONCE per (rx, ry) pair
// into a cached offscreen canvas; per-call cost is a single drawImage with
// an optional globalAlpha fade. Previously every call re-created the
// gradient (createRadialGradient + 3 addColorStop) and re-rasterized the
// arc fill — pure waste since the blob only ever changes size and alpha.
// A direct gradient path is kept as a fallback for DOM-less environments.
var GROUND_SHADOW_COLOR_STOPS = [
    [0, 'rgba(25, 45, 18, 0.30)'],
    [0.6, 'rgba(25, 45, 18, 0.13)'],
    [1, 'rgba(25, 45, 18, 0)']
];

Renderer.prototype._ground_shadow_direct = function(c, cx, cy, rx, ry, alpha) {
    c.save();
    if (alpha !== undefined && alpha < 1) { c.globalAlpha *= alpha; }
    c.translate(cx, cy);
    c.scale(1, ry / rx);
    var g = c.createRadialGradient(0, 0, 1, 0, 0, rx);
    for (var i = 0; i < GROUND_SHADOW_COLOR_STOPS.length; i++) {
        g.addColorStop(GROUND_SHADOW_COLOR_STOPS[i][0], GROUND_SHADOW_COLOR_STOPS[i][1]);
    }
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, rx, 0, Math.PI * 2);
    c.fill();
    c.restore();
};

Renderer.prototype._ground_shadow_canvas = function(rx, ry) {
    var key = rx + 'x' + ry;
    if (!this._groundShadowCache) { this._groundShadowCache = {}; }
    var cv = this._groundShadowCache[key];
    if (cv) { return cv; }
    cv = document.createElement('canvas');
    cv.width = rx * 2;
    cv.height = ry * 2;
    var cc = cv.getContext('2d');
    cc.imageSmoothingEnabled = false;
    cc.translate(rx, ry);
    cc.scale(1, ry / rx);
    var g = cc.createRadialGradient(0, 0, 1, 0, 0, rx);
    for (var i = 0; i < GROUND_SHADOW_COLOR_STOPS.length; i++) {
        g.addColorStop(GROUND_SHADOW_COLOR_STOPS[i][0], GROUND_SHADOW_COLOR_STOPS[i][1]);
    }
    cc.fillStyle = g;
    cc.beginPath();
    cc.arc(0, 0, rx, 0, Math.PI * 2);
    cc.fill();
    this._groundShadowCache[key] = cv;
    return cv;
};

Renderer.prototype.ground_shadow = function(c, cx, cy, rx, ry, alpha) {
    if (rx <= 0 || ry <= 0) { return; }
    if (typeof document === 'undefined' || !document.createElement) {
        this._ground_shadow_direct(c, cx, cy, rx, ry, alpha);
        return;
    }
    var cv = this._ground_shadow_canvas(rx, ry);
    var prevAlpha = c.globalAlpha;
    if (alpha !== undefined && alpha < 1) { c.globalAlpha = prevAlpha * alpha; }
    c.drawImage(cv, Math.round(cx - rx), Math.round(cy - ry), rx * 2, ry * 2);
    c.globalAlpha = prevAlpha;
};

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
    this.acc = 0;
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

Renderer.prototype.frame = function(ts) {
    if (this.resize_pending) {
        this.resize_pending = false;
        this.resize();
    }
    if (this.lastTs < 0) { this.lastTs = ts; }
    var dt = Math.min(ts - this.lastTs, 100);
    this.lastTs = ts;
    this.elapsed += dt;
    this.update_toudou_anim(dt, this.toudou_dir_name());
    if (this.screen_name === 'intro') { this.update_intro_stroll(dt); }
    if (this.screen_name === 'game' && this.map) { this.update_butterfly(dt); }
    if (this.run && this.screen_name === 'game' && !this.simulation_paused()) {
        // no simulation under a guide or a transition overlay either (input
        // is gated there, so the run must not advance)
        var was_running = this.run.state === 'running';
        if (was_running) {
            this.acc += dt;
            var guard = 0;
            while (this.acc >= SIM_STEP_MS && this.run.state === 'running' && guard++ < 8) {
                this.acc -= SIM_STEP_MS;
                this.apply_events(step_run(this.run));
            }
        }
        if (this.run.state === 'won') {
            // the winning step's move must still play out: keep the interpolation
            // running up to t01 = 1 so Toudou LANDS on the last carrot's cell
            // (draw clamps t01 at 1, so he then holds there). On the transition
            // frame dt was ALREADY added above — adding it again would start the
            // winning glide one frame early (double-counted dt)
            if (!was_running) { this.acc = Math.min(this.acc + dt, SIM_STEP_MS); }
        } else if (this.run.state !== 'running') {
            this.acc = 0;
        }
    } else {
        this.acc = 0;
    }
    this.check_toudou_landing();
    this.update_camera(dt);
    this.draw(dt);
    this.update_fx_anims(dt);
};

// Full-screen title: the meadow scene covers the whole viewport edge to edge
// (backlog) — no black letterbox, no border box. The cover transform comes
// from compute_intro_transform (ange-gardien-render-toudou.js); the visible
// world x-range feeds the stroll clamp in update_intro_stroll so Toudou never
// walks off the visible meadow on cropped (portrait) viewports.
Renderer.prototype.draw_intro_screen = function(ctx, dt) {
    var baseScale = this.dpr / this.renderScale;
    var W = this.viewW, H = this.viewH;

    ctx.save();
    if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }

    var t = this.compute_intro_transform();
    this.introVisX0 = -t.offsetX / t.scale;
    this.introVisX1 = (W - t.offsetX) / t.scale;

    if (ctx.translate) { ctx.translate(t.offsetX, t.offsetY); }
    if (ctx.scale) { ctx.scale(t.scale, t.scale); }

    if (this.bg && ctx.drawImage) { ctx.drawImage(this.bg, 0, 0); }

    // Sun + drifting clouds, shared with the menu screens (draw_sky) so the
    // title clouds move exactly like the level select instead of freezing.
    this.draw_sky(ctx);

    this.draw_intro_toudou(ctx);

    ctx.restore();
};

// Draw the animated water glints, batched by brightness level. The naive
// loop set ctx.fillStyle once per glint (~110 state changes/frame); here we
// compute every glint's level in one pass, then draw level by level so
// fillStyle is set at most 4 times (levels 1-4; level 0 is hidden). Draw
// order within a level is irrelevant: glints are 1px rows at distinct y and
// never overlap. The per-level Int8Array is reused across frames.
Renderer.prototype.draw_water_glints = function(ctx) {
    var glints = this.waterGlints;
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
            wgx = Math.max(-wg.x, Math.min(RENDER_W - wg.x - wg.len, wgx));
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
Renderer.prototype.draw_sky = function(ctx) {
    var sunName = anim_frame('ambient_sun', null, this.elapsed, this.reduced) || 'sun';
    var sf = this.frames && this.frames[sunName];
    var sw = sf ? sf.w : 16;
    this.sprite(sunName, RENDER_W - 8 - sw, Math.max(2, SKY_H - 6 - sw), sw, sw);
    var t = this.reduced ? 0 : this.elapsed;
    for (var i = 0; i < this.clouds.length; i++) {
        var cl = this.clouds[i];
        var cx = ((cl.x + cl.speed * t / 1000) % (RENDER_W + 80)) - 40;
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
    if (this.zoom !== 1 && ctx.scale) { ctx.scale(this.zoom, this.zoom); }
    if ((this.camera.x !== 0 || this.camera.y !== 0) && ctx.translate) {
        ctx.translate(-Math.round(this.camera.x), -Math.round(this.camera.y));
    }
    if (this.shakeT > 0) {
        this.shakeT -= dt;
        var m = this.shakeMag * (this.shakeT > 0 ? 1 : 0);
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * m), Math.round((Math.random() - 0.5) * 2 * m));
    }
    if (this.bg) { ctx.drawImage(this.bg, 0, 0); }
    this.draw_water_glints(ctx);
    // Sky only on map-less backdrops: island maps bake no clouds, so guarding
    // the whole helper loses nothing (it draws sun + clouds together).
    if (this.menu_bg || !this.map) { this.draw_sky(ctx); }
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
            this.sprite_glow(vname, vx0, vy0, vw, vh);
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
    for (i = 0; i < this.texts.length; i++) {
        t = this.texts[i];
        var ta = 1 - t.life / t.max;
        var ty = Math.round(t.y - Math.floor(t.life / 60) * 2);
        var ts = t.scale || 1;
        var off = Math.max(1, ts - 1);
        ctx.globalAlpha = ta;
        this.draw_text(t.x + off, ty + off, t.text, '#5b4636', ts);
        this.draw_text(t.x, ty, t.text, t.color, ts);
    }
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
    if (this.ui_draw) {
        ctx.save();
        if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
        this.draw_ui_framed(dt);
        ctx.restore();
    }
};
