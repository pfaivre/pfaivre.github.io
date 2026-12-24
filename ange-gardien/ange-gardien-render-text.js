
var FONT_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +!?,.:-\'()/%ÉÈÀÇ★☆●○∞ÂÊÎÔÙÛabcdefghijklmnopqrstuvwxyzàâçéèêëîïôùûü—=;';
var FONT_COLS = 16, FONT_CELL_W = 6, FONT_CELL_H = 8, FONT_GW = 5, FONT_GH = 8;
var FONT_BIG_COLS = 16, FONT_BIG_CELL_W = 10, FONT_BIG_CELL_H = 16, FONT_BIG_GW = 8, FONT_BIG_GH = 14;

// Both fonts share FONT_CHARSET and the same sheet layout (16 columns);
// the big font is the dedicated large-text face (backlog 7): cap height 12,
// x-height rows 4-11, descenders rows 12-13, vs the small font's cap height 7.
// Metric descriptors are hoisted and shared: no per-call allocation in the
// render path. Callers must treat them as immutable.
var FONT_SMALL_METRICS = { sheet: 'font', cols: FONT_COLS, cw: FONT_CELL_W, ch: FONT_CELL_H, gw: FONT_GW, gh: FONT_GH };
var FONT_BIG_METRICS = { sheet: 'font-big', cols: FONT_BIG_COLS, cw: FONT_BIG_CELL_W, ch: FONT_BIG_CELL_H, gw: FONT_BIG_GW, gh: FONT_BIG_GH };
function font_metrics(big) {
    return big ? FONT_BIG_METRICS : FONT_SMALL_METRICS;
}

Renderer.prototype.font_tint = function(color, big) {
    if (!this._fontCache) { this._fontCache = {}; }
    return this.tinted_frame(font_metrics(big).sheet, color, this._fontCache);
};

// pixel text centered on cx, top at y; integer scale >= 1. Mixed case is
// rendered as written (lowercase glyphs have their own sheet rows). big
// selects the dedicated large-text font. Returns width.
// Missing font sheet -> nothing drawn (never a crash).
// Implemented as centering + draw_text_left so the glyph loop lives in one
// place only (the two used to drift apart).
Renderer.prototype.draw_text = function(cx, y, text, color, scale, big) {
    scale = scale || 2;
    var w = this.text_width(text, scale, big);
    return this.draw_text_left(Math.round(cx - w / 2), y, text, color, scale, big);
};

Renderer.prototype.text_width = function(text, scale, big) {
    scale = scale || 2;
    var m = font_metrics(big);
    var s = String(text);
    return (s.length - 1) * m.cw * scale + m.gw * scale;
};

// Vertical advance needed between two stacked shadowed text lines: glyph
// height plus the shadow offset used by draw_text_sh/draw_text_left_sh, so
// consecutive lines never overlap. Layout modules take this as minLineH.
Renderer.prototype.text_line_height = function(scale, big) {
    scale = scale || 2;
    var m = font_metrics(big);
    return m.gh * scale + Math.max(1, scale - 1);
};

// Largest integer scale <= desired at which text fits maxW (min 1).
Renderer.prototype.fit_text_scale = function(text, maxW, desired, big) {
    var w = this.text_width(text, desired, big);
    if (w <= maxW) { return desired; }
    return Math.max(1, Math.floor(desired * maxW / w));
};

Renderer.prototype.draw_text_left = function(x, y, text, color, scale, big) {
    scale = scale || 2;
    var m = font_metrics(big);
    var s = String(text);
    var xx = Math.round(x), yy = Math.round(y);
    var sheet = this.font_tint(color, big);
    if (!sheet) { return this.text_width(s, scale, big); }
    for (var i = 0; i < s.length; i++) {
        var idx = FONT_CHARSET.indexOf(s.charAt(i));
        if (idx < 0) { idx = FONT_CHARSET.indexOf('?'); }
        var sx = (idx % m.cols) * m.cw;
        var sy = Math.floor(idx / m.cols) * m.ch;
        this.ctx.drawImage(sheet, sx, sy, m.gw, m.gh,
            xx, yy, m.gw * scale, m.gh * scale);
        xx += m.cw * scale;
    }
    return this.text_width(s, scale, big);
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

Renderer.prototype.draw_text_sh = function(cx, y, text, color, scale, shadow, blur, opacity, big) {
    var off = Math.max(1, (scale || 2) - 1);
    var self = this;
    this.text_shadow_pass(blur, function() {
        self.draw_text(cx + off, y + off, text, shadow || '#5b4636', scale, big);
    }, opacity);
    return this.draw_text(cx, y, text, color, scale, big);
};

Renderer.prototype.draw_text_left_sh = function(x, y, text, color, scale, shadow, blur, opacity, big) {
    var off = Math.max(1, (scale || 2) - 1);
    var self = this;
    this.text_shadow_pass(blur, function() {
        self.draw_text_left(x + off, y + off, text, shadow || '#5b4636', scale, big);
    }, opacity);
    return this.draw_text_left(x, y, text, color, scale, big);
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

