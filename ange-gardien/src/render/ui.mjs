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

// Seasonal details for level-select buttons (v59): additive decorations drawn
// on top of the wood face, keyed by the level's environment theme. No color
// tinting — the wood grain stays untouched. Winter gets a generous snow cap
// that overhangs the button top, with a wavy bottom edge, a multi-tone self-
// shadow for volume, and a cast shadow on the wood that follows the snow's
// wavy bottom curve. Autumn gets three pointy-oval leaves rotated over 360°.
// Meadow gets nothing. All geometry is in frame px via upx().
function draw_seasonal_button_details(c, fx, fy, fw, fh, theme, upx, seed) {
    if (theme === 'winter') {
        var u1 = upx(1);
        var corner = upx(UI_CORNER_R);
        var rng = make_rng((seed || 0) ^ 0x5EED);
        var overhang = upx(3);
        var capBase = upx(6);
        var waveAmp = upx(2);
        var snowPad = u1; // extend 1px beyond each side to cover button side borders
        var innerW = fw - 2 * corner + 2 * snowPad;
        var snowX = fx + corner - snowPad;
        var snowTop = fy - overhang;
        var cornerRadius = upx(3); // rounded top corners: 3px staircase
        // First pass: compute each column's snow top Y (rounded corners)
        // and bottom Y (wavy edge).
        var colTops = [];
        var colBottoms = [];
        for (var col = 0; col < innerW; col += u1) {
            var t = col / innerW;
            var wave = Math.sin(t * Math.PI * 3 + seed) * 0.5
                     + Math.sin(t * Math.PI * 7 + seed * 2.3) * 0.3;
            var colH = capBase + Math.round(wave * waveAmp);
            if (colH < upx(3)) colH = upx(3);
            // Rounded top corners: edge columns start lower (staircase).
            var edgeDist = Math.min(col, innerW - u1 - col);
            var topOffset = 0;
            if (edgeDist < cornerRadius) {
                topOffset = cornerRadius - edgeDist;
            }
            var colTop = snowTop + topOffset;
            colTops.push(colTop);
            colBottoms.push(snowTop + colH + overhang);
        }
        // Cast shadow: follows the snow's wavy bottom curve, column by
        // column. Transparent black (not grey-blue), 4px gradient fading
        // downward from each column's snow bottom.
        for (var col2 = 0; col2 < innerW; col2 += u1) {
            var colX2 = snowX + col2;
            var bottom = colBottoms[col2 / u1];
            c.fillStyle = 'rgba(0,0,0,0.40)';
            c.fillRect(colX2, bottom, u1, u1);
            c.fillStyle = 'rgba(0,0,0,0.25)';
            c.fillRect(colX2, bottom + u1, u1, u1);
            c.fillStyle = 'rgba(0,0,0,0.12)';
            c.fillRect(colX2, bottom + 2 * u1, u1, u1);
            c.fillStyle = 'rgba(0,0,0,0.05)';
            c.fillRect(colX2, bottom + 3 * u1, u1, u1);
        }
        // Snow cap drawn column-by-column: rounded top corners + wavy
        // bottom edge. Each column starts at its own top Y.
        for (var col3 = 0; col3 < innerW; col3 += u1) {
            var colX3 = snowX + col3;
            var colTop = colTops[col3 / u1];
            var colBottom = colBottoms[col3 / u1];
            var colH3 = colBottom - colTop;
            if (colH3 <= 0) continue;
            // Snow body.
            c.fillStyle = '#e4f0f8';
            c.fillRect(colX3, colTop, u1, colH3);
            // Self-shadow for volume: 3-tone gradient at the bottom.
            c.fillStyle = '#dcebf5';
            c.fillRect(colX3, colBottom - 3 * u1, u1, u1);
            c.fillStyle = '#c2d8e6';
            c.fillRect(colX3, colBottom - 2 * u1, u1, u1);
            c.fillStyle = '#a8c4d8';
            c.fillRect(colX3, colBottom - u1, u1, u1);
            // Bright highlight on the top row of each column.
            c.fillStyle = '#ffffff';
            c.fillRect(colX3, colTop, u1, u1);
        }
        // Snow drips.
        c.fillStyle = '#dcebf5';
        var dripW = upx(2), dripH = upx(3);
        var drip1X = snowX + Math.floor(rng() * (innerW - dripW));
        var drip2X = snowX + Math.floor(rng() * (innerW - dripW));
        c.fillRect(drip1X, fy + capBase + waveAmp, dripW, dripH);
        c.fillRect(drip2X, fy + capBase + waveAmp, dripW, dripH);
    } else if (theme === 'autumn') {
        // Three pointy-oval leaves (8x8 virtual px), each rotated over 360°
        // at a seed-random angle. Rotation is done by mathematically
        // rotating each pixel coordinate around the leaf center (nearest-
        // neighbor), so the pixel grid is preserved exactly — no canvas
        // transforms, no anti-aliasing.
        var leafColors = ['#c25e22', '#d97e2e', '#eba24a'];
        var leafDark = ['#8f3f1c', '#a05a1e', '#c97e2e'];
        var rngA = make_rng((seed || 0) ^ 0xA07);
        var margin = upx(8);
        var leafSize = 8; // virtual px
        // Base shape (pointing up): list of [x, y, isDark] in 8x8 grid.
        // Pointy oval: rows of width 2,4,6,8,8,6,4,2.
        var ovalRows = [2, 4, 6, 8, 8, 6, 4, 2];
        var ovalOffsets = [3, 2, 1, 0, 0, 1, 2, 3];
        var basePixels = [];
        for (var row = 0; row < 8; row++) {
            for (var k = 0; k < ovalRows[row]; k++) {
                basePixels.push([ovalOffsets[row] + k, row, false]);
            }
        }
        // Center seam: vertical line at x=3, y=1..6.
        for (var sy = 1; sy <= 6; sy++) { basePixels.push([3, sy, true]); }
        // Stem: at bottom, y=7, x=3.
        basePixels.push([3, 7, true]);
        for (var i = 0; i < 3; i++) {
            var lx = fx + margin + Math.floor(rngA() * (fw - 2 * margin - upx(leafSize)));
            var ly = fy + margin + Math.floor(rngA() * (fh - 2 * margin - upx(leafSize)));
            var angle = rngA() * 360;
            var rad = angle * Math.PI / 180;
            var cosA = Math.cos(rad), sinA = Math.sin(rad);
            var body = leafColors[i % leafColors.length];
            var dark = leafDark[i % leafDark.length];
            var center = 3.5; // center of 8x8 grid
            for (var p = 0; p < basePixels.length; p++) {
                var px = basePixels[p][0], py = basePixels[p][1];
                var isDark = basePixels[p][2];
                // Rotate around center (nearest-neighbor).
                var dx = px - center, dy = py - center;
                var rx = Math.round(center + dx * cosA - dy * sinA);
                var ry = Math.round(center + dx * sinA + dy * cosA);
                if (rx < 0 || rx >= leafSize || ry < 0 || ry >= leafSize) continue;
                c.fillStyle = isDark ? dark : body;
                c.fillRect(lx + upx(rx), ly + upx(ry), upx(1), upx(1));
            }
        }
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

Renderer.prototype.draw_button = function(b) {
    var ctx = this.ctx;
    var x = Math.round(b.x), y = Math.round(b.y), w = Math.round(b.w), h = Math.round(b.h);
    var s = this.uiLayout ? this.uiLayout.scale : 1;
    var u2 = this.upx(2), u1 = this.upx(1), u3 = this.upx(3), u5 = this.upx(5);
    var uR = this.upx(UI_CORNER_R);
    var dy = b.pressed ? u1 : 0;
    var hover = b.hover && !b.disabled;
    var wood = b.wood && w >= 16 && h >= 12;
    // Disabled buttons are see-through. Wood buttons use offscreen
    // compositing (draw face + seasonal at full opacity offscreen, then
    // composite at 0.35 alpha) so the snow doesn't show wood through it.
    // Flat-face buttons use a simple globalAlpha reduction.
    // The label keeps full opacity with a gray color so it stays readable.
    var savedAlpha = ctx.globalAlpha;
    if (b.disabled && !wood) { ctx.globalAlpha = 0.35; }
    // The rect the overlays must follow: wood faces snap to the virtual
    // grid (draw_wood_face re-snaps idempotently), flat faces draw at whole
    // frame px like their border.
    var fx = x, fy = y + dy, fw = w, fh = h;
    if (wood) {
        var R = snap_rect(x, y + dy, w, h, s);
        fx = R[0]; fy = R[1]; fw = R[2]; fh = R[3];
        if (b.disabled) {
            // Uniform see-through for disabled wood buttons: draw the wood
            // face + seasonal details at FULL opacity to an offscreen
            // canvas, then composite the whole thing at reduced alpha.
            // This prevents the wood grain from showing through the snow
            // cap (which happened when wood and snow each drew at 0.35
            // alpha independently — their transparencies stacked).
            var padTop = this.upx(6); // room for snow overhang above
            var off = document.createElement('canvas');
            off.width = Math.ceil(fw);
            off.height = Math.ceil(fh + padTop);
            var offCtx = off.getContext('2d');
            offCtx.imageSmoothingEnabled = false;
            var savedCtx = this.ctx;
            this.ctx = offCtx;
            this.draw_wood_face(0, padTop, fw, fh, false, b.wood_seed);
            if (b.theme && b.theme !== 'meadow') {
                draw_seasonal_button_details(offCtx, 0, padTop, fw, fh, b.theme,
                    this.upx.bind(this), b.wood_seed);
            }
            this.ctx = savedCtx;
            ctx.globalAlpha = 0.35;
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(off, fx, fy - padTop);
            ctx.globalAlpha = savedAlpha;
        } else {
            this.draw_wood_face(fx, fy, fw, fh, hover, b.wood_seed);
            // Seasonal details for level-select buttons (v59): snow caps for
            // winter levels, leaf accents for autumn levels. Drawn on top of
            // the wood face, before overlays, so the disabled veil still dims
            // them uniformly.
            if (b.theme && b.theme !== 'meadow') {
                draw_seasonal_button_details(ctx, fx, fy, fw, fh, b.theme,
                    this.upx.bind(this), b.wood_seed);
            }
        }
    } else {
        // Danger face keeps WCAG AA contrast with the cream label in both
        // states: #fff6e2 on #b03e3e is 5.4:1, on hover #bf4646 4.7:1.
        var face = b.danger ? (hover ? '#bf4646' : '#b03e3e')
            : b.accent ? (hover ? '#f7bd63' : '#e8a33d') : (hover ? '#fff6e2' : '#f2ead8');
        ctx.fillStyle = '#5b4636';
        fill_soft_rect(ctx, x, y + dy, w, h, uR);
        ctx.fillStyle = face;
        ctx.fillRect(x + u2, y + dy + u2, w - u2 * 2, h - u2 * 2);
        ctx.fillStyle = hover ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.5)';
        ctx.fillRect(x + u2, y + dy + u2, w - u2 * 2, hover ? u3 : u2);
        if (hover) {
            ctx.fillStyle = 'rgba(255,255,255,0.35)';
            ctx.fillRect(x + u2, y + dy + u5, w - u2 * 2, u1);
        }
    }
    // Restore full opacity after the face — the selected ring, label and
    // focus ring always draw opaque. (Wood+disabled already restored its
    // own alpha after the offscreen composite.)
    if (b.disabled && !wood) { ctx.globalAlpha = savedAlpha; }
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
    var iw = f ? f.w : 0, ih = f ? f.h : 0;
    var iconGap = this.upx(4);
    var total = (f && label) ? iw + iconGap + tw : (f ? iw : tw);
    var cx0 = x + Math.round((w - total) / 2);
    var cy = y + dy + Math.round((h - (f ? ih : gh * scale)) / 2);
    var ty = f ? cy + Math.round((ih - gh * scale) / 2) : cy;
    if (f) {
        this.ctx.save();
        this.ctx.translate(cx0 + iw / 2, cy + ih / 2);
        if (b.rot) { this.ctx.rotate(b.rot * Math.PI / 180); }
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, -iw / 2, -ih / 2, iw, ih);
        this.ctx.restore();
        cx0 += iw + iconGap;
    }
    if (label) {
        this.draw_text_left(cx0, ty, label, b.disabled ? '#9a94a0'
            : (b.label_color || (b.danger ? '#fff6e2' : '#3a2f26')), scale, b.big);
    }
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
Renderer.prototype.draw_stars = function(cx, y, n, size, emptyAlpha) {
    var gap = Math.max(1, Math.round(size / 8));
    var total = 3 * size + 2 * gap;
    var x0 = Math.round(cx - total / 2);
    var ctx = this.ctx;
    var savedAlpha = ctx.globalAlpha;
    for (var i = 0; i < 3; i++) {
        var filled = i < n;
        var name = filled ? 'ui-star' : 'ui-star-off';
        var x = x0 + i * (size + gap);
        // Empty stars draw partly transparent (unless emptyAlpha is 1).
        if (!filled && emptyAlpha !== undefined && emptyAlpha < 1) {
            ctx.globalAlpha = savedAlpha * emptyAlpha;
        }
        this.sprite(name, x, y, size, size);
        ctx.globalAlpha = savedAlpha;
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
