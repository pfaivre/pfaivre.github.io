// Test cases: engine primitives, movement/run, placement, timer, scoring.
// Run by ange-gardien.test.js (gjs) — do not run standalone.

/* ---------- rng / constants ---------- */

test('make_rng: deterministic per seed, differs across seeds', () => {
    const a = E.make_rng(7), b = E.make_rng(7), c = E.make_rng(8);
    const sa = [a(), a(), a(), a(), a()];
    const sb = [b(), b(), b(), b(), b()];
    const sc = [c(), c(), c(), c(), c()];
    assertDeepEqual(sa, sb);
    assertTrue(JSON.stringify(sa) !== JSON.stringify(sc), 'different seeds differ');
    for (const v of sa) { assertTrue(v >= 0 && v < 1, 'rng in [0,1)'); }
});

test('directions: names, deltas, opposites', () => {
    assertDeepEqual(E.DIR_NAMES, ['up', 'right', 'down', 'left']);
    assertEqual(E.dir_index('up'), 0);
    assertEqual(E.dir_index('left'), 3);
    assertDeepEqual(E.DX, [0, 1, 0, -1]);
    assertDeepEqual(E.DY, [-1, 0, 1, 0]);
    assertDeepEqual(E.OPP, [2, 3, 0, 1]);
});


/* ---------- movement on hand-built maps ---------- */

test('step: Toudou moves one cell per step in his facing', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    assertEqual(run.state, 'placing');
    assertDeepEqual(E.step_run(run), [], 'no steps while placing');
    assertTrue(E.launch_run(run));
    const evs = E.step_run(run);
    assertEqual(evs[0].kind, 'move');
    assertEqual(run.x, 1); assertEqual(run.y, 0); assertEqual(run.dir, 1);
});

test('arrow on the entered cell turns Toudou and is consumed (A14)', () => {
    const map = hand_map(3, 3, (x, y) => (x === 0 && y === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    assertTrue(E.place_arrow(run, 2, 0, 2), 'place down arrow at (2,0)'); // dir 2 = down
    E.launch_run(run);
    E.step_run(run); // -> (1,0), still facing right
    assertEqual(run.dir, 1);
    const evs = E.step_run(run); // -> (2,0), arrow turns him down
    assertEqual(run.x, 2); assertEqual(run.y, 0);
    assertEqual(run.dir, 2, 'turned down');
    assertEqual(evs[0].turn, 2, 'turn event carries new dir');
    assertEqual(evs[0].arrow_consumed, 2, 'arrow_consumed event (A14)');
    assertEqual(run.arrows[0][2], -1, 'arrow removed from the board (A14)');
});

test('a consumed arrow does not turn Toudou again if the cell is re-entered (A14)', () => {
    // 3x3, start (0,1) facing right; arrow down at (2,1); after turning down at
    // (2,1) Toudou goes to (2,2), and an arrow left at (2,2) sends him back to
    // (2,1) — the first arrow is gone, so no turn happens on re-entry
    const map = hand_map(3, 3, (x, y) => (x === 0 && y === 1 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 1, dir: 1 }, carrots_total: 99 });
    const run = E.new_run(map);
    E.place_arrow(run, 2, 1, 2); // down at (2,1)
    E.place_arrow(run, 2, 2, 3); // left at (2,2)
    E.launch_run(run);
    E.step_run(run); // (1,1)
    let evs = E.step_run(run); // (2,1) turn down, arrow consumed
    assertEqual(evs[0].arrow_consumed, 2);
    evs = E.step_run(run); // (2,2) turn left, arrow consumed
    assertEqual(evs[0].arrow_consumed, 3);
    evs = E.step_run(run); // (1,2) left
    assertEqual(run.x, 1); assertEqual(run.y, 2); assertEqual(run.dir, 3);
    assertEqual(run.arrows[1][2], -1);
    assertEqual(run.arrows[2][2], -1);
});

test('bush bounces Toudou back (demi-tour), then repeated state is a loop loss', () => {
    // 1x3 corridor with bushes on both ends, start in the middle facing up
    const map = hand_map(1, 3, (x, y) => (y === 1 ? E.CELL_START : E.CELL_BUSH),
        { start: { x: 0, y: 1, dir: 0 } });
    const run = E.new_run(map);
    E.launch_run(run);
    const ev1 = E.step_run(run);
    assertEqual(ev1[0].kind, 'bounce');
    assertEqual(ev1[0].bush.x, 0); assertEqual(ev1[0].bush.y, 0,
        'M12 slice 3: the bounce carries the hit bush cell (0,0)');
    assertEqual(run.x, 0); assertEqual(run.y, 1, 'bounce does not move');
    assertEqual(run.dir, 2, 'faced down after bounce');
    const ev2 = E.step_run(run); // bounces on the lower bush back to up = visited state
    // a loop is stop-like like any other failure (owner decision 2026-12-18): poof back
    // to the start cell, the attempt continues — "Toudou tourne en rond !" is not a loss
    assertEqual(run.state, 'placing', 'a loop poofs back to placement, not a loss');
    assertEqual(run.reason, 'boucle');
    assertTrue(ev2.some(e => e.kind === 'loop'), 'loop event');
    assertTrue(ev2.some(e => e.kind === 'poof' && e.reason === 'boucle'), 'poof event with reason boucle');
    assertTrue(!ev2.some(e => e.kind === 'lost'), 'no lost event');
    assertEqual(run.x, 0); assertEqual(run.y, 1, 'back at the start cell');
});

test('wall hit poofs Toudou back to start (reason mur — stop-like restart, not a loss)', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : (x === 1 ? E.CELL_WALL : E.CELL_EMPTY)),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch_run(run);
    const evs = E.step_run(run);
    assertEqual(run.state, 'placing');
    assertEqual(run.reason, 'mur');
    assertEqual(run.x, 0); assertEqual(run.y, 0);
    assertTrue(evs.some(e => e.kind === 'wall'));
    assertTrue(evs.some(e => e.kind === 'poof' && e.reason === 'mur'));
});

test('stepping on a mine cell poofs back immediately (reason mine — stop-like, not a loss)', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : (x === 1 ? E.CELL_MINE : E.CELL_EMPTY)),
        { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99 });
    const run = E.new_run(map);
    E.launch_run(run);
    const evs = E.step_run(run);
    assertEqual(run.state, 'placing');
    assertEqual(run.reason, 'mine');
    assertTrue(evs.some(e => e.kind === 'mine' && e.mine.x === 1 && e.mine.y === 0));
    assertTrue(evs.some(e => e.kind === 'poof' && e.reason === 'mine'));
});

test('katana is a placed object: stock, cell rules, refund, lock while running', () => {
    const map = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 2) { return E.CELL_BUSH; }
        if (x === 3) { return E.CELL_WALL; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, katana_stock: 1 });
    const run = E.new_run(map);
    assertEqual(run.katana_stock, 1);
    assertTrue(E.can_place_katana(run, 1, 0));
    assertTrue(!E.can_place_katana(run, 2, 0), 'not on a bush');
    assertTrue(!E.can_place_katana(run, 3, 0), 'not on a wall');
    assertTrue(!E.can_place_katana(run, 0, 0), 'not on start');
    assertTrue(E.place_katana(run, 1, 0));
    assertTrue(run.katanas[0][1]);
    assertEqual(run.katana_stock, 0);
    assertTrue(!E.can_place_katana(run, 1, 0), 'occupied');
    assertTrue(!E.place_katana(run, 1, 0), 'stock exhausted');
    // swap (owner request 2026-12-20): an arrow placed on the katana cell
    // refunds the katana and takes the cell
    assertTrue(E.can_place(run, 1, 0), 'katana cell is an arrow swap target');
    assertTrue(E.place_arrow(run, 1, 0, 0), 'arrow swaps onto the katana cell');
    assertTrue(run.arrows[0][1] === 0 && !run.katanas[0][1], 'the katana is replaced by the arrow');
    assertEqual(run.katana_stock, 1, 'the swap refunds the katana');
    assertTrue(E.remove_arrow(run, 1, 0));
    assertTrue(E.can_place(run, 1, 0), 'arrow ok once the cell is free again');
    // lock while running
    const run2 = E.new_run(map);
    E.place_katana(run2, 1, 0);
    E.launch_run(run2);
    assertTrue(!E.place_katana(run2, 1, 0), 'no placement while running');
    assertTrue(!E.remove_katana(run2, 1, 0), 'no removal while running');
});

test('landing on a katana consumes it and cuts the bush directly in front', () => {
    // 5x3: start (0,1) facing right, katana placed at (1,1), bush at the
    // front (2,1) of the katana cell; diagonal cells (2,0) and (2,2) also
    // have bushes that must NOT be cut
    const map = hand_map(5, 3, (x, y) => {
        if (x === 0 && y === 1) { return E.CELL_START; }
        if (x === 2) { return E.CELL_BUSH; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 1, dir: 1 }, katana_stock: 1, carrots_total: 99 });
    const run = E.new_run(map);
    assertTrue(E.place_katana(run, 1, 1));
    E.launch_run(run);
    const evs = E.step_run(run); // -> (1,1), katana triggers
    assertEqual(run.x, 1); assertEqual(run.y, 1);
    const move = evs.find(e => e.kind === 'move');
    assertTrue(move && move.katana, 'katana event on landing');
    assertEqual(move.katana.cut.length, 1, 'only the front cell is cut');
    assertEqual(map.cells[1][2], E.CELL_EMPTY, 'front bush cut');
    assertEqual(map.cells[0][2], E.CELL_BUSH, 'front-left bush NOT cut');
    assertEqual(map.cells[2][2], E.CELL_BUSH, 'front-right bush NOT cut');
    assertTrue(!run.katanas[1][1], 'katana consumed');
    const evs2 = E.step_run(run); // now walks through the cut front cell
    assertEqual(evs2[0].kind, 'move');
    assertEqual(run.x, 2);
});

test('katana_front_cell: the cell directly in front relative to facing', () => {
    // facing right (dir 1) at (3,3): front (4,3)
    assertDeepEqual(E.katana_front_cell(3, 3, 1), { x: 4, y: 3 });
    // facing up (dir 0) at (3,3): front (3,2)
    assertDeepEqual(E.katana_front_cell(3, 3, 0), { x: 3, y: 2 });
    // facing left (dir 3) at (3,3): front (2,3)
    assertDeepEqual(E.katana_front_cell(3, 3, 3), { x: 2, y: 3 });
    // facing down (dir 2) at (3,3): front (3,4)
    assertDeepEqual(E.katana_front_cell(3, 3, 2), { x: 3, y: 4 });
});

test('mine arms on first adjacent pass, explodes on the second', () => {
    // 5x3, start (0,1) facing right, mine at (2,0) (adjacent to (2,1)),
    // arrow at (3,1) turning left so Toudou comes back through (2,1)
    const map = hand_map(5, 3, (x, y) => {
        if (x === 0 && y === 1) { return E.CELL_START; }
        if (x === 2 && y === 0) { return E.CELL_MINE; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 1, dir: 1 }, carrots_total: 99 });
    const run = E.new_run(map);
    E.place_arrow(run, 3, 1, 3); // left
    E.launch_run(run);
    let evs = E.step_run(run); // -> (1,1): no mine adjacent
    assertTrue(!evs.some(e => e.mines_armed), 'nothing armed yet');
    evs = E.step_run(run); // -> (2,1): adjacent to mine -> arms it, no loss
    assertEqual(run.state, 'running');
    assertTrue(evs.some(e => e.mines_armed && e.mines_armed.length === 1), 'mine armed');
    assertTrue(run.mine_state['2,0'], 'mine marked armed');
    evs = E.step_run(run); // -> (3,1), arrow turns left
    assertEqual(run.dir, 3);
    evs = E.step_run(run); // -> (2,1) again: adjacent to armed mine -> boom
    assertEqual(run.state, 'placing', 'mine explosion poofs back (stop-like, not a loss)');
    assertEqual(run.reason, 'mine');
    assertTrue(evs.some(e => e.kind === 'mine_boom' && e.mine.x === 2 && e.mine.y === 0));
    assertTrue(evs.some(e => e.kind === 'poof' && e.reason === 'mine'));
});

test('last carrot next to an armed mine WINS instead of exploding (A5 precedence)', () => {
    // 3x3: start (0,1) facing down, mine at (1,1) — armed at launch (adjacent to
    // the start) — carrot at (1,2), adjacent to the mine. Arrow right at (0,2).
    // Entering the last-carrot cell passes next to the armed mine: the win must
    // take precedence over the explosion (A5), not a loss with carrots_left = 0.
    const map = hand_map(3, 3, (x, y) => {
        if (x === 0 && y === 1) { return E.CELL_START; }
        if (x === 1 && y === 1) { return E.CELL_MINE; }
        if (x === 1 && y === 2) { return E.CELL_CARROT; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 1, dir: 2 } }); // carrots_total = 1
    const run = E.new_run(map);
    E.place_arrow(run, 0, 2, 1); // right at (0,2)
    E.launch_run(run);
    assertTrue(run.mine_state['1,1'], 'mine adjacent to start is armed at launch');
    E.step_run(run); // -> (0,2), arrow turns him right
    const evs = E.step_run(run); // -> (1,2): last carrot, adjacent to the armed mine
    assertEqual(run.state, 'won', 'A5: the last carrot wins even on a mine-adjacent step');
    assertEqual(run.carrots_left, 0);
    assertTrue(evs.some(e => e.kind === 'won'), 'won event emitted');
    assertTrue(!evs.some(e => e.kind === 'mine_boom'), 'no explosion on the winning step');
    assertTrue(!evs.some(e => e.kind === 'lost'), 'no loss on the winning step');
});

test('launch arms mines adjacent to the start without exploding', () => {
    const map = hand_map(3, 3, (x, y) => {
        if (x === 1 && y === 1) { return E.CELL_START; }
        if (x === 1 && y === 0) { return E.CELL_MINE; }
        return E.CELL_EMPTY;
    }, { start: { x: 1, y: 1, dir: 1 }, carrots_total: 99 });
    const run = E.new_run(map);
    E.launch_run(run);
    assertTrue(run.mine_state['1,0'], 'mine adjacent to start armed at launch');
    assertEqual(run.state, 'running');
});

test('stepping off the grid poofs back to start (reason sortie — stop-like, NOT a loss)', () => {
    const map = hand_map(2, 2, (x, y) => (x === 1 && y === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 1, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch_run(run);
    const evs = E.step_run(run);
    assertEqual(run.state, 'placing', 'off-grid poofs back to placement, not game over');
    assertEqual(run.reason, 'sortie');
    assertEqual(run.x, 1); assertEqual(run.y, 0, 'back at his start cell');
    assertTrue(evs.some(e => e.kind === 'off_grid'));
    assertTrue(evs.some(e => e.kind === 'poof' && e.reason === 'sortie'));
});

test('an off-grid poof restores player-placed arrows/katanas on the map', () => {
    // 4x1: start (0,0), arrow down placed at (1,0) [consumed on first pass]
    const map = hand_map(4, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99, katana_stock: 1, budget: [9, 9, 9, 9] });
    const run = E.new_run(map);
    assertTrue(E.place_arrow(run, 1, 0, 2)); // down at (1,0)
    assertTrue(E.place_katana(run, 2, 0));  // katana at (2,0)
    assertEqual(run.stock[2], 8);
    E.launch_run(run);
    E.step_run(run); // (1,0): arrow consumed -> run.arrows[0][1] === -1
    assertEqual(run.arrows[0][1], -1, 'arrow consumed during the run');
    E.step_run(run); // down from (1,0) is off-grid -> poof (sortie)
    assertEqual(run.state, 'placing');
    assertEqual(run.reason, 'sortie');
    // placed items are back on the map; stock unchanged (they are placed again)
    assertEqual(run.arrows[0][1], 2, 'arrow restored on the map after poof');
    assertTrue(run.katanas[0][2], 'katana restored on the map after poof');
    assertEqual(run.stock[2], 8, 'stock not refunded (arrow is back on the board)');
    // relaunch: the restored arrow turns him again (and gets consumed again)
    E.launch_run(run);
    E.step_run(run);
    assertEqual(run.dir, 2, 'restored arrow turns Toudou again');
    assertEqual(run.arrows[0][1], -1, 'consumed again during the new run');
});

test('a poof restores the map to its original state: walls, carrots, coins', () => {
    // 6x1: start (0,0) facing right; toggle (1,0); carrot (2,0); coin at (3,0);
    // lowered wall (4,0); raised wall (5,0)
    const map = hand_map(6, 1, (x) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 1) { return E.CELL_TOGGLE; }
        if (x === 2) { return E.CELL_CARROT; }
        if (x === 4) { return E.CELL_WALL_DOWN; }
        if (x === 5) { return E.CELL_WALL; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 2, coins: { '3,0': 1 } });
    const run = E.new_run(map);
    E.launch_run(run);
    let evs = E.step_run(run); // (1,0): toggle flips both walls
    assertTrue(evs[0].toggle, 'toggle fired');
    assertEqual(map.cells[0][5], E.CELL_WALL_DOWN, 'raised wall flipped down during the run');
    assertEqual(map.cells[0][4], E.CELL_WALL, 'lowered wall flipped up during the run');
    evs = E.step_run(run); // (2,0): carrot
    assertTrue(evs[0].carrot, 'carrot collected during the run');
    assertEqual(run.carrots_left, 1, 'one of two carrots left');
    evs = E.step_run(run); // (3,0): coin
    assertTrue(evs[0].coin, 'coin collected during the run');
    evs = E.step_run(run); // (4,0): flipped to a raised wall -> wall + poof
    assertTrue(evs.some(e => e.kind === 'wall'), 'wall event');
    assertTrue(evs.some(e => e.kind === 'poof' && e.reason === 'mur'), 'poof event');
    assertEqual(run.state, 'placing', 'back to placing after the poof');
    // everything is back to the original map state
    assertEqual(map.cells[0][5], E.CELL_WALL, 'raised wall restored after poof');
    assertEqual(map.cells[0][4], E.CELL_WALL_DOWN, 'lowered wall restored after poof');
    assertEqual(map.cells[0][2], E.CELL_CARROT, 'carrot cell intact');
    assertEqual(run.carrots_left, 2, 'carrots_left restored');
    assertDeepEqual(run.carrot_taken, {}, 'carrot_taken cleared');
    assertDeepEqual(run.coins_taken, {}, 'coins_taken cleared');
    assertDeepEqual(run.coins_collected, [], 'coins_collected cleared (nothing credited on a poof)');
    assertEqual(map.coins[0][3], 1, 'coin cell intact');
    // and the pickups can be collected again on the next launch
    E.launch_run(run);
    E.step_run(run); // (1,0): toggle again
    evs = E.step_run(run); // (2,0): carrot again
    assertTrue(evs[0].carrot, 'carrot collectable again after the poof');
    assertEqual(run.carrots_left, 1);
});

test('a poof also restores bushes cut by a katana during the run', () => {
    // 4x1: start (0,0) facing right; katana placed at (1,0); bush (2,0); wall (3,0)
    const map = hand_map(4, 1, (x) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 2) { return E.CELL_BUSH; }
        if (x === 3) { return E.CELL_WALL; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99, katana_stock: 1 });
    const run = E.new_run(map);
    assertTrue(E.place_katana(run, 1, 0));
    E.launch_run(run);
    let evs = E.step_run(run); // (1,0): katana consumed, cuts the bush at (2,0)
    assertTrue(evs[0].katana, 'katana fired');
    assertEqual(map.cells[0][2], E.CELL_EMPTY, 'bush cut during the run');
    evs = E.step_run(run); // (2,0): now walkable
    assertEqual(run.x, 2);
    evs = E.step_run(run); // (3,0): wall -> poof (mur), time left > 0
    assertTrue(evs.some(e => e.kind === 'poof' && e.reason === 'mur'), 'poof event');
    assertEqual(map.cells[0][2], E.CELL_BUSH, 'cut bush restored after the poof');
    assertTrue(run.katanas[0][1], 'katana back on the board after the poof');
});

test('collecting the last carrot wins immediately', () => {
    const map = hand_map(3, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        return x === 2 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    assertEqual(run.carrots_left, 1);
    E.launch_run(run);
    E.step_run(run); // (1,0)
    assertEqual(run.state, 'running');
    const evs = E.step_run(run); // (2,0) carrot
    assertEqual(run.state, 'won');
    assertTrue(evs.some(e => e.carrot), 'carrot event');
    assertTrue(evs.some(e => e.kind === 'won'), 'won event');
    assertDeepEqual(E.step_run(run), [], 'no steps after won');
});

test('a carrot cell re-entered with another facing is not collected twice (no early win)', () => {
    // 3x3, carrots at (1,0) and (2,2), carrots_total 2. The path crosses (1,0)
    // twice (facing right, then facing left) — legal, since only (cell, facing)
    // repeats are loops — but the carrot must count once.
    const map = hand_map(3, 3, (x, y) => {
        if (x === 0 && y === 0) { return E.CELL_START; }
        if (x === 1 && y === 0) { return E.CELL_CARROT; }
        if (x === 2 && y === 2) { return E.CELL_CARROT; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 2 });
    const run = E.new_run(map);
    E.place_arrow(run, 1, 0, 2); // down at (1,0)
    E.place_arrow(run, 1, 1, 1); // right at (1,1)
    E.place_arrow(run, 2, 1, 0); // up at (2,1)
    E.place_arrow(run, 2, 0, 3); // left at (2,0)
    E.launch_run(run);
    E.step_run(run); // (1,0) facing down — first carrot
    assertEqual(run.carrots_left, 1);
    E.step_run(run); E.step_run(run); E.step_run(run); // (1,1), (2,1), (2,0)
    const evs = E.step_run(run); // (1,0) again, facing left
    assertEqual(run.x, 1); assertEqual(run.y, 0); assertEqual(run.dir, 3);
    assertTrue(!evs.some(e => e.carrot), 'no carrot event on re-entry');
    assertEqual(run.carrots_left, 1, 'carrot counted once');
    assertEqual(run.state, 'running', 'NOT won: (2,2) is still on the map');
});

test('coins are collected with their tier value', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, coins: { '1,0': 2, '2,0': 3 } });
    const run = E.new_run(map);
    E.launch_run(run);
    const ev1 = E.step_run(run);
    assertEqual(ev1[0].coin, 2);
    assertEqual(run.coins_collected.length, 1);
    assertEqual(run.coins_collected[0].value, E.COIN_VALUES[2]);
    const ev2 = E.step_run(run);
    assertEqual(ev2[0].coin, 3);
    assertEqual(run.coins_collected.length, 2);
});


/* ---------- placement rules and stock ---------- */

test('placement: stock limits, refund on remove, invalid cells rejected', () => {
    const map = hand_map(3, 3, (x, y) => {
        if (x === 0 && y === 0) { return E.CELL_START; }
        if (x === 2 && y === 2) { return E.CELL_WALL; }
        if (x === 1 && y === 2) { return E.CELL_BUSH; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, budget: [1, 0, 2, 0] });
    const run = E.new_run(map);
    assertDeepEqual(run.stock, [1, 0, 2, 0]);
    assertTrue(E.place_arrow(run, 1, 0, 0), 'one up arrow allowed');
    assertTrue(!E.place_arrow(run, 2, 0, 0), 'stock exhausted for up');
    assertTrue(!E.place_arrow(run, 0, 1, 1), 'no right arrows in budget');
    assertTrue(!E.place_arrow(run, 2, 2, 2), 'cannot place on wall');
    assertTrue(!E.place_arrow(run, 1, 2, 2), 'cannot place on bush');
    assertTrue(!E.place_arrow(run, 0, 0, 2), 'cannot place on start');
    assertTrue(!E.place_arrow(run, 9, 9, 2), 'cannot place off-grid');
    assertTrue(!E.place_arrow(run, 1, 0, 2), 'cannot place on existing arrow');
    assertTrue(E.can_place(run, 1, 1), 'empty cell placeable');
    assertTrue(E.place_arrow(run, 2, 1, 2), 'down arrow allowed');
    assertDeepEqual(run.stock, [0, 0, 1, 0]);
    assertTrue(E.remove_arrow(run, 1, 0), 'remove refunds stock');
    assertDeepEqual(run.stock, [1, 0, 1, 0]);
    assertTrue(!E.remove_arrow(run, 1, 0), 'nothing to remove');
    assertTrue(E.place_arrow(run, 1, 0, 0), 'stock reusable after refund');
    // carrot cells are walkable: arrows may be placed on them
    const map2 = hand_map(2, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_CARROT),
        { start: { x: 0, y: 0, dir: 1 } });
    const run2 = E.new_run(map2);
    assertTrue(E.can_place(run2, 1, 0), 'carrot cell placeable');
});

test('placement is locked once launched', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch_run(run);
    assertTrue(!E.place_arrow(run, 1, 0, 2), 'no placement while running');
    assertTrue(!E.remove_arrow(run, 1, 0), 'no removal while running');
    assertTrue(!E.launch_run(run), 'cannot launch twice');
});

test('new_run copies the budget (mutating the run does not touch the map)', () => {
    const map = E.generate_map(2, 5);
    const run = E.new_run(map);
    run.stock[0] = 99;
    assertTrue(map.budget[0] !== 99, 'map budget untouched');
});

/* ---------- timer ---------- */

test('tick: at 0 the timer auto-launches once (A15); a failure in that final run is a loss (temps)', () => {
    // 3x1 with a wall at (2,0): after auto-launch Toudou runs into it -> lost (mur)
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : (x === 2 ? E.CELL_WALL : E.CELL_EMPTY)),
        { start: { x: 0, y: 0, dir: 1 }, time: 10, carrots_total: 99 });
    const run = E.new_run(map);
    assertDeepEqual(E.tick_timer(run, 4), []);
    assertEqual(run.time_left, 6);
    assertEqual(run.state, 'placing');
    const evs = E.tick_timer(run, 6); // hits 0 while placing -> auto-launch
    assertEqual(run.time_left, 0);
    assertEqual(run.state, 'running', 'time-up auto-launches instead of losing (A15)');
    assertTrue(evs.some(e => e.kind === 'auto_launch'), 'auto_launch event');
    assertTrue(!evs.some(e => e.kind === 'lost'), 'no loss event at time-up');
    // while running, the clock just stops at 0: no loss, no events
    assertDeepEqual(E.tick_timer(run, 5), []);
    assertEqual(run.state, 'running', 'still running at 0s during the run');
    assertEqual(run.time_left, 0);
    // after time-up, the auto-launched run is FINAL: the wall at (2,0) at 0 s is a game
    // over (lost, temps) — not a poof, the player cannot continue the level
    E.step_run(run); // (1,0)
    assertEqual(run.state, 'running');
    const evW = E.step_run(run); // wall at (2,0) at 0 s
    assertTrue(evW.some(e => e.kind === 'wall'), 'wall event');
    assertTrue(evW.some(e => e.kind === 'lost' && e.reason === 'temps'), 'time-out run failing at 0 s = loss (temps)');
    assertEqual(run.state, 'lost');
    assertEqual(run.reason, 'temps');
    assertTrue(!evW.some(e => e.kind === 'poof'), 'no poof at 0 s: game over, no retry');
    // at 0 s the auto-launch happened once per attempt: no re-launch
    assertDeepEqual(E.tick_timer(run, 1), [], 'no re-auto-launch at 0 s');
});

test('with time left, a failure is a stop-like poof (no loss) and the attempt can retry', () => {
    // same corridor as the timer test, but with time remaining: the wall only poofs
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : (x === 2 ? E.CELL_WALL : E.CELL_EMPTY)),
        { start: { x: 0, y: 0, dir: 1 }, time: 60, carrots_total: 99 });
    const run = E.new_run(map);
    E.launch_run(run);
    E.step_run(run); // (1,0)
    const evs = E.step_run(run); // wall at (2,0) with time left
    assertTrue(evs.some(e => e.kind === 'poof' && e.reason === 'mur'), 'poof, not a loss, while time remains');
    assertTrue(!evs.some(e => e.kind === 'lost'), 'no loss while time remains');
    assertEqual(run.state, 'placing');
    assertEqual(run.reason, 'mur');
});

test('stop_run: voluntary STOP poofs while time remains, FORFEITS (lost/temps) at 0 s (owner decision 2026-12-20)', () => {
    // 4x1 corridor: start (0,0) facing right, plain cells ahead
    const map = hand_map(4, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, time: 60, carrots_total: 99 });
    // --- time remains: poof back to placing, timer NOT reset, reason 'stop'
    const run = E.new_run(map);
    E.launch_run(run);
    E.step_run(run); // Toudou leaves the start cell
    run.time_left = 30;
    const ev = E.stop_run(run);
    assertEqual(ev.kind, 'poof');
    assertEqual(ev.reason, 'stop');
    assertEqual(run.state, 'placing');
    assertEqual(run.reason, 'stop');
    assertEqual(run.time_left, 30, 'the timer is NOT reset by a stop');
    assertEqual(run.x, 0, 'back at the start cell');
    assertTrue(!run.stop_forfeit, 'a poof stop is not a forfeit');
    // --- clock out, manual launch: forfeit -> lost/temps, NEVER back to placing
    const run2 = E.new_run(map);
    E.launch_run(run2);
    run2.time_left = 0;
    const ev2 = E.stop_run(run2);
    assertEqual(ev2.kind, 'lost');
    assertEqual(ev2.reason, 'temps');
    assertTrue(ev2.forfeit, 'the event flags the voluntary forfeit (renderer FX)');
    assertEqual(run2.state, 'lost', 'a zero-clock stop can never return to placing');
    assertEqual(run2.reason, 'temps');
    assertTrue(run2.stop_forfeit, 'the UI words the fail modal for a forfeit');
    // --- clock out, auto-launched (A15): same forfeit — the thermos hole
    // (STOP returning an auto-launched 0 s run to an editable placing) is closed
    const run3 = E.new_run(map);
    run3.time_left = 0.5;
    const tickEvs = E.tick_timer(run3, 1); // clock hits 0 while placing -> auto-launch
    assertTrue(tickEvs.some(e => e.kind === 'auto_launch'), 'auto-launched at 0');
    assertEqual(run3.state, 'running');
    assertTrue(run3.auto_launched);
    const ev3 = E.stop_run(run3);
    assertEqual(ev3.kind, 'lost');
    assertEqual(run3.state, 'lost', 'STOP on the auto-launched final run forfeits it');
    assertEqual(run3.reason, 'temps');
    // and no tick can ever bring that run back to placing either
    assertDeepEqual(E.tick_timer(run3, 1), []);
    assertEqual(run3.state, 'lost');
    // --- no run in progress: null (the UI's button/space paths are no-ops)
    const run4 = E.new_run(map);
    assertEqual(E.stop_run(run4), null, 'stop while placing is a no-op');
    E.launch_run(run4);
    run4.state = 'won';
    assertEqual(E.stop_run(run4), null, 'stop on a finished run is a no-op');
    assertEqual(E.stop_run(null), null, 'stop with no run is a no-op');
});

test('re-entering a cell with another facing does not re-collect its carrot/coin', () => {
    // 4x2: start (0,0) facing right; carrot+coin at (1,0); bush at (3,0)
    const map = hand_map(4, 2, (x, y) => {
        if (x === 0 && y === 0) { return E.CELL_START; }
        if (x === 1 && y === 0) { return E.CELL_CARROT; }
        if (x === 3 && y === 0) { return E.CELL_BUSH; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 2, coins: { '1,0': 2 } });
    const run = E.new_run(map);
    E.launch_run(run);
    let evs = E.step_run(run); // (1,0): carrot + coin
    assertTrue(evs.some(e => e.carrot), 'carrot collected');
    assertTrue(evs.some(e => e.coin), 'coin collected');
    assertEqual(run.carrots_left, 1);
    assertEqual(run.coins_collected.length, 1);
    E.step_run(run); // (2,0)
    evs = E.step_run(run); // bush at (3,0): bounce, now facing left
    assertEqual(evs[0].kind, 'bounce');
    evs = E.step_run(run); // (1,0) again, facing left: a re-entry, not a loop
    assertEqual(evs[0].kind, 'move');
    assertEqual(evs[0].x, 1); assertEqual(evs[0].y, 0);
    assertTrue(!evs.some(e => e.carrot), 'carrot not re-collected on re-entry');
    assertTrue(!evs.some(e => e.coin), 'coin not re-collected on re-entry');
    assertEqual(run.carrots_left, 1);
    assertEqual(run.coins_collected.length, 1, 'each collected once per run');
    assertEqual(run.state, 'running');
});

test('tick: time-up with no arrows placed still auto-launches (run starts from start cell)', () => {
    const map = hand_map(2, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_CARROT),
        { start: { x: 0, y: 0, dir: 1 }, time: 3 });
    const run = E.new_run(map);
    const evs = E.tick_timer(run, 10);
    assertEqual(run.state, 'running');
    assertTrue(evs.some(e => e.kind === 'auto_launch'));
    E.step_run(run); // straight into the carrot: won even with 0 time left
    assertEqual(run.state, 'won');
    assertEqual(run.time_left, 0, 'time bonus will be 0');
});

/* ---------- scoring and stars ---------- */

test('score_run: coins + time bonus + completion, null when not won', () => {
    const map = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        return x === 3 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, time: 60, tier: 0, coins: { '1,0': 1, '2,0': 2 } });
    const run = E.new_run(map);
    assertEqual(E.score_run(map, run), null, 'not won -> null');
    E.launch_run(run);
    E.step_run(run); E.step_run(run); E.step_run(run); // collect both coins + carrot
    assertEqual(run.state, 'won');
    run.time_left = 40;
    const s = E.score_run(map, run);
    assertEqual(s.coins, 10 + 25);
    assertEqual(s.time_bonus, 40 * 5);
    assertEqual(s.completion, 100 * 1, 'tier 0 -> level 1 -> 100');
    assertEqual(s.total, s.coins + s.time_bonus + s.completion);
});

test('score_run: level 18 adds the flat completion bonus', () => {
    const map = hand_map(2, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_CARROT),
        { start: { x: 0, y: 0, dir: 1 }, time: 25, tier: 17 });
    const run = E.new_run(map);
    E.launch_run(run);
    E.step_run(run);
    assertEqual(run.state, 'won');
    const s = E.score_run(map, run);
    assertEqual(s.completion, 100 * 18 + 500);
});

test('stars_for: 1 for a win, +1 all coins, +1 >=30% time left, max 3', () => {
    const mk = () => hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        return x === 3 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, time: 60, coins: { '1,0': 1 } });
    const run = E.new_run(mk());
    assertEqual(E.stars_for(run.map, run), 0, 'not won -> 0 stars');
    E.launch_run(run);
    E.step_run(run); E.step_run(run); E.step_run(run);
    assertEqual(run.state, 'won');
    run.time_left = 10; // < 30% of 60, coin collected though
    assertEqual(E.stars_for(run.map, run), 2, 'win + all coins');
    run.time_left = 50; // >= 30%
    assertEqual(E.stars_for(run.map, run), 3, 'win + coins + time');
    // leave the coin behind: 2 stars max with plenty of time
    const run2 = E.new_run(mk());
    E.launch_run(run2);
    E.step_run(run2); // skips (1,0)? no: (1,0) has the coin... build map without coin on path instead
    const map3 = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        return x === 3 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, time: 60, coins: { '0,0': 1 } }); // coin on start: never collected
    const run3 = E.new_run(map3);
    E.launch_run(run3);
    E.step_run(run3); E.step_run(run3); E.step_run(run3);
    run3.time_left = 50;
    assertEqual(E.stars_for(map3, run3), 2, 'win + time but coin missed');
});

