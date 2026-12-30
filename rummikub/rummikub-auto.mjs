/* rummikub-auto.mjs — AI turn orchestration (vs-IA mode) and the auto-play
   animation loop. Uses UI state declared in rummikub-ui.mjs at call time. */

import { settings, hint_mode } from './rummikub-rules.mjs';
import {
    state, save_game, container_of, normalize_meld, set_defer_normalize,
    reset_turn_baseline, push_move_snapshot
} from './rummikub-engine.mjs';
import { find_hint, apply_plan_step } from './rummikub-hint.mjs';
import { AI_LEVELS, ai_play_turn } from './rummikub-ai.mjs';
import {
    render, set_status, auto_playing, set_auto_playing, set_ai_view, set_hint,
    hint_status_message
} from './rummikub-ui.mjs';
import { log_state_dump } from './rummikub-dump.mjs';

// AI turn pacing, in milliseconds: pause showing "X réfléchit…" before the
// opponent plays, then pause after its move summary so the player has time
// to read each message. Single tuning constants, like the drag gaps.
export var AI_THINKING_DELAY_MS = 1500;
export var AI_SUMMARY_DELAY_MS = 2000;

// Round prologue, split out from maybe_run_ai_turns so it stays testable
// headless (the round itself renders, which needs the DOM): the human's own
// turn is over — clear both highlight windows so their marks do not mix
// with the opponents', then mark the round in the save before the first
// await. Saves are suspended while opponents play (run_as), so the
// persisted position stays the pre-round one and a reload mid-round can
// simply re-run the round from there (boot checks the flag). The flag
// travels with the save, so the final save clears it atomically with the
// committed position. Training mode never reaches this: there the marks
// persist until the human acts again.
export function begin_ai_round() {
    state.last_played = [];
    state.last_moved = [];
    state.ai_round_pending = true;
    save_game();
}

// After the human's turn (validate or draw), each AI opponent plays in
// turn. Input is locked (auto_playing) while they play, and the rack keeps
// showing the human's tiles, dimmed (ai_view).
async function maybe_run_ai_turns() {
    if (settings.mode !== 'ai' || !state || state.over || auto_playing) {
        return;
    }
    if (!state.opponents || state.opponents.length === 0) {
        return;
    }
    begin_ai_round();
    set_auto_playing(true);
    set_ai_view({ human_rack: state.rack.slice() });
    var gid = state.game_id;
    render();
    for (var i = 0; i < state.opponents.length; i++) {
        if (state.over || state.game_id !== gid) {
            break; // a new game was started meanwhile: abandon this loop
        }
        var opp = state.opponents[i];
        opp.thinking = true;
        set_status(opp.name + ' réfléchit…', 'hint');
        render();
        await sleep(AI_THINKING_DELAY_MS);
        if (state.over || state.game_id !== gid) {
            break; // a new game was started meanwhile: abandon this loop
        }
        log_state_dump({ as: opp }); // the opponent's exact decision point (?dumplog)
        var summary = ai_play_turn(opp, settings.ai_difficulty);
        opp.thinking = false;
        if (!state.over) {
            if (summary.drew) {
                set_status(opp.name + ' n\'a rien pu poser et pioche.', 'hint');
            } else {
                set_status(opp.name + ' a posé ' + summary.played.length + ' tuile' +
                    (summary.played.length > 1 ? 's' : '') + ' (' + summary.points + ' points).', 'hint');
            }
        } else {
            set_status(null);
        }
        render();
        await sleep(AI_SUMMARY_DELAY_MS); // reading time before the next opponent
    }
    if (state.game_id !== gid) {
        return; // a new game was started meanwhile; it owns the UI now
    }
    // fresh turn baseline for the human: the AI committed table changes
    reset_turn_baseline();
    state.ai_round_pending = false;
    save_game(); // persist the position once the AI turns are done
    set_ai_view(null);
    set_auto_playing(false);
    set_status(state.over ? null : 'À vous de jouer.', '');
    render();
}

export function sleep(ms) {
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

// Delay before animating a tile: tiles pulled from another meld
// (reorganizations) get a small extra pause so the move is easier to follow.
// Must be called BEFORE the tile is moved.
export function auto_delay_for(tile) {
    return container_of(tile).zone === 'table' ? 550 : 300;
}

// Plays all possible moves automatically, tile by tile (each move animated)
// so the player can watch what happens. Everything stays pending (not
// validated), so the player can still undo it all.
async function on_auto() {
    if (state.over || auto_playing || !settings.allow_auto) {
        return;
    }
    set_hint(null);
    set_auto_playing(true);
    set_defer_normalize(true);
    var gid = state.game_id;
    // once a new game starts, this loop must stop touching the shared state
    function stale() {
        return !state || state.game_id !== gid || state.over;
    }
    render();
    set_status('Meilleurs coups en cours…', 'hint');
    var played_any = false;
    var h;
    // each iteration plays at least one rack tile, so this terminates;
    // searched at the 'hard' AI depth (AI_LEVELS.hard), like the hardest AI
    auto_loop:
    while (!stale() && (h = find_hint(hint_mode, AI_LEVELS.hard)) && h.plan && h.tiles.length > 0) {
        played_any = true;
        for (var s = 0; s < h.plan.length; s++) {
            var step = h.plan[s];
            var t, d;
            if (step.op === 'create') {
                // the first tile creates the meld, the rest join one by one
                d = auto_delay_for(step.tiles[0]);
                push_move_snapshot(); // "Annuler le coup" steps back through auto-played moves too
                apply_plan_step({ op: 'create', tiles: [step.tiles[0]] });
                render();
                await sleep(d);
                if (stale()) { break auto_loop; }
                var meld = state.table[state.table.length - 1];
                for (t = 1; t < step.tiles.length; t++) {
                    d = auto_delay_for(step.tiles[t]);
                    push_move_snapshot();
                    apply_plan_step({ op: 'move', tiles: [step.tiles[t]], meld: meld });
                    render();
                    await sleep(d);
                    if (stale()) { break auto_loop; }
                }
            } else if (step.op === 'move') {
                for (t = 0; t < step.tiles.length; t++) {
                    d = auto_delay_for(step.tiles[t]);
                    push_move_snapshot();
                    apply_plan_step({ op: 'move', tiles: [step.tiles[t]], meld: step.meld });
                    render();
                    await sleep(d);
                    if (stale()) { break auto_loop; }
                }
            } else { // split: structural, no single tile to animate
                push_move_snapshot();
                apply_plan_step(step);
                render();
                await sleep(450);
                if (stale()) { break auto_loop; }
            }
        }
        await sleep(250); // pause between groups
        if (stale()) { break auto_loop; }
    }
    if (stale()) {
        return; // a new game owns the UI now; leave its state untouched
    }
    set_defer_normalize(false);
    set_auto_playing(false);
    if (played_any) {
        // re-sort every meld once at the end, so during the animation each
        // tile simply lands where it is dropped. With no move played the
        // table must stay untouched: re-sorting can reorder same-token
        // tiles and fake pending changes.
        state.table.forEach(normalize_meld);
    }
    if (played_any) {
        set_status('Coups joués : validez le tour, ou annulez pour revenir en arrière.', 'hint');
    } else {
        // same canonical message as a hint that found nothing, so both
        // buttons always agree (valid pose, invalid pose, empty pool, draw)
        set_status(hint_status_message(null), 'hint');
    }
    render();
}

// Async functions are exported here (not inline) so the test loader's
// mjsToClassic helper can evaluate this file in a classic scope.
export { maybe_run_ai_turns, on_auto };
