/* ange-gardien-render.js — canvas renderer for Ange gardien, CORE module:
   framebuffer constants, easings, the sprite atlas, the Renderer constructor,
   sprite primitives (sprite / tinted_frame / sprite_flat / sprite_glow), the
   map/pick plumbing, and the main loop (frame + draw).
   Loaded after sprites-pixel-data.js, ange-gardien-anims.js (M11: ANIMS data +
   timing helpers) and ange-gardien-engine.js, in one shared global scope, together with its sibling modules (this file first, then any
   order):
   - ange-gardien-render-text.js  (pixel font + text drawing + sprite_rot)
   - ange-gardien-render-ui.js    (in-canvas UI kit: buttons / panels / checkbox)
   - ange-gardien-render-bg.js    (static backgrounds: menu water+sky, island)
   - ange-gardien-render-board.js (redraw_board: the baked board layer)
   - ange-gardien-render-particles.js (the particle system: constructors +
     per-shape update/draw lifecycles — thermos review 2026-12-21)
   - ange-gardien-render-fx.js    (juice + engine events -> animation)
   Owns the <canvas>: layered drawing (background / board / dynamic), the
   rAF-driven fixed-timestep loop (the engine steps at SIM_STEP_MS per cell;
   rendering interpolates between cells for fluid motion), particles, floating
   texts, and Toudou's animator.
   Pure presentation: all game state lives in the engine's run object; these
   files only read it and call step_run(). Not loaded by the gjs tests. */

var RENDER_W = 544;      // M7 (SPEC §9.1): low-def pixel framebuffer, island layout
var RENDER_H = 384;       // 12 tiles tall (review 2026-12-21: reduced by one tile —
                         // was 416). Top water margin (menus: sky-horizon strip),
                         // board 15x10 at (32,32), bottom tile = HUD row (rows
                         // 352-383): UI elements one tile up, deck band on the
                         // lower half only, south reef showing behind the upper half
var SIM_STEP_MS = 220;   // one grid cell per simulation step
var CELL = 32;           // fixed tile size in framebuffer pixels
var SKY_H = 32;          // sky-horizon strip height
var BOARD_OX = 32;
var BOARD_OY = 32;
var DECK_TOP_Y = RENDER_H - 16; // top of the HUD deck band (render-bg.js bakes the
                                 // deck on the lower half of the bottom row) — the
                                 // south jump is clipped here (M12 slice 4)
// M12 slice 2: calm pond water palette (owner request 2026-12-21 — dense small
// wavelets reflecting the sun; technique references recorded in SPEC §9.3).
// Close tones for the baked wavelets (calm), near-white reserved for the
// animated sun glints so they pop against the water.
var W_BASE = '#3f8fd2', W_DEEP = '#3584c8', W_CREST = '#4f9cda', W_CREST_HI = '#5aa8e0';
// Sun-glint fade steps, index 0 = hidden (never drawn). Revision 2026-12-21
// (owner: « the animation is too sudden »): each glint brightens and dims on
// its OWN clock, one on-palette step at a time — the fade never leaves the
// palette and no two glints jump in lockstep.
var W_GLINT_STEPS = [null, '#6cbce8', '#a5d8f2', '#d8f0ff', '#ffffff'];

// M12 slice 2 (revision 2026-12-21): smooth per-glint shimmer level.
// s = sin(t/500 + ph) — a ~3.1 s brighten/dim cycle per glint, desynchronized
// by the per-glint phase ph — quantized to the 5 palette steps above.
// Pure (unit-tested in ange-gardien.test-render.js).
function water_glint_level(tMs, ph) {
    var s = Math.sin(tMs / 500 + ph);
    if (s < -0.55) { return 0; }
    if (s < -0.05) { return 1; }
    if (s < 0.45) { return 2; }
    if (s < 0.85) { return 3; }
    return 4;
}
// M7+: SPRITES (from sprites-pixel-data.js) is pure pixel art — every sprite
// is drawn at native size; the old SVG placeholder pack is gone and there is
// no fallback path. M10: SPRITES is the frames table into the ONE pack-time
// atlas (SPRITES_ATLAS), decoded once at boot (see load_sprites below).

/* ---------- easings ---------- */

function ease_in_out(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

// hover lift for a per-frame entity (arrows, katanas, vegetables): base + bob,
// but REFLECTED at the board's top edge (maxLift) instead of clamped flat — a
// top-row item keeps its full bob instead of freezing against the clamp
// (owner report: top-tile items looked fixed). Never pokes above the board,
// never negative.
function hover_lift(base, bob, maxLift) {
    if (maxLift <= 0) { return 0; }
    var v = base + bob;
    if (v > maxLift) { v = 2 * maxLift - v; } // bounce off the ceiling
    return v < 0 ? 0 : v;
}

// coins sit COIN_LIFT px above the tile center (owner 2026-12-21: the coin
// body was centered but its baked ground shadow hugged its bottom edge, so
// the coin+shadow pair read as sitting LOW in the tile — lifting both by the
// same amount re-centers the pair). Static positioning, not motion: applies
// under reduced motion too (only the bob is skipped there). Shared with
// redraw_board (render-board.js) which bakes the shadow at the same lift.
var COIN_LIFT = 3;

function angle_for_dir(dir) { return dir * 90 - 90; } // 0 up, 1 right, 2 down, 3 left (Toudou sprite faces right)
function arrow_angle_for(dir) { return dir * 90; }      // arrow.px (24x24) points up: 0 up, 1 right, ...

function shortest_angle_delta(from, to) {
    var d = (to - from) % 360;
    if (d > 180) { d -= 360; }
    if (d < -180) { d += 360; }
    return d;
}

/* ---------- sprite atlas ----------
   M10 (SPEC §8.2): the pack (tools/px_pack.js) shelf-packs every sprite into
   ONE atlas PNG at pack time. SPRITES_ATLAS is its data-URI, SPRITES the
   frames table name -> {x, y, w, h} in the atlas. Boot decodes ONE image
   (instead of one per sprite) and draws straight from it — no atlas canvas
   rebuild. The data-URI keeps the canvas untainted under file:// (§12
   pixel readback smokes). Decode failure -> no atlas -> magenta
   placeholders (never a crash). */

function load_sprites(on_done) {
    var frames = {};
    var names = Object.keys(SPRITES);
    for (var i = 0; i < names.length; i++) { frames[names[i]] = SPRITES[names[i]]; }
    // Consistent failure shape: NO atlas -> NO frames ({} + null), so every
    // call site takes its missing-sprite path (magenta placeholder / skip)
    // instead of drawing from a null atlas (thermos review).
    if (names.length === 0 || typeof SPRITES_ATLAS === 'undefined') { on_done({}, null); return; }
    var img = new Image();
    img.onload = function() { on_done(frames, img); };
    img.onerror = function() { on_done({}, null); };
    img.src = SPRITES_ATLAS;
}

/* ---------- renderer ---------- */

function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false; // M7: sharp pixels, always
    this.frames = null;
    this.atlas = null;
    this.map = null;
    this.run = null;
    this.cell = CELL;
    this.ox = BOARD_OX;
    this.oy = BOARD_OY;
    this.bg = null;      // offscreen: sky, sun, hills, grass (static per map)
    this.board = null;   // offscreen: tiles + walls/bushes/carrots/arrows/start
    this.boardDirty = false; // set by mark_board_dirty; flushed once per frame in draw
    this.clouds = [];
    this.coins = [];     // [{x, y, tier, phase}] still on the board
    this.overflowTops = []; // top overflow strips of tall sprites (re-blit in draw)
    this.carrots = {};   // "x,y" -> true for carrots not yet collected
    this.vegetables = {}; // "x,y" -> true for the Jackpotager vegetable not yet collected (A18)
    this.armedMines = {}; // "x,y" -> true for mines armed during the run
    this.toggleFlipped = false; // A17: toggle switch thrown — sprite mirrored (raised end swaps side)
    this.particles = [];
    this.texts = [];
    this.fxAnims = [];   // M11b: world FX one-shots (play_fx, render-fx.js)
    this.arrowFx = [];   // M11b: entity-clocked arrow one-shots (arrow_fx, render-fx.js)
    this.bushFx = [];    // M12 slice 3: entity-clocked bush shakes (bush_fx, render-fx.js)
    this.plunge = null;   // M12 slice 4: plunge into the water (start_plunge, render-fx.js)
    this.pendingPoof = false; // M12 slice 4: poof reappear deferred until the plunge ends
    this.toudouHidden = false; // M12 slice 4 (thermos review): sunk after a final plunge — draw() skips Toudou
    this.acc = 0;
    this.lastTs = -1;
    this.elapsed = 0;
    this.toudou = { fx: 0, fy: 0, tx: 0, ty: 0, angle: 0, targetAngle: 0,
        anim: 'toudou_idle', animT: 0, animThen: null, blinkAt: 2000, landed: false, poof: null,
        lastX: null, lastY: null };
    this.cursor = null;  // {x, y} keyboard grid cursor, drawn while placing
    this.hover_cell = null; // {x, y} mouse-hovered cell where the selected object can be placed/removed
    this.shakeT = 0;
    this.shakeMag = 0;
    this.on_event = null; // ui hook for audio: fn(kind, ev)
    // M9: in-canvas screen state — the UI layer sets screen_name + ui_draw; the
    // renderer then draws only the board scene on 'game' and delegates the rest
    // (screens, HUD deck, modals, focus ring) to ui_draw.
    this.screen_name = 'game';
    this.menu_bg = false;   // true -> water+sky only (no island shore / HUD deck band)
    this.ui_draw = null;     // fn(renderer, dt) set by ange-gardien-ui.js
    this.deck_flash = 0;    // elapsed timestamp until which the timer bar flashes (A15 auto-launch)
    this.waterGlints = [];  // M12 slice 2: animated pond sun glints (generated in render-bg.js)
    this.decor = [];        // M12: ambient grass-cell decorations (build_decor)
    this.reduced = (typeof matchMedia === 'function') &&
        matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resize();
}

Renderer.prototype.resize = function() {
    // M7: the canvas attributes ARE the low-def framebuffer; CSS (image-rendering:
    // pixelated) upscales sharply, incl. on hidpi. No dpr backing store anymore.
    this.canvas.width = RENDER_W;
    this.canvas.height = RENDER_H;
    this.ctx.imageSmoothingEnabled = false;
};

Renderer.prototype.load = function(on_done) {
    var self = this;
    load_sprites(function(frames, atlas) {
        self.frames = frames;
        self.atlas = atlas;
        on_done(frames);
    });
};

// sprite draw helper; missing sprite -> magenta placeholder (never a crash).
// M7: all destination rects are rounded to integer pixels (sharp, no smoothing).
Renderer.prototype.sprite = function(name, dx, dy, dw, dh) {
    var f = this.frames && this.frames[name];
    dx = Math.round(dx); dy = Math.round(dy); dw = Math.round(dw); dh = Math.round(dh);
    if (f && this.atlas) {
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
    } else {
        this.ctx.fillStyle = '#c0c';
        this.ctx.fillRect(dx, dy, dw, dh);
    }
};

// tinted copy of an atlas frame: the frame's alpha shape filled with `color`
// (source-in composite), cached per frame+color in `cache` (cleared when it
// grows past 32 entries) — shared by font_tint (the white font sheet re-tinted
// per text color, ange-gardien-render-text.js) and sprite_tint (flat
// silhouettes). Returns null when the frame is missing/undecoded.
Renderer.prototype.tinted_frame = function(name, color, cache) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return null; }
    var key = name + '|' + color;
    if (cache[key]) { return cache[key]; }
    if (Object.keys(cache).length > 32) {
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

// flat single-color silhouette of a sprite (its alpha shape filled with
// `color`), cached per sprite+color like font_tint — used for the pending
// Jackpotager vegetables on the level-select screen (owner request)
Renderer.prototype.sprite_tint = function(name, color) {
    if (!this._tintCache) { this._tintCache = {}; }
    return this.tinted_frame(name, color, this._tintCache);
};

// draw a sprite as a flat silhouette in `color` (falls back to the normal
// sprite when the frame is missing)
Renderer.prototype.sprite_flat = function(name, color, dx, dy, dw, dh) {
    var cv = this.sprite_tint(name, color);
    if (cv) {
        this.ctx.drawImage(cv, 0, 0, cv.width, cv.height,
            Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh));
    } else {
        this.sprite(name, dx, dy, dw, dh);
    }
};

// canvas filter support, detected once per renderer: browsers without support
// silently ignore the ctx.filter assignment, and drawing the glow anyway would
// leave an enlarged translucent duplicate behind the sprite (ghosting on the
// pixel art) instead of no glow at all
Renderer.prototype.filters_supported = function() {
    if (this._filtersOk === undefined) {
        var ctx = this.ctx;
        var ok = ('filter' in ctx);
        if (ok) {
            var prev = ctx.filter;
            ctx.filter = 'blur(1px)';
            ok = ctx.filter === 'blur(1px)';
            ctx.filter = prev;
        }
        this._filtersOk = ok;
    }
    return this._filtersOk;
};

// luminous glow BEHIND a sprite that fits its shape: the sprite silhouette
// itself, blurred + brightened via ctx.filter and drawn slightly larger — the
// same halo the in-level Jackpotager vegetable gets (owner request). Call
// before drawing the sprite itself. Skipped entirely on browsers without
// canvas filter support (filters_supported).
Renderer.prototype.sprite_glow = function(name, dx, dy, dw, dh) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas || !this.filters_supported()) { return; }
    var ctx = this.ctx;
    ctx.save();
    ctx.filter = 'blur(2px) brightness(1.8) saturate(1.3)';
    ctx.globalAlpha = 0.85;
    ctx.imageSmoothingEnabled = true; // soft glow, not chunky pixels
    ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h,
        Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh));
    ctx.restore();
};

Renderer.prototype.set_map = function(map, run) {
    this.map = map;
    this.run = run;
    this.layout();
    this.build_bg();
    this.resync_pickups();
    this.build_decor();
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
    this.shakeT = 0;
    this.armedMines = {};
    this.toggleFlipped = false;
    this.cursor = null; // keyboard cursor resets on a new map
    this.hover_cell = null; // mouse hover resets too
    this.redraw_board();
    this.boardDirty = false;
};

Renderer.prototype.layout = function() {
    // M7: fixed pixel layout — all maps are 15x10 (A11), tile = 32 px, board at (32,32)
    // inside the 544x384 framebuffer (water margin around, HUD row at the bottom).
    this.cell = CELL;
    this.ox = BOARD_OX;
    this.oy = BOARD_OY;
};

Renderer.prototype.cell_px = function(x, y) {
    return { x: this.ox + (x + 0.5) * this.cell, y: this.oy + (y + 0.5) * this.cell };
};
// client (mouse/touch) coordinates -> grid cell or null
Renderer.prototype.pick = function(clientX, clientY) {
    var r = this.canvas.getBoundingClientRect();
    var px = (clientX - r.left) * RENDER_W / r.width;
    var py = (clientY - r.top) * RENDER_H / r.height;
    var x = Math.floor((px - this.ox) / this.cell);
    var y = Math.floor((py - this.oy) / this.cell);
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
            if (map.cells[y][x] === CELL_VEGETABLE) { this.vegetables[x + ',' + y] = true; } // A18
            if (map.coins[y][x] > 0) {
                this.coins.push({ x: x, y: y, tier: map.coins[y][x], phase: (x * 7 + y * 13) % 6,
                    spinOff: ((x * 7 + y * 13) % 6) * 90 }); // M11b: per-coin spin clock offset (ms)
            }
        }
    }
};

// M12: ambient grass-cell decorations (owner decision 2026-12-21, revised
// same day: tufts and flowers on the plain grass cells ONLY — no island-fringe
// placement; tuft density doubled on owner request). Deterministic per map
// seed, on EMPTY cells without a coin
// (carrots/walls/bushes/... are non-EMPTY and excluded by the cell check; coin
// cells are excluded here so a collected coin never makes a decoration pop
// into existence). Drawn per-frame in draw() with the ANIMS ambient_* sway,
// over the baked board and under every per-frame entity. Thermos review
// 2026-12-21: the old per-frame cell re-check was DEAD logic — no mid-run
// mutation (wall toggles exchange wall types, katana cuts turn bushes into
// EMPTY cells where no decoration was ever generated) can make a decorated
// cell non-EMPTY, so it never skipped anything; removed.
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
            if (r < 0.20) { anim = 'ambient_tuft'; }  // owner request 2026-12-21: more tufts
            else if (r < 0.23) { anim = rng() < 0.5 ? 'ambient_flower_1' : 'ambient_flower_2'; }
            if (!anim) { continue; }
            this.decor.push({
                x: x, y: y, anim: anim,
                ox: ((rng() * 13) | 0) - 6,  // integer offset within the cell
                oy: ((rng() * 13) | 0) - 6,  // (16px sprite inside a 32px cell)
                ph: (rng() * 2600) | 0       // per-decoration sway clock offset (ms)
            });
        }
    }
};

// UI entry point after any placement change: resync the board layer now
// (a single rebuild, not a batch — see mark_board_dirty for the coalesced path)
Renderer.prototype.sync = function() {
    this.redraw_board();
    this.boardDirty = false;
};

// batch path: engine events mark the board dirty instead of rebuilding it per
// event — draw() flushes at most ONE redraw_board per frame, so a multi-event
// step (carrot + coin + aimant + mines + toggle...) costs a single rebuild
Renderer.prototype.mark_board_dirty = function() { this.boardDirty = true; };

// flush a pending dirty mark: at most ONE redraw_board per call. draw() calls
// this once per frame; exposed separately so the coalescing is testable
Renderer.prototype.flush_board = function() {
    if (this.boardDirty) { this.redraw_board(); this.boardDirty = false; }
};

/* ---------- M11 Toudou animator (ANIMS-driven, SPEC §9.3) ----------
   ange-gardien-anims.js holds the frame data AND the timing (anim_duration =
   frames / fps); this is the state machine. td.anim = the current state as a
   FULL ANIMS key ('toudou_idle' neutral, 'toudou_blink'/'toudou_anticipate'/
   'toudou_turn'/'toudou_eat'/'toudou_land' timed one-shots, 'toudou_dizzy'/
   'toudou_win' looping until an event resets them) — ONE namespace, no
   prefix reconstruction at the call sites (thermos review 2026-12-21). One-
   shot expiry is DERIVED from the ANIMS loop flag: no second registry to
   drift out of sync with the data. The running hop cycle is DERIVED in draw
   (quarters of the arc via anim_frame_phase), not a stored state. td.poof =
   the poof cloud visual where Toudou was last drawn. td.lastX/lastY = the
   last actually-drawn center (poof position on a mid-glide STOP). */

// Enter a Toudou anim state (a full ANIMS key), resetting its clock. `then` =
// the state to fall back to when a one-shot expires (default: 'toudou_idle').
Renderer.prototype.toudou_anim = function(name, then) {
    this.toudou.anim = name;
    this.toudou.animT = 0;
    this.toudou.animThen = then || null;
};

// Toudou's current facing as a DIR_NAMES entry — shared by draw (frame list
// choice) and frame (the dir list a directional one-shot expires on).
Renderer.prototype.toudou_dir_name = function() {
    var dir = ((Math.round(this.toudou.angle / 90) + 1) % 4 + 4) % 4; // 0 up, 1 right, 2 down, 3 left
    return DIR_NAMES[dir];
};

// Where Toudou was last DRAWN — on a mid-glide STOP the engine's event cell
// is the interpolation TARGET, not his visual position (thermos review
// 2026-12-21). Falls back to the given cell position when nothing was drawn.
Renderer.prototype.last_drawn_px = function(fallback) {
    var x = this.toudou.lastX, y = this.toudou.lastY;
    if (x === null || x === undefined) { return fallback; }
    return { x: x, y: y };
};

// Advance the animator clocks (once per frame, BEFORE engine events so a
// one-shot started by this frame's events is drawn at t=0, not pre-aged by a
// full dt — thermos review 2026-12-20): one-shots (ANIMS loop === false)
// expire back to animThen/'toudou_idle' after their ANIMS-derived duration
// (dirName = the facing whose frame list is playing, so a directional
// one-shot expires on ITS list's length), the poof visual clears after the
// poof anim's duration, and the blink timer only runs in the neutral idle
// state (M7 behavior, unchanged).
Renderer.prototype.update_toudou_anim = function(dt, dirName) {
    var td = this.toudou;
    td.animT += dt;
    if (td.poof) {
        td.poof.t += dt;
        if (td.poof.t >= anim_duration('toudou_poof')) { td.poof = null; }
    }
    var def = ANIMS[td.anim];
    if (def && !def.loop) {
        var dur = anim_duration(td.anim, dirName);
        if (dur > 0 && td.animT >= dur) {
            td.anim = td.animThen || 'toudou_idle';
            td.animThen = null;
            td.animT = 0;
        }
    }
    if (td.anim === 'toudou_idle') {
        td.blinkAt -= dt;
        if (td.blinkAt <= 0) {
            this.toudou_anim('toudou_blink');
            td.blinkAt = 2200 + Math.random() * 2200;
        }
    }
};

// M11: the winning glide has landed — one squash frame + a dust puff before
// the win celebration loop resumes (skipped under reduced motion). Called
// from frame() AFTER stepping: at t01 >= 1 Toudou rests on his target cell
// (td.tx/ty are already screen coords), so the burst needs no draw-time math.
Renderer.prototype.check_toudou_landing = function() {
    var td = this.toudou;
    if (!this.run || this.run.state !== 'won' || this.reduced ||
        this.screen_name !== 'game') { return; }
    var t01 = Math.max(0, Math.min(1, this.acc / SIM_STEP_MS));
    if (t01 >= 1 && !td.landed && td.anim === 'toudou_win') {
        td.landed = true;
        this.toudou_anim('toudou_land', 'toudou_win');
        this.burst(td.tx, td.ty + this.cell * 0.4, ['#e8e0c8', '#d9dfe8', '#ffffff'], 5, 0.1);
    }
};

/* ---------- main loop ---------- */

Renderer.prototype.frame = function(ts) {
    if (this.lastTs < 0) { this.lastTs = ts; }
    var dt = Math.min(ts - this.lastTs, 100);
    this.lastTs = ts;
    this.elapsed += dt;
    // M11: animator clocks advance BEFORE engine events, so a one-shot started
    // by this frame's events is drawn at t=0, not pre-aged by a full dt.
    // The world FX clock advances AFTER draw instead (thermos review
    // 2026-12-21): FX created by the UI between frames (arrow pop on a
    // placement click) must get their first draw at t=0 too — aging before
    // draw pre-aged them by a full dt.
    this.update_toudou_anim(dt, this.toudou_dir_name());
    // the run only advances on the game screen — leaving a level mid-run freezes
    // the simulation (the UI's timer tick is guarded the same way); coming back
    // always goes through start_level -> new_attempt, so a frozen run is discarded
    if (this.run && this.screen_name === 'game') {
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
    // M11: win-glide landing check (needs the post-step acc), then draw
    this.check_toudou_landing();
    this.draw(dt);
    // M11b: world FX one-shots age AFTER the draw (see the comment at the
    // top of frame()) — everything created since the previous draw gets one
    // t=0 rendering first
    this.update_fx_anims(dt);
};

Renderer.prototype.draw = function(dt) {
    var ctx = this.ctx;
    // particles age here (BEFORE the drawing passes) — the per-shape
    // lifecycles live in ange-gardien-render-particles.js (thermos review
    // 2026-12-21: extracted from this core file)
    this.update_particles(dt);
    var i;
    // texts
    for (i = this.texts.length - 1; i >= 0; i--) {
        var t = this.texts[i];
        t.life += dt;
        if (t.life >= t.max) { this.texts.splice(i, 1); }
    }
    // toudou facing easing
    var td = this.toudou;
    var da = shortest_angle_delta(td.angle, td.targetAngle);
    td.angle += da * Math.min(1, dt / 90);

    ctx.clearRect(0, 0, RENDER_W, RENDER_H);
    ctx.save();
    if (this.shakeT > 0) {
        this.shakeT -= dt;
        var m = this.shakeMag * (this.shakeT > 0 ? 1 : 0);
        // M7: shake in whole framebuffer pixels
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * m), Math.round((Math.random() - 0.5) * 2 * m));
    }
    // background
    if (this.bg) { ctx.drawImage(this.bg, 0, 0); }
    // M12 slice 2: calm pond sun glints (waterGlints, generated in render-bg.js;
    // the static wavelet texture is baked in the bg). Revision 2026-12-21
    // (owner: « too sudden »): SMOOTH shimmer — each glint runs its own
    // brighten/dim cycle (water_glint_level, ~3.1 s, per-glint phase) and
    // steps through the on-palette fade W_GLINT_STEPS one level at a time,
    // plus a gentle ±1 px horizontal drift. Reduced motion: the t=0 frame is
    // held, no drift (standing invariant: reduced collapses to the first
    // frame). Perf (measured 2026-12-21, headless software canvas): the whole
    // glint loop costs ~0.14 ms/frame on the menu (499 glints) — ~1 % of the
    // 16.7 ms budget; a level-bucketed variant (one fillStyle per level)
    // measured only ~15 % better on the menu and slightly WORSE in-level
    // (extra pass overhead), so the simple single pass was kept.
    if (this.waterGlints.length) {
        var wt = this.reduced ? 0 : this.elapsed;
        for (i = 0; i < this.waterGlints.length; i++) {
            var wg = this.waterGlints[i];
            var wlvl = water_glint_level(wt, wg.ph);
            if (wlvl === 0) { continue; }
            var wgx = this.reduced ? 0 : Math.round(Math.sin(this.elapsed / 900 + wg.ph));
            // thermos review 2026-12-21: keep the drifted dash inside the
            // framebuffer (the ±1 px drift could push an edge glint out)
            wgx = Math.max(-wg.x, Math.min(RENDER_W - wg.x - wg.len, wgx));
            ctx.fillStyle = W_GLINT_STEPS[wlvl];
            ctx.fillRect(wg.x + wgx, wg.y, wg.len, 1);
        }
    }
    // sun in the sky strip (menu screens only — in-level is all water)
    if (this.menu_bg || !this.map) {
        // M12: 2-frame ray shimmer (ANIMS ambient_sun; reduced motion holds
        // the first frame — the standing invariant for every anim)
        var sunName = anim_frame('ambient_sun', null, this.elapsed, this.reduced) || 'sun';
        var sf = this.frames && this.frames[sunName];
        var sw = sf ? sf.w : 16;
        this.sprite(sunName, RENDER_W - 8 - sw, Math.max(2, SKY_H - 6 - sw), sw, sw);
    }
    // clouds in the sky strip (native size) — M12 (owner decision 2026-12-21,
    // clarified same day): each cloud KEEPS its sprite (no frame anim) but
    // DRIFTS as before; one cloud per sprite (CLOUD_SPRITES in render-bg.js)
    for (i = 0; i < this.clouds.length; i++) {
        var cl = this.clouds[i];
        var cx = ((cl.x + cl.speed * this.elapsed / 1000) % (RENDER_W + 80)) - 40;
        var cf = this.frames && this.frames[cl.sprite];
        this.sprite(cl.sprite, cx, cl.y, cf ? cf.w : 44, cf ? cf.h : 18);
    }
    // board + entities only on the game screen (M9: menu screens draw water/sky only)
    var in_game = this.screen_name === 'game';
    // board — flush a pending dirty mark first (flush_board): apply_events
    // coalesces its rebuilds into this single redraw per frame
    if (in_game) { this.flush_board(); }
    if (in_game && this.board) { ctx.drawImage(this.board, 0, 0); }
    // M12: ambient grass-cell decorations — entity-clocked 2-frame sway
    // (ANIMS ambient_*), drawn over the baked board and UNDER every per-frame
    // entity (coins, arrows, Toudou) and under the overflow-strip re-blit
    // below, so tall sprites one row below occlude them pixel-precisely.
    // (thermos review 2026-12-21: no per-frame cell re-check — decorations
    // only ever sit on cells that stay plain grass for the whole attempt)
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
    // mouse hover on a cell where the selected object can be placed (or an
    // existing one removed) — soft cream wash + two-tone frame, same visual
    // language as the keyboard cursor ring but steady (no pulse), lighter and
    // partly transparent so it stays a hint, not a spotlight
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
    // armed mines (M11b): the indicator blink anim (mine-armed <-> mine light
    // phases) drawn as an overlay on the baked mine — identical geometry, so
    // it covers seamlessly. Replaces the procedural red pulse halo. Reduced
    // motion collapses to the steady bright frame.
    for (var mk in (in_game ? this.armedMines : {})) {
        var parts = mk.split(',');
        var mpx = this.cell_px(+parts[0], +parts[1]);
        var mframe = anim_frame('mine_blink', null, this.elapsed, this.reduced) || 'mine-armed';
        var mf = this.frames && this.frames[mframe];
        var mw = mf ? mf.w : 24, mh = mf ? mf.h : 24;
        this.sprite(mframe, mpx.x - mw / 2, mpx.y - mh / 2, mw, mh);
    }
    // coins above the board, native size, gentle integer bob + the M11b
    // 4-frame spin cycle (ANIMS coin_spin_*), lifted COIN_LIFT px above the
    // tile center (owner 2026-12-21 — see the constant). Ground shadow is
    // baked in redraw_board at the same lift; occlusion by tall sprites one
    // row below comes from the overflow-strip re-blit below (no rectangular
    // clip).
    for (i = 0; in_game && i < this.coins.length; i++) {
        var cn = this.coins[i];
        cn.phase += dt * 0.004;
        var pp2 = this.cell_px(cn.x, cn.y);
        // spin frame from ANIMS with a per-coin clock offset (no lockstep);
        // reduced motion collapses to the static first frame
        var cname = anim_frame('coin_spin_' + cn.tier, null, this.elapsed + cn.spinOff, this.reduced)
            || ('coin-' + cn.tier);
        var cf2 = this.frames && this.frames[cname];
        var cw = cf2 ? cf2.w : this.cell * 0.62;
        var chh = cf2 ? cf2.h : this.cell * 0.62;
        var bob = this.reduced ? 0 : Math.round(Math.sin(cn.phase * 0.7) * 2);
        this.sprite(cname, pp2.x - cw / 2, pp2.y - chh / 2 + bob - COIN_LIFT, cw, chh);
    }
    // placed arrows hover above the ground (review 2026-12-20): raised a few px
    // with a gentle whole-pixel bob (skipped under reduced motion). Drawn AFTER
    // the coins so an arrow on a coin cell stays in front (owner decision). The
    // ground shadow is baked into the board layer (redraw_board, row-major) so
    // sprites one row below stay in front of it; the arrow itself is occluded by
    // the overflow-strip re-blit below (pixel-precise, no rectangular clip).
    // M11b (thermos review 2026-12-21): an active pop FX REPLACES the base
    // arrow draw (arrow_sprite_at) at the SAME lift/bob/rotation — the pop
    // grows in place instead of double-drawing a second sprite at the cell
    // center. Shrink FX (the arrow is already off run.arrows) draw their
    // frames where the arrow hovered, same lift formula, so the arrow shrinks
    // out in place instead of jumping down to the cell center.
    if (in_game && this.run) {
        for (var ay = 0; ay < this.run.arrows.length; ay++) {
            for (var ax = 0; ax < this.run.arrows[ay].length; ax++) {
                var adir = this.run.arrows[ay][ax];
                if (adir < 0) { continue; }
                var ap = this.cell_px(ax, ay);
                var abob = this.reduced ? 0
                    : Math.round(Math.sin(this.elapsed / 300 + ax * 3 + ay * 5) * 1.5);
                // reflect the lift at the board's top edge (hover_lift) so a
                // top-row arrow keeps its full bob without poking into the
                // water margin
                var lift = hover_lift(5, abob, ap.y - 12 - this.oy);
                // the arrow itself (or its pop anim frame), raised + bobbing
                // (sprite_rot rounds to whole pixels and rotates pixel-exact)
                this.sprite_rot(this.arrow_sprite_at(ax, ay), ap.x, ap.y - lift, arrow_angle_for(adir));
            }
        }
        // shrink FX: entity-clocked (arrowFx), drawn where the arrow hovered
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
    // placed katanas hover like the arrows (owner decision): same baked ground
    // shadow (redraw_board) and gentle whole-pixel bob (skipped under reduced
    // motion), drawn after the arrows — an arrow and a katana never share a
    // cell — and before the overflow-strip re-blit below, which occludes them
    // pixel-precisely. The lift limit derives from the sprite height and is
    // reflected (hover_lift) so a top-row katana keeps its bob without poking
    // above the board's top edge.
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
    // A18: the Jackpotager vegetable floats above its cell: gentle whole-pixel
    // bob (skipped under reduced motion), ground shadow baked in redraw_board,
    // and a luminous glow BEHIND it that fits the sprite's shape — the sprite
    // silhouette itself, blurred + brightened, not a blurred circle. Drawn with
    // the other hovering entities, before the overflow-strip re-blit below so
    // tall sprites one row below occlude it pixel-precisely.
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
            // reflect the lift at the board's top edge (hover_lift) so a
            // top-row vegetable keeps its full bob
            var vlift = hover_lift(6, vbob, vp.y - vh / 2 - this.oy);
            var vx0 = Math.round(vp.x - vw / 2), vy0 = Math.round(vp.y - vh / 2 - vlift);
            // shape-fitting glow behind the vegetable (sprite_glow — the same
            // halo as the earned icons on the level-select screen), then the
            // vegetable itself
            this.sprite_glow(vname, vx0 - 2, vy0 - 2, vw + 4, vh + 4);
            this.sprite(vname, vx0, vy0, vw, vh);
        }
    }
    // M11b: ground-plane FX (carrot pop, toggle throw — layer 'under' in
    // ANIMS) draw UNDER Toudou — they live on the ground like the
    // coins/arrows/katanas above, so he stands over them (the toggle throw
    // plays on the very cell Toudou stands on). The arrow pop/shrink are
    // entity-clocked (arrowFx) and drawn with the placed arrows above.
    if (in_game) { this.draw_fx_anims(true); }
    // Toudou (M11: ANIMS-driven animator — frame data in ange-gardien-anims.js)
    // thermos review 2026-12-21: hidden after a FINAL plunge (zero-clock
    // [off_grid, lost] — he sank and no poof will reappear him)
    if (in_game && this.run && !this.toudouHidden) {
        var t01 = this.reduced ? 1 : Math.max(0, Math.min(1, this.acc / SIM_STEP_MS));
        var e = ease_in_out(t01);
        var px = td.fx + (td.tx - td.fx) * e;
        var py = td.fy + (td.ty - td.fy) * e;
        // M7: hop arc and win pulse quantized to whole framebuffer pixels
        var hop = ((this.run.state === 'running' || this.run.state === 'won') && !this.reduced && t01 < 1)
            ? Math.round(Math.sin(Math.PI * t01) * this.cell * 0.38) : 0;
        var winPulse = (td.anim === 'toudou_win' && !this.reduced) ? Math.round(Math.abs(Math.sin(this.elapsed / 160)) * this.cell * 0.14) : 0;
        py -= hop + winPulse;
        // M12 slice 4: plunge override — while the plunge into the water
        // plays, Toudou is drawn from the plunge clock (hop arc to the
        // impact point, then sinking with a fade); once sunk he is not
        // drawn until the deferred poof reappear.
        var plAlpha = 1, plGone = false;
        if (this.plunge) {
            var ppos = plunge_pos(this.plunge, this.reduced);
            plGone = ppos.gone;
            if (!plGone) { px = ppos.x; py = ppos.y; plAlpha = ppos.alpha; }
        }
        if (!plGone) {
        var dirName = this.toudou_dir_name();
        var frame;
        if (this.plunge) {
            // mid-air hop pose for the jump into the water
            frame = anim_frame_phase('toudou_hop', dirName, 0.5, this.reduced) || 'toudou-air';
        } else if (td.poof) {
            // poof visual: the cloud frames play where Toudou was last drawn
            // — the engine has already moved him back to the start cell
            px = td.poof.x; py = td.poof.y;
            frame = anim_frame('toudou_poof', null, td.poof.t, this.reduced);
        } else if (td.anim !== 'toudou_idle') {
            // every non-neutral state (one-shots + dizzy/win loops) in ONE
            // call: anim_frames falls back to the base list for front-only
            // anims and for 'down', so passing dirName unconditionally is safe
            frame = anim_frame(td.anim, dirName, td.animT, this.reduced);
        } else if ((this.run.state === 'running' || this.run.state === 'won') && !this.reduced && t01 < 1) {
            // hop cycle: the 4 frames map to the quarters of the procedural arc
            frame = anim_frame_phase('toudou_hop', dirName, t01, this.reduced) || 'toudou-air';
        } else {
            frame = anim_frame('toudou_idle', null, td.animT, this.reduced);
        }
        // record the last actually-drawn center (poof cloud position on a
        // mid-glide STOP — thermos review); skipped while the cloud shows
        if (!td.poof) { td.lastX = px; td.lastY = py; }
        // pixel sprite at native size, centered on the cell. Camera-locked
        // anims (idle/win/dizzy + the M11 front-only one-shots) always face
        // the camera; blink/hop pick their dir-specific frame list. No runtime
        // rotation; no sub-pixel squash (M11 landed as frames).
        var tf = this.frames && this.frames[frame];
        var ts2 = tf ? tf.w : this.cell * 1.28;
        // M12 slice 4 (south edge): clip at the deck top so the jump
        // disappears BEHIND the HUD deck
        var plClip = this.plunge && this.plunge.south && !plGone;
        if (plClip) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, RENDER_W, DECK_TOP_Y);
            ctx.clip();
        }
        ctx.save();
        ctx.globalAlpha = plAlpha; // M12 slice 4: sink fade during the plunge
        ctx.translate(Math.round(px), Math.round(py));
        this.sprite(frame, -ts2 / 2, -ts2 / 2, ts2, ts2);
        ctx.restore();
        // halo floats above the head (screen space, no rotation), native size
        // — hidden during the poof visual (Toudou is a cloud)
        if (!td.poof) {
            ctx.save();
            ctx.globalAlpha = plAlpha;
            var haloBob = this.reduced ? 0 : Math.round(Math.sin(this.elapsed / 320) * 2);
            var hf = this.frames && this.frames['halo'];
            var hy = hf ? Math.round(py - ts2 / 2 - hf.h - 1 + haloBob)
                : Math.round(py - ts2 * 0.62 + haloBob) - this.cell * 0.13;
            // M12 slice 4: never clip the halo at the screen top (the jump
            // impact point sits exactly at the border)
            if (hy >= 0) {
                if (hf) {
                    this.sprite('halo', Math.round(px) - hf.w / 2, hy, hf.w, hf.h);
                } else {
                    this.sprite('halo', Math.round(px) - this.cell * 0.34, hy,
                        this.cell * 0.68, this.cell * 0.26);
                }
            }
            ctx.restore();
        }
        if (plClip) { ctx.restore(); } // /south deck clip (M12 slice 4)
        } // /!plGone (M12 slice 4: sunk — not drawn until the deferred poof)
    }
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
    // M11b: energy-burst FX (sparkle, veg burst, slash, boom, confetti) draw
    // OVER Toudou — above the board and its overflow strips, under the particles
    if (in_game) { this.draw_fx_anims(false); }
    // particles — drawn by the dedicated module (render-particles.js)
    this.draw_particles();
    // floating texts — M7 pixel font (5x7 sheet, tinted), chunky offset shadow.
    // M11b: the rise is STEPPED — discrete 2px jumps every 60ms instead of a
    // continuous drift (owner decision, SPEC §9.3)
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
    // keyboard cursor ring while placing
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
    // M9: in-canvas screens / HUD deck / modals / focus ring, drawn unshaken on top
    if (this.ui_draw) { this.ui_draw(this, dt); }
};
