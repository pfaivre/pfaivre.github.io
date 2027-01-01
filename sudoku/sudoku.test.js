// Unit tests for the Sudoku game engine (sudoku-engine.mjs), run with Node:
//   node --test sudoku/sudoku.test.js        (from the repo root)
//   node --test sudoku.test.js               (from the sudoku/ directory)
//
// sudoku-engine.mjs is headless-safe (no DOM at module evaluation time), so
// we load it — together with ../storage.mjs, which it imports — into a
// Function scope and export the engine internals. No globals are touched.
// The mjsToClassic helper strips ES module syntax so the sources can be
// evaluated with new Function.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Strip ES module syntax to make a source loadable via new Function().
function mjsToClassic(src) {
    src = src.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^import\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
    src = src.replace(/^export\s+default\s+.*?;?\s*$/gm, '');
    src = src.replace(/^export\s+(const|let|var|function|class)\s/gm, '$1 ');
    return src;
}

function readSource(name) {
    return mjsToClassic(fs.readFileSync(path.join(__dirname, name), 'utf8'));
}

// In-memory localStorage stub for persistence tests.
function make_localStorage_stub() {
    const data = {};
    return {
        getItem: (k) => (k in data ? data[k] : null),
        setItem: (k, v) => { data[k] = String(v); },
        removeItem: (k) => { delete data[k]; },
        _data: data
    };
}

const localStorage_stub = make_localStorage_stub();

const M = new Function('localStorage',
    readSource('../storage.mjs') + '\n' +
    readSource('sudoku-version.mjs') + '\n' +
    readSource('sudoku-release-notes.mjs') + '\n' +
    readSource('sudoku-logic-solver.mjs') + '\n' +
    readSource('sudoku-engine.mjs') + '\n' +
    'return {' +
    'CELL_COUNT, EMPTY, DIFFICULTIES, PHASE_PLAYING, PHASE_WON,' +
    'version_number, is_newer_version, SUDOKU_VERSION_KEY,' +
    'load_last_version_seen, save_last_version_seen,' +
    'RELEASE_NOTES, SUDOKU_VERSION, filter_release_notes,' +
    'TECHNIQUE_NONE, TECHNIQUE_NAKED_SINGLE, TECHNIQUE_HIDDEN_SINGLE,' +
    'TECHNIQUE_LOCKED_CANDIDATES, TECHNIQUE_NAKED_PAIR, TECHNIQUE_HIDDEN_PAIR,' +
    'TECHNIQUE_X_WING, TECHNIQUE_BACKTRACKING,' +
    'find_naked_single, find_hidden_single, find_locked_candidates,' +
    'find_naked_pair, find_hidden_pair, find_x_wing,' +
    'explain_hint, hint_text,' +
    'row_of, col_of, box_of, row_indices, col_indices, box_indices, peer_indices,' +
    'is_valid_placement, is_valid_solution, find_conflicts, is_complete,' +
    'count_solutions, solve_board, generate_solution, generate_puzzle, shuffle,' +
    'compute_candidates, compute_all_candidates, popcount9,' +
    'logical_solve, rate_difficulty,' +
    'new_game, new_daily_game, date_string, daily_seed, make_rng, daily_difficulty,' +
    'place_value, undo, redo, erase_cell, explain_hint, clear_hint,' +
    'persist_game, clear_saved_game, restore_game, GAME_STORAGE_KEY,' +
    'get puzzle() { return puzzle; },' +
    'get solution() { return solution; },' +
    'get grid() { return grid; },' +
    'get given() { return given; },' +
    'get history() { return history; },' +
    'get redo_stack() { return redo_stack; },' +
    'get phase() { return phase; },' +
    'get selected() { return selected; },' +
    'get difficulty() { return difficulty; },' +
    'get daily_date() { return daily_date; },' +
    'get hints_enabled() { return hints_enabled; },' +
    'get highlights_enabled() { return highlights_enabled; },' +
    'get hint_cell() { return hint_cell; },' +
    'get hint_value() { return hint_value; },' +
    'set puzzle(v) { puzzle = v; },' +
    'set solution(v) { solution = v; },' +
    'set grid(v) { grid = v; },' +
    'set given(v) { given = v; },' +
    'set history(v) { history = v; },' +
    'set redo_stack(v) { redo_stack = v; },' +
    'set phase(v) { phase = v; },' +
    'set selected(v) { selected = v; },' +
    'set difficulty(v) { difficulty = v; },' +
    'set daily_date(v) { daily_date = v; },' +
    'set hints_enabled(v) { hints_enabled = v; },' +
    'set highlights_enabled(v) { highlights_enabled = v; },' +
    'set hint_cell(v) { hint_cell = v; },' +
    'set hint_value(v) { hint_value = v; }' +
    '};')(localStorage_stub);

/* ---------- helpers ---------- */

// A known valid complete Sudoku solution for testing.
const VALID_SOLUTION = [
    5, 3, 4, 6, 7, 8, 9, 1, 2,
    6, 7, 2, 1, 9, 5, 3, 4, 8,
    1, 9, 8, 3, 4, 2, 5, 6, 7,
    8, 5, 9, 7, 6, 1, 4, 2, 3,
    4, 2, 6, 8, 5, 3, 7, 9, 1,
    7, 1, 3, 9, 2, 4, 8, 5, 6,
    9, 6, 1, 5, 3, 7, 2, 8, 4,
    2, 8, 7, 4, 1, 9, 6, 3, 5,
    3, 4, 5, 2, 8, 6, 1, 7, 9
];

// The same solution with some cells removed (a simple puzzle).
const SIMPLE_PUZZLE = [
    5, 3, 0, 0, 7, 0, 0, 0, 0,
    6, 0, 0, 1, 9, 5, 0, 0, 0,
    0, 9, 8, 0, 0, 0, 0, 6, 0,
    8, 0, 0, 0, 6, 0, 0, 0, 3,
    4, 0, 0, 8, 0, 3, 0, 0, 1,
    7, 0, 0, 0, 2, 0, 0, 0, 6,
    0, 6, 0, 0, 0, 0, 2, 8, 0,
    0, 0, 0, 4, 1, 9, 0, 0, 5,
    0, 0, 0, 0, 8, 0, 0, 7, 9
];

function reset_engine() {
    M.puzzle = null;
    M.solution = null;
    M.grid = null;
    M.given = null;
    M.history = [];
    M.redo_stack = [];
    M.phase = 'playing';
    M.selected = -1;
    M.difficulty = 'medium';
    M.daily_date = null;
    M.hints_enabled = true;
    M.highlights_enabled = true;
    M.hint_cell = -1;
    M.hint_value = 0;
    localStorage_stub.removeItem(M.GAME_STORAGE_KEY);
}

function load_puzzle(puz, sol) {
    M.puzzle = puz.slice();
    M.solution = (sol || VALID_SOLUTION).slice();
    M.grid = puz.slice();
    M.given = puz.map(v => v !== 0);
    M.history = [];
    M.redo_stack = [];
    M.daily_date = null;
    M.phase = 'playing';
    M.selected = -1;
    M.hint_cell = -1;
    M.hint_value = 0;
}

/* ---------- row_of / col_of / box_of ---------- */

test('row_of: returns correct row for each index', () => {
    assert.strictEqual(M.row_of(0), 0);
    assert.strictEqual(M.row_of(8), 0);
    assert.strictEqual(M.row_of(9), 1);
    assert.strictEqual(M.row_of(40), 4);
    assert.strictEqual(M.row_of(80), 8);
});

test('col_of: returns correct column for each index', () => {
    assert.strictEqual(M.col_of(0), 0);
    assert.strictEqual(M.col_of(8), 8);
    assert.strictEqual(M.col_of(9), 0);
    assert.strictEqual(M.col_of(40), 4);
    assert.strictEqual(M.col_of(80), 8);
});

test('box_of: returns correct 3x3 box for each index', () => {
    assert.strictEqual(M.box_of(0), 0);  // top-left
    assert.strictEqual(M.box_of(2), 0);
    assert.strictEqual(M.box_of(20), 0);
    assert.strictEqual(M.box_of(3), 1);  // top-middle
    assert.strictEqual(M.box_of(6), 2);  // top-right
    assert.strictEqual(M.box_of(27), 3); // middle-left
    assert.strictEqual(M.box_of(40), 4); // center
    assert.strictEqual(M.box_of(80), 8); // bottom-right
});

/* ---------- row_indices / col_indices / box_indices ---------- */

test('row_indices: returns 9 indices for the row', () => {
    const indices = M.row_indices(0);
    assert.strictEqual(indices.length, 9);
    assert.deepStrictEqual(indices, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const indices2 = M.row_indices(40);
    assert.deepStrictEqual(indices2, [36, 37, 38, 39, 40, 41, 42, 43, 44]);
});

test('col_indices: returns 9 indices for the column', () => {
    const indices = M.col_indices(0);
    assert.strictEqual(indices.length, 9);
    assert.deepStrictEqual(indices, [0, 9, 18, 27, 36, 45, 54, 63, 72]);
});

test('box_indices: returns 9 indices for the box', () => {
    const indices = M.box_indices(0);
    assert.strictEqual(indices.length, 9);
    assert.deepStrictEqual(indices, [0, 1, 2, 9, 10, 11, 18, 19, 20]);
    const center = M.box_indices(40);
    assert.deepStrictEqual(center, [30, 31, 32, 39, 40, 41, 48, 49, 50]);
});

test('peer_indices: returns 20 unique peers', () => {
    const peers = M.peer_indices(0);
    assert.strictEqual(peers.length, 20);
    // Row peers: 1-8 (8), col peers: 9,18,27,36,45,54,63,72 (8), box peers: 10,11,19,20 (4)
    assert.ok(peers.includes(1));
    assert.ok(peers.includes(9));
    assert.ok(peers.includes(10));
    assert.ok(!peers.includes(0));
    // Center cell has 20 peers too
    const center_peers = M.peer_indices(40);
    assert.strictEqual(center_peers.length, 20);
});

/* ---------- is_valid_placement ---------- */

test('is_valid_placement: accepts valid placement on empty board', () => {
    const board = new Array(81).fill(0);
    assert.strictEqual(M.is_valid_placement(board, 0, 5), true);
});

test('is_valid_placement: rejects duplicate in row', () => {
    const board = new Array(81).fill(0);
    board[0] = 5;
    assert.strictEqual(M.is_valid_placement(board, 1, 5), false);
    assert.strictEqual(M.is_valid_placement(board, 1, 3), true);
});

test('is_valid_placement: rejects duplicate in column', () => {
    const board = new Array(81).fill(0);
    board[0] = 5;
    assert.strictEqual(M.is_valid_placement(board, 9, 5), false);
});

test('is_valid_placement: rejects duplicate in box', () => {
    const board = new Array(81).fill(0);
    board[0] = 5;
    assert.strictEqual(M.is_valid_placement(board, 10, 5), false);
});

test('is_valid_placement: rejects out-of-range values', () => {
    const board = new Array(81).fill(0);
    assert.strictEqual(M.is_valid_placement(board, 0, 0), false);
    assert.strictEqual(M.is_valid_placement(board, 0, 10), false);
});

/* ---------- is_valid_solution ---------- */

test('is_valid_solution: accepts a known valid solution', () => {
    assert.strictEqual(M.is_valid_solution(VALID_SOLUTION), true);
});

test('is_valid_solution: rejects incomplete board', () => {
    assert.strictEqual(M.is_valid_solution(SIMPLE_PUZZLE), false);
});

test('is_valid_solution: rejects board with duplicate in row', () => {
    const bad = VALID_SOLUTION.slice();
    bad[1] = bad[0]; // duplicate 5 in row 0
    assert.strictEqual(M.is_valid_solution(bad), false);
});

test('is_valid_solution: rejects wrong-length board', () => {
    assert.strictEqual(M.is_valid_solution([1, 2, 3]), false);
    assert.strictEqual(M.is_valid_solution(null), false);
});

/* ---------- find_conflicts ---------- */

test('find_conflicts: returns empty set for valid board', () => {
    const conflicts = M.find_conflicts(VALID_SOLUTION);
    assert.strictEqual(conflicts.size, 0);
});

test('find_conflicts: detects row conflict', () => {
    const board = new Array(81).fill(0);
    board[0] = 5;
    board[1] = 5;
    const conflicts = M.find_conflicts(board);
    assert.ok(conflicts.has(0));
    assert.ok(conflicts.has(1));
    assert.strictEqual(conflicts.size, 2);
});

test('find_conflicts: detects column conflict', () => {
    const board = new Array(81).fill(0);
    board[0] = 5;
    board[9] = 5;
    const conflicts = M.find_conflicts(board);
    assert.ok(conflicts.has(0));
    assert.ok(conflicts.has(9));
});

test('find_conflicts: detects box conflict', () => {
    const board = new Array(81).fill(0);
    board[0] = 5;
    board[10] = 5;
    const conflicts = M.find_conflicts(board);
    assert.ok(conflicts.has(0));
    assert.ok(conflicts.has(10));
});

test('find_conflicts: ignores empty cells', () => {
    const board = new Array(81).fill(0);
    const conflicts = M.find_conflicts(board);
    assert.strictEqual(conflicts.size, 0);
});

/* ---------- is_complete ---------- */

test('is_complete: false for board with empty cells', () => {
    assert.strictEqual(M.is_complete(SIMPLE_PUZZLE), false);
});

test('is_complete: true for full board', () => {
    assert.strictEqual(M.is_complete(VALID_SOLUTION), true);
});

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

/* ---------- new_game ---------- */

test('new_game: initializes all state correctly', () => {
    reset_engine();
    M.new_game('easy');
    assert.ok(M.puzzle !== null);
    assert.ok(M.solution !== null);
    assert.ok(M.grid !== null);
    assert.ok(M.given !== null);
    assert.strictEqual(M.grid.length, 81);
    assert.deepStrictEqual(M.grid, M.puzzle);
    assert.strictEqual(M.history.length, 0);
    assert.strictEqual(M.phase, 'playing');
    assert.strictEqual(M.selected, -1);
    assert.strictEqual(M.difficulty, 'easy');
});

test('new_game: given cells match puzzle non-empty cells', () => {
    reset_engine();
    M.new_game('medium');
    for (let i = 0; i < 81; i++) {
        assert.strictEqual(M.given[i], M.puzzle[i] !== 0);
    }
});

/* ---------- place_value ---------- */

test('place_value: places a value on an empty non-given cell', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    // Cell 2 is empty and not given in SIMPLE_PUZZLE
    assert.strictEqual(M.given[2], false);
    assert.strictEqual(M.place_value(2, 4), true);
    assert.strictEqual(M.grid[2], 4);
    assert.strictEqual(M.history.length, 1);
});

test('place_value: rejects placement on given cell', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    assert.strictEqual(M.given[0], true);
    assert.strictEqual(M.place_value(0, 9), false);
    assert.strictEqual(M.grid[0], 5); // unchanged
});

test('place_value: rejects out-of-range index', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    assert.strictEqual(M.place_value(-1, 5), false);
    assert.strictEqual(M.place_value(81, 5), false);
});

test('place_value: rejects out-of-range value', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    assert.strictEqual(M.place_value(2, 10), false);
    assert.strictEqual(M.place_value(2, -1), false);
});

test('place_value: rejects same value (no-op)', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    const hist_len = M.history.length;
    assert.strictEqual(M.place_value(2, 4), false);
    assert.strictEqual(M.history.length, hist_len);
});

test('place_value: allows overwriting a player-placed value', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    assert.strictEqual(M.place_value(2, 6), true);
    assert.strictEqual(M.grid[2], 6);
    assert.strictEqual(M.history.length, 2);
});

test('place_value: detects win when board is complete and correct', () => {
    reset_engine();
    // Create a puzzle that is one move from completion
    const almost_done = VALID_SOLUTION.slice();
    almost_done[0] = 0; // remove one cell
    load_puzzle(almost_done);
    M.place_value(0, 5);
    assert.strictEqual(M.phase, 'won');
});

test('place_value: does not detect win when board has conflicts', () => {
    reset_engine();
    const almost_done = VALID_SOLUTION.slice();
    almost_done[0] = 0;
    almost_done[1] = 0;
    load_puzzle(almost_done);
    M.place_value(0, 3); // wrong value (should be 5)
    M.place_value(1, 5); // wrong value (should be 3)
    assert.strictEqual(M.phase, 'playing');
});

test('place_value: rejects moves when phase is won', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.phase = 'won';
    assert.strictEqual(M.place_value(2, 4), false);
});

/* ---------- undo ---------- */

test('undo: reverts the last move', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    assert.strictEqual(M.grid[2], 4);
    assert.strictEqual(M.undo(), true);
    assert.strictEqual(M.grid[2], 0);
    assert.strictEqual(M.history.length, 0);
});

test('undo: returns false when history is empty', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    assert.strictEqual(M.undo(), false);
});

test('undo: reverts phase from won to playing', () => {
    reset_engine();
    const almost_done = VALID_SOLUTION.slice();
    almost_done[0] = 0;
    load_puzzle(almost_done);
    M.place_value(0, 5);
    assert.strictEqual(M.phase, 'won');
    M.undo();
    assert.strictEqual(M.phase, 'playing');
    assert.strictEqual(M.grid[0], 0);
});

test('undo: multiple undos revert multiple moves', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    M.place_value(3, 6);
    M.place_value(5, 8);
    assert.strictEqual(M.history.length, 3);
    M.undo();
    M.undo();
    M.undo();
    assert.strictEqual(M.history.length, 0);
    assert.strictEqual(M.grid[2], 0);
    assert.strictEqual(M.grid[3], 0);
    assert.strictEqual(M.grid[5], 0);
});

/* ---------- redo ---------- */

test('redo: reapplies the last undone move', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    M.undo();
    assert.strictEqual(M.grid[2], 0);
    assert.strictEqual(M.redo(), true);
    assert.strictEqual(M.grid[2], 4);
    assert.strictEqual(M.history.length, 1);
    assert.strictEqual(M.redo_stack.length, 0);
});

test('redo: returns false when the redo stack is empty', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    assert.strictEqual(M.redo(), false);
    M.place_value(2, 4);
    assert.strictEqual(M.redo(), false);
});

test('redo: a new move clears the redo stack', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    M.undo();
    assert.strictEqual(M.redo_stack.length, 1);
    M.place_value(3, 6);
    assert.strictEqual(M.redo_stack.length, 0);
    assert.strictEqual(M.redo(), false);
});

test('redo: multiple undos can be redone in order', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    M.place_value(3, 6);
    M.undo();
    M.undo();
    assert.strictEqual(M.redo(), true);
    assert.strictEqual(M.grid[2], 4);
    assert.strictEqual(M.grid[3], 0);
    assert.strictEqual(M.redo(), true);
    assert.strictEqual(M.grid[3], 6);
    assert.strictEqual(M.redo(), false);
});

test('redo: reapplying the winning move restores the won phase', () => {
    reset_engine();
    const almost_done = VALID_SOLUTION.slice();
    almost_done[0] = 0;
    load_puzzle(almost_done);
    M.place_value(0, 5);
    assert.strictEqual(M.phase, 'won');
    M.undo();
    assert.strictEqual(M.phase, 'playing');
    assert.strictEqual(M.redo(), true);
    assert.strictEqual(M.phase, 'won');
    assert.strictEqual(M.grid[0], 5);
});

test('persistence: round-trips the redo stack', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    M.undo();
    assert.strictEqual(M.redo_stack.length, 1);
    // Simulate reload.
    M.puzzle = null;
    M.solution = null;
    M.grid = null;
    M.given = null;
    M.history = [];
    M.redo_stack = [];
    M.phase = 'playing';
    assert.strictEqual(M.restore_game(), true);
    assert.strictEqual(M.redo_stack.length, 1);
    assert.strictEqual(M.redo(), true);
    assert.strictEqual(M.grid[2], 4);
});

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

/* ---------- teachable hints ---------- */

// Apply an elimination explanation to a candidates array (test-side mirror
// of what the technique means), so finders can be walker-tested end to end.
function apply_elimination(candidates, expl) {
    if (expl.technique === M.TECHNIQUE_HIDDEN_PAIR) {
        const pair_mask = (1 << (expl.digit - 1)) | (1 << (expl.digit2 - 1));
        for (const idx of expl.cells) candidates[idx] &= pair_mask;
        return;
    }
    let mask = 1 << (expl.digit - 1);
    if (expl.technique === M.TECHNIQUE_NAKED_PAIR) mask |= 1 << (expl.digit2 - 1);
    for (const idx of expl.eliminated) candidates[idx] &= ~mask;
}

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
            if (expl.action === 'place') {
                work[expl.target] = expl.digit;
                candidates = M.compute_all_candidates(work);
            } else {
                assert.ok(expl.eliminated.length > 0, 'elimination names cells');
                apply_elimination(candidates, expl);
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
    // Ghost set, grid untouched.
    assert.strictEqual(M.hint_cell, 40);
    assert.strictEqual(M.hint_value, 5);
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
    // No ghost state is set.
    assert.strictEqual(M.hint_cell, -1);
    assert.strictEqual(M.hint_value, 0);
});

test('explain_hint: returns null when hints are disabled', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.hints_enabled = false;
    assert.strictEqual(M.explain_hint(), null);
});

/* ---------- erase_cell ---------- */

test('erase_cell: clears a player-placed value', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    assert.strictEqual(M.erase_cell(2), true);
    assert.strictEqual(M.grid[2], 0);
});

test('erase_cell: fails on given cell', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    assert.strictEqual(M.erase_cell(0), false);
    assert.strictEqual(M.grid[0], 5);
});

/* ---------- ghost hint state ---------- */

test('clear_hint: resets ghost state', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.hint_cell = 40;
    M.hint_value = 5;
    M.clear_hint();
    assert.strictEqual(M.hint_cell, -1);
    assert.strictEqual(M.hint_value, 0);
});

test('place_value: clears the ghost hint', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.hint_cell = 40;
    M.hint_value = 5;
    // Place a value somewhere — should clear the ghost.
    M.place_value(2, 4);
    assert.strictEqual(M.hint_cell, -1);
    assert.strictEqual(M.hint_value, 0);
});

test('undo: clears the ghost hint', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.place_value(2, 4);
    M.hint_cell = 40;
    M.hint_value = 5;
    M.undo();
    assert.strictEqual(M.hint_cell, -1);
});

/* ---------- hints_enabled / highlights_enabled ---------- */

test('new_game: accepts options for hints and highlights', () => {
    reset_engine();
    M.new_game('easy', { hints_enabled: false, highlights_enabled: false });
    assert.strictEqual(M.hints_enabled, false);
    assert.strictEqual(M.highlights_enabled, false);
});

test('new_game: defaults hints and highlights to enabled', () => {
    reset_engine();
    M.new_game('easy');
    assert.strictEqual(M.hints_enabled, true);
    assert.strictEqual(M.highlights_enabled, true);
});

test('find_conflicts: detects duplicates in row, column and box', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    // No conflicts on a fresh puzzle.
    assert.strictEqual(M.find_conflicts(M.grid).size, 0);
    // Create a conflict: grid[2] = 5 duplicates grid[0] = 5 (same row).
    M.grid[2] = 5;
    const conflicts = M.find_conflicts(M.grid);
    assert.ok(conflicts.has(0));
    assert.ok(conflicts.has(2));
});

test('persistence: round-trips hints_enabled', () => {
    reset_engine();
    M.new_game('medium', { hints_enabled: false });
    // Simulate reload.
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

test('new_game: highlights option defaults on and persists when disabled', () => {
    reset_engine();
    M.new_game('easy');
    assert.strictEqual(M.highlights_enabled, true);
    M.new_game('easy', { highlights_enabled: false });
    assert.strictEqual(M.highlights_enabled, false);
    // Simulate reload.
    M.puzzle = null;
    M.solution = null;
    M.grid = null;
    M.given = null;
    M.history = [];
    M.phase = 'playing';
    M.highlights_enabled = true;
    assert.strictEqual(M.restore_game(), true);
    assert.strictEqual(M.highlights_enabled, false);
});

test('restore: defaults highlights to enabled when the save predates the option', () => {
    reset_engine();
    M.new_game('easy', { highlights_enabled: false });
    const save = JSON.parse(localStorage_stub.getItem(M.GAME_STORAGE_KEY));
    delete save.highlights_enabled;
    localStorage_stub.setItem(M.GAME_STORAGE_KEY, JSON.stringify(save));
    // Simulate reload.
    M.puzzle = null;
    M.solution = null;
    M.grid = null;
    M.given = null;
    M.history = [];
    M.phase = 'playing';
    assert.strictEqual(M.restore_game(), true);
    assert.strictEqual(M.highlights_enabled, true);
});

/* ---------- persistence ---------- */

test('persist_game + restore_game: round-trips a game', () => {
    reset_engine();
    M.new_game('hard');
    const original_puzzle = M.puzzle.slice();
    const original_difficulty = M.difficulty;
    M.place_value(0, M.solution[0]);

    // Simulate reload: clear engine state but NOT storage, then restore
    M.puzzle = null;
    M.solution = null;
    M.grid = null;
    M.given = null;
    M.history = [];
    M.phase = 'playing';
    M.selected = -1;
    M.difficulty = 'medium';

    assert.strictEqual(M.restore_game(), true);
    assert.deepStrictEqual(M.puzzle, original_puzzle);
    assert.strictEqual(M.difficulty, original_difficulty);
});

test('restore_game: returns false when no save exists', () => {
    reset_engine();
    M.clear_saved_game();
    assert.strictEqual(M.restore_game(), false);
});

test('restore_game: rejects corrupt data', () => {
    reset_engine();
    localStorage_stub.setItem(M.GAME_STORAGE_KEY, JSON.stringify({ puzzle: [1, 2, 3] }));
    assert.strictEqual(M.restore_game(), false);
    localStorage_stub.removeItem(M.GAME_STORAGE_KEY);
});

test('clear_saved_game: removes the save', () => {
    reset_engine();
    M.new_game('easy');
    M.clear_saved_game();
    reset_engine();
    assert.strictEqual(M.restore_game(), false);
});

/* ---------- DIFFICULTIES ---------- */

test('DIFFICULTIES: has easy, medium, hard with increasing technique ranges', () => {
    assert.ok(M.DIFFICULTIES.easy.max_technique <= M.DIFFICULTIES.medium.max_technique);
    assert.ok(M.DIFFICULTIES.medium.max_technique <= M.DIFFICULTIES.hard.max_technique);
    assert.ok(M.DIFFICULTIES.easy.name);
    assert.ok(M.DIFFICULTIES.medium.name);
    assert.ok(M.DIFFICULTIES.hard.name);
    // Each tier has min <= max
    assert.ok(M.DIFFICULTIES.easy.min_technique <= M.DIFFICULTIES.easy.max_technique);
    assert.ok(M.DIFFICULTIES.medium.min_technique <= M.DIFFICULTIES.medium.max_technique);
    assert.ok(M.DIFFICULTIES.hard.min_technique <= M.DIFFICULTIES.hard.max_technique);
});

test('DIFFICULTIES: easy tier only allows singles', () => {
    assert.strictEqual(M.DIFFICULTIES.easy.max_technique, M.TECHNIQUE_HIDDEN_SINGLE);
});

test('DIFFICULTIES: hard tier allows backtracking', () => {
    assert.strictEqual(M.DIFFICULTIES.hard.max_technique, M.TECHNIQUE_BACKTRACKING);
});

/* ---------- version and release notes ---------- */

test('version: version_number parses the numeric part of a version string', () => {
    assert.strictEqual(M.version_number('v4'), 4);
    assert.strictEqual(M.version_number('v1'), 1);
    assert.strictEqual(M.version_number('v123'), 123);
    assert.strictEqual(M.version_number(''), 0);
    assert.strictEqual(M.version_number(null), 0);
    assert.strictEqual(M.version_number(undefined), 0);
    assert.strictEqual(M.version_number('abc'), 0);
    assert.strictEqual(M.version_number('4'), 0);
});

test('version: is_newer_version compares version numbers', () => {
    assert.strictEqual(M.is_newer_version('v4', 'v3'), true);
    assert.strictEqual(M.is_newer_version('v3', 'v3'), false);
    assert.strictEqual(M.is_newer_version('v3', 'v4'), false);
    assert.strictEqual(M.is_newer_version('v4', ''), true, 'never-seen counts as older');
});

/* ---------- module evaluation order (browser circular import) ---------- */

// In the browser the engine and the solver form a circular import (the
// solver imports coordinate helpers from the engine), so the ENGINE module
// body evaluates before the SOLVER's. Loading the sources in that order
// reproduces the browser initialization: any evaluation-time read of a
// solver binding from the engine (e.g. DIFFICULTIES capturing TECHNIQUE_*
// constants) would see undefined and silently break difficulty generation —
// every difficulty would generate the same easy fallback puzzle. The main
// loader above concatenates solver-first and cannot catch that class of bug.
test('modules: DIFFICULTIES is initialized in browser evaluation order', () => {
    const M2 = new Function('localStorage',
        readSource('../storage.mjs') + '\n' +
        readSource('sudoku-version.mjs') + '\n' +
        readSource('sudoku-release-notes.mjs') + '\n' +
        readSource('sudoku-engine.mjs') + '\n' + // engine BEFORE solver: browser order
        readSource('sudoku-logic-solver.mjs') + '\n' +
        'return { DIFFICULTIES, TECHNIQUE_NAKED_SINGLE, TECHNIQUE_HIDDEN_SINGLE,' +
        'TECHNIQUE_LOCKED_CANDIDATES, TECHNIQUE_NAKED_PAIR, TECHNIQUE_HIDDEN_PAIR,' +
        'TECHNIQUE_X_WING, TECHNIQUE_BACKTRACKING };'
    )(make_localStorage_stub());
    // Ranges must be defined (not undefined) and match the solver constants.
    assert.strictEqual(M2.DIFFICULTIES.easy.min_technique, M2.TECHNIQUE_NAKED_SINGLE);
    assert.strictEqual(M2.DIFFICULTIES.easy.max_technique, M2.TECHNIQUE_HIDDEN_SINGLE);
    assert.strictEqual(M2.DIFFICULTIES.medium.min_technique, M2.TECHNIQUE_LOCKED_CANDIDATES);
    assert.strictEqual(M2.DIFFICULTIES.medium.max_technique, M2.TECHNIQUE_HIDDEN_PAIR);
    assert.strictEqual(M2.DIFFICULTIES.hard.min_technique, M2.TECHNIQUE_NAKED_PAIR);
    assert.strictEqual(M2.DIFFICULTIES.hard.max_technique, M2.TECHNIQUE_BACKTRACKING);
});

test('version: SUDOKU_VERSION matches the sw.js CACHE name', () => {
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    const m = /var CACHE = 'sudoku-(v\d+)'/.exec(sw);
    assert.ok(m, 'sw.js declares a sudoku-vN cache');
    assert.strictEqual(M.SUDOKU_VERSION, m[1], 'version module and SW cache stay in sync');
});

test('release notes: RELEASE_NOTES is newest-first and well-formed', () => {
    assert.ok(Array.isArray(M.RELEASE_NOTES));
    assert.ok(M.RELEASE_NOTES.length > 0, 'at least one entry');
    let previous = Infinity;
    for (const entry of M.RELEASE_NOTES) {
        assert.ok(/^v\d+$/.test(entry.version), entry.version + ' is a vN string');
        const num = M.version_number(entry.version);
        assert.ok(num < previous, 'newest first: ' + previous + ' then ' + entry.version);
        previous = num;
        assert.ok(Array.isArray(entry.notes) && entry.notes.length > 0, entry.version + ' has notes');
        for (const note of entry.notes) {
            assert.strictEqual(typeof note, 'string');
            assert.ok(note.length > 0, 'note is non-empty');
            assert.ok(!note.startsWith('- '), 'note has no list marker prefix: ' + note);
        }
    }
});

test('release notes: newest entry matches SUDOKU_VERSION', () => {
    assert.strictEqual(M.RELEASE_NOTES[0].version, M.SUDOKU_VERSION,
        'the newest release-notes entry is the current version');
});

test('release notes: filter_release_notes returns only newer entries', () => {
    const notes = [
        { version: 'v3', notes: ['c'] },
        { version: 'v2', notes: ['b'] },
        { version: 'v1', notes: ['a'] },
    ];
    assert.deepStrictEqual(M.filter_release_notes(notes, '').map(e => e.version), ['v3', 'v2', 'v1']);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v1').map(e => e.version), ['v3', 'v2']);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v2').map(e => e.version), ['v3']);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v3').map(e => e.version), []);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v99').map(e => e.version), []);
});

test('version seen: load returns empty string when never recorded, round-trips saves', () => {
    localStorage_stub.removeItem(M.SUDOKU_VERSION_KEY);
    assert.strictEqual(M.load_last_version_seen(), '');
    M.save_last_version_seen('v4');
    assert.strictEqual(M.load_last_version_seen(), 'v4');
    assert.strictEqual(localStorage_stub.getItem(M.SUDOKU_VERSION_KEY), 'v4');
    localStorage_stub.removeItem(M.SUDOKU_VERSION_KEY);
});

test('controls: redo, check and daily buttons are wired in the HTML', () => {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    assert.match(html, /<button id="btn-redo"[^>]*>Rétablir<\/button>/);
    assert.match(html, /<button id="btn-check"[^>]*>Vérifier<\/button>/);
    assert.match(html, /<button id="btn-daily"[^>]*>Défi du jour<\/button>/);
    // The daily button lives in the new-game modal, not the section head.
    assert.ok(html.indexOf('id="btn-daily"') > html.indexOf('id="new-game-modal"'),
        'the daily button belongs to the new-game modal');
    // Undo and redo form a joined visual group.
    assert.match(html, /<div class="btn-group">[\s\S]*id="btn-undo"[\s\S]*id="btn-redo"[\s\S]*<\/div>/);
    // The teachable-hint explanation line exists under the board.
    assert.match(html, /<div id="hint-line" class="hint-line"><\/div>/);
    assert.ok(!html.includes('opt-validity'), 'the validity checkbox is removed');
});

test('release notes: HTML controls and offline shell are wired', () => {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    assert.match(html, /<button id="btn-release-notes"[^>]*>Nouveautés<\/button>/);
    assert.match(html, /<div id="release-notes-modal" class="modal-overlay hidden">/);
    assert.match(html, /<button id="btn-close-release-notes"[^>]*>Fermer<\/button>/);
    const versionScript = html.indexOf('<script type="module" src="sudoku-version.mjs"></script>');
    const notesScript = html.indexOf('<script type="module" src="sudoku-release-notes.mjs"></script>');
    const uiScript = html.indexOf('<script type="module" src="sudoku-ui.mjs"></script>');
    assert.ok(versionScript >= 0 && versionScript < uiScript, 'the version module loads before the UI boot');
    assert.ok(notesScript >= 0 && notesScript < uiScript, 'the release notes load before the UI boot');
    assert.ok(sw.includes("'./sudoku-version.mjs'"), 'the version module belongs to the offline shell');
    assert.ok(sw.includes("'./sudoku-release-notes.mjs'"), 'the release notes belong to the offline shell');
});
