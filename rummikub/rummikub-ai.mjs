/* rummikub-ai.mjs — AI difficulty levels and complete AI-turn behavior.
   Depends on rummikub-rules.mjs, rummikub-hint.mjs and rummikub-engine.mjs. */

import { MIN_MELD } from './rummikub-rules.mjs';
import {
    REORG_CREATE_MAX, REORG_ADD_MAX, find_hint, apply_plan_step
} from './rummikub-hint.mjs';
import {
    state, run_as, validate_turn, undo_turn, draw_tile, end_by_empty_pool
} from './rummikub-engine.mjs';

// AI difficulty levels. Each level picks the search mode ('any' = first move
// found, 'best' = most rack tiles), how many moves are played per turn, and
// the reorg search depth caps passed to find_hint — deeper caps find bigger
// reorganizations but cost time (worst case ~0.5 s per move at 'hard').
export var AI_LEVELS = {
    // remeld = node budget for the stage-4 multi-meld reorganization
    easy:   { mode: 'any',  max_moves: 1,  create_max: MIN_MELD,         add_max: 1,            remeld: 0 },
    normal: { mode: 'best', max_moves: 50, create_max: REORG_CREATE_MAX, add_max: REORG_ADD_MAX, remeld: 15000 },
    hard:   { mode: 'best', max_moves: 50, create_max: MIN_MELD + 4,     add_max: MIN_MELD + 3,  remeld: 60000 }
};

// Plays one full turn for an AI opponent: applies the moves it can find
// (like the auto-play button), then validates the turn; if it cannot play,
// it draws (which ends the game when the pool is empty).
// difficulty: a key of AI_LEVELS ('easy', 'normal', 'hard'); unknown values
// fall back to 'normal'. on_step(step), if given, is called just before
// each plan step is applied. Returns { played, points, drew, won }.
export function ai_play_turn(opp, difficulty, on_step) {
    var level = AI_LEVELS[difficulty] || AI_LEVELS.normal;
    var h0 = state.history.length;
    var summary = run_as(opp, function() {
        var played = [];
        var points = 0;
        var h;
        var moves = 0;
        // max_moves does not apply during the initial meld: the 30-point
        // threshold often requires several melds in the same turn, and
        // limiting the AI to one move (easy mode) would make it play a
        // sub-30 meld, fail validation, and draw forever.
        while ((moves < level.max_moves || !state.initial_done) && (h = find_hint(level.mode, level)) && h.plan && h.tiles.length > 0) {
            moves++;
            for (var s = 0; s < h.plan.length; s++) {
                if (on_step) {
                    on_step(h.plan[s]);
                }
                apply_plan_step(h.plan[s]);
            }
            played = played.concat(h.tiles);
            points += h.points;
        }
        // validate only when something was played: validate_turn rejects a
        // turn with no rack tile on the table, and without this guard the
        // AI would pass without drawing when it finds no move
        var v = moves > 0 ? validate_turn() : { ok: false };
        if (v.ok) {
            // validate_turn just set last_moved to this turn's relocations;
            // run_as restores the previous window when the callback returns
            return { played: played, points: points, drew: false, won: v.won,
                moved: state.last_moved.slice() };
        }
        if (state.pool.length === 0) {
            // no move and nothing left to draw: revert the unvalidated
            // moves; the game is ended by the caller (fewest tiles wins)
            undo_turn();
            return { played: [], points: 0, drew: true, won: false, pool_empty: true };
        }
        draw_tile();
        return { played: [], points: 0, drew: true, won: false, pool_empty: false };
    });
    // tag the history entries produced during the AI's turn
    for (var i = h0; i < state.history.length; i++) {
        state.history[i].player = opp.name;
    }
    // record which tiles the AI played for table highlighting: append to
    // the existing ids so every opponent's move since the human's own last
    // turn stays highlighted (the human's validate/draw resets the list).
    // An AI that draws moves no table tile, so the list is left untouched.
    if (summary.played && summary.played.length > 0) {
        state.last_played = (state.last_played || []).concat(
            summary.played.map(function(t) { return t.id; }));
    }
    // grey-dot window: append the tiles this opponent rearranged, so every
    // opponent's moves since the human's last turn stay highlighted
    if (summary.moved && summary.moved.length > 0) {
        state.last_moved = (state.last_moved || []).concat(summary.moved);
    }
    if (summary.won) {
        // the AI emptied its rack
        state.over = true;
        state.won = false;
        state.win_by = 'rack';
        state.winner = opp.name;
    } else if (summary.pool_empty) {
        end_by_empty_pool();
    }
    return summary;
}
