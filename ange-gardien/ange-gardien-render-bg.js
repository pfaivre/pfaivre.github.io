
var CLOUD_SPRITES = ['cloud-1', 'cloud-2', 'cloud-1-f2', 'cloud-2-f2'];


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
            var wlen = 2 + ((rng() * 4) | 0);
            if (x + wlen > x0 + w) { break; }
            if (rng() < 0.8) {
                var yy = y + ((rng() * 3) | 0) - 1;
                c.fillStyle = rng() < 0.75 ? W_CREST : W_CREST_HI;
                c.fillRect(x, yy, wlen, 1);
                if (rng() < 0.25 && yy + 1 < y0 + h) {
                    c.fillStyle = W_DEEP;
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


function bake_sky_strip(c, horizon, hillA, hillB, spill) {
    hillA = hillA || '#5aa84f';
    hillB = hillB || '#6cbf5e';
    c.fillStyle = '#6ec1f0'; c.fillRect(0, 0, RENDER_W, 11);
    c.fillStyle = '#9fdcf9'; c.fillRect(0, 11, RENDER_W, 10);
    c.fillStyle = '#cfefff'; c.fillRect(0, 21, RENDER_W, SKY_H - 21);
    for (var x = 0; x < RENDER_W; x++) {
        var h = 3 + Math.round(3 * Math.sin(x / 34)) + Math.round(2 * Math.sin(x / 13 + 2));
        if (spill === false && h <= 0) { continue; }
        c.fillStyle = (x % 64 < 32) ? hillA : hillB;
        c.fillRect(x, SKY_H - h, 1, h);
    }
    if (horizon) { c.fillStyle = horizon; c.fillRect(0, SKY_H - 1, RENDER_W, 1); }
}

var INTRO_CLOUD_SEED = 0x51ab1e;

Renderer.prototype.build_bg = function() {
    var menu = this.menu_bg || !this.map;
    if (!menu) { this.build_island_bg(); return; }
    var intro = this.screen_name === 'intro';
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;
    var cloudRng;
    if (intro) {
        bake_sky_strip(c, null, MEADOW_HILL_A, MEADOW_HILL_B, false);
        bake_meadow_field(c, make_rng(MEADOW_SEED), 0, SKY_H, RENDER_W, RENDER_H - SKY_H);
        this.waterGlints = [];
        cloudRng = make_rng(INTRO_CLOUD_SEED);
    } else {
        var rng = make_rng(this.map ? ((this.map.seed >>> 0) ^ 0x9e3779b9) : 0x51ab1e);
        bake_pond_water(c, rng, 0, 0, RENDER_W, RENDER_H);
        bake_sky_strip(c, '#2f6ea8', null, null, true);
        this.waterGlints = [];
        var rngG = make_rng((this.map ? ((this.map.seed >>> 0) ^ 0x9e3779b9) : 0x51ab1e) ^ 0x6a17);
        gen_glitter_column(rngG, RENDER_W - 16, SKY_H + 2, RENDER_H - 1, 4, 34, this.waterGlints);
        gen_ambient_glints(rngG, 0, SKY_H, RENDER_W, RENDER_H, 6, 0.04, null, this.waterGlints);
        cloudRng = rng;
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

    var rng = make_rng(seed);
    bake_pond_water(c, rng, 0, 0, RENDER_W, RENDER_H);
    c.fillStyle = W_DEEP;
    c.fillRect(0, deckTop, RENDER_W, 16);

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
        c.fillStyle = '#d8f3ff'; c.fillRect(xS, cliffTop + depth, 1, 1);
        var dS = profS[x];
        for (var rS = 1; rS <= dS; rS++) {
            c.fillStyle = fringePixel(rngB, rS === dS);
            c.fillRect(xS, cliffTop + 2 + rS, 1, 1);
        }
    }

    var dy0 = deckTop + 16;
    var rngD = make_rng(seed ^ 0xd3c4);
    function wset(wpx, wpy, col) { c.fillStyle = col; c.fillRect(wpx, dy0 + wpy, 1, 1); }
    function wfill(wpx, wpy, ww, wh, col) { c.fillStyle = col; c.fillRect(wpx, dy0 + wpy, ww, wh); }
    wfill(0, 0, RENDER_W, 16, D_MID);
    for (var wpy = 1; wpy < 15; wpy++) {
        for (var wpx = 0; wpx < RENDER_W; wpx++) {
            var tv = Math.sin(wpx / 70 + wpy * 0.15) + 0.5 * Math.sin(wpx / 23 + 1.7);
            if (tv > 0.9 && rngD() < 0.35) { wset(wpx, wpy, '#7d5c3c'); }
            else if (tv < -0.9 && rngD() < 0.35) { wset(wpx, wpy, '#775638'); }
        }
    }
    for (i = 0; i < 4; i++) {
        var stY = 2 + ((rngD() * 12) | 0), stX = (rngD() * 200) | 0;
        var stLen = 100 + ((rngD() * 200) | 0), stH = 1 + ((rngD() * 2) | 0);
        wfill(stX, stY, Math.min(stLen, RENDER_W - stX), stH, '#846240');
    }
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
    for (i = 0; i < 260; i++) {
        var spX = (rngD() * RENDER_W) | 0, spY = 1 + ((rngD() * 14) | 0);
        var spC = rngD() < 0.5 ? '#6b4c30' : (rngD() < 0.5 ? D_LIT : D_HI);
        wset(spX, spY, spC);
    }
    var knX = 130 + ((rngD() * 280) | 0), knY = 4 + ((rngD() * 8) | 0);
    for (var knDy = -1; knDy <= 1; knDy++) {
        for (var knDx = -2; knDx <= 2; knDx++) {
            var knD = (knDx * knDx) / 4 + knDy * knDy;
            if (knD <= 1) { wset(knX + knDx, knY + knDy, knD < 0.45 ? '#3a281a' : '#5f4228'); }
        }
    }
    wfill(0, 0, RENDER_W, 1, D_DARK);
    wfill(0, 15, RENDER_W, 1, D_DARK);

    this.waterGlints = [];
    var rngG = make_rng(seed ^ 0x6a17);
    gen_ambient_glints(rngG, 0, 2, RENDER_W, deckTop - 2, 5, 0.06,
        { x0: bx - 4, y0: by - 4, x1: bx + bw + 4, y1: by + bh + 13 },
        this.waterGlints);

    this.bg = bg;
    this.clouds = [];
};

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

