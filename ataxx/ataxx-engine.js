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

// difficulty -> search profile for the AI. The search is iterative deepening
// from depth 1 up to max_depth, aborted when budget_ms is spent (the UI runs
// it in a Web Worker, so the budget bounds the wait, not the freeze). easy
// stays beatable: 1-ply evaluation plus a blunder chance.
var AI_LEVELS = {
    easy: { max_depth: 1, budget_ms: 50, blunder: 0.3 },
    normal: { max_depth: 4, budget_ms: 300, blunder: 0 },
    hard: { max_depth: 8, budget_ms: 3000, blunder: 0 }
};
// extra plies followed at the horizon, capturing moves only (quiescence)
var QUIESCENCE_DEPTH = 4;
// the search checks its deadline every 512 nodes
var TIME_CHECK_MASK = 511;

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

// Pieces of `player` that an enemy piece can capture next move (enemy within
// Chebyshev distance 2, i.e. able to land adjacent). The AI was leaving such
// pieces hanging; the evaluation now prices them in.
function exposure_on(board, player) {
    var opp = other(player);
    var exposed = 0;
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] !== player) {
            continue;
        }
        var r = row_of(i);
        var c = col_of(i);
        var threatened = false;
        for (var dr = -2; dr <= 2 && !threatened; dr++) {
            for (var dc = -2; dc <= 2 && !threatened; dc++) {
                if (dr === 0 && dc === 0) {
                    continue;
                }
                var nr = r + dr;
                var nc = c + dc;
                if (in_board(nr, nc) && board[idx(nr, nc)] === opp) {
                    threatened = true;
                }
            }
        }
        if (threatened) {
            exposed++;
        }
    }
    return exposed;
}

var EXPOSURE_WEIGHT = 4;

function evaluate_on(board, player) {
    var mob = legal_moves_on(board, player).length -
        legal_moves_on(board, other(player)).length;
    return piece_diff_on(board, player) * 10 + mob +
        (exposure_on(board, other(player)) - exposure_on(board, player)) * EXPOSURE_WEIGHT;
}

// Leaf evaluation from the counts and move lists already computed for the
// node; exposure is one extra scan of the board.
function leaf_score(board, counts, moves, opp_moves, player, ai_player) {
    var diff = counts.red - counts.blue;
    var mob = moves.length - opp_moves.length;
    var expo = exposure_on(board, other(player)) - exposure_on(board, player);
    if (ai_player !== player) {
        diff = -diff;
        mob = -mob;
        expo = -expo;
    }
    return diff * 10 + mob + expo * EXPOSURE_WEIGHT;
}

function terminal_score(counts, ai_player) {
    var diff = ai_player === RED ? counts.red - counts.blue : counts.blue - counts.red;
    if (diff > 0) {
        return 100000 + diff;
    }
    if (diff < 0) {
        return -100000 + diff;
    }
    return 0;
}

// Captures a move landing on `to` would make, computed without applying it.
function captures_on(board, to, opp) {
    var r = row_of(to);
    var c = col_of(to);
    var n = 0;
    for (var dr = -1; dr <= 1; dr++) {
        for (var dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) {
                continue;
            }
            var nr = r + dr;
            var nc = c + dc;
            if (in_board(nr, nc) && board[idx(nr, nc)] === opp) {
                n++;
            }
        }
    }
    return n;
}

// Search context shared by one ai_choose_move call: past the deadline the
// current iteration is aborted and the root keeps the previous depth's best.
function new_search_ctx(budget_ms) {
    return { deadline: Date.now() + budget_ms, aborted: false, nodes: 0 };
}

function check_time(ctx) {
    if ((ctx.nodes & TIME_CHECK_MASK) === 0 && Date.now() > ctx.deadline) {
        ctx.aborted = true;
    }
}

// Quiescence: at the horizon, follow capturing moves only, so the evaluation
// never stands just before a capture swings it. Same alpha-beta shape as
// minimax (max for the AI player, min for the opponent).
function quiescence(board, player, alpha, beta, ai_player, ctx, qleft) {
    ctx.nodes++;
    check_time(ctx);
    if (ctx.aborted) {
        return 0;
    }
    var moves = legal_moves_on(board, player);
    var opp_moves = legal_moves_on(board, other(player));
    var c = counts_on(board);
    if (c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (moves.length === 0 && opp_moves.length === 0)) {
        return terminal_score(c, ai_player);
    }
    var opp = other(player);
    var caps = [];
    for (var i = 0; i < moves.length; i++) {
        var cap = captures_on(board, moves[i].to, opp);
        if (cap > 0) {
            caps.push({ move: moves[i], cap: cap });
        }
    }
    if (qleft <= 0 || caps.length === 0) {
        return leaf_score(board, c, moves, opp_moves, player, ai_player);
    }
    caps.sort(function(a, b) { return b.cap - a.cap; });
    if (player === ai_player) {
        var best = -Infinity;
        for (i = 0; i < caps.length; i++) {
            var copy = board.slice();
            apply_on(copy, caps[i].move);
            best = Math.max(best, quiescence(copy, opp, alpha, beta, ai_player, ctx, qleft - 1));
            if (ctx.aborted) {
                return 0;
            }
            alpha = Math.max(alpha, best);
            if (beta <= alpha) {
                break;
            }
        }
        return best;
    }
    var worst = Infinity;
    for (var k = 0; k < caps.length; k++) {
        var copy2 = board.slice();
        apply_on(copy2, caps[k].move);
        worst = Math.min(worst, quiescence(copy2, opp, alpha, beta, ai_player, ctx, qleft - 1));
        if (ctx.aborted) {
            return 0;
        }
        beta = Math.min(beta, worst);
        if (beta <= alpha) {
            break;
        }
    }
    return worst;
}

// Alpha-beta minimax. One movegen per player plus one count per node; the
// game-over test, the pass and the leaf all reuse those. Captures are ordered
// first (computed without applying) for better pruning. ctx/qleft are
// optional so older callers keep working.
function minimax(board, player, depth, alpha, beta, ai_player, ctx, qleft) {
    if (!ctx) {
        ctx = new_search_ctx(Infinity);
    }
    if (qleft === undefined) {
        qleft = QUIESCENCE_DEPTH;
    }
    ctx.nodes++;
    check_time(ctx);
    if (ctx.aborted) {
        return 0;
    }
    var moves = legal_moves_on(board, player);
    var opp_moves = legal_moves_on(board, other(player));
    var c = counts_on(board);
    if (c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (moves.length === 0 && opp_moves.length === 0)) {
        return terminal_score(c, ai_player);
    }
    if (moves.length === 0) {
        // pass: the other player moves again (a double pass is terminal above)
        return minimax(board, other(player), depth, alpha, beta, ai_player, ctx, qleft);
    }
    if (depth === 0) {
        return quiescence(board, player, alpha, beta, ai_player, ctx, qleft);
    }
    var opp = other(player);
    var scored = [];
    for (var i = 0; i < moves.length; i++) {
        scored.push({ move: moves[i], cap: captures_on(board, moves[i].to, opp) });
    }
    scored.sort(function(a, b) { return b.cap - a.cap; });
    if (player === ai_player) {
        var best = -Infinity;
        for (i = 0; i < scored.length; i++) {
            var copy = board.slice();
            apply_on(copy, scored[i].move);
            best = Math.max(best, minimax(copy, opp, depth - 1, alpha, beta, ai_player, ctx, qleft));
            if (ctx.aborted) {
                return 0;
            }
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
        worst = Math.min(worst, minimax(copy2, opp, depth - 1, alpha, beta, ai_player, ctx, qleft));
        if (ctx.aborted) {
            return 0;
        }
        beta = Math.min(beta, worst);
        if (beta <= alpha) {
            break;
        }
    }
    return worst;
}

// One root iteration: the best moves for `turn` on `board` at exactly `depth`
// plies, as { moves, score }. Depth 1 (evaluate_on per move) always completes;
// deeper depths honor ctx and return null when aborted mid-iteration. Pure:
// no timers, so the UI can slice iterative deepening into macrotasks.
function ai_root_moves(board, turn, depth, ctx) {
    var moves = legal_moves_on(board, turn);
    if (moves.length === 0) {
        return null;
    }
    var best_score = -Infinity;
    var best_moves = [];
    for (var i = 0; i < moves.length; i++) {
        var copy = board.slice();
        apply_on(copy, moves[i]);
        var score;
        if (depth <= 1) {
            score = evaluate_on(copy, turn);
        } else {
            score = minimax(copy, other(turn), depth - 1, -Infinity, Infinity, turn, ctx);
            if (ctx.aborted) {
                return null;
            }
        }
        if (score > best_score) {
            best_score = score;
            best_moves = [moves[i]];
        } else if (score === best_score) {
            best_moves.push(moves[i]);
        }
    }
    return { moves: best_moves, score: best_score };
}

// Picks a move for the current player. Depth 1 always completes and seeds the
// best set — for easy it is the whole search, on top of the blunder chance.
// Deeper levels iterate depths 2..max_depth under one shared deadline; each
// completed depth replaces the best set, an aborted one is discarded.
// budget_ms overrides the level's budget (used by tests).
function ai_choose_move(difficulty, budget_ms) {
    if (!state || state.over) {
        return null;
    }
    var moves = legal_moves_on(state.board, state.turn);
    if (moves.length === 0) {
        return null;
    }
    var level = AI_LEVELS[difficulty] || AI_LEVELS.normal;
    if (Math.random() < (level.blunder || 0)) {
        return moves[Math.floor(Math.random() * moves.length)];
    }
    var ctx = new_search_ctx(budget_ms || level.budget_ms);
    var best = ai_root_moves(state.board, state.turn, 1, ctx);
    for (var depth = 2; depth <= level.max_depth && best; depth++) {
        var res = ai_root_moves(state.board, state.turn, depth, ctx);
        if (!res) {
            break; // aborted: keep the previous depth's best
        }
        best = res;
        if (Math.abs(best.score) >= 100000) {
            break; // forced win/loss found, no need to search deeper
        }
    }
    if (!best) {
        best = ai_root_moves(state.board, state.turn, 1, new_search_ctx(Infinity));
    }
    return best.moves[Math.floor(Math.random() * best.moves.length)];
}
