/* ataxx-ai-turn.js — the AI's turn: runs the search (ataxx-ai.js) in a Web
   Worker (ataxx-ai-worker.js) so even the hardest level never blocks the
   page; without Worker support (e.g. file://) it drives the same resumable
   session sliced over macrotasks. Stale replies are dropped via game_id, and
   the move still goes through apply_move, so legality never depends on the AI.
   Every DOM touch is runtime-only, so the file stays loadable headless by the
   tests. Loaded before ataxx-ui.js, whose boot runs last. */

/* ---------- AI turn ----------
   The search (ataxx-ai.js) runs in a Web Worker (ataxx-ai-worker.js) so
   even the hardest level never blocks the page; while it thinks, the status
   line says so. Without Worker support (e.g. file:// in some browsers) it
   falls back to a sliced synchronous search. Stale replies are dropped via
   game_id, and the move still goes through apply_move, so legality never
   depends on the AI. */

var ai_worker = null; // Worker instance, or false when unavailable
var ai_pending = null; // { gid, safety } while a worker reply is in flight

// Workers are blocked on file:// in some browsers: never create one there.
// If one fails anyway (async error event, not a throw), fall back to the
// synchronous search so the game never hangs.
function get_ai_worker() {
    if (ai_worker === null && typeof Worker !== 'undefined' &&
        (typeof location === 'undefined' || location.protocol !== 'file:')) {
        try {
            ai_worker = new Worker('ataxx-ai-worker.js');
            // One persistent listener for the worker's whole life, dispatching
            // through ai_pending: turns never add/remove listeners, so a
            // stale reply (new game, superseded turn) can never leak one.
            ai_worker.addEventListener('message', function(ev) {
                var d = ev.data || {};
                var pending = ai_pending;
                if (!pending || d.game_id !== pending.gid) {
                    return; // reply from a superseded game: drop it
                }
                if (d.type === 'progress') {
                    on_ai_progress(d.info, d.game_id); // live search events, not a move
                    return;
                }
                clearTimeout(pending.safety); // the worker answered: cancel the fallback
                ai_pending = null;
                if (settings.log_moves && typeof console !== 'undefined' && console.log) {
                    console.log('[ataxx] coup reçu du worker');
                }
                finish_ai_move(d.from, d.to, d.game_id);
            });
            ai_worker.addEventListener('error', function() {
                ai_worker = false;
                if (settings.log_moves && typeof console !== 'undefined' && console.log) {
                    console.log('[ataxx] le worker a levé une erreur, repli synchrone');
                }
                if (ai_pending) {
                    clearTimeout(ai_pending.safety);
                    var gid = ai_pending.gid;
                    ai_pending = null;
                    fallback_sync_ai(gid);
                }
            });
        } catch (err) {
            ai_worker = false;
        }
    }
    return ai_worker || null;
}

// Fallback for when no worker is available (e.g. file://, where browsers
// block workers): the search runs on the main thread, but sliced — one
// depth per macrotask so the page keeps painting between depths. It drives
// the same resumable session as the worker (ai_new_search/ai_search_step in
// ataxx-ai.js), so the iterative-deepening loop, the shared transposition
// table and the progress events can never drift between the two paths.
// A depth that outgrows its slice is retried with the whole remaining budget
// (like the worker's single deadline), so the reached depth matches.
var AI_SLICE_MS = 120; // min slice: keeps the UI breathing between depths

function fallback_sync_ai(gid) {
    if (!ai_thinking || !state || state.game_id !== gid) {
        return;
    }
    if (settings.log_moves && typeof console !== 'undefined' && console.log) {
        console.log('[ataxx] repli synchrone sur le thread principal (pas de worker)');
    }
    // same live-search events as the worker path (start/depth/done + root/node ticks)
    var sess = ai_new_search(state.board, state.turn, settings.difficulty, undefined,
        ai_trace_on ? function(info) { on_ai_progress(info, gid); } : null);
    if (sess.done) { // easy-level blunder: the done event was already emitted
        finish_ai_move(sess.blunder ? sess.blunder.from : -1,
            sess.blunder ? sess.blunder.to : -1, gid);
        return;
    }
    var last_ms = 0;
    var last_aborted = false;
    function step() {
        if (!ai_thinking || !state || state.game_id !== gid) {
            return; // a new game started meanwhile
        }
        var remaining = sess.hard_deadline - Date.now();
        if (remaining <= 0 && sess.best) {
            var m0 = ai_search_finish(sess);
            finish_ai_move(m0 ? m0.from : -1, m0 ? m0.to : -1, gid);
            return;
        }
        // adaptive slice: the next depth costs roughly 8x the previous one
        // (branching), so grow the slice accordingly, capped by the whole
        // level budget — a deep iteration can then finish in one slice,
        // exactly like in the worker. If the previous slice aborted, give
        // this depth all the remaining time instead of stopping early.
        var slice = last_aborted && remaining > 0
            ? remaining
            : Math.min(Math.max(AI_SLICE_MS, last_ms * 8), sess.level.budget_ms, Math.max(remaining, AI_SLICE_MS));
        var t0 = Date.now();
        var st = ai_search_step(sess, slice);
        last_ms = Date.now() - t0;
        last_aborted = st === 'aborted';
        if (st === 'done' || (st === 'aborted' && remaining <= 0)) {
            var move = ai_search_finish(sess);
            finish_ai_move(move ? move.from : -1, move ? move.to : -1, gid);
            return;
        }
        setTimeout(step, 0); // yield to the UI between depths
    }
    step();
}

function finish_ai_move(from, to, gid) {
    if (!ai_thinking || !state || state.game_id !== gid) {
        return; // already finished (e.g. late worker reply after the fallback), or new game
    }
    ai_thinking = false;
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

function maybe_ai_turn() {
    if (settings.mode !== 'ai' || !state || state.over || state.turn !== BLUE || ai_thinking) {
        return;
    }
    ai_thinking = true;
    set_status('L\u2019IA r\u00e9fl\u00e9chit\u2026');
    render();
    var gid = state.game_id;
    var worker = get_ai_worker();
    setTimeout(function() {
        if (!state || state.game_id !== gid) {
            return; // a new game started meanwhile
        }
        if (worker) {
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
            // safety net: a worker that silently never answers must not
            // freeze the game — after the budget plus slack, search sync
            var budget = (AI_LEVELS[settings.difficulty] || AI_LEVELS.normal).budget_ms;
            pending.safety = setTimeout(function() {
                if (ai_pending === pending && ai_thinking &&
                    state && state.game_id === gid) {
                    ai_pending = null;
                    fallback_sync_ai(gid);
                }
            }, budget + 3000);
        } else {
            // no worker (file://, old browser): sliced main-thread search
            fallback_sync_ai(gid);
        }
    }, 400);
}

