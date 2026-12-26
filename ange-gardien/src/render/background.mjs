import {
    Renderer, RENDER_W, RENDER_H, SKY_H, BOARD_OX, BOARD_OY, CELL,
    W_BASE, W_DEEP, W_CREST, W_CREST_HI
} from './renderer.mjs';
import {
    bake_grass_field, bake_meadow_field,
    MEADOW_HILL_A, MEADOW_HILL_B, MEADOW_SEED
} from './grass.mjs';
import { make_rng } from '../core/engine.mjs';


const CLOUD_SPRITES = ['cloud-1', 'cloud-2', 'cloud-1-f2', 'cloud-2-f2'];

// Horizontal bleed (px) baked into the menu background on each side. The menu
// bg is (RENDER_W + 2*MENU_BG_BLEED) wide; draw_menu_screen center-crops the
// middle RENDER_W and the bleed absorbs the push-transition sway so no edge
// is ever exposed — no edge-column stretching. BLEED/RENDER_W = 32/544 ≈ 5.9%
// > PARALLAX_FRAC = 5%, so the bleed always covers the maximum sway at any
// viewport size (cover scale >= W/RENDER_W guarantees BLEED*scale >= sway).
const MENU_BG_BLEED = 32;


// Bakes the calm pond texture into the rect (x0,y0,w,h): flat base + loose
// horizontal ripple rows — dashes of 2-5px with 1-4px gaps, 25% with a darker
// trough dash 1px below. Rows every 2-5px, each dash jittered ±1px VERTICALLY
// and runs broken after 2-4 dashes by a wider gap, so no continuous ruled
// lines form (aligned rows read as a grid). Deterministic per rng. Pure
// apart from the 2d-context calls.
export function bake_pond_water(c, rng, x0, y0, w, h) {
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

export function gen_glitter_column(rng, cx, yTop, yBot, halfwTop, halfwBot, out) {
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

export function gen_ambient_glints(rng, x0, y0, x1, y1, step, density, excl, out) {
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

Renderer.prototype.build_bg = function() {
    var menu = this.menu_bg || !this.map;
    if (!menu) { this.build_island_bg(); return; }
    var intro = this.screen_name === 'intro';
    // Single seed expression (was copy-pasted three times).
    var seed = this.map ? ((this.map.seed >>> 0) ^ 0x9e3779b9) : 0x51ab1e;
    var cloudRng;

    // Bake the narrow RENDER_W-wide bg first — its bake is golden-pinned by
    // tests/test-intro.js and its center crop is what users see on menus.
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;

    if (intro) {
        bake_sky_strip(c, null, MEADOW_HILL_A, MEADOW_HILL_B, false);
        bake_meadow_field(c, make_rng(MEADOW_SEED), 0, SKY_H, RENDER_W, RENDER_H - SKY_H);
        this.waterGlints = [];
        cloudRng = make_rng(INTRO_CLOUD_SEED);
        this.bg = bg;
        this.menuBg = null;
    } else {
        var rng = make_rng(seed);
        bake_pond_water(c, rng, 0, 0, RENDER_W, RENDER_H);
        bake_sky_strip(c, '#2f6ea8', null, null, true);
        this.waterGlints = [];
        var rngG = make_rng(seed ^ 0x6a17);
        gen_glitter_column(rngG, RENDER_W - 16, SKY_H + 2, RENDER_H - 1, 4, 34, this.waterGlints);
        gen_ambient_glints(rngG, 0, SKY_H, RENDER_W, RENDER_H, 6, 0.04, null, this.waterGlints);
        cloudRng = rng;

        // Wide menuBg: blit the narrow bg (baked above, golden-pinned) into
        // the center, then bake ONLY the bleed strips. The center is
        // pixel-identical to the old narrow bg — no re-randomization.
        // bake_sky_strip takes a world-x offset so bleed-strip hills continue
        // the center's silhouette seamlessly across the seam.
        var menuW = RENDER_W + 2 * MENU_BG_BLEED;
        var menuBg = document.createElement('canvas');
        menuBg.width = menuW; menuBg.height = RENDER_H;
        var mc = menuBg.getContext('2d');
        mc.imageSmoothingEnabled = false;

        // Center: exact blit of the narrow bg (preserves the golden-pinned bake).
        mc.drawImage(bg, MENU_BG_BLEED, 0);

        // Bleed strips: pond water with a derived seed, sky with world-x offset
        // so hills continue the center's pattern. Left bleed is world-x
        // [-BLEED, 0), right bleed is [RENDER_W, RENDER_W+BLEED).
        var bleedRng = make_rng(seed ^ 0xB1eed);
        // Left bleed: bake to a strip canvas, then blit (bake_pond_water and
        // bake_sky_strip draw at x0=0 in their own coordinate space).
        var leftStrip = document.createElement('canvas');
        leftStrip.width = MENU_BG_BLEED; leftStrip.height = RENDER_H;
        var lc = leftStrip.getContext('2d');
        lc.imageSmoothingEnabled = false;
        bake_pond_water(lc, bleedRng, 0, 0, MENU_BG_BLEED, RENDER_H);
        bake_sky_strip(lc, '#2f6ea8', null, null, true, MENU_BG_BLEED, -MENU_BG_BLEED);
        mc.drawImage(leftStrip, 0, 0);

        var rightStrip = document.createElement('canvas');
        rightStrip.width = MENU_BG_BLEED; rightStrip.height = RENDER_H;
        var rc = rightStrip.getContext('2d');
        rc.imageSmoothingEnabled = false;
        bake_pond_water(rc, bleedRng, 0, 0, MENU_BG_BLEED, RENDER_H);
        bake_sky_strip(rc, '#2f6ea8', null, null, true, MENU_BG_BLEED, RENDER_W);
        mc.drawImage(rightStrip, MENU_BG_BLEED + RENDER_W, 0);

        this.menuBg = menuBg;
        this.bg = bg; // kept for the golden-pin test; not drawn on menus (menuBg is)
    }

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
    var x, y, i;

    var rng = make_rng(seed);
    bake_pond_water(c, rng, 0, 0, RENDER_W, RENDER_H);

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

    this.waterGlints = [];
    var rngG = make_rng(seed ^ 0x6a17);
    gen_ambient_glints(rngG, 0, 2, RENDER_W, RENDER_H - 2, 5, 0.06,
        { x0: bx - 4, y0: by - 4, x1: bx + bw + 4, y1: by + bh + 13 },
        this.waterGlints);

    this.bg = bg;
    this.menuBg = null; // game screen: no menu bg needed
    this.clouds = [];
};

// Menu screen background: cover-scale blit of the (wider) menu bg with
// center-crop, plus live sky and water glints. Lives here with MENU_BG_BLEED
// and the menuBg bake — the constant and its only consumer share one file.
// The bleed absorbs the push-transition sway so no edge is ever exposed.
Renderer.prototype.draw_menu_screen = function(ctx, dt, sway) {
    var baseScale = this.dpr / this.renderScale;
    var W = this.viewW, H = this.viewH;
    var bg = this.menuBg || this.bg;

    ctx.save();
    if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }

    if (bg && ctx.drawImage) {
        var bleed = Math.max(0, (bg.width - RENDER_W) / 2);
        var scaleX = W / RENDER_W;
        var scaleY = H / RENDER_H;
        var scale = Math.max(scaleX, scaleY);
        // Position the visible center-RENDER_W area right-aligned (as the
        // original RENDER_W-wide bg was), plus the sway. The bleed extends
        // bleed*scale px beyond each side; since cover scale >= W/RENDER_W,
        // bleed*scale >= (MENU_BG_BLEED/RENDER_W)*W > PARALLAX_FRAC*W, so the
        // bleed always covers the maximum clamped sway — no edge is exposed.
        var offsetX = W - (bleed + RENDER_W) * scale;
        ctx.save();
        if (ctx.translate) { ctx.translate(offsetX + (sway || 0), 0); }
        if (ctx.scale) { ctx.scale(scale, scale); }
        ctx.drawImage(bg, 0, 0);

        // Sky and glints are positioned in the visible RENDER_W-wide space;
        // translate by the bleed to align them with the bg's center crop.
        if (bleed && ctx.translate) { ctx.translate(bleed, 0); }
        this.draw_water_glints(ctx);
        this.draw_sky(ctx);

        ctx.restore();
    }

    ctx.restore();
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


export { CLOUD_SPRITES, INTRO_CLOUD_SEED, MENU_BG_BLEED };
