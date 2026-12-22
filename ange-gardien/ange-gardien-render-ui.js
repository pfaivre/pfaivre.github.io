/* ange-gardien-render-ui.js — renderer module: the M9 in-canvas UI kit
   (pixel buttons / panels / checkboxes / dim). Widgets are plain rects in
   framebuffer coords, owned by the UI layer:
   { action, x, y, w, h, label?, icon?, rot?, badge?, disabled?, selected?,
     accent?, wood?, wood_seed?, focused?, pressed?, text_scale?, data? }
   Loaded after ange-gardien-render.js and ange-gardien-render-text.js,
   in the same shared global scope. */

/* ---------- M9 in-canvas UI kit (pixel buttons / panels / checkboxes) ----------
   Widgets are plain rects in framebuffer coords, owned by the UI layer:
   { action, x, y, w, h, label?, icon?, rot?, badge?, disabled?, selected?,
     accent?, wood?, wood_seed?, focused?, pressed?, text_scale?, data? } */

var WOOD_TEXTURE_PALETTE = {
    outer: '#2e2118', frame: '#5f4326', base: '#a97f52',
    light: '#bb9160', hi: '#caa36f', dark: '#8a6240', deep: '#6f4c30'
};
var WOOD_TEXTURE_CACHE_MAX = 24;

// Dedicated menu wood: lengthwise dithered tone, broken grain lines, sparse
// speckle and at most one small knot. Pure apart from the 2d-context calls;
// the seeded rng makes every surface's texture stable across frames.
function bake_wood_texture(c, rng, w, h) {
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
    // Top-lit inner bevel, then the two-pixel frame on top of every mark.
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
}

// One native-size canvas per dimension+seed; 18 levels + 5 shop cards + headroom.
Renderer.prototype.wood_texture = function(w, h, seed) {
    if (!this._woodTextures) { this._woodTextures = {}; }
    seed = (seed === undefined ? 0 : seed) >>> 0;
    var key = w + 'x' + h + ':' + seed;
    if (this._woodTextures[key]) { return this._woodTextures[key]; }
    if (Object.keys(this._woodTextures).length >= WOOD_TEXTURE_CACHE_MAX) { this._woodTextures = {}; }
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    bake_wood_texture(c, make_rng(seed ^ 0x1eafb00b), w, h);
    this._woodTextures[key] = cv;
    return cv;
};

Renderer.prototype.draw_wood_face = function(x, y, w, h, hover, seed) {
    this.ctx.drawImage(this.wood_texture(w, h, seed), x, y);
    if (hover) {
        this.ctx.fillStyle = 'rgba(255,255,255,0.10)';
        this.ctx.fillRect(x, y, w, h);
    }
};

Renderer.prototype.draw_button = function(b) {
    var ctx = this.ctx;
    var x = Math.round(b.x), y = Math.round(b.y), w = Math.round(b.w), h = Math.round(b.h);
    var dy = b.pressed ? 1 : 0;
    var hover = b.hover && !b.disabled;
    var wood = b.wood && w >= 16 && h >= 12;
    if (wood) {
        this.draw_wood_face(x, y + dy, w, h, hover, b.wood_seed);
    } else {
        var face = b.accent ? (hover ? '#f7bd63' : '#e8a33d') : (hover ? '#fff6e2' : '#f2ead8');
        ctx.fillStyle = '#5b4636';
        ctx.fillRect(x, y + dy, w, h);
        ctx.fillStyle = face;
        ctx.fillRect(x + 2, y + dy + 2, w - 4, h - 4);
        ctx.fillStyle = hover ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.5)'; // top bevel highlight
        ctx.fillRect(x + 2, y + dy + 2, w - 4, hover ? 3 : 2);
        if (hover) { // extra sheen line under the bevel
            ctx.fillStyle = 'rgba(255,255,255,0.35)';
            ctx.fillRect(x + 2, y + dy + 5, w - 4, 1);
        }
    }
    if (b.selected) {
        ctx.strokeStyle = '#f2c14e';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + dy + 1, w - 2, h - 2);
    }
    if (b.disabled) {
        ctx.fillStyle = 'rgba(16,26,38,0.5)';
        ctx.fillRect(x, y + dy, w, h);
    }
    // content: optional icon + label, centered as a group
    var scale = b.text_scale || 1;
    var label = b.label || '';
    var tw = label ? this.text_width(label, scale) : 0;
    var f = b.icon && this.frames && this.atlas ? this.frames[b.icon] : null;
    var iw = f ? f.w : 0, ih = f ? f.h : 0;
    var total = (f && label) ? iw + 4 + tw : (f ? iw : tw);
    var cx0 = x + Math.round((w - total) / 2);
    var cy = y + dy + Math.round((h - (f ? ih : FONT_GH * scale)) / 2);
    // the label centers on the icon's center line, not its top edge (the
    // boutique buy buttons pair a 16px coin with 7px text: sharing cy put
    // the price against the coin's top, riding high in the button)
    var ty = f ? cy + Math.round((ih - FONT_GH * scale) / 2) : cy;
    if (f) {
        this.ctx.save();
        this.ctx.translate(cx0 + iw / 2, cy + ih / 2);
        if (b.rot) { this.ctx.rotate(b.rot * Math.PI / 180); }
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, -iw / 2, -ih / 2, iw, ih);
        this.ctx.restore();
        cx0 += iw + 4;
    }
    if (label) {
        this.draw_text_left(cx0, ty, label, b.disabled ? '#9a94a0' : (b.label_color || '#3a2f26'), scale);
    }
    if (b.focused) { // in-canvas focus ring (drawn on top, never clipped)
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(x - 5, y - 5, w + 10, h + 10);
    }
};

// cream panel with dark pixel border + top highlight (screens' cards, modals)
Renderer.prototype.draw_panel = function(x, y, w, h) {
    var ctx = this.ctx;
    ctx.fillStyle = '#5b4636';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#f2ead8';
    ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(x + 2, y + 2, w - 4, 2);
};

// pixel checkbox (14x14) — focus ring drawn by the caller's widget
Renderer.prototype.draw_checkbox = function(x, y, on) {
    var ctx = this.ctx;
    ctx.fillStyle = '#5b4636';
    ctx.fillRect(x, y, 14, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + 2, y + 2, 10, 10);
    if (on) {
        ctx.fillStyle = '#2e9e4f';
        ctx.fillRect(x + 4, y + 4, 6, 6);
    }
};

Renderer.prototype.dim = function(alpha) {
    this.ctx.fillStyle = 'rgba(8,14,26,' + alpha + ')';
    this.ctx.fillRect(0, 0, RENDER_W, RENDER_H);
};

