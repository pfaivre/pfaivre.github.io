// Unit tests for the Ataxx engine, run with Node's built-in test runner:
//   node --test ataxx/*.test.js
// The engine is headless-safe (its UI boot only runs when `document` exists).
//
// Tests use native ESM dynamic imports — the same module graph the browser
// loads, including circular imports. No source stripping, no declaration
// scraping, no style constraints on production code.

const test = require('node:test');
const assert = require('node:assert/strict');

// Stub globalThis.localStorage before loading modules: Node 26 has an
// experimental localStorage global whose getter emits a warning when accessed
// without --localstorage-file. Setting a plain object here replaces the getter.
// Persistence tests override this with their own stub.
globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
};

let A;
let EMPTY, RED, BLUE;

test.before(async () => {
    const modules = [];
    for (const f of [
        '../storage.mjs',
        '../fx.mjs',
        './ataxx-version.mjs',
        './ataxx-release-notes.mjs',
        './ataxx-engine.mjs',
        './ataxx-ai.mjs',
        './ataxx-anim.mjs',
        './ataxx-trace.mjs',
        './ataxx-ai-turn.mjs',
        './ataxx-tour.mjs',
        './ataxx-ui.mjs',
    ]) {
        modules.push(await import(f));
    }

    // Merge all module namespaces into A. Each property is a getter
    // delegating to the module namespace, so reassigned bindings
    // (state, game_score_hist, ...) read live — same as the browser.
    A = {};
    for (const mod of modules) {
        for (const key of Object.keys(mod)) {
            if (!(key in A)) {
                Object.defineProperty(A, key, {
                    get: () => mod[key],
                    enumerable: true,
                    configurable: true,
                });
            }
        }
    }

    ({ EMPTY, RED, BLUE } = A);
    A.settings.log_moves = false; // keep the test output clean; re-enabled in the log tests
});

const idx = (r, c) => r * 7 + c;

// Resets the engine to a deterministic board (default = fresh game).
function setup(board) {
    A.new_game();
    const s = A.getState();
    if (board) {
        s.board = board;
    }
    return s;
}

function empty_board() {
    return new Array(49).fill(EMPTY);
}

/* ---------- initial position ---------- */

test('new_game: two pieces per player in opposite corners, Rouge to move', () => {
    const s = A.new_game();
    assert.equal(s.board[idx(6, 0)], RED, 'a1');
    assert.equal(s.board[idx(0, 6)], RED, 'g7');
    assert.equal(s.board[idx(0, 0)], BLUE, 'a7');
    assert.equal(s.board[idx(6, 6)], BLUE, 'g1');
    const c = A.counts_on(s.board);
    assert.equal(c.red, 2);
    assert.equal(c.blue, 2);
    assert.equal(c.empty, 45);
    assert.equal(s.turn, RED);
    assert.equal(s.over, false);
    assert.equal(s.move_count, 0);
});

test('cell_name: a1 is bottom-left, g7 is top-right', () => {
    assert.equal(A.cell_name(idx(6, 0)), 'a1');
    assert.equal(A.cell_name(idx(0, 6)), 'g7');
    assert.equal(A.cell_name(idx(0, 0)), 'a7');
});

/* ---------- legal moves ---------- */

test('legal_moves at start: 8 moves per corner piece (3 clones + 5 jumps)', () => {
    setup();
    const board = A.getState().board;
    const from_a1 = A.moves_from_on(board, idx(6, 0));
    assert.equal(from_a1.length, 8);
    assert.equal(from_a1.filter(m => !m.jump).length, 3);
    assert.equal(from_a1.filter(m => m.jump).length, 5);
    assert.equal(A.legal_moves_on(board, RED).length, 16, 'both Rouge corners move');
});

test('moves_from_on: corner piece reaches distance-1 and distance-2 cells only', () => {
    const board = empty_board();
    board[idx(0, 0)] = RED;
    const moves = A.moves_from_on(board, idx(0, 0));
    const tos = moves.map(m => m.to).sort((a, b) => a - b);
    assert.deepEqual(tos, [1, 2, 7, 8, 9, 14, 15, 16]); // sorted indices of the 8 reachable cells
});

test('moves_from_on: occupied destinations are not offered', () => {
    const board = empty_board();
    board[idx(3, 3)] = RED;
    board[idx(3, 4)] = BLUE; // blocks a clone destination
    const moves = A.moves_from_on(board, idx(3, 3));
    assert.ok(!moves.some(m => m.to === idx(3, 4)));
    assert.ok(moves.some(m => m.to === idx(3, 5) && m.jump));
});

/* ---------- applying moves ---------- */

test('clone keeps the original piece, jump empties it', () => {
    let s = setup();
    assert.ok(A.apply_move(idx(6, 0), idx(5, 0))); // clone
    assert.equal(s.board[idx(6, 0)], RED, 'clone keeps the origin');
    assert.equal(s.board[idx(5, 0)], RED);
    assert.equal(s.turn, BLUE);

    s = setup();
    assert.ok(A.apply_move(idx(6, 0), idx(4, 0))); // jump
    assert.equal(s.board[idx(6, 0)], EMPTY, 'jump empties the origin');
    assert.equal(s.board[idx(4, 0)], RED);
});

test('apply_move rejects illegal moves', () => {
    const s = setup();
    assert.equal(A.apply_move(idx(6, 0), idx(0, 6)), false, 'distance > 2');
    assert.equal(A.apply_move(idx(6, 0), idx(6, 0)), false, 'distance 0');
    assert.equal(A.apply_move(idx(6, 0), idx(0, 6)), false);
    assert.equal(A.apply_move(idx(0, 0), idx(0, 1)), false, 'not this player\'s piece (a7 is Bleu)');
    assert.equal(A.apply_move(idx(3, 3), idx(3, 4)), false, 'no piece at origin');
    s.board[idx(5, 1)] = RED;
    assert.equal(A.apply_move(idx(6, 0), idx(5, 1)), false, 'occupied destination');
    assert.equal(s.move_count, 0, 'no move was recorded');
});

test('captures: opponent pieces adjacent to the destination convert', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(3, 3)] = BLUE;
    board[idx(3, 2)] = BLUE;
    board[idx(5, 5)] = BLUE; // not adjacent to the destination: survives
    const s = setup(board);
    s.turn = RED;
    assert.ok(A.apply_move(idx(2, 2), idx(2, 3))); // clone next to both BLUEs
    assert.equal(s.last_captured, 2);
    assert.deepEqual(s.last_captured_cells.slice().sort((a, b) => a - b), [idx(3, 2), idx(3, 3)]);
    assert.equal(s.board[idx(3, 3)], RED);
    assert.equal(s.board[idx(3, 2)], RED);
    assert.equal(s.board[idx(5, 5)], BLUE);
    const c = A.counts_on(s.board);
    assert.equal(c.red, 4);
    assert.equal(c.blue, 1);
});

test('capturing the last opponent piece ends the game', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(3, 3)] = BLUE;
    const s = setup(board);
    s.turn = RED;
    assert.ok(A.apply_move(idx(2, 2), idx(2, 3)));
    assert.equal(s.over, true);
    assert.equal(s.winner, RED);
    assert.equal(A.apply_move(idx(3, 3), idx(3, 4)), false, 'no moves after game over');
});

/* ---------- pass and game over ---------- */

test('a player with no move passes and the mover plays again', () => {
    const board = empty_board();
    for (let i = 0; i < 49; i++) board[i] = RED;
    board[idx(0, 0)] = BLUE;   // Bleu has no empty destination in reach
    board[idx(3, 4)] = EMPTY;
    board[idx(4, 4)] = EMPTY;
    const s = setup(board);
    s.turn = RED;
    assert.ok(A.apply_move(idx(3, 3), idx(3, 4)));
    assert.equal(s.over, false, 'game not over: an empty cell remains and Rouge can move');
    assert.equal(s.turn, RED, 'Rouge plays again');
    assert.equal(s.passed_player, BLUE);
});

test('game over when the board is full; winner has the most pieces', () => {
    const board = empty_board();
    for (let i = 0; i < 49; i++) board[i] = RED;
    board[idx(0, 0)] = BLUE;
    board[idx(3, 4)] = EMPTY;
    const s = setup(board);
    s.turn = RED;
    assert.ok(A.apply_move(idx(3, 3), idx(3, 4))); // fills the last cell
    assert.equal(s.over, true);
    assert.equal(s.winner, RED);
    assert.deepEqual(s.final_counts, { red: 48, blue: 1, empty: 0, blocked: 0 });
});

test('over_on: true for a full board, false for the fresh game', () => {
    const full = empty_board();
    for (let i = 0; i < 49; i++) full[i] = i % 2 === 0 ? RED : BLUE;
    assert.equal(A.over_on(full), true, 'no empty cell');
    assert.equal(A.over_on(A.new_game().board), false);
});

/* ---------- undo ---------- */

test('undo restores board, turn and move count', () => {
    const s = setup();
    const before = s.board.slice();
    A.apply_move(idx(6, 0), idx(5, 1)); // clone with a capture-free landing
    assert.equal(s.turn, BLUE);
    assert.ok(A.undo_move());
    assert.deepEqual(s.board, before);
    assert.equal(s.turn, RED);
    assert.equal(s.move_count, 0);
    assert.equal(A.undo_move(), false, 'nothing left to undo');
});

test('undo after game over reopens the game', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(3, 3)] = BLUE;
    const s = setup(board);
    s.turn = RED;
    A.apply_move(idx(2, 2), idx(2, 3));
    assert.equal(s.over, true);
    assert.ok(A.undo_move());
    assert.equal(s.over, false);
    assert.equal(s.winner, 0);
    assert.equal(s.turn, RED);
});

test('undo restores last_captured and last_captured_cells', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(5, 5)] = RED;
    board[idx(3, 3)] = BLUE;
    board[idx(3, 4)] = BLUE;
    board[idx(6, 6)] = BLUE;
    const s = setup(board);
    s.turn = RED;
    A.apply_move(idx(2, 2), idx(2, 3)); // clone, captures (3,3) and (3,4)
    assert.equal(s.last_captured, 2);
    const cells1 = s.last_captured_cells.slice().sort((a, b) => a - b);
    A.apply_move(idx(6, 6), idx(5, 6)); // Bleu captures (5,5)
    assert.equal(s.last_captured, 1);
    assert.ok(A.undo_move());
    assert.equal(s.last_captured, 2, 'undo restores the previous move capture count');
    assert.deepEqual(s.last_captured_cells.slice().sort((a, b) => a - b), cells1,
        'undo restores the previous move captured cells');
});

test('undo restores passed_player from before the undone move', () => {
    const board = empty_board();
    for (let i = 0; i < 49; i++) board[i] = RED;
    board[idx(0, 0)] = BLUE;   // Bleu's only piece
    board[idx(3, 4)] = EMPTY;
    board[idx(4, 4)] = EMPTY;
    const s = setup(board);
    s.turn = RED;
    assert.ok(A.apply_move(idx(3, 3), idx(3, 4)), 'M1: clone away from Bleu');
    assert.equal(s.passed_player, BLUE, 'M1 leaves Bleu with no move: forced pass');
    assert.equal(s.turn, RED, 'Rouge plays again');
    assert.ok(A.apply_move(idx(2, 2), idx(4, 4)), 'M2: jump frees (2,2), in Bleu reach');
    assert.equal(s.passed_player, 0, 'M2: Bleu can move again, no pass');
    assert.equal(s.turn, BLUE);
    assert.ok(A.undo_move());
    assert.equal(s.turn, RED, 'undo restores the turn');
    assert.equal(s.passed_player, BLUE, 'undo restores the pass status from before M2');
});

/* ---------- AI (ataxx-ai.mjs) ---------- */

test('ai_choose_move returns a legal move at every difficulty', () => {
    for (const diff of ['easy', 'normal', 'hard']) {
        const s = setup();
        const move = A.ai_choose_move(s.board, s.turn, diff);
        const legal = A.legal_moves_on(s.board, RED).some(m => m.from === move.from && m.to === move.to);
        assert.ok(legal, diff + ' move must be legal');
    }
});

test('ai_choose_move returns null when no move is possible', () => {
    // Rouge boxed in with no empty cell in reach: no legal move
    const board = empty_board();
    for (let r = 1; r <= 5; r++) for (let c = 1; c <= 5; c++) board[idx(r, c)] = RED;
    for (let i = 0; i < 49; i++) if (board[i] === EMPTY) board[i] = BLUE;
    const s2 = setup(board);
    s2.turn = RED;
    assert.equal(A.legal_moves_on(s2.board, RED).length, 0);
    assert.equal(A.ai_choose_move(s2.board, RED, 'normal'), null, 'no legal move -> null');
    // a full board (game over by filling) has no legal move either
    const full = new Array(49).fill(RED);
    assert.equal(A.ai_choose_move(full, RED, 'normal'), null, 'full board -> null');
});

test('ai hard takes the winning capture when available', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(5, 5)] = RED;
    board[idx(3, 3)] = BLUE; // capturable from (2,2) by cloning to (2,3) or (3,2)
    const s = setup(board);
    s.turn = RED;
    const move = A.ai_choose_move(s.board, s.turn, 'hard');
    const copy = s.board.slice();
    A.apply_on(copy, move);
    assert.equal(A.counts_on(copy).blue, 0, 'hard AI captures the last Bleu piece');
});

test('ai normal prefers the move that gains the most pieces', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(0, 0)] = RED; // far away, only reaches empty cells
    board[idx(3, 3)] = BLUE;
    board[idx(3, 4)] = BLUE;
    const s = setup(board);
    s.turn = RED;
    const move = A.ai_choose_move(s.board, s.turn, 'normal');
    const copy = s.board.slice();
    const captured = A.apply_on(copy, move);
    assert.equal(captured, 2, 'normal AI picks a double capture over a quiet move');
});

test('ai easy sometimes deviates but mostly plays a near-best move', () => {
    const s = setup();
    const ctx = A.new_search_ctx(Infinity);
    const best = A.ai_root_moves(s.board, RED, 1, ctx); // margin 0: exact best set
    let deviating = 0;
    for (let i = 0; i < 300; i++) {
        const m = A.ai_choose_move(s.board, RED, 'easy');
        assert.ok(A.legal_moves_on(s.board, RED).some(b => b.from === m.from && b.to === m.to),
            'easy move is legal');
        if (!best.moves.some(b => b.from === m.from && b.to === m.to)) deviating++;
    }
    // 30% blunder chance over 300 calls: never deviating is impossible if
    // blunders exist, always deviating is impossible if best moves are played
    assert.ok(deviating > 0, 'easy sometimes deviates from the best move');
    assert.ok(deviating < 300, 'easy still plays a best move most of the time');
});

test('ai returns a legal move at every difficulty from a mid-game position', () => {
    const s = setup();
    for (let i = 0; i < 10 && !s.over; i++) {
        const moves = A.legal_moves_on(s.board, s.turn);
        if (!moves.length) break;
        const m = moves[Math.floor(Math.random() * moves.length)];
        A.apply_move(m.from, m.to);
    }
    if (s.over) return; // random game ended early, nothing to check
    for (const diff of ['easy', 'normal', 'hard']) {
        const move = A.ai_choose_move(s.board, s.turn, diff);
        const legal = A.legal_moves_on(s.board, s.turn)
            .some(m => m.from === move.from && m.to === move.to);
        assert.ok(legal, diff + ' move must be legal mid-game');
    }
});

test('ai hard with a tiny budget still returns a legal move quickly', () => {
    const s = setup();
    const t0 = Date.now();
    const move = A.ai_choose_move(s.board, s.turn, 'hard', 1); // 1 ms: deeper iterations abort
    const elapsed = Date.now() - t0;
    const legal = A.legal_moves_on(s.board, RED)
        .some(m => m.from === move.from && m.to === move.to);
    assert.ok(legal, 'fallback depth-1 move is legal');
    assert.ok(elapsed < 5000, 'budget bounds the search, took ' + elapsed + 'ms');
});

test('ai_run_session: aborted slices are retried, reaching the same depth as one unsliced run', () => {
    const s = setup();
    const budget = 3000;
    // worker path: the driver drained in one go, single hard deadline
    const sessFull = A.ai_new_search(s.board, RED, 'normal', budget);
    const g1 = A.ai_run_session(sessFull, null);
    let r1 = g1.next();
    while (!r1.done) r1 = g1.next();
    // sliced path: the same driver pulled with tiny slices — an aborted step
    // is relaunched with all the remaining time instead of stopping early
    const sessSliced = A.ai_new_search(s.board, RED, 'normal', budget);
    let lastSt = null;
    const g2 = A.ai_run_session(sessSliced, () => {
        const remaining = sessSliced.hard_deadline - Date.now();
        return lastSt === 'aborted' && remaining > 0 ? remaining : 5;
    });
    let r2 = g2.next();
    while (!r2.done) {
        lastSt = r2.value;
        r2 = g2.next();
    }
    const legal = A.legal_moves_on(s.board, RED);
    assert.ok(r1.value && legal.some(m => m.from === r1.value.from && m.to === r1.value.to),
        'unsliced move is legal');
    assert.ok(r2.value && legal.some(m => m.from === r2.value.from && m.to === r2.value.to),
        'sliced move is legal');
    // the regression this pins: an aborted slice must be retried, not treated
    // as a stop — with enough total time the sliced run reaches the same
    // depth (here the cap) as the unsliced one, not a collapsed depth 1
    assert.ok(sessSliced.reached >= 2, 'sliced run did not collapse to depth 1, reached ' + sessSliced.reached);
    assert.equal(sessSliced.reached, sessFull.reached, 'sliced and unsliced reached the same depth');
    assert.equal(sessSliced.best.score, sessFull.best.score, 'same best score');
    assert.deepEqual(sessSliced.best.moves, sessFull.best.moves, 'identical tied best sets');
});

test('quiescence: a last-piece capture is found even at depth 0', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(3, 3)] = BLUE;
    const s = setup(board);
    s.turn = RED;
    // depth 0 would evaluate statically; quiescence follows the capture and
    // finds the wipe-out (terminal score >= WIN_SCORE)
    const score = A.negamax(s.board, RED, 0, -Infinity, Infinity, A.new_search_ctx(Infinity), A.QUIESCENCE_DEPTH);
    assert.ok(score >= A.WIN_SCORE, 'capture of the last Bleu piece is seen, score=' + score);
});

test('scan_board: hanging pieces need a real enemy landing cell; corners/potential on the fresh game', () => {
    const board = empty_board();
    board[idx(3, 3)] = RED;
    board[idx(3, 5)] = BLUE; // distance 2 from the Rouge piece
    let s = A.scan_board(board);
    // Bleu can land on (2,3), (2,4), (3,4), (4,3), (4,4): five cells adjacent to the Rouge piece
    assert.equal(s.hang[RED], 5, 'hang: five landing cells threaten the Rouge piece');
    assert.equal(s.hang[BLUE], 5, 'symmetric for the Bleu piece');
    board[idx(3, 3)] = EMPTY;
    board[idx(3, 5)] = EMPTY;
    board[idx(3, 2)] = RED;
    board[idx(3, 6)] = BLUE; // distance 4 from the Rouge piece: no landing cell within reach
    s = A.scan_board(board);
    assert.equal(s.hang[RED], 0, 'distance 4 gives no landing cell: nothing capturable');
    const t = A.scan_board(A.new_game().board);
    assert.equal(t.cor[RED], 2, 'Rouge owns a1 and g7');
    assert.equal(t.cor[BLUE], 2, 'Bleu owns a7 and g1');
    assert.equal(t.pot[RED], 16, 'each corner piece reaches 8 empty cells');
    assert.equal(t.pot[BLUE], 16);
    assert.equal(t.hang[RED], 0, 'nothing is capturable at the start');
});

test('evaluate_on: hanging pieces lower the score, a material edge raises it', () => {
    const board = empty_board();
    board[idx(3, 3)] = RED;
    board[idx(3, 5)] = BLUE;
    const threatened = A.evaluate_on(board, RED);
    board[idx(3, 5)] = EMPTY;
    board[idx(3, 6)] = BLUE; // farther away: fewer enemy landing cells threaten the Rouge piece
    const safe = A.evaluate_on(board, RED);
    assert.ok(safe > threatened, 'fewer capturable pieces score better');
    const extra = board.slice();
    extra[idx(5, 5)] = RED;
    assert.ok(A.evaluate_on(extra, RED) > safe, 'one more piece scores better');
});

test('board_hash: deterministic, distinguishes cells and side to move', () => {
    const b = A.new_game().board;
    assert.equal(A.board_hash(b, RED), A.board_hash(b.slice(), RED), 'same position, same hash');
    assert.notEqual(A.board_hash(b, RED), A.board_hash(b, BLUE), 'side to move is part of the key');
    const c = b.slice();
    c[idx(3, 3)] = RED;
    assert.notEqual(A.board_hash(b, RED), A.board_hash(c, RED), 'a different cell gives a different hash');
});

test('ai_moves_on: dominated jumps are cut while the board is open, kept when the origin is attackable or the board is nearly full', () => {
    const board = empty_board();
    board[idx(3, 3)] = RED;
    board[idx(4, 4)] = RED; // adjacent to (5,5): the clone (4,4)->(5,5) exists
    // the jump (3,3)->(5,5) converts the same as that clone but empties (3,3),
    // and (3,3) is safe here, so it is dominated and cut
    let moves = A.ai_moves_on(board, RED, 47, true);
    assert.ok(!moves.some(m => m.from === idx(3, 3) && m.to === idx(5, 5) && m.jump), 'dominated jump is cut');
    assert.ok(moves.some(m => m.from === idx(4, 4) && m.to === idx(5, 5) && !m.jump), 'dominating clone is kept');
    assert.ok(moves.some(m => m.from === idx(3, 3) && m.to === idx(1, 1) && m.jump), 'jump to a cell no own piece borders is kept');
    assert.ok(moves.every(m => A.legal_moves_on(board, RED).some(l => l.from === m.from && l.to === m.to)),
        'ai moves are a subset of legal moves');
    // jump cut disabled: everything is kept
    moves = A.ai_moves_on(board, RED, 47, false);
    assert.ok(moves.some(m => m.from === idx(3, 3) && m.to === idx(5, 5) && m.jump), 'no cut when disabled');
    // few empties left: endgame keeps all jumps
    moves = A.ai_moves_on(board, RED, 10, true);
    assert.ok(moves.some(m => m.from === idx(3, 3) && m.to === idx(5, 5) && m.jump), 'endgame keeps the dominated jump');
    // origin attackable next move: the jump saves the piece, keep it
    const b2 = empty_board();
    b2[idx(3, 3)] = RED;
    b2[idx(4, 4)] = RED;
    b2[idx(1, 2)] = BLUE; // can land on (2,2), adjacent to (3,3)
    moves = A.ai_moves_on(b2, RED, 46, true);
    assert.ok(moves.some(m => m.from === idx(3, 3) && m.to === idx(5, 5) && m.jump), 'jump from an attackable origin is kept');
    // no legal move -> no ai move
    const boxed = empty_board();
    for (let r = 1; r <= 5; r++) for (let c = 1; c <= 5; c++) boxed[idx(r, c)] = RED;
    for (let i = 0; i < 49; i++) if (boxed[i] === EMPTY) boxed[i] = BLUE;
    assert.equal(A.legal_moves_on(boxed, RED).length, 0);
    assert.equal(A.ai_moves_on(boxed, RED, 0, true).length, 0);
});

test('ai_root_moves: depth 1 returns legal moves, an expired ctx aborts depth 2, a margin widens the best set', () => {
    const s = setup();
    const r1 = A.ai_root_moves(s.board, RED, 1, A.new_search_ctx(Infinity));
    assert.ok(r1 && r1.moves.length > 0, 'depth 1 returns moves');
    const legal = A.legal_moves_on(s.board, RED);
    assert.ok(r1.moves.every(m => legal.some(b => b.from === m.from && b.to === m.to)),
        'depth-1 moves are legal');
    // deadline in the past: the search aborts at the first time check
    const r2 = A.ai_root_moves(s.board, RED, 2, A.new_search_ctx(-1));
    assert.equal(r2, null, 'expired deadline aborts the iteration');
    // a positive margin also returns every move within margin of the best
    const ctx = A.new_search_ctx(Infinity);
    ctx.margin = 100000;
    const r3 = A.ai_root_moves(s.board, RED, 1, ctx);
    assert.ok(r3.moves.length >= r1.moves.length, 'margin widens the set');
    assert.ok(r1.moves.every(m => r3.moves.some(b => b.from === m.from && b.to === m.to)),
        'the exact best moves stay in the widened set');
});

test('ctx_with_deadline: keeps the level config, changes only the deadline', () => {
    const ctx = A.new_search_ctx(10);
    ctx.tt = new Map();
    ctx.jump_cut = true;
    ctx.margin = 0.3;
    const report = function() {};
    ctx.report = report;
    const copy = A.ctx_with_deadline(ctx, Infinity);
    assert.equal(copy.tt, ctx.tt, 'same transposition table');
    assert.equal(copy.jump_cut, true, 'jump_cut kept');
    assert.equal(copy.margin, 0.3, 'margin kept');
    assert.equal(copy.report, report, 'report callback kept');
    assert.equal(copy.deadline, Infinity, 'deadline moved to Infinity');
    assert.notEqual(copy.deadline, ctx.deadline, 'the original ctx is untouched');
});

test('for_neighbors: one implementation of the board geometry (corner/edge/center)', () => {
    const count = (i, d) => { let n = 0; A.for_neighbors(i, d, () => { n++; }); return n; };
    const center = A.idx(3, 3);
    assert.equal(count(center, 1), 8, 'center: 8 adjacent cells');
    assert.equal(count(center, 2), 24, 'center: 24 cells in reach');
    assert.equal(count(A.idx(0, 0), 1), 3, 'corner: 3 adjacent cells');
    assert.equal(count(A.idx(0, 0), 2), 8, 'corner: 8 cells in reach');
    assert.equal(count(A.idx(0, 3), 2), 14, 'edge: 14 cells in reach (3x5 clipped square minus the origin)');
    const seen = [];
    A.for_neighbors(center, 2, (j) => seen.push(j));
    assert.ok(seen.indexOf(center) === -1, 'the origin itself is excluded');
    assert.ok(seen.every(j => A.chebyshev(center, j) >= 1 && A.chebyshev(center, j) <= 2),
        'every visited cell is within the distance');
    assert.equal(new Set(seen).size, seen.length, 'no duplicates');
});

test('NEIGHBOR_JUMP: parallel to NEIGHBORS[2] and equal to chebyshev === 2 for every cell', () => {
    for (let i = 0; i < 49; i++) {
        const nb = A.NEIGHBORS[2][i];
        const jf = A.NEIGHBOR_JUMP[i];
        assert.equal(nb.length, jf.length, 'parallel arrays for cell ' + i);
        for (let k = 0; k < nb.length; k++) {
            assert.equal(jf[k], A.chebyshev(i, nb[k]) === 2,
                'jump flag wrong for ' + i + ' -> ' + nb[k]);
        }
    }
});

test('move_count_on: identical to legal_moves_on(...).length (fresh, mid-game, all patterns)', () => {
    const s = setup();
    assert.equal(A.move_count_on(s.board, RED), A.legal_moves_on(s.board, RED).length);
    // mid-game: overlapping reaches (a destination reachable from two pieces
    // counts twice, exactly like legal_moves_on)
    for (let i = 0; i < 12 && !s.over; i++) {
        const ms = A.legal_moves_on(s.board, s.turn);
        if (!ms.length) break;
        const mv = ms[(i * 7) % ms.length];
        A.apply_move(mv.from, mv.to);
    }
    for (const p of [A.RED, A.BLUE]) {
        assert.equal(A.move_count_on(s.board, p), A.legal_moves_on(s.board, p).length,
            'mid-game count for player ' + p);
    }
    for (const pattern of ['column', 'quincunx', 'zigzag']) {
        A.settings.pattern = pattern;
        const sp = A.new_game();
        assert.equal(A.move_count_on(sp.board, A.RED), A.legal_moves_on(sp.board, A.RED).length,
            pattern + ' count');
        A.settings.pattern = 'none';
    }
});

test('eval_terms mobility: unchanged — EVAL_WEIGHTS.mob times the legal_moves_on difference', () => {
    const s = setup();
    for (let i = 0; i < 10 && !s.over; i++) {
        const ms = A.legal_moves_on(s.board, s.turn);
        if (!ms.length) break;
        const mv = ms[(i * 5) % ms.length];
        A.apply_move(mv.from, mv.to);
    }
    const t = A.eval_terms(s.board, s.turn);
    const mobDiff = A.legal_moves_on(s.board, s.turn).length -
        A.legal_moves_on(s.board, A.other(s.turn)).length;
    assert.equal(t.mob, A.EVAL_WEIGHTS.mob * mobDiff,
        'mob term must stay the legal-move count difference');
});

test('scan_board: mob and counts match move_count_on / counts_on (multiplicity included)', () => {
    const s = setup();
    for (let i = 0; i < 10 && !s.over; i++) {
        const ms = A.legal_moves_on(s.board, s.turn);
        if (!ms.length) break;
        const mv = ms[(i * 5) % ms.length];
        A.apply_move(mv.from, mv.to);
    }
    const sc = A.scan_board(s.board);
    assert.equal(sc.mob[A.RED], A.move_count_on(s.board, A.RED), 'mob RED = move count RED');
    assert.equal(sc.mob[A.BLUE], A.move_count_on(s.board, A.BLUE), 'mob BLUE = move count BLUE');
    assert.deepEqual(sc.counts, A.counts_on(s.board), 'counts identical to counts_on');
    // and the eval still sums the same six terms
    const t = A.eval_terms(s.board, s.turn);
    assert.equal(t.piece + t.mob + t.hang + t.corner + t.edge + t.pot, A.evaluate_on(s.board, s.turn));
});

test('scan_board: adj_scratch/reach_scratch are exact within a call, fresh buffers across calls', () => {
    const board = empty_board();
    board[idx(3, 3)] = RED;
    board[idx(3, 4)] = BLUE;
    board[idx(2, 3)] = BLUE;
    const s = A.scan_board(board);
    const cheb2 = (i, j) => Math.max(Math.abs(A.row_of(i) - A.row_of(j)),
        Math.abs(A.col_of(i) - A.col_of(j))) <= 2;
    for (let j = 0; j < 49; j++) {
        // within one call the scratch rows are exact: adj_scratch[p-1][j] is the
        // number of p pieces adjacent to j (= captures_on(board, j, p)), and
        // reach_scratch[p-1][j] is 1 iff some p piece is within Chebyshev 2 of j
        assert.equal(s.adj_scratch[RED - 1][j], A.captures_on(board, j, RED), 'adj RED at cell ' + j);
        assert.equal(s.adj_scratch[BLUE - 1][j], A.captures_on(board, j, BLUE), 'adj BLUE at cell ' + j);
        let reachR = 0, reachB = 0;
        for (let i = 0; i < 49; i++) {
            if (i !== j && cheb2(i, j)) {
                if (board[i] === RED) reachR = 1;
                if (board[i] === BLUE) reachB = 1;
            }
        }
        assert.equal(s.reach_scratch[RED - 1][j], reachR, 'reach RED at cell ' + j);
        assert.equal(s.reach_scratch[BLUE - 1][j], reachB, 'reach BLUE at cell ' + j);
    }
    // each call gets fresh buffers: a previous result is never clobbered by a
    // later scan, so callers can safely hold a scan result across recursion
    const s2 = A.scan_board(empty_board());
    assert.ok(s.adj_scratch !== s2.adj_scratch && s.reach_scratch !== s2.reach_scratch,
        'adj_scratch/reach_scratch are fresh buffers on every call');
    assert.equal(s.reach_scratch[RED - 1][idx(3, 4)], 1,
        'the first result is intact after the second scan (RED reach preserved)');
});

test('unapply_on exactly reverts apply_on (clone, jump, with and without captures)', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(3, 3)] = BLUE;
    board[idx(3, 4)] = BLUE;
    board[idx(5, 5)] = BLUE;
    const s = setup(board);
    const before = s.board.slice();
    for (const move of [
        { from: A.idx(2, 2), to: A.idx(2, 3), jump: false },  // clone, captures 2
        { from: A.idx(2, 2), to: A.idx(4, 4), jump: true },          // jump, no capture
        { from: A.idx(2, 2), to: A.idx(3, 2), jump: false }        // clone, captures (3,3)
    ]) {
        const cap = [];
        A.apply_on(s.board, move, cap);
        A.unapply_on(s.board, move, cap);
        assert.deepEqual(s.board, before, 'board restored after ' + A.move_notation(move));
    }
});

test('the search never mutates the board it is given (make/unmake)', () => {
    const s = setup();
    for (let i = 0; i < 10 && !s.over; i++) {
        const ms = A.legal_moves_on(s.board, s.turn);
        if (!ms.length) break;
        const mv = ms[(i * 5) % ms.length];
        A.apply_move(mv.from, mv.to);
    }
    const before = s.board.slice();
    for (const diff of ['easy', 'normal', 'hard']) {
        A.ai_choose_move(s.board, s.turn, diff, 200);
        assert.deepEqual(s.board, before, diff + ' ai_choose_move left the board untouched');
    }
    const ctx = A.new_search_ctx(Infinity);
    ctx.tt = new Map();
    ctx.jump_cut = true;
    A.ai_root_moves(s.board, s.turn, 3, ctx);
    assert.deepEqual(s.board, before, 'ai_root_moves left the board untouched');
    assert.ok(A.legal_moves_on(s.board, s.turn).length > 0, 'position still playable');
});

test('a full AI-vs-AI game terminates and every AI move is legal', () => {
    const s = setup();
    let guard = 0;
    while (!s.over && guard++ < 500) {
        const diff = s.turn === RED ? 'normal' : 'easy';
        const m = A.ai_choose_move(s.board, s.turn, diff);
        assert.ok(m, 'a non-over game always has a move for the side to play');
        assert.ok(A.apply_move(m.from, m.to), 'the AI move is accepted by apply_move');
    }
    assert.ok(s.over, 'game ended within 500 moves');
});

test('ai_choose_move reports search progress through the optional callback', () => {
    const s = setup();
    const events = [];
    const move = A.ai_choose_move(s.board, s.turn, 'normal', 150, (info) => events.push(info));
    assert.ok(move && typeof move.from === 'number', 'still returns a move with a reporter');
    assert.ok(A.apply_move(move.from, move.to), 'the chosen move is legal');
    const types = events.map(e => e.type);
    assert.ok(types.indexOf('start') !== -1, 'start event');
    assert.ok(types.indexOf('root') !== -1, 'root events while scanning the root moves');
    assert.ok(types.indexOf('depth') !== -1, 'depth events for completed iterations');
    assert.ok(types.indexOf('done') !== -1, 'done event at the end');
    const done = events[events.length - 1];
    assert.equal(done.type, 'done');
    assert.equal(done.from, move.from, 'done reports the move actually returned');
    assert.equal(done.to, move.to);
    assert.ok(done.nodes > 0, 'node count reported');
    assert.ok(Array.isArray(done.best_all) && done.best_all.length === 1 &&
        done.best_all[0].from === move.from && done.best_all[0].to === move.to,
        'done carries the single move actually played as best_all');
    const root = events.find(e => e.type === 'root');
    assert.ok(typeof root.from === 'number' && typeof root.best_from === 'number',
        'root events carry the current and the best move so far');
    assert.ok(typeof root.score === 'number' && typeof root.best_score === 'number');
    assert.ok(root.count > 0 && root.index >= 0 && root.index < root.count);
    assert.ok(Array.isArray(root.pv) && root.pv.length >= 1 &&
        root.pv[0].from === root.best_from && root.pv[0].to === root.best_to,
        'root events carry the PV, starting with the best move');
    assert.ok(root.eval && typeof root.eval.piece === 'number' && typeof root.eval.pot === 'number',
        'root events carry the eval-terms breakdown');
    assert.ok(Array.isArray(root.best_all) && root.best_all.length >= 1 &&
        root.best_all.some(b => b.from === root.best_from && b.to === root.best_to),
        'root events carry the whole tied best set, including the first best move');
    const depth_ev = events.find(e => e.type === 'depth');
    assert.ok(depth_ev && Array.isArray(depth_ev.pv) && depth_ev.pv.length >= 1 && depth_ev.eval,
        'depth events carry the PV and the eval breakdown too');
    assert.ok(depth_ev && Array.isArray(depth_ev.best_all) && depth_ev.best_all.length >= 1,
        'depth events carry the tied best set too');
});

test('terminal_score: faster wins score higher, losses are delayed, draw is 0', () => {
    const win_c = { red: 25, blue: 24, empty: 0, blocked: 0 };
    const win1 = A.terminal_score(win_c, RED, 1);
    const win3 = A.terminal_score(win_c, RED, 3);
    assert.ok(win1 > win3, 'a win in 1 ply beats the same win in 3 plies');
    assert.ok(win1 >= A.WIN_SCORE, 'still detected as a mate');
    const loss1 = A.terminal_score(win_c, BLUE, 1);
    const loss3 = A.terminal_score(win_c, BLUE, 3);
    assert.ok(loss3 > loss1, 'a loss in 3 plies is less bad than in 1 ply');
    assert.ok(loss1 <= -A.WIN_SCORE, 'still detected as a mate');
    assert.equal(A.terminal_score({ red: 24, blue: 24, empty: 1, blocked: 0 }, RED, 5), 0, 'draw is 0');
});

test('endgame loop: when a jump and a clone both win, the fastest win (the clone) is preferred', () => {
    const s = setup();
    const idx = (r, c) => r * 7 + c;
    const A1 = idx(6, 0), C3 = idx(4, 2), G7 = idx(0, 6);
    // a1's neighbors are blocked, so once a1 is vacated by a jump nothing can
    // clone into it — only a jump back. Two empty cells (c3, g7); red is sealed
    // at Chebyshev >= 3 from a1, c3 and g7, so only blue can ever move.
    s.board = new Array(49).fill(BLUE);
    for (const n of [idx(6, 1), idx(5, 0), idx(5, 1)]) s.board[n] = A.BLOCKED;
    s.board[C3] = A.EMPTY;
    s.board[G7] = A.EMPTY;
    for (let i = 0; i < 49; i++) {
        if (s.board[i] === BLUE && A.chebyshev(i, A1) >= 3 && A.chebyshev(i, C3) >= 3 &&
            A.chebyshev(i, G7) >= 3) {
            s.board[i] = RED;
        }
    }
    s.turn = BLUE;
    s.over = false;
    assert.equal(A.legal_moves_on(s.board, RED).length, 0, 'red is sealed');
    const blue_moves = A.legal_moves_on(s.board, BLUE);
    assert.ok(blue_moves.some(m => m.to === C3 && !m.jump), 'a clone to c3 exists');
    assert.ok(blue_moves.some(m => m.from === A1 && m.to === C3 && m.jump), 'the a1-c3 jump exists');
    // at depth 6 both kinds win with the same margin; with the ply term the
    // clone (faster win) must strictly outscore every jump
    const ctx = A.new_search_ctx(Infinity);
    ctx.tt = new Map();
    ctx.jump_cut = true;
    const res = A.ai_root_moves(s.board, BLUE, 6, ctx);
    assert.ok(res && res.moves.length > 0);
    assert.ok(res.moves.every(m => !m.jump),
        'all best moves are clones, no jump ties: ' + res.moves.map(m => A.move_notation(m)).join(', '));
    for (let i = 0; i < 5; i++) {
        const mv = A.ai_choose_move(s.board, s.turn, 'hard', 500);
        assert.ok(mv && !mv.jump, 'pick ' + i + ' is a clone, not a jump: ' + A.move_notation(mv));
    }
});

test('eval_terms: the six weighted terms sum exactly to evaluate_on', () => {
    const s = setup();
    const t = A.eval_terms(s.board, RED);
    assert.deepEqual(Object.keys(t).sort(), ['corner', 'edge', 'hang', 'mob', 'piece', 'pot']);
    assert.equal(t.piece + t.mob + t.hang + t.corner + t.edge + t.pot, A.evaluate_on(s.board, RED));
});

test('pv_from / pv_with_root: the PV follows the TT best moves, empty without a TT', () => {
    const s = setup();
    const ctx = A.new_search_ctx(Infinity);
    ctx.tt = new Map();
    const res = A.ai_root_moves(s.board, RED, 3, ctx);
    assert.ok(res, 'search completed');
    const pv = A.pv_with_root(s.board, RED, 3, ctx.tt, res.moves[0]);
    assert.ok(pv.length >= 1, 'PV non-empty after a search with a TT');
    assert.equal(pv[0].from, res.moves[0].from, 'PV starts with the root move');
    assert.equal(pv[0].to, res.moves[0].to);
    assert.deepEqual(A.pv_from(s.board, RED, 3, null), [], 'no TT -> empty PV');
});

/* ---------- blocked tiles (patterns) ---------- */

test('patterns: built-in patterns never block the four starting corners', () => {
    for (const kind of Object.keys(A.BOARD_PATTERNS)) {
        const cells = A.BOARD_PATTERNS[kind].cells;
        for (const corner of [A.idx(0, 0), A.idx(0, 6), A.idx(6, 0), A.idx(6, 6)]) {
            assert.ok(cells.indexOf(corner) === -1, kind + ' must not block a corner');
        }
    }
});

test('column pattern matches the requested shape (broken center column, 4 cells)', () => {
    const cells = A.BOARD_PATTERNS.column.cells.slice().sort((a, b) => a - b);
    const expected = [A.idx(1, 3), A.idx(2, 3), A.idx(4, 3), A.idx(5, 3)].sort((a, b) => a - b);
    assert.deepEqual(cells, expected);
    assert.ok(cells.indexOf(A.idx(3, 3)) === -1, 'center stays free');
    assert.ok(cells.indexOf(A.idx(0, 3)) === -1 && cells.indexOf(A.idx(6, 3)) === -1, 'edges stay free');
});

test('quincunx pattern matches the requested shape (five-face of a die, 5 cells)', () => {
    const cells = A.BOARD_PATTERNS.quincunx.cells.slice().sort((a, b) => a - b);
    const expected = [A.idx(1, 1), A.idx(1, 5), A.idx(3, 3), A.idx(5, 1), A.idx(5, 5)].sort((a, b) => a - b);
    assert.deepEqual(cells, expected);
});

test('new_game with pattern: blocked cells are BLOCKED, corners hold pieces, counts split', () => {
    A.settings.pattern = 'column';
    const s = A.new_game();
    assert.equal(s.board[A.idx(1, 3)], A.BLOCKED, 'column cell blocked');
    assert.equal(s.board[A.idx(3, 3)], A.EMPTY, 'center free in column pattern');
    assert.equal(s.board[A.idx(6, 0)], A.RED, 'a1 still RED');
    assert.equal(s.board[A.idx(0, 6)], A.RED, 'g7 still RED');
    const c = A.counts_on(s.board);
    assert.equal(c.blocked, 4, 'column has 4 blocked cells');
    assert.equal(c.empty, 45 - 4, 'blocked are not counted as empty');
    assert.equal(c.red, 2);
    assert.equal(c.blue, 2);
    A.settings.pattern = 'none';
});

test('blocked cells are never offered as move destinations', () => {
    A.settings.pattern = 'quincunx';
    const s = A.new_game();
    // clear pieces but keep the blocked cells
    s.board = s.board.map(v => (v === A.BLOCKED ? A.BLOCKED : A.EMPTY));
    s.board[A.idx(2, 2)] = A.RED; // r2c2, adjacent to quincunx cells (1,1) and (3,3)
    const moves = A.moves_from_on(s.board, A.idx(2, 2));
    for (const t of [A.idx(1, 1), A.idx(3, 3)]) {
        assert.ok(!moves.some(m => m.to === t), 'blocked cell ' + t + ' not offered');
    }
    assert.ok(moves.length > 0, 'free cells are still offered');
    A.settings.pattern = 'none';
});

test('apply_move refuses a destination on a blocked cell', () => {
    A.settings.pattern = 'quincunx';
    const s = A.new_game();
    s.board = s.board.map(v => (v === A.BLOCKED ? A.BLOCKED : A.EMPTY));
    s.board[A.idx(2, 2)] = A.RED;
    s.turn = A.RED;
    assert.equal(A.apply_move(A.idx(2, 2), A.idx(1, 1)), false, 'blocked destination refused');
    assert.equal(s.board[A.idx(2, 2)], A.RED, 'origin unchanged');
    assert.equal(s.move_count, 0, 'no move recorded');
    assert.equal(A.apply_move(A.idx(2, 2), A.idx(2, 3)), true, 'free destination accepted');
    A.settings.pattern = 'none';
});

test('over_on/counts_on treat blocked as neither empty nor piece', () => {
    A.settings.pattern = 'quincunx';
    const s = A.new_game();
    const c = A.counts_on(s.board);
    assert.equal(c.blocked, 5, 'quincunx has 5 blocked cells');
    assert.equal(c.empty, 45 - 5);
    assert.equal(A.over_on(s.board), false, 'game not over at start');
    A.settings.pattern = 'none';
});

test('AI works on a board with obstacles (scan_board/evaluate/ai_choose_move ignore BLOCKED)', () => {
    for (const pattern of ['column', 'quincunx', 'zigzag']) {
        A.settings.pattern = pattern;
        const s = A.new_game();
        // would throw "reach[pi] is undefined" before the BLOCKED fix
        const scan = A.scan_board(s.board);
        assert.equal(scan.pot[RED] + scan.pot[BLUE] > 0, true, pattern + ': potential counted');
        assert.ok(Number.isFinite(A.evaluate_on(s.board, RED)), pattern + ': eval is finite');
        for (const diff of ['easy', 'normal', 'hard']) {
            const move = A.ai_choose_move(s.board, A.RED, diff);
            const legal = A.legal_moves_on(s.board, RED).some(m => m.from === move.from && m.to === move.to);
            assert.ok(legal, pattern + '/' + diff + ' move must be legal');
            assert.notEqual(s.board[move.to], A.BLOCKED, pattern + '/' + diff + ' never lands on a blocked cell');
        }
        A.settings.pattern = 'none';
    }
});

test('zigzag pattern matches the requested shape (9 cells, corners free)', () => {
    const cells = A.BOARD_PATTERNS.zigzag.cells.slice().sort((a, b) => a - b);
    const expected = [[1, 2], [1, 4], [2, 5], [3, 1], [3, 3], [3, 5], [4, 1], [5, 2], [5, 4]]
        .map(p => A.idx(p[0], p[1])).sort((a, b) => a - b);
    assert.deepEqual(cells, expected);
    assert.equal(cells.length, 9);
});

/* ---------- console move log (chess-like notation) ---------- */

test('move_notation: from-to squares, capture suffix, pass', () => {
    assert.equal(A.move_notation({ from: A.idx(6, 0), to: A.idx(5, 1), jump: false }, 0), 'a1-b2');
    assert.equal(A.move_notation({ from: A.idx(6, 0), to: A.idx(4, 2), jump: true }, 3), 'a1-c3x3');
    assert.equal(A.move_notation(null, 0), 'pass');
});

test('apply_move appends notation to state.moves_log; undo_move pops it', () => {
    const s = setup();
    assert.equal(s.moves_log.length, 0);
    assert.equal(A.apply_move(A.idx(6, 0), A.idx(5, 1)), true, 'a1-b2 clone');
    assert.equal(s.moves_log.length, 1);
    assert.ok(/^1\. Rouge: a1-b2$/.test(s.moves_log[0]), s.moves_log[0]);
    // capture suffix: clone (2,2)->(2,3) flips the Bleu at (3,3)
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(3, 3)] = BLUE;
    const s2 = setup(board);
    s2.turn = RED;
    A.apply_move(A.idx(2, 2), A.idx(2, 3));
    assert.ok(/Rouge: c5-d5x1/.test(s2.moves_log[0]), s2.moves_log[0]);
    A.undo_move();
    assert.equal(s2.moves_log.length, 0, 'undo pops the log entry');
    assert.deepEqual(A.game_log(), []);
});

test('log_moves=true records entries and echoes without throwing (console output goes to stdout)', () => {
    A.settings.log_moves = true; // console.log routes to stdout; just exercise the path
    try {
        const s = setup();
        A.apply_move(A.idx(6, 0), A.idx(5, 1));
        assert.ok(s.moves_log.some(l => /^1\. Rouge: a1-b2/.test(l)), JSON.stringify(s.moves_log));
    } finally {
        A.settings.log_moves = false;
    }
});

test('apply_on/unapply_on with st: incremental hash and counts stay exact over random games', () => {
    let seed = 1234;
    const rnd = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    for (let g = 0; g < 5; g++) {
        const s = setup();
        let turn = RED;
        const st = { hash: A.cells_hash(s.board), counts: A.counts_on(s.board) };
        for (let p = 0; p < 60; p++) {
            const moves = A.legal_moves_on(s.board, turn);
            if (!moves.length) { turn = A.other(turn); continue; } // pass
            const mv = moves[Math.floor(rnd() * moves.length)];
            const before = s.board.slice();
            const cap = [];
            A.apply_on(s.board, mv, cap, st);
            assert.deepEqual(st.counts, A.counts_on(s.board), 'counts after apply_on');
            assert.equal(st.hash, A.cells_hash(s.board), 'hash after apply_on');
            if (rnd() < 0.5) {
                // undo and redo the same move, checking exact restoration
                A.unapply_on(s.board, mv, cap, st);
                assert.deepEqual(s.board, before, 'board restored by unapply_on');
                assert.deepEqual(st.counts, A.counts_on(s.board), 'counts after unapply_on');
                assert.equal(st.hash, A.cells_hash(s.board), 'hash after unapply_on');
                A.apply_on(s.board, mv, cap, st);
                assert.deepEqual(st.counts, A.counts_on(s.board), 'counts after re-apply');
                assert.equal(st.hash, A.cells_hash(s.board), 'hash after re-apply');
            }
            turn = A.other(turn);
        }
    }
});

test('tracked search state: a hard search leaves ctx.st equal to a fresh scan of the root', () => {
    const s = setup();
    for (let i = 0; i < 12 && !s.over; i++) {
        const ms = A.legal_moves_on(s.board, s.turn);
        if (!ms.length) break;
        A.apply_move(ms[(i * 7) % ms.length].from, ms[(i * 7) % ms.length].to);
    }
    const ctx = A.new_search_ctx(300);
    ctx.tt = new Map();
    ctx.jump_cut = true;
    A.ai_root_moves(s.board, s.turn, 3, ctx);
    assert.deepEqual(ctx.st.counts, A.counts_on(s.board), 'root counts after the search');
    assert.equal(ctx.st.hash, A.cells_hash(s.board), 'root hash after the search');
    assert.equal(A.board_hash(s.board, s.turn),
        (ctx.st.hash ^ (s.turn === BLUE ? A.ZOB_TURN : 0)) >>> 0,
        'node key built from st.hash matches board_hash');
});

/* ---------- persistence (localStorage) ---------- */

// The engine reads bare `localStorage`, so injecting a stub on globalThis is
// enough to exercise save/load in the shared scope the loader built.
function with_local_storage(fn) {
    const store = new Map();
    globalThis.localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: k => { store.delete(k); },
    };
    try {
        fn(store);
    } finally {
        delete globalThis.localStorage;
    }
}

test('persistence: moves are saved and load_saved_game restores them (undo history included)', () => {
    with_local_storage((store) => {
        setup();
        assert.ok(A.apply_move(A.idx(6, 0), A.idx(5, 1)), 'a1-b2 clone applied');
        assert.ok(store.has('ataxx-game'), 'game saved after a move');
        const saved = JSON.parse(store.get('ataxx-game'));
        assert.equal(saved.game.move_count, 1, 'saved move count');
        // simulate a reload: corrupt the live state, then restore from storage
        A.getState().move_count = 999;
        assert.ok(A.load_saved_game(), 'saved game restored');
        const st = A.getState();
        assert.equal(st.move_count, 1, 'move count restored');
        assert.equal(st.board[A.idx(5, 1)], A.RED, 'board restored');
        assert.equal(st.moves_log.length, 1, 'move log restored');
        assert.ok(A.undo_move(), 'undo works after a restore');
        assert.equal(A.getState().move_count, 0);
        assert.equal(A.getState().board[A.idx(5, 1)], A.EMPTY, 'undo restored the fresh board');
    });
});

test('persistence: settings are saved and restored; malformed data is rejected', () => {
    with_local_storage((store) => {
        setup();
        A.settings.mode = 'local';
        A.settings.difficulty = 'hard';
        A.settings.pattern = 'zigzag';
        A.new_game(); // persists settings + the fresh game
        A.settings.mode = 'ai';
        A.settings.difficulty = 'normal';
        A.settings.pattern = 'none';
        assert.ok(A.load_saved_game(), 'restored');
        assert.equal(A.settings.mode, 'local', 'mode restored');
        assert.equal(A.settings.difficulty, 'hard', 'difficulty restored');
        assert.equal(A.settings.pattern, 'zigzag', 'pattern restored');
        // malformed payloads are rejected and leave the live state untouched
        const before = A.getState().board.slice();
        const validBoard = JSON.stringify(new Array(49).fill(0));
        const bads = [
            'garbage{',
            '{"game":{"board":"nope"}}',
            '{"game":{"board":' + validBoard + ',"turn":9,"over":false,"winner":0,"move_count":0,"history":[],"moves_log":[],"last_move":null,"last_captured_cells":[]}}',
            '{"game":{"board":' + validBoard + ',"turn":1,"over":false,"winner":0,"move_count":0,"history":[{"board":[1]}],"moves_log":[],"last_move":null,"last_captured_cells":[]}}',
            // non-string moves_log entries must be rejected (not silently filtered):
            // filtering would shorten the array after log_len was validated
            '{"game":{"board":' + validBoard + ',"turn":1,"over":false,"winner":0,"move_count":0,"history":[],"moves_log":[42],"last_move":null,"last_captured_cells":[]}}',
            '{"game":{"board":' + validBoard + ',"turn":1,"over":false,"winner":0,"move_count":0,"history":[],"moves_log":["ok",null],"last_move":null,"last_captured_cells":[]}}',
        ];
        for (const bad of bads) {
            store.set('ataxx-game', bad);
            assert.equal(A.load_saved_game(), false, 'rejected: ' + bad.slice(0, 50));
            assert.deepEqual(A.getState().board, before, 'live state untouched');
        }
    });
});

test('persistence: a history entry missing a field undo_move reads is rejected', () => {
    with_local_storage((store) => {
        setup();
        assert.ok(A.apply_move(A.idx(6, 0), A.idx(5, 1)), 'a move applied');
        const good = JSON.parse(store.get('ataxx-game'));
        assert.equal(good.game.history.length, 1, 'one snapshot saved');
        const before = A.getState().board.slice();
        const entry = good.game.history[0];

        // each variant keeps a valid board but drops/mangles a field that
        // undo_move() consumes — must be rejected, live state untouched
        const variants = [];
        for (const field of ['turn', 'move_count', 'last_captured',
                             'last_captured_cells', 'passed_player', 'log_len', 'last_move']) {
            const e = Object.assign({}, entry);
            delete e[field];
            variants.push(Object.assign({}, good, { game: Object.assign({}, good.game, { history: [e] }) }));
        }
        // valid board, but last_move with an out-of-range destination
        variants.push(Object.assign({}, good, {
            game: Object.assign({}, good.game, {
                history: [Object.assign({}, entry, { last_move: { from: 0, to: -1, jump: true } })]
            })
        }));
        // log_len beyond the saved moves_log length (would pad/truncate wrongly)
        variants.push(Object.assign({}, good, {
            game: Object.assign({}, good.game, { history: [Object.assign({}, entry, { log_len: 99 })] })
        }));

        for (const v of variants) {
            store.set('ataxx-game', JSON.stringify(v));
            assert.equal(A.load_saved_game(), false, 'rejected corrupt history entry');
            assert.deepEqual(A.getState().board, before, 'live state untouched');
        }

        // the untouched save still loads and undo works on its history
        store.set('ataxx-game', JSON.stringify(good));
        assert.ok(A.load_saved_game(), 'valid history entry still loads');
        assert.ok(A.undo_move(), 'undo works on the restored history');
        assert.equal(A.getState().move_count, 0);
        assert.equal(A.getState().board[A.idx(5, 1)], EMPTY, 'undo restored the fresh board');
    });
});

/* ---------- version and release notes ---------- */

test('version: version_number parses the numeric part of a version string', () => {
    assert.equal(A.version_number('v26'), 26);
    assert.equal(A.version_number('v1'), 1);
    assert.equal(A.version_number('v123'), 123);
    assert.equal(A.version_number(''), 0);
    assert.equal(A.version_number(null), 0);
    assert.equal(A.version_number(undefined), 0);
    assert.equal(A.version_number('abc'), 0);
    assert.equal(A.version_number('26'), 0);
});

test('version: is_newer_version compares version numbers', () => {
    assert.equal(A.is_newer_version('v26', 'v25'), true);
    assert.equal(A.is_newer_version('v25', 'v25'), false);
    assert.equal(A.is_newer_version('v25', 'v26'), false);
    assert.equal(A.is_newer_version('v26', ''), true, 'never-seen counts as older');
});

test('version: ATAXX_VERSION matches the sw.js CACHE name', () => {
    const fs = require('fs');
    const path = require('path');
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    const m = /var CACHE = 'ataxx-(v\d+)'/.exec(sw);
    assert.ok(m, 'sw.js declares an ataxx-vN cache');
    assert.equal(A.ATAXX_VERSION, m[1], 'version module and SW cache stay in sync');
});

test('release notes: RELEASE_NOTES is newest-first and well-formed', () => {
    assert.ok(Array.isArray(A.RELEASE_NOTES));
    assert.ok(A.RELEASE_NOTES.length > 0, 'at least one entry');
    let previous = Infinity;
    for (const entry of A.RELEASE_NOTES) {
        assert.ok(/^v\d+$/.test(entry.version), entry.version + ' is a vN string');
        const num = A.version_number(entry.version);
        assert.ok(num < previous, 'newest first: ' + previous + ' then ' + entry.version);
        previous = num;
        assert.ok(Array.isArray(entry.notes) && entry.notes.length > 0, entry.version + ' has notes');
        for (const note of entry.notes) {
            assert.equal(typeof note, 'string');
            assert.ok(note.length > 0, 'note is non-empty');
            assert.ok(!note.startsWith('- '), 'note has no list marker prefix: ' + note);
        }
    }
});

test('release notes: newest entry matches ATAXX_VERSION', () => {
    assert.equal(A.RELEASE_NOTES[0].version, A.ATAXX_VERSION,
        'the newest release-notes entry is the current version');
});

test('release notes: filter_release_notes returns only newer entries', () => {
    const notes = [
        { version: 'v3', notes: ['c'] },
        { version: 'v2', notes: ['b'] },
        { version: 'v1', notes: ['a'] },
    ];
    assert.deepEqual(A.filter_release_notes(notes, '').map(e => e.version), ['v3', 'v2', 'v1']);
    assert.deepEqual(A.filter_release_notes(notes, 'v1').map(e => e.version), ['v3', 'v2']);
    assert.deepEqual(A.filter_release_notes(notes, 'v2').map(e => e.version), ['v3']);
    assert.deepEqual(A.filter_release_notes(notes, 'v3').map(e => e.version), []);
    assert.deepEqual(A.filter_release_notes(notes, 'v99').map(e => e.version), []);
});

test('version seen: load returns empty string when never recorded', () => {
    const store = {};
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    try {
        assert.equal(A.load_last_version_seen(), '');
        A.save_last_version_seen('v26');
        assert.equal(A.load_last_version_seen(), 'v26');
    } finally {
        delete globalThis.localStorage;
    }
});
