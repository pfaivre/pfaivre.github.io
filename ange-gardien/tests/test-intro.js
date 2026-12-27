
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

function screen_bg(screenName, mapSeed) {
    const r = new R.Renderer(recording_canvas());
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


function approx(actual, expected, msg) {
    assertTrue(Math.abs(actual - expected) < 1e-6,
        (msg || 'approx') + ': expected ' + expected + ', got ' + actual);
}

// A title-screen renderer with the sprite/shadow draws recorded, the meadow
// background baked, and an arbitrary viewport. `touch` sets the coarse-pointer
// flag BEFORE poking so the zoom derives with the touch minimum scale.
function intro_screen_renderer(w, h, touch) {
    const r = record_draws(screen_bg('intro'));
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
    assertTrue(calls.some(c => c[0] === 'drawImage' && c[1] === r.bgCache.intro.canvas),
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

// The renderer's own text measurement, injected into AGIntroLayout.intro_screen
// exactly like ui.js does — the test drives the REAL layout code, no mirror.
// titleSprite mirrors the widget-flow wiring: the emblem's native size from
// the packed atlas data (E.SPRITES).
function measure_from(r) {
    return {
        width: (t, s, big) => r.text_width(t, s, big),
        lineHeight: (s, big) => r.text_line_height(s, big),
        fit: (t, maxW, desired, big) => r.fit_text_scale(t, maxW, desired, big),
        titleSprite: { w: FRAMES['title'].w, h: FRAMES['title'].h }
    };
}

test('intro: intro_screen — the real title layout keeps Jouer clear of Toudou, footer and title across viewports', () => {
    const TEXTS = { footer: 'Hommage non officiel au jeu Ange gardien de Prizee' };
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
        const L = R.AGIntroLayout.intro_screen(w, h, s, m, TEXTS, measure_from(r));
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
        // The emblem never covers Toudou's worst-case halo top, and never
        // bleeds past the text column (the band + width caps hold on every
        // viewport of the matrix).
        assertTrue(L.title.y + L.title.h <= m.toudouTopY + 1e-6,
            'emblem clear of Toudou ' + tag + ' (emblem bottom ' + (L.title.y + L.title.h) +
            ', halo top ' + m.toudouTopY.toFixed(1) + ')');
        assertTrue(L.title.w <= L.maxTextW + 1e-6, 'emblem fits the text column ' + tag);
        assertTrue(L.title.scale >= 1 && Number.isInteger(L.title.scale),
            'emblem scale is a positive integer ' + tag);
        // bottom-aligned just above the footer whenever that slot clears Toudou
        const maxY = L.footer.y - gap - b.h;
        if (maxY >= Math.round(m.groundY) + gap) {
            assertEqual(b.y, maxY, 'bottom-aligned above the footer ' + tag);
        }
    }
});

test('intro: intro_screen — production version line: no rect intersections on any viewport, incl. degenerate short frames', () => {
    // Regression test for the emblem no-fit path: with the PRODUCTION texts
    // (version line present), no pair of UI rects may intersect and nothing
    // may cover Toudou — on every viewport, including frames too short for
    // the full emblem+version+button stack (where the version line is
    // dropped by design rather than covered).
    const TEXTS = { footer: 'Hommage non officiel au jeu Ange gardien de Prizee',
        version: 'beta build v57' };
    const cases = [
        [544, 384, 0], [1280, 800, 0], [1920, 1080, 0], [2560, 1080, 0],
        [844, 390, 0], [844, 390, 1.5], [568, 320, 1.5], [480, 320, 1.5],
        [844, 250, 1.5], [932, 280, 1.5], [250, 200, 0], [280, 200, 0],
        [320, 240, 1.5], [390, 844, 0], [390, 844, 1.5], [320, 568, 1.5]
    ];
    let dropped = 0;
    for (const c of cases) {
        const w = c[0], h = c[1];
        const tag = w + 'x' + h + (c[2] ? '@touch' : '');
        const r = new R.Renderer(recording_canvas());
        if (c[2]) { r.isTouch = true; }
        poke_viewport(r, w, h);
        r.compute_ui_layout();
        r.frames = FRAMES;
        const s = c[2] || r.uiLayout.scale;
        const m = r.intro_ui_metrics();
        const L = R.AGIntroLayout.intro_screen(w, h, s, m, TEXTS, measure_from(r));
        const b = L.button;
        const gap = Math.round(10 * L.scale);
        if (!L.version) { dropped++; }
        // Button on-screen, clear of the footer, never covering Toudou.
        assertTrue(b.x >= 0 && b.x + b.w <= w && b.y >= 0 && b.y + b.h <= h,
            'button in bounds ' + tag);
        assertTrue(b.y + b.h <= L.footer.y - gap + 1e-6, 'button clear of footer ' + tag);
        assertTrue(b.y >= m.groundY - 1e-6 || b.y + b.h <= m.toudouTopY + 1e-6,
            'button clear of Toudou ' + tag + ' (button ' + b.y + '..' + (b.y + b.h) +
            ', halo top ' + m.toudouTopY.toFixed(1) + ', ground ' + m.groundY.toFixed(1) + ')');
        // The emblem never covers Toudou's halo band.
        assertTrue(L.title.y + L.title.h <= m.toudouTopY + 1e-6,
            'emblem clear of halo ' + tag + ' (emblem bottom ' + (L.title.y + L.title.h) +
            ', halo top ' + m.toudouTopY.toFixed(1) + ')');
        // The footer never covers Toudou either.
        const footerH = L.footer.lines.length * L.footer.lineH;
        assertTrue(L.footer.y >= m.groundY - 1e-6 || L.footer.y + footerH <= m.toudouTopY + 1e-6,
            'footer clear of Toudou ' + tag);
        // When the version line is present it sits under the emblem, clears
        // Toudou, and the button never covers it (the no-fit path drops the
        // version instead of letting the button cover it).
        if (L.version) {
            const vBottom = L.version.y + r.text_line_height(L.version.scale);
            assertTrue(L.version.y >= L.title.y + L.title.h - 1e-6,
                'version under the emblem ' + tag);
            assertTrue(vBottom <= m.toudouTopY + 1e-6,
                'version clear of halo ' + tag + ' (version bottom ' + vBottom +
                ', halo top ' + m.toudouTopY.toFixed(1) + ')');
            assertTrue(b.y >= vBottom - 1e-6,
                'button clear of version ' + tag + ' (button top ' + b.y +
                ', version bottom ' + vBottom + ')');
        }
    }
    assertTrue(dropped > 0, 'at least one degenerate frame drops the version line (exercised path)');
});

test('intro: intro_screen — the height cap shrinks the title UI on short viewports', () => {
    const TEXTS = { footer: 'Hommage non officiel au jeu Ange gardien de Prizee' };
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    // short landscape phone with browser chrome: the raw touch scale (1.5)
    // is capped so the button fits between the title and Toudou's halo
    poke_viewport(r, 844, 250);
    r.compute_ui_layout();
    const m = r.intro_ui_metrics();
    const L = R.AGIntroLayout.intro_screen(844, 250, 1.5, m, TEXTS, measure_from(r));
    assertTrue(L.scale < 1.5, 'effective scale capped below the raw touch scale');
    assertTrue(L.scale >= 1, 'never below 1');
    const b = L.button;
    assertTrue(b.y + b.h <= m.toudouTopY + 1e-6, 'button clear of the halo even uncapped-proof');
    // The emblem itself stays clear of the halo band on this viewport, and
    // the button clears the emblem (the band cap reserved its slot).
    assertTrue(L.title.y + L.title.h <= m.toudouTopY + 1e-6, 'emblem clear of the halo');
    assertTrue(b.y >= L.title.y + L.title.h, 'button clear of the emblem');
    // a tall viewport keeps the raw scale untouched (floor(480/240) = 2 >= 1.5)
    poke_viewport(r, 844, 480);
    r.compute_ui_layout();
    const L2 = R.AGIntroLayout.intro_screen(844, 480, 1.5, r.intro_ui_metrics(), TEXTS, measure_from(r));
    assertEqual(L2.scale, 1.5, 'tall enough: raw scale preserved');
});

test('intro: intro_screen — the disclaimer moves above the halo when the bottom slot would cover Toudou', () => {
    const TEXTS = { footer: 'Hommage non officiel au jeu Ange gardien de Prizee' };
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
    const L = R.AGIntroLayout.intro_screen(844, 250, 1.5, m, TEXTS, measure_from(r));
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
    const L2 = R.AGIntroLayout.intro_screen(1280, 720, r.uiLayout.scale, r.intro_ui_metrics(),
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
    const m = record_draws(screen_bg('levels'));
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
    const rm = record_draws(screen_bg('levels'));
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
