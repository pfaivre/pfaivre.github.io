/* ataxx-engine.mjs — Ataxx game logic (the GNOME 2 Ataxx rules): a 7x7 board,
   each player starting with two pieces in opposite corners (Rouge in a1
   and g7, Bleu in a7 and g1). A move picks one of the current player's
   pieces and lands on an empty cell at Chebyshev distance 1 ("clone": the
   original stays) or 2 ("jump": the original is emptied); every opponent
   piece adjacent to the destination is then converted. A player with no
   legal move passes; the game ends when the board is full, a player has no
   pieces, or neither player can move — the player with the most pieces wins.

   Pure engine: no DOM, no timers. The UI module drives it; the unit tests
   load this file headless with the module syntax stripped (mjsToClassic in
   ataxx.test.js), concatenated in dependency order. */

import { save_json, load_json } from '../storage.mjs';

export var BOARD_SIZE = 7;
export var CELL_COUNT = BOARD_SIZE * BOARD_SIZE;
// one name per var statement: the test helper collects every top-level
// declaration by name, so keep them single
export var EMPTY = 0;
export var RED = 1;
export var BLUE = 2;
export var BLOCKED = 3; // blocked tile (pattern obstacle): stored in the board array, so every "is this cell free?" check rejects it
export var PLAYER_NAMES = ['', 'Rouge', 'Bleu'];
export var PLAYER_LETTERS = ['', 'R', 'B']; // always drawn on the discs (color-blind cue)

// mode: 'ai' (human Rouge vs computer Bleu) or 'local' (two humans)
// pattern: key of BOARD_PATTERNS — blocked tiles for the new game
// log_moves: echo every move to the console in chess-like notation (see log_move)
// animations are not a setting anymore: always full, unless the OS asks for
// reduced motion (see animations_enabled in ataxx-ui.mjs)
export var settings = { mode: 'ai', difficulty: 'normal', pattern: 'none', log_moves: true };

export var state = null;
export var game_counter = 0; // bumped on every new_game, to abort stale async AI turns

// Cross-module writers (the guided tour) cannot assign to an imported
// binding — ES module imports are read-only live bindings — so reassignments
// of this module's mutable vars go through these setters. Reads use the
// imported live bindings directly, which always see the current value.
export function set_state(v) { state = v; }

/* ---------- board geometry ---------- */

export function other(player) {
    return player === RED ? BLUE : RED;
}

export function in_board(r, c) {
    return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

export function idx(r, c) {
    return r * BOARD_SIZE + c;
}

export function row_of(i) {
    return Math.floor(i / BOARD_SIZE);
}

export function col_of(i) {
    return i % BOARD_SIZE;
}

// chess-like name: a1 is the bottom-left cell (row BOARD_SIZE-1)
export function cell_name(i) {
    return 'abcdefg'.charAt(col_of(i)) + (BOARD_SIZE - row_of(i));
}

// Chess-like notation for one move: "e4-e5" (the distance tells clone from
// jump), with "xN" appended when N opponent pieces are captured.
export function move_notation(move, captured) {
    if (!move) {
        return 'pass';
    }
    return cell_name(move.from) + '-' + cell_name(move.to) +
        (captured > 0 ? 'x' + captured : '');
}

export function chebyshev(i, j) {
    var dr = Math.abs(row_of(i) - row_of(j));
    var dc = Math.abs(col_of(i) - col_of(j));
    return Math.max(dr, dc);
}

// Calls fn(j) for every in-board cell j within Chebyshev distance max_dist of
// i, excluding i itself (max_dist 1 = the 8 neighbors, 2 = the 24 cells a move
// can reach). The single implementation of the board's neighbor geometry: the
// NEIGHBORS tables below are built from it, and the search's hot loops
// iterate those tables (no per-call bounds math, no closures).
export function for_neighbors(i, max_dist, fn) {
    var r = row_of(i);
    var c = col_of(i);
    for (var dr = -max_dist; dr <= max_dist; dr++) {
        var nr = r + dr;
        if (nr < 0 || nr >= BOARD_SIZE) {
            continue;
        }
        for (var dc = -max_dist; dc <= max_dist; dc++) {
            if (dr === 0 && dc === 0) {
                continue;
            }
            var nc = c + dc;
            if (nc < 0 || nc >= BOARD_SIZE) {
                continue;
            }
            fn(idx(nr, nc));
        }
    }
}

// Precomputed once at load from for_neighbors: NEIGHBORS[d][i] is the array of
// in-board cells within Chebyshev distance d of cell i (i excluded).
// NEIGHBOR_JUMP[i] is parallel to NEIGHBORS[2][i]: true when the cell is at
// distance exactly 2 (a jump destination), so move generation never recomputes
// chebyshev per cell in the hot loop.
export var NEIGHBORS = { 1: [], 2: [] };
export var NEIGHBOR_JUMP = [];
(function init_neighbors() {
    for (var i = 0; i < CELL_COUNT; i++) {
        for (var d = 1; d <= 2; d++) {
            var list = [];
            for_neighbors(i, d, function(j) { list.push(j); });
            NEIGHBORS[d][i] = list;
        }
        var nb2 = NEIGHBORS[2][i];
        var jumps = [];
        for (var k = 0; k < nb2.length; k++) {
            jumps.push(chebyshev(i, nb2[k]) === 2);
        }
        NEIGHBOR_JUMP[i] = jumps;
    }
})();

// Per-cell edge/corner flags, precomputed at load (used by the AI's scan and
// move ordering instead of recomputing row/col bounds per cell).
export var IS_EDGE = new Int8Array(CELL_COUNT);
export var IS_CORNER = new Int8Array(CELL_COUNT);
(function init_cell_flags() {
    for (var i = 0; i < CELL_COUNT; i++) {
        var r = row_of(i);
        var c = col_of(i);
        var edge = r === 0 || r === BOARD_SIZE - 1 || c === 0 || c === BOARD_SIZE - 1;
        IS_EDGE[i] = edge ? 1 : 0;
        IS_CORNER[i] = (edge && (r === 0 || r === BOARD_SIZE - 1) &&
            (c === 0 || c === BOARD_SIZE - 1)) ? 1 : 0;
    }
})();

/* ---------- blocked-tile patterns ----------
   Selectable at new-game time. Blocked cells are stored in the board array
   as BLOCKED, so every "is this cell free?" check (move generation, apply,
   AI search) rejects them automatically. The built-in patterns never
   include the four starting corners, so the initial placement always works. */
export function pattern_cells(kind) {
    var cells = [];
    var mid = (BOARD_SIZE - 1) / 2; // 3 on a 7x7 board
    if (kind === 'zigzag') {
        // lightning-bolt zigzag, 9 cells, corners free
        // .......
        // ..x.x..
        // .....x.
        // .x.x.x.
        // .x.....
        // ..x.x..
        // .......
        var zz = [[1, 2], [1, 4], [2, 5], [3, 1], [3, 3], [3, 5], [4, 1], [5, 2], [5, 4]];
        for (var z = 0; z < zz.length; z++) {
            cells.push(idx(zz[z][0], zz[z][1]));
        }
        return cells;
    }
    for (var r = 0; r < BOARD_SIZE; r++) {
        for (var c = 0; c < BOARD_SIZE; c++) {
            var hit = false;
            if (kind === 'column') {
                // broken center column: c == mid, but neither the center nor the edges
                // .......
                // ...x...
                // ...x...
                // .......
                // ...x...
                // ...x...
                // .......
                hit = c === mid && r !== 0 && r !== mid && r !== BOARD_SIZE - 1;
            } else if (kind === 'quincunx') {
                // five-face of a die: center + the four cells at (mid±2, mid±2)
                // .......
                // .x...x.
                // .......
                // ...x...
                // .......
                // .x...x.
                // .......
                hit = (r === mid && c === mid) ||
                    (Math.abs(r - mid) === 2 && Math.abs(c - mid) === 2);
            }
            if (hit) {
                cells.push(idx(r, c));
            }
        }
    }
    return cells;
}

export var BOARD_PATTERNS = {
    none: { label: 'Aucun', cells: [] },
    column: { label: 'Colonne', cells: pattern_cells('column') },
    quincunx: { label: 'Quinconce', cells: pattern_cells('quincunx') },
    zigzag: { label: 'Zigzag', cells: pattern_cells('zigzag') }
};

/* ---------- pure board operations (work on any board array) ---------- */

// all moves of the piece at i: [{ from, to, jump }]
export function moves_from_on(board, i) {
    var out = [];
    if (board[i] === EMPTY) {
        return out;
    }
    var nb = NEIGHBORS[2][i];
    var jf = NEIGHBOR_JUMP[i];
    for (var k = 0; k < nb.length; k++) {
        var j = nb[k];
        if (board[j] === EMPTY) {
            out.push({ from: i, to: j, jump: jf[k] });
        }
    }
    return out;
}

export function legal_moves_on(board, player) {
    // one output array filled in place (cell order, then neighbor order — the
    // same order the old concat of moves_from_on produced), no per-piece
    // intermediate arrays: this runs at every search node
    var out = [];
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] !== player) {
            continue;
        }
        var nb = NEIGHBORS[2][i];
        var jf = NEIGHBOR_JUMP[i];
        for (var k = 0; k < nb.length; k++) {
            var j = nb[k];
            if (board[j] === EMPTY) {
                out.push({ from: i, to: j, jump: jf[k] });
            }
        }
    }
    return out;
}

// Number of legal moves of `player` — exactly legal_moves_on(...).length, but
// counted straight from the NEIGHBORS tables without building move objects:
// for the hot spots that only need the count (eval mobility, pass and
// game-over checks). Note this counts move instances, i.e. a destination
// reachable from two pieces counts twice, like legal_moves_on.
export function move_count_on(board, player) {
    var n = 0;
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] === player) {
            var nb = NEIGHBORS[2][i];
            for (var k = 0; k < nb.length; k++) {
                if (board[nb[k]] === EMPTY) {
                    n++;
                }
            }
        }
    }
    return n;
}

/* ---------- Zobrist hashing (transposition-table keys) ----------
   One random 32-bit key per (cell, value), XORed over the board plus a key
   for the side to move. The PRNG is seeded: the table is built once per
   load and stays deterministic across runs, which keeps the tests
   reproducible. A 32-bit hash only risks rare collisions (they cost search
   time, never move legality, which the UI re-validates). */

export function mulberry32(seed) {
    return function() {
        seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
        var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export var ZOBRIST = [];
export var ZOB_TURN = 0;
(function init_zobrist() {
    var rnd = mulberry32(0xA7A7A7); // fixed seed: deterministic hashes
    for (var i = 0; i < CELL_COUNT * 4 + 1; i++) {
        ZOBRIST.push((rnd() * 4294967296) >>> 0);
    }
    ZOB_TURN = ZOBRIST[CELL_COUNT * 4];
})();

// Cell-only Zobrist hash (no side-to-move key): EMPTY cells contribute 0
// (board_hash XORs the side key on top of this).
export function cells_hash(board) {
    var h = 0;
    for (var i = 0; i < CELL_COUNT; i++) {
        var v = board[i];
        if (v) {
            h ^= ZOBRIST[i * 4 + v];
        }
    }
    return h >>> 0;
}

export function board_hash(board, player) {
    return (cells_hash(board) ^ (player === BLUE ? ZOB_TURN : 0)) >>> 0;
}

// Applies a valid move on the given board (mutates it); returns the captured
// count, and when `out` is given, pushes the captured cell indices into it.
// When `st` is given ({ hash, counts }, the AI search's incremental node
// state), the Zobrist hash and the piece counts are updated in the same pass,
// so st.hash stays equal to cells_hash(board) and st.counts to counts_on(board)
// with no extra 49-cell pass per node; without `st` (UI, tests, PV previews)
// no bookkeeping is done.
export function apply_on(board, move, out, st) {
    var p = board[move.from];
    var opp = other(p);
    var h = st ? st.hash : 0;
    var c = st ? st.counts : null;
    if (move.jump) {
        board[move.from] = EMPTY;
        if (st) {
            h ^= ZOBRIST[move.from * 4 + p]; // a clone keeps the origin piece: no XOR
            if (p === RED) { c.red--; } else { c.blue--; }
            c.empty++;
        }
    }
    board[move.to] = p;
    if (st) {
        h ^= ZOBRIST[move.to * 4 + p];
        if (p === RED) { c.red++; } else { c.blue++; }
        c.empty--;
    }
    var captured = 0;
    var nb = NEIGHBORS[1][move.to];
    for (var k = 0; k < nb.length; k++) {
        var j = nb[k];
        if (board[j] === opp) {
            board[j] = p;
            captured++;
            if (st) {
                h ^= ZOBRIST[j * 4 + opp];
                h ^= ZOBRIST[j * 4 + p];
                if (opp === RED) { c.red--; } else { c.blue--; }
                if (p === RED) { c.red++; } else { c.blue++; }
            }
            if (out) {
                out.push(j);
            }
        }
    }
    if (st) {
        st.hash = h >>> 0;
    }
    return captured;
}

// Exact inverse of apply_on: empties the destination, restores the origin for
// a jump, and flips the captured cells back to the opponent. `captured_cells`
// must be the array apply_on filled through its `out` parameter; when `st` is
// given it is the node state apply_on updated, restored in the same pass. The
// search uses this pair to play/unplay moves on a shared board instead of
// copying the board per node.
export function unapply_on(board, move, captured_cells, st) {
    var p = board[move.to]; // the mover's piece, still on the destination
    var opp = other(p);
    var h = st ? st.hash : 0;
    var c = st ? st.counts : null;
    board[move.to] = EMPTY;
    if (st) {
        h ^= ZOBRIST[move.to * 4 + p];
        if (p === RED) { c.red--; } else { c.blue--; }
        c.empty++;
    }
    if (move.jump) {
        board[move.from] = p;
        if (st) {
            h ^= ZOBRIST[move.from * 4 + p];
            if (p === RED) { c.red++; } else { c.blue++; }
            c.empty--;
        }
    }
    for (var i = 0; i < captured_cells.length; i++) {
        var j = captured_cells[i];
        board[j] = opp;
        if (st) {
            h ^= ZOBRIST[j * 4 + p];
            h ^= ZOBRIST[j * 4 + opp];
            if (p === RED) { c.red--; } else { c.blue--; }
            if (opp === RED) { c.red++; } else { c.blue++; }
        }
    }
    if (st) {
        st.hash = h >>> 0;
    }
}

export function counts_on(board) {
    var red = 0, blue = 0, empty = 0, blocked = 0;
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] === RED) {
            red++;
        } else if (board[i] === BLUE) {
            blue++;
        } else if (board[i] === BLOCKED) {
            blocked++;
        } else {
            empty++; // playable empty cells only; blocked are not "empty" for game-over
        }
    }
    return { red: red, blue: blue, empty: empty, blocked: blocked };
}

export function over_on(board) {
    var c = counts_on(board);
    if (c.empty === 0 || c.red === 0 || c.blue === 0) {
        return true;
    }
    return move_count_on(board, RED) === 0 &&
        move_count_on(board, BLUE) === 0;
}

/* ---------- persistence ----------

   The current game (board, turn, undo history, move log) and the settings
   (mode, difficulty, pattern) are saved to localStorage on every move, so
   leaving the page mid-game (reload, tab close, navigation) does not lose
   it: the UI boot restores the saved game instead of dealing a fresh one.
   Storage is optional: headless tests and browsers with storage blocked
   simply play without persistence. */

export var ATAXX_STORAGE_KEY = 'ataxx-game';
export var save_suspended = false;
// the tour suspends persistence while its fake game runs (see set_state)
export function set_save_suspended(v) { save_suspended = v; }

export function valid_cell(i) {
    return Number.isInteger(i) && i >= 0 && i < CELL_COUNT;
}

export function valid_board(b) {
    if (!Array.isArray(b) || b.length !== CELL_COUNT) {
        return false;
    }
    for (var i = 0; i < CELL_COUNT; i++) {
        var v = b[i];
        if (v !== EMPTY && v !== RED && v !== BLUE && v !== BLOCKED) {
            return false;
        }
    }
    return true;
}

export function valid_move(m) {
    return !!m && valid_cell(m.from) && valid_cell(m.to) && typeof m.jump === 'boolean';
}

// A history snapshot must carry every field undo_move() reads back, so a
// corrupt save is rejected here instead of crashing the UI on Undo.
export function valid_history_entry(e, log_len_max) {
    return !!e && valid_board(e.board) &&
        (e.turn === RED || e.turn === BLUE) &&
        Number.isInteger(e.move_count) && e.move_count >= 0 &&
        (e.last_move === null || valid_move(e.last_move)) &&
        Number.isInteger(e.last_captured) && e.last_captured >= 0 &&
        Array.isArray(e.last_captured_cells) && e.last_captured_cells.every(valid_cell) &&
        (e.passed_player === 0 || e.passed_player === RED || e.passed_player === BLUE) &&
        Number.isInteger(e.log_len) && e.log_len >= 0 && e.log_len <= log_len_max;
}

export function save_game() {
    if (!state || save_suspended) {
        return;
    }
    save_json(ATAXX_STORAGE_KEY, {
        counter: game_counter,
        settings: {
            mode: settings.mode,
            difficulty: settings.difficulty,
            pattern: settings.pattern
        },
        game: state
    });
}

// Load and strictly validate a saved game; returns true when a valid game
// was restored (settings included), false otherwise — the caller then
// starts a fresh game. The raw read + JSON.parse live in ../storage.mjs.
export function load_saved_game() {
    var data = load_json(ATAXX_STORAGE_KEY);
    if (!data || !data.game || !valid_board(data.game.board)) {
        return false;
    }
    var g = data.game;
    if ((g.turn !== RED && g.turn !== BLUE) || typeof g.over !== 'boolean' ||
        (g.winner !== 0 && g.winner !== RED && g.winner !== BLUE) ||
        !Number.isInteger(g.move_count) || g.move_count < 0 ||
        !Array.isArray(g.history) || !Array.isArray(g.moves_log) ||
        !g.moves_log.every(function(l) { return typeof l === 'string'; }) ||
        !Array.isArray(g.last_captured_cells) || !g.last_captured_cells.every(valid_cell)) {
        return false;
    }
    for (var h = 0; h < g.history.length; h++) {
        if (!valid_history_entry(g.history[h], g.moves_log.length)) {
            return false;
        }
    }
    if (g.last_move !== null && !valid_move(g.last_move)) {
        return false;
    }
    // settings: fall back to the defaults for anything unknown
    var s = data.settings || {};
    settings.mode = (s.mode === 'ai' || s.mode === 'local') ? s.mode : 'ai';
    settings.difficulty = ['easy', 'normal', 'hard'].indexOf(s.difficulty) !== -1 ? s.difficulty : 'normal';
    settings.pattern = BOARD_PATTERNS[s.pattern] ? s.pattern : 'none';
    if (Number.isInteger(data.counter) && data.counter >= 0) {
        game_counter = data.counter;
    }
    state = {
        board: g.board,
        turn: g.turn,
        over: g.over,
        winner: g.winner,
        passed_player: (g.passed_player === RED || g.passed_player === BLUE) ? g.passed_player : 0,
        last_move: g.last_move || null,
        last_captured: Number.isInteger(g.last_captured) ? g.last_captured : 0,
        last_captured_cells: g.last_captured_cells,
        move_count: g.move_count,
        history: g.history,
        moves_log: g.moves_log,
        game_id: Number.isInteger(g.game_id) ? g.game_id : game_counter
    };
    return true;
}

/* ---------- game state ---------- */

export function getState() {
    return state;
}

export function new_game() {
    game_counter++;
    var board = [];
    for (var i = 0; i < CELL_COUNT; i++) {
        board.push(EMPTY);
    }
    var pat = BOARD_PATTERNS[settings.pattern] || BOARD_PATTERNS.none;
    for (var b = 0; b < pat.cells.length; b++) {
        board[pat.cells[b]] = BLOCKED;
    }
    // corners are never blocked by the built-in patterns; guard anyway
    if (board[idx(BOARD_SIZE - 1, 0)] === EMPTY) { board[idx(BOARD_SIZE - 1, 0)] = RED; } // a1
    if (board[idx(0, BOARD_SIZE - 1)] === EMPTY) { board[idx(0, BOARD_SIZE - 1)] = RED; } // g7
    if (board[idx(0, 0)] === EMPTY) { board[idx(0, 0)] = BLUE; } // a7
    if (board[idx(BOARD_SIZE - 1, BOARD_SIZE - 1)] === EMPTY) { board[idx(BOARD_SIZE - 1, BOARD_SIZE - 1)] = BLUE; } // g1
    state = {
        board: board,
        turn: RED,
        over: false,
        winner: 0, // 0 = draw, otherwise RED/BLUE
        passed_player: 0, // set when the opponent had to pass after our move
        last_move: null,
        last_captured: 0,
        last_captured_cells: [], // indices flipped by the last move (for the UI animation)
        move_count: 0,
        history: [], // { board, turn, last_move, last_captured, last_captured_cells, move_count, passed_player, log_len } snapshots for undo
        moves_log: [], // chess-like notation of every applied move, for the console
        game_id: game_counter
    };
    if (settings.log_moves && typeof console !== 'undefined' && console.log) {
        console.log('Ataxx — nouvelle partie (mode ' + settings.mode +
            ', motif ' + settings.pattern + '). Chaque coup est journalisé ici ; ' +
            'ataxx_log() dans la console réaffiche la partie.');
    }
    save_game();
    return state;
}

// The move log of the current game (notation strings), as a copy.
export function game_log() {
    return state ? state.moves_log.slice() : [];
}

// Console tracking: append one chess-like line per applied move, e.g.
// "3. Rouge: c3-e5x2" (xN = N captures; a forced pass is noted in the same
// line), and a summary line when the game ends. Echoed to the console unless
// settings.log_moves is false.
export function log_move(mover, move) {
    var n = state.move_count;
    var entries = [n + '. ' + PLAYER_NAMES[mover] + ': ' +
        move_notation(move, state.last_captured) +
        (state.passed_player ? '  (' + PLAYER_NAMES[state.passed_player] + ' passe)' : '')];
    if (state.over) {
        var c = state.final_counts || counts_on(state.board);
        entries.push('Fin de partie : ' + (state.winner === 0 ? 'égalité' : PLAYER_NAMES[state.winner] +
            ' gagne') + ' ' + Math.max(c.red, c.blue) + ' à ' + Math.min(c.red, c.blue) +
            ' en ' + n + ' coups.');
    }
    var can_log = settings.log_moves && typeof console !== 'undefined' && console.log;
    for (var i = 0; i < entries.length; i++) {
        state.moves_log.push(entries[i]);
        if (can_log) {
            console.log(entries[i]);
        }
    }
}

// Applies a move for the current player. Returns true when the move was
// legal and played; state.last_captured then holds the capture count.
export function apply_move(from, to) {
    if (!state || state.over) {
        return false;
    }
    var dist = chebyshev(from, to);
    if (dist < 1 || dist > 2) {
        return false;
    }
    if (state.board[from] !== state.turn || state.board[to] !== EMPTY) {
        return false;
    }
    state.history.push({
        board: state.board.slice(),
        turn: state.turn,
        last_move: state.last_move,
        last_captured: state.last_captured,
        last_captured_cells: (state.last_captured_cells || []).slice(),
        move_count: state.move_count,
        passed_player: state.passed_player, // the pass status is part of the pre-move state
        log_len: state.moves_log.length
    });
    var move = { from: from, to: to, jump: dist === 2 };
    var captured_cells = [];
    state.last_captured = apply_on(state.board, move, captured_cells);
    state.last_captured_cells = captured_cells;
    state.last_move = move;
    state.move_count++;
    state.passed_player = 0;
    // turn resolution: opponent moves next, unless they have no move (pass)
    var mover = state.turn;
    var opp = other(mover);
    // counts only (no move lists built): the pass and game-over checks below
    // test emptiness, not the moves themselves — same condition as over_on
    var mover_has = move_count_on(state.board, mover) > 0;
    var opp_has = move_count_on(state.board, opp) > 0;
    if (opp_has) {
        state.turn = opp;
    } else if (mover_has) {
        state.passed_player = opp; // opponent passes, mover plays again
    } else {
        state.turn = opp; // nobody can move; the game-over check ends it
    }
    var c = counts_on(state.board);
    if (c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (!mover_has && !opp_has)) {
        state.over = true;
        state.winner = c.red === c.blue ? 0 : (c.red > c.blue ? RED : BLUE);
        state.final_counts = c;
    }
    log_move(mover, move);
    save_game();
    return true;
}

// Reverts the last move. Returns false when there is nothing to undo.
export function undo_move() {
    if (!state || state.history.length === 0) {
        return false;
    }
    var h = state.history.pop();
    state.board = h.board;
    state.turn = h.turn;
    state.last_move = h.last_move;
    state.move_count = h.move_count;
    state.passed_player = h.passed_player || 0;
    // over/winner/final_counts reset to false/0/null: apply_move refuses to
    // run on a finished game, so a snapshot never carries over = true
    state.over = false;
    state.winner = 0;
    state.final_counts = null;
    state.last_captured = h.last_captured || 0;
    state.last_captured_cells = h.last_captured_cells || [];
    if (typeof h.log_len === 'number') {
        state.moves_log.length = h.log_len;
    }
    save_game();
    return true;
}

