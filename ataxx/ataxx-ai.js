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

// Cell-only Zobrist hash (no side-to-move key): EMPTY cells contribute 0
// (exactly like board_hash, which skips v == 0), so the per-node key is
// cells_hash(board) ^ (player === BLUE ? ZOB_TURN : 0).
function cells_hash(board) {
    var h = 0;
    for (var i = 0; i < CELL_COUNT; i++) {
        var v = board[i];
        if (v) {
            h ^= ZOBRIST[i * 4 + v];
        }
    }
    return h >>> 0;
}

function board_hash(board, player) {
    return (cells_hash(board) ^ (player === BLUE ? ZOB_TURN : 0)) >>> 0;
}

/* ---------- tracked make/unmake (incremental node state) ----------

   The search plays every move on one shared board (make/unmake). Instead of
   recomputing counts_on (a 49-cell pass) and the Zobrist hash (another
   49-cell pass) at every node, apply_track/unapply_track maintain them
   incrementally in ctx.st = { hash, counts } with exact integer updates, so
   st.hash always equals cells_hash(board) and st.counts equals
   counts_on(board) — the tests verify this over random games. Only non-zero
   cell values are XORed, matching board_hash. */

function apply_track(board, move, out, st) {
    var p = board[move.from];
    var opp = other(p);
    var h = st.hash;
    var c = st.counts;
    if (move.jump) {
        h ^= ZOBRIST[move.from * 4 + p]; // clone keeps the origin piece: no XOR
        board[move.from] = EMPTY;
        if (p === RED) { c.red--; } else { c.blue--; }
        c.empty++;
    }
    board[move.to] = p;
    h ^= ZOBRIST[move.to * 4 + p];
    if (p === RED) { c.red++; } else { c.blue++; }
    c.empty--;
    var captured = 0;
    var nb = NEIGHBORS[1][move.to];
    for (var k = 0; k < nb.length; k++) {
        var j = nb[k];
        if (board[j] === opp) {
            board[j] = p;
            h ^= ZOBRIST[j * 4 + opp];
            h ^= ZOBRIST[j * 4 + p];
            captured++;
            if (opp === RED) { c.red--; } else { c.blue--; }
            if (p === RED) { c.red++; } else { c.blue++; }
            if (out) {
                out.push(j);
            }
        }
    }
    st.hash = h >>> 0;
    return captured;
}

function unapply_track(board, move, captured_cells, st) {
    var p = board[move.to];
    var opp = other(p);
    var h = st.hash;
    var c = st.counts;
    h ^= ZOBRIST[move.to * 4 + p];
    board[move.to] = EMPTY;
    if (p === RED) { c.red--; } else { c.blue--; }
    c.empty++;
    if (move.jump) {
        board[move.from] = p;
        h ^= ZOBRIST[move.from * 4 + p];
        if (p === RED) { c.red++; } else { c.blue++; }
        c.empty--;
    }
    for (var i = 0; i < captured_cells.length; i++) {
        var j = captured_cells[i];
        board[j] = opp;
        h ^= ZOBRIST[j * 4 + p];
        h ^= ZOBRIST[j * 4 + opp];
        if (p === RED) { c.red--; } else { c.blue--; }
        if (opp === RED) { c.red++; } else { c.blue++; }
    }
    st.hash = h >>> 0;
}

/* ---------- evaluation ---------- */

// Scratch buffers reused across scan_board calls (the AI is single-threaded
// and scan_board never re-enters itself), zeroed at the start of each call —
// avoids allocating four Int8Array(CELL_COUNT) per evaluation.
var SCAN_REACH = [new Int8Array(CELL_COUNT), new Int8Array(CELL_COUNT)];
var SCAN_ADJ = [new Int8Array(CELL_COUNT), new Int8Array(CELL_COUNT)];

// One pass over the board computing, per side (indexed by player value,
// 1 = RED, 2 = BLUE):
//   - pot: empty cells within Chebyshev distance 2 of a piece (clone targets,
//     the growth potential — matters early)
//   - hang: sum over empty cells the OPPONENT can land on of the own pieces
//     adjacent to that cell — the pieces the opponent could actually flip
//     next move, counted once per threatening landing cell
//   - cor / edge: corner / edge cells owned (stable anchors, few neighbors)
//   - mob: legal-move count of the side (empty cells within distance 2 of a
//     piece, counted per piece like legal_moves_on, i.e. with multiplicity)
//   - counts: { red, blue, empty, blocked }, same as counts_on
// Only the small per-side summary arrays are freshly allocated per call.
function scan_board(board) {
    var reach = SCAN_REACH;
    var adj = SCAN_ADJ;
    reach[0].fill(0); reach[1].fill(0);
    adj[0].fill(0); adj[1].fill(0);
    var pot = [0, 0, 0], hang = [0, 0, 0], cor = [0, 0, 0], edge = [0, 0, 0], mob = [0, 0, 0];
    var red = 0, blue = 0;
    for (var i = 0; i < CELL_COUNT; i++) {
        var p = board[i];
        if (!p || p === BLOCKED) {
            continue;
        }
        var pi = p - 1; // 0 for RED, 1 for BLUE
        if (p === RED) {
            red++;
        } else {
            blue++;
        }
        if (IS_CORNER[i]) {
            cor[p]++;
        } else if (IS_EDGE[i]) {
            edge[p]++;
        }
        var nb2 = NEIGHBORS[2][i];
        for (var k = 0; k < nb2.length; k++) {
            var j = nb2[k];
            reach[pi][j] = 1;
            if (board[j] === EMPTY) {
                mob[p]++; // one legal move per (piece, empty destination); player-value indexed like pot/hang
            }
        }
        var nb1 = NEIGHBORS[1][i];
        for (var k2 = 0; k2 < nb1.length; k2++) {
            adj[pi][nb1[k2]]++;
        }
    }
    var empty = 0, blocked = 0;
    for (var l = 0; l < CELL_COUNT; l++) {
        if (board[l] === EMPTY) {
            empty++;
            if (reach[0][l]) { pot[RED]++; }
            if (reach[1][l]) { pot[BLUE]++; }
            if (reach[1][l]) { hang[RED] += adj[0][l]; } // Bleu lands on l: Rouge pieces around flip
            if (reach[0][l]) { hang[BLUE] += adj[1][l]; }
        } else if (board[l] === BLOCKED) {
            blocked++;
        }
    }
    return { pot: pot, hang: hang, cor: cor, edge: edge, mob: mob,
             counts: { red: red, blue: blue, empty: empty, blocked: blocked },
             // the scratch tables themselves, valid until the next scan_board
             // call (consumers must read what they need before any recursive
             // call rescans):
             // - adj[p-1][j] = number of p pieces adjacent to j (exactly
             //   captures_on(board, j, other(p)))
             // - reach[p-1][j] = 1 when some p piece is within Chebyshev 2 of j
             //   (exactly the opponent-landing bitmap the jump-cut needs)
             adj: adj, reach: reach };
}

// Static evaluation terms from `player`'s perspective, weighted. Exposed
// individually (not just summed) so the trace UI can show *why* a position
// scores the way it does. The growth-potential weight fades as the board
// fills (endgame: material and stability dominate).
function eval_terms(board, player) {
    // one scan_board pass gives counts AND mobility — no separate counts_on
    // or move_count_on calls (mob is exactly the legal-move count, multiplicity
    // included, so the evaluation is unchanged)
    return eval_terms_scan(scan_board(board), player);
}

// Same terms, but from an existing scan_board result (the quiescence search
// scans once per node and reuses the result for the stand-pat, the terminal
// check via mob, and the capture filter via adj — no second pass).
function eval_terms_scan(s, player) {
    var c = s.counts;
    var opp = other(player);
    var diff = player === RED ? c.red - c.blue : c.blue - c.red;
    var mob = s.mob[player] - s.mob[opp];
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
    var n = 0;
    var nb = NEIGHBORS[1][to];
    for (var k = 0; k < nb.length; k++) {
        if (board[nb[k]] === opp) {
            n++;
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
// Scratch buffer for the opponent-reach bitmap in ai_moves_on, reused
// across calls (zeroed at the start of each use) instead of allocating a new
// Int8Array per node.
var REACH_OPP_SCRATCH = new Int8Array(CELL_COUNT);

// Cells the opponent could land on next (within Chebyshev 2 of an enemy
// piece), built into REACH_OPP_SCRATCH. Called lazily — only once a dominated
// jump is actually found — because the scan costs a full pass over the enemy
// pieces and most nodes have no dominated jump at all. The result is a pure
// function of the board, so lazy building yields exactly the same kept set as
// building it up front.
function scan_reach_opp(board, opp) {
    var reachOpp = REACH_OPP_SCRATCH;
    reachOpp.fill(0);
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] !== opp) {
            continue;
        }
        var nb = NEIGHBORS[2][i];
        for (var k = 0; k < nb.length; k++) {
            reachOpp[nb[k]] = 1;
        }
    }
    return reachOpp;
}

// Jump-cut decision for one jump move: a jump is cut when it is dominated
// (some own piece is adjacent to the destination, so the clone to it exists
// and dominates) AND the origin piece is not attackable next move (no empty
// cell adjacent to the origin that the opponent could land on). reachOpp is
// passed null and built on demand via scan_reach_opp.
function keep_jump_cut(board, player, opp, mv, reach) {
    var nbTo = NEIGHBORS[1][mv.to];
    var dominated = false;
    for (var nk = 0; nk < nbTo.length; nk++) {
        if (board[nbTo[nk]] === player) {
            dominated = true;
            break;
        }
    }
    if (!dominated) {
        return true;
    }
    var reachOpp = reach.value || (reach.value = scan_reach_opp(board, opp));
    var nbFrom = NEIGHBORS[1][mv.from];
    for (var nk = 0; nk < nbFrom.length; nk++) {
        var l = nbFrom[nk];
        if (board[l] === EMPTY && reachOpp[l]) {
            return true; // origin attackable: the jump saves it, keep it
        }
    }
    return false;
}

function ai_moves_on(board, player, empty_count, jump_cut) {
    var moves = legal_moves_on(board, player);
    if (!jump_cut || JUMP_CUT_MIN_EMPTIES <= 0 || empty_count < JUMP_CUT_MIN_EMPTIES) {
        return moves;
    }
    var opp = other(player);
    var reach = { value: null };
    var out = null; // switch to a filtered copy at the first cut move
    for (var k = 0; k < moves.length; k++) {
        var mv = moves[k];
        if (mv.jump && !keep_jump_cut(board, player, opp, mv, reach)) {
            if (!out) {
                out = moves.slice(0, k); // everything before was kept
            }
            continue;
        }
        if (out) {
            out.push(mv);
        }
    }
    return out || moves;
}

// Capture moves of `player` for the quiescence search, generated directly in
// legal_moves_on order. The capture count of a destination j is read from the
// scan's adjacency table — adjOpp[j] is exactly captures_on(board, j, opp) —
// and the jump-cut's opponent-reach bitmap is the scan's reach table, so no
// per-move neighbor rescan and no extra reach pass. Jump-cut is applied to the
// capture jumps with the same per-move rule as ai_moves_on, so the kept set
// (and its order, before the caller's stable sort) is identical.
function cap_moves_on(board, player, opp, adjOpp, reachOpp, empty_count, jump_cut) {
    var caps = [];
    var cut = jump_cut && JUMP_CUT_MIN_EMPTIES > 0 && empty_count >= JUMP_CUT_MIN_EMPTIES;
    var reach = { value: reachOpp };
    for (var i = 0; i < CELL_COUNT; i++) {
        if (board[i] !== player) {
            continue;
        }
        var nb = NEIGHBORS[2][i];
        var jf = NEIGHBOR_JUMP[i];
        for (var k = 0; k < nb.length; k++) {
            var j = nb[k];
            if (board[j] !== EMPTY) {
                continue;
            }
            var cap = adjOpp[j];
            if (cap === 0) {
                continue;
            }
            var jump = jf[k];
            var mv = { from: i, to: j, jump: jump };
            if (cut && jump && !keep_jump_cut(board, player, opp, mv, reach)) {
                continue;
            }
            caps.push({ move: mv, key: cap * 2 + (jump ? 0 : 1) });
        }
    }
    return caps;
}

// Search order: the transposition-table best move first, then captures (more
// first), then corner/edge destinations, clones before jumps.
function order_moves(board, moves, opp, tt_move) {
    var scored = [];
    for (var i = 0; i < moves.length; i++) {
        var mv = moves[i];
        var key = captures_on(board, mv.to, opp) * 16;
        if (IS_EDGE[mv.to]) {
            key += IS_CORNER[mv.to] ? 8 : 4;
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

/* ---------- progress-event payload (shared by root/depth/done) ---------- */

// The payload every search progress event carries besides its own fields: the
// tied best set (for the done event: just the move actually played), the PV
// after the leading best move, the eval-terms breakdown of that child
// position, and the node/time counters. One builder, so the three event
// kinds (root in ai_root_moves, depth via depth_event, done in
// ai_search_finish) can never drift apart.
function event_payload(board, turn, depth, ctx, best_move, best_moves) {
    var child = board.slice();
    apply_on(child, best_move);
    return {
        best_all: best_moves.map(function(m) { return { from: m.from, to: m.to }; }),
        pv: pv_with_root(board, turn, depth, ctx.tt, best_move),
        eval: eval_terms(child, turn),
        nodes: ctx.nodes,
        ms: Date.now() - ctx.start
    };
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
        report: null,
        st: null // { hash, counts }: incremental cells_hash/counts_on of the
        // shared board, maintained by apply_track/unapply_track (lazy init in
        // negamax/quiescence, fresh at every root call)
    };
}

// A copy of ctx with only the deadline changed, keeping the level's config
// (tt/jump_cut/margin/report): used to redo a depth-1 that a tiny budget cut
// short, so the redo searches exactly like the session would have.
function ctx_with_deadline(ctx, budget_ms) {
    var copy = new_search_ctx(budget_ms);
    copy.tt = ctx.tt;
    copy.jump_cut = ctx.jump_cut;
    copy.margin = ctx.margin;
    copy.report = ctx.report;
    return copy;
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
    if (!ctx.st) {
        ctx.st = { hash: cells_hash(board), counts: counts_on(board) };
    }
    var c = ctx.st.counts; // exact counts_on(board), maintained incrementally
    var opp = other(player);
    // one scan gives the stand-pat terms AND both mobilities — the terminal
    // check reads mob (mob[p] is exactly move_count_on(board, p), and
    // ai_moves_on is empty exactly when legal_moves_on is) — so no separate
    // movegen pass is needed just for the terminal test
    var s = scan_board(board);
    if (c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (s.mob[player] === 0 && s.mob[opp] === 0)) {
        return terminal_score(c, player, ply);
    }
    var t = eval_terms_scan(s, player);
    var stand = t.piece + t.mob + t.hang + t.corner + t.edge + t.pot;
    if (stand >= beta) {
        return stand;
    }
    if (stand > alpha) {
        alpha = stand;
    }
    if (qleft <= 0) {
        return stand;
    }
    // captures only, counted straight from the scan's adjacency table, with the
    // scan's reach table as the jump-cut's opponent-landing bitmap
    var caps = cap_moves_on(board, player, opp, s.adj[opp - 1], s.reach[opp - 1], c.empty, ctx.jump_cut);
    if (caps.length === 0) {
        return stand;
    }
    caps.sort(function(a, b) { return b.key - a.key; });
    var best = stand;
    var pool = ctx.cap_pool || (ctx.cap_pool = []);
    for (var k = 0; k < caps.length; k++) {
        // make/unmake on the shared board; the captured-cells list is pooled
        // per ply so the recursion can't clobber it before the unmake
        var cap = pool[ply] || (pool[ply] = []);
        cap.length = 0;
        apply_track(board, caps[k].move, cap, ctx.st);
        var sc = -quiescence(board, opp, -beta, -alpha, ctx, qleft - 1, ply + 1);
        unapply_track(board, caps[k].move, cap, ctx.st);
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
    if (!ctx.st) {
        ctx.st = { hash: cells_hash(board), counts: counts_on(board) };
    }
    var c = ctx.st.counts; // exact counts_on(board), maintained incrementally
    var opp = other(player);
    var moves = ai_moves_on(board, player, c.empty, ctx.jump_cut);
    if (c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (moves.length === 0 && move_count_on(board, opp) === 0)) {
        return terminal_score(c, player, ply);
    }
    var key = null;
    var tt_move = null;
    if (ctx.tt) {
        key = (ctx.st.hash ^ (player === BLUE ? ZOB_TURN : 0)) >>> 0;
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
    var pool = ctx.cap_pool || (ctx.cap_pool = []);
    for (var i = 0; i < moves.length; i++) {
        // make/unmake on the shared board (no board copy per node)
        var cap = pool[ply] || (pool[ply] = []);
        cap.length = 0;
        apply_track(board, moves[i], cap, ctx.st);
        var sc = -negamax(board, opp, depth - 1, -beta, -alpha, ctx, qleft, ply + 1);
        unapply_track(board, moves[i], cap, ctx.st);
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
    // fresh incremental state for this root call (the shared board is back at
    // the root position: every apply above was paired with an unapply)
    ctx.st = { hash: cells_hash(board), counts: counts_on(board) };
    var c = ctx.st.counts;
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
    var cap = [];
    for (var i = 0; i < moves.length; i++) {
        // make/unmake on the shared board (no board copy per root move)
        cap.length = 0;
        apply_track(board, moves[i], cap, ctx.st);
        var score;
        if (depth <= 1) {
            score = evaluate_on(board, turn);
        } else {
            score = -negamax(board, opp, depth - 1, -Infinity, Infinity, ctx, QUIESCENCE_DEPTH, 1);
        }
        unapply_track(board, moves[i], cap, ctx.st);
        if (ctx.aborted) {
            return null;
        }
        if (score > best_score) {
            best_score = score;
            best_moves = [moves[i]];
        } else if (score >= best_score - margin) {
            best_moves.push(moves[i]);
        }
        if (report) {
            // the whole tied best set, not just the first move: the final
            // pick is random among these, so the UI highlights all of them
            var payload = event_payload(board, turn, depth, ctx, best_moves[0], best_moves);
            payload.type = 'root';
            payload.depth = depth;
            payload.index = i;
            payload.count = moves.length;
            payload.from = moves[i].from;
            payload.to = moves[i].to;
            payload.score = score;
            payload.best_from = best_moves[0].from;
            payload.best_to = best_moves[0].to;
            payload.best_score = best_score;
            report(payload);
        }
    }
    return { moves: best_moves, score: best_score };
}

/* ---------- resumable iterative-deepening session ----------

   One session per AI turn, driven by the single ai_run_session loop (below)
   so the two paths can never drift: the worker (ai_choose_move) drains it
   under one hard deadline, the file:// fallback (fallback_sync_ai in
   ataxx-ai-turn.js) pulls one step per macrotask. All state — hard deadline,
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
    var mv = res.moves[0];
    var payload = event_payload(sess.board, sess.turn, sess.depth, sess.ctx, mv, res.moves);
    payload.type = 'depth';
    payload.depth = sess.depth;
    payload.score = res.score;
    payload.from = mv.from;
    payload.to = mv.to;
    return payload;
}

// Ends a session: picks randomly among the tied best moves, emits the 'done'
// event carrying the move actually played, and returns it (null when the side
// to move has no legal move at all).
function ai_search_finish(sess) {
    if (!sess.best) {
        // depth 1 was cut short (tiny budget): redo it without a deadline,
        // keeping the level's config (tt/jump_cut/margin/report)
        sess.best = ai_root_moves(sess.board, sess.turn, 1,
            ctx_with_deadline(sess.ctx, Infinity));
        sess.reached = 1;
    }
    if (!sess.best) {
        return null;
    }
    var ctx = sess.ctx;
    var move = sess.best.moves[Math.floor(Math.random() * sess.best.moves.length)];
    if (ctx.report) {
        // best_all carries just the move actually played
        var payload = event_payload(sess.board, sess.turn, sess.reached, ctx, move, [move]);
        payload.type = 'done';
        payload.depth = sess.reached;
        payload.score = sess.best.score;
        payload.from = move.from;
        payload.to = move.to;
        ctx.report(payload);
    }
    return move;
}

/* ---------- the single session driver ----------

   One loop drives every search session, so the worker and the file://
   fallback can never drift apart (this seam once shipped a bug: an aborted
   slice was mistaken for a stop and the search collapsed to depth 1 with
   time left). The worker (ai_choose_move) drains ai_run_session in one go
   under the single hard deadline; the fallback (fallback_sync_ai in
   ataxx-ai-turn.js) pulls one step per macrotask so the page keeps painting. */

// Drives `sess` one ai_search_step per pull; each yield carries the step's
// status ('depth' | 'aborted' | 'done'). slice_fn (null = Infinity, the
// worker's single hard deadline) returns the ms budget of the next step. An
// aborted step is retried while the hard deadline is still ahead and ends the
// loop once time is out. The generator's return value is the chosen move
// (ai_search_finish: random among the tied best), null when the side to move
// has no legal move.
function* ai_run_session(sess, slice_fn) {
    var st = 'depth';
    while (st === 'depth' || (st === 'aborted' && Date.now() < sess.hard_deadline)) {
        st = ai_search_step(sess, slice_fn ? slice_fn() : Infinity);
        yield st;
    }
    return ai_search_finish(sess);
}

// Picks a move for `turn` on `board` by draining the single session driver
// (ai_run_session) under one hard deadline. Depth 1 always completes and
// seeds the best set; deeper levels iterate depths 2..max_depth, each
// completed depth replacing the best set, an aborted one discarded.
// budget_ms overrides the level's budget (used by tests). on_report
// (optional) receives the start/depth/done progress events; the per-root-move
// and node events come from ai_root_moves/check_time via ctx.report, so the
// UI (or the worker) can visualize the search live. Pure: the position is
// passed explicitly and the global `state` is never read, so the worker
// needs no graft and the tests stay headless. Returns null when the side to
// move has no legal move.
function ai_choose_move(board, turn, difficulty, budget_ms, on_report) {
    if (!board || move_count_on(board, turn) === 0) {
        return null;
    }
    var sess = ai_new_search(board, turn, difficulty, budget_ms, on_report);
    if (sess.done) {
        return sess.blunder; // easy-level blunder: random legal move, no search
    }
    var gen = ai_run_session(sess, null);
    var r = gen.next();
    while (!r.done) {
        r = gen.next();
    }
    return r.value;
}
