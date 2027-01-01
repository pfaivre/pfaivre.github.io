// Shared helpers for the Sudoku test suites (sudoku-*.test.js).
//
// The app modules are ES modules; the mjsToClassic helper strips module
// syntax so the sources can be concatenated and evaluated with new Function,
// mirroring the browser module graph. Leaf modules (sudoku-techniques.mjs,
// sudoku-board.mjs) have no imports and must be concatenated before the
// solver and the engine: their var bindings initialize in order.
//
// Run a suite with: node --test sudoku/<file>.test.js   (from the repo root)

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

var ENGINE_SOURCES =
    readSource('../storage.mjs') + '\n' +
    readSource('sudoku-version.mjs') + '\n' +
    readSource('sudoku-release-notes.mjs') + '\n' +
    readSource('sudoku-techniques.mjs') + '\n' +
    readSource('sudoku-board.mjs') + '\n' +
    readSource('sudoku-logic-solver.mjs') + '\n' +
    readSource('sudoku-engine.mjs') + '\n';

var UI_SOURCES = ENGINE_SOURCES +
    readSource('sudoku-ui.mjs') + '\n' +
    readSource('sudoku-tour.mjs') + '\n';

// Names exposed on the returned test object. Accessors stay live: the
// object reads the module bindings (a plain copy would freeze them).
var ENGINE_NAMES =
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
    'logical_solve, rate_difficulty, apply_explanation,' +
    'new_game, new_daily_game, date_string, daily_seed, make_rng, daily_difficulty,' +
    'place_value, undo, redo, erase_cell,' +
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
    '';

var UI_NAMES =
    'get hint_info() { return hint_info; }, set_hint_info,' +
    'get conflict_set() { return conflict_set; }, set_conflict_set,' +
    'on_hint_click, on_check_click,' +
    'get sudoku_tour_active() { return sudoku_tour_active; },' +
    '';

// Load storage + version + release notes + leaves + solver + engine into one
// Function scope and return the engine internals. No globals are touched.
function load_sudoku_modules(localStorage_stub) {
    return new Function('localStorage',
        ENGINE_SOURCES + 'return {' + ENGINE_NAMES + '};')(localStorage_stub);
}

// Load the same modules plus the UI and the guided tour, for command-level
// UI tests (sudoku-ui.test.js). One shared scope, so engine setters and UI
// state stay live (Object.assign would flatten the accessors).
function load_ui_modules(localStorage_stub) {
    return new Function('localStorage',
        UI_SOURCES + 'return {' + ENGINE_NAMES + UI_NAMES + '};')(localStorage_stub);
}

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

function reset_engine(M, localStorage_stub) {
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
    localStorage_stub.removeItem(M.GAME_STORAGE_KEY);
}

function load_puzzle(M, puz, sol) {
    M.puzzle = puz.slice();
    M.solution = (sol || VALID_SOLUTION).slice();
    M.grid = puz.slice();
    M.given = puz.map(v => v !== 0);
    M.history = [];
    M.redo_stack = [];
    M.daily_date = null;
    M.phase = 'playing';
    M.selected = -1;
}

module.exports = {
    mjsToClassic, readSource, make_localStorage_stub,
    load_sudoku_modules, load_ui_modules,
    VALID_SOLUTION, SIMPLE_PUZZLE, reset_engine, load_puzzle
};
