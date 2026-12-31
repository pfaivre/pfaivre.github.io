import { Renderer, CELL } from './renderer.mjs';
import { font_metrics, text_shadow_style } from './text.mjs';
import { AGLayout } from '../ui/layout.mjs';
import { autotile_cell_mask, autotile_sprite_name } from '../core/autotile.mjs';
import { bake_grass_field, GRASS_BASE } from './grass.mjs';
import {
    CELL_CUT_GRASS, CELL_EMPTY, CELL_WALL, CELL_WALL_DOWN, make_rng
} from '../core/engine.mjs';



const WOOD_TEXTURE_PALETTE = {
    outer: '#2e2118', frame: '#5f4326', base: '#a97f52',
    light: '#bb9160', hi: '#caa36f', dark: '#8a6240', deep: '#6f4c30'
};
const WOOD_TEXTURE_CACHE_MAX = 24;
const SEASONAL_BUTTON_FACE_CACHE_MAX = 32;
const SEASONAL_BUTTON_DEVICE_FACE_CACHE_MAX = 16;
const SEASONAL_BUTTON_DEVICE_POSITION_CACHE_MAX = 64;
const SEASONAL_BUTTON_CACHE_MAX_DIMENSION = 2048;
const SEASONAL_BUTTON_CACHE_MAX_PIXELS = 131072;

// Softened chrome corners: every procedural UI frame — buttons, panels,
// cards, checkboxes, the guide preview frame — leaves its corner pixels
// unpainted so the background shows through, a small radius on the uniform
// pixel grid (SPEC §7.1). UI_CORNER_R is in VIRTUAL pixels: one texel of the
// wood bake, upx(UI_CORNER_R) frame px in the frame-space draws. The helpers
// draw a plain SQUARE r×r corner notch (no staircase), so fills, rings,
// overlays and the wood bake stay consistent for any radius that fits the
// two-virtual-pixel border. One exception: the guide preview's final
// centered strokeRect repaints the inner half of a corner square when
// r * 2 > border, so the guide frame requires r * 2 <= border — true at the
// shipping radius 1 and enforced by the test pin (bumping UI_CORNER_R fails
// the suite before any guide corner is repainted). 1 is the shipping value
// and the only one pinned by tests. Sprite-drawn chrome (the game's deck
// slots) and the full-bleed bars stay square.
var UI_CORNER_R = 1;

// Snap a frame-px rect to the virtual grid (the wood face's dest rect):
// the origin rounds to the nearest grid line, the size to whole virtual
// pixels. s is the UI scale (frame px per virtual px).
function snap_rect(x, y, w, h, s) {
    return [Math.round(x / s) * s, Math.round(y / s) * s,
        Math.max(1, Math.round(w / s)) * s, Math.max(1, Math.round(h / s)) * s];
}

// Fill a rect minus its corner pixels: three DISJOINT rects (a full-height
// middle column and two side bands) whose union leaves the four r×r corner
// squares unpainted — disjoint so translucent fills (the disabled veil, the
// hover wash) are never double-painted in an overlap. The notch is a plain
// square (no staircase), which keeps fills, rings, overlays and the wood
// bake consistent at any radius. Rects too small to notch fall back to a
// plain fill. r is in frame px (upx(UI_CORNER_R) at the call sites) and
// stays within the two-virtual-pixel border thickness.
function fill_soft_rect(c, x, y, w, h, r) {
    if (r <= 0 || w <= 2 * r || h <= 2 * r) { c.fillRect(x, y, w, h); return; }
    c.fillRect(x + r, y, w - 2 * r, h);
    c.fillRect(x, y + r, r, h - 2 * r);
    c.fillRect(x + w - r, y + r, r, h - 2 * r);
}

// Ring of thickness t following the softened silhouette, as DISJOINT bands:
// top/bottom span between the corner squares, left/right span between the
// top/bottom bands, and (when r < t) four corner strips cover the remaining
// edge texels — no pairwise overlap, so a translucent ring is never
// double-composited. Degenerate rects fall back to a plain square ring (or
// a solid fill when even that does not fit).
function fill_soft_ring(c, x, y, w, h, t, r) {
    if (t <= 0 || w <= 0 || h <= 0) { return; }
    if (w <= 2 * t || h <= 2 * t) { c.fillRect(x, y, w, h); return; }
    if (r <= 0 || w <= 2 * r || h <= 2 * r) {
        c.fillRect(x, y, w, t);
        c.fillRect(x, y + h - t, w, t);
        c.fillRect(x, y + t, t, h - 2 * t);
        c.fillRect(x + w - t, y + t, t, h - 2 * t);
        return;
    }
    c.fillRect(x + r, y, w - 2 * r, t);
    c.fillRect(x + r, y + h - t, w - 2 * r, t);
    c.fillRect(x, y + t, t, h - 2 * t);
    c.fillRect(x + w - t, y + t, t, h - 2 * t);
    if (r < t) {
        c.fillRect(x, y + r, r, t - r);
        c.fillRect(x + w - r, y + r, r, t - r);
        c.fillRect(x, y + h - t, r, t - r);
        c.fillRect(x + w - r, y + h - t, r, t - r);
    }
}

// Run fn with ctx.globalAlpha temporarily set to alpha * current, then
// restore. Uses try/finally so alpha is always restored even on exception.
export function with_alpha(ctx, alpha, fn) {
    var saved = ctx.globalAlpha;
    ctx.globalAlpha = saved * alpha;
    try {
        fn();
    } finally {
        ctx.globalAlpha = saved;
    }
}

// --- Seasonal button details (v59) ---
// Additive decorations drawn on top of the wood face, keyed by the level's
// environment theme. No color tinting — the wood grain stays untouched.

var SNOW_SEED_XOR = 0x5EED;
var SNOW_BODY = '#e4f0f8';
var SNOW_HIGHLIGHT = '#ffffff';
var SNOW_SHADOW_TONES = ['#dcebf5', '#c2d8e6', '#a8c4d8'];
var SNOW_CAST_SHADOW_TONES = ['rgba(0,0,0,0.40)', 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0.05)'];
var SNOW_OVERHANG_VPX = 3;
var SNOW_SIDE_OVERHANG_VPX = 1;
var SNOW_CAP_BASE_VPX = 6;
var SNOW_WAVE_AMP_VPX = 2;
var SNOW_MIN_COL_H_VPX = 3;
var SNOW_CORNER_RADIUS_VPX = 3;
var SNOW_DRIP_W_VPX = 2;
var SNOW_DRIP_H_VPX = 3;
// Lowest seasonal ink below the button top: the deepest column bottom sits
// at cap 6 + wave 2 + overhang 3 - overhang 3 = 8 vpX, plus 4 cast-shadow
// rows (or a 3-vpX drip) -> 12 vpX. Used to bound seasonal detail composites.
var SNOW_PAD_BOTTOM_VPX = 12;

var LEAF_SEED_XOR = 0xA07;
var LEAF_BODY_COLORS = ['#c25e22', '#d97e2e', '#eba24a'];
var LEAF_DARK_COLORS = ['#8f3f1c', '#a05a1e', '#c97e2e'];
var LEAF_SIZE_VPX = 8;
var LEAF_MARGIN_VPX = 8;
var LEAF_COUNT = 3;
var LEAF_OVAL_ROWS = [2, 4, 6, 8, 8, 6, 4, 2];
var LEAF_OVAL_OFFSETS = [3, 2, 1, 0, 0, 1, 2, 3];
var LEAF_CENTER = 3.5;

// Winter: snow cap overhanging the button top, 1 virtual px wider than the
// button on each side (covers the side borders). Rounded top corners
// (staircase), wavy bottom edge, 3-tone self-shadow, and a cast shadow on
// the wood that follows the snow's contour. ALL geometry is computed in
// VIRTUAL pixels and scaled by u1 at draw time, so every edge lands on the
// uniform pixel grid at any UI scale (SPEC §7.1) — rounding random offsets
// in frame px would put columns, drips and leaves half a virtual pixel off
// the grid at S > 1. fw/fh arrive snapped to the grid (snap_rect).
// Single pass: each column is computed and drawn in one iteration.
function draw_winter_snow_cap(c, fx, fy, fw, fh, u1, seed) {
    var rng = make_rng((seed || 0) ^ SNOW_SEED_XOR);
    var fwV = Math.round(fw / u1);
    var innerW = fwV + 2 * SNOW_SIDE_OVERHANG_VPX; // virtual px
    var snowX = fx - SNOW_SIDE_OVERHANG_VPX * u1;
    var snowTop = fy - SNOW_OVERHANG_VPX * u1;

    for (var col = 0; col < innerW; col++) {
        var colX = snowX + col * u1;
        var t = col / innerW;
        var wave = Math.sin(t * Math.PI * 3 + seed) * 0.5
                 + Math.sin(t * Math.PI * 7 + seed * 2.3) * 0.3;
        var colHV = SNOW_CAP_BASE_VPX + Math.round(wave * SNOW_WAVE_AMP_VPX);
        if (colHV < SNOW_MIN_COL_H_VPX) { colHV = SNOW_MIN_COL_H_VPX; }
        var edgeDist = Math.min(col, innerW - 1 - col);
        var topOffsetV = edgeDist < SNOW_CORNER_RADIUS_VPX ? SNOW_CORNER_RADIUS_VPX - edgeDist : 0;
        var colTop = snowTop + topOffsetV * u1;
        var colBottom = snowTop + (colHV + SNOW_OVERHANG_VPX) * u1;
        var colHeight = colBottom - colTop;
        if (colHeight <= 0) { continue; }

        // Cast shadow on the wood, following the snow's bottom curve.
        for (var s = 0; s < SNOW_CAST_SHADOW_TONES.length; s++) {
            c.fillStyle = SNOW_CAST_SHADOW_TONES[s];
            c.fillRect(colX, colBottom + s * u1, u1, u1);
        }
        // Snow body.
        c.fillStyle = SNOW_BODY;
        c.fillRect(colX, colTop, u1, colHeight);
        // Self-shadow: 3-tone gradient at the bottom for volume.
        for (var sh = 0; sh < SNOW_SHADOW_TONES.length; sh++) {
            c.fillStyle = SNOW_SHADOW_TONES[sh];
            c.fillRect(colX, colBottom - (SNOW_SHADOW_TONES.length - sh) * u1, u1, u1);
        }
        // Bright highlight on the top row.
        c.fillStyle = SNOW_HIGHLIGHT;
        c.fillRect(colX, colTop, u1, u1);
    }

    // Snow drips at seed-random positions along the bottom edge. Tiny
    // buttons (narrower than a drip) skip the drips rather than drawing
    // them at negative offsets.
    var dripRangeV = innerW - SNOW_DRIP_W_VPX;
    if (dripRangeV > 0) {
        c.fillStyle = SNOW_SHADOW_TONES[0];
        var dripY = fy + (SNOW_CAP_BASE_VPX + SNOW_WAVE_AMP_VPX) * u1;
        var drip1X = snowX + Math.floor(rng() * dripRangeV) * u1;
        var drip2X = snowX + Math.floor(rng() * dripRangeV) * u1;
        c.fillRect(drip1X, dripY, SNOW_DRIP_W_VPX * u1, SNOW_DRIP_H_VPX * u1);
        c.fillRect(drip2X, dripY, SNOW_DRIP_W_VPX * u1, SNOW_DRIP_H_VPX * u1);
    }
}

// Build the base leaf shape (pointing up) as a list of [x, y, isDark]
// in an 8x8 virtual-pixel grid. Pointy oval body + center seam + stem.
function build_leaf_base_pixels() {
    var pixels = [];
    for (var row = 0; row < LEAF_SIZE_VPX; row++) {
        for (var k = 0; k < LEAF_OVAL_ROWS[row]; k++) {
            pixels.push([LEAF_OVAL_OFFSETS[row] + k, row, false]);
        }
    }
    for (var sy = 1; sy <= 6; sy++) { pixels.push([3, sy, true]); }
    pixels.push([3, 7, true]);
    return pixels;
}

// Autumn: three pointy-oval leaves, each rotated over 360° at a seed-random
// angle. Rotation is mathematical nearest-neighbor on pixel coordinates,
// preserving the exact pixel grid — no canvas transforms, no anti-aliasing.
// Positions are picked in VIRTUAL pixels (scaled by u1 at draw time) so
// leaves stay on the uniform pixel grid at any UI scale (SPEC §7.1), and
// buttons too small for the margin + leaf size get no leaves instead of
// leaves spilling outside the button into neighboring UI.
function draw_autumn_leaves(c, fx, fy, fw, fh, u1, seed) {
    var rng = make_rng((seed || 0) ^ LEAF_SEED_XOR);
    var fwV = Math.round(fw / u1), fhV = Math.round(fh / u1);
    var rangeX = fwV - 2 * LEAF_MARGIN_VPX - LEAF_SIZE_VPX;
    var rangeY = fhV - 2 * LEAF_MARGIN_VPX - LEAF_SIZE_VPX;
    if (rangeX <= 0 || rangeY <= 0) { return; }
    var basePixels = build_leaf_base_pixels();

    for (var i = 0; i < LEAF_COUNT; i++) {
        var lx = fx + (LEAF_MARGIN_VPX + Math.floor(rng() * rangeX)) * u1;
        var ly = fy + (LEAF_MARGIN_VPX + Math.floor(rng() * rangeY)) * u1;
        var rad = rng() * 360 * Math.PI / 180;
        var cosA = Math.cos(rad), sinA = Math.sin(rad);
        var body = LEAF_BODY_COLORS[i % LEAF_BODY_COLORS.length];
        var dark = LEAF_DARK_COLORS[i % LEAF_DARK_COLORS.length];
        for (var p = 0; p < basePixels.length; p++) {
            var dx = basePixels[p][0] - LEAF_CENTER;
            var dy = basePixels[p][1] - LEAF_CENTER;
            var rx = Math.round(LEAF_CENTER + dx * cosA - dy * sinA);
            var ry = Math.round(LEAF_CENTER + dx * sinA + dy * cosA);
            if (rx < 0 || rx >= LEAF_SIZE_VPX || ry < 0 || ry >= LEAF_SIZE_VPX) { continue; }
            c.fillStyle = basePixels[p][2] ? dark : body;
            c.fillRect(lx + rx * u1, ly + ry * u1, u1, u1);
        }
    }
}

// Dispatcher: meadow gets nothing, winter gets snow, autumn gets leaves.
// u1 is the frame px per virtual px (Renderer.upx(1)); fw/fh are frame px
// snapped to the virtual grid.
function draw_seasonal_button_details(c, fx, fy, fw, fh, theme, u1, seed) {
    if (theme === 'winter') {
        draw_winter_snow_cap(c, fx, fy, fw, fh, u1, seed);
    } else if (theme === 'autumn') {
        draw_autumn_leaves(c, fx, fy, fw, fh, u1, seed);
    }
}

export function bake_wood_texture(c, rng, w, h) {
    var P = WOOD_TEXTURE_PALETTE;
    function fill(x, y, ww, hh, col) {
        c.fillStyle = col;
        c.fillRect(x, y, ww, hh);
    }
    function set(x, y, col) { fill(x, y, 1, 1, col); }
    var x, y, i, k;
    fill(2, 2, w - 4, h - 4, P.base);
    for (y = 2; y < h - 2; y++) {
        for (x = 2; x < w - 2; x++) {
            var tone = Math.sin(x / 14 + y * 0.38) + 0.45 * Math.sin(x / 5.5 - y * 0.17);
            var r = rng();
            if (tone > 0.9 && r < 0.22) { set(x, y, P.light); }
            else if (tone < -0.9 && r < 0.22) { set(x, y, P.dark); }
        }
    }
    for (i = 0; i < 7; i++) {
        var gy = 4 + ((rng() * (h - 8)) | 0);
        var gx = 2 + ((rng() * 8) | 0);
        var col = rng() < 0.65 ? P.dark : P.light;
        while (gx < w - 2) {
            var len = 8 + ((rng() * 17) | 0);
            for (k = 0; k < len && gx + k < w - 2; k++) {
                if (rng() < 0.10) {
                    gy = Math.max(3, Math.min(h - 4, gy + (rng() < 0.5 ? -1 : 1)));
                }
                if (rng() < 0.88) { set(gx + k, gy, col); }
            }
            gx += len + 1 + ((rng() * 5) | 0);
        }
    }
    var speckles = (w * h / 100) | 0;
    for (i = 0; i < speckles; i++) {
        set(2 + ((rng() * (w - 4)) | 0), 2 + ((rng() * (h - 4)) | 0),
            rng() < 0.5 ? P.dark : P.light);
    }
    if (rng() < 0.65) {
        var kx = 8 + ((rng() * (w - 16)) | 0);
        var ky = 6 + ((rng() * (h - 12)) | 0);
        for (var dy = -2; dy <= 2; dy++) {
            for (var dx = -3; dx <= 3; dx++) {
                var d = (dx * dx) / 9 + (dy * dy) / 4;
                if (d <= 1) { set(kx + dx, ky + dy, d < 0.28 ? P.deep : (d < 0.62 ? P.dark : P.light)); }
            }
        }
    }
    fill(2, 2, w - 4, 1, P.hi);
    fill(2, 3, w - 4, 1, P.light);
    fill(2, h - 3, w - 4, 1, P.dark);
    fill(2, 2, 1, h - 4, P.light);
    fill(w - 3, 2, 1, h - 4, P.dark);
    fill(0, 0, w, 1, P.outer);
    fill(0, h - 1, w, 1, P.outer);
    fill(0, 1, 1, h - 2, P.outer);
    fill(w - 1, 1, 1, h - 2, P.outer);
    fill(1, 1, w - 2, 1, P.frame);
    fill(1, h - 2, w - 2, 1, P.frame);
    fill(1, 2, 1, h - 4, P.frame);
    fill(w - 2, 2, 1, h - 4, P.frame);
    // Softened corners: clear the four corner texels LAST, so no earlier
    // grain, speckle or knot mark can leak into them on tiny bakes (their
    // small-dimension ranges can reach the edges). The notch is the same
    // plain square the frame-space helpers draw. Tiny textures (w or h
    // <= 2 * UI_CORNER_R) keep square corners.
    var notch = (w > 2 * UI_CORNER_R && h > 2 * UI_CORNER_R) ? UI_CORNER_R : 0;
    if (notch > 0) {
        c.clearRect(0, 0, notch, notch);
        c.clearRect(w - notch, 0, notch, notch);
        c.clearRect(0, h - notch, notch, notch);
        c.clearRect(w - notch, h - notch, notch, notch);
    }
}

// Virtual-pixel wood (uniform pixel scaling backlog): the texture bakes at
// VIRTUAL resolution — one texel per UI pixel (uiLayout.scale frame px) — and
// draw_wood_face upscales it by that integer scale with nearest-neighbor
// sampling, so grain, speckles and knots are the same chunk size as the text
// and button borders drawn on top. The bake is a pure function of
// (baked w, baked h, seed), so the cache key needs no scale: two callers that
// want the same virtual-size texture share the entry. The dest rect snaps to
// the virtual grid; inputs already multiple of the scale (buttons, level
// cells) land exactly, others deviate by at most half a virtual pixel.
Renderer.prototype.wood_texture = function(w, h, seed) {
    if (!this._woodTextures) { this._woodTextures = {}; }
    seed = (seed === undefined ? 0 : seed) >>> 0;
    var s = this.uiLayout ? this.uiLayout.scale : 1;
    var bw = Math.max(1, Math.round(w / s)), bh = Math.max(1, Math.round(h / s));
    var key = bw + 'x' + bh + ':' + seed;
    if (this._woodTextures[key]) { return this._woodTextures[key]; }
    if (Object.keys(this._woodTextures).length >= WOOD_TEXTURE_CACHE_MAX) { this._woodTextures = {}; }
    var cv = document.createElement('canvas');
    cv.width = bw; cv.height = bh;
    var c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    bake_wood_texture(c, make_rng(seed ^ 0x1eafb00b), bw, bh);
    this._woodTextures[key] = cv;
    return cv;
};

Renderer.prototype.draw_wood_face = function(x, y, w, h, hover, seed) {
    var s = this.uiLayout ? this.uiLayout.scale : 1;
    var R = snap_rect(x, y, w, h, s);
    var dx = R[0], dy = R[1], dw = R[2], dh = R[3];
    this.ctx.drawImage(this.wood_texture(dw, dh, seed), dx, dy, dw, dh);
    if (hover) {
        this.ctx.fillStyle = 'rgba(255,255,255,0.10)';
        fill_soft_rect(this.ctx, dx, dy, dw, dh, this.upx(UI_CORNER_R));
    }
};

Renderer.prototype.upx = function(n) {
    var s = this.uiLayout ? this.uiLayout.scale : 1;
    return Math.max(1, Math.round(n * s));
};

// Shared offscreen scratch for disabled-button composites: ONE canvas per
// renderer, grown on demand and cleared before each use, so disabled buttons
// never allocate a fresh canvas per frame. Drawing is synchronous within a
// single draw_button call, so the scratch cannot be re-entered. Returns the
// 2D context; the canvas itself is this._scratch (callers blit a sub-rect).
Renderer.prototype.scratch_ctx = function(w, h) {
    if (!this._scratch) { this._scratch = document.createElement('canvas'); }
    var cv = this._scratch;
    if (cv.width < w) { cv.width = w; }
    if (cv.height < h) { cv.height = h; }
    var c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, cv.width, cv.height);
    return c;
};

// Allocate a bounded seasonal canvas, returning null so the caller can keep
// the direct renderer on oversized viewports or allocation failure.
function seasonal_button_canvas(w, h) {
    w = Math.ceil(w); h = Math.ceil(h);
    if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0 ||
            w > SEASONAL_BUTTON_CACHE_MAX_DIMENSION || h > SEASONAL_BUTTON_CACHE_MAX_DIMENSION ||
            w * h > SEASONAL_BUTTON_CACHE_MAX_PIXELS) { return null; }
    try {
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        if (typeof cv.getContext !== 'function') { return null; }
        var c = cv.getContext('2d');
        if (!c || typeof c.fillRect !== 'function') { return null; }
        return { canvas: cv, ctx: c };
    } catch (e) {
        return null;
    }
}

// Return null when no CTM is available, false for an unsupported CTM, and
// the matrix for an axis-aligned finite transform. Cache selection uses the
// actual CTM because menu transitions can move UI even at integer DPR.
function seasonal_button_transform(ctx) {
    if (!ctx || typeof ctx.getTransform !== 'function') { return null; }
    var m;
    try { m = ctx.getTransform(); } catch (e) { return false; }
    if (!m || m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0) ||
            !isFinite(m.a) || !isFinite(m.b) || !isFinite(m.c) ||
            !isFinite(m.d) || !isFinite(m.e) || !isFinite(m.f)) { return false; }
    return m;
}

function seasonal_button_simple_transform(m) {
    return !!m && m.a === 1 && m.d === 1 && m.b === 0 && m.c === 0 &&
        m.e === Math.round(m.e) && m.f === Math.round(m.f);
}

function seasonal_button_state_supported(ctx, disabled) {
    if (ctx.globalCompositeOperation !== undefined && ctx.globalCompositeOperation !== 'source-over') { return false; }
    if (ctx.filter !== undefined && ctx.filter !== 'none') { return false; }
    if (ctx.shadowBlur || ctx.shadowOffsetX || ctx.shadowOffsetY) { return false; }
    // Enabled direct artwork uses the main context's smoothing setting. The
    // disabled reference path already forces nearest-neighbor presentation.
    if (!disabled && ctx.imageSmoothingEnabled !== undefined && ctx.imageSmoothingEnabled !== false) { return false; }
    return true;
}

// Seasonal wood faces are position-independent: the caller supplies the
// snapped frame dimensions and presents the cached canvas at the current
// button origin. The frame-resolution bake keeps the existing wood and
// seasonal rasterization order, while the scale in the key prevents a resize
// from reusing artwork baked for another virtual-pixel grid. A scale change
// drops the old entries; entry, dimension, and pixel caps bound the cache.
// Artwork is baked at full opacity so enabled and disabled buttons can share
// it; the caller applies disabled alpha only when presenting the canvas.
Renderer.prototype.seasonal_button_face = function(fw, fh, theme, scale, u1, seed) {
    if (theme !== 'winter' && theme !== 'autumn') { return null; }
    if (typeof document === 'undefined' || !document.createElement) { return null; }
    var cache = this._seasonalButtonFaces;
    if (!cache || cache.scale !== scale) {
        cache = this._seasonalButtonFaces = { scale: scale, entries: {} };
    }
    var key = [fw, fh, theme, scale, u1, seed].join(',');
    var hit = cache.entries[key];
    if (hit) { return hit; }
    if (Object.keys(cache.entries).length >= SEASONAL_BUTTON_FACE_CACHE_MAX) {
        cache.entries = {};
    }
    var winter = theme === 'winter';
    var padX = winter ? u1 : 0;
    var padTop = winter ? this.upx(SNOW_OVERHANG_VPX * 2) : 0;
    var padBottom = winter ? this.upx(SNOW_PAD_BOTTOM_VPX) : 0;
    var w = Math.ceil(fw + 2 * padX), h = Math.ceil(fh + padTop + padBottom);
    var baked = seasonal_button_canvas(w, h);
    if (!baked || typeof baked.ctx.drawImage !== 'function') { return null; }
    var cv = baked.canvas, c = baked.ctx;
    c.imageSmoothingEnabled = false;
    var savedCtx = this.ctx;
    try {
        this.ctx = c;
        this.draw_wood_face(padX, padTop, fw, fh, false, seed);
        draw_seasonal_button_details(c, padX, padTop, fw, fh, theme, u1, seed);
    } catch (e) {
        return null;
    } finally {
        this.ctx = savedCtx;
    }
    var entry = { canvas: cv, padX: padX, padTop: padTop };
    cache.entries[key] = entry;
    return entry;
};

// Fractional backing stores and CTMs rasterize direct vector edges with a
// fractional device-pixel phase. Bake enabled seasonal details at that same
// phase and present them with an identity transform, so the cached bitmap is copied
// one-to-one rather than resampled a second time. Wood stays on the main
// context: pre-compositing its transparent corners would change their alpha.
// The integer part of the position is excluded from the key; only the phase
// affects the rasterization.
Renderer.prototype.seasonal_button_details_device = function(fw, fh, theme, scale, u1, seed, fx, fy, transform) {
    if (theme !== 'winter' && theme !== 'autumn') { return null; }
    if (typeof document === 'undefined' || !document.createElement) { return null; }
    var ctx = this.ctx;
    if (!ctx || typeof ctx.setTransform !== 'function' ||
            typeof ctx.save !== 'function' || typeof ctx.restore !== 'function' ||
            (!transform && typeof ctx.getTransform !== 'function')) { return null; }
    var m = transform;
    if (!m) { try { m = ctx.getTransform(); } catch (e) { return null; } }
    if (!m || m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0) ||
            !isFinite(m.a) || !isFinite(m.b) || !isFinite(m.c) ||
            !isFinite(m.d) || !isFinite(m.e) || !isFinite(m.f)) { return null; }
    var winter = theme === 'winter';
    // Winter ink spans fy - 3*u1 through fy + 12*u1; autumn leaves stay
    // inside the button. Crop the details layer to those actual bounds
    // instead of allocating a full-button transparent canvas.
    var padX = winter ? u1 : 0;
    var padTop = winter ? SNOW_OVERHANG_VPX * u1 : 0;
    var localX = fx - padX, localY = fy - padTop;
    var deviceX = m.a * localX + m.e, deviceY = m.d * localY + m.f;
    if (!isFinite(deviceX) || !isFinite(deviceY)) { return null; }
    var baseX = Math.floor(deviceX), baseY = Math.floor(deviceY);
    var phaseX = deviceX - baseX, phaseY = deviceY - baseY;
    var margin = 2;
    var w = Math.ceil(fw + 2 * padX);
    var h = winter ? Math.ceil((SNOW_OVERHANG_VPX + SNOW_PAD_BOTTOM_VPX) * u1) : Math.ceil(fh);
    var key = [fw, fh, theme, scale, u1, seed, m.a, m.d, phaseX, phaseY].join(',');
    var cache = this._seasonalButtonDeviceFaces;
    if (!cache || cache.scale !== scale) {
        cache = this._seasonalButtonDeviceFaces = { scale: scale, entries: {}, positions: {} };
    }
    if (!cache.positions) { cache.positions = {}; }
    // A moving button keeps the direct vector path. Besides avoiding a bake
    // for every intermediate scroll position, this leaves scrolling no slower
    // than the original renderer; the second settled frame uses the cache.
    var positionKey = [fw, fh, theme, scale, u1, seed].join(',');
    var previous = cache.positions[positionKey];
    if (!previous && Object.keys(cache.positions).length >= SEASONAL_BUTTON_DEVICE_POSITION_CACHE_MAX) {
        cache.positions = {};
    }
    var stable = !!previous && previous.x === fx && previous.y === fy &&
        previous.a === m.a && previous.d === m.d && previous.e === m.e && previous.f === m.f;
    cache.positions[positionKey] = { x: fx, y: fy, a: m.a, d: m.d, e: m.e, f: m.f };
    if (!stable) { return null; }
    var hit = cache.entries[key];
    if (!hit) {
        if (Object.keys(cache.entries).length >= SEASONAL_BUTTON_DEVICE_FACE_CACHE_MAX) {
            for (var oldKey in cache.entries) {
                delete cache.entries[oldKey];
                break;
            }
        }
        var cw = Math.max(1, Math.ceil(m.a * w + phaseX + margin * 2));
        var ch = Math.max(1, Math.ceil(m.d * h + phaseY + margin * 2));
        var baked = seasonal_button_canvas(cw, ch);
        if (!baked || typeof baked.ctx.setTransform !== 'function') { return null; }
        var cv = baked.canvas, c = baked.ctx;
        c.imageSmoothingEnabled = false;
        c.setTransform(m.a, 0, 0, m.d, margin + phaseX, margin + phaseY);
        try {
            draw_seasonal_button_details(c, padX, padTop, fw, fh, theme, u1, seed);
        } catch (e) {
            return null;
        }
        hit = { canvas: cv, margin: margin };
        cache.entries[key] = hit;
    }
    return { canvas: hit.canvas, margin: hit.margin, device: true,
        x: Math.floor(deviceX) - hit.margin, y: Math.floor(deviceY) - hit.margin };
};

var DISABLED_BUTTON_ALPHA = 0.35;
var DISABLED_LABEL_ALPHA = 0.45;

Renderer.prototype.draw_button = function(b) {
    var ctx = this.ctx;
    var x = Math.round(b.x), y = Math.round(b.y), w = Math.round(b.w), h = Math.round(b.h);
    var s = this.uiLayout ? this.uiLayout.scale : 1;
    var u2 = this.upx(2), u1 = this.upx(1), u3 = this.upx(3), u5 = this.upx(5);
    var uR = this.upx(UI_CORNER_R);
    var dy = b.pressed ? u1 : 0;
    var hover = b.hover && !b.disabled;
    var wood = b.wood && w >= 16 && h >= 12;
    // The rect the overlays must follow: wood faces snap to the virtual
    // grid (draw_wood_face re-snaps idempotently), flat faces draw at whole
    // frame px like their border.
    var fx = x, fy = y + dy, fw = w, fh = h;
    if (wood) {
        var R = snap_rect(x, y + dy, w, h, s);
        fx = R[0]; fy = R[1]; fw = R[2]; fh = R[3];
        var cachedFace = null;
        var cacheTransform = b.disabled ? null : seasonal_button_transform(ctx);
        var simpleTransform = seasonal_button_simple_transform(cacheTransform);
        // Unknown CTMs are not proof of identity: enabled buttons stay direct.
        var legacyTransform = b.disabled || simpleTransform;
        if ((b.theme === 'winter' || b.theme === 'autumn') && !hover &&
                b.wood_seed !== undefined && seasonal_button_state_supported(ctx, b.disabled) &&
                typeof ctx.drawImage === 'function' &&
                (b.disabled || ctx.globalAlpha === undefined || ctx.globalAlpha === 1)) {
            if (!b.disabled && cacheTransform && !simpleTransform) {
                cachedFace = this.seasonal_button_details_device(fw, fh, b.theme, s, u1,
                    b.wood_seed, fx, fy, cacheTransform);
            } else if (legacyTransform) {
                cachedFace = this.seasonal_button_face(fw, fh, b.theme, s, u1, b.wood_seed);
            }
        }
        if (cachedFace && cachedFace.device) {
            this.draw_wood_face(fx, fy, fw, fh, false, b.wood_seed);
            ctx.save();
            try {
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(cachedFace.canvas, cachedFace.x, cachedFace.y);
            } finally {
                ctx.restore();
            }
        } else if (cachedFace) {
            var faceW = cachedFace.canvas.width, faceH = cachedFace.canvas.height;
            var savedFaceSmoothing = ctx.imageSmoothingEnabled;
            ctx.imageSmoothingEnabled = false;
            if (b.disabled) {
                with_alpha(ctx, DISABLED_BUTTON_ALPHA, function() {
                    ctx.drawImage(cachedFace.canvas, 0, 0, faceW, faceH,
                        fx - cachedFace.padX, fy - cachedFace.padTop, faceW, faceH);
                });
            } else {
                ctx.drawImage(cachedFace.canvas, 0, 0, faceW, faceH,
                    fx - cachedFace.padX, fy - cachedFace.padTop, faceW, faceH);
            }
            ctx.imageSmoothingEnabled = savedFaceSmoothing;
        } else if (b.disabled) {
            // Uniform see-through for disabled wood buttons: draw the wood
            // face + seasonal details at FULL opacity into the shared
            // scratch canvas, then composite the whole thing once at reduced
            // alpha. Independent translucent draws would stack their alphas
            // (wood grain showing through the snow cap). The scratch is
            // padded for the snow's side overhang, top overhang and the
            // cast shadow / drips below the button.
            var winter = b.theme === 'winter';
            var padX = winter ? u1 : 0;
            var padTop = winter ? this.upx(SNOW_OVERHANG_VPX * 2) : 0;
            var padBottom = winter ? this.upx(SNOW_PAD_BOTTOM_VPX) : 0;
            var offW = Math.ceil(fw + 2 * padX), offH = Math.ceil(fh + padTop + padBottom);
            var offCtx = this.scratch_ctx(offW, offH);
            var scratchCv = this._scratch;
            var savedCtx = this.ctx;
            try {
                this.ctx = offCtx;
                this.draw_wood_face(padX, padTop, fw, fh, false, b.wood_seed);
                if (b.theme && b.theme !== 'meadow') {
                    draw_seasonal_button_details(offCtx, padX, padTop, fw, fh, b.theme,
                        u1, b.wood_seed);
                }
            } finally {
                this.ctx = savedCtx;
            }
            var savedSmoothing = ctx.imageSmoothingEnabled;
            ctx.imageSmoothingEnabled = false;
            with_alpha(ctx, DISABLED_BUTTON_ALPHA, function() {
                ctx.drawImage(scratchCv, 0, 0, offW, offH, fx - padX, fy - padTop, offW, offH);
            });
            ctx.imageSmoothingEnabled = savedSmoothing;
        } else {
            this.draw_wood_face(fx, fy, fw, fh, hover, b.wood_seed);
            // Seasonal details (v59): snow caps for winter, leaves for
            // autumn. Drawn on top of the wood face, before overlays.
            if (b.theme && b.theme !== 'meadow') {
                draw_seasonal_button_details(ctx, fx, fy, fw, fh, b.theme,
                    u1, b.wood_seed);
            }
        }
    } else {
        var drawFlatFace = function(c, bx, by) {
            // Danger face keeps WCAG AA contrast with the cream label in
            // both states: #fff6e2 on #b03e3e is 5.4:1, on hover #bf4646 4.7:1.
            var face = b.danger ? (hover ? '#bf4646' : '#b03e3e')
                : b.accent ? (hover ? '#f7bd63' : '#e8a33d') : (hover ? '#fff6e2' : '#f2ead8');
            c.fillStyle = '#5b4636';
            fill_soft_rect(c, bx, by, w, h, uR);
            c.fillStyle = face;
            c.fillRect(bx + u2, by + u2, w - u2 * 2, h - u2 * 2);
            c.fillStyle = hover ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.5)';
            c.fillRect(bx + u2, by + u2, w - u2 * 2, hover ? u3 : u2);
            if (hover) {
                c.fillStyle = 'rgba(255,255,255,0.35)';
                c.fillRect(bx + u2, by + u5, w - u2 * 2, u1);
            }
        };
        if (b.disabled) {
            // Same uniform see-through as the wood path: the overlapping
            // border/face/highlight layers render at FULL opacity into the
            // scratch and composite ONCE at reduced alpha — drawing each
            // layer at reduced alpha would double-composite the overlaps
            // (interior ≈ 0.58 instead of 0.35).
            var flatW = Math.ceil(w), flatH = Math.ceil(h + dy);
            var flatCtx = this.scratch_ctx(flatW, flatH);
            var flatCv = this._scratch;
            drawFlatFace(flatCtx, 0, dy);
            var savedSmoothing2 = ctx.imageSmoothingEnabled;
            ctx.imageSmoothingEnabled = false;
            with_alpha(ctx, DISABLED_BUTTON_ALPHA, function() {
                ctx.drawImage(flatCv, 0, 0, flatW, flatH, x, y, flatW, flatH);
            });
            ctx.imageSmoothingEnabled = savedSmoothing2;
        } else {
            drawFlatFace(ctx, x, y + dy);
        }
    }
    if (b.selected) {
        // The ring follows the softened silhouette: disjoint bands that
        // leave the corner squares unpainted (a stroked rect would fill
        // them back).
        ctx.fillStyle = '#f2c14e';
        fill_soft_ring(ctx, fx, fy, fw, fh, u2, uR);
    }
    var uiScale = s;
    var scale = b.scale || Math.max(1, Math.round((b.text_scale || 1) * uiScale));
    var label = b.label || '';
    var gh = font_metrics(b.big).gh;
    var tw = label ? this.text_width(label, scale, b.big) : 0;
    var f = b.icon && this.frames && this.atlas ? this.frames[b.icon] : null;
    // Icons scale with the UI scale (like text) so they match the rest of
    // the interface at any zoom level.
    var iw = f ? Math.max(1, Math.round(f.w * uiScale)) : 0;
    var ih = f ? Math.max(1, Math.round(f.h * uiScale)) : 0;
    var iconGap = this.upx(4);
    var total = (f && label) ? iw + iconGap + tw : (f ? iw : tw);
    var cx0 = x + Math.round((w - total) / 2);
    var cy = y + dy + Math.round((h - (f ? ih : gh * scale)) / 2);
    var ty = f ? cy + Math.round((ih - gh * scale) / 2) : cy;
    // Disabled labels and icons are translucent too (DISABLED_LABEL_ALPHA),
    // matching the see-through face. Level-select locked buttons wrap their
    // own number/stars and pass no label here, so nothing double-applies.
    var self = this;
    var drawLabelAndIcon = function() {
        if (f) {
            self.ctx.save();
            self.ctx.imageSmoothingEnabled = false;
            self.ctx.translate(cx0 + iw / 2, cy + ih / 2);
            if (b.rot) { self.ctx.rotate(b.rot * Math.PI / 180); }
            self.ctx.drawImage(self.atlas, f.x, f.y, f.w, f.h, -iw / 2, -ih / 2, iw, ih);
            self.ctx.restore();
            cx0 += iw + iconGap;
        }
        if (label) {
            self.draw_text_left(cx0, ty, label, b.disabled ? '#9a94a0'
                : (b.label_color || (b.danger ? '#fff6e2' : '#3a2f26')), scale, b.big);
        }
    };
    if (b.disabled) { with_alpha(ctx, DISABLED_LABEL_ALPHA, drawLabelAndIcon); }
    else { drawLabelAndIcon(); }
    if (b.focused) { // in-canvas focus ring (drawn on top, never clipped)
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = u2;
        ctx.strokeRect(x - u3, y - u3, w + u3 * 2, h + u3 * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = u1;
        ctx.strokeRect(x - u5, y - u5, w + u5 * 2, h + u5 * 2);
    }
};

Renderer.prototype.draw_panel = function(x, y, w, h) {
    var ctx = this.ctx;
    var u2 = this.upx(2);
    ctx.fillStyle = '#5b4636';
    fill_soft_rect(ctx, x, y, w, h, this.upx(UI_CORNER_R));
    ctx.fillStyle = '#f2ead8';
    ctx.fillRect(x + u2, y + u2, w - u2 * 2, h - u2 * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(x + u2, y + u2, w - u2 * 2, u2);
};

Renderer.prototype.draw_checkbox = function(x, y, on, size) {
    size = size || 14;
    var ctx = this.ctx;
    var p2 = Math.max(1, Math.round(size * 2 / 14));
    var p4 = Math.max(2, Math.round(size * 4 / 14));
    var inner = size - p2 * 2;
    var dot = Math.max(2, size - p4 * 2);
    ctx.fillStyle = '#5b4636';
    // The corner radius scales with the box like its border does (p2).
    fill_soft_rect(ctx, x, y, size, size, Math.max(1, Math.round(size * UI_CORNER_R / 14)));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + p2, y + p2, inner, inner);
    if (on) {
        ctx.fillStyle = '#2e9e4f';
        ctx.fillRect(x + p4, y + p4, dot, dot);
    }
};

Renderer.prototype.dim = function(alpha) {
    // Covers the WHOLE canvas, not just the UI frame: the UI draw runs
    // translated by the frame origin (Renderer.draw_ui_framed), so the fill
    // starts at the negated origin and runs one full canvas — modals dim the
    // full-bleed artwork too. 0 - F.x keeps +0 (not -0) at zero insets.
    var F = this.ui_frame;
    this.ctx.fillStyle = 'rgba(8,14,26,' + alpha + ')';
    this.ctx.fillRect(0 - F.x, 0 - F.y, this.viewW, this.viewH);
};

// Full-bleed game chrome (geometry pinned in AGLayout.chrome_rects): the HUD
// bar paints from its frame position across the whole canvas width, and the
// safe-area strips outside the frame (top and sides — the bottom inset is
// reclaimed, so the frame reaches the canvas bottom and there is no bottom
// strip) get the same translucent fill (over the canvas background, exactly
// like the bar), so the screen reads as one continuous frame while every
// control stays inside the safe frame. With zero insets this is byte-identical
// to the old inset-canvas rendering.
Renderer.prototype.draw_chrome = function(layout) {
    var ctx = this.ctx;
    var F = this.ui_frame;
    ctx.fillStyle = 'rgba(14, 26, 38, 0.68)';
    var rects = AGLayout.chrome_rects(this.viewW, this.viewH, F, layout.botY, layout.barH);
    for (var i = 0; i < rects.length; i++) {
        ctx.fillRect(rects[i].x, rects[i].y, rects[i].w, rects[i].h);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0 - F.x, layout.botY, this.viewW, 1);
};

// Stars row (0-3) centered on cx, top at y; level cells and modals.
// emptyAlpha < 1 makes empty stars partly transparent (multiplied with
// the current globalAlpha).
Renderer.prototype.draw_stars = function(cx, y, n, size, emptyAlpha) {
    var gap = Math.max(1, Math.round(size / 8));
    var total = 3 * size + 2 * gap;
    var x0 = Math.round(cx - total / 2);
    var ctx = this.ctx;
    var self = this;
    for (var i = 0; i < 3; i++) {
        var filled = i < n;
        var name = filled ? 'ui-star' : 'ui-star-off';
        var x = x0 + i * (size + gap);
        var drawOne = function() { self.sprite(name, x, y, size, size); };
        if (!filled && emptyAlpha !== undefined && emptyAlpha < 1) {
            with_alpha(ctx, emptyAlpha, drawOne);
        } else {
            drawOne();
        }
    }
};

// Text on wood with the unified per-font shadow (see TEXT_SHADOW_SMALL /
// TEXT_SHADOW_BIG in src/render/text.js). scale is in UI units
// (see upx); big selects the dedicated large-text font. Both variants take
// the same parameters so the pair stays symmetric.
Renderer.prototype.draw_wood_text = function(cx, y, text, color, scale, big) {
    this.draw_text_sh(cx, y, text, color, this.upx(scale), big);
};
Renderer.prototype.draw_wood_text_left = function(x, y, text, color, scale, big) {
    this.draw_text_left_sh(x, y, text, color, this.upx(scale), big);
};

// Scroll-viewport helpers: fade the top/bottom edges and clip content to
// the viewport rectangle of an AGLayout scroll layout.
// The edge shadows take the current scroll offset and maxScroll and ramp
// their strength over one fade height of scrolling, so they appear and
// disappear progressively with the scroll position instead of popping in
// and out when overflow starts or ends. The ramp distance is capped at
// maxScroll so short lists still reach full fade strength at the edges.
// Over-scrolled offsets (rubber band) clamp to the nearest end state.
Renderer.prototype.draw_scroll_fade = function(x, y, w, h, offset, maxScroll) {
    var ctx = this.ctx;
    if (!ctx.createLinearGradient || !ctx.fillRect) { return; }
    var fadeH = Math.min(this.upx(20), Math.round(h / 3));
    if (fadeH <= 0 || maxScroll <= 0) { return; }
    var rampH = Math.min(fadeH, maxScroll);
    var topStrength = Math.max(0, Math.min(1, offset / rampH));
    var bottomStrength = Math.max(0, Math.min(1, (maxScroll - offset) / rampH));
    var prevAlpha = ctx.globalAlpha;
    if (topStrength > 0) {
        var g = ctx.createLinearGradient(0, y, 0, y + fadeH);
        g.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.globalAlpha = prevAlpha * topStrength;
        ctx.fillRect(x, y, w, fadeH);
        ctx.globalAlpha = prevAlpha;
    }
    if (bottomStrength > 0) {
        var g2 = ctx.createLinearGradient(0, y + h - fadeH, 0, y + h);
        g2.addColorStop(0, 'rgba(0, 0, 0, 0)');
        g2.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
        ctx.fillStyle = g2;
        ctx.globalAlpha = prevAlpha * bottomStrength;
        ctx.fillRect(x, y + h - fadeH, w, fadeH);
        ctx.globalAlpha = prevAlpha;
    }
};
Renderer.prototype.clip_scroll = function(layout) {
    var ctx = this.ctx;
    if (!ctx.save || !ctx.beginPath || !ctx.rect || !ctx.clip) { return false; }
    // Clip to the UI frame width (the draw runs translated by the frame
    // origin): scroll content must not bleed into the safe-area strips.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, layout.viewportTop, this.ui_frame.w, layout.viewportH);
    ctx.clip();
    return true;
};
// Generic rectangular clip (modal content regions clip to the modal, not
// the full frame width). Restore with restore_scroll_clip.
Renderer.prototype.clip_rect = function(x, y, w, h) {
    var ctx = this.ctx;
    if (!ctx.save || !ctx.beginPath || !ctx.rect || !ctx.clip) { return false; }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    return true;
};
Renderer.prototype.restore_scroll_clip = function(clipped) {
    if (clipped) { this.ctx.restore(); }
};

Renderer.prototype._guide_grass_field = function(cols, rows) {
    if (typeof document === 'undefined' || !document.createElement ||
        typeof bake_grass_field !== 'function' || typeof make_rng !== 'function') { return null; }
    var key = cols + 'x' + rows;
    var cache = this._guideGrassFields || (this._guideGrassFields = {});
    if (cache[key]) { return cache[key]; }
    var cv = document.createElement('canvas');
    cv.width = cols * CELL;
    cv.height = rows * CELL;
    var c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    bake_grass_field(c, make_rng(0x6a55), 0, 0, cv.width, cv.height);
    cache[key] = cv;
    return cv;
};

Renderer.prototype.draw_guide_preview = function(box, scene) {
    var ctx = this.ctx, self = this;
    var border = Math.max(1, this.upx(2));
    // INVARIANT (uniform pixel scaling, phase 3): AGLayout.guide guarantees
    // box.w/box.h are whole multiples of the UI pixel scale (the scene's
    // stamped world size — scene.worldW/worldH, passed via guide-flow's
    // spec — times an integer m times S), so the scale below is an integer
    // multiple of S and every scene pixel lands on the UI pixel grid.
    ctx.fillStyle = '#5b4636';
    fill_soft_rect(ctx, box.x - border, box.y - border, box.w + 2 * border, box.h + 2 * border,
        this.upx(UI_CORNER_R));
    if (!scene) { return; }
    // The scene carries its stamped contract (guide.mjs scene()): w/h cells
    // and worldW/worldH px — no fallback dims here.
    var cols = scene.w, rows = scene.h, cell = CELL;
    var canClip = ctx.save && ctx.restore;
    if (canClip) { ctx.save(); }
    if (ctx.beginPath && ctx.rect && ctx.clip) {
        ctx.beginPath();
        ctx.rect(box.x, box.y, box.w, box.h);
        ctx.clip();
    }
    if (ctx.translate && ctx.scale) {
        ctx.translate(box.x, box.y);
        ctx.scale(box.w / (cols * cell), box.h / (rows * cell));
    }
    ctx.imageSmoothingEnabled = false;
    // The board's grass field only in an island context (game screen WITH a
    // map); menu and map-less screens use the meadow fallback bake, so a
    // retained themed field never leaks into map-less guides (SPEC §3.4).
    var grass = (this.screen_name === 'game' && this.map ? this.grassField : null)
        || this._guide_grass_field(cols, rows);
    if (grass && ctx.drawImage) {
        var gw = Math.min(grass.width || cols * cell, cols * cell);
        var gh = Math.min(grass.height || rows * cell, rows * cell);
        ctx.drawImage(grass, 0, 0, gw, gh, 0, 0, cols * cell, rows * cell);
    } else {
        ctx.fillStyle = typeof GRASS_BASE !== 'undefined' ? GRASS_BASE : '#5cb544';
        ctx.fillRect(0, 0, cols * cell, rows * cell);
    }
    var cells = [], objects = {}, grounds = {};
    for (var gy = 0; gy < rows; gy++) {
        cells[gy] = [];
        for (var gx = 0; gx < cols; gx++) { cells[gy][gx] = CELL_EMPTY; }
    }
    function cell_key(x, y) { return x + ',' + y; }
    function set_terrain(it, value) {
        if (it && it.x >= 0 && it.y >= 0 && it.x < cols && it.y < rows) {
            cells[it.y][it.x] = value;
        }
    }
    (scene.ground || []).forEach(function(it) {
        grounds[cell_key(it.x, it.y)] = it;
        set_terrain(it, CELL_CUT_GRASS);
    });
    (scene.items || []).forEach(function(it) {
        objects[cell_key(it.x, it.y)] = it;
        if (it.sprite.indexOf('tile-wall-') === 0) { set_terrain(it, CELL_WALL); }
        else if (it.sprite === 'wall-down') { set_terrain(it, CELL_WALL_DOWN); }
    });
    function cell_px(x, y) { return { x: (x + 0.5) * cell, y: (y + 0.5) * cell }; }
    function lift_for(it) {
        if (it.lift !== undefined) { return it.lift; }
        if (it.sprite.indexOf('toudou-') === 0 && typeof TOUDOU_LIFT !== 'undefined') {
            return TOUDOU_LIFT;
        }
        return it.sprite.indexOf('bush-') === 0 ? cell / 4 : 0;
    }
    function shadow_for(it) {
        if (it.shadow) { return it.shadow; }
        if (it.sprite === 'wall-down') { return 'none'; }
        if (it.sprite.indexOf('toudou-') === 0 || it.sprite === 'arrow' || it.sprite === 'katana') {
            return 'ground';
        }
        return 'band';
    }
    function draw_sprite(name, x, y, rot, lift, flip, dxOff) {
        var p = cell_px(x, y), f = self.frames && self.frames[name];
        var dw = f ? f.w : cell, dh = f ? f.h : cell;
        var top = dh > cell ? p.y + cell / 2 - dh - lift : p.y - dh / 2 - lift;
        dxOff = dxOff || 0;
        if (rot && self.sprite_rot) {
            self.sprite_rot(name, p.x + dxOff, top + dh / 2, rot, dw, dh);
        } else if (flip && f && self.atlas && ctx.drawImage) {
            ctx.save();
            ctx.translate(p.x + dxOff, p.y);
            ctx.scale(-1, 1);
            ctx.drawImage(self.atlas, f.x, f.y, f.w, f.h, -dw / 2, top - p.y, dw, dh);
            ctx.restore();
        } else {
            self.sprite(name, p.x - dw / 2 + dxOff, top, dw, dh);
        }
    }
    function draw_ground_shadow(it, x, y) {
        var p = cell_px(x, y), f = self.frames && self.frames[it.sprite];
        if (it.sprite.indexOf('toudou-') === 0) {
            var size = f ? f.w : cell * 1.28;
            var rx = typeof TOUDOU_SHADOW_RX !== 'undefined' ? TOUDOU_SHADOW_RX : 10;
            var ry = typeof TOUDOU_SHADOW_RY !== 'undefined' ? TOUDOU_SHADOW_RY : 4;
            self.ground_shadow(ctx, p.x, p.y + size / 2, rx, ry);
        } else {
            self.ground_shadow(ctx, p.x, p.y + 10, 8, 4);
        }
    }
    function draw_band(it, x, y, nextRow) {
        if (!self.shadow_band) { return; }
        var f = self.frames && self.frames[it.sprite];
        if (!f || !self.atlas) { return; }
        var band = self.shadow_band(it.sprite, !!it.flip);
        if (!band) { return; }
        var p = cell_px(x, y), lift = lift_for(it);
        var top = f.h > cell ? p.y + cell / 2 - f.h - lift : p.y - f.h / 2 - lift;
        var bandTop = top + band.top, bandBot = bandTop + band.cv.height;
        var cellBottom = p.y + cell / 2;
        var sdx = Math.round(p.x + (it.dxOff || 0) - f.w / 2);
        if (bandTop < cellBottom) {
            var ownH = Math.min(bandBot, cellBottom) - bandTop;
            ctx.drawImage(band.cv, 0, 0, band.cv.width, ownH, sdx, bandTop, band.cv.width, ownH);
        }
        if (bandBot > cellBottom && y + 1 < rows) {
            (nextRow[x] || (nextRow[x] = [])).push({
                img: band.cv, sy: cellBottom - bandTop, sh: bandBot - cellBottom,
                dx: sdx, dy: cellBottom
            });
        }
    }
    var canAutotile = typeof autotile_sprite_name === 'function' &&
        typeof autotile_cell_mask === 'function';
    var nextRowShadowOps = {};
    for (var y = 0; y < rows; y++) {
        var rowShadowOps = nextRowShadowOps;
        nextRowShadowOps = {};
        for (var x = 0; x < cols; x++) {
            if (canAutotile) {
                draw_sprite(autotile_sprite_name('grass',
                    autotile_cell_mask(cols, rows, cells, x, y, 'grass')), x, y, 0, 0, false, 0);
            }
            if ((x + y) % 2 === 1) {
                // Same shading policy as the board (board.mjs cell_shade_color).
                ctx.fillStyle = typeof self.cell_shade_color === 'function'
                    ? self.cell_shade_color() : 'rgba(10,40,5,0.08)';
                ctx.fillRect(x * cell, y * cell, cell, cell);
            }
            var ground = grounds[cell_key(x, y)];
            if (ground) {
                var groundName = canAutotile ? autotile_sprite_name('cut',
                    autotile_cell_mask(cols, rows, cells, x, y)) : ground.sprite;
                draw_sprite(groundName, x, y, 0, 0, false, 0);
            }
            var received = rowShadowOps[x];
            if (received) {
                for (var ri = 0; ri < received.length; ri++) {
                    var rop = received[ri];
                    ctx.drawImage(rop.img, 0, rop.sy, rop.img.width, rop.sh,
                        rop.dx, rop.dy, rop.img.width, rop.sh);
                }
            }
            var it = objects[cell_key(x, y)];
            var shadow = it ? shadow_for(it) : 'none';
            if (it && shadow === 'band') { draw_band(it, x, y, nextRowShadowOps); }
            if (it && shadow === 'ground') { draw_ground_shadow(it, x, y); }
            if (it) {
                draw_sprite(it.sprite, x, y, it.sprite === 'arrow' ? (it.dir || 0) * 90 : 0,
                    lift_for(it), !!it.flip, it.dxOff || 0);
            }
        }
    }
    if (canClip) { ctx.restore(); }
    if (ctx.strokeRect) {
        ctx.strokeStyle = '#5b4636';
        ctx.lineWidth = border;
        ctx.strokeRect(box.x, box.y, box.w, box.h);
    }
};


export { WOOD_TEXTURE_CACHE_MAX, WOOD_TEXTURE_PALETTE };
