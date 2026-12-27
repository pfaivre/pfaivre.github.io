
const H = new Function('read_src', 'mjsToClassic', read_src('tests/test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src, mjsToClassic);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src, mjsToClassic);

// compute_ui_layout() reads renderer.ui_frame (the safe frame), not
// viewW/viewH — since the full-bleed frame change. recording_canvas() has no
// getBoundingClientRect, so the constructor's resize() falls back to a
// 544x384 frame; poking ONLY viewW/viewH left every layout computed for
// 544x384 while the test claimed another viewport (the suite stayed green
// because the assertions are scale-agnostic relations — found in review).
// Poke BOTH. compute_intro_transform() still reads viewW/viewH, so setting
// both keeps every consumer correct. The zoom follows the frame like in
// production (resize derives it from the same frame) — set r.isTouch BEFORE
// poking to get the touch minimum scale.
function poke_viewport(r, w, h) {
    r.viewW = w; r.viewH = h;
    r.ui_frame = { x: 0, y: 0, w: w, h: h };
    r.zoom = r.compute_ui_scale(w, h);
    return r;
}

const FRAMES = E.SPRITES;

// deterministic scripted rng: cycles through the given values
function seq_rng(values) {
    let i = 0;
    return function() { const v = values[i % values.length]; i++; return v; };
}

function advance(r, ms, rng) {
    let t = 0;
    while (t < ms) { const dt = Math.min(16, ms - t); r.update_intro_stroll(dt, rng); t += dt; }
}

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

const GOLDEN = {
    water_nomap_bg: -1509415603, water_nomap_glints: 1125827575, water_nomap_clouds: 1055168682,
    water_map_bg: -1781812800, water_map_glints: 1747000345, water_map_clouds: 324285368,
    meadow_title: 136458535, meadow_title_marks: 104688,
    grass_field: 130725164,
    intro_nomap_clouds: -1482478421
};

// Record the sprite/shadow draws of a renderer (shared by the intro renderer
// helpers).
function record_draws(r) {
    r.drawn = [];
    r.shadows = [];
    r.sprite = function(name, dx, dy, dw, dh) { r.drawn.push([name, dx, dy, dw, dh]); };
    r.ground_shadow = function(ctx, cx, cy, rx, ry, alpha) {
        r.shadows.push([cx, cy, rx, ry, alpha]);
    };
    return r;
}

function intro_renderer() {
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    r.atlas = { fakeAtlas: true };
    return record_draws(r);
}

function menu_bg(screenName, mapSeed) {
    const r = new R.Renderer(recording_canvas());
    r.menu_bg = true;
    r.screen_name = screenName;
    if (mapSeed !== undefined) { r.map = { seed: mapSeed }; }
    r.build_bg();
    return r;
}

// The cache state of the background kind the renderer's screen draws.
function bg_state(r) { return r.bgCache[r.active_bg_kind()]; }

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
    const rng = seq_rng([0.5, 0.9, 0]);
    r.update_intro_stroll(16, rng);
    const st = r.introToudou;
    assertTrue(!!st, 'state created on the first update');
    assertEqual(st.x, R.INTRO_CENTER_X, 'starts at the center');
    assertEqual(st.mode, 'pause', 'starts paused');
    assertEqual(st.phaseDur, R.INTRO_PAUSE_MS, 'initial pause uses the base duration');
    assertEqual(st.phaseT, 16, 'the first update applies its dt (no dropped clock)');
    advance(r, R.INTRO_PAUSE_MS - 16, rng);
    assertEqual(st.mode, 'walk', 'burst starts after the pause');
    assertEqual(st.phaseT, 0, 'exact boundary: no overshoot to carry');
    assertEqual(st.stepsLeft, 3, 'burst length rolled from the rng (2..4)');
    assertEqual(st.dir, 1, 'no turn flip (rng 0.9 >= turn chance)');
    assertEqual(st.stepFrom, R.INTRO_CENTER_X, 'first step starts from the center');
    assertEqual(st.stepTo, R.INTRO_CENTER_X + R.INTRO_STEP_PX, 'first step target one STEP_PX right');
    advance(r, R.INTRO_STEP_MS / 2, rng);
    assertEqual(st.hop, R.INTRO_HOP_PX, 'hop arc at its peak mid-step');
    assertEqual(st.x, R.INTRO_CENTER_X + R.INTRO_STEP_PX / 2, 'x eased to the step midpoint');
    advance(r, R.INTRO_STEP_MS * 3 - R.INTRO_STEP_MS / 2, rng);
    assertEqual(st.mode, 'pause', 'back to pause when the burst is spent');
    assertEqual(st.x, R.INTRO_CENTER_X + 3 * R.INTRO_STEP_PX, 'three full steps landed');
    assertEqual(st.hop, 0, 'no hop while paused');
    assertEqual(st.phaseDur, R.INTRO_PAUSE_MS, 'pause duration rolled from the rng (0 -> base)');
});

test('intro: update_intro_stroll — phase overshoot is CARRIED, not dropped (non-multiple frames)', () => {
    const r = new R.Renderer(recording_canvas());
    const rng = seq_rng([0, 0.9, 0.02, 0, 0.9, 0]);
    r.update_intro_stroll(0, rng);
    const st = r.introToudou;
    for (let i = 0; i < 13; i++) { r.update_intro_stroll(100, rng); }
    assertEqual(st.mode, 'walk', 'burst starts at exactly 1300 ms in 100 ms frames');
    assertEqual(st.phaseT, 0, 'no overshoot on an exact boundary');
    assertEqual(st.stepsLeft, 2, 'burst length rolled (0 -> 2 steps)');
    r.update_intro_stroll(100, rng);
    r.update_intro_stroll(100, rng);
    r.update_intro_stroll(100, rng);
    assertEqual(st.mode, 'walk', 'still walking at 300 ms');
    assertEqual(st.phaseT, 300, 'clock at 300 of 340');
    r.update_intro_stroll(100, rng);
    assertEqual(st.phaseT, 60, 'the 60 ms overshoot is carried into the next step');
    assertEqual(st.mode, 'walk', 'second step already running');
    assertEqual(st.stepsLeft, 1, 'one step left in the burst');
    assertTrue(st.x > R.INTRO_CENTER_X + R.INTRO_STEP_PX && st.x < R.INTRO_CENTER_X + 2 * R.INTRO_STEP_PX,
        'x already eased into the carried step (x=' + st.x + ')');
    r.update_intro_stroll(280, rng);
    assertEqual(st.mode, 'pause', 'burst spent -> pause');
    assertEqual(st.phaseDur, 1330, 'pause duration rolled (0.02 -> 1300 + 30)');
    assertEqual(st.phaseT, 0, 'exact landing: no overshoot');
    for (let i = 0; i < 13; i++) { r.update_intro_stroll(100, rng); }
    assertEqual(st.mode, 'pause', 'still paused at 1300 of 1330');
    r.update_intro_stroll(100, rng);
    assertEqual(st.mode, 'walk', 'new burst starts during the 14th frame');
    assertEqual(st.phaseT, 70, 'the 70 ms overshoot is carried into the new burst');
});

test('intro: update_intro_stroll — long run stays on the meadow and keeps cycling', () => {
    const r = new R.Renderer(recording_canvas());
    const rng = R.make_rng(42);
    r.update_intro_stroll(16, rng);
    const st = r.introToudou;
    let pauses = 0, bursts = 0, wasPause = true;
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
    r.frame(0);
    const st = r.introToudou;
    assertTrue(!!st, 'state created on the first frame');
    assertEqual(st.phaseT, 0, 'dt 0 on the first frame');
    r.frame(100);
    assertEqual(st.phaseT, 100, 'one update per frame, dt from the frame clock');
    r.draw(16); r.draw(16); r.draw(16); // extra draws must NOT advance the stroll
    assertEqual(st.phaseT, 100, 'draw() is presentational — no stroll advance');
    r.frame(200);
    assertEqual(st.phaseT, 200, 'the next frame advances again');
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
    r.elapsed = 1000;
    r.draw_intro_toudou(r.ctx);
    assertEqual(r.drawn[0][0], 'toudou-idle', 'standing invariant: motion collapses to the first frame');
});

test('intro: draw_intro_toudou — mid-step: settled hop frame, arc lift, shrinking shadow', () => {
    const r = intro_renderer();
    r.elapsed = 0;
    const rng = seq_rng([0, 0.9]);
    r.update_intro_stroll(0, rng);
    advance(r, R.INTRO_PAUSE_MS, rng);
    advance(r, R.INTRO_STEP_MS / 2, rng);
    r.draw_intro_toudou(r.ctx);
    assertEqual(r.drawn[0][0], 'toudou-air-right-f3', 'hop cycle frame at mid-step (settled by update)');
    assertDeepEqual(r.drawn[0].slice(1),
        [R.INTRO_CENTER_X + 10 - 24, R.INTRO_GROUND_Y - R.INTRO_HOP_PX - 48, 48, 48],
        'sprite lifted by the hop arc, feet off the ground');
    assertDeepEqual(r.shadows[0], [R.INTRO_CENTER_X + 10, R.INTRO_GROUND_Y - 2, 12, 5, 0.5],
        'shadow on the ground, shrunk + faded at full hop');
    const r2 = intro_renderer();
    r2.elapsed = 0;
    const rng2 = seq_rng([0, 0.1]);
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
    advance(r, R.INTRO_PAUSE_MS + R.INTRO_STEP_MS / 2, rng);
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
    assertEqual(bg_state(menu_bg('intro')).glints.length, 0, 'intro -> meadow (no glints)');
    assertTrue(bg_state(menu_bg('levels')).glints.length > 0, 'levels -> water');
    assertTrue(bg_state(menu_bg('shop')).glints.length > 0, 'shop -> water');
    assertTrue(bg_state(menu_bg('help')).glints.length > 0, 'help -> water');
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'game';
    r.map = { seed: 42, w: 15, h: 10 };
    r.build_bg();
    assertEqual(bg_state(r).clouds.length, 0, 'game + map -> island bg (no clouds)');
    assertTrue(bg_state(r).glints.length > 0, 'island bg keeps its water glints');
});

test('intro: per-kind background caches — alternating screens never rebake a fresh kind', () => {
    const r = new R.Renderer(recording_canvas());
    r.map = { seed: 42, w: 15, h: 10 };   // fixed map: menu keys stay stable
    // A rebake always creates a fresh canvas (document.createElement in the
    // builder), so canvas identity is the rebake probe.
    r.menu_bg = true;
    r.screen_name = 'levels'; r.build_bg();
    const menuCanvas = r.bgCache.menu.canvas;
    r.screen_name = 'intro'; r.build_bg();
    const introCanvas = r.bgCache.intro.canvas;
    assertTrue(!!menuCanvas && !!introCanvas && menuCanvas !== introCanvas,
        'both kinds baked their own canvas');

    // title <-> levels alternation (the Escape policy reaches both ways)
    r.screen_name = 'levels'; r.build_bg();
    assertEqual(r.bgCache.menu.canvas, menuCanvas, 'menu canvas kept across the alternation');
    r.screen_name = 'intro'; r.build_bg();
    assertEqual(r.bgCache.intro.canvas, introCanvas, 'meadow canvas kept across the alternation');

    // game visit: the island bakes once, and a repeated build with the same
    // map hits the per-kind key guard instead of rebaking
    r.menu_bg = false;
    r.screen_name = 'game';
    r.build_bg();
    const islandCanvas = r.bgCache.island.canvas;
    assertTrue(!!islandCanvas, 'the island baked');
    r.build_bg();
    assertEqual(r.bgCache.island.canvas, islandCanvas, 'same map -> same island canvas (key guard)');
    r.menu_bg = true;
    r.screen_name = 'levels'; r.build_bg();
    assertEqual(r.bgCache.menu.canvas, menuCanvas, 'menu cache survives a game visit (same map seed)');
    r.menu_bg = false;
    r.screen_name = 'game'; r.build_bg();
    assertEqual(r.bgCache.island.canvas, islandCanvas, 'island cache survives a menu visit');

    // A real input change still rebakes only its own kind.
    r.menu_bg = true;
    r.screen_name = 'levels';
    r.viewW = 999; r.viewH = 999; r.zoom = 3;
    r.build_bg();
    assertTrue(r.bgCache.menu.canvas !== menuCanvas, 'a viewport change rebakes the menu kind');
    assertEqual(r.bgCache.intro.canvas, introCanvas, 'the meadow cache is untouched');
    assertEqual(r.bgCache.island.canvas, islandCanvas, 'the island cache is untouched');
});

test('intro: draw paths read their own kind cache state after alternation', () => {
    const r = new R.Renderer(recording_canvas());
    r.menu_bg = true;
    r.screen_name = 'intro'; r.build_bg();
    r.screen_name = 'levels'; r.build_bg();
    const introCanvas = r.bgCache.intro.canvas, menuCanvas = r.bgCache.menu.canvas;
    assertTrue(!!introCanvas && !!menuCanvas && introCanvas !== menuCanvas,
        'both kinds keep their own canvas');
    r.draw_menu_screen(r.ctx, 16);
    const blits = r.canvas.calls.filter(c => c[0] === 'drawImage');
    assertTrue(blits.some(b => b[1] === menuCanvas), 'the menu draw blits the menu kind canvas');
    assertTrue(!blits.some(b => b[1] === introCanvas), 'the meadow is not blitted on a menu screen');
    assertEqual(r.bgCache.intro.canvas, introCanvas, 'the meadow cache is not clobbered');
});

test('intro: window drag bakes the meadow at reduced density, full density on settle', () => {
    const r = new R.Renderer(recording_canvas());
    r.menu_bg = true;
    r.screen_name = 'intro';
    r.build_bg();
    const fullCanvas = r.bgCache.intro.canvas;
    const fullCalls = JSON.stringify(fullCanvas.calls);

    // Entering a drag (consecutive resize requests) rebakes at reduced
    // density — the density is part of the intro key.
    r.resize_streak = 2;
    r.build_bg();
    const dragCanvas = r.bgCache.intro.canvas;
    const dragCalls = JSON.stringify(dragCanvas.calls);
    assertTrue(dragCanvas !== fullCanvas, 'entering a drag rebakes (density is part of the key)');
    assertTrue(dragCalls !== fullCalls, 'the reduced bake differs from the full bake');
    assertTrue(dragCanvas.calls.length < fullCanvas.calls.length,
        'the reduced bake emits fewer marks (' + dragCanvas.calls.length + ' < ' + fullCanvas.calls.length + ')');

    // Deterministic per inputs: a fresh renderer at the same streak bakes the
    // same reduced meadow.
    const r2 = new R.Renderer(recording_canvas());
    r2.menu_bg = true; r2.screen_name = 'intro'; r2.resize_streak = 2;
    r2.build_bg();
    assertEqual(JSON.stringify(r2.bgCache.intro.canvas.calls), dragCalls,
        'the reduced bake is deterministic per inputs');

    // One-off resize (streak 1) keeps the full-density bake.
    const r3 = new R.Renderer(recording_canvas());
    r3.menu_bg = true; r3.screen_name = 'intro'; r3.resize_streak = 1;
    r3.build_bg();
    assertEqual(JSON.stringify(r3.bgCache.intro.canvas.calls), fullCalls,
        'a one-off resize (streak 1) bakes at full density');

    // Settle: the first quiet frame rebakes at full density, byte-identical
    // to the original full bake.
    r.resize_streak = 0;
    r.build_bg();
    assertEqual(JSON.stringify(r.bgCache.intro.canvas.calls), fullCalls,
        'the settle rebake restores the byte-identical full-density meadow');
});

test('intro: build_bg meadow — sky strip kept, hazed hills clipped, NO horizon line, meadow below', () => {
    const r = menu_bg('intro');
    assertEqual(bg_state(r).glints.length, 0, 'no water glints on the meadow');
    assertEqual(bg_state(r).clouds.length, 4, 'the clouds keep drifting in the sky strip');
    const calls = bg_state(r).canvas.calls;
    const has = function(pred) { return calls.some(pred); };
    assertTrue(has(c => c[0] === 'fillRect' && c[5] === '#6ec1f0' && c[1] === 0 && c[2] === 0),
        'sky band baked');
    assertTrue(has(c => c[0] === 'fillRect' && c[5] === R.MEADOW_HILL_A && c[2] < R.SKY_H),
        'hazed hills baked above the horizon');
    for (const c of calls) {
        if (c[0] === 'fillRect' && c[2] === R.SKY_H - 1) {
            assertEqual(c[3], 1, 'no wide mark on the horizon row: ' + c);
        }
    }
    for (const c of calls) {
        if (c[0] !== 'fillRect') { continue; }
        if (c[5] === R.MEADOW_HILL_A || c[5] === R.MEADOW_HILL_B) {
            assertTrue(c[2] >= 0 && c[2] + c[4] <= R.SKY_H, 'hill mark clipped to the sky: ' + c);
        }
    }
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
        const st = bg_state(r);
        return JSON.stringify(st.canvas.calls) + '|' + JSON.stringify(st.clouds) + '|' + JSON.stringify(st.glints);
    }
    assertEqual(bake(false), bake(true),
        'meadow + clouds + glints identical whatever the last map');
    const r = menu_bg('intro');
    assertEqual(hash_str(JSON.stringify(bg_state(r).clouds)), GOLDEN.intro_nomap_clouds,
        'no-map title clouds unchanged by the fix (golden)');
});

test('intro: canonical water bake — golden pin via the pure baker (byte-identical)', () => {
    // The canonical 544x384 bake is pinned through the pure exported baker
    // (bake_canonical_water_bg): menu screens no longer run it, so the pin
    // must not require a dead production canvas (thermos review split).
    const b1 = R.bake_canonical_water_bg(0x51ab1e);
    assertEqual(hash_str(JSON.stringify(b1.canvas.calls)), GOLDEN.water_nomap_bg, 'water bg calls golden (no map)');
    const b2 = R.bake_canonical_water_bg((999 >>> 0) ^ 0x9e3779b9);
    assertEqual(hash_str(JSON.stringify(b2.canvas.calls)), GOLDEN.water_map_bg, 'water bg calls golden (map seed 999)');
    assertTrue(b1.canvas.calls.some(c => c[0] === 'fillRect' && c[5] === '#2f6ea8' && c[2] === R.SKY_H - 1),
        'blue horizon line kept on the water bake');
});

test('intro: water menus — glints and clouds golden (menu screens)', () => {
    // Menu screens bake only the viewport menuBg plus glints and clouds.
    // Glints keep their historical rng sequence (byte-identical); clouds
    // drift on a dedicated stream since the split (goldens re-based).
    const r = menu_bg('levels');
    const st = bg_state(r);
    assertEqual(hash_str(JSON.stringify(st.glints)), GOLDEN.water_nomap_glints, 'water glints golden (no map)');
    assertEqual(hash_str(JSON.stringify(st.clouds)), GOLDEN.water_nomap_clouds, 'water clouds golden (no map)');
    const r2 = menu_bg('levels', 999);
    const st2 = bg_state(r2);
    assertEqual(hash_str(JSON.stringify(st2.glints)), GOLDEN.water_map_glints, 'water glints golden (map seed 999)');
    assertEqual(hash_str(JSON.stringify(st2.clouds)), GOLDEN.water_map_clouds, 'water clouds golden (map seed 999)');
    assertTrue(st.glints.length > 0, 'water menus keep their sun glints');
    assertTrue(!!st.canvas, 'menu screens bake the viewport menuBg');
    assertEqual(r.bgCache.gamewater.canvas, null, 'menu screens no longer bake the canonical bg');
    assertEqual(r.bgCache.island.canvas, null, 'menu screens bake no island either');
});

test('intro: bake_sky_strip — water defaults keep the historical below-horizon spill', () => {
    const calls = [];
    const c = { fillStyle: '', fillRect: function(x, y, w, h) { calls.push([x, y, w, h, this.fillStyle]); } };
    R.bake_sky_strip(c, '#2f6ea8');
    assertDeepEqual(calls[0], [0, 0, R.RENDER_W, 11, '#6ec1f0'], 'sky band 1');
    assertDeepEqual(calls[1], [0, 11, R.RENDER_W, 10, '#9fdcf9'], 'sky band 2');
    assertDeepEqual(calls[2], [0, 21, R.RENDER_W, R.SKY_H - 21, '#cfefff'], 'sky band 3');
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
    const spillCalls = [];
    const c2 = { fillStyle: '', fillRect: function(x, y, w, h) { spillCalls.push([x, y, w, h, this.fillStyle]); } };
    R.bake_sky_strip(c2, null, R.MEADOW_HILL_A, R.MEADOW_HILL_B, true);
    assertDeepEqual(calls, spillCalls.filter(m => m[3] >= 1),
        'clipped bake == spill bake minus the spilled columns');
});

test('intro: fake DOM save/restore stacks the ctx.filter state', () => {
    const canvas = recording_canvas();
    const r = new R.Renderer(canvas);
    r.ctx.filter = 'blur(2px)';
    r.ctx.save();
    r.ctx.filter = 'blur(5px)';
    r.ctx.restore();
    assertEqual(r.ctx.filter, 'blur(2px)', 'restore brings the filter back');
});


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
    const X0 = 10, Y0 = 20, W = 137, H = 91;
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
    assertDeepEqual(calls[0], [X0, Y0, W, 1, R.MEADOW_HAZE],
        'top row = solid haze tone');
    assertTrue(calls.some(m => m[1] === Y0 + H - 1 && m[3] === 1 && m[4] === R.GRASS_SHADE),
        'bottom row reaches the nearest shade tone');
    for (const m of calls) {
        if (m[3] >= 2) {
            assertEqual(m[2], 1, 'tall marks are vertical blade columns: ' + m);
        }
    }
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
    const X0 = 0, Y0 = 0, W = 544, H = 352;
    const calls = bake_meadow(11, X0, Y0, W, H);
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
    assertDeepEqual(blade_calls({ x: 50, baseY: 100, bh: 6, tone: '#5cb544', tip: '#85d561', thick: false, lean: 0 }),
        [[50, 95, 1, 6, '#5cb544'], [50, 95, 1, 1, '#85d561']],
        'plain blade rooted at baseY + tip pixel on top');
    assertDeepEqual(blade_calls({ x: 50, baseY: 100, bh: 2, tone: '#5cb544', tip: '#85d561', thick: false, lean: 0 }),
        [[50, 99, 1, 2, '#5cb544']],
        'short blade: no tip pixel');
    const thick = blade_calls({ x: 50, baseY: 100, bh: 6, tone: '#5cb544', tip: null, thick: true, lean: 0 }, 7);
    assertEqual(thick.length, 2, 'two columns');
    assertDeepEqual(thick[0], [50, 95, 1, 6, '#5cb544'], 'first column full height');
    assertEqual(thick[1][0], 51, 'second column one px right');
    assertEqual(thick[1][1] + thick[1][3] - 1, 100, 'second column rooted at baseY');
    assertTrue(thick[1][3] >= 1 && thick[1][3] < 6, 'second column shorter: ' + thick[1]);
    assertDeepEqual(blade_calls({ x: 50, baseY: 100, bh: 6, tone: '#5cb544', tip: null, thick: false, lean: 1 }),
        [[50, 97, 1, 4, '#5cb544'], [51, 95, 1, 2, '#5cb544']],
        'leaning tip + body below');
    assertDeepEqual(blade_calls({ x: 543, baseY: 100, bh: 6, tone: '#5cb544', tip: null, thick: true, lean: 1 }),
        [[543, 97, 1, 4, '#5cb544'], [543, 95, 1, 2, '#5cb544']],
        'right-edge clamping (second column dropped, tip clamped)');
    assertDeepEqual(blade_calls({ x: 50, baseY: 2, bh: 10, tone: '#5cb544', tip: null, thick: false, lean: 0 }),
        [[50, 0, 1, 3, '#5cb544']],
        'top clamped to the region');
    assertDeepEqual(blade_calls({ x: 50, baseY: -5, bh: 3, tone: '#5cb544', tip: null, thick: false, lean: 0 }),
        [], 'rooted above the region: no mark');
});

function approx(actual, expected, msg) {
    assertTrue(Math.abs(actual - expected) < 1e-6,
        (msg || 'approx') + ': expected ' + expected + ', got ' + actual);
}

// A title-screen renderer with the sprite/shadow draws recorded, the meadow
// background baked, and an arbitrary viewport. `touch` sets the coarse-pointer
// flag BEFORE poking so the zoom derives with the touch minimum scale.
function intro_screen_renderer(w, h, touch) {
    const r = record_draws(menu_bg('intro'));
    if (touch) { r.isTouch = true; }
    poke_viewport(r, w, h);
    r.frames = FRAMES;
    r.atlas = { fakeAtlas: true };
    r.elapsed = 0;
    return r;
}

test('intro: compute_intro_transform — integer scale, covers every viewport, ground line always visible, Toudou centered', () => {
    const viewports = [[544, 384], [1280, 720], [1920, 1080], [2560, 1080], [3440, 1440],
        [2560, 800], [3840, 1080], [390, 844], [320, 568], [844, 390], [932, 280], [844, 250],
        [568, 320], [480, 320], [500, 500], [1024, 768], [2760, 200], [5120, 1440]];
    for (const vp of viewports) {
        const w = vp[0], h = vp[1];
        const tag = w + 'x' + h;
        const r = new R.Renderer(recording_canvas());
        poke_viewport(r, w, h);
        const t = r.compute_intro_transform();
        assertTrue(Number.isInteger(t.scale) && t.scale >= 1, 'integer scale ' + tag);
        assertTrue(t.scaledW >= w - 1e-9 && t.scaledH >= h - 1e-9, 'covers the viewport ' + tag);
        assertEqual(t.offsetX % t.scale, 0, 'offsetX on the pixel grid ' + tag);
        assertEqual(t.offsetY % t.scale, 0, 'offsetY on the pixel grid ' + tag);
        // the visible world rect stays inside the bake
        const vx0 = -t.offsetX / t.scale, vx1 = (w - t.offsetX) / t.scale;
        const vy0 = -t.offsetY / t.scale, vy1 = (h - t.offsetY) / t.scale;
        assertTrue(vx0 >= t.bakeX0 - 1e-9 && vx1 <= t.bakeX0 + t.bakeW + 1e-9,
            'visible x inside the bake ' + tag);
        assertTrue(vy0 >= -1e-9 && vy1 <= t.bakeH + 1e-9, 'visible y inside the bake ' + tag);
        // Toudou's world x centered in the viewport (within one scale step:
        // world-rounding + the ceil of the visible world size)
        const toudouCss = t.offsetX + R.INTRO_CENTER_X * t.scale;
        assertTrue(Math.abs(toudouCss - w / 2) <= t.scale + 1e-9, 'Toudou centered ' + tag);
        // the ground line is visible on EVERY aspect ratio (Toudou never
        // walks off-screen), and the shift is the smallest possible:
        // top-anchored whenever the ground line allows (full drifting sky),
        // ground line at the bottom edge (within one scale step) when forced.
        const groundY = t.offsetY + R.INTRO_GROUND_Y * t.scale;
        assertTrue(groundY >= -1e-9 && groundY <= h + 1e-9, 'ground line visible ' + tag);
        if (Math.floor(h / t.scale) >= R.INTRO_GROUND_Y) {
            approx(t.offsetY, 0, 'top-anchored (full sky) ' + tag);
            approx(vy0, 0, 'full sky strip visible ' + tag);
        } else {
            approx(groundY, Math.floor(h / t.scale) * t.scale,
                'shifted: ground line at the bottom edge ' + tag);
        }
    }
});

test('intro: compute_intro_transform — exact pins on representative viewports', () => {
    const desk = new R.Renderer(recording_canvas());
    poke_viewport(desk, 1280, 720);          // S = floor(min(2.35, 1.875)) = 1
    const td = desk.compute_intro_transform();
    assertEqual(td.scale, 1, 'desktop 1280x720: S = 1');
    assertEqual(td.offsetX, 368, 'desktop: Toudou centered (round(640 - 272))');
    assertEqual(td.offsetY, 0, 'desktop: top-anchored, full sky');
    assertEqual(td.bakeW, 1280, 'desktop: bake = visible world width');
    assertEqual(td.bakeH, 720, 'desktop: bake = visible world height');
    assertEqual(td.bakeX0, -368, 'desktop: bake starts at the visible left edge');

    const port = new R.Renderer(recording_canvas());
    poke_viewport(port, 390, 844);           // S = 1 (non-touch curve)
    const tp = port.compute_intro_transform();
    assertEqual(tp.scale, 1, 'portrait: S = 1');
    assertEqual(tp.offsetX, -77, 'portrait: Toudou centered (round(195 - 272))');
    assertEqual(tp.offsetY, 0, 'portrait: top-anchored');
    assertEqual(tp.bakeX0, 77, 'portrait: bake starts at the visible left edge');

    // touch phone: the touch minimum scale S = 2 applies
    const phone = new R.Renderer(recording_canvas());
    phone.isTouch = true;
    poke_viewport(phone, 390, 844);
    const tph = phone.compute_intro_transform();
    assertEqual(tph.scale, 2, 'touch portrait: S = 2 (touch minimum)');
    assertEqual(tph.oxWorld, -174, 'touch portrait: round(97.5 - 272) world px');
    assertEqual(tph.offsetY, 0, 'touch portrait: floor(844/2) = 422 >= 214 -> top-anchored');

    // wide AND short (touch): the shift is forced; the ground line sits at
    // the bottom edge rather than falling off it.
    const short = new R.Renderer(recording_canvas());
    short.isTouch = true;
    poke_viewport(short, 844, 250);
    const ts = short.compute_intro_transform();
    assertEqual(ts.scale, 2, 'short touch: S = 2');
    assertEqual(ts.oyWorld, Math.floor(250 / 2) - R.INTRO_GROUND_Y, 'wide-short: shifted up just enough');
    approx(ts.offsetY + R.INTRO_GROUND_Y * ts.scale, Math.floor(250 / 2) * ts.scale,
        'wide-short: ground line exactly at the bottom edge');
});

test('intro: intro_ui_metrics — scene landmarks in viewport px, derived from the real sprites', () => {
    const r = new R.Renderer(recording_canvas()); // 544x384 fallback viewport
    const m = r.intro_ui_metrics();
    approx(m.groundY, R.INTRO_GROUND_Y, 'native viewport: ground line unmoved');
    approx(m.toudouTopY, 144, 'native viewport: halo top (fallback sprite metrics)');
    approx(m.skyBottomY, R.SKY_H, 'native viewport: sky bottom unmoved');
    assertTrue(m.toudouTopY < m.groundY, 'halo top above the ground line');
    // with the real frames loaded the derivation gives the same worst case
    // (all toudou frames are 24x24, the halo 16x6 — pinned here so a sprite
    // redraw that changes them fails loudly instead of desyncing the layout)
    r.frames = FRAMES;
    approx(r.intro_toudou_top_y(), 144, 'real sprites: same halo top');
    // ...and it genuinely follows the frames, not a hardcoded constant
    r.frames = { 'toudou-idle': { w: 24, h: 30 }, 'halo': { w: 16, h: 10 } };
    approx(r.intro_toudou_top_y(), 124, 'metric follows the loaded frames');
    r.frames = FRAMES;
    poke_viewport(r, 1280, 720);
    const m2 = r.intro_ui_metrics();
    const t2 = r.compute_intro_transform();
    approx(m2.groundY, t2.offsetY + R.INTRO_GROUND_Y * t2.scale, 'groundY follows the transform');
    approx(m2.toudouTopY, t2.offsetY + 144 * t2.scale, 'toudouTopY follows the transform');
    approx(m2.skyBottomY, t2.offsetY + R.SKY_H * t2.scale, 'skyBottomY follows the transform');
});

test('intro: draw_intro_screen — full-screen meadow, no letterbox box', () => {
    const r = intro_screen_renderer(1280, 720);
    r.draw_intro_screen(r.ctx, 16);
    const calls = r.canvas.calls;
    assertTrue(!calls.some(c => c[0] === 'fillRect' && c[5] === '#000000'),
        'no black letterbox fill (the old boxed title filled the viewport black)');
    assertTrue(calls.some(c => c[0] === 'drawImage' && c[1] === bg_state(r).canvas),
        'the meadow background is blitted');
    // 1280x720 at S=1: visible world [-368, 912] (Toudou centered)
    approx(r.introVisX0, -368, 'desktop: visible world starts at the bake left edge');
    approx(r.introVisX1, 912, 'desktop: visible world ends at the bake right edge');
    const names = r.drawn.map(d => d[0]);
    assertTrue(names.indexOf('sun') >= 0, 'sun drawn');
    assertTrue(names.indexOf('toudou-idle') >= 0, 'Toudou drawn standing at elapsed 0');
    assertTrue(names.indexOf('halo') >= 0, 'halo drawn');
    assertEqual(names.filter(n => n.indexOf('cloud-') === 0).length, 4, 'the four clouds drawn');
});

test('intro: draw_intro_screen — the drifting sky stays visible on ultrawide viewports', () => {
    const r = intro_screen_renderer(2560, 1080);
    r.draw_intro_screen(r.ctx, 16);
    const t = r.compute_intro_transform();
    approx(t.offsetY, 0, 'ultrawide: top-anchored, no upward shift');
    approx(-t.offsetY / t.scale, 0, 'visible world starts at the sky top');
    const names = r.drawn.map(d => d[0]);
    assertTrue(names.indexOf('sun') >= 0, 'sun drawn');
    assertEqual(names.filter(n => n.indexOf('cloud-') === 0).length, 4, 'the four clouds drawn');
});

test('intro: draw_intro_screen — forced shift keeps the ground line at the bottom edge (short touch viewport)', () => {
    // 844x250 touch: S = 2, visible world height 125 < 214 -> the shift is
    // forced and the ground line sits exactly at the bottom edge.
    const r = intro_screen_renderer(844, 250, true);
    r.draw_intro_screen(r.ctx, 16);
    const m = r.intro_ui_metrics();
    approx(m.groundY, 250, 'ground line exactly at the bottom edge');
    assertTrue(m.toudouTopY > 0 && m.toudouTopY < m.groundY, 'Toudou fully on screen');
});

test('intro: draw_intro_screen — portrait crop exposes the visible x-range to the stroll clamp', () => {
    const r = intro_screen_renderer(390, 844);
    r.draw_intro_screen(r.ctx, 16);
    assertTrue(r.introVisX0 > 0 && r.introVisX1 < R.RENDER_W,
        'portrait: world x-range cropped on both sides');
    // 390x844 at S=1: oxWorld = round(195 - 272) = -77 -> visible [77, 467]
    approx(r.introVisX0, 77, 'portrait: visible left edge');
    approx(r.introVisX1, 467, 'portrait: visible right edge');
});

test('intro: update_intro_stroll — Toudou stays inside the visible band on a cropped portrait viewport', () => {
    const r = intro_screen_renderer(390, 844);
    r.draw_intro_screen(r.ctx, 16);
    const rng = R.make_rng(7);
    r.update_intro_stroll(16, rng);
    const st = r.introToudou;
    const minX = Math.max(R.INTRO_MIN_X, r.introVisX0 + 48);
    const maxX = Math.min(R.INTRO_MAX_X, r.introVisX1 - 48);
    assertTrue(maxX > minX, 'the visible band is wide enough to stroll in');
    for (let i = 0; i < 20000; i++) {
        r.update_intro_stroll(16, rng);
        assertTrue(st.x >= minX - 1e-9 && st.x <= maxX + 1e-9,
            'x stays in the visible band (frame ' + i + ', x=' + st.x + ')');
    }
});

// The renderer's own text measurement, injected into AGLayout.intro_screen
// exactly like ui.js does — the test drives the REAL layout code, no mirror.
function measure_from(r) {
    return {
        width: (t, s, big) => r.text_width(t, s, big),
        lineHeight: (s, big) => r.text_line_height(s, big),
        fit: (t, maxW, desired, big) => r.fit_text_scale(t, maxW, desired, big)
    };
}

test('intro: intro_screen — the real title layout keeps Jouer clear of Toudou, footer and title across viewports', () => {
    const TEXTS = { title: 'Ange gardien',
        footer: 'Hommage non officiel au jeu Ange gardien de Prizee' };
    // [w, h, uiScale] — 0 = the renderer's own (non-touch) scale; 1.5
    // simulates a touch device. Includes short landscape phones with
    // browser chrome (h ≈ 250-280), ultrawide monitors and a tiny window.
    const cases = [
        [544, 384, 0], [1024, 768, 0], [1280, 720, 0], [1920, 1080, 0],
        [2560, 1080, 0], [3440, 1440, 0], [2560, 800, 0],
        [844, 390, 0], [844, 390, 1.5], [568, 320, 1.5], [480, 320, 1.5],
        [844, 250, 1.5], [932, 280, 1.5],
        [390, 844, 0], [390, 844, 1.5], [320, 568, 0], [320, 568, 1.5],
        [280, 200, 0]
    ];
    for (const c of cases) {
        const w = c[0], h = c[1];
        const tag = w + 'x' + h + (c[2] ? '@' + c[2] : '');
        const r = new R.Renderer(recording_canvas());
        poke_viewport(r, w, h);
        r.compute_ui_layout();
        r.frames = FRAMES;
        const s = c[2] || r.uiLayout.scale;
        const m = r.intro_ui_metrics();
        const L = R.AGLayout.intro_screen(w, h, s, m, TEXTS, measure_from(r));
        const b = L.button;
        const gap = Math.round(10 * L.scale);
        assertEqual(b.x, Math.round((w - b.w) / 2), 'centered ' + tag);
        assertTrue(b.x >= 0 && b.x + b.w <= w && b.y >= 0 && b.y + b.h <= h,
            'in bounds ' + tag);
        assertTrue(b.y + b.h <= L.footer.y - gap + 1e-6, 'button clear of the footer ' + tag);
        // never cover Toudou: below his feet or above his halo — the core
        // invariant the short-viewport fallback used to violate.
        assertTrue(b.y >= m.groundY - 1e-6 || b.y + b.h <= m.toudouTopY + 1e-6,
            'button clear of Toudou ' + tag + ' (button ' + b.y + '..' + (b.y + b.h) +
            ', halo top ' + m.toudouTopY.toFixed(1) + ', ground ' + m.groundY.toFixed(1) + ')');
        // the disclaimer never covers Toudou either (when his halo is on
        // screen and the moved slot is reachable)
        const footerH = L.footer.lines.length * L.footer.lineH;
        if (m.toudouTopY > footerH + gap) {
            assertTrue(L.footer.y >= m.groundY - 1e-6 || L.footer.y + footerH <= m.toudouTopY + 1e-6,
                'footer clear of Toudou ' + tag + ' (footer ' + L.footer.y + '..' + (L.footer.y + footerH) +
                ', halo top ' + m.toudouTopY.toFixed(1) + ', ground ' + m.groundY.toFixed(1) + ')');
        }
        // every footer line fits the text column (no bled-off disclaimer)
        for (const ln of L.footer.lines) {
            assertTrue(r.text_width(ln, L.footer.scale) <= L.maxTextW + 1e-6,
                'footer line fits ' + tag);
        }
        if (h > w) {
            assertTrue(L.title.y >= Math.round(m.skyBottomY), 'title below the sky strip ' + tag);
            assertTrue(L.footer.scale >= 2, 'footer never shrinks below readable size ' + tag);
            if (r.text_width(TEXTS.footer, L.footer.scale) > L.maxTextW) {
                assertTrue(L.footer.lines.length >= 2,
                    'footer wraps onto several lines when one line would not fit ' + tag);
            }
        }
        // bottom-aligned just above the footer whenever that slot clears Toudou
        const maxY = L.footer.y - gap - b.h;
        if (maxY >= Math.round(m.groundY) + gap) {
            assertEqual(b.y, maxY, 'bottom-aligned above the footer ' + tag);
        }
    }
});

test('intro: intro_screen — the height cap shrinks the title UI on short viewports', () => {
    const TEXTS = { title: 'Ange gardien',
        footer: 'Hommage non officiel au jeu Ange gardien de Prizee' };
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    // short landscape phone with browser chrome: the raw touch scale (1.5)
    // is capped so the button fits between the title and Toudou's halo
    poke_viewport(r, 844, 250);
    r.compute_ui_layout();
    const m = r.intro_ui_metrics();
    const L = R.AGLayout.intro_screen(844, 250, 1.5, m, TEXTS, measure_from(r));
    assertTrue(L.scale < 1.5, 'effective scale capped below the raw touch scale');
    assertTrue(L.scale >= 1, 'never below 1');
    const b = L.button;
    assertTrue(b.y + b.h <= m.toudouTopY + 1e-6, 'button clear of the halo even uncapped-proof');
    assertTrue(b.y >= L.title.y + 14 * L.title.scale, 'button clear of the title text');
    // a tall viewport keeps the raw scale untouched (floor(480/240) = 2 >= 1.5)
    poke_viewport(r, 844, 480);
    r.compute_ui_layout();
    const L2 = R.AGLayout.intro_screen(844, 480, 1.5, r.intro_ui_metrics(), TEXTS, measure_from(r));
    assertEqual(L2.scale, 1.5, 'tall enough: raw scale preserved');
});

test('intro: intro_screen — the disclaimer moves above the halo when the bottom slot would cover Toudou', () => {
    const TEXTS = { title: 'Ange gardien',
        footer: 'Hommage non officiel au jeu Ange gardien de Prizee' };
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    // 844x250 phone landscape + browser chrome (touch: S = 2, forced shift):
    // the ground line sits at the bottom edge, so the bottom-anchored
    // disclaimer would run through Toudou's sprite — it moves up just above
    // his halo, under the button.
    r.isTouch = true;
    poke_viewport(r, 844, 250);
    r.compute_ui_layout();
    const m = r.intro_ui_metrics();
    const L = R.AGLayout.intro_screen(844, 250, 1.5, m, TEXTS, measure_from(r));
    const footerH = L.footer.lines.length * L.footer.lineH;
    const bottomAnchoredTop = 250 - Math.round(14 * L.scale) - footerH;
    assertTrue(bottomAnchoredTop < m.groundY && bottomAnchoredTop + footerH > m.toudouTopY,
        'precondition: the bottom slot would cover Toudou');
    assertTrue(L.footer.y < bottomAnchoredTop, 'footer moved up from the bottom slot');
    assertTrue(L.footer.y + footerH <= m.toudouTopY + 1e-6, 'footer clear of the halo');
    assertTrue(L.button.y + L.button.h <= L.footer.y - Math.round(10 * L.scale) + 1e-6,
        'button stacked above the moved footer');
    // a tall viewport keeps the disclaimer bottom-anchored
    poke_viewport(r, 1280, 720);
    r.compute_ui_layout();
    const L2 = R.AGLayout.intro_screen(1280, 720, r.uiLayout.scale, r.intro_ui_metrics(),
        TEXTS, measure_from(r));
    const footerH2 = L2.footer.lines.length * L2.footer.lineH;
    assertEqual(L2.footer.y, 720 - Math.round(14 * L2.scale) - footerH2,
        'desktop: footer stays bottom-anchored');
});

test('intro: draw_sky — clouds drift on the shared helper, frozen under reduced motion', () => {
    const cloudX = (r) => r.drawn.filter(d => d[0].indexOf('cloud-') === 0).map(d => d[1]);
    // title screen: clouds actually move with elapsed time
    const r = intro_screen_renderer(1280, 720);
    const t = r.compute_intro_transform();
    r.elapsed = 0;
    r.draw_intro_screen(r.ctx, 16);
    const at0 = cloudX(r);
    assertEqual(at0.length, 4, 'four clouds drawn');
    r.drawn = [];
    r.elapsed = 10000;
    r.draw_intro_screen(r.ctx, 16);
    const at10s = cloudX(r);
    for (let i = 0; i < at0.length; i++) {
        assertTrue(at10s[i] !== at0[i], 'cloud ' + i + ' actually moved');
        assertTrue(at10s[i] >= t.bakeX0 - 40 && at10s[i] <= t.bakeX0 + t.worldW + 40,
            'cloud ' + i + ' stays inside the wrap band');
    }
    // menu screens drift through the very same helper
    const m = record_draws(menu_bg('levels'));
    m.frames = FRAMES; m.atlas = { fakeAtlas: true };
    m.elapsed = 0;
    m.draw_menu_screen(m.ctx, 16);
    const m0 = cloudX(m);
    m.drawn = [];
    m.elapsed = 10000;
    m.draw_menu_screen(m.ctx, 16);
    const m10 = cloudX(m);
    for (let i = 0; i < m0.length; i++) {
        assertTrue(m10[i] !== m0[i], 'menu cloud ' + i + ' actually moved');
    }
    // prefers-reduced-motion: the drift clock freezes on every screen
    const rr = intro_screen_renderer(1280, 720);
    rr.reduced = true;
    rr.elapsed = 0;
    rr.draw_intro_screen(rr.ctx, 16);
    const reduced0 = cloudX(rr);
    rr.drawn = [];
    rr.elapsed = 10000;
    rr.draw_intro_screen(rr.ctx, 16);
    assertDeepEqual(cloudX(rr), reduced0, 'reduced motion: title clouds stay static');
    const rm = record_draws(menu_bg('levels'));
    rm.frames = FRAMES; rm.atlas = { fakeAtlas: true };
    rm.reduced = true;
    rm.elapsed = 0;
    rm.draw_menu_screen(rm.ctx, 16);
    const rm0 = cloudX(rm);
    rm.drawn = [];
    rm.elapsed = 10000;
    rm.draw_menu_screen(rm.ctx, 16);
    assertDeepEqual(cloudX(rm), rm0, 'reduced motion: menu clouds stay static too');
});
