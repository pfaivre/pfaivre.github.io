// Unit tests for the Rummikub engine, run with Node's built-in test runner:
//   node --test rummikub/
// The engine file is headless-safe (its UI code only runs when `document`
// exists) and exports its internals via module.exports when loaded in Node.

const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('./rummikub.js');

// Tile factory: colors are indices into R.COLORS (0=noir, 1=rouge, ...)
const T = (id, color, number) => ({ id, color, number });
const J = (id) => ({ id, color: 'joker', number: 0 });

// Resets the engine state to a deterministic scenario.
function setup({ rack = [], table = [], pool = [], initial_done = true } = {}) {
    R.new_game(); // make sure `state` exists
    const s = R.getState();
    s.rack = rack;
    s.table = table;
    s.pool = pool;
    s.initial_done = initial_done;
    s.over = false;
    s.won = false;
    s.history = [];
    s.turn_start = R.snapshot();
    return s;
}

/* ---------- tile pool ---------- */

test('build_pool: 106 tiles, two of each color/number plus two jokers', () => {
    const pool = R.build_pool();
    assert.equal(pool.length, 106);
    assert.equal(pool.filter(t => t.color === 'joker').length, 2);
    const counts = {};
    pool.forEach(t => {
        if (t.color === 'joker') return;
        const key = t.color + ':' + t.number;
        counts[key] = (counts[key] || 0) + 1;
    });
    for (let c = 0; c < 4; c++) {
        for (let n = 1; n <= 13; n++) {
            assert.equal(counts[c + ':' + n], 2, 'two copies of ' + c + ':' + n);
        }
    }
});

test('new_game: 14-tile rack, 92-tile pool, empty table', () => {
    R.new_game();
    const s = R.getState();
    assert.equal(s.rack.length, R.RACK_SIZE);
    assert.equal(s.pool.length, 106 - R.RACK_SIZE);
    assert.equal(s.table.length, 0);
    assert.equal(s.over, false);
    assert.equal(s.initial_done, false);
});

/* ---------- meld validation ---------- */

test('is_valid_run: consecutive same-color tiles', () => {
    assert.equal(R.is_valid_run([T('a', 1, 5), T('b', 1, 6), T('c', 1, 7)]), true);
    assert.equal(R.is_valid_run([T('a', 1, 5), T('b', 2, 6), T('c', 1, 7)]), false); // mixed colors
    assert.equal(R.is_valid_run([T('a', 1, 5), T('b', 1, 5), T('c', 1, 7)]), false); // duplicate
    assert.equal(R.is_valid_run([T('a', 1, 5), T('b', 1, 7), T('c', 1, 8)]), false); // gap
    assert.equal(R.is_valid_meld([T('a', 1, 5), T('b', 1, 6)]), false); // too short for a meld
});

test('is_valid_run: joker fills gaps or extends ends, within 1..13', () => {
    assert.equal(R.is_valid_run([T('a', 1, 5), J('j'), T('c', 1, 7)]), true); // joker as 6
    assert.equal(R.is_valid_run([T('a', 1, 12), T('b', 1, 13), J('j')]), true); // joker as 11 or 14->11
    assert.equal(R.is_valid_run([T('a', 1, 1), T('b', 1, 2), J('j')]), true); // joker as 3
    assert.equal(R.is_valid_run([T('a', 1, 1), J('j'), T('c', 1, 13)]), false); // span too large
    assert.equal(R.is_valid_run([J('j1'), J('j2'), J('j3')]), false); // only jokers
});

test('is_valid_set: same number, distinct colors, 3-4 tiles', () => {
    assert.equal(R.is_valid_set([T('a', 0, 7), T('b', 1, 7), T('c', 2, 7)]), true);
    assert.equal(R.is_valid_set([T('a', 0, 7), T('b', 1, 7), T('c', 2, 7), T('d', 3, 7)]), true);
    assert.equal(R.is_valid_set([T('a', 0, 7), T('b', 0, 7), T('c', 2, 7)]), false); // duplicate color
    assert.equal(R.is_valid_set([T('a', 0, 7), T('b', 1, 8), T('c', 2, 7)]), false); // mixed numbers
    assert.equal(R.is_valid_set([T('a', 0, 7), J('j'), T('c', 2, 7)]), true); // joker fills color
    assert.equal(R.is_valid_set([T('a', 0, 7), T('b', 1, 7)]), false); // too short
});

test('is_valid_meld requires at least MIN_MELD tiles', () => {
    assert.equal(R.is_valid_meld([T('a', 0, 7), T('b', 1, 7)]), false);
    assert.equal(R.is_valid_meld([T('a', 0, 7), T('b', 1, 7), T('c', 2, 7)]), true);
});

test('normalize_meld sorts runs, including out-of-order placement', () => {
    const meld = [T('a', 1, 7), T('b', 1, 5), T('c', 1, 6)];
    R.normalize_meld(meld);
    assert.deepEqual(meld.map(t => t.number), [5, 6, 7]);
});

test('validate_table flags invalid melds', () => {
    const ok = R.validate_table([[T('a', 0, 7), T('b', 1, 7), T('c', 2, 7)]]);
    assert.equal(ok.ok, true);
    const bad = R.validate_table([[T('a', 0, 7), T('b', 1, 8), T('c', 2, 9)]]);
    assert.equal(bad.ok, false);
});

/* ---------- turns ---------- */

test('validate_turn: first meld must be worth at least 30 points', () => {
    setup({ rack: [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5), T('d', 0, 9)], table: [], initial_done: false });
    R.create_meld([T('a', 0, 5), T('b', 1, 5), T('c', 2, 5)]); // 15 pts
    let res = R.validate_turn();
    assert.equal(res.ok, false);
    assert.match(res.reason, /30/);

    setup({ rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12), T('d', 0, 9)], table: [], initial_done: false });
    R.create_meld([T('a', 0, 12), T('b', 1, 12), T('c', 2, 12)]); // 36 pts
    res = R.validate_turn();
    assert.equal(res.ok, true);
    assert.equal(R.getState().initial_done, true);
});

test('validate_turn: a joker counts as 30 points in the first meld', () => {
    setup({ rack: [T('a', 0, 1), T('b', 1, 1), J('j')], table: [], initial_done: false });
    R.create_meld([T('a', 0, 1), T('b', 1, 1), J('j')]); // 1+1+30 = 32 pts
    assert.equal(R.validate_turn().ok, true);
});

test('validate_turn rejects an invalid table even after the first meld', () => {
    setup({ rack: [T('a', 0, 4)], table: [[T('x', 0, 5), T('y', 0, 7), T('z', 0, 8)]], initial_done: true });
    const res = R.validate_turn();
    assert.equal(res.ok, false);
});

test('validate_turn records history and a win when the rack is emptied', () => {
    setup({ rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12)], table: [], initial_done: false });
    R.create_meld([T('a', 0, 12), T('b', 1, 12), T('c', 2, 12)]);
    const res = R.validate_turn();
    assert.equal(res.ok, true);
    assert.equal(res.won, true);
    assert.equal(R.getState().over, true);
    const last = R.getState().history[R.getState().history.length - 1];
    assert.equal(last.type, 'play');
    assert.equal(last.points, 36);
});

test('draw_tile adds a tile, ends the turn and reverts pending changes', () => {
    setup({ rack: [T('a', 0, 5), T('b', 1, 7), T('c', 2, 9)], pool: [T('p', 3, 11)], initial_done: true });
    R.create_meld([R.getState().rack[0]]); // pending (unvalidated) meld
    assert.equal(R.has_pending_changes(), true);
    R.draw_tile();
    const after = R.getState();
    assert.equal(after.table.length, 0, 'pending meld reverted');
    assert.equal(after.rack.length, 4, 'rack restored to 3, then drawn tile added');
    assert.equal(after.history[after.history.length - 1].type, 'draw');
    assert.equal(R.has_pending_changes(), false);
});

test('draw_tile on an empty pool ends the game', () => {
    setup({ rack: [T('a', 0, 5)], pool: [], initial_done: true });
    R.draw_tile();
    assert.equal(R.getState().over, true);
    assert.equal(R.getState().won, false);
});

test('undo_turn restores rack and table; has_pending_changes tracks moves', () => {
    setup({ rack: [T('a', 0, 5), T('b', 1, 7)], table: [], initial_done: true });
    assert.equal(R.has_pending_changes(), false);
    R.create_meld([R.getState().rack[0]]);
    assert.equal(R.has_pending_changes(), true);
    R.undo_turn();
    assert.equal(R.has_pending_changes(), false);
    assert.equal(R.getState().table.length, 0);
    assert.equal(R.getState().rack.length, 2);
});

/* ---------- hint ---------- */

test('find_hint: extends a table run with a rack tile', () => {
    setup({ rack: [T('a', 0, 4), T('b', 1, 7)], table: [[T('x', 0, 5), T('y', 0, 6), T('z', 0, 7)]] });
    const h = R.find_hint();
    assert.equal(h.kind, 'extend');
    assert.equal(h.tiles[0].id, 'a');
});

test('find_hint: new meld from the rack, respecting the 30-point first turn', () => {
    setup({ rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12), T('d', 0, 3)], initial_done: false });
    let h = R.find_hint();
    assert.equal(h.kind, 'new');
    assert.equal(h.tiles.length, 3);

    setup({ rack: [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5), T('d', 0, 9)], initial_done: false });
    assert.equal(R.find_hint(), null, '15 points is not enough for the first meld');
});

test('find_hint: reorganization — 13 taken from a set of four 13s', () => {
    setup({
        rack: [T('r11', 1, 11), T('r12', 1, 12)],
        table: [[T('a', 0, 13), T('b', 1, 13), T('c', 2, 13), T('d', 3, 13)]]
    });
    const h = R.find_hint();
    assert.equal(h.kind, 'reorg');
    assert.deepEqual(h.tiles.map(t => t.id).sort(), ['r11', 'r12']);
});

test('find_hint: reorganization — 2 and joker taken from a run to form a set', () => {
    setup({
        rack: [T('r2', 1, 2)],
        table: [[T('o2', 3, 2), J('jk'), T('o4', 3, 4), T('o5', 3, 5), T('o6', 3, 6)]]
    });
    const h = R.find_hint();
    assert.equal(h.kind, 'reorg');
    assert.equal(h.tiles[0].id, 'r2');
});

test('find_hint: reorganization across two melds (6 blue with full set + run)', () => {
    setup({
        rack: [T('rack6b', 0, 6)],
        table: [
            [T('s1', 0, 6), T('s2', 3, 6), T('s3', 1, 6), J('sj')],
            [T('r6', 3, 6), T('r7', 3, 7), T('r8', 3, 8), T('r9', 3, 9)]
        ]
    });
    const h = R.find_hint();
    assert.equal(h.kind, 'reorg');
    assert.equal(h.tiles.length, 1);
    assert.equal(h.tiles[0].id, 'rack6b');
});

test('find_hint: null when nothing is playable', () => {
    setup({ rack: [T('a', 0, 5), T('b', 1, 7)], table: [[T('x', 0, 10), T('y', 1, 10), T('z', 2, 10)]] });
    assert.equal(R.find_hint(), null);
});

test('find_hint: extends a set with the fourth color', () => {
    setup({
        rack: [T('a', 3, 8)],
        table: [[T('x', 0, 8), T('y', 1, 8), T('z', 2, 8)]]
    });
    const h = R.find_hint();
    assert.equal(h.kind, 'extend');
    assert.equal(h.tiles[0].id, 'a');
});

test('find_hint: a joker from the rack extends a meld', () => {
    setup({
        rack: [J('j'), T('a', 0, 1)],
        table: [[T('x', 0, 5), T('y', 0, 6), T('z', 0, 7)]]
    });
    const h = R.find_hint();
    assert.equal(h.kind, 'extend');
    assert.equal(h.tiles[0].id, 'j');
});

test('find_hint: a new run from the rack', () => {
    setup({ rack: [T('a', 2, 3), T('b', 2, 4), T('c', 2, 5), T('d', 0, 1)], table: [] });
    const h = R.find_hint();
    assert.equal(h.kind, 'new');
    assert.deepEqual(h.tiles.map(t => t.id).sort(), ['a', 'b', 'c']);
});

test('find_hint: first turn finds a size-4 meld when size-3 is below 30 points', () => {
    // four 9s: any 3 of them = 27 < 30, the four together = 36 >= 30
    setup({ rack: [T('a', 0, 9), T('b', 1, 9), T('c', 2, 9), T('d', 3, 9)], table: [], initial_done: false });
    const h = R.find_hint();
    assert.equal(h.kind, 'new');
    assert.equal(h.tiles.length, 4);
    assert.ok(h.points >= R.INITIAL_MIN_POINTS);
});

test('find_hint: no table extension or reorg before the initial meld', () => {
    setup({
        rack: [T('a', 0, 4)], // could extend the run below, but first meld must come from the rack
        table: [[T('x', 0, 5), T('y', 0, 6), T('z', 0, 7)]],
        initial_done: false
    });
    assert.equal(R.find_hint(), null);
});

test('find_hint: null when the game is over', () => {
    const s = setup({ rack: [T('a', 0, 4)], table: [[T('x', 0, 5), T('y', 0, 6), T('z', 0, 7)]] });
    s.over = true;
    assert.equal(R.find_hint(), null);
});

/* ---------- can_validate_now (hint advice with pending changes) ---------- */

test('can_validate_now: pending valid placement is validatable, not a draw', () => {
    const s = setup({ rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12), T('d', 0, 3)], table: [], initial_done: false });
    R.create_meld([T('a', 0, 12), T('b', 1, 12), T('c', 2, 12)]); // pending 36-pt meld
    assert.equal(R.has_pending_changes(), true);
    assert.equal(R.can_validate_now().ok, true, 'pending valid pose should be validatable');
    // and the state is not mutated by the check
    assert.equal(s.initial_done, false);
    assert.equal(R.has_pending_changes(), true);
});

test('can_validate_now: pending invalid or under-30 placement is not validatable', () => {
    setup({ rack: [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5), T('d', 0, 9)], table: [], initial_done: false });
    R.create_meld([T('a', 0, 5), T('b', 1, 5), T('c', 2, 5)]); // 15 pts < 30
    assert.equal(R.can_validate_now().ok, false);

    setup({ rack: [T('a', 0, 4), T('b', 1, 7)], table: [[T('x', 0, 10), T('y', 1, 10), T('z', 2, 10)]], initial_done: true });
    R.create_meld([T('a', 0, 4)]); // single tile: invalid meld
    assert.equal(R.can_validate_now().ok, false);
});

test('can_validate_now: no pending changes means nothing to validate', () => {
    setup({ rack: [T('a', 0, 4)], table: [[T('x', 0, 5), T('y', 0, 6), T('z', 0, 7)]], initial_done: true });
    assert.equal(R.has_pending_changes(), false);
    // table is valid and initial done -> ok even with no pending changes
    assert.equal(R.can_validate_now().ok, true);
    // but before the initial meld, an untouched table is not validatable
    setup({ rack: [T('a', 0, 4)], table: [], initial_done: false });
    assert.equal(R.can_validate_now().ok, false);
});
