/**
 * Sudoku — game engine.
 *
 * Pure game logic: grid representation, puzzle generation (full solution
 * then dig holes with uniqueness check), move validation, conflict
 * detection, undo history, and persistence. No DOM access here — the UI
 * module renders this state.
 *
 * The board is a flat 81-element array of numbers 0–9 (0 = empty).
 * Rows are indices 0–8, columns 0–8; index = row * 9 + col.
 * Box index = floor(row/3) * 3 + floor(col/3).
 *
 * Headless-safe: imports only ../storage.mjs, no DOM touches at module
 * evaluation time.
 */

import { save_json, load_json, remove_raw } from '../storage.mjs';

export var GRID_SIZE = 9;
export var CELL_COUNT = 81;
export var EMPTY = 0;

/* ---------- technique-based difficulty rating ----------

   Difficulty is rated by the hardest logical technique required to solve
   the puzzle without guessing, following the Sudoku Explainer (SE) approach
   described in the literature. A human-style solver applies techniques in
   order of increasing complexity; the puzzle's rating is the hardest
   technique it needed. Clue count is only used as a generation starting
   point, not as the difficulty metric itself.

   Technique hierarchy (easiest first):
     1. Naked single       — a cell has exactly one candidate
     2. Hidden single      — a digit fits in only one cell of a unit
     3. Locked candidates  — pointing / claiming (box-line intersection)
     4. Naked pair         — two cells in a unit share the same 2 candidates
     5. Hidden pair        — two digits in a unit are confined to the same 2 cells
     6. X-Wing             — rectangle pattern across two rows and two columns
     99. Backtracking      — logical techniques insufficient (very hard)
*/

export var TECHNIQUE_NONE = 0;
export var TECHNIQUE_NAKED_SINGLE = 1;
export var TECHNIQUE_HIDDEN_SINGLE = 2;
export var TECHNIQUE_LOCKED_CANDIDATES = 3;
export var TECHNIQUE_NAKED_PAIR = 4;
export var TECHNIQUE_HIDDEN_PAIR = 5;
export var TECHNIQUE_X_WING = 6;
export var TECHNIQUE_BACKTRACKING = 99;

// Difficulty tiers defined by the range of techniques required.
// min_technique/max_technique bound the hardest technique the puzzle may need.
// min_clues/max_clues bound the digging range (stop conditions).
// Difficulty tiers defined by the range of techniques required.
// min_technique/max_technique bound the hardest technique the puzzle may need.
// min_clues/max_clues bound the digging range (stop conditions).
export var DIFFICULTIES = {
    easy: {
        name: 'Facile',
        min_technique: TECHNIQUE_NAKED_SINGLE,
        max_technique: TECHNIQUE_HIDDEN_SINGLE,
        min_clues: 32, max_clues: 50
    },
    medium: {
        name: 'Moyen',
        min_technique: TECHNIQUE_LOCKED_CANDIDATES,
        max_technique: TECHNIQUE_HIDDEN_PAIR,
        min_clues: 24, max_clues: 38
    },
    hard: {
        name: 'Difficile',
        min_technique: TECHNIQUE_NAKED_PAIR,
        max_technique: TECHNIQUE_BACKTRACKING,
        min_clues: 22, max_clues: 32
    }
};

export var PHASE_PLAYING = 'playing';
export var PHASE_WON = 'won';

// --- Shared mutable state (owned here; other modules read via live
// --- bindings and write via the setters below) ---

// The puzzle as presented to the player (0 = empty cell to fill).
export var puzzle = null;
// The solution grid (complete, valid).
export var solution = null;
// The player's current grid (starts as a copy of puzzle).
export var grid = null;
// Which cells are "given" (part of the puzzle, not editable).
export var given = null;
// Undo stack: array of { index, prev, next } moves.
export var history = [];
// Current game phase.
export var phase = PHASE_PLAYING;
// Currently selected cell index (-1 = none).
export var selected = -1;
// Difficulty of the current game.
export var difficulty = 'medium';
// Save suspension flag (used by the guided tour).
export var save_suspended = false;
// Game counter: incremented on each new game, used to reject stale async work.
export var game_counter = 0;

// Setters (ES module imports are read-only; cross-module writes go through these).
export function set_puzzle(v) { puzzle = v; }
export function set_solution(v) { solution = v; }
export function set_grid(v) { grid = v; }
export function set_given(v) { given = v; }
export function set_history(v) { history = v; }
export function set_phase(v) { phase = v; }
export function set_selected(v) { selected = v; }
export function set_difficulty(v) { difficulty = v; }
export function set_save_suspended(v) { save_suspended = v; }

/* ---------- pure helpers ---------- */

export function row_of(index) { return Math.floor(index / 9); }
export function col_of(index) { return index % 9; }
export function box_of(index) {
    return Math.floor(row_of(index) / 3) * 3 + Math.floor(col_of(index) / 3);
}

// All 9 indices of the row containing `index`.
export function row_indices(index) {
    var r = row_of(index);
    var out = [];
    for (var c = 0; c < 9; c++) out.push(r * 9 + c);
    return out;
}

// All 9 indices of the column containing `index`.
export function col_indices(index) {
    var c = col_of(index);
    var out = [];
    for (var r = 0; r < 9; r++) out.push(r * 9 + c);
    return out;
}

// All 9 indices of the 3x3 box containing `index`.
export function box_indices(index) {
    var b = box_of(index);
    var br = Math.floor(b / 3) * 3;
    var bc = (b % 3) * 3;
    var out = [];
    for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) {
            out.push((br + r) * 9 + (bc + c));
        }
    }
    return out;
}

// All 20 peer indices (same row, column, or box, excluding self).
export function peer_indices(index) {
    var seen = {};
    var out = [];
    var groups = [row_indices(index), col_indices(index), box_indices(index)];
    for (var g = 0; g < groups.length; g++) {
        for (var i = 0; i < groups[g].length; i++) {
            var idx = groups[g][i];
            if (idx !== index && !seen[idx]) {
                seen[idx] = true;
                out.push(idx);
            }
        }
    }
    return out;
}

/* ---------- grid validation ---------- */

// Check whether placing `value` at `index` on `board` violates Sudoku rules.
// Returns true if the placement is legal (no duplicate in row/col/box).
export function is_valid_placement(board, index, value) {
    if (value < 1 || value > 9) return false;
    var peers = peer_indices(index);
    for (var i = 0; i < peers.length; i++) {
        if (board[peers[i]] === value) return false;
    }
    return true;
}

// Check whether a complete board is a valid Sudoku solution.
export function is_valid_solution(board) {
    if (!board || board.length !== CELL_COUNT) return false;
    for (var i = 0; i < CELL_COUNT; i++) {
        var v = board[i];
        if (v < 1 || v > 9) return false;
    }
    for (var i = 0; i < CELL_COUNT; i++) {
        if (!is_valid_placement(board, i, board[i])) return false;
    }
    return true;
}

// Find all cells on `board` that conflict with a peer (duplicate value
// in row/col/box). Returns a Set of conflicting indices.
export function find_conflicts(board) {
    var conflicts = new Set();
    for (var i = 0; i < CELL_COUNT; i++) {
        var v = board[i];
        if (v === EMPTY) continue;
        var peers = peer_indices(i);
        for (var p = 0; p < peers.length; p++) {
            if (board[peers[p]] === v) {
                conflicts.add(i);
                conflicts.add(peers[p]);
            }
        }
    }
    return conflicts;
}

// Check if the board is completely filled.
export function is_complete(board) {
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] === EMPTY) return false;
    }
    return true;
}

/* ---------- solver (backtracking with mrv heuristic) ---------- */

// Check that pre-filled cells on a board have no mutual conflicts.
// Returns true if all filled cells are legally placed relative to each other.
export function has_no_initial_conflicts(board) {
    for (var i = 0; i < CELL_COUNT; i++) {
        var v = board[i];
        if (v === EMPTY) continue;
        var peers = peer_indices(i);
        for (var p = 0; p < peers.length; p++) {
            if (board[peers[p]] === v) return false;
        }
    }
    return true;
}

// Count solutions for a board, up to `limit`. Used to verify uniqueness
// during puzzle generation. Returns the count (capped at `limit`).
export function count_solutions(board, limit) {
    if (limit === undefined) limit = 2;
    if (!has_no_initial_conflicts(board)) return 0;
    var work = board.slice();
    var count = 0;

    function solve() {
        if (count >= limit) return;
        // Find the empty cell with the fewest candidates (MRV).
        var best = -1;
        var best_candidates = null;
        for (var i = 0; i < CELL_COUNT; i++) {
            if (work[i] !== EMPTY) continue;
            var candidates = [];
            for (var v = 1; v <= 9; v++) {
                if (is_valid_placement(work, i, v)) candidates.push(v);
            }
            if (candidates.length === 0) return; // dead end
            if (best_candidates === null || candidates.length < best_candidates.length) {
                best = i;
                best_candidates = candidates;
                if (candidates.length === 1) break;
            }
        }
        if (best === -1) {
            count++;
            return;
        }
        for (var c = 0; c < best_candidates.length; c++) {
            work[best] = best_candidates[c];
            solve();
            work[best] = EMPTY;
            if (count >= limit) return;
        }
    }

    solve();
    return count;
}

// Solve a board in place. Returns true if solvable.
export function solve_board(board) {
    if (!has_no_initial_conflicts(board)) return false;
    var work = board.slice();
    var result = solve_in_place(work);
    if (result) {
        for (var i = 0; i < CELL_COUNT; i++) board[i] = work[i];
    }
    return result;
}

function solve_in_place(work) {
    var best = -1;
    var best_candidates = null;
    for (var i = 0; i < CELL_COUNT; i++) {
        if (work[i] !== EMPTY) continue;
        var candidates = [];
        for (var v = 1; v <= 9; v++) {
            if (is_valid_placement(work, i, v)) candidates.push(v);
        }
        if (candidates.length === 0) return false;
        if (best_candidates === null || candidates.length < best_candidates.length) {
            best = i;
            best_candidates = candidates;
            if (candidates.length === 1) break;
        }
    }
    if (best === -1) return true;
    for (var c = 0; c < best_candidates.length; c++) {
        work[best] = best_candidates[c];
        if (solve_in_place(work)) return true;
        work[best] = EMPTY;
    }
    return false;
}

/* ---------- human-style logical solver (for difficulty rating) ----------

   Candidates are represented as 9-bit masks: bit (d-1) set means digit d
   is still possible in that cell. Each technique function tries to make
   progress — either placing a digit or eliminating candidates — and
   returns true if it changed anything. logical_solve() applies techniques
   in order of increasing difficulty until the grid is solved or no
   technique applies, tracking the hardest technique used.
*/

// Compute the candidate mask for a single cell.
export function compute_candidates(board, index) {
    if (board[index] !== EMPTY) return 0;
    var mask = 0x1FF; // bits 0-8 set = digits 1-9 all possible
    var peers = peer_indices(index);
    for (var i = 0; i < peers.length; i++) {
        var v = board[peers[i]];
        if (v !== EMPTY) mask &= ~(1 << (v - 1));
    }
    return mask;
}

// Compute candidate masks for all 81 cells.
export function compute_all_candidates(board) {
    var candidates = new Array(CELL_COUNT);
    for (var i = 0; i < CELL_COUNT; i++) {
        candidates[i] = compute_candidates(board, i);
    }
    return candidates;
}

// Count set bits in a 9-bit mask.
export function popcount9(mask) {
    var count = 0;
    for (var d = 0; d < 9; d++) {
        if (mask & (1 << d)) count++;
    }
    return count;
}

// Extract the digit from a single-bit mask.
function mask_to_digit(mask) {
    for (var d = 0; d < 9; d++) {
        if (mask & (1 << d)) return d + 1;
    }
    return 0;
}

// Cached list of all 27 units (9 rows + 9 columns + 9 boxes).
var ALL_UNITS = null;
function get_all_units() {
    if (ALL_UNITS) return ALL_UNITS;
    var units = [];
    for (var r = 0; r < 9; r++) {
        var row = [];
        for (var c = 0; c < 9; c++) row.push(r * 9 + c);
        units.push(row);
    }
    for (var c = 0; c < 9; c++) {
        var col = [];
        for (var r = 0; r < 9; r++) col.push(r * 9 + c);
        units.push(col);
    }
    for (var b = 0; b < 9; b++) {
        var br = Math.floor(b / 3) * 3;
        var bc = (b % 3) * 3;
        var box = [];
        for (var r = 0; r < 3; r++) {
            for (var c = 0; c < 3; c++) box.push((br + r) * 9 + (bc + c));
        }
        units.push(box);
    }
    ALL_UNITS = units;
    return units;
}

// Technique 1: Naked single — a cell with exactly one candidate.
// Places the digit on the board. Returns true if a placement was made.
function apply_naked_single(board, candidates) {
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] === EMPTY && popcount9(candidates[i]) === 1) {
            board[i] = mask_to_digit(candidates[i]);
            return true;
        }
    }
    return false;
}

// Technique 2: Hidden single — within a unit, a digit has only one possible cell.
// Places the digit on the board. Returns true if a placement was made.
function apply_hidden_single(board, candidates) {
    var units = get_all_units();
    for (var u = 0; u < units.length; u++) {
        var unit = units[u];
        for (var d = 1; d <= 9; d++) {
            var bit = 1 << (d - 1);
            var already_placed = false;
            for (var i = 0; i < 9; i++) {
                if (board[unit[i]] === d) { already_placed = true; break; }
            }
            if (already_placed) continue;
            var count = 0;
            var last_idx = -1;
            for (var i = 0; i < 9; i++) {
                var idx = unit[i];
                if (board[idx] === EMPTY && (candidates[idx] & bit)) {
                    count++;
                    last_idx = idx;
                }
            }
            if (count === 1) {
                board[last_idx] = d;
                return true;
            }
        }
    }
    return false;
}

// Technique 3: Locked candidates (pointing + claiming).
// Pointing: within a box, if all candidates for digit d lie in one row/col,
//   eliminate d from that row/col outside the box.
// Claiming: within a row/col, if all candidates for digit d lie in one box,
//   eliminate d from that box outside the row/col.
// Returns true if any elimination was made.
function apply_locked_candidates(board, candidates) {
    var changed = false;
    // Pointing: box → row/col
    for (var b = 0; b < 9; b++) {
        var br = Math.floor(b / 3) * 3;
        var bc = (b % 3) * 3;
        for (var d = 1; d <= 9; d++) {
            var bit = 1 << (d - 1);
            var rows = {};
            var cols = {};
            for (var r = 0; r < 3; r++) {
                for (var c = 0; c < 3; c++) {
                    var idx = (br + r) * 9 + (bc + c);
                    if (board[idx] === EMPTY && (candidates[idx] & bit)) {
                        rows[br + r] = true;
                        cols[bc + c] = true;
                    }
                }
            }
            var row_keys = Object.keys(rows);
            var col_keys = Object.keys(cols);
            if (row_keys.length === 1) {
                var rr = parseInt(row_keys[0]);
                for (var c = 0; c < 9; c++) {
                    if (c < bc || c >= bc + 3) {
                        var idx = rr * 9 + c;
                        if (board[idx] === EMPTY && (candidates[idx] & bit)) {
                            candidates[idx] &= ~bit;
                            changed = true;
                        }
                    }
                }
            }
            if (col_keys.length === 1) {
                var cc = parseInt(col_keys[0]);
                for (var r = 0; r < 9; r++) {
                    if (r < br || r >= br + 3) {
                        var idx = r * 9 + cc;
                        if (board[idx] === EMPTY && (candidates[idx] & bit)) {
                            candidates[idx] &= ~bit;
                            changed = true;
                        }
                    }
                }
            }
        }
    }
    // Claiming: row/col → box
    for (var u = 0; u < 18; u++) {
        var is_row = u < 9;
        var unit_idx = is_row ? u : u - 9;
        for (var d = 1; d <= 9; d++) {
            var bit = 1 << (d - 1);
            var boxes = {};
            for (var i = 0; i < 9; i++) {
                var idx = is_row ? unit_idx * 9 + i : i * 9 + unit_idx;
                if (board[idx] === EMPTY && (candidates[idx] & bit)) {
                    boxes[box_of(idx)] = true;
                }
            }
            var box_keys = Object.keys(boxes);
            if (box_keys.length === 1) {
                var b = parseInt(box_keys[0]);
                var br = Math.floor(b / 3) * 3;
                var bc = (b % 3) * 3;
                for (var r = 0; r < 3; r++) {
                    for (var c = 0; c < 3; c++) {
                        var idx = (br + r) * 9 + (bc + c);
                        var in_unit = is_row ? (row_of(idx) === unit_idx) : (col_of(idx) === unit_idx);
                        if (!in_unit && board[idx] === EMPTY && (candidates[idx] & bit)) {
                            candidates[idx] &= ~bit;
                            changed = true;
                        }
                    }
                }
            }
        }
    }
    return changed;
}

// Technique 4: Naked pair — two cells in a unit share the same 2 candidates.
// Eliminates those candidates from all other cells in the unit.
function apply_naked_pairs(board, candidates) {
    var changed = false;
    var units = get_all_units();
    for (var u = 0; u < units.length; u++) {
        var unit = units[u];
        for (var i = 0; i < 9; i++) {
            var idx1 = unit[i];
            if (board[idx1] !== EMPTY) continue;
            var mask1 = candidates[idx1];
            if (popcount9(mask1) !== 2) continue;
            for (var j = i + 1; j < 9; j++) {
                var idx2 = unit[j];
                if (board[idx2] !== EMPTY) continue;
                if (candidates[idx2] === mask1) {
                    for (var k = 0; k < 9; k++) {
                        var idx = unit[k];
                        if (idx !== idx1 && idx !== idx2 && board[idx] === EMPTY) {
                            var old = candidates[idx];
                            candidates[idx] &= ~mask1;
                            if (candidates[idx] !== old) changed = true;
                        }
                    }
                }
            }
        }
    }
    return changed;
}

// Technique 5: Hidden pair — two digits in a unit are confined to the same
// two cells. Eliminates all other candidates from those two cells.
function apply_hidden_pairs(board, candidates) {
    var changed = false;
    var units = get_all_units();
    for (var u = 0; u < units.length; u++) {
        var unit = units[u];
        for (var d1 = 1; d1 <= 9; d1++) {
            var bit1 = 1 << (d1 - 1);
            var cells1 = [];
            for (var i = 0; i < 9; i++) {
                var idx = unit[i];
                if (board[idx] === EMPTY && (candidates[idx] & bit1)) cells1.push(idx);
            }
            if (cells1.length !== 2) continue;
            for (var d2 = d1 + 1; d2 <= 9; d2++) {
                var bit2 = 1 << (d2 - 1);
                var cells2 = [];
                for (var i = 0; i < 9; i++) {
                    var idx = unit[i];
                    if (board[idx] === EMPTY && (candidates[idx] & bit2)) cells2.push(idx);
                }
                if (cells2.length !== 2) continue;
                if (cells1[0] === cells2[0] && cells1[1] === cells2[1]) {
                    var pair_mask = bit1 | bit2;
                    for (var k = 0; k < 2; k++) {
                        var idx = cells1[k];
                        var old = candidates[idx];
                        candidates[idx] &= pair_mask;
                        if (candidates[idx] !== old) changed = true;
                    }
                }
            }
        }
    }
    return changed;
}

// Technique 6: X-Wing — a digit forms a rectangle across two rows and two
// columns (or vice versa). Eliminates the digit from the rest of those
// columns (or rows).
function apply_x_wing(board, candidates) {
    var changed = false;
    for (var d = 1; d <= 9; d++) {
        var bit = 1 << (d - 1);
        // Row-based X-Wing: find rows where d has exactly 2 candidate positions
        var row_positions = [];
        for (var r = 0; r < 9; r++) {
            var positions = [];
            for (var c = 0; c < 9; c++) {
                var idx = r * 9 + c;
                if (board[idx] === EMPTY && (candidates[idx] & bit)) positions.push(c);
            }
            if (positions.length === 2) row_positions.push({ row: r, cols: positions });
        }
        for (var i = 0; i < row_positions.length; i++) {
            for (var j = i + 1; j < row_positions.length; j++) {
                var a = row_positions[i];
                var b = row_positions[j];
                if (a.cols[0] === b.cols[0] && a.cols[1] === b.cols[1]) {
                    var c1 = a.cols[0];
                    var c2 = a.cols[1];
                    for (var r = 0; r < 9; r++) {
                        if (r !== a.row && r !== b.row) {
                            var idx1 = r * 9 + c1;
                            var idx2 = r * 9 + c2;
                            if (board[idx1] === EMPTY && (candidates[idx1] & bit)) {
                                candidates[idx1] &= ~bit; changed = true;
                            }
                            if (board[idx2] === EMPTY && (candidates[idx2] & bit)) {
                                candidates[idx2] &= ~bit; changed = true;
                            }
                        }
                    }
                }
            }
        }
        // Column-based X-Wing
        var col_positions = [];
        for (var c = 0; c < 9; c++) {
            var positions = [];
            for (var r = 0; r < 9; r++) {
                var idx = r * 9 + c;
                if (board[idx] === EMPTY && (candidates[idx] & bit)) positions.push(r);
            }
            if (positions.length === 2) col_positions.push({ col: c, rows: positions });
        }
        for (var i = 0; i < col_positions.length; i++) {
            for (var j = i + 1; j < col_positions.length; j++) {
                var a = col_positions[i];
                var b = col_positions[j];
                if (a.rows[0] === b.rows[0] && a.rows[1] === b.rows[1]) {
                    var r1 = a.rows[0];
                    var r2 = a.rows[1];
                    for (var c = 0; c < 9; c++) {
                        if (c !== a.col && c !== b.col) {
                            var idx1 = r1 * 9 + c;
                            var idx2 = r2 * 9 + c;
                            if (board[idx1] === EMPTY && (candidates[idx1] & bit)) {
                                candidates[idx1] &= ~bit; changed = true;
                            }
                            if (board[idx2] === EMPTY && (candidates[idx2] & bit)) {
                                candidates[idx2] &= ~bit; changed = true;
                            }
                        }
                    }
                }
            }
        }
    }
    return changed;
}

// Solve a board using only human-style logical techniques.
// Returns { solved, hardest_technique, steps }.
// hardest_technique is the highest technique level that was needed.
// If solved is false, the puzzle requires backtracking (or is invalid).
export function logical_solve(board) {
    var work = board.slice();
    var hardest = TECHNIQUE_NONE;
    var steps = 0;
    var max_steps = 1000;
    var candidates = compute_all_candidates(work);

    while (steps < max_steps) {
        if (is_complete(work)) {
            return { solved: true, hardest_technique: hardest, steps: steps };
        }

        // Check for contradiction: any empty cell with zero candidates
        for (var i = 0; i < CELL_COUNT; i++) {
            if (work[i] === EMPTY && candidates[i] === 0) {
                return { solved: false, hardest_technique: TECHNIQUE_BACKTRACKING, steps: steps };
            }
        }

        // Placement techniques modify `work` — recompute candidates after.
        if (apply_naked_single(work, candidates)) {
            if (hardest < TECHNIQUE_NAKED_SINGLE) hardest = TECHNIQUE_NAKED_SINGLE;
            steps++;
            candidates = compute_all_candidates(work);
            continue;
        }

        if (apply_hidden_single(work, candidates)) {
            if (hardest < TECHNIQUE_HIDDEN_SINGLE) hardest = TECHNIQUE_HIDDEN_SINGLE;
            steps++;
            candidates = compute_all_candidates(work);
            continue;
        }

        // Elimination techniques modify `candidates` in place — keep them.
        // Loop back to re-check for singles unlocked by the eliminations.
        if (apply_locked_candidates(work, candidates)) {
            if (hardest < TECHNIQUE_LOCKED_CANDIDATES) hardest = TECHNIQUE_LOCKED_CANDIDATES;
            steps++;
            continue;
        }

        if (apply_naked_pairs(work, candidates)) {
            if (hardest < TECHNIQUE_NAKED_PAIR) hardest = TECHNIQUE_NAKED_PAIR;
            steps++;
            continue;
        }

        if (apply_hidden_pairs(work, candidates)) {
            if (hardest < TECHNIQUE_HIDDEN_PAIR) hardest = TECHNIQUE_HIDDEN_PAIR;
            steps++;
            continue;
        }

        if (apply_x_wing(work, candidates)) {
            if (hardest < TECHNIQUE_X_WING) hardest = TECHNIQUE_X_WING;
            steps++;
            continue;
        }

        // No technique applies and grid is not complete
        break;
    }

    return {
        solved: is_complete(work),
        hardest_technique: hardest,
        steps: steps
    };
}

// Rate a puzzle's difficulty by the hardest logical technique required.
// Returns a TECHNIQUE_* constant. Returns TECHNIQUE_BACKTRACKING if the
// puzzle cannot be solved by logical techniques alone.
export function rate_difficulty(puzzle) {
    var result = logical_solve(puzzle);
    if (result.solved) return result.hardest_technique;
    return TECHNIQUE_BACKTRACKING;
}

/* ---------- puzzle generation ---------- */

// Generate a complete, valid, random Sudoku solution grid.
export function generate_solution() {
    var board = new Array(CELL_COUNT).fill(EMPTY);
    fill_diagonal_boxes(board);
    solve_in_place(board);
    return board;
}

// Fill the three diagonal 3x3 boxes with random valid digits.
// This seeds the solver so each generated solution is distinct.
function fill_diagonal_boxes(board) {
    for (var box = 0; box < 9; box += 4) {
        var br = Math.floor(box / 3) * 3;
        var bc = (box % 3) * 3;
        var cells = [];
        for (var r = 0; r < 3; r++) {
            for (var c = 0; c < 3; c++) {
                cells.push((br + r) * 9 + (bc + c));
            }
        }
        var digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        shuffle(digits);
        for (var i = 0; i < 9; i++) {
            board[cells[i]] = digits[i];
        }
    }
}

// Fisher-Yates shuffle in place.
export function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
    }
    return arr;
}

// Dig holes progressively from a solution, rating periodically.
// Returns { match, puzzle, score } where match is true if the rating
// entered the target range, and score measures how close the best
// fallback was (lower is better).
function dig_and_rate(sol, config) {
    var puz = sol.slice();
    var indices = [];
    for (var i = 0; i < CELL_COUNT; i++) indices.push(i);
    shuffle(indices);

    var best_puz = null;
    var best_score = -1;
    var dig_count = 0;
    var clues = CELL_COUNT;

    for (var k = 0; k < CELL_COUNT; k++) {
        var idx = indices[k];
        var backup = puz[idx];
        puz[idx] = EMPTY;

        if (count_solutions(puz, 2) !== 1) {
            puz[idx] = backup;
            continue;
        }

        dig_count++;
        clues--;

        // Rate periodically once we're in the interesting clue range.
        if (dig_count % 2 === 0 && clues <= config.max_clues + 5) {
            var rating = rate_difficulty(puz);

            if (rating >= config.min_technique && rating <= config.max_technique) {
                return { match: true, puzzle: puz.slice(), score: 0 };
            }

            var score = rating < config.min_technique
                ? config.min_technique - rating
                : rating - config.max_technique;
            if (best_score < 0 || score < best_score) {
                best_score = score;
                best_puz = puz.slice();
            }

            // Overshot: further digging only makes it harder.
            if (rating > config.max_technique) {
                break;
            }
        }

        if (clues <= config.min_clues) {
            break;
        }
    }

    // Final check on the end state.
    var final_rating = rate_difficulty(puz);
    if (final_rating >= config.min_technique && final_rating <= config.max_technique) {
        return { match: true, puzzle: puz.slice(), score: 0 };
    }

    var final_score = final_rating < config.min_technique
        ? config.min_technique - final_rating
        : final_rating - config.max_technique;
    if (best_score < 0 || final_score < best_score) {
        best_score = final_score;
        best_puz = puz.slice();
    }

    return { match: false, puzzle: best_puz || puz.slice(), score: best_score };
}

// Generate a puzzle with a unique solution at the given difficulty.
// Tries multiple random solutions, digging progressively on each and
// rating with the logical solver. Returns the first puzzle whose rating
// falls within the target tier's technique range, or the closest match.
// Returns { puzzle, solution }.
export function generate_puzzle(diff) {
    if (!DIFFICULTIES[diff]) diff = 'medium';
    var config = DIFFICULTIES[diff];
    var max_solutions = 8;
    var best_puz = null;
    var best_sol = null;
    var best_score = -1;

    for (var attempt = 0; attempt < max_solutions; attempt++) {
        var sol = generate_solution();
        var result = dig_and_rate(sol, config);

        if (result.match) {
            return { puzzle: result.puzzle, solution: sol };
        }

        if (best_score < 0 || result.score < best_score) {
            best_score = result.score;
            best_puz = result.puzzle;
            best_sol = sol;
        }
    }

    return { puzzle: best_puz, solution: best_sol };
}

/* ---------- game lifecycle ---------- */

export function new_game(diff) {
    if (!DIFFICULTIES[diff]) diff = 'medium';
    var gen = generate_puzzle(diff);
    puzzle = gen.puzzle;
    solution = gen.solution;
    grid = gen.puzzle.slice();
    given = gen.puzzle.map(function(v) { return v !== EMPTY; });
    history = [];
    phase = PHASE_PLAYING;
    selected = -1;
    difficulty = diff;
    game_counter++;
    persist_game();
}

// Place a value at a cell. Returns true if the move was accepted.
export function place_value(index, value) {
    if (phase !== PHASE_PLAYING) return false;
    if (index < 0 || index >= CELL_COUNT) return false;
    if (given[index]) return false;
    if (value < 0 || value > 9) return false;
    if (grid[index] === value) return false;

    var prev = grid[index];
    grid[index] = value;
    history.push({ index: index, prev: prev, next: value });

    // Check for win: board complete and matches solution.
    if (is_complete(grid) && is_valid_solution(grid)) {
        phase = PHASE_WON;
    }
    persist_game();
    return true;
}

// Undo the last move. Returns true if a move was undone.
export function undo() {
    if (history.length === 0) return false;
    var move = history.pop();
    grid[move.index] = move.prev;
    if (phase === PHASE_WON) phase = PHASE_PLAYING;
    persist_game();
    return true;
}

// Erase a cell (set to EMPTY). Equivalent to place_value(index, 0).
export function erase_cell(index) {
    return place_value(index, EMPTY);
}

// Get a hint: reveal the correct value for a random empty cell.
// Returns the index that was filled, or -1 if no empty cell exists.
export function hint() {
    if (phase !== PHASE_PLAYING || !solution) return -1;
    var empty_cells = [];
    for (var i = 0; i < CELL_COUNT; i++) {
        if (!given[i] && grid[i] === EMPTY) empty_cells.push(i);
    }
    if (empty_cells.length === 0) return -1;
    var idx = empty_cells[Math.floor(Math.random() * empty_cells.length)];
    place_value(idx, solution[idx]);
    return idx;
}

/* ---------- persistence ---------- */

export var GAME_STORAGE_KEY = 'sudoku-game';

export function persist_game() {
    if (save_suspended) return;
    if (!puzzle) return;
    if (phase === PHASE_WON) {
        // Keep the won game saved so the completed board survives reload.
        save_json(GAME_STORAGE_KEY, serialize());
        return;
    }
    save_json(GAME_STORAGE_KEY, serialize());
}

export function clear_saved_game() {
    remove_raw(GAME_STORAGE_KEY);
}

function serialize() {
    return {
        puzzle: puzzle,
        solution: solution,
        grid: grid,
        given: given,
        history: history,
        phase: phase,
        difficulty: difficulty
    };
}

// Validate and restore a saved game. Returns true on success.
export function restore_game() {
    var data = load_json(GAME_STORAGE_KEY);
    if (!data) return false;
    if (!Array.isArray(data.puzzle) || data.puzzle.length !== CELL_COUNT) return false;
    if (!Array.isArray(data.solution) || data.solution.length !== CELL_COUNT) return false;
    if (!Array.isArray(data.grid) || data.grid.length !== CELL_COUNT) return false;
    if (!Array.isArray(data.given) || data.given.length !== CELL_COUNT) return false;
    if (!Array.isArray(data.history)) return false;
    if (!DIFFICULTIES[data.difficulty]) return false;
    if (data.phase !== PHASE_PLAYING && data.phase !== PHASE_WON) return false;
    if (!is_valid_solution(data.solution)) return false;

    puzzle = data.puzzle;
    solution = data.solution;
    grid = data.grid;
    given = data.given;
    history = data.history;
    phase = data.phase;
    difficulty = data.difficulty;
    selected = -1;
    game_counter++;
    return true;
}
