/* ataxx-ai.js — the AI opponent. Loaded after ataxx-engine.js (in index.html
   and in ataxx-ai-worker.js); uses the engine's board representation and pure
   helpers (legal_moves_on, apply_on, counts_on, row_of, col_of, idx, other,
   RED/BLUE/EMPTY/BLOCKED, CELL_COUNT, BOARD_SIZE). This file is pure itself:
   no DOM, no timers, no global state, so it runs headless in the unit tests
   (via ataxx.js) and inside the Web Worker.

   Design follows the research notes in AI-NOTES.md: iterative-deepening
   negamax with alpha-beta pruning, move ordering (captures, then valuable
   destinations, clones before jumps), quiescence on captures at the horizon,
   a Zobrist transposition table and dominated-jump pruning on the strong
   levels (the "JumpCut" of the gataxx engine, worth ~+88 Elo there), and a
   phase-blended evaluation: piece difference (dominant) + mobility +
   hanging pieces (own pieces the opponent can actually flip next move) +
   corner/edge anchors + growth potential early on. */

var DIFFICULTIES = ['easy', 'normal', 'hard'];

// difficulty -> search profile. max_depth bounds iterative deepening, budget_ms
// the total thinking time (the worker runs off-thread, so the budget bounds
// the wait; on the file:// fallback the UI slices the same budget into
// macrotasks). easy stays beatable: depth 1 plus a blunder chance and a small
// margin so it sometimes picks a near-best instead of the best move.
var AI_LEVELS = {
    easy: { max_depth: 1, budget_ms: 60, tt: false, jump_cut: false, blunder: 0.3, margin: 0.3 },
    normal: { max_depth: 6, budget_ms: 400, tt: true, jump_cut: true, blunder: 0, margin: 0 },
    hard: { max_depth: 14, budget_ms: 5000, tt: true, jump_cut: true, blunder: 0, margin: 0 }
};

var WIN_SCORE = 100000; // mate detection threshold: terminal scores use a
// 2*WIN_SCORE base (see terminal_score) so any mate still satisfies
// |score| >= WIN_SCORE
var QUIESCENCE_DEPTH = 6; // capture-only plies followed at the horizon
var TIME_CHECK_MASK = 511; // the search checks its deadline every 512 nodes
var JUMP_CUT_MIN_EMPTIES = 12; // dominated jumps are cut only while the board is open

// Evaluation weights, relative to the piece count. The piece count dominates
// on purpose: a clone grows it by one and no tactical term may outweigh that.
// hang prices only pieces the opponent can really capture next move (an enemy
// must have an empty landing cell adjacent to them), which is the "don't pile
// your pieces around an empty square the opponent can land on" rule from the
// strategy literature. pot (reachable empty cells = clone targets) matters
// more in the opening; edge/corner anchors are stable because they have few
// neighbors to be flipped from.
var EVAL_WEIGHTS = { piece: 10, mob: 1, hang: 3, corner: 4, edge: 1, pot: 0.8 };

/* ---------- Zobrist hashing (transposition table keys) ----------
   One random 32-bit key per (cell, value), XORed over the board plus a key
   for the side to move. The PRNG is seeded: the table is built once per
   load and stays deterministic across runs, which keeps the tests
   reproducible. A 32-bit hash only risks rare collisions (they cost search
   time, never move legality, which the UI re-validates). */

function mulberry32(seed) {
    return function() {
        seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
        var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

var ZOBRIST = [];
var ZOB_TURN = 0;
(function init_zobrist() {
    var rnd = mulberry32(0xA7A7A7); // fixed seed: deterministic hashes
    for (var i = 0; i < CELL_COUNT * 4 + 1; i++) {
        ZOBRIST.push((rnd() * 4294967296) >>> 0);
    }
    ZOB_TURN = ZOBRIST[CELL_COUNT * 4];
})();

function board_hash(board, player) {
    var h = 0;
    for (var i = 0; i < CELL_COUNT; i++) {
        var v = board[i];
        if (v) {
            h ^= ZOBRIST[i * 4 + v];
        }
    }
    if (player === BLUE) {
        h ^= ZOB_TURN;
    }
    return h >>> 0;
}

/* ---------- evaluation ---------- */

// One pass over the board computing, per side (indexed by player value,
// 1 = RED, 2 = BLUE):
//   - pot: empty cells within Chebyshev distance 2 of a piece (clone targets,
//     the growth potential — matters early)
//   - hang: sum over empty cells the OPPONENT can land on of the own pieces
//     adjacent to that cell — the pieces the opponent could actually flip
//     next move, counted once per threatening landing cell
//   - cor / edge: corner / edge cells owned (stable anchors, few neighbors)
function scan_board(board) {
    var reach = [new Int8Array(CELL_COUNT), new Int8Array(CELL_COUNT)];
    var adj = [new Int8Array(CELL_COUNT), new Int8Array(CELL_COUNT)];
    for (var i = 0; i < CELL_COUNT; i++) {
        var p = board[i];
        if (!p || p === BLOCKED) {
            continue;
        }
        var pi = p - 1; // 0 for RED, 1 for BLUE
        var r = row_of(i);
        var c = col_of(i);
        var dr, dc, nr, nc;
        for (dr = -2; dr <= 2; dr++) {
            nr = r + dr;
            if (nr < 0 || nr >= BOARD_SIZE) {
                continue;
            }
            for (dc = -2; dc <= 2; dc++) {
                if (!dr && !dc) {
                    continue;
                }
                nc = c + dc;
                if (nc < 0 || nc >= BOARD_SIZE) {
                    continue;
                }
                reach[pi][idx(nr, nc)] = 1;
            }
        }
        for (dr = -1; dr <= 1; dr++) {
            nr = r + dr;
            if (nr < 0 || nr >= BOARD_SIZE) {
                continue;
            }
            for (dc = -1; dc <= 1; dc++) {
                if (!dr && !dc) {
                    continue;
                }
                nc = c + dc;
                if (nc < 0 || nc >= BOARD_SIZE) {
                    continue;
                }
                adj[pi][idx(nr, nc)]++;
            }
        }
    }
    var pot = [0, 0, 0], hang = [0, 0, 0], cor = [0, 0, 0], edge = [0, 0, 0];
    for (var l = 0; l < CELL_COUNT; l++) {
        if (board[l] === EMPTY) {
            if (reach[0][l]) { pot[RED]++; }
            if (reach[1][l]) { pot[BLUE]++; }
            if (reach[1][l]) { hang[RED] += adj[0][l]; } // Bleu lands on l: Rouge pieces around flip
            if (reach[0][l]) { hang[BLUE] += adj[1][l]; }
        } else if (board[l] !== BLOCKED) {
            var rl = row_of(l), cl = col_of(l);
            var on_edge = rl === 0 || rl === BOARD_SIZE - 1 || cl === 0 || cl === BOARD_SIZE - 1;
            var on_corner = on_edge && (rl === 0 || rl === BOARD_SIZE - 1) && (cl === 0 || cl === BOARD_SIZE - 1);
            if (on_corner) {
                cor[board[l]]++;
            } else if (on_edge) {
                edge[board[l]]++;
            }
        }
    }
    return { pot: pot, hang: hang, cor: cor, edge: edge };
}

// Static evaluation terms from `player`'s perspective, weighted. Exposed
// individually (not just summed) so the trace UI can show *why* a position
// scores the way it does. The growth-potential weight fades as the board
// fills (endgame: material and stability dominate).
function eval_terms(board, player) {
    var c = counts_on(board);
    var s = scan_board(board);
    var opp = other(player);
    var diff = player === RED ? c.red - c.blue : c.blue - c.red;
    var mob = legal_moves_on(board, player).length - legal_moves_on(board, opp).length;
    var denom = CELL_COUNT - c.blocked - 4; // playable cells at the game start
    var phase = denom > 0 ? c.empty / denom : 0; // 1 at the start, 0 when full
    return {
        piece: EVAL_WEIGHTS.piece * diff,
        mob: EVAL_WEIGHTS.mob * mob,
        hang: EVAL_WEIGHTS.hang * (s.hang[opp] - s.hang[player]),
        corner: EVAL_WEIGHTS.corner * (s.cor[player] - s.cor[opp]),
        edge: EVAL_WEIGHTS.edge * (s.edge[player] - s.edge[opp]),
        pot: EVAL_WEIGHTS.pot * (0.4 + 0.6 * phase) * (s.pot[player] - s.pot[opp])
    };
}

// Static evaluation from `player`'s perspective: the sum of the terms, in the
// same order as the former inline expression, so the value is unchanged.
function evaluate_on(board, player) {
    var t = eval_terms(board, player);
    return t.piece + t.mob + t.hang + t.corner + t.edge + t.pot;
}

// Terminal score from `player`'s perspective. The final margin rides on top of
// the base, and the ply distance (real moves from the root; passes don't
// count) is subtracted for wins and added for losses: among several winning
// lines the fastest win is preferred, and losses are delayed. This matters in
// the endgame, where a jump and a clone can both win with the same margin —
// without the ply term they tie and the random tie-break can pick the jump,
// which makes no progress toward filling the board and can leave the game
// cycling. The base is 2*WIN_SCORE so even the slowest mate stays above
// WIN_SCORE and is still caught by the |score| >= WIN_SCORE checks.
function terminal_score(c, player, ply) {
    var diff = player === RED ? c.red - c.blue : c.blue - c.red;
    ply = ply || 0;
    if (diff > 0) {
        return 2 * WIN_SCORE - 64 * ply + diff;
    }
    if (diff < 0) {
        return -2 * WIN_SCORE + 64 * ply + diff;
    }
    return 0;
}

/* ---------- move generation and ordering ---------- */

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

// AI move list for the search: all legal moves, minus "dominated" jumps while
// the board is open (above JUMP_CUT_MIN_EMPTIES empty cells). A jump to a
// cell one of our own pieces is adjacent to converts exactly the pieces the
// clone to that cell converts (conversions depend only on the destination)
// but also empties the origin, so the clone dominates it. The jump is kept when
// the origin piece is attackable next move (the jump saves it) and in the
// endgame. Precedent: the gataxx engine's JumpCut (worth ~+88 Elo there). A
// subset of legal_moves_on, and empty exactly when legal_moves_on is.
function ai_moves_on(board, player, empty_count, jump_cut) {
    var moves = legal_moves_on(board, player);
    if (!jump_cut || JUMP_CUT_MIN_EMPTIES <= 0 || empty_count < JUMP_CUT_MIN_EMPTIES) {
        return moves;
    }
    var opp = other(player);
    // cells the opponent could land on next (within Chebyshev 2 of an enemy piece)
    var reachOpp = new Int8Array(CELL_COUNT);
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] !== opp) {
            continue;
        }
        var r = row_of(i);
        var c = col_of(i);
        for (var dr = -2; dr <= 2; dr++) {
            var nr = r + dr;
            if (nr < 0 || nr >= BOARD_SIZE) {
                continue;
            }
            for (var dc = -2; dc <= 2; dc++) {
                if (!dr && !dc) {
                    continue;
                }
                var nc = c + dc;
                if (nc < 0 || nc >= BOARD_SIZE) {
                    continue;
                }
                reachOpp[idx(nr, nc)] = 1;
            }
        }
    }
    var out = [];
    for (var k = 0; k < moves.length; k++) {
        var mv = moves[k];
        if (!mv.jump) {
            out.push(mv);
            continue;
        }
        // dominated iff some own piece is adjacent to the destination (so a
        // clone to it exists)
        var tr = row_of(mv.to);
        var tc = col_of(mv.to);
        var dominated = false;
        for (dr = -1; dr <= 1 && !dominated; dr++) {
            nr = tr + dr;
            if (nr < 0 || nr >= BOARD_SIZE) {
                continue;
            }
            for (dc = -1; dc <= 1; dc++) {
                if (!dr && !dc) {
                    continue;
                }
                nc = tc + dc;
                if (nc < 0 || nc >= BOARD_SIZE) {
                    continue;
                }
                if (board[idx(nr, nc)] === player) {
                    dominated = true;
                    break;
                }
            }
        }
        if (!dominated) {
            out.push(mv);
            continue;
        }
        // keep the jump only if the origin piece is attackable next move
        var fr = row_of(mv.from);
        var fc = col_of(mv.from);
        var attackable = false;
        for (dr = -1; dr <= 1 && !attackable; dr++) {
            nr = fr + dr;
            if (nr < 0 || nr >= BOARD_SIZE) {
                continue;
            }
            for (dc = -1; dc <= 1; dc++) {
                if (!dr && !dc) {
                    continue;
                }
                nc = fc + dc;
                if (nc < 0 || nc >= BOARD_SIZE) {
                    continue;
                }
                var l = idx(nr, nc);
                if (board[l] === EMPTY && reachOpp[l]) {
                    attackable = true;
                    break;
                }
            }
        }
        if (attackable) {
            out.push(mv);
        }
    }
    return out;
}

// Search order: the transposition-table best move first, then captures (more
// first), then corner/edge destinations, clones before jumps.
function order_moves(board, moves, opp, tt_move) {
    var scored = [];
    for (var i = 0; i < moves.length; i++) {
        var mv = moves[i];
        var key = captures_on(board, mv.to, opp) * 16;
        var r = row_of(mv.to);
        var c = col_of(mv.to);
        if (r === 0 || r === BOARD_SIZE - 1 || c === 0 || c === BOARD_SIZE - 1) {
            key += (r === 0 || r === BOARD_SIZE - 1) && (c === 0 || c === BOARD_SIZE - 1) ? 8 : 4;
        }
        if (!mv.jump) {
            key += 1; // cloning grows the piece count
        }
        if (tt_move && tt_move.from === mv.from && tt_move.to === mv.to) {
            key += 1000000;
        }
        scored.push({ move: mv, key: key });
    }
    scored.sort(function(a, b) { return b.key - a.key; });
    for (var k = 0; k < scored.length; k++) {
        moves[k] = scored[k].move;
    }
    return moves;
}

/* ---------- principal variation (display only) ---------- */

// Follow the TT's best moves from `board` for up to `depth` plies: the line of
// play the search currently expects. Display only — the search itself never
// relies on it, and entries may come from a shallower iteration, which is fine
// for a preview.
function pv_from(board, player, depth, tt) {
    var pv = [];
    if (!tt) {
        return pv;
    }
    var b = board.slice();
    var p = player;
    for (var d = 0; d < depth; d++) {
        var entry = tt.get(board_hash(b, p));
        if (!entry || !entry.move) {
            break;
        }
        pv.push({ from: entry.move.from, to: entry.move.to });
        apply_on(b, entry.move);
        p = other(p);
    }
    return pv;
}

// PV starting with a known root move (the root position itself is never stored
// in the TT, so the root move is prepended explicitly).
function pv_with_root(board, turn, depth, tt, root_move) {
    var child = board.slice();
    apply_on(child, root_move);
    return [{ from: root_move.from, to: root_move.to }].concat(
        pv_from(child, other(turn), Math.max(0, depth - 1), tt));
}

/* ---------- search ---------- */

// Search context shared by one ai_choose_move call: past the deadline the
// current iteration is aborted and the root keeps the previous depth's best.
// tt/jump_cut/margin are set from the difficulty level by the caller.
// report (optional) is a callback receiving progress events for a live
// visualization of the search — {type:'nodes'|'root'|'depth'|'start'|'done',
// ...} — always with nodes and ms since the ctx was created. It never
// influences the search itself.
function new_search_ctx(budget_ms) {
    return {
        deadline: Date.now() + budget_ms,
        start: Date.now(),
        aborted: false,
        nodes: 0,
        cur_depth: 0, // root depth currently being searched (for 'nodes' events)
        tt: null,
        jump_cut: false,
        margin: 0,
        report: null
    };
}

function check_time(ctx) {
    if ((ctx.nodes & TIME_CHECK_MASK) === 0 && Date.now() > ctx.deadline) {
        ctx.aborted = true;
    }
    // live node counter for the trace UI: every 16384 nodes (the deadline
    // check above already runs every 512, this one is much rarer)
    if (ctx.report && (ctx.nodes & 16383) === 0) {
        ctx.report({ type: 'nodes', depth: ctx.cur_depth, nodes: ctx.nodes, ms: Date.now() - ctx.start });
    }
}

// Quiescence: at the horizon, follow capturing moves only, so the evaluation
// never stands just before a capture swings it. Stand-pat plus captures.
function quiescence(board, player, alpha, beta, ctx, qleft, ply) {
    ply = ply || 0;
    ctx.nodes++;
    check_time(ctx);
    if (ctx.aborted) {
        return 0;
    }
    var c = counts_on(board);
    var opp = other(player);
    var moves = ai_moves_on(board, player, c.empty, ctx.jump_cut);
    if (c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (moves.length === 0 && legal_moves_on(board, opp).length === 0)) {
        return terminal_score(c, player, ply);
    }
    var stand = evaluate_on(board, player);
    if (stand >= beta) {
        return stand;
    }
    if (stand > alpha) {
        alpha = stand;
    }
    if (qleft <= 0) {
        return stand;
    }
    var caps = [];
    for (var i = 0; i < moves.length; i++) {
        var cap = captures_on(board, moves[i].to, opp);
        if (cap > 0) {
            caps.push({ move: moves[i], key: cap * 2 + (moves[i].jump ? 0 : 1) });
        }
    }
    if (caps.length === 0) {
        return stand;
    }
    caps.sort(function(a, b) { return b.key - a.key; });
    var best = stand;
    for (var k = 0; k < caps.length; k++) {
        var copy = board.slice();
        apply_on(copy, caps[k].move);
        var sc = -quiescence(copy, opp, -beta, -alpha, ctx, qleft - 1, ply + 1);
        if (ctx.aborted) {
            return 0;
        }
        if (sc > best) {
            best = sc;
        }
        if (best > alpha) {
            alpha = best;
        }
        if (alpha >= beta) {
            break;
        }
    }
    return best;
}

// Negamax with alpha-beta pruning and a Zobrist transposition table.
// Terminal: board full, a side wiped out, or neither side can move (a double
// pass); a single pass recurses with the same board and the other player.
function negamax(board, player, depth, alpha, beta, ctx, qleft, ply) {
    ply = ply || 0;
    ctx.nodes++;
    check_time(ctx);
    if (ctx.aborted) {
        return 0;
    }
    var c = counts_on(board);
    var opp = other(player);
    var moves = ai_moves_on(board, player, c.empty, ctx.jump_cut);
    if (c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (moves.length === 0 && legal_moves_on(board, opp).length === 0)) {
        return terminal_score(c, player, ply);
    }
    var key = null;
    var tt_move = null;
    if (ctx.tt) {
        key = board_hash(board, player);
        var entry = ctx.tt.get(key);
        if (entry) {
            tt_move = entry.move;
            // mate scores are ply-relative (faster win = higher); the table
            // stores them root-relative, so convert back to this node's ply
            var escore = entry.score;
            if (escore >= WIN_SCORE) {
                escore -= 64 * ply;
            } else if (escore <= -WIN_SCORE) {
                escore += 64 * ply;
            }
            if (entry.depth >= depth) {
                if (entry.flag === 0) {
                    return escore;
                }
                if (entry.flag === 1 && escore >= beta) {
                    return escore;
                }
                if (entry.flag === 2 && escore <= alpha) {
                    return escore;
                }
            }
        }
    }
    if (moves.length === 0) {
        // pass: the other player moves again (a double pass is terminal above);
        // a pass is not a real move, so the ply distance stays unchanged
        return -negamax(board, opp, depth - 1, -beta, -alpha, ctx, qleft, ply);
    }
    if (depth <= 0) {
        return quiescence(board, player, alpha, beta, ctx, qleft, ply);
    }
    order_moves(board, moves, opp, tt_move);
    var orig_alpha = alpha;
    var best = -Infinity;
    var best_move = null;
    for (var i = 0; i < moves.length; i++) {
        var copy = board.slice();
        apply_on(copy, moves[i]);
        var sc = -negamax(copy, opp, depth - 1, -beta, -alpha, ctx, qleft, ply + 1);
        if (ctx.aborted) {
            return 0;
        }
        if (sc > best) {
            best = sc;
            best_move = moves[i];
        }
        if (best > alpha) {
            alpha = best;
        }
        if (alpha >= beta) {
            break;
        }
    }
    if (ctx.tt && key !== null && !ctx.aborted) {
        var flag = best <= orig_alpha ? 2 : (best >= beta ? 1 : 0);
        // store mate scores root-relative (ply removed) so they can be
        // converted back to the right ply when the entry is reused
        var stored = best;
        if (stored >= WIN_SCORE) {
            stored += 64 * ply;
        } else if (stored <= -WIN_SCORE) {
            stored -= 64 * ply;
        }
        ctx.tt.set(key, { depth: depth, score: stored, flag: flag, move: best_move });
    }
    return best;
}

// One root iteration: the best moves for `turn` on `board` at exactly `depth`
// plies, as { moves, score }. With ctx.margin > 0 the returned move set also
// contains every move within that margin of the best score (used by the easy
// level to vary its play). Depth 1 (evaluate_on per move) always completes;
// deeper depths honor ctx and return null when aborted mid-iteration.
function ai_root_moves(board, turn, depth, ctx) {
    var c = counts_on(board);
    var moves = ai_moves_on(board, turn, c.empty, ctx.jump_cut);
    if (moves.length === 0) {
        return null;
    }
    var opp = other(turn);
    order_moves(board, moves, opp, null);
    ctx.cur_depth = depth;
    var report = ctx.report;
    var best_score = -Infinity;
    var best_moves = [];
    var margin = ctx.margin || 0;
    for (var i = 0; i < moves.length; i++) {
        var copy = board.slice();
        apply_on(copy, moves[i]);
        var score;
        if (depth <= 1) {
            score = evaluate_on(copy, turn);
        } else {
            score = -negamax(copy, opp, depth - 1, -Infinity, Infinity, ctx, QUIESCENCE_DEPTH, 1);
            if (ctx.aborted) {
                return null;
            }
        }
        if (score > best_score) {
            best_score = score;
            best_moves = [moves[i]];
        } else if (score >= best_score - margin) {
            best_moves.push(moves[i]);
        }
        if (report) {
            var best_child = board.slice();
            apply_on(best_child, best_moves[0]);
            report({
                type: 'root', depth: depth, index: i, count: moves.length,
                from: moves[i].from, to: moves[i].to, score: score,
                best_from: best_moves[0].from, best_to: best_moves[0].to, best_score: best_score,
                // the whole tied best set, not just the first move: the final
                // pick is random among these, so the UI highlights all of them
                best_all: best_moves.map(function(mv) { return { from: mv.from, to: mv.to }; }),
                pv: pv_with_root(board, turn, depth, ctx.tt, best_moves[0]),
                eval: eval_terms(best_child, turn),
                nodes: ctx.nodes, ms: Date.now() - ctx.start
            });
        }
    }
    return { moves: best_moves, score: best_score };
}

/* ---------- resumable iterative-deepening session ----------

   One session per AI turn, shared by the two search drivers so they can never
   drift: the worker (ai_choose_move) runs it to completion under one hard
   deadline, the file:// fallback (fallback_sync_ai in ataxx-ai-turn.js) slices
   it over macrotasks, one depth per step. All state — hard deadline,
   transposition table, best move set so far, node count — lives in the
   session; the progress events are built by the single helpers below. */

// Creates a search session for `turn` on `board`. budget_ms overrides the
// level's budget (used by tests). on_report (optional) receives the
// start/depth/done progress events; the per-root-move and node events flow
// through ctx.report (ai_root_moves and check_time), exactly as before.
function ai_new_search(board, turn, difficulty, budget_ms, on_report) {
    var level = AI_LEVELS[difficulty] || AI_LEVELS.normal;
    var ctx = new_search_ctx(budget_ms || level.budget_ms);
    ctx.tt = level.tt ? new Map() : null;
    ctx.jump_cut = !!level.jump_cut;
    ctx.margin = level.margin || 0;
    ctx.report = on_report || null;
    var sess = {
        board: board,
        turn: turn,
        level: level,
        ctx: ctx,
        hard_deadline: ctx.deadline,
        depth: 1,
        best: null,
        reached: 0,
        done: false,
        blunder: null
    };
    // easy-level blunder: sometimes skip the search entirely and play a
    // random legal move (keeps the level beatable)
    if (Math.random() < (level.blunder || 0)) {
        var all = legal_moves_on(board, turn);
        sess.blunder = all.length ? all[Math.floor(Math.random() * all.length)] : null;
        sess.done = true;
        if (on_report) {
            on_report({ type: 'done', blunder: true, nodes: 0, ms: 0 });
        }
        return sess;
    }
    if (on_report) {
        on_report({
            type: 'start', difficulty: difficulty,
            max_depth: level.max_depth, budget_ms: ctx.deadline - ctx.start
        });
    }
    return sess;
}

// One iterative-deepening step of a session: searches sess.depth. Returns
// 'depth' when that depth completed and the next one follows, 'done' when the
// session is finished (max depth reached or a forced win/loss; sess.best is
// final), or 'aborted' when the depth was cut short by its slice (sess.best
// still holds the previous depth's result and sess.depth is unchanged, so
// the caller may retry the same depth with a bigger slice). slice_ms bounds
// this step only — the session's hard deadline always applies; the worker
// passes Infinity, the sliced fallback passes its slice.
function ai_search_step(sess, slice_ms) {
    var ctx = sess.ctx;
    if (sess.done) {
        return 'done';
    }
    ctx.aborted = false;
    ctx.deadline = (slice_ms == null || slice_ms === Infinity)
        ? sess.hard_deadline
        : Math.min(sess.hard_deadline, Date.now() + slice_ms);
    var res = ai_root_moves(sess.board, sess.turn, sess.depth, ctx);
    if (!res) {
        return 'aborted';
    }
    sess.best = res;
    sess.reached = sess.depth;
    if (ctx.report && sess.depth >= 2) {
        ctx.report(depth_event(sess, res));
    }
    if (Math.abs(res.score) >= WIN_SCORE || sess.depth >= sess.level.max_depth) {
        sess.done = true;
        return 'done';
    }
    sess.depth++;
    return 'depth';
}

// Progress event for a completed depth: the tied best set, the PV and the
// eval-terms breakdown of the position after the leading move — the single
// builder shared by the worker and the sliced fallback.
function depth_event(sess, res) {
    var ctx = sess.ctx;
    var mv = res.moves[0];
    var child = sess.board.slice();
    apply_on(child, mv);
    return {
        type: 'depth', depth: sess.depth, score: res.score,
        from: mv.from, to: mv.to,
        best_all: res.moves.map(function(m) { return { from: m.from, to: m.to }; }),
        pv: pv_with_root(sess.board, sess.turn, sess.depth, ctx.tt, mv),
        eval: eval_terms(child, sess.turn),
        nodes: ctx.nodes, ms: Date.now() - ctx.start
    };
}

// Ends a session: picks randomly among the tied best moves, emits the 'done'
// event carrying the move actually played, and returns it (null when the side
// to move has no legal move at all).
function ai_search_finish(sess) {
    if (!sess.best) {
        // depth 1 was cut short (tiny budget): redo it without a deadline
        sess.best = ai_root_moves(sess.board, sess.turn, 1, new_search_ctx(Infinity));
        sess.reached = 1;
    }
    if (!sess.best) {
        return null;
    }
    var ctx = sess.ctx;
    var move = sess.best.moves[Math.floor(Math.random() * sess.best.moves.length)];
    if (ctx.report) {
        var child = sess.board.slice();
        apply_on(child, move);
        ctx.report({
            type: 'done', depth: sess.reached, score: sess.best.score,
            from: move.from, to: move.to,
            best_all: [{ from: move.from, to: move.to }], // the move actually played
            pv: pv_with_root(sess.board, sess.turn, sess.reached, ctx.tt, move),
            eval: eval_terms(child, sess.turn),
            nodes: ctx.nodes, ms: Date.now() - ctx.start
        });
    }
    return move;
}

// Picks a move for `turn` on `board` with a resumable search session (see
// ai_new_search): the worker drives it to completion under one hard
// deadline, the file:// fallback slices the same session over macrotasks, so
// both paths share the iterative-deepening loop, the transposition table and
// the progress events. Depth 1 always completes and seeds the best set;
// deeper levels iterate depths 2..max_depth, each completed depth replacing
// the best set, an aborted one discarded. budget_ms overrides the level's
// budget (used by tests). on_report (optional) receives the start/depth/done
// progress events; the per-root-move and node events come from
// ai_root_moves/check_time via ctx.report, so the UI (or the worker) can
// visualize the search live. Pure: the position is passed explicitly and the
// global `state` is never read, so the worker needs no graft and the tests
// stay headless. Returns null when the side to move has no legal move.
function ai_choose_move(board, turn, difficulty, budget_ms, on_report) {
    if (!board || legal_moves_on(board, turn).length === 0) {
        return null;
    }
    var sess = ai_new_search(board, turn, difficulty, budget_ms, on_report);
    if (sess.done) {
        return sess.blunder; // easy-level blunder: random legal move, no search
    }
    var st = ai_search_step(sess, Infinity);
    while (st === 'depth') {
        st = ai_search_step(sess, Infinity); // one hard deadline: an abort ends the loop
    }
    return ai_search_finish(sess);
}
