// Unit tests for the Ataxx engine, run with Node's built-in test runner:
//   node --test ataxx/
// The engine is headless-safe (its UI boot only runs when `document`
// exists) and exports its internals via module.exports when loaded in Node.

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('./ataxx.js');

const { EMPTY, RED, BLUE } = A;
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
    assert.deepEqual(s.final_counts, { red: 48, blue: 1, empty: 0 });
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

/* ---------- AI ---------- */

test('ai_choose_move returns a legal move at every difficulty', () => {
    for (const diff of ['easy', 'normal', 'hard']) {
        const s = setup();
        const move = A.ai_choose_move(diff);
        const legal = A.legal_moves_on(s.board, RED).some(m => m.from === move.from && m.to === move.to);
        assert.ok(legal, diff + ' move must be legal');
    }
});

test('ai hard takes the winning capture when available', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(5, 5)] = RED;
    board[idx(3, 3)] = BLUE; // capturable from (2,2) by cloning to (2,3) or (3,2)
    const s = setup(board);
    s.turn = RED;
    const move = A.ai_choose_move('hard');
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
    const move = A.ai_choose_move('normal');
    // the only moves capturing 2 pieces land adjacent to both BLUEs: (2,3), (3,2), (2,4)? -> (2,3) and (3,2)
    const copy = s.board.slice();
    const captured = A.apply_on(copy, move);
    assert.equal(captured, 2, 'normal AI picks a double capture over a quiet move');
});

test('ai easy blunders sometimes but mostly plays a 1-ply best move', () => {
    const s = setup();
    const moves = A.legal_moves_on(s.board, RED);
    const best = [];
    let bestScore = -Infinity;
    for (const m of moves) {
        const copy = s.board.slice();
        A.apply_on(copy, m);
        const sc = A.evaluate_on(copy, RED);
        if (sc > bestScore) { bestScore = sc; best.length = 0; best.push(m); }
        else if (sc === bestScore) { best.push(m); }
    }
    let blunders = 0;
    for (let i = 0; i < 300; i++) {
        const m = A.ai_choose_move('easy');
        assert.ok(moves.some(b => b.from === m.from && b.to === m.to), 'easy move is legal');
        if (!best.some(b => b.from === m.from && b.to === m.to)) blunders++;
    }
    // with a 30% blunder chance, 300 calls missing the best set is ~impossible
    // if easy is random, and never blundering is impossible if it is 1-ply
    assert.ok(blunders > 0, 'easy sometimes deviates from the best move');
    assert.ok(blunders < 300, 'easy still plays a best move most of the time');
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
        const move = A.ai_choose_move(diff);
        const legal = A.legal_moves_on(s.board, s.turn)
            .some(m => m.from === move.from && m.to === move.to);
        assert.ok(legal, diff + ' move must be legal mid-game');
    }
});

test('ai hard with a tiny budget still returns a legal move quickly', () => {
    const s = setup();
    const t0 = Date.now();
    const move = A.ai_choose_move('hard', 1); // 1 ms: deeper iterations abort
    const elapsed = Date.now() - t0;
    const legal = A.legal_moves_on(s.board, RED)
        .some(m => m.from === move.from && m.to === move.to);
    assert.ok(legal, 'fallback depth-1 move is legal');
    assert.ok(elapsed < 5000, 'budget bounds the search, took ' + elapsed + 'ms');
});

test('quiescence: a last-piece capture is found even at depth 0', () => {
    const board = empty_board();
    board[idx(2, 2)] = RED;
    board[idx(3, 3)] = BLUE;
    const s = setup(board);
    s.turn = RED;
    // depth 0 would evaluate statically; quiescence follows the capture and
    // finds the wipe-out (terminal score > 90000)
    const score = A.minimax(s.board, RED, 0, -Infinity, Infinity, RED);
    assert.ok(score > 90000, 'capture of the last Bleu piece is seen, score=' + score);
});

test('exposure_on: a piece is exposed when an enemy is within Chebyshev distance 2', () => {
    const board = empty_board();
    board[idx(3, 3)] = RED;
    board[idx(3, 5)] = BLUE; // distance 2: can jump adjacent and capture
    board[idx(0, 0)] = BLUE; // far away: no threat
    assert.equal(A.exposure_on(board, RED), 1, 'the Rouge piece is threatened by the near Bleu');
    assert.equal(A.exposure_on(board, BLUE), 1, 'only the near Bleu is threatened');
    board[idx(3, 5)] = EMPTY;
    board[idx(3, 6)] = BLUE; // distance 3: cannot reach in one move
    assert.equal(A.exposure_on(board, RED), 0, 'distance 3 is safe');
});

test('ai_root_moves: depth 1 returns legal moves, an expired ctx aborts depth 2', () => {
    const s = setup();
    const r1 = A.ai_root_moves(s.board, RED, 1, A.new_search_ctx(Infinity));
    assert.ok(r1 && r1.moves.length > 0, 'depth 1 returns moves');
    const legal = A.legal_moves_on(s.board, RED);
    assert.ok(r1.moves.every(m => legal.some(b => b.from === m.from && b.to === m.to)),
        'depth-1 moves are legal');
    // deadline in the past: the search aborts at the first time check
    const r2 = A.ai_root_moves(s.board, RED, 2, A.new_search_ctx(-1));
    assert.equal(r2, null, 'expired deadline aborts the iteration');
});

test('a full random game terminates with a consistent result', () => {
    const s = setup();
    let guard = 0;
    while (!s.over && guard++ < 500) {
        const moves = A.legal_moves_on(s.board, s.turn);
        assert.ok(moves.length > 0, 'a non-over game always has a move for the side to play');
        const m = moves[Math.floor(Math.random() * moves.length)];
        assert.ok(A.apply_move(m.from, m.to));
    }
    assert.ok(s.over, 'game ended within 500 moves');
    const c = A.counts_on(s.board);
    // the game may end with empty cells left (wipe-out or double pass)
    assert.ok(c.empty === 0 || c.red === 0 || c.blue === 0 ||
        (A.legal_moves_on(s.board, RED).length === 0 &&
         A.legal_moves_on(s.board, BLUE).length === 0), 'over reason is valid');
    assert.equal(s.winner, c.red === c.blue ? 0 : (c.red > c.blue ? RED : BLUE));
});
