// Unit tests for the Sudoku solver and generation: rating, digging, daily.
// Run with: node --test sudoku/sudoku-solver.test.js   (from the repo root)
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

/* ---------- count_solutions ---------- */

test('count_solutions: returns 1 for a valid complete solution', () => {
    assert.strictEqual(M.count_solutions(VALID_SOLUTION, 2), 1);
});

test('count_solutions: returns 1 for a puzzle with unique solution', () => {
    assert.strictEqual(M.count_solutions(SIMPLE_PUZZLE, 2), 1);
});

test('count_solutions: returns 2+ for an empty board (capped at limit)', () => {
    const empty = new Array(81).fill(0);
    assert.strictEqual(M.count_solutions(empty, 2), 2);
});

/* ---------- solve_board ---------- */

test('solve_board: solves a simple puzzle', () => {
    const board = SIMPLE_PUZZLE.slice();
    assert.strictEqual(M.solve_board(board), true);
    assert.deepStrictEqual(board, VALID_SOLUTION);
});

test('solve_board: returns false for unsolvable board', () => {
    const bad = new Array(81).fill(0);
    bad[0] = 1;
    bad[1] = 1; // impossible: two 1s in row 0
    assert.strictEqual(M.solve_board(bad), false);
});

/* ---------- generate_solution ---------- */

test('generate_solution: returns a valid complete solution', () => {
    const sol = M.generate_solution();
    assert.strictEqual(sol.length, 81);
    assert.strictEqual(M.is_valid_solution(sol), true);
});

test('generate_solution: generates different solutions on different calls', () => {
    const sol1 = M.generate_solution();
    const sol2 = M.generate_solution();
    // Extremely unlikely to be identical
    assert.notDeepStrictEqual(sol1, sol2);
});

/* ---------- shuffle ---------- */

test('shuffle: returns a permutation of the input', () => {
    const arr = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const result = M.shuffle(arr.slice());
    assert.strictEqual(result.length, 9);
    const sorted = result.slice().sort((a, b) => a - b);
    assert.deepStrictEqual(sorted, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

/* ---------- compute_candidates / popcount9 ---------- */

test('compute_candidates: empty board gives all 9 candidates', () => {
    const board = new Array(81).fill(0);
    const mask = M.compute_candidates(board, 0);
    assert.strictEqual(M.popcount9(mask), 9);
});

test('compute_candidates: filled cell gives 0', () => {
    const board = new Array(81).fill(0);
    board[0] = 5;
    assert.strictEqual(M.compute_candidates(board, 0), 0);
});

test('compute_candidates: excludes peer values', () => {
    const board = new Array(81).fill(0);
    board[0] = 5; // same row as index 1
    board[9] = 3; // same box as index 1 (top-left box)
    const mask = M.compute_candidates(board, 1);
    // Cell 1 peers with cell 0 (value 5, same row) and cell 9 (value 3, same box)
    assert.strictEqual(mask & (1 << 4), 0); // bit 4 = digit 5 excluded
    assert.strictEqual(mask & (1 << 2), 0); // bit 2 = digit 3 excluded
    assert.strictEqual(M.popcount9(mask), 7); // 9 - 2 = 7 candidates
});

test('popcount9: counts bits correctly', () => {
    assert.strictEqual(M.popcount9(0), 0);
    assert.strictEqual(M.popcount9(0x1FF), 9);
    assert.strictEqual(M.popcount9(0b101010101), 5);
    assert.strictEqual(M.popcount9(1), 1);
});

/* ---------- logical_solve / rate_difficulty ---------- */

test('logical_solve: solves a complete board trivially', () => {
    const result = M.logical_solve(VALID_SOLUTION);
    assert.strictEqual(result.solved, true);
    assert.strictEqual(result.contradiction, false);
    assert.strictEqual(result.hardest_technique, M.TECHNIQUE_NONE);
});

test('logical_solve: solves an easy puzzle with singles only', () => {
    // SIMPLE_PUZZLE should be solvable with naked/hidden singles
    const result = M.logical_solve(SIMPLE_PUZZLE);
    assert.strictEqual(result.solved, true);
    assert.strictEqual(result.contradiction, false);
    assert.ok(result.hardest_technique <= M.TECHNIQUE_HIDDEN_SINGLE,
        'expected singles-only, got technique ' + result.hardest_technique);
});

test('rate_difficulty: complete board rates as TECHNIQUE_NONE', () => {
    assert.strictEqual(M.rate_difficulty(VALID_SOLUTION), M.TECHNIQUE_NONE);
});

test('rate_difficulty: easy puzzle rates at or below hidden single', () => {
    const rating = M.rate_difficulty(SIMPLE_PUZZLE);
    assert.ok(rating <= M.TECHNIQUE_HIDDEN_SINGLE,
        'expected <= HIDDEN_SINGLE, got ' + rating);
});

test('rate_difficulty: empty board requires backtracking', () => {
    const empty = new Array(81).fill(0);
    const rating = M.rate_difficulty(empty);
    assert.strictEqual(rating, M.TECHNIQUE_BACKTRACKING);
});

test('logical_solve: detects contradiction (zero candidates)', () => {
    const bad = new Array(81).fill(0);
    // Fill row 0 with 1-9 except position 0, then make position 0 impossible
    for (let c = 1; c < 9; c++) bad[c] = c + 1; // 2,3,4,5,6,7,8,9
    // Now cell 0 can only be 1, but put 1 in column 0
    bad[9] = 1;
    // Cell 0 now has zero candidates (row has 2-9, col has 1)
    const result = M.logical_solve(bad);
    assert.strictEqual(result.solved, false);
    assert.strictEqual(result.contradiction, true);
});

test('logical_solve: stuck is not a contradiction', () => {
    // An empty board solves nothing and contradicts nothing: the solver is
    // simply stuck (no technique applies), which must not be reported as a
    // provable contradiction.
    const empty = new Array(81).fill(0);
    const result = M.logical_solve(empty);
    assert.strictEqual(result.solved, false);
    assert.strictEqual(result.contradiction, false);
});

/* ---------- generate_puzzle (technique-based) ---------- */

test('generate_puzzle: easy puzzle rates within easy tier', () => {
    const gen = M.generate_puzzle('easy');
    assert.strictEqual(gen.puzzle.length, 81);
    assert.strictEqual(gen.solution.length, 81);
    assert.strictEqual(M.is_valid_solution(gen.solution), true);
    const rating = M.rate_difficulty(gen.puzzle);
    assert.ok(rating >= M.DIFFICULTIES.easy.min_technique,
        'rating ' + rating + ' below min ' + M.DIFFICULTIES.easy.min_technique);
    assert.ok(rating <= M.DIFFICULTIES.easy.max_technique,
        'rating ' + rating + ' above max ' + M.DIFFICULTIES.easy.max_technique);
}, { timeout: 30000 });

test('generate_puzzle: medium puzzle rates within medium tier', () => {
    const gen = M.generate_puzzle('medium');
    const rating = M.rate_difficulty(gen.puzzle);
    assert.ok(rating >= M.DIFFICULTIES.medium.min_technique,
        'rating ' + rating + ' below min ' + M.DIFFICULTIES.medium.min_technique);
    assert.ok(rating <= M.DIFFICULTIES.medium.max_technique,
        'rating ' + rating + ' above max ' + M.DIFFICULTIES.medium.max_technique);
}, { timeout: 30000 });

test('generate_puzzle: hard puzzle rates within hard tier', () => {
    const gen = M.generate_puzzle('hard');
    const rating = M.rate_difficulty(gen.puzzle);
    assert.ok(rating >= M.DIFFICULTIES.hard.min_technique,
        'rating ' + rating + ' below min ' + M.DIFFICULTIES.hard.min_technique);
    assert.ok(rating <= M.DIFFICULTIES.hard.max_technique,
        'rating ' + rating + ' above max ' + M.DIFFICULTIES.hard.max_technique);
}, { timeout: 30000 });

test('generate_puzzle: puzzle has unique solution matching generated solution', () => {
    const gen = M.generate_puzzle('medium');
    assert.strictEqual(M.count_solutions(gen.puzzle, 2), 1);
    const solved = gen.puzzle.slice();
    M.solve_board(solved);
    assert.deepStrictEqual(solved, gen.solution);
}, { timeout: 30000 });

test('generate_puzzle: puzzle cells are a subset of solution', () => {
    const gen = M.generate_puzzle('easy');
    for (let i = 0; i < 81; i++) {
        if (gen.puzzle[i] !== 0) {
            assert.strictEqual(gen.puzzle[i], gen.solution[i]);
        }
    }
}, { timeout: 30000 });

test('generate_puzzle: defaults to medium for unknown difficulty', () => {
    const gen = M.generate_puzzle('nonexistent');
    const rating = M.rate_difficulty(gen.puzzle);
    assert.ok(rating >= M.DIFFICULTIES.medium.min_technique);
    assert.ok(rating <= M.DIFFICULTIES.medium.max_technique);
}, { timeout: 30000 });

/* ---------- daily challenge ---------- */

test('daily: same date always yields the same puzzle', () => {
    reset_engine();
    M.new_daily_game('2027-01-14');
    const first_puzzle = M.puzzle.slice();
    const first_solution = M.solution.slice();
    assert.strictEqual(M.daily_date, '2027-01-14');
    assert.strictEqual(M.difficulty, 'easy');
    M.new_daily_game('2027-01-14');
    assert.deepStrictEqual(M.puzzle, first_puzzle);
    assert.deepStrictEqual(M.solution, first_solution);
});

test('daily: different dates yield different puzzles', () => {
    reset_engine();
    M.new_daily_game('2027-01-14');
    const first = M.puzzle.slice();
    M.new_daily_game('2027-01-17');
    assert.notDeepStrictEqual(M.puzzle, first);
});

test('daily: difficulty rotates daily through the three tiers', () => {
    assert.strictEqual(M.daily_difficulty('2027-01-14'), 'easy');
    assert.strictEqual(M.daily_difficulty('2027-01-15'), 'medium');
    assert.strictEqual(M.daily_difficulty('2027-01-16'), 'hard');
    assert.strictEqual(M.daily_difficulty('2027-01-17'), 'easy');
});

test('daily: seeded generation is deterministic', () => {
    const a = M.generate_puzzle('easy', M.make_rng(42));
    const b = M.generate_puzzle('easy', M.make_rng(42));
    assert.deepStrictEqual(a.puzzle, b.puzzle);
    assert.deepStrictEqual(a.solution, b.solution);
});

test('daily: hints are disabled on the daily challenge', () => {
    reset_engine();
    M.new_daily_game('2027-01-14');
    assert.strictEqual(M.hints_enabled, false);
    assert.strictEqual(M.explain_hint(), null);
    // Persisted: a reload keeps hints off.
    M.puzzle = null;
    M.solution = null;
    M.grid = null;
    M.given = null;
    M.history = [];
    M.redo_stack = [];
    M.phase = 'playing';
    M.hints_enabled = true;
    assert.strictEqual(M.restore_game(), true);
    assert.strictEqual(M.hints_enabled, false);
});

test('daily: new_game clears the daily date', () => {
    reset_engine();
    M.new_daily_game('2027-01-14');
    assert.strictEqual(M.daily_date, '2027-01-14');
    M.new_game('easy');
    assert.strictEqual(M.daily_date, null);
});

test('daily: persists and restores the daily date', () => {
    reset_engine();
    M.new_daily_game('2027-01-14');
    // Simulate reload.
    M.puzzle = null;
    M.solution = null;
    M.grid = null;
    M.given = null;
    M.history = [];
    M.redo_stack = [];
    M.phase = 'playing';
    M.daily_date = null;
    assert.strictEqual(M.restore_game(), true);
    assert.strictEqual(M.daily_date, '2027-01-14');
});

test('persistence: rejects an invalid daily date', () => {
    reset_engine();
    M.new_game('easy');
    const saved = JSON.parse(localStorage_stub.getItem(M.GAME_STORAGE_KEY));
    saved.daily_date = 'not-a-date';
    localStorage_stub.setItem(M.GAME_STORAGE_KEY, JSON.stringify(saved));
    assert.strictEqual(M.restore_game(), false);
});

test('date_string: formats a Date as YYYY-MM-DD in local time', () => {
    assert.strictEqual(M.date_string(new Date(2027, 0, 5)), '2027-01-05');
    assert.strictEqual(M.date_string(new Date(2027, 11, 31)), '2027-12-31');
});
