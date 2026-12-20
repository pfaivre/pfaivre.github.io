// Test cases: renderer board-rebuild coalescing (thermos review fix) + the
// M11 Toudou animator state machine (thermos review 2026-12-20). Loads
// the anims data + render core + fx modules into a private Function scope and
// drives them with a fake canvas — no DOM needed. Run by ange-gardien.test.js
// (gjs) — do not run standalone.

const renderSrc = ['ange-gardien-anims.js', 'ange-gardien-render.js', 'ange-gardien-render-fx.js']
    .map(read_src).join('\n');
const R = new Function(renderSrc + '\n;return { Renderer: Renderer, anim_duration: anim_duration, ANIMS: ANIMS };')();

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

test('render: M11 one-shots expire after their ANIMS-derived duration, even with a large dt', () => {
    const r = new R.Renderer(fake_canvas());
    // turn = 1 frame @ 8 fps -> 125 ms (derived from the ANIMS loop flag, no
    // second timing table)
    assertEqual(R.anim_duration('toudou_turn'), 125, 'turn duration derived from ANIMS');
    r.toudou_anim('toudou_turn');
    assertEqual(r.toudou.animT, 0, 'a fresh one-shot starts at t=0 (not pre-aged)');
    r.update_toudou_anim(100);
    assertEqual(r.toudou.anim, 'toudou_turn', 'turn still alive at 100ms');
    r.update_toudou_anim(100);
    assertEqual(r.toudou.anim, 'toudou_idle', 'turn expired back to idle at 200ms');
    // animThen chaining: eat (2 frames @ 5 fps = 400 ms) -> win
    r.toudou_anim('toudou_eat', 'toudou_win');
    r.update_toudou_anim(500);
    assertEqual(r.toudou.anim, 'toudou_win', 'eat expired into its animThen');
    assertEqual(r.toudou.animThen, null, 'animThen consumed');
    // the poof visual clears after the poof anim's duration (3 @ 10 fps = 300)
    r.toudou.poof = { x: 10, y: 10, t: 0 };
    r.update_toudou_anim(400);
    assertEqual(r.toudou.poof, null, 'poof visual cleared after 300ms');
    // dizzy/win are NOT one-shots (ANIMS loop === true): they loop until an
    // event resets them
    r.toudou_anim('toudou_dizzy');
    r.update_toudou_anim(10000);
    assertEqual(r.toudou.anim, 'toudou_dizzy', 'dizzy loops past any duration');
});

test('render: a directional one-shot expires on its DIR list duration (anim_duration dir-aware)', () => {
    const r = new R.Renderer(fake_canvas());
    // synthetic anim: base list 2 frames @ 10 fps (200 ms), up list 3 frames
    // (300 ms) — the expiry must follow the list actually playing
    R.ANIMS.toudou_testdir = { frames: ['toudou-idle', 'toudou-idle-f2'], fps: 10, loop: false,
        dirs: { up: ['toudou-idle', 'toudou-idle-f2', 'toudou-win'] } };
    try {
        r.toudou_anim('toudou_testdir');
        r.update_toudou_anim(250, 'up');
        assertEqual(r.toudou.anim, 'toudou_testdir', 'facing up: still alive past the base 200 ms');
        r.update_toudou_anim(100, 'up');
        assertEqual(r.toudou.anim, 'toudou_idle', 'facing up: expired at the up list 300 ms');
        r.toudou_anim('toudou_testdir');
        r.update_toudou_anim(250, 'down');
        assertEqual(r.toudou.anim, 'toudou_idle', 'facing down: expired at the base 200 ms');
    } finally {
        delete R.ANIMS.toudou_testdir;
    }
});

test('render: M11 event wiring — move anim priority, final-carrot eat chains into win, poof effects all at the last drawn position', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; }; // deterministic
    r.resync_pickups = function() {}; // stub: needs the engine globals + a map
    // turn + carrot on the same cell -> eat wins (explicit priority)
    r.apply_events([{ kind: 'move', x: 1, y: 1, dir: 1, turn: 2, carrot: true }]);
    assertEqual(r.toudou.anim, 'toudou_eat', 'pickup overrides the turn tick');
    // turn alone -> turn tick
    r.toudou_anim('toudou_idle');
    r.apply_events([{ kind: 'move', x: 2, y: 1, dir: 1, turn: 2 }]);
    assertEqual(r.toudou.anim, 'toudou_turn', 'arrow turn alone -> turn tick');
    // final carrot batch [move(carrot), won]: eat is NOT discarded — it
    // chains into win via animThen (thermos review)
    r.toudou_anim('toudou_idle');
    r.apply_events([{ kind: 'move', x: 3, y: 1, dir: 1, carrot: true }, { kind: 'won', x: 3, y: 1 }]);
    assertEqual(r.toudou.anim, 'toudou_eat', 'final carrot keeps the eat one-shot');
    assertEqual(r.toudou.animThen, 'toudou_win', 'eat chains into win');
    // poof: cloud, burst AND float text all use the last DRAWN position, not
    // the engine target cell (thermos review 2026-12-21)
    const calls = { burst: [], text: [] };
    r.burst = function(x, y) { calls.burst.push([x, y]); };
    r.float_text = function(x, y) { calls.text.push([x, y]); };
    r.toudou.lastX = 80; r.toudou.lastY = 36;
    r.run.state = 'placing'; r.run.x = 0; r.run.y = 0; r.run.dir = 1;
    r.apply_events([{ kind: 'poof', reason: 'stop', x: 5, y: 5 }]);
    assertEqual(r.toudou.poof.x, 80, 'poof cloud at the last drawn x');
    assertEqual(r.toudou.poof.y, 36, 'poof cloud at the last drawn y');
    assertDeepEqual(calls.burst, [[80, 36]], 'burst at the last drawn position too');
    assertEqual(calls.text.length, 1, 'one float text');
    assertEqual(calls.text[0][0], 80, 'float text at the last drawn x');
    assertEqual(calls.text[0][1], 36 - r.cell * 0.6, 'float text above the last drawn y');
    // fallback when nothing was ever drawn: the event cell, for all effects
    r.toudou.lastX = null; r.toudou.lastY = null; r.toudou.poof = null;
    calls.burst = []; calls.text = [];
    r.apply_events([{ kind: 'poof', reason: 'stop', x: 5, y: 5 }]);
    assertEqual(r.toudou.poof.x, 160, 'poof falls back to the event cell (5*32)');
    assertEqual(r.toudou.poof.y, 160, 'poof falls back to the event cell (5*32)');
    assertDeepEqual(calls.burst, [[160, 160]], 'burst falls back to the event cell too');
    assertEqual(calls.text.length, 1, 'one float text on the fallback path');
    assertEqual(calls.text[0][0], 160, 'float text falls back to the event cell');
});
