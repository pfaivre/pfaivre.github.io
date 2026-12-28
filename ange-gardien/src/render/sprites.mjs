import { Renderer } from './renderer.mjs';
import { SPRITES, SPRITES_ATLAS } from '../generated/sprites-pixel-data.mjs';
import { theme_by_id, recolor_applies_to } from './themes.mjs';

export function load_sprites(on_done) {
    var frames = {};
    var names = Object.keys(SPRITES);
    for (var i = 0; i < names.length; i++) { frames[names[i]] = SPRITES[names[i]]; }
    if (names.length === 0 || typeof SPRITES_ATLAS === 'undefined') { on_done({}, null); return; }
    var img = new Image();
    img.onload = function() { on_done(frames, img); };
    img.onerror = function() { on_done({}, null); };
    img.src = SPRITES_ATLAS;
}


Renderer.prototype.load = function(on_done) {
    var self = this;
    load_sprites(function(frames, atlas) {
        self.frames = frames;
        self._baseAtlas = atlas;
        self.atlas = atlas;
        // Theme atlases bake from the frames' atlas rects: drop any bake
        // attempted before the sprites were loaded, then re-apply the
        // current theme (a set_map may have run before the load finished).
        self._themeAtlases = {};
        self._apply_theme();
        on_done(frames);
    });
};

// --- Environment theme atlases (themes.mjs) -------------------------------
// A theme recolors LISTED sprite rects only — never atlas-wide — so a hex
// shared with a gameplay-critical sprite (the carrot tops share the bush
// greens) changes only inside the listed sprites. The recolored variant is a
// full-atlas-size canvas with the SAME frame rects, so every draw path
// (sprite, cell_sprite, overflow re-blits, shadow silhouettes) keeps working
// unchanged against this.atlas.

export function hex_to_rgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

// {'#rrggbb': '#rrggbb'} -> { (r<<16|g<<8|b): [r, g, b] } for remap_pixels.
export function compile_recolor_map(map) {
    var lookup = {};
    for (var src in map) {
        var s = hex_to_rgb(src);
        lookup[(s[0] << 16) | (s[1] << 8) | s[2]] = hex_to_rgb(map[src]);
    }
    return lookup;
}

// In-place RGBA remap: exact hex matches take the destination color, alpha
// and unmapped/transparent pixels pass through untouched. Deterministic and
// in-place — exported so the unit tests can pin it on synthetic pixel arrays
// without a canvas.
export function remap_pixels(data, lookup) {
    for (var i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) { continue; }
        var key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        var hit = lookup[key];
        if (hit) {
            data[i] = hit[0];
            data[i + 1] = hit[1];
            data[i + 2] = hit[2];
        }
    }
    return data;
}

// Applies every recolor rule of `theme` matching `name` to the rect
// (x, y, w, h) of `ctx`, in rule order — the per-rect remap shared by
// _theme_atlas below and the theme debug page (debug/themes.html), so the
// two paths cannot drift. Exported for the page and the unit tests.
export function recolor_rect(ctx, x, y, w, h, name, theme) {
    for (var r = 0; r < theme.recolor.length; r++) {
        var rule = theme.recolor[r];
        if (!recolor_applies_to(rule, name)) { continue; }
        var imgData = ctx.getImageData(x, y, w, h);
        remap_pixels(imgData.data, compile_recolor_map(rule.map));
        ctx.putImageData(imgData, x, y);
    }
}

// The atlas variant for a theme: the base image for the meadow (and whenever
// no bake is possible — no DOM, no 2d pixel access, no frames yet), else a
// lazily baked, cached recolored copy. Bakes need the loaded frames (the
// rects); without them the base is returned and NOT cached, so a later load
// re-bakes properly.
Renderer.prototype._theme_atlas = function(theme) {
    var base = this._baseAtlas || null;
    if (!base || !theme || theme.id === 'meadow' || !theme.recolor || !theme.recolor.length) {
        return base;
    }
    if (!this.frames || typeof document === 'undefined' || !document.createElement) {
        return base;
    }
    if (!this._themeAtlases) { this._themeAtlases = {}; }
    var hit = this._themeAtlases[theme.id];
    if (hit) { return hit; }
    var cv = document.createElement('canvas');
    cv.width = base.width;
    cv.height = base.height;
    var c = cv.getContext('2d');
    if (!c || !c.drawImage || typeof c.getImageData !== 'function' ||
        typeof c.putImageData !== 'function') {
        return base;
    }
    c.imageSmoothingEnabled = false;
    c.drawImage(base, 0, 0);
    var frames = this.frames;
    for (var name in frames) {
        var f = frames[name];
        recolor_rect(c, f.x, f.y, f.w, f.h, name, theme);
    }
    this._themeAtlases[theme.id] = cv;
    return cv;
};

// Re-derive this.atlas for the current theme. The base atlas is captured at
// load(); code that assigns this.atlas directly (tests, fake DOMs) has no
// base — the atlas then stays untouched (the meadow needs no variant, and
// other themes cannot bake without the base image; load() re-applies the
// theme once the real atlas arrives).
Renderer.prototype._apply_theme = function() {
    if (!this._baseAtlas) { return; }
    this.atlas = this._theme_atlas(this.theme) || this._baseAtlas;
};

// Switch the environment theme (themes.mjs) BY ID: swaps the atlas to the
// theme's recolored variant and drops every cache baked from atlas pixels or
// theme colors, so the next use rebakes against the new theme. The id is
// normalized through theme_by_id (unknown -> meadow), so the stored theme is
// always a canonical THEMES entry — one representation, one cache identity.
// Called by set_map (renderer.mjs) with the map tier's theme and by
// sync_theme_to_screen on screen switches; safe to call with the current
// theme (no cache invalidation then).
Renderer.prototype.set_theme = function(id) {
    var theme = theme_by_id(id);
    var changed = !this.theme || this.theme.id !== theme.id;
    this.theme = theme;
    this._apply_theme();
    // The frame clears the whole bitmap (clearRect), so wherever the world
    // rect does not cover the canvas the CSS background shows through as a
    // solid margin. Keep that margin on the theme's water base so it matches
    // the pond (the meadow default lives in ange-gardien.css #board-canvas).
    // Guarded: test fakes and offscreen canvases may carry no style.
    if (this.canvas && this.canvas.style) {
        this.canvas.style.background = theme.water.base;
    }
    if (!changed) { return; }
    this._shadowBands = {};
    this._shadowSils = {};
    this._tintCache = {};
    this._glowSrcCache = {};
    this._glowCache = {};
    this._groundShadowCache = {};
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
// warm yellow, baked once per (sprite, virtual size, blur) into a cached
// offscreen canvas; per-call cost is a single drawImage. Uses shadowBlur
// only (supported in every modern browser) — the old ctx.filter path was
// removed along with filters_supported(). The direct path is kept as a
// fallback for DOM-less environments.
//
// UNITS MODEL (uniform pixel scaling backlog — deliberate chunky halo): the
// bake happens at VIRTUAL-pixel resolution and the blit upscales by an
// INTEGER factor with nearest-neighbor sampling at every resting zoom
// (between detents the board zoom is fractional — a named SPEC §7.1
// exception — and the blit snaps to the backing grid instead), so the halo
// is made of the same chunky pixels as the sprite and the rest of the game. Callers pass
// `u`, the caller-units-per-virtual-pixel of their space: 1 on the board
// (world px, the default) and uiLayout.scale in UI space (frame px per UI
// pixel). `k` is the backing-px-per-virtual-pixel of the current ctx
// transform (board: baseScale*boardZoom with u=1; menus: baseScale with u=S —
// both equal baseScale*S while boardZoom == S, see compute_ui_scale).
// The blur constants are in VIRTUAL px: the halo extent scales with the
// local pixel grid exactly like every other element (7 world px on the
// board, 7 UI px on menus — previously the menu halo stayed 7 frame px
// whatever the UI scale).
// This deliberately reverses the v44 "smooth halo" look: baking at backing
// resolution rasterized the halo one backing px at a time — finer than the
// game's pixel grid, which is the inconsistency this model removes. The
// WebKit silhouette fix below (_glowSource) is orthogonal and preserved.
// The padding is sized in the same virtual px as the blur (2*blur + 2) so
// offscreen shadow clipping — WebKit included — cannot cut the halo into a
// hard square.
const GLOW_CACHE_MAX = 64;
const GLOW_SHADOW_COLOR = 'rgba(255, 230, 130, 1.0)';
const GLOW_SHADOW_BLUR_BASE = 7;   // virtual px
const GLOW_SHADOW_BLUR_MIN = 3;    // virtual px
const GLOW_SHADOW_ALPHA = 1.0;
// Cached-path bake constants: the halo bakes at virtual resolution with a
// fixed blur, so blur and padding are constants — the cache key carries only
// (sprite, virtual size) and entries store just the canvas. (The DOM-less
// fallback below keeps its live, k-scaled shadowBlur.)
const GLOW_BLUR = Math.max(GLOW_SHADOW_BLUR_MIN, GLOW_SHADOW_BLUR_BASE);
const GLOW_PAD = GLOW_BLUR * 2 + 2;

// Reference semantics for the direct (DOM-less) fallback: a LIVE shadow on
// the main ctx. Live shadows ignore the CTM, so shadowBlur there is in
// backing px — the fallback multiplies the virtual-px blur by k.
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

// Direct fallback (no DOM): a live shadow on the main ctx. `k` is backing px
// per virtual px — live shadowBlur ignores the CTM, so the virtual-px blur
// is multiplied by k here.
Renderer.prototype._sprite_glow_direct = function(name, dx, dy, dw, dh, k) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return; }
    var ctx = this.ctx;
    if (!ctx.drawImage || !('shadowBlur' in ctx)) { return; }
    ctx.save();
    ctx.shadowColor = GLOW_SHADOW_COLOR;
    ctx.shadowBlur = Math.max(GLOW_SHADOW_BLUR_MIN, Math.round(GLOW_SHADOW_BLUR_BASE * k));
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

// Cached path. `u` = caller units per virtual px (1 on the board — the
// default —, uiLayout.scale in UI space). `scale` = the world/UI scale of
// the caller's space (boardZoom on the board, zoom in UI space), used only
// by the no-CTM fallback below — pass it explicitly so the fallback never
// has to infer the coordinate space from global state. The bake rasterizes
// at virtual resolution; the blit upscales by k (backing px per virtual px),
// an integer on integer-dpr displays, so the halo lands on the same pixel
// grid as the sprite. The cache key carries no scale and no blur (a
// constant): the bake is a pure function of (sprite, virtual size), so board
// and menu calls with the same virtual size share one entry and resizes
// never invalidate it.
Renderer.prototype.sprite_glow = function(name, dx, dy, dw, dh, u, scale) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return; }
    var ctx = this.ctx;
    if (!ctx.drawImage || !('shadowBlur' in ctx)) { return; }
    if (u === undefined) { u = 1; }
    if (!(u > 0)) { u = 1; }
    var bw = Math.round(dw / u), bh = Math.round(dh / u);
    if (bw <= 0 || bh <= 0) { return; }
    // k: backing px per virtual px. Read from the full CTM when available
    // (m.a * u); otherwise derive it from the caller-passed scale (the board
    // zoom on the board, the global scale S in UI space — under the unified
    // scale both were baseScale*S, see compute_ui_scale; they differ now on
    // sub-canonical frames, see Renderer.resize).
    var m = null;
    if (typeof ctx.getTransform === 'function') {
        try { m = ctx.getTransform(); } catch (e) { m = null; }
        if (m && (m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0))) { m = null; }
    }
    var k = m ? m.a * u : (this.dpr / this.renderScale) * (scale || this.zoom || 1);
    if (!(k > 0)) { k = 1; }
    if (typeof document === 'undefined' || !document.createElement) {
        this._sprite_glow_direct(name, dx, dy, dw, dh, k);
        return;
    }
    var key = name + '|' + bw + 'x' + bh;
    if (!this._glowCache) { this._glowCache = {}; }
    var cv = this._glowCache[key];
    if (!cv) {
        var src = this._glowSource(name);
        cv = document.createElement('canvas');
        cv.width = bw + GLOW_PAD * 2;
        cv.height = bh + GLOW_PAD * 2;
        var c = cv.getContext('2d');
        c.imageSmoothingEnabled = false;
        c.shadowColor = GLOW_SHADOW_COLOR;
        c.shadowBlur = GLOW_BLUR;
        c.shadowOffsetX = 0;
        c.shadowOffsetY = 0;
        c.globalAlpha = GLOW_SHADOW_ALPHA;
        if (src) {
            // Ombre castée depuis le canvas autonome complet (silhouette),
            // jamais depuis le sous-rect de l'atlas (rectangle sur WebKit).
            c.drawImage(src, 0, 0, f.w, f.h, GLOW_PAD, GLOW_PAD, bw, bh);
        } else {
            c.drawImage(this.atlas, f.x, f.y, f.w, f.h, GLOW_PAD, GLOW_PAD, bw, bh);
        }
        if (Object.keys(this._glowCache).length >= GLOW_CACHE_MAX) { this._glowCache = {}; }
        this._glowCache[key] = cv;
    }
    if (m) {
        // Snap the sprite's device position to whole backing px (same target
        // sprite() hits via _snap_rect_to_backing), then place the baked
        // canvas so its inner sprite lands exactly there. Device-space dest
        // = (snapped sprite pos - pad*k, baked size * k), all integers when
        // k is an integer, so the nearest-neighbor upscale lands on the
        // virtual-pixel grid regardless of fractional CTM translations.
        var sdx = Math.round(m.a * dx + m.e);
        var sdy = Math.round(m.d * dy + m.f);
        ctx.drawImage(cv,
            (sdx - GLOW_PAD * k - m.e) / m.a,
            (sdy - GLOW_PAD * k - m.f) / m.d,
            cv.width * k / m.a,
            cv.height * k / m.d);
    } else {
        // Fallback (no getTransform): e = backing px per caller unit.
        var e = k / u;
        var bx = Math.round(dx * e) - GLOW_PAD * k;
        var by = Math.round(dy * e) - GLOW_PAD * k;
        ctx.drawImage(cv, bx / e, by / e, cv.width * u, cv.height * u);
    }
};

// Ground shadow blob: an elliptical radial gradient (dark centre fading to
// transparent). The gradient + arc + fill are baked ONCE per (rx, ry) pair
// into a cached offscreen canvas; per-call cost is a single drawImage with
// an optional globalAlpha fade. Previously every call re-created the
// gradient (createRadialGradient + 3 addColorStop) and re-rasterized the
// arc fill — pure waste since the blob only ever changes size and alpha.
// A direct gradient path is kept as a fallback for DOM-less environments.
const GROUND_SHADOW_COLOR_STOPS = [
    [0, 'rgba(25, 45, 18, 0.30)'],
    [0.6, 'rgba(25, 45, 18, 0.13)'],
    [1, 'rgba(25, 45, 18, 0)']
];

// The ground-shadow gradient stops: the current theme's (themes.mjs), the
// meadow constant by default. The blob cache is cleared on set_theme, so a
// theme switch rebakes against the new stops.
Renderer.prototype._ground_shadow_stops = function() {
    return (this.theme && this.theme.groundShadow) || GROUND_SHADOW_COLOR_STOPS;
};

Renderer.prototype._ground_shadow_direct = function(c, cx, cy, rx, ry, alpha) {
    c.save();
    if (alpha !== undefined && alpha < 1) { c.globalAlpha *= alpha; }
    c.translate(cx, cy);
    c.scale(1, ry / rx);
    var g = c.createRadialGradient(0, 0, 1, 0, 0, rx);
    var stops = this._ground_shadow_stops();
    for (var i = 0; i < stops.length; i++) {
        g.addColorStop(stops[i][0], stops[i][1]);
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
    var stops = this._ground_shadow_stops();
    for (var i = 0; i < stops.length; i++) {
        g.addColorStop(stops[i][0], stops[i][1]);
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

export {
    GLOW_CACHE_MAX, GLOW_SHADOW_COLOR, GLOW_SHADOW_BLUR_BASE,
    GLOW_SHADOW_BLUR_MIN, GLOW_SHADOW_ALPHA,
    GROUND_SHADOW_COLOR_STOPS
};
