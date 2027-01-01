import {
    Renderer, RENDER_W, RENDER_H, SKY_H, BOARD_OX, BOARD_OY, CELL,
    W_BASE, W_DEEP, W_CREST, W_CREST_HI, MENU_SWAY_FRAC
} from './renderer.mjs';
import {
    bake_grass_field_canvas, bake_meadow_field,
    MEADOW_HILL_A, MEADOW_HILL_B, MEADOW_SEED
} from './grass.mjs';
import { make_rng } from '../core/engine.mjs';
import { theme_by_id } from './themes.mjs';


const CLOUD_SPRITES = ['cloud-1', 'cloud-2', 'cloud-1-f2', 'cloud-2-f2'];

// Minimum horizontal bleed (world px) baked into the menu background on each
// side. The bleed absorbs the push-transition sway so no edge is ever
// exposed — no edge-column stretching. The actual bleed is
// max(MENU_BG_BLEED, ceil(MENU_SWAY_FRAC * vw)) world px: MENU_SWAY_FRAC
// (renderer.mjs) is the maximum sway as a fraction of the viewport width.
// transition.mjs PARALLAX_FRAC carries the same value as a literal (that
// module loads standalone in tests, like W_BASE) — cross-pinned by
// test-render.js — so the bleed always covers the maximum sway at any
// viewport size.
const MENU_BG_BLEED = 32;

// Uniform pixel scaling (phase 2): menu and title backgrounds bake at the
// VISIBLE WORLD SIZE and draw at the global integer scale S (one world px =
// S CSS px), instead of a fractional cover scale — every background pixel is
// then exactly S CSS px like every other element. The visible world derives
// from the viewport and S only (dpr-independent).
//
// Menu space: the visible world is [0, vw) x [0, vh); the bake adds the
// side bleed. World point wx lands at CSS (swayWorld + wx) * S with
// swayWorld = round(sway / S) — the sway quantizes to whole world px so the
// background stays on the pixel grid during pushes.
function menu_view_geometry(viewW, viewH, S) {
    S = Math.max(1, Math.round(S || 1));
    var vw = Math.max(1, Math.ceil(viewW / S));
    var vh = Math.max(1, Math.ceil(viewH / S));
    var bleed = Math.max(MENU_BG_BLEED, Math.ceil(MENU_SWAY_FRAC * vw));
    return { S: S, vw: vw, vh: vh, bleed: bleed,
        bakeW: vw + 2 * bleed, bakeH: vh, bakeX0: -bleed };
}

// Cache inputs for the lazy bakes: same inputs -> same bake, so unchanged
// resizes never rebake (the meadow bake is dense) and each kind keeps its
// own key — building one kind never invalidates another (the per-kind
// caches live in renderer.bgCache). Each inputs function derives the key
// AND the bake inputs in one pass, shared by the builder's self-guard and
// the bake itself — nothing is recomputed two or three times per bake.
function menu_bg_inputs(r) {
    var g = menu_view_geometry(r.viewW, r.viewH, r.zoom || 1);
    var seed = r.map ? ((r.map.seed >>> 0) ^ 0x9e3779b9) : 0x51ab1e;
    return { key: ['menu', seed, g.S, g.vw, g.vh].join(','), g: g, seed: seed };
}
// Map-less game backdrop: canonical 544x384 bake + canonical-world glints and
// clouds — nothing here depends on the viewport, so resizes never rebake it.
// Map-less by construction (active_bg_kind picks this kind only without a
// map), so the seed is the fixed canonical one.
function game_water_bg_inputs(r) {
    return { key: 'gamewater', seed: 0x51ab1e };
}
function island_bg_inputs(r) {
    var map = r.map;
    var seed = (map.seed >>> 0) ^ 0x51ab1e;
    var theme = r.theme || null;
    return { key: ['island', seed, map.w, map.h, theme ? theme.id : 'meadow'].join(','),
        seed: seed, map: map, theme: theme };
}
function intro_bg_inputs(r) {
    var t = r.compute_intro_transform();
    var density = r.intro_bg_density();
    return { key: ['intro', density, t.scale, t.worldW, t.worldH, t.oxWorld, t.oyWorld].join(','),
        t: t, density: density };
}

// Window-drag mitigation (perf follow-up from the review): while the viewport
// geometry actually changes on consecutive frames (an active drag —
// ResizeObserver and window resize fire per frame while dragging), the intro
// meadow bakes at reduced density and the first quiet frame rebakes at full
// density. frame() extends renderer.resize_streak only on real changes, so
// duplicate notifications at an unchanged viewport never flip the density.
// The density is part of the intro key, so both transitions rebake
// automatically; one-off resizes (streak 1) keep the full-density bake.
// Measured at the laptop worst case (1280x720@1, bake 1280x720): full 478k
// fillRects / 1.50M rng draws -> drag density 239k / 0.82M, ~1.7x faster
// (ratios hold across harnesses; absolute ms vary with the fake ctx).
const INTRO_DRAG_DENSITY = 0.5;

Renderer.prototype.intro_bg_density = function() {
    return this.resize_streak >= 2 ? INTRO_DRAG_DENSITY : 1;
};


// Bakes the calm pond texture into the rect (x0,y0,w,h): flat base + loose
// horizontal ripple rows — dashes of 2-5px with 1-4px gaps, 25% with a darker
// trough dash 1px below. Rows every 2-5px, each dash jittered ±1px VERTICALLY
// and runs broken after 2-4 dashes by a wider gap, so no continuous ruled
// lines form (aligned rows read as a grid). Deterministic per rng. Pure
// apart from the 2d-context calls. `water` (default: the meadow W_* tones)
// carries { base, deep, crest, crestHi } — environment themes pass their own
// (themes.mjs); menu and map-less backdrops keep the meadow water.
export function bake_pond_water(c, rng, x0, y0, w, h, water) {
    if (!water) { water = { base: W_BASE, deep: W_DEEP, crest: W_CREST, crestHi: W_CREST_HI }; }
    c.fillStyle = water.base;
    c.fillRect(x0, y0, w, h);
    for (var y = y0 + 2; y < y0 + h - 2; y += 2 + ((rng() * 4) | 0)) {
        var x = x0 + ((rng() * 10) | 0);
        var run = 0, runMax = 2 + ((rng() * 3) | 0);
        while (x < x0 + w - 2) {
            var wlen = 2 + ((rng() * 4) | 0);
            if (x + wlen > x0 + w) { break; }
            if (rng() < 0.8) {
                var yy = y + ((rng() * 3) | 0) - 1;
                c.fillStyle = rng() < 0.75 ? water.crest : water.crestHi;
                c.fillRect(x, yy, wlen, 1);
                if (rng() < 0.25 && yy + 1 < y0 + h) {
                    c.fillStyle = water.deep;
                    c.fillRect(x + 1, yy + 1, wlen - 1, 1);
                }
            }
            x += wlen + 1 + ((rng() * 4) | 0);
            if (++run >= runMax) {
                x += 3 + ((rng() * 8) | 0);
                run = 0; runMax = 2 + ((rng() * 3) | 0);
            }
        }
    }
}

export function gen_glitter_column(rng, cx, yTop, yBot, halfwTop, halfwBot, out, worldW) {
    out = out || [];
    worldW = worldW || RENDER_W;
    for (var y = yTop; y < yBot; y += 2) {
        var halfw = halfwTop + (halfwBot - halfwTop) * (y - yTop) / (yBot - yTop);
        var n = 1 + (rng() < 0.5 ? 1 : 0);
        for (var k = 0; k < n; k++) {
            var gx = cx + Math.round((rng() * 2 - 1) * halfw);
            var glen = 2 + ((rng() * 3) | 0);
            out.push({
                x: Math.max(0, Math.min(worldW - glen, gx)), y: y, len: glen,
                ph: rng() * 6.28
            });
        }
    }
    return out;
}

export function gen_ambient_glints(rng, x0, y0, x1, y1, step, density, excl, out, worldW, worldH) {
    out = out || [];
    worldW = worldW || RENDER_W;
    worldH = worldH || RENDER_H;
    for (var y = y0; y < y1; y += step) {
        for (var x = x0; x < x1; x += step) {
            if (rng() >= density) { continue; }
            var gx = x + ((rng() * (step - 1)) | 0);
            var gy = y + ((rng() * (step - 1)) | 0);
            var glen = 2 + ((rng() * 3) | 0);
            gx = Math.max(x0, Math.min(x1 - glen, gx));
            gy = Math.max(y0, Math.min(y1 - 1, gy));
            gx = Math.max(0, Math.min(worldW - glen, gx));
            gy = Math.max(0, Math.min(worldH - 1, gy));
            if (excl && gx + glen + 1 > excl.x0 && gx - 1 < excl.x1 &&
                gy + 1 > excl.y0 && gy - 1 < excl.y1) { continue; }
            out.push({
                x: gx, y: gy, len: glen,
                ph: rng() * 6.28
            });
        }
    }
    return out;
}


export function bake_sky_strip(c, horizon, hillA, hillB, spill, width, x0) {
    width = width || RENDER_W;
    x0 = x0 || 0; // world-x offset: hill pattern is computed at (x + x0) so
                  // bleed strips continue the center's hill silhouette seamlessly
    hillA = hillA || '#5aa84f';
    hillB = hillB || '#6cbf5e';
    c.fillStyle = '#6ec1f0'; c.fillRect(0, 0, width, 11);
    c.fillStyle = '#9fdcf9'; c.fillRect(0, 11, width, 10);
    c.fillStyle = '#cfefff'; c.fillRect(0, 21, width, SKY_H - 21);
    for (var x = 0; x < width; x++) {
        var wx = x + x0; // world x for hill pattern continuity
        var h = 3 + Math.round(3 * Math.sin(wx / 34)) + Math.round(2 * Math.sin(wx / 13 + 2));
        if (spill === false && h <= 0) { continue; }
        c.fillStyle = (wx % 64 < 32) ? hillA : hillB;
        c.fillRect(x, SKY_H - h, 1, h);
    }
    if (horizon) { c.fillStyle = horizon; c.fillRect(0, SKY_H - 1, width, 1); }
}

const INTRO_CLOUD_SEED = 0x51ab1e;

// The background kind the current screen draws — the single dispatch owner
// shared by build_bg (which bakes it) and the draw paths (which ensure and
// read its cache state). Derived ONLY from screen_name and the map: the
// intro always draws the meadow (even with a retained map), the game the
// island (map) or the canonical water (map-less), every other screen the
// viewport menu water. No secondary flag exists to desync it.
Renderer.prototype.active_bg_kind = function() {
    if (this.screen_name === 'intro') { return 'intro'; }
    if (this.screen_name === 'game') { return this.map ? 'island' : 'gamewater'; }
    return 'menu';
};

// The cache state of the kind the current screen draws (renderer.bgCache).
Renderer.prototype.active_bg_state = function() {
    return this.bgCache[this.active_bg_kind()];
};

Renderer.prototype.build_bg = function() {
    var kind = this.active_bg_kind();
    if (kind === 'island') { this.build_island_bg(); return; }
    if (kind === 'intro') { this.build_intro_bg(); return; }
    if (kind === 'gamewater') { this.build_game_water_bg(); return; }
    this.build_menu_bg();
};

// Lazy bakes: the draw paths call the self-guarded builders directly every
// frame; the per-kind key check makes them no-ops until the viewport, scale,
// seed or screen class actually changes — and a fresh kind is never rebaked
// just because another kind was built in between (per-kind caches, thermos
// review). No caller must build a background ahead of the draw.

// Canonical 544x384 water+sky bake — the map-less game backdrop. Pure apart
// from the 2d-context calls: same seed -> byte-identical canvas (golden-pinned
// by test-background.js, which calls this directly instead of requiring a dead
// production canvas on menu screens). Returns the post-water rng: the
// map-less game clouds drift on it (historical coupling, kept on that path).
export function bake_canonical_water_bg(seed) {
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;
    var rng = make_rng(seed);
    bake_pond_water(c, rng, 0, 0, RENDER_W, RENDER_H);
    bake_sky_strip(c, '#2f6ea8', null, null, true);
    return { canvas: bg, rng: rng };
}

// Menu-screen clouds drift on their own rng stream (decoupled from the
// canonical water bake, which menu screens no longer run): same four-cloud
// drift look and per-map-seed variation, viewport-independent jitter so
// resizes scale positions smoothly instead of reshuffling them.
const MENU_CLOUD_XOR = 0xC10D5;

// The four drifting clouds, one per sprite, each KEEPING its sprite (no frame
// anim) while DRIFTING — deterministic start positions spread across the sky
// strip. Shared by the menu, game-water and intro bakes; each kind passes its
// OWN rng stream (menu: seed ^ MENU_CLOUD_XOR, game water: the post-water
// rng, intro: the fixed INTRO_CLOUD_SEED) so the streams never merge.
// worldX0 offsets the spread (the intro's bake left edge); 0 elsewhere.
function make_clouds(rng, worldW, worldX0) {
    var clouds = [];
    for (var i = 0; i < CLOUD_SPRITES.length; i++) {
        clouds.push({
            sprite: CLOUD_SPRITES[i],
            x: (worldX0 || 0) + Math.round((i + 0.5) * worldW / CLOUD_SPRITES.length + (rng() - 0.5) * 60),
            y: 3 + Math.round(rng() * (SKY_H - 16)),
            speed: 4 + rng() * 7
        });
    }
    return clouds;
}

// Water glints for the menu and map-less game backdrops: a glitter column
// near the right edge plus sparse ambient glints, on the kind's own rng
// stream (seed ^ 0x6a17). Shared so the two water kinds never diverge; the
// island bake keeps its own exclusion-zoned variant.
function make_water_glints(seed, worldW, worldH) {
    var glints = [];
    var rngG = make_rng(seed ^ 0x6a17);
    gen_glitter_column(rngG, worldW - 16, SKY_H + 2, worldH - 1, 4, 34, glints, worldW);
    gen_ambient_glints(rngG, 0, SKY_H, worldW, worldH, 6, 0.04, null, glints, worldW, worldH);
    return glints;
}

Renderer.prototype.build_menu_bg = function() {
    var inputs = menu_bg_inputs(this);
    // Per-kind cache: only this kind's own key guards the bake — building
    // another kind (island, intro, game water) never invalidates it.
    if (this.bgCache.menu.key === inputs.key) { return; }
    var g = inputs.g, seed = inputs.seed;
    var gw = g.vw, gh = g.vh;

    // Viewport-sized menu background: visible world + side bleed, baked
    // procedurally with its own rng. Hills continue across the whole width
    // via the world-x offset (bakeX0 = -bleed). This is the ONLY canvas a
    // menu screen draws — the canonical 544x384 bake moved to the map-less
    // game path (build_game_water_bg) and to test-background.js's golden pin.
    var menuBg = document.createElement('canvas');
    menuBg.width = g.bakeW; menuBg.height = g.bakeH;
    var mc = menuBg.getContext('2d');
    mc.imageSmoothingEnabled = false;
    var rngM = make_rng(seed ^ 0xB1eed);
    bake_pond_water(mc, rngM, 0, 0, g.bakeW, g.bakeH);
    bake_sky_strip(mc, '#2f6ea8', null, null, true, g.bakeW, g.bakeX0);

    // Sun + clouds live in the sky strip, drawn per frame from the atlas in
    // draw(). Publish atomically: key, canvas, geometry and lists become
    // visible together — a failed bake never leaves a half-updated entry.
    this.bgCache.menu = {
        key: inputs.key, canvas: menuBg, worldW: gw, bleed: g.bleed,
        glints: make_water_glints(seed, gw, gh),
        clouds: make_clouds(make_rng(seed ^ MENU_CLOUD_XOR), gw, 0)
    };
};

// Map-less game backdrop: the canonical 544x384 water bake plus glints and
// clouds in the canonical board world — the only things the game draw path
// consumes (renderer.mjs draw). No viewport-sized menuBg: menu screens own
// that bake now. Viewport-independent, so resizes never rebake it.
Renderer.prototype.build_game_water_bg = function() {
    var inputs = game_water_bg_inputs(this);
    if (this.bgCache.gamewater.key === inputs.key) { return; }
    var baked = bake_canonical_water_bg(inputs.seed);
    // Sun + clouds drift on the post-water rng state, as on this path
    // historically (byte-identical to the old game=true branch). Atomic
    // publish, like every builder.
    this.bgCache.gamewater = {
        key: inputs.key, canvas: baked.canvas,
        glints: make_water_glints(inputs.seed, RENDER_W, RENDER_H),
        clouds: make_clouds(baked.rng, RENDER_W, 0)
    };
};

Renderer.prototype.build_intro_bg = function() {
    var inputs = intro_bg_inputs(this);
    if (this.bgCache.intro.key === inputs.key) { return; }
    var t = inputs.t;
    // Viewport-sized meadow: the visible world plus the upward shift, sky
    // strip always at the canvas top (world y 0), hills continued across the
    // whole width via the world-x offset.
    var bg = document.createElement('canvas');
    bg.width = t.bakeW; bg.height = t.bakeH;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;
    bake_sky_strip(c, null, MEADOW_HILL_A, MEADOW_HILL_B, false, t.bakeW, t.bakeX0);
    bake_meadow_field(c, make_rng(MEADOW_SEED), 0, SKY_H, t.bakeW, t.bakeH - SKY_H,
        inputs.density);
    // Title clouds: fixed seed (map-independent), spread across the visible
    // world starting at its left edge. Atomic publish.
    this.bgCache.intro = {
        key: inputs.key, canvas: bg, glints: [],
        clouds: make_clouds(make_rng(INTRO_CLOUD_SEED), t.worldW, t.bakeX0)
    };
};

Renderer.prototype.build_island_bg = function() {
    var inputs = island_bg_inputs(this);
    var map = inputs.map;
    // Per-kind key guard: a repeated set_map with the same map no longer
    // rebakes the deterministic island.
    if (this.bgCache.island.key === inputs.key) { return; }
    var seed = inputs.seed;
    var theme = theme_by_id(inputs.theme && inputs.theme.id);
    var G_DARK = theme.island.fringeDark, G_MID = theme.island.fringeMid,
        G_LIT = theme.island.fringeLit, G_BASE = theme.island.fringeBase;
    var D_DARK = theme.island.cliffDark, D_MID = theme.island.cliffMid,
        D_LIT = theme.island.cliffLit, D_HI = theme.island.cliffHi;
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;
    var bx = BOARD_OX, by = BOARD_OY;
    var bw = map.w * CELL, bh = map.h * CELL;
    var x, y, i;

    var rng = make_rng(seed);
    bake_pond_water(c, rng, 0, 0, RENDER_W, RENDER_H, theme.water);

    var rngB = make_rng(seed ^ 0xbeef);
    function fringeProfile(rngF, len, maxD) {
        var p1 = rngF() * 6.28, p2 = rngF() * 6.28;
        var prof = [];
        for (var i2 = 0; i2 < len; i2++) {
            var d2 = 1.2 + 0.7 * Math.sin(i2 / 1.7 + p1) + 0.5 * Math.sin(i2 / 0.9 + p2)
                   + (rngF() - 0.5) * 2.0;
            prof.push(Math.max(0, Math.min(maxD, Math.round(d2))));
        }
        return prof;
    }
    function fringePixel(rngF, isTip) {
        if (isTip) { return rngF() < 0.6 ? G_BASE : G_LIT; }
        var q = rngF();
        return q < 0.7 ? G_MID : (q < 0.9 ? G_BASE : G_DARK);
    }
    var profN = fringeProfile(rngB, bw, 3);
    for (x = 0; x < bw; x++) {
        var dN = profN[x];
        for (var rN = 1; rN <= dN; rN++) {
            c.fillStyle = fringePixel(rngB, rN === dN);
            c.fillRect(bx + x, by - rN, 1, 1);
        }
    }
    var profW = fringeProfile(rngB, bh, 3);
    var profE = fringeProfile(rngB, bh, 3);
    for (y = 0; y < bh; y++) {
        var dW = profW[y], dE = profE[y], yW = by + y;
        for (var rW = 1; rW <= dW; rW++) {
            c.fillStyle = fringePixel(rngB, rW === dW);
            c.fillRect(bx - rW, yW, 1, 1);
        }
        for (var rE = 1; rE <= dE; rE++) {
            c.fillStyle = fringePixel(rngB, rE === dE);
            c.fillRect(bx + bw + rE - 1, yW, 1, 1);
        }
    }
    var cliffTop = by + bh;
    var profS = fringeProfile(rngB, bw, 3);
    for (x = 0; x < bw; x++) {
        var xS = bx + x;
        var depth = 8 + Math.round(1.2 * Math.sin(x / 23)) + ((rngB() * 2) | 0);
        c.fillStyle = G_MID;  c.fillRect(xS, cliffTop, 1, 2);
        c.fillStyle = G_DARK; c.fillRect(xS, cliffTop + 2, 1, 1);
        c.fillStyle = D_LIT;  c.fillRect(xS, cliffTop + 3, 1, 2);
        c.fillStyle = D_MID;  c.fillRect(xS, cliffTop + 5, 1, depth - 6);
        if (rngB() < 0.35) { c.fillStyle = D_HI;   c.fillRect(xS, cliffTop + 3 + ((rngB() * (depth - 4)) | 0), 1, 1); }
        if (rngB() < 0.25) { c.fillStyle = D_DARK; c.fillRect(xS, cliffTop + 4 + ((rngB() * (depth - 5)) | 0), 1, 1); }
        c.fillStyle = D_DARK; c.fillRect(xS, cliffTop + depth - 1, 1, 1);
        c.fillStyle = theme.island.waterline; c.fillRect(xS, cliffTop + depth, 1, 1);
        var dS = profS[x];
        for (var rS = 1; rS <= dS; rS++) {
            c.fillStyle = fringePixel(rngB, rS === dS);
            c.fillRect(xS, cliffTop + 2 + rS, 1, 1);
        }
    }

    var glints = [];
    var rngG = make_rng(seed ^ 0x6a17);
    gen_ambient_glints(rngG, 0, 2, RENDER_W, RENDER_H - 2, 5, 0.06,
        { x0: bx - 4, y0: by - 4, x1: bx + bw + 4, y1: by + bh + 13 },
        glints);

    // Atomic publish: key, canvas and lists become visible together. The
    // glint fade steps ride along: the island's water is the theme's water.
    this.bgCache.island = { key: inputs.key, canvas: bg, clouds: [], glints: glints,
        glintSteps: theme.glints };
};

// Menu screen background: the viewport-sized menuBg blitted at the global
// integer scale S (one world px = S CSS px — uniform pixel scaling), plus
// live sky and water glints in visible-world coordinates. The baked side
// bleed absorbs the push-transition sway (quantized to whole world px so the
// background stays on the pixel grid); no edge is ever exposed and nothing
// is stretched or zoomed. Lives here with MENU_BG_BLEED and the menuBg bake —
// the constant and its only consumer share one file.
Renderer.prototype.draw_menu_screen = function(ctx, dt, sway) {
    var baseScale = this.dpr / this.renderScale;
    this.build_menu_bg(); // self-guarded: no-op while the menu key is fresh
    var st = this.bgCache.menu;
    var bg = st.canvas;
    if (!bg || !ctx.drawImage) { return; }
    var S = this.zoom || 1;
    // The ensure above guarantees a complete entry — no silent fallbacks.
    var bleed = st.bleed;
    var vw = st.worldW;
    var swayWorld = Math.round((sway || 0) / S);

    ctx.save();
    if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
    ctx.save();
    if (ctx.translate) { ctx.translate(swayWorld * S, 0); }
    if (ctx.scale) { ctx.scale(S, S); }
    // bg pixel i represents world (i - bleed); drawn at -bleed, world wx
    // lands at scaled-unit wx, i.e. CSS (swayWorld + wx) * S.
    // 0 - bleed rather than -bleed: keeps +0 (not -0) when the bleed is zero.
    ctx.drawImage(bg, 0 - bleed, 0);
    this.draw_water_glints(ctx, vw, st.glints);
    this.draw_sky(ctx, vw, 0, st.clouds);
    ctx.restore();
    ctx.restore();
};

function grass_field_inputs(r) {
    var map = r.map, theme = theme_by_id(r.theme && r.theme.id);
    var w = map.w * CELL, h = map.h * CELL;
    return { key: [(map.seed >>> 0), theme.id, w, h].join(','), w: w, h: h,
        seed: (map.seed >>> 0) ^ 0x6a55, palette: theme.grass };
}

Renderer.prototype.sync_grass_field_to_screen = function() {
    // Navigation clears non-island exposure and restores only a key-matching
    // cached field. This boundary never bakes or retains a stale themed field.
    if (this.active_bg_kind() !== 'island') { this.grassField = null; return; }
    var cache = this.grassFieldCache;
    this.grassField = cache && cache.key === grass_field_inputs(this).key ? cache.canvas : null;
};

Renderer.prototype.build_grass_field = function() {
    // The grass field belongs to the island kind: no island backdrop (menu
    // or intro screens, map-less game), no field.
    if (this.active_bg_kind() !== 'island') { this.grassField = null; return; }
    var inputs = grass_field_inputs(this), cache = this.grassFieldCache;
    if (cache && cache.key === inputs.key) {
        this.grassField = cache.canvas;
        return;
    }
    var gf = bake_grass_field_canvas(inputs.w, inputs.h, inputs.seed, inputs.palette);
    // One entry bounds memory to a single board field. Publish only after a
    // successful bake so a failed replacement preserves the previous field.
    this.grassFieldCache = { key: inputs.key, canvas: gf };
    this.grassField = gf;
};


export { CLOUD_SPRITES, INTRO_CLOUD_SEED, MENU_BG_BLEED, menu_view_geometry };
