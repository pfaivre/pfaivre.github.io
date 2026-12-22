/* ange-gardien-render-particles.js — renderer module: the particle system
   (constructors, per-shape update lifecycles, drawing). Extracted from
   ange-gardien-render.js / ange-gardien-render-fx.js (thermos review
   2026-12-21: the core renderer and the FX module were accumulating every
   visual feature's special cases; particles are now ONE module with explicit
   per-shape update/draw branches).
   Loaded after ange-gardien-render.js (needs the Renderer prototype and the
   W_* water palette for SPLASH_COLORS), in the same shared global scope.
   Not loaded by the gjs tests directly — they load it with the other render
   sources (ange-gardien.test-render.js). */

/* ---------- constructors ---------- */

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

// M12: wall dust (owner decision 2026-12-21 — the M11b removal note said
// "replaced by particles later": puffs at the FLIPPING WALL CELLS only,
// nothing at the toggle plate, which keeps its throw anim; same-day
// revisions: around the base radially away, smaller + more motes, ring around
// the base; final correction: the base IS the square tile the wall sits on —
// motes spawn uniformly on the tile's square perimeter (ALL FOUR edges, so
// the puff surrounds the tile completely; the top-edge motes read on the
// wall's face since the sprite rises above the tile) and drift radially away
// from the tile center, with a slight rise so the dust hangs). Low speed,
// short life, gentle gravity, dust palette. Reduced motion caps the count.
// px, py = the wall cell's center (cell_px); the tile fills this.cell px.
Renderer.prototype.dust_puff = function(px, py) {
    var n = this.reduced ? 3 : 10;
    var half = this.cell / 2;
    for (var i = 0; i < n; i++) {
        // uniform point on the square tile's perimeter (4 equal edges)
        var t = Math.random() * 4;
        var edge = t | 0;
        var u = (t - edge) * 2 - 1; // -1..1 along the edge
        var sx, sy;
        if (edge === 0) { sx = px + u * half; sy = py - half; }      // top
        else if (edge === 1) { sx = px + half; sy = py + u * half; } // right
        else if (edge === 2) { sx = px + u * half; sy = py + half; } // bottom
        else { sx = px - half; sy = py + u * half; }                 // left
        // velocity radially away from the tile center + a slight rise
        var dx = sx - px, dy = sy - py;
        var d = Math.sqrt(dx * dx + dy * dy) || 1;
        var speed = 0.015 + Math.random() * 0.02;
        this.particles.push({
            x: sx, y: sy,
            vx: dx / d * speed,
            vy: dy / d * speed - 0.008,
            life: 0, max: 350 + Math.random() * 350,
            size: 1.5 + Math.random() * 1.5,
            color: ['#e2dccb', '#d8c9a8', '#b8a888'][(Math.random() * 3) | 0],
            shape: 'circle',
            grav: 0.00008
        });
    }
};

// Leaves ejected from a hit or cut bush: up and out, then a SLOW flutter fall
// (low gravity + terminal velocity + horizontal sway) to groundY, a short
// rest on the ground, then a 200 ms fade-out. Expiry is handled by the leaf
// branch of update_particles (max is a sentinel).
// Revision 2026-12-21 (owner tweaks): leaf colors are the BUSH palette
// itself (all four bush .px variants share it) with the rim in the bush's
// own outline color, so the leaves read as bush material; each leaf gets
// its own groundY (up to 12 px above the cell bottom) and a tighter
// horizontal drift, so landed leaves form a loose cluster AROUND the bush
// base instead of a single row stretching far away.
// Thermos review 2026-12-21: `rot` is the flutter-rotation amplitude — 0
// under reduced motion (the documented "no sway" variant used to keep
// rotating) and landed leaves rest FLAT (draw_particles skips the rotation
// once landed).
var LEAF_COLORS = ['#58b368', '#6cc47a', '#a5e3ae', '#3f7d46'];
var LEAF_RIM = '#2e4a26'; // the bush sprites' own outline color
Renderer.prototype.leaf_burst = function(px, py, groundY) {
    var n = this.reduced ? 3 : 10;
    for (var i = 0; i < n; i++) {
        this.particles.push({
            x: px + (Math.random() - 0.5) * 16,
            y: py - 4 - Math.random() * 10,
            vx: (Math.random() - 0.5) * 0.03,
            vy: -0.08 - Math.random() * 0.06,   // ejected upward
            grav: 0.0004,                        // slow fall…
            vmax: 0.045,                         // …capped at terminal velocity
            life: 0, max: 1e9,                   // sentinel: the leaf branch expires
            size: 2.5 + Math.random() * 1.5,
            color: LEAF_COLORS[(Math.random() * LEAF_COLORS.length) | 0],
            shape: 'leaf',
            ph: Math.random() * 6.28,
            sway: this.reduced ? 0 : 0.02,
            rot: this.reduced ? 0 : 0.5,         // flutter rotation amplitude
            groundY: groundY - Math.random() * 12, // loose cluster, not one row
            landed: false, landT: 0,
            rest: 400 + Math.random() * 300, fade: 0
        });
    }
};

// Water splash at the plunge impact: droplets fan upward and fall back
// (gravity), plus one expanding ring flattened on the surface. Reduced
// motion: fewer droplets, no ring. Revision 2026-12-21 (owner): droplets
// SMALLER (and able to shrink below the shared 1px radius floor via
// `radd`) and colored straight from the pond palette — W_BASE +
// W_GLINT_STEPS — referenced, not duplicated, so they can never drift.
var SPLASH_COLORS = [W_BASE, W_GLINT_STEPS[1], W_GLINT_STEPS[2],
    W_GLINT_STEPS[3], W_GLINT_STEPS[4]];
Renderer.prototype.splash = function(px, py) {
    var n = this.reduced ? 5 : 14;
    for (var i = 0; i < n; i++) {
        var a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9; // upward fan
        var v = 0.10 + Math.random() * 0.14;
        this.particles.push({
            x: px + (Math.random() - 0.5) * 10, y: py,
            vx: Math.cos(a) * v, vy: Math.sin(a) * v,
            grav: 0.0006, life: 0, max: 350 + Math.random() * 300,
            size: 0.8 + Math.random() * 1.0,
            radd: 0.35, // radius floor below the shared default of 1
            color: SPLASH_COLORS[(Math.random() * SPLASH_COLORS.length) | 0],
            shape: 'circle'
        });
    }
    if (!this.reduced) {
        this.particles.push({ shape: 'ring', x: px, y: py, r: 3, r0: 3, r1: 22,
            life: 0, max: 420, color: W_GLINT_STEPS[3] });
    }
};

// M12 slice 4 revision (owner request 2026-12-21, revised same day): the
// poof particles behave like SMOKE — very low initial velocity and only a
// FEW pixels of upward drift that eases to a stop (vy decelerates to
// exactly 0, clamped so they never sink back), gentle horizontal sway,
// puffs that GROW as they drift while fading out (update/draw branches
// below). Replaces the radial burst for the poof visuals (poof_visual
// + the forfeit path). Normal motion: 12 puffs; reduced motion: 3, no sway.
var SMOKE_COLORS = ['#ffffff', '#eceef5', '#cfd0dd', '#f8f8fc'];
Renderer.prototype.smoke_burst = function(px, py) {
    var n = this.reduced ? 3 : 12;
    for (var i = 0; i < n; i++) {
        this.particles.push({
            x: px + (Math.random() - 0.5) * 10,
            y: py + (Math.random() - 0.5) * 6,
            vx: (Math.random() - 0.5) * 0.02,   // very low initial velocity
            vy: -(0.008 + Math.random() * 0.010), // a few px of upward drift
            grav: 0.00002,                       // decelerates the rise to a stop
            sway: this.reduced ? 0 : 0.015,
            ph: Math.random() * 6.28,
            life: 0, max: 700 + Math.random() * 500,
            size: 3 + Math.random() * 4,
            color: SMOKE_COLORS[(Math.random() * SMOKE_COLORS.length) | 0],
            shape: 'smoke'
        });
    }
};

/* ---------- update (called from draw(), BEFORE the drawing passes) ---------- */

// Age every particle one dt and expire the dead ones. Each shape owns its
// lifecycle in its branch (thermos review 2026-12-21: these used to be
// scattered special cases inside the core draw()).
Renderer.prototype.update_particles = function(dt) {
    for (var i = this.particles.length - 1; i >= 0; i--) {
        var p = this.particles[i];
        p.life += dt;
        if (p.shape === 'leaf') {
            // M12 slice 3: ejected leaf — slow flutter fall (gravity capped
            // at terminal velocity + horizontal sway), lands on the tile
            // ground, rests, then fades out over 200 ms and expires (max is
            // a sentinel; the leaf branch owns its lifecycle)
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
            // M12 slice 4: splash surface ring — expands and thins out
            if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
            p.r = p.r0 + (p.r1 - p.r0) * (p.life / p.max);
            continue;
        }
        if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
        if (p.shape === 'smoke') {
            // M12 slice 4 revision (owner): poof smoke — a FEW pixels of
            // upward drift that eases to a stop (vy decelerates, clamped
            // at 0 so puffs never sink back), gentle horizontal sway;
            // expiry handled by the generic check above
            p.vy = Math.min(p.vy + p.grav * dt, 0);
            p.x += (p.vx + Math.sin(p.life / 220 + p.ph) * p.sway) * dt;
            p.y += p.vy * dt;
            continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.grav * dt;
    }
};

/* ---------- draw (called from draw(), in the particle pass) ---------- */

Renderer.prototype.draw_particles = function() {
    var ctx = this.ctx;
    for (var i = 0; i < this.particles.length; i++) {
        var p = this.particles[i];
        if (p.shape === 'leaf') {
            // M12 slice 3: a leaf flake — small ellipse with a fluttering
            // rotation and a dark rim (the bush's own outline color) so it
            // reads against bush and grass; full opacity in flight, then a
            // simple alpha fade after its rest on the ground. The clamp is
            // load-bearing: during the rest 1 - fade exceeds 1 and canvas
            // IGNORES out-of-range globalAlpha assignments, which would
            // leave the leaf at a previous particle's alpha (owner report
            // 2026-12-21). Thermos review 2026-12-21: landed leaves rest
            // FLAT (no rotation during the ground rest) and reduced motion
            // never rotates (rot = 0).
            ctx.globalAlpha = p.landed ? Math.max(0, Math.min(1, 1 - p.fade)) : 1;
            ctx.save();
            ctx.translate(p.x, p.y);
            if (!p.landed && p.rot) { ctx.rotate(Math.sin(p.life / 200 + p.ph) * p.rot); }
            ctx.fillStyle = LEAF_RIM;
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size + 0.7, p.size * 0.45 + 0.7, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            continue;
        }
        if (p.shape === 'ring') {
            // M12 slice 4: expanding splash ring, flattened by perspective
            ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
            ctx.strokeStyle = p.color;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, p.r, p.r * 0.45, 0, 0, Math.PI * 2);
            ctx.stroke();
            continue;
        }
        if (p.shape === 'smoke') {
            // M12 slice 4 revision (owner): poof smoke — puffs GROW as they
            // rise while fading out
            var sm = p.life / p.max;
            ctx.globalAlpha = 1 - sm;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * (0.7 + 0.5 * sm), 0, Math.PI * 2);
            ctx.fill();
            continue;
        }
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
            ctx.arc(p.x, p.y, p.size * a * 0.8 + (p.radd === undefined ? 1 : p.radd), 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.globalAlpha = 1;
};
