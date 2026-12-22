// Test cases: the M12 slice 6 map cast shadow suite (SPEC §9.4) — the
// per-column depth-aware projection (shadow_band), the caster geometry and
// bake ordering, and the regression pins: mirrored bands must derive
// geometry AND pixels from the same source column, shadows must paint ON
// the opaque cut soil, and every destination rect must stay on the integer
// pixel grid. Runs the REAL set_map -> redraw_board pipeline
// headless through the shared transform-aware fake DOM
// (ange-gardien.test-fake-dom.js) — the recording context evaluates the
// projection transforms, so these tests pin effective geometry, not just raw
// pre-transform arguments. Run by ange-gardien.test.js (gjs) — do not run
// standalone.

const H = new Function('read_src', read_src('ange-gardien.test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src);

// the real frames table (the case-file wrapper receives SPRITES_SRC)
const SHADOW_SPRITES = new Function(SPRITES_SRC + '\n;return SPRITES;')();

// per-column lowest opaque rows, decoded from the packed bot string
// (charCode = 48 + row; '/' = 47 = no art in the column)
function decodeBots(f) {
    const bots = [];
    for (let x = 0; x < f.w; x++) { bots.push(f.bot.charCodeAt(x) - 48); }
    return bots;
}
function bMinOf(f) {
    return Math.min.apply(null, decodeBots(f).filter((b) => b >= 0));
}
// expected quantized strip length of a column (whole pixels, min 1)
function quantizedLp(f, bx) {
    return Math.max(1, Math.round(R.SHADOW_LEN * (bx - f.t + 1) / (f.b - f.t + 1)));
}
// expected band canvas height: the lowest quantized strip bottom
function expectedBandHeight(f) {
    const bots = decodeBots(f);
    const bMin = bMinOf(f);
    let h = 0;
    for (let x = 0; x < f.w; x++) {
        if (bots[x] < 0) { continue; }
        h = Math.max(h, bots[x] - bMin + quantizedLp(f, bots[x]));
    }
    return h;
}
// expected absolute y of a caster band's top edge (band row 0 = the bottom
// edge of the highest border pixel) for a sprite drawn at cell-center y cpY
function expectedBandTop(name, cpY, lift) {
    const f = SHADOW_SPRITES[name];
    const frameTop = f.h > R.CELL ? cpY + R.CELL / 2 - f.h - lift : cpY - f.h / 2 - lift;
    return frameTop + bMinOf(f) + 1;
}
function expectedBandBot(name, cpY, lift) {
    return expectedBandTop(name, cpY, lift) + expectedBandHeight(SHADOW_SPRITES[name]);
}
// the effective (transform-applied) destination rect the recording context
// appends to every drawImage entry as 'eff', x, y, w, h
function effOf(call) {
    const i = call.indexOf('eff');
    return i < 0 ? null : call.slice(i + 1, i + 5);
}
function assertClose(actual, expected, msg) {
    assertTrue(Math.abs(actual - expected) < 1e-9,
        (msg ? msg + ': ' : '') + 'expected ' + expected + ', got ' + actual);
}
function assertInteger(v, msg) {
    assertTrue(Math.abs(v - Math.round(v)) < 1e-9, (msg || 'value') + ' not on the integer grid: ' + v);
}

// a renderer with the REAL frames table + a truthy fake atlas, driving the
// REAL set_map -> redraw_board pipeline through the recording fake document
function shadow_renderer(cells, startX, startY) {
    const H2 = cells.length, W = cells[0].length;
    const coins = R.fresh_grid(W, H2, 0);
    const map = { tier: 0, seed: 42, w: W, h: H2, cells: cells, coins: coins,
        start: { x: startX, y: startY, dir: 1 }, budget: [9, 9, 9, 9],
        katana_stock: 0, carrots_total: 0, time: 60 };
    const r = new R.Renderer(recording_canvas());
    r.frames = SHADOW_SPRITES;
    r.atlas = { fakeAtlas: true }; // truthy: drawImage only records
    r.set_map(map, R.new_run(map));
    return r;
}
// the shadow blits in the board log: drawImage whose source is one of the
// renderer's band canvases. Band blits record ABSOLUTE dest coords
// (the shadow point draws without a translate), unlike cell_sprite blits.
function shadow_blits(r) {
    const bands = new Set();
    for (const k in (r._shadowBands || {})) { bands.add(r._shadowBands[k].cv); }
    return r.board.calls.filter((call) => call[0] === 'drawImage' && bands.has(call[1]));
}
// index of the first board call matching pred (pred receives call + index)
function call_index(r, pred) {
    for (let i = 0; i < r.board.calls.length; i++) {
        if (pred(r.board.calls[i], i)) { return i; }
    }
    return -1;
}
// index of an atlas sprite blit by frame name, at or after fromIdx (cell_sprite
// records LOCAL coords: source rect + the untranslated dest offset)
function sprite_blit_index(r, name, fromIdx) {
    const f = SHADOW_SPRITES[name];
    return call_index(r, (call, i) => i >= (fromIdx || 0) && call[0] === 'drawImage' && call[1] === r.atlas &&
        call[2] === f.x && call[3] === f.y && call[4] === f.w && call[5] === f.h);
}
// assert a caster's own/below blits exist at the positions computed from the
// packed art data (curve-following top, cell-bottom split); returns the
// number of expected portions
function assertCasterBlits(r, blits, name, cpX, cpY, lift, cellBottom, belowRowExists) {
    const f = SHADOW_SPRITES[name];
    const top = expectedBandTop(name, cpY, lift);
    const bot = expectedBandBot(name, cpY, lift);
    const dx = Math.round(cpX - f.w / 2);
    let n = 0;
    if (top < cellBottom) {
        const own = blits.find((b) => b[6] === dx && b[7] === top);
        assertTrue(!!own, name + ': own-cell blit at the curve-following top (dy=' + top + ')');
        assertEqual(own[9], Math.min(bot, cellBottom) - top, name + ': own blit height');
        assertEqual(own[8], f.w, name + ': own blit width');
        n++;
    }
    if (belowRowExists && bot > cellBottom) {
        const below = blits.find((b) => b[6] === dx && b[7] === cellBottom);
        assertTrue(!!below, name + ': below-cell blit at the cell bottom (dy=' + cellBottom + ')');
        assertEqual(below[9], bot - cellBottom, name + ': below blit height');
        n++;
    }
    return n;
}

test('render: M12 slice 6d shadow_band — per-column projection, integer geometry, mirror equivalence, cache', () => {
    const r = new R.Renderer(recording_canvas());
    r.frames = SHADOW_SPRITES;
    r.atlas = { fakeAtlas: true };
    // the packed per-column bottoms are REAL data (px_pack scans the .px) —
    // pin the curved casters so the depth-aware anchoring is verified against
    // the actual art: the mine's border spans rows 16..22, the start pad's
    // (28x28 stump, 2026-12-22) wide sole bottom reaches row 27 across the
    // 10 center columns
    const mineBots = decodeBots(SHADOW_SPRITES['mine']).filter((b) => b >= 0);
    assertEqual(Math.min.apply(null, mineBots), 16, 'mine border starts at row 16 (edge columns)');
    assertEqual(Math.max.apply(null, mineBots), 22, 'mine border reaches row 22 (center columns)');
    const startBots = decodeBots(SHADOW_SPRITES['start']).filter((b) => b >= 0);
    assertEqual(Math.max.apply(null, startBots), 27, 'start pad border reaches row 27');
    assertEqual(startBots.filter((b) => b === 27).length, 10, 'start pad bottom is a wide arc (10 center columns)');

    const f = SHADOW_SPRITES['mine'];
    const bots = decodeBots(f);
    const bMin = bMinOf(f);
    const band = r.shadow_band('mine', false);
    assertTrue(!!band && !!band.cv, 'band returned as {cv, top}');
    assertEqual(band.top, bMin + 1, 'band.top = bottom edge of the highest border pixel');
    assertEqual(band.cv.width, f.w, 'band width = sprite width');
    assertEqual(band.cv.height, expectedBandHeight(f), 'band height = lowest quantized strip bottom');
    assertEqual(band.cv.height, (f.b - bMin) + R.SHADOW_LEN,
        'with integer SHADOW_LEN the column at rBot gets the full length');
    assertEqual(band.len, R.SHADOW_LEN, 'cache entry records the knob it was built with');
    assertEqual(band.color, R.SHADOW_COLOR, 'cache entry records the color it was built with');
    // one projection draw per art column, each reading that column's own rows
    // [t..bots[x]] as a 1px-wide source rect
    const draws = band.cv.calls.filter((c) => c[0] === 'drawImage');
    assertEqual(draws.length, bots.filter((b) => b >= 0).length, 'one projection draw per art column');
    for (const d of draws) {
        const col = d[2]; // source x in silhouette-canvas coords = column index
        assertTrue(col >= 0 && col < f.w && bots[col] >= 0, 'draw reads an art column');
        assertEqual(d[3], f.t, 'column source starts at the global top row');
        assertEqual(d[4], 1, 'column source rect is 1px wide');
        assertEqual(d[5], bots[col] - f.t + 1, 'column source height = its own border - top + 1');
        assertEqual(d[8], 1, 'column dest is 1px wide');
        assertEqual(d[9], bots[col] - f.t + 1, 'column dest height matches (pre-scale)');
        // the transform-aware context evaluates the projection: the EFFECTIVE
        // dest rect must sit on the integer grid, anchored under the column's
        // own border pixel, with the quantized strip length
        const e = effOf(d);
        assertTrue(!!e, 'effective dest rect recorded');
        for (let i = 0; i < 4; i++) { assertInteger(e[i], 'mine column ' + col + ' eff[' + i + ']'); }
        assertClose(e[0], col, 'mine column ' + col + ': effective dest column');
        assertClose(e[1], bots[col] - bMin, 'mine column ' + col + ': effective strip top under its own border');
        assertClose(e[2], 1, 'mine column ' + col + ': effective width');
        assertClose(e[3], quantizedLp(f, bots[col]), 'mine column ' + col + ': effective quantized strip length');
    }
    // the silhouette tint is unchanged, via the canonical helper's cache
    // (keyed name|color)
    const sil = r._shadowSils['mine|' + R.SHADOW_COLOR];
    assertTrue(!!sil, 'silhouette cached via tinted_frame under name|color');
    assertEqual(sil.calls.find((c) => c[0] === 'fillRect')[5], R.SHADOW_COLOR,
        'silhouette filled with SHADOW_COLOR');
    // cache: same name -> same band object
    assertTrue(r.shadow_band('mine', false) === band, 'band cached per name');
    // missing frame -> null, never a crash
    assertEqual(r.shadow_band('no-such-sprite', false), null, 'missing frame -> null');

    // MIRROR EQUIVALENCE: a mirrored band must be the plain band flipped
    // horizontally — every source column keeps its own contact row and strip
    // length, only the destination column mirrors. Geometry and pixels come
    // from the same source column, on asymmetric art (carrot, toggle) too.
    for (const name of ['carrot', 'toggle']) {
        const sf = SHADOW_SPRITES[name];
        const plain = r.shadow_band(name, false);
        const mirror = r.shadow_band(name, true);
        assertTrue(mirror !== plain, name + ': mirror is a separate cache entry');
        assertEqual(mirror.top, bMinOf(sf) + 1, name + ': mirror band top matches');
        assertEqual(mirror.cv.height, expectedBandHeight(sf), name + ': mirror band height matches');
        const pDraws = plain.cv.calls.filter((c) => c[0] === 'drawImage');
        const mDraws = mirror.cv.calls.filter((c) => c[0] === 'drawImage');
        assertEqual(mDraws.length, pDraws.length,
            name + ': mirror projects every art column (no column skipped or doubled)');
        for (const md of mDraws) {
            const j = md[2]; // source column the mirrored draw reads
            const pd = pDraws.find((d) => d[2] === j);
            assertTrue(!!pd, name + ': mirror source column ' + j + ' exists in the plain band');
            const me = effOf(md), pe = effOf(pd);
            assertClose(me[1], pe[1], name + ' col ' + j + ': mirror contact row = plain contact row');
            assertClose(me[3], pe[3], name + ' col ' + j + ': mirror strip length = plain strip length');
            assertClose(me[0], sf.w - 1 - pe[0], name + ' col ' + j + ': mirror dest column is the horizontal flip');
            assertClose(me[2], 1, name + ' col ' + j + ': mirror effective width');
            for (let i = 0; i < 4; i++) { assertInteger(me[i], name + ' col ' + j + ' mirror eff[' + i + ']'); }
        }
    }
});

test('render: M12 slice 6d caster geometry + bake ordering — wall, mine, bush, start (fake DOM)', () => {
    // 3x3 map, column 0 stacked: wall (0,0) / mine (0,1) / bush (0,2),
    // start at (2,2). Board origin (32,32), cell 32.
    const cells = R.fresh_grid(3, 3, R.CELL_EMPTY);
    cells[0][0] = R.CELL_WALL;
    cells[1][0] = R.CELL_MINE;
    cells[2][0] = R.CELL_BUSH;
    cells[2][2] = R.CELL_START;
    const r = shadow_renderer(cells, 2, 2);
    const blits = shadow_blits(r);
    const wallName = R.autotile_sprite_name('wall', R.autotile_cell_mask(3, 3, cells, 0, 0));
    const bushName = R.BUSH_SPRITES[R.bush_sprite_index(42, 0, 2)];
    // expected blits, computed from the packed art data (curve-following top,
    // cell-bottom split, board clipping)
    let expected = 0;
    expected += assertCasterBlits(r, blits, wallName, 48, 48, 0, 64, true);    // wall (0,0)
    expected += assertCasterBlits(r, blits, 'mine', 48, 80, 0, 96, true);      // mine (0,1)
    expected += assertCasterBlits(r, blits, bushName, 48, 112, 8, 128, true);  // bush (0,2), lift 8
    expected += assertCasterBlits(r, blits, 'start', 112, 112, 0, 128, false); // start (2,2), below clipped
    assertEqual(blits.length, expected, 'exactly the expected shadow blits');
    for (const b of blits) {
        assertTrue(b[7] + b[9] <= 32 + 3 * 32, 'no shadow past the board bottom (clipped)');
        // band blits draw without a translate: effective rect == raw dest rect,
        // on the integer grid
        const e = effOf(b);
        assertClose(e[0], b[6], 'blit effective dx = raw dx');
        assertClose(e[1], b[7], 'blit effective dy = raw dy');
        assertClose(e[2], b[8], 'blit effective width = raw width');
        assertClose(e[3], b[9], 'blit effective height = raw height');
        for (let i = 0; i < 4; i++) { assertInteger(e[i], 'blit eff[' + i + ']'); }
    }
    // ordering: the wall's below-cell blit (dy=64) is painted in cell (0,1)'s
    // pass, AFTER its grass layer (the every-other-tile darken at 32,64) and
    // BEFORE the mine sprite that sits on the cell
    const wallBelow = blits.find((b) => b[6] === 32 && b[7] === 64);
    assertTrue(!!wallBelow, 'wall below-cell blit present');
    const darkenIdx = call_index(r, (c) => c[0] === 'fillRect' && c[1] === 32 && c[2] === 64 &&
        c[3] === 32 && c[4] === 32 && c[5] === 'rgba(10,40,5,0.08)');
    const mineIdx = sprite_blit_index(r, 'mine');
    assertTrue(darkenIdx >= 0 && r.board.calls.indexOf(wallBelow) > darkenIdx,
        'wall shadow painted after the receiver\'s grass layer');
    assertTrue(mineIdx > r.board.calls.indexOf(wallBelow),
        'the receiver\'s own object drawn over the received shadow');
    // the mine's below-cell blit (dy=96) lands on the bush cell (0,2): painted
    // in that cell's pass, before the bush sprite (which occludes it)
    const mineBelow = blits.find((b) => b[6] === 36 && b[7] === 96);
    assertTrue(!!mineBelow, 'mine below-cell blit present');
    const bushIdx = sprite_blit_index(r, bushName);
    assertTrue(r.board.calls.indexOf(mineBelow) < bushIdx,
        'received shadow painted before the receiving cell\'s own tall sprite');
});

test('render: M12 slice 6d adjacent walls tile seamlessly; a wall hides the shadow it receives', () => {
    // 3x3: walls at (0,0), (1,0) (same row -> their below-cell shadows must
    // tile contiguously) and (0,1) (south of (0,0) -> it covers the shadow
    // (0,0) casts onto its top band); start at (2,2)
    const cells = R.fresh_grid(3, 3, R.CELL_EMPTY);
    cells[0][0] = R.CELL_WALL;
    cells[0][1] = R.CELL_WALL;
    cells[1][0] = R.CELL_WALL;
    cells[2][2] = R.CELL_START;
    const r = shadow_renderer(cells, 2, 2);
    const blits = shadow_blits(r);
    const a = blits.find((b) => b[6] === 32 && b[7] === 64);
    const b2 = blits.find((b) => b[6] === 64 && b[7] === 64);
    assertTrue(!!a && !!b2, 'both same-row wall below-cell blits present');
    assertEqual(a[6] + a[8], b2[6], 'adjacent wall shadows tile contiguously (no gap, no overlap)');
    assertEqual(a[8], 32, 'wall shadow spans exactly its cell width (zero drift)');
    // the shadow (0,0) casts onto (0,1)'s top band is painted in (0,1)'s pass
    // BEFORE the (0,1) wall variant -> hidden under it (a wall hides the
    // shadow it receives). The first 32x40 blit in the log is the (0,0) wall
    // itself (row 0's pass) — take the first one AFTER the blit.
    const aIdx = r.board.calls.indexOf(a);
    let variantIdx = -1;
    for (let i = aIdx + 1; i < r.board.calls.length; i++) {
        const c = r.board.calls[i];
        if (c[0] === 'drawImage' && c[1] === r.atlas && c[4] === 32 && c[5] === 40) {
            variantIdx = i; break;
        }
    }
    assertTrue(variantIdx > aIdx, 'received shadow painted under the receiving wall variant');
});

test('render: M12 slice 6d lowered walls cast nothing', () => {
    // 3x2: raised wall (0,0), lowered wall (1,0), start (2,1)
    const cells = R.fresh_grid(3, 2, R.CELL_EMPTY);
    cells[0][0] = R.CELL_WALL;
    cells[0][1] = R.CELL_WALL_DOWN;
    cells[1][2] = R.CELL_START;
    const r = shadow_renderer(cells, 2, 1);
    const blits = shadow_blits(r);
    const wallName = R.autotile_sprite_name('wall', R.autotile_cell_mask(3, 2, cells, 0, 0));
    let expected = 0;
    expected += assertCasterBlits(r, blits, wallName, 48, 48, 0, 64, true);   // raised wall (0,0)
    expected += assertCasterBlits(r, blits, 'start', 112, 80, 0, 96, false);  // start (2,1), below clipped
    assertEqual(blits.length, expected, 'only the raised wall and the start cast');
    assertTrue(!blits.find((b) => b[6] === 64), 'lowered wall casts nothing (dx=64 column empty)');
});

test('render: M12 slice 6d toggle — mirrored when thrown, suppressed during the throw FX', () => {
    // 2x2: toggle (0,0), start (1,1)
    const cells = R.fresh_grid(2, 2, R.CELL_EMPTY);
    cells[0][0] = R.CELL_TOGGLE;
    cells[1][1] = R.CELL_START;
    const r = shadow_renderer(cells, 1, 1);
    let blits = shadow_blits(r);
    let expected = 0;
    expected += assertCasterBlits(r, blits, 'toggle', 48, 48, 0, 64, true);   // toggle (0,0)
    expected += assertCasterBlits(r, blits, 'start', 80, 80, 0, 96, false);   // start (1,1), below clipped
    assertEqual(blits.length, expected, 'toggle + start blits');
    const tTop = expectedBandTop('toggle', 48, 0);
    const toggleOwn = blits.find((b) => b[6] === 36 && b[7] === tTop);
    assertTrue(!!toggleOwn, 'toggle own-cell blit at the curve-following top');
    assertTrue(toggleOwn[1] === r._shadowBands['toggle'].cv, 'unthrown toggle uses the plain band');
    // thrown: the mirrored band. NOTE: the recording fake's clearRect only
    // LOGS — re-bakes accumulate in board.calls, so empty the log first.
    r.board.calls.length = 0;
    r.toggleFlipped = true;
    r.redraw_board();
    blits = shadow_blits(r);
    const thrownOwn = blits.find((b) => b[6] === 36 && b[7] === tTop);
    assertTrue(!!thrownOwn && thrownOwn[1] === r._shadowBands['toggle|mirror'].cv,
        'thrown toggle uses the mirrored band');
    // mid-throw FX: the baked toggle sprite is suppressed -> no shadow either
    r.board.calls.length = 0;
    r.toggleFlipped = false;
    r.fxAnims = [{ name: 'fx_toggle_throw', cell: { x: 0, y: 0 }, t: 0 }];
    r.redraw_board();
    blits = shadow_blits(r);
    assertEqual(blits.length, 1, 'throw FX suppresses the toggle shadow (only the start casts)');
    assertTrue(!blits.find((b) => b[6] === 36), 'no shadow from the toggle column');
});

test('render: M12 slice 6d mine arming, bush shake offset and katana cut follow in the bake', () => {
    // 3x2: mine (0,0), bush (1,0), start (2,1)
    const cells = R.fresh_grid(3, 2, R.CELL_EMPTY);
    cells[0][0] = R.CELL_MINE;
    cells[0][1] = R.CELL_BUSH;
    cells[1][2] = R.CELL_START;
    const r = shadow_renderer(cells, 2, 1);
    const bushName = R.BUSH_SPRITES[R.bush_sprite_index(42, 1, 0)];
    let blits = shadow_blits(r);
    let expected = 0;
    expected += assertCasterBlits(r, blits, 'mine', 48, 48, 0, 64, true);      // mine (0,0)
    expected += assertCasterBlits(r, blits, bushName, 80, 48, 8, 64, true);    // bush (1,0), lift 8
    expected += assertCasterBlits(r, blits, 'start', 112, 80, 0, 96, false);  // start (2,1)
    assertEqual(blits.length, expected, 'mine own+below, bush own, start own');
    const mTop = expectedBandTop('mine', 48, 0);
    const mineOwn = blits.find((b) => b[6] === 36 && b[7] === mTop);
    assertTrue(!!mineOwn && mineOwn[1] === r._shadowBands['mine'].cv, 'unarmed mine band');
    // armed: the mine-armed silhouette (log cleared — the recording fake's
    // clearRect only logs, re-bakes accumulate)
    r.board.calls.length = 0;
    r.armedMines['0,0'] = true;
    r.redraw_board();
    blits = shadow_blits(r);
    assertTrue(blits.find((b) => b[6] === 36 && b[7] === mTop)[1] === r._shadowBands['mine-armed'].cv,
        'armed mine switches the shadow silhouette');
    // bush shake: the shadow follows the baked integer dx offset (the shake
    // swaps the sprite to bush-a, whose own curve sets the band top)
    r.board.calls.length = 0;
    r.bush_fx(1, 0, 'bush-a');
    const bfx = r.bush_fx_at(1, 0);
    bfx.dx = 2;
    r.redraw_board();
    blits = shadow_blits(r);
    const bTop = expectedBandTop('bush-a', 48, 8);
    const bushBlit = blits.find((b) => b[6] === 70 && b[7] === bTop);
    assertTrue(!!bushBlit, 'bush shadow present while shaking');
    assertEqual(bushBlit[6], 68 + 2, 'shake offset moves the shadow with the bush (dx 68 -> 70)');
    assertTrue(bushBlit[1] === r._shadowBands['bush-a'].cv, 'shaking bush casts its FX sprite silhouette');
    // katana cut: the bush cell becomes EMPTY -> no more shadow from it
    r.board.calls.length = 0;
    r.map.cells[0][1] = R.CELL_EMPTY;
    r.bushFx = [];
    r.redraw_board();
    blits = shadow_blits(r);
    assertTrue(!blits.find((b) => b[6] === 68 || b[6] === 70), 'cut bush casts no more shadow');
    assertEqual(blits.length, expected - 1, 'only the mine (own+below) and the start remain');
});

test('render: M12 slice 6d no atlas -> no shadows, no crash (placeholder world)', () => {
    const cells = R.fresh_grid(2, 2, R.CELL_EMPTY);
    cells[0][0] = R.CELL_WALL;
    cells[1][1] = R.CELL_START;
    const coins = R.fresh_grid(2, 2, 0);
    const map = { tier: 0, seed: 42, w: 2, h: 2, cells: cells, coins: coins,
        start: { x: 1, y: 1, dir: 1 }, budget: [9, 9, 9, 9], katana_stock: 0,
        carrots_total: 0, time: 60 };
    const r = new R.Renderer(recording_canvas()); // frames null, atlas null
    r.set_map(map, R.new_run(map));
    assertEqual(shadow_blits(r).length, 0, 'no atlas -> no shadow blits');
    assertTrue(!r._shadowBands, 'no band canvases built');
});

test('render: M12 slice 6e carrots cast too — presence follows this.carrots, flip mirrors the band', () => {
    // 3x2: carrot (0,0) on plain grass, carrot on cut grass (1,0), start (2,1)
    const cells = R.fresh_grid(3, 2, R.CELL_EMPTY);
    cells[0][0] = R.CELL_CARROT;
    cells[0][1] = R.CELL_CARROT_CUT;
    cells[1][2] = R.CELL_START;
    const r = shadow_renderer(cells, 2, 1);
    const flip = E.carrot_flipped(42, 0, 0);
    const flipCut = E.carrot_flipped(42, 1, 0);
    let blits = shadow_blits(r);
    let expected = 0;
    expected += assertCasterBlits(r, blits, 'carrot', 48, 48, 0, 64, true);   // carrot (0,0)
    expected += assertCasterBlits(r, blits, 'carrot', 80, 48, 0, 64, true);    // carrot on cut (1,0)
    expected += assertCasterBlits(r, blits, 'start', 112, 80, 0, 96, false);  // start (2,1), below clipped
    assertEqual(blits.length, expected, 'carrots + start blits');
    // the band matches each cell's per-cell flip (plain or mirrored)
    const key = 'carrot' + (flip ? '|mirror' : '');
    const keyCut = 'carrot' + (flipCut ? '|mirror' : '');
    const carrotBlit = blits.find((b) => b[6] === 36);
    const cutBlit = blits.find((b) => b[6] === 68);
    assertTrue(!!carrotBlit && carrotBlit[1] === r._shadowBands[key].cv,
        'carrot band matches its per-cell flip (' + (flip ? 'mirrored' : 'plain') + ')');
    assertTrue(!!cutBlit && cutBlit[1] === r._shadowBands[keyCut].cv,
        'cut-grass carrot band matches its flip (' + (flipCut ? 'mirrored' : 'plain') + ')');
    // on the CUT cell the opaque soil variant is drawn FIRST and the shadow
    // AFTER it (visible on the soil), still before the cell's own carrot
    // sprite
    const cutName = R.autotile_sprite_name('cut', R.autotile_cell_mask(3, 2, cells, 1, 0));
    const cutIdx = sprite_blit_index(r, cutName);
    assertTrue(cutIdx >= 0, 'cut soil variant blitted');
    const cutShadowIdx = r.board.calls.indexOf(cutBlit);
    assertTrue(cutShadowIdx > cutIdx,
        'carrot-on-cut shadow painted AFTER the opaque soil variant (visible on the soil)');
    const carrotSpriteIdx = sprite_blit_index(r, 'carrot', cutIdx + 1);
    assertTrue(carrotSpriteIdx > cutShadowIdx, 'shadow painted before the cell\'s own carrot sprite');
    // collected: deleted from this.carrots + re-bake -> no more shadow
    // (the pop FX plays separately, per-frame)
    r.board.calls.length = 0;
    delete r.carrots['0,0'];
    r.redraw_board();
    blits = shadow_blits(r);
    assertTrue(!blits.find((b) => b[6] === 36), 'collected carrot casts no more shadow');
    assertEqual(blits.length, expected - 1, 'only the cut-grass carrot and the start remain');
});

test('render: M12 slice 6 — a received shadow paints ON the cut soil', () => {
    // 2x2: raised wall (0,0) casting south onto cut grass (0,1); start (1,1).
    // The cut soil is opaque, so the received shadow must be painted AFTER the
    // cut variant in the receiver's pass.
    const cells = R.fresh_grid(2, 2, R.CELL_EMPTY);
    cells[0][0] = R.CELL_WALL;
    cells[1][0] = R.CELL_CUT_GRASS;
    cells[1][1] = R.CELL_START;
    const r = shadow_renderer(cells, 1, 1);
    const blits = shadow_blits(r);
    const wallBelow = blits.find((b) => b[6] === 32 && b[7] === 64);
    assertTrue(!!wallBelow, 'wall below-cell blit carried into the cut cell\'s pass');
    const cutName = R.autotile_sprite_name('cut', R.autotile_cell_mask(2, 2, cells, 0, 1));
    const cutIdx = sprite_blit_index(r, cutName);
    assertTrue(cutIdx >= 0, 'cut soil variant blitted on the receiver cell');
    assertTrue(r.board.calls.indexOf(wallBelow) > cutIdx,
        'received shadow painted AFTER the opaque cut variant (lands on the soil)');
    // ...and the wall's own-cell portion still paints before its own variant
    const wallOwn = blits.find((b) => b[6] === 32 && b[7] < 64);
    assertTrue(!!wallOwn, 'wall own-cell blit present');
    const wallVariantIdx = sprite_blit_index(r,
        R.autotile_sprite_name('wall', R.autotile_cell_mask(2, 2, cells, 0, 0)));
    assertTrue(r.board.calls.indexOf(wallOwn) < wallVariantIdx,
        'caster\'s own shadow portion painted under its own variant (shows through the border curve)');
});

test('render: a bush on cut grass (CELL_BUSH_CUT) draws cut soil + shadow ON the soil + bush sprite', () => {
    // 2x2: bush on cut grass (0,0), start (1,1). Board origin (32,32), cell 32.
    const cells = R.fresh_grid(2, 2, R.CELL_EMPTY);
    cells[0][0] = R.CELL_BUSH_CUT;
    cells[1][1] = R.CELL_START;
    const r = shadow_renderer(cells, 1, 1);
    const bushName = R.BUSH_SPRITES[R.bush_sprite_index(42, 0, 0)];
    const blits = shadow_blits(r);
    let expected = 0;
    expected += assertCasterBlits(r, blits, bushName, 48, 48, 8, 64, true);  // bush (0,0), lift 8
    expected += assertCasterBlits(r, blits, 'start', 80, 80, 0, 96, false);  // start (1,1), below clipped
    assertEqual(blits.length, expected, 'exactly the expected shadow blits');
    // the ground under the bush is the OPAQUE cut soil variant (is_cut_cell
    // via autotile_kind), the bush sprite sits over it (is_bush_cell in
    // cell_object_at), and its shadow paints between the two — visible on
    // the soil, same ordering as a carrot on cut grass
    const cutName = R.autotile_sprite_name('cut', R.autotile_cell_mask(2, 2, cells, 0, 0));
    const cutIdx = sprite_blit_index(r, cutName);
    assertTrue(cutIdx >= 0, 'cut soil variant blitted under the bush');
    const f = SHADOW_SPRITES[bushName];
    const dx = Math.round(48 - f.w / 2);
    const ownShadow = blits.find((b) => b[6] === dx && b[7] < 64);
    assertTrue(!!ownShadow, 'bush own-cell shadow blit present');
    const shadowIdx = r.board.calls.indexOf(ownShadow);
    assertTrue(shadowIdx > cutIdx, 'bush shadow painted AFTER the opaque soil (visible on the soil)');
    const bushIdx = sprite_blit_index(r, bushName, cutIdx + 1);
    assertTrue(bushIdx > shadowIdx, 'bush sprite drawn after its shadow');
});
