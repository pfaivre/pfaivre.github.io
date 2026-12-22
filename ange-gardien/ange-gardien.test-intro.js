// Test cases: M12 slice 12 (owner request 2026-12-22) — the title-screen
// meadow + Toudou stroll, plus the thermos-review fix pass (2026-12-22):
// map-independent title clouds, frame-clock stroll with carried overshoot,
// screen_name-derived background, shared hop/shadow pose helpers, and
// golden pins keeping the water menus and the bakes byte-identical.
// The title screen trades the open water for a perspective blade meadow
// (build_bg, derived from screen_name === 'intro': sky-horizon strip kept,
// hazed hills clipped to the sky, fixed-seed meadow below, no water glints)
// and Toudou strolls on it (update_intro_stroll advanced from Renderer.frame,
// draw_intro_toudou in render-toudou.js): a few gentle steps, a pause, a few
// more steps, turning around at the meadow edges; reduced motion stands him
// at the center on the idle first frame. Drives the REAL render sources
// headless through the transform-aware fake DOM
// (ange-gardien.test-fake-dom.js). Run by ange-gardien.test.js (gjs) — do not
// run standalone.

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

// advance the stroll clock by exactly `ms` — the last frame may be partial
// (a whole-16ms helper would hide overshoot-carry defects)
function advance(r, ms, rng) {
    let t = 0;
    while (t < ms) { const dt = Math.min(16, ms - t); r.update_intro_stroll(dt, rng); t += dt; }
}

// string hash for the golden pins (over the JSON serialization)
function hash_str(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) { h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; }
    return h;
}

// the tones the meadow baker can emit — pinned INDEPENDENTLY of the
// production constants (a drifted production tone must fail here, not
// redefine the pin)
const EXPECTED_MEADOW_TONES = ['#9bd5ab', '#84c985', '#71bf66', '#68bb57', '#b9e1c4',
    '#5cb544', '#65bd4c', '#6ec653', '#79ce5a', '#85d561', '#51a53c', '#438935'];

// golden pins computed from the pre-refactor staged code (thermos fix pass:
// the water menus, the meadow bake and the fbm grass field must stay
// byte-identical through the refactors)
const GOLDEN = {
    water_nomap_bg: -1509415603, water_nomap_glints: 1125827575, water_nomap_clouds: 1554086249,
    water_map_bg: -1781812800, water_map_glints: 1747000345, water_map_clouds: -1076219613,
    meadow_title: 136458535, meadow_title_marks: 104688,
    grass_field: 130725164,
    intro_nomap_clouds: -1482478421
};

// a renderer with the real frames table + recording sprite/shadow stubs
function intro_renderer() {
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    r.atlas = { fakeAtlas: true }; // truthy: drawImage only records
    r.drawn = [];
    r.shadows = [];
    r.sprite = function(name, dx, dy, dw, dh) { r.drawn.push([name, dx, dy, dw, dh]); };
    r.ground_shadow = function(ctx, cx, cy, rx, ry, alpha) {
        r.shadows.push([cx, cy, rx, ry, alpha]);
    };
    return r;
}

// build a menu background through the real screen_name derivation
function menu_bg(screenName, mapSeed) {
    const r = new R.Renderer(recording_canvas());
    r.menu_bg = true;
    r.screen_name = screenName;
    if (mapSeed !== undefined) { r.map = { seed: mapSeed }; }
    r.build_bg();
    return r;
}

test('intro: intro_step_target — plain steps, edge clamps, turn-around when stuck', () => {
    assertDeepEqual(R.intro_step_target(R.INTRO_CENTER_X, 1), { x: R.INTRO_CENTER_X + R.INTRO_STEP_PX, dir: 1 },
        'plain step right');
    assertDeepEqual(R.intro_step_target(R.INTRO_CENTER_X, -1), { x: R.INTRO_CENTER_X - R.INTRO_STEP_PX, dir: -1 },
        'plain step left');
    assertDeepEqual(R.intro_step_target(460, 1), { x: R.INTRO_MAX_X, dir: 1 },
        'clamped at the right edge (partial room kept)');
    assertDeepEqual(R.intro_step_target(R.INTRO_MAX_X, 1),
        { x: R.INTRO_MAX_X - R.INTRO_STEP_PX, dir: -1 },
        'stuck at the right edge -> turns around');
    assertDeepEqual(R.intro_step_target(84, -1), { x: R.INTRO_MIN_X, dir: -1 },
        'clamped at the left edge (partial room kept)');
    assertDeepEqual(R.intro_step_target(R.INTRO_MIN_X, -1),
        { x: R.INTRO_MIN_X + R.INTRO_STEP_PX, dir: 1 },
        'stuck at the left edge -> turns around');
    // sweep: every target stays inside the stroll range and always moves
    for (let x = R.INTRO_MIN_X; x <= R.INTRO_MAX_X; x++) {
        for (const d of [-1, 1]) {
            const t = R.intro_step_target(x, d);
            assertTrue(t.x >= R.INTRO_MIN_X && t.x <= R.INTRO_MAX_X,
                'target inside the range at x=' + x + ' dir=' + d);
            assertTrue(t.x !== x, 'every step moves at x=' + x + ' dir=' + d);
        }
    }
});

test('intro: update_intro_stroll — pause, burst of steps, pause again', () => {
    const r = new R.Renderer(recording_canvas());
    // rng script: burst start rolls stepsLeft (0.5 -> 2+1 = 3 steps) then the
    // turn chance (0.9 -> no flip); the burst end rolls the pause duration
    // (0 -> INTRO_PAUSE_MS exactly)
    const rng = seq_rng([0.5, 0.9, 0]);
    r.update_intro_stroll(16, rng); // first call initializes the state AND applies dt
    const st = r.introToudou;
    assertTrue(!!st, 'state created on the first update');
    assertEqual(st.x, R.INTRO_CENTER_X, 'starts at the center');
    assertEqual(st.mode, 'pause', 'starts paused');
    assertEqual(st.phaseDur, R.INTRO_PAUSE_MS, 'initial pause uses the base duration');
    assertEqual(st.phaseT, 16, 'the first update applies its dt (no dropped clock)');
    // advance past the initial pause -> the burst starts (exactly at 1300)
    advance(r, R.INTRO_PAUSE_MS - 16, rng);
    assertEqual(st.mode, 'walk', 'burst starts after the pause');
    assertEqual(st.phaseT, 0, 'exact boundary: no overshoot to carry');
    assertEqual(st.stepsLeft, 3, 'burst length rolled from the rng (2..4)');
    assertEqual(st.dir, 1, 'no turn flip (rng 0.9 >= turn chance)');
    assertEqual(st.stepFrom, R.INTRO_CENTER_X, 'first step starts from the center');
    assertEqual(st.stepTo, R.INTRO_CENTER_X + R.INTRO_STEP_PX, 'first step target one STEP_PX right');
    // mid-step: eased x + the hop arc at its peak (t01 = 0.5)
    advance(r, R.INTRO_STEP_MS / 2, rng);
    assertEqual(st.hop, R.INTRO_HOP_PX, 'hop arc at its peak mid-step');
    assertEqual(st.x, R.INTRO_CENTER_X + R.INTRO_STEP_PX / 2, 'x eased to the step midpoint');
    // run the whole burst out: 3 steps -> back to pause
    advance(r, R.INTRO_STEP_MS * 3 - R.INTRO_STEP_MS / 2, rng);
    assertEqual(st.mode, 'pause', 'back to pause when the burst is spent');
    assertEqual(st.x, R.INTRO_CENTER_X + 3 * R.INTRO_STEP_PX, 'three full steps landed');
    assertEqual(st.hop, 0, 'no hop while paused');
    assertEqual(st.phaseDur, R.INTRO_PAUSE_MS, 'pause duration rolled from the rng (0 -> base)');
});

test('intro: update_intro_stroll — phase overshoot is CARRIED, not dropped (non-multiple frames)', () => {
    const r = new R.Renderer(recording_canvas());
    // rng script: burst of exactly 2 steps (roll 0), no turn (0.9), pause of
    // 1300 + 0.02*1500 = 1330 ms (roll 0.02), then the next burst (0, 0.9)
    const rng = seq_rng([0, 0.9, 0.02, 0, 0.9, 0]);
    r.update_intro_stroll(0, rng); // init, no clock yet
    const st = r.introToudou;
    // 100 ms frames: the 1300 ms pause ends exactly at frame 13
    for (let i = 0; i < 13; i++) { r.update_intro_stroll(100, rng); }
    assertEqual(st.mode, 'walk', 'burst starts at exactly 1300 ms in 100 ms frames');
    assertEqual(st.phaseT, 0, 'no overshoot on an exact boundary');
    assertEqual(st.stepsLeft, 2, 'burst length rolled (0 -> 2 steps)');
    // one 340 ms step in 100 ms frames: lands during the 4th frame and the
    // 60 ms overshoot is CARRIED into the next step (not dropped)
    r.update_intro_stroll(100, rng); // 100
    r.update_intro_stroll(100, rng); // 200
    r.update_intro_stroll(100, rng); // 300
    assertEqual(st.mode, 'walk', 'still walking at 300 ms');
    assertEqual(st.phaseT, 300, 'clock at 300 of 340');
    r.update_intro_stroll(100, rng); // 400 -> lands at 340, carries 60
    assertEqual(st.phaseT, 60, 'the 60 ms overshoot is carried into the next step');
    assertEqual(st.mode, 'walk', 'second step already running');
    assertEqual(st.stepsLeft, 1, 'one step left in the burst');
    assertTrue(st.x > R.INTRO_CENTER_X + R.INTRO_STEP_PX && st.x < R.INTRO_CENTER_X + 2 * R.INTRO_STEP_PX,
        'x already eased into the carried step (x=' + st.x + ')');
    // finish step 2 (280 ms left) -> pause of 1330 ms
    r.update_intro_stroll(280, rng);
    assertEqual(st.mode, 'pause', 'burst spent -> pause');
    assertEqual(st.phaseDur, 1330, 'pause duration rolled (0.02 -> 1300 + 30)');
    assertEqual(st.phaseT, 0, 'exact landing: no overshoot');
    // the 1330 ms pause in 100 ms frames: ends during the 14th frame, and
    // the 70 ms overshoot is carried into the new burst
    for (let i = 0; i < 13; i++) { r.update_intro_stroll(100, rng); } // 1300
    assertEqual(st.mode, 'pause', 'still paused at 1300 of 1330');
    r.update_intro_stroll(100, rng); // 1400 -> ends at 1330, carries 70
    assertEqual(st.mode, 'walk', 'new burst starts during the 14th frame');
    assertEqual(st.phaseT, 70, 'the 70 ms overshoot is carried into the new burst');
});

test('intro: update_intro_stroll — long run stays on the meadow and keeps cycling', () => {
    const r = new R.Renderer(recording_canvas());
    const rng = R.make_rng(42);
    r.update_intro_stroll(16, rng);
    const st = r.introToudou;
    let pauses = 0, bursts = 0, wasPause = true;
    // 10 simulated minutes at 60 fps
    for (let i = 0; i < 10 * 60 * 60; i++) {
        r.update_intro_stroll(16, rng);
        assertTrue(st.x >= R.INTRO_MIN_X - 1e-9 && st.x <= R.INTRO_MAX_X + 1e-9,
            'x stays on the meadow (frame ' + i + ', x=' + st.x + ')');
        assertTrue(st.hop >= 0 && st.hop <= R.INTRO_HOP_PX,
            'hop stays inside the arc (frame ' + i + ')');
        if (st.mode === 'pause' && !wasPause) { pauses++; }
        if (st.mode === 'walk' && wasPause) { bursts++; }
        wasPause = st.mode === 'pause';
    }
    assertTrue(pauses >= 10 && bursts >= 10,
        'the stroll keeps cycling (' + bursts + ' bursts, ' + pauses + ' pauses in 10 min)');
});

test('intro: update_intro_stroll — reduced motion never starts the stroll', () => {
    const r = new R.Renderer(recording_canvas());
    r.reduced = true;
    for (let i = 0; i < 100; i++) { r.update_intro_stroll(16); }
    assertEqual(r.introToudou, null, 'no stroll state under reduced motion');
});

test('intro: frame() advances the stroll once per frame on the title — draw() never does', () => {
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'intro';
    r.frame(0); // first frame: dt 0 — the state initializes
    const st = r.introToudou;
    assertTrue(!!st, 'state created on the first frame');
    assertEqual(st.phaseT, 0, 'dt 0 on the first frame');
    r.frame(100); // dt capped at 100 ms
    assertEqual(st.phaseT, 100, 'one update per frame, dt from the frame clock');
    r.draw(16); r.draw(16); r.draw(16); // extra draws must NOT advance the stroll
    assertEqual(st.phaseT, 100, 'draw() is presentational — no stroll advance');
    r.frame(200);
    assertEqual(st.phaseT, 200, 'the next frame advances again');
    // off the title screen: no stroll state at all
    const r2 = new R.Renderer(recording_canvas());
    r2.screen_name = 'levels';
    r2.frame(0); r2.frame(100);
    assertEqual(r2.introToudou, null, 'no stroll state off the title screen');
});

test('intro: hop_pose + toudou_shadow_metrics — the shared pose geometry', () => {
    assertDeepEqual(R.hop_pose(0, 12, 'right', false), { hop: 0, frame: 'toudou-air-right' },
        'arc start: no lift, first hop frame');
    assertDeepEqual(R.hop_pose(0.5, 12, 'right', false), { hop: 12, frame: 'toudou-air-right-f3' },
        'arc peak: full lift, mid-arc frame (in-game peak 12 px)');
    assertDeepEqual(R.hop_pose(0.5, 6, 'left', false), { hop: 6, frame: 'toudou-air-left-f3' },
        'title arc: peak scales with peakPx, left list by dirName');
    assertDeepEqual(R.hop_pose(0.5, 12, 'right', true), { hop: 12, frame: 'toudou-air-right' },
        'reduced motion: first frame');
    assertDeepEqual(R.toudou_shadow_metrics(0, 12, 1), { rx: 10, ry: 4, alpha: 1 },
        'shadow at rest: full blob (in-game knobs)');
    assertDeepEqual(R.toudou_shadow_metrics(12, 12, 1), { rx: 6, ry: 2, alpha: 0.5 },
        'shadow at full hop: shrunk + faded');
    assertDeepEqual(R.toudou_shadow_metrics(6, 6, 2), { rx: 12, ry: 5, alpha: 0.5 },
        'title shadow: the same knobs scaled x2');
    assertDeepEqual(R.toudou_shadow_metrics(99, 12, 1), { rx: 6, ry: 2, alpha: 0.5 },
        'lift clamped at the arc peak');
});

test('intro: draw_intro_toudou — standing at the center on the meadow line', () => {
    const r = intro_renderer();
    r.elapsed = 0;
    r.draw_intro_toudou(r.ctx);
    assertEqual(r.drawn.length, 2, 'sprite + halo');
    assertDeepEqual(r.drawn[0],
        ['toudou-idle', R.INTRO_CENTER_X - 24, R.INTRO_GROUND_Y - 48, 48, 48],
        'idle frame at 2x native, feet on the meadow line');
    assertDeepEqual(r.drawn[1],
        ['halo', R.INTRO_CENTER_X - 16, R.INTRO_GROUND_Y - 48 - 12 - 2, 32, 12],
        'halo above the head at 2x (no bob at elapsed 0)');
    assertDeepEqual(r.shadows[0], [R.INTRO_CENTER_X, R.INTRO_GROUND_Y - 2, 20, 8, 1],
        'full ground shadow at rest (the in-game knobs scaled x2)');
});

test('intro: draw_intro_toudou — standing collapses to the FIRST frame even at nonzero elapsed', () => {
    const r = intro_renderer();
    r.elapsed = 1000; // the old code picked the elapsed-driven idle frame (f2) here
    r.draw_intro_toudou(r.ctx);
    assertEqual(r.drawn[0][0], 'toudou-idle', 'standing invariant: motion collapses to the first frame');
});

test('intro: draw_intro_toudou — mid-step: settled hop frame, arc lift, shrinking shadow', () => {
    const r = intro_renderer();
    r.elapsed = 0;
    const rng = seq_rng([0, 0.9]); // burst of 2 steps, no turn
    r.update_intro_stroll(0, rng); // init (pause)
    advance(r, R.INTRO_PAUSE_MS, rng); // burst starts
    advance(r, R.INTRO_STEP_MS / 2, rng); // mid first step (t01 = 0.5)
    r.draw_intro_toudou(r.ctx);
    // t01 = 0.5 -> hop cycle frame index floor(0.5 * 4) = 2 on the RIGHT list
    assertEqual(r.drawn[0][0], 'toudou-air-right-f3', 'hop cycle frame at mid-step (settled by update)');
    assertDeepEqual(r.drawn[0].slice(1),
        [R.INTRO_CENTER_X + 10 - 24, R.INTRO_GROUND_Y - R.INTRO_HOP_PX - 48, 48, 48],
        'sprite lifted by the hop arc, feet off the ground');
    // the shadow stays ON the meadow line, shrunk + faded at full hop
    assertDeepEqual(r.shadows[0], [R.INTRO_CENTER_X + 10, R.INTRO_GROUND_Y - 2, 12, 5, 0.5],
        'shadow on the ground, shrunk + faded at full hop');
    // left-facing burst picks the LEFT frame list
    const r2 = intro_renderer();
    r2.elapsed = 0;
    const rng2 = seq_rng([0, 0.1]); // turn chance 0.1 < 0.25 -> flip to the left
    r2.update_intro_stroll(0, rng2);
    advance(r2, R.INTRO_PAUSE_MS, rng2);
    advance(r2, R.INTRO_STEP_MS / 2, rng2);
    r2.draw_intro_toudou(r2.ctx);
    assertEqual(r2.drawn[0][0], 'toudou-air-left-f3', 'left-facing hop frame');
});

test('intro: draw_intro_toudou — reduced motion stands at the center even mid-stroll', () => {
    const r = intro_renderer();
    const rng = seq_rng([0, 0.9]);
    r.update_intro_stroll(0, rng);
    advance(r, R.INTRO_PAUSE_MS + R.INTRO_STEP_MS / 2, rng); // mid first step
    r.reduced = true;
    r.elapsed = 5000;
    r.draw_intro_toudou(r.ctx);
    assertEqual(r.drawn[0][0], 'toudou-idle', 'idle first frame under reduced motion');
    assertDeepEqual(r.drawn[0].slice(1),
        [R.INTRO_CENTER_X - 24, R.INTRO_GROUND_Y - 48, 48, 48],
        'centered on the meadow line, no hop lift, no walk offset');
    assertDeepEqual(r.shadows[0], [R.INTRO_CENTER_X, R.INTRO_GROUND_Y - 2, 20, 8, 1],
        'full static shadow under reduced motion');
});

test('intro: build_bg derives the background from screen_name (no separate flag)', () => {
    assertEqual(menu_bg('intro').waterGlints.length, 0, 'intro -> meadow (no glints)');
    assertTrue(menu_bg('levels').waterGlints.length > 0, 'levels -> water');
    assertTrue(menu_bg('shop').waterGlints.length > 0, 'shop -> water');
    assertTrue(menu_bg('help').waterGlints.length > 0, 'help -> water');
    // game screen with a map -> the island background (no sky strip, no clouds)
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'game';
    r.map = { seed: 42, w: 15, h: 10 };
    r.build_bg();
    assertEqual(r.clouds.length, 0, 'game + map -> island bg (no clouds)');
    assertTrue(r.waterGlints.length > 0, 'island bg keeps its water glints');
});

test('intro: build_bg meadow — sky strip kept, hazed hills clipped, NO horizon line, meadow below', () => {
    const r = menu_bg('intro');
    assertEqual(r.waterGlints.length, 0, 'no water glints on the meadow');
    assertEqual(r.clouds.length, 4, 'the clouds keep drifting in the sky strip');
    const calls = r.bg.calls;
    const has = function(pred) { return calls.some(pred); };
    assertTrue(has(c => c[0] === 'fillRect' && c[5] === '#6ec1f0' && c[1] === 0 && c[2] === 0),
        'sky band baked');
    assertTrue(has(c => c[0] === 'fillRect' && c[5] === R.MEADOW_HILL_A && c[2] < R.SKY_H),
        'hazed hills baked above the horizon');
    // no horizon line — every mark on the horizon row is a 1px hill column
    for (const c of calls) {
        if (c[0] === 'fillRect' && c[2] === R.SKY_H - 1) {
            assertEqual(c[3], 1, 'no wide mark on the horizon row: ' + c);
        }
    }
    // clipped hills: no hill mark extends below the horizon row
    for (const c of calls) {
        if (c[0] !== 'fillRect') { continue; }
        if (c[5] === R.MEADOW_HILL_A || c[5] === R.MEADOW_HILL_B) {
            assertTrue(c[2] >= 0 && c[2] + c[4] <= R.SKY_H, 'hill mark clipped to the sky: ' + c);
        }
    }
    // per-pixel coverage: the meadow covers EVERY pixel below the horizon
    // (rasterize the recorded rects — a rect-count threshold would not prove it)
    const covered = {};
    const tones = {};
    EXPECTED_MEADOW_TONES.forEach(t => { tones[t] = true; });
    let waterAnywhere = 0;
    for (const c of calls) {
        if (c[0] !== 'fillRect') { continue; }
        if (c[5] === R.W_BASE) { waterAnywhere++; }
        if (c[2] >= R.SKY_H) {
            assertTrue(tones[c[5]], 'on-palette below the horizon: ' + c[5]);
            for (let dy = 0; dy < c[4]; dy++) {
                for (let dx = 0; dx < c[3]; dx++) { covered[(c[1] + dx) + ',' + (c[2] + dy)] = true; }
            }
        }
    }
    assertEqual(waterAnywhere, 0, 'no water base anywhere on the meadow');
    assertEqual(Object.keys(covered).length, R.RENDER_W * (R.RENDER_H - R.SKY_H),
        'the meadow covers every pixel below the horizon');
});

test('intro: build_bg — fixed seeds: the whole title is map-independent (meadow + clouds)', () => {
    function bake(withMap) {
        const r = menu_bg('intro', withMap ? 999 : undefined);
        return JSON.stringify(r.bg.calls) + '|' + JSON.stringify(r.clouds) + '|' + JSON.stringify(r.waterGlints);
    }
    assertEqual(bake(false), bake(true),
        'meadow + clouds + glints identical whatever the last map');
    // and the no-map title clouds are byte-identical to the pre-fix bake
    const r = menu_bg('intro');
    assertEqual(hash_str(JSON.stringify(r.clouds)), GOLDEN.intro_nomap_clouds,
        'no-map title clouds unchanged by the fix (golden)');
});

test('intro: build_bg water menus — golden pin (byte-identical to the pre-refactor bake)', () => {
    const r = menu_bg('levels');
    assertEqual(hash_str(JSON.stringify(r.bg.calls)), GOLDEN.water_nomap_bg, 'water bg calls golden (no map)');
    assertEqual(hash_str(JSON.stringify(r.waterGlints)), GOLDEN.water_nomap_glints, 'water glints golden (no map)');
    assertEqual(hash_str(JSON.stringify(r.clouds)), GOLDEN.water_nomap_clouds, 'water clouds golden (no map)');
    const r2 = menu_bg('levels', 999);
    assertEqual(hash_str(JSON.stringify(r2.bg.calls)), GOLDEN.water_map_bg, 'water bg calls golden (map seed 999)');
    assertEqual(hash_str(JSON.stringify(r2.waterGlints)), GOLDEN.water_map_glints, 'water glints golden (map seed 999)');
    assertEqual(hash_str(JSON.stringify(r2.clouds)), GOLDEN.water_map_clouds, 'water clouds golden (map seed 999)');
    assertTrue(r.waterGlints.length > 0, 'water menus keep their sun glints');
    assertTrue(r.bg.calls.some(c => c[0] === 'fillRect' && c[5] === '#2f6ea8' && c[2] === R.SKY_H - 1),
        'blue horizon line kept on the water menus');
});

test('intro: bake_sky_strip — water defaults keep the historical below-horizon spill', () => {
    const calls = [];
    const c = { fillStyle: '', fillRect: function(x, y, w, h) { calls.push([x, y, w, h, this.fillStyle]); } };
    R.bake_sky_strip(c, '#2f6ea8');
    assertDeepEqual(calls[0], [0, 0, R.RENDER_W, 11, '#6ec1f0'], 'sky band 1');
    assertDeepEqual(calls[1], [0, 11, R.RENDER_W, 10, '#9fdcf9'], 'sky band 2');
    assertDeepEqual(calls[2], [0, 21, R.RENDER_W, R.SKY_H - 21, '#cfefff'], 'sky band 3');
    // the historical quirk: some hill heights go negative (down to -2) and
    // paint BELOW the horizon row as negative-height rects — kept by default
    const spill = calls.filter(m => m[3] < 0);
    assertTrue(spill.length > 0, 'negative-height hill rects kept (spill default)');
    for (const m of spill) {
        assertEqual(m[2], 1, 'spill marks are 1px hill columns');
        assertTrue(m[1] > R.SKY_H, 'spill starts below the horizon row: ' + m);
    }
    assertDeepEqual(calls[calls.length - 1], [0, R.SKY_H - 1, R.RENDER_W, 1, '#2f6ea8'], 'horizon line last');
});

test('intro: bake_sky_strip — clipped mode (title): sky-region marks only, null horizon, hazed hills', () => {
    const calls = [];
    const c = { fillStyle: '', fillRect: function(x, y, w, h) { calls.push([x, y, w, h, this.fillStyle]); } };
    R.bake_sky_strip(c, null, R.MEADOW_HILL_A, R.MEADOW_HILL_B, false);
    for (const m of calls) {
        assertTrue(m[3] >= 1, 'no nonpositive-height mark when clipped: ' + m);
        assertTrue(m[1] >= 0 && m[1] + m[3] <= R.SKY_H, 'every mark inside the sky region: ' + m);
    }
    assertTrue(calls.some(m => m[4] === R.MEADOW_HILL_A), 'hazed hill tone A used');
    assertTrue(calls.some(m => m[4] === R.MEADOW_HILL_B), 'hazed hill tone B used');
    for (const m of calls) {
        if (m[1] === R.SKY_H - 1) { assertEqual(m[2], 1, 'no horizon line (null): ' + m); }
    }
    // same pure-sin silhouette as spill mode: clipped == spill minus the
    // nonpositive-height columns (same tones, same order)
    const spillCalls = [];
    const c2 = { fillStyle: '', fillRect: function(x, y, w, h) { spillCalls.push([x, y, w, h, this.fillStyle]); } };
    R.bake_sky_strip(c2, null, R.MEADOW_HILL_A, R.MEADOW_HILL_B, true);
    assertDeepEqual(calls, spillCalls.filter(m => m[3] >= 1),
        'clipped bake == spill bake minus the spilled columns');
});

test('intro: fake DOM records ctx.filter — text_shadow_pass blurs, draws, restores', () => {
    const canvas = recording_canvas();
    const r = new R.Renderer(canvas);
    r.text_shadow_pass(3, function() { r.ctx.fillRect(10, 10, 5, 1); }, 0.7);
    const log = canvas.calls;
    assertDeepEqual(log[0], ['filter', 'blur(3px)'], 'blur set before the shadow mark');
    assertDeepEqual(log[1], ['fillRect', 10, 10, 5, 1, ''], 'shadow mark drawn under the blur');
    assertDeepEqual(log[2], ['filter', 'none'], 'filter restored after the pass');
    assertEqual(r.ctx.globalAlpha, 1, 'alpha restored after the pass');
    // save/restore carry the filter like the real canvas
    r.ctx.filter = 'blur(2px)';
    r.ctx.save();
    r.ctx.filter = 'blur(5px)';
    r.ctx.restore();
    assertEqual(r.ctx.filter, 'blur(2px)', 'restore brings the filter back');
});

/* ---------- the perspective meadow baker ---------- */

// bake the meadow into a recording context (the real title geometry)
function bake_meadow(seed, x0, y0, w, h) {
    const calls = [];
    const c = { fillStyle: '',
        fillRect: function(x, y, ww, hh) { calls.push([x, y, ww, hh, this.fillStyle]); } };
    R.bake_meadow_field(c, R.make_rng(seed), x0, y0, w, h);
    return calls;
}

test('meadow: bake_meadow_field — golden pin at the real title geometry (byte-identical bake)', () => {
    const calls = bake_meadow(R.MEADOW_SEED, 0, R.SKY_H, R.RENDER_W, R.RENDER_H - R.SKY_H);
    assertEqual(calls.length, GOLDEN.meadow_title_marks, 'mark count pinned');
    assertEqual(hash_str(JSON.stringify(calls)), GOLDEN.meadow_title, 'meadow bake byte-identical (golden)');
});

test('meadow: bake_grass_field — golden pin (the fbm field stays byte-identical)', () => {
    const calls = [];
    const c = { fillStyle: '', fillRect: function(x, y, w, h) { calls.push([x, y, w, h, this.fillStyle]); } };
    R.bake_grass_field(c, R.make_rng(42 ^ 0x6a55), 0, 0, 128, 96);
    assertEqual(hash_str(JSON.stringify(calls)), GOLDEN.grass_field, 'grass field bake byte-identical (golden)');
});

test('meadow: bake_meadow_field — deterministic, inside the region, on-palette', () => {
    const X0 = 10, Y0 = 20, W = 137, H = 91; // w not a multiple of any cell
    const a = bake_meadow(42, X0, Y0, W, H);
    assertEqual(JSON.stringify(a), JSON.stringify(bake_meadow(42, X0, Y0, W, H)),
        'same seed -> identical bake');
    assertTrue(JSON.stringify(a) !== JSON.stringify(bake_meadow(43, X0, Y0, W, H)),
        'different seed -> different bake');
    const tones = {};
    EXPECTED_MEADOW_TONES.forEach(t => { tones[t] = true; });
    for (const m of a) {
        assertTrue(m[0] >= X0 && m[0] + m[2] <= X0 + W, 'x inside the region: ' + m);
        assertTrue(m[1] >= Y0 && m[1] + m[3] <= Y0 + H, 'y inside the region: ' + m);
        assertTrue(m[2] >= 1 && m[3] >= 1, 'positive size: ' + m);
        assertTrue(tones[m[4]], 'on-palette tone: ' + m);
    }
});

test('meadow: bake_meadow_field — vertical blades over a dithered gradient base', () => {
    const X0 = 0, Y0 = 0, W = 200, H = 120;
    const calls = bake_meadow(7, X0, Y0, W, H);
    // the gradient's first row is solid haze, the last row reaches the
    // nearest shade tone (atmospheric perspective, farthest -> nearest)
    assertDeepEqual(calls[0], [X0, Y0, W, 1, R.MEADOW_HAZE],
        'top row = solid haze tone');
    assertTrue(calls.some(m => m[1] === Y0 + H - 1 && m[3] === 1 && m[4] === R.GRASS_SHADE),
        'bottom row reaches the nearest shade tone');
    // every tall mark is a 1px blade column (the base gradient is 1px-tall
    // row runs; ground-gap dashes are 1px tall too)
    for (const m of calls) {
        if (m[3] >= 2) {
            assertEqual(m[2], 1, 'tall marks are vertical blade columns: ' + m);
        }
    }
    // the base gradient actually dithers between ladder tones mid-field
    const midTones = {};
    for (const m of calls) {
        if (m[3] === 1 && m[1] > Y0 + H / 3 && m[1] < Y0 + 2 * H / 3 && m[2] > 1) {
            midTones[m[4]] = true;
        }
    }
    assertTrue(Object.keys(midTones).length >= 2,
        'mid-field base dithers between adjacent ladder tones');
});

test('meadow: bake_meadow_field — perspective: blades grow toward the bottom', () => {
    const X0 = 0, Y0 = 0, W = 544, H = 352; // the real title geometry
    const calls = bake_meadow(11, X0, Y0, W, H);
    // blade marks = tall 1px columns; bucket by their BOTTOM row (the root)
    // and compare the outer quarters (farthest vs nearest depth)
    const quarter = H / 4;
    let topN = 0, topSum = 0, botN = 0, botSum = 0;
    for (const m of calls) {
        if (m[2] !== 1 || m[3] < 2) { continue; }
        const bottom = m[1] + m[3] - 1;
        if (bottom < quarter) { topN++; topSum += m[3]; }
        else if (bottom >= 3 * quarter) { botN++; botSum += m[3]; }
    }
    assertTrue(topN > 100 && botN > 100, 'blades in both quarters (' + topN + '/' + botN + ')');
    const topMean = topSum / topN, botMean = botSum / botN;
    assertTrue(botMean >= 2 * topMean,
        'nearest-quarter blades at least 2x taller (far ' + topMean.toFixed(2) +
        ' vs near ' + botMean.toFixed(2) + ')');
});

test('meadow: bake_meadow_field — lush density on the full title field', () => {
    const calls = bake_meadow(11, 0, 32, 544, 352);
    const blades = calls.filter(m => m[2] === 1 && m[3] >= 2).length;
    assertTrue(blades > 12000, 'thousands of blades (' + blades + ')');
    assertTrue(calls.length > 20000, 'dense overall (' + calls.length + ' marks)');
});

test('meadow: emit_tone_row — equal-tone runs merged, toneAt called in order', () => {
    const calls = [];
    const c = { fillStyle: '', fillRect: function(x, y, w, h) { calls.push([x, y, w, h, this.fillStyle]); } };
    const seen = [];
    R.emit_tone_row(c, 10, 5, 6, function(x) {
        seen.push(x);
        return x < 2 ? '#aaaaaa' : (x < 4 ? '#bbbbbb' : '#aaaaaa');
    });
    assertDeepEqual(seen, [0, 1, 2, 3, 4, 5], 'toneAt called once per pixel, in order');
    assertDeepEqual(calls, [
        [10, 5, 2, 1, '#aaaaaa'], [12, 5, 2, 1, '#bbbbbb'], [14, 5, 2, 1, '#aaaaaa']
    ], 'equal-tone runs merged into single fillRects');
    // degenerate width: no pixels, no toneAt calls, no marks
    const calls2 = [];
    const c2 = { fillStyle: '', fillRect: function(x, y, w, h) { calls2.push([x, y, w, h, this.fillStyle]); } };
    let n = 0;
    R.emit_tone_row(c2, 0, 0, 0, function(x) { n++; return '#aaaaaa'; });
    assertEqual(n, 0, 'w=0: toneAt never called');
    assertEqual(calls2.length, 0, 'w=0: no marks');
});

test('meadow: meadow_blade — plain, thick, lean, tips and region clamping', () => {
    const REGION = { x0: 0, y0: 0, w: 544, h: 384 };
    function blade_calls(blade, seed) {
        const calls = [];
        const c = { fillStyle: '', fillRect: function(x, y, w, h) { calls.push([x, y, w, h, this.fillStyle]); } };
        R.meadow_blade(c, R.make_rng(seed === undefined ? 1 : seed), blade, REGION);
        return calls;
    }
    // plain blade + sun-caught tip (hh >= 3)
    assertDeepEqual(blade_calls({ x: 50, baseY: 100, bh: 6, tone: '#5cb544', tip: '#85d561', thick: false, lean: 0 }),
        [[50, 95, 1, 6, '#5cb544'], [50, 95, 1, 1, '#85d561']],
        'plain blade rooted at baseY + tip pixel on top');
    // no tip for short blades (hh < 3)
    assertDeepEqual(blade_calls({ x: 50, baseY: 100, bh: 2, tone: '#5cb544', tip: '#85d561', thick: false, lean: 0 }),
        [[50, 99, 1, 2, '#5cb544']],
        'short blade: no tip pixel');
    // thick: a second, shorter column rooted at the same baseY
    const thick = blade_calls({ x: 50, baseY: 100, bh: 6, tone: '#5cb544', tip: null, thick: true, lean: 0 }, 7);
    assertEqual(thick.length, 2, 'two columns');
    assertDeepEqual(thick[0], [50, 95, 1, 6, '#5cb544'], 'first column full height');
    assertEqual(thick[1][0], 51, 'second column one px right');
    assertEqual(thick[1][1] + thick[1][3] - 1, 100, 'second column rooted at baseY');
    assertTrue(thick[1][3] >= 1 && thick[1][3] < 6, 'second column shorter: ' + thick[1]);
    // lean: body below + the top 2 px shifted sideways
    assertDeepEqual(blade_calls({ x: 50, baseY: 100, bh: 6, tone: '#5cb544', tip: null, thick: false, lean: 1 }),
        [[50, 97, 1, 4, '#5cb544'], [51, 95, 1, 2, '#5cb544']],
        'leaning tip + body below');
    // edge clamping: the thick second column is dropped past the region,
    // the lean tip clamps back inside
    assertDeepEqual(blade_calls({ x: 543, baseY: 100, bh: 6, tone: '#5cb544', tip: null, thick: true, lean: 1 }),
        [[543, 97, 1, 4, '#5cb544'], [543, 95, 1, 2, '#5cb544']],
        'right-edge clamping (second column dropped, tip clamped)');
    // top clamping: a tall blade rooted near y0 is cut at the region top
    assertDeepEqual(blade_calls({ x: 50, baseY: 2, bh: 10, tone: '#5cb544', tip: null, thick: false, lean: 0 }),
        [[50, 0, 1, 3, '#5cb544']],
        'top clamped to the region');
    // rooted above the region: no mark at all
    assertDeepEqual(blade_calls({ x: 50, baseY: -5, bh: 3, tone: '#5cb544', tip: null, thick: false, lean: 0 }),
        [], 'rooted above the region: no mark');
});
