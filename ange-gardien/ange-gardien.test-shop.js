// Test cases: boutique (A19) — BUYABLES, buy_option, apply_options, aimant
// magnet, coin wallet accounting, sablier-extended star threshold.
// Run by ange-gardien.test.js (gjs) — do not run standalone.

function fresh_options() { return E.default_options(); }

test('BUYABLES: the 5 boutique options with shop icons, level pips and escalating prices (A19)', () => {
    assertEqual(E.BUYABLES.length, 5);
    assertDeepEqual(E.BUYABLES.map(b => b.id),
        ['fleche_plus', 'katana_plus', 'katana_infini', 'sablier', 'aimant']);
    for (const b of E.BUYABLES) {
        assertTrue(b.name.length > 0 && b.desc.length > 0, 'name/desc for ' + b.id);
        assertTrue(b.icon.indexOf('shop-') === 0, 'shop icon sprite for ' + b.id);
        assertTrue(Number.isInteger(b.max) && b.max >= 1, 'max for ' + b.id);
        assertEqual(b.prices.length, b.max, 'one price per pip level for ' + b.id);
        for (let i = 0; i < b.prices.length; i++) {
            assertTrue(b.prices[i] > 0, 'positive price for ' + b.id);
            if (i > 0) { assertTrue(b.prices[i] > b.prices[i - 1], b.id + ': prices escalate per level'); }
        }
    }
    // starting-point prices from SPEC §6
    assertDeepEqual(E.BUYABLES[0].prices, [50, 100, 200], 'flèche+ 50/100/200');
    assertDeepEqual(E.BUYABLES[1].prices, [50, 100, 200], 'katana+ 50/100/200');
    assertDeepEqual(E.BUYABLES[2].prices, [1000], 'katana infini 1000');
    assertDeepEqual(E.BUYABLES[3].prices, [150, 300, 600, 1200], 'sablier 150/300/600/1200');
    assertDeepEqual(E.BUYABLES[4].prices, [150], 'aimant 150');
    assertDeepEqual(E.OPTION_DEFAULTS,
        { fleche_plus: 0, katana_plus: 0, katana_infini: false, sablier: 0, aimant: false });
});

test('buy_option: funds check, level pips, escalating prices, max, unknown id; no mutation on failure (A19)', () => {
    const save = { coin_wallet: 100, options: fresh_options() };
    let r = E.buy_option(save, 'nope');
    assertTrue(!r.ok && r.reason === 'unknown', 'unknown id rejected');
    assertEqual(save.coin_wallet, 100);
    // insufficient funds: katana_infini costs 1000
    r = E.buy_option(save, 'katana_infini');
    assertTrue(!r.ok && r.reason === 'funds' && r.price === 1000, 'funds check carries the price');
    assertEqual(save.coin_wallet, 100, 'wallet untouched on failure');
    assertEqual(save.options.katana_infini, false, 'option untouched on failure');
    // buy flèche+ level 1 for 50
    r = E.buy_option(save, 'fleche_plus');
    assertTrue(r.ok && r.price === 50 && r.level === 1);
    assertEqual(save.coin_wallet, 50);
    assertEqual(save.options.fleche_plus, 1);
    // next level costs 100 — not enough with 50 left
    r = E.buy_option(save, 'fleche_plus');
    assertTrue(!r.ok && r.reason === 'funds' && r.price === 100);
    assertEqual(save.options.fleche_plus, 1, 'level unchanged on failure');
    // top up and buy to max (100 then 200)
    save.coin_wallet = 1000;
    r = E.buy_option(save, 'fleche_plus');
    assertTrue(r.ok && r.level === 2 && save.coin_wallet === 900);
    r = E.buy_option(save, 'fleche_plus');
    assertTrue(r.ok && r.level === 3 && save.coin_wallet === 700);
    r = E.buy_option(save, 'fleche_plus');
    assertTrue(!r.ok && r.reason === 'max', 'maxed out');
    assertEqual(save.coin_wallet, 700, 'no charge at max');
    // sablier is now a leveled option (max 4, +15 s per level, escalating prices)
    r = E.buy_option(save, 'sablier');
    assertTrue(r.ok && r.price === 150 && save.options.sablier === 1 && save.coin_wallet === 550);
    r = E.buy_option(save, 'sablier');
    assertTrue(r.ok && r.price === 300 && save.options.sablier === 2 && save.coin_wallet === 250);
    r = E.buy_option(save, 'sablier');
    assertTrue(!r.ok && r.reason === 'funds' && r.price === 600, 'level 3 costs 600');
    assertEqual(save.options.sablier, 2, 'level unchanged on failure');
    // one-shot options are still stored as booleans (katana infini, now 1000)
    save.coin_wallet = 1000;
    r = E.buy_option(save, 'katana_infini');
    assertTrue(r.ok && r.price === 1000 && save.options.katana_infini === true && save.coin_wallet === 0);
    r = E.buy_option(save, 'katana_infini');
    assertTrue(!r.ok && r.reason === 'max', 'boolean option maxed at 1');
    // missing options object is created with defaults (on success only)
    const save2 = { coin_wallet: 60 };
    r = E.buy_option(save2, 'fleche_plus');
    assertTrue(r.ok && r.price === 50 && save2.coin_wallet === 10);
    assertEqual(save2.options.fleche_plus, 1);
    // a failed purchase must not create/mutate options at all
    const saveF = { coin_wallet: 10 };
    r = E.buy_option(saveF, 'katana_infini');
    assertTrue(!r.ok && r.reason === 'funds');
    assertTrue(saveF.options === undefined, 'no options object created on failure');
    assertEqual(saveF.coin_wallet, 10);
    // junk stored levels count as 0 — the wallet can never become NaN
    const saveJ = { coin_wallet: 100, options: fresh_options() };
    saveJ.options.fleche_plus = -2;
    r = E.buy_option(saveJ, 'fleche_plus');
    assertTrue(r.ok && r.price === 50 && r.level === 1, 'negative level treated as 0');
    assertEqual(saveJ.coin_wallet, 50);
    assertTrue(isFinite(saveJ.coin_wallet), 'wallet stays finite');
    const saveJ2 = { coin_wallet: 60, options: Object.assign(fresh_options(), { katana_plus: 'x' }) };
    r = E.buy_option(saveJ2, 'katana_plus');
    assertTrue(r.ok && r.price === 50 && r.level === 1 && saveJ2.coin_wallet === 10, 'junk level treated as 0');
    assertTrue(isFinite(saveJ2.coin_wallet));
});

test('BUYABLE_BY_ID / option_level / default_options: the boutique schema lives in one place (A19)', () => {
    assertEqual(Object.keys(E.BUYABLE_BY_ID).length, E.BUYABLES.length);
    for (const b of E.BUYABLES) { assertTrue(E.BUYABLE_BY_ID[b.id] === b, 'by-id lookup for ' + b.id); }
    assertEqual(E.option_level(true), 1);
    assertEqual(E.option_level(false), 0);
    assertEqual(E.option_level(2), 2);
    assertEqual(E.option_level(-3), 0, 'negative -> 0');
    assertEqual(E.option_level('x'), 0, 'junk -> 0');
    assertEqual(E.option_level(undefined), 0);
    assertDeepEqual(E.default_options(), E.OPTION_DEFAULTS);
    assertTrue(E.default_options() !== E.OPTION_DEFAULTS, 'fresh copy on each call');
});

test('apply_options: flat bonuses per owned option (A19)', () => {
    assertDeepEqual(E.apply_options(null), { arrows_wild: 0, katana: 0, time: 0, aimant: false });
    assertDeepEqual(E.apply_options({}), { arrows_wild: 0, katana: 0, time: 0, aimant: false });
    assertDeepEqual(E.apply_options({ fleche_plus: 2 }),
        { arrows_wild: 2, katana: 0, time: 0, aimant: false });
    const b = E.apply_options({ fleche_plus: 3, katana_plus: 2, sablier: 2, aimant: true });
    assertEqual(b.arrows_wild, 3, 'flèche+ : +1 joker arrow per level (any direction)');
    assertEqual(b.katana, 2);
    assertEqual(b.time, 30, 'sablier : +15 s per level');
    assertTrue(b.aimant);
    assertEqual(E.apply_options({ sablier: 4 }).time, 60, '4 sabliers = +60 s max');
    assertEqual(E.apply_options({ sablier: true }).time, 15, 'legacy boolean sablier reads as 1 level');
    assertEqual(E.apply_options({ katana_plus: 3, katana_infini: true }).katana, Infinity,
        'katana infini wins over katana+');
    const j = E.apply_options({ fleche_plus: 'x', katana_plus: -2, sablier: 0, aimant: 0 });
    assertDeepEqual(j, { arrows_wild: 0, katana: 0, time: 0, aimant: false }, 'junk -> defaults');
});

test('new_run with options: joker arrow pool, katana stock +/infini, sablier time_total, aimant flag (A19)', () => {
    const map = E.generate_map(0, 3);
    const base = E.new_run(map);
    assertEqual(base.time_total, map.time, 'no sablier: time_total = map.time');
    assertEqual(base.time_left, map.time);
    assertEqual(base.stock_wild, 0);
    assertTrue(!base.aimant);
    const run = E.new_run(map, { fleche_plus: 2, katana_plus: 1, sablier: 2, aimant: true });
    assertDeepEqual(run.stock, base.stock, 'flèche+ no longer touches the per-direction stock');
    assertEqual(run.stock_wild, 2, 'flèche+ adds +2 joker arrows');
    assertEqual(run.katana_stock, map.katana_stock + 1, 'katana+ adds stock');
    assertEqual(run.time_total, map.time + 30, 'sablier extends the total (+15 s per level)');
    assertEqual(run.time_left, map.time + 30);
    assertTrue(run.aimant);
    // katana infini: placement never runs out
    const inf = E.new_run(map, { katana_infini: true });
    assertEqual(inf.katana_stock, Infinity);
    let placed = 0;
    for (let y = 0; y < map.h && placed < 5; y++) {
        for (let x = 0; x < map.w && placed < 5; x++) {
            if (E.can_place_katana(inf, x, y)) { assertTrue(E.place_katana(inf, x, y)); placed++; }
        }
    }
    assertEqual(placed, 5, 'placed 5 katanas');
    assertEqual(inf.katana_stock, Infinity, 'infini stock never decreases');
});

test('flèche+ joker arrows: any direction, direction stock first, refund to the right pool (A19)', () => {
    // 5x1 corridor, start (0,0) facing right; budget: one UP arrow only
    const map = hand_map(5, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, budget: [1, 0, 0, 0], carrots_total: 99 });
    const run = E.new_run(map, { fleche_plus: 2 });
    assertEqual(run.stock_wild, 2);
    // the direction's own stock is spent first
    assertTrue(E.place_arrow(run, 1, 0, 0));
    assertEqual(run.stock[0], 0);
    assertEqual(run.stock_wild, 2, 'direction stock spent before jokers');
    // empty direction -> a joker is spent, in ANY direction
    assertTrue(E.place_arrow(run, 2, 0, 1));
    assertEqual(run.stock_wild, 1);
    assertTrue(E.place_arrow(run, 3, 0, 2));
    assertEqual(run.stock_wild, 0);
    assertTrue(!E.place_arrow(run, 4, 0, 3), 'no stock left anywhere');
    // removing refunds the pool that paid
    assertTrue(E.remove_arrow(run, 2, 0));
    assertEqual(run.stock_wild, 1, 'joker refunded to the joker pool');
    assertEqual(run.stock[1], 0, 'direction stock untouched');
    assertTrue(E.remove_arrow(run, 1, 0));
    assertEqual(run.stock[0], 1, 'direction arrow refunded to its direction');
    assertEqual(run.stock_wild, 1);
    // a poof restores the placement AND the joker flags: the restored joker
    // arrow still refunds to the joker pool when removed afterwards
    assertTrue(E.place_arrow(run, 1, 0, 1)); // joker again (stock[1] = 0)
    assertEqual(run.stock_wild, 0);
    E.launch_run(run);
    for (let i = 0; i < 6 && run.state === 'running'; i++) { E.step_run(run); } // walks off the grid
    assertEqual(run.state, 'placing', 'off-grid poof back to placing');
    assertEqual(run.arrows[0][1], 1, 'the placed arrow is back on the board');
    assertTrue(E.remove_arrow(run, 1, 0));
    assertEqual(run.stock_wild, 1, 'restored joker still refunds to the joker pool');
    assertEqual(run.stock[1], 0);
});

test('aimant: coins within 1 cell are auto-collected on a move, once per run (A19)', () => {
    // 5x3, start (0,1) facing right; coin on the entered cell (1,1) + 3 neighbors;
    // bush at (4,1) so Toudou can bounce back and re-enter (1,1) facing left
    const map = hand_map(5, 3, (x, y) => (x === 0 && y === 1 ? E.CELL_START
        : (x === 4 && y === 1 ? E.CELL_BUSH : E.CELL_EMPTY)),
        { start: { x: 0, y: 1, dir: 1 }, carrots_total: 99,
          coins: { '1,1': 2, '1,0': 1, '1,2': 2, '2,1': 3 } });
    const run = E.new_run(map, { aimant: true });
    assertTrue(run.aimant);
    E.launch_run(run);
    const evs = E.step_run(run); // -> (1,1)
    const mv = evs.find(e => e.kind === 'move');
    assertEqual(mv.coin, 2, 'the walked-on coin is collected as usual');
    assertTrue(mv.aimant_coins, 'aimant_coins event on the move');
    assertEqual(mv.aimant_coins.length, 3, 'the 3 neighboring coins are auto-collected');
    assertEqual(run.coins_collected.length, 4, 'cell coin + 3 magnet coins in coins_collected');
    assertEqual(run.coins_collected.reduce((a, c) => a + c.value, 0), 25 + 10 + 25 + 50);
    // without the aimant, only the walked-on coin is collected
    const run2 = E.new_run(map);
    assertTrue(!run2.aimant);
    E.launch_run(run2);
    const mv2 = E.step_run(run2).find(e => e.kind === 'move');
    assertEqual(mv2.coin, 2);
    assertTrue(!mv2.aimant_coins, 'no magnet without the option');
    assertEqual(run2.coins_collected.length, 1);
    // once per run: re-entering the coin cell with another facing (bush bounce at
    // the corridor end) does not re-collect the magnet coins either
    let last = null;
    for (let i = 0; i < 5; i++) { last = E.step_run(run); } // (2,1) (3,1) bounce (3,1) (2,1) -> (1,1)
    const mv3 = last.find(e => e.kind === 'move');
    assertTrue(mv3 && mv3.x === 1 && mv3.y === 1, 're-entered the coin cell with another facing');
    assertTrue(!mv3.aimant_coins, 'no magnet re-collect on re-entry');
    assertTrue(!mv3.coin, 'walked-on coin not re-collected either');
    assertEqual(run.coins_collected.length, 4);
    assertEqual(run.state, 'running', 'no loop: each (cell, facing) visited once');
});

test('aimant: coins next to an exploding mine are not burned when the step is discarded (A19)', () => {
    // 4x3, start (0,1) facing right; an already-armed mine at (2,1); coins at (1,0) and (1,2)
    const map = hand_map(4, 3, (x, y) => {
        if (x === 0 && y === 1) { return E.CELL_START; }
        if (x === 2 && y === 1) { return E.CELL_MINE; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 1, dir: 1 }, carrots_total: 99, coins: { '1,0': 1, '1,2': 2 } });
    const run = E.new_run(map, { aimant: true });
    E.launch_run(run);
    run.mine_state['2,1'] = 1; // the mine was armed by an earlier pass
    const evs = E.step_run(run); // enters (1,1); the armed mine at (2,1) explodes
    assertTrue(evs.some(e => e.kind === 'mine_boom'), 'the mine explodes on the step');
    assertEqual(run.coins_collected.length, 0, 'no coins credited on the discarded step');
    assertTrue(!run.coins_taken['1,0'] && !run.coins_taken['1,2'], 'neighbor coins not marked taken');
    assertEqual(run.state, 'placing', 'the mine explosion only poofs back (stop-like)');
    assertEqual(run.reason, 'mine');
});

test('coin pickups feed the coin wallet as well as the score (credit_coin_wallet, §6/A19)', () => {
    const save = { coin_wallet: 0 };
    assertEqual(E.credit_coin_wallet(save, 10), 10);
    assertEqual(E.credit_coin_wallet(save, 50), 60);
    assertEqual(E.credit_coin_wallet(save, 0), 60, 'non-positive ignored');
    assertEqual(E.credit_coin_wallet(save, -5), 60);
    const save2 = {};
    assertEqual(E.credit_coin_wallet(save2, 25), 25, 'missing wallet starts at 0');
    // a run's coin events (walked-on + aimant) all land in the wallet
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, coins: { '1,0': 1, '2,0': 3 } });
    const run = E.new_run(map);
    E.launch_run(run);
    let gain = 0;
    for (let i = 0; i < 2; i++) {
        for (const ev of E.step_run(run)) {
            if (ev.coin) { gain += E.COIN_VALUES[ev.coin]; }
            if (ev.aimant_coins) { for (const c of ev.aimant_coins) { gain += c.value; } }
        }
    }
    assertEqual(gain, 10 + 50);
    E.credit_coin_wallet(save, gain);
    assertEqual(save.coin_wallet, 60 + 60);
});

test('stars_for: the 30% time star uses the sablier-extended total (A19)', () => {
    const mk = () => hand_map(3, 2, (x, y) => {
        if (x === 0 && y === 0) { return E.CELL_START; }
        if (x === 2 && y === 0) { return E.CELL_CARROT; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, time: 60, coins: { '0,1': 1 } }); // coin off-path: not all coins
    const run = E.new_run(mk(), { sablier: 4 });
    assertEqual(run.time_total, 120, '4 sabliers = +60 s on a 60 s level');
    assertEqual(E.new_run(mk(), { sablier: 1 }).time_total, 75, '1 sablier = +15 s');
    E.launch_run(run);
    E.step_run(run); E.step_run(run); // (1,0) then (2,0) = last carrot
    assertEqual(run.state, 'won');
    run.time_left = 30; // 25% of 120 — no time star (50% of 60 would have been one)
    assertEqual(E.stars_for(run.map, run), 1, 'no time star at 25% of the extended total');
    run.time_left = 40; // 33% of 120
    assertEqual(E.stars_for(run.map, run), 2, 'time star at >=30% of the extended total');
    const run2 = E.new_run(mk()); // no sablier
    E.launch_run(run2);
    E.step_run(run2); E.step_run(run2);
    assertEqual(run2.state, 'won');
    run2.time_left = 20; // 33% of 60
    assertEqual(E.stars_for(run2.map, run2), 2, 'without sablier the threshold is 30% of map.time');
    run2.time_left = 17; // 28% of 60
    assertEqual(E.stars_for(run2.map, run2), 1);
});
