/**
 * Sudoku — board geometry: constants and pure coordinate helpers.
 *
 * Leaf module: no imports, so these bindings are always initialized before
 * any module that reads them. The engine and the logic solver both import
 * from here (this is what breaks their former circular import); the engine
 * re-exports the symbols for consumers that import from the engine.
 *
 * Boards are 81-element arrays, index = row * 9 + col, 0 = empty cell.
 */

export var CELL_COUNT = 81;
export var EMPTY = 0;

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

// Check if the board is completely filled.
export function is_complete(board) {
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] === EMPTY) return false;
    }
    return true;
}
