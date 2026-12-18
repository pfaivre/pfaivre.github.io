/* ange-gardien-render.js — canvas renderer for Ange gardien.
   Loaded after sprites-data.js and ange-gardien-engine.js, in one shared global
   scope. Owns the <canvas>: sprite atlas loading, layered drawing (background /
   board / dynamic), the rAF-driven fixed-timestep loop (the engine steps at
   SIM_STEP_MS per cell; rendering interpolates between cells for fluid motion),
   tweens, particles, floating texts, and Toudou's animator.
   Pure presentation: all game state lives in the engine's run object; this
   file only reads it and calls step_run(). Not loaded by the gjs tests. */

var RENDER_W = 960;
var RENDER_H = 600;
var SIM_STEP_MS = 220;   // one grid cell per simulation step
var CELL_MAX = 96;

/* ---------- easings ---------- */

function ease_in_out(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
function ease_out_cubic(t) { return 1 - Math.pow(1 - t, 3); }
function ease_out_back(t) { var c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }

function angle_for_dir(dir) { return dir * 90 - 90; } // 0 up, 1 right, 2 down, 3 left (Toudou sprite faces right)
function arrow_angle_for(dir) { return dir * 90; }      // arrow.svg points up: 0 up, 1 right, ...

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
    this.frames = null;
    this.atlas = null;
    this.map = null;
    this.run = null;
    this.cell = 48;
    this.ox = 0;
    this.oy = 0;
    this.bg = null;      // offscreen: sky, sun, hills, grass (static per map)
    this.board = null;   // offscreen: tiles + walls/bushes/carrots/arrows/start
    this.clouds = [];
    this.plants = [];    // tufts + flowers swaying per frame
    this.coins = [];     // [{x, y, tier, phase}] still on the board
    this.carrots = {};   // "x,y" -> true for carrots not yet collected
    this.vegetables = {}; // "x,y" -> true for the Jackpotager vegetable not yet collected (A18)
    this.armedMines = {}; // "x,y" -> true for mines armed during the run
    this.tweens = [];
    this.particles = [];
    this.texts = [];
    this.acc = 0;
    this.lastTs = -1;
    this.elapsed = 0;
    this.toudou = { fx: 0, fy: 0, tx: 0, ty: 0, angle: 0, targetAngle: 0, squash: 1, anim: 'idle', animT: 0, blinkAt: 2000 };
    this.cursor = null;  // {x, y} keyboard grid cursor, drawn while placing
    this.shakeT = 0;
    this.shakeMag = 0;
    this.on_event = null; // ui hook for audio: fn(kind, ev)
    this.reduced = (typeof matchMedia === 'function') &&
        matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resize();
}

Renderer.prototype.resize = function() {
    var dpr = Math.min((typeof devicePixelRatio === 'number' && devicePixelRatio) || 1, 2);
    this.canvas.width = RENDER_W * dpr;
    this.canvas.height = RENDER_H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
};

Renderer.prototype.load = function(on_done) {
    var self = this;
    load_sprites(function(frames, atlas) {
        self.frames = frames;
        self.atlas = atlas;
        on_done(frames);
    });
};

// sprite draw helper; missing sprite -> magenta placeholder (never a crash)
Renderer.prototype.sprite = function(name, dx, dy, dw, dh) {
    var f = this.frames && this.frames[name];
    if (f && this.atlas) {
        this.ctx.drawImage(this.atlas, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
    } else {
        this.ctx.fillStyle = '#c0c';
        this.ctx.fillRect(dx, dy, dw, dh);
    }
};

Renderer.prototype.set_map = function(map, run) {
    this.map = map;
    this.run = run;
    this.layout();
    this.build_bg();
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
    var p = this.cell_px(map.start.x, map.start.y);
    this.toudou.fx = this.toudou.tx = p.x;
    this.toudou.fy = this.toudou.ty = p.y;
    this.toudou.angle = this.toudou.targetAngle = angle_for_dir(map.start.dir);
    this.toudou.anim = 'idle';
    this.toudou.squash = 1;
    this.acc = 0;
    this.lastTs = -1;
    this.particles = [];
    this.texts = [];
    this.shakeT = 0;
    this.armedMines = {};
    this.tweens = [];   // no leftover squash tweens from the previous map
    this.cursor = null; // keyboard cursor resets on a new map
    this.redraw_board();
};

Renderer.prototype.layout = function() {
    var m = this.map;
    var cell = Math.min(Math.floor((RENDER_W - 80) / m.w), Math.floor((RENDER_H - 80) / m.h));
    this.cell = Math.max(24, Math.min(CELL_MAX, cell));
    this.ox = Math.floor((RENDER_W - this.cell * m.w) / 2);
    this.oy = Math.floor((RENDER_H - this.cell * m.h) / 2);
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

/* ---------- static layers ---------- */

Renderer.prototype.build_bg = function() {
    var rng = make_rng((this.map.seed >>> 0) ^ 0x9e3779b9);
    var bg = document.createElement('canvas');
    bg.width = RENDER_W; bg.height = RENDER_H;
    var c = bg.getContext('2d');
    var sky = c.createLinearGradient(0, 0, 0, RENDER_H);
    sky.addColorStop(0, '#aee3ff');
    sky.addColorStop(0.55, '#e6f7ff');
    sky.addColorStop(0.56, '#8fd07a');
    sky.addColorStop(1, '#6db85e');
    c.fillStyle = sky;
    c.fillRect(0, 0, RENDER_W, RENDER_H);
    // hills
    c.fillStyle = '#7cc46a';
    c.beginPath(); c.ellipse(140, 620, 280, 130, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#8fd07a';
    c.beginPath(); c.ellipse(840, 630, 320, 150, 0, 0, Math.PI * 2); c.fill();
    this.bg = bg;
    // sun drawn per frame via sprite cache in draw() — keep bg purely static,
    // plants/clouds positions seeded here
    this.clouds = [];
    for (var i = 0; i < 3; i++) {
        this.clouds.push({
            sprite: i % 2 === 0 ? 'cloud-1' : 'cloud-2',
            x: rng() * RENDER_W,
            y: 30 + rng() * 110,
            speed: 6 + rng() * 10
        });
    }
    this.plants = [];
    var boardL = this.ox - 10, boardT = this.oy - 10;
    var boardR = this.ox + this.cell * this.map.w + 10;
    var boardB = this.oy + this.cell * this.map.h + 10;
    for (i = 0; i < 14; i++) {
        var px = 10 + rng() * (RENDER_W - 20);
        var py = 20 + rng() * (RENDER_H - 40);
        if (px > boardL && px < boardR && py > boardT && py < boardB) { continue; }
        var r = rng();
        this.plants.push({
            sprite: r < 0.45 ? 'tuft' : (r < 0.75 ? 'flower-1' : 'flower-2'),
            x: px, y: py, phase: rng() * 6.28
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
    c.clearRect(0, 0, RENDER_W, RENDER_H);
    var self = this;
    function cell_sprite(name, x, y, rot, scale) {
        var p = self.cell_px(x, y);
        var s = self.cell * (scale || 1);
        var f = self.frames && self.frames[name];
        if (!f || !self.atlas) { // missing sprite -> magenta placeholder, never a crash
            c.fillStyle = '#c0c';
            c.fillRect(p.x - s / 2, p.y - s / 2, s, s);
            return;
        }
        c.save();
        c.translate(p.x, p.y);
        if (rot) { c.rotate(rot * Math.PI / 180); }
        c.drawImage(self.atlas, f.x, f.y, f.w, f.h, -s / 2, -s / 2, s, s);
        c.restore();
    }
    for (var y = 0; y < m.h; y++) {
        for (var x = 0; x < m.w; x++) {
            cell_sprite(((x + y) % 2 === 0) ? 'tile-a' : 'tile-b', x, y, 0, 1.02);
        }
    }
    for (y = 0; y < m.h; y++) {
        for (x = 0; x < m.w; x++) {
            var t = m.cells[y][x];
            if (t === CELL_WALL) { cell_sprite('wall', x, y); }
            else if (t === CELL_WALL_DOWN) { cell_sprite('wall-down', x, y); }
            else if (t === CELL_TOGGLE) { cell_sprite('toggle', x, y, 0, 0.82); }
            else if (t === CELL_CUT_GRASS) { cell_sprite('grass-cut', x, y, 0, 1.02); }
            else if (t === CELL_BUSH) { cell_sprite('bush', x, y, 0, 1.08); }
            else if (t === CELL_MINE) { cell_sprite('mine', x, y, 0, 0.78); }
            else if (t === CELL_START) { cell_sprite('start', x, y); }
            else if (t === CELL_CARROT && this.carrots[x + ',' + y]) { cell_sprite('carrot', x, y, 0, 0.9); }
            else if (t === CELL_VEGETABLE && this.vegetables[x + ',' + y]) {
                // A18: the Jackpotager vegetable (a CELL_VEGETABLE always has map.vegetable)
                cell_sprite(VEGETABLE_BY_ID[m.vegetable.id].sprite, x, y, 0, 0.92);
            }
        }
    }
    // player arrows and katanas on top
    if (this.run) {
        for (y = 0; y < m.h; y++) {
            for (x = 0; x < m.w; x++) {
                var a = this.run.arrows[y][x];
                if (a >= 0) { cell_sprite('arrow', x, y, arrow_angle_for(a), 0.72); }
                if (this.run.katanas[y][x]) { cell_sprite('katana', x, y, 0, 0.8); }
            }
        }
    }
};

// UI entry point after any placement change: resync the board layer
Renderer.prototype.sync = function() { this.redraw_board(); };

/* ---------- juice ---------- */

Renderer.prototype.tween = function(dur, ease, on_update, on_done) {
    this.tweens.push({ t: 0, dur: dur, ease: ease, on_update: on_update, on_done: on_done });
};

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

Renderer.prototype.float_text = function(px, py, text, color) {
    this.texts.push({ x: px, y: py, text: text, color: color || '#fff', life: 0, max: 1000 });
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
    var self = this;
    for (var i = 0; i < evs.length; i++) {
        var ev = evs[i];
        if (this.on_event) { this.on_event(ev.kind, ev); }
        if (ev.kind === 'move') {
            var from = { x: this.toudou.tx, y: this.toudou.ty };
            var to = this.cell_px(ev.x, ev.y);
            this.toudou.fx = from.x; this.toudou.fy = from.y;
            this.toudou.tx = to.x; this.toudou.ty = to.y;
            this.toudou.targetAngle = angle_for_dir(this.run.dir);
            // stretch at launch of the hop, squash on landing
            this.toudou.squash = 1.18;
            this.tween(SIM_STEP_MS, ease_out_cubic, function(k) { self.toudou.squash = 1.18 - 0.28 * k; });
            if (ev.carrot) {
                delete this.carrots[ev.x + ',' + ev.y];
                this.redraw_board();
                this.toudou.anim = 'eat';
                this.toudou.animT = 0;
                var cp = this.cell_px(ev.x, ev.y);
                this.burst(cp.x, cp.y, ['#f7941e', '#6cc47a', '#ffd166'], 14, 0.22);
                this.float_text(cp.x, cp.y - this.cell * 0.6, 'Miam !', '#e07b1f');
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
            }
        } else if (ev.kind === 'poof') {
            // off-grid: fog disappearance at the cell where Toudou was, then he is
            // back at the start cell (the engine already moved run.x/y); the
            // player-placed arrows/katanas are restored on the board
            this.redraw_board();
            var pp = this.cell_px(ev.x, ev.y);
            this.burst(pp.x, pp.y, ['#ffffff', '#eceef5', '#cfd0dd', '#f8f8fc'], 26, 0.15);
            this.float_text(pp.x, pp.y - this.cell * 0.6, 'Poof !', '#8a8a99');
            var sp = this.cell_px(this.run.x, this.run.y);
            this.toudou.fx = this.toudou.tx = sp.x;
            this.toudou.fy = this.toudou.ty = sp.y;
            this.toudou.squash = 1;
            this.toudou.angle = this.toudou.targetAngle = angle_for_dir(this.run.dir);
            this.toudou.anim = 'idle';
            this.toudou.animT = 0;
        } else if (ev.kind === 'bounce') {
            this.toudou.targetAngle = angle_for_dir(this.run.dir);
            this.toudou.squash = 0.62;
            this.tween(320, ease_out_back, function(k) { self.toudou.squash = 0.62 + 0.38 * k; });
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
            this.float_text(mp.x, mp.y - this.cell * 0.5, 'BOUM !', '#d84b3b');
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
    // tweens
    for (var i = this.tweens.length - 1; i >= 0; i--) {
        var tw = this.tweens[i];
        tw.t += dt;
        var k = Math.min(1, tw.t / tw.dur);
        tw.on_update(tw.ease ? tw.ease(k) : k);
        if (k >= 1) {
            this.tweens.splice(i, 1);
            if (tw.on_done) { tw.on_done(); }
        }
    }
    // particles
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
        ctx.translate((Math.random() - 0.5) * 2 * m, (Math.random() - 0.5) * 2 * m);
    }
    // background
    if (this.bg) { ctx.drawImage(this.bg, 0, 0); }
    // sun
    if (this.frames && this.frames['sun']) {
        this.sprite('sun', RENDER_W - 120, 26, 84, 84);
    }
    // clouds drifting
    for (i = 0; i < this.clouds.length; i++) {
        var cl = this.clouds[i];
        var cx = ((cl.x + cl.speed * this.elapsed / 1000) % (RENDER_W + 160)) - 80;
        this.sprite(cl.sprite, cx, cl.y, 96, 48);
    }
    // board
    if (this.board) { ctx.drawImage(this.board, 0, 0); }
    // armed mines blink red above the board
    for (var mk in this.armedMines) {
        var parts = mk.split(',');
        var mpx = this.cell_px(+parts[0], +parts[1]);
        var pulse = this.reduced ? 0.75 : 0.45 + 0.4 * Math.sin(this.elapsed / 90);
        ctx.fillStyle = 'rgba(255, 70, 50, ' + pulse + ')';
        ctx.beginPath();
        ctx.arc(mpx.x, mpx.y, this.cell * 0.3, 0, Math.PI * 2);
        ctx.fill();
    }
    // coins (spinning) above the board
    for (i = 0; i < this.coins.length; i++) {
        var cn = this.coins[i];
        cn.phase += dt * 0.004;
        var pp2 = this.cell_px(cn.x, cn.y);
        var sx = Math.abs(Math.cos(cn.phase));
        var s = this.cell * 0.62;
        ctx.save();
        ctx.translate(pp2.x, pp2.y + Math.sin(cn.phase * 0.7) * 2);
        ctx.scale(Math.max(0.18, sx), 1);
        this.sprite('coin-' + cn.tier, -s / 2, -s / 2, s, s);
        ctx.restore();
    }
    // plants swaying
    for (i = 0; i < this.plants.length; i++) {
        var pl = this.plants[i];
        var sway = this.reduced ? 0 : Math.sin(this.elapsed / 700 + pl.phase) * 0.07;
        ctx.save();
        ctx.translate(pl.x, pl.y);
        ctx.rotate(sway);
        var ps = pl.sprite === 'tuft' ? 26 : 34;
        this.sprite(pl.sprite, -ps / 2, -ps * 0.8, ps, ps);
        ctx.restore();
    }
    // Toudou
    if (this.run) {
        var t01 = this.reduced ? 1 : Math.min(1, this.acc / SIM_STEP_MS);
        var e = ease_in_out(t01);
        var px = td.fx + (td.tx - td.fx) * e;
        var py = td.fy + (td.ty - td.fy) * e;
        var hop = (this.run.state === 'running' && !this.reduced && t01 < 1)
            ? Math.sin(Math.PI * t01) * this.cell * 0.38 : 0;
        var winPulse = (td.anim === 'win' && !this.reduced) ? Math.abs(Math.sin(this.elapsed / 160)) * this.cell * 0.14 : 0;
        py -= hop + winPulse;
        var frame = 'toudou-idle';
        if (td.anim === 'blink') { frame = 'toudou-blink'; }
        else if (td.anim === 'eat') { frame = 'toudou-eat'; }
        else if (td.anim === 'dizzy') { frame = 'toudou-dizzy'; }
        else if (td.anim === 'win') { frame = 'toudou-win'; }
        else if (this.run.state === 'running' && hop > 1) { frame = 'toudou-air'; }
        var ts2 = this.cell * 1.28;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(td.angle * Math.PI / 180);
        var sq = td.squash;
        ctx.scale(2 - sq, sq); // stretch along travel, squash across (local Y is forward)
        this.sprite(frame, -ts2 / 2, -ts2 / 2, ts2, ts2);
        ctx.restore();
        // halo floats above the head (screen space, no rotation)
        var haloBob = this.reduced ? 0 : Math.sin(this.elapsed / 320) * 2;
        var haloScale = td.anim === 'win' ? 1 + 0.12 * Math.sin(this.elapsed / 120) : 1;
        ctx.save();
        ctx.translate(px, py - this.cell * 0.62 + haloBob);
        ctx.scale(haloScale, haloScale);
        this.sprite('halo', -this.cell * 0.34, -this.cell * 0.13, this.cell * 0.68, this.cell * 0.26);
        ctx.restore();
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
    // floating texts
    ctx.textAlign = 'center';
    ctx.font = 'bold 22px "Comic Sans MS", "Chalkboard SE", sans-serif';
    for (i = 0; i < this.texts.length; i++) {
        t = this.texts[i];
        var ta = 1 - t.life / t.max;
        ctx.globalAlpha = ta;
        ctx.fillStyle = '#5b4636';
        ctx.fillText(t.text, t.x + 1.5, t.y - t.life / 25 + 1.5);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y - t.life / 25);
    }
    ctx.globalAlpha = 1;
    // keyboard cursor ring while placing
    if (this.cursor && this.run && this.run.state === 'placing') {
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
};
