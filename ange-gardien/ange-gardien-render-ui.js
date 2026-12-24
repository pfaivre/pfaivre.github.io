

var WOOD_TEXTURE_PALETTE = {
    outer: '#2e2118', frame: '#5f4326', base: '#a97f52',
    light: '#bb9160', hi: '#caa36f', dark: '#8a6240', deep: '#6f4c30'
};
var WOOD_TEXTURE_CACHE_MAX = 24;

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

Renderer.prototype.upx = function(n) {
    var s = this.uiLayout ? this.uiLayout.scale : 1;
    return Math.max(1, Math.round(n * s));
};

Renderer.prototype.draw_button = function(b) {
    var ctx = this.ctx;
    var x = Math.round(b.x), y = Math.round(b.y), w = Math.round(b.w), h = Math.round(b.h);
    var u2 = this.upx(2), u1 = this.upx(1), u3 = this.upx(3), u5 = this.upx(5);
    var dy = b.pressed ? u1 : 0;
    var hover = b.hover && !b.disabled;
    var wood = b.wood && w >= 16 && h >= 12;
    if (wood) {
        this.draw_wood_face(x, y + dy, w, h, hover, b.wood_seed);
    } else {
        var face = b.accent ? (hover ? '#f7bd63' : '#e8a33d') : (hover ? '#fff6e2' : '#f2ead8');
        ctx.fillStyle = '#5b4636';
        ctx.fillRect(x, y + dy, w, h);
        ctx.fillStyle = face;
        ctx.fillRect(x + u2, y + dy + u2, w - u2 * 2, h - u2 * 2);
        ctx.fillStyle = hover ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.5)';
        ctx.fillRect(x + u2, y + dy + u2, w - u2 * 2, hover ? u3 : u2);
        if (hover) {
            ctx.fillStyle = 'rgba(255,255,255,0.35)';
            ctx.fillRect(x + u2, y + dy + u5, w - u2 * 2, u1);
        }
    }
    if (b.selected) {
        ctx.strokeStyle = '#f2c14e';
        ctx.lineWidth = u2;
        ctx.strokeRect(x + u1, y + dy + u1, w - u2, h - u2);
    }
    if (b.disabled) {
        ctx.fillStyle = 'rgba(16,26,38,0.5)';
        ctx.fillRect(x, y + dy, w, h);
    }
    var uiScale = this.uiLayout ? this.uiLayout.scale : 1;
    var scale = Math.max(1, Math.round((b.text_scale || 1) * uiScale));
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
        this.draw_text_left(cx0, ty, label, b.disabled ? '#9a94a0' : (b.label_color || '#3a2f26'), scale, b.big);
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
    ctx.fillRect(x, y, w, h);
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
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + p2, y + p2, inner, inner);
    if (on) {
        ctx.fillStyle = '#2e9e4f';
        ctx.fillRect(x + p4, y + p4, dot, dot);
    }
};

Renderer.prototype.dim = function(alpha) {
    this.ctx.fillStyle = 'rgba(8,14,26,' + alpha + ')';
    this.ctx.fillRect(0, 0, this.viewW, this.viewH);
};

// Stars row (0-3) centered on cx, top at y; level cells and modals.
Renderer.prototype.draw_stars = function(cx, y, n, size) {
    var gap = Math.max(1, Math.round(size / 8));
    var total = 3 * size + 2 * gap;
    var x0 = Math.round(cx - total / 2);
    for (var i = 0; i < 3; i++) {
        var name = i < n ? 'ui-star' : 'ui-star-off';
        var x = x0 + i * (size + gap);
        this.sprite(name, x, y, size, size);
    }
};

// Text on wood with the unified per-font shadow (see TEXT_SHADOW_SMALL /
// TEXT_SHADOW_BIG in ange-gardien-render-text.js). scale is in UI units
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
Renderer.prototype.draw_scroll_fade = function(x, y, w, h, fadeTop, fadeBottom) {
    var ctx = this.ctx;
    if (!ctx.createLinearGradient || !ctx.fillRect) { return; }
    var fadeH = Math.min(this.upx(20), Math.round(h / 3));
    if (fadeTop) {
        var g = ctx.createLinearGradient(0, y, 0, y + fadeH);
        g.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, fadeH);
    }
    if (fadeBottom) {
        var g2 = ctx.createLinearGradient(0, y + h - fadeH, 0, y + h);
        g2.addColorStop(0, 'rgba(0, 0, 0, 0)');
        g2.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
        ctx.fillStyle = g2;
        ctx.fillRect(x, y + h - fadeH, w, fadeH);
    }
};
Renderer.prototype.clip_scroll = function(layout) {
    var ctx = this.ctx;
    if (!ctx.save || !ctx.beginPath || !ctx.rect || !ctx.clip) { return false; }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, layout.viewportTop, this.viewW, layout.viewportH);
    ctx.clip();
    return true;
};
Renderer.prototype.restore_scroll_clip = function(clipped) {
    if (clipped) { this.ctx.restore(); }
};

Renderer.prototype.draw_guide_preview = function(box, excerpt) {
    var ctx = this.ctx;
    var border = Math.max(1, this.upx(2));
    ctx.fillStyle = '#5b4636';
    ctx.fillRect(box.x - border, box.y - border, box.w + 2 * border, box.h + 2 * border);
    ctx.fillStyle = '#79ce5a';
    ctx.fillRect(box.x, box.y, box.w, box.h);
    if (!excerpt) { return; }
    var cell = this.cell || 32;
    var sx = this.ox + excerpt.x * cell;
    var sy = this.oy + excerpt.y * cell;
    var sw = excerpt.w * cell;
    var sh = excerpt.h * cell;
    var canClip = ctx.save && ctx.restore;
    if (canClip) { ctx.save(); }
    if (ctx.beginPath && ctx.rect && ctx.clip) {
        ctx.beginPath();
        ctx.rect(box.x, box.y, box.w, box.h);
        ctx.clip();
    }
    ctx.imageSmoothingEnabled = false;
    if (this.board && ctx.drawImage) {
        ctx.drawImage(this.board, sx, sy, sw, sh, box.x, box.y, box.w, box.h);
    }
    var cw = box.w / excerpt.w;
    var ch = box.h / excerpt.h;
    excerpt.markers.forEach(function(m) {
        var mx = box.x + (m.x - excerpt.x) * cw;
        var my = box.y + (m.y - excerpt.y) * ch;
        if (m.highlight) {
            ctx.fillStyle = 'rgba(255,209,102,0.22)';
            ctx.fillRect(mx + 1, my + 1, Math.max(1, cw - 2), Math.max(1, ch - 2));
            if (ctx.strokeRect) {
                ctx.strokeStyle = '#ffd166';
                ctx.lineWidth = border;
                ctx.strokeRect(mx + 1, my + 1, Math.max(1, cw - 2), Math.max(1, ch - 2));
            }
        }
        if (m.sprite) {
            var size = Math.max(8, Math.round(Math.min(cw, ch) * 0.72));
            var cx = mx + cw / 2;
            var cy = my + ch / 2;
            if (m.sprite === 'arrow' && this.sprite_rot) {
                this.sprite_rot(m.sprite, cx, cy, (m.dir || 0) * 90, size, size);
            } else {
                this.sprite(m.sprite, cx - size / 2, cy - size / 2, size, size);
            }
        }
    }, this);
    if (canClip) { ctx.restore(); }
    if (ctx.strokeRect) {
        ctx.strokeStyle = '#5b4636';
        ctx.lineWidth = border;
        ctx.strokeRect(box.x, box.y, box.w, box.h);
    }
};

