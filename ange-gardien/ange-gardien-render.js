/* ange-gardien-render.js — canvas renderer for Ange gardien.
   Loaded after sprites-pixel-data.js and ange-gardien-engine.js, in one shared global
   scope. Owns the <canvas>: sprite atlas loading, layered drawing (background /
   board / dynamic), the rAF-driven fixed-timestep loop (the engine steps at
   SIM_STEP_MS per cell; rendering interpolates between cells for fluid motion),
   particles, floating texts, and Toudou's animator.
   Pure presentation: all game state lives in the engine's run object; this
   file only reads it and calls step_run(). Not loaded by the gjs tests. */

var RENDER_W = 544;      // M7 (SPEC §9.1): low-def pixel framebuffer, island layout
var RENDER_H = 416;       // 32 px sky-horizon strip on top, board 15x10 at (32,32),
                         // 1-tile water margin left/right/bottom, 32 px HUD deck at
                         // the very bottom (rows 384-415, drawn in M9)
var SIM_STEP_MS = 220;   // one grid cell per simulation step
var CELL = 32;           // fixed tile size in framebuffer pixels
var SKY_H = 32;          // sky-horizon strip height
var BOARD_OX = 32;
var BOARD_OY = 32;
// M7+: SPRITES (from sprites-pixel-data.js) is pure pixel art (PNG data-URIs) —
// every sprite is drawn at native size; the old SVG placeholder pack is gone and
// there is no fallback path.

/* ---------- easings ---------- */

function ease_in_out(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

function angle_for_dir(dir) { return dir * 90 - 90; } // 0 up, 1 right, 2 down, 3 left (Toudou sprite faces right)
function arrow_angle_for(dir) { return dir * 90; }      // arrow.px (24x24) points up: 0 up, 1 right, ...

function shortest_angle_delta(from, to) {
    var d = (to - from) % 360;
    if (d > 180) { d -= 360; }
    if (d < -180) { d += 360; }
    return d;
}

/* ---------- sprite atlas ----------
   Decodes the SPRITES data-URIs into images and shelf-packs them into one
   atlas canvas; frames maps name -> {x, y, w, h} in the atlas. */

function load_sprites(on_done) {
    var names = Object.keys(SPRITES).sort();
    var frames = {};
    var imgs = {};
    var loaded = 0;
    if (names.length === 0) { on_done(frames, null); return; }
    function finish() {
        var shelfW = 1024, x = 0, y = 0, rowH = 0;
        for (var i = 0; i < names.length; i++) {
            var img = imgs[names[i]];
            if (!img) { frames[names[i]] = null; continue; }
            if (x + img.width > shelfW) { x = 0; y += rowH; rowH = 0; }
            frames[names[i]] = { x: x, y: y, w: img.width, h: img.height };
            x += img.width;
            rowH = Math.max(rowH, img.height);
        }
        var atlas = document.createElement('canvas');
        atlas.width = shelfW;
        atlas.height = Math.max(1, y + rowH);
        var c = atlas.getContext('2d');
        c.imageSmoothingEnabled = false; // packed 1:1, never scaled
        for (i = 0; i < names.length; i++) {
            img = imgs[names[i]];
            var f = frames[names[i]];
            if (img && f) { c.drawImage(img, f.x, f.y); }
        }
        on_done(frames, atlas);
    }
    names.forEach(function(name) {
        var img = new Image();
        img.onload = function() { imgs[name] = img; if (++loaded === names.length) { finish(); } };
        img.onerror = function() { imgs[name] = null; if (++loaded === names.length) { finish(); } };
        img.src = SPRITES[name];
    });
}

/* ---------- renderer ---------- */

function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false; // M7: sharp pixels, always
    this.frames = null;
    this.atlas = null;
    this.map = null;
    this.run = null;
    this.cell = CELL;
    this.ox = BOARD_OX;
    this.oy = BOARD_OY;
    this.bg = null;      // offscreen: sky, sun, hills, grass (static per map)
    this.board = null;   // offscreen: tiles + walls/bushes/carrots/arrows/start
    this.clouds = [];
    this.coins = [];     // [{x, y, tier, phase}] still on the board
    this.carrots = {};   // "x,y" -> true for carrots not yet collected
    this.vegetables = {}; // "x,y" -> true for the Jackpotager vegetable not yet collected (A18)
    this.armedMines = {}; // "x,y" -> true for mines armed during the run
    this.particles = [];
    this.texts = [];
    this.acc = 0;
    this.lastTs = -1;
    this.elapsed = 0;
    this.toudou = { fx: 0, fy: 0, tx: 0, ty: 0, angle: 0, targetAngle: 0, anim: 'idle', animT: 0, blinkAt: 2000 };
    this.cursor = null;  // {x, y} keyboard grid cursor, drawn while placing
    this.shakeT = 0;
    this.shakeMag = 0;
    this.on_event = null; // ui hook for audio: fn(kind, ev)
    // M9: in-canvas screen state — the UI layer sets screen_name + ui_draw; the
    // renderer then draws only the board scene on 'game' and delegates the rest
    // (screens, HUD deck, modals, focus ring) to ui_draw.
    this.screen_name = 'game';
    this.menu_bg = false;   // true -> water+sky only (no island shore / HUD deck band)
    this.ui_draw = null;     // fn(renderer, dt) set by ange-gardien-ui.js
    this.deck_flash = 0;    // elapsed timestamp until which the timer bar flashes (A15 auto-launch)
    this.shimmer = [];      // M9: 2-frame water shimmer speckle positions
    this.reduced = (typeof matchMedia === 'function') &&
        matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resize();
}

Renderer.prototype.resize = function() {
    // M7: the canvas attributes ARE the low-def framebuffer; CSS (image-rendering:
    // pixelated) upscales sharply, incl. on hidpi. No dpr backing store anymore.
    this.canvas.width = RENDER_W;
    this.canvas.height = RENDER_H;
    this.ctx.imageSmoothingEnabled = false;
};

Renderer.prototype.load = function(on_done) {
    var self = this;
    load_sprites(function(frames, atlas) {
        self.frames = frames;
        self.atlas = atlas;
        on_done(frames);
    });
};

// sprite draw helper; missing sprite -> magenta placeholder (never a crash).
// M7: all destination rects are rounded to integer pixels (sharp, no smoothing).
Renderer.prototype.sprite = function(name, dx, dy, dw, dh) {
    var f = this.frames && this.frames[name];
    dx = Math.round(dx); dy = Math.round(dy); dw = Math.round(dw); dh = Math.round(dh);
    if (f && this.atlas) {
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
    } else {
        this.ctx.fillStyle = '#c0c';
        this.ctx.fillRect(dx, dy, dw, dh);
    }
};

/* ---------- M7 pixel font (font.px sheet: 5x7 glyphs in 6x8 cells, 16 cols) ----------
   Keep FONT_CHARSET in sync with the charset comment in sprites-pixel/font.px. */
var FONT_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +!?,.:-\'()/%ÉÈÀÇ★☆●○∞';
var FONT_COLS = 16, FONT_CELL_W = 6, FONT_CELL_H = 8, FONT_GW = 5, FONT_GH = 7;

// white font sheet re-tinted to `color` (cached per color, capped; source-in
// composite). Returns null when the font sprite is missing/undecoded.
Renderer.prototype.font_tint = function(color) {
    if (!this._fontCache) { this._fontCache = {}; }
    if (this._fontCache[color]) { return this._fontCache[color]; }
    var f = this.frames && this.frames['font'];
    if (!f || !this.atlas) { return null; }
    if (Object.keys(this._fontCache).length > 32) { this._fontCache = {}; } // few literal colors in practice
    var cv = document.createElement('canvas');
    cv.width = f.w; cv.height = f.h;
    var c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.drawImage(this.atlas, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, f.w, f.h);
    this._fontCache[color] = cv;
    return cv;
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

// centered text with a chunky offset shadow (HUD/screen labels)
Renderer.prototype.draw_text_sh = function(cx, y, text, color, scale, shadow) {
    var off = Math.max(1, (scale || 2) - 1);
    this.draw_text(cx + off, y + off, text, shadow || '#5b4636', scale);
    return this.draw_text(cx, y, text, color, scale);
};

Renderer.prototype.draw_text_left_sh = function(x, y, text, color, scale, shadow) {
    var off = Math.max(1, (scale || 2) - 1);
    this.draw_text_left(x + off, y + off, text, shadow || '#5b4636', scale);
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
    var f = b.icon && this.frames ? this.frames[b.icon] : null;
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

Renderer.prototype.set_map = function(map, run) {
    this.map = map;
    this.run = run;
    this.layout();
    this.build_bg();
    this.resync_pickups();
    var p = this.cell_px(map.start.x, map.start.y);
    this.toudou.fx = this.toudou.tx = p.x;
    this.toudou.fy = this.toudou.ty = p.y;
    this.toudou.angle = this.toudou.targetAngle = angle_for_dir(map.start.dir);
    this.toudou.anim = 'idle';
    this.acc = 0;
    this.lastTs = -1;
    this.particles = [];
    this.texts = [];
    this.shakeT = 0;
    this.armedMines = {};
    this.cursor = null; // keyboard cursor resets on a new map
    this.redraw_board();
};

Renderer.prototype.layout = function() {
    // M7: fixed pixel layout — all maps are 15x10 (A11), tile = 32 px, board at (32,32)
    // inside the 544x416 framebuffer (sky strip on top, water margin around, HUD deck at
    // the bottom).
    this.cell = CELL;
    this.ox = BOARD_OX;
    this.oy = BOARD_OY;
};

Renderer.prototype.cell_px = function(x, y) {
    return { x: this.ox + (x + 0.5) * this.cell, y: this.oy + (y + 0.5) * this.cell };
};

// client (mouse/touch) coordinates -> grid cell or null
Renderer.prototype.pick = function(clientX, clientY) {
    var r = this.canvas.getBoundingClientRect();
    var px = (clientX - r.left) * RENDER_W / r.width;
    var py = (clientY - r.top) * RENDER_H / r.height;
    var x = Math.floor((px - this.ox) / this.cell);
    var y = Math.floor((py - this.oy) / this.cell);
    if (!this.map || x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) { return null; }
    return { x: x, y: y };
};

Renderer.prototype.set_cursor = function(x, y) {
    this.cursor = (x === null || x === undefined) ? null : { x: x, y: y };
};

// (re)build the pickup lists (carrots, vegetable, coins) from the map — called on
// set_map and again on every poof, because a poof restores the map's original state
Renderer.prototype.resync_pickups = function() {
    var map = this.map;
    this.carrots = {};
    this.coins = [];
    this.vegetables = {};
    for (var y = 0; y < map.h; y++) {
        for (var x = 0; x < map.w; x++) {
            if (map.cells[y][x] === CELL_CARROT) { this.carrots[x + ',' + y] = true; }
            if (map.cells[y][x] === CELL_VEGETABLE) { this.vegetables[x + ',' + y] = true; } // A18
            if (map.coins[y][x] > 0) {
                this.coins.push({ x: x, y: y, tier: map.coins[y][x], phase: (x * 7 + y * 13) % 6 });
            }
        }
    }
};

/* ---------- static layers ---------- */

Renderer.prototype.build_bg = function() {
    // M7 island layout: pond everywhere, sky-horizon strip on the top 32 px, board
    // drawn on top by the board layer. All rects, all integer — pixel look.
    // M9: menu screens (menu_bg) get plain water+sky — no island shore, no HUD deck.
    var menu = this.menu_bg || !this.map;
    var rng = make_rng(this.map ? ((this.map.seed >>> 0) ^ 0x9e3779b9) : 0x51ab1e);
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    c.imageSmoothingEnabled = false;
    // water (the pond) with deterministic wave speckles on an 8 px period
    c.fillStyle = '#3f8fd2';
    c.fillRect(0, 0, RENDER_W, RENDER_H);
    for (var y = 0; y < RENDER_H; y += 8) {
        for (var x = 0; x < RENDER_W; x += 8) {
            if (rng() < 0.55) {
                c.fillStyle = rng() < 0.5 ? '#5aa8e0' : '#6cbce8';
                c.fillRect(x + 1 + ((rng() * 5) | 0), y + 1 + ((rng() * 5) | 0), 3, 1);
            }
        }
    }
    // sky-horizon strip: 3 flat bands + hills silhouette + dark horizon line
    c.fillStyle = '#6ec1f0'; c.fillRect(0, 0, RENDER_W, 11);
    c.fillStyle = '#9fdcf9'; c.fillRect(0, 11, RENDER_W, 10);
    c.fillStyle = '#cfefff'; c.fillRect(0, 21, RENDER_W, SKY_H - 21);
    for (x = 0; x < RENDER_W; x++) {
        var h = 3 + Math.round(3 * Math.sin(x / 34)) + Math.round(2 * Math.sin(x / 13 + 2));
        c.fillStyle = (x % 64 < 32) ? '#5aa84f' : '#6cbf5e';
        c.fillRect(x, SKY_H - h, 1, h);
    }
    c.fillStyle = '#2f6ea8'; c.fillRect(0, SKY_H - 1, RENDER_W, 1); // horizon line
    // M9: 2-frame water shimmer — a second speckle set drawn per-frame on
    // alternate ticks, only on open water (never over sky/board/deck)
    this.shimmer = [];
    var bx = BOARD_OX, by = BOARD_OY;
    var bw = this.map ? this.map.w * CELL : 0, bh = this.map ? this.map.h * CELL : 0;
    var deckTop = menu ? RENDER_H : RENDER_H - 32;
    for (y = SKY_H; y < deckTop; y += 8) {
        for (x = 0; x < RENDER_W; x += 8) {
            if (!menu && x >= bx - 8 && x < bx + bw + 8 && y >= by - 8 && y < by + bh + 8) { continue; }
            if (rng() < 0.3) { this.shimmer.push({ x: x + 1 + ((rng() * 5) | 0), y: y + 1 + ((rng() * 5) | 0) }); }
        }
    }
    if (!menu) {
        // shore: foam line on the water side of the board + darker water line outside it
        c.fillStyle = '#d8f3ff';
        c.fillRect(bx - 1, by, 1, bh);          // left shore
        c.fillRect(bx + bw, by, 1, bh);          // right shore
        c.fillRect(0, by + bh, RENDER_W, 1);    // bottom shore (full width)
        c.fillStyle = '#2f6ea8';
        c.fillRect(bx - 2, by, 1, bh);
        c.fillRect(bx + bw + 1, by, 1, bh);
        c.fillRect(0, by + bh + 1, RENDER_W, 1);
        // HUD deck: dedicated bottom 32 px strip (M9 fills it with palette/timer/buttons)
        c.fillStyle = '#2f6ea8';
        c.fillRect(0, RENDER_H - 32, RENDER_W, 32);
        c.fillStyle = '#1f4e75';
        c.fillRect(0, RENDER_H - 32, RENDER_W, 1); // deck divider
    }
    this.bg = bg;
    // sun + clouds live in the sky strip, drawn per frame from the atlas in draw()
    this.clouds = [];
    for (var i = 0; i < 3; i++) {
        this.clouds.push({
            sprite: i % 2 === 0 ? 'cloud-1' : 'cloud-2',
            x: rng() * RENDER_W,
            y: 3 + rng() * (SKY_H - 14),
            speed: 4 + rng() * 7
        });
    }
};

Renderer.prototype.redraw_board = function() {
    var m = this.map;
    if (!this.board) {
        this.board = document.createElement('canvas');
        this.board.width = RENDER_W;
        this.board.height = RENDER_H;
    }
    var c = this.board.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, RENDER_W, RENDER_H);
    var self = this;
    // pixel sprite at native size, centered in the cell; tall sprites (dh > cell)
    // are bottom-anchored so they overflow into the tile above. Missing sprite ->
    // magenta placeholder, never a crash. Optional lift raises the sprite by that
    // many px (bushes: 1/4 cell, so they read as sitting back on the tile,
    // not on the bottom edge — review 2026-12-19). Optional flip mirrors the
    // sprite horizontally around the cell center (carrots: per-cell orientation
    // from carrot_flipped; pixel-exact because the cell center is integer and
    // the sprite width is even).
    function cell_sprite(name, x, y, rot, lift, flip) {
        var p = self.cell_px(x, y);
        var f = self.frames && self.frames[name];
        var dw = f ? f.w : self.cell;
        var dh = f ? f.h : self.cell;
        var dy = lift || 0;
        if (!f || !self.atlas) {
            c.fillStyle = '#c0c';
            c.fillRect(Math.round(p.x - dw / 2), Math.round(p.y - dh / 2), dw, dh);
            return;
        }
        c.save();
        c.translate(p.x, p.y);
        if (rot) { c.rotate(rot * Math.PI / 180); } // only 90-degree multiples (pixel-exact)
        if (flip) { c.scale(-1, 1); }
        if (dh > self.cell) {
            c.drawImage(self.atlas, f.x, f.y, f.w, f.h, -dw / 2, self.cell / 2 - dh - dy, dw, dh);
        } else {
            c.drawImage(self.atlas, f.x, f.y, f.w, f.h, -dw / 2, -dh / 2 - dy, dw, dh);
        }
        c.restore();
    }
    // M8: terrain autotiling — every cell draws its tile-<kind>-blobNN variant
    // (kind from the cell value, 8-neighbour mask from the current cells grid,
    // so wall toggles and katana cuts are picked up by the redraw_board calls
    // the event handlers already make). Wall variants are 32x40 tall sprites,
    // bottom-anchored like before; clusters merge because a wall only shows
    // its front/side shading where the neighbour is not a wall.
    // One single row-major pass for terrain + objects + items: tall sprites
    // overflow into the cell ABOVE, and lower rows are nearer the viewer, so a
    // wall one tile below a bush correctly draws OVER the bush (review
    // 2026-12-19: bushes above a wall must read behind it).
    // M7: strict every-other-tile darkening (x+y odd) — a counting aid for the
    // player on the plain field; applied to the grass layer only, so adjacent
    // wall / cut cells keep identical brightness (seamless junctions)
    function darken_cell(x, y) {
        if ((x + y) % 2 === 1) {
            c.fillStyle = 'rgba(10,40,5,0.08)';
            c.fillRect(self.ox + x * self.cell, self.oy + y * self.cell, self.cell, self.cell);
        }
    }
    for (var y = 0; y < m.h; y++) {
        for (var x = 0; x < m.w; x++) {
            var t = m.cells[y][x];
            var kind = autotile_kind(t);
            if (kind !== 'grass') {
                // cut/wall cells draw the grass layer UNDER their variant first, so
                // the 2px chamfered outer corners show grass (rounded bounds)
                cell_sprite(autotile_sprite_name('grass',
                    autotile_cell_mask(m.w, m.h, m.cells, x, y, 'grass')), x, y, 0);
                darken_cell(x, y);
            }
            cell_sprite(autotile_sprite_name(kind,
                autotile_cell_mask(m.w, m.h, m.cells, x, y)), x, y, 0);
            if (kind === 'grass') { darken_cell(x, y); }
            if (t === CELL_WALL_DOWN) { cell_sprite('wall-down', x, y); }
            else if (t === CELL_TOGGLE) { cell_sprite('toggle', x, y); }
            else if (t === CELL_BUSH) { cell_sprite(BUSH_SPRITES[bush_sprite_index(m.seed, x, y)], x, y, 0, self.cell / 4); }
            else if (t === CELL_MINE) { cell_sprite('mine', x, y); }
            else if (t === CELL_START) { cell_sprite('start', x, y); }
            else if (t === CELL_CARROT && this.carrots[x + ',' + y]) { cell_sprite('carrot', x, y, 0, 0, carrot_flipped(m.seed, x, y)); }
            else if (t === CELL_VEGETABLE && this.vegetables[x + ',' + y]) {
                // A18: the Jackpotager vegetable (a CELL_VEGETABLE always has map.vegetable)
                cell_sprite(VEGETABLE_BY_ID[m.vegetable.id].sprite, x, y);
            }
            // player arrows and katanas on top of the cell
            if (this.run) {
                var a = this.run.arrows[y][x];
                if (a >= 0) { cell_sprite('arrow', x, y, arrow_angle_for(a)); }
                if (this.run.katanas[y][x]) { cell_sprite('katana', x, y); }
            }
        }
    }
};

// UI entry point after any placement change: resync the board layer
Renderer.prototype.sync = function() { this.redraw_board(); };

/* ---------- juice ---------- */

Renderer.prototype.burst = function(px, py, colors, n, speed, shape) {
    if (this.reduced) { n = Math.min(n, 4); }
    for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2;
        var v = (0.4 + Math.random() * 0.6) * speed;
        this.particles.push({
            x: px, y: py,
            vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.35,
            life: 0, max: 500 + Math.random() * 450,
            size: 4 + Math.random() * 7,
            color: colors[(Math.random() * colors.length) | 0],
            shape: shape || (Math.random() < 0.3 ? 'star' : 'circle'),
            grav: 0.00045
        });
    }
};

Renderer.prototype.float_text = function(px, py, text, color, scale) {
    this.texts.push({ x: px, y: py, text: text, color: color || '#fff', scale: scale || 2, life: 0, max: 1000 });
};

Renderer.prototype.shake = function(ms, mag) {
    if (this.reduced) { return; }
    this.shakeT = ms;
    this.shakeMag = mag;
};

// katana slash FX, called from apply_events when a katana cut lands
Renderer.prototype.katana_fx = function(x, y) {
    var p = this.cell_px(x, y);
    this.burst(p.x, p.y, ['#58b368', '#6cc47a', '#a5e3ae', '#e8f9e8'], 14, 0.24);
    this.float_text(p.x, p.y - this.cell * 0.6, 'Coupé !', '#3f7d46');
    this.shake(140, 3);
};

/* ---------- engine events -> animation ---------- */

Renderer.prototype.remove_coin = function(x, y) {
    for (var i = 0; i < this.coins.length; i++) {
        if (this.coins[i].x === x && this.coins[i].y === y) { this.coins.splice(i, 1); return true; }
    }
    return false;
};

// coin pickup FX (walked-on and A19 aimant coins share it)
Renderer.prototype.coin_fx = function(x, y, tier, value) {
    var p = this.cell_px(x, y);
    var colors = tier === 3 ? ['#d84b3b', '#f5a09a', '#ffd166'] :
        (tier === 2 ? ['#3b7dd8', '#9cc3f5', '#ffd166'] : ['#2e9e4f', '#7ed491', '#ffd166']);
    this.burst(p.x, p.y, colors, 10, 0.18, 'star');
    this.float_text(p.x, p.y - this.cell * 0.6, '+' + value, '#b8860b');
};

Renderer.prototype.apply_events = function(evs) {
    for (var i = 0; i < evs.length; i++) {
        var ev = evs[i];
        if (this.on_event) { this.on_event(ev.kind, ev); }
        if (ev.kind === 'move') {
            var from = { x: this.toudou.tx, y: this.toudou.ty };
            var to = this.cell_px(ev.x, ev.y);
            this.toudou.fx = from.x; this.toudou.fy = from.y;
            this.toudou.tx = to.x; this.toudou.ty = to.y;
            this.toudou.targetAngle = angle_for_dir(this.run.dir);
            if (ev.carrot) {
                delete this.carrots[ev.x + ',' + ev.y];
                this.redraw_board();
                this.toudou.anim = 'eat';
                this.toudou.animT = 0;
                var cp = this.cell_px(ev.x, ev.y);
                this.burst(cp.x, cp.y, ['#f7941e', '#6cc47a', '#ffd166'], 14, 0.22);
                this.float_text(cp.x, cp.y - this.cell * 0.6, 'Miam !', '#e07b1f', 3);
            }
            if (ev.coin) {
                this.remove_coin(ev.x, ev.y);
                this.coin_fx(ev.x, ev.y, ev.coin, ev.coin_value);
            }
            if (ev.vegetable) {
                // A18: vegetable pickup — bigger sparkle burst than a carrot/coin
                delete this.vegetables[ev.x + ',' + ev.y];
                this.redraw_board();
                this.toudou.anim = 'eat';
                this.toudou.animT = 0;
                var vp = this.cell_px(ev.x, ev.y);
                this.burst(vp.x, vp.y, ['#ffd166', '#ff9fb8', '#9cc3f5', '#7ed491', '#c3a6ff', '#ffffff'], 26, 0.3, 'star');
                this.float_text(vp.x, vp.y - this.cell * 0.6, 'Légume !', '#8c6f4e');
            }
            if (ev.aimant_coins) {
                // A19 Aimant: magnet-collected coins fly off the board like walked-on ones
                for (var ac = 0; ac < ev.aimant_coins.length; ac++) {
                    this.remove_coin(ev.aimant_coins[ac].x, ev.aimant_coins[ac].y);
                    this.coin_fx(ev.aimant_coins[ac].x, ev.aimant_coins[ac].y,
                        ev.aimant_coins[ac].tier, ev.aimant_coins[ac].value);
                }
            }
            if (ev.katana) {
                this.redraw_board(); // cut bushes disappeared from the map
                this.katana_fx(ev.x, ev.y);
                for (var ki = 0; ki < ev.katana.cut.length; ki++) {
                    var kc = this.cell_px(ev.katana.cut[ki].x, ev.katana.cut[ki].y);
                    this.burst(kc.x, kc.y, ['#58b368', '#6cc47a', '#a5e3ae'], 8, 0.2);
                }
                // (the "Coupé !" float is done by katana_fx above — not twice)
            }
            if (ev.mines_armed) {
                for (var mi = 0; mi < ev.mines_armed.length; mi++) {
                    this.armedMines[ev.mines_armed[mi].x + ',' + ev.mines_armed[mi].y] = true;
                    var ac = this.cell_px(ev.mines_armed[mi].x, ev.mines_armed[mi].y);
                    this.burst(ac.x, ac.y, ['#ff5a4e', '#ffd166'], 6, 0.12, 'star');
                }
            }
            if (ev.arrow_consumed !== undefined) {
                this.redraw_board(); // the arrow disappeared from the board (A14)
            }
            if (ev.toggle) {
                this.redraw_board(); // all walls flipped raised <-> lowered (A17)
                var tp = this.cell_px(ev.x, ev.y);
                this.burst(tp.x, tp.y, ['#e2dccb', '#f5a09a', '#ffd166'], 12, 0.2, 'star');
                this.float_text(tp.x, tp.y - this.cell * 0.6, 'Murs basculés !', '#8c6f4e');
                this.shake(160, 3);
            }
        } else if (ev.kind === 'launch' || ev.kind === 'auto_launch') {
            // (re)launch resets the engine's mine arming: resync the blink markers
            this.armedMines = {};
            if (this.run) {
                for (var mk2 in this.run.mine_state) { this.armedMines[mk2] = true; }
            }
            if (ev.kind === 'auto_launch') {
                var lp = this.cell_px(this.run.x, this.run.y);
                this.burst(lp.x, lp.y, ['#ffd166', '#9cc3f5', '#fff'], 10, 0.18);
                this.deck_flash = this.elapsed + 900; // M9: timer bar flashes at 0 (A15)
            }
        } else if (ev.kind === 'poof') {
            // stop-like restart: the engine has already restored the map's cells
            // (walls un-flipped, katana cuts undone) and the pickups — resync the
            // renderer's pickup lists and mine markers, then redraw the board
            this.resync_pickups();
            this.armedMines = {};
            this.redraw_board();
            var pp = this.cell_px(ev.x, ev.y);
            this.burst(pp.x, pp.y, ['#ffffff', '#eceef5', '#cfd0dd', '#f8f8fc'], 26, 0.15);
            this.float_text(pp.x, pp.y - this.cell * 0.6, 'Poof !', '#8a8a99');
            var sp = this.cell_px(this.run.x, this.run.y);
            this.toudou.fx = this.toudou.tx = sp.x;
            this.toudou.fy = this.toudou.ty = sp.y;
            this.toudou.angle = this.toudou.targetAngle = angle_for_dir(this.run.dir);
            this.toudou.anim = 'idle';
            this.toudou.animT = 0;
        } else if (ev.kind === 'bounce') {
            this.toudou.targetAngle = angle_for_dir(this.run.dir);
            var bp = this.cell_px(this.run.x, this.run.y);
            this.burst(bp.x, bp.y, ['#8fd07a', '#6db85e', '#e8e0c8'], 8, 0.15);
        } else if (ev.kind === 'won') {
            this.toudou.anim = 'win';
            this.toudou.animT = 0;
            var center = this.cell_px(ev.x, ev.y);
            this.burst(center.x, center.y - this.cell, ['#ffd166', '#ff9fb8', '#9cc3f5', '#7ed491', '#c3a6ff'], 46, 0.34);
            this.shake(220, 4);
        } else if (ev.kind === 'mine' || ev.kind === 'mine_boom') {
            // explosion on the mine cell
            var mp = this.cell_px(ev.mine.x, ev.mine.y);
            this.burst(mp.x, mp.y, ['#ff5a4e', '#ffd166', '#3a3a42', '#8a8a92'], 30, 0.4);
            this.float_text(mp.x, mp.y - this.cell * 0.5, 'BOUM !', '#d84b3b', 3);
            this.toudou.anim = 'dizzy';
            this.toudou.animT = 0;
            this.shake(450, 10);
        } else if (ev.kind === 'wall' || ev.kind === 'off_grid' || ev.kind === 'loop') {
            this.toudou.anim = 'dizzy'; this.toudou.animT = 0; this.shake(300, 6);
        }
    }
};

/* ---------- main loop ---------- */

Renderer.prototype.frame = function(ts) {
    if (this.lastTs < 0) { this.lastTs = ts; }
    var dt = Math.min(ts - this.lastTs, 100);
    this.lastTs = ts;
    this.elapsed += dt;
    if (this.run && this.run.state === 'running') {
        this.acc += dt;
        var guard = 0;
        while (this.acc >= SIM_STEP_MS && this.run.state === 'running' && guard++ < 8) {
            this.acc -= SIM_STEP_MS;
            this.apply_events(step_run(this.run));
        }
        if (this.run.state !== 'running') { this.acc = 0; }
    } else {
        this.acc = 0;
    }
    this.draw(dt);
};

Renderer.prototype.draw = function(dt) {
    var ctx = this.ctx;
    // particles
    var i;
    for (i = this.particles.length - 1; i >= 0; i--) {
        var p = this.particles[i];
        p.life += dt;
        if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.grav * dt;
    }
    // texts
    for (i = this.texts.length - 1; i >= 0; i--) {
        var t = this.texts[i];
        t.life += dt;
        if (t.life >= t.max) { this.texts.splice(i, 1); }
    }
    // toudou facing easing
    var td = this.toudou;
    var da = shortest_angle_delta(td.angle, td.targetAngle);
    td.angle += da * Math.min(1, dt / 90);
    // blink timing (idle only)
    if (td.anim === 'idle') {
        td.blinkAt -= dt;
        if (td.blinkAt <= 0) { td.anim = 'blink'; td.animT = 0; td.blinkAt = 2200 + Math.random() * 2200; }
    } else if (td.anim === 'blink') {
        td.animT += dt;
        if (td.animT > 160) { td.anim = 'idle'; }
    } else if (td.anim === 'eat') {
        td.animT += dt;
        if (td.animT > 480) { td.anim = 'idle'; }
    }

    ctx.clearRect(0, 0, RENDER_W, RENDER_H);
    ctx.save();
    if (this.shakeT > 0) {
        this.shakeT -= dt;
        var m = this.shakeMag * (this.shakeT > 0 ? 1 : 0);
        // M7: shake in whole framebuffer pixels
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * m), Math.round((Math.random() - 0.5) * 2 * m));
    }
    // background
    if (this.bg) { ctx.drawImage(this.bg, 0, 0); }
    // M9: 2-frame water shimmer on open water (skipped under reduced motion)
    if (this.shimmer.length && !this.reduced && (((this.elapsed / 420) | 0) % 2 === 0)) {
        ctx.fillStyle = '#8ecdf2';
        for (i = 0; i < this.shimmer.length; i++) {
            ctx.fillRect(this.shimmer[i].x, this.shimmer[i].y, 3, 1);
        }
    }
    // sun in the sky strip (native size)
    var sf = this.frames && this.frames['sun'];
    var sw = sf ? sf.w : 16;
    this.sprite('sun', RENDER_W - 8 - sw, Math.max(2, SKY_H - 6 - sw), sw, sw);
    // clouds drifting in the sky strip (native size)
    for (i = 0; i < this.clouds.length; i++) {
        var cl = this.clouds[i];
        var cx = ((cl.x + cl.speed * this.elapsed / 1000) % (RENDER_W + 80)) - 40;
        var cf = this.frames && this.frames[cl.sprite];
        this.sprite(cl.sprite, cx, cl.y, cf ? cf.w : 44, cf ? cf.h : 18);
    }
    // board + entities only on the game screen (M9: menu screens draw water/sky only)
    var in_game = this.screen_name === 'game';
    // board
    if (in_game && this.board) { ctx.drawImage(this.board, 0, 0); }
    // armed mines blink red above the board
    for (var mk in (in_game ? this.armedMines : {})) {
        var parts = mk.split(',');
        var mpx = this.cell_px(+parts[0], +parts[1]);
        var pulse = this.reduced ? 0.75 : 0.45 + 0.4 * Math.sin(this.elapsed / 90);
        ctx.fillStyle = 'rgba(255, 70, 50, ' + pulse + ')';
        ctx.beginPath();
        ctx.arc(mpx.x, mpx.y, this.cell * 0.3, 0, Math.PI * 2);
        ctx.fill();
    }
    // coins above the board, native size, gentle integer bob (spin frames land in M11)
    for (i = 0; in_game && i < this.coins.length; i++) {
        var cn = this.coins[i];
        cn.phase += dt * 0.004;
        var pp2 = this.cell_px(cn.x, cn.y);
        var cname = 'coin-' + cn.tier;
        var cf2 = this.frames && this.frames[cname];
        var cw = cf2 ? cf2.w : this.cell * 0.62;
        var chh = cf2 ? cf2.h : this.cell * 0.62;
        var bob = this.reduced ? 0 : Math.round(Math.sin(cn.phase * 0.7) * 2);
        this.sprite(cname, pp2.x - cw / 2, pp2.y - chh / 2 + bob, cw, chh);
    }
    // Toudou
    if (in_game && this.run) {
        var t01 = this.reduced ? 1 : Math.min(1, this.acc / SIM_STEP_MS);
        var e = ease_in_out(t01);
        var px = td.fx + (td.tx - td.fx) * e;
        var py = td.fy + (td.ty - td.fy) * e;
        // M7: hop arc and win pulse quantized to whole framebuffer pixels
        var hop = (this.run.state === 'running' && !this.reduced && t01 < 1)
            ? Math.round(Math.sin(Math.PI * t01) * this.cell * 0.38) : 0;
        var winPulse = (td.anim === 'win' && !this.reduced) ? Math.round(Math.abs(Math.sin(this.elapsed / 160)) * this.cell * 0.14) : 0;
        py -= hop + winPulse;
        var anim = 'idle';
        if (td.anim === 'blink') { anim = 'blink'; }
        else if (td.anim === 'dizzy') { anim = 'dizzy'; }
        else if (td.anim === 'win') { anim = 'win'; }
        else if (this.run.state === 'running' && hop > 0) { anim = 'air'; }
        // (eat has no special frames — review 2026-12-19 — it falls through to idle)
        // pixel sprite at native size. idle/win/dizzy ALWAYS face the camera (base
        // sprite = front view); blink/air get a dedicated sprite per direction
        // (-up = seen from his back, -right/-left = 3/4 views, down = base front view).
        // No runtime rotation; no sub-pixel squash (M11 lands as frames)
        var dir = ((Math.round(td.angle / 90) + 1) % 4 + 4) % 4; // 0 up, 1 right, 2 down, 3 left
        var frame;
        if (anim === 'idle' || anim === 'win' || anim === 'dizzy' || dir === 2) {
            frame = 'toudou-' + anim;
        } else {
            frame = 'toudou-' + anim + '-' + DIR_NAMES[dir];
        }
        var tf = this.frames && this.frames[frame];
        var ts2 = tf ? tf.w : this.cell * 1.28;
        ctx.save();
        ctx.translate(Math.round(px), Math.round(py));
        this.sprite(frame, -ts2 / 2, -ts2 / 2, ts2, ts2);
        ctx.restore();
        // halo floats above the head (screen space, no rotation), native size
        var haloBob = this.reduced ? 0 : Math.round(Math.sin(this.elapsed / 320) * 2);
        var hf = this.frames && this.frames['halo'];
        if (hf) {
            this.sprite('halo', Math.round(px) - hf.w / 2,
                Math.round(py - ts2 / 2 - hf.h - 1 + haloBob), hf.w, hf.h);
        } else {
            this.sprite('halo', Math.round(px) - this.cell * 0.34,
                Math.round(py - ts2 * 0.62 + haloBob) - this.cell * 0.13,
                this.cell * 0.68, this.cell * 0.26);
        }
    }
    // particles
    for (i = 0; i < this.particles.length; i++) {
        p = this.particles[i];
        var a = 1 - p.life / p.max;
        ctx.globalAlpha = a;
        if (p.shape === 'star') {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.life / 300);
            this.sprite('star', -p.size / 2, -p.size / 2, p.size, p.size);
            ctx.restore();
        } else {
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * a * 0.8 + 1, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.globalAlpha = 1;
    // floating texts — M7 pixel font (5x7 sheet, tinted), chunky offset shadow
    for (i = 0; i < this.texts.length; i++) {
        t = this.texts[i];
        var ta = 1 - t.life / t.max;
        var ty = Math.round(t.y - t.life / 25);
        var ts = t.scale || 2;
        var off = Math.max(1, ts - 1);
        ctx.globalAlpha = ta;
        this.draw_text(t.x + off, ty + off, t.text, '#5b4636', ts);
        this.draw_text(t.x, ty, t.text, t.color, ts);
    }
    ctx.globalAlpha = 1;
    // keyboard cursor ring while placing
    if (in_game && this.cursor && this.run && this.run.state === 'placing') {
        var cp2 = this.cell_px(this.cursor.x, this.cursor.y);
        var pulse = this.reduced ? 0.9 : 0.75 + 0.25 * Math.sin(this.elapsed / 180);
        ctx.strokeStyle = 'rgba(255, 255, 255, ' + pulse + ')';
        ctx.lineWidth = 4;
        ctx.strokeRect(this.ox + this.cursor.x * this.cell + 3, this.oy + this.cursor.y * this.cell + 3,
            this.cell - 6, this.cell - 6);
        ctx.strokeStyle = 'rgba(91, 70, 54, 0.8)';
        ctx.lineWidth = 2;
        ctx.strokeRect(this.ox + this.cursor.x * this.cell + 3, this.oy + this.cursor.y * this.cell + 3,
            this.cell - 6, this.cell - 6);
    }
    ctx.restore();
    // M9: in-canvas screens / HUD deck / modals / focus ring, drawn unshaken on top
    if (this.ui_draw) { this.ui_draw(this, dt); }
};
