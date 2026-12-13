// Unit tests for the Mastermind solver logic, run with gjs:
//   gjs mastermind/mastermind.test.js        (from the repo root)
//   gjs mastermind.test.js                   (from the mastermind/ directory)
//
// mastermind.js is headless-safe (its UI boot only runs when `document`
// exists), so we load it into a Function scope and export its internals —
// no globals are touched, and the tests can stub `render` and drive the
// input model (`input_text`, `solutions_blocked`) directly.

const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'mastermind.js']));
if (!ok) {
    throw new Error('cannot read mastermind.js next to ' + scriptPath);
}
const src = byteArray.toString(bytes);
// storage.js is loaded before mastermind.js on the page; mirror that here
const [okFx, fxBytes] = GLib.file_get_contents(GLib.build_filenamev([dir, '..', 'storage.js']));
if (!okFx) {
    throw new Error('cannot read ../storage.js next to ' + scriptPath);
}
const storageSrc = byteArray.toString(fxBytes);

const M = new Function(storageSrc + '\n' + src + '\n;return {' +
    'CODE_LENGTH, LETTERS, COLOR_HEX, SHOW_SOLUTIONS,' +
    'score_fast, code_to_string, parse_input, compute_possible, build_all_codes,' +
    'minimax_worst, rank_solutions, key_text_color,' +
    'can_insert, insert_text, keypad_backspace,' +
    'get input_text() { return input_text; }, set input_text(v) { input_text = v; },' +
    'get solutions_blocked() { return solutions_blocked; }, set solutions_blocked(v) { solutions_blocked = v; },' +
    'set render(fn) { render = fn; }' +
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

/* ---------- score_fast ---------- */

test('score_fast: identical codes score 40 (4 black)', () => {
    assertEqual(M.score_fast([0, 1, 2, 3], [0, 1, 2, 3]), 40);
});

test('score_fast: same colors, all misplaced -> 4 white', () => {
    assertEqual(M.score_fast([0, 1, 2, 3], [1, 2, 3, 0]), 4);
});

test('score_fast: mixed black/white', () => {
    // [0,1,2,3] vs [0,0,1,2]: 1 black (pos 0), 2 white (colors 1 and 2) -> 12
    assertEqual(M.score_fast([0, 1, 2, 3], [0, 0, 1, 2]), 12);
});

test('score_fast: duplicate colors are counted per copy', () => {
    // [0,0,1,1] vs [0,1,0,1]: 2 black, 2 white -> 22
    assertEqual(M.score_fast([0, 0, 1, 1], [0, 1, 0, 1]), 22);
});

/* ---------- code_to_string ---------- */

test('code_to_string maps indices to letters', () => {
    assertEqual(M.code_to_string([0, 5, 2, 3]), 'AFCD');
});

/* ---------- parse_input ---------- */

test('parse_input: two valid lines', () => {
    const p = M.parse_input('ABCD12\nEEFF01');
    assertEqual(p.tries.length, 2);
    assertDeepEqual(p.tries[0], { code: [0, 1, 2, 3], key: 12 });
    assertDeepEqual(p.tries[1], { code: [4, 4, 5, 5], key: 1 });
    assertDeepEqual(p.invalid, []);
});

test('parse_input: lowercase and surrounding spaces are accepted', () => {
    const p = M.parse_input('  abcd12 ');
    assertEqual(p.tries.length, 1);
    assertDeepEqual(p.tries[0].code, [0, 1, 2, 3]);
    assertEqual(p.tries[0].key, 12);
});

test('parse_input: malformed lines are collected as invalid, empty lines skipped', () => {
    const p = M.parse_input('ABCD12\n\nABC12\nABCD\nABCD123\nEEFF01\n');
    assertEqual(p.tries.length, 2);
    assertDeepEqual(p.invalid, ['ABC12', 'ABCD', 'ABCD123']);
});

/* ---------- compute_possible ---------- */

test('compute_possible: no tries -> all 1296 codes', () => {
    assertEqual(M.compute_possible([]).length, 1296);
});

test('compute_possible: a 4-black try leaves exactly that code', () => {
    const tries = M.parse_input('AAAA40').tries;
    const possible = M.compute_possible(tries);
    assertEqual(possible.length, 1);
    assertEqual(M.code_to_string(possible[0]), 'AAAA');
});

test('compute_possible: every remaining code matches every try', () => {
    // Build consistent tries from a hidden code so the set is non-empty
    const hidden = [0, 2, 1, 3];
    const g1 = [0, 1, 2, 3];
    const k1 = M.score_fast(hidden, g1);
    const line = M.code_to_string(g1) + String(Math.floor(k1 / 10)) + String(k1 % 10);
    const tries = M.parse_input(line).tries;
    const possible = M.compute_possible(tries);
    assertTrue(possible.length > 0 && possible.length < 1296, 'narrowed but not empty');
    assertTrue(possible.some(c => M.code_to_string(c) === M.code_to_string(hidden)),
        'the hidden code must remain possible');
    for (const c of possible) {
        for (const t of tries) {
            assertEqual(M.score_fast(c, t.code), t.key, 'candidate ' + M.code_to_string(c));
        }
    }
});

/* ---------- minimax_worst / rank_solutions ---------- */

test('rank_solutions: the full 1296-code set is ranked; optimal opening leaves at most 256', () => {
    const ranked = M.rank_solutions(M.build_all_codes());
    assertEqual(ranked.length, 1296);
    assertTrue(ranked.every(r => r.worst !== null), 'every candidate is ranked, even the full set');
    assertEqual(ranked[0].worst, 256, 'optimal opening worst case');
    assertDeepEqual(ranked[0].code, [0, 0, 1, 1], 'AABB first (Knuth opening, up to color permutation)');
    for (let i = 1; i < ranked.length; i++) {
        assertTrue(ranked[i - 1].worst <= ranked[i].worst, 'sorted by worst ascending');
    }
});

test('rank_solutions: a unique candidate gets worst = 1', () => {
    const ranked = M.rank_solutions(M.compute_possible(M.parse_input('AAAA40').tries));
    assertEqual(ranked.length, 1);
    assertEqual(ranked[0].worst, 1);
});

test('rank_solutions: small sets are ranked by ascending worst case', () => {
    // AAAB30 (3 black, 0 white vs [0,0,0,1]) -> 20 codes: [0,0,0,x], [0,0,y,1],
    // [0,y,0,1], [x,0,0,1] with the free color != the guess's color there
    const tries = M.parse_input('AAAB30').tries;
    const possible = M.compute_possible(tries);
    assertEqual(possible.length, 20);
    const ranked = M.rank_solutions(possible);
    assertTrue(ranked.every(r => r.worst !== null), 'ranking computed below the threshold');
    for (let i = 1; i < ranked.length; i++) {
        assertTrue(ranked[i - 1].worst <= ranked[i].worst, 'sorted by worst ascending');
    }
});

/* ---------- key_text_color ---------- */

test('key_text_color: dark text only on very light colors', () => {
    assertEqual(M.key_text_color('#FFFFFF'), '#1a1a1a');
    assertEqual(M.key_text_color('#3FA64A'), '#ffffff');
    assertEqual(M.key_text_color('#E0B000'), '#ffffff'); // luminance 170 < 200
});

/* ---------- input model (render stubbed out) ---------- */

function reset_input() {
    M.render = function() {}; // no DOM in gjs: stub the re-render
    M.input_text = '';
    M.solutions_blocked = false;
}

test('insert_text: appends letters, rejects a digit in a letter slot without mutating', () => {
    reset_input();
    assertTrue(M.can_insert('A'));
    M.insert_text('A');
    assertEqual(M.input_text, 'A');
    assertTrue(!M.can_insert('1'), 'digit not allowed before 4 letters');
    M.insert_text('1');
    assertEqual(M.input_text, 'A', 'rejected input must not change the model');
});

test('insert_text: completing a try auto-starts the next line', () => {
    reset_input();
    for (const ch of 'ABCD12') {
        M.insert_text(ch);
    }
    assertEqual(M.input_text, 'ABCD12\n');
    assertTrue(M.can_insert('E'), 'a fresh line accepts letters again');
    M.insert_text('E');
    assertEqual(M.input_text, 'ABCD12\nE');
});

test('insert_text: a letter is rejected in a digit slot', () => {
    reset_input();
    for (const ch of 'ABCD') {
        M.insert_text(ch);
    }
    assertTrue(!M.can_insert('A'), 'no 5th letter');
    assertTrue(M.can_insert('2'), 'digit allowed in slot 4');
    M.insert_text('2');
    assertEqual(M.input_text, 'ABCD2');
});

test('can_insert: digits above CODE_LENGTH are rejected everywhere', () => {
    reset_input();
    assertTrue(!M.can_insert('5'), 'no digit above CODE_LENGTH in a letter slot');
    for (const ch of 'ABCD') {
        M.insert_text(ch);
    }
    assertTrue(!M.can_insert('5'), 'no peg count above CODE_LENGTH in a digit slot');
    M.insert_text('5');
    assertEqual(M.input_text, 'ABCD', 'rejected digit must not change the model');
    assertTrue(M.can_insert('4'), 'CODE_LENGTH itself stays allowed');
});

test('keypad_backspace: one press removes exactly one character', () => {
    reset_input();
    for (const ch of 'ABCD12') {
        M.insert_text(ch);
    }
    assertEqual(M.input_text, 'ABCD12\n');
    M.keypad_backspace();
    assertEqual(M.input_text, 'ABCD12', 'the auto-newline gets its own press');
    for (const expected of ['ABCD1', 'ABCD', 'ABC', 'AB', 'A', '']) {
        M.keypad_backspace();
        assertEqual(M.input_text, expected);
    }
    M.keypad_backspace();
    assertEqual(M.input_text, '', 'backspace on empty input is a no-op');
});

test('backspacing over the auto-newline: the next letter starts a fresh try', () => {
    reset_input();
    for (const ch of 'ABCD12') {
        M.insert_text(ch);
    }
    M.keypad_backspace();
    assertEqual(M.input_text, 'ABCD12');
    assertTrue(M.can_insert('E'), 'a complete line without its newline accepts a new try');
    M.insert_text('E');
    assertEqual(M.input_text, 'ABCD12\nE');
});

test('keypad_backspace: partially deleting a line keeps new input on that line', () => {
    reset_input();
    for (const ch of 'ABCD12EEFF01') { // no manual newline: auto-advance adds it
        M.insert_text(ch);
    }
    assertEqual(M.input_text, 'ABCD12\nEEFF01\n');
    M.keypad_backspace();
    M.keypad_backspace();
    assertEqual(M.input_text, 'ABCD12\nEEFF0');
    M.insert_text('2');
    assertEqual(M.input_text, 'ABCD12\nEEFF02\n', 'new input joins the partially deleted line');
});

test('input is blocked when at most one solution remains, backspace still works', () => {
    reset_input();
    for (const ch of 'ABCD12') {
        M.insert_text(ch);
    }
    M.solutions_blocked = true;
    assertTrue(!M.can_insert('E'));
    M.insert_text('E');
    assertEqual(M.input_text, 'ABCD12\n', 'blocked input changes nothing');
    M.keypad_backspace();
    assertEqual(M.input_text, 'ABCD12', 'backspace is never blocked');
    M.keypad_backspace();
    assertEqual(M.input_text, 'ABCD1');
    M.solutions_blocked = false;
    assertTrue(M.can_insert('2'));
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

// Load the solver in a fresh module scope with a localStorage stub, like
// the page would after a reload.
function load_solver_with_storage(storage) {
    return new Function('localStorage', storageSrc + '\n' + src + '\n;return {' +
        'CODE_LENGTH, LETTERS, SOLVER_STORAGE_KEY, can_insert, insert_text, keypad_backspace,' +
        'clear_input, load_saved_solver, completed_tries_text,' +
        'get input_text() { return input_text; }, set input_text(v) { input_text = v; },' +
        'set render(fn) { render = fn; }' +
        '};')(storage);
}

test('persistence: completed tries are saved on completion, not per keystroke, and restored on load', () => {
    const storage = make_storage();
    const S = load_solver_with_storage(storage);
    S.render = function() {};
    for (const ch of 'ABC') { S.insert_text(ch); }
    assertEqual(storage.getItem(S.SOLVER_STORAGE_KEY), null, 'no write while a try is in progress');
    S.insert_text('D');
    S.insert_text('1');
    S.insert_text('2'); // completes ABCD12 -> automatic newline
    assertEqual(storage.getItem(S.SOLVER_STORAGE_KEY), 'ABCD12\n', 'saved when the try completes');
    // "reload": a fresh module instance over the same storage
    const S2 = load_solver_with_storage(storage);
    S2.render = function() {};
    assertTrue(S2.load_saved_solver(), 'saved tries restored');
    assertEqual(S2.input_text, 'ABCD12\n', 'history restored');
});

test('persistence: backspace over a line boundary updates the saved tries, in-line backspace does not', () => {
    const storage = make_storage({ 'mastermind-solver': 'ABCD12\nEEFF01\n' });
    const S = load_solver_with_storage(storage);
    S.render = function() {};
    assertTrue(S.load_saved_solver());
    assertEqual(S.input_text, 'ABCD12\nEEFF01\n');
    S.keypad_backspace(); // removes the trailing newline
    assertEqual(storage.getItem(S.SOLVER_STORAGE_KEY), 'ABCD12\n', 'history shrunk by the removed line');
    S.keypad_backspace(); // removes a digit from the now-active line
    assertEqual(storage.getItem(S.SOLVER_STORAGE_KEY), 'ABCD12\n', 'in-line backspace does not write');
});

test('persistence: malformed saved tries are rejected', () => {
    const bads = ['ABCD12', 'ABCD12\nXX\n', 'ABCD99\n', 'ABCD12\nEEFF01', 'ABC12\n', 'ABCDE12\n'];
    for (const bad of bads) {
        const storage = make_storage({ 'mastermind-solver': bad });
        const S = load_solver_with_storage(storage);
        S.render = function() {};
        assertTrue(!S.load_saved_solver(), 'rejected: ' + JSON.stringify(bad));
        assertEqual(S.input_text, '', 'input stays empty');
    }
});

test('persistence: clear_input empties the input and drops the saved tries', () => {
    const storage = make_storage();
    const S = load_solver_with_storage(storage);
    S.render = function() {};
    for (const ch of 'ABCD12') { S.insert_text(ch); }
    assertEqual(storage.getItem(S.SOLVER_STORAGE_KEY), 'ABCD12\n', 'try saved');
    S.clear_input();
    assertEqual(S.input_text, '', 'input emptied');
    assertEqual(storage.getItem(S.SOLVER_STORAGE_KEY), null, 'saved history dropped');
    const S2 = load_solver_with_storage(storage);
    S2.render = function() {};
    assertTrue(!S2.load_saved_solver(), 'nothing restored after a clear');
});

/* ---------- summary ---------- */

print('');
print(passed + ' passed, ' + failed + ' failed');
imports.system.exit(failed > 0 ? 1 : 0);
