// Test cases: Jackpotager (A18) — the 8 vegetables, vegetable levels rolled once
// per save, vegetable placed on the solution path before the last carrot,
// pickup event semantics, save fields. Run by ange-gardien.test.js (gjs) —
// do not run standalone.

/* ---------- VEGETABLES / roll_vegetable_levels ---------- */

test('VEGETABLES: the 8 Jackpotager vegetables, ids usable as sprite suffixes (A18)', () => {
    assertEqual(E.VEGETABLES.length, 8, '8 vegetables');
    const ids = E.VEGETABLES.map(v => v.id).sort();
    assertDeepEqual(ids,
        ['aubergine', 'chou-fleur', 'mais', 'poireau', 'poivron-jaune', 'poivron-rouge', 'radis', 'tomate']);
    for (const v of E.VEGETABLES) {
        assertTrue(typeof v.label === 'string' && v.label.length > 0, 'label for ' + v.id);
        assertTrue(/^[a-z0-9-]+$/.test(v.id), 'id usable in sprite name veg-' + v.id);
        assertEqual(E.VEGETABLE_BY_ID[v.id], v, 'VEGETABLE_BY_ID indexes ' + v.id);
        assertEqual(v.sprite, 'veg-' + v.id, 'sprite name for ' + v.id);
    }
    assertEqual(Object.keys(E.VEGETABLE_BY_ID).length, E.VEGETABLES.length, 'one index entry per vegetable');
});

test('roll_vegetable_levels: 8 of 18 levels, all 8 vegetables used exactly once, deterministic (A18)', () => {
    const a = E.roll_vegetable_levels(123);
    assertDeepEqual(a, E.roll_vegetable_levels(123), 'deterministic in the save seed');
    const keys = Object.keys(a);
    assertEqual(keys.length, 8, 'exactly 8 vegetable levels');
    const usedLevels = {}, usedVegs = {};
    const allIds = E.VEGETABLES.map(v => v.id);
    for (const k of keys) {
        const lv = parseInt(k, 10);
        assertTrue(Number.isInteger(lv) && lv >= 1 && lv <= 18, 'level key in 1..18: ' + k);
        assertTrue(!usedLevels[lv], 'level used once: ' + k);
        usedLevels[lv] = 1;
        assertTrue(allIds.indexOf(a[k]) >= 0, 'valid vegetable id: ' + a[k]);
        assertTrue(!usedVegs[a[k]], 'vegetable used once: ' + a[k]);
        usedVegs[a[k]] = 1;
    }
    assertDeepEqual(Object.keys(usedVegs).sort(), allIds.slice().sort(), 'all 8 vegetables assigned');
});

test('roll_vegetable_levels: assignments vary with the save seed', () => {
    const seen = {};
    for (let s = 1; s <= 6; s++) {
        seen[JSON.stringify(E.roll_vegetable_levels(s))] = 1;
    }
    assertTrue(Object.keys(seen).length > 1, 'different seeds -> different assignments');
});

/* ---------- generator: vegetable on the route before the last carrot ---------- */

test('generate_map: plain maps (no vegetable id) carry no vegetable cell (back-compat)', () => {
    for (let t = 0; t < 18; t++) {
        const map = E.generate_map(t, 7);
        assertEqual(map.vegetable, null);
        for (let y = 0; y < map.h; y++) {
            for (let x = 0; x < map.w; x++) {
                assertTrue(map.cells[y][x] !== E.CELL_VEGETABLE, 'no vegetable cell on tier ' + t);
            }
        }
    }
});

test('generate_map: every tier accepts a vegetable and stays solvable, vegetable collected (A18)', () => {
    for (let t = 0; t < 18; t++) {
        for (let s = 1; s <= 8; s++) {
            const map = E.generate_map(t, s, 'mais');
            assertTrue(map.vegetable, 'tier ' + t + ' seed ' + s + ' carries the vegetable');
            assertEqual(map.vegetable.id, 'mais');
            assertEqual(map.cells[map.vegetable.y][map.vegetable.x], E.CELL_VEGETABLE, 'cell marked');
            assertDeepEqual(map.solution.vegetable, map.vegetable, 'solution records the vegetable');
            const run = solve_map(map);
            assertEqual(run.state, 'won', 'tier ' + t + ' seed ' + s + ' winnable with vegetable');
            assertTrue(run.vegetable_taken, 'tier ' + t + ' seed ' + s + ': solution collects the vegetable');
            assertTrue(map.solution.vegetable_collected, 'verify_map recorded the collection');
        }
    }
});

test('generate_map: vegetable on the solution path BEFORE the last carrot, every vegetable level x seeds (A18)', () => {
    for (let saveSeed = 1; saveSeed <= 3; saveSeed++) {
        const levels = E.roll_vegetable_levels(saveSeed);
        for (const k of Object.keys(levels)) {
            const tier = parseInt(k, 10) - 1;
            const vegId = levels[k];
            for (let s = 1; s <= 20; s++) {
                const map = E.generate_map(tier, s, vegId);
                assertTrue(map.vegetable, 'level ' + k + ' seed ' + s + ' carries ' + vegId);
                assertEqual(map.vegetable.id, vegId);
                // no placed item needed on the vegetable cell
                for (const a of map.solution.arrows) {
                    assertTrue(!(a.x === map.vegetable.x && a.y === map.vegetable.y),
                        'no solution arrow on the vegetable');
                }
                for (const kk of map.solution.katanas) {
                    assertTrue(!(kk.x === map.vegetable.x && kk.y === map.vegetable.y),
                        'no solution katana on the vegetable');
                }
                assertTrue(map.cells[map.vegetable.y][map.vegetable.x] === E.CELL_VEGETABLE);
                // replay the recorded solution: won, vegetable picked up strictly before the win
                const run = E.new_run(map);
                for (const a of map.solution.arrows) { assertTrue(E.place_arrow(run, a.x, a.y, a.dir)); }
                for (const kk of map.solution.katanas) { assertTrue(E.place_katana(run, kk.x, kk.y)); }
                assertTrue(E.launch_run(run));
                let vegStep = -1, winStep = -1, step = 0;
                let guard = map.w * map.h * 8 + 64;
                while (run.state === 'running' && guard-- > 0) {
                    const evs = E.step_run(run);
                    for (const ev of evs) {
                        if (ev.vegetable) { vegStep = step; }
                        if (ev.kind === 'won') { winStep = step; }
                    }
                    step++;
                }
                assertEqual(run.state, 'won', 'level ' + k + ' seed ' + s + ' winnable');
                assertTrue(vegStep >= 0, 'level ' + k + ' seed ' + s + ': solution steps on the vegetable');
                assertTrue(winStep > vegStep,
                    'level ' + k + ' seed ' + s + ': vegetable before the last carrot (veg ' +
                    vegStep + ' < win ' + winStep + ')');
            }
        }
    }
});

/* ---------- engine semantics on hand-built maps (A18) ---------- */

test('vegetable cell: walkable, item placement allowed (like carrots), pickup carries the id, not a win condition', () => {
    const map = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 1) { return E.CELL_VEGETABLE; }
        if (x === 3) { return E.CELL_CARROT; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, katana_stock: 1, vegetable: { x: 1, y: 0, id: 'radis' } });
    const run = E.new_run(map);
    // A18: the vegetable cell takes arrows/katanas like a carrot cell (original allows it)
    assertTrue(E.can_place(run, 1, 0), 'arrow allowed on the vegetable cell');
    assertTrue(E.place_arrow(run, 1, 0, 2), 'place_arrow works on the vegetable cell');
    assertTrue(E.remove_arrow(run, 1, 0), 'and can be removed again');
    assertTrue(E.can_place_katana(run, 1, 0), 'katana allowed on the vegetable cell');
    assertTrue(E.can_place(run, 2, 0), 'plain empty cell still placeable');
    assertTrue(!run.vegetable_taken, 'not taken at start');
    E.launch_run(run);
    const ev1 = E.step_run(run); // -> (1,0) vegetable
    assertEqual(ev1[0].kind, 'move');
    assertEqual(ev1[0].vegetable, 'radis', 'vegetable event carries the id');
    assertTrue(run.vegetable_taken, 'marked taken');
    assertEqual(run.state, 'running', 'the vegetable alone does not win the level');
    assertEqual(run.carrots_left, 1, 'carrots untouched');
    E.step_run(run); // -> (2,0)
    const ev3 = E.step_run(run); // -> (3,0) last carrot
    assertEqual(run.state, 'won');
    assertTrue(ev3.some(e => e.kind === 'won'), 'win still comes from the last carrot (A5)');
});

test('an arrow placed on the vegetable cell is consumed on entry, the vegetable still collected', () => {
    const map = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 1) { return E.CELL_VEGETABLE; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99, vegetable: { x: 1, y: 0, id: 'mais' } });
    const run = E.new_run(map);
    assertTrue(E.place_arrow(run, 1, 0, 2)); // down on the vegetable cell
    E.launch_run(run);
    const evs = E.step_run(run); // -> (1,0): arrow consumed AND vegetable collected
    const mv = evs.find(e => e.kind === 'move');
    assertEqual(mv.arrow_consumed, 2, 'arrow on the vegetable cell is consumed (A14)');
    assertEqual(mv.vegetable, 'mais', 'vegetable still collected');
    assertTrue(run.vegetable_taken);
});

test('vegetable is collected once per run: no re-pickup when re-entering the cell (A18)', () => {
    // 4x2: start (0,0) facing right, vegetable at (1,0), bush at (3,0)
    const map = hand_map(4, 2, (x, y) => {
        if (x === 0 && y === 0) { return E.CELL_START; }
        if (x === 1 && y === 0) { return E.CELL_VEGETABLE; }
        if (x === 3 && y === 0) { return E.CELL_BUSH; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99, vegetable: { x: 1, y: 0, id: 'mais' } });
    const run = E.new_run(map);
    E.launch_run(run);
    let evs = E.step_run(run); // (1,0) vegetable
    assertTrue(evs.some(e => e.vegetable === 'mais'), 'pickup event on first pass');
    E.step_run(run); // (2,0)
    E.step_run(run); // bush at (3,0): bounce, facing left
    evs = E.step_run(run); // (1,0) again, facing left: re-entry, no re-pickup
    assertEqual(evs[0].kind, 'move');
    assertTrue(!evs.some(e => e.vegetable), 'no vegetable event on re-entry');
    assertTrue(run.vegetable_taken, 'still marked taken');
});

test('a fresh attempt (new_run) may pick the vegetable up again', () => {
    const map = hand_map(3, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 1) { return E.CELL_VEGETABLE; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99, vegetable: { x: 1, y: 0, id: 'tomate' } });
    const run = E.new_run(map);
    E.launch_run(run);
    E.step_run(run);
    assertTrue(run.vegetable_taken);
    const run2 = E.new_run(map); // fresh attempt (new run on the same map)
    assertTrue(!run2.vegetable_taken, 'fresh attempt resets the pickup flag');
    E.launch_run(run2);
    const evs = E.step_run(run2);
    assertTrue(evs.some(e => e.vegetable === 'tomate'), 'pickup event fires again on a fresh attempt');
});
