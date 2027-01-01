// Command-level tests for the Sudoku UI handlers (sudoku-ui.mjs), headless.
// Run with: node --test sudoku/sudoku-ui.test.js   (from the repo root)
// Modules load through sudoku-test-helpers.js (mjsToClassic + new Function).
// The handlers are document-guarded, so they run without a DOM: render_board
// and announce are no-ops while the engine and UI state changes are real.
// These tests would have caught the fallback-hint crash (reading
// result.explanation on a digit-free fallback result).

const test = require('node:test');
const assert = require('node:assert/strict');
const helpers = require('./sudoku-test-helpers.js');
const { make_localStorage_stub, load_ui_modules, SIMPLE_PUZZLE } = helpers;

const localStorage_stub = make_localStorage_stub();
const M = load_ui_modules(localStorage_stub);
const reset_engine = () => helpers.reset_engine(M, localStorage_stub);
const load_puzzle = (puz, sol) => helpers.load_puzzle(M, puz, sol);
// Engine reset does not touch UI render state: clear it between tests.
function reset_all() {
    reset_engine();
    M.set_hint_info(null);
    M.set_conflict_set(new Set());
}

function sparse_grid() {
    M.grid = new Array(81).fill(0);
    M.given = new Array(81).fill(false);
}

test('ui: hint click on a stuck grid shows the fallback without crashing', () => {
    reset_all();
    load_puzzle(SIMPLE_PUZZLE);
    sparse_grid();
    M.place_value(0, 1); // one wrong digit, nothing provable
    M.on_hint_click();   // must not throw (regression: read result.explanation)
    assert.strictEqual(M.hint_info.type, 'fallback');
    assert.ok(M.hint_info.text.indexOf('hypothèse') !== -1);
});

test('ui: hint click on a fresh puzzle selects the technique target', () => {
    reset_all();
    load_puzzle(SIMPLE_PUZZLE);
    M.on_hint_click();
    assert.strictEqual(M.hint_info.type, 'technique');
    assert.strictEqual(M.hint_info.explanation.action, 'place');
    assert.strictEqual(M.selected, M.hint_info.explanation.target);
});

test('ui: hint click on a player-vs-player duplicate highlights without blame', () => {
    reset_all();
    load_puzzle(SIMPLE_PUZZLE);
    sparse_grid();
    M.place_value(0, 5);
    M.place_value(1, 5);
    M.on_hint_click();
    assert.strictEqual(M.hint_info.type, 'error');
    assert.strictEqual(M.hint_info.cell, -1);
    assert.deepStrictEqual(M.hint_info.cells, [0, 1]);
    assert.strictEqual(M.selected, -1); // no cell blamed, none selected
});

test('ui: clean check shows the message and finds no conflict', () => {
    reset_all();
    load_puzzle(SIMPLE_PUZZLE);
    M.on_check_click();
    assert.strictEqual(M.conflict_set.size, 0);
    assert.strictEqual(M.hint_info.type, 'check');
    assert.strictEqual(M.hint_info.text, 'Aucun conflit visible.');
});

test('ui: check with conflicts keeps the hint line untouched', () => {
    reset_all();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(3, 3); // duplicates the given 3 at cell 1
    M.on_check_click();
    assert.strictEqual(M.conflict_set.size, 2);
    assert.strictEqual(M.hint_info, null);
});

test('ui: clean check replaces an active hint message', () => {
    reset_all();
    load_puzzle(SIMPLE_PUZZLE);
    M.on_hint_click();
    assert.strictEqual(M.hint_info.type, 'technique');
    M.on_check_click();
    // The ghost derives from hint_info: replacing it removes the ghost.
    assert.strictEqual(M.hint_info.type, 'check');
});
