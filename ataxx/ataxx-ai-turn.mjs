/* ataxx-ai-turn.mjs — the AI's turn: runs the search (ataxx-ai.mjs) in a Web
   Worker (ataxx-ai-worker.mjs, an ES module worker) so even the hardest level
   never blocks the page. Stale replies are dropped via game_id, and the move
   still goes through apply_move, so legality never depends on the AI. Every
   DOM touch is runtime-only, so the file stays loadable headless by the
   tests. Loaded before ataxx-ui.mjs, whose boot runs last. */

import {
    BLUE, state, settings, apply_move, legal_moves_on
} from './ataxx-engine.mjs';
import { AI_LEVELS } from './ataxx-ai.mjs';
import {
    ai_trace_on, on_ai_progress, clear_trace_marks
} from './ataxx-trace.mjs';
import { ataxx_tour_active } from './ataxx-tour.mjs';
import {
    ai_thinking, set_ai_thinking, set_status, render, announce,
    after_move, move_description
} from './ataxx-ui.mjs';

/* ---------- AI turn ----------
   The search (ataxx-ai.mjs) runs in a Web Worker (ataxx-ai-worker.mjs) so
   even the hardest level never blocks the page; while it thinks, the status
   line says so. There is no main-thread search fallback: without Worker
   support the AI turn surfaces an error instead of blocking the page.
   Stale replies are dropped via game_id, and the move still goes through
   apply_move, so legality never depends on the AI. */

export var ai_worker = null; // Worker instance, null = not created yet (retryable), false = construction failed (permanent)
export var ai_pending = null; // { gid, safety } while a worker reply is in flight

// ataxx-ui.mjs clears ai_pending when a new game starts; it cannot assign to
// this module's imported binding directly (imports are read-only live
// bindings), so the write goes through this setter.
export function set_ai_pending(v) { ai_pending = v; }

// If the worker fails (async error event, not a throw), surface it so the
// game never hangs.
export function get_ai_worker() {
    if (ai_worker === null && typeof Worker !== 'undefined') {
        try {
            var worker = new Worker('ataxx-ai-worker.mjs', { type: 'module' });
            ai_worker = worker;
            // One persistent listener for the worker's whole life, dispatching
            // through ai_pending: turns never add/remove listeners, so a
            // stale reply (new game, superseded turn) can never leak one.
            worker.addEventListener('message', function(ev) {
                var d = ev.data || {};
                var pending = ai_pending;
                if (!pending || d.game_id !== pending.gid) {
                    return; // reply from a superseded game: drop it
                }
                if (d.type === 'progress') {
                    on_ai_progress(d.info, d.game_id); // live search events, not a move
                    return;
                }
                clearTimeout(pending.safety); // the worker answered: cancel the safety net
                ai_pending = null;
                if (settings.log_moves && typeof console !== 'undefined' && console.log) {
                    console.log('[ataxx] coup reçu du worker');
                }
                finish_ai_move(d.from, d.to, d.game_id);
            });
            worker.addEventListener('error', function() {
                // Terminate the broken worker and allow a fresh one on the
                // next turn: a transient error (network hiccup during module
                // fetch, one-off CSP violation) must not permanently disable
                // the AI. Only a synchronous construction failure (catch
                // below) sets ai_worker = false, since retrying is pointless
                // when the browser cannot create Workers at all.
                // The handler captures `worker` (not the module-level
                // ai_worker): a stale worker firing a late error must not
                // terminate a newer, healthy worker that replaced it.
                worker.terminate();
                if (ai_worker === worker) {
                    ai_worker = null;
                }
                if (settings.log_moves && typeof console !== 'undefined' && console.log) {
                    console.log('[ataxx] le worker a levé une erreur');
                }
                if (ai_pending) {
                    clearTimeout(ai_pending.safety);
                    var gid = ai_pending.gid;
                    ai_pending = null;
                    ai_turn_failed(gid);
                }
            });
        } catch (err) {
            ai_worker = false;
        }
    }
    return ai_worker || null;
}

// The worker is unavailable (no Worker support, construction failure, error
// event) or silently never answered: surface it and unstick the turn so the
// player can start a new game. There is no synchronous search fallback — the
// search only runs in the worker now.
export function ai_turn_failed(gid) {
    if (!ai_thinking || !state || state.game_id !== gid) {
        return; // already finished, or a new game started meanwhile
    }
    set_ai_thinking(false);
    clear_trace_marks();
    set_status('L\u2019IA n\u2019a pas pu jouer (worker indisponible). Nouvelle partie recommandée.');
    announce('L\u2019IA ne peut pas jouer.');
    render();
}

export function finish_ai_move(from, to, gid) {
    if (!ai_thinking || !state || state.game_id !== gid) {
        return; // already finished (e.g. a late worker reply), or new game
    }
    set_ai_thinking(false);
    clear_trace_marks(); // the search highlights make way for the real move animation
    var move = null;
    if (from >= 0 && to >= 0 && apply_move(from, to)) {
        move = state.last_move;
    } else if (!state.over) {
        // The reply was rejected (illegal move). Legality never depends on the
        // AI, so fall back to any legal move — without this, after_move(null)
        // would re-fire maybe_ai_turn at once and loop on the same bad reply.
        var legal = legal_moves_on(state.board, state.turn);
        if (legal.length > 0) {
            apply_move(legal[0].from, legal[0].to);
            move = state.last_move;
        }
    }
    if (move) {
        var msg = 'L\u2019IA joue ' + move_description(move) + '.';
        if (state.last_captured > 0) {
            msg += ' ' + state.last_captured + (state.last_captured > 1 ? ' pions captur\u00e9s.' : ' pion captur\u00e9.');
        }
        announce(msg);
    }
    if (move || state.over) {
        after_move(move);
    } else {
        // No legal move at all (broken invariant): surface it and stop the AI
        // loop for this game — after_move(null) would spin maybe_ai_turn forever
        set_status('L\u2019IA ne peut jouer aucun coup légal. Nouvelle partie recommandée.');
        announce('L\u2019IA ne peut pas jouer.');
        render();
    }
}

export function maybe_ai_turn() {
    if (ataxx_tour_active || settings.mode !== 'ai' || !state || state.over || state.turn !== BLUE || ai_thinking) {
        return;
    }
    set_ai_thinking(true);
    set_status('L\u2019IA r\u00e9fl\u00e9chit\u2026');
    render();
    var gid = state.game_id;
    var worker = get_ai_worker();
    setTimeout(function() {
        if (!state || state.game_id !== gid) {
            return; // a new game started meanwhile
        }
        if (!worker) {
            // no Worker support (old browser): nothing can run the search
            ai_turn_failed(gid);
            return;
        }
        // the worker's single 'message' listener (see get_ai_worker) reads
        // ai_pending, so here we only record the in-flight request
        var pending = { gid: gid, safety: null };
        ai_pending = pending;
        worker.postMessage({
            game_id: gid,
            board: state.board,
            turn: state.turn,
            difficulty: settings.difficulty,
            trace: ai_trace_on // stream the search progress for the live panel
        });
        // safety net: a worker that silently never answers must not freeze
        // the game — after the budget plus slack, surface the failure
        var budget = (AI_LEVELS[settings.difficulty] || AI_LEVELS.normal).budget_ms;
        pending.safety = setTimeout(function() {
            if (ai_pending === pending && ai_thinking &&
                state && state.game_id === gid) {
                ai_pending = null;
                ai_turn_failed(gid);
            }
        }, budget + 3000);
    }, 400);
}
