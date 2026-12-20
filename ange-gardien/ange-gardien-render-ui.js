/* ange-gardien-render-ui.js — renderer module: the M9 in-canvas UI kit
   (pixel buttons / panels / checkboxes / dim). Widgets are plain rects in
   framebuffer coords, owned by the UI layer:
   { action, x, y, w, h, label?, icon?, rot?, badge?, disabled?, selected?,
     accent?, focused?, pressed?, text_scale?, data? }
   Loaded after ange-gardien-render.js, in the same shared global scope.
   Not loaded by the gjs tests. */

/* ---------- M9 in-canvas UI kit (pixel buttons / panels / checkboxes) ----------
   Widgets are plain rects in framebuffer coords, owned by the UI layer:
   { action, x, y, w, h, label?, icon?, rot?, badge?, disabled?, selected?,
     accent?, focused?, pressed?, text_scale?, data? } */

Renderer.prototype.draw_button = function(b) {
    var ctx = this.ctx;
    var x = Math.round(b.x), y = Math.round(b.y), w = Math.round(b.w), h = Math.round(b.h);
    var dy = b.pressed ? 1 : 0;
    var hover = b.hover && !b.disabled;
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
    if (f) {
        this.ctx.save();
        this.ctx.translate(cx0 + iw / 2, cy + ih / 2);
        if (b.rot) { this.ctx.rotate(b.rot * Math.PI / 180); }
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, -iw / 2, -ih / 2, iw, ih);
        this.ctx.restore();
        cx0 += iw + 4;
    }
    if (label) {
        this.draw_text_left(cx0, cy, label, b.disabled ? '#9a94a0' : (b.label_color || '#3a2f26'), scale);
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

