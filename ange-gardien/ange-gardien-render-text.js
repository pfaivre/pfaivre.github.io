/* ange-gardien-render-text.js — renderer module: the M7 pixel font and text
   drawing (font_tint via the shared tinted_frame helper in
   ange-gardien-render.js, draw_text / draw_text_left / shadowed variants),
   plus sprite_tiled and sprite_rot.
   Loaded after ange-gardien-render.js, in the same shared global scope.
   Not loaded by the gjs tests. */

/* ---------- M7 pixel font (font.px sheet: 5x7 glyphs in 6x8 cells, 16 cols) ----------
   Keep FONT_CHARSET in sync with the charset comment in sprites-pixel/font.px. */
var FONT_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +!?,.:-\'()/%ÉÈÀÇ★☆●○∞';
var FONT_COLS = 16, FONT_CELL_W = 6, FONT_CELL_H = 8, FONT_GW = 5, FONT_GH = 7;

// white font sheet re-tinted to `color` (cached per color via the shared
// tinted_frame helper in ange-gardien-render.js; source-in composite).
// Returns null when the font sprite is missing/undecoded.
Renderer.prototype.font_tint = function(color) {
    if (!this._fontCache) { this._fontCache = {}; }
    return this.tinted_frame('font', color, this._fontCache);
};

// pixel text centered on cx, top at y; integer scale >= 1. Lowercase maps to
// uppercase, accents to their uppercase glyph (toUpperCase). Returns width.
// Missing font sheet -> nothing drawn (never a crash).
Renderer.prototype.draw_text = function(cx, y, text, color, scale) {
    scale = scale || 2;
    var s = String(text).toUpperCase();
    var w = (s.length - 1) * FONT_CELL_W * scale + FONT_GW * scale;
    var x = Math.round(cx - w / 2), yy = Math.round(y);
    var sheet = this.font_tint(color);
    if (!sheet) { return w; }
    for (var i = 0; i < s.length; i++) {
        var idx = FONT_CHARSET.indexOf(s.charAt(i));
        if (idx < 0) { idx = FONT_CHARSET.indexOf('?'); }
        var sx = (idx % FONT_COLS) * FONT_CELL_W;
        var sy = Math.floor(idx / FONT_COLS) * FONT_CELL_H;
        this.ctx.drawImage(sheet, sx, sy, FONT_GW, FONT_GH,
            x, yy, FONT_GW * scale, FONT_GH * scale);
        x += FONT_CELL_W * scale;
    }
    return w;
};

Renderer.prototype.text_width = function(text, scale) {
    scale = scale || 2;
    var s = String(text).toUpperCase();
    return (s.length - 1) * FONT_CELL_W * scale + FONT_GW * scale;
};

// left-aligned variant of draw_text (same glyph blitting, no centering)
Renderer.prototype.draw_text_left = function(x, y, text, color, scale) {
    scale = scale || 2;
    var s = String(text).toUpperCase();
    var xx = Math.round(x), yy = Math.round(y);
    var sheet = this.font_tint(color);
    if (!sheet) { return this.text_width(s, scale); }
    for (var i = 0; i < s.length; i++) {
        var idx = FONT_CHARSET.indexOf(s.charAt(i));
        if (idx < 0) { idx = FONT_CHARSET.indexOf('?'); }
        var sx = (idx % FONT_COLS) * FONT_CELL_W;
        var sy = Math.floor(idx / FONT_COLS) * FONT_CELL_H;
        this.ctx.drawImage(sheet, sx, sy, FONT_GW, FONT_GH,
            xx, yy, FONT_GW * scale, FONT_GH * scale);
        xx += FONT_CELL_W * scale;
    }
    return this.text_width(s, scale);
};

// shadow pass for draw_text_sh / draw_text_left_sh: an optional blur (px)
// softens the shadow via ctx.filter (browsers without canvas filter support
// ignore the assignment and draw the plain shadow) and halves its opacity,
// so the shadow reads as a soft halo instead of a dark duplicate of the text
Renderer.prototype.text_shadow_pass = function(blur, draw) {
    var ctx = this.ctx;
    var prevFilter = ctx.filter, prevAlpha = ctx.globalAlpha;
    if (blur) {
        ctx.filter = 'blur(' + blur + 'px)';
        ctx.globalAlpha = prevAlpha * 0.5;
    }
    draw();
    ctx.filter = prevFilter;
    ctx.globalAlpha = prevAlpha;
};

// centered text with an offset shadow (HUD/screen labels)
Renderer.prototype.draw_text_sh = function(cx, y, text, color, scale, shadow, blur) {
    var off = Math.max(1, (scale || 2) - 1);
    var self = this;
    this.text_shadow_pass(blur, function() {
        self.draw_text(cx + off, y + off, text, shadow || '#5b4636', scale);
    });
    return this.draw_text(cx, y, text, color, scale);
};

Renderer.prototype.draw_text_left_sh = function(x, y, text, color, scale, shadow, blur) {
    var off = Math.max(1, (scale || 2) - 1);
    var self = this;
    this.text_shadow_pass(blur, function() {
        self.draw_text_left(x + off, y + off, text, shadow || '#5b4636', scale);
    });
    return this.draw_text_left(x, y, text, color, scale);
};

// sprite tiled 1:1 over a w x h rect (w/h multiples of the sprite size) —
// lets a 16x16 UI sprite render chunky at 32x32 without scaling (M9 stars)
Renderer.prototype.sprite_tiled = function(name, x, y, w, h) {
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) {
        this.ctx.fillStyle = '#c0c';
        this.ctx.fillRect(Math.round(x), Math.round(y), w, h);
        return;
    }
    for (var ty = 0; ty < h; ty += f.h) {
        for (var tx = 0; tx < w; tx += f.w) {
            this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h,
                Math.round(x + tx), Math.round(y + ty), f.w, f.h);
        }
    }
};

// rotated sprite (90-degree multiples only, pixel-exact) centered on cx,cy
Renderer.prototype.sprite_rot = function(name, cx, cy, rot) {
    var f = this.frames && this.frames[name];
    cx = Math.round(cx); cy = Math.round(cy);
    if (f && this.atlas) {
        this.ctx.save();
        this.ctx.translate(cx, cy);
        if (rot) { this.ctx.rotate(rot * Math.PI / 180); }
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, -f.w / 2, -f.h / 2, f.w, f.h);
        this.ctx.restore();
    } else {
        this.ctx.fillStyle = '#c0c';
        this.ctx.fillRect(cx - 8, cy - 8, 16, 16);
    }
};

