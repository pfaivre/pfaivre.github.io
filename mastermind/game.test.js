// Unit tests for the Mastermind regular-game mode (game.js), run with gjs:
//   gjs mastermind/game.test.js        (from the repo root)
//   gjs game.test.js                   (from the mastermind/ directory)
//
// game.js is headless-safe (its UI boot only runs on game.html), so we load
// it — together with mastermind.js, which provides score_fast and friends —
// into a Function scope and export the game internals. No globals are
// touched, and the tests stub `render_game` and drive the model directly.

const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);

function readSource(name) {
    const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, name]));
    if (!ok) {
        throw new Error('cannot read ' + name + ' next to ' + scriptPath);
    }
    return byteArray.toString(bytes);
}

const M = new Function(readSource('../storage.js') + '\n' + readSource('../fx.js') + '\n' + readSource('mastermind.js') + '\n' + readSource('game.js') + '\n;return {' +
    'CODE_LENGTH, LETTERS, MAX_ROWS, score_fast, code_to_string, feedback_pegs,' +
    'random_code, new_game, can_place, place_color, remove_last_peg, remove_peg_at,' +
    'can_submit, submit_guess, remaining_rows, row_pegs,' +
    'get secret_code() { return secret_code; },' +
    'get guess_rows() { return guess_rows; },' +
    'get current_guess() { return current_guess; },' +
    'get game_phase() { return game_phase; },' +
    'set render_game(fn) { render_game = fn; }' +
    '};')();

/* ---------- tiny test harness ---------- */

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        passed++;
        print('ok   - ' + name);
    } catch (e) {
        failed++;
        print('FAIL - ' + name + ': ' + e.message);
    }
}

function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
        throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) +
            ', got ' + JSON.stringify(actual));
    }
}

function assertTrue(cond, msg) {
    if (!cond) {
        throw new Error(msg || 'assertion failed');
    }
}

function assertDeepEqual(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) {
        throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ', got ' + a);
    }
}

/* ---------- helpers ---------- */

function reset_game(secret) {
    M.render_game = function() {}; // no DOM in gjs: stub the re-render
    M.new_game(secret || [0, 1, 2, 3]);
}

function fill_current(indices) {
    for (const i of indices) {
        M.place_color(i);
    }
}

/* ---------- random_code / new_game ---------- */

test('random_code: CODE_LENGTH pegs, all valid color indices', () => {
    for (let n = 0; n < 50; n++) {
        const code = M.random_code();
        assertEqual(code.length, M.CODE_LENGTH);
        for (const c of code) {
            assertTrue(Number.isInteger(c) && c >= 0 && c < M.LETTERS.length,
                'invalid color index ' + c);
        }
    }
});

test('new_game: explicit secret is copied and the game starts fresh', () => {
    reset_game([5, 4, 3, 2]);
    assertDeepEqual(M.secret_code, [5, 4, 3, 2]);
    assertDeepEqual(M.guess_rows, []);
    assertDeepEqual(M.current_guess, []);
    assertEqual(M.game_phase, 'playing');
    assertEqual(M.remaining_rows(), M.MAX_ROWS);
});

test('new_game: mutating the secret argument afterwards does not leak in', () => {
    const secret = [0, 1, 2, 3];
    reset_game(secret);
    secret[0] = 5;
    assertEqual(M.secret_code[0], 0);
});

test('new_game: without a secret, a random valid code is chosen', () => {
    reset_game();
    // reset_game passes a default secret; call new_game bare instead
    M.new_game();
    assertEqual(M.secret_code.length, M.CODE_LENGTH);
    for (const c of M.secret_code) {
        assertTrue(c >= 0 && c < M.LETTERS.length);
    }
    assertEqual(M.game_phase, 'playing');
});

/* ---------- placing / removing pegs ---------- */

test('place_color: fills the active row up to CODE_LENGTH, then rejects', () => {
    reset_game();
    assertTrue(M.can_place());
    for (let i = 0; i < M.CODE_LENGTH; i++) {
        assertTrue(M.place_color(i), 'place ' + i);
    }
    assertDeepEqual(M.current_guess, [0, 1, 2, 3]);
    assertTrue(!M.can_place(), 'row full');
    assertTrue(!M.place_color(4), '5th peg rejected');
    assertEqual(M.current_guess.length, M.CODE_LENGTH);
});

test('place_color: invalid color indices are rejected without mutating', () => {
    reset_game();
    assertTrue(!M.place_color(-1));
    assertTrue(!M.place_color(M.LETTERS.length));
    assertDeepEqual(M.current_guess, []);
});

test('remove_last_peg: pops one peg, no-op when empty', () => {
    reset_game();
    assertTrue(!M.remove_last_peg(), 'empty row: no-op');
    fill_current([1, 2, 3]);
    assertTrue(M.remove_last_peg());
    assertDeepEqual(M.current_guess, [1, 2]);
    M.remove_last_peg();
    M.remove_last_peg();
    assertDeepEqual(M.current_guess, []);
    assertTrue(!M.remove_last_peg());
});

test('remove_peg_at: lifts the peg at the position and everything after it', () => {
    reset_game();
    fill_current([0, 1, 2, 3]);
    assertTrue(M.remove_peg_at(1));
    assertDeepEqual(M.current_guess, [0]);
    assertTrue(!M.remove_peg_at(3), 'out of range: no-op');
    assertDeepEqual(M.current_guess, [0]);
});

/* ---------- submit_guess / feedback ---------- */

test('submit_guess: rejected until the row is full, without side effects', () => {
    reset_game();
    assertTrue(!M.can_submit());
    assertEqual(M.submit_guess(), null);
    fill_current([0, 1, 2]);
    assertEqual(M.submit_guess(), null);
    assertEqual(M.guess_rows.length, 0);
    assertDeepEqual(M.current_guess, [0, 1, 2], 'row untouched');
});

test('submit_guess: winning guess scores 4 black and ends the game', () => {
    reset_game([0, 1, 2, 3]);
    fill_current([0, 1, 2, 3]);
    assertTrue(M.can_submit());
    const row = M.submit_guess();
    assertEqual(row.black, 4);
    assertEqual(row.white, 0);
    assertDeepEqual(row.code, [0, 1, 2, 3]);
    assertEqual(M.game_phase, 'won');
    assertDeepEqual(M.current_guess, [], 'active row cleared');
    assertTrue(!M.can_submit(), 'no more submits after winning');
    assertTrue(!M.place_color(0), 'no more pegs after winning');
    assertEqual(M.submit_guess(), null);
});

test('submit_guess: feedback matches score_fast against the secret', () => {
    reset_game([0, 1, 2, 3]);
    // [1,2,3,0] vs [0,1,2,3]: 0 black, 4 white
    fill_current([1, 2, 3, 0]);
    let row = M.submit_guess();
    assertEqual(row.black, 0);
    assertEqual(row.white, 4);
    assertEqual(M.game_phase, 'playing');
    // [0,0,1,2] vs [0,1,2,3]: 1 black, 2 white
    fill_current([0, 0, 1, 2]);
    row = M.submit_guess();
    assertEqual(row.black, 1);
    assertEqual(row.white, 2);
    assertEqual(M.guess_rows.length, 2);
    assertEqual(M.remaining_rows(), M.MAX_ROWS - 2);
});

test('submit_guess: the locked row is a copy, later edits do not leak into it', () => {
    reset_game([0, 1, 2, 3]);
    fill_current([1, 1, 1, 1]);
    M.submit_guess();
    fill_current([2, 2]);
    assertDeepEqual(M.guess_rows[0].code, [1, 1, 1, 1]);
});

test('submit_guess: the game is lost when the last row is used up', () => {
    reset_game([0, 0, 0, 0]);
    for (let n = 0; n < M.MAX_ROWS; n++) {
        assertEqual(M.game_phase, 'playing');
        fill_current([1, 1, 1, 1]); // scores 0 black, 0 white: never wins
        const row = M.submit_guess();
        assertEqual(row.black, 0);
        assertEqual(row.white, 0);
    }
    assertEqual(M.game_phase, 'lost');
    assertEqual(M.remaining_rows(), 0);
    assertTrue(!M.can_submit());
    assertTrue(!M.remove_last_peg(), 'no editing after losing');
});

test('feedback_pegs: black first, then white, padded to CODE_LENGTH slots', () => {
    assertDeepEqual(M.feedback_pegs(4, 0), ['black', 'black', 'black', 'black']);
    assertDeepEqual(M.feedback_pegs(0, 4), ['white', 'white', 'white', 'white']);
    assertDeepEqual(M.feedback_pegs(1, 2), ['black', 'white', 'white', 'empty']);
    assertDeepEqual(M.feedback_pegs(0, 0), ['empty', 'empty', 'empty', 'empty']);
    assertDeepEqual(M.feedback_pegs(2, 2), ['black', 'black', 'white', 'white']);
});

test('a full game: mixed feedbacks narrow down and the secret stays consistent', () => {
    const secret = [3, 1, 4, 0];
    reset_game(secret);
    const guesses = [[0, 1, 2, 3], [3, 3, 1, 1], [3, 1, 4, 0]];
    for (let n = 0; n < guesses.length; n++) {
        fill_current(guesses[n]);
        const row = M.submit_guess();
        const key = M.score_fast(secret, guesses[n]);
        assertEqual(row.black, Math.floor(key / 10), 'black for ' + guesses[n]);
        assertEqual(row.white, key % 10, 'white for ' + guesses[n]);
    }
    assertEqual(M.game_phase, 'won');
    assertEqual(M.guess_rows.length, 3);
});

/* ---------- row_pegs (the render mapping: which row shows which pegs) ---------- */

test('row_pegs: while placing, only the active row shows pegs, rows below stay empty', () => {
    reset_game([0, 1, 2, 3]);
    fill_current([1, 2]);
    assertDeepEqual(M.row_pegs(0), [1, 2], 'active row shows the placed pegs');
    for (let i = 1; i < M.MAX_ROWS; i++) {
        assertDeepEqual(M.row_pegs(i), [], 'row ' + i + ' below the active one stays empty');
    }
});

test('row_pegs: after a submit, the locked row keeps its code, the next row is the empty active one', () => {
    reset_game([0, 1, 2, 3]);
    fill_current([1, 1, 1, 1]);
    M.submit_guess();
    fill_current([2, 2, 2]);
    assertDeepEqual(M.row_pegs(0), [1, 1, 1, 1], 'locked row keeps its submitted code');
    assertDeepEqual(M.row_pegs(1), [2, 2, 2], 'new active row shows the newly placed pegs');
    for (let i = 2; i < M.MAX_ROWS; i++) {
        assertDeepEqual(M.row_pegs(i), [], 'row ' + i + ' stays empty');
    }
});

test('row_pegs: once the game is over, no row is active and the rows below stay empty', () => {
    reset_game([0, 1, 2, 3]);
    fill_current([0, 1, 2, 3]);
    M.submit_guess();
    assertEqual(M.game_phase, 'won');
    assertDeepEqual(M.row_pegs(0), [0, 1, 2, 3]);
    for (let i = 1; i < M.MAX_ROWS; i++) {
        assertDeepEqual(M.row_pegs(i), [], 'row ' + i + ' empty after game over');
    }
});

/* ---------- persistence (localStorage) ---------- */

function make_storage(initial) {
    const data = new Map(Object.entries(initial || {}));
    return {
        getItem: k => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => { data.set(k, String(v)); },
        removeItem: k => { data.delete(k); },
    };
}

// Load the game in a fresh module scope with a localStorage stub, like the
// page would after a reload.
function load_game_with_storage(storage) {
    return new Function('localStorage',
        readSource('../storage.js') + '\n' + readSource('../fx.js') + '\n' + readSource('mastermind.js') + '\n' + readSource('game.js') + '\n;return {' +
        'CODE_LENGTH, LETTERS, MAX_ROWS, GAME_STORAGE_KEY, new_game, place_color,' +
        'remove_last_peg, submit_guess, load_saved_game,' +
        'get secret_code() { return secret_code; },' +
        'get guess_rows() { return guess_rows; },' +
        'get current_guess() { return current_guess; },' +
        'get game_phase() { return game_phase; },' +
        'set render_game(fn) { render_game = fn; }' +
        '};')(storage);
}

test('persistence: validated rows are saved and restored after "reload"; unvalidated pegs are not', () => {
    const storage = make_storage();
    const G = load_game_with_storage(storage);
    G.render_game = function() {};
    G.new_game([0, 1, 2, 3]);
    G.place_color(4);
    G.place_color(5);
    // "reload" before any submit: the partial row is not kept
    const G2 = load_game_with_storage(storage);
    G2.render_game = function() {};
    assertTrue(G2.load_saved_game(), 'saved game restored');
    assertDeepEqual(G2.secret_code, [0, 1, 2, 3], 'secret restored');
    assertDeepEqual(G2.current_guess, [], 'unvalidated pegs are not persisted');
    assertDeepEqual(G2.guess_rows, [], 'no locked rows yet');
    // complete and submit the row, "reload" again: the locked row survives
    for (const i of [4, 5, 0, 1]) { G2.place_color(i); }
    G2.submit_guess();
    const G3 = load_game_with_storage(storage);
    G3.render_game = function() {};
    assertTrue(G3.load_saved_game(), 'restored after submit');
    assertEqual(G3.guess_rows.length, 1, 'locked row persisted');
    assertDeepEqual(G3.guess_rows[0].code, [4, 5, 0, 1], 'submitted code persisted');
    assertDeepEqual(G3.current_guess, [], 'active row reset after submit');
});

test('persistence: a won game is kept and restored, a lost game is dropped', () => {
    // won: the save stays and is resumed with the revealed board
    const storage = make_storage();
    const G = load_game_with_storage(storage);
    G.render_game = function() {};
    G.new_game([0, 1, 2, 3]);
    for (const i of [0, 1, 2, 3]) { G.place_color(i); }
    G.submit_guess(); // winning row
    assertEqual(G.game_phase, 'won');
    assertTrue(storage.getItem(G.GAME_STORAGE_KEY) !== null, 'won game stays saved');
    const G2 = load_game_with_storage(storage);
    G2.render_game = function() {};
    assertTrue(G2.load_saved_game(), 'won game restored');
    assertEqual(G2.game_phase, 'won', 'phase restored as won');
    assertDeepEqual(G2.secret_code, [0, 1, 2, 3], 'secret restored');
    assertEqual(G2.guess_rows.length, 1, 'winning row restored');
    // lost: the save is dropped, nothing to resume
    const storage2 = make_storage();
    const L = load_game_with_storage(storage2);
    L.render_game = function() {};
    L.new_game([0, 1, 2, 3]);
    for (let r = 0; r < L.MAX_ROWS; r++) {
        for (const i of [5, 5, 5, 5]) { L.place_color(i); }
        L.submit_guess();
    }
    assertEqual(L.game_phase, 'lost');
    assertEqual(storage2.getItem(L.GAME_STORAGE_KEY), null, 'lost game is dropped');
    const L2 = load_game_with_storage(storage2);
    L2.render_game = function() {};
    assertTrue(!L2.load_saved_game(), 'nothing to resume after a lost game');
});

test('persistence: malformed saved data is rejected', () => {
    const bads = [
        'garbage{',
        '{"secret":[0,1,2,3]}',
        '{"phase":"playing","secret":[0,1,2,9],"rows":[],"current":[]}',
        '{"phase":"won","secret":[0,1,2,3],"rows":[],"current":[]}',
        '{"phase":"playing","secret":[0,1,2,3],"rows":[{"code":[0,1,2,3],"black":9,"white":0}],"current":[]}',
        '{"phase":"playing","secret":[0,1,2,3],"rows":[],"current":[0,1,2,3,4]}',
    ];
    for (const bad of bads) {
        const storage = make_storage({ 'mastermind-game': bad });
        const G = load_game_with_storage(storage);
        G.render_game = function() {};
        assertTrue(!G.load_saved_game(), 'rejected: ' + bad);
    }
});

/* ---------- summary ---------- */

print('');
print(passed + ' passed, ' + failed + ' failed');
imports.system.exit(failed > 0 ? 1 : 0);
