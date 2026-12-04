/* rummikub-engine.js — game state, tile moves and turn rules (validate /
   draw / undo), plus the AI opponents. Pure engine: no DOM. Depends on
   rummikub-rules.js. */

/* ---------- Game state ---------- */

var state = null;
var selected = []; // selected tiles (UI only)
var game_counter = 0; // bumped on every new_game, to abort stale async AI turns
// when true (auto-play only), melds are not re-sorted as tiles join them,
// so each tile visibly lands where it is dropped; melds are normalized once
// at the end of the animation
var defer_normalize = false;

function getState() {
    return state;
}

function snapshot() {
    return {
        rack: state.rack.slice(),
        table: state.table.map(function(meld) { return meld.slice(); })
    };
}

function new_game() {
    var pool = shuffle(build_pool());
    var n_opp = settings.mode === 'ai' ? ai_opponent_count() : 0;
    state = {
        pool: pool.slice(RACK_SIZE * (1 + n_opp)),
        rack: pool.slice(0, RACK_SIZE),
        table: [],
        initial_done: false,
        turn_start: null,
        over: false,
        won: false,
        win_by: null,   // 'rack' (emptied the rack) or 'points' (pool empty)
        winner: null,   // name of the winner in AI mode (null = draw)
        opponents: [],  // AI mode: [{ name, rack, initial_done, thinking }]
        game_id: ++game_counter,
        history: []
    };
    for (var i = 0; i < n_opp; i++) {
        state.opponents.push({
            name: 'IA ' + (i + 1),
            rack: pool.slice(RACK_SIZE * (i + 1), RACK_SIZE * (i + 2)),
            initial_done: false,
            thinking: false
        });
    }
    state.turn_start = snapshot();
    selected = [];
}

function tile_full_label(tile) {
    return tile.color === 'joker' ? 'Joker' : tile_label(tile) + ' ' + COLORS[tile.color];
}

function record_history(entry) {
    entry.turn = state.history.length + 1;
    state.history.push(entry);
}

function container_of(tile) {
    // Returns { zone: 'rack' } or { zone: 'table', meld: index }
    for (var i = 0; i < state.table.length; i++) {
        if (state.table[i].indexOf(tile) !== -1) {
            return { zone: 'table', meld: i };
        }
    }
    return { zone: 'rack' };
}

function detach(tile) {
    var c = container_of(tile);
    if (c.zone === 'rack') {
        state.rack.splice(state.rack.indexOf(tile), 1);
    } else {
        var meld = state.table[c.meld];
        meld.splice(meld.indexOf(tile), 1);
        if (meld.length === 0) {
            state.table.splice(c.meld, 1);
        }
    }
    var s = selected.indexOf(tile);
    if (s !== -1) {
        selected.splice(s, 1);
    }
}

// If the meld is run-like (all non-joker tiles share one color), reorder it
// into a consecutive ascending sequence, with jokers filling the gaps (and
// extending at the end, or at the start when the end is blocked at 13).
// Sets and mixed melds are left untouched.
function normalize_meld(meld) {
    var color = null;
    for (var i = 0; i < meld.length; i++) {
        if (meld[i].color === 'joker') {
            continue;
        }
        if (color === null) {
            color = meld[i].color;
        } else if (meld[i].color !== color) {
            return;
        }
    }
    if (color === null) {
        return; // only jokers: nothing to order
    }
    var jokers = meld.filter(function(t) { return t.color === 'joker'; });
    var numbered = meld.filter(function(t) { return t.color !== 'joker'; })
        .sort(function(a, b) { return a.number - b.number; });
    var ordered = [];
    var prev = null;
    for (var k = 0; k < numbered.length; k++) {
        while (prev !== null && prev + 1 < numbered[k].number && jokers.length > 0) {
            ordered.push(jokers.pop());
            prev++;
        }
        ordered.push(numbered[k]);
        prev = numbered[k].number;
    }
    var low = numbered[0].number;
    while (jokers.length > 0) {
        if (prev + 1 <= 13) {
            ordered.push(jokers.pop());
            prev++;
        } else if (low - 1 >= 1) {
            // the end is blocked at 13: extend at the start, one tile at a
            // time, while there is still room above 1
            ordered.unshift(jokers.pop());
            low--;
        } else {
            // no room left within 1..13: the meld is longer than a full run
            // and cannot be valid, but the leftover jokers must stay in it
            // instead of vanishing from the game
            ordered.push(jokers.pop());
        }
    }
    meld.length = 0;
    for (var m = 0; m < ordered.length; m++) {
        meld.push(ordered[m]);
    }
}

// Move tiles into a table meld, before anchor_tile (or at the end when
// anchor_tile is null). The meld is passed as an object because detaching
// the moved tiles can empty and remove it from the table.
function move_tiles_to_meld(tiles, meld, anchor_tile) {
    if (!meld) {
        return;
    }
    for (var i = 0; i < tiles.length; i++) {
        detach(tiles[i]);
    }
    if (state.table.indexOf(meld) === -1) {
        // the meld was emptied by the moves and auto-removed: put it back
        state.table.push(meld);
    }
    var index = anchor_tile ? meld.indexOf(anchor_tile) : meld.length;
    if (index === -1 || index > meld.length) {
        index = meld.length;
    }
    for (var k = 0; k < tiles.length; k++) {
        meld.splice(index + k, 0, tiles[k]);
    }
    if (!defer_normalize) {
        normalize_meld(meld);
    }
}

function move_tiles_to_rack(tiles) {
    for (var i = 0; i < tiles.length; i++) {
        detach(tiles[i]);
        state.rack.push(tiles[i]);
    }
}

function create_meld(tiles) {
    if (tiles.length === 0) {
        return;
    }
    for (var i = 0; i < tiles.length; i++) {
        detach(tiles[i]);
    }
    var meld = tiles.slice();
    if (!defer_normalize) {
        normalize_meld(meld);
    }
    state.table.push(meld);
}

// Replace `meld` in the table by the given parts (each a tile array).
function split_meld(meld, parts) {
    var idx = state.table.indexOf(meld);
    if (idx === -1) {
        return;
    }
    var new_melds = parts.map(function(p) {
        var m = p.slice();
        if (!defer_normalize) {
            normalize_meld(m);
        }
        return m;
    });
    state.table.splice.apply(state.table, [idx, 1].concat(new_melds));
}

// Executes one step of a hint plan (see find_hint):
//  - { op: 'create', tiles }            create a new meld
//  - { op: 'move', tiles, meld }        move tiles into an existing meld
//  - { op: 'split', meld, parts, extra } split a meld in two, optionally
//    detaching `extra` (a rack tile) first so it joins one of the parts
function apply_plan_step(step) {
    if (step.op === 'create') {
        create_meld(step.tiles);
    } else if (step.op === 'move') {
        move_tiles_to_meld(step.tiles, step.meld, null);
    } else if (step.op === 'split') {
        if (step.extra) {
            detach(step.extra);
        }
        split_meld(step.meld, step.parts);
    }
}

// Tiles moved from the rack to the table since the turn started
function tiles_played_this_turn() {
    var start_ids = {};
    state.turn_start.rack.forEach(function(t) { start_ids[t.id] = true; });
    var played = [];
    state.table.forEach(function(meld) {
        meld.forEach(function(t) {
            if (start_ids[t.id]) {
                played.push(t);
            }
        });
    });
    return played;
}

// True when every meld present at the start of the turn is still on the
// table with exactly the same tiles (any order). Enforces the first-turn
// rule: before the initial meld is down, existing table groups may not be
// extended or rearranged at all — only brand-new melds from the rack.
function table_melds_untouched() {
    var current = state.table.map(function(meld) {
        return meld.map(function(t) { return t.id; }).sort();
    });
    for (var i = 0; i < state.turn_start.table.length; i++) {
        var start_ids = state.turn_start.table[i].map(function(t) { return t.id; }).sort();
        var found = false;
        for (var j = 0; j < current.length; j++) {
            if (start_ids.length === current[j].length &&
                start_ids.every(function(id, k) { return id === current[j][k]; })) {
                found = true;
                break;
            }
        }
        if (!found) {
            return false;
        }
    }
    return true;
}

// Ids of tiles that were on the table at the start of the turn but are not
// on the table anymore (e.g. moved back to the rack). Table tiles must stay
// in play: they can be rearranged between melds, but never taken back.
function table_tiles_removed() {
    var start_ids = {};
    state.turn_start.table.forEach(function(meld) {
        meld.forEach(function(t) { start_ids[t.id] = true; });
    });
    var now_ids = {};
    state.table.forEach(function(meld) {
        meld.forEach(function(t) { now_ids[t.id] = true; });
    });
    return Object.keys(start_ids).filter(function(id) { return !now_ids[id]; });
}

// Checks whether the current (possibly pending) table position could be
// validated right now, without mutating anything.
function can_validate_now() {
    if (state.over) {
        return { ok: false, reason: 'La partie est terminée.' };
    }
    var table_check = validate_table(state.table);
    if (!table_check.ok) {
        return table_check;
    }
    if (table_tiles_removed().length > 0) {
        return { ok: false, reason: 'Vous ne pouvez pas remettre des tuiles de la table dans votre rack.' };
    }
    if (!state.initial_done) {
        // first-turn rule: the initial meld must come entirely from the
        // rack as new group(s) — existing table groups may not be touched
        if (!table_melds_untouched()) {
            return { ok: false, reason: 'Première pose : les groupes déjà sur la table ne peuvent pas être modifiés — posez au moins ' + INITIAL_MIN_POINTS + ' points en nouveaux groupes depuis votre rack.' };
        }
        var played = tiles_played_this_turn();
        if (played.length === 0) {
            return { ok: false, reason: 'Vous devez poser au moins un groupe (30 points minimum pour la première pose).' };
        }
        var points = 0;
        for (var i = 0; i < played.length; i++) {
            points += tile_points(played[i]);
        }
        if (points < INITIAL_MIN_POINTS) {
            return { ok: false, reason: 'Première pose insuffisante : ' + points + ' points, il faut au moins ' + INITIAL_MIN_POINTS + '.' };
        }
    }
    return { ok: true };
}

// Validates the current table and, on success, commits the turn.
// Returns { ok: true, won: bool } or { ok: false, reason: '...' }.
function validate_turn() {
    var check = can_validate_now();
    if (!check.ok) {
        return check;
    }
    if (!state.initial_done) {
        state.initial_done = true;
    }
    var played_now = tiles_played_this_turn();
    if (played_now.length > 0) {
        var pts = 0;
        for (var p = 0; p < played_now.length; p++) {
            pts += tile_points(played_now[p]);
        }
        record_history({
            type: 'play',
            tiles: played_now.slice(),
            points: pts
        });
    }
    state.turn_start = snapshot();
    selected = [];
    if (state.rack.length === 0) {
        state.over = true;
        state.won = true;
        state.win_by = 'rack';
        return { ok: true, won: true };
    }
    return { ok: true, won: false };
}

// Draws a tile into the rack and ends the turn. Drawing from an empty
// pile ends the game (stalemate: nobody can empty their rack anymore).
// Drawing gives up on the current turn, so any unvalidated moves on the
// table are reverted first.
function draw_tile() {
    if (state.over) {
        return;
    }
    undo_turn();
    if (state.pool.length === 0) {
        if (settings.mode === 'ai') {
            // standard Rummikub ending: fewest tiles left wins
            end_by_empty_pool();
        } else {
            state.over = true;
            state.won = false;
        }
        selected = [];
        return;
    }
    var drawn = state.pool.pop();
    state.rack.push(drawn);
    record_history({ type: 'draw', tiles: [drawn], points: 0 });
    state.turn_start = snapshot();
    selected = [];
}

function undo_turn() {
    if (state.over) {
        return;
    }
    state.rack = state.turn_start.rack.slice();
    state.table = state.turn_start.table.map(function(meld) { return meld.slice(); });
    selected = [];
}

/* ---------- AI opponents (vs-IA mode) ---------- */

// Ends the game when the pool runs out: the player with the fewest tiles
// left wins (standard Rummikub ending); a tie is a draw (winner = null).
function end_by_empty_pool() {
    state.over = true;
    state.win_by = 'points';
    var all = [{ name: 'Vous', rack: state.rack }].concat(state.opponents || []);
    var best_name = null;
    var best_count = Infinity;
    var tie = false;
    for (var i = 0; i < all.length; i++) {
        if (all[i].rack.length < best_count) {
            best_count = all[i].rack.length;
            best_name = all[i].name;
            tie = false;
        } else if (all[i].rack.length === best_count) {
            tie = true;
        }
    }
    state.winner = tie ? null : best_name;
    state.won = state.winner === 'Vous';
}

// Runs fn() with the engine temporarily looking at an AI opponent's rack:
// state.rack / state.initial_done / state.turn_start are swapped in and
// restored afterwards, so the whole move-search machinery (find_hint,
// validate_turn, draw_tile) is reused unchanged for the AI.
function run_as(opp, fn) {
    var saved_rack = state.rack;
    var saved_initial = state.initial_done;
    var saved_turn_start = state.turn_start;
    var saved_selected = selected;
    state.rack = opp.rack;
    state.initial_done = opp.initial_done;
    state.turn_start = {
        rack: opp.rack.slice(),
        table: state.table.map(function(m) { return m.slice(); })
    };
    selected = [];
    var result = fn();
    opp.rack = state.rack;
    opp.initial_done = state.initial_done;
    state.rack = saved_rack;
    state.initial_done = saved_initial;
    state.turn_start = saved_turn_start;
    selected = saved_selected;
    return result;
}

// Plays one full turn for an AI opponent: applies the moves it can find
// (like the auto-play button), then validates the turn; if it cannot play,
// it draws (which ends the game when the pool is empty).
// difficulty: 'easy' plays a single move ('any'), 'normal' loops the 'best'
// move until none is left. on_step(step), if given, is called just before
// each plan step is applied. Returns { played, points, drew, won }.
function ai_play_turn(opp, difficulty, on_step) {
    var h0 = state.history.length;
    var summary = run_as(opp, function() {
        var played = [];
        var points = 0;
        var h;
        var moves = 0;
        var mode = difficulty === 'easy' ? 'any' : 'best';
        var max_moves = difficulty === 'easy' ? 1 : 50;
        while (moves < max_moves && (h = find_hint(mode)) && h.plan && h.tiles.length > 0) {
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
        var v = validate_turn();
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

function same_tiles(a, b) {
    if (a.length !== b.length) {
        return false;
    }
    for (var i = 0; i < a.length; i++) {
        if (a[i].id !== b[i].id) {
            return false;
        }
    }
    return true;
}

// True when tiles have been moved since the turn started (rack or table
// differ from the last committed state).
function has_pending_changes() {
    if (!state || !state.turn_start) {
        return false;
    }
    if (!same_tiles(state.rack, state.turn_start.rack)) {
        return true;
    }
    if (state.table.length !== state.turn_start.table.length) {
        return true;
    }
    for (var i = 0; i < state.table.length; i++) {
        if (!same_tiles(state.table[i], state.turn_start.table[i])) {
            return true;
        }
    }
    return false;
}

