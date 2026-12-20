/* ange-gardien-render-bg.js — renderer module: the static background layers
   (build_bg: menu water + sky-horizon strip; build_island_bg: in-level island
   water, grass fringe, south cliff, HUD deck band). Baked once per map into an
   offscreen canvas; the per-frame animation (shimmer, wave dashes, clouds)
   lives in draw() (ange-gardien-render.js).
   Loaded after ange-gardien-render.js, in the same shared global scope.
   Not loaded by the gjs tests. */

/* ---------- static layers ---------- */

Renderer.prototype.build_bg = function() {
    // M9: menu screens keep the sky-horizon + open water (sun, clouds, shimmer).
    // In-level screens get the island background instead (build_island_bg):
    // water on all sides, granular grass fringe, south dirt cliff + liseré.
    var menu = this.menu_bg || !this.map;
    if (!menu) { this.build_island_bg(); return; }
    var rng = make_rng(this.map ? ((this.map.seed >>> 0) ^ 0x9e3779b9) : 0x51ab1e);
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;
    // water (the pond) with deterministic wave speckles on an 8 px period
    c.fillStyle = '#3f8fd2';
    c.fillRect(0, 0, RENDER_W, RENDER_H);
    for (var y = 0; y < RENDER_H; y += 8) {
        for (var x = 0; x < RENDER_W; x += 8) {
            if (rng() < 0.55) {
                c.fillStyle = rng() < 0.5 ? '#5aa8e0' : '#6cbce8';
                c.fillRect(x + 1 + ((rng() * 5) | 0), y + 1 + ((rng() * 5) | 0), 3, 1);
            }
        }
    }
    // sky-horizon strip: 3 flat bands + hills silhouette + dark horizon line
    c.fillStyle = '#6ec1f0'; c.fillRect(0, 0, RENDER_W, 11);
    c.fillStyle = '#9fdcf9'; c.fillRect(0, 11, RENDER_W, 10);
    c.fillStyle = '#cfefff'; c.fillRect(0, 21, RENDER_W, SKY_H - 21);
    for (x = 0; x < RENDER_W; x++) {
        var h = 3 + Math.round(3 * Math.sin(x / 34)) + Math.round(2 * Math.sin(x / 13 + 2));
        c.fillStyle = (x % 64 < 32) ? '#5aa84f' : '#6cbf5e';
        c.fillRect(x, SKY_H - h, 1, h);
    }
    c.fillStyle = '#2f6ea8'; c.fillRect(0, SKY_H - 1, RENDER_W, 1); // horizon line
    // M9: 2-frame water shimmer — a second speckle set drawn per-frame on
    // alternate ticks (menu screens: open water everywhere below the sky)
    this.shimmer = [];
    for (y = SKY_H; y < RENDER_H; y += 8) {
        for (x = 0; x < RENDER_W; x += 8) {
            if (rng() < 0.3) { this.shimmer.push({ x: x + 1 + ((rng() * 5) | 0), y: y + 1 + ((rng() * 5) | 0) }); }
        }
    }
    this.bg = bg;
    // sun + clouds live in the sky strip, drawn per frame from the atlas in draw()
    this.clouds = [];
    for (var i = 0; i < 3; i++) {
        this.clouds.push({
            sprite: i % 2 === 0 ? 'cloud-1' : 'cloud-2',
            x: rng() * RENDER_W,
            y: 3 + rng() * (SKY_H - 14),
            speed: 4 + rng() * 7
        });
    }
    this.waterDashes = [];
};

// In-level island background (review 2026-12-21, owner-approved proposal):
// water on all four sides (no sky strip), granular grass fringe sticking out
// on the north/west/east edges (cut-grass-tile style: thousands of small
// blades — rapid per-pixel depth variation, speckled tones), and on the south
// the island's earth sticking into the water: grass lip, dirt strata, dark
// bottom edge, thin light liseré marking the water frontier, grass hanging
// over the dirt. Water = variant A « ondulations lentes »: calm base with
// sparse swell dashes + a deeper band near the deck; the swaying dashes are
// generated here and animated per-frame in draw() (smooth sinusoidal sway).
// Everything deterministic per map seed; all rects integer — pixel look.
Renderer.prototype.build_island_bg = function() {
    var map = this.map;
    var seed = (map.seed >>> 0) ^ 0x51ab1e;
    var W_BASE = '#3f8fd2', W_MID = '#5aa8e0', W_HI = '#6cbce8';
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

    // water base + static pattern (sparse long swell dashes + deeper band)
    var rng = make_rng(seed);
    c.fillStyle = W_BASE;
    c.fillRect(0, 0, RENDER_W, RENDER_H);
    for (y = 8; y < deckTop; y += 16) {
        for (x = (y % 32); x < RENDER_W; x += 24) {
            if (rng() < 0.5) {
                c.fillStyle = W_MID;
                c.fillRect(x + ((rng() * 8) | 0), y + ((rng() * 3) | 0), 5, 1);
            }
        }
    }
    c.fillStyle = '#3584c8';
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
    // ONE continuous wooden plank (owner decision 2026-12-20, "fine straight
    // grain" walnut — the design samples were throwaway prototypes, now
    // deleted; this baked implementation is the single source of truth):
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

    // swaying wave dashes for the per-frame smooth animation. Generated over
    // the full frame like the approved prototype, keeping only those whose
    // sway envelope (±2 px x, ±1 px y) stays in open water — never over the
    // board, the fringe, the cliff/liseré or the deck (they are drawn per-frame
    // AFTER the baked bg, so they must not paint over the borders).
    this.waterDashes = [];
    var rngW = make_rng(seed ^ 0x777);
    var ex0 = bx - 4, ey0 = by - 4, ex1 = bx + bw + 4, ey1 = by + bh + 13;
    for (i = 0; i < 70; i++) {
        var wx = (rngW() * RENDER_W) | 0;
        var wy = 2 + ((rngW() * (deckTop - 6)) | 0);
        var wlen = 4 + ((rngW() * 3) | 0);
        var wph = rngW() * 6.28;
        var wcol = rngW() < 0.5 ? W_HI : W_MID;
        if (wx - 2 < 0 || wx + wlen + 2 > RENDER_W || wy - 1 < 0 || wy + 1 > deckTop) { continue; }
        if (wx + wlen + 2 > ex0 && wx - 2 < ex1 && wy + 1 > ey0 && wy - 1 < ey1) { continue; }
        this.waterDashes.push({ x: wx, y: wy, len: wlen, ph: wph, col: wcol });
    }

    this.bg = bg;
    this.clouds = [];   // no sky strip in-level: no sun, no clouds, no shimmer
    this.shimmer = [];
};

