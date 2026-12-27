/* ataxx-ai-worker.mjs — runs the AI search (ataxx-ai.mjs) off the main thread
   so a long "hard" reflection never freezes the page. Not loaded by
   index.html, the UI creates it with
   new Worker('ataxx-ai-worker.mjs', { type: 'module' }).

   Protocol: receive { game_id, board, turn, difficulty, budget_ms, trace },
   answer { game_id, from, to } (from/to = -1 when there is no move). With
   trace: true, the search also streams { type: 'progress', game_id, info }
   messages (depth reached, nodes, the root move being evaluated, the best
   move so far…) for the live visualization; they are informational only.
   ai_choose_move is pure — it takes the position explicitly — so the worker
   needs no engine state at all. The move reply is still validated by
   apply_move on the main thread, so legality never depends on the worker. */

import { ai_choose_move } from './ataxx-ai.mjs';

// Guarded on `self` so the module stays importable headless (Node link
// checks); in a real worker self is the WorkerGlobalScope.
if (typeof self !== 'undefined') {
    self.onmessage = function(e) {
        var d = e.data || {};
        var report = null;
        if (d.trace) {
            report = function(info) {
                self.postMessage({ type: 'progress', game_id: d.game_id, info: info });
            };
        }
        var move = ai_choose_move(d.board, d.turn, d.difficulty, d.budget_ms, report);
        self.postMessage({
            game_id: d.game_id,
            from: move ? move.from : -1,
            to: move ? move.to : -1
        });
    };
}
