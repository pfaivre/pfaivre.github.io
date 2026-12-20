// Test cases: canonical placement decision (hover/mutation agreement), the
// single placement snapshot, and atomic win rewards — thermos review fixes.
// Run by ange-gardien.test.js (gjs) — do not run standalone.

test('placement_decision: arrow selection — place/remove/stock/cell/state agree with the mutation', () => {
    // 5x3: start (0,1) facing right, wall at (2,1), empty elsewhere
    const map = hand_map(5, 3, (x, y) => (x === 0 && y === 1 ? E.CELL_START
        : (x === 2 && y === 1 ? E.CELL_WALL : E.CELL_EMPTY)),
        { start: { x: 0, y: 1, dir: 1 }, budget: [1, 0, 0, 0], katana_stock: 1, carrots_total: 99 });
    const run = E.new_run(map);
    const sel = { type: 'arrow', dir: 0 };
    // free cell with stock -> place, and the mutation agrees
    let d = E.placement_decision(run, 1, 1, sel);
    assertDeepEqual(d, { action: 'place', reason: 'ok' });
    assertTrue(E.place_arrow(run, 1, 1, 0), 'mutation agrees: place succeeds');
    // the placed arrow -> remove, and the mutation agrees
    d = E.placement_decision(run, 1, 1, sel);
    assertDeepEqual(d, { action: 'remove', reason: 'ok' });
    assertTrue(E.remove_arrow(run, 1, 1), 'mutation agrees: remove succeeds');
    // wall cell -> none/cell, mutation refuses
    d = E.placement_decision(run, 2, 1, sel);
    assertDeepEqual(d, { action: 'none', reason: 'cell' });
    assertTrue(!E.place_arrow(run, 2, 1, 0), 'mutation agrees: wall refuses');
    // free cell, direction stock spent, no joker -> none/stock
    d = E.placement_decision(run, 3, 1, { type: 'arrow', dir: 1 });
    assertDeepEqual(d, { action: 'none', reason: 'stock' });
    assertTrue(!E.place_arrow(run, 3, 1, 1), 'mutation agrees: no stock refuses');
    // a joker (flèche+) makes the same cell placeable in ANY direction
    const run2 = E.new_run(map, { fleche_plus: 1 });
    d = E.placement_decision(run2, 3, 1, { type: 'arrow', dir: 1 });
    assertDeepEqual(d, { action: 'place', reason: 'ok' }, 'joker pool: any direction placeable');
    assertTrue(E.place_arrow(run2, 3, 1, 1), 'mutation agrees: joker spent');
    // running state -> none/state everywhere
    E.launch_run(run2);
    d = E.placement_decision(run2, 1, 1, sel);
    assertDeepEqual(d, { action: 'none', reason: 'state' });
    // null run -> none/state (the UI hover path passes its possibly-null run)
    d = E.placement_decision(null, 1, 1, sel);
    assertDeepEqual(d, { action: 'none', reason: 'state' });
});

test('placement_decision: katana selection — place/remove/stock/cell agree with the mutation', () => {
    const map = hand_map(4, 2, (x, y) => (x === 0 && y === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, budget: [0, 0, 0, 0], katana_stock: 1, carrots_total: 99 });
    const run = E.new_run(map);
    const ksel = { type: 'katana' };
    // free cell with stock -> place
    let d = E.placement_decision(run, 1, 0, ksel);
    assertDeepEqual(d, { action: 'place', reason: 'ok' });
    assertTrue(E.place_katana(run, 1, 0), 'mutation agrees: place succeeds');
    // on the katana -> remove
    d = E.placement_decision(run, 1, 0, ksel);
    assertDeepEqual(d, { action: 'remove', reason: 'ok' });
    assertTrue(E.remove_katana(run, 1, 0), 'mutation agrees: remove succeeds');
    // stock spent -> none/stock on a free cell
    assertTrue(E.place_katana(run, 1, 0)); // spend the only katana
    d = E.placement_decision(run, 2, 0, ksel);
    assertDeepEqual(d, { action: 'none', reason: 'stock' });
    assertTrue(!E.place_katana(run, 2, 0), 'mutation agrees: no stock refuses');
    // arrow selected on the katana cell -> swap target, but no arrow stock
    // left (budget 0, no joker) -> none/stock; with stock it would swap
    d = E.placement_decision(run, 1, 0, { type: 'arrow', dir: 0 });
    assertDeepEqual(d, { action: 'none', reason: 'stock' });
    assertTrue(!E.place_arrow(run, 1, 0, 0), 'mutation agrees: no stock refuses');
    assertTrue(run.katanas[0][1], 'the refused swap leaves the katana in place');
    // katana selected on an arrow cell -> SWAP (owner request 2026-12-20):
    // the arrow is refunded to its pool and the katana takes the cell
    const run2 = E.new_run(map, { fleche_plus: 1 });
    assertTrue(E.place_arrow(run2, 1, 1, 0)); // joker arrow
    d = E.placement_decision(run2, 1, 1, ksel);
    assertDeepEqual(d, { action: 'place', reason: 'ok' });
    assertTrue(E.place_katana(run2, 1, 1), 'mutation agrees: swap succeeds');
    assertTrue(run2.katanas[1][1] && run2.arrows[1][1] < 0, 'the arrow is replaced by the katana');
    assertEqual(run2.stock_wild, 1, 'the swap refunds the joker arrow');
    assertEqual(run2.katana_stock, 0, 'the katana stock is spent');
    // a refused swap (no katana stock) leaves the arrow untouched
    const run3 = E.new_run(map, { fleche_plus: 1 });
    run3.katana_stock = 0;
    assertTrue(E.place_arrow(run3, 1, 1, 0)); // joker arrow
    d = E.placement_decision(run3, 1, 1, ksel);
    assertDeepEqual(d, { action: 'none', reason: 'stock' });
    assertTrue(!E.place_katana(run3, 1, 1), 'mutation agrees: no stock refuses');
    assertTrue(run3.arrows[1][1] === 0, 'the refused swap leaves the arrow in place');
    assertEqual(run3.stock_wild, 0, 'and refunds nothing');
});

test('placement_decision: agrees with the engine primitives on every cell of a generated map', () => {
    const map = E.generate_map(3, 7);
    const run = E.new_run(map, { fleche_plus: 1, katana_plus: 1 });
    const sels = [{ type: 'arrow', dir: 0 }, { type: 'arrow', dir: 2 }, { type: 'katana' }];
    for (let y = 0; y < map.h; y++) {
        for (let x = 0; x < map.w; x++) {
            for (const sel of sels) {
                const d = E.placement_decision(run, x, y, sel);
                const occ = E.occupied_at(run, x, y);
                let expect;
                if (sel.type === 'katana') {
                    expect = occ === 'katana' ? 'remove'
                        : (E.can_place_katana(run, x, y) ? 'place' : 'none');
                } else {
                    expect = occ === 'arrow' ? 'remove'
                        : (E.can_place(run, x, y) && (run.stock[sel.dir] + run.stock_wild > 0) ? 'place' : 'none');
                }
                assertEqual(d.action, expect, 'decision at ' + x + ',' + y + ' sel ' + JSON.stringify(sel));
            }
        }
    }
});

test('placement snapshot: ONE object at launch, restored on a poof (thermos review)', () => {
    // 5x1 corridor, start (0,0) facing right; budget: one RIGHT arrow only
    const map = hand_map(5, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, budget: [0, 1, 0, 0], katana_stock: 1, carrots_total: 99 });
    const run = E.new_run(map, { fleche_plus: 1 });
    assertEqual(run.placement_snapshot, null, 'no snapshot before launch');
    assertTrue(E.place_arrow(run, 1, 0, 1)); // direction stock
    assertTrue(E.place_arrow(run, 2, 0, 0)); // joker (stock[0] = 0)
    assertTrue(E.place_katana(run, 3, 0));
    assertTrue(E.launch_run(run));
    const snap = run.placement_snapshot;
    assertTrue(snap && snap.arrows && snap.arrow_wild && snap.katanas,
        'one snapshot object holding the three grids');
    assertEqual(snap.arrows[0][1], 1);
    assertEqual(snap.arrow_wild[0][2], true, 'joker provenance snapshotted too');
    assertEqual(snap.katanas[0][3], true);
    // walk off the grid (the dir-0 arrow at (2,0) turns Toudou up) -> poof
    for (let i = 0; i < 6 && run.state === 'running'; i++) { E.step_run(run); }
    assertEqual(run.state, 'placing', 'poofed back to placing');
    assertEqual(run.arrows[0][1], 1, 'arrow restored from the snapshot');
    assertEqual(run.arrows[0][2], 0, 'joker arrow restored');
    assertEqual(run.katanas[0][3], true, 'katana restored');
    assertTrue(E.remove_arrow(run, 2, 0));
    assertEqual(run.stock_wild, 1, 'restored joker still refunds to the joker pool');
});

test('apply_win_rewards: all rewards in one call — progression, wallet, vegetable, jackpotager', () => {
    const save = { version: E.SAVE_VERSION, unlocked_level: 1, stars: {}, best: {}, total_score: 0,
        coin_wallet: 0, vegetable_levels: {}, vegetables: [], jackpotager: false,
        options: E.default_options(), settings: { sound: true, music: true } };
    // level 3 win: 120 points, 2 stars, 30 coins, vegetable 'radis'
    let r = E.apply_win_rewards(save, 3, 120, 2, 30, 'radis');
    assertEqual(save.unlocked_level, 4, 'next level unlocked');
    assertEqual(save.stars[3], 2);
    assertEqual(save.best[3], 120);
    assertEqual(save.total_score, 120);
    assertEqual(save.coin_wallet, 30, 'wallet fed by the won attempt');
    assertDeepEqual(r, { veg: 'radis', count: 1, jackpotager: false });
    assertDeepEqual(save.vegetables, ['radis']);
    // a lower re-win keeps the maxes and does not double-record the vegetable
    r = E.apply_win_rewards(save, 3, 80, 1, 10, 'radis');
    assertEqual(save.stars[3], 2, 'stars keep the max');
    assertEqual(save.best[3], 120, 'best keeps the max');
    assertEqual(save.total_score, 200, 'total accumulates');
    assertEqual(save.coin_wallet, 40);
    assertDeepEqual(r, { veg: null, count: 1, jackpotager: false },
        'already-collected vegetable not recorded twice');
    // unlock caps at LEVELS.length; no vegetable -> null
    r = E.apply_win_rewards(save, E.LEVELS.length, 50, 3, 0, null);
    assertEqual(save.unlocked_level, E.LEVELS.length, 'unlock capped at the last level');
    assertDeepEqual(r, { veg: null, count: 1, jackpotager: false });
    // the 8th vegetable sets the Jackpotager achievement
    const save2 = Object.assign({}, save, {
        vegetables: E.VEGETABLES.slice(0, 7).map(v => v.id), jackpotager: false
    });
    const lastVeg = E.VEGETABLES[7].id;
    r = E.apply_win_rewards(save2, 1, 10, 1, 0, lastVeg);
    assertEqual(r.veg, lastVeg);
    assertEqual(r.count, 8);
    assertEqual(r.jackpotager, true, 'jackpotager at 8/8');
    assertEqual(save2.jackpotager, true);
});
