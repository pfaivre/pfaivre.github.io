// Unit tests for the teachable hints: finders, explanations, walker.
// Run with: node --test sudoku/sudoku-hints.test.js   (from the repo root)
// Modules load through sudoku-test-helpers.js (mjsToClassic + new Function).

const test = require('node:test');
const assert = require('node:assert/strict');
const helpers = require('./sudoku-test-helpers.js');
const { make_localStorage_stub, load_sudoku_modules, readSource,
    VALID_SOLUTION, SIMPLE_PUZZLE } = helpers;

const localStorage_stub = make_localStorage_stub();
const M = load_sudoku_modules(localStorage_stub);
// Bound helpers keep the original closure-style call signatures in tests.
const reset_engine = () => helpers.reset_engine(M, localStorage_stub);
const load_puzzle = (puz, sol) => helpers.load_puzzle(M, puz, sol);

/* ---------- teachable hints ---------- */

// Walk a puzzle using only the find_* explanations (placements applied to
// the board, eliminations to the candidates). Returns the solved board, or
// null when no finder applies before completion.
function walk_with_finders(puzzle) {
    const finders = [M.find_naked_single, M.find_hidden_single, M.find_locked_candidates,
        M.find_naked_pair, M.find_hidden_pair, M.find_x_wing];
    const work = puzzle.slice();
    let candidates = M.compute_all_candidates(work);
    for (let step = 0; step < 500; step++) {
        if (M.is_complete(work)) return work;
        let applied = false;
        for (const find of finders) {
            const expl = find(work, candidates);
            if (!expl) continue;
            // Well-formedness of every explanation produced.
            assert.ok(expl.cells.length > 0, 'explanation highlights cells');
            assert.ok(expl.digit >= 1 && expl.digit <= 9, 'digit in range');
            assert.ok(M.hint_text(expl).length > 0, 'explanation has French text');
            if (expl.action !== 'place') {
                assert.ok(expl.eliminated.length > 0, 'elimination names cells');
            }
            M.apply_explanation(work, candidates, expl);
            if (expl.action === 'place') {
                candidates = M.compute_all_candidates(work);
            }
            applied = true;
            break;
        }
        if (!applied) return null;
    }
    return null;
}

test('hint finders: solve generated puzzles with explanations only', () => {
    reset_engine();
    // Seeded generation keeps the test deterministic (ratings: 1, 3, 5).
    const seeds = { easy: 7, medium: 42, hard: 3 };
    for (const diff of ['easy', 'medium', 'hard']) {
        const gen = M.generate_puzzle(diff, M.make_rng(seeds[diff]));
        if (M.rate_difficulty(gen.puzzle) >= M.TECHNIQUE_BACKTRACKING) continue;
        const solved = walk_with_finders(gen.puzzle);
        assert.ok(solved, diff + ' puzzle solvable via explained steps');
        assert.deepStrictEqual(solved, gen.solution);
    }
});

test('hint finders: naked single explanation on a crafted board', () => {
    // Row 0 holds 1-8; cell 8 is the only cell with a single candidate (9).
    const board = new Array(81).fill(0);
    for (let c = 0; c < 8; c++) board[c] = c + 1;
    const candidates = M.compute_all_candidates(board);
    const expl = M.find_naked_single(board, candidates);
    assert.ok(expl);
    assert.strictEqual(expl.technique, M.TECHNIQUE_NAKED_SINGLE);
    assert.strictEqual(expl.action, 'place');
    assert.strictEqual(expl.target, 8);
    assert.strictEqual(expl.digit, 9);
    assert.deepStrictEqual(expl.cells, [8]);
    assert.ok(M.hint_text(expl).indexOf('Single nu') === 0);
});

test('hint finders: none apply on an empty grid', () => {
    const board = new Array(81).fill(0);
    const candidates = M.compute_all_candidates(board);
    assert.strictEqual(M.find_naked_single(board, candidates), null);
    assert.strictEqual(M.find_hidden_single(board, candidates), null);
    assert.strictEqual(M.find_locked_candidates(board, candidates), null);
    assert.strictEqual(M.find_naked_pair(board, candidates), null);
    assert.strictEqual(M.find_hidden_pair(board, candidates), null);
    assert.strictEqual(M.find_x_wing(board, candidates), null);
});

test('explain_hint: flags a duplicate of a given, naming the player cell', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    // Cell 1 (given) holds 3; place another 3 at cell 3 in the same row.
    // The player digit duplicates a given, so it is provably wrong.
    M.place_value(3, 3);
    const result = M.explain_hint();
    assert.strictEqual(result.type, 'error');
    assert.strictEqual(result.cell, 3);
    assert.deepStrictEqual(result.cells, [3]);
    assert.ok(result.text.indexOf('répète') !== -1);
});

test('explain_hint: highlights a player-vs-player duplicate without blame', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    // Two player-placed digits that duplicate each other, with no given
    // involved: the board proves they conflict, not which one is wrong.
    M.grid = new Array(81).fill(0);
    M.given = new Array(81).fill(false);
    M.place_value(0, 5);
    M.place_value(1, 5);
    const result = M.explain_hint();
    assert.strictEqual(result.type, 'error');
    assert.strictEqual(result.cell, -1);
    assert.deepStrictEqual(result.cells, [0, 1]);
    assert.ok(result.text.indexOf('ne permet pas de dire') !== -1);
});

test('hint_text: formats an X-Wing explanation in both modes', () => {
    // Cells spanning rows 1/3 and columns 1/3 (0-based rows 0/2, cols 0/2).
    const cells = [0, 2, 18, 20];
    const row_text = M.hint_text({ technique: M.TECHNIQUE_X_WING, digit: 5, cells: cells, mode: 'row' });
    assert.ok(row_text.indexOf('X-Wing') === 0);
    assert.ok(row_text.indexOf('lignes 1 et 3') !== -1);
    assert.ok(row_text.indexOf('colonnes 1 et 3') !== -1);
    assert.ok(row_text.indexOf('ces colonnes') !== -1);
    const col_text = M.hint_text({ technique: M.TECHNIQUE_X_WING, digit: 5, cells: cells, mode: 'col' });
    assert.ok(col_text.indexOf('ces lignes') !== -1);
});

test('explain_hint: flags an empty cell with zero candidates', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    // Row 0 holds 2-9 and column 0 holds 1: cell 0 has no candidate left.
    const bad = new Array(81).fill(0);
    for (let c = 1; c < 9; c++) bad[c] = c + 1;
    bad[9] = 1;
    M.grid = bad;
    M.given = new Array(81).fill(false);
    const result = M.explain_hint();
    assert.strictEqual(result.type, 'error');
    assert.strictEqual(result.cell, 0);
    assert.ok(result.text.indexOf('candidat') !== -1);
});

test('explain_hint: flags a logical impasse without naming a cell', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    // Cell 2 accepts {1, 2, 4} and the solution has 4: placing 1 is legal
    // (no duplicate) but the taught techniques derive an impasse.
    M.place_value(2, 1);
    const result = M.explain_hint();
    assert.strictEqual(result.type, 'error');
    assert.strictEqual(result.cell, -1);
    assert.ok(result.text.indexOf('impasse') !== -1);
});

test('explain_hint: stays silent on a wrong move nothing proves yet', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    // Sparse grid with one wrong player digit (the solution has 5 at
    // cell 0). No duplicate, no zero-candidate cell, and the techniques
    // get stuck: the hint must not reveal that the digit contradicts the
    // solution. This guards against reintroducing solution comparison.
    M.grid = new Array(81).fill(0);
    M.given = new Array(81).fill(false);
    M.place_value(0, 1);
    const result = M.explain_hint();
    assert.strictEqual(result.type, 'fallback');
    assert.strictEqual(result.text.indexOf('incorrect'), -1);
});

test('explain_hint: explains a placement technique on a fresh puzzle', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    const result = M.explain_hint();
    assert.strictEqual(result.type, 'technique');
    // Deterministic on SIMPLE_PUZZLE: naked single at row 5, column 5 (index 40).
    assert.strictEqual(result.explanation.technique, M.TECHNIQUE_NAKED_SINGLE);
    assert.strictEqual(result.explanation.action, 'place');
    assert.strictEqual(result.explanation.target, 40);
    assert.strictEqual(result.explanation.digit, 5);
    // Pure: the grid is untouched (the UI derives the ghost from the result).
    assert.strictEqual(M.grid[40], 0);
    assert.ok(result.text.indexOf('Single nu') === 0);
});

test('explain_hint: fallback reveals no digit when no technique applies', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    // Empty grid: no technique applies anywhere.
    M.grid = new Array(81).fill(0);
    M.given = new Array(81).fill(false);
    const result = M.explain_hint();
    assert.strictEqual(result.type, 'fallback');
    assert.strictEqual(result.index, undefined);
    assert.strictEqual(result.value, undefined);
    assert.ok(result.text.indexOf('hypothèse') !== -1);
});

test('explain_hint: returns null when hints are disabled', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.hints_enabled = false;
    assert.strictEqual(M.explain_hint(), null);
});
