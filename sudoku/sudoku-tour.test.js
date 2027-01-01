// Unit tests for the Sudoku guided tour (sudoku-tour.mjs), run with Node:
//   node --test sudoku/sudoku-tour.test.js   (from the repo root)
//   node --test sudoku-tour.test.js           (from the sudoku/ directory)
//
// The mjsToClassic helper strips ES module syntax so the sources can be
// concatenated and evaluated with new Function, mirroring the browser
// module graph. DOM-touching functions (render_board, highlight, panel)
// are no-ops when document is undefined, so the tour logic is tested
// headlessly through its state changes.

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
    return fs.readFileSync(path.join(__dirname, name), 'utf8');
}

function readModule(name) {
    return mjsToClassic(readSource(name));
}

function make_storage() {
    const data = new Map();
    return {
        getItem: key => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => { data.set(key, String(value)); },
        removeItem: key => { data.delete(key); }
    };
}

function load_tour(storage) {
    return new Function('localStorage',
        readModule('../storage.mjs') + '\n' +
        readModule('sudoku-logic-solver.mjs') + '\n' +
        readModule('sudoku-engine.mjs') + '\n' +
        readModule('sudoku-version.mjs') + '\n' +
        readModule('sudoku-release-notes.mjs') + '\n' +
        readModule('sudoku-ui.mjs') + '\n' +
        readModule('sudoku-tour.mjs') + '\n;return {' +
        'CELL_COUNT, EMPTY, PHASE_PLAYING, PHASE_WON,' +
        'SUDOKU_TOUR_STEPS, SUDOKU_TOUR_STORAGE_KEY,' +
        'sudoku_tour_begin, sudoku_tour_install_step, sudoku_tour_restore,' +
        'sudoku_tour_open, sudoku_tour_close, sudoku_tour_maybe_open,' +
        'on_sudoku_tour_next, on_sudoku_tour_previous,' +
        'sudoku_tour_clamp_index,' +
        'new_game, place_value, undo, explain_hint, clear_hint,' +
        'set_hint_cell, set_hint_value, set_hint_info,' +
        'get puzzle() { return puzzle; },' +
        'get solution() { return solution; },' +
        'get grid() { return grid; },' +
        'get given() { return given; },' +
        'get history() { return history; },' +
        'get phase() { return phase; },' +
        'get selected() { return selected; },' +
        'get hint_cell() { return hint_cell; },' +
        'get hint_value() { return hint_value; },' +
        'get hint_info() { return hint_info; },' +
        'get save_suspended() { return save_suspended; },' +
        'get highlights_enabled() { return highlights_enabled; },' +
        'set highlights_enabled(v) { highlights_enabled = v; },' +
        'get sudoku_tour_active() { return sudoku_tour_active; },' +
        'get sudoku_tour_action_complete() { return sudoku_tour_action_complete; },' +
        'get sudoku_tour_completed() { return sudoku_tour_completed; },' +
        'get sudoku_tour_step_index() { return sudoku_tour_step_index; },' +
        'get sudoku_tour_seen() { return sudoku_tour_seen; },' +
        'get conflict_set() { return conflict_set; }' +
        '};')(storage);
}

// Demo cell indices (must match sudoku-tour.mjs).
const DEMO_CELL_A = 2;   // row 0, col 2 — solution: 4
const DEMO_CELL_B = 3;   // row 0, col 3 — solution: 6

/* ---------- step definitions ---------- */

test('tour: has 8 steps with unique ids', () => {
    const M = load_tour(make_storage());
    assert.strictEqual(M.SUDOKU_TOUR_STEPS.length, 8);
    const ids = M.SUDOKU_TOUR_STEPS.map(s => s.id);
    assert.strictEqual(new Set(ids).size, ids.length, 'duplicate step ids');
});

test('tour: every step has title, text, setup, and verify', () => {
    const M = load_tour(make_storage());
    for (const step of M.SUDOKU_TOUR_STEPS) {
        assert.ok(step.title, 'missing title for ' + step.id);
        assert.ok(step.text, 'missing text for ' + step.id);
        assert.strictEqual(typeof step.setup, 'function', 'missing setup for ' + step.id);
        assert.strictEqual(typeof step.verify, 'function', 'missing verify for ' + step.id);
    }
});

/* ---------- clamp_index ---------- */

test('tour: clamp_index bounds the step index', () => {
    const M = load_tour(make_storage());
    assert.strictEqual(M.sudoku_tour_clamp_index(-1), 0);
    assert.strictEqual(M.sudoku_tour_clamp_index(0), 0);
    assert.strictEqual(M.sudoku_tour_clamp_index(7), 7);
    assert.strictEqual(M.sudoku_tour_clamp_index(100), 7);
});

/* ---------- begin / restore ---------- */

test('tour: begin saves state and suspends persistence', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    const originalPuzzle = M.puzzle.slice();
    assert.strictEqual(M.sudoku_tour_begin(), true);
    assert.strictEqual(M.sudoku_tour_active, true);
    assert.strictEqual(M.save_suspended, true);
    // State is unchanged by begin (only saved).
    assert.deepStrictEqual(M.puzzle, originalPuzzle);
});

test('tour: begin returns false when already active', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    assert.strictEqual(M.sudoku_tour_begin(), false);
});

test('tour: begin returns false when no puzzle', () => {
    const M = load_tour(make_storage());
    // No new_game call — puzzle is null.
    assert.strictEqual(M.sudoku_tour_begin(), false);
});

test('tour: restore brings back the original game state', () => {
    const M = load_tour(make_storage());
    M.new_game('medium');
    const originalPuzzle = M.puzzle.slice();
    const originalGrid = M.grid.slice();
    const originalDifficulty = M.difficulty;
    M.highlights_enabled = false;

    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(0);
    // Demo state is installed; the tour forces highlights on for the demo.
    assert.notDeepStrictEqual(M.puzzle, originalPuzzle);
    assert.strictEqual(M.highlights_enabled, true);

    M.sudoku_tour_restore();
    assert.deepStrictEqual(M.puzzle, originalPuzzle);
    assert.deepStrictEqual(M.grid, originalGrid);
    assert.strictEqual(M.difficulty, originalDifficulty);
    assert.strictEqual(M.highlights_enabled, false);
    assert.strictEqual(M.sudoku_tour_active, false);
    assert.strictEqual(M.save_suspended, false);
});

test('tour: restore brings back the hint display with its ghost', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    // An active hint before the tour: ghost state plus hint line message.
    M.set_hint_cell(40);
    M.set_hint_value(5);
    M.set_hint_info({ type: 'check', text: 'Aucun conflit visible.' });

    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(0);
    // The demo clobbers the transient hint state.
    assert.strictEqual(M.hint_cell, -1);
    assert.strictEqual(M.hint_info, null);

    M.sudoku_tour_restore();
    // Both pieces come back together: no orphan ghost without explanation.
    assert.strictEqual(M.hint_cell, 40);
    assert.strictEqual(M.hint_value, 5);
    assert.deepStrictEqual(M.hint_info, { type: 'check', text: 'Aucun conflit visible.' });
});

/* ---------- install_step ---------- */

test('tour: install_step loads demo puzzle', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(0);
    assert.strictEqual(M.sudoku_tour_step_index, 0);
    assert.strictEqual(M.phase, M.PHASE_PLAYING);
    assert.strictEqual(M.history.length, 0);
    assert.strictEqual(M.selected, -1);
    // Demo puzzle has some given cells and some empty cells.
    assert.ok(M.given[0] === true, 'cell 0 should be given');
    assert.ok(M.given[2] === false, 'cell 2 should be empty');
});

test('tour: install_step with selected sets selection', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    // Step 3 (placement) has selected: DEMO_CELL_A in its setup.
    M.sudoku_tour_install_step(3);
    assert.strictEqual(M.selected, DEMO_CELL_A);
});

test('tour: install_step with pre_place applies moves', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    // Step 6 (annuler) has pre_place: [{ index: DEMO_CELL_B, value: 3 }].
    M.sudoku_tour_install_step(6);
    assert.strictEqual(M.grid[DEMO_CELL_B], 3);
    assert.strictEqual(M.history.length, 1);
});

/* ---------- navigation ---------- */

test('tour: next advances through steps without actions', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(0);
    // Step 0 (objectif) has no action — next goes to step 1.
    M.on_sudoku_tour_next();
    assert.strictEqual(M.sudoku_tour_step_index, 1);
    // Step 1 (grille) has no action — next goes to step 2.
    M.on_sudoku_tour_next();
    assert.strictEqual(M.sudoku_tour_step_index, 2);
});

test('tour: next with action performs it and marks complete', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    // Step 2 (selection) has an action that selects DEMO_CELL_A.
    M.sudoku_tour_install_step(2);
    M.on_sudoku_tour_next();
    assert.strictEqual(M.selected, DEMO_CELL_A);
    assert.strictEqual(M.sudoku_tour_action_complete, true);
    // Next again advances to step 3.
    M.on_sudoku_tour_next();
    assert.strictEqual(M.sudoku_tour_step_index, 3);
    assert.strictEqual(M.sudoku_tour_action_complete, false);
});

test('tour: next on placement step places the digit', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(3);
    M.on_sudoku_tour_next();
    assert.strictEqual(M.grid[DEMO_CELL_A], 4);
    assert.strictEqual(M.history.length, 1);
    assert.strictEqual(M.sudoku_tour_action_complete, true);
});

test('tour: next on conflict step creates and reveals a conflict', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(4);
    M.on_sudoku_tour_next();
    assert.strictEqual(M.grid[DEMO_CELL_B], 3);
    // Cell 1 already has 3 — conflict exists and is revealed (Vérifier).
    assert.strictEqual(M.grid[1], 3);
    assert.ok(M.conflict_set.size > 0);
});

test('tour: next on hint step sets ghost state and hint info', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(5);
    M.on_sudoku_tour_next();
    assert.ok(M.hint_cell >= 0);
    assert.ok(M.hint_value >= 1 && M.hint_value <= 9);
    // The demo shows a teachable hint, not a bare solution digit.
    assert.strictEqual(M.hint_info.type, 'technique');
});

test('tour: next on undo step reverts the pre-placed move', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(6);
    assert.strictEqual(M.grid[DEMO_CELL_B], 3);
    M.on_sudoku_tour_next();
    assert.strictEqual(M.grid[DEMO_CELL_B], 0);
});

test('tour: next on gagne step triggers win', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(7);
    // Only one cell is empty in the almost-complete puzzle.
    assert.strictEqual(M.grid[DEMO_CELL_A], 0);
    assert.strictEqual(M.phase, M.PHASE_PLAYING);
    M.on_sudoku_tour_next();
    assert.strictEqual(M.grid[DEMO_CELL_A], 4);
    assert.strictEqual(M.phase, M.PHASE_WON);
    // Last step: completing the action marks the tour as completed.
    assert.strictEqual(M.sudoku_tour_completed, true);
});

test('tour: previous goes back one step', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(2);
    M.on_sudoku_tour_previous();
    assert.strictEqual(M.sudoku_tour_step_index, 1);
});

test('tour: previous at step 0 does nothing', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(0);
    M.on_sudoku_tour_previous();
    assert.strictEqual(M.sudoku_tour_step_index, 0);
});

test('tour: completing all steps marks tour as completed', () => {
    const M = load_tour(make_storage());
    M.new_game('easy');
    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(0);
    // Walk through all 8 steps.
    for (let i = 0; i < 20 && !M.sudoku_tour_completed; i++) {
        M.on_sudoku_tour_next();
    }
    assert.strictEqual(M.sudoku_tour_completed, true);
});

/* ---------- maybe_open ---------- */

test('tour: maybe_open returns false when already seen', () => {
    const storage = make_storage();
    storage.setItem('sudoku-guided-tour-seen', '1');
    const M = load_tour(storage);
    M.new_game('easy');
    assert.strictEqual(M.sudoku_tour_maybe_open(), false);
    assert.strictEqual(M.sudoku_tour_active, false);
});

/* ---------- save_suspended ---------- */

test('tour: persistence is suspended during tour', () => {
    const storage = make_storage();
    const M = load_tour(storage);
    M.new_game('easy');
    // Save exists after new_game. Capture the saved grid.
    const savedBefore = JSON.parse(storage.getItem('sudoku-game'));
    const gridBefore = savedBefore.grid.slice();

    M.sudoku_tour_begin();
    M.sudoku_tour_install_step(0);
    // Place a value in the demo — should NOT persist because save_suspended.
    M.place_value(DEMO_CELL_A, 4);
    const savedAfter = JSON.parse(storage.getItem('sudoku-game'));
    // The saved grid should be unchanged from before the tour.
    assert.deepStrictEqual(savedAfter.grid, gridBefore);
});
