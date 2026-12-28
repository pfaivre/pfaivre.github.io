import { Renderer } from './renderer.mjs';
import { FONT_METRICS } from '../generated/font-metrics-data.mjs';


const FONT_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +!?,.:-\'()/%ÉÈÀÇ★☆●○∞ÂÊÎÔÙÛabcdefghijklmnopqrstuvwxyzàâçéèêëîïôùûü—=;';
const FONT_COLS = 16, FONT_CELL_W = 6, FONT_CELL_H = 8, FONT_GW = 5, FONT_GH = 8;
const FONT_BIG_COLS = 16, FONT_BIG_CELL_W = 10, FONT_BIG_CELL_H = 16, FONT_BIG_GW = 8, FONT_BIG_GH = 14;

// O(1) charset lookup: precomputed once at load, replacing the per-glyph
// FONT_CHARSET.indexOf() scan that was O(charset) per character per frame.
const FONT_INDEX = {};
for (var FONT_I = 0; FONT_I < FONT_CHARSET.length; FONT_I++) {
    FONT_INDEX[FONT_CHARSET.charAt(FONT_I)] = FONT_I;
}
const FONT_FALLBACK_INDEX = FONT_INDEX['?'];

// Charset index of a character, with the ? fallback for unknown glyphs.
function glyph_index(ch) {
    var idx = FONT_INDEX[ch];
    return idx === undefined ? FONT_FALLBACK_INDEX : idx;
}

// Both fonts share FONT_CHARSET and the same sheet layout (16 columns);
// the big font is the dedicated large-text face (backlog 7): cap height 12,
// x-height rows 4-11, descenders rows 12-13, vs the small font's cap height 7.
// Metric descriptors are hoisted and shared: no per-call allocation in the
// render path. Callers must treat them as immutable.
const FONT_SMALL_METRICS = { sheet: 'font', cols: FONT_COLS, cw: FONT_CELL_W, ch: FONT_CELL_H, gw: FONT_GW, gh: FONT_GH };
const FONT_BIG_METRICS = { sheet: 'font-big', cols: FONT_BIG_COLS, cw: FONT_BIG_CELL_W, ch: FONT_BIG_CELL_H, gw: FONT_BIG_GW, gh: FONT_BIG_GH };
export function font_metrics(big) {
    return big ? FONT_BIG_METRICS : FONT_SMALL_METRICS;
}

// Unified text shadow: one style per font, shared by every shadowed string
// in the game. The shadow is pre-rendered once into a cached offscreen
// canvas (text_canvas below) so the per-frame cost is a single drawImage
// instead of a ctx.filter='blur()' set plus one drawImage per glyph.
const TEXT_SHADOW_SMALL = { color: '#000000', blur: 1, opacity: 0.5, offset: 1 };
const TEXT_SHADOW_BIG = { color: '#000000', blur: 2, opacity: 0.5, offset: 2 };
export function text_shadow_style(big) {
    return big ? TEXT_SHADOW_BIG : TEXT_SHADOW_SMALL;
}

const TEXT_CANVAS_CACHE_MAX = 512;

Renderer.prototype.font_tint = function(color, big) {
    if (!this._fontCache) { this._fontCache = {}; }
    return this.tinted_frame(font_metrics(big).sheet, color, this._fontCache);
};

// Renders a string (optionally with its unified pre-blurred shadow) into an
// offscreen canvas, cached by text|color|scale|font|shadowed. The returned
// entry carries the canvas plus the padding around the glyph box so callers
// can blit at (x - padX, y - padY) and land the glyphs exactly where the old
// per-glyph loop put them. The blur filter is paid once at cache-miss time,
// never per frame.
Renderer.prototype.text_canvas = function(text, color, scale, big, shadowed) {
    var s = String(text);
    var key = s + '|' + color + '|' + scale + '|' + (big ? 'b' : 's') + (shadowed ? '|sh' : '');
    if (!this._textCanvasCache) { this._textCanvasCache = {}; }
    var hit = this._textCanvasCache[key];
    if (hit) { return hit; }

    var m = font_metrics(big);
    var g = FONT_METRICS[m.sheet];
    var w = this.text_width(s, scale, big);
    var h = m.gh * scale;
    var pad = 0, off = 0, sh = null;
    if (shadowed) {
        sh = text_shadow_style(big);
        // Flat per-font shadow style (deliberate look): the offset and blur
        // do NOT scale with the glyphs, so at scale > 1 the shadow sits
        // finer than the glyph pixel grid — a fraction of a glyph pixel.
        off = sh.offset;
        pad = Math.ceil(sh.blur) + off;
    }

    var sheet = this.font_tint(color, big);

    // No DOM (some test environments evaluate this file bare): return a
    // stub entry so callers can skip the blit without crashing.
    if (typeof document === 'undefined' || !document.createElement) {
        var stub = { canvas: null, padX: pad, padY: pad, width: w };
        this._textCanvasCache[key] = stub;
        return stub;
    }

    var cv = document.createElement('canvas');
    cv.width = Math.max(1, w + pad * 2);
    cv.height = Math.max(1, h + pad * 2);
    var c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;

    if (sheet) {
        if (shadowed) {
            var shadowSheet = this.font_tint(sh.color, big);
            if (shadowSheet) {
                c.filter = 'blur(' + sh.blur + 'px)';
                c.globalAlpha = sh.opacity;
                var sx = pad + off, sy = pad + off;
                for (var i = 0; i < s.length; i++) {
                    var idx = glyph_index(s.charAt(i));
                    if (g.ink_w[idx] > 0) {
                        c.drawImage(shadowSheet, (idx % m.cols) * m.cw + g.ink_x[idx],
                            Math.floor(idx / m.cols) * m.ch,
                            g.ink_w[idx], m.gh, sx, sy, g.ink_w[idx] * scale, m.gh * scale);
                    }
                    sx += g.advance[idx] * scale;
                }
                c.filter = 'none';
                c.globalAlpha = 1;
            }
        }
        var mx = pad, my = pad;
        for (var j = 0; j < s.length; j++) {
            var idx2 = glyph_index(s.charAt(j));
            if (g.ink_w[idx2] > 0) {
                c.drawImage(sheet, (idx2 % m.cols) * m.cw + g.ink_x[idx2],
                    Math.floor(idx2 / m.cols) * m.ch,
                    g.ink_w[idx2], m.gh, mx, my, g.ink_w[idx2] * scale, m.gh * scale);
            }
            mx += g.advance[idx2] * scale;
        }
    }

    var entry = { canvas: cv, padX: pad, padY: pad, width: w };
    if (Object.keys(this._textCanvasCache).length >= TEXT_CANVAS_CACHE_MAX) {
        this._textCanvasCache = {};
    }
    this._textCanvasCache[key] = entry;
    return entry;
};

// pixel text centered on cx, top at y; integer scale >= 1. Mixed case is
// rendered as written (lowercase glyphs have their own sheet rows). big
// selects the dedicated large-text font. Returns width.
// Missing font sheet -> nothing drawn (never a crash).
Renderer.prototype.draw_text = function(cx, y, text, color, scale, big) {
    scale = scale || 2;
    var w = this.text_width(text, scale, big);
    return this.draw_text_left(Math.round(cx - w / 2), y, text, color, scale, big);
};

// Frame-space projection of a board floating text (used by Renderer.draw,
// which draws the texts outside the world transform so glyphs stay on the
// integer UI grid at a fractional board zoom). The world-space centering
// round happens BEFORE the board-zoom scale — the same order the old
// world-CTM draw used — so at boardZoom == S the result is pixel-identical
// to the old path; at a fractional board zoom draw_text_left rounds the
// frame position onto the integer grid. `ty` is the already-rounded world
// y (the float-up animation). Returns the main-text left/top in frame px,
// the integer glyph scale, and the shadow offset in frame px.
Renderer.prototype.float_text_frame_pos = function(t, ty, ts) {
    var L = this.uiLayout;
    var bz = this.boardZoom;
    var wWorld = this.text_width(t.text, ts);
    var leftWorld = Math.round(t.x - wWorld / 2);
    return {
        x: L.worldX + (leftWorld - Math.round(this.camera.x)) * bz,
        y: L.worldY + (ty - Math.round(this.camera.y)) * bz,
        ss: Math.max(1, Math.round(ts * bz)),
        off: Math.max(1, Math.round(Math.max(1, ts - 1) * bz))
    };
};

// Horizontal extent of a string at an integer scale: the sum of the
// per-glyph advances (generated font-metrics-data.mjs) plus the last
// glyph's ink width — proportional spacing, so narrow glyphs like « i »
// tighten while digits keep their tabular cell and full-width glyphs are
// unchanged. Empty string measures 0.
Renderer.prototype.text_width = function(text, scale, big) {
    scale = scale || 2;
    var m = font_metrics(big);
    var g = FONT_METRICS[m.sheet];
    var s = String(text);
    var w = 0;
    for (var i = 0; i < s.length; i++) {
        var idx = glyph_index(s.charAt(i));
        w += (i < s.length - 1 ? g.advance[idx] : g.ink_w[idx]) * scale;
    }
    return w;
};

// Vertical advance needed between two stacked shadowed text lines: glyph
// height plus the unified shadow offset for the font, so consecutive lines
// never overlap. Layout modules take this as minLineH.
Renderer.prototype.text_line_height = function(scale, big) {
    scale = scale || 2;
    var m = font_metrics(big);
    return m.gh * scale + text_shadow_style(big).offset;
};

// Largest integer scale <= desired at which text fits maxW (min 1).
Renderer.prototype.fit_text_scale = function(text, maxW, desired, big) {
    var w = this.text_width(text, desired, big);
    if (w <= maxW) { return desired; }
    return Math.max(1, Math.floor(desired * maxW / w));
};

Renderer.prototype.draw_text_left = function(x, y, text, color, scale, big) {
    scale = scale || 2;
    var entry = this.text_canvas(text, color, scale, big, false);
    if (entry.canvas) {
        this.ctx.drawImage(entry.canvas, Math.round(x) - entry.padX, Math.round(y) - entry.padY);
    }
    return entry.width;
};

// Shadowed variants: same position semantics as the plain draws, but the
// blitted canvas includes the unified pre-blurred shadow for the font.
// The old shadow/blur/opacity parameters are gone — the style is fixed per
// font (TEXT_SHADOW_SMALL / TEXT_SHADOW_BIG).
Renderer.prototype.draw_text_sh = function(cx, y, text, color, scale, big) {
    scale = scale || 2;
    var w = this.text_width(text, scale, big);
    return this.draw_text_left_sh(Math.round(cx - w / 2), y, text, color, scale, big);
};

Renderer.prototype.draw_text_left_sh = function(x, y, text, color, scale, big) {
    scale = scale || 2;
    var entry = this.text_canvas(text, color, scale, big, true);
    if (entry.canvas) {
        this.ctx.drawImage(entry.canvas, Math.round(x) - entry.padX, Math.round(y) - entry.padY);
    }
    return entry.width;
};

Renderer.prototype.sprite_rot = function(name, cx, cy, rot, dw, dh) {
    var f = this.frames && this.frames[name];
    cx = Math.round(cx); cy = Math.round(cy);
    var w = dw || (f ? f.w : 16);
    var h = dh || (f ? f.h : 16);
    if (f && this.atlas) {
        this.ctx.save();
        this.ctx.translate(cx, cy);
        if (rot) { this.ctx.rotate(rot * Math.PI / 180); }
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, -w / 2, -h / 2, w, h);
        this.ctx.restore();
    } else {
        this.ctx.fillStyle = '#c0c';
        this.ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    }
};

export {
    FONT_CHARSET, FONT_COLS, FONT_CELL_W, FONT_CELL_H, FONT_GW, FONT_GH,
    FONT_BIG_COLS, FONT_BIG_CELL_W, FONT_BIG_CELL_H, FONT_BIG_GW, FONT_BIG_GH,
    FONT_INDEX, FONT_FALLBACK_INDEX,
    FONT_SMALL_METRICS, FONT_BIG_METRICS,
    TEXT_SHADOW_SMALL, TEXT_SHADOW_BIG, TEXT_CANVAS_CACHE_MAX
};
