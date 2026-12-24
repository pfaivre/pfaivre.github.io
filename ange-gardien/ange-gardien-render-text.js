
var FONT_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +!?,.:-\'()/%ÉÈÀÇ★☆●○∞ÂÊÎÔÙÛabcdefghijklmnopqrstuvwxyzàâçéèêëîïôùûü—=;';
var FONT_COLS = 16, FONT_CELL_W = 6, FONT_CELL_H = 8, FONT_GW = 5, FONT_GH = 8;

Renderer.prototype.font_tint = function(color) {
    if (!this._fontCache) { this._fontCache = {}; }
    return this.tinted_frame('font', color, this._fontCache);
};

// pixel text centered on cx, top at y; integer scale >= 1. Mixed case is
// rendered as written (lowercase glyphs have their own sheet rows). Returns width.
// Missing font sheet -> nothing drawn (never a crash).
Renderer.prototype.draw_text = function(cx, y, text, color, scale) {
    scale = scale || 2;
    var s = String(text);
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
    var s = String(text);
    return (s.length - 1) * FONT_CELL_W * scale + FONT_GW * scale;
};

Renderer.prototype.draw_text_left = function(x, y, text, color, scale) {
    scale = scale || 2;
    var s = String(text);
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

Renderer.prototype.text_shadow_pass = function(blur, draw, opacity) {
    var ctx = this.ctx;
    var prevFilter = ctx.filter, prevAlpha = ctx.globalAlpha;
    if (blur) { ctx.filter = 'blur(' + blur + 'px)'; }
    if (blur || opacity !== undefined) {
        ctx.globalAlpha = prevAlpha * (opacity === undefined ? 0.5 : opacity);
    }
    draw();
    ctx.filter = prevFilter;
    ctx.globalAlpha = prevAlpha;
};

Renderer.prototype.draw_text_sh = function(cx, y, text, color, scale, shadow, blur, opacity) {
    var off = Math.max(1, (scale || 2) - 1);
    var self = this;
    this.text_shadow_pass(blur, function() {
        self.draw_text(cx + off, y + off, text, shadow || '#5b4636', scale);
    }, opacity);
    return this.draw_text(cx, y, text, color, scale);
};

Renderer.prototype.draw_text_left_sh = function(x, y, text, color, scale, shadow, blur, opacity) {
    var off = Math.max(1, (scale || 2) - 1);
    var self = this;
    this.text_shadow_pass(blur, function() {
        self.draw_text_left(x + off, y + off, text, shadow || '#5b4636', scale);
    }, opacity);
    return this.draw_text_left(x, y, text, color, scale);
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

