import { Renderer } from './renderer.mjs';
import { SPRITES, SPRITES_ATLAS } from '../generated/sprites-pixel-data.mjs';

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
        self.atlas = atlas;
        on_done(frames);
    });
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
// warm yellow, baked once per (sprite, baked size, blur) into a cached
// offscreen canvas; per-call cost is a single drawImage. Uses shadowBlur
// only (supported in every modern browser) — the old ctx.filter path was
// removed along with filters_supported(). The direct path is kept as a
// fallback for DOM-less environments.
//
// UNITS INVARIANT (the iOS board bug): live canvas shadows ignore the CTM —
// shadowBlur is in backing-store px — but a baked glow canvas is an IMAGE
// and scales with the CTM like any drawImage. `effScale` is the
// caller-units -> backing-px scale of the current ctx transform (board:
// zoom * dpr/renderScale; menus: dpr/renderScale). The bake must therefore
// happen at BACKING resolution (sprite and blur multiplied by effScale) and
// be blitted back 1:1 (dest size = baked size / effScale), which reproduces
// the direct path exactly: backing blur = GLOW_SHADOW_BLUR_BASE * effScale.
// Baking at caller resolution instead double-scales the blur (once at bake
// via effScale, once at draw via the CTM) and the nearest-neighbor upscale
// turns the soft halo into square blocks — very visible on iOS where the
// board runs at zoom 2 while menus run at scale 1 (which is why level
// select always looked correct). The padding is sized in the same baked px
// as the blur (2*blur + 2) so offscreen shadow clipping — WebKit included —
// cannot cut the halo into a hard square.
//
// ROOT CAUSE of the iOS square halo (found after v40/v43 failed): WebKit
// casts the shadow of the whole source RECT when drawImage draws an atlas
// SUB-RECT with imageSmoothingEnabled=false — not a clipping or scaling
// problem. The v44 RGBA atlas re-encode alone did NOT fix it (the sub-rect
// draw remained). The fix is _glowSource below: every shadow draw uses a
// standalone extracted canvas instead of the atlas sub-rect. Debug evidence:
// debug-shadow.html (removed after use) and the v44 on-device report.
const GLOW_CACHE_MAX = 64;
const GLOW_SHADOW_COLOR = 'rgba(255, 230, 130, 1.0)';
const GLOW_SHADOW_BLUR_BASE = 7;   // px per effScale unit
const GLOW_SHADOW_BLUR_MIN = 3;
const GLOW_SHADOW_ALPHA = 1.0;

// Reference semantics for the glow: a LIVE shadow on the main ctx. Live
// shadows ignore the CTM, so shadowBlur here is already in backing px — the
// cached path in sprite_glow must reproduce exactly this blur (units
// invariant in the comment block above).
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

Renderer.prototype._sprite_glow_direct = function(name, dx, dy, dw, dh, effScale) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return; }
    var ctx = this.ctx;
    if (!ctx.drawImage || !('shadowBlur' in ctx)) { return; }
    ctx.save();
    ctx.shadowColor = GLOW_SHADOW_COLOR;
    ctx.shadowBlur = Math.max(GLOW_SHADOW_BLUR_MIN, Math.round(GLOW_SHADOW_BLUR_BASE * effScale));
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

Renderer.prototype.sprite_glow = function(name, dx, dy, dw, dh, effScale) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return; }
    var ctx = this.ctx;
    if (!ctx.drawImage || !('shadowBlur' in ctx)) { return; }
    if (effScale === undefined) { effScale = this.zoom * (this.dpr / this.renderScale); }
    if (typeof document === 'undefined' || !document.createElement || !(effScale > 0)) {
        this._sprite_glow_direct(name, dx, dy, dw, dh, effScale);
        return;
    }
    // Read the full CTM so the blit can be snapped to the backing-pixel grid.
    // The scale-only path below ignores the CTM translation components
    // (camera, safe-area frame, world offset, shake); when any of those is
    // fractional the blit lands on a half-pixel boundary and nearest-neighbor
    // sampling blockifies the halo into a square — the iOS board and level
    // select bug. Same snap strategy as _snap_rect_to_backing (sprite()).
    var m = null;
    if (typeof ctx.getTransform === 'function') {
        try { m = ctx.getTransform(); } catch (e) { m = null; }
        if (m && (m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0))) { m = null; }
    }
    var E = m ? m.a : effScale;
    var rdw = Math.round(dw), rdh = Math.round(dh);
    if (rdw <= 0 || rdh <= 0) { return; }
    // Bake at backing resolution: the blit below lands 1:1, so the halo is
    // rasterized once at its final size — no double-scaled blur, no
    // nearest-neighbor blocks. When the CTM is known, the baked sprite size
    // matches what sprite() snaps to (round(m.a * dw)), so glow and sprite
    // stay pixel-aligned.
    var bw = m ? Math.max(1, Math.round(m.a * dw)) : Math.max(1, Math.round(rdw * E));
    var bh = m ? Math.max(1, Math.round(m.d * dh)) : Math.max(1, Math.round(rdh * E));
    var blur = Math.max(GLOW_SHADOW_BLUR_MIN, Math.round(GLOW_SHADOW_BLUR_BASE * E));
    var pad = blur * 2 + 2;
    var key = name + '|' + bw + 'x' + bh + '|' + blur + '|' + E;
    if (!this._glowCache) { this._glowCache = {}; }
    var entry = this._glowCache[key];
    if (!entry) {
        var src = this._glowSource(name);
        var cv = document.createElement('canvas');
        cv.width = bw + pad * 2;
        cv.height = bh + pad * 2;
        var c = cv.getContext('2d');
        c.imageSmoothingEnabled = false;
        c.shadowColor = GLOW_SHADOW_COLOR;
        c.shadowBlur = blur;
        c.shadowOffsetX = 0;
        c.shadowOffsetY = 0;
        c.globalAlpha = GLOW_SHADOW_ALPHA;
        if (src) {
            // Ombre castée depuis le canvas autonome complet (silhouette),
            // jamais depuis le sous-rect de l'atlas (rectangle sur WebKit).
            c.drawImage(src, 0, 0, f.w, f.h, pad, pad, bw, bh);
        } else {
            c.drawImage(this.atlas, f.x, f.y, f.w, f.h, pad, pad, bw, bh);
        }
        entry = { canvas: cv, pad: pad };
        if (Object.keys(this._glowCache).length >= GLOW_CACHE_MAX) { this._glowCache = {}; }
        this._glowCache[key] = entry;
    }
    if (m) {
        // Snap the sprite's device position to whole backing px (same target
        // sprite() hits via _snap_rect_to_backing), then place the baked
        // canvas so its inner sprite lands exactly there. Device-space dest
        // = (snapped sprite pos - pad, baked size), all integers, so the
        // blit is 1:1 regardless of fractional CTM translations.
        var sdx = Math.round(m.a * dx + m.e);
        var sdy = Math.round(m.d * dy + m.f);
        ctx.drawImage(entry.canvas,
            (sdx - entry.pad - m.e) / m.a,
            (sdy - entry.pad - m.f) / m.d,
            entry.canvas.width / m.a,
            entry.canvas.height / m.d);
    } else {
        // Fallback (no getTransform): scale-only approximation, legacy behavior.
        var bx = Math.round(dx * E) - entry.pad;
        var by = Math.round(dy * E) - entry.pad;
        ctx.drawImage(entry.canvas, bx / E, by / E,
            entry.canvas.width / E, entry.canvas.height / E);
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

Renderer.prototype._ground_shadow_direct = function(c, cx, cy, rx, ry, alpha) {
    c.save();
    if (alpha !== undefined && alpha < 1) { c.globalAlpha *= alpha; }
    c.translate(cx, cy);
    c.scale(1, ry / rx);
    var g = c.createRadialGradient(0, 0, 1, 0, 0, rx);
    for (var i = 0; i < GROUND_SHADOW_COLOR_STOPS.length; i++) {
        g.addColorStop(GROUND_SHADOW_COLOR_STOPS[i][0], GROUND_SHADOW_COLOR_STOPS[i][1]);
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
    for (var i = 0; i < GROUND_SHADOW_COLOR_STOPS.length; i++) {
        g.addColorStop(GROUND_SHADOW_COLOR_STOPS[i][0], GROUND_SHADOW_COLOR_STOPS[i][1]);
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
