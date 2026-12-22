// Test cases: M12 slice 13 (owner request 2026-12-22) — the roaming
// butterfly decoration (SPEC §9.3), REV 2 (owner request 2026-12-22):
// slower flight (60 px/s), slower rest flap (ANIMS ambient_butterfly_rest
// 1 fps, was 2) and TILE-ONLY landings — flight legs may cross the water,
// but every rest (including the initial perch) happens on the board tiles.
// REV 3 (owner request 2026-12-22): resting time x4 — rests last 3.6–10.8 s
// (BUTTERFLY_REST_MS 3600 + up to BUTTERFLY_REST_RAND_MS 7200).
// The rest decision moved to the leg START (butterfly_start_leg rolls
// st.legRests first): a rest leg targets the landing bounds (the board
// area inset, clamped to the roam bounds), a plain flight leg targets the
// whole roam area. A small minimalist butterfly (9x7 two-frame flap,
// gen_butterfly.gjs) roams the game screen on a two-state machine
// (update_butterfly, render-butterfly.js): FLY darts to random targets
// with a perpendicular wobble, REST stops moving entirely; one shared flap
// cycle plays fast (14 fps) flying and slow (1 fps) resting. Advanced once
// per frame from Renderer.frame on the game screen (not the draw path),
// overshoot carried past phase boundaries, rng injectable; reduced motion
// stands it at BUTTERFLY_HOME on the first frame. Drives the REAL render
// sources headless through the transform-aware fake DOM
// (ange-gardien.test-fake-dom.js). Run by ange-gardien.test.js (gjs) — do
// not run standalone.

const H = new Function('read_src', read_src('ange-gardien.test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src);

// the real frames table (the case-file wrapper receives SPRITES_SRC)
const FRAMES = new Function(SPRITES_SRC + '\n;return SPRITES;')();

// deterministic scripted rng: cycles through the given values
function seq_rng(values) {
    let i = 0;
    return function() { const v = values[i % values.length]; i++; return v; };
}

// advance the roam clock by exactly `ms` — the last frame may be partial
// (a whole-16ms helper would hide overshoot-carry defects)
function advance(r, ms, rng) {
    let t = 0;
    while (t < ms) { const dt = Math.min(16, ms - t); r.update_butterfly(dt, rng); t += dt; }
}

// a renderer with the real frames table + a recording sprite stub
function butterfly_renderer() {
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    r.atlas = { fakeAtlas: true }; // truthy: drawImage only records
    r.drawn = [];
    r.sprite = function(name, dx, dy, dw, dh) { r.drawn.push([name, dx, dy, dw, dh]); };
    return r;
}

const TOL = 1e-6;
function near(a, b, what) {
    assertTrue(Math.abs(a - b) <= TOL, what + ' (' + a + ' vs ' + b + ')');
}

// the landing bounds of a bare renderer (no map -> fixed-layout fallback,
// clamped to the roam bounds): {left:38, right:506, top:38, bottom:344}
function land_bounds() {
    return R.butterfly_landing_bounds(new R.Renderer(recording_canvas()));
}

function in_bounds(p, b, tol) {
    const t = tol || 0;
    return p.x >= b.left - t && p.x <= b.right + t && p.y >= b.top - t && p.y <= b.bottom + t;
}

test('butterfly: butterfly_target — roam bounds: in bounds, at least MIN_LEG away, exactly two rng calls', () => {
    // scripted: angle 0 (straight right), distance mid-range -> exact target
    const t1 = R.butterfly_target(seq_rng([0, 0.5]), 272, 176);
    assertDeepEqual(t1, { x: 272 + 120, y: 176 }, 'angle 0, dist 120 -> straight right');
    // exactly TWO rng calls per target (angle + distance), fallback included
    let calls = 0;
    const counting = function() { calls++; return 0.625; }; // ang 1.25*PI (up-left), dist 140
    const t2 = R.butterfly_target(counting, R.BUTTERFLY_LEFT, R.BUTTERFLY_TOP);
    assertEqual(calls, 2, 'two rng calls even when the outward aim clamps and the opposite direction is tried');
    // from the top-left corner aiming up-left: the raw target clamps onto the
    // corner itself, the opposite (down-right) direction keeps the full leg
    const dx = t2.x - R.BUTTERFLY_LEFT, dy = t2.y - R.BUTTERFLY_TOP;
    assertTrue(dx * dx + dy * dy >= R.BUTTERFLY_MIN_LEG * R.BUTTERFLY_MIN_LEG - TOL,
        'opposite-direction fallback keeps the min leg distance');
    assertTrue(t2.x > R.BUTTERFLY_LEFT && t2.y > R.BUTTERFLY_TOP, 'fallback aims into the bounds');
    // sweep: seeded rng from corners, edge midpoints and the center — every
    // target in bounds and at least MIN_LEG away
    const rng = R.make_rng(12345);
    const roam = R.butterfly_roam_bounds();
    const origins = [[R.BUTTERFLY_LEFT, R.BUTTERFLY_TOP], [R.BUTTERFLY_RIGHT, R.BUTTERFLY_TOP],
        [R.BUTTERFLY_LEFT, R.BUTTERFLY_BOTTOM], [R.BUTTERFLY_RIGHT, R.BUTTERFLY_BOTTOM],
        [R.BUTTERFLY_LEFT, 176], [R.BUTTERFLY_RIGHT, 176], [272, R.BUTTERFLY_TOP],
        [272, R.BUTTERFLY_BOTTOM], [272, 176]];
    for (const o of origins) {
        for (let i = 0; i < 200; i++) {
            const t = R.butterfly_target(rng, o[0], o[1]);
            assertTrue(in_bounds(t, roam), 'target in roam bounds from ' + o + ' (' + t.x + ',' + t.y + ')');
            const ddx = t.x - o[0], ddy = t.y - o[1];
            assertTrue(ddx * ddx + ddy * ddy >= R.BUTTERFLY_MIN_LEG * R.BUTTERFLY_MIN_LEG - TOL,
                'target at least MIN_LEG from ' + o + ' (d2=' + (ddx * ddx + ddy * ddy) + ')');
        }
    }
});

test('butterfly: butterfly_target — landing bounds: every target on the board tiles', () => {
    const lb = land_bounds();
    assertDeepEqual(lb, { left: 38, right: 506, top: 38, bottom: 344 },
        'bare-renderer landing bounds: board inset 6, bottom clamped to the roam bottom');
    // from the top-left WATER corner aiming up-left (away from the board):
    // the raw target clamps into the tiles at the nearest board corner —
    // 42px away, so no opposite-direction fallback is needed
    let calls = 0;
    const counting = function() { calls++; return 0.625; }; // ang 1.25*PI, dist 140
    const t1 = R.butterfly_target(counting, R.BUTTERFLY_LEFT, R.BUTTERFLY_TOP, lb);
    assertEqual(calls, 2, 'still exactly two rng calls with landing bounds');
    assertDeepEqual(t1, { x: lb.left, y: lb.top }, 'clamped into the tiles at the nearest board corner');
    // from the left water edge aiming straight out (left): the clamp lands
    // 30px away (< MIN_LEG), so the opposite direction (into the board) wins
    const t2 = R.butterfly_target(seq_rng([0.5, 1]), R.BUTTERFLY_LEFT, 176, lb);
    near(t2.x, 208, 'opposite direction aims into the board (8 + 200)');
    near(t2.y, 176, 'same height');
    assertTrue(in_bounds(t2, lb), 'fallback target on the tiles');
    // sweep: seeded rng from water corners/edges AND board positions — every
    // target on the tiles and at least MIN_LEG away
    const rng = R.make_rng(999);
    const origins = [[R.BUTTERFLY_LEFT, R.BUTTERFLY_TOP], [R.BUTTERFLY_RIGHT, R.BUTTERFLY_TOP],
        [R.BUTTERFLY_LEFT, R.BUTTERFLY_BOTTOM], [R.BUTTERFLY_RIGHT, R.BUTTERFLY_BOTTOM],
        [R.BUTTERFLY_LEFT, 176], [R.BUTTERFLY_RIGHT, 176], [272, R.BUTTERFLY_TOP],
        [272, 191], [lb.left, lb.top], [lb.right, lb.bottom]];
    for (const o of origins) {
        for (let i = 0; i < 200; i++) {
            const t = R.butterfly_target(rng, o[0], o[1], lb);
            assertTrue(in_bounds(t, lb, TOL), 'landing target on the tiles from ' + o + ' (' + t.x + ',' + t.y + ')');
            const ddx = t.x - o[0], ddy = t.y - o[1];
            assertTrue(ddx * ddx + ddy * ddy >= R.BUTTERFLY_MIN_LEG * R.BUTTERFLY_MIN_LEG - TOL,
                'landing target at least MIN_LEG from ' + o + ' (d2=' + (ddx * ddx + ddy * ddy) + ')');
        }
    }
});

test('butterfly: butterfly_landing_bounds — map-derived, fallback, clamped to the roam bounds', () => {
    // a real 15x10 map at the fixed layout: board inset 6, bottom row reaches
    // y=346 but the roam bottom is 344 -> clamped
    const withMap = R.butterfly_landing_bounds({ ox: 32, oy: 32, cell: 32, map: { w: 15, h: 10 } });
    assertDeepEqual(withMap, { left: 38, right: 506, top: 38, bottom: 344 },
        'map-derived bounds clamped to the roam bottom');
    // no map: the fixed-layout constants, same clamp
    const bare = R.butterfly_landing_bounds({ ox: 32, oy: 32, cell: 32, map: null });
    assertDeepEqual(bare, withMap, 'fallback equals the map-derived bounds for a 15x10 map');
    // landing is always a subset of the roam bounds
    const roam = R.butterfly_roam_bounds();
    assertTrue(withMap.left >= roam.left && withMap.right <= roam.right &&
        withMap.top >= roam.top && withMap.bottom <= roam.bottom, 'landing ⊆ roam');
});

test('butterfly: butterfly_leg_pos — exact endpoints, perpendicular wobble, zero-length leg safe', () => {
    const st = { fromX: 100, fromY: 100, toX: 100, toY: 220 }; // vertical leg, dist 120
    const p0 = R.butterfly_leg_pos(st, 0);
    near(p0.x, 100, 't01=0 x'); near(p0.y, 100, 't01=0 y');
    const p1 = R.butterfly_leg_pos(st, 1);
    near(p1.x, 100, 't01=1 x (wobble ends at 0)'); near(p1.y, 220, 't01=1 y');
    // quarter of the first wobble cycle (cycles = round(120/48) = 3 -> t01 = 1/12):
    // full amplitude, perpendicular to the leg (to the left of a downward leg)
    const pq = R.butterfly_leg_pos(st, 1 / 12);
    near(pq.x, 100 - R.BUTTERFLY_WOBBLE_PX, 'quarter-cycle x (full perpendicular wobble)');
    near(pq.y, 110, 'quarter-cycle y (on the glide line)');
    // the wobble never exceeds its amplitude anywhere on the leg
    for (let i = 0; i <= 100; i++) {
        const p = R.butterfly_leg_pos(st, i / 100);
        assertTrue(Math.abs(p.x - 100) <= R.BUTTERFLY_WOBBLE_PX + TOL,
            'wobble within amplitude at t01=' + i / 100);
    }
    // zero-length leg: no NaN, holds the spot
    const pz = R.butterfly_leg_pos({ fromX: 50, fromY: 60, toX: 50, toY: 60 }, 0.5);
    assertDeepEqual(pz, { x: 50, y: 60 }, 'zero-length leg holds the spot');
});

test('butterfly: rev 3 — resting time x4 (owner request 2026-12-22): rests last 3.6–10.8 s', () => {
    assertEqual(R.BUTTERFLY_REST_MS, 3600, 'rest base x4 (was 900 ms)');
    assertEqual(R.BUTTERFLY_REST_RAND_MS, 7200, 'rest random x4 (was 1800 ms)');
});

test('butterfly: update_butterfly — init perched ON THE TILES, rest holds, takeoff, rest leg lands on the board', () => {
    const r = new R.Renderer(recording_canvas());
    const lb = R.butterfly_landing_bounds(r);
    // rng script: init x/y/rest-dur, takeoff rest-roll/angle/dist,
    // leg-end rest-roll/angle/dist, landing rest-dur
    const rng = seq_rng([0.5, 0.5, 0, 0.9, 0, 0.5, 0.1, 0.25, 0.5, 0.5]);
    r.update_butterfly(0, rng); // init: perched on the tiles, 3600 ms rest (rev 3 x4)
    const st = r.butterfly;
    assertTrue(!!st, 'state created on the first update');
    assertEqual(st.mode, 'rest', 'starts PERCHED (rest)');
    assertEqual(st.x, 272, 'init x (rng 0.5 across the landing width)');
    assertEqual(st.y, 191, 'init y (rng 0.5 across the landing height)');
    assertTrue(in_bounds(st, lb), 'the initial perch is ON THE BOARD TILES (rev 2)');
    assertEqual(st.phaseDur, R.BUTTERFLY_REST_MS, 'init rest duration (rng 0)');
    assertEqual(st.phaseT, 0, 'dt 0 on the init call');
    assertEqual(st.legRests, false, 'no leg yet');
    // rest holds the spot exactly (rev 3: rests last 3.6–10.8 s)
    r.update_butterfly(2000, rng);
    assertEqual(st.phaseT, 2000, 'rest clock advances');
    assertEqual(st.x, 272, 'rest does not move x');
    assertEqual(st.y, 191, 'rest does not move y');
    // rest end -> takeoff: rest roll 0.9 (>= REST_CHANCE) -> a plain FLIGHT
    // leg (roam bounds, water allowed); angle 0 (right), dist 120 ->
    // target (392, 191); leg 120/60*1000 = 2000 ms (rev 2 speed 60);
    // the 400 ms overshoot past the 3600 ms rest end is CARRIED
    r.update_butterfly(2000, rng);
    assertEqual(st.mode, 'fly', 'takeoff after the rest');
    assertEqual(st.legRests, false, 'a plain flight leg (rest roll 0.9)');
    assertEqual(st.phaseT, 400, 'overshoot carried into the fly leg');
    assertEqual(st.phaseDur, 2000, 'leg duration = dist / 60 px/s (rev 2 slower speed)');
    assertEqual(st.fromX, 272, 'leg starts at the perched spot');
    assertEqual(st.toX, 392, 'leg target x (angle 0, dist 120)');
    assertEqual(st.toY, 191, 'leg target y');
    // the settled position is exactly the pure leg function at the carried t01
    const expected = R.butterfly_leg_pos(st, st.phaseT / st.phaseDur);
    assertEqual(st.x, expected.x, 'settled x == butterfly_leg_pos(t01)');
    assertEqual(st.y, expected.y, 'settled y == butterfly_leg_pos(t01)');
    assertTrue(st.x > 272, 'the butterfly moved along the leg');
    // leg end -> rest roll 0.1 (< REST_CHANCE) -> a REST leg: its target comes
    // from the LANDING bounds; angle PI/2 (down), dist 120 -> (392, 311)
    r.update_butterfly(1600, rng);
    assertEqual(st.x, 392, 'landed exactly on the flight target x');
    assertEqual(st.y, 191, 'landed exactly on the flight target y');
    assertEqual(st.mode, 'fly', 'the rest leg is flown first');
    assertEqual(st.legRests, true, 'this leg ends in a rest (roll 0.1)');
    assertEqual(st.phaseT, 0, 'exact-boundary carry is 0');
    assertEqual(st.phaseDur, 2000, 'rest leg duration');
    near(st.toX, 392, 'rest leg target x (cos(PI/2) float residue)');
    assertEqual(st.toY, 311, 'rest leg target y (191 + 120, on the tiles)');
    assertTrue(in_bounds({ x: st.toX, y: st.toY }, lb, TOL), 'the rest leg targets the board tiles');
    // the rest leg lands -> perches ON THE TILES; rest duration 3600 + 0.5*7200
    r.update_butterfly(2000, rng);
    assertEqual(st.mode, 'rest', 'the rest leg ends in a rest');
    near(st.x, 392, 'perched x');
    assertEqual(st.y, 311, 'perched y (exact: sin(PI/2) = 1)');
    assertTrue(in_bounds(st, lb), 'the rest happens ON THE BOARD TILES (rev 2)');
    assertEqual(st.phaseT, 0, 'exact-boundary carry');
    assertEqual(st.phaseDur, 7200, 'rest duration rolled (3600 + 0.5*7200, rev 3 x4)');
    // the new rest holds the landed spot
    const rx = st.x, ry = st.y;
    r.update_butterfly(500, rng);
    assertEqual(st.x, rx, 'rest holds the landed x');
    assertEqual(st.y, ry, 'rest holds the landed y');
});

test('butterfly: update_butterfly — phase overshoot is CARRIED, not dropped (non-multiple frames)', () => {
    const r = new R.Renderer(recording_canvas());
    const rng = seq_rng([0.5, 0.5, 0, 0.9, 0.5, 0.5, 0.1, 0, 0.5]);
    r.update_butterfly(0, rng); // perched on the tiles (272, 191), rest 3600 (rev 3)
    advance(r, 3550, rng); // 16 ms frames + a partial last one: phaseT = 3550
    assertEqual(r.butterfly.phaseT, 3550, 'rest clock at 3550');
    r.update_butterfly(100, rng); // 3650 -> rest ends at 3600, carry 50
    const st = r.butterfly;
    assertEqual(st.mode, 'fly', 'takeoff');
    assertEqual(st.legRests, false, 'flight leg (roll 0.9)');
    assertEqual(st.phaseT, 50, 'the 50 ms overshoot is carried into the leg');
    assertEqual(st.phaseDur, 2000, 'leg duration (angle PI -> left, dist 120, speed 60)');
    assertEqual(st.toX, 152, 'target x (272 - 120, cos(PI) = -1 exact)');
    near(st.toY, 191, 'target y (sin(PI) float residue)');
    r.update_butterfly(1950, rng); // 50 + 1950 = 2000 -> leg ends exactly
    assertEqual(st.x, 152, 'landed exactly on the target x');
    near(st.y, 191, 'landed y');
    assertEqual(st.phaseT, 0, 'exact-boundary carry');
    assertEqual(st.mode, 'fly', 'roll 0.1 -> a rest leg starts immediately');
    assertEqual(st.legRests, true, 'the new leg ends in a rest');
    assertEqual(st.toX, 272, 'rest leg target back to the right (angle 0, dist 120, landing bounds)');
    assertEqual(st.phaseDur, 2000, 'rest leg duration');
});

test('butterfly: long random run — roam bounds hold, rests only on tiles, flight crosses water', () => {
    const r = new R.Renderer(recording_canvas());
    const lb = R.butterfly_landing_bounds(r);
    const roam = R.butterfly_roam_bounds();
    const rng = R.make_rng(777);
    r.update_butterfly(16, rng);
    const st = r.butterfly;
    const modes = {};
    let moved = 0, lastX = st.x, lastY = st.y, sawWaterFlight = false;
    for (let i = 0; i < 20000; i++) { // ~320 s of roaming
        r.update_butterfly(16, rng);
        modes[st.mode] = true;
        assertTrue(in_bounds(st, roam, 4),
            'position in roam bounds (wobble tolerance) at step ' + i + ' (' + st.x + ',' + st.y + ')');
        assertTrue(st.phaseT >= 0 && st.phaseT < st.phaseDur,
            'phase clock invariant at step ' + i);
        if (st.mode === 'rest') {
            assertTrue(in_bounds(st, lb, TOL),
                'REST only on the board tiles at step ' + i + ' (' + st.x + ',' + st.y + ')');
        } else if (!in_bounds(st, lb)) {
            sawWaterFlight = true; // flying outside the tiles = over the water
        }
        moved += Math.abs(st.x - lastX) + Math.abs(st.y - lastY);
        lastX = st.x; lastY = st.y;
    }
    assertTrue(modes.fly && modes.rest, 'both fly and rest states appear over a long run');
    assertTrue(sawWaterFlight, 'flight legs cross the water (outside the landing bounds)');
    assertTrue(moved > 1000, 'the butterfly actually roams (total path ' + moved + ' px)');
});

test('butterfly: reduced motion never starts the roam', () => {
    const r = new R.Renderer(recording_canvas());
    r.reduced = true;
    for (let i = 0; i < 100; i++) { r.update_butterfly(16); }
    assertEqual(r.butterfly, null, 'no roam state under reduced motion');
});

test('butterfly: frame() advances the roam once per frame on the game screen — draw() never does', () => {
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'game';
    r.map = { seed: 1 }; // truthy: the game-screen guard passes (draw tolerates a bare map)
    r.frame(0); // first frame: dt 0 — the state initializes
    const st = r.butterfly;
    assertTrue(!!st, 'state created on the first frame');
    assertEqual(st.phaseT, 0, 'dt 0 on the first frame');
    r.frame(100); // dt capped at 100 ms
    assertEqual(st.phaseT, 100, 'one update per frame, dt from the frame clock');
    r.draw(16); r.draw(16); r.draw(16); // extra draws must NOT advance the roam
    assertEqual(st.phaseT, 100, 'draw() is presentational — no roam advance');
    r.frame(200);
    assertEqual(st.phaseT, 200, 'the next frame advances again');
    // off the game screen: no roam state at all
    const r2 = new R.Renderer(recording_canvas());
    r2.screen_name = 'levels';
    r2.map = { seed: 1 };
    r2.frame(0); r2.frame(100);
    assertEqual(r2.butterfly, null, 'no roam state off the game screen');
    // game screen without a map: no roam either
    const r3 = new R.Renderer(recording_canvas());
    r3.screen_name = 'game';
    r3.frame(0); r3.frame(100);
    assertEqual(r3.butterfly, null, 'no roam state without a map');
});

test('butterfly: draw_butterfly — standing at HOME on the FIRST frame, even at nonzero elapsed', () => {
    const r = butterfly_renderer();
    r.reduced = true;
    r.elapsed = 99999; // the standing invariant: motion collapses to the first frame
    r.draw_butterfly();
    assertEqual(r.drawn.length, 1, 'one sprite');
    assertDeepEqual(r.drawn[0],
        ['butterfly', Math.round(R.BUTTERFLY_HOME_X - 9 / 2), Math.round(R.BUTTERFLY_HOME_Y - 7 / 2), 9, 7],
        'first flap frame at BUTTERFLY_HOME, native size, centered');
    // the reduced-motion perch is on the board tiles too (rev 2 landing rule)
    assertTrue(in_bounds({ x: R.BUTTERFLY_HOME_X, y: R.BUTTERFLY_HOME_Y }, land_bounds()),
        'BUTTERFLY_HOME is inside the landing bounds');
    // no state yet (not reduced): same standing draw
    const r2 = butterfly_renderer();
    r2.elapsed = 99999;
    r2.draw_butterfly();
    assertEqual(r2.drawn[0][0], 'butterfly', 'no state -> first frame too');
    assertDeepEqual(r2.drawn[0].slice(1), r.drawn[0].slice(1), 'same standing position');
});

test('butterfly: draw_butterfly — the mode picks the anim speed (fast fly 14 fps / slow rest 1 fps)', () => {
    const r = butterfly_renderer();
    r.butterfly = { x: 200, y: 150, mode: 'fly' };
    r.elapsed = 100; // fly 14 fps -> idx 1; rest 1 fps -> idx 0
    r.draw_butterfly();
    assertEqual(r.drawn[0][0], 'butterfly-f2', 'flying at elapsed 100: the FAST anim (14 fps -> frame 2)');
    assertDeepEqual(r.drawn[0].slice(1),
        [Math.round(200 - 9 / 2), Math.round(150 - 7 / 2), 9, 7],
        'centered on the settled position, native size');
    r.drawn = [];
    r.butterfly = { x: 200, y: 150, mode: 'rest' };
    r.draw_butterfly();
    assertEqual(r.drawn[0][0], 'butterfly', 'resting at elapsed 100: the SLOW anim (1 fps -> frame 1)');
    // cross-check at elapsed 1600: fly idx floor(22.4) = 22 (even -> frame 1),
    // rest idx floor(1.6) = 1 (odd -> frame 2)
    r.drawn = [];
    r.elapsed = 1600;
    r.butterfly = { x: 200, y: 150, mode: 'fly' };
    r.draw_butterfly();
    assertEqual(r.drawn[0][0], 'butterfly', 'flying at elapsed 1600: fast anim on an even index');
    r.drawn = [];
    r.butterfly = { x: 200, y: 150, mode: 'rest' };
    r.draw_butterfly();
    assertEqual(r.drawn[0][0], 'butterfly-f2', 'resting at elapsed 1600: slow anim (1 fps) reaches frame 2');
});
