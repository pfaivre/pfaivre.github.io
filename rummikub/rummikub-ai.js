// Runs fn() with the engine temporarily looking at an AI opponent's rack:
// state.rack / state.initial_done / state.turn_start are swapped in and
// restored afterwards, so the whole move-search machinery (find_hint,
// validate_turn, draw_tile) is reused unchanged for the AI.
function run_as(opp, fn) {
    var saved_rack = state.rack;
    var saved_initial = state.initial_done;
    var saved_turn_start = state.turn_start;
    var saved_selected = selected;
    var saved_save_suspended = save_suspended;
    var saved_table = state.table;
    var saved_meld_arrays = state.table.slice();
    var saved_table_contents = state.table.map(function(meld) { return meld.slice(); });
    var saved_pool = state.pool;
    var saved_pool_contents = state.pool.slice();
    var saved_history = state.history;
    var saved_history_contents = state.history.slice();
    var saved_over = state.over;
    var saved_won = state.won;
    var saved_win_by = state.win_by;
    var saved_winner = state.winner;
    var saved_opp_rack = opp.rack;
    var saved_opp_rack_contents = opp.rack.slice();
    var saved_opp_initial = opp.initial_done;
    var completed = false;
    function restore_contents(target, backup) {
        target.length = 0;
        backup.forEach(function(value) { target.push(value); });
    }
    state.rack = opp.rack;
    state.initial_done = opp.initial_done;
    state.turn_start = {
        rack: opp.rack.slice(),
        table: state.table.map(function(m) { return m.slice(); })
    };
    selected = [];
    // while the opponent's rack is swapped in, the state is not a valid
    // human game: never serialize it (see save_game)
    save_suspended = true;
    try {
        var result = fn();
        opp.rack = state.rack;
        opp.initial_done = state.initial_done;
        completed = true;
        return result;
    } finally {
        if (!completed) {
            state.table = saved_table;
            saved_table.length = 0;
            saved_meld_arrays.forEach(function(meld) { saved_table.push(meld); });
            for (var i = 0; i < saved_meld_arrays.length; i++) {
                restore_contents(saved_meld_arrays[i], saved_table_contents[i]);
            }
            state.pool = saved_pool;
            restore_contents(saved_pool, saved_pool_contents);
            state.history = saved_history;
            restore_contents(saved_history, saved_history_contents);
            state.over = saved_over;
            state.won = saved_won;
            state.win_by = saved_win_by;
            state.winner = saved_winner;
            opp.rack = saved_opp_rack;
            restore_contents(saved_opp_rack, saved_opp_rack_contents);
            opp.initial_done = saved_opp_initial;
        }
        state.rack = saved_rack;
        state.initial_done = saved_initial;
        state.turn_start = saved_turn_start;
        selected = saved_selected;
        save_suspended = saved_save_suspended;
    }
}

// AI difficulty levels. Each level picks the search mode ('any' = first move
// found, 'best' = most rack tiles), how many moves are played per turn, and
// the reorg search depth caps passed to find_hint — deeper caps find bigger
// reorganizations but cost time (worst case ~0.5 s per move at 'hard').
var AI_LEVELS = {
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
function ai_play_turn(opp, difficulty, on_step) {
    var level = AI_LEVELS[difficulty] || AI_LEVELS.normal;
    var h0 = state.history.length;
    var summary = run_as(opp, function() {
        var played = [];
        var points = 0;
        var h;
        var moves = 0;
        while (moves < level.max_moves && (h = find_hint(level.mode, level)) && h.plan && h.tiles.length > 0) {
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
            return { played: played, points: points, drew: false, won: v.won };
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
