/* ange-gardien-render-butterfly.js — renderer module: the M12 slice 13
   roaming butterfly (owner request 2026-12-22, SPEC §9.3), rev 2 (owner
   request 2026-12-22: slower flight, slower rest flap, TILE-ONLY landings),
   rev 3 (owner request 2026-12-22: resting time x4 — rests last 3.6–10.8 s).
   A small minimalist butterfly (gen_butterfly.gjs, 9x7 two-frame flap) roams
   the game screen as a pure decoration: it never interacts with the run.

   Behavior — TWO states on one phase accumulator (the same pattern as the
   title stroll, render-toudou.js):
   - FLY: a darting leg to a random target (butterfly_target) — linear glide
     plus a perpendicular sine wobble (butterfly_leg_pos) so the path
     flutters instead of sliding straight.
   - REST: stops moving entirely (owner request: "Rest: stop moving") for a
     random duration, then takes off again.
   The wing anim is ONE shared flap cycle at two speeds (ANIMS
   ambient_butterfly_fly 14 fps / ambient_butterfly_rest 1 fps — rev 2:
   slowed from 2 fps) — fast flutter while flying, slow open/close while
   resting.

   Rev 2 landing rule (owner request 2026-12-22: "butterflies can fly over
   the water, but should only land in the tiles of the game"): the rest
   decision moves to the leg START — butterfly_start_leg first rolls whether
   THIS leg ends in a rest; a rest leg targets the LANDING bounds (the board
   tiles, inset so the sprite sits fully on the grass), a plain flight leg
   targets the whole roam area (water allowed). Every rest — including the
   initial perch — therefore happens on the board tiles, while flight legs
   may cross the water. Roam bounds: the whole framebuffer EXCEPT the HUD
   row.

   The state lives on the renderer (this.butterfly) and advances once per
   frame from Renderer.frame (render.js), guarded on the game screen — the
   same tick path as the animator, NOT the draw path, so drawing stays
   presentational. ONE phaseT/phaseDur accumulator: the overshoot past a
   phase boundary is CARRIED into the next phase (thermos review
   2026-12-22 discipline from the stroll). `rng` is injectable for the gjs
   tests (defaults to Math.random). Reduced motion: no roaming — the draw
   stands the butterfly at BUTTERFLY_HOME (on the board tiles) on the flap
   cycle's first frame (the standing invariant). set_map resets the state:
   each level gets a fresh roam. Loaded after ange-gardien-render.js, in the
   same shared global scope. Not loaded by the gjs tests directly (they use
   the fake-DOM harness scope). */

// Roam bounds: the whole framebuffer EXCEPT the HUD row (the bottom tile
// row, y 352-383 — the butterfly never crosses the deck/widgets) with an
// 8px margin so the 9x7 sprite and its 3px wobble never clip at the edges.
var BUTTERFLY_LEFT = 8;
var BUTTERFLY_RIGHT = RENDER_W - 8;
var BUTTERFLY_TOP = 8;
var BUTTERFLY_BOTTOM = RENDER_H - 32 - 8; // above the HUD row

var BUTTERFLY_SPEED = 60;         // px/s along a leg (rev 2: slowed from 100)
var BUTTERFLY_MIN_LEG = 40;       // px — a target is always at least this far
var BUTTERFLY_MAX_LEG = 200;      // px — …and at most this far (pre-clamp)
var BUTTERFLY_LEG_MIN_MS = 200;   // leg duration floor (short darts stay readable)
var BUTTERFLY_WOBBLE_PX = 3;      // perpendicular sine amplitude on a leg
var BUTTERFLY_WOBBLE_LAMBDA = 48; // px per wobble cycle (integer cycles per leg)
var BUTTERFLY_REST_CHANCE = 0.35; // chance a leg ends in a rest (rolled at leg start)
var BUTTERFLY_REST_MS = 3600;     // rest duration: base + up to RAND (rev 3: x4, was 900)
var BUTTERFLY_REST_RAND_MS = 7200; // (rev 3: x4, was 1800) -> rests last 3.6–10.8 s
// Reduced-motion / pre-init anchor (on the board's upper-right grass —
// inside the landing bounds, like every perch).
var BUTTERFLY_HOME_X = RENDER_W - 96;
var BUTTERFLY_HOME_Y = 96;

// Landing bounds (rev 2): the board TILES only, inset so the 9x7 sprite
// sits fully on the grass. Fixed-layout fallback constants (all maps are
// 15x10 at (32,32) — A11); butterfly_landing_bounds derives them from the
// loaded map when present and clamps to the roam bounds (the board's
// bottom row reaches below the roam bottom, so the clamp keeps
// landing ⊆ roam).
var BUTTERFLY_LAND_INSET = 6;
var BUTTERFLY_LAND_LEFT = BOARD_OX + BUTTERFLY_LAND_INSET;              // 38
var BUTTERFLY_LAND_RIGHT = BOARD_OX + 15 * CELL - BUTTERFLY_LAND_INSET;  // 506
var BUTTERFLY_LAND_TOP = BOARD_OY + BUTTERFLY_LAND_INSET;               // 38
var BUTTERFLY_LAND_BOTTOM = BOARD_OY + 10 * CELL - BUTTERFLY_LAND_INSET; // 346

// The roam bounds as a {left, right, top, bottom} record —
// butterfly_target's default bounds.
function butterfly_roam_bounds() {
    return { left: BUTTERFLY_LEFT, right: BUTTERFLY_RIGHT,
        top: BUTTERFLY_TOP, bottom: BUTTERFLY_BOTTOM };
}

// The landing bounds of a renderer: the board tiles inset by
// BUTTERFLY_LAND_INSET (derived from the loaded map when present, else the
// fixed-layout constants), clamped to the roam bounds so landing ⊆ roam.
function butterfly_landing_bounds(r) {
    var b = { left: BUTTERFLY_LAND_LEFT, right: BUTTERFLY_LAND_RIGHT,
        top: BUTTERFLY_LAND_TOP, bottom: BUTTERFLY_LAND_BOTTOM };
    if (r.map && r.map.w && r.map.h) {
        b.left = r.ox + BUTTERFLY_LAND_INSET;
        b.right = r.ox + r.map.w * r.cell - BUTTERFLY_LAND_INSET;
        b.top = r.oy + BUTTERFLY_LAND_INSET;
        b.bottom = r.oy + r.map.h * r.cell - BUTTERFLY_LAND_INSET;
    }
    b.left = Math.max(b.left, BUTTERFLY_LEFT);
    b.right = Math.min(b.right, BUTTERFLY_RIGHT);
    b.top = Math.max(b.top, BUTTERFLY_TOP);
    b.bottom = Math.min(b.bottom, BUTTERFLY_BOTTOM);
    return b;
}

// Pure: pick the next dart target from (x, y) — a random angle + distance
// in [MIN_LEG, MAX_LEG], clamped into `bounds` (default: the roam bounds;
// rest legs pass the landing bounds). Exactly TWO rng calls (angle,
// distance) so scripted test rngs stay deterministic. When the clamp pulls
// the target closer than MIN_LEG (aiming out of a corner or away from the
// board), the opposite direction is tried; the farthest corner of the
// bounds is the defensive last resort (never reached in practice — from
// any roam point the farthest corner of either bounds record is far).
function butterfly_target(rng, x, y, bounds) {
    var b = bounds || butterfly_roam_bounds();
    var ang = rng() * Math.PI * 2;
    var dist = BUTTERFLY_MIN_LEG + rng() * (BUTTERFLY_MAX_LEG - BUTTERFLY_MIN_LEG);
    var dx = Math.cos(ang), dy = Math.sin(ang);
    var tx = Math.max(b.left, Math.min(b.right, x + dx * dist));
    var ty = Math.max(b.top, Math.min(b.bottom, y + dy * dist));
    var ddx = tx - x, ddy = ty - y;
    if (ddx * ddx + ddy * ddy < BUTTERFLY_MIN_LEG * BUTTERFLY_MIN_LEG) {
        tx = Math.max(b.left, Math.min(b.right, x - dx * dist));
        ty = Math.max(b.top, Math.min(b.bottom, y - dy * dist));
        ddx = tx - x; ddy = ty - y;
        if (ddx * ddx + ddy * ddy < BUTTERFLY_MIN_LEG * BUTTERFLY_MIN_LEG) {
            // defensive last resort: the farthest corner of the bounds
            var corners = [[b.left, b.top], [b.right, b.top],
                [b.left, b.bottom], [b.right, b.bottom]];
            var best = corners[0], bestD = -1;
            for (var i = 0; i < corners.length; i++) {
                var cx = corners[i][0] - x, cy = corners[i][1] - y;
                var cd = cx * cx + cy * cy;
                if (cd > bestD) { bestD = cd; best = corners[i]; }
            }
            tx = best[0]; ty = best[1];
        }
    }
    return { x: tx, y: ty };
}

// Pure: the position along a fly leg at t01 (0..1) — linear glide from
// (fromX, fromY) to (toX, toY) plus a perpendicular sine wobble. The wobble
// runs an INTEGER number of cycles per leg (derived from the leg length),
// so it starts and ends at exactly 0: no position jump at leg boundaries.
function butterfly_leg_pos(st, t01) {
    var dx = st.toX - st.fromX, dy = st.toY - st.fromY;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var x = st.fromX + dx * t01, y = st.fromY + dy * t01;
    if (dist > 0) {
        var cycles = Math.max(1, Math.round(dist / BUTTERFLY_WOBBLE_LAMBDA));
        var w = Math.sin(t01 * Math.PI * 2 * cycles) * BUTTERFLY_WOBBLE_PX;
        x += -dy / dist * w;
        y += dx / dist * w;
    }
    return { x: x, y: y };
}

// Start a new fly leg from the butterfly's current spot (internal helper:
// mutates st, rolls through rng). Rev 2: the REST decision is rolled HERE,
// at the leg start — st.legRests marks a leg that ends in a rest, and its
// target comes from the LANDING bounds (board tiles only); a plain flight
// leg targets the whole roam area (water allowed). Three rng calls:
// rest roll, target angle, target distance.
function butterfly_start_leg(st, rng, landBounds) {
    st.legRests = rng() < BUTTERFLY_REST_CHANCE;
    var t = butterfly_target(rng, st.x, st.y, st.legRests ? landBounds : null);
    var dx = t.x - st.x, dy = t.y - st.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    st.mode = 'fly';
    st.fromX = st.x; st.fromY = st.y;
    st.toX = t.x; st.toY = t.y;
    st.phaseDur = Math.max(BUTTERFLY_LEG_MIN_MS, dist / BUTTERFLY_SPEED * 1000);
}

// Advance the roam clock (once per frame, from Renderer.frame, game screen
// only). Reduced motion: no-op — draw_butterfly stands the butterfly at
// BUTTERFLY_HOME instead. The first call initializes the state: the
// butterfly starts PERCHED (rest) at a random spot ON THE BOARD TILES
// (rev 2: the initial perch is a landing too), so a level opens with it
// resting on the grass before its first dart.
Renderer.prototype.update_butterfly = function(dt, rng) {
    if (this.reduced) { return; }
    rng = rng || Math.random;
    var lb = butterfly_landing_bounds(this);
    var st = this.butterfly;
    if (!st) {
        st = this.butterfly = { x: lb.left + rng() * (lb.right - lb.left),
            y: lb.top + rng() * (lb.bottom - lb.top),
            mode: 'rest', phaseT: 0,
            phaseDur: BUTTERFLY_REST_MS + rng() * BUTTERFLY_REST_RAND_MS,
            legRests: false, fromX: 0, fromY: 0, toX: 0, toY: 0 };
    }
    st.phaseT += dt;
    while (st.phaseT >= st.phaseDur) {
        st.phaseT -= st.phaseDur; // carry the overshoot into the next phase
        if (st.mode === 'fly') {
            st.x = st.toX; st.y = st.toY; // the leg landed exactly on its target
            if (st.legRests) {
                // a rest leg lands on the board tiles (its target came from
                // the landing bounds) and perches there
                st.mode = 'rest';
                st.phaseDur = BUTTERFLY_REST_MS + rng() * BUTTERFLY_REST_RAND_MS;
            } else {
                butterfly_start_leg(st, rng, lb);
            }
        } else { // rest ended: take off
            butterfly_start_leg(st, rng, lb);
        }
    }
    // settle the current phase for the draw (rest holds its spot)
    if (st.mode === 'fly') {
        var p = butterfly_leg_pos(st, st.phaseT / st.phaseDur);
        st.x = p.x; st.y = p.y;
    }
};

// Draw the roaming butterfly (called from draw(), game screen only) —
// presentational only: the roam state was settled by update_butterfly.
// Standing (reduced motion or no state yet): BUTTERFLY_HOME on the flap
// cycle's FIRST frame, always. Otherwise the settled position with the
// mode's anim (fast flutter flying, slow open/close resting). Drawn
// centered on the position, native size, over the whole board scene (an
// air entity — under the particles and floating texts only).
Renderer.prototype.draw_butterfly = function() {
    var st = this.butterfly;
    var standing = this.reduced || !st;
    var x = standing ? BUTTERFLY_HOME_X : st.x;
    var y = standing ? BUTTERFLY_HOME_Y : st.y;
    var anim = (!standing && st.mode === 'fly') ? 'ambient_butterfly_fly' : 'ambient_butterfly_rest';
    var frame = anim_frame(anim, null, standing ? 0 : this.elapsed, this.reduced);
    if (!frame) { return; }
    var f = this.frames && this.frames[frame];
    var w = f ? f.w : 9, h = f ? f.h : 7;
    this.sprite(frame, Math.round(x - w / 2), Math.round(y - h / 2), w, h);
};
