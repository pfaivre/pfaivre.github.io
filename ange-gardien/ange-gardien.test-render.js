// Test cases: renderer board-rebuild coalescing (thermos review fix). Loads
// the render core + fx modules into a private Function scope and drives them
// with a fake canvas — no DOM needed: apply_events only MARKS the board dirty,
// flush_board performs the single rebuild. Run by ange-gardien.test.js (gjs) —
// do not run standalone.

const renderSrc = ['ange-gardien-render.js', 'ange-gardien-render-fx.js']
    .map(read_src).join('\n');
const R = new Function(renderSrc + '\n;return { Renderer: Renderer };')();

// minimal fake canvas: the Renderer constructor only needs getContext and
// width/height (resize); every 2d-context method is a no-op property set
function fake_canvas() {
    return { width: 0, height: 0, getContext: function() { return {}; } };
}

test('render: a multi-event batch marks the board dirty — ONE rebuild per flush', () => {
    const r = new R.Renderer(fake_canvas());
    let rebuilds = 0;
    r.redraw_board = function() { rebuilds++; }; // stub: count, don't draw
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    // one move event carrying every board-affecting payload at once
    r.apply_events([{ kind: 'move', x: 1, y: 1, carrot: true, coin: 2, coin_value: 25,
        vegetable: 'radis', aimant_coins: [{ x: 2, y: 1, tier: 1, value: 10 }],
        katana: { cut: [{ x: 3, y: 1 }] }, mines_armed: [{ x: 4, y: 1 }],
        arrow_consumed: 0, toggle: { x: 1, y: 1, flipped: 6 } }]);
    assertEqual(rebuilds, 0, 'no rebuild during the event batch');
    assertTrue(r.boardDirty === true, 'board marked dirty');
    r.flush_board();
    assertEqual(rebuilds, 1, 'exactly ONE rebuild for the whole batch');
    assertTrue(r.boardDirty === false, 'dirty flag cleared');
    r.flush_board();
    assertEqual(rebuilds, 1, 'a clean flush rebuilds nothing');
    // a launch event also only marks dirty
    r.apply_events([{ kind: 'launch' }]);
    assertEqual(rebuilds, 1, 'launch does not rebuild either');
    assertTrue(r.boardDirty === true);
    r.flush_board();
    assertEqual(rebuilds, 2);
    // sync() (the UI placement path) still rebuilds immediately
    r.sync();
    assertEqual(rebuilds, 3, 'sync rebuilds immediately');
    assertTrue(r.boardDirty === false);
});

test('render: a bounce collapses the interpolation pair — no stale-glide replay (bush teleport fix)', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 3, state: 'running', x: 2, y: 3, mine_state: {} };
    // stale pair left behind by the PREVIOUS move (cell 1 -> cell 2): the
    // move handler set fx=old cell, tx=new cell, and the bounce step arrives
    // without touching them
    const from = r.cell_px(1, 3), to = r.cell_px(2, 3);
    r.toudou.fx = from.x; r.toudou.fy = from.y;
    r.toudou.tx = to.x;   r.toudou.ty = to.y;
    r.apply_events([{ kind: 'bounce', x: 2, y: 3, dir: 3 }]);
    const cur = r.cell_px(2, 3);
    assertEqual(r.toudou.fx, cur.x, 'fx collapsed to the current cell');
    assertEqual(r.toudou.tx, cur.x, 'tx collapsed to the current cell');
    assertEqual(r.toudou.fy, cur.y, 'fy collapsed to the current cell');
    assertEqual(r.toudou.ty, cur.y, 'ty collapsed to the current cell');
    assertEqual(r.toudou.targetAngle, 180, 'targetAngle follows the reversed dir (3 -> 180 deg)');
});

test('render: filters_supported detects canvas filter support once and caches it', () => {
    const r = new R.Renderer(fake_canvas());
    // the fake ctx is a plain object: no 'filter' property -> unsupported
    assertEqual(r.filters_supported(), false, 'plain-object ctx: no filter support');
    assertEqual(r._filtersOk, false, 'result cached');
    // a ctx WITH a working filter property -> supported
    const r2 = new R.Renderer({ width: 0, height: 0, getContext: function() {
        const ctx = {};
        Object.defineProperty(ctx, 'filter', {
            get: function() { return this._f === undefined ? 'none' : this._f; },
            set: function(v) { this._f = v; }
        });
        return ctx;
    } });
    assertEqual(r2.filters_supported(), true, 'working filter property: supported');
    // sprite_glow is a no-op without support (never draws the ghost duplicate)
    r.frames = { veg: { x: 0, y: 0, w: 8, h: 8 } };
    r.atlas = {};
    let drew = false;
    r.ctx.drawImage = function() { drew = true; };
    r.sprite_glow('veg', 0, 0, 8, 8);
    assertEqual(drew, false, 'no glow drawn when filters are unsupported');
});
