
const H = new Function('read_src', 'mjsToClassic', read_src('tests/test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src, mjsToClassic);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src, mjsToClassic);

function fake_canvas() {
    return { width: 0, height: 0, getContext: function() { return {}; } };
}


test('render: M12 slice 2 bake_pond_water — dense, IRREGULAR horizontal wavelets', () => {
    function bake(seed, x0, y0, w, h) {
        const calls = [];
        const c = { fillStyle: '',
            fillRect: function(x, y, ww, hh) { calls.push([x, y, ww, hh, this.fillStyle]); } };
        R.bake_pond_water(c, R.make_rng(seed), x0, y0, w, h);
        return calls;
    }
    const calls = bake(42, 10, 20, 60, 60);
    assertDeepEqual(calls[0], [10, 20, 60, 60, '#3f8fd2'], 'base fill covers the region');
    let crests = 0;
    const crestYs = {};
    for (let i = 1; i < calls.length; i++) {
        const [x, y, w, h, col] = calls[i];
        assertEqual(h, 1, 'wavelets are 1px tall (horizontal dashes only)');
        assertTrue(x >= 10 && x + w <= 70 && y >= 20 && y < 80, 'dash inside the region');
        assertTrue(w >= 1 && w <= 5, 'small dashes (1-5 px)');
        if (col === '#4f9cda' || col === '#5aa8e0') { crests++; crestYs[y] = true; }
        assertTrue(col === '#4f9cda' || col === '#5aa8e0' || col === '#3584c8',
            'close tones only: crest, bright crest or trough');
    }
    assertTrue(crests > 60, 'dense: many crest dashes in a 60x60 region (' + crests + ')');
    // rows must NOT align on the same lines — the ±1px
    // per-dash vertical jitter spreads crests over many distinct y values
    // (aligned rows would give ~16 distinct y in a 60px-tall region)
    const distinctYs = Object.keys(crestYs).length;
    assertTrue(distinctYs >= 20, 'irregular rows: crests spread over ' + distinctYs + ' distinct y');
    assertDeepEqual(bake(42, 10, 20, 60, 60), calls, 'same seed -> same texture');
    assertTrue(JSON.stringify(bake(43, 10, 20, 60, 60)) !== JSON.stringify(calls),
        'different seed -> different texture');
});

test('render: M12 slice 5 grass baker (fbm) — coverage, palette, details, determinism', () => {
    function bake(seed, x0, y0, w, h) {
        const calls = [];
        const painted = new Set();
        const c = { fillStyle: '',
            fillRect: function(x, y, ww, hh) {
                let over = false;
                for (let dy = 0; dy < hh; dy++) {
                    for (let dx = 0; dx < ww; dx++) {
                        const k = (x + dx) + ',' + (y + dy);
                        if (painted.has(k)) { over = true; }
                        painted.add(k);
                    }
                }
                calls.push([x, y, ww, hh, this.fillStyle, over]);
            } };
        R.bake_grass_field(c, R.make_rng(seed), x0, y0, w, h);
        return calls;
    }
    function replay(calls, x0, y0, w, h) {
        const grid = [];
        for (let y = 0; y < h; y++) { grid.push(new Array(w).fill(null)); }
        for (const [x, y, ww, hh, col] of calls) {
            for (let dy = 0; dy < hh; dy++) {
                for (let dx = 0; dx < ww; dx++) { grid[y - y0 + dy][x - x0 + dx] = col; }
            }
        }
        return grid;
    }
    const PAL = R.GRASS_LADDER;
    const X0 = 10, Y0 = 20, W = 240, H = 160;
    const calls = bake(42, X0, Y0, W, H);
    for (const [x, y, w, h, col] of calls) {
        assertTrue(x >= X0 && x + w <= X0 + W && y >= Y0 && y + h <= Y0 + H,
            'call inside the region: ' + [x, y, w, h]);
        assertTrue(PAL.indexOf(col) >= 0, 'on-palette: ' + col);
    }
    const grid = replay(calls, X0, Y0, W, H);
    let holes = 0;
    for (const row of grid) { for (const col of row) { if (col === null) { holes++; } } }
    assertEqual(holes, 0, 'no unpainted pixel (base tones tile the region)');
    let verticals = 0;
    for (const [x, y, w, h, col] of calls) {
        if (h > 1) {
            assertEqual(w, 1, 'vertical marks are 1px wide');
            assertTrue(col === R.GRASS_HI || col === R.GRASS_SUN || col === R.GRASS_DEEP,
                'blade tone: ' + col);
            verticals++;
        }
    }
    assertTrue(verticals > 50, 'blades/tufts present (' + verticals + ' vertical marks)');
    assertTrue(verticals < 2500, 'spread out (' + verticals + ' vertical marks in ' + W + 'x' + H + ')');
    const MID = [1, 3, 5, 7].map(function(i) { return R.GRASS_LADDER[i]; });
    let grain = 0;
    for (const [x, y, w, h, col] of calls) {
        if (MID.indexOf(col) >= 0) { grain++; }
    }
    assertTrue(grain > 4000, 'per-pixel noise grain (' + grain + ' midpoint-tone marks)');
    // detail passes overpaint the base runs; the base runs never do. The
    // speckle dots are the 1x1 overpaints, the clump shadows the 2-4px-wide
    // 1px-tall ones (blades/tufts are 1px wide, base runs never overpaint)
    let speckle = 0, clumps = 0;
    for (const [x, y, w, h, col, over] of calls) {
        if (!over) { continue; }
        if (w === 1 && h === 1) { speckle++; }
        if (h === 1 && w >= 2 && w <= 4) {
            assertTrue(col === R.GRASS_DEEP || col === R.GRASS_SHADE, 'clump tone: ' + col);
            clumps++;
        }
    }
    assertTrue(speckle > 100, 'speckle-dot pass present (' + speckle + ' 1px overpaints)');
    assertTrue(clumps > 20, 'clump-shadow pass present (' + clumps + ' dashes)');
    assertDeepEqual(bake(42, X0, Y0, W, H), calls, 'same seed -> same texture');
    assertTrue(JSON.stringify(bake(43, X0, Y0, W, H)) !== JSON.stringify(calls),
        'different seed -> different texture');
    const agg = {};
    for (const col of PAL) { agg[col] = 0; }
    let clumpAgg = 0;
    for (let seed = 1; seed <= 6; seed++) {
        const sc = bake(seed, 0, 0, W, H);
        const sg = replay(sc, 0, 0, W, H);
        for (const row of sg) { for (const col of row) { agg[col]++; } }
        for (const [x, y, w, h, col, over] of sc) {
            if (over && h === 1 && w >= 2 && w <= 4) { clumpAgg++; }
        }
    }
    assertTrue(clumpAgg >= 5, 'clump shadows across seeds (' + clumpAgg + ')');
    for (const col of PAL) {
        assertTrue(agg[col] > 0, 'tone present in the final field: ' + col);
    }
    const total = W * H * 6;
    let shady = 0, mid = 0, sunny = 0;
    for (const col of PAL) {
        const i = R.GRASS_LADDER.indexOf(col);
        if (i <= 2) { shady += agg[col]; } else if (i >= 6) { sunny += agg[col]; } else { mid += agg[col]; }
    }
    assertTrue(mid > total * 0.60,
        'patch coherence, mid family ' + (100 * mid / total).toFixed(1) + '%');
    assertTrue(shady > total * 0.02,
        'shade patches ' + (100 * shady / total).toFixed(1) + '%');
    assertTrue(sunny > total * 0.05,
        'sun patches ' + (100 * sunny / total).toFixed(1) + '%');
});

test('render: M12 slice 5 wiring — set_map bakes the field, redraw_board blits it first (fake DOM)', () => {
    const W = 4, H = 3;
    const cells = R.fresh_grid(W, H, R.CELL_EMPTY);
    cells[0][1] = R.CELL_WALL;
    cells[1][2] = R.CELL_BUSH;
    cells[2][0] = R.CELL_START;
    const coins = R.fresh_grid(W, H, 0);
    coins[1][1] = 2;
    const map = { tier: 0, seed: 42, w: W, h: H, cells: cells, coins: coins,
        start: { x: 0, y: 2, dir: 1 }, budget: [9, 9, 9, 9], katana_stock: 0,
        carrots_total: 0, time: 60 };
    const r = new R.Renderer(recording_canvas());
    r.set_map(map, R.new_run(map));
    assertTrue(!!r.grassField, 'grass field baked on set_map');
    assertEqual(r.grassField.width, W * R.CELL, 'grass field width = map.w * CELL');
    assertEqual(r.grassField.height, H * R.CELL, 'grass field height = map.h * CELL');
    const baked = {};
    for (const call of r.grassField.calls) {
        if (call[0] !== 'fillRect') { continue; }
        assertTrue(R.GRASS_LADDER.indexOf(call[5]) >= 0, 'baked on-palette: ' + call[5]);
        for (let dy = 0; dy < call[4]; dy++) {
            for (let dx = 0; dx < call[3]; dx++) { baked[(call[1] + dx) + ',' + (call[2] + dy)] = true; }
        }
    }
    assertEqual(Object.keys(baked).length, W * R.CELL * H * R.CELL, 'bake covers every board pixel');
    const board = r.board.calls;
    assertEqual(board[0][0], 'clearRect', 'board cleared first');
    assertEqual(board[1][0], 'drawImage', 'grass field blitted first');
    assertTrue(board[1][1] === r.grassField, 'the blit source is the baked grass field');
    assertDeepEqual(board[1].slice(2, board[1].indexOf('eff')),
        [0, 0, W * R.CELL, H * R.CELL,
        R.BOARD_OX, R.BOARD_OY, W * R.CELL, H * R.CELL], 'exact source/dest rects');
    const rMenu = new R.Renderer(recording_canvas());
    rMenu.screen_name = 'levels';
    rMenu.map = map;
    rMenu.build_grass_field();
    assertEqual(rMenu.grassField, null, 'menu screen: no grass field');
    const rNone = new R.Renderer(recording_canvas());
    rNone.build_grass_field();
    assertEqual(rNone.grassField, null, 'no map: no grass field');
    const log1 = JSON.stringify(r.grassField.calls);
    const r2 = new R.Renderer(recording_canvas());
    r2.set_map(map, R.new_run(map));
    assertEqual(JSON.stringify(r2.grassField.calls), log1, 'same map seed -> identical field (retry)');
    const map2 = Object.assign({}, map, { seed: 43 });
    const r3 = new R.Renderer(recording_canvas());
    r3.set_map(map2, R.new_run(map2));
    assertTrue(JSON.stringify(r3.grassField.calls) !== log1, 'new seed -> fresh field');
});

test('render: grass field cache reuses identical inputs without crossing theme or screen boundaries', () => {
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'game';
    const map = { tier: 0, seed: 42, w: 4, h: 3 };
    r.map = map;
    r.build_grass_field();
    const first = r.grassField, firstLog = JSON.stringify(first.calls);
    r.build_grass_field();
    assertEqual(r.grassField, first, 'same seed/theme/size reuses the canvas');
    assertEqual(r.grassFieldCache.canvas, first, 'the hit retains the published entry');
    assertEqual(JSON.stringify(r.grassField.calls), firstLog, 'a hit does not rebake or mutate the field');

    r.map = Object.assign({}, map, { seed: 43 });
    r.build_grass_field();
    assertTrue(JSON.stringify(r.grassField.calls) !== firstLog, 'a new seed bakes a different field');
    r.map = map;
    r.build_grass_field();
    assertEqual(JSON.stringify(r.grassField.calls), firstLog, 'restoring the seed restores identical output');

    r.set_theme('winter');
    r.build_grass_field();
    assertTrue(JSON.stringify(r.grassField.calls) !== firstLog, 'a new theme cannot reuse the meadow field');
    r.set_theme('meadow');
    r.build_grass_field();
    assertEqual(JSON.stringify(r.grassField.calls), firstLog, 'restoring the theme restores identical output');

    r.map = Object.assign({}, map, { w: 5 });
    r.build_grass_field();
    const wide = r.grassField;
    assertEqual(wide.width, 5 * R.CELL, 'a dimension change rebakes at the new width');
    r.screen_name = 'levels';
    r.build_grass_field();
    assertEqual(r.grassField, null, 'a menu never exposes the retained field');
    assertEqual(r.grassFieldCache.canvas, wide, 'the menu guard retains the cached canvas');
    r.screen_name = 'game';
    r.build_grass_field();
    assertEqual(r.grassField, wide, 'returning to the same island reuses the retained field');
});

test('render: M12 slice 2 gen_glitter_column — sun path widens with depth', () => {
    const CX = 528, Y0 = 34, Y1 = 383;
    const out = R.gen_glitter_column(R.make_rng(7), CX, Y0, Y1, 4, 34);
    assertTrue(out.length > 200, 'dense column (' + out.length + ' glints)');
    let topAvg = 0, topN = 0, botAvg = 0, botN = 0;
    for (const g of out) {
        assertTrue(g.y >= Y0 && g.y < Y1 && (g.y - Y0) % 2 === 0, 'one row every 2px');
        assertTrue(g.len >= 2 && g.len <= 4, 'small dashes');
        assertTrue(g.x >= 0 && g.x + g.len <= 544, 'clamped inside the frame');
        assertTrue(typeof g.ph === 'number' && g.ph >= 0 && g.ph < 6.29, 'per-glint phase');
        const halfw = 4 + 30 * (g.y - Y0) / (Y1 - Y0);
        assertTrue(Math.abs(g.x - CX) <= halfw + 1, 'inside the widening envelope');
        if (g.y < 100) { topAvg += Math.abs(g.x - CX); topN++; }
        if (g.y > 300) { botAvg += Math.abs(g.x - CX); botN++; }
    }
    assertTrue(botAvg / botN > topAvg / topN + 5,
        'the path widens with depth (perspective): bottom avg offset '
        + (botAvg / botN).toFixed(1) + ' vs top ' + (topAvg / topN).toFixed(1));
    assertDeepEqual(R.gen_glitter_column(R.make_rng(7), CX, Y0, Y1, 4, 34), out,
        'same seed -> same column');
});

test('render: M12 slice 2 gen_ambient_glints — density, region and exclusion envelope', () => {
    assertEqual(R.gen_ambient_glints(R.make_rng(1), 0, 0, 20, 20, 4, 0, null).length, 0,
        'density 0 -> no glints');
    const full = R.gen_ambient_glints(R.make_rng(1), 0, 0, 20, 20, 4, 1, null);
    assertEqual(full.length, 25, 'density 1 -> one glint per 4px cell (5x5)');
    for (const g of full) {
        assertTrue(g.x >= 0 && g.x < 20 && g.y >= 0 && g.y < 20, 'inside the region');
        assertTrue(g.len >= 2 && g.len <= 4, 'small dashes');
    }
    const excl = { x0: 8, y0: 8, x1: 12, y1: 12 };
    const guarded = R.gen_ambient_glints(R.make_rng(1), 0, 0, 20, 20, 4, 1, excl);
    assertTrue(guarded.length < full.length, 'exclusion removes glints');
    for (const g of guarded) {
        const hit = g.x + g.len + 1 > excl.x0 && g.x - 1 < excl.x1 &&
            g.y + 1 > excl.y0 && g.y - 1 < excl.y1;
        assertTrue(!hit, 'no glint within 1px of the excluded rect');
    }
    assertDeepEqual(R.gen_ambient_glints(R.make_rng(1), 0, 0, 20, 20, 4, 1, excl), guarded,
        'same seed -> same glints');
});

test('render: M12 slice 2 water_glint_level — smooth per-glint fade, one palette step at a time', () => {
    const L = R.water_glint_level;
    assertEqual(L(0, 0), 2, 's=0 -> mid');
    assertEqual(L(0, Math.PI / 2), 4, 's=1 -> peak white');
    assertEqual(L(0, Math.PI), 2, 's=~0 -> mid');
    assertEqual(L(0, -Math.PI / 2), 0, 's=-1 -> hidden');
    assertEqual(L(400, 0), 3, 's=sin(0.8)=0.717 -> bright');
    assertEqual(L(800, 0), 4, 's=sin(1.6)=0.9996 -> peak');
    assertEqual(L(1600, 0), 1, 's=sin(3.2)=-0.058 -> dim');
    assertEqual(L(2400, 0), 0, 's=sin(4.8)=-0.996 -> hidden');
    for (const ph of [0, 1.1, 2.3, 3.7, 5.2]) {
        for (let t = 0; t < 3200; t += 100) {
            const d = Math.abs(L(t + 100, ph) - L(t, ph));
            assertTrue(d <= 1, 'at most one step per 100 ms (ph=' + ph + ' t=' + t + ' d=' + d + ')');
        }
    }
    const at0 = [0, 1.1, 2.3, 3.7, 5.2].map((ph) => L(0, ph));
    assertTrue(new Set(at0).size >= 3, 'phases desynchronized at t=0: ' + at0.join(','));
});

test('render: M12 slice 2 sun glints draw — smooth fade through the palette steps, reduced motion holds the first frame', () => {
    const rects = [];
    const ctx = { clearRect: function() {}, save: function() {}, restore: function() {},
        fillRect: function(x, y, w, h) { rects.push([x, y, w, h, this.fillStyle]); } };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r.screen_name = 'game';
    r.map = {};
    r.draw_butterfly = function() {};
    r.build_bg = function() {};       // the test seeds the island cache state itself
    r.bgCache.island.glints = [
        { x: 10, y: 40, len: 2, ph: 0 },
        { x: 20, y: 40, len: 2, ph: Math.PI / 2 },
        { x: 30, y: 40, len: 2, ph: Math.PI }
    ];
    // Glints are drawn batched by brightness level (1→4), not in array order:
    // level-2 glints first, then level-4. Within a level, array order holds.
    const advance = (to) => { for (let t = 100; t <= to; t += 100) { rects.length = 0; r.frame(t); } };
    r.frame(0);
    // t=0: A,C at level 2 (#a5d8f2), B at level 4 (#ffffff, x+1 from drift).
    assertDeepEqual(rects, [[10, 40, 2, 1, '#a5d8f2'], [30, 40, 2, 1, '#a5d8f2'], [21, 40, 2, 1, '#ffffff']],
        't=0: level-2 glints batched first, then level-4');
    rects.length = 0;
    advance(800);
    // t=800: B dropped to level 2, A rose to level 4, C hidden (level 0).
    assertDeepEqual(rects, [[21, 40, 2, 1, '#a5d8f2'], [11, 40, 2, 1, '#ffffff']],
        't=800: levels moved one step each, C resting (hidden)');
    r.reduced = true;
    rects.length = 0;
    advance(2400);
    // Reduced motion: wt=0 and no x drift, so same levels as t=0 but x unchanged.
    const held = [[10, 40, 2, 1, '#a5d8f2'], [30, 40, 2, 1, '#a5d8f2'], [20, 40, 2, 1, '#ffffff']];
    assertDeepEqual(rects, held, 'reduced motion holds the first frame, no drift');
    rects.length = 0;
    advance(3200);
    assertDeepEqual(rects, held, 'reduced motion: still identical 800 ms later');
});

test('render: M12 slice 3 bush shake — lifecycle, one per cell, expiry re-bakes', () => {
    const r = new R.Renderer(fake_canvas());
    r.boardDirty = false;
    r.bush_fx(2, 1, 'bush-a');
    assertTrue(r.boardDirty === true,
        'starting a shake marks the board dirty at once (baked bush suppressed)');
    assertTrue(!!r.bush_fx_at(2, 1), 'shake active on the hit cell');
    assertTrue(!r.bush_fx_at(3, 1), 'other cells unaffected');
    assertEqual(r.bush_fx_at(2, 1).sprite, 'bush-a');
    r.bush_fx(2, 1, 'bush-b');
    assertEqual(r.bushFx.length, 1, 're-hit replaces, not stacks');
    assertEqual(r.bush_fx_at(2, 1).sprite, 'bush-b');
    r.boardDirty = false;
    r.update_fx_anims(R.BUSH_SHAKE_MS + 50);
    assertTrue(!r.bush_fx_at(2, 1), 'shake expired past BUSH_SHAKE_MS');
    assertTrue(r.boardDirty === true, 'expiry re-marks the board dirty (bush re-baked)');
});

test('render: M12 slice 3 bush_shake_dx — decaying oscillation, zero at both ends', () => {
    assertEqual(R.bush_shake_dx(0), 0, 'starts at 0');
    assertEqual(R.bush_shake_dx(R.BUSH_SHAKE_MS), 0, 'ends at 0');
    assertEqual(R.bush_shake_dx(R.BUSH_SHAKE_MS + 100), 0, 'past the end stays 0');
    let maxFirst = 0, maxSecond = 0, sawNonZero = false;
    for (let t = 0; t < R.BUSH_SHAKE_MS; t += 5) {
        const dx = R.bush_shake_dx(t);
        assertTrue(Math.abs(dx) <= 3, 'amplitude bounded by 3 px');
        if (dx !== 0) { sawNonZero = true; }
        if (t < R.BUSH_SHAKE_MS / 2) { maxFirst = Math.max(maxFirst, Math.abs(dx)); }
        else { maxSecond = Math.max(maxSecond, Math.abs(dx)); }
    }
    assertTrue(sawNonZero, 'the bush actually shakes');
    assertTrue(maxFirst >= 2, 'near-full amplitude early on (' + maxFirst + ')');
    assertTrue(maxSecond < maxFirst, 'decays over time (' + maxSecond + ' vs ' + maxFirst + ')');
});

test('render: M12 slice 3 bounce event shakes the hit bush and ejects leaves from it', () => {
    function bounce_renderer(reduced) {
        const r = new R.Renderer(fake_canvas());
        r.reduced = !!reduced;
        r.run = { dir: 0, state: 'running', x: 1, y: 1, mine_state: {} };
        r.map = { seed: 42, w: 3, h: 3, cells: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] };
        r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
        r.apply_events([{ kind: 'bounce', x: 1, y: 1, dir: 2, bush: { x: 1, y: 0 } }]);
        return r;
    }
    const r = bounce_renderer(false);
    assertTrue(!!r.bush_fx_at(1, 0), 'the HIT bush shakes (not Toudou\'s cell)');
    assertTrue(!r.bush_fx_at(1, 1), 'Toudou\'s own cell does not shake');
    assertEqual(r.bush_fx_at(1, 0).sprite,
        R.BUSH_SPRITES[R.bush_sprite_index(42, 1, 0)],
        'sprite via the REAL engine bush index (no more test-scope stub)');
    assertEqual(r.particles.length, 10, 'ten leaves ejected');
    assertEqual(r.particles[0].shape, 'leaf');
    for (const p of r.particles) {
        assertTrue(p.groundY > 16 && p.groundY <= 32, 'groundY in the cluster band around the bush base');
    }
    assertTrue(r.particles[0].vy < 0, 'ejected upward');
    const r2 = bounce_renderer(true);
    assertTrue(!r2.bush_fx_at(1, 0), 'reduced motion: no shake');
    assertEqual(r2.particles.length, 3, 'reduced motion: fewer leaves');
    assertEqual(r2.particles[0].sway, 0, 'reduced motion: no sway');
    assertEqual(r2.particles[0].rot, 0, 'reduced motion: no flutter rotation');
});

test('render: M12 slice 3 leaf physics — eject up, slow capped fall, land, rest, fade out', () => {
    // deterministic leaf params (all leaves identical -> track particles[0])
    const origRandom = Math.random;
    Math.random = () => 0.5;
    try {
        const ctx = { clearRect: function() {}, save: function() {}, restore: function() {},
            translate: function() {}, rotate: function() {}, beginPath: function() {},
            ellipse: function() {}, fill: function() {}, fillRect: function() {},
            set globalAlpha(v) {
                assertTrue(v >= 0 && v <= 1, 'globalAlpha stays in [0,1] (got ' + v + ')');
                this._ga = v;
            },
            get globalAlpha() { return this._ga; } };
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
        r.screen_name = 'game';
        r.map = {};
        r.build_bg = function() {};   // this test owns leaf physics, not backgrounds
        r.leaf_burst(80, 80, 96);
        assertEqual(r.particles.length, 10, 'ten leaves');
        const leaf = r.particles[0];
        const y0 = leaf.y, x0 = leaf.x;
        let sawRise = false, sawSway = false, landedFrame = -1, restHeld = true;
        for (let f = 0; f < 400 && r.particles.length; f++) {
            r.draw(16);
            if (!r.particles.length) { break; }
            const lp = r.particles[0];
            assertTrue(lp.vy <= lp.vmax + 1e-9, 'fall speed capped at terminal velocity');
            if (lp.y < y0) { sawRise = true; }
            if (Math.abs(lp.x - x0) > 0.5) { sawSway = true; }
            assertTrue(Math.abs(lp.x - x0) < 10, 'sway stays local to the bush');
            if (lp.landed && landedFrame < 0) { landedFrame = f; }
            if (landedFrame >= 0 && !lp.landed) { restHeld = false; }
            if (lp.landed) { assertEqual(lp.y, lp.groundY, 'rests exactly on its own groundY'); }
        }
        assertTrue(sawRise, 'leaves rise first (ejected upward)');
        assertTrue(sawSway, 'leaves flutter sideways while falling');
        assertTrue(landedFrame > 20, 'the fall is SLOW (landed at frame ' + landedFrame + ')');
        assertTrue(restHeld, 'once landed, a leaf stays landed');
        assertEqual(r.particles.length, 0, 'all leaves fade out and expire');
    } finally {
        Math.random = origRandom;
    }
});

test('render: M12 slice 4 plunge_pos — linear glide + arc, delayed fade, south gone', () => {
    const H = R.PLUNGE_HOP_MS, S = R.PLUNGE_SINK_MS;
    const pl = { t: 0, x0: 0, y0: 0, ix: 24, iy: -24 };
    let p = R.plunge_pos(pl, false);
    assertEqual(p.x, 0); assertEqual(p.y, 0); assertEqual(p.alpha, 1); assertTrue(!p.gone);
    pl.t = H / 2;
    p = R.plunge_pos(pl, false);
    assertEqual(p.x, 12, 'linear glide: 50% of the horizontal way at mid-hop');
    assertEqual(p.y, -12 - 10, 'arc peak: 50% of the way minus the 10px hop');
    pl.t = H;
    p = R.plunge_pos(pl, false);
    assertEqual(p.x, 24); assertEqual(p.y, -24); assertEqual(p.alpha, 1); assertTrue(!p.gone);
    pl.t = H + S * 0.2;
    p = R.plunge_pos(pl, false);
    assertEqual(p.alpha, 1, 'fade delayed: full alpha early in the sink');
    assertTrue(Math.abs(p.y - (-24 + 2.8)) < 1e-9, 'sinking has started');
    pl.t = H + S / 2;
    p = R.plunge_pos(pl, false);
    assertEqual(p.x, 24);
    assertTrue(Math.abs(p.y - (-24 + 7)) < 1e-9, 'sinks 7px at mid-sink');
    assertTrue(Math.abs(p.alpha - (1 - 0.15 / 0.65)) < 1e-9, 'fading after the delay');
    pl.t = H + S;
    p = R.plunge_pos(pl, false);
    assertTrue(p.gone, 'gone after the sink');
    const south = { t: H + 1, x0: 0, y0: 0, ix: 0, iy: 56, south: true };
    assertTrue(R.plunge_pos(south, false).gone, 'south: gone after the hop (behind the deck)');
    pl.t = 0;
    p = R.plunge_pos(pl, true);
    assertEqual(p.x, 24, 'reduced: at the impact point immediately');
    assertEqual(p.y, -24, 'reduced: no hop arc');
});

test('render: M12 slice 4 start_plunge — every edge jumps; water impact in the margin, south behind the deck', () => {
    const r = new R.Renderer(fake_canvas());
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.toudou.lastX = null; r.toudou.lastY = null;
    assertTrue(r.start_plunge(2, 7, 9), 'south edge: the jump starts');
    assertTrue(r.plunge.south === true, 'south flag set');
    assertEqual(r.plunge.iy, 9 * 32 + 16 + 64, 'south target well past the deck top');
    assertEqual(r.plunge.ix, 7 * 32 + 16, 'south target keeps the column');
    assertTrue(r.start_plunge(0, 7, 1), 'top edge: plunge starts');
    assertTrue(!r.plunge.south, 'water edge: not south');
    assertEqual(r.plunge.ix, 7 * 32 + 16, 'impact x = edge cell center x');
    assertEqual(r.plunge.iy, 1 * 32 + 16 - 36, 'impact 36px above the center (max without screen clipping)');
    assertEqual(r.plunge.x0, 7 * 32 + 16, 'start = last drawn (fallback: cell center x)');
    assertEqual(r.plunge.y0, 1 * 32 + 16 - 7, 'fallback start y raised by the literal lift (thermos review 2026-12-22)');
    r.toudou.lastX = 100; r.toudou.lastY = 60;
    r.start_plunge(3, 0, 5);
    assertEqual(r.plunge.x0, 100, 'start x = last drawn x (mid-glide rule)');
    assertEqual(r.plunge.y0, 60, 'start y = last drawn y');
    assertEqual(r.plunge.ix, 16 - 36, 'left edge: impact 36px left of the center');
});

test('render: M12 slice 4 off_grid wiring — plunge starts, poof defers, splash at impact, reappear at the end', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 0, state: 'placing', x: 7, y: 0, mine_state: {}, arrows: [] };
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.resync_pickups = function() {};
    r.mark_board_dirty = function() {};
    const calls = { burst: [], text: [] };
    r.burst = function(x, y) { calls.burst.push([x, y]); };
    r.smoke_burst = function(x, y) { calls.burst.push([x, y]); };
    r.float_text = function(x, y) { calls.text.push([x, y]); };
    r.toudou.lastX = 240; r.toudou.lastY = 48;
    r.apply_events([{ kind: 'off_grid', x: 7, y: 0, dir: 0 },
        { kind: 'poof', reason: 'sortie', x: 7, y: 0 }]);
    assertTrue(!!r.plunge, 'the plunge started on the off_grid');
    assertEqual(r.plunge.x0, 240, 'plunge starts from the last drawn position');
    assertEqual(r.plunge.iy, 16 - 36, 'impact inside the top water margin (36px out)');
    assertTrue(r.pendingPoof === true, 'the poof reappear is DEFERRED');
    assertEqual(calls.burst.length, 0, 'no poof burst yet (deferred)');
    assertTrue(!r.toudou.poof, 'no poof cloud yet');
    assertEqual(r.particles.length, 0, 'no splash before the impact');
    r.update_fx_anims(R.PLUNGE_HOP_MS + 10);
    const droplets = r.particles.filter((p) => p.shape === 'circle');
    const rings = r.particles.filter((p) => p.shape === 'ring');
    assertEqual(droplets.length, 26, 'twenty-six droplets at impact');
    assertEqual(rings.length, 2, 'two surface ripples');
    assertTrue(droplets.every((p) => p.vy < 0), 'droplets fan upward');
    assertEqual(r.plunge.splashed, true);
    r.update_fx_anims(50);
    assertEqual(r.particles.filter((p) => p.shape === 'ring').length, 2, 'splash fires once (two ripples)');
    r.update_fx_anims(R.PLUNGE_SINK_MS + R.PLUNGE_BEAT_MS + 100);
    assertTrue(!r.plunge, 'plunge cleared at the end');
    assertTrue(r.pendingPoof === false, 'pending poof consumed');
    assertEqual(calls.burst.length, 1, 'the deferred poof burst fired');
    assertDeepEqual(calls.burst[0], [7 * 32 + 16, 0 * 32 + 16 - 7],
        'reappear burst at the START cell raised by the literal lift (run was reset by the engine; thermos review 2026-12-22)');
    assertTrue(!!r.toudou.poof, 'poof cloud plays at the reappear');
    assertEqual(r.toudou.poof.x, 7 * 32 + 16, 'cloud at the start cell x');
    assertEqual(r.toudou.poof.y, 0 * 32 + 16 - 7, 'cloud y raised by the lift at the start cell');
    assertEqual(calls.text.length, 1, 'one float text at the reappear');
    assertEqual(calls.text[0][1], 0 * 32 + 16 - 7 - r.cell * 0.6, 'float text above the lifted reappear y');
    const r2 = new R.Renderer(fake_canvas());
    r2.run = { dir: 2, state: 'placing', x: 7, y: 9, mine_state: {}, arrows: [] };
    r2.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r2.resync_pickups = function() {};
    r2.apply_events([{ kind: 'off_grid', x: 7, y: 9, dir: 2 }]);
    assertTrue(!!r2.plunge, 'south edge: the jump starts');
    assertTrue(r2.plunge.south === true, 'south flag set');
    assertEqual(r2.toudou.anim, 'toudou_idle', 'south edge: no dizzy anymore');
    assertTrue(r2.shakeT === 0, 'south edge: no shake');
    r2.update_fx_anims(R.PLUNGE_HOP_MS + 10);
    const southDroplets = r2.particles.filter((p) => p.shape === 'circle');
    const southRings = r2.particles.filter((p) => p.shape === 'ring');
    assertEqual(southDroplets.length, 26, 'south edge: splash droplets at the deck waterline');
    assertEqual(southRings.length, 2, 'south edge: two ripples at the deck waterline');
    assertTrue(southDroplets.every((p) => Math.abs(p.y - (R.RENDER_H - 16)) < 20),
        'south splash droplets originate at the deck edge (DECK_TOP_Y)');
});

test('render: M12 slice 4 splash — small droplets in the pond palette, ring expands; reduced motion variant', () => {
    const r = new R.Renderer(fake_canvas());
    r.splash(100, 50);
    const droplets = r.particles.filter((p) => p.shape === 'circle');
    const rings = r.particles.filter((p) => p.shape === 'ring');
    assertEqual(droplets.length, 26, 'twenty-six droplets');
    assertEqual(rings.length, 2, 'two ripples');
    assertTrue(droplets.every((p) => p.vy < 0 && p.grav > 0), 'droplets up, gravity down');
    assertTrue(droplets.every((p) =>
        Math.atan2(Math.abs(p.vx), Math.abs(p.vy)) <= Math.PI / 6 + 1e-9),
        'droplets jet within 30° of vertical (more vertical splash)');
    assertTrue(rings.every((p) => p.r1 > p.r0), 'ripples expand');
    assertTrue(rings[1].life < 0, 'second ripple starts delayed');
    const palette = new Set([R.W_BASE].concat(R.W_GLINT_STEPS.filter(Boolean)));
    assertTrue(droplets.every((p) => palette.has(p.color)),
        'every droplet color is in the W_BASE / W_GLINT_STEPS palette');
    assertEqual(rings[0].color, R.W_GLINT_STEPS[3], 'first ripple color from the glint steps');
    assertEqual(rings[1].color, R.W_GLINT_STEPS[4], 'second ripple color from the glint steps');
    assertTrue(droplets.every((p) => p.size <= 1.8 && p.radd === 0.35),
        'droplets are small with a low radius floor');
    const ctx = { clearRect: function() {}, save: function() {}, restore: function() {},
        translate: function() {}, rotate: function() {}, beginPath: function() {},
        ellipse: function() {}, fill: function() {}, fillRect: function() {},
        arc: function() {}, stroke: function() {},
        set strokeStyle(v) {}, set lineWidth(v) {},
        set globalAlpha(v) { this._ga = v; }, get globalAlpha() { return this._ga; } };
    const r2 = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r2.screen_name = 'game';
    r2.map = {};
    r2.build_bg = function() {};      // this test owns the ring ripple, not backgrounds
    r2.splash(100, 50);
    const ring = r2.particles.find((p) => p.shape === 'ring');
    const r0 = ring.r;
    r2.draw(200);
    assertTrue(ring.r > r0, 'ring radius grows with life');
    const r3 = new R.Renderer(fake_canvas());
    r3.reduced = true;
    r3.splash(100, 50);
    assertEqual(r3.particles.filter((p) => p.shape === 'circle').length, 5, 'reduced: five droplets');
    assertEqual(r3.particles.filter((p) => p.shape === 'ring').length, 0, 'reduced: no ring');
});

test('render: confetti — particle stream over 500 ms, leaf-style fall and floor rest', () => {
    const r = new R.Renderer(fake_canvas());
    r.confetti_burst(100, 50, 90);
    assertEqual(r.particles.length, 92, '92 confetti motes');
    assertTrue(r.particles.every((p) => p.size === 1.5),
        'every mote shares one unique size, smaller than the bush leaves');
    assertTrue(r.particles.every((p) => p.shape === 'star' || p.shape === 'circle'),
        'star and circle mote shapes kept');
    const palette = new Set(['#ffd166', '#ff9fb8', '#9cc3f5', '#7ed491', '#c3a6ff']);
    assertTrue(r.particles.every((p) => palette.has(p.color)), 'confetti palette kept');
    // Spawn stream: negative life is the spawn delay, staggered over 500 ms.
    assertTrue(r.particles.every((p) => p.life <= 0 && p.life >= -500),
        'motes hold at the spawn point until their delay elapses');
    assertTrue(Math.max.apply(null, r.particles.map((p) => -p.life)) > 400,
        'the stream really spreads over the period');
    // Initial velocity: within 45° of straight up, pointing upwards.
    assertTrue(r.particles.every((p) => p.vy < 0 &&
        Math.atan2(Math.abs(p.vx), Math.abs(p.vy)) <= Math.PI / 4 + 1e-9),
        'initial velocity within 45° upwards');
    // Leaf-style fall contract: flutter flag, sway phase, capped terminal
    // speed, per-mote ground line below the burst point, rest then fade.
    // The horizontal drag makes the sideways speed diminish over time.
    assertTrue(r.particles.every((p) => p.flutter === true && p.sway === 0.02 &&
        p.grav === 0.0004 && p.vmax === 0.045 && p.vdrag === 0.004 && p.drag === undefined),
        'leaf fall physics with diminishing horizontal speed');
    assertTrue(r.particles.every((p) => p.ph >= 0 && p.ph < 6.28), 'sway phase randomized');
    assertTrue(r.particles.every((p) => p.groundY <= 90 && p.groundY > 90 - 12),
        'each mote lands on its own ground line');
    assertTrue(r.particles.every((p) => p.rest >= 400 && p.rest <= 700), 'floor rest staged');
    // Half a second in: the early motes are airborne (the earliest landing
    // needs the rise plus the fall to the ground line, over 800 ms after
    // spawn), the late ones still wait for their delay, nothing expired.
    for (let f = 0; f < 30; f++) { r.update_particles(16); }
    assertEqual(r.particles.length, 92, 'no mote expired within 480 ms');
    assertTrue(r.particles.every((p) => !p.landed), 'no mote landed within 480 ms');
    assertTrue(r.particles.some((p) => p.life < 0), 'late motes still wait for their delay');
    assertTrue(r.particles.every((p) => p.vy <= 0.045 + 1e-9),
        'no mote falls faster than the terminal speed');
    assertTrue(r.particles.some((p) => p.vy > 0), 'motes are falling back down');
    // The sway moves a flying mote sideways even without horizontal speed.
    const s = r.particles[0];
    s.vx = 0; s.vy = -0.1; s.ph = 0; s.life = 0;
    const sx = s.x;
    r.update_particles(16);
    assertTrue(s.x !== sx, 'sway drifts the mote sideways');
    // The horizontal drag diminishes the sideways speed instead of letting
    // it drift at a constant rate (deterministic: one damped frame).
    const d = r.particles[2];
    d.vx = 0.1; d.vy = -0.1; d.sway = 0; d.life = 0;
    r.update_particles(16);
    assertTrue(Math.abs(d.vx) < 0.1 && Math.abs(d.vx) > 0,
        'horizontal speed diminishes over time, vx=' + d.vx);
    // Staged disappearance, deterministic: land a mote on its ground line,
    // check the rest, then the fade and the expiry.
    const m = r.particles[1];
    m.y = m.groundY - 1; m.vx = 0; m.vy = 0.045; m.sway = 0; m.life = 0;
    r.update_particles(32);
    assertTrue(m.landed && m.y === m.groundY, 'mote lands on its ground line');
    m.life = m.landT + m.rest + 100;
    r.update_particles(16);
    assertTrue(m.fade > 0 && m.fade < 1, 'fade stage starts past the floor rest');
    assertTrue(m.y === m.groundY, 'landed mote stays on the ground while fading');
    r.update_particles(200);
    assertTrue(r.particles.indexOf(m) === -1, 'mote expires after the fade');
    // Every mote is gone once spawned, landed, rested and faded.
    let guard = 0;
    while (r.particles.length && guard++ < 400) { r.update_particles(16); }
    assertEqual(r.particles.length, 0, 'all motes expire after landing, rest and fade');
    const r2 = new R.Renderer(fake_canvas());
    r2.reduced = true;
    r2.confetti_burst(100, 50, 90);
    assertEqual(r2.particles.length, 4, 'reduced: four motes');
    assertTrue(r2.particles.every((p) => p.sway === 0), 'reduced: no sway');
    assertTrue(r2.particles.every((p) => p.life === 0), 'reduced: all spawn at once');
});

test('render: M12 slice 4 draw — the plunge clock drives Toudou position and the sunk state hides him', () => {
    let lastTranslate = null, spriteCalls = 0;
    const ctx = { clearRect: function() {}, save: function() {}, restore: function() {},
        translate: function(x, y) { lastTranslate = [x, y]; },
        rotate: function() {}, beginPath: function() {}, ellipse: function() {},
        fill: function() {}, fillRect: function() {}, stroke: function() {},
        set globalAlpha(v) { this._ga = v; }, get globalAlpha() { return this._ga; },
        set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {} };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r.screen_name = 'game';
    r.map = {};
    r.build_bg = function() {};       // this test owns the plunge clock, not backgrounds
    r.run = { dir: 0, state: 'placing', x: 7, y: 0, mine_state: {}, arrows: [], katanas: [] };
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.sprite = function() { spriteCalls++; };
    r.draw_butterfly = function() {};
    r.frames = {};
    r.toudou.lastX = 240; r.toudou.lastY = 48;
    r.start_plunge(0, 7, 0);
    r.draw(0);
    assertDeepEqual(lastTranslate, [240, 48], 't=0: drawn at the last drawn position');
    r.plunge.t = R.PLUNGE_HOP_MS / 2;
    r.draw(0);
    assertDeepEqual(lastTranslate, [240, 48 + (-20 - 48) * 0.5 - 10],
        'mid-hop: linear glide plus the arc');
    r.plunge.t = R.PLUNGE_HOP_MS + R.PLUNGE_SINK_MS + 1;
    spriteCalls = 0;
    r.draw(0);
    assertEqual(spriteCalls, 0, 'sunk: Toudou is not drawn');
});

test('render: M12 slice 4 poof smoke — low initial velocity, a FEW px of rise that eases to a stop, growing fade', () => {
    const origRandom = Math.random;
    Math.random = () => 0.5;
    try {
        const radii = []; // widest particle row per frame (puffs grow)
        let frameWidths = null; // non-null only while drawing particles
        let arcCalls = 0;
        const ctx = { clearRect: function() {}, save: function() {}, restore: function() {},
            translate: function() {}, rotate: function() {}, beginPath: function() {},
            ellipse: function() {}, fill: function() {}, stroke: function() {},
            fillRect: function(x, y, w, h) {
                if (!frameWidths) { return; }
                assertTrue(Number.isInteger(x) && Number.isInteger(y) &&
                    Number.isInteger(w) && Number.isInteger(h),
                    'particle fillRect on integer world px (' + [x, y, w, h].join(',') + ')');
                frameWidths.push(w);
            },
            arc: function(x, y, r) { arcCalls++; },
            set globalAlpha(v) {
                assertTrue(v >= 0 && v <= 1, 'globalAlpha stays in [0,1] (got ' + v + ')');
                this._ga = v;
            },
            get globalAlpha() { return this._ga; },
            set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {} };
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
        r.screen_name = 'game';
        r.map = {};
        r.build_bg = function() {};   // this test owns smoke physics, not backgrounds
        // Capture particle rows only (other draw paths may use fillRect freely).
        const origDrawParticles = r.draw_particles;
        r.draw_particles = function() {
            frameWidths = [];
            origDrawParticles.call(r);
            if (frameWidths.length) { radii.push(Math.max.apply(null, frameWidths)); }
            frameWidths = null;
        };
        r.smoke_burst(80, 80);
        assertEqual(r.particles.length, 12, 'twelve puffs');
        const p0 = r.particles[0];
        assertEqual(p0.shape, 'smoke');
        assertTrue(p0.vy < 0 && p0.vy >= -0.02, 'low initial UPWARD velocity (' + p0.vy + ')');
        assertTrue(Math.abs(p0.vx) <= 0.01, 'very low horizontal velocity');
        const y0 = p0.y, x0 = p0.x;
        let minY = y0, rose = false;
        for (let f = 0; f < 200 && r.particles.length; f++) {
            r.draw(16);
            if (!r.particles.length) { break; }
            const p = r.particles[0];
            assertTrue(p.vy <= 0, 'vy never goes positive (puffs never sink back)');
            if (p.y < y0) { rose = true; }
            minY = Math.min(minY, p.y);
            assertTrue(Math.abs(p.x - x0) < 8, 'sway stays local to the poof');
        }
        assertTrue(rose, 'puffs drift upwards');
        assertTrue(y0 - minY <= 10,
            'only a FEW pixels of rise (' + (y0 - minY).toFixed(1) + 'px)');
        assertTrue(radii.length > 12, 'puffs drawn every frame');
        assertTrue(radii[radii.length - 1] > radii[0],
            'puffs GROW as they drift (' + radii[0] + ' -> ' + radii[radii.length - 1] + 'px wide)');
        assertEqual(arcCalls, 0, 'no vector arcs — puffs are plotted on the pixel grid');
        assertEqual(r.particles.length, 0, 'all puffs fade out and expire');
        const r2 = new R.Renderer(fake_canvas());
        r2.reduced = true;
        r2.smoke_burst(80, 80);
        assertEqual(r2.particles.length, 3, 'reduced: three puffs');
        assertEqual(r2.particles[0].sway, 0, 'reduced: no sway');
    } finally {
        Math.random = origRandom;
    }
    // Spawn spread with real randomness: puffs start across the wider cloud.
    const r3 = new R.Renderer(fake_canvas());
    r3.smoke_burst(80, 80);
    assertTrue(r3.particles.every((p) => Math.abs(p.x - 80) <= 8 && Math.abs(p.y - 80) <= 5),
        'puffs spawn spread around the poof point');
});


test('render: M12 slice 3 — a CUT bush ejects leaves too', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 1, y: 1, mine_state: {}, arrows: [], katanas: [] };
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.apply_events([{ kind: 'move', x: 2, y: 1, dir: 1,
        katana: { x: 2, y: 1, cut: [{ x: 3, y: 1 }, { x: 2, y: 0 }] } }]);
    const leaves = r.particles.filter((p) => p.shape === 'leaf');
    assertEqual(leaves.length, 20, 'ten leaves per cut bush (2 bushes)');
    for (const p of leaves) {
        const inCell1 = p.groundY > 52 && p.groundY <= 64;
        const inCell2 = p.groundY > 20 && p.groundY <= 32;
        assertTrue(inCell1 || inCell2, 'leaf groundY in a cut cell band (' + p.groundY.toFixed(1) + ')');
    }
    assertEqual(r.fxAnims.filter((f) => f.name === 'fx_slash').length, 2,
        'slash FX still plays at each cut cell');
    assertTrue(r.boardDirty === true, 'board re-bakes without the cut bushes');
    const r2 = new R.Renderer(fake_canvas());
    r2.reduced = true;
    r2.run = { dir: 1, state: 'running', x: 1, y: 1, mine_state: {}, arrows: [], katanas: [] };
    r2.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r2.apply_events([{ kind: 'move', x: 2, y: 1, dir: 1,
        katana: { x: 2, y: 1, cut: [{ x: 3, y: 1 }] } }]);
    assertEqual(r2.particles.filter((p) => p.shape === 'leaf').length, 3,
        'reduced: three leaves per cut bush');
});

test('render: a katana consumed with an EMPTY cut — no "Coupé !" float, no shake, board still re-bakes', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 1, y: 1, mine_state: {}, arrows: [], katanas: [] };
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.apply_events([{ kind: 'move', x: 2, y: 1, dir: 1,
        katana: { x: 2, y: 1, cut: [] } }]);
    assertEqual(r.texts.filter((t) => t.text === 'Coupé !').length, 0,
        'no "Coupé !" float on an empty cut');
    assertEqual(r.shakeT, 0, 'no shake on an empty cut');
    assertEqual(r.fxAnims.filter((f) => f.name === 'fx_slash').length, 0, 'no slash FX');
    assertEqual(r.particles.filter((p) => p.shape === 'leaf').length, 0, 'no leaves');
    assertTrue(r.boardDirty === true, 'the consumed katana still leaves the bake');
});


test('render: a relaunch during a plunge cancels the old sequence (no stale poof in the new run)', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 0, state: 'placing', x: 7, y: 0, mine_state: {}, arrows: [] };
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.resync_pickups = function() {};
    r.mark_board_dirty = function() {};
    const calls = { smoke: 0, text: 0 };
    r.smoke_burst = function() { calls.smoke++; };
    r.float_text = function() { calls.text++; };
    r.toudou.lastX = 240; r.toudou.lastY = 48;
    r.apply_events([{ kind: 'off_grid', x: 7, y: 0, dir: 0 },
        { kind: 'poof', reason: 'sortie', x: 7, y: 0 }]);
    assertTrue(!!r.plunge && r.pendingPoof === true, 'plunge playing, poof deferred');
    r.bush_fx(2, 2, 'bush-a');
    // Leftover splash droplets/ripples from the drowned attempt must not
    // leak into the new run (v59 fix: launch clears the particle array).
    r.particles.push({ shape: 'circle', x: 1, y: 1, vx: 0, vy: 0, grav: 0,
        life: 0, max: 500, size: 1, color: '#ffffff' });
    r.particles.push({ shape: 'ring', x: 1, y: 1, r: 3, r0: 3, r1: 22,
        life: 0, max: 420, color: '#ffffff' });
    r.apply_events([{ kind: 'launch' }]);
    assertTrue(!r.plunge, 'the old plunge is cancelled on launch');
    assertTrue(r.pendingPoof === false, 'the deferred poof is cancelled too');
    assertEqual(r.bushFx.length, 0, 'the old attempt\'s shakes are dropped');
    assertEqual(r.particles.length, 0, 'leftover splash particles are dropped too');
    assertTrue(r.toudouHidden === false, 'not hidden');
    r.update_fx_anims(R.PLUNGE_HOP_MS + R.PLUNGE_SINK_MS + R.PLUNGE_BEAT_MS + 500);
    assertEqual(calls.smoke, 0, 'no stale poof burst in the new run');
    assertEqual(calls.text, 0, 'no stale poof text either');
    assertTrue(!r.toudou.poof, 'no stale poof cloud');
});

test('render: a zero-clock [off_grid, lost] batch leaves Toudou sunk (no inland reappear)', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 0, state: 'lost', x: 7, y: 0, mine_state: {}, arrows: [] };
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.resync_pickups = function() {};
    r.mark_board_dirty = function() {};
    const calls = { smoke: 0 };
    r.smoke_burst = function() { calls.smoke++; };
    r.toudou.lastX = 240; r.toudou.lastY = 48;
    r.apply_events([{ kind: 'off_grid', x: 7, y: 0, dir: 0 },
        { kind: 'lost', reason: 'temps' }]);
    assertTrue(!!r.plunge, 'the plunge started');
    assertTrue(r.plunge.final === true, 'the plunge is marked final by the lost event');
    r.update_fx_anims(R.PLUNGE_HOP_MS + R.PLUNGE_SINK_MS + R.PLUNGE_BEAT_MS + 100);
    assertTrue(!r.plunge, 'the sequence ends');
    assertTrue(r.toudouHidden === true, 'Toudou stays SUNK — no resume of normal drawing');
    assertEqual(calls.smoke, 0, 'no poof visual (there was no poof event)');
    assertTrue(!r.toudou.poof, 'no poof cloud');
    r.run.state = 'placing';
    r.apply_events([{ kind: 'launch' }]);
    assertTrue(r.toudouHidden === false, 'launch clears the hidden state');
});

test('render: a katana cut cancels the shake on the cut cell; poof/launch drop all shakes', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 2, y: 1, mine_state: {}, arrows: [], katanas: [] };
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.mark_board_dirty = function() {};
    r.bush_fx(3, 1, 'bush-a');
    r.bush_fx(2, 0, 'bush-b');
    assertEqual(r.bushFx.length, 2, 'two shakes in flight');
    // the katana cuts (3,1) — its shake must die with the bush
    r.apply_events([{ kind: 'move', x: 2, y: 1, dir: 1,
        katana: { x: 2, y: 1, cut: [{ x: 3, y: 1 }] } }]);
    assertTrue(!r.bush_fx_at(3, 1), 'the CUT cell\'s shake is cancelled');
    assertTrue(!!r.bush_fx_at(2, 0), 'the other shake survives');
    r.resync_pickups = function() {};
    r.apply_events([{ kind: 'poof', reason: 'stop', x: 2, y: 1 }]);
    assertEqual(r.bushFx.length, 0, 'poof drops every shake');
    r.bush_fx(1, 1, 'bush-c');
    r.apply_events([{ kind: 'launch' }]);
    assertEqual(r.bushFx.length, 0, 'launch drops every shake');
});

test('render: reduced-motion plunge fires the splash WITH the impact (no 200 ms desync)', () => {
    const r = new R.Renderer(fake_canvas());
    r.reduced = true;
    r.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r.toudou.lastX = null; r.toudou.lastY = null;
    r.start_plunge(0, 7, 0);
    assertTrue(!!r.plunge, 'plunge started');
    assertTrue(r.plunge.splashed === true, 'splash fired immediately at t=0');
    const droplets = r.particles.filter((p) => p.shape === 'circle');
    assertEqual(droplets.length, 5, 'reduced splash droplets present from the first frame');
    assertEqual(r.particles.filter((p) => p.shape === 'ring').length, 0, 'reduced: no ring');
    // ageing past the hop must not double-splash
    r.update_plunge(R.PLUNGE_HOP_MS + 10);
    assertEqual(r.particles.filter((p) => p.shape === 'circle').length, 5, 'splash fires once');
    const r2 = new R.Renderer(fake_canvas());
    r2.reduced = true;
    r2.cell_px = function(x, y) { return { x: x * 32 + 16, y: y * 32 + 16 }; };
    r2.start_plunge(2, 7, 9);
    assertTrue(r2.plunge.splashed === true, 'south: splash fired immediately (reduced motion)');
    const southDroplets = r2.particles.filter((p) => p.shape === 'circle');
    assertEqual(southDroplets.length, 5, 'south edge: reduced splash droplets at the deck waterline');
    assertTrue(southDroplets.every((p) => Math.abs(p.y - (R.RENDER_H - 16)) < 20),
        'south reduced splash at the deck edge (DECK_TOP_Y)');
});

test('render: the shake re-marks the board dirty when its integer offset changes (baked shake)', () => {
    const r = new R.Renderer(fake_canvas());
    r.bush_fx(2, 1, 'bush-a');
    assertTrue(r.boardDirty === true, 'shake start marks the board dirty');
    r.boardDirty = false;
    let sawDirty = false, sawNonZeroDx = false;
    for (let k = 0; k < 20; k++) {
        r.update_fx_anims(16);
        const bfx = r.bush_fx_at(2, 1);
        if (!bfx) { break; }
        if (r.boardDirty) { sawDirty = true; r.boardDirty = false; }
        if (bfx.dx !== 0) { sawNonZeroDx = true; }
        assertEqual(bfx.dx, R.bush_shake_dx(bfx.t), 'dx tracks bush_shake_dx(t)');
    }
    assertTrue(sawNonZeroDx, 'the shake offset actually moved');
    assertTrue(sawDirty, 'offset changes re-mark the board dirty (the bake redraws)');
    r.update_fx_anims(R.BUSH_SHAKE_MS + 100);
    assertTrue(!r.bush_fx_at(2, 1), 'shake expired');
    assertTrue(r.boardDirty === true, 'expiry re-marks the board dirty');
});

test('render: ambient glints stay inside their region and the framebuffer', () => {
    const glints = R.gen_ambient_glints(R.make_rng(123456), 0, 32, R.RENDER_W, R.RENDER_H, 6, 1, null);
    assertTrue(glints.length > 0, 'glints generated');
    for (const g of glints) {
        assertTrue(g.x >= 0 && g.x + g.len <= R.RENDER_W,
            'glint inside the framebuffer horizontally (' + g.x + '+' + g.len + ')');
        assertTrue(g.y >= 32 && g.y < R.RENDER_H,
            'glint inside the region vertically (y=' + g.y + ')');
    }
    // a tiny region near the edges: clamping must not emit out-of-region dashes
    const small = R.gen_ambient_glints(R.make_rng(7), 100, 100, 110, 110, 6, 1, null);
    for (const g of small) {
        assertTrue(g.x >= 100 && g.x + g.len <= 110, 'clamped inside the small region x');
        assertTrue(g.y >= 100 && g.y < 110, 'clamped inside the small region y');
    }
    assertDeepEqual(R.gen_ambient_glints(R.make_rng(123456), 0, 32, R.RENDER_W, R.RENDER_H, 6, 1, null),
        glints, 'same seed -> same clamped glints');
});

test('render: landed leaves rest flat, in-flight leaves flutter (draw side)', () => {
    const rotates = [];
    let rows = [];
    const ctx = { save: function() {}, restore: function() {},
        translate: function() {}, rotate: function(a) { rotates.push(a); },
        fillRect: function(x, y, w, h) { rows.push([x, y, w, h]); },
        set globalAlpha(v) {}, set fillStyle(v) {} };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    const leaf = (over) => Object.assign({ shape: 'leaf', x: 10, y: 10, size: 3,
        color: '#58b368', life: 100, ph: 0, rot: 0.5, landed: false, fade: 0 }, over);
    const drawLeaf = (over) => {
        rows = []; rotates.length = 0;
        r.particles = [leaf(over)];
        r.draw_particles();
        return rows.length;
    };
    // size 3 -> flat: body ry = round(1.35) = 1 (3 rows) + rim ry = 2 (5 rows).
    assertEqual(drawLeaf({}), 8, 'flat leaf: body + rim fillRect rows');
    assertEqual(rotates.length, 0, 'leaves never rotate (on-grid flutter instead)');
    // flutter: sin(400/200) = 0.909 -> flap +1 -> body ry 2 (5 rows) + rim ry 3 (7 rows).
    assertEqual(drawLeaf({ life: 400 }), 12, 'in-flight leaf flutters in whole-pixel steps');
    assertEqual(rotates.length, 0, 'flutter uses no rotation');
    assertEqual(drawLeaf({ life: 900, landed: true, fade: 0.2 }), 8,
        'landed leaf rests flat (no flutter)');
    assertEqual(drawLeaf({ rot: 0 }), 8, 'reduced-motion leaf (rot = 0) never flutters');
    // Fractional simulation positions snap to the world pixel grid.
    rows = [];
    r.particles = [leaf({ x: 10.4, y: 10.6 })];
    r.draw_particles();
    assertTrue(rows.length > 0, 'leaf drawn');
    for (const [x, y, w, h] of rows) {
        assertTrue(Number.isInteger(x) && Number.isInteger(y) &&
            Number.isInteger(w) && Number.isInteger(h),
            'fillRect on integer world px: ' + [x, y, w, h].join(','));
    }
});

test('render: pixel ellipse outline is one 8-connected ring (no gaps on shallow arcs)', () => {
    // Regression: angular sampling (4*(rx+ry) steps) left the shallow
    // top/bottom arcs of ring ripples (ry ≈ 0.45*rx) in disconnected arcs —
    // 4 components at (21,9), (23,10), (25,11), (27,12), (29,13). The outline
    // now plots the exact boundary of the filled ellipse (row + column
    // extremes, same spans as _fill_pixel_ellipse).
    function plot(rx, ry) {
        const pts = new Set();
        let calls = 0;
        const ctx = { fillStyle: '',
            fillRect: function(x, y, w, h) {
                calls++;
                assertEqual(w, 1, 'outline plots 1px points');
                assertEqual(h, 1, 'outline plots 1px points');
                assertTrue(Number.isInteger(x) && Number.isInteger(y), 'on the pixel grid');
                pts.add(x + ',' + y);
            } };
        R.Renderer.prototype._stroke_pixel_ellipse.call({}, ctx, '#ffffff', 100, 100, rx, ry);
        // Thermos review: the row and column passes overlap (and the cx±dx /
        // cy±dy pairs coincide at zero deltas) — under a fading globalAlpha a
        // doubly-plotted pixel composites twice and fades late. Each point
        // must be plotted exactly once.
        assertEqual(calls, pts.size, 'no pixel plotted twice at (' + rx + ',' + ry + ')');
        return pts;
    }
    function components(pts) {
        const seen = new Set();
        let comps = 0;
        for (const p of pts) {
            if (seen.has(p)) { continue; }
            comps++;
            const stack = [p];
            seen.add(p);
            while (stack.length) {
                const xy = stack.pop().split(',').map(Number);
                for (let dx = -1; dx <= 1; dx++) {
                    for (let dy = -1; dy <= 1; dy++) {
                        const k = (xy[0] + dx) + ',' + (xy[1] + dy);
                        if (pts.has(k) && !seen.has(k)) { seen.add(k); stack.push(k); }
                    }
                }
            }
        }
        return comps;
    }
    // Production ring ripples (r grows 3 -> 22/30, ry = round(r * 0.45)), the
    // audit's gap radii, and a broad sweep including circles.
    const radii = [];
    for (let r = 1; r <= 40; r++) { radii.push([r, Math.max(1, Math.round(r * 0.45))]); }
    radii.push([21, 9], [23, 10], [25, 11], [27, 12], [29, 13], [5, 1], [10, 1], [30, 30]);
    for (const [rx, ry] of radii) {
        const pts = plot(rx, ry);
        assertEqual(components(pts), 1, 'outline is one connected ring at (' + rx + ',' + ry + ')');
        for (const p of [[100 - rx, 100], [100 + rx, 100], [100, 100 - ry], [100, 100 + ry]]) {
            assertTrue(pts.has(p[0] + ',' + p[1]),
                'extreme point plotted at (' + rx + ',' + ry + ')');
        }
    }
});
