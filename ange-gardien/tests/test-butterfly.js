
const H = new Function('read_src', 'mjsToClassic', read_src('tests/test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src, mjsToClassic);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src, mjsToClassic);

const FRAMES = new Function(SPRITES_SRC + '\n;return SPRITES;')();

// deterministic scripted rng: cycles through the given values
function seq_rng(values) {
    let i = 0;
    return function() { const v = values[i % values.length]; i++; return v; };
}

function advance(r, ms, rng) {
    let t = 0;
    while (t < ms) { const dt = Math.min(16, ms - t); r.update_butterfly(dt, rng); t += dt; }
}

function butterfly_renderer() {
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    r.atlas = { fakeAtlas: true };
    r.drawn = [];
    r.sprite = function(name, dx, dy, dw, dh) { r.drawn.push([name, dx, dy, dw, dh]); };
    return r;
}

const TOL = 1e-6;
function near(a, b, what) {
    assertTrue(Math.abs(a - b) <= TOL, what + ' (' + a + ' vs ' + b + ')');
}

function land_bounds() {
    return R.butterfly_landing_bounds(new R.Renderer(recording_canvas()));
}

function in_bounds(p, b, tol) {
    const t = tol || 0;
    return p.x >= b.left - t && p.x <= b.right + t && p.y >= b.top - t && p.y <= b.bottom + t;
}

test('butterfly: butterfly_target — roam bounds: in bounds, at least MIN_LEG away, exactly two rng calls', () => {
    const t1 = R.butterfly_target(seq_rng([0, 0.5]), 272, 176);
    assertDeepEqual(t1, { x: 272 + 120, y: 176 }, 'angle 0, dist 120 -> straight right');
    let calls = 0;
    const counting = function() { calls++; return 0.625; };
    const t2 = R.butterfly_target(counting, R.BUTTERFLY_LEFT, R.BUTTERFLY_TOP);
    assertEqual(calls, 2, 'two rng calls even when the outward aim clamps and the opposite direction is tried');
    const dx = t2.x - R.BUTTERFLY_LEFT, dy = t2.y - R.BUTTERFLY_TOP;
    assertTrue(dx * dx + dy * dy >= R.BUTTERFLY_MIN_LEG * R.BUTTERFLY_MIN_LEG - TOL,
        'opposite-direction fallback keeps the min leg distance');
    assertTrue(t2.x > R.BUTTERFLY_LEFT && t2.y > R.BUTTERFLY_TOP, 'fallback aims into the bounds');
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
    let calls = 0;
    const counting = function() { calls++; return 0.625; };
    const t1 = R.butterfly_target(counting, R.BUTTERFLY_LEFT, R.BUTTERFLY_TOP, lb);
    assertEqual(calls, 2, 'still exactly two rng calls with landing bounds');
    assertDeepEqual(t1, { x: lb.left, y: lb.top }, 'clamped into the tiles at the nearest board corner');
    const t2 = R.butterfly_target(seq_rng([0.5, 1]), R.BUTTERFLY_LEFT, 176, lb);
    near(t2.x, 208, 'opposite direction aims into the board (8 + 200)');
    near(t2.y, 176, 'same height');
    assertTrue(in_bounds(t2, lb), 'fallback target on the tiles');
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
    const withMap = R.butterfly_landing_bounds({ ox: 32, oy: 32, cell: 32, map: { w: 15, h: 10 } });
    assertDeepEqual(withMap, { left: 38, right: 506, top: 38, bottom: 344 },
        'map-derived bounds clamped to the roam bottom');
    const bare = R.butterfly_landing_bounds({ ox: 32, oy: 32, cell: 32, map: null });
    assertDeepEqual(bare, withMap, 'fallback equals the map-derived bounds for a 15x10 map');
    const roam = R.butterfly_roam_bounds();
    assertTrue(withMap.left >= roam.left && withMap.right <= roam.right &&
        withMap.top >= roam.top && withMap.bottom <= roam.bottom, 'landing ⊆ roam');
});

test('butterfly: butterfly_leg_pos — exact endpoints, perpendicular wobble, zero-length leg safe', () => {
    const st = { fromX: 100, fromY: 100, toX: 100, toY: 220 };
    const p0 = R.butterfly_leg_pos(st, 0);
    near(p0.x, 100, 't01=0 x'); near(p0.y, 100, 't01=0 y');
    const p1 = R.butterfly_leg_pos(st, 1);
    near(p1.x, 100, 't01=1 x (wobble ends at 0)'); near(p1.y, 220, 't01=1 y');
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
    const rng = seq_rng([0.5, 0.5, 0, 0.9, 0, 0.5, 0.1, 0.25, 0.5, 0.5]);
    r.update_butterfly(0, rng);
    const st = r.butterfly;
    assertTrue(!!st, 'state created on the first update');
    assertEqual(st.mode, 'rest', 'starts PERCHED (rest)');
    assertEqual(st.x, 272, 'init x (rng 0.5 across the landing width)');
    assertEqual(st.y, 191, 'init y (rng 0.5 across the landing height)');
    assertTrue(in_bounds(st, lb), 'the initial perch is ON THE BOARD TILES (rev 2)');
    assertEqual(st.phaseDur, R.BUTTERFLY_REST_MS, 'init rest duration (rng 0)');
    assertEqual(st.phaseT, 0, 'dt 0 on the init call');
    assertEqual(st.legRests, false, 'no leg yet');
    r.update_butterfly(2000, rng);
    assertEqual(st.phaseT, 2000, 'rest clock advances');
    assertEqual(st.x, 272, 'rest does not move x');
    assertEqual(st.y, 191, 'rest does not move y');
    r.update_butterfly(2000, rng);
    assertEqual(st.mode, 'fly', 'takeoff after the rest');
    assertEqual(st.legRests, false, 'a plain flight leg (rest roll 0.9)');
    assertEqual(st.phaseT, 400, 'overshoot carried into the fly leg');
    assertEqual(st.phaseDur, 2000, 'leg duration = dist / 60 px/s (rev 2 slower speed)');
    assertEqual(st.fromX, 272, 'leg starts at the perched spot');
    assertEqual(st.toX, 392, 'leg target x (angle 0, dist 120)');
    assertEqual(st.toY, 191, 'leg target y');
    const expected = R.butterfly_leg_pos(st, st.phaseT / st.phaseDur);
    assertEqual(st.x, expected.x, 'settled x == butterfly_leg_pos(t01)');
    assertEqual(st.y, expected.y, 'settled y == butterfly_leg_pos(t01)');
    assertTrue(st.x > 272, 'the butterfly moved along the leg');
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
    r.update_butterfly(2000, rng);
    assertEqual(st.mode, 'rest', 'the rest leg ends in a rest');
    near(st.x, 392, 'perched x');
    assertEqual(st.y, 311, 'perched y (exact: sin(PI/2) = 1)');
    assertTrue(in_bounds(st, lb), 'the rest happens ON THE BOARD TILES (rev 2)');
    assertEqual(st.phaseT, 0, 'exact-boundary carry');
    assertEqual(st.phaseDur, 7200, 'rest duration rolled (3600 + 0.5*7200, rev 3 x4)');
    const rx = st.x, ry = st.y;
    r.update_butterfly(500, rng);
    assertEqual(st.x, rx, 'rest holds the landed x');
    assertEqual(st.y, ry, 'rest holds the landed y');
});

test('butterfly: update_butterfly — phase overshoot is CARRIED, not dropped (non-multiple frames)', () => {
    const r = new R.Renderer(recording_canvas());
    const rng = seq_rng([0.5, 0.5, 0, 0.9, 0.5, 0.5, 0.1, 0, 0.5]);
    r.update_butterfly(0, rng);
    advance(r, 3550, rng);
    assertEqual(r.butterfly.phaseT, 3550, 'rest clock at 3550');
    r.update_butterfly(100, rng);
    const st = r.butterfly;
    assertEqual(st.mode, 'fly', 'takeoff');
    assertEqual(st.legRests, false, 'flight leg (roll 0.9)');
    assertEqual(st.phaseT, 50, 'the 50 ms overshoot is carried into the leg');
    assertEqual(st.phaseDur, 2000, 'leg duration (angle PI -> left, dist 120, speed 60)');
    assertEqual(st.toX, 152, 'target x (272 - 120, cos(PI) = -1 exact)');
    near(st.toY, 191, 'target y (sin(PI) float residue)');
    r.update_butterfly(1950, rng);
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
    for (let i = 0; i < 20000; i++) {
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
            sawWaterFlight = true;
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
    r.map = { seed: 1 };
    r.frame(0);
    const st = r.butterfly;
    assertTrue(!!st, 'state created on the first frame');
    assertEqual(st.phaseT, 0, 'dt 0 on the first frame');
    r.frame(100);
    assertEqual(st.phaseT, 100, 'one update per frame, dt from the frame clock');
    r.draw(16); r.draw(16); r.draw(16); // extra draws must NOT advance the roam
    assertEqual(st.phaseT, 100, 'draw() is presentational — no roam advance');
    r.frame(200);
    assertEqual(st.phaseT, 200, 'the next frame advances again');
    const r2 = new R.Renderer(recording_canvas());
    r2.screen_name = 'levels';
    r2.map = { seed: 1 };
    r2.frame(0); r2.frame(100);
    assertEqual(r2.butterfly, null, 'no roam state off the game screen');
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
    assertTrue(in_bounds({ x: R.BUTTERFLY_HOME_X, y: R.BUTTERFLY_HOME_Y }, land_bounds()),
        'BUTTERFLY_HOME is inside the landing bounds');
    const r2 = butterfly_renderer();
    r2.elapsed = 99999;
    r2.draw_butterfly();
    assertEqual(r2.drawn[0][0], 'butterfly', 'no state -> first frame too');
    assertDeepEqual(r2.drawn[0].slice(1), r.drawn[0].slice(1), 'same standing position');
});

test('butterfly: draw_butterfly — the mode picks the anim speed (fast fly 14 fps / slow rest 1 fps)', () => {
    const r = butterfly_renderer();
    r.butterfly = { x: 200, y: 150, mode: 'fly' };
    r.elapsed = 100;
    r.draw_butterfly();
    assertEqual(r.drawn[0][0], 'butterfly-f2', 'flying at elapsed 100: the FAST anim (14 fps -> frame 2)');
    assertDeepEqual(r.drawn[0].slice(1),
        [Math.round(200 - 9 / 2), Math.round(150 - 7 / 2), 9, 7],
        'centered on the settled position, native size');
    r.drawn = [];
    r.butterfly = { x: 200, y: 150, mode: 'rest' };
    r.draw_butterfly();
    assertEqual(r.drawn[0][0], 'butterfly', 'resting at elapsed 100: the SLOW anim (1 fps -> frame 1)');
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
