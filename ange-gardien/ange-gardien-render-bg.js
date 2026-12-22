/* ange-gardien-render-bg.js — renderer module: the static background layers
   (build_bg: menu backgrounds — water + sky-horizon strip, or the title
   screen's sky strip + perspective meadow; build_island_bg: in-level island
   water, grass fringe, south cliff, HUD deck band). Baked once per map into an
   offscreen canvas; the per-frame animation (sun glints, clouds) lives in
   draw() (ange-gardien-render.js). The procedural ground bakers and their
   palettes (fbm grass field, perspective meadow) live in
   ange-gardien-render-grass.js, loaded just before this file.
   Loaded after ange-gardien-render.js, in the same shared global scope.
   Load-time side-effect free (no DOM access at load): the gjs tests load this
   file to unit-test the pure water generators below. */

// M12: the four cloud sprites, each used by ONE cloud on menu screens.
// "Static" = each cloud keeps its sprite (no frame anim) but the clouds
// DRIFT. Referenced by the gjs correspondence test (ange-gardien.test-anims.js)
// so the procedural cloud frames stay covered even though they left ANIMS.
var CLOUD_SPRITES = ['cloud-1', 'cloud-2', 'cloud-1-f2', 'cloud-2-f2'];

/* ---------- M12 slice 2 calm pond water ----------
   Technique references (SPEC §9.3): Slynyrd Pixelblog #10 « Water in Motion »,
   Wolthera « Animating Water Tiles », pixel-editor « Rendering 8-Bit Pixel
   Water ». Calm pond = dense small horizontal wavelet dashes in close tones
   (light crest, optional darker trough 1px below) baked into the bg, plus
   animated near-white sun glints drawn per frame in draw(): smooth per-glint
   fade through on-palette steps (water_glint_level in render.js) + ±1 px
   drift; reduced motion holds the first frame. */

// Bakes the calm pond texture into the rect (x0,y0,w,h): flat base + loose
// horizontal ripple rows — dashes of 2-5px with 1-4px gaps, 25% with a darker
// trough dash 1px below. Rows every 2-5px, each dash jittered ±1px VERTICALLY
// and runs broken after 2-4 dashes by a wider gap, so no continuous ruled
// lines form (aligned rows read as a grid). Deterministic per rng. Pure
// apart from the 2d-context calls.
function bake_pond_water(c, rng, x0, y0, w, h) {
    c.fillStyle = W_BASE;
    c.fillRect(x0, y0, w, h);
    for (var y = y0 + 2; y < y0 + h - 2; y += 2 + ((rng() * 4) | 0)) {
        var x = x0 + ((rng() * 10) | 0);
        var run = 0, runMax = 2 + ((rng() * 3) | 0);
        while (x < x0 + w - 2) {
            var wlen = 2 + ((rng() * 4) | 0);           // 2..5 px
            if (x + wlen > x0 + w) { break; }
            if (rng() < 0.8) {
                var yy = y + ((rng() * 3) | 0) - 1;      // ±1 px vertical jitter
                c.fillStyle = rng() < 0.75 ? W_CREST : W_CREST_HI;
                c.fillRect(x, yy, wlen, 1);
                if (rng() < 0.25 && yy + 1 < y0 + h) {   // darker trough below
                    c.fillStyle = W_DEEP;
                    c.fillRect(x + 1, yy + 1, wlen - 1, 1);
                }
            }
            x += wlen + 1 + ((rng() * 4) | 0);           // gap 1..4 px
            if (++run >= runMax) {                       // break the run
                x += 3 + ((rng() * 8) | 0);
                run = 0; runMax = 2 + ((rng() * 3) | 0);
            }
        }
    }
}

// Sun glitter path: a vertical column of broken near-white dashes under the
// sun, half-width growing linearly from halfwTop at yTop to halfwBot at yBot
// (perspective). 1-2 dashes per 2px row, lengths 2-4px. Appends to out.
function gen_glitter_column(rng, cx, yTop, yBot, halfwTop, halfwBot, out) {
    out = out || [];
    for (var y = yTop; y < yBot; y += 2) {
        var halfw = halfwTop + (halfwBot - halfwTop) * (y - yTop) / (yBot - yTop);
        var n = 1 + (rng() < 0.5 ? 1 : 0);
        for (var k = 0; k < n; k++) {
            var gx = cx + Math.round((rng() * 2 - 1) * halfw);
            var glen = 2 + ((rng() * 3) | 0);
            out.push({
                x: Math.max(0, Math.min(RENDER_W - glen, gx)), y: y, len: glen,
                ph: rng() * 6.28
            });
        }
    }
    return out;
}

// Ambient glints: sparse broken dashes on a jittered `step` px grid over
// [x0,x1) x [y0,y1), each kept with probability `density`. Cells whose dash
// would come within 1px of the excl rect ({x0,y0,x1,y1}) are skipped (open
// water only: never over the board, fringe, cliff/liseré or deck — glints
// are drawn per-frame AFTER the baked bg). Appends to out.
// The jittered dash is CLAMPED inside its region AND the framebuffer — the
// raw jitter could emit dashes past x1/y1 (out-of-frame glints, e.g. y=384
// on a 384 px canvas, or x+len past RENDER_W).
function gen_ambient_glints(rng, x0, y0, x1, y1, step, density, excl, out) {
    out = out || [];
    for (var y = y0; y < y1; y += step) {
        for (var x = x0; x < x1; x += step) {
            if (rng() >= density) { continue; }
            var gx = x + ((rng() * (step - 1)) | 0);
            var gy = y + ((rng() * (step - 1)) | 0);
            var glen = 2 + ((rng() * 3) | 0);
            gx = Math.max(x0, Math.min(x1 - glen, gx));
            gy = Math.max(y0, Math.min(y1 - 1, gy));
            gx = Math.max(0, Math.min(RENDER_W - glen, gx));
            gy = Math.max(0, Math.min(RENDER_H - 1, gy));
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

/* ---------- static layers ---------- */

// Sky-horizon strip shared by the menu backgrounds: 3 flat bands + hills
// silhouette + optional horizon line. `horizon` is the horizon line color
// (water blue on the water menus) — pass null to skip the line entirely
// (the title screen: the hazed hills meet the hazy meadow directly, no
// separator). `hillA`/`hillB` are the two hill silhouette tones (default:
// the water menus' saturated greens; the title passes hazed tones so the
// hills recede atmospherically behind the meadow, Slynyrd #62). Pure sin
// hills (no rng): deterministic for every caller.
// `spill` (default: kept) preserves the historical quirk of hills whose
// height goes negative (down to -2) painting BELOW the horizon row — the
// water menus pass true (pinned by the golden test); the title passes
// false and its hills are clipped to the sky region (nonpositive heights
// skipped), so no caller depends on bake order to cover a spill.
function bake_sky_strip(c, horizon, hillA, hillB, spill) {
    hillA = hillA || '#5aa84f';
    hillB = hillB || '#6cbf5e';
    c.fillStyle = '#6ec1f0'; c.fillRect(0, 0, RENDER_W, 11);
    c.fillStyle = '#9fdcf9'; c.fillRect(0, 11, RENDER_W, 10);
    c.fillStyle = '#cfefff'; c.fillRect(0, 21, RENDER_W, SKY_H - 21);
    for (var x = 0; x < RENDER_W; x++) {
        var h = 3 + Math.round(3 * Math.sin(x / 34)) + Math.round(2 * Math.sin(x / 13 + 2));
        if (spill === false && h <= 0) { continue; } // clipped to the sky region
        c.fillStyle = (x % 64 < 32) ? hillA : hillB;
        c.fillRect(x, SKY_H - h, 1, h);
    }
    if (horizon) { c.fillStyle = horizon; c.fillRect(0, SKY_H - 1, RENDER_W, 1); }
}

// M12 slice 12: the title screen is map-independent — FIXED seeds for the
// meadow bake (MEADOW_SEED, with the meadow config) and the drifting clouds
// below, so the title looks the same whatever map was last played
// (SPEC §7.6). The cloud seed is the no-map base seed, so the no-map title
// is byte-identical to the pre-fix bake.
var INTRO_CLOUD_SEED = 0x51ab1e;

Renderer.prototype.build_bg = function() {
    // M9: menu screens keep the sky-horizon strip (sun, clouds; open water
    // below the horizon — except the title screen, M12 slice 12: a
    // perspective meadow instead). In-level screens get the island
    // background instead (build_island_bg): water on all sides, granular
    // grass fringe, south dirt cliff + liseré.
    var menu = this.menu_bg || !this.map;
    if (!menu) { this.build_island_bg(); return; }
    // The title branch is derived from the canonical screen state — no
    // separate flag to keep in sync (thermos review 2026-12-22).
    var intro = this.screen_name === 'intro';
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;
    var cloudRng;
    if (intro) {
        // The TITLE screen keeps the sky-horizon strip (the sun + clouds
        // keep drifting in it; the hills are HAZED toward the sky color for
        // atmospheric perspective, Slynyrd #62 — NO horizon line: the hazed
        // hills meet the hazy meadow directly) but trades the open water
        // below the horizon for the PERSPECTIVE grass meadow
        // (bake_meadow_field), baked with a FIXED seed. The hills are
        // clipped to the sky region (spill=false) and the meadow is baked
        // after the strip, covering everything below the horizon. No water
        // glints (there is no water); Toudou strolls on the field
        // (update_intro_stroll / draw_intro_toudou, render-toudou.js).
        bake_sky_strip(c, null, MEADOW_HILL_A, MEADOW_HILL_B, false);
        bake_meadow_field(c, make_rng(MEADOW_SEED), 0, SKY_H, RENDER_W, RENDER_H - SKY_H);
        this.waterGlints = [];
        cloudRng = make_rng(INTRO_CLOUD_SEED); // fixed: map-independent title
    } else {
        // M12 slice 2: calm pond water — dense small wavelets baked here (bake_pond_water);
        // the sun glints are generated below and animated per frame in draw().
        var rng = make_rng(this.map ? ((this.map.seed >>> 0) ^ 0x9e3779b9) : 0x51ab1e);
        bake_pond_water(c, rng, 0, 0, RENDER_W, RENDER_H);
        // sky-horizon strip: 3 flat bands + hills silhouette + dark horizon line
        // (spill=true: the historical below-horizon hill pixels are kept —
        // pinned by the water golden test)
        bake_sky_strip(c, '#2f6ea8', null, null, true);
        // M12 slice 2: sun glints — a glitter path column under the sun (drawn in draw()
        // at RENDER_W-8-16..RENDER_W-8, center RENDER_W-16), half-width 4px at
        // the horizon growing to 34px at the bottom (perspective), plus sparse
        // ambient glints on the rest of the open water below the sky strip.
        this.waterGlints = [];
        var rngG = make_rng((this.map ? ((this.map.seed >>> 0) ^ 0x9e3779b9) : 0x51ab1e) ^ 0x6a17);
        gen_glitter_column(rngG, RENDER_W - 16, SKY_H + 2, RENDER_H - 1, 4, 34, this.waterGlints);
        gen_ambient_glints(rngG, 0, SKY_H, RENDER_W, RENDER_H, 6, 0.04, null, this.waterGlints);
        cloudRng = rng; // the clouds continue the pond-water rng sequence (unchanged)
    }
    this.bg = bg;
    // Sun + clouds live in the sky strip, drawn per frame from the atlas in
    // draw(). Four clouds, one per sprite, each KEEPING its sprite (no frame
    // anim) while DRIFTING — deterministic start positions spread across the
    // sky strip.
    this.clouds = [];
    for (var i = 0; i < CLOUD_SPRITES.length; i++) {
        this.clouds.push({
            sprite: CLOUD_SPRITES[i],
            x: Math.round((i + 0.5) * RENDER_W / CLOUD_SPRITES.length + (cloudRng() - 0.5) * 60),
            y: 3 + Math.round(cloudRng() * (SKY_H - 16)),
            speed: 4 + cloudRng() * 7
        });
    }
};

// In-level island background: water on all four sides (no sky strip),
// granular grass fringe sticking out on the north/west/east edges
// (cut-grass-tile style: thousands of small blades — rapid per-pixel depth
// variation, speckled tones), and on the south the island's earth sticking
// into the water: grass lip, dirt strata, dark bottom edge, thin light
// liseré marking the water frontier, grass hanging over the dirt. Water =
// M12 slice 2 calm pond: dense small wavelets baked here (bake_pond_water)
// + a deeper band near the deck; the sun glints are generated at the end of
// this function and animated per frame in draw() (slow turning shimmer).
// Everything deterministic per map seed; all rects integer — pixel look.
Renderer.prototype.build_island_bg = function() {
    var map = this.map;
    var seed = (map.seed >>> 0) ^ 0x51ab1e;
    var G_DARK = '#356e2c', G_MID = '#4a9c38', G_LIT = '#74cc58';
    var D_DARK = '#4a3524', D_MID = '#7a5a3a', D_LIT = '#8f6b45', D_HI = '#9a7b58';
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;
    var bx = BOARD_OX, by = BOARD_OY;
    var bw = map.w * CELL, bh = map.h * CELL;
    var deckTop = RENDER_H - 32;
    var x, y, i;

    // M12 slice 2: calm pond texture (dense small wavelets) + deeper band near the deck
    var rng = make_rng(seed);
    bake_pond_water(c, rng, 0, 0, RENDER_W, RENDER_H);
    c.fillStyle = W_DEEP;
    c.fillRect(0, deckTop, RENDER_W, 16);   // deeper water in the HUD row's upper
                                            // half, behind the south reef

    // granular grass fringe (cut-grass-tile style): rapid per-pixel depth
    // variation + speckled per-pixel tones — thousands of small blades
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
        if (isTip) { return rngF() < 0.6 ? '#5cb544' : G_LIT; }
        var q = rngF();
        return q < 0.7 ? G_MID : (q < 0.9 ? '#5cb544' : G_DARK);
    }
    // north edge: fringe pokes up into the water above the board
    var profN = fringeProfile(rngB, bw, 3);
    for (x = 0; x < bw; x++) {
        var dN = profN[x];
        for (var rN = 1; rN <= dN; rN++) {
            c.fillStyle = fringePixel(rngB, rN === dN);
            c.fillRect(bx + x, by - rN, 1, 1);
        }
    }
    // west / east edges: fringe pokes sideways into the water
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
    // south cliff: calmer depth profile + granular grass hanging over the dirt
    // + thin light liseré marking the dirt/water frontier
    var cliffTop = by + bh;
    var profS = fringeProfile(rngB, bw, 3);
    for (x = 0; x < bw; x++) {
        var xS = bx + x;
        var depth = 8 + Math.round(1.2 * Math.sin(x / 23)) + ((rngB() * 2) | 0);
        c.fillStyle = G_MID;  c.fillRect(xS, cliffTop, 1, 2);            // grass lip
        c.fillStyle = G_DARK; c.fillRect(xS, cliffTop + 2, 1, 1);
        c.fillStyle = D_LIT;  c.fillRect(xS, cliffTop + 3, 1, 2);        // topsoil
        c.fillStyle = D_MID;  c.fillRect(xS, cliffTop + 5, 1, depth - 6);
        if (rngB() < 0.35) { c.fillStyle = D_HI;   c.fillRect(xS, cliffTop + 3 + ((rngB() * (depth - 4)) | 0), 1, 1); }
        if (rngB() < 0.25) { c.fillStyle = D_DARK; c.fillRect(xS, cliffTop + 4 + ((rngB() * (depth - 5)) | 0), 1, 1); }
        c.fillStyle = D_DARK; c.fillRect(xS, cliffTop + depth - 1, 1, 1);   // dark bottom edge
        c.fillStyle = '#d8f3ff'; c.fillRect(xS, cliffTop + depth, 1, 1);     // light liseré
        var dS = profS[x];                                                   // hanging grass
        for (var rS = 1; rS <= dS; rS++) {
            c.fillStyle = fringePixel(rngB, rS === dS);
            c.fillRect(xS, cliffTop + 2 + rS, 1, 1);
        }
    }

    // HUD deck: lower half of the bottom row only (rows 368-383) — the upper
    // half shows the south reef (cliff + liseré) behind the UI elements.
    // ONE continuous wooden plank (fine straight grain walnut — this baked
    // implementation is the single source of truth):
    // smooth lengthwise tone modulation (dithered sine — no hard bands that
    // would read as separate
    // plank segments), long drifting grain lines with natural gaps, sap
    // streaks, fine speckle, one small knot. Seeded like the rest of the
    // baked background so a map always looks the same. Base/edge palette
    // reused from the south cliff dirt (D_*) so the dock reads as part of
    // the island; band-local y coords (0..15) are offset by dy0.
    var dy0 = deckTop + 16;
    var rngD = make_rng(seed ^ 0xd3c4);
    function wset(wpx, wpy, col) { c.fillStyle = col; c.fillRect(wpx, dy0 + wpy, 1, 1); }
    function wfill(wpx, wpy, ww, wh, col) { c.fillStyle = col; c.fillRect(wpx, dy0 + wpy, ww, wh); }
    wfill(0, 0, RENDER_W, 16, D_MID);
    // smooth lengthwise tone modulation (dithered sine)
    for (var wpy = 1; wpy < 15; wpy++) {
        for (var wpx = 0; wpx < RENDER_W; wpx++) {
            var tv = Math.sin(wpx / 70 + wpy * 0.15) + 0.5 * Math.sin(wpx / 23 + 1.7);
            if (tv > 0.9 && rngD() < 0.35) { wset(wpx, wpy, '#7d5c3c'); }
            else if (tv < -0.9 && rngD() < 0.35) { wset(wpx, wpy, '#775638'); }
        }
    }
    // long lighter sap streaks following the grain direction
    for (i = 0; i < 4; i++) {
        var stY = 2 + ((rngD() * 12) | 0), stX = (rngD() * 200) | 0;
        var stLen = 100 + ((rngD() * 200) | 0), stH = 1 + ((rngD() * 2) | 0);
        wfill(stX, stY, Math.min(stLen, RENDER_W - stX), stH, '#846240');
    }
    // long grain lines: slight drift, occasional gaps
    for (i = 0; i < 11; i++) {
        var grY = 1 + ((rngD() * 14) | 0);
        var grCol = rngD() < 0.5 ? '#6b4c30' : D_LIT;
        var grX = (rngD() * 30) | 0;
        while (grX < RENDER_W) {
            var segLen = 20 + ((rngD() * 60) | 0);
            var gapLen = rngD() < 0.25 ? 4 + ((rngD() * 20) | 0) : 0;
            for (var k2 = 0; k2 < segLen && grX + k2 < RENDER_W; k2++) {
                if (rngD() < 0.08) { grY = Math.max(1, Math.min(14, grY + (rngD() < 0.5 ? -1 : 1))); }
                wset(grX + k2, grY, grCol);
            }
            grX += segLen + gapLen;
        }
    }
    // fine speckle (same rng call order as the sample: x, y, color, maybe 2nd)
    for (i = 0; i < 260; i++) {
        var spX = (rngD() * RENDER_W) | 0, spY = 1 + ((rngD() * 14) | 0);
        var spC = rngD() < 0.5 ? '#6b4c30' : (rngD() < 0.5 ? D_LIT : D_HI);
        wset(spX, spY, spC);
    }
    // one small knot (elliptical core + ring)
    var knX = 130 + ((rngD() * 280) | 0), knY = 4 + ((rngD() * 8) | 0);
    for (var knDy = -1; knDy <= 1; knDy++) {
        for (var knDx = -2; knDx <= 2; knDx++) {
            var knD = (knDx * knDx) / 4 + knDy * knDy;
            if (knD <= 1) { wset(knX + knDx, knY + knDy, knD < 0.45 ? '#3a281a' : '#5f4228'); }
        }
    }
    // plank edges (top vs the reef above, bottom of the screen)
    wfill(0, 0, RENDER_W, 1, D_DARK);
    wfill(0, 15, RENDER_W, 1, D_DARK);

    // M12 slice 2: sun glints on the open water — no sun is visible in-level, so a
    // uniform sparse set (no glitter column): small broken near-white dashes
    // shimmering per frame in draw(). Same exclusion envelope as the old sway
    // dashes: never over the board, the fringe, the cliff/liseré or the deck
    // (drawn per-frame AFTER the baked bg, so they must not paint over the
    // borders).
    this.waterGlints = [];
    var rngG = make_rng(seed ^ 0x6a17);
    gen_ambient_glints(rngG, 0, 2, RENDER_W, deckTop - 2, 5, 0.06,
        { x0: bx - 4, y0: by - 4, x1: bx + bw + 4, y1: by + bh + 13 },
        this.waterGlints);

    this.bg = bg;
    this.clouds = [];   // no sky strip in-level: no sun, no clouds
};

// M12 slice 5: bakes the procedural grass field once per map into a board-sized
// offscreen canvas (this.grassField), blitted as the flat ground layer at the
// top of redraw_board (render-board.js) — the autotile grass blobs paint only
// their rims toward walls/cut over it. Skipped on menu screens (same
// condition as build_bg). Deterministic per map seed: a given map always
// grows the same field (poof/STOP retry, URL #seed), a new seed (reroll, next
// attempt) bakes a fresh one.
Renderer.prototype.build_grass_field = function() {
    if (this.menu_bg || !this.map) { this.grassField = null; return; }
    var map = this.map;
    var gf = document.createElement('canvas');
    gf.width = map.w * CELL;
    gf.height = map.h * CELL;
    var c = gf.getContext('2d');
    c.imageSmoothingEnabled = false;
    bake_grass_field(c, make_rng((map.seed >>> 0) ^ 0x6a55), 0, 0, gf.width, gf.height);
    this.grassField = gf;
};

