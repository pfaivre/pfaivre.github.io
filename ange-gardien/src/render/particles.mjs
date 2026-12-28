import { Renderer, W_BASE, W_GLINT_STEPS } from './renderer.mjs';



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

const CONFETTI_COLORS = ['#ffd166', '#ff9fb8', '#9cc3f5', '#7ed491', '#c3a6ff'];
Renderer.prototype.confetti_burst = function(px, py, groundY) {
    var n = this.reduced ? 4 : 46;
    for (var i = 0; i < n; i++) {
        // Paper thrown in the air: initial velocity within 45° of straight
        // up, drag (p.drag) bleeds the speed off, gravity takes over and the
        // terminal velocity (p.vmax) keeps the final fall slow. Disappearance
        // is staged like the bush leaves: full opacity while flying, rest on
        // groundY once landed, then a 200 ms fade past max life.
        var a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI / 2;
        var v = (0.4 + Math.random() * 0.6) * 0.34;
        this.particles.push({
            x: px, y: py,
            vx: Math.cos(a) * v, vy: Math.sin(a) * v,
            life: 0, max: 500 + Math.random() * 450,
            size: 1.5 + Math.random() * 2,
            color: CONFETTI_COLORS[(Math.random() * CONFETTI_COLORS.length) | 0],
            shape: Math.random() < 0.3 ? 'star' : 'circle',
            grav: 0.00045,
            drag: 0.004,
            vmax: 0.05,
            groundY: groundY, landed: false, fade: 0
        });
    }
};

Renderer.prototype.dust_puff = function(px, py) {
    var n = this.reduced ? 3 : 16;
    var half = this.cell / 2;
    for (var i = 0; i < n; i++) {
        // Top-down view: the tile ground is the screen plane, so the swoosh
        // lifts from the left, right and front (down) sides of the square —
        // the top side stays clear, hidden behind the wall body — and first
        // drifts outwards across the ground (radial velocity, in the screen
        // plane). The negative gravity then curls every mote screen-upwards
        // late in its life — altitude in this projection, like TOUDOU_LIFT —
        // just before it fades out.
        var t = Math.random() * 3;
        var edge = t | 0;
        var u = (t - edge) * 2 - 1;
        var sx, sy;
        if (edge === 0) { sx = px + half; sy = py + u * half; }
        else if (edge === 1) { sx = px + u * half; sy = py + half; }
        else { sx = px - half; sy = py + u * half; }
        var dx = sx - px, dy = sy - py;
        var d = Math.sqrt(dx * dx + dy * dy) || 1;
        var speed = 0.015 + Math.random() * 0.02;
        this.particles.push({
            x: sx, y: sy,
            vx: dx / d * speed,
            vy: dy / d * speed,
            life: 0, max: 400 + Math.random() * 400,
            size: 3 + Math.random() * 2,
            color: ['#e2dccb', '#d8c9a8', '#b8a888'][(Math.random() * 3) | 0],
            shape: 'circle',
            grav: -(0.00002 + Math.random() * 0.00003)
        });
    }
};

const LEAF_COLORS = ['#58b368', '#6cc47a', '#a5e3ae', '#3f7d46'];
const LEAF_RIM = '#2e4a26';
Renderer.prototype.leaf_burst = function(px, py, groundY) {
    // Leaf colors follow the environment theme (themes.mjs): orange leaves in
    // autumn, snow puffs in winter; the meadow keeps LEAF_COLORS.
    var colors = (this.theme && this.theme.leafColors) || LEAF_COLORS;
    var n = this.reduced ? 3 : 10;
    for (var i = 0; i < n; i++) {
        this.particles.push({
            x: px + (Math.random() - 0.5) * 16,
            y: py - 4 - Math.random() * 10,
            vx: (Math.random() - 0.5) * 0.03,
            vy: -0.08 - Math.random() * 0.06,
            grav: 0.0004,
            vmax: 0.045,
            life: 0, max: 1e9,
            size: 2.5 + Math.random() * 1.5,
            color: colors[(Math.random() * colors.length) | 0],
            shape: 'leaf',
            ph: Math.random() * 6.28,
            sway: this.reduced ? 0 : 0.02,
            rot: this.reduced ? 0 : 0.5,
            groundY: groundY - Math.random() * 12,
            landed: false, landT: 0,
            rest: 400 + Math.random() * 300, fade: 0
        });
    }
};

const SPLASH_COLORS = [W_BASE, W_GLINT_STEPS[1], W_GLINT_STEPS[2],
    W_GLINT_STEPS[3], W_GLINT_STEPS[4]];
Renderer.prototype.splash = function(px, py) {
    // Splash colors follow the theme's water and glint steps (themes.mjs) —
    // icy droplets on the winter water; the meadow resolves to the same
    // tones as SPLASH_COLORS above.
    var theme = this.theme;
    var steps = (theme && theme.glints) || W_GLINT_STEPS;
    var colors = [(theme && theme.water) ? theme.water.base : W_BASE,
        steps[1], steps[2], steps[3], steps[4]];
    var n = this.reduced ? 5 : 26;
    for (var i = 0; i < n; i++) {
        // Fan of ±30° around straight up: a near-vertical jet — droplets rise
        // high (screen-up is altitude in this top-down projection) before
        // gravity pulls them back into the water.
        var a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI / 3;
        var v = 0.10 + Math.random() * 0.14;
        this.particles.push({
            x: px + (Math.random() - 0.5) * 10, y: py,
            vx: Math.cos(a) * v, vy: Math.sin(a) * v,
            grav: 0.0006, life: 0, max: 350 + Math.random() * 300,
            size: 0.8 + Math.random() * 1.0,
            radd: 0.35,
            color: colors[(Math.random() * colors.length) | 0],
            shape: 'circle'
        });
    }
    if (!this.reduced) {
        this.particles.push({ shape: 'ring', x: px, y: py, r: 3, r0: 3, r1: 22,
            life: 0, max: 420, color: steps[3] });
        // Second ripple, following the first: negative life = 180 ms delay
        // (clamped in update/draw), then expands wider than the first.
        this.particles.push({ shape: 'ring', x: px, y: py, r: 3, r0: 3, r1: 30,
            life: -180, max: 420, color: steps[4] });
    }
};

const SMOKE_COLORS = ['#ffffff', '#eceef5', '#cfd0dd', '#f8f8fc'];
Renderer.prototype.smoke_burst = function(px, py) {
    var n = this.reduced ? 3 : 12;
    for (var i = 0; i < n; i++) {
        // Wider initial cloud: puffs spawn spread around the poof point.
        this.particles.push({
            x: px + (Math.random() - 0.5) * 16,
            y: py + (Math.random() - 0.5) * 10,
            vx: (Math.random() - 0.5) * 0.02,
            vy: -(0.008 + Math.random() * 0.010),
            grav: 0.00002,
            sway: this.reduced ? 0 : 0.015,
            ph: Math.random() * 6.28,
            life: 0, max: 700 + Math.random() * 500,
            size: 3 + Math.random() * 4,
            color: SMOKE_COLORS[(Math.random() * SMOKE_COLORS.length) | 0],
            shape: 'smoke'
        });
    }
};


Renderer.prototype.update_particles = function(dt) {
    for (var i = this.particles.length - 1; i >= 0; i--) {
        var p = this.particles[i];
        p.life += dt;
        if (p.shape === 'leaf') {
            if (!p.landed) {
                p.vy = Math.min(p.vy + p.grav * dt, p.vmax);
                p.x += (p.vx + Math.sin(p.life / 150 + p.ph) * p.sway) * dt;
                p.y += p.vy * dt;
                if (p.y >= p.groundY) {
                    p.y = p.groundY; p.landed = true; p.landT = p.life;
                }
            } else {
                p.fade = (p.life - p.landT - p.rest) / 200;
                if (p.fade >= 1) { this.particles.splice(i, 1); }
            }
            continue;
        }
        if (p.shape === 'ring') {
            if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
            // negative life = delayed ripple: hold at r0 until it starts
            p.r = p.r0 + (p.r1 - p.r0) * (Math.max(0, p.life) / p.max);
            continue;
        }
        if (p.groundY !== undefined) {
            // Staged disappearance (confetti), like the bush leaves: full
            // opacity while flying, rest on the ground once landed, then a
            // 200 ms fade past max life. Airborne motes keep falling while
            // they fade.
            if (p.life >= p.max) {
                p.fade = (p.life - p.max) / 200;
                if (p.fade >= 1) { this.particles.splice(i, 1); continue; }
            }
            if (p.landed) { continue; }
        } else if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
        if (p.shape === 'smoke') {
            p.vy = Math.min(p.vy + p.grav * dt, 0);
            p.x += (p.vx + Math.sin(p.life / 220 + p.ph) * p.sway) * dt;
            p.y += p.vy * dt;
            continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.grav * dt;
        // Optional terminal velocity: confetti flutters down instead of
        // accelerating (leaves use their own capped branch above).
        if (p.vmax !== undefined && p.vy > p.vmax) { p.vy = p.vmax; }
        // Optional drag: paper-like speed decay (confetti only).
        if (p.drag) {
            var damp = Math.max(0, 1 - p.drag * dt);
            p.vx *= damp;
            p.vy *= damp;
        }
        // Staged motes land on the ground and rest there until their fade.
        if (p.groundY !== undefined && p.y >= p.groundY) {
            p.y = p.groundY;
            p.landed = true;
            p.vx = 0;
            p.vy = 0;
        }
    }
};


// Pixel-grid particle drawing (uniform pixel scaling): every particle is
// plotted with integer-world-coord fillRect rows/points — no vector arcs,
// no anti-aliased bakes, no fractional blits, no continuous rotation — so
// each mote sits on the same pixel grid as the board (1 world px = 1 virtual
// px = S CSS px). Positions and radii are rounded at draw time; the
// simulation stays fractional for smooth motion.

// Filled hard-edged ellipse: one fillRect row per dy, integer span.
Renderer.prototype._fill_pixel_ellipse = function(ctx, color, cx, cy, rx, ry) {
    if (rx < 1) { rx = 1; }
    if (ry < 1) { ry = 1; }
    ctx.fillStyle = color;
    for (var dy = -ry; dy <= ry; dy++) {
        var dx = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))));
        ctx.fillRect(cx - dx, cy + dy, 2 * dx + 1, 1);
    }
};

// Ellipse outline plotted as the exact boundary of the filled ellipse (same
// row spans as _fill_pixel_ellipse): the extreme point of every row and every
// column, each plotted ONCE. The row and column passes overlap, and the
// cx±dx / cy±dy pairs coincide when a delta is zero — ring ripples draw under
// a fading globalAlpha, where a doubly-plotted pixel composites twice and
// fades later than its neighbors. 8-connected by construction — angular
// sampling left gaps on the shallow top/bottom arcs (ring ripples use
// ry ≈ 0.45 * rx).
Renderer.prototype._stroke_pixel_ellipse = function(ctx, color, cx, cy, rx, ry) {
    if (rx < 1) { rx = 1; }
    if (ry < 1) { ry = 1; }
    ctx.fillStyle = color;
    var seen = this._ellipseSeen || (this._ellipseSeen = new Set());
    seen.clear();
    var dy, dx;
    for (dy = -ry; dy <= ry; dy++) {
        dx = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))));
        seen.add((cx - dx) + ',' + (cy + dy));
        seen.add((cx + dx) + ',' + (cy + dy));
    }
    for (dx = -rx; dx <= rx; dx++) {
        dy = Math.floor(ry * Math.sqrt(Math.max(0, 1 - (dx * dx) / (rx * rx))));
        seen.add((cx + dx) + ',' + (cy - dy));
        seen.add((cx + dx) + ',' + (cy + dy));
    }
    seen.forEach(function(k) {
        var p = k.split(',');
        ctx.fillRect(+p[0], +p[1], 1, 1);
    });
};

Renderer.prototype.draw_particles = function() {
    var ctx = this.ctx;
    for (var i = 0; i < this.particles.length; i++) {
        var p = this.particles[i];
        // Snap to the world pixel grid (the simulation stays fractional).
        var px = Math.round(p.x), py = Math.round(p.y);
        if (p.shape === 'leaf') {
            ctx.globalAlpha = p.landed ? Math.max(0, Math.min(1, 1 - p.fade)) : 1;
            var lrx = Math.max(1, Math.round(p.size));
            // On-grid flutter: the body height steps by whole pixels with the
            // sway phase (rot = 0 under reduced motion -> perfectly still);
            // landed leaves rest flat. Continuous rotation would be off-grid.
            var flap = (!p.landed && p.rot)
                ? Math.round(Math.sin(p.life / 200 + p.ph) * p.rot * 2) : 0;
            var lry = Math.max(1, Math.round(p.size * 0.45) + flap);
            var rim = (this.theme && this.theme.leafRim) || LEAF_RIM;
            this._fill_pixel_ellipse(ctx, rim, px, py, lrx + 1, lry + 1);
            this._fill_pixel_ellipse(ctx, p.color, px, py, lrx, lry);
            continue;
        }
        if (p.shape === 'ring') {
            if (p.life < 0) { continue; } // delayed ripple: not started yet
            ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
            this._stroke_pixel_ellipse(ctx, p.color, px, py,
                Math.max(1, Math.round(p.r)), Math.max(1, Math.round(p.r * 0.45)));
            continue;
        }
        if (p.shape === 'smoke') {
            var sm = p.life / p.max;
            ctx.globalAlpha = 1 - sm;
            var sr = Math.max(1, Math.round(p.size * (0.7 + 0.5 * sm)));
            this._fill_pixel_ellipse(ctx, p.color, px, py, sr, sr);
            continue;
        }
        // Staged motes (confetti) stay fully opaque until their end fade;
        // other particles keep the continuous life-based fade.
        var a = p.groundY !== undefined
            ? (p.life >= p.max ? Math.max(0, Math.min(1, 1 - p.fade)) : 1)
            : 1 - p.life / p.max;
        ctx.globalAlpha = a;
        if (p.shape === 'star') {
            var ss = Math.max(1, Math.round(p.size));
            ctx.save();
            ctx.translate(px, py);
            // 90-degree steps keep the rotated blit on the pixel grid.
            ctx.rotate(Math.round(p.life / 300 / (Math.PI / 2)) * (Math.PI / 2));
            this.sprite('star', -Math.floor(ss / 2), -Math.floor(ss / 2), ss, ss);
            ctx.restore();
        } else {
            var cr = Math.max(1, Math.round(p.size * a * 0.8 +
                (p.radd === undefined ? 1 : p.radd)));
            this._fill_pixel_ellipse(ctx, p.color, px, py, cr, cr);
        }
    }
    ctx.globalAlpha = 1;
};

export {
    LEAF_COLORS, LEAF_RIM, SPLASH_COLORS, SMOKE_COLORS, CONFETTI_COLORS
};
