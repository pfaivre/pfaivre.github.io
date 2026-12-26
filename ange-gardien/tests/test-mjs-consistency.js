// Consistency test: verify the new .mjs core modules produce identical
// results to the classic .js files they were converted from. This guards
// against drift during the incremental ES-module migration. Once the classic
// .js files are retired, this test can be removed.

(function() {
    // E.mjs is set asynchronously in node_before, so access it lazily
    // inside each test function, not at module load time.
    function M() { return E.mjs; }

    test('mjs consistency: LEVELS data matches classic', function() {
        assertDeepEqual(M().levels.LEVELS, E.LEVELS, 'LEVELS array');
    });

    test('mjs consistency: VEGETABLES data matches classic', function() {
        assertEqual(M().levels.VEGETABLES.length, E.VEGETABLES.length, 'VEGETABLES length');
        for (let i = 0; i < E.VEGETABLES.length; i++) {
            assertEqual(M().levels.VEGETABLES[i].id, E.VEGETABLES[i].id, 'veg id at ' + i);
            assertEqual(M().levels.VEGETABLES[i].label, E.VEGETABLES[i].label, 'veg label at ' + i);
            assertEqual(M().levels.VEGETABLES[i].sprite, E.VEGETABLES[i].sprite, 'veg sprite at ' + i);
        }
    });

    test('mjs consistency: VEGETABLE_BY_ID matches classic', function() {
        for (const id of Object.keys(E.VEGETABLE_BY_ID)) {
            assertEqual(M().levels.VEGETABLE_BY_ID[id].id, E.VEGETABLE_BY_ID[id].id, 'veg by id: ' + id);
            assertEqual(M().levels.VEGETABLE_BY_ID[id].sprite, E.VEGETABLE_BY_ID[id].sprite, 'veg sprite by id: ' + id);
        }
    });

    test('mjs consistency: CELL constants match classic', function() {
        const cells = ['CELL_EMPTY', 'CELL_WALL', 'CELL_BUSH', 'CELL_CARROT', 'CELL_START',
            'CELL_MINE', 'CELL_CUT_GRASS', 'CELL_WALL_DOWN', 'CELL_TOGGLE', 'CELL_VEGETABLE',
            'CELL_CARROT_CUT', 'CELL_BUSH_CUT'];
        for (const name of cells) {
            assertEqual(M().engine[name], E[name], name);
        }
    });

    test('mjs consistency: direction arrays match classic', function() {
        assertDeepEqual(M().engine.DIR_NAMES, E.DIR_NAMES, 'DIR_NAMES');
        assertDeepEqual(M().engine.DX, E.DX, 'DX');
        assertDeepEqual(M().engine.DY, E.DY, 'DY');
        assertDeepEqual(M().engine.OPP, E.OPP, 'OPP');
        assertDeepEqual(M().engine.NEIGH8, E.NEIGH8, 'NEIGH8');
    });

    test('mjs consistency: BUYABLES data matches classic', function() {
        assertDeepEqual(M().engine.BUYABLES, E.BUYABLES, 'BUYABLES');
        assertDeepEqual(M().engine.OPTION_DEFAULTS, E.OPTION_DEFAULTS, 'OPTION_DEFAULTS');
        assertDeepEqual(M().engine.COIN_VALUES, E.COIN_VALUES, 'COIN_VALUES');
        assertDeepEqual(M().engine.POOF_REASON, E.POOF_REASON, 'POOF_REASON');
    });

    test('mjs consistency: make_rng produces same sequence', function() {
        const rngClassic = E.make_rng(12345);
        const rngMjs = M().engine.make_rng(12345);
        for (let i = 0; i < 20; i++) {
            assertEqual(rngMjs(), rngClassic(), 'rng value at step ' + i);
        }
    });

    test('mjs consistency: generate_map produces identical maps', function() {
        for (let tier = 0; tier < 18; tier++) {
            for (const seed of [0, 1, 42, 12345, 99999]) {
                const mapClassic = E.generate_map(tier, seed, null);
                const mapMjs = M().mapGenerator.generate_map(tier, seed, null);
                assertDeepEqual(mapMjs.cells, mapClassic.cells, 'cells tier=' + tier + ' seed=' + seed);
                assertDeepEqual(mapMjs.coins, mapClassic.coins, 'coins tier=' + tier + ' seed=' + seed);
                assertDeepEqual(mapMjs.start, mapClassic.start, 'start tier=' + tier + ' seed=' + seed);
                assertDeepEqual(mapMjs.budget, mapClassic.budget, 'budget tier=' + tier + ' seed=' + seed);
                assertEqual(mapMjs.carrots_total, mapClassic.carrots_total, 'carrots tier=' + tier + ' seed=' + seed);
                assertEqual(mapMjs.katana_stock, mapClassic.katana_stock, 'katana_stock tier=' + tier + ' seed=' + seed);
            }
        }
    });

    test('mjs consistency: generate_map with vegetable produces identical maps', function() {
        for (const seed of [7, 123, 5555]) {
            const mapClassic = E.generate_map(0, seed, 'tomate');
            const mapMjs = M().mapGenerator.generate_map(0, seed, 'tomate');
            assertDeepEqual(mapMjs.cells, mapClassic.cells, 'cells with veg seed=' + seed);
            assertDeepEqual(mapMjs.vegetable, mapClassic.vegetable, 'vegetable seed=' + seed);
        }
    });

    test('mjs consistency: roll_vegetable_levels matches classic', function() {
        for (const seed of [0, 1, 42, 12345, 99999]) {
            assertDeepEqual(
                M().mapGenerator.roll_vegetable_levels(seed),
                E.roll_vegetable_levels(seed),
                'roll_vegetable_levels seed=' + seed
            );
        }
    });

    test('mjs consistency: new_run + step_run produce identical event streams', function() {
        const map = E.generate_map(0, 42, null);
        const runClassic = E.new_run(map, {});
        const runMjs = M().engine.new_run(map, {});

        // Place the solution arrows on both
        for (const a of map.solution.arrows) {
            E.place_arrow(runClassic, a.x, a.y, a.dir);
            M().engine.place_arrow(runMjs, a.x, a.y, a.dir);
        }
        for (const k of map.solution.katanas) {
            E.place_katana(runClassic, k.x, k.y);
            M().engine.place_katana(runMjs, k.x, k.y);
        }

        E.launch_run(runClassic);
        M().engine.launch_run(runMjs);

        let guard = 500;
        while (runClassic.state === 'running' && guard-- > 0) {
            const evsClassic = E.step_run(runClassic);
            const evsMjs = M().engine.step_run(runMjs);
            assertDeepEqual(evsMjs, evsClassic, 'step events at guard=' + guard);
        }
        assertEqual(runMjs.state, runClassic.state, 'final state');
        assertEqual(runMjs.steps, runClassic.steps, 'step count');
    });

    test('mjs consistency: score_run and stars_for match classic', function() {
        const map = E.generate_map(0, 42, null);
        const run = E.new_run(map, {});
        for (const a of map.solution.arrows) { E.place_arrow(run, a.x, a.y, a.dir); }
        E.launch_run(run);
        let guard = 500;
        while (run.state === 'running' && guard-- > 0) { E.step_run(run); }

        if (run.state === 'won') {
            assertDeepEqual(M().engine.score_run(map, run), E.score_run(map, run), 'score_run');
            assertEqual(M().engine.stars_for(map, run), E.stars_for(map, run), 'stars_for');
        }
    });

    test('mjs consistency: autotile functions match classic', function() {
        assertDeepEqual(M().autotile.AUTOTILE_VARIANTS, E.AUTOTILE_VARIANTS, 'AUTOTILE_VARIANTS');
        for (let mask = 0; mask < 256; mask++) {
            assertEqual(M().autotile.autotile_mask(mask), E.autotile_mask(mask), 'mask ' + mask);
            assertEqual(M().autotile.autotile_index(mask), E.autotile_index(mask), 'index ' + mask);
            assertEqual(M().autotile.autotile_flip_v(mask), E.autotile_flip_v(mask), 'flip_v ' + mask);
            assertEqual(M().autotile.autotile_flip_h(mask), E.autotile_flip_h(mask), 'flip_h ' + mask);
        }
        for (const kind of ['grass', 'cut', 'wall']) {
            for (let mask = 0; mask < 256; mask += 17) {
                assertEqual(
                    M().autotile.autotile_sprite_name(kind, mask),
                    E.autotile_sprite_name(kind, mask),
                    'sprite_name ' + kind + ' ' + mask
                );
            }
        }
    });

    test('mjs consistency: autotile_kind and autotile_cell_mask match classic', function() {
        const cellTypes = [E.CELL_EMPTY, E.CELL_WALL, E.CELL_BUSH, E.CELL_CARROT,
            E.CELL_CUT_GRASS, E.CELL_WALL_DOWN, E.CELL_CARROT_CUT, E.CELL_BUSH_CUT];
        for (const cell of cellTypes) {
            assertEqual(M().autotile.autotile_kind(cell), E.autotile_kind(cell), 'kind for cell ' + cell);
        }

        // Test cell_mask on a small grid
        const w = 5, h = 5;
        const cells = E.fresh_grid(w, h, E.CELL_EMPTY);
        cells[2][2] = E.CELL_WALL;
        cells[1][2] = E.CELL_CUT_GRASS;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                assertEqual(
                    M().autotile.autotile_cell_mask(w, h, cells, x, y),
                    E.autotile_cell_mask(w, h, cells, x, y),
                    'cell_mask at ' + x + ',' + y
                );
            }
        }
    });

    test('mjs consistency: placement functions match classic', function() {
        const map = E.generate_map(0, 42, null);
        const runC = E.new_run(map, {});
        const runM = M().engine.new_run(map, {});

        // Find an empty cell
        let px = -1, py = -1;
        for (let y = 0; y < map.h && px < 0; y++) {
            for (let x = 0; x < map.w && px < 0; x++) {
                if (map.cells[y][x] === E.CELL_EMPTY) { px = x; py = y; }
            }
        }
        assertTrue(px >= 0, 'found empty cell');

        assertEqual(M().engine.can_place(runM, px, py), E.can_place(runC, px, py), 'can_place');
        assertEqual(M().engine.place_arrow(runM, px, py, 1), E.place_arrow(runC, px, py, 1), 'place_arrow');
        assertDeepEqual(M().engine.occupied_at(runM, px, py), E.occupied_at(runC, px, py), 'occupied_at');
        assertEqual(M().engine.remove_arrow(runM, px, py), E.remove_arrow(runC, px, py), 'remove_arrow');
    });

    test('mjs consistency: option functions match classic', function() {
        assertDeepEqual(M().engine.default_options(), E.default_options(), 'default_options');
        assertEqual(M().engine.option_level(true), E.option_level(true), 'option_level(true)');
        assertEqual(M().engine.option_level(3), E.option_level(3), 'option_level(3)');
        assertEqual(M().engine.option_level(-1), E.option_level(-1), 'option_level(-1)');
        assertDeepEqual(M().engine.apply_options({ fleche_plus: 2, sablier: 1 }), E.apply_options({ fleche_plus: 2, sablier: 1 }), 'apply_options');

        const saveC = { coin_wallet: 500, options: E.default_options() };
        const saveM = { coin_wallet: 500, options: M().engine.default_options() };
        assertDeepEqual(M().engine.buy_option(saveM, 'fleche_plus'), E.buy_option(saveC, 'fleche_plus'), 'buy_option result');
        assertEqual(saveM.coin_wallet, saveC.coin_wallet, 'wallet after buy');
    });

    // --- Layout consistency ---

    test('mjs consistency: AGLayout pure functions match classic', function() {
        const L = M().layout.AGLayout;
        const C = E.classicLayout;

        // Predicate functions
        assertEqual(L.narrow(400, 800, 1), C.narrow(400, 800, 1), 'narrow portrait');
        assertEqual(L.narrow(800, 400, 1), C.narrow(800, 400, 1), 'narrow landscape');
        assertEqual(L.portrait(400, 800), C.portrait(400, 800), 'portrait');
        assertEqual(L.guide_scale(200, 2), C.guide_scale(200, 2), 'guide_scale');
        assertEqual(L.intro_scale(200, 2), C.intro_scale(200, 2), 'intro_scale');

        // Scalar helpers
        assertEqual(L.clamp(5, 0, 10), C.clamp(5, 0, 10), 'clamp');
        assertEqual(L.clamp(-5, 0, 10), C.clamp(-5, 0, 10), 'clamp low');
        assertEqual(L.clamp(15, 0, 10), C.clamp(15, 0, 10), 'clamp high');

        // Geometry
        assertDeepEqual(L.inset_frame(100, 100, { top: 10, left: 5 }), C.inset_frame(100, 100, { top: 10, left: 5 }), 'inset_frame');
        assertDeepEqual(L.canvas_insets({ top: 20, left: 10 }, { left: 5, top: 5, width: 100, height: 100 }, 200, 200),
            C.canvas_insets({ top: 20, left: 10 }, { left: 5, top: 5, width: 100, height: 100 }, 200, 200), 'canvas_insets');
        assertDeepEqual(L.reclaim_bottom({ top: 10, right: 5, bottom: 20, left: 5 }),
            C.reclaim_bottom({ top: 10, right: 5, bottom: 20, left: 5 }), 'reclaim_bottom');
        assertDeepEqual(L.to_frame({ x: 30, y: 40 }, { x: 10, y: 20 }), C.to_frame({ x: 30, y: 40 }, { x: 10, y: 20 }), 'to_frame');
        assertDeepEqual(L.to_canvas({ x: 20, y: 20 }, { x: 10, y: 20 }), C.to_canvas({ x: 20, y: 20 }, { x: 10, y: 20 }), 'to_canvas');
        assertEqual(L.point_in_rect({ x: 5, y: 5 }, { x: 0, y: 0, w: 10, h: 10 }),
            C.point_in_rect({ x: 5, y: 5 }, { x: 0, y: 0, w: 10, h: 10 }), 'point_in_rect');

        // Scroll helpers
        const layout = { maxScroll: 100, viewportTop: 0, viewportH: 50, contentH: 150 };
        assertEqual(L.clamp_offset(layout, 50), C.clamp_offset(layout, 50), 'clamp_offset');
        assertEqual(L.clamp_offset(layout, 200), C.clamp_offset(layout, 200), 'clamp_offset over');
        assertEqual(L.rubber_band(120, 100, 0.35), C.rubber_band(120, 100, 0.35), 'rubber_band over');
        assertEqual(L.rubber_band(-10, 100, 0.35), C.rubber_band(-10, 100, 0.35), 'rubber_band under');
        assertDeepEqual(L.resist_step(50, 10, 0, 100, 0.35), C.resist_step(50, 10, 0, 100, 0.35), 'resist_step');
        assertDeepEqual(L.resist_step(95, 10, 0, 100, 0.35), C.resist_step(95, 10, 0, 100, 0.35), 'resist_step edge');

        // Complex layout functions
        assertDeepEqual(L.game(544, 384, 1), C.game(544, 384, 1), 'game layout');
        assertDeepEqual(L.game(320, 480, 1), C.game(320, 480, 1), 'game layout narrow');
        assertDeepEqual(L.levels(544, 384, 1, 18), C.levels(544, 384, 1, 18), 'levels layout');
        assertDeepEqual(L.settings(544, 384, 1), C.settings(544, 384, 1), 'settings layout');
    });

    test('mjs consistency: AGLayout chrome_rects and pick_widget match classic', function() {
        const L = M().layout.AGLayout;
        const C = E.classicLayout;

        const frame = { x: 10, y: 20, w: 524, h: 364 };
        assertDeepEqual(L.chrome_rects(544, 384, frame, 336, 48),
            C.chrome_rects(544, 384, frame, 336, 48), 'chrome_rects');

        const widgets = [
            { x: 0, y: 0, w: 50, h: 50, action: 'a' },
            { x: 60, y: 0, w: 50, h: 50, action: 'b', disabled: true },
            { x: 120, y: 0, w: 50, h: 50, action: 'c' }
        ];
        assertDeepEqual(L.pick_widget(widgets, { x: 10, y: 10 }, null, null),
            C.pick_widget(widgets, { x: 10, y: 10 }, null, null), 'pick_widget hit');
        assertDeepEqual(L.pick_widget(widgets, { x: 70, y: 10 }, null, null),
            C.pick_widget(widgets, { x: 70, y: 10 }, null, null), 'pick_widget disabled skip');
        assertDeepEqual(L.pick_widget(widgets, { x: 200, y: 10 }, null, null),
            C.pick_widget(widgets, { x: 200, y: 10 }, null, null), 'pick_widget miss');
    });

    // --- Gestures consistency ---

    test('mjs consistency: AGGestures create_scroll matches classic', function() {
        const G = M().gestures.AGGestures;
        const C = E.classicGestures;

        const sM = G.create_scroll(['levels', 'shop']);
        const sC = C.create_scroll(['levels', 'shop']);

        assertEqual(sM.mode(), sC.mode(), 'initial mode');
        assertEqual(sM.offset('levels'), sC.offset('levels'), 'initial offset');
        assertEqual(sM.target('levels'), sC.target('levels'), 'initial target');

        // Simulate a drag
        const layout = { maxScroll: 200, viewportTop: 0, viewportH: 100, contentH: 300 };
        sM.begin_drag('levels', 100, 100, 0);
        sC.begin_drag('levels', 100, 100, 0);
        assertEqual(sM.mode(), sC.mode(), 'mode after begin_drag');

        sM.move_drag('levels', layout, 50, 16);
        sC.move_drag('levels', layout, 50, 16);
        assertEqual(sM.offset('levels'), sC.offset('levels'), 'offset after move_drag');

        sM.end_drag('levels', layout, 32, false, false);
        sC.end_drag('levels', layout, 32, false, false);
        assertEqual(sM.mode(), sC.mode(), 'mode after end_drag');

        // Update loop
        for (let i = 0; i < 10; i++) {
            sM.update('levels', layout, 16.667, false);
            sC.update('levels', layout, 16.667, false);
            assertEqual(sM.offset('levels'), sC.offset('levels'), 'offset after update ' + i);
        }
    });

    test('mjs consistency: AGGestures create_pan matches classic', function() {
        const G = M().gestures.AGGestures;
        const C = E.classicGestures;

        const pM = G.create_pan();
        const pC = C.create_pan();

        assertEqual(pM.mode(), pC.mode(), 'initial mode');

        const camM = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
        const camC = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
        const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };

        pM.start(camM, 100, 100, 100, 100, 0);
        pC.start(camC, 100, 100, 100, 100, 0);
        assertEqual(pM.mode(), pC.mode(), 'mode after start');

        pM.move(camM, bounds, 1, 80, 80, 16);
        pC.move(camC, bounds, 1, 80, 80, 16);
        assertEqual(camM.x, camC.x, 'camera x after move');
        assertEqual(camM.y, camC.y, 'camera y after move');

        pM.end(camM, bounds, 32, false, false);
        pC.end(camC, bounds, 32, false, false);
        assertEqual(pM.mode(), pC.mode(), 'mode after end');
    });
})();
