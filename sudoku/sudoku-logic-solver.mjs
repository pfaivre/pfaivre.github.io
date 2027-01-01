/**
 * Sudoku — human-style logical solver for difficulty rating.
 *
 * Implements logical solving techniques in order of increasing complexity,
 * following the Sudoku Explainer (SE) approach. Candidates are represented
 * as 9-bit masks: bit (d-1) set means digit d is still possible in a cell.
 *
 * Techniques (easiest first):
 *   1. Naked single       — a cell has exactly one candidate
 *   2. Hidden single      — a digit fits in only one cell of a unit
 *   3. Locked candidates  — pointing / claiming (box-line intersection)
 *   4. Naked pair         — two cells in a unit share the same 2 candidates
 *   5. Hidden pair        — two digits in a unit are confined to the same 2 cells
 *   6. X-Wing             — rectangle pattern across two rows and two columns
 *   99. Backtracking      — logical techniques insufficient (very hard)
 *
 * Headless-safe: imports helpers from sudoku-engine.mjs, no DOM access.
 * Circular import with the engine is safe: all cross-module access happens
 * at call time, never at module-evaluation time.
 */

import {
    EMPTY, CELL_COUNT,
    row_of, col_of, box_of, peer_indices, is_complete
} from './sudoku-engine.mjs';

export var TECHNIQUE_NONE = 0;
export var TECHNIQUE_NAKED_SINGLE = 1;
export var TECHNIQUE_HIDDEN_SINGLE = 2;
export var TECHNIQUE_LOCKED_CANDIDATES = 3;
export var TECHNIQUE_NAKED_PAIR = 4;
export var TECHNIQUE_HIDDEN_PAIR = 5;
export var TECHNIQUE_X_WING = 6;
export var TECHNIQUE_BACKTRACKING = 99;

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

// Extract the digits from a multi-bit mask, ascending.
function mask_to_digits(mask) {
    var digits = [];
    for (var d = 0; d < 9; d++) {
        if (mask & (1 << d)) digits.push(d + 1);
    }
    return digits;
}

/* ---------- hint finders ---------- */
//
// The find_* functions locate the FIRST applicable instance of each
// technique and return an explanation object (or null). They never mutate
// the board or the candidates — unlike the apply_* functions above, whose
// apply-everything semantics the difficulty rating relies on. Some scan
// logic is therefore duplicated with the apply_* functions; keep both in
// sync when changing a technique.
//
// Explanation shape:
//   technique   TECHNIQUE_* constant
//   action      'place' (digit goes into target) or 'eliminate'
//   digit       main digit (placed or eliminated); digit2 for pairs (0 else)
//   target      cell receiving the placement, or first cell losing a candidate
//   cells       cells to highlight (pattern + target)
//   eliminated  cells losing a candidate (eliminate actions only)
//   unit        'row'|'col'|'box' — primary unit (null for naked single)
//   unit_index  0-based index of the primary unit
//   unit2       secondary unit for locked candidates (null else)
//   unit2_index 0-based index of the secondary unit
//   mode        'pointing'|'claiming' (locked), 'row'|'col' (X-Wing), '' else

function unit_type_index(u) {
    if (u < 9) return { unit: 'row', unit_index: u };
    if (u < 18) return { unit: 'col', unit_index: u - 9 };
    return { unit: 'box', unit_index: u - 18 };
}

function base_explanation(technique, action, digit) {
    return {
        technique: technique,
        action: action,
        digit: digit,
        digit2: 0,
        target: -1,
        cells: [],
        eliminated: [],
        unit: null,
        unit_index: -1,
        unit2: null,
        unit2_index: -1,
        mode: ''
    };
}

export function find_naked_single(board, candidates) {
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] === EMPTY && popcount9(candidates[i]) === 1) {
            var expl = base_explanation(TECHNIQUE_NAKED_SINGLE, 'place', mask_to_digit(candidates[i]));
            expl.target = i;
            expl.cells = [i];
            return expl;
        }
    }
    return null;
}

export function find_hidden_single(board, candidates) {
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
                var info = unit_type_index(u);
                var expl = base_explanation(TECHNIQUE_HIDDEN_SINGLE, 'place', d);
                expl.target = last_idx;
                expl.cells = unit.slice();
                expl.unit = info.unit;
                expl.unit_index = info.unit_index;
                return expl;
            }
        }
    }
    return null;
}

export function find_locked_candidates(board, candidates) {
    // Pointing: box → row/col.
    for (var b = 0; b < 9; b++) {
        var br = Math.floor(b / 3) * 3;
        var bc = (b % 3) * 3;
        for (var d = 1; d <= 9; d++) {
            var bit = 1 << (d - 1);
            var rows = {};
            var cols = {};
            var pattern = [];
            for (var r = 0; r < 3; r++) {
                for (var c = 0; c < 3; c++) {
                    var idx = (br + r) * 9 + (bc + c);
                    if (board[idx] === EMPTY && (candidates[idx] & bit)) {
                        rows[br + r] = true;
                        cols[bc + c] = true;
                        pattern.push(idx);
                    }
                }
            }
            var row_keys = Object.keys(rows);
            var col_keys = Object.keys(cols);
            if (row_keys.length === 1) {
                var rr = parseInt(row_keys[0]);
                var eliminated = [];
                for (var c = 0; c < 9; c++) {
                    if (c < bc || c >= bc + 3) {
                        var idx = rr * 9 + c;
                        if (board[idx] === EMPTY && (candidates[idx] & bit)) eliminated.push(idx);
                    }
                }
                if (eliminated.length > 0) {
                    var expl = base_explanation(TECHNIQUE_LOCKED_CANDIDATES, 'eliminate', d);
                    expl.target = eliminated[0];
                    expl.cells = pattern.concat(eliminated);
                    expl.eliminated = eliminated;
                    expl.unit = 'box';
                    expl.unit_index = b;
                    expl.unit2 = 'row';
                    expl.unit2_index = rr;
                    expl.mode = 'pointing';
                    return expl;
                }
            }
            if (col_keys.length === 1) {
                var cc = parseInt(col_keys[0]);
                var eliminated2 = [];
                for (var r = 0; r < 9; r++) {
                    if (r < br || r >= br + 3) {
                        var idx = r * 9 + cc;
                        if (board[idx] === EMPTY && (candidates[idx] & bit)) eliminated2.push(idx);
                    }
                }
                if (eliminated2.length > 0) {
                    var expl2 = base_explanation(TECHNIQUE_LOCKED_CANDIDATES, 'eliminate', d);
                    expl2.target = eliminated2[0];
                    expl2.cells = pattern.concat(eliminated2);
                    expl2.eliminated = eliminated2;
                    expl2.unit = 'box';
                    expl2.unit_index = b;
                    expl2.unit2 = 'col';
                    expl2.unit2_index = cc;
                    expl2.mode = 'pointing';
                    return expl2;
                }
            }
        }
    }
    // Claiming: row/col → box.
    for (var u = 0; u < 18; u++) {
        var is_row = u < 9;
        var unit_idx = is_row ? u : u - 9;
        for (var d = 1; d <= 9; d++) {
            var bit = 1 << (d - 1);
            var boxes = {};
            var pattern = [];
            for (var i = 0; i < 9; i++) {
                var idx = is_row ? unit_idx * 9 + i : i * 9 + unit_idx;
                if (board[idx] === EMPTY && (candidates[idx] & bit)) {
                    boxes[box_of(idx)] = true;
                    pattern.push(idx);
                }
            }
            var box_keys = Object.keys(boxes);
            if (box_keys.length === 1) {
                var b2 = parseInt(box_keys[0]);
                var br2 = Math.floor(b2 / 3) * 3;
                var bc2 = (b2 % 3) * 3;
                var eliminated = [];
                for (var r = 0; r < 3; r++) {
                    for (var c = 0; c < 3; c++) {
                        var idx = (br2 + r) * 9 + (bc2 + c);
                        var in_unit = is_row ? (row_of(idx) === unit_idx) : (col_of(idx) === unit_idx);
                        if (!in_unit && board[idx] === EMPTY && (candidates[idx] & bit)) {
                            eliminated.push(idx);
                        }
                    }
                }
                if (eliminated.length > 0) {
                    var expl = base_explanation(TECHNIQUE_LOCKED_CANDIDATES, 'eliminate', d);
                    expl.target = eliminated[0];
                    expl.cells = pattern.concat(eliminated);
                    expl.eliminated = eliminated;
                    expl.unit = is_row ? 'row' : 'col';
                    expl.unit_index = unit_idx;
                    expl.unit2 = 'box';
                    expl.unit2_index = b2;
                    expl.mode = 'claiming';
                    return expl;
                }
            }
        }
    }
    return null;
}

export function find_naked_pair(board, candidates) {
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
                    var eliminated = [];
                    for (var k = 0; k < 9; k++) {
                        var idx = unit[k];
                        if (idx !== idx1 && idx !== idx2 && board[idx] === EMPTY &&
                            (candidates[idx] & mask1)) {
                            eliminated.push(idx);
                        }
                    }
                    if (eliminated.length > 0) {
                        var digits = mask_to_digits(mask1);
                        var info = unit_type_index(u);
                        var expl = base_explanation(TECHNIQUE_NAKED_PAIR, 'eliminate', digits[0]);
                        expl.digit2 = digits[1];
                        expl.target = eliminated[0];
                        expl.cells = [idx1, idx2].concat(eliminated);
                        expl.eliminated = eliminated;
                        expl.unit = info.unit;
                        expl.unit_index = info.unit_index;
                        return expl;
                    }
                }
            }
        }
    }
    return null;
}

export function find_hidden_pair(board, candidates) {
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
                    var eliminated = [];
                    for (var k = 0; k < 2; k++) {
                        if (candidates[cells1[k]] & ~pair_mask) eliminated.push(cells1[k]);
                    }
                    if (eliminated.length > 0) {
                        var info = unit_type_index(u);
                        var expl = base_explanation(TECHNIQUE_HIDDEN_PAIR, 'eliminate', d1);
                        expl.digit2 = d2;
                        expl.target = eliminated[0];
                        expl.cells = cells1.slice();
                        expl.eliminated = eliminated;
                        expl.unit = info.unit;
                        expl.unit_index = info.unit_index;
                        return expl;
                    }
                }
            }
        }
    }
    return null;
}

export function find_x_wing(board, candidates) {
    for (var d = 1; d <= 9; d++) {
        var bit = 1 << (d - 1);
        // Row-based X-Wing: two rows where d has the same two candidate columns.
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
                    var corners = [a.row * 9 + c1, a.row * 9 + c2, b.row * 9 + c1, b.row * 9 + c2];
                    var eliminated = [];
                    for (var r = 0; r < 9; r++) {
                        if (r !== a.row && r !== b.row) {
                            var idx1 = r * 9 + c1;
                            var idx2 = r * 9 + c2;
                            if (board[idx1] === EMPTY && (candidates[idx1] & bit)) eliminated.push(idx1);
                            if (board[idx2] === EMPTY && (candidates[idx2] & bit)) eliminated.push(idx2);
                        }
                    }
                    if (eliminated.length > 0) {
                        var expl = base_explanation(TECHNIQUE_X_WING, 'eliminate', d);
                        expl.target = eliminated[0];
                        expl.cells = corners.concat(eliminated);
                        expl.eliminated = eliminated;
                        expl.mode = 'row';
                        return expl;
                    }
                }
            }
        }
        // Column-based X-Wing: two columns where d has the same two candidate rows.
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
                var a2 = col_positions[i];
                var b2 = col_positions[j];
                if (a2.rows[0] === b2.rows[0] && a2.rows[1] === b2.rows[1]) {
                    var r1 = a2.rows[0];
                    var r2 = a2.rows[1];
                    var corners2 = [r1 * 9 + a2.col, r2 * 9 + a2.col, r1 * 9 + b2.col, r2 * 9 + b2.col];
                    var eliminated2 = [];
                    for (var c = 0; c < 9; c++) {
                        if (c !== a2.col && c !== b2.col) {
                            var idx1 = r1 * 9 + c;
                            var idx2 = r2 * 9 + c;
                            if (board[idx1] === EMPTY && (candidates[idx1] & bit)) eliminated2.push(idx1);
                            if (board[idx2] === EMPTY && (candidates[idx2] & bit)) eliminated2.push(idx2);
                        }
                    }
                    if (eliminated2.length > 0) {
                        var expl2 = base_explanation(TECHNIQUE_X_WING, 'eliminate', d);
                        expl2.target = eliminated2[0];
                        expl2.cells = corners2.concat(eliminated2);
                        expl2.eliminated = eliminated2;
                        expl2.mode = 'col';
                        return expl2;
                    }
                }
            }
        }
    }
    return null;
}

// Solve a board using only human-style logical techniques.
// Returns { solved, contradiction, hardest_technique, steps }.
// hardest_technique is the highest technique level that was needed.
// contradiction is true when the techniques derive an impossible state
// (an empty cell with zero candidates): the board is provably wrong using
// only these sound techniques. If solved is false and contradiction is
// false, the solver is simply stuck (the puzzle requires backtracking).
//
// Note: after a placement technique, candidates are recomputed from scratch,
// which discards prior eliminations. This is a conservative trade-off: the
// solver may rate some puzzles as harder than they are, but never easier.
export function logical_solve(board) {
    var work = board.slice();
    var hardest = TECHNIQUE_NONE;
    var steps = 0;
    var max_steps = 1000;
    var candidates = compute_all_candidates(work);

    while (steps < max_steps) {
        if (is_complete(work)) {
            return { solved: true, contradiction: false, hardest_technique: hardest, steps: steps };
        }

        // Check for contradiction: any empty cell with zero candidates
        for (var i = 0; i < CELL_COUNT; i++) {
            if (work[i] === EMPTY && candidates[i] === 0) {
                return { solved: false, contradiction: true, hardest_technique: TECHNIQUE_BACKTRACKING, steps: steps };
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
        contradiction: false,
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
