// Unit tests for the Rummikub engine, run with Node's built-in test runner:
//   node --test rummikub/rummikub.test.js
// The runtime files are headless-safe ES modules (their UI code only runs
// when `document` exists). The browser loads them as separate modules; under
// Node there is no shared scope across files, so this file reads the module
// list from index.html — the single source of truth for which files load,
// and in which order — strips the ES module syntax with mjsToClassic,
// evaluates them in one shared function scope, and exports every top-level
// declaration, so a new function is testable without touching any list.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Stub globalThis.localStorage before loading modules: Node 26 has an
// experimental localStorage global whose getter emits a warning when accessed
// without --localstorage-file. Setting a plain object here replaces the getter.
// Persistence tests override this with their own stub.
globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
};

// Strip ES module syntax to make a source loadable via new Function().
function mjsToClassic(src) {
    src = src.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^import\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
    src = src.replace(/^export\s+default\s+.*?;?\s*$/gm, '');
    src = src.replace(/^export\s+(const|let|var|function|class)\s/gm, '$1 ');
    return src;
}

const R = (function() {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const files = [];
    const script_re = /<script\s+type="module"\s+src="([^"]+)"/g;
    let m;
    while ((m = script_re.exec(html))) {
        if (!/^(https?:)?\/\//.test(m[1])) {
            files.push(m[1]);
        }
    }

    const src = files.map(function(f) {
        return mjsToClassic(fs.readFileSync(path.join(__dirname, f), 'utf8'));
    }).join('\n');

    // every top-level var/let/const/function becomes part of the export;
    // the typeof guard keeps names that only appear in comments harmless
    const names = [];
    const decl_re = /^(?:var|let|const|(?:async\s+)?function)\s+([A-Za-z_$][\w$]*)/gm;
    while ((m = decl_re.exec(src))) {
        if (names.indexOf(m[1]) === -1) {
            names.push(m[1]);
        }
    }
    const export_stmt = 'return {' + names.map(function(n) {
        return JSON.stringify(n) + ': (typeof ' + n + ' !== "undefined" ? ' + n + ' : undefined)';
    }).join(',') + '};';

    const factory = new Function('module', 'exports', 'require', src + '\n' + export_stmt);
    return factory(module, module.exports, require);
})();

// Tile factory: colors are indices into R.COLORS (0=noir, 1=rouge, ...)
const T = (id, color, number) => ({ id, color, number });
const J = (id) => ({ id, color: 'joker', number: 0 });

// Shared fixtures (fresh tile objects per call, so tests never share state)
const blueRun567 = () => [T('x', 0, 5), T('y', 0, 6), T('z', 0, 7)];
const setOf7 = () => [T('x', 0, 7), T('y', 1, 7), T('z', 2, 7)];
// the six melds at the top of the "third screenshot" position, shared by
// the two reorg tests below
const screenshotTop = () => [
    [T('a1r', 1, 1), T('a1b', 2, 1), T('a1k', 0, 1), T('a1o', 3, 1)],
    [T('b1r', 1, 1), J('j1'), T('b1o', 3, 1)],
    [T('c2r', 1, 2), T('c2o', 3, 2), T('c2b', 2, 2)],
    [T('d3o', 3, 3), J('j3'), T('d3r', 1, 3)],
    [T('e4k', 0, 4), T('e4o', 3, 4), T('e4b', 2, 4), T('e4r', 1, 4)],
    [T('f5o', 3, 5), T('f5b', 2, 5), T('f5r', 1, 5)]
];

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

test('settings: build_pool omits the jokers when include_jokers is off', () => {
    R.settings.include_jokers = false;
    const pool = R.build_pool();
    assert.equal(pool.length, 104);
    assert.equal(pool.filter(t => t.color === 'joker').length, 0);
    R.new_game();
    const s = R.getState();
    assert.equal(s.pool.length + s.rack.length, 104, 'a no-joker game deals from 104 tiles');
    assert.equal(s.rack.filter(t => t.color === 'joker').length, 0);
    R.settings.include_jokers = true;
    assert.equal(R.build_pool().length, 106, 'jokers are back by default');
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

test('regression: normalize_meld keeps every joker when the run is blocked at 13', () => {
    // [13 red, J, J] is a valid meld, but as a run it can only extend below:
    // the old code placed one joker at the start and broke out of the loop,
    // silently dropping the other joker and leaving a 2-tile invalid group
    const meld = [T('a', 1, 13), J('j1'), J('j2')];
    R.normalize_meld(meld);
    assert.equal(meld.length, 3, 'no tile may be dropped');
    assert.equal(R.is_valid_meld(meld), true);
    assert.deepEqual(meld.map(t => (t.color === 'joker' ? 'J' : t.number)), ['J', 'J', 13]);

    const meld2 = [T('b', 1, 12), T('c', 1, 13), J('j3'), J('j4')];
    R.normalize_meld(meld2);
    assert.equal(meld2.length, 4, 'no tile may be dropped');
    assert.equal(R.is_valid_meld(meld2), true);
});

test('regression: normalize_meld never drops tiles from an over-long run', () => {
    // a full 1..13 run plus a joker exceeds the 13-tile run limit, so the
    // meld is invalid — but normalizing it must not make tiles vanish
    const meld = [];
    for (let n = 1; n <= 13; n++) meld.push(T('t' + n, 1, n));
    meld.push(J('j1'));
    R.normalize_meld(meld);
    assert.equal(meld.length, 14, 'no tile may be dropped');
    assert.deepEqual(meld.map(t => (t.color === 'joker' ? 'J' : t.number)),
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 'J']);
    assert.equal(R.is_valid_meld(meld), false, 'over-long meld stays invalid, but intact');

    // same when both ends are blocked before all jokers are placed
    const meld2 = [];
    for (let n = 1; n <= 12; n++) meld2.push(T('u' + n, 1, n));
    meld2.push(J('j2'), J('j3'));
    R.normalize_meld(meld2);
    assert.equal(meld2.length, 14, 'no tile may be dropped');
    assert.deepEqual(meld2.map(t => (t.color === 'joker' ? 'J' : t.number)),
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 'J', 'J']);
});

test('normalize_meld is idempotent and keeps joker order (pending detection compares ids)', () => {
    // regression: jokers.pop() reversed same-token tiles on every normalize,
    // so re-sorting a meld faked pending changes (has_pending_changes
    // compares tile ids in order) — e.g. on_auto re-sorted every meld even
    // when no move was played
    const gap = [T('a', 2, 8), J('j1'), J('j2'), T('b', 2, 11)];
    R.normalize_meld(gap);
    assert.deepEqual(gap.map(t => t.id), ['a', 'j1', 'j2', 'b'], 'gap fill keeps joker order');
    R.normalize_meld(gap);
    assert.deepEqual(gap.map(t => t.id), ['a', 'j1', 'j2', 'b'], 'idempotent');

    const endAppend = [J('j3'), J('j4'), T('c', 2, 5), T('d', 2, 6), T('e', 2, 7)];
    R.normalize_meld(endAppend);
    assert.deepEqual(endAppend.map(t => t.id), ['c', 'd', 'e', 'j3', 'j4'], 'end append keeps order');
    R.normalize_meld(endAppend);
    assert.deepEqual(endAppend.map(t => t.id), ['c', 'd', 'e', 'j3', 'j4'], 'idempotent');

    const startAppend = [J('j5'), J('j6'), T('f', 2, 12), T('g', 2, 13)];
    R.normalize_meld(startAppend);
    assert.deepEqual(startAppend.map(t => t.id), ['j5', 'j6', 'f', 'g'], 'start append keeps order');
    R.normalize_meld(startAppend);
    assert.deepEqual(startAppend.map(t => t.id), ['j5', 'j6', 'f', 'g'], 'idempotent');
});

test('re-sorting an untouched table creates no pending changes', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('r1', 1, 5)],
        table: [[T('a', 2, 8), J('j1'), J('j2'), T('b', 2, 11)]],
        initial_done: true
    });
    assert.ok(!R.has_pending_changes());
    s.table.forEach(R.normalize_meld); // what on_auto did unconditionally
    assert.ok(!R.has_pending_changes(), 'normalize-all on an untouched table is a no-op');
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
    setup({ rack: [T('a', 0, 4), T('b', 1, 7)], table: [blueRun567()] });
    const h = R.find_hint();
    assert.equal(h.kind, 'extend');
    assert.equal(h.tiles[0].id, 'a');
});

test('find_hint: new meld from the rack, respecting the 30-point first turn', () => {
    setup({ rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12), T('d', 0, 3)], initial_done: false });
    let h = R.find_hint();
    assert.equal(h.kind, 'new');
    assert.equal(h.tiles.length, 3);

    // no hint when the 30-point threshold is unreachable: three 5s (15 pts)
    // plus an isolated 9 cannot cumulatively reach 30, so suggesting the
    // set would lead to a dead end (the turn could never be validated)
    setup({ rack: [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5), T('d', 0, 9)], initial_done: false });
    h = R.find_hint();
    assert.equal(h, null, 'no hint when the first-meld threshold is unreachable');
});

test('regression: find_hint returns null on the first turn when only a sub-30 meld exists', () => {
    // Position from a reported bug (screenshot): the rack holds four 2s
    // (a set worth 8 points) and otherwise only isolated tiles that form no
    // further meld. The old code suggested the set of 2s even though the
    // remaining tiles can never reach 30 points, leaving the player stuck
    // with an unvalidatable turn. Rack: 2N 11N 12N 2R 7R 7R 9R 12R 2B 8B
    // 11B 2O 4O 10O — the only valid meld is the set of four 2s (8 pts).
    setup({
        rack: [
            T('n2', 0, 2), T('n11', 0, 11), T('n12', 0, 12),
            T('r2', 1, 2), T('r7a', 1, 7), T('r7b', 1, 7), T('r9', 1, 9), T('r12', 1, 12),
            T('b2', 2, 2), T('b8', 2, 8), T('b11', 2, 11),
            T('o2', 3, 2), T('o4', 3, 4), T('o10', 3, 10)
        ],
        table: [],
        initial_done: false
    });
    assert.equal(R.find_hint('best'), null, 'no hint when the only meld is a sub-30 set of 2s');
    assert.equal(R.find_hint('any'), null, 'any mode agrees: nothing playable');
});

test('regression: find_hint works on racks larger than RACK_SIZE (draws before first meld)', () => {
    // The rack grows by one tile per draw before the initial meld. The
    // reachability check must stay correct and fast well beyond RACK_SIZE:
    // a 34-tile rack holding three 13s (39 pts) must still produce a hint.
    const rack = [T('a', 0, 13), T('b', 1, 13), T('c', 2, 13)];
    for (let i = 0; i < 31; i++) {
        rack.push(T('f' + i, i % 4, (i % 12) + 1));
    }
    setup({ rack: rack, table: [], initial_done: false });
    const h = R.find_hint('best');
    assert.ok(h && h.plan, 'a 39-point meld must be found in a 34-tile rack');
    assert.ok(h.points >= R.INITIAL_MIN_POINTS);

    // A large rack whose top tiles cannot reach 30 must still return null.
    const lowRack = [T('a', 0, 2), T('b', 1, 2), T('c', 2, 2)];
    for (let i = 0; i < 31; i++) {
        lowRack.push(T('g' + i, i % 4, (i % 2) + 1)); // only 1s and 2s
    }
    setup({ rack: lowRack, table: [], initial_done: false });
    assert.equal(R.find_hint('best'), null, 'no hint when even a large rack cannot reach 30');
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
        table: [blueRun567()]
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

test('regression: find_hint finds a 5+ tile first meld when 3-4 tile subsets are below 30 points', () => {
    // rack holds a one-color run 1..8 (36 pts): every 3- or 4-tile subset is
    // under 30 points, so the old 3-4 tile cap missed the legal meld entirely
    const rack = [];
    for (let n = 1; n <= 8; n++) rack.push(T('t' + n, 1, n));
    const s = setup({ rack: rack, table: [], initial_done: false });

    const any = R.find_hint('any');
    assert.ok(any && any.plan, 'any mode should find a legal rack meld');
    assert.equal(any.kind, 'new');

    const best = R.find_hint('best');
    assert.ok(best && best.plan, 'best mode should find the whole run');
    assert.equal(best.tiles.length, 8);
    assert.equal(best.points, 36);

    // the plan must apply cleanly and leave a valid table
    best.plan.forEach(step => R.apply_plan_step(step));
    assert.equal(R.validate_table(s.table).ok, true);
    assert.equal(s.rack.length, 0, 'the whole run left the rack');
});

test('find_hint: no table extension or reorg before the initial meld', () => {
    setup({
        rack: [T('a', 0, 4)], // could extend the run below, but first meld must come from the rack
        table: [blueRun567()],
        initial_done: false
    });
    assert.equal(R.find_hint(), null);
});

test('find_hint: null when the game is over', () => {
    const s = setup({ rack: [T('a', 0, 4)], table: [blueRun567()] });
    s.over = true;
    assert.equal(R.find_hint(), null);
});

test('find_hint: pending first meld counts toward the 30 points, more moves suggested same turn', () => {
    // rack: three 13s (39 pts) + blue run 6-7-8 (21 pts); place the 13s as a
    // pending first meld, then the blue run must still be suggested
    setup({ rack: [T('n13', 0, 13), T('o13', 3, 13), T('r13', 1, 13), T('b6', 2, 6), T('b7', 2, 7), T('b8', 2, 8), T('f', 0, 1)], table: [], initial_done: false });
    const h1 = R.find_hint();
    assert.deepEqual(h1.tiles.map(t => t.id).sort(), ['n13', 'o13', 'r13']);
    R.create_meld(h1.tiles.slice()); // pending, not yet validated
    assert.equal(R.can_validate_now().ok, true);
    const h2 = R.find_hint();
    assert.ok(h2, 'a second move should be suggested in the same turn');
    assert.deepEqual(h2.tiles.map(t => t.id).sort(), ['b6', 'b7', 'b8']);
});

test('regression: find_hint suggests sub-30 melds that cumulatively reach 30 on the first turn', () => {
    // Position from a reported bug: no single rack meld reaches 30 points,
    // but three of them together total 60. The old code filtered out every
    // sub-30 meld and reported "no playable tile".
    // Rack: black 4-5-6-7 (22) + red 5-6-7-8 (26) + orange 3-4-5 (12) = 60.
    setup({
        rack: [
            T('n4', 0, 4), T('n5', 0, 5), T('n6', 0, 6), T('n7', 0, 7),
            T('r5', 1, 5), T('r6', 1, 6), T('r7', 1, 7), T('r8', 1, 8),
            T('o3', 3, 3), T('o4', 3, 4), T('o5', 3, 5),
            T('x', 2, 1)
        ],
        table: [],
        initial_done: false
    });

    // 'best' mode must find a first meld (none of them alone reaches 30)
    const h1 = R.find_hint('best');
    assert.ok(h1 && h1.plan, 'a first sub-30 meld must be suggested');
    assert.equal(h1.kind, 'new');
    h1.plan.forEach(step => R.apply_plan_step(step));
    assert.equal(R.can_validate_now().ok, false, 'one sub-30 meld cannot be validated alone');

    // a second meld must still be suggested in the same turn
    const h2 = R.find_hint('best');
    assert.ok(h2 && h2.plan, 'a second sub-30 meld must be suggested');
    h2.plan.forEach(step => R.apply_plan_step(step));

    // a third meld must still be suggested
    const h3 = R.find_hint('best');
    assert.ok(h3 && h3.plan, 'a third sub-30 meld must be suggested');
    h3.plan.forEach(step => R.apply_plan_step(step));

    // now the cumulative total reaches >= 30 and the turn can be validated
    const check = R.can_validate_now();
    assert.equal(check.ok, true, 'cumulative points across melds reach 30: ' + check.reason);
    const v = R.validate_turn();
    assert.equal(v.ok, true);
    assert.equal(R.getState().initial_done, true);
});

test('find_hint: reorg with repair — extract 5 black from a run, move the 4 into a set of 4s', () => {
    // Table from the reported position (sets of 1,2,3,4,6,9,12,12,13 + black
    // runs 4-8 / 8-10 + red run 7-11); rack: 2R 5R 7R 5O 7O 8O 8O.
    // Play: new set {5 black, 5 red, 5 orange}; the black run 4-5-6-7-8 loses
    // the 5, and its 4 moves into the set of 4s, leaving the run 6-7-8.
    setup({
        rack: [T('r2', 1, 2), T('r5', 1, 5), T('r7', 1, 7), T('o5', 3, 5), T('o7', 3, 7), T('o8a', 3, 8), T('o8b', 3, 8)],
        table: [
            [T('a1', 1, 1), T('a2', 0, 1), T('a3', 3, 1)],
            [T('b1', 1, 2), T('b2', 3, 2), T('b3', 0, 2), T('b4', 2, 2)],
            [T('c1', 0, 3), T('c2', 1, 3), T('c3', 3, 3)],
            [T('d1', 1, 4), T('d2', 2, 4), T('d3', 3, 4)],
            [T('e1', 1, 6), T('e2', 3, 6), T('e3', 2, 6)],
            [T('f1', 2, 9), T('f2', 1, 9), T('f3', 3, 9)],
            [T('g1', 1, 12), T('g2', 0, 12), T('g3', 2, 12)],
            [T('h1', 0, 12), T('h2', 1, 12), T('h3', 2, 12)],
            [T('i1', 1, 13), T('i2', 3, 13), T('i3', 2, 13)],
            [T('j4', 0, 4), T('j5', 0, 5), T('j6', 0, 6), T('j7', 0, 7), T('j8', 0, 8)],
            [T('k8', 0, 8), T('k9', 0, 9), T('k10', 0, 10)],
            [T('l7', 1, 7), T('l8', 1, 8), T('l9', 1, 9), T('l10', 1, 10), T('l11', 1, 11)]
        ]
    });
    const h = R.find_hint();
    assert.ok(h, 'expected a hint');
    assert.equal(h.kind, 'reorg');
    assert.deepEqual(h.tiles.map(t => t.id).sort(), ['o5', 'r5'], 'should place the 5 red and 5 orange');
});

test('find_hint: severed run repaired by splitting, with a rack tile added', () => {
    // Blue run 4-5-J-7-8-9-10; taking the joker and the 1 red from the first
    // set plus a rack 2 red forms the new red run 1-2-J; the severed blue run
    // is repaired by adding the rack 3 blue and splitting into 3-4-5 / 7-8-9-10.
    setup({
        rack: [T('r2', 1, 2), T('b3', 2, 3), T('filler', 0, 9)],
        table: [
            [T('s1a', 2, 1), T('s1b', 0, 1), T('s1c', 3, 1), T('s1d', 1, 1)], // set of 1s
            [T('r6a', 2, 4), T('r6b', 2, 5), J('jBlue'), T('r6d', 2, 7), T('r6e', 2, 8), T('r6f', 2, 9), T('r6g', 2, 10)] // blue run
        ]
    });
    const h = R.find_hint(); // best mode
    assert.ok(h, 'expected a hint');
    assert.equal(h.kind, 'reorg');
    assert.deepEqual(h.tiles.map(t => t.id).sort(), ['b3', 'r2'], 'should play the 2 red and the 3 blue');
});

test('find_hint: joker freed by pulling a tile from another set into it', () => {
    // Third reported position (full table): with rack {7 blue, 2 orange,
    // 5 orange}, no move is found until a 1 of another color is pulled from
    // the full set of 1s into the set {1 red, J, 1 orange}, freeing the
    // joker. The hint must find the resulting reorg directly.
    setup({
        rack: [T('b7', 2, 7), T('o2', 3, 2), T('o5', 3, 5)],
        table: [
            ...screenshotTop(),
            [T('g6o', 3, 6), T('g6k', 0, 6), T('g6b', 2, 6)],
            [T('h6b', 2, 6), T('h6r', 1, 6), T('h6o', 3, 6)],
            [T('i7r', 1, 7), T('i7b', 2, 7), T('i7k', 0, 7), T('i7o', 3, 7)],
            [T('j8k', 0, 8), T('j8b', 2, 8), T('j8o', 3, 8)],
            [T('k9r', 1, 9), T('k9o', 3, 9), T('k9k', 0, 9)],
            [T('l11k', 0, 11), T('l11b', 2, 11), T('l11o', 3, 11)],
            [T('m12r', 1, 12), T('m12b', 2, 12), T('m12o', 3, 12)],
            [T('n12r', 1, 12), T('n12b', 2, 12), T('n12o', 3, 12)],
            [T('o13o', 3, 13), T('o13b', 2, 13), T('o13k', 0, 13)],
            [T('p13b', 2, 13), T('p13k', 0, 13), T('p13o', 3, 13), T('p13r', 1, 13)],
            [T('q3', 0, 3), T('q4', 0, 4), T('q5', 0, 5), T('q6', 0, 6), T('q7', 0, 7), T('q8', 0, 8)],
            [T('r10', 0, 10), T('r11', 0, 11), T('r12', 0, 12)],
            [T('s8r', 1, 8), T('s9r', 1, 9), T('s10r', 1, 10)],
            [T('t11r', 1, 11), T('t12r', 1, 12), T('t13r', 1, 13)],
            [T('u2b', 2, 2), T('u3b', 2, 3), T('u4b', 2, 4)],
            [T('v9b', 2, 9), T('v10b', 2, 10), T('v11b', 2, 11)],
            [T('w8o', 3, 8), T('w9o', 3, 9), T('w10o', 3, 10)]
        ]
    });
    const h = R.find_hint();
    assert.ok(h, 'expected a hint without any manual pre-move');
    assert.equal(h.kind, 'reorg');
    assert.deepEqual(h.tiles.map(t => t.id).sort(), ['o2', 'o5']);
});

// Applying a hint's plan must leave a valid table and remove exactly the
// hinted rack tiles from the rack (the move stays pending).
function assertPlanWorks() {
    const s = R.getState();
    const h = R.find_hint();
    assert.ok(h && h.plan, 'expected a hint with a plan');
    const rackBefore = s.rack.length;
    const hintedIds = h.tiles.map(t => t.id).sort().join(',');
    h.plan.forEach(step => R.apply_plan_step(step));
    const after = R.getState();
    assert.equal(R.validate_table(after.table).ok, true, 'table must be valid after applying the plan');
    assert.equal(after.rack.length, rackBefore - h.tiles.length, 'exactly the hinted tiles left the rack');
    assert.equal(after.rack.filter(t => h.tiles.indexOf(t) !== -1).length, 0);
    assert.equal(R.has_pending_changes(), true, 'move stays pending');
    return h;
}

test('hint plan applies cleanly: extend', () => {
    setup({ rack: [T('a', 0, 4), T('b', 1, 7)], table: [blueRun567()] });
    const h = assertPlanWorks();
    assert.equal(h.kind, 'extend');
});

test('hint plan applies cleanly: new meld', () => {
    setup({ rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12), T('d', 0, 3)], table: [], initial_done: false });
    const h = assertPlanWorks();
    assert.equal(h.kind, 'new');
});

test('hint plan applies cleanly: reorg (13 from a set of 13s)', () => {
    setup({ rack: [T('r11', 1, 11), T('r12', 1, 12)], table: [[T('a', 0, 13), T('b', 1, 13), T('c', 2, 13), T('d', 3, 13)]] });
    const h = assertPlanWorks();
    assert.equal(h.kind, 'reorg');
});

test('hint plan applies cleanly: reorg with split repair', () => {
    setup({
        rack: [T('r2', 1, 2), T('b3', 2, 3), T('f', 0, 9)],
        table: [
            [T('s1a', 2, 1), T('s1b', 0, 1), T('s1c', 3, 1), T('s1d', 1, 1)],
            [T('r6a', 2, 4), T('r6b', 2, 5), J('jBlue'), T('r6d', 2, 7), T('r6e', 2, 8), T('r6f', 2, 9), T('r6g', 2, 10)]
        ]
    });
    const h = assertPlanWorks();
    assert.equal(h.kind, 'reorg');
});

test('hint plan applies cleanly: reorg with pull-in repair', () => {
    // Full third-screenshot position (trimmed to the melds involved): the
    // joker is freed from {1r, J, 1o} by pulling a 1 from the full set of
    // 1s into it; the new meld uses the joker with the rack oranges.
    setup({
        rack: [T('b7', 2, 7), T('o2', 3, 2), T('o5', 3, 5)],
        table: [...screenshotTop(), [T('w8o', 3, 8), T('w9o', 3, 9), T('w10o', 3, 10)]]
    });
    assertPlanWorks();
});

test('regression: reorg repairs pulling twice from the same meld must not leave a 2-tile group', () => {
    // Late-game position (13 melds on the table) where the old engine
    // produced a reorg plan whose two repairs both pulled a tile out of the
    // full set of 8s, leaving [8 red, 8 blue] — an invalid 2-tile group:
    // new set {8 blue rack, 8 orange from the orange run, 8 black from
    // 6-J-8}, repairing the orange run with the 8 orange of the set and the
    // 6-J-8 with the 8 black of the set.
    setup({
        rack: [T('r3b', 2, 3), T('r3r', 1, 3), T('r1o', 3, 1), T('r4r', 1, 4), T('r8b', 2, 8)],
        table: [
            [T('a', 2, 10), T('b', 0, 10), T('c', 3, 10)],
            [T('d', 3, 1), T('e', 2, 1), T('f', 0, 1), T('g', 1, 1)],
            [T('h', 3, 11), T('i', 3, 12), T('j', 3, 13)],
            [T('k', 1, 10), T('l', 1, 11), T('m', 1, 12)],
            [T('n', 3, 2), T('o', 2, 2), T('p', 0, 2)],
            [T('q', 0, 7), T('r', 1, 7), T('s', 2, 7)],
            [T('t', 3, 6), T('u', 3, 7), T('v', 3, 8)],
            [T('w', 2, 9), T('x', 1, 9), T('y', 0, 9)],
            [T('z8n', 0, 8), T('z8r', 1, 8), T('z8o', 3, 8), T('z8b', 2, 8)],
            [T('aa', 0, 4), T('ab', 0, 5), T('ac', 0, 6)],
            [T('ad', 1, 2), T('ae', 1, 3), T('af', 1, 4)],
            [T('ag', 0, 10), T('ah', 0, 11), T('ai', 0, 12)],
            [T('aj', 0, 6), J('ajk'), T('al', 0, 8)]
        ]
    });
    const h = R.find_hint();
    if (h && h.plan) {
        h.plan.forEach(step => R.apply_plan_step(step));
        const s = R.getState();
        assert.equal(R.validate_table(s.table).ok, true,
            'hint plan must leave a valid table, got ' + JSON.stringify(s.table.map(m => m.map(t => t.id))));
        assert.equal(s.table.filter(m => m.length < 3).length, 0, 'no 2-tile group may remain');
    }
});

test('regression: autoplay-style meld creation with two jokers blocked at 13', () => {
    // Rack holds 13 red + both jokers: the best hint creates the meld
    // {13 red, J, J}. Applying it tile by tile like on_auto (create the first
    // tile, then move the rest in, normalizing each time) must keep the
    // table valid and lose no tile.
    setup({
        rack: [T('a', 1, 13), J('j1'), J('j2'), T('b', 0, 5)],
        table: [setOf7()]
    });
    const h = R.find_hint();
    assert.ok(h && h.plan, 'expected a hint');
    assert.equal(h.tiles.length, 3, 'best mode should play the whole 13-J-J meld');
    const s = R.getState();
    for (const step of h.plan) {
        if (step.op === 'create') {
            R.apply_plan_step({ op: 'create', tiles: [step.tiles[0]] });
            const meld = s.table[s.table.length - 1];
            for (let t = 1; t < step.tiles.length; t++) {
                R.apply_plan_step({ op: 'move', tiles: [step.tiles[t]], meld: meld });
            }
        } else {
            R.apply_plan_step(step);
        }
    }
    assert.equal(R.validate_table(s.table).ok, true,
        'table must stay valid, got ' + JSON.stringify(s.table.map(m => m.map(t => t.id))));
    const tilesInPlay = s.rack.length + s.table.reduce((n, m) => n + m.length, 0);
    assert.equal(tilesInPlay, 7, 'no tile may be lost');
});

test('find_hint mode toggle: best plays the most tiles, any the first found', () => {
    // rack 10-13 red, empty table: a 4-tile run exists
    setup({ rack: [T('t10', 1, 10), T('t11', 1, 11), T('t12', 1, 12), T('t13', 1, 13)], table: [] });
    const best = R.find_hint('best');
    assert.equal(best.tiles.length, 4, 'best mode should use the whole 10-13 run');
    assert.equal(best.points, 46);
    const any = R.find_hint('any');
    assert.equal(any.tiles.length, 3, 'any mode returns the first (smallest) meld');
    // default mode is the internal hint_mode toggle ('best')
    assert.equal(R.find_hint().tiles.length, 4);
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

test('can_validate_now: a turn with no rack tile played is not validatable', () => {
    setup({ rack: [T('a', 0, 4)], table: [blueRun567()], initial_done: true });
    assert.equal(R.has_pending_changes(), false);
    // table is valid and initial done, but no rack tile was played: the
    // turn may not be committed, otherwise the player could skip the
    // turn without drawing
    const res = R.can_validate_now();
    assert.equal(res.ok, false);
    assert.match(res.reason, /rack/);
    assert.equal(R.validate_turn().ok, false);
    // before the initial meld, an untouched table is not validatable either
    setup({ rack: [T('a', 0, 4)], table: [], initial_done: false });
    assert.equal(R.can_validate_now().ok, false);
});

test('cannot take validated table tiles back to the rack', () => {
    const s = setup({
        rack: [T('a', 0, 4)],
        table: [blueRun567()],
        initial_done: true
    });
    // move a table tile back to the rack: meld becomes invalid -> rejected anyway
    R.move_tiles_to_rack([s.table[0][2]]);
    assert.equal(R.can_validate_now().ok, false);

    // remove a whole meld: table stays valid, but tiles left the table
    setup({
        rack: [T('a', 0, 4)],
        table: [blueRun567(), [T('p', 1, 9), T('q', 2, 9), T('r', 3, 9)]],
        initial_done: true
    });
    const st = R.getState();
    R.move_tiles_to_rack(st.table[1].slice()); // whole second meld back to rack
    assert.equal(R.validate_table(st.table).ok, true, 'remaining table still valid');
    const res = R.can_validate_now();
    assert.equal(res.ok, false);
    assert.match(res.reason, /table/);
    // and validate_turn rejects it too
    assert.equal(R.validate_turn().ok, false);
});

test('rearranging table tiles between melds is allowed, but not alone', () => {
    // move the 8 noir from the end of a run into a set of 8s: both stay valid
    setup({
        rack: [T('a', 0, 4)],
        table: [blueRun567().concat([T('w', 0, 8)]), [T('p', 1, 8), T('q', 2, 8), T('r', 3, 8)]],
        initial_done: true
    });
    const st = R.getState();
    const eight = st.table[0].splice(3, 1)[0];
    st.table[1].push(eight);
    // the moved tile is still on the table, just in another meld — but no
    // rack tile was played, so the rearrangement alone cannot end the turn
    const res = R.can_validate_now();
    assert.equal(res.ok, false, 'a pure rearrangement must not validate');
    assert.match(res.reason, /rack/);
    assert.equal(R.validate_turn().ok, false);
    assert.equal(st.history.length, 0, 'no history entry for a rejected turn');
    // combined with a rack tile played onto the run, the turn validates
    R.move_tiles_to_meld([st.rack[0]], st.table[0], null); // 4 noir extends 5-6-7
    assert.equal(R.can_validate_now().ok, true, 'rearrangement + rack tile is valid');
    const v = R.validate_turn();
    assert.equal(v.ok, true);
    assert.equal(st.history.length, 1);
    assert.deepEqual(st.history[0].tiles.map(t => t.id), ['a'], 'the played rack tile is recorded');
    assert.ok(R.is_valid_run(st.table[0]) && st.table[0].length === 4, 'the run kept its new tile');
    assert.ok(R.is_valid_set(st.table[1]) && st.table[1].length === 4, 'the 8-set kept the moved tile');
});

/* ---------- AI mode (vs IA) ---------- */

// Enables AI mode with n opponents, runs fn, and always restores the
// training settings afterwards so later tests are unaffected.
function with_ai(n, fn) {
    R.settings.mode = 'ai';
    R.settings.ai_opponents = n;
    try {
        fn();
    } finally {
        R.settings.mode = 'training';
        R.settings.ai_opponents = 1;
    }
}

test('ai mode: new_game deals 14 tiles to the human and each opponent', () => {
    with_ai(3, () => {
        R.new_game();
        const s = R.getState();
        assert.equal(s.opponents.length, 3);
        assert.equal(s.rack.length, R.RACK_SIZE);
        s.opponents.forEach(o => assert.equal(o.rack.length, R.RACK_SIZE));
        assert.equal(s.pool.length, 106 - 4 * R.RACK_SIZE);
        assert.equal(s.over, false);
        assert.equal(s.winner, null);
    });
});

test('ai mode: AI_NAMES pool is 100 unique single-word names of 8 letters max', () => {
    assert.equal(R.AI_NAMES.length, 100);
    assert.equal(new Set(R.AI_NAMES).size, R.AI_NAMES.length, 'no duplicate names');
    // the pool is laid out as 50 male first names, then 50 female (Emma is
    // the first female name) — keep the balance when editing the list
    assert.equal(R.AI_NAMES.indexOf('Emma'), 50, 'balanced 50 male / 50 female');
    R.AI_NAMES.forEach(n => {
        assert.ok([...n].length >= 1 && [...n].length <= 8, 'name within 8 letters: ' + n);
        assert.ok(!/\s/.test(n), 'name is a single word (dump format): ' + n);
    });
});

test('ai mode: new_game draws distinct random "IA <name>" opponent names', () => {
    with_ai(3, () => {
        R.new_game();
        const names = R.getState().opponents.map(o => o.name);
        names.forEach(n => {
            assert.ok(n.startsWith('IA '), 'prefixed with "IA ": ' + n);
            assert.ok(R.AI_NAMES.indexOf(n.slice(3)) !== -1, 'drawn from the pool: ' + n);
        });
        assert.equal(new Set(names).size, 3, 'names are distinct');
    });
});

test('ai mode: dump round-trip preserves "IA <name>" opponent names', () => {
    with_ai(2, () => {
        R.new_game();
        const s = R.getState();
        const text = R.dump_state();
        const d = R.parse_dump(text);
        assert.ok(d, 'dump parses');
        assert.deepEqual(d.opponents.map(o => o.name), s.opponents.map(o => o.name));
    });
});

/* ---------- undo last move & played-tile highlights ---------- */

test('undo last move: push_move_snapshot + undo_last_move revert a single move', () => {
    R.settings.mode = 'training';
    R.new_game();
    const s = R.getState();
    const tiles = s.rack.slice(0, 3);
    R.push_move_snapshot();
    R.create_meld(tiles);
    assert.equal(s.table.length, 1, 'meld created');
    assert.equal(s.move_stack.length, 1);
    assert.ok(R.undo_last_move(), 'undo reports success');
    assert.equal(s.table.length, 0, 'table restored');
    assert.equal(s.rack.length, R.RACK_SIZE, 'rack restored');
    assert.equal(s.move_stack.length, 0, 'stack consumed');
    assert.equal(R.undo_last_move(), false, 'empty stack reports false');
});

test('move_stack clears when the turn is validated, drawn or undone', () => {
    R.settings.mode = 'training';
    // validate
    setup({ rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12), T('d', 0, 9)], table: [], initial_done: false });
    let s = R.getState();
    R.push_move_snapshot();
    R.create_meld([T('a', 0, 12), T('b', 1, 12), T('c', 2, 12)]);
    assert.equal(R.validate_turn().ok, true);
    assert.equal(s.move_stack.length, 0, 'cleared on validate');
    assert.deepEqual(s.last_played, ['a', 'b', 'c'], 'last_played records the validated tiles');
    // draw
    setup({ rack: [T('a', 0, 12)], table: [], pool: [T('p', 1, 3)] });
    s = R.getState();
    R.push_move_snapshot();
    R.draw_tile();
    assert.equal(s.move_stack.length, 0, 'cleared on draw');
    assert.deepEqual(s.last_played, [], 'draw clears last_played');
    // undo_turn
    setup({ rack: [T('a', 0, 12), T('b', 1, 12)], table: [] });
    s = R.getState();
    R.push_move_snapshot();
    R.undo_turn();
    assert.equal(s.move_stack.length, 0, 'cleared on undo_turn');
});

test('ai_play_turn records last_played for the table highlight', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        opp.rack = [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5), T('x', 0, 1)];
        opp.initial_done = true;
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.played.length, 3);
        assert.deepEqual(s.last_played, sum.played.map(t => t.id),
            'last_played matches the AI played tiles');
    });
});

test('ai_play_turn appends to last_played so earlier opponents stay highlighted', () => {
    with_ai(2, () => {
        R.new_game();
        const s = R.getState();
        s.table = [];
        s.last_played = ['h1', 'h2']; // the human's just-validated tiles
        const opp1 = s.opponents[0];
        opp1.rack = [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5), T('x', 0, 1)];
        opp1.initial_done = true;
        const sum1 = R.ai_play_turn(opp1, 'normal');
        assert.equal(sum1.played.length, 3);
        assert.deepEqual(s.last_played, ['h1', 'h2'].concat(sum1.played.map(t => t.id)),
            'first opponent appends after the human tiles');
        const opp2 = s.opponents[1];
        opp2.rack = [T('d', 0, 9), T('e', 1, 9), T('f', 2, 9), T('y', 1, 2)];
        opp2.initial_done = true;
        const sum2 = R.ai_play_turn(opp2, 'normal');
        assert.equal(sum2.played.length, 3);
        assert.deepEqual(s.last_played,
            ['h1', 'h2'].concat(sum1.played.map(t => t.id), sum2.played.map(t => t.id)),
            'second opponent keeps the first opponent tiles highlighted');
    });
});

test('ai_play_turn draw leaves last_played untouched', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        s.initial_done = true;
        opp.initial_done = true;
        opp.rack = [T('a', 0, 1), T('b', 1, 2)]; // nothing playable, nothing to extend
        s.last_played = ['h1'];
        s.last_moved = ['m1'];
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.drew, true);
        assert.deepEqual(s.last_played, ['h1'], 'an AI draw keeps the previous highlights');
        assert.deepEqual(s.last_moved, ['m1'], 'an AI draw keeps the grey-dot window too');
    });
});

test('human validate resets the accumulated last_played window', () => {
    R.settings.mode = 'training';
    setup({ rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12), T('d', 0, 9)], table: [], initial_done: false });
    const s = R.getState();
    s.last_played = ['old1', 'old2']; // opponents' moves since the human's last turn
    R.create_meld([T('a', 0, 12), T('b', 1, 12), T('c', 2, 12)]);
    assert.equal(R.validate_turn().ok, true);
    assert.deepEqual(s.last_played, ['a', 'b', 'c'],
        'validate resets the window to the human\'s own tiles');
});

test('relocations: only table tiles moved out of their group are recorded', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9), T('n2', 1, 9), T('n3', 2, 9)],
        table: [
            [T('a', 0, 5), T('b', 0, 6), T('c', 0, 7), T('d', 0, 8)],
            [T('e', 1, 5), T('f', 2, 5), T('g', 3, 5)]
        ]
    });
    // rack tile into a meld: a play, not a relocation
    R.move_tiles_to_meld([s.rack[0]], s.table[1], null);
    assert.deepEqual(s.moved_pending, [], 'rack play not recorded');
    // table tile into a different meld: relocation
    const a = s.table[0][0];
    R.move_tiles_to_meld([a], s.table[1], null);
    assert.deepEqual(s.moved_pending, ['a'], 'table-to-table move recorded');
    // the same tile moved again: recorded once
    R.move_tiles_to_meld([a], s.table[0], null);
    assert.deepEqual(s.moved_pending, ['a'], 'deduped');
    // same-meld reorder: not a relocation
    R.move_tiles_to_meld([s.table[1][0]], s.table[1], null);
    assert.deepEqual(s.moved_pending, ['a'], 'same-meld reorder not recorded');
    // create_meld from table tiles: relocations
    R.create_meld([s.table[0][0], s.table[0][1], s.table[0][2]]);
    assert.deepEqual(s.moved_pending.slice().sort(), ['a', 'b', 'c'], 'new meld from table tiles recorded');
});

test('relocations: rack returns and splits are recorded', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9)],
        table: [[T('a', 0, 5), T('b', 0, 6), T('c', 0, 7), T('d', 0, 8), T('e', 0, 9)]]
    });
    // table tile dragged back to the rack: it left its group
    R.move_tiles_to_rack([s.table[0][0]]);
    assert.deepEqual(s.moved_pending, ['a'], 'table-to-rack recorded');
    // split via the real plan path: every tile of the restructured group
    const meld = s.table[0];
    const extra = s.rack[0];
    R.apply_plan_step({
        op: 'split', meld: meld, extra: extra,
        parts: [[meld[0], meld[1], meld[2]], [meld[3], extra]]
    });
    assert.deepEqual(s.moved_pending.slice().sort(), ['a', 'b', 'c', 'd', 'e'],
        'all tiles of the split meld recorded');
});

test('undo_last_move and undo_turn restore the pending relocations', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9), T('n2', 1, 9), T('n3', 2, 9)],
        table: [
            [T('a', 0, 5), T('b', 0, 6), T('c', 0, 7), T('d', 0, 8)],
            [T('e', 1, 5), T('f', 2, 5), T('g', 3, 5)]
        ]
    });
    R.push_move_snapshot();
    R.move_tiles_to_meld([s.table[0][0]], s.table[1], null);
    assert.deepEqual(s.moved_pending, ['a']);
    assert.ok(R.undo_last_move(), 'undo reports success');
    assert.deepEqual(s.moved_pending, [], 'undo_last_move restores the list');
    R.move_tiles_to_meld([s.table[0][0]], s.table[1], null);
    assert.deepEqual(s.moved_pending, ['a']);
    R.undo_turn();
    assert.deepEqual(s.moved_pending, [], 'undo_turn clears the list');
});

test('validate_turn commits the relocations into last_moved and clears moved_pending', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9), T('n2', 1, 9), T('n3', 2, 9), T('x', 1, 1)],
        table: [
            [T('a', 0, 5), T('b', 0, 6), T('c', 0, 7), T('d', 0, 8)],
            [T('e', 1, 5), T('f', 2, 5), T('g', 3, 5)]
        ],
        initial_done: true
    });
    // pull the noir 5 out of the run into the set of 5s, then play a rack meld
    R.move_tiles_to_meld([s.table[0][0]], s.table[1], null);
    R.create_meld([s.rack[0], s.rack[1], s.rack[2]]);
    assert.equal(R.validate_turn().ok, true);
    assert.deepEqual(s.last_moved, ['a'], 'the relocated tile is committed');
    assert.deepEqual(s.moved_pending, [], 'the pending list is cleared');
});

test('draw_tile clears last_moved like last_played', () => {
    R.settings.mode = 'training';
    const s = setup({ rack: [T('a', 0, 12)], table: [], pool: [T('p', 1, 3)] });
    s.last_moved = ['x'];
    R.draw_tile();
    assert.deepEqual(s.last_moved, [], 'draw clears the grey-dot window');
});

test('run_as restores last_moved and moved_pending', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.last_moved = [42];
        s.moved_pending = [43];
        R.run_as(opp, function() {
            R.getState().last_moved = [999];
            R.getState().moved_pending.push(998); // in-place mutation must not leak
            return null;
        });
        assert.deepEqual(s.last_moved, [42], 'last_moved restored after run_as');
        assert.deepEqual(s.moved_pending, [43], 'moved_pending restored after run_as');
    });
});

test('hint simulation does not record relocations', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n2', 0, 2), T('n3', 0, 3), T('n7', 0, 7), T('x', 1, 1)],
        table: [[T('n4', 0, 4), T('n5', 0, 5), T('n6', 0, 6)]],
        initial_done: true
    });
    const h = R.find_hint('best', R.AI_LEVELS.normal);
    assert.ok(h && h.plan, 'a reorg move is found');
    assert.deepEqual(s.moved_pending, [], 'simulation leaves the pending list untouched');
    assert.deepEqual(s.last_moved, [], 'and the committed window too');
    assert.equal(s.table.length, 1, 'the table is unchanged');
});

test('ai_play_turn appends its relocations to last_moved', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [[T('n4', 0, 4), T('n5', 0, 5), T('n6', 0, 6)]];
        s.initial_done = true;
        opp.initial_done = true;
        opp.rack = [T('n2', 0, 2), T('n3', 0, 3), T('n7', 0, 7), T('x', 1, 1)];
        s.last_moved = ['prev'];
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.drew, false);
        assert.deepEqual(sum.moved, ['n4'], 'the AI pulled n4 out of the run');
        assert.deepEqual(s.last_moved, ['prev', 'n4'], 'appended to the previous window');
        assert.deepEqual(s.moved_pending, [], 'run_as restored the pending list');
    });
});

test('AI round start clears both highlight windows', () => {
    with_local_storage((store) => {
        with_ai(1, () => {
            R.new_game();
            const s = R.getState();
            s.last_played = ['h1', 'h2'];
            s.last_moved = ['m1'];
            R.begin_ai_round();
            assert.deepEqual(s.last_played, [], 'gold window cleared at round start');
            assert.deepEqual(s.last_moved, [], 'grey window cleared at round start');
            assert.equal(s.ai_round_pending, true, 'round marked pending');
            const saved = JSON.parse(store.get('rummikub-game'));
            assert.deepEqual(saved.game.last_played, [], 'cleared gold window persisted');
            assert.deepEqual(saved.game.last_moved, [], 'cleared grey window persisted');
            assert.equal(saved.game.ai_round_pending, true, 'pending flag persisted');
        });
    });
});

test('persistence: last_moved round-trips through the save payload', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T(1, 0, 12), T(2, 1, 12), T(3, 2, 12)],
        table: [[T(7, 0, 5), T(8, 0, 6), T(9, 0, 7)]],
        pool: [T(4, 3, 9)]
    });
    s.last_moved = [7, 8]; // live table tile ids
    const payload = JSON.parse(JSON.stringify(R.save_payload()));
    assert.deepEqual(payload.game.last_moved, [7, 8], 'last_moved is saved');
    assert.equal(payload.game.moved_pending, undefined, 'pending relocations are not persisted');
    assert.equal(payload.game.turn_start.moved_pending, undefined,
        'turn_start keeps the canonical rack/table shape');
    assert.equal(R.restore_saved_payload(payload), true);
    const r = R.getState();
    assert.deepEqual(r.last_moved, [7, 8], 'last_moved restored');
    assert.deepEqual(r.moved_pending, [], 'pending list starts empty after restore');
    const bad = JSON.parse(JSON.stringify(payload));
    bad.game.last_moved = 'nope';
    assert.equal(R.restore_saved_payload(bad), false, 'non-array last_moved rejected');
    const bad_entry = JSON.parse(JSON.stringify(payload));
    bad_entry.game.last_moved = JSON.parse('[{"toString":null,"valueOf":null}]');
    assert.equal(R.restore_saved_payload(bad_entry), false,
        'non-integer entries rejected (they would crash the render)');
    const stale = JSON.parse(JSON.stringify(payload));
    stale.game.last_moved = [7, 999];
    assert.equal(R.restore_saved_payload(stale), true, 'stale ids do not reject the save');
    assert.deepEqual(R.getState().last_moved, [7], 'stale ids are dropped');
});

test('play highlights: moved sets flag relocated table tiles only', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9), T('n2', 1, 9), T('n3', 2, 9)],
        table: [
            [T('a', 0, 5), T('b', 0, 6), T('c', 0, 7), T('d', 0, 8)],
            [T('e', 1, 5), T('f', 2, 5), T('g', 3, 5)]
        ]
    });
    let ids = R.compute_play_highlight_ids();
    assert.deepEqual(ids.pending_moved, {});
    assert.deepEqual(ids.last_moved, {});
    // committed window (no pending changes): relocated table tiles flagged,
    // unknown ids ignored
    s.last_moved = ['b', 'zz'];
    ids = R.compute_play_highlight_ids();
    assert.ok(ids.last_moved['b'], 'committed relocation flagged');
    assert.equal(ids.last_moved['zz'], undefined, 'unknown ids ignored');
    s.last_moved = [];
    // pending relocation: the committed window hides while the human moves
    R.move_tiles_to_meld([s.table[0][0]], s.table[1], null);
    ids = R.compute_play_highlight_ids();
    assert.ok(ids.pending_moved['a'], 'pending relocation flagged');
    assert.deepEqual(ids.last_moved, {});
    // a relocated tile sitting in the rack shows no dot
    R.move_tiles_to_rack([s.table[0][0]]);
    ids = R.compute_play_highlight_ids();
    assert.ok(ids.pending_moved['a'], 'table tile still flagged');
    assert.equal(ids.pending_moved['b'], undefined, 'rack tiles are not dotted');
});

test('play highlights: a played tile is not also marked moved', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [J('j1'), T('x', 1, 1)],
        table: [
            [T('a', 0, 5), T('b', 0, 6), T('c', 0, 7)],
            [T('e', 1, 1), T('f', 2, 1), T('g', 3, 1)]
        ],
        initial_done: true
    });
    // play the joker into the run, then drag it to the set: played this
    // turn AND relocated — only the played mark shows
    R.move_tiles_to_meld([s.rack[0]], s.table[0], null);
    R.move_tiles_to_meld([s.table[0][3]], s.table[1], null);
    let ids = R.compute_play_highlight_ids();
    assert.ok(ids.pending['j1'], 'joker played this turn');
    assert.equal(ids.pending_moved['j1'], undefined, 'not also marked moved (pending)');
    assert.equal(R.validate_turn().ok, true);
    ids = R.compute_play_highlight_ids();
    assert.ok(ids.last['j1'], 'joker in the committed played window');
    assert.equal(ids.last_moved['j1'], undefined, 'not also marked moved (committed)');
});

test('play highlights: committed dots hide while the human moves tiles', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9), T('n2', 1, 9), T('n3', 2, 9)],
        table: [[T('a', 0, 5), T('b', 0, 6), T('c', 0, 7)]],
        initial_done: true
    });
    s.last_played = ['a'];
    s.last_moved = ['b'];
    let ids = R.compute_play_highlight_ids();
    assert.ok(ids.last['a'], 'committed played dot shown at turn start');
    assert.ok(ids.last_moved['b'], 'committed moved dot shown at turn start');
    // first pending move, like the input handlers do (snapshot, then mutate)
    R.push_move_snapshot();
    R.move_tiles_to_meld([s.rack[0]], s.table[0], null);
    ids = R.compute_play_highlight_ids();
    assert.equal(ids.last['a'], undefined, 'committed played dot hidden while moving');
    assert.equal(ids.last_moved['b'], undefined, 'committed moved dot hidden while moving');
    assert.ok(ids.pending['n1'], 'own pending dot shown');
    // undoing the move brings the committed dots back
    R.undo_last_move();
    ids = R.compute_play_highlight_ids();
    assert.ok(ids.last['a'], 'committed played dot returns after undo');
    assert.ok(ids.last_moved['b'], 'committed moved dot returns after undo');
    assert.equal(ids.pending['n1'], undefined, 'pending dot gone after undo');
});

test('play highlights: AI round dots stay visible (committed position, no human pending changes)', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [[T('n4', 0, 4), T('n5', 0, 5), T('n6', 0, 6)]];
        s.initial_done = true;
        opp.initial_done = true;
        opp.rack = [T('n2', 0, 2), T('n3', 0, 3), T('n7', 0, 7), T('x', 1, 1)];
        // sync the baseline after the direct mutations, like the committed
        // human turn that precedes a real AI round
        R.reset_turn_baseline();
        R.begin_ai_round();
        R.ai_play_turn(opp, 'normal');
        const ids = R.compute_play_highlight_ids();
        assert.equal(s.move_stack.length, 0, 'no move snapshots during the AI round');
        // mid-round the table carries the AI's moves while the human
        // baseline only resets at the round end: has_pending_changes() is
        // legitimately true here, and the ai_round_pending guard is what
        // keeps the accumulating dots visible
        assert.equal(s.ai_round_pending, true, 'round still in progress');
        assert.ok(ids.last['n2'] && ids.last['n3'] && ids.last['n7'], 'AI played dots visible');
        assert.ok(ids.last_moved['n4'], 'AI relocated dot visible');
    });
});

test('run_as preserves move_stack and restores last_played', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        R.push_move_snapshot();
        const depth = s.move_stack.length;
        s.last_played = [42];
        R.run_as(opp, function() {
            R.getState().last_played = [999];
            return null;
        });
        assert.equal(s.move_stack.length, depth, 'move_stack untouched by run_as');
        assert.deepEqual(s.last_played, [42], 'last_played restored after run_as');
    });
});

test('tour install and dump load initialize move_stack and last_played', () => {
    // Regression: both constructors used to omit the fields, crashing
    // render() (move_stack.length) and the input handlers (move_stack.push).
    // begin/restore bracket the install: install_step reassigns the UI
    // bindings (tile_by_id & co.) and restore puts the saved ones back,
    // which the following tests rely on.
    assert.equal(R.board_tour_begin(), true);
    R.board_tour_install_step(0);
    let s = R.getState();
    assert.deepEqual(s.move_stack, [], 'tour state has move_stack');
    assert.deepEqual(s.last_played, [], 'tour state has last_played');
    assert.deepEqual(s.moved_pending, [], 'tour state has moved_pending');
    assert.deepEqual(s.last_moved, [], 'tour state has last_moved');
    R.push_move_snapshot();
    assert.equal(s.move_stack.length, 1, 'push works on the tour state');
    assert.ok(R.undo_last_move());
    R.board_tour_restore();

    R.settings.mode = 'training';
    R.new_game();
    const text = R.dump_state();
    assert.ok(R.load_dump(text), 'dump loads');
    s = R.getState();
    assert.deepEqual(s.move_stack, [], 'dump state has move_stack');
    assert.deepEqual(s.last_played, [], 'dump state has last_played');
    assert.deepEqual(s.moved_pending, [], 'dump state has moved_pending');
    assert.deepEqual(s.last_moved, [], 'dump state has last_moved');
    R.push_move_snapshot();
    assert.equal(s.move_stack.length, 1, 'push works on the dumped state');
    assert.ok(R.undo_last_move());
});

test('play highlights: compute_play_highlight_ids separates pending from last committed', () => {
    R.settings.mode = 'training';
    R.new_game();
    const s = R.getState();
    let ids = R.compute_play_highlight_ids();
    assert.deepEqual(ids.pending, {});
    assert.deepEqual(ids.last, {});

    s.last_played = [s.rack[0].id];
    ids = R.compute_play_highlight_ids();
    assert.ok(ids.last[s.rack[0].id], 'last committed tile flagged');
    assert.deepEqual(ids.pending, {}, 'nothing pending');

    const tile = s.rack[0];
    R.create_meld([tile, s.rack[1], s.rack[2]]);
    ids = R.compute_play_highlight_ids();
    assert.ok(ids.pending[tile.id], 'pending tile flagged');
});

test('ai_play_turn: plays and validates a meld, human state untouched', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        opp.rack = [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5), T('x', 0, 1)];
        opp.initial_done = true;
        const human_rack_len = s.rack.length;
        const ts_before = s.turn_start;
        const h0 = s.history.length;
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.drew, false);
        assert.equal(sum.played.length, 3);
        // one tile left on the AI rack after laying the set of 5s
        assert.equal(opp.rack.length, 1);
        assert.equal(opp.initial_done, true);
        // the set landed on the table and was validated
        assert.ok(s.table.some(m => m.length === 3 && R.is_valid_set(m)));
        // the human's rack and turn baseline were not disturbed
        assert.equal(s.rack.length, human_rack_len);
        assert.equal(s.turn_start, ts_before);
        assert.equal(s.initial_done, false);
        // the history entry is tagged with the AI player
        assert.equal(s.history.length, h0 + 1);
        assert.equal(s.history[s.history.length - 1].player, opp.name);
        assert.equal(s.history[s.history.length - 1].type, 'play');
        assert.equal(s.over, false);
    });
});

test('ai_play_turn: the 30-point initial meld rule applies to the AI too', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        // a set of 10s is worth exactly 30: legal as a first meld
        opp.rack = [T('a', 0, 10), T('b', 1, 10), T('c', 2, 10), T('x', 0, 1)];
        opp.initial_done = false;
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.drew, false);
        assert.equal(opp.initial_done, true);
        assert.equal(opp.rack.length, 1);
    });
});

test('regression: easy AI accumulates multiple melds for the initial 30 points', () => {
    // Easy mode has max_moves: 1. Before the fix, the AI played a single
    // sub-30 meld, failed validation, and drew — repeating forever while
    // its rack grew. The initial meld must not be limited by max_moves:
    // no single meld here reaches 30, but two together total 42.
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        // black run 4-5-6 (15 pts) + red run 8-9-10 (27 pts) = 42 >= 30
        opp.rack = [
            T('n4', 0, 4), T('n5', 0, 5), T('n6', 0, 6),
            T('r8', 1, 8), T('r9', 1, 9), T('r10', 1, 10),
            T('x', 2, 1)
        ];
        opp.initial_done = false;
        const sum = R.ai_play_turn(opp, 'easy');
        assert.equal(sum.drew, false, 'easy AI must complete its initial meld');
        assert.equal(opp.initial_done, true);
        assert.ok(sum.points >= R.INITIAL_MIN_POINTS,
            'played ' + sum.points + ' points, need >= ' + R.INITIAL_MIN_POINTS);
    });
});

test('ai_play_turn: draws a tile when no move is possible', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        opp.rack = [T('a', 0, 1), T('b', 1, 2)]; // nothing playable under 30 pts
        opp.initial_done = false;
        const pool_before = s.pool.length;
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.drew, true);
        assert.equal(opp.rack.length, 3);
        assert.equal(s.pool.length, pool_before - 1);
        assert.equal(s.over, false);
        const last = s.history[s.history.length - 1];
        assert.equal(last.type, 'draw');
        assert.equal(last.player, opp.name);
    });
});

test('regression: ai_play_turn draws in late game when no move is possible', () => {
    // after the initial meld, validate_turn succeeds vacuously with no
    // pending changes, so the AI used to pass without drawing
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        s.initial_done = true;
        opp.initial_done = true;
        opp.rack = [T('a', 0, 1), T('b', 1, 2)]; // nothing playable, nothing to extend
        const pool_before = s.pool.length;
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.drew, true);
        assert.equal(sum.played.length, 0);
        assert.equal(opp.rack.length, 3, 'the AI drew a tile');
        assert.equal(s.pool.length, pool_before - 1);
        const last = s.history[s.history.length - 1];
        assert.equal(last.type, 'draw');
        assert.equal(last.player, opp.name);
    });
});

test('ai_play_turn: emptying the rack wins the game for the AI', () => {
    with_ai(2, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        opp.rack = [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5)];
        opp.initial_done = true;
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.won, true);
        assert.equal(opp.rack.length, 0);
        assert.equal(s.over, true);
        assert.equal(s.won, false);
        assert.equal(s.winner, opp.name);
        assert.equal(s.win_by, 'rack');
        // the other opponent never got to play
        assert.equal(s.opponents[1].rack.length, R.RACK_SIZE);
    });
});

test('empty pool in ai mode: the player with the fewest tiles wins', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        s.rack = [T('a', 0, 1)];
        s.opponents[0].rack = [T('b', 0, 1), T('c', 1, 1), T('d', 2, 1)];
        s.pool = [];
        s.turn_start = R.snapshot(); // commit the racks so undo_turn keeps them
        R.draw_tile(); // human cannot play, pool empty -> game ends
        assert.equal(s.over, true);
        assert.equal(s.won, true);
        assert.equal(s.winner, 'Vous');
        assert.equal(s.win_by, 'points');
    });
});

test('ai_play_turn with an empty pool ends the game by fewest tiles', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        opp.rack = [T('a', 0, 1), T('b', 1, 2)]; // no move
        opp.initial_done = false;
        s.pool = [];
        const table_before = JSON.stringify(s.table);
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.drew, true);
        assert.equal(sum.pool_empty, true);
        assert.equal(s.over, true);
        // the AI has fewer tiles (2 vs 14): it wins, without emptying its rack
        assert.equal(s.winner, opp.name);
        assert.equal(s.won, false);
        assert.equal(s.win_by, 'points');
        // its unvalidated moves were reverted
        assert.equal(JSON.stringify(s.table), table_before);
    });
});

test('ai_play_turn on easy difficulty plays a single move per turn', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        s.table = [];
        // two disjoint sets available: easy plays only one of them
        opp.rack = [T('a', 0, 5), T('b', 1, 5), T('c', 2, 5),
                     T('d', 0, 9), T('e', 1, 9), T('f', 2, 9), T('x', 3, 1)];
        opp.initial_done = true;
        const sum = R.ai_play_turn(opp, 'easy');
        assert.equal(sum.drew, false);
        assert.equal(sum.played.length, 3); // one meld only
        assert.equal(opp.rack.length, 4);
    });
});

/* ---------- First-turn rule: initial meld must be new rack melds only ---------- */

test('first turn: adding a rack tile (even a 30-pt joker) to an existing table group is rejected', () => {
    setup({
        rack: [J('j'), T('a', 0, 1)],
        table: [[T('x', 0, 10), T('y', 1, 10), T('z', 2, 10)]],
        initial_done: false
    });
    const s = R.getState();
    // drop the joker into the existing set of 10s: 30 "played" points, but
    // the existing group was touched
    R.move_tiles_to_meld([s.rack[0]], s.table[0], null);
    const res = R.can_validate_now();
    assert.equal(res.ok, false);
    assert.match(res.reason, /table/);
    assert.equal(R.validate_turn().ok, false);
    assert.equal(s.initial_done, false);
});

test('first turn: rearranging existing table melds is rejected', () => {
    setup({
        rack: [T('a', 0, 12), T('b', 1, 12), T('c', 2, 12)], // a valid 36-pt set in hand
        table: [blueRun567().concat([T('w', 0, 8)]), [T('p', 1, 8), T('q', 2, 8), T('r', 3, 8)]],
        initial_done: false
    });
    const s = R.getState();
    // move the 8 noir from the run into the set of 8s: both stay valid,
    // AND lay the new set of 12s from the rack (36 pts) — still rejected,
    // because the first turn may not touch the existing groups at all
    const eight = s.table[0].splice(3, 1)[0];
    s.table[1].push(eight);
    R.create_meld([s.rack[0], s.rack[1], s.rack[2]]);
    assert.equal(R.validate_table(s.table).ok, true, 'the rearranged table itself is valid');
    const res = R.can_validate_now();
    assert.equal(res.ok, false, 'table groups were rearranged during the first turn');
    assert.match(res.reason, /table/);
});

test('first turn: a new rack meld worth 30+ with the table untouched validates', () => {
    setup({
        rack: [T('a', 0, 10), T('b', 1, 10), T('c', 2, 10)],
        table: [blueRun567()],
        initial_done: false
    });
    const s = R.getState();
    R.create_meld(s.rack.slice());
    assert.equal(R.can_validate_now().ok, true);
    assert.equal(R.validate_turn().ok, true);
    assert.equal(s.initial_done, true);
});

test('after the initial meld, extending an existing table group is allowed', () => {
    setup({
        rack: [T('a', 0, 8)],
        table: [blueRun567()],
        initial_done: true
    });
    const s = R.getState();
    R.move_tiles_to_meld([s.rack[0]], s.table[0], null);
    assert.equal(R.can_validate_now().ok, true);
    assert.equal(R.validate_turn().ok, true);
});

test('ai_play_turn respects the first-turn rule for the AI too', () => {
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        // table already has a meld, AI has not done its initial meld yet:
        // it must not extend it, even with a joker
        s.table = [[T('x', 0, 10), T('y', 1, 10), T('z', 2, 10)]];
        opp.rack = [J('j'), T('a', 0, 1), T('b', 1, 2)];
        opp.initial_done = false;
        const sum = R.ai_play_turn(opp, 'normal');
        assert.equal(sum.drew, true, 'no legal first move: the AI draws instead of touching the table');
        assert.equal(s.table.length, 1, 'existing meld untouched');
        assert.equal(s.table[0].length, 3);
        assert.equal(opp.rack.length, 4);
    });
});

test('find_hint: extends one table run with several rack tiles in a single move', () => {
    // blue run 1-2-3 on the table, rack 4 blue + 5 blue: the best move adds
    // both tiles at once instead of one tile per hint
    setup({
        rack: [T('r4', 2, 4), T('r5', 2, 5), T('f', 1, 9)],
        table: [[T('a', 2, 1), T('b', 2, 2), T('c', 2, 3)]]
    });
    const h = R.find_hint();
    assert.ok(h, 'expected a hint');
    assert.equal(h.tiles.length, 2);
    assert.deepEqual(h.tiles.map(t => t.id).sort(), ['r4', 'r5']);
    h.plan.forEach(step => R.apply_plan_step(step));
    assert.equal(R.validate_turn().ok, true, 'plan must leave a validatable table');
});

test('find_hint: reorg creating a 5-tile meld with a donor tile', () => {
    // full set of 3s on the table; rack blue 2,4,5,6 (gap at 3). Taking the
    // 3 blue from the set makes the run 2-3-4-5-6 and plays all 4 rack tiles,
    // beyond the old 4-tile cap on reorg-created melds
    setup({
        rack: [T('r2', 2, 2), T('r4', 2, 4), T('r5', 2, 5), T('r6', 2, 6)],
        table: [[T('a', 1, 3), T('b', 2, 3), T('c', 3, 3), T('d', 0, 3)]]
    });
    const h = R.find_hint();
    assert.ok(h, 'expected a hint');
    assert.equal(h.kind, 'reorg');
    assert.equal(h.tiles.length, 4);
    h.plan.forEach(step => R.apply_plan_step(step));
    assert.equal(R.validate_turn().ok, true, 'plan must leave a validatable table');
});

test('find_hint: joker freed from a set into an existing run, rack tile fills the set', () => {
    // set {1R, J, 1O} + blue run 2-3-4, rack {1K, 6B}: the joker joins the run
    // (as the 5) while the 1K fills the set, so the 6B fits too — the whole
    // turn plays both rack tiles
    setup({
        rack: [T('k1', 0, 1), T('b6', 2, 6)],
        table: [
            [T('a', 1, 1), J('j'), T('b', 3, 1)],
            [T('c', 2, 2), T('d', 2, 3), T('e', 2, 4)]
        ]
    });
    const s = R.getState();
    let played = 0, h, n = 0;
    while (n++ < 10 && (h = R.find_hint('best')) && h.plan && h.tiles.length > 0) {
        played += h.tiles.length;
        h.plan.forEach(step => R.apply_plan_step(step));
    }
    assert.equal(played, 2, 'both rack tiles should be playable this turn');
    assert.equal(s.rack.length, 0);
    assert.equal(R.validate_turn().ok, true, 'plan must leave a validatable table');
});

test('find_hint: the profile knob changes the reorg search depth', () => {
    // same position as the 5-tile reorg test: with a shallow create cap the
    // solver only finds the 3-tile rack-only run, with the default cap it
    // finds the reorg playing all 4 rack tiles
    const mk = () => setup({
        rack: [T('r2', 2, 2), T('r4', 2, 4), T('r5', 2, 5), T('r6', 2, 6)],
        table: [[T('a', 1, 3), T('b', 2, 3), T('c', 3, 3), T('d', 0, 3)]]
    });
    mk();
    let h = R.find_hint('best', { create_max: 4, add_max: 4 });
    assert.ok(h);
    assert.equal(h.tiles.length, 3, 'shallow cap misses the 5-tile reorg');
    mk();
    h = R.find_hint('best');
    assert.ok(h);
    assert.equal(h.tiles.length, 4, 'default depth finds the reorg');
});

test('ai levels: three distinct profiles, and hard respects the first-turn rule', () => {
    assert.ok(R.AI_LEVELS.easy && R.AI_LEVELS.normal && R.AI_LEVELS.hard, 'three levels defined');
    assert.ok(R.AI_LEVELS.easy.create_max < R.AI_LEVELS.normal.create_max &&
              R.AI_LEVELS.normal.create_max < R.AI_LEVELS.hard.create_max, 'depth increases per level');
    assert.equal(R.AI_LEVELS.easy.max_moves, 1);
    with_ai(1, () => {
        R.new_game();
        const s = R.getState();
        const opp = s.opponents[0];
        // table already has a meld, AI has not done its initial meld yet:
        // even at hard depth it must not touch the existing group
        s.table = [[T('x', 0, 10), T('y', 1, 10), T('z', 2, 10)]];
        opp.rack = [J('j'), T('a', 0, 1), T('b', 1, 2)];
        opp.initial_done = false;
        const sum = R.ai_play_turn(opp, 'hard');
        assert.equal(sum.drew, true, 'no legal first move at any depth: the AI draws');
        assert.equal(s.table.length, 1, 'existing meld untouched');
        assert.equal(s.table[0].length, 3);
    });
});

test('hint and auto-play buttons search at the hard depth (find_hint(hint_mode, AI_LEVELS.hard))', () => {
    // full set of 4s on the table, rack blue 2,3,5,6,7,8: only a 7-tile reorg
    // (run 2-3-4-5-6-7-8 with the donor 4 blue) plays all 6 rack tiles in one
    // move; the default caps stop at 4
    const mk = () => setup({
        rack: [T('r2', 2, 2), T('r3', 2, 3), T('r5', 2, 5), T('r6', 2, 6), T('r7', 2, 7), T('r8', 2, 8)],
        table: [[T('a', 1, 4), T('b', 2, 4), T('c', 3, 4), T('d', 0, 4)]]
    });
    mk();
    let h = R.find_hint(R.hint_mode, R.AI_LEVELS.hard); // what on_hint and on_auto call
    assert.ok(h);
    assert.equal(h.tiles.length, 6, 'hard depth finds the 7-tile reorg in one move');
    h.plan.forEach(step => R.apply_plan_step(step));
    assert.equal(R.validate_turn().ok, true);
    mk();
    h = R.find_hint(); // a bare find_hint() keeps the default (shallower) caps
    assert.equal(h.tiles.length, 4);
});

/* ---------- persistence (localStorage) ---------- */

// The engine reads bare `localStorage`, so injecting a stub on globalThis is
// enough to exercise save/load in the shared scope the loader built.
function with_local_storage(fn) {
    const store = new Map();
    globalThis.localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: k => { store.delete(k); },
    };
    try {
        fn(store);
    } finally {
        delete globalThis.localStorage;
    }
}

// Pulls a tile out of the pool or any rack (in AI mode a needed tile may be
// dealt to an opponent), so tests keep real integer tile ids (string ids are
// rejected by load_saved_game on purpose).
function pool_tile(s, color, number) {
    const lists = [s.pool, s.rack].concat((s.opponents || []).map(o => o.rack));
    for (const list of lists) {
        const i = list.findIndex(t => t.color === color && t.number === number);
        if (i !== -1) {
            return list.splice(i, 1)[0];
        }
    }
    assert.ok(false, 'tile available: ' + color + '/' + number);
}

test('persistence: new_game, validate and draw commit to storage; reload restores the game', () => {
    with_local_storage((store) => {
        R.settings.mode = 'ai';
        R.settings.ai_opponents = 2;
        R.settings.ai_difficulty = 'hard';
        R.settings.allow_hint = false;
        R.new_game();
        assert.ok(store.has('rummikub-game'), 'new_game persists the fresh game');
        const s = R.getState();
        assert.equal(s.opponents.length, 2);
        // first meld from the rack: noir 10-11-12 (33 points)
        const meld = [pool_tile(s, 0, 10), pool_tile(s, 0, 11), pool_tile(s, 0, 12)];
        s.rack = s.rack.concat(meld);
        s.initial_done = false;
        s.turn_start = R.snapshot();
        R.create_meld(meld.slice());
        assert.equal(R.validate_turn().ok, true, 'first meld validates');
        assert.equal(R.getState().initial_done, true);
        let saved = JSON.parse(store.get('rummikub-game'));
        assert.equal(saved.game.table.length, 1, 'validated meld saved');
        assert.equal(saved.game.initial_done, true, 'initial meld flag saved');
        assert.equal(saved.settings.mode, 'ai', 'settings saved');
        assert.equal(saved.settings.ai_difficulty, 'hard');
        // drawing commits the turn too
        const rack_before = R.getState().rack.length;
        R.draw_tile();
        saved = JSON.parse(store.get('rummikub-game'));
        assert.equal(saved.game.rack.length, rack_before + 1, 'draw saved');
        assert.equal(saved.game.history.length, 2, 'play + draw in the saved history');
        // simulate a reload: clobber the live state, then restore
        R.getState().rack = [];
        R.getState().table = [];
        R.getState().history = [];
        R.settings.mode = 'training';
        R.settings.ai_difficulty = 'easy';
        assert.ok(R.load_saved_game(), 'saved game restored');
        const r = R.getState();
        assert.equal(r.table.length, 1, 'table restored');
        assert.equal(r.table[0].length, 3, 'meld restored');
        assert.equal(r.rack.length, rack_before + 1, 'rack restored');
        assert.equal(r.history.length, 2, 'history restored');
        assert.equal(r.history[0].type, 'play');
        assert.equal(r.history[1].type, 'draw');
        assert.equal(r.opponents.length, 2, 'opponents restored');
        assert.equal(r.opponents[0].thinking, false, 'opponents not thinking after restore');
        assert.equal(R.settings.mode, 'ai', 'settings restored');
        assert.equal(R.settings.ai_difficulty, 'hard');
        assert.equal(R.settings.allow_hint, false);
        // the restored game is playable and consistent (no phantom pending turn)
        assert.equal(R.has_pending_changes(), false);
        assert.equal(r.pool.indexOf(r.rack[r.rack.length - 1]), -1, 'drawn tile is in the rack, not the pool');
        R.draw_tile();
        assert.equal(R.getState().rack.length, rack_before + 2, 'game continues after restore');
        R.new_game();
    });
});

test('persistence: a lost game clears the save, a won game keeps it', () => {
    with_local_storage((store) => {
        R.new_game();
        assert.ok(store.has('rummikub-game'));
        R.getState().over = true;
        R.getState().won = false;
        R.save_game();
        assert.ok(!store.has('rummikub-game'), 'lost game drops the save');
        R.getState().won = true;
        R.getState().win_by = 'rack';
        R.save_game();
        assert.ok(store.has('rummikub-game'), 'won game keeps the save');
        R.new_game();
    });
});

test('persistence: a game won through validate_turn is saved as won', () => {
    with_local_storage((store) => {
        R.new_game();
        const s = R.getState();
        // empty the rack with a first meld of three 12s (36 points, valid set);
        // real pool tiles so the saved ids pass load_saved_game's validation
        const meld = [pool_tile(s, 0, 12), pool_tile(s, 1, 12), pool_tile(s, 2, 12)];
        s.rack = meld;
        s.initial_done = false;
        s.turn_start = R.snapshot();
        R.create_meld(meld.slice());
        const res = R.validate_turn();
        assert.equal(res.ok, true);
        assert.equal(res.won, true);
        // the save written by validate_turn must already carry the win flags
        const saved = JSON.parse(store.get('rummikub-game'));
        assert.equal(saved.game.over, true, 'won game saved as over');
        assert.equal(saved.game.won, true, 'won flag saved');
        assert.equal(saved.game.win_by, 'rack', 'win reason saved');
        assert.equal(saved.game.rack.length, 0, 'empty rack saved');
        // a reload restores the finished game instead of an unfinished one
        R.getState().over = false;
        R.getState().won = false;
        R.getState().win_by = null;
        R.getState().rack = [R.make_tile(0, 1)];
        assert.ok(R.load_saved_game(), 'won game restored');
        const r = R.getState();
        assert.equal(r.over, true, 'restored game is over');
        assert.equal(r.won, true, 'restored game is won');
        assert.equal(r.win_by, 'rack');
        assert.equal(r.rack.length, 0);
        R.new_game();
    });
});

test('persistence: saving is suspended while an AI rack is swapped in (run_as)', () => {
    with_local_storage((store) => {
        with_ai(1, () => {
            R.new_game();
            const before = store.get('rummikub-game');
            const s = R.getState();
            const opp = s.opponents[0];
            opp.rack = [pool_tile(s, 1, 5), pool_tile(s, 1, 6), pool_tile(s, 1, 7)];
            opp.initial_done = true;
            R.ai_play_turn(opp, 'easy'); // validates/draws inside run_as
            assert.equal(store.get('rummikub-game'), before,
                'the swapped AI state never overwrites the human save');
            const saved = JSON.parse(before);
            assert.equal(saved.game.rack.length, R.RACK_SIZE, 'saved rack is the human one');
        });
        R.new_game();
    });
});

test('persistence: malformed or inconsistent saves are rejected, live state untouched', () => {
    with_local_storage((store) => {
        R.new_game();
        R.save_game();
        const good = store.get('rummikub-game');
        const before_rack = R.getState().rack.slice();
        const clone = () => JSON.parse(good);
        const bads = [
            'garbage{',
            '{}',
            '{"game":null}',
            good.replace('"initial_done":false', '"initial_done":"nope"'),
            JSON.stringify(Object.assign(clone(), { game: Object.assign(clone().game, { rack: clone().game.rack.concat([clone().game.pool[0]]) }) })), // duplicate tile id
            JSON.stringify(Object.assign(clone(), { game: Object.assign(clone().game, { table: [[{ id: 1, color: 9, number: 3 }]] }) })), // bad color
            JSON.stringify(Object.assign(clone(), { game: Object.assign(clone().game, { rack: [{ id: 999999, color: 'joker', number: 5 }] }) })), // joker with a number
            JSON.stringify(Object.assign(clone(), { game: Object.assign(clone().game, { history: [{ type: 'fly', tiles: [], points: 0, turn: 1 }] }) })), // bad history entry
        ];
        for (const bad of bads) {
            store.set('rummikub-game', bad);
            assert.equal(R.load_saved_game(), false, 'rejected: ' + bad.slice(0, 60));
            assert.deepEqual(R.getState().rack, before_rack, 'live state untouched');
        }
        store.set('rummikub-game', good);
        assert.ok(R.load_saved_game(), 'a valid payload still loads after rejections');
        assert.equal(R.getState().rack.length, before_rack.length);
        R.new_game();
    });
});

test('persistence: tile ids continue after the highest restored id', () => {
    with_local_storage((store) => {
        R.new_game();
        R.save_game();
        assert.ok(R.load_saved_game());
        const s = R.getState();
        const ids = {};
        s.pool.concat(s.rack).forEach(t => { ids[t.id] = true; });
        s.table.forEach(m => m.forEach(t => { ids[t.id] = true; }));
        s.opponents.forEach(o => o.rack.forEach(t => { ids[t.id] = true; }));
        const t = R.make_tile(0, 1);
        assert.ok(!ids[t.id], 'new tile id does not collide with restored tiles');
        R.new_game();
    });
});

/* ---------- state dumps (rummikub-dump.mjs) ---------- */

// Same encoding as the dump format, for comparing tiles across a round-trip
const tok = (t) => t.color === 'joker' ? 'J' :
    t.number + R.COLORS[t.color].charAt(0).toUpperCase();

test('dump_state: header, rack, table, pool and opponent lines', () => {
    R.settings.mode = 'ai';
    R.settings.ai_difficulty = 'hard';
    const s = setup({
        rack: [T('r1', 1, 7), T('r2', 0, 3), J('r3'), T('r4', 2, 8)],
        table: [
            [T('a', 0, 1), T('b', 1, 1), T('c', 2, 1)],
            [T('d', 2, 5), T('e', 2, 6), T('f', 2, 7)]
        ],
        pool: [T('p1', 3, 13), T('p2', 3, 12)],
        initial_done: true
    });
    s.opponents = [
        { name: 'IA 1', rack: [T('o1', 1, 5), T('o2', 1, 6), T('o3', 1, 8)], initial_done: false, thinking: false },
        { name: 'IA 2', rack: [J('o4'), T('o5', 0, 9)], initial_done: true, thinking: false }
    ];
    const lines = R.dump_state().split('\n');
    assert.equal(lines[0], 'rummikub/1 mode=ai diff=hard jokers=1 init=1 turn=0');
    assert.equal(lines[1], 'rack: 7R 3N J 8B');
    assert.equal(lines[2], 'table: [1N 1R 1B] [5B 6B 7B]');
    assert.equal(lines[3], 'pool: 13O 12O');
    assert.equal(lines[4], 'opp: IA 1 init=0 rack=5R 6R 8R');
    assert.equal(lines[5], 'opp: IA 2 init=1 rack=J 9N');
    assert.equal(lines.length, 6, 'no start-* lines without pending changes');
    R.settings.mode = 'training';
    R.settings.ai_difficulty = 'normal';
});

test('dump_state({as: opp}): dumps the opponent view (rack/init swapped)', () => {
    const s = setup({
        rack: [T('r1', 1, 5)],
        table: [],
        pool: [T('p1', 0, 9)],
        initial_done: true
    });
    s.opponents = [
        { name: 'IA 1', rack: [T('o1', 2, 4), T('o2', 2, 5), T('o3', 2, 6)], initial_done: false, thinking: false }
    ];
    const d = R.dump_state({ as: s.opponents[0] });
    assert.ok(d.indexOf(' init=0 ') !== -1, 'header carries the opponent initial flag');
    assert.ok(d.indexOf('rack: 4B 5B 6B') !== -1, 'rack line is the opponent rack');
    assert.ok(d.indexOf('opp: IA 1 init=0 rack=4B 5B 6B') !== -1, 'opponents still dumped');
});

test('load_dump: round-trip preserves the position and find_hint behaves identically', () => {
    const s = setup({
        rack: [T('r1', 1, 7), T('r2', 2, 8), T('r3', 2, 9)],
        table: [[T('d', 2, 5), T('e', 2, 6), T('f', 2, 7)]],
        pool: [T('p1', 0, 1), T('p2', 3, 2)],
        initial_done: true
    });
    s.opponents = [
        { name: 'IA 1', rack: [T('o1', 1, 1), T('o2', 1, 2), T('o3', 1, 3)], initial_done: true, thinking: false }
    ];
    const dump = R.dump_state();
    const before = R.find_hint('best');
    assert.ok(before, 'a move exists before the round-trip');
    assert.ok(R.load_dump(dump), 'load_dump accepts its own dump');
    const after = R.find_hint('best');
    assert.ok(after, 'the move still exists after the round-trip');
    assert.equal(after.kind, before.kind);
    assert.deepEqual(after.tiles.map(tok), before.tiles.map(tok));
    // the loaded state dumps to the same text (turn= aside: history is reset)
    const dump2 = R.dump_state();
    assert.equal(dump2.replace(/turn=\d+/, 'turn='), dump.replace(/turn=\d+/, 'turn='));
    const s2 = R.getState();
    assert.equal(s2.opponents.length, 1);
    assert.deepEqual(s2.opponents[0].rack.map(tok), ['1R', '2R', '3R']);
    assert.equal(s2.initial_done, true);
    assert.equal(s2.over, false);
    // fresh ids, unique across the whole loaded game
    const ids = {};
    let unique = true;
    const scan = (tiles) => tiles.forEach(t => { if (ids[t.id]) unique = false; ids[t.id] = true; });
    scan(s2.pool); scan(s2.rack);
    s2.table.forEach(scan); s2.opponents.forEach(o => scan(o.rack));
    assert.ok(unique, 'tile ids are unique after load');
});

test('dump_state/load_dump: start-* lines appear only with pending changes and survive the round-trip', () => {
    const s = setup({
        rack: [T('r1', 1, 5), T('r2', 1, 6), T('r3', 1, 7)],
        table: [[T('a', 0, 1), T('b', 1, 1), T('c', 2, 1)]],
        pool: [T('p1', 0, 9)],
        initial_done: true
    });
    assert.ok(R.dump_state().indexOf('start-rack:') === -1);
    R.move_tiles_to_meld([s.rack[0]], s.table[0], null); // pending, unvalidated
    const dump = R.dump_state();
    assert.ok(dump.indexOf('rack: 6R 7R') !== -1);
    assert.ok(dump.indexOf('start-rack: 5R 6R 7R') !== -1);
    assert.ok(dump.indexOf('start-table: [1N 1R 1B]') !== -1);
    assert.ok(R.load_dump(dump));
    assert.ok(R.has_pending_changes(), 'pending changes are restored');
    // turn_start references the same tile objects as the live state, like a
    // real committed position: undo restores exactly the dumped start
    R.undo_turn();
    assert.ok(!R.has_pending_changes());
    const dump2 = R.dump_state();
    assert.ok(dump2.indexOf('start-rack:') === -1);
    assert.ok(dump2.indexOf('rack: 5R 6R 7R') !== -1);
});

test('load_dump: duplicate tokens stay aligned between live and start positions', () => {
    // regression: take_live matched duplicates with pop(), cross-assigning
    // them between rack and table — loading a dump whose start-* lines match
    // the current position faked pending changes, disabled the draw and made
    // validate claim table tiles were put back in the rack
    const dump = [
        'rummikub/1 mode=training diff=easy jokers=1 init=1 turn=2',
        'rack: 9N 9N 1B',
        'table: [1B 2B 3B] [8B J J 11B]',
        'pool: 4N 5N',
        'start-rack: 9N 9N 1B',
        'start-table: [1B 2B 3B] [8B J J 11B]'
    ].join('\n');
    assert.ok(R.load_dump(dump), 'dump loads');
    const s = R.getState();
    assert.ok(!R.has_pending_changes(), 'no phantom pending changes after load');
    assert.deepEqual(s.turn_start.rack.map(t => t.id), s.rack.map(t => t.id),
        'start rack references the live rack tiles in order');
    s.table.forEach((meld, i) => {
        assert.deepEqual(s.turn_start.table[i].map(t => t.id), meld.map(t => t.id),
            'start meld ' + i + ' references the live tiles in order');
    });
    assert.deepEqual(R.table_tiles_removed(), [], 'no phantom removed table tiles');
    // the 1B token exists in both rack and table: each start line must get
    // its own container\'s copy
    assert.equal(s.turn_start.rack[2].id, s.rack[2].id, 'start-rack 1B is the rack copy');
    assert.equal(s.turn_start.table[0][0].id, s.table[0][0].id, 'start-table 1B is the table copy');
});

test('parse_dump: rejects malformed dumps', () => {
    const head = 'rummikub/1 mode=training diff=normal jokers=1 init=1\n';
    assert.ok(R.parse_dump(head + 'rack: 7R\ntable: [1N 1R 1B]\npool: 5B'), 'baseline parses');
    assert.ok(R.parse_dump(head + 'rack:\ntable:\npool:'), 'empty zones parse');
    assert.equal(R.parse_dump('hello'), null);
    assert.equal(R.parse_dump(''), null);
    assert.equal(R.parse_dump('rummikub/2 mode=training diff=normal jokers=1 init=1\nrack:\ntable:\npool:'), null, 'wrong version');
    assert.equal(R.parse_dump(head + 'rack: 7R\ntable:'), null, 'missing pool line');
    assert.equal(R.parse_dump(head + 'rack: 7R\nrack: 8R\ntable:\npool:'), null, 'duplicate rack line');
    assert.equal(R.parse_dump(head.replace('mode=training', 'mode=xx') + 'rack:\ntable:\npool:'), null, 'bad mode');
    assert.equal(R.parse_dump(head.replace('diff=normal', 'foo=1') + 'rack:\ntable:\npool:'), null, 'unknown header key');
    assert.equal(R.parse_dump(head + 'rack: 14N\ntable:\npool:'), null, 'number out of range');
    assert.equal(R.parse_dump(head + 'rack: 0N\ntable:\npool:'), null, 'zero number');
    assert.equal(R.parse_dump(head + 'rack: 7X\ntable:\npool:'), null, 'unknown color letter');
    assert.equal(R.parse_dump(head + 'rack: 7n\ntable:\npool:'), null, 'lowercase letter');
    assert.equal(R.parse_dump(head + 'rack: 7R\ntable: [1N 1R\npool:'), null, 'unclosed meld');
    assert.equal(R.parse_dump(head + 'rack: 7R\ntable: []\npool:'), null, 'empty meld');
    assert.equal(R.parse_dump(head + 'rack: J J J\ntable:\npool:'), null, 'three jokers');
    assert.equal(R.parse_dump(head + 'rack: 7R 7R 7R\ntable:\npool:'), null, 'three copies of a tile');
    assert.equal(R.parse_dump(head + 'rack: 7R\ntable:\npool: 7R 7R'), null, 'copies counted across zones');
    assert.equal(R.parse_dump(head + 'rack: 7R\ntable:\npool:\nopp: IA 1 rack=5R'), null, 'malformed opp line');
    assert.equal(R.parse_dump(head + 'rack: 7R\ntable:\npool:\nstart-rack: 7R'), null, 'start-rack without start-table');
    assert.equal(R.parse_dump(head + 'rack: 7R\ntable:\npool:\nbogus: x'), null, 'unknown line');
});

test('load_dump: a rejected dump leaves the live state and the save untouched', () => {
    with_local_storage((store) => {
        R.new_game();
        R.save_game();
        const good = store.get('rummikub-game');
        const rack_before = R.getState().rack;
        assert.equal(R.load_dump('garbage'), false);
        assert.equal(R.getState().rack, rack_before, 'live state untouched');
        assert.equal(store.get('rummikub-game'), good, 'save untouched by a rejected dump');
        // a valid dump loads and still does not overwrite the persisted game
        assert.ok(R.load_dump(R.dump_state()));
        assert.equal(store.get('rummikub-game'), good, 'load_dump never saves');
        R.new_game();
    });
});

test('load_dump: accepts a raw localStorage save payload (same validator as load_saved_game)', () => {
    with_local_storage((store) => {
        R.new_game();
        R.save_game();
        const payload = store.get('rummikub-game');
        R.new_game(); // disturb the live state (this also re-saves)
        assert.ok(R.load_dump(payload), 'a save payload is accepted as-is');
        const s = R.getState();
        assert.equal(s.rack.length, R.RACK_SIZE);
        assert.equal(s.pool.length, 106 - R.RACK_SIZE);
        const rack_before = s.rack;
        const saved_now = store.get('rummikub-game');
        assert.equal(R.load_dump('{"game":null}'), false, 'invalid payload rejected');
        assert.equal(R.load_dump(payload.slice(0, 40)), false, 'truncated JSON rejected');
        assert.equal(R.getState().rack, rack_before, 'live state untouched by rejections');
        assert.equal(store.get('rummikub-game'), saved_now, 'load_dump never saves');
        R.new_game();
    });
});

test('dump_state("json") emits exactly what save_game persists, and load_dump reads it back', () => {
    with_local_storage((store) => {
        R.new_game();
        R.save_game();
        const from_storage = JSON.parse(store.get('rummikub-game'));
        const raw = R.dump_state('json');
        assert.deepEqual(JSON.parse(raw), from_storage, 'json dump === localStorage save');
        assert.ok(R.dump_state().indexOf('rummikub/1') === 0, 'compact text is still the default');
        R.new_game(); // disturb the live state
        assert.ok(R.load_dump(raw));
        assert.equal(R.getState().rack.length, R.RACK_SIZE);
        R.new_game();
    });
});

/* ---------- automatic per-turn dump log (?dumplog) ---------- */

test('dump log: off by default, logs every committed turn when enabled', () => {
    with_local_storage((store) => {
        assert.equal(R.dump_log_on(), false, 'off by default');
        R.new_game();
        assert.deepEqual(R.read_dump_log(), [], 'nothing logged while off');
        R.set_dump_log(true);
        R.new_game();  // turn 0 commit
        R.draw_tile(); // turn 1 commit
        const log = R.read_dump_log();
        assert.equal(log.length, 2, 'one entry per committed turn');
        assert.ok(log[0].indexOf('rummikub/1') === 0);
        assert.ok(log[1].indexOf('turn=1') !== -1, 'second entry is turn 1');
        R.set_dump_log(false);
        // every logged entry is loadable
        R.new_game();
        assert.ok(R.load_dump(log[1]));
        assert.equal(R.getState().rack.length, R.RACK_SIZE + 1, 'the drawn tile is in the dumped rack');
        R.new_game();
        assert.equal(R.read_dump_log().length, 2, 'disabled again: no new entries');
        R.new_game();
    });
});

test('dump log: ring buffer keeps the last 50 entries, oldest dropped first', () => {
    with_local_storage((store) => {
        R.new_game();
        R.set_dump_log(true);
        const many = [];
        for (let i = 0; i < 60; i++) many.push('rummikub/1 filler ' + i);
        store.set('rummikub-dumps', JSON.stringify(many)); // seed past the cap
        R.log_state_dump();
        const log = R.read_dump_log();
        assert.equal(log.length, 50, 'capped at 50');
        assert.equal(log[0], 'rummikub/1 filler 11', 'oldest entries dropped first');
        assert.ok(log[log.length - 1].indexOf('rummikub/1 mode=') === 0, 'the new dump is kept');
        R.set_dump_log(false);
        R.new_game();
    });
});

test('dump log: {as: opp} logs the opponent decision view', () => {
    with_local_storage((store) => {
        R.set_dump_log(false); // isolate from earlier tests
        const s = setup({
            rack: [T('r1', 1, 5)],
            table: [],
            pool: [],
            initial_done: true
        });
        s.opponents = [
            { name: 'IA 1', rack: [T('o1', 2, 4), T('o2', 2, 5), T('o3', 2, 6)], initial_done: false, thinking: false }
        ];
        R.set_dump_log(true);
        R.log_state_dump({ as: s.opponents[0] });
        R.set_dump_log(false);
        const log = R.read_dump_log();
        assert.equal(log.length, 1);
        assert.ok(log[0].indexOf('rack: 4B 5B 6B') !== -1, 'opponent rack in the rack line');
        assert.ok(log[0].indexOf(' init=0 ') !== -1, 'opponent initial flag in the header');
        assert.ok(log[0].indexOf('opp: IA 1 init=0 rack=4B 5B 6B') !== -1, 'opponents still listed');
        R.new_game();
    });
});

/* ---------- known missed move: a hand-found case shared as dumps ---------- */

// Real position from a game (turn 73): the auto player reported no move,
// but a hand-played 5-meld reorganization was possible (turn 74 below).
const TURN73_DUMP = [
    'rummikub/1 mode=training diff=easy jokers=0 init=1 turn=73',
    'rack: 8R 1B 8R 3O 9O 11B 7N 3B 1B 6B 8N',
    'table: [10N 10R 10B] [2N 2O 2R] [5B 6B 7B 8B 9B] [7O 8O 9O] [5O 5N 5B] [2N 3N 4N] [1O 2O 3O] [7N 7R 7B] [12N 12R 12O] [5O 5R 5N] [13B 13R 13O] [11B 11N 11O 11R] [10B 10N 10O] [4B 4N 4R] [13N 13R 13O] [2R 3R 4R 5R 6R]',
    'pool: 1N 4O 9N 9B 9N 11O 11N 6O 12N 12R 4O 4B 7R 3N 13B 10R 2B 9R 12B 7O 6N 8B 12O 8O 12B 2B 1R 6R 1N 3R 1O 8N 13N 3B 11R 6N 1R 6O 10O 9R'
].join('\n');

// The position after the hand-played move (turn 74).
const TURN74_DUMP = [
    'rummikub/1 mode=training diff=easy jokers=0 init=1 turn=74',
    'rack: 8R 1B 3O 7N 3B 1B 6B 11B',
    'table: [10N 10R 10B] [2N 2O 2R] [5B 6B 7B] [7O 8O 9O] [5O 5N 5B] [2N 3N 4N] [1O 2O 3O] [7N 7R 7B] [11R 12R 13R] [5O 5R 5N] [13B 13R 13O] [4B 4N 4R] [2R 3R 4R 5R 6R] [8B 8N 8R] [9B 10B 11B] [10N 11N 12N 13N] [9O 10O 11O 12O 13O]',
    'pool: 1N 4O 9N 9B 9N 11O 11N 6O 12N 12R 4O 4B 7R 3N 13B 10R 2B 9R 12B 7O 6N 8B 12O 8O 12B 2B 1R 6R 1N 3R 1O 8N 13N 3B 11R 6N 1R 6O 10O 9R'
].join('\n');

const specTok = (s) => s.color === 'joker' ? 'J' :
    s.number + R.COLORS[s.color].charAt(0).toUpperCase();
const colorOf = (letter) => R.COLORS.findIndex(c => c.charAt(0).toUpperCase() === letter);
const tileWhere = (tiles, num, letter) =>
    tiles.find(t => t.color === colorOf(letter) && t.number === num);

test('known missed move (turn-73 dump): the rebuild stage finds the multi-meld reorg at hard depth', () => {
    assert.ok(R.load_dump(TURN73_DUMP), 'the shared dump loads');
    const s = R.getState();
    // easy has no rebuild budget: still reports none
    assert.equal(R.find_hint('any', R.AI_LEVELS.easy), null, 'easy: no move (rebuild disabled)');
    // hard runs the budgeted multi-meld stage and finds a move — this is
    // exactly what the hint and auto-play buttons now call
    const h = R.find_hint(R.hint_mode, R.AI_LEVELS.hard);
    assert.ok(h, 'hard (the hint/auto button depth) finds a move on the turn-73 position');
    assert.ok(h.tiles.length >= 1, 'plays at least one rack tile');
    assert.ok(R.plan_is_safe(h.plan), 'the found plan is safe');
    // the hand-played move, expressed as a plan (5 new melds, donors from 5 melds):
    // the hand-played move, expressed as a plan (5 new melds, donors from 5 melds):
    const blueRun = s.table[2];  // [5B 6B 7B 8B 9B]
    const set12 = s.table[8];    // [12N 12R 12O]
    const set11 = s.table[11];   // [11B 11N 11O 11R]
    const set10b = s.table[12];   // [10B 10N 10O]
    const set13n = s.table[14];   // [13N 13R 13O]
    const plan = [
        { op: 'create', tiles: [tileWhere(blueRun, 8, 'B'), tileWhere(s.rack, 8, 'R'), tileWhere(s.rack, 8, 'N')] }, // 8B 8R 8N
        { op: 'create', tiles: [tileWhere(blueRun, 9, 'B'), tileWhere(set10b, 10, 'B'), tileWhere(set11, 11, 'B')] }, // 9B 10B 11B
        { op: 'create', tiles: [tileWhere(set11, 11, 'R'), tileWhere(set12, 12, 'R'), tileWhere(set13n, 13, 'R')] }, // 11R 12R 13R
        { op: 'create', tiles: [tileWhere(set10b, 10, 'N'), tileWhere(set11, 11, 'N'), tileWhere(set12, 12, 'N'), tileWhere(set13n, 13, 'N')] }, // 10N..13N
        { op: 'create', tiles: [tileWhere(s.rack, 9, 'O'), tileWhere(set10b, 10, 'O'), tileWhere(set11, 11, 'O'), tileWhere(set12, 12, 'O'), tileWhere(set13n, 13, 'O')] } // 9O..13O
    ];
    assert.ok(R.plan_is_safe(plan), 'the hand-found move is a legal, safe plan');
    plan.forEach(R.apply_plan_step);
    assert.ok(R.can_validate_now().ok, 'the table validates after the plan');
    const v = R.validate_turn();
    assert.ok(v.ok && !v.won, 'the turn commits');
    // the resulting position is exactly the hand-played turn-74 dump
    const expected = R.parse_dump(TURN74_DUMP);
    assert.ok(expected, 'the turn-74 dump parses');
    const actualTable = s.table.map(m => m.map(tok).sort().join(' ')).sort();
    const expectTable = expected.table.map(m => m.map(specTok).sort().join(' ')).sort();
    assert.deepEqual(actualTable, expectTable, 'table matches the turn-74 dump');
    assert.deepEqual(s.rack.map(tok).sort(), expected.rack.map(specTok).sort(), 'rack matches the turn-74 dump');
    // restore defaults for the following tests
    R.settings.ai_difficulty = 'normal';
    R.settings.include_jokers = true;
    R.new_game();
});

/* ---------- known bug: repositioning table tiles alone skipped the turn ---------- */

// Real AI-mode position (turn 64): the human could end the turn by only
// rearranging tiles on the table — no rack tile played, no draw — and the
// turn passed to the AI.
const TURN64_DUMP = [
    'rummikub/1 mode=ai diff=hard jokers=0 init=1 turn=64',
    'rack: 2N 8N',
    'table: [13N 13R 13O] [9N 9R 9B] [3B 3N 3R] [6O 6R 6B] [11N 11R 11B] [13R 13N 13B] [11B 12B 13B] [2B 3B 4B] [4R 4B 4O] [7B 8B 9B] [5N 5O 5B] [5B 6B 7B] [1O 2O 3O 4O 5O] [1B 1O 1N 1R] [11O 12O 13O] [10N 10R 10O] [12N 12R 12B] [12N 12R 12O] [6R 7R 8R] [9R 10R 11R] [6O 7O 8O]',
    'pool: 3O 11O 8O 3N 7O 1N 4N 6N 9O 2R 9O 4R 2R 3R 10O 7N 5R 10B 11N 1B 5N 6N 4N 7N 5R 10B 8R 10N',
    'opp: IA 1 init=1 rack=8N 9N 2B 2O 1R',
    'opp: IA 2 init=1 rack=2N 7R 8B'
].join('\n');

// The meld whose sorted tile tokens match, e.g. meldWith(s, '2B', '3B', '4B')
const meldWith = (s, ...toks) => {
    const want = toks.slice().sort().join(' ');
    const i = s.table.findIndex(m => m.map(tok).sort().join(' ') === want);
    assert.ok(i !== -1, 'meld [' + want + '] is on the table');
    return s.table[i];
};

test('turn-64 dump: a pure table rearrangement cannot end the turn', () => {
    assert.ok(R.load_dump(TURN64_DUMP), 'the shared dump loads');
    let s = R.getState();
    assert.equal(s.initial_done, true);
    // pure rearrangement: absorb [5B 6B 7B] into [2B 3B 4B] -> [2B..7B]
    const run234 = meldWith(s, '2B', '3B', '4B');
    const run567 = meldWith(s, '5B', '6B', '7B');
    R.move_tiles_to_meld(run567.slice(), run234, null);
    assert.equal(R.validate_table(s.table).ok, true, 'the rearranged table is valid');
    assert.equal(s.rack.length, 2, 'no rack tile was played');
    assert.equal(R.has_pending_changes(), true);
    const res = R.can_validate_now();
    assert.equal(res.ok, false, 'a pure rearrangement must not be validatable');
    assert.match(res.reason, /rack/);
    const v = R.validate_turn();
    assert.equal(v.ok, false, 'the turn must not commit');
    assert.equal(s.history.length, 0, 'no history entry: the turn cannot be skipped');
    assert.equal(s.rack.length, 2, 'the rack is untouched');
    // the player can still undo the rearrangement and draw instead
    R.undo_turn();
    assert.equal(R.has_pending_changes(), false);

    // the same rearrangement plus one rack tile played: the turn validates
    assert.ok(R.load_dump(TURN64_DUMP), 'reload the dump');
    s = R.getState();
    const run234b = meldWith(s, '2B', '3B', '4B');
    const run567b = meldWith(s, '5B', '6B', '7B');
    const run678R = meldWith(s, '6R', '7R', '8R');
    const run678O = meldWith(s, '6O', '7O', '8O');
    R.move_tiles_to_meld([tileWhere(run567b, 5, 'B')], run234b, null); // [2B 3B 4B 5B]
    R.create_meld([tileWhere(run567b, 6, 'B'), tileWhere(run678R, 6, 'R'), tileWhere(run678O, 6, 'O')]); // 6B 6R 6O
    R.create_meld([tileWhere(run567b, 7, 'B'), tileWhere(run678R, 7, 'R'), tileWhere(run678O, 7, 'O')]); // 7B 7R 7O
    R.create_meld([tileWhere(s.rack, 8, 'N'), tileWhere(run678R, 8, 'R'), tileWhere(run678O, 8, 'O')]); // 8N 8R 8O
    assert.equal(R.validate_table(s.table).ok, true, 'the reorganized table is valid');
    assert.equal(s.rack.length, 1, 'the 8N left the rack');
    assert.ok(R.can_validate_now().ok, 'rearrangement + one rack tile validates');
    const v2 = R.validate_turn();
    assert.equal(v2.ok, true, 'the turn commits');
    assert.equal(s.history.length, 1);
    assert.deepEqual(s.history[0].tiles.map(tok), ['8N'], 'the played rack tile is recorded');
    assert.deepEqual(s.rack.map(tok), ['2N']);
    // restore defaults for any later tests
    R.settings.mode = 'training';
    R.settings.ai_difficulty = 'normal';
    R.settings.include_jokers = true;
    R.new_game();
});

test('board tour: every scripted action produces its expected position and restores the real game', async () => {
    assert.deepEqual(R.BOARD_TOUR_STEPS.map(step => step.id), [
        'objectif',
        'suite',
        'brelan',
        'premiere-pose',
        'validation',
        'pioche',
        'reorganisation',
        'joker',
        'gagne'
    ]);
    for (let i = 0; i < R.BOARD_TOUR_STEPS.length; i++) {
        R.settings.mode = 'training';
        R.settings.allow_hint = true;
        R.settings.allow_auto = true;
        R.new_game();
        const real = R.getState();
        const realRack = real.rack.slice();
        const realTable = real.table.map(meld => meld.slice());
        const step = R.BOARD_TOUR_STEPS[i];

        assert.equal(R.board_tour_begin(), true, step.id + ' starts');
        R.board_tour_install_step(i);
        assert.notEqual(R.getState(), real, step.id + ' uses a fake state');
        assert.equal(R.validate_table(R.getState().table).ok, true, step.id + ' setup is valid');
        if (step.action) {
            await step.action();
        }
        assert.ok(step.verify(), step.id + ' produces its expected position');
        assert.equal(R.validate_table(R.getState().table).ok, true, step.id + ' result is valid');

        R.board_tour_restore();
        assert.equal(R.getState(), real, step.id + ' restores the same real state object');
        assert.deepEqual(R.getState().rack, realRack, step.id + ' preserves the real rack');
        assert.deepEqual(R.getState().table, realTable, step.id + ' preserves the real table');
    }
});

test('board tour: restoration preserves real settings, selection, and turn baseline', () => {
    R.settings.mode = 'ai';
    R.settings.allow_hint = false;
    R.settings.allow_auto = false;
    R.new_game();
    const real = R.getState();
    const realTurnStart = real.turn_start;
    R.selected.push(real.rack[0]);

    assert.equal(R.board_tour_begin(), true);
    assert.equal(R.settings.mode, 'training');
    assert.equal(R.settings.allow_hint, true);
    assert.equal(R.settings.allow_auto, true);
    R.board_tour_install_step(0);
    R.board_tour_restore();

    assert.equal(R.getState(), real);
    assert.equal(R.getState().turn_start, realTurnStart);
    assert.equal(R.settings.mode, 'ai');
    assert.equal(R.settings.allow_hint, false);
    assert.equal(R.settings.allow_auto, false);
    assert.equal(R.selected.length, 1);
    assert.equal(R.selected[0], real.rack[0]);

    R.selected.length = 0;
    R.settings.mode = 'training';
    R.settings.allow_hint = true;
    R.settings.allow_auto = true;
    R.new_game();
});

test('board tour: fake validation never persists over the real save', async () => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: key => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: key => { store.delete(key); }
    };
    try {
        R.settings.mode = 'training';
        R.new_game();
        const real = R.getState();
        const saved = store.get('rummikub-game');
        R.board_tour_begin();
        R.board_tour_install_step(3);
        await R.BOARD_TOUR_STEPS[3].action();
        assert.equal(store.get('rummikub-game'), saved, 'the fake initial meld is not persisted');
        R.board_tour_restore();
        assert.equal(R.getState(), real);
        assert.equal(store.get('rummikub-game'), saved, 'the real save is unchanged');
    } finally {
        delete globalThis.localStorage;
    }
});

test('board tour: an action result waits for acknowledgment before advancing', async () => {
    R.settings.mode = 'training';
    R.new_game();
    const real = R.getState();
    R.board_tour_begin();
    R.board_tour_install_step(1);
    const demo = R.getState();

    await R.on_board_tour_next();
    assert.equal(R.getState(), demo, 'the completed action stays on screen');
    assert.ok(R.BOARD_TOUR_STEPS[1].verify(), 'the demonstrated run is visible');

    await R.on_board_tour_next();
    assert.notEqual(R.getState(), demo, 'the acknowledgment advances to the next setup');
    assert.equal(R.getState().table.length, 0);
    assert.equal(R.getState().rack.length, 4);

    R.board_tour_restore();
    assert.equal(R.getState(), real);
});

test('board tour: completion keeps text stable and previous replays the step', async () => {
    R.settings.mode = 'training';
    R.new_game();
    const real = R.getState();
    const previousDocument = globalThis.document;
    try {
        R.board_tour_begin();
        R.board_tour_install_step(1);
        await R.on_board_tour_next();
        assert.ok(R.BOARD_TOUR_STEPS[1].verify());

        const elements = {};
        [
            'board-tour-panel', 'board-tour-progress', 'board-tour-title', 'board-tour-text',
            'btn-board-tour-previous', 'btn-board-tour-exit', 'btn-board-tour-next'
        ].forEach(id => {
            elements[id] = {
                attributes: {},
                textContent: '',
                disabled: false,
                setAttribute(name, value) { this.attributes[name] = String(value); }
            };
        });
        globalThis.document = { getElementById: id => elements[id] || null };
        R.board_tour_render_panel();
        assert.equal(elements['board-tour-text'].textContent, R.BOARD_TOUR_STEPS[1].text);
        assert.match(elements['board-tour-progress'].textContent, /Action terminée/);
        assert.equal(elements['btn-board-tour-next'].textContent, 'Continuer');
        assert.equal(elements['btn-board-tour-previous'].disabled, false);

        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        R.on_board_tour_previous();
        assert.deepEqual(R.getState().rack.map(tile => tile.id).sort(), ['b2', 'r5', 'r6', 'r7']);
        assert.equal(R.getState().table.length, 0);
        R.on_board_tour_previous();
        assert.equal(R.getState().rack.length, 14);
        assert.equal(R.getState().table.length, 0);
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        R.board_tour_restore();
    }
    assert.equal(R.getState(), real);
});

test('board tour: close button is labeled Fermer', () => {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    assert.match(html, /<button id="btn-board-tour-exit"[^>]*>Fermer<\/button>/);
});

test('board tour: reorganization borrows a run tile to complete a set', async () => {
    R.settings.mode = 'training';
    R.new_game();
    const real = R.getState();
    R.board_tour_begin();
    R.board_tour_install_step(6);
    assert.equal(R.container_of(R.board_tour_find('n7')).zone, 'table');

    await R.BOARD_TOUR_STEPS[6].action();
    const meldWith = ids => R.getState().table.find(meld => {
        return meld.map(tile => tile.id).sort().join(',') === ids.slice().sort().join(',');
    });
    const set = meldWith(['n7', 'r7', 'b7']);
    const remainingRun = meldWith(['n4', 'n5', 'n6']);
    assert.ok(set && R.is_valid_set(set), 'the borrowed black 7 completes the set');
    assert.ok(remainingRun && R.is_valid_run(remainingRun), 'the donor run remains valid');
    assert.equal(R.getState().rack.length, 0);

    R.board_tour_restore();
    assert.equal(R.getState(), real);
});

test('persistence: restored turn baselines share live tile identity across undo and draw', () => {
    setup({
        rack: [T(1, 0, 12), T(2, 1, 12), T(3, 2, 12)],
        table: [[T(4, 0, 5), T(5, 0, 6), T(6, 0, 7)]],
        pool: [T(7, 3, 9)],
        initial_done: true
    });
    const payload = JSON.parse(JSON.stringify(R.save_payload()));
    assert.equal(R.restore_saved_payload(payload), true);
    let s = R.getState();
    const cachedRack = s.rack.slice();
    const cachedTable = s.table.map(meld => meld.slice());
    cachedRack.forEach((tile, i) => assert.equal(tile, s.turn_start.rack[i]));
    cachedTable[0].forEach((tile, i) => assert.equal(tile, s.turn_start.table[0][i]));

    R.create_meld([cachedRack[0]]);
    R.undo_turn();
    s = R.getState();
    cachedRack.forEach(tile => assert.ok(s.rack.includes(tile), 'undo keeps the restored tile object'));
    cachedTable[0].forEach(tile => assert.ok(s.table[0].includes(tile), 'undo keeps the restored table object'));

    R.draw_tile();
    s = R.getState();
    cachedRack.forEach(tile => assert.ok(s.rack.includes(tile), 'draw keeps the restored tile object'));
    const drawn = s.rack[s.rack.length - 1];
    const beforeIds = s.rack.map(tile => tile.id).sort((a, b) => a - b);
    R.move_tiles_to_rack([Object.assign({}, cachedRack[0])]);
    const afterIds = s.rack.map(tile => tile.id).sort((a, b) => a - b);
    assert.deepEqual(afterIds, beforeIds, 'an equal-ID copy cannot duplicate or delete tiles');
    assert.ok(s.rack.includes(drawn), 'the drawn tile survives a stale-copy move');
});

test('tile moves: atomic status and equal-id copies resolve live without partial mutations', () => {
    const s = setup({ rack: [T(1, 0, 1), T(2, 0, 2), T(3, 0, 3)], table: [] });
    const before = s.rack.slice();
    assert.equal(R.detach(T(99, 0, 9)), false);
    assert.equal(R.create_meld([]), false);
    assert.equal(R.move_tiles_to_rack([]), false);
    assert.equal(R.move_tiles_to_rack([s.rack[0], T(99, 0, 9)]), false);
    assert.equal(R.create_meld([s.rack[0], s.rack[0]]), false);
    assert.equal(R.move_tiles_to_meld([s.rack[0], T(99, 0, 9)], []), false);
    assert.deepEqual(s.rack, before);
    assert.equal(s.table.length, 0);
    before.forEach((tile, i) => assert.equal(s.rack[i], tile));

    assert.equal(R.create_meld([Object.assign({}, before[0])]), true);
    assert.equal(s.rack.length, 2);
    assert.equal(s.table.length, 1);
    assert.equal(s.table[0][0], before[0], 'the live object is inserted, not the stale copy');
    const meld = s.table[0];
    assert.equal(R.move_tiles_to_meld([], meld), false);
    assert.equal(R.move_tiles_to_meld([s.rack[0], T(99, 0, 9)], meld), false);
    assert.equal(s.rack.length, 2);
    assert.equal(meld.length, 1);
    assert.equal(R.move_tiles_to_meld([Object.assign({}, s.rack[0])], meld), true);
    assert.equal(s.rack.length, 1);
    assert.equal(meld.length, 2);
    assert.equal(R.move_tiles_to_rack([Object.assign({}, meld[0])]), true);
    assert.equal(s.rack.length, 2);
    assert.equal(meld.length, 1);
    assert.equal(R.split_meld(null, []), false);
});

test('hint plans: failed steps and exceptions restore the live position', () => {
    const s = setup({ rack: [T(1, 0, 1), T(2, 0, 2), T(3, 0, 3)], table: [] });
    const before = s.rack.slice();
    const boom = { get op() { throw new Error('boom'); } };
    assert.equal(R.apply_plan_step({ op: 'create', tiles: [s.rack[0], s.rack[0]] }), false);
    assert.equal(R.apply_plan_step({ op: 'move', tiles: [s.rack[0]], meld: null }), false);
    assert.throws(() => R.plan_is_safe([{ op: 'create', tiles: [s.rack[0]] }, boom]), /boom/);
    assert.deepEqual(s.rack, before);
    assert.equal(s.table.length, 0);
    assert.equal(R.plan_is_safe([]), false);
    assert.equal(R.plan_is_safe([{ op: 'create', tiles: [] }]), false);
    assert.equal(R.plan_is_safe([{ op: 'create', tiles: [s.rack[0], s.rack[0]] }]), false);
    assert.deepEqual(s.rack, before);
    assert.equal(s.table.length, 0);
});

test('position transactions: restoration preserves live containers and selection', () => {
    const s = setup({
        rack: [T(1, 0, 1), T(2, 1, 2), T(3, 2, 3)],
        table: [[T(4, 0, 4), T(5, 0, 5), T(6, 0, 6)]]
    });
    const selection = R.backup_position().selected;
    selection.push(s.rack[0]);
    const backup = R.backup_position();
    const rack = s.rack;
    const table = s.table;
    const meld = s.table[0];
    const rackContents = s.rack.slice();
    const tableContents = s.table.map(part => part.slice());
    R.create_meld([s.rack[0]]);
    assert.equal(selection.length, 0);
    R.restore_position(backup);
    assert.equal(R.getState().rack, rack);
    assert.equal(R.getState().table, table);
    assert.equal(R.getState().table[0], meld);
    assert.equal(backup.selected, selection);
    assert.deepEqual(R.getState().rack, rackContents);
    assert.deepEqual(R.getState().table, tableContents);
    assert.deepEqual(selection, [rackContents[0]]);
});

test('AI rack swapping: exceptions roll back the complete human and opponent views', () => {
    R.settings.mode = 'ai';
    R.settings.ai_opponents = 1;
    R.new_game();
    const s = R.getState();
    const humanRack = s.rack;
    const humanInitial = s.initial_done;
    const humanTurnStart = s.turn_start;
    const humanTable = s.table;
    const humanPool = s.pool;
    const poolContents = s.pool.slice();
    const humanHistory = s.history;
    const opp = s.opponents[0];
    const opponentRack = opp.rack;
    const opponentContents = opp.rack.slice();
    assert.throws(() => R.run_as(opp, () => {
        const active = R.getState();
        R.create_meld([active.rack[0]]);
        active.pool.pop();
        active.history.push({ type: 'draw', tiles: [], points: 0, turn: 1 });
        active.initial_done = true;
        active.over = true;
        active.won = true;
        active.win_by = 'rack';
        active.winner = opp.name;
        throw new Error('boom');
    }), /boom/);
    assert.equal(R.getState().rack, humanRack);
    assert.equal(R.getState().initial_done, humanInitial);
    assert.equal(R.getState().turn_start, humanTurnStart);
    assert.equal(R.getState().table, humanTable);
    assert.equal(R.getState().table.length, 0);
    assert.equal(R.getState().pool, humanPool);
    assert.deepEqual(R.getState().pool, poolContents);
    assert.equal(R.getState().history, humanHistory);
    assert.equal(R.getState().history.length, 0);
    assert.equal(R.getState().over, false);
    assert.equal(R.getState().won, false);
    assert.equal(R.getState().win_by, null);
    assert.equal(R.getState().winner, null);
    assert.equal(opp.rack, opponentRack);
    assert.deepEqual(opp.rack, opponentContents);
    assert.equal(opp.initial_done, false);
    R.settings.mode = 'training';
    R.new_game();
});

test('re-meld partition: jokers and other entries are never reused', () => {
    const entries = [
        { tile: T(1, 0, 4), from_rack: false, meld: 0, pos: 0 },
        { tile: T(2, 0, 6), from_rack: false, meld: 0, pos: 1 },
        { tile: J(3), from_rack: true, meld: -1, pos: -1 }
    ];
    const parts = R.partition_pool(entries, { count: 2500 });
    assert.ok(parts, 'the valid N4-J-N6 partition is found');
    const indices = parts.flatMap(part => part.map(entry => entries.indexOf(entry)));
    assert.deepEqual(indices.slice().sort((a, b) => a - b), [0, 1, 2]);
    assert.equal(new Set(indices).size, indices.length, 'every entry appears at most once');
    parts.forEach(part => assert.equal(R.is_valid_meld(part.map(entry => entry.tile)), true));
});

test('re-meld partition: successful candidates unwind the full backtracking stack', () => {
    const entries = [
        { tile: T(1, 0, 8), from_rack: true },
        { tile: T(3, 2, 10), from_rack: true },
        { tile: J(4), from_rack: true },
        { tile: T(5, 2, 9), from_rack: true },
        { tile: J(6), from_rack: true },
        { tile: T(7, 3, 9), from_rack: false },
        { tile: J(8), from_rack: false }
    ];
    const parts = R.partition_pool(entries, { count: 500 });
    assert.ok(parts);
    const indices = parts.flatMap(part => part.map(entry => entries.indexOf(entry)));
    assert.equal(new Set(indices).size, indices.length, 'no entry leaks into a later candidate');
    entries.forEach((entry, i) => {
        if (!entry.from_rack) {
            assert.ok(indices.includes(i), 'every freed table entry remains placed');
        }
    });
    parts.forEach(part => assert.equal(R.is_valid_meld(part.map(entry => entry.tile)), true));
});

test('hint status: invalid pending turns do not advise an unavailable draw', () => {
    setup({
        rack: [T(1, 0, 1), T(2, 0, 2), T(3, 0, 3)],
        table: [],
        pool: [T(4, 0, 4)],
        initial_done: false
    });
    R.create_meld(R.getState().rack.slice());
    const message = R.hint_status_message(null);
    assert.match(message, /6 points/);
    assert.doesNotMatch(message, /piochez/);
    R.undo_turn();
    assert.match(R.hint_status_message(null), /piochez/);
});

test('browser scripts: solver modules load in dependency order and belong to the offline shell', () => {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    const files = ['rummikub-engine.mjs', 'rummikub-remeld.mjs', 'rummikub-hint.mjs', 'rummikub-ai.mjs', 'rummikub-auto.mjs'];
    let htmlPrevious = -1;
    let swPrevious = -1;
    files.forEach(file => {
        const htmlIndex = html.indexOf('<script type="module" src="' + file + '">');
        const swIndex = sw.indexOf("'./" + file + "'");
        assert.ok(htmlIndex > htmlPrevious, file + ' follows its browser dependencies');
        assert.ok(swIndex > swPrevious, file + ' follows its offline-shell dependencies');
        htmlPrevious = htmlIndex;
        swPrevious = swIndex;
    });
});

test('tile elements: locked games and tours expose disabled controls and refresh tile identity', () => {
    const previousDocument = globalThis.document;
    let tourActive = false;
    globalThis.document = {
        createElement: () => ({
            attributes: {},
            children: [],
            listeners: {},
            className: '',
            textContent: '',
            title: '',
            tabIndex: 0,
            setAttribute(name, value) { this.attributes[name] = String(value); },
            getAttribute(name) { return this.attributes[name] === undefined ? null : this.attributes[name]; },
            addEventListener(type, listener) { this.listeners[type] = listener; },
            appendChild(child) { this.children.push(child); }
        })
    };
    try {
        const s = setup({ rack: [T(1, 0, 1)], table: [] });
        const tile = s.rack[0];
        assert.match(R.tile_aria_label(T(99, 0, 9)), /dans votre rack/, 'the AI view can label the displayed human rack');
        let el = R.make_tile_element(tile);
        assert.equal(el.tabIndex, 0);
        assert.equal(el.getAttribute('aria-disabled'), 'false');
        s.over = true;
        el = R.make_tile_element(tile);
        assert.equal(el.tabIndex, -1);
        assert.equal(el.getAttribute('aria-disabled'), 'true');
        s.over = false;
        assert.equal(R.board_tour_begin(), true);
        tourActive = true;
        el = R.make_tile_element(tile);
        assert.equal(el.tabIndex, -1);
        assert.equal(el.getAttribute('aria-disabled'), 'true');
        R.board_tour_restore();
        tourActive = false;
        el = R.make_tile_element(tile);
        assert.equal(el.tabIndex, 0);
        assert.equal(el.getAttribute('aria-disabled'), 'false');
        const replacement = Object.assign({}, tile);
        s.rack[0] = replacement;
        el = R.make_tile_element(replacement);
        assert.equal(R.tile_by_id[tile.id], replacement, 'the cached element resolves the current tile object');
    } finally {
        if (tourActive) {
            R.board_tour_restore();
        }
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
    }
});

// ---------- Version and release notes ----------

test('version: version_number parses the numeric part of a version string', () => {
    assert.equal(R.version_number('v12'), 12);
    assert.equal(R.version_number('v1'), 1);
    assert.equal(R.version_number('v123'), 123);
    assert.equal(R.version_number(''), 0);
    assert.equal(R.version_number(null), 0);
    assert.equal(R.version_number(undefined), 0);
    assert.equal(R.version_number('abc'), 0);
    assert.equal(R.version_number('12'), 0);
});

test('version: is_newer_version compares version numbers', () => {
    assert.equal(R.is_newer_version('v13', 'v12'), true);
    assert.equal(R.is_newer_version('v12', 'v12'), false);
    assert.equal(R.is_newer_version('v12', 'v13'), false);
    assert.equal(R.is_newer_version('v12', ''), true, 'never-seen counts as older');
    assert.equal(R.is_newer_version('v1', ''), true);
});

test('version: RUMMIKUB_VERSION matches the sw.js CACHE name', () => {
    const fs = require('fs');
    const path = require('path');
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    const m = /var CACHE = 'rummikub-(v\d+)'/.exec(sw);
    assert.ok(m, 'sw.js declares a rummikub-vN cache');
    assert.equal(R.RUMMIKUB_VERSION, m[1], 'version module and SW cache stay in sync');
});

test('release notes: RELEASE_NOTES is newest-first and well-formed', () => {
    assert.ok(Array.isArray(R.RELEASE_NOTES));
    assert.ok(R.RELEASE_NOTES.length > 0, 'at least one entry');
    let previous = Infinity;
    for (const entry of R.RELEASE_NOTES) {
        assert.ok(/^v\d+$/.test(entry.version), entry.version + ' is a vN string');
        const num = R.version_number(entry.version);
        assert.ok(num < previous, 'newest first: ' + previous + ' then ' + entry.version);
        previous = num;
        assert.ok(Array.isArray(entry.notes) && entry.notes.length > 0, entry.version + ' has notes');
        for (const note of entry.notes) {
            assert.equal(typeof note, 'string');
            assert.ok(note.length > 0, 'note is non-empty');
            assert.ok(!note.startsWith('- '), 'note has no list marker prefix: ' + note);
        }
    }
});

test('release notes: newest entry matches RUMMIKUB_VERSION', () => {
    assert.equal(R.RELEASE_NOTES[0].version, R.RUMMIKUB_VERSION,
        'the newest release-notes entry is the current version');
});

test('version seen: load returns empty string when never recorded', () => {
    const store = {};
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    try {
        assert.equal(R.load_last_version_seen(), '');
    } finally {
        globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    }
});

test('version seen: save then load round-trips the version string', () => {
    const store = {};
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    try {
        R.save_last_version_seen('v12');
        assert.equal(R.load_last_version_seen(), 'v12');
        R.save_last_version_seen('v13');
        assert.equal(R.load_last_version_seen(), 'v13');
        assert.equal(store['rummikub-version-seen'], 'v13');
    } finally {
        globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    }
});

test('version seen: uses the dedicated rummikub-version-seen key', () => {
    assert.equal(R.RUMMIKUB_VERSION_KEY, 'rummikub-version-seen');
});

test('release notes: filter_release_notes returns entries newer than seen version', () => {
    // Nothing seen: all entries are returned.
    let shown = R.filter_release_notes(R.RELEASE_NOTES, '');
    assert.equal(shown.length, R.RELEASE_NOTES.length);
    assert.equal(shown[0].version, R.RELEASE_NOTES[0].version);

    // Newest version seen: nothing is returned.
    shown = R.filter_release_notes(R.RELEASE_NOTES, R.RELEASE_NOTES[0].version);
    assert.equal(shown.length, 0);

    // A future version seen: nothing is returned either.
    shown = R.filter_release_notes(R.RELEASE_NOTES, 'v999');
    assert.equal(shown.length, 0);
});

test('release notes: filter_release_notes returns every newer entry, even beyond eight', () => {
    // Ten synthetic versions, newest first. The old eight-entry cap dropped
    // the oldest unseen notes permanently (the high-water mark jumped past
    // them); every unseen version must stay reachable.
    const notes = [];
    for (let v = 10; v >= 1; v--) {
        notes.push({ version: 'v' + v, notes: ['note ' + v] });
    }
    let shown = R.filter_release_notes(notes, '');
    assert.equal(shown.length, 10, 'no cap: all ten unseen entries are returned');
    assert.equal(shown[0].version, 'v10', 'newest first');
    assert.equal(shown[9].version, 'v1');

    shown = R.filter_release_notes(notes, 'v4');
    assert.deepEqual(shown.map(e => e.version), ['v10', 'v9', 'v8', 'v7', 'v6', 'v5']);

    shown = R.filter_release_notes(notes, 'v10');
    assert.equal(shown.length, 0);
});

test('release notes modal: build_release_notes_content renders entries as DOM', () => {
    const previousDocument = globalThis.document;
    const elements = {};
    function makeElement(tag) {
        return {
            tagName: tag,
            children: [],
            className: '',
            textContent: '',
            appendChild(child) { this.children.push(child); },
        };
    }
    globalThis.document = {
        getElementById: (id) => {
            if (!elements[id]) { elements[id] = makeElement('div'); }
            return elements[id];
        },
        createElement: (tag) => makeElement(tag),
    };
    try {
        const shown = [
            { version: 'v13', notes: ['nouveau A', 'nouveau B'] },
            { version: 'v12', notes: ['ancien'] },
        ];
        R.build_release_notes_content(shown);

        const content = elements['release-notes-content'];
        assert.equal(content.children.length, 2, 'one section per entry');
        const firstSection = content.children[0];
        assert.equal(firstSection.className, 'release-notes-entry');
        assert.equal(firstSection.children[0].className, 'release-notes-version');
        assert.equal(firstSection.children[0].textContent, 'v13');
        assert.equal(firstSection.children[1].className, 'release-notes-list');
        assert.equal(firstSection.children[1].children.length, 2);
        // Note text is used verbatim — no prefix stripping.
        assert.equal(firstSection.children[1].children[0].textContent, 'nouveau A');
        assert.equal(content.children[1].children[0].textContent, 'v12');
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
    }
});

test('release notes modal: build_release_notes_content badges only the fresh versions', () => {
    const previousDocument = globalThis.document;
    const elements = {};
    function makeElement(tag) {
        return {
            tagName: tag,
            children: [],
            className: '',
            textContent: '',
            appendChild(child) { this.children.push(child); },
        };
    }
    globalThis.document = {
        getElementById: (id) => {
            if (!elements[id]) { elements[id] = makeElement('div'); }
            return elements[id];
        },
        createElement: (tag) => makeElement(tag),
    };
    try {
        const shown = [
            { version: 'v14', notes: ['nouveau'] },
            { version: 'v13', notes: ['déjà vu'] },
        ];
        R.build_release_notes_content(shown, ['v14']);

        const content = elements['release-notes-content'];
        const freshHeading = content.children[0].children[0];
        const seenHeading = content.children[1].children[0];
        // trailing space before the badge so the accessible name reads
        // « v14 Nouveau » (in a real DOM, textContent also includes the
        // badge text; this stub's appendChild does not concatenate)
        assert.equal(freshHeading.textContent, 'v14 ', 'version text + space before the badge');
        assert.equal(freshHeading.children.length, 1, 'badge appended to the fresh heading');
        assert.equal(freshHeading.children[0].className, 'release-notes-new');
        assert.equal(freshHeading.children[0].textContent, 'Nouveau');
        assert.equal(seenHeading.children.length, 0, 'no badge on the already-seen version');
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
    }
});

test('modal: modal_focusables filters disabled and hidden elements, keeps tabindex regions', () => {
    const hiddenClass = { contains: (c) => c === 'hidden' };
    const visibleClass = { contains: () => false };
    const overlay = {
        querySelectorAll: (selector) => {
            assert.match(selector, /\[tabindex="0"\]/, 'explicitly focusable regions are queried');
            return [
                { disabled: false, classList: visibleClass },
                { disabled: true, classList: visibleClass },
                { disabled: false, classList: hiddenClass },
                { disabled: false, classList: visibleClass, tabIndex: 0 },
            ];
        },
    };
    const items = R.modal_focusables(overlay);
    assert.equal(items.length, 2, 'disabled and hidden elements are excluded');
});

test('browser scripts: version and release-notes modules load before their importers and belong to the offline shell', () => {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    // rummikub-release-notes.mjs imports rummikub-version.mjs (version
    // first). rummikub-modal.mjs imports both, rummikub-board-tour.mjs
    // imports modal (any_modal_open), and rummikub-ui.mjs imports modal and
    // release-notes — so each loads before its importers.
    const files = [
        'rummikub-version.mjs',
        'rummikub-release-notes.mjs',
        'rummikub-rules.mjs',
        'rummikub-engine.mjs',
        'rummikub-modal.mjs',
        'rummikub-board-tour.mjs',
        'rummikub-ui.mjs',
    ];
    let htmlPrevious = -1;
    let swPrevious = -1;
    files.forEach(file => {
        const htmlIndex = html.indexOf('<script type="module" src="' + file + '">');
        const swIndex = sw.indexOf("'./" + file + "'");
        assert.ok(htmlIndex > htmlPrevious, file + ' follows its browser dependencies');
        assert.ok(swIndex > swPrevious, file + ' follows its offline-shell dependencies');
        htmlPrevious = htmlIndex;
        swPrevious = swIndex;
    });
});

// ---------- Modal lifecycle (centralized) ----------

// DOM stub for the modal lifecycle tests: classList backed by a Set, focus
// recording, parent chains for the hidden check, and the element shape
// make_tile_element expects (attributes/listeners/tabIndex).
function makeModalDom() {
    const focused = [];
    function makeEl(id, hidden) {
        const classes = new Set(hidden ? ['hidden'] : []);
        const el = {
            id,
            attributes: {},
            children: [],
            listeners: {},
            className: '',
            textContent: '',
            title: '',
            tabIndex: 0,
            disabled: false,
            parentElement: null,
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
                contains: (c) => classes.has(c),
                toggle: (c, force) => { if (force) { classes.add(c); } else { classes.delete(c); } },
            },
            setAttribute(name, value) { this.attributes[name] = String(value); },
            getAttribute(name) { return this.attributes[name] === undefined ? null : this.attributes[name]; },
            addEventListener(type, listener) { this.listeners[type] = listener; },
            appendChild(child) { this.children.push(child); },
            focus: () => { focused.push(el); },
            querySelector: () => null,
            querySelectorAll: () => [],
        };
        return el;
    }
    const elements = {
        'release-notes-modal': makeEl('release-notes-modal', true),
        'release-notes-content': makeEl('release-notes-content', false),
        'btn-release-notes': makeEl('btn-release-notes', false),
        'new-game-modal': makeEl('new-game-modal', true),
        'main-content': makeEl('main-content', false),
    };
    // both overlays have a .modal card as the default focus target
    elements['release-notes-modal'].querySelector = () => makeEl('card', false);
    elements['new-game-modal'].querySelector = () => makeEl('card', false);
    const documentStub = {
        body: makeEl('body', false),
        activeElement: elements['btn-release-notes'],
        getElementById: (id) => elements[id] || null,
        createElement: (tag) => makeEl(tag, false),
        contains: () => true,
    };
    return { documentStub, elements, focused, makeEl };
}

// Swap in a stub document (and optional storage map) for the duration of fn.
function withModalDom(fn, store) {
    const previousDocument = globalThis.document;
    const previousStorage = globalThis.localStorage;
    const dom = makeModalDom();
    globalThis.document = dom.documentStub;
    if (store) {
        globalThis.localStorage = {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; },
        };
    }
    try {
        fn(dom);
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        globalThis.localStorage = previousStorage;
    }
}

test('modal: is_hidden detects the .hidden class on the element or an ancestor', () => {
    withModalDom((dom) => {
        const parent = dom.makeEl('parent', true);
        const child = dom.makeEl('child', false);
        child.parentElement = parent;
        assert.equal(R.is_hidden(child), true, 'a hidden ancestor hides the child');
        assert.equal(R.is_hidden(parent), true);
        assert.equal(R.is_hidden(dom.makeEl('visible', false)), false);
        assert.equal(R.is_hidden(null), false);
    });
});

test('modal: close restores focus to the opener when it is still visible', () => {
    withModalDom((dom) => {
        const opener = dom.makeEl('btn-new-game', false);
        dom.documentStub.activeElement = opener;
        const overlay = dom.elements['new-game-modal'];
        R.open_modal(overlay);
        assert.equal(overlay.classList.contains('hidden'), false, 'overlay shown');
        R.close_modal(overlay);
        assert.equal(overlay.classList.contains('hidden'), true, 'overlay hidden');
        assert.equal(dom.focused[dom.focused.length - 1], opener, 'focus returns to the visible opener');
    });
});

test('modal: opening locks the page scroll, closing unlocks it', () => {
    withModalDom((dom) => {
        const body = dom.documentStub.body;
        const overlay = dom.elements['new-game-modal'];
        assert.equal(body.classList.contains('modal-open'), false, 'no lock initially');
        R.open_modal(overlay);
        assert.equal(body.classList.contains('modal-open'), true, 'body scroll locked while open');
        R.close_modal(overlay);
        assert.equal(body.classList.contains('modal-open'), false, 'body scroll unlocked after close');
    });
});

test('modal: the scroll lock stays while any overlay remains open', () => {
    withModalDom((dom) => {
        const body = dom.documentStub.body;
        const notes = dom.elements['release-notes-modal'];
        const newGame = dom.elements['new-game-modal'];
        R.open_modal(notes);
        R.open_modal(newGame);
        R.close_modal(notes);
        assert.equal(body.classList.contains('modal-open'), true, 'still locked with one overlay open');
        R.close_modal(newGame);
        assert.equal(body.classList.contains('modal-open'), false, 'unlocked once the last overlay closes');
    });
});

test('release notes modal: open records the seen version, close turns the link neutral and refocuses it', () => {
    const store = {};
    withModalDom((dom) => {
        const link = dom.elements['btn-release-notes'];
        link.classList.add('has-news'); // unseen news: the link is orange
        // Nothing seen yet: every entry is newer than ''.
        const shown = R.open_release_notes_modal();
        assert.equal(shown.length, R.RELEASE_NOTES.length);
        assert.equal(store['rummikub-version-seen'], R.RELEASE_NOTES[0].version,
            'the newest shown version is recorded as seen');
        assert.equal(dom.elements['release-notes-modal'].classList.contains('hidden'), false, 'modal open');
        assert.equal(dom.focused[dom.focused.length - 1], dom.elements['release-notes-content'],
            'focus moves to the scrollable content');

        R.close_release_notes_modal();
        assert.equal(dom.elements['release-notes-modal'].classList.contains('hidden'), true, 'modal closed');
        assert.equal(link.classList.contains('has-news'), false, 'the link turns neutral once consulted');
        assert.equal(link.classList.contains('hidden'), false, 'the link is never hidden');
        assert.equal(dom.focused[dom.focused.length - 1], link,
            'focus returns to the still-visible link');
    }, store);
});

test('release notes modal: unseen versions get a "Nouveau" badge, the display-only fallback does not', () => {
    const store = {};
    withModalDom((dom) => {
        // Nothing seen yet: every shown entry is new and gets the badge.
        R.open_release_notes_modal();
        const content = dom.elements['release-notes-content'];
        assert.ok(content.children.length > 0, 'entries rendered');
        content.children.forEach((section) => {
            const heading = section.children[0];
            const badge = heading.children[0];
            assert.ok(badge, 'badge present on unseen version ' + heading.textContent);
            assert.equal(badge.className, 'release-notes-new');
            assert.equal(badge.textContent, 'Nouveau');
        });
    }, store);

    const storeSeen = { 'rummikub-version-seen': 'v999' };
    withModalDom((dom) => {
        // Everything seen: the fallback shows the latest notes, badge-free.
        R.open_release_notes_modal();
        const content = dom.elements['release-notes-content'];
        assert.equal(content.children.length, 1, 'fallback shows the latest entry only');
        assert.equal(content.children[0].children[0].children.length, 0,
            'no badge on the display-only fallback');
    }, storeSeen);
});

test('release notes modal: fallback notes are display-only and never move the seen marker back', () => {
    // A newer tab recorded a newer version: the fallback must not overwrite it.
    const store = { 'rummikub-version-seen': 'v999' };
    withModalDom((dom) => {
        const shown = R.open_release_notes_modal();
        assert.equal(shown.length, 1, 'the latest entry is displayed');
        assert.equal(shown[0].version, R.RELEASE_NOTES[0].version);
        assert.equal(dom.elements['release-notes-modal'].classList.contains('hidden'), false, 'modal opens');
        assert.equal(dom.elements['release-notes-content'].children.length, 1, 'one entry rendered');
        assert.equal(store['rummikub-version-seen'], 'v999', 'the seen marker is never moved backwards');
        R.close_release_notes_modal();
    }, store);
});

test('modal: Escape closes the open modal and consumes the event', () => {
    const store = {};
    withModalDom((dom) => {
        let prevented = 0;
        let stopped = 0;
        const event = {
            key: 'Escape',
            preventDefault: () => { prevented++; },
            stopImmediatePropagation: () => { stopped++; },
        };
        // No modal open: the handler leaves the event to other listeners
        // (the guided tour may still handle Escape).
        R.on_modal_keydown(event);
        assert.equal(prevented, 0);
        assert.equal(stopped, 0);

        dom.elements['btn-release-notes'].classList.add('has-news');
        R.open_release_notes_modal();
        R.on_modal_keydown(event);
        assert.equal(prevented, 1, 'Escape is consumed');
        assert.equal(stopped, 1, 'propagation stops so the tour never sees it');
        assert.equal(dom.elements['release-notes-modal'].classList.contains('hidden'), true, 'modal closed');
        assert.equal(dom.elements['btn-release-notes'].classList.contains('has-news'), false,
            'the release-notes close wrapper ran (link turned neutral)');
    }, store);
});

test('modal: Tab cycles focus inside the open modal', () => {
    withModalDom((dom) => {
        const content = dom.elements['release-notes-content'];
        const closeButton = dom.makeEl('btn-close-release-notes', false);
        dom.elements['release-notes-modal'].querySelectorAll = () => [content, closeButton];
        R.open_release_notes_modal(); // focus lands on the content (first item)
        let prevented = 0;
        const tab = (shiftKey) => ({ key: 'Tab', shiftKey, preventDefault: () => { prevented++; } });

        // Tab on the last item wraps to the first.
        dom.documentStub.activeElement = closeButton;
        R.on_modal_keydown(tab(false));
        assert.equal(prevented, 1);
        assert.equal(dom.focused[dom.focused.length - 1], content, 'Tab wraps last to first');

        // Shift+Tab on the first item wraps to the last.
        dom.documentStub.activeElement = content;
        R.on_modal_keydown(tab(true));
        assert.equal(dom.focused[dom.focused.length - 1], closeButton, 'Shift+Tab wraps first to last');

        // Other keys are ignored.
        const beforeEnter = prevented;
        R.on_modal_keydown({ key: 'Enter', preventDefault: () => { prevented++; } });
        assert.equal(prevented, beforeEnter, 'unrelated keys are not consumed');

        R.close_release_notes_modal();
    });
});

test('guided tour: Escape yields while a modal is open', () => {
    withModalDom((dom) => {
        setup({ rack: [T(1, 0, 1)], table: [] });
        const tile = R.getState().rack[0];
        assert.equal(R.board_tour_begin(), true);
        try {
            assert.equal(R.any_modal_open(), false, 'no modal before opening the notes');

            R.open_release_notes_modal();
            assert.equal(R.any_modal_open(), true, 'the notes modal is open over the tour');

            // In the browser the modal's capture-phase listener consumes
            // Escape first; even if the tour's bubble listener saw the
            // event, it must yield while a modal is open.
            let prevented = 0;
            let stopped = 0;
            R.on_board_tour_keydown({
                key: 'Escape',
                preventDefault: () => { prevented++; },
                stopImmediatePropagation: () => { stopped++; },
            });
            assert.equal(prevented, 0, 'the tour does not consume Escape under a modal');
            assert.equal(stopped, 0);
            assert.equal(R.make_tile_element(tile).tabIndex, -1, 'the tour is still active underneath');
        } finally {
            R.close_release_notes_modal();
            R.board_tour_restore();
        }
    });
});

test('release notes modal: the scrollable content is keyboard-focusable', () => {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const m = /<div id="release-notes-content"[^>]*>/.exec(html);
    assert.ok(m, 'the content div exists');
    assert.match(m[0], /tabindex="0"/, 'the scrollable content can take keyboard focus');
});

test('drag: drop point follows the hovering ghost on touch, the pointer on mouse', () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    function makeEl() {
        const classes = new Set();
        return {
            style: {},
            children: [],
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
                contains: (c) => classes.has(c),
            },
            setAttribute: () => {},
            appendChild(child) { this.children.push(child); },
            remove: () => {},
            offsetWidth: 120,
            offsetHeight: 60,
            getBoundingClientRect: function() {
                return {
                    left: parseFloat(this.style.left) || 0,
                    top: parseFloat(this.style.top) || 0,
                    width: this.offsetWidth,
                    height: this.offsetHeight,
                };
            },
        };
    }
    globalThis.document = {
        body: makeEl(),
        createElement: () => makeEl(),
        querySelectorAll: () => [],
    };
    globalThis.window = { innerWidth: 400 };
    try {
        setup({ rack: [T(1, 0, 1), T(2, 0, 2)], table: [] });
        R.set_tile_elements({}); // isolate from element caches of earlier tests
        const tile = R.getState().rack[0];
        const body = globalThis.document.body;

        // Touch drag: the ghost floats above the finger (top = 300 - 40 gap
        // - 60 height = 200, left = 100 - 120/2 = 40).
        R.on_tile_pointer_down({ button: 0, clientX: 100, clientY: 300, pointerType: 'touch' }, tile);
        R.start_drag_ghost({ clientX: 100, clientY: 300, pointerType: 'touch' });
        const p = R.drop_point({ clientX: 100, clientY: 300, pointerType: 'touch' });
        assert.equal(p.x, 100, 'ghost center stays horizontally on the contact point');
        assert.equal(p.y, 230, 'drop point is the ghost center, well above the finger (300)');
        R.cleanup_drag();
        R.on_pointer_cancel();

        // Mouse drag: the drop point is the pointer itself.
        R.on_tile_pointer_down({ button: 0, clientX: 50, clientY: 200, pointerType: 'mouse' }, tile);
        R.start_drag_ghost({ clientX: 50, clientY: 200, pointerType: 'mouse' });
        const m = R.drop_point({ clientX: 50, clientY: 200, pointerType: 'mouse' });
        assert.deepEqual(m, { x: 50, y: 200 }, 'mouse drop point is the pointer itself');
        R.cleanup_drag();
        R.on_pointer_cancel();

        // pointer-up at a position the last move never reached: the ghost is
        // repositioned first, so the drop point follows the final position.
        R.on_tile_pointer_down({ button: 0, clientX: 100, clientY: 300, pointerType: 'touch' }, tile);
        R.start_drag_ghost({ clientX: 100, clientY: 300, pointerType: 'touch' });
        R.move_drag_ghost({ clientX: 200, clientY: 320, pointerType: 'touch' });
        const p2 = R.drop_point({ clientX: 200, clientY: 320, pointerType: 'touch' });
        // ghost at left = 200 - 120/2 = 140, top = 320 - 40 gap - 60 = 220
        assert.deepEqual(p2, { x: 200, y: 250 }, 'drop point follows the final pointer position');
        R.cleanup_drag();
        R.on_pointer_cancel();
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        if (previousWindow === undefined) {
            delete globalThis.window;
        } else {
            globalThis.window = previousWindow;
        }
    }
});

test('drag: hovering a table tile highlights its whole group', () => {
    const previousDocument = globalThis.document;
    function makeEl() {
        const classes = new Set();
        return {
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
                contains: (c) => classes.has(c),
            },
        };
    }
    const tileEl = makeEl();
    const meldEl = makeEl();
    const hoverEl = { tileId: 'a', parentElement: null };
    globalThis.document = {
        querySelectorAll: () => [tileEl, meldEl],
        getElementById: () => null,
        elementFromPoint: () => hoverEl,
    };
    try {
        const meld = [T('a', 0, 1), T('b', 0, 2), T('c', 0, 3)];
        setup({ rack: [T('d', 0, 4)], table: [meld] });
        R.set_tile_elements({ a: tileEl });
        R.set_meld_elements({ 0: meldEl });
        const tileA = R.getState().table[0][0];
        R.set_tile_by_id({ a: tileA });

        // the target found under the hovering point carries the group array
        const target = R.drop_target_at(10, 10);
        assert.equal(target.type, 'before-tile');
        assert.equal(target.tile, tileA);
        assert.equal(target.meld, R.getState().table[0], 'the target carries the group array');

        R.highlight_drop_target(target);
        assert.equal(tileEl.classList.contains('drop-before'), true, 'insert bar on the tile');
        assert.equal(meldEl.classList.contains('drop-target'), true, 'the whole group is highlighted');

        R.clear_drop_highlights();
        assert.equal(tileEl.classList.contains('drop-before'), false);
        assert.equal(meldEl.classList.contains('drop-target'), false, 'highlights clear');
    } finally {
        R.set_tile_elements({});
        R.set_meld_elements({});
        R.set_tile_by_id({});
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
    }
});

test('hint status: valid pending pose with no further move suggests validating', () => {
    setup({ rack: [T(1, 0, 1), T(2, 0, 2), T(3, 0, 3)], table: [], initial_done: true });
    R.create_meld(R.getState().rack.slice()); // valid pending pose (run 1-2-3)
    assert.equal(R.has_pending_changes(), true);
    assert.equal(R.can_validate_now().ok, true);
    assert.equal(R.hint_status_message(null), R.NO_FURTHER_MOVE_MESSAGE);
    assert.match(R.hint_status_message(null), /Pas d'autre pose possible/);
});

test('status messages: no-move advice matches the situation (shared by hint and auto-play)', () => {
    // No pending changes, non-empty pool: draw advice.
    setup({ rack: [T(1, 0, 1)], table: [], pool: [T('p', 0, 9)] });
    assert.equal(R.hint_status_message(null), 'Aucune tuile jouable pour le moment : piochez.');

    // No pending changes, empty pool: the draw button reads "Fin de partie".
    setup({ rack: [T(1, 0, 1)], table: [], pool: [] });
    assert.match(R.hint_status_message(null), /Fin de partie/);

    // Valid pending pose: the shared no-further-move message.
    setup({ rack: [T(1, 0, 1), T(2, 0, 2), T(3, 0, 3)], table: [], initial_done: true });
    R.create_meld(R.getState().rack.slice());
    assert.equal(R.hint_status_message(null), R.NO_FURTHER_MOVE_MESSAGE);

    // Invalid pending pose: the validation reason, not draw advice.
    setup({ rack: [T('d', 0, 4)], table: [[T('a', 0, 1), T('b', 0, 2), T('c', 0, 3)]], initial_done: true });
    R.move_tiles_to_rack([R.getState().table[0][0]]);
    assert.equal(R.hint_status_message(null), R.can_validate_now().reason);
});

test('release notes header button: state and label follow the seen version', () => {
    const store = {};
    withModalDom((dom) => {
        const link = dom.elements['btn-release-notes'];
        R.update_notes_link();
        assert.equal(link.classList.contains('has-news'), true, 'unseen news: orange state');
        assert.equal(link.getAttribute('aria-label'), 'Nouveautés, non lues');
        store['rummikub-version-seen'] = R.RUMMIKUB_VERSION;
        R.update_notes_link();
        assert.equal(link.classList.contains('has-news'), false, 'consulted: neutral');
        assert.equal(link.getAttribute('aria-label'), 'Nouveautés');
    }, store);
});

test('persistence: the AI-round pending flag round-trips through the save', () => {
    const store = {};
    const previousStorage = globalThis.localStorage;
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    try {
        R.new_game();
        R.getState().ai_round_pending = true;
        R.save_game();
        R.getState().ai_round_pending = false; // simulate the reload wiping live state
        assert.equal(R.load_saved_game(), true);
        assert.equal(R.getState().ai_round_pending, true,
            'a reload mid-AI-round knows the round must resume');
    } finally {
        globalThis.localStorage = previousStorage;
    }
});

test('persistence: a non-boolean AI-round flag invalidates the save', () => {
    R.new_game();
    const payload = R.save_payload();
    payload.game.ai_round_pending = 'yes';
    assert.equal(R.restore_saved_payload(payload), false);
});

/* ---------- thermos review regressions (v14) ---------- */

test('normalize_meld: idempotent on every joker placement (regression)', () => {
    // mixed gap+start placements used to oscillate between two id orders,
    // flipping has_pending_changes() on no-op interactions
    const mixed1 = [J('j1'), J('j2'), T('t12', 0, 12)];
    R.normalize_meld(mixed1);
    const once1 = mixed1.map(t => t.id).join(',');
    R.normalize_meld(mixed1);
    assert.equal(mixed1.map(t => t.id).join(','), once1, '[J,J,12] stable');
    const mixed2 = [J('ja'), T('t11', 0, 11), J('jb'), T('t13', 0, 13)];
    R.normalize_meld(mixed2);
    const once2 = mixed2.map(t => t.id).join(',');
    R.normalize_meld(mixed2);
    assert.equal(mixed2.map(t => t.id).join(','), once2, '[J,11,J,13] stable');
    assert.equal(once2, 'ja,t11,jb,t13', 'original joker order kept');

    // exhaustive: every run shape x every 0-2 joker slot subset (including
    // placements that are not valid runs yet — pending positions)
    let checked = 0;
    for (let start = 1; start <= 11; start++) {
        for (let len = 3; len <= 6 && start + len - 1 <= 13; len++) {
            for (let mask = 0; mask < (1 << len); mask++) {
                let bits = 0;
                for (let i = 0; i < len; i++) { if (mask & (1 << i)) { bits++; } }
                if (bits > 2) { continue; }
                const meld = [];
                let n = start;
                for (let i = 0; i < len; i++) {
                    if (mask & (1 << i)) { meld.push(J('j' + i)); } else { meld.push(T('t' + i, 0, n++)); }
                }
                const before = meld.map(t => t.id).sort().join(',');
                R.normalize_meld(meld);
                const once = meld.map(t => t.id).join(',');
                R.normalize_meld(meld);
                assert.equal(meld.map(t => t.id).join(','), once, 'idempotent: ' + before);
                assert.equal(meld.map(t => t.id).sort().join(','), before, 'no tile loss: ' + before);
                checked++;
            }
        }
    }
    assert.ok(checked > 500, 'enumeration covered many shapes (' + checked + ')');
});

test('dump: occurrence suffixes round-trip duplicate tiles exactly (regression)', () => {
    // the human creates a four-13 meld from the rack while an identical
    // three-13 set is already on the table: token-only matching cannot tell
    // the copies apart and used to cross-assign turn_start, rejecting a
    // legal turn after a dump round-trip
    R.settings.mode = 'training';
    const s = setup({
        rack: [T(14, 0, 13), T(15, 1, 13), T(16, 2, 13), T(17, 3, 13), T(18, 0, 1)],
        table: [[T(11, 0, 13), T(12, 1, 13), T(13, 2, 13)]],
        pool: [],
        initial_done: false
    });
    R.create_meld([s.rack[0], s.rack[1], s.rack[2], s.rack[3]]);
    const text = R.dump_state();
    assert.ok(text.indexOf('start-rack: 13N#2 13R#2 13B#2 13O 1N') !== -1,
        'start-rack carries occurrence suffixes:\n' + text);
    assert.ok(text.indexOf('start-table: [13N#1 13R#1 13B#1]') !== -1,
        'start-table carries occurrence suffixes:\n' + text);
    assert.ok(R.load_dump(text), 'dump reloads');
    const r = R.getState();
    assert.deepEqual(r.turn_start.table[0].map(t => t.id), r.table[0].map(t => t.id),
        'start-table references the pre-existing meld tiles');
    assert.deepEqual(r.turn_start.rack.slice(0, 4).map(t => t.id), r.table[1].map(t => t.id),
        'start-rack references the tiles that formed the new meld');
    assert.equal(r.turn_start.rack[4].id, r.rack[0].id, 'start-rack keeps the rack tile');
    assert.equal(R.can_validate_now().ok, true,
        'the legal 52-point first pose still validates after the round-trip');
});

test('dump: diagnostic lines round-trip the v14 highlight state', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9), T('n2', 1, 9)],
        table: [
            [T('a', 0, 5), T('b', 0, 6), T('c', 0, 7)],
            [T('e', 1, 5), T('f', 2, 5), T('g', 3, 5)]
        ],
        pool: [T('p1', 3, 11)]
    });
    s.last_played = ['e', 'f'];
    s.last_moved = ['a'];
    R.move_tiles_to_meld([s.table[0][1]], s.table[1], null); // pending relocation of 'b'
    s.ai_round_pending = true;
    const text = R.dump_state();
    assert.ok(text.indexOf('\nplayed: 5R 5B') !== -1, 'played line:\n' + text);
    assert.ok(text.indexOf('\nmoved: 5N') !== -1, 'moved line:\n' + text);
    assert.ok(text.indexOf('\nmoved-pending: 6N') !== -1, 'moved-pending line:\n' + text);
    assert.ok(text.indexOf('\nai-round: 1') !== -1, 'ai-round line:\n' + text);
    assert.ok(R.load_dump(text), 'dump reloads');
    const r = R.getState();
    assert.deepEqual(r.last_played, [r.table[1][0].id, r.table[1][1].id],
        'played ids resolve to the reloaded live tiles');
    assert.deepEqual(r.last_moved, [r.table[0][0].id], 'moved id resolves');
    assert.deepEqual(r.moved_pending, [r.table[1][3].id], 'moved-pending id resolves');
    assert.equal(r.ai_round_pending, true, 'AI-round flag restored');
    assert.equal(r.move_stack.length, 1, 'pending position seeds one undo snapshot');
});

test('dump: a loaded pending position seeds one undo snapshot (no dead end)', () => {
    const dump = [
        'rummikub/1 mode=training diff=easy jokers=0 init=0 turn=5',
        'rack: 5N',
        'table: [1N 2N 3N 4N]',
        'pool: 6N 7N 8N',
        'start-rack: 4N 5N',
        'start-table: [1N 2N 3N]'
    ].join('\n');
    assert.ok(R.load_dump(dump));
    const s = R.getState();
    assert.ok(R.has_pending_changes(), 'pending position loaded');
    assert.equal(s.move_stack.length, 1, 'one seeded snapshot');
    // the loaded position is invalid (first pose modified a table group):
    // validate fails, but undo provides the escape and re-enables draw
    assert.equal(R.can_validate_now().ok, false);
    assert.ok(R.undo_last_move(), 'undo reverts the loaded moves');
    assert.equal(R.has_pending_changes(), false);
    assert.equal(s.move_stack.length, 0);
});

test('draw: an empty pool still clears the highlight windows', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9), T('n2', 1, 9), T('n3', 2, 9)],
        table: [[T('a', 0, 5), T('b', 0, 6), T('c', 0, 7)]],
        pool: []
    });
    s.last_played = ['a'];
    s.last_moved = ['b'];
    R.draw_tile();
    assert.equal(s.over, true, 'empty pool ends the game in training mode');
    assert.deepEqual(s.last_played, [], 'played window cleared');
    assert.deepEqual(s.last_moved, [], 'moved window cleared');
});

test('play highlights: a no-op rearrangement keeps the committed dots visible', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9)],
        table: [[T('a', 0, 5), T('b', 0, 6), T('c', 0, 7)]],
        initial_done: true
    });
    s.last_played = ['a'];
    // the input handlers push a snapshot before every mutation, even one
    // that leaves the position identical (reinsert before the same anchor)
    R.push_move_snapshot();
    assert.equal(s.move_stack.length, 1);
    assert.equal(R.has_pending_changes(), false, 'position unchanged');
    const ids = R.compute_play_highlight_ids();
    assert.ok(ids.last['a'], 'committed dot stays visible on a no-op move');
    assert.deepEqual(ids.pending, {}, 'no pending dot without changes');
});

test('play highlights: committed dots stay visible while AI execution is suspended', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('n1', 0, 9)],
        table: [[T('a', 0, 5), T('b', 0, 6), T('c', 0, 7)]],
        initial_done: true
    });
    s.last_played = ['a'];
    // simulate run_as mid-execution: a pending-looking position with saves
    // suspended must not hide the accumulating opponent dots
    R.move_tiles_to_meld([s.rack[0]], s.table[0], null);
    assert.equal(R.has_pending_changes(), true);
    R.set_save_suspended(true);
    try {
        const ids = R.compute_play_highlight_ids();
        assert.ok(ids.last['a'], 'committed dot visible during AI execution');
    } finally {
        R.set_save_suspended(false);
    }
});

test('tile aria label mirrors the highlight dots', () => {
    R.settings.mode = 'training';
    const s = setup({
        rack: [T('r1', 0, 9)],
        table: [[T('a', 0, 5), T('b', 0, 6), T('c', 0, 7)]]
    });
    R.set_play_highlight_ids({ pending: {}, last: { a: true }, pending_moved: {}, last_moved: { b: true } });
    try {
        assert.match(R.tile_aria_label(s.table[0][0]), /, jouée$/, 'played tile announced');
        assert.match(R.tile_aria_label(s.table[0][1]), /, déplacée$/, 'relocated tile announced');
        assert.doesNotMatch(R.tile_aria_label(s.table[0][2]), /jouée|déplacée/, 'plain tile unmarked');
        // played wins over moved, like the dots
        R.set_play_highlight_ids({ pending: {}, last: { a: true }, pending_moved: { a: true }, last_moved: {} });
        assert.match(R.tile_aria_label(s.table[0][0]), /, jouée$/);
        assert.doesNotMatch(R.tile_aria_label(s.table[0][0]), /déplacée/);
    } finally {
        R.set_play_highlight_ids({ pending: {}, last: {}, pending_moved: {}, last_moved: {} });
    }
});

test('bug report: repeated copy clicks cannot stick the feedback label', async () => {
    const previousDocument = globalThis.document;
    const navDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const elements = {};
    function makeElement() {
        return { textContent: '', children: [], appendChild(c) { this.children.push(c); } };
    }
    elements['bug-report-content'] = makeElement();
    elements['bug-report-content'].textContent = 'dump text';
    const btn = makeElement();
    btn.textContent = 'Copier';
    elements['btn-copy-bug-report'] = btn;
    globalThis.document = {
        getElementById: (id) => elements[id] || null,
        createElement: () => makeElement(),
        body: { appendChild() {} }
    };
    let resolveWrite = null;
    Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: () => new Promise((r) => { resolveWrite = r; }) } }
    });
    const flush = () => new Promise((r) => setImmediate(r));
    test.mock.timers.enable({ apis: ['setTimeout'] });
    try {
        R.copy_bug_report();
        resolveWrite();
        await flush();
        assert.equal(btn.textContent, 'Copié !', 'feedback shown on success');
        R.copy_bug_report(); // second click inside the feedback window
        resolveWrite();
        await flush();
        test.mock.timers.tick(1500);
        assert.equal(btn.textContent, 'Copier', 'label restored to the canonical label');
        test.mock.timers.tick(3000);
        assert.equal(btn.textContent, 'Copier', 'no timer leaves the label stuck');
    } finally {
        test.mock.timers.reset();
        if (previousDocument === undefined) { delete globalThis.document; } else { globalThis.document = previousDocument; }
        if (navDescriptor) { Object.defineProperty(globalThis, 'navigator', navDescriptor); } else { delete globalThis.navigator; }
    }
});
