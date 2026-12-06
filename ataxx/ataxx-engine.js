/* ataxx-engine.js — Ataxx game logic (the GNOME 2 Ataxx rules): a 7x7 board,
   each player starting with two pieces in opposite corners (Rouge in a1
   and g7, Bleu in a7 and g1). A move picks one of the current player's
   pieces and lands on an empty cell at Chebyshev distance 1 ("clone": the
   original stays) or 2 ("jump": the original is emptied); every opponent
   piece adjacent to the destination is then converted. A player with no
   legal move passes; the game ends when the board is full, a player has no
   pieces, or neither player can move — the player with the most pieces wins.

   Pure engine: no DOM, no timers. The UI file drives it; the unit tests load
   this file headless through ataxx.js. */

var BOARD_SIZE = 7;
var CELL_COUNT = BOARD_SIZE * BOARD_SIZE;
// one name per var statement: the test loader (ataxx.js) exports the first
// name of each top-level var declaration
var EMPTY = 0;
var RED = 1;
var BLUE = 2;
var PLAYER_NAMES = ['', 'Rouge', 'Bleu'];
var PLAYER_LETTERS = ['', 'R', 'B']; // always drawn on the discs (color-blind cue)

// difficulty -> search depth for the AI (easy = random, normal = greedy 1-ply)
var AI_LEVELS = { easy: 0, normal: 1, hard: 3 };

// mode: 'ai' (human Rouge vs computer Bleu) or 'local' (two humans)
var settings = { mode: 'ai', difficulty: 'normal' };

var state = null;
var game_counter = 0; // bumped on every new_game, to abort stale async AI turns

/* ---------- board geometry ---------- */

function other(player) {
    return player === RED ? BLUE : RED;
}

function in_board(r, c) {
    return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

function idx(r, c) {
    return r * BOARD_SIZE + c;
}

function row_of(i) {
    return Math.floor(i / BOARD_SIZE);
}

function col_of(i) {
    return i % BOARD_SIZE;
}

// chess-like name: a1 is the bottom-left cell (row BOARD_SIZE-1)
function cell_name(i) {
    return 'abcdefg'.charAt(col_of(i)) + (BOARD_SIZE - row_of(i));
}

function chebyshev(i, j) {
    var dr = Math.abs(row_of(i) - row_of(j));
    var dc = Math.abs(col_of(i) - col_of(j));
    return Math.max(dr, dc);
}

/* ---------- pure board operations (work on any board array) ---------- */

// all moves of the piece at i: [{ from, to, jump }]
function moves_from_on(board, i) {
    var out = [];
    if (board[i] === EMPTY) {
        return out;
    }
    var r = row_of(i);
    var c = col_of(i);
    for (var dr = -2; dr <= 2; dr++) {
        for (var dc = -2; dc <= 2; dc++) {
            if (dr === 0 && dc === 0) {
                continue;
            }
            var d = Math.max(Math.abs(dr), Math.abs(dc));
            if (d > 2) {
                continue;
            }
            var nr = r + dr;
            var nc = c + dc;
            if (!in_board(nr, nc)) {
                continue;
            }
            var j = idx(nr, nc);
            if (board[j] === EMPTY) {
                out.push({ from: i, to: j, jump: d === 2 });
            }
        }
    }
    return out;
}

function legal_moves_on(board, player) {
    var out = [];
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] === player) {
            out = out.concat(moves_from_on(board, i));
        }
    }
    return out;
}

// applies a valid move on the given board (mutates it); returns the captured
// count, and when `out` is given, pushes the captured cell indices into it
function apply_on(board, move, out) {
    var p = board[move.from];
    var opp = other(p);
    if (move.jump) {
        board[move.from] = EMPTY;
    }
    board[move.to] = p;
    var captured = 0;
    var r = row_of(move.to);
    var c = col_of(move.to);
    for (var dr = -1; dr <= 1; dr++) {
        for (var dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) {
                continue;
            }
            var nr = r + dr;
            var nc = c + dc;
            if (in_board(nr, nc)) {
                var j = idx(nr, nc);
                if (board[j] === opp) {
                    board[j] = p;
                    captured++;
                    if (out) {
                        out.push(j);
                    }
                }
            }
        }
    }
    return captured;
}

function counts_on(board) {
    var red = 0, blue = 0, empty = 0;
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] === RED) {
            red++;
        } else if (board[i] === BLUE) {
            blue++;
        } else {
            empty++;
        }
    }
    return { red: red, blue: blue, empty: empty };
}

function over_on(board) {
    var c = counts_on(board);
    if (c.empty === 0 || c.red === 0 || c.blue === 0) {
        return true;
    }
    return legal_moves_on(board, RED).length === 0 &&
        legal_moves_on(board, BLUE).length === 0;
}

/* ---------- game state ---------- */

function getState() {
    return state;
}

function new_game() {
    game_counter++;
    var board = [];
    for (var i = 0; i < CELL_COUNT; i++) {
        board.push(EMPTY);
    }
    board[idx(BOARD_SIZE - 1, 0)] = RED; // a1
    board[idx(0, BOARD_SIZE - 1)] = RED; // g7
    board[idx(0, 0)] = BLUE; // a7
    board[idx(BOARD_SIZE - 1, BOARD_SIZE - 1)] = BLUE; // g1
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
        history: [], // { board, turn, last_move, move_count } snapshots for undo
        game_id: game_counter
    };
    return state;
}

// Applies a move for the current player. Returns true when the move was
// legal and played; state.last_captured then holds the capture count.
function apply_move(from, to) {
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
        move_count: state.move_count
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
    if (legal_moves_on(state.board, opp).length > 0) {
        state.turn = opp;
    } else if (legal_moves_on(state.board, mover).length > 0) {
        state.passed_player = opp; // opponent passes, mover plays again
    } else {
        state.turn = opp; // nobody can move; the game-over check ends it
    }
    var c = counts_on(state.board);
    if (c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (legal_moves_on(state.board, RED).length === 0 &&
         legal_moves_on(state.board, BLUE).length === 0)) {
        state.over = true;
        state.winner = c.red === c.blue ? 0 : (c.red > c.blue ? RED : BLUE);
        state.final_counts = c;
    }
    return true;
}

// Reverts the last move. Returns false when there is nothing to undo.
function undo_move() {
    if (!state || state.history.length === 0) {
        return false;
    }
    var h = state.history.pop();
    state.board = h.board;
    state.turn = h.turn;
    state.last_move = h.last_move;
    state.move_count = h.move_count;
    state.over = false;
    state.winner = 0;
    state.passed_player = 0;
    state.last_captured = 0;
    state.last_captured_cells = [];
    state.final_counts = null;
    return true;
}

/* ---------- AI ---------- */

function piece_diff_on(board, player) {
    var c = counts_on(board);
    return player === RED ? c.red - c.blue : c.blue - c.red;
}

function evaluate_on(board, player) {
    var mob = legal_moves_on(board, player).length -
        legal_moves_on(board, other(player)).length;
    return piece_diff_on(board, player) * 10 + mob;
}

function minimax(board, player, depth, alpha, beta, ai_player) {
    if (over_on(board)) {
        var diff = piece_diff_on(board, ai_player);
        if (diff > 0) {
            return 100000 + diff;
        }
        if (diff < 0) {
            return -100000 + diff;
        }
        return 0;
    }
    if (depth === 0) {
        return evaluate_on(board, ai_player);
    }
    var moves = legal_moves_on(board, player);
    if (moves.length === 0) {
        // pass: the other player moves again (over_on ruled out a double pass)
        return minimax(board, other(player), depth, alpha, beta, ai_player);
    }
    // try capturing moves first for better alpha-beta pruning
    var scored = moves.map(function(m) {
        var copy = board.slice();
        return { move: m, captured: apply_on(copy, m) };
    });
    scored.sort(function(a, b) { return b.captured - a.captured; });
    if (player === ai_player) {
        var best = -Infinity;
        for (var i = 0; i < scored.length; i++) {
            var copy = board.slice();
            apply_on(copy, scored[i].move);
            best = Math.max(best, minimax(copy, other(player), depth - 1, alpha, beta, ai_player));
            alpha = Math.max(alpha, best);
            if (beta <= alpha) {
                break;
            }
        }
        return best;
    }
    var worst = Infinity;
    for (var k = 0; k < scored.length; k++) {
        var copy2 = board.slice();
        apply_on(copy2, scored[k].move);
        worst = Math.min(worst, minimax(copy2, other(player), depth - 1, alpha, beta, ai_player));
        beta = Math.min(beta, worst);
        if (beta <= alpha) {
            break;
        }
    }
    return worst;
}

// Picks a move for the current player. easy = random, normal = greedy
// 1-ply on piece difference, hard = alpha-beta minimax of depth AI_LEVELS.
function ai_choose_move(difficulty) {
    if (!state || state.over) {
        return null;
    }
    var moves = legal_moves_on(state.board, state.turn);
    if (moves.length === 0) {
        return null;
    }
    var level = AI_LEVELS[difficulty];
    if (!level) {
        level = 0;
    }
    if (level === 0) {
        return moves[Math.floor(Math.random() * moves.length)];
    }
    var ai_player = state.turn;
    var best_score = -Infinity;
    var best_moves = [];
    for (var i = 0; i < moves.length; i++) {
        var copy = state.board.slice();
        apply_on(copy, moves[i]);
        var score;
        if (level === 1) {
            score = piece_diff_on(copy, ai_player) * 10;
        } else {
            score = minimax(copy, other(ai_player), level - 1, -Infinity, Infinity, ai_player);
        }
        if (score > best_score) {
            best_score = score;
            best_moves = [moves[i]];
        } else if (score === best_score) {
            best_moves.push(moves[i]);
        }
    }
    return best_moves[Math.floor(Math.random() * best_moves.length)];
}
