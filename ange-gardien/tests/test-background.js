
const H = new Function('read_src', 'mjsToClassic', read_src('tests/test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src, mjsToClassic);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src, mjsToClassic);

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

// A renderer on the given screen (optionally with a retained map seed) with
// its background built — the kind derives from screen_name + map alone.
function screen_bg(screenName, mapSeed) {
    const r = new R.Renderer(recording_canvas());
    r.screen_name = screenName;
    if (mapSeed !== undefined) { r.map = { seed: mapSeed }; }
    r.build_bg();
    return r;
}

// The cache state of the background kind the renderer's screen draws.
function bg_state(r) { return r.bgCache[r.active_bg_kind()]; }

test('background: build_bg derives the kind from screen_name and the map alone', () => {
    // Thermos review: the old dispatch consulted a secondary menu_bg flag
    // BEFORE the screen name, so a non-game screen with a retained map and a
    // stale flag misdispatched to the island — and the test that claimed
    // "no separate flag" set that flag itself. The kind now derives ONLY
    // from screen_name + map; these cases pin the retained-map behavior.
    assertEqual(bg_state(screen_bg('intro')).glints.length, 0, 'intro -> meadow (no glints)');
    assertTrue(bg_state(screen_bg('levels')).glints.length > 0, 'levels -> water');
    assertTrue(bg_state(screen_bg('shop')).glints.length > 0, 'shop -> water');
    assertTrue(bg_state(screen_bg('help')).glints.length > 0, 'help -> water');
    assertEqual(bg_state(screen_bg('intro', 999)).glints.length, 0,
        'intro with a retained map still draws the meadow (no island misdispatch)');
    assertTrue(bg_state(screen_bg('levels', 999)).glints.length > 0,
        'levels with a retained map still draws the menu water');
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'game';
    r.map = { seed: 42, w: 15, h: 10 };
    r.build_bg();
    assertEqual(bg_state(r).clouds.length, 0, 'game + map -> island bg (no clouds)');
    assertTrue(bg_state(r).glints.length > 0, 'island bg keeps its water glints');
    const r2 = new R.Renderer(recording_canvas());
    r2.screen_name = 'game';               // map-less game -> canonical water
    r2.build_bg();
    assertTrue(!!r2.bgCache.gamewater.canvas, 'map-less game bakes the canonical water');
    assertTrue(bg_state(r2).clouds.length > 0, 'the water backdrop keeps its clouds');
});

test('background: per-kind caches — alternating screens never rebake a fresh kind', () => {
    const r = new R.Renderer(recording_canvas());
    r.map = { seed: 42, w: 15, h: 10 };   // fixed map: menu keys stay stable
    // A rebake always creates a fresh canvas (document.createElement in the
    // builder), so canvas identity is the rebake probe.
    r.screen_name = 'levels'; r.build_bg();
    const menuCanvas = r.bgCache.menu.canvas;
    r.screen_name = 'intro'; r.build_bg();   // retained map: still the meadow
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
    r.screen_name = 'game';
    r.build_bg();
    const islandCanvas = r.bgCache.island.canvas;
    assertTrue(!!islandCanvas, 'the island baked');
    r.build_bg();
    assertEqual(r.bgCache.island.canvas, islandCanvas, 'same map -> same island canvas (key guard)');
    r.screen_name = 'levels'; r.build_bg();
    assertEqual(r.bgCache.menu.canvas, menuCanvas, 'menu cache survives a game visit (same map seed)');
    r.screen_name = 'game'; r.build_bg();
    assertEqual(r.bgCache.island.canvas, islandCanvas, 'island cache survives a menu visit');

    // A real input change still rebakes only its own kind.
    r.screen_name = 'levels';
    r.viewW = 999; r.viewH = 999; r.zoom = 3;
    r.build_bg();
    assertTrue(r.bgCache.menu.canvas !== menuCanvas, 'a viewport change rebakes the menu kind');
    assertEqual(r.bgCache.intro.canvas, introCanvas, 'the meadow cache is untouched');
    assertEqual(r.bgCache.island.canvas, islandCanvas, 'the island cache is untouched');
});

test('background: draw paths read their own kind cache state after alternation', () => {
    const r = new R.Renderer(recording_canvas());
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

test('background: a direct game entry draws its background without any prior build', () => {
    // Thermos review: game entry relied on navigation/set_map having built
    // the background — a direct show_screen('game') without a following
    // set_map drew no background at all. The game draw path now ensures its
    // kind lazily through the self-guarded builders.
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'game';               // no map, no build_bg call anywhere
    r.draw(16);
    assertTrue(!!r.bgCache.gamewater.canvas,
        'a map-less game entry bakes the canonical water on the first draw');
    const blits = r.canvas.calls.filter(c => c[0] === 'drawImage');
    assertTrue(blits.some(b => b[1] === r.bgCache.gamewater.canvas),
        'the first draw blits the water backdrop');
    // A direct game entry WITH a map bakes the island on the first draw.
    const r2 = new R.Renderer(recording_canvas());
    r2.screen_name = 'game';
    r2.map = { seed: 42, w: 15, h: 10 };
    r2.draw_butterfly = function() {};    // this fixture map has no cells
    r2.draw(16);
    assertTrue(!!r2.bgCache.island.canvas, 'a direct game entry with a map bakes the island');
});

test('background: window drag bakes the meadow at reduced density, full density on settle', () => {
    // Integrated through frame(): the streak is driven by REAL geometry
    // changes (resize() reports them) and the draw path ensures the meadow
    // lazily — no hand-assigned resize_streak, no direct build_bg calls.
    const rect = { left: 0, top: 0, width: 544, height: 384, right: 544, bottom: 384 };
    const cv = recording_canvas();
    cv.getBoundingClientRect = function() { return rect; };
    const r = new R.Renderer(cv);
    r.screen_name = 'intro';
    r.draw_sky = function() {};           // the test owns the meadow bake, not the sky
    r.draw_intro_toudou = function() {};
    const bake = () => r.bgCache.intro.canvas;

    r.frame(16);                           // first frame: full-density bake (streak 0)
    const fullCanvas = bake();
    const fullCalls = JSON.stringify(fullCanvas.calls);
    assertTrue(!!fullCanvas, 'the first intro frame bakes the meadow lazily');

    // Drag out and back: real geometry changes on consecutive frames.
    rect.width = 600; rect.right = 600;
    r.request_resize(); r.frame(32);       // streak 1 — one-off keeps full density
    rect.width = 544; rect.right = 544;
    r.request_resize(); r.frame(48);       // streak 2 — reduced density
    const dragCanvas = bake();
    assertEqual(r.resize_streak, 2, 'two consecutive real changes -> drag streak');
    assertTrue(dragCanvas !== fullCanvas, 'the drag rebakes at reduced density');
    assertTrue(dragCanvas.calls.length < fullCanvas.calls.length,
        'the reduced bake emits fewer marks (' + dragCanvas.calls.length + ' < ' + fullCanvas.calls.length + ')');

    // Mid-drag duplicate notification at the unchanged viewport: no rebake
    // (thermos review: no-op requests used to flip the density -> rebake storm).
    r.request_resize(); r.frame(64);
    assertEqual(r.resize_streak, 2, 'the streak holds through the duplicate');
    assertEqual(bake(), dragCanvas, 'a no-op request mid-drag does not rebake');

    // Settle: the first quiet frame rebakes at full density — byte-identical
    // to the original bake (the viewport is back to 544x384).
    r.frame(80);
    assertEqual(r.resize_streak, 0, 'the quiet frame resets the streak');
    assertEqual(JSON.stringify(bake().calls), fullCalls,
        'the settle rebake restores the byte-identical full-density meadow');

    // The original bug scenario: duplicate notifications at a viewport that
    // never changes must never rebake at all.
    const cv2 = recording_canvas();
    cv2.getBoundingClientRect = function() { return rect; };
    const r2 = new R.Renderer(cv2);
    r2.screen_name = 'intro';
    r2.draw_sky = function() {}; r2.draw_intro_toudou = function() {};
    r2.frame(16);
    const c2 = r2.bgCache.intro.canvas;
    r2.request_resize(); r2.frame(32);
    r2.request_resize(); r2.frame(48);
    assertEqual(r2.resize_streak, 0, 'no-op requests never reach the drag threshold');
    assertEqual(r2.bgCache.intro.canvas, c2, 'no rebake without a real change');
});

test('background: build_bg meadow — sky strip kept, hazed hills clipped, NO horizon line, meadow below', () => {
    const r = screen_bg('intro');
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

test('background: build_bg — fixed seeds: the whole title is map-independent (meadow + clouds)', () => {
    function bake(withMap) {
        const r = screen_bg('intro', withMap ? 999 : undefined);
        const st = bg_state(r);
        return JSON.stringify(st.canvas.calls) + '|' + JSON.stringify(st.clouds) + '|' + JSON.stringify(st.glints);
    }
    assertEqual(bake(false), bake(true),
        'meadow + clouds + glints identical whatever the last map');
    const r = screen_bg('intro');
    assertEqual(hash_str(JSON.stringify(bg_state(r).clouds)), GOLDEN.intro_nomap_clouds,
        'no-map title clouds unchanged by the fix (golden)');
});

test('background: canonical water bake — golden pin via the pure baker (byte-identical)', () => {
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

test('background: water menus — glints and clouds golden (menu screens)', () => {
    // Menu screens bake only the viewport menuBg plus glints and clouds.
    // Glints keep their historical rng sequence (byte-identical); clouds
    // drift on a dedicated stream since the split (goldens re-based).
    const r = screen_bg('levels');
    const st = bg_state(r);
    assertEqual(hash_str(JSON.stringify(st.glints)), GOLDEN.water_nomap_glints, 'water glints golden (no map)');
    assertEqual(hash_str(JSON.stringify(st.clouds)), GOLDEN.water_nomap_clouds, 'water clouds golden (no map)');
    const r2 = screen_bg('levels', 999);
    const st2 = bg_state(r2);
    assertEqual(hash_str(JSON.stringify(st2.glints)), GOLDEN.water_map_glints, 'water glints golden (map seed 999)');
    assertEqual(hash_str(JSON.stringify(st2.clouds)), GOLDEN.water_map_clouds, 'water clouds golden (map seed 999)');
    assertTrue(st.glints.length > 0, 'water menus keep their sun glints');
    assertTrue(!!st.canvas, 'menu screens bake the viewport menuBg');
    assertEqual(r.bgCache.gamewater.canvas, null, 'menu screens no longer bake the canonical bg');
    assertEqual(r.bgCache.island.canvas, null, 'menu screens bake no island either');
});

test('background: bake_sky_strip — water defaults keep the historical below-horizon spill', () => {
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

test('background: bake_sky_strip — clipped mode (title): sky-region marks only, null horizon, hazed hills', () => {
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

test('background: fake DOM save/restore stacks the ctx.filter state', () => {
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
