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
    readSource('sudoku-engine.mjs') + '\n' +
    'return {' +
    'GRID_SIZE, CELL_COUNT, EMPTY, DIFFICULTIES, PHASE_PLAYING, PHASE_WON,' +
    'row_of, col_of, box_of, row_indices, col_indices, box_indices, peer_indices,' +
    'is_valid_placement, is_valid_solution, find_conflicts, is_complete,' +
    'count_solutions, solve_board, generate_solution, generate_puzzle, shuffle,' +
    'new_game, place_value, undo, erase_cell, hint,' +
    'persist_game, clear_saved_game, restore_game, GAME_STORAGE_KEY,' +
    'get puzzle() { return puzzle; },' +
    'get solution() { return solution; },' +
    'get grid() { return grid; },' +
    'get given() { return given; },' +
    'get history() { return history; },' +
    'get phase() { return phase; },' +
    'get selected() { return selected; },' +
    'get difficulty() { return difficulty; },' +
    'get game_counter() { return game_counter; },' +
    'set puzzle(v) { puzzle = v; },' +
    'set solution(v) { solution = v; },' +
    'set grid(v) { grid = v; },' +
    'set given(v) { given = v; },' +
    'set history(v) { history = v; },' +
    'set phase(v) { phase = v; },' +
    'set selected(v) { selected = v; },' +
    'set difficulty(v) { difficulty = v; },' +
    'set save_suspended(v) { save_suspended = v; }' +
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
    M.phase = 'playing';
    M.selected = -1;
    M.difficulty = 'medium';
    M.save_suspended = false;
    localStorage_stub.removeItem(M.GAME_STORAGE_KEY);
}

function load_puzzle(puz, sol) {
    M.puzzle = puz.slice();
    M.solution = (sol || VALID_SOLUTION).slice();
    M.grid = puz.slice();
    M.given = puz.map(v => v !== 0);
    M.history = [];
    M.phase = 'playing';
    M.selected = -1;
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

/* ---------- generate_puzzle ---------- */

test('generate_puzzle: easy puzzle has correct clue count', () => {
    const gen = M.generate_puzzle('easy');
    assert.strictEqual(gen.puzzle.length, 81);
    assert.strictEqual(gen.solution.length, 81);
    assert.strictEqual(M.is_valid_solution(gen.solution), true);
    const clues = gen.puzzle.filter(v => v !== 0).length;
    assert.strictEqual(clues, M.DIFFICULTIES.easy.clues);
});

test('generate_puzzle: medium puzzle has correct clue count', () => {
    const gen = M.generate_puzzle('medium');
    const clues = gen.puzzle.filter(v => v !== 0).length;
    assert.strictEqual(clues, M.DIFFICULTIES.medium.clues);
});

test('generate_puzzle: hard puzzle has correct clue count', () => {
    const gen = M.generate_puzzle('hard');
    const clues = gen.puzzle.filter(v => v !== 0).length;
    assert.strictEqual(clues, M.DIFFICULTIES.hard.clues);
});

test('generate_puzzle: puzzle has unique solution matching generated solution', () => {
    const gen = M.generate_puzzle('medium');
    assert.strictEqual(M.count_solutions(gen.puzzle, 2), 1);
    // The solution should match (the unique solution IS the generated one)
    const solved = gen.puzzle.slice();
    M.solve_board(solved);
    assert.deepStrictEqual(solved, gen.solution);
});

test('generate_puzzle: puzzle cells are a subset of solution', () => {
    const gen = M.generate_puzzle('easy');
    for (let i = 0; i < 81; i++) {
        if (gen.puzzle[i] !== 0) {
            assert.strictEqual(gen.puzzle[i], gen.solution[i]);
        }
    }
});

test('generate_puzzle: defaults to medium for unknown difficulty', () => {
    const gen = M.generate_puzzle('nonexistent');
    const clues = gen.puzzle.filter(v => v !== 0).length;
    assert.strictEqual(clues, M.DIFFICULTIES.medium.clues);
});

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

test('new_game: increments game_counter', () => {
    reset_engine();
    const before = M.game_counter;
    M.new_game('medium');
    assert.strictEqual(M.game_counter, before + 1);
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

/* ---------- hint ---------- */

test('hint: fills an empty cell with the correct value', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    const idx = M.hint();
    assert.ok(idx >= 0);
    assert.strictEqual(M.grid[idx], VALID_SOLUTION[idx]);
});

test('hint: returns -1 when no empty cells remain', () => {
    reset_engine();
    load_puzzle(VALID_SOLUTION);
    assert.strictEqual(M.hint(), -1);
});

test('hint: returns -1 when phase is won', () => {
    reset_engine();
    load_puzzle(SIMPLE_PUZZLE);
    M.phase = 'won';
    assert.strictEqual(M.hint(), -1);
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

test('DIFFICULTIES: has easy, medium, hard with decreasing clues', () => {
    assert.ok(M.DIFFICULTIES.easy.clues > M.DIFFICULTIES.medium.clues);
    assert.ok(M.DIFFICULTIES.medium.clues > M.DIFFICULTIES.hard.clues);
    assert.ok(M.DIFFICULTIES.easy.name);
    assert.ok(M.DIFFICULTIES.medium.name);
    assert.ok(M.DIFFICULTIES.hard.name);
});
