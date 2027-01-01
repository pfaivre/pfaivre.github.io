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
 * Difficulty rating is delegated to sudoku-logic-solver.mjs, which
 * implements a human-style logical solver (naked/hidden singles, locked
 * candidates, pairs, X-Wing) following the Sudoku Explainer approach.
 *
 * Headless-safe: imports only ../storage.mjs and ./sudoku-logic-solver.mjs,
 * no DOM touches at module evaluation time. Circular import with the logic
 * solver is safe: all cross-module access happens at call time.
 */

import { save_json, load_json, remove_raw } from '../storage.mjs';
import {
    TECHNIQUE_NONE, TECHNIQUE_NAKED_SINGLE, TECHNIQUE_HIDDEN_SINGLE,
    TECHNIQUE_LOCKED_CANDIDATES, TECHNIQUE_NAKED_PAIR, TECHNIQUE_HIDDEN_PAIR,
    TECHNIQUE_X_WING, TECHNIQUE_BACKTRACKING,
    compute_candidates, compute_all_candidates, popcount9,
    logical_solve, rate_difficulty,
    find_naked_single, find_hidden_single, find_locked_candidates,
    find_naked_pair, find_hidden_pair, find_x_wing
} from './sudoku-logic-solver.mjs';

// Re-export logic-solver symbols for consumers that import from the engine.
export {
    TECHNIQUE_NONE, TECHNIQUE_NAKED_SINGLE, TECHNIQUE_HIDDEN_SINGLE,
    TECHNIQUE_LOCKED_CANDIDATES, TECHNIQUE_NAKED_PAIR, TECHNIQUE_HIDDEN_PAIR,
    TECHNIQUE_X_WING, TECHNIQUE_BACKTRACKING,
    compute_candidates, compute_all_candidates, popcount9,
    logical_solve, rate_difficulty,
    find_naked_single, find_hidden_single, find_locked_candidates,
    find_naked_pair, find_hidden_pair, find_x_wing
};

export var CELL_COUNT = 81;
export var EMPTY = 0;

// Difficulty tiers defined by the range of techniques required.
// min_technique/max_technique bound the hardest technique the puzzle may need.
// min_clues/max_clues bound the digging range (stop conditions).
//
// The technique ranges are LITERAL values matching the solver's TECHNIQUE_*
// constants (1 naked single, 2 hidden single, 3 locked candidates, 4 naked
// pair, 5 hidden pair, 6 X-Wing, 99 backtracking) — keep in sync with
// sudoku-logic-solver.mjs. They cannot reference the constants directly:
// the engine and the solver form a circular import (the solver imports
// coordinate helpers from the engine), and in the browser the engine's
// module body evaluates BEFORE the solver's, so imported bindings would
// still be undefined here and every difficulty would generate the same
// easy fallback puzzle. Cross-module access must happen at call time,
// never at module-evaluation time.
export var DIFFICULTIES = {
    easy: {
        name: 'Facile',
        min_technique: 1,   // TECHNIQUE_NAKED_SINGLE
        max_technique: 2,   // TECHNIQUE_HIDDEN_SINGLE
        min_clues: 32, max_clues: 50
    },
    medium: {
        name: 'Moyen',
        min_technique: 3,   // TECHNIQUE_LOCKED_CANDIDATES
        max_technique: 5,   // TECHNIQUE_HIDDEN_PAIR
        min_clues: 24, max_clues: 38
    },
    hard: {
        name: 'Difficile',
        min_technique: 4,   // TECHNIQUE_NAKED_PAIR
        max_technique: 99,  // TECHNIQUE_BACKTRACKING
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
// Redo stack: moves popped by undo(), cleared by any new move.
export var redo_stack = [];
// Current game phase.
export var phase = PHASE_PLAYING;
// Currently selected cell index (-1 = none).
export var selected = -1;
// Difficulty of the current game.
export var difficulty = 'medium';
// Date ('YYYY-MM-DD') of the current daily challenge, null for regular games.
export var daily_date = null;
// Whether hints are enabled for this game.
export var hints_enabled = true;
// Whether peer and same-value highlights are shown.
export var highlights_enabled = true;
// Ghost hint: cell index (-1 = none) and proposed value (0 = none).
// The ghost is a visual preview only — it does not modify the grid.
export var hint_cell = -1;
export var hint_value = 0;
// Save suspension flag (used by the guided tour to avoid persisting demo state).
export var save_suspended = false;

// Setters (ES module imports are read-only; cross-module writes go through these).
export function set_puzzle(v) { puzzle = v; }
export function set_solution(v) { solution = v; }
export function set_grid(v) { grid = v; }
export function set_given(v) { given = v; }
export function set_history(v) { history = v; }
export function set_redo_stack(v) { redo_stack = v; }
export function set_phase(v) { phase = v; }
export function set_selected(v) { selected = v; }
export function set_difficulty(v) { difficulty = v; }
export function set_daily_date(v) { daily_date = v; }
export function set_hints_enabled(v) { hints_enabled = v; }
export function set_highlights_enabled(v) { highlights_enabled = v; }
export function set_hint_cell(v) { hint_cell = v; }
export function set_hint_value(v) { hint_value = v; }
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

// Cached peer indices: deterministic per cell, computed once on first use.
var PEER_CACHE = null;

// All 20 peer indices (same row, column, or box, excluding self).
export function peer_indices(index) {
    if (!PEER_CACHE) {
        PEER_CACHE = new Array(CELL_COUNT);
        for (var i = 0; i < CELL_COUNT; i++) {
            var seen = {};
            var peers = [];
            var groups = [row_indices(i), col_indices(i), box_indices(i)];
            for (var g = 0; g < groups.length; g++) {
                for (var j = 0; j < groups[g].length; j++) {
                    var idx = groups[g][j];
                    if (idx !== i && !seen[idx]) {
                        seen[idx] = true;
                        peers.push(idx);
                    }
                }
            }
            PEER_CACHE[i] = peers;
        }
    }
    return PEER_CACHE[index];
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
// in row/col/box). Returns a Set of conflicting indices. Pure: the caller
// decides when to check (the UI runs it on demand via the « Vérifier »
// button, not on every render).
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

/* ---------- puzzle generation ---------- */

// Generate a complete, valid, random Sudoku solution grid.
// `rng` defaults to Math.random; pass a seeded PRNG (make_rng) for
// deterministic generation (daily challenge).
export function generate_solution(rng) {
    var board = new Array(CELL_COUNT).fill(EMPTY);
    fill_diagonal_boxes(board, rng);
    solve_in_place(board);
    return board;
}

// Fill the three diagonal 3x3 boxes with random valid digits.
// This seeds the solver so each generated solution is distinct.
function fill_diagonal_boxes(board, rng) {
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
        shuffle(digits, rng);
        for (var i = 0; i < 9; i++) {
            board[cells[i]] = digits[i];
        }
    }
}

// Fisher-Yates shuffle in place. `rng` defaults to Math.random.
export function shuffle(arr, rng) {
    var rand = rng || Math.random;
    for (var i = arr.length - 1; i > 0; i--) {
        var j = Math.floor(rand() * (i + 1));
        var tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
    }
    return arr;
}

/* ---------- daily challenge (deterministic generation) ---------- */

// Deterministic PRNG (mulberry32): the same seed always produces the
// same sequence, so a seeded generation yields the same puzzle.
export function make_rng(seed) {
    var a = seed >>> 0;
    return function() {
        a |= 0;
        a = a + 0x6D2B79F5 | 0;
        var t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

// FNV-1a hash of a date string into a 32-bit seed.
export function daily_seed(date_str) {
    var h = 2166136261;
    for (var i = 0; i < date_str.length; i++) {
        h ^= date_str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

// The daily challenge rotates through the three difficulty tiers,
// one per day, deterministically from the date.
export function daily_difficulty(date_str) {
    var parts = date_str.split('-');
    var day_number = Math.floor(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]) / 86400000);
    var tiers = ['easy', 'medium', 'hard'];
    return tiers[((day_number % 3) + 3) % 3];
}

// Format a Date as 'YYYY-MM-DD' in local time (the daily challenge key).
export function date_string(d) {
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
}

// Dig holes progressively from a solution, rating at every step.
// Returns { match, puzzle, score } where match is true if the rating
// entered the target range, and score measures how close the best
// fallback was (lower is better).
//
// Note: some solutions cannot produce puzzles in certain technique ranges
// at any clue count (the rating jumps discontinuously, e.g. from 2 to 99).
// Rating at every dig ensures we never skip a transient in-range state.
function dig_and_rate(sol, config, rng) {
    var puz = sol.slice();
    var indices = [];
    for (var i = 0; i < CELL_COUNT; i++) indices.push(i);
    shuffle(indices, rng);

    var best_puz = null;
    var best_score = -1;
    var clues = CELL_COUNT;

    for (var k = 0; k < CELL_COUNT; k++) {
        var idx = indices[k];
        var backup = puz[idx];
        puz[idx] = EMPTY;

        if (count_solutions(puz, 2) !== 1) {
            puz[idx] = backup;
            continue;
        }

        clues--;

        // Rate at every dig once we're in the interesting clue range.
        // Rating every dig (not every N) catches narrow transition zones
        // where the rating passes through the target range between two
        // adjacent clue counts.
        if (clues <= config.max_clues + 5) {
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
//
// Some solutions cannot produce puzzles in certain technique ranges at
// any clue count (the difficulty rating jumps discontinuously as clues
// are removed). Trying more solutions increases the chance of finding
// one that can hit the target range.
// Returns { puzzle, solution }. `rng` defaults to Math.random; pass a
// seeded PRNG (make_rng) for deterministic generation (daily challenge).
export function generate_puzzle(diff, rng) {
    if (!DIFFICULTIES[diff]) diff = 'medium';
    var config = DIFFICULTIES[diff];
    var max_solutions = 16;
    var best_puz = null;
    var best_sol = null;
    var best_score = -1;

    for (var attempt = 0; attempt < max_solutions; attempt++) {
        var sol = generate_solution(rng);
        var result = dig_and_rate(sol, config, rng);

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

// Shared setup for a fresh game (regular or daily challenge).
function start_game(gen, diff, options) {
    puzzle = gen.puzzle;
    solution = gen.solution;
    grid = gen.puzzle.slice();
    given = gen.puzzle.map(function(v) { return v !== EMPTY; });
    history = [];
    redo_stack = [];
    phase = PHASE_PLAYING;
    selected = -1;
    difficulty = diff;
    hints_enabled = !options || options.hints_enabled !== false;
    highlights_enabled = !options || options.highlights_enabled !== false;
    hint_cell = -1;
    hint_value = 0;
}

export function new_game(diff, options) {
    if (!DIFFICULTIES[diff]) diff = 'medium';
    daily_date = null;
    start_game(generate_puzzle(diff), diff, options);
    persist_game();
}

// Start the daily challenge for the given date ('YYYY-MM-DD'): the same
// grid for every player, with a difficulty that rotates daily. Generation
// is seeded from the date, so the puzzle is identical on every device.
// Hints are disabled: every player faces the same grid under the same
// conditions.
export function new_daily_game(date_str) {
    var diff = daily_difficulty(date_str);
    var gen = generate_puzzle(diff, make_rng(daily_seed(date_str)));
    start_game(gen, diff, { hints_enabled: false });
    daily_date = date_str;
    persist_game();
}

// Clear the ghost hint preview.
export function clear_hint() {
    hint_cell = -1;
    hint_value = 0;
}

// Place a value at a cell. Returns true if the move was accepted.
export function place_value(index, value) {
    if (phase !== PHASE_PLAYING) return false;
    if (index < 0 || index >= CELL_COUNT) return false;
    if (given[index]) return false;
    if (value < 0 || value > 9) return false;
    if (grid[index] === value) return false;

    clear_hint();
    var prev = grid[index];
    grid[index] = value;
    history.push({ index: index, prev: prev, next: value });
    // A new move invalidates any undone moves.
    redo_stack = [];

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
    clear_hint();
    var move = history.pop();
    grid[move.index] = move.prev;
    redo_stack.push(move);
    if (phase === PHASE_WON) phase = PHASE_PLAYING;
    persist_game();
    return true;
}

// Redo the last undone move. Returns true if a move was redone.
export function redo() {
    if (phase !== PHASE_PLAYING) return false;
    if (redo_stack.length === 0) return false;
    clear_hint();
    var move = redo_stack.pop();
    grid[move.index] = move.next;
    history.push(move);
    // Re-check for win: the redone move may complete the grid.
    if (is_complete(grid) && is_valid_solution(grid)) {
        phase = PHASE_WON;
    }
    persist_game();
    return true;
}

// Erase a cell (set to EMPTY). Equivalent to place_value(index, 0).
export function erase_cell(index) {
    return place_value(index, EMPTY);
}

/* ---------- teachable hints ---------- */

// French cell name: 'ligne X, colonne Y' (1-based).
function cell_name(index) {
    return 'ligne ' + (row_of(index) + 1) + ', colonne ' + (col_of(index) + 1);
}

function unit_name(unit, unit_index) {
    if (unit === 'row') return 'ligne ' + (unit_index + 1);
    if (unit === 'col') return 'colonne ' + (unit_index + 1);
    return 'bloc ' + (unit_index + 1);
}

// Format the French explanation text for a technique explanation object
// produced by the solver's find_* functions.
export function hint_text(expl) {
    switch (expl.technique) {
        case TECHNIQUE_NAKED_SINGLE:
            return 'Single nu : la case ' + cell_name(expl.target) +
                ' n\'accepte que le ' + expl.digit + '.';
        case TECHNIQUE_HIDDEN_SINGLE:
            return 'Single caché : dans la ' + unit_name(expl.unit, expl.unit_index) +
                ', le ' + expl.digit + ' ne peut aller que dans cette case.';
        case TECHNIQUE_LOCKED_CANDIDATES:
            if (expl.mode === 'pointing') {
                return 'Candidats verrouillés : dans le ' + unit_name('box', expl.unit_index) +
                    ', le ' + expl.digit + ' n\'apparaît que sur la ' +
                    unit_name(expl.unit2, expl.unit2_index) +
                    ' — on peut l\'éliminer du reste de cette ' +
                    (expl.unit2 === 'row' ? 'ligne' : 'colonne') + '.';
            }
            return 'Candidats verrouillés : sur la ' + unit_name(expl.unit, expl.unit_index) +
                ', le ' + expl.digit + ' n\'apparaît que dans le ' +
                unit_name('box', expl.unit2_index) +
                ' — on peut l\'éliminer du reste de ce bloc.';
        case TECHNIQUE_NAKED_PAIR:
            return 'Paire nue : les cases ' + cell_name(expl.cells[0]) + ' et ' +
                cell_name(expl.cells[1]) + ' de la ' + unit_name(expl.unit, expl.unit_index) +
                ' ne peuvent contenir que le ' + expl.digit + ' et le ' + expl.digit2 +
                ' — on peut éliminer ces chiffres des autres cases.';
        case TECHNIQUE_HIDDEN_PAIR:
            return 'Paire cachée : dans la ' + unit_name(expl.unit, expl.unit_index) +
                ', le ' + expl.digit + ' et le ' + expl.digit2 +
                ' ne peuvent aller que dans les cases ' + cell_name(expl.cells[0]) +
                ' et ' + cell_name(expl.cells[1]) +
                ' — les autres candidats de ces cases sont éliminés.';
        case TECHNIQUE_X_WING:
            var rows = {};
            var cols = {};
            for (var i = 0; i < 4; i++) {
                rows[row_of(expl.cells[i])] = true;
                cols[col_of(expl.cells[i])] = true;
            }
            var row_keys = Object.keys(rows);
            var col_keys = Object.keys(cols);
            var lines = 'les lignes ' + (parseInt(row_keys[0]) + 1) + ' et ' +
                (parseInt(row_keys[1]) + 1) + ' et les colonnes ' +
                (parseInt(col_keys[0]) + 1) + ' et ' + (parseInt(col_keys[1]) + 1);
            if (expl.mode === 'row') {
                return 'X-Wing : le ' + expl.digit + ' forme un rectangle sur ' + lines +
                    ' — on peut l\'éliminer des autres cases de ces colonnes.';
            }
            return 'X-Wing : le ' + expl.digit + ' forme un rectangle sur ' + lines +
                ' — on peut l\'éliminer des autres cases de ces lignes.';
        default:
            return '';
    }
}

// Teachable hint: explain the next logical step on the player's current
// grid. Returns one of:
//   { type: 'error', cell, cells, text }    a board-provable contradiction
//   { type: 'technique', explanation, text } the first applicable technique
//   { type: 'fallback', text }               no logical step applies
// For 'error', `cell` is the blamed cell (-1 when the board proves only
// that cells conflict, not which one is wrong) and `cells` lists every
// cell to highlight. Returns null when hints are disabled or the game is
// over. Side effect: for 'place' techniques, the ghost hint state
// (hint_cell/hint_value) is set.
//
// Error checks never compare against the solution: they only flag
// contradictions provable from the current board (visible duplicates, an
// empty cell with zero candidates, or an impasse derived by the taught
// techniques, which are sound). A wrong move that nothing proves yet stays
// silent, so a hint cannot reveal future information.
export function explain_hint() {
    if (phase !== PHASE_PLAYING || !hints_enabled) return null;

    // 1) Visible duplicates. A player digit that duplicates a GIVEN is
    //    provably wrong and is named. Two player digits that duplicate each
    //    other prove only that they conflict, not which one is wrong: the
    //    cells are highlighted without assigning blame.
    var conflicts = find_conflicts(grid);
    if (conflicts.size > 0) {
        var conflict_list = Array.from(conflicts);
        var blamed = -1;
        for (var c = 0; c < conflict_list.length && blamed < 0; c++) {
            var idx = conflict_list[c];
            if (given[idx]) continue;
            var peers = peer_indices(idx);
            for (var p = 0; p < peers.length; p++) {
                if (given[peers[p]] && grid[peers[p]] === grid[idx]) { blamed = idx; break; }
            }
        }
        clear_hint();
        if (blamed >= 0) {
            return {
                type: 'error',
                cell: blamed,
                cells: [blamed],
                text: 'Attention : la case ' + cell_name(blamed) +
                    ' répète un chiffre donné dans sa ligne, sa colonne ou son bloc.'
            };
        }
        return {
            type: 'error',
            cell: -1,
            cells: conflict_list,
            text: 'Attention : des chiffres placés se répètent dans une ligne, une colonne ou un bloc — la grille ne permet pas de dire lequel est incorrect.'
        };
    }

    // 2) An empty cell with zero candidates on the current board.
    var candidates = compute_all_candidates(grid);
    for (var i = 0; i < CELL_COUNT; i++) {
        if (grid[i] === EMPTY && candidates[i] === 0) {
            clear_hint();
            return {
                type: 'error',
                cell: i,
                cells: [i],
                text: 'Attention : la case ' + cell_name(i) +
                    ' n\'a plus aucun candidat possible — un chiffre placé plus tôt est incorrect.'
            };
        }
    }

    // 3) An impasse derived by the taught techniques. No cell is named:
    //    the proof does not identify a single culprit.
    if (logical_solve(grid).contradiction) {
        clear_hint();
        return {
            type: 'error',
            cell: -1,
            cells: [],
            text: 'Attention : les techniques logiques mènent à une impasse — un chiffre placé plus tôt est incorrect.'
        };
    }

    // First applicable technique, easiest first, on the current grid.
    var work = grid.slice();
    var finders = [find_naked_single, find_hidden_single, find_locked_candidates,
        find_naked_pair, find_hidden_pair, find_x_wing];
    for (var f = 0; f < finders.length; f++) {
        var expl = finders[f](work, candidates);
        if (expl) {
            if (expl.action === 'place') {
                hint_cell = expl.target;
                hint_value = expl.digit;
            }
            return { type: 'technique', explanation: expl, text: hint_text(expl) };
        }
    }

    // No logical step applies: say so without revealing any digit.
    clear_hint();
    return {
        type: 'fallback',
        text: 'Aucune technique simple ne s\'applique ici — cette situation demande une hypothèse.'
    };
}

/* ---------- persistence ---------- */

export var GAME_STORAGE_KEY = 'sudoku-game';

export function persist_game() {
    if (save_suspended) return;
    if (!puzzle) return;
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
        redo_stack: redo_stack,
        phase: phase,
        difficulty: difficulty,
        daily_date: daily_date,
        hints_enabled: hints_enabled,
        highlights_enabled: highlights_enabled
    };
}

// Validate that all cell values in a board array are integers in [0, 9].
function valid_cell_values(arr) {
    for (var i = 0; i < CELL_COUNT; i++) {
        var v = arr[i];
        if (typeof v !== 'number' || v < 0 || v > 9 || Math.floor(v) !== v) return false;
    }
    return true;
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
    // Daily challenge date: absent/null in regular games and older saves.
    if (data.daily_date !== undefined && data.daily_date !== null) {
        if (typeof data.daily_date !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(data.daily_date)) return false;
    }

    // Validate cell values are integers in [0, 9].
    if (!valid_cell_values(data.puzzle)) return false;
    if (!valid_cell_values(data.solution)) return false;
    if (!valid_cell_values(data.grid)) return false;

    // Validate given mask contains booleans.
    for (var i = 0; i < CELL_COUNT; i++) {
        if (typeof data.given[i] !== 'boolean') return false;
    }

    // Validate solution is a valid complete Sudoku.
    if (!is_valid_solution(data.solution)) return false;

    // Validate puzzle is a subset of the solution.
    for (var i = 0; i < CELL_COUNT; i++) {
        if (data.puzzle[i] !== EMPTY && data.puzzle[i] !== data.solution[i]) return false;
    }

    // Validate given mask is consistent with the puzzle.
    for (var i = 0; i < CELL_COUNT; i++) {
        if (data.given[i] !== (data.puzzle[i] !== EMPTY)) return false;
    }

    // Validate grid's given cells match the puzzle.
    for (var i = 0; i < CELL_COUNT; i++) {
        if (data.given[i] && data.grid[i] !== data.puzzle[i]) return false;
    }

    // Validate history entries.
    for (var h = 0; h < data.history.length; h++) {
        var move = data.history[h];
        if (!move || typeof move !== 'object') return false;
        if (typeof move.index !== 'number' || move.index < 0 || move.index >= CELL_COUNT) return false;
        if (Math.floor(move.index) !== move.index) return false;
        if (typeof move.prev !== 'number' || move.prev < 0 || move.prev > 9) return false;
        if (typeof move.next !== 'number' || move.next < 0 || move.next > 9) return false;
        if (Math.floor(move.prev) !== move.prev || Math.floor(move.next) !== move.next) return false;
    }

    // Validate redo stack entries (absent in saves from older versions).
    if (data.redo_stack !== undefined) {
        if (!Array.isArray(data.redo_stack)) return false;
        for (var r = 0; r < data.redo_stack.length; r++) {
            var rm = data.redo_stack[r];
            if (!rm || typeof rm !== 'object') return false;
            if (typeof rm.index !== 'number' || rm.index < 0 || rm.index >= CELL_COUNT) return false;
            if (Math.floor(rm.index) !== rm.index) return false;
            if (typeof rm.prev !== 'number' || rm.prev < 0 || rm.prev > 9) return false;
            if (typeof rm.next !== 'number' || rm.next < 0 || rm.next > 9) return false;
            if (Math.floor(rm.prev) !== rm.prev || Math.floor(rm.next) !== rm.next) return false;
        }
    }

    puzzle = data.puzzle;
    solution = data.solution;
    grid = data.grid;
    given = data.given;
    history = data.history;
    redo_stack = data.redo_stack || [];
    phase = data.phase;
    difficulty = data.difficulty;
    daily_date = data.daily_date || null;
    hints_enabled = data.hints_enabled !== false;
    highlights_enabled = data.highlights_enabled !== false;
    selected = -1;
    hint_cell = -1;
    hint_value = 0;
    return true;
}
