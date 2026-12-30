/* rummikub-engine.mjs — game state, tile moves and turn rules (validate /
   draw / undo). Pure engine: no DOM, no move search. Depends on
   rummikub-rules.mjs and ../storage.mjs. */

import {
    COLORS, INITIAL_MIN_POINTS, RACK_SIZE, AI_NAMES, settings, ai_opponent_count,
    set_next_tile_id, build_pool, shuffle, tile_points,
    tile_label, validate_table
} from './rummikub-rules.mjs';
import { save_json, load_json, remove_raw } from '../storage.mjs';

/* ---------- Game state ---------- */

// Shared mutable state lives here (the lowest stateful module) so every other
// module imports it without creating a cycle. ES module imports are read-only
// live bindings: other modules READ these directly (the binding always holds
// the current value) but WRITE through the exported setters below.
export var state = null;
export function set_state(v) { state = v; }

export var game_counter = 0; // bumped on every new_game, to abort stale async AI turns
// rummikub-dump.mjs bumps the counter when it installs a dumped position.
export function next_game_id() { return ++game_counter; }

// when true (auto-play only), melds are not re-sorted as tiles join them,
// so each tile visibly lands where it is dropped; melds are normalized once
// at the end of the animation
export var defer_normalize = false;
export function set_defer_normalize(v) { defer_normalize = v; }

// The current tile selection. Declared here (not in the UI module) because
// the engine's backup/restore/run_as transactions read and replace it.
export var selected = [];
export function set_selected(v) { selected = v; }

export function getState() {
    return state;
}

export function snapshot() {
    return {
        rack: state.rack.slice(),
        table: state.table.map(function(meld) { return meld.slice(); }),
        // pending relocations ride along so undo_last_move can restore them
        moved_pending: state.moved_pending.slice()
    };
}

// Commits a fresh turn baseline: the current position becomes turn_start
// and the per-move undo stack is cleared. Shared by validate_turn,
// draw_tile and the AI-round end (auto.mjs) so the lifecycle cannot drift.
export function reset_turn_baseline() {
    // clear the pending relocations BEFORE the snapshot so turn_start
    // carries an empty list (undo_turn restores it as empty)
    state.moved_pending = [];
    state.turn_start = snapshot();
    state.move_stack = [];
}

export function restore_array(target, backup) {
    target.length = 0;
    backup.forEach(function(value) { target.push(value); });
}

export function backup_position() {
    return {
        rack: state.rack,
        rack_contents: state.rack.slice(),
        table: state.table,
        meld_arrays: state.table.slice(),
        table_contents: state.table.map(function(meld) { return meld.slice(); }),
        selected: selected,
        selected_contents: selected.slice(),
        moved_pending: state.moved_pending.slice()
    };
}

export function restore_position(backup) {
    state.rack = backup.rack;
    restore_array(state.rack, backup.rack_contents);
    state.table = backup.table;
    restore_array(state.table, backup.meld_arrays);
    for (var i = 0; i < backup.meld_arrays.length; i++) {
        restore_array(backup.meld_arrays[i], backup.table_contents[i]);
    }
    selected = backup.selected;
    restore_array(selected, backup.selected_contents);
    state.moved_pending = backup.moved_pending.slice();
}

export function run_as(opp, fn) {
    var position = backup_position();
    var saved_initial = state.initial_done;
    var saved_turn_start = state.turn_start;
    var saved_save_suspended = save_suspended;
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
    var saved_move_stack = state.move_stack;
    var saved_last_played = state.last_played;
    var saved_last_moved = state.last_moved;
    // moved_pending is mutated in place by the move functions (push), so it
    // is saved as a copy — unlike last_played/last_moved, only replaced
    var saved_moved_pending = state.moved_pending.slice();
    var completed = false;
    state.rack = opp.rack;
    state.initial_done = opp.initial_done;
    state.turn_start = {
        rack: opp.rack.slice(),
        table: state.table.map(function(m) { return m.slice(); })
    };
    selected = [];
    save_suspended = true;
    try {
        var result = fn();
        opp.rack = state.rack;
        opp.initial_done = state.initial_done;
        completed = true;
        return result;
    } finally {
        if (!completed) {
            restore_position(position);
            state.pool = saved_pool;
            restore_array(state.pool, saved_pool_contents);
            state.history = saved_history;
            restore_array(state.history, saved_history_contents);
            state.over = saved_over;
            state.won = saved_won;
            state.win_by = saved_win_by;
            state.winner = saved_winner;
            opp.rack = saved_opp_rack;
            restore_array(opp.rack, saved_opp_rack_contents);
            opp.initial_done = saved_opp_initial;
        } else {
            state.rack = position.rack;
            selected = position.selected;
        }
        state.initial_done = saved_initial;
        state.turn_start = saved_turn_start;
        state.move_stack = saved_move_stack;
        state.last_played = saved_last_played;
        state.last_moved = saved_last_moved;
        state.moved_pending = saved_moved_pending.slice();
        save_suspended = saved_save_suspended;
    }
}

export function new_game() {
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
        history: [],
        // stack of position snapshots, one per pending action this turn,
        // for the "undo last action" button (cleared on validate/draw/undo)
        move_stack: [],
        // ids of tiles moved since the human's own last turn, for the
        // gold-dot highlighting: reset by the human's validate/draw,
        // appended by each AI turn (ai_play_turn) so all opponents' moves
        // of the round stay highlighted
        last_played: [],
        // ids of table tiles relocated (moved out of their table group)
        // during the current pending turn, for the grey-dot highlighting:
        // recorded by the move functions below, cleared on validate/draw/
        // undo, restored by undo_last_move snapshots; not persisted
        moved_pending: [],
        // committed grey-dot window: tiles relocated since the human's own
        // last turn (reset by validate/draw, appended by each AI turn)
        last_moved: [],
        // true while an AI round is in progress: the save then holds the
        // pre-round position and a reload re-runs the round (see auto.mjs)
        ai_round_pending: false
    };
    // distinct random names from the pool, prefixed with "IA " so messages
    // read naturally ("IA Camille réfléchit…"); n_opp <= 3 << AI_NAMES.length
    var ai_names = shuffle(AI_NAMES.slice());
    for (var i = 0; i < n_opp; i++) {
        state.opponents.push({
            name: 'IA ' + ai_names[i],
            rack: pool.slice(RACK_SIZE * (i + 1), RACK_SIZE * (i + 2)),
            initial_done: false,
            thinking: false
        });
    }
    state.turn_start = snapshot();
    selected = [];
    save_game();
}

export function tile_full_label(tile) {
    return tile.color === 'joker' ? 'Joker' : tile_label(tile) + ' ' + COLORS[tile.color];
}

export function record_history(entry) {
    entry.turn = state.history.length + 1;
    state.history.push(entry);
}

export function tile_index_by_id(tiles, tile) {
    for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].id === tile.id) {
            return i;
        }
    }
    return -1;
}

export function container_of(tile) {
    // Returns { zone: 'rack' } or { zone: 'table', meld: index }.
    if (!tile) {
        return null;
    }
    for (var i = 0; i < state.table.length; i++) {
        if (tile_index_by_id(state.table[i], tile) !== -1) {
            return { zone: 'table', meld: i };
        }
    }
    return { zone: 'rack' };
}

export function live_tile_list(tiles) {
    var live = [];
    var seen = [];
    for (var i = 0; i < tiles.length; i++) {
        var c = container_of(tiles[i]);
        if (!c || seen.indexOf(tiles[i].id) !== -1) {
            return null;
        }
        var list = c.zone === 'rack' ? state.rack : state.table[c.meld];
        var index = tile_index_by_id(list, tiles[i]);
        if (index === -1) {
            return null;
        }
        seen.push(tiles[i].id);
        live.push(list[index]);
    }
    return live;
}

export function detach_live(tile) {
    var c = container_of(tile);
    if (c.zone === 'rack') {
        state.rack.splice(tile_index_by_id(state.rack, tile), 1);
    } else {
        var meld = state.table[c.meld];
        meld.splice(tile_index_by_id(meld, tile), 1);
        if (meld.length === 0) {
            state.table.splice(c.meld, 1);
        }
    }
    var s = tile_index_by_id(selected, tile);
    if (s !== -1) {
        selected.splice(s, 1);
    }
}

export function detach(tile) {
    var live = live_tile_list([tile]);
    if (!live) {
        return false;
    }
    detach_live(live[0]);
    return true;
}

// If the meld is run-like (all non-joker tiles share one color), reorder it
// into a consecutive ascending sequence, with jokers filling the gaps (and
// extending at the end, or at the start when the end is blocked at 13).
// Sets and mixed melds are left untouched.
export function normalize_meld(meld) {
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
    // Joker order is load-bearing: has_pending_changes() compares tile ids
    // in order, so normalizing must be idempotent — running it twice must
    // not swap same-token tiles. Two passes: first compute the joker slots
    // from the numbered tiles and the joker count alone (gaps left to right,
    // then the end, then the start when the end is blocked at 13, then
    // overflow), then walk the final sequence left to right consuming the
    // jokers in their original order. The old one-pass version mixed shift()
    // and pop() per slot, which broke idempotence whenever jokers filled
    // both a gap (or the end) and the start: the meld oscillated between two
    // id orders and flipped has_pending_changes() on no-op interactions.
    var jokers = meld.filter(function(t) { return t.color === 'joker'; });
    var numbered = meld.filter(function(t) { return t.color !== 'joker'; })
        .sort(function(a, b) { return a.number - b.number; });
    // pass 1: slot counts — they depend only on the numbered tiles and the
    // joker count, never on where the jokers currently sit, which is what
    // makes the whole normalization idempotent
    var gap_slots = []; // jokers placed BEFORE numbered[k]
    var remaining = jokers.length;
    var prev = null;
    for (var k = 0; k < numbered.length; k++) {
        var take = prev === null ? 0 :
            Math.min(numbered[k].number - prev - 1, remaining);
        gap_slots.push(take);
        remaining -= take;
        prev = numbered[k].number;
    }
    var end_slots = Math.min(13 - prev, remaining);
    remaining -= end_slots;
    var start_slots = Math.min(numbered[0].number - 1, remaining);
    remaining -= start_slots;
    // pass 2: build the final sequence left to right, taking the jokers in
    // their original order (shift) for every slot, start slots included
    var ordered = [];
    var s;
    for (s = 0; s < start_slots; s++) {
        ordered.push(jokers.shift());
    }
    for (var k2 = 0; k2 < numbered.length; k2++) {
        for (s = 0; s < gap_slots[k2]; s++) {
            ordered.push(jokers.shift());
        }
        ordered.push(numbered[k2]);
    }
    for (s = 0; s < end_slots; s++) {
        ordered.push(jokers.shift());
    }
    // no room left within 1..13: the meld is longer than a full run and
    // cannot be valid, but the leftover jokers must stay in it instead of
    // vanishing from the game
    while (jokers.length > 0) {
        ordered.push(jokers.shift());
    }
    meld.length = 0;
    for (var m = 0; m < ordered.length; m++) {
        meld.push(ordered[m]);
    }
}

// Record a table tile as relocated during the current pending turn (grey-dot
// highlighting). Deduped: a tile moved several times is recorded once. The
// list is cleared by reset_turn_baseline/undo_turn and rides along in the
// undo snapshots, so hint simulation (plan_is_safe) stays neutral through
// backup_position/restore_position.
function record_relocated(tile) {
    if (state.moved_pending.indexOf(tile.id) === -1) {
        state.moved_pending.push(tile.id);
    }
}

// Move tiles into a table meld, before anchor_tile (or at the end when
// anchor_tile is null). The meld is passed as an object because detaching
// the moved tiles can empty and remove it from the table.
export function move_tiles_to_meld(tiles, meld, anchor_tile) {
    var live = live_tile_list(tiles);
    if (!meld || !live || live.length === 0) {
        return false;
    }
    tiles = live;
    // grey-dot tracking, before any detach: tiles coming from a DIFFERENT
    // table meld are relocations; rack tiles and same-meld reorders are not
    for (var r = 0; r < tiles.length; r++) {
        var rc = container_of(tiles[r]);
        if (rc.zone === 'table' && state.table[rc.meld] !== meld) {
            record_relocated(tiles[r]);
        }
    }
    for (var i = 0; i < tiles.length; i++) {
        detach_live(tiles[i]);
    }
    if (state.table.indexOf(meld) === -1) {
        // the meld was emptied by the moves and auto-removed: put it back
        state.table.push(meld);
    }
    var index = anchor_tile ? tile_index_by_id(meld, anchor_tile) : meld.length;
    if (index === -1 || index > meld.length) {
        index = meld.length;
    }
    for (var k = 0; k < tiles.length; k++) {
        meld.splice(index + k, 0, tiles[k]);
    }
    if (!defer_normalize) {
        normalize_meld(meld);
    }
    return true;
}

export function move_tiles_to_rack(tiles) {
    var live = live_tile_list(tiles);
    if (!live || live.length === 0) {
        return false;
    }
    tiles = live;
    // a table tile dragged back to the rack left its group: record it. The
    // render only dots tiles currently on the table, so the dot reappears
    // if the tile returns to a meld; a same-group round trip keeps its dot
    // (accepted artifact of pending play that validate rejects anyway)
    for (var r = 0; r < tiles.length; r++) {
        if (container_of(tiles[r]).zone === 'table') {
            record_relocated(tiles[r]);
        }
    }
    for (var i = 0; i < tiles.length; i++) {
        detach_live(tiles[i]);
        state.rack.push(tiles[i]);
    }
    return true;
}

export function create_meld(tiles) {
    var live = live_tile_list(tiles);
    if (tiles.length === 0 || !live) {
        return false;
    }
    tiles = live;
    // table tiles pulled into a brand-new meld are relocations
    for (var r = 0; r < tiles.length; r++) {
        if (container_of(tiles[r]).zone === 'table') {
            record_relocated(tiles[r]);
        }
    }
    for (var i = 0; i < tiles.length; i++) {
        detach_live(tiles[i]);
    }
    var meld = tiles.slice();
    if (!defer_normalize) {
        normalize_meld(meld);
    }
    state.table.push(meld);
    return true;
}

// Replace `meld` in the table by the given parts (each a tile array).
export function split_meld(meld, parts) {
    var idx = state.table.indexOf(meld);
    if (idx === -1) {
        return false;
    }
    // a split restructures the whole group with no single "dragged" tile:
    // every tile of the original meld is recorded as relocated
    for (var r = 0; r < meld.length; r++) {
        record_relocated(meld[r]);
    }
    var new_melds = parts.map(function(p) {
        var m = p.slice();
        if (!defer_normalize) {
            normalize_meld(m);
        }
        return m;
    });
    state.table.splice.apply(state.table, [idx, 1].concat(new_melds));
    return true;
}

// Tiles moved from the rack to the table since the turn started
export function tiles_played_this_turn() {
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
export function table_melds_untouched() {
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
export function table_tiles_removed() {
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
export function can_validate_now() {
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
    var played = tiles_played_this_turn();
    if (played.length === 0) {
        // a turn must move at least one rack tile onto the table:
        // rearranging the table alone must not end the turn, otherwise
        // the player could skip without drawing
        return { ok: false, reason: state.initial_done ?
            'Vous devez poser au moins une tuile de votre rack pour valider le tour — sinon annulez et piochez.' :
            'Vous devez poser au moins un groupe (30 points minimum pour la première pose).' };
    }
    if (!state.initial_done) {
        // first-turn rule: the initial meld must come entirely from the
        // rack as new group(s) — existing table groups may not be touched
        if (!table_melds_untouched()) {
            return { ok: false, reason: 'Première pose : les groupes déjà sur la table ne peuvent pas être modifiés — posez au moins ' + INITIAL_MIN_POINTS + ' points en nouveaux groupes depuis votre rack.' };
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
// Always returns one shape: { ok: bool, won: bool, reason: string|null,
// meld: number|null } — reason/meld are only set on failure.
export function validate_turn() {
    var check = can_validate_now();
    if (!check.ok) {
        return { ok: false, won: false, reason: check.reason, meld: check.meld !== undefined ? check.meld : null };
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
        // the human's own committed turn resets the highlight window to
        // just these tiles (AI turns append to it until the human acts
        // again; when the AI validates inside run_as, run_as restores the
        // previous list and ai_play_turn appends after)
        state.last_played = played_now.map(function(t) { return t.id; });
    } else {
        state.last_played = [];
    }
    // grey-dot window: the committed turn resets it to the tiles rearranged
    // during this turn (AI turns append via ai_play_turn; inside run_as the
    // list is restored afterwards and captured into the AI's summary)
    state.last_moved = state.moved_pending.slice();
    reset_turn_baseline();
    selected = [];
    if (state.rack.length === 0) {
        state.over = true;
        state.won = true;
        state.win_by = 'rack';
        save_game(); // persist the win, not just the committed turn
        return { ok: true, won: true, reason: null, meld: null };
    }
    save_game(); // the turn is committed: persist it
    return { ok: true, won: false, reason: null, meld: null };
}

// Draws a tile into the rack and ends the turn. Drawing from an empty
// pile ends the game (stalemate: nobody can empty their rack anymore).
// Drawing gives up on the current turn, so any unvalidated moves on the
// table are reverted first.
export function draw_tile() {
    if (state.over) {
        return;
    }
    undo_turn();
    // the human's draw clears the highlight window — including when the
    // empty pool ends the game, so clear BEFORE the early return below
    state.last_played = [];
    state.last_moved = [];
    if (state.pool.length === 0) {
        if (settings.mode === 'ai') {
            // standard Rummikub ending: fewest tiles left wins
            end_by_empty_pool();
        } else {
            state.over = true;
            state.won = false;
        }
        selected = [];
        save_game();
        return;
    }
    var drawn = state.pool.pop();
    state.rack.push(drawn);
    record_history({ type: 'draw', tiles: [drawn], points: 0 });
    reset_turn_baseline();
    selected = [];
    save_game();
}

export function undo_turn() {
    if (state.over) {
        return;
    }
    state.rack = state.turn_start.rack.slice();
    state.table = state.turn_start.table.map(function(meld) { return meld.slice(); });
    state.move_stack = [];
    state.moved_pending = [];
    selected = [];
}

// Push a snapshot of the current position onto the move stack before a
// pending action (one entry per user action — a click, a drag, a plan
// step — so « Annuler le coup » reverts a whole action, not one tile).
// Called by the input handlers before any mutation of rack/table.
export function push_move_snapshot() {
    if (!state || state.over) {
        return;
    }
    state.move_stack.push(snapshot());
}

// Revert the most recent pending action (one entry from the move stack).
// Returns true when a move was undone, false when the stack is empty.
export function undo_last_move() {
    if (state.over || state.move_stack.length === 0) {
        return false;
    }
    var snap = state.move_stack.pop();
    state.rack = snap.rack.slice();
    state.table = snap.table.map(function(meld) { return meld.slice(); });
    state.moved_pending = snap.moved_pending.slice();
    selected = [];
    return true;
}

// After loading a position whose live tiles differ from turn_start (a
// pending turn captured in a dump or save), seed the undo stack with one
// snapshot of the turn_start baseline so « Annuler le coup » reverts the
// loaded moves. Collapsed to a single full-turn undo by design: the
// per-move history is not serialized. No-op when the position is committed.
export function seed_loaded_pending_undo() {
    if (!state || !state.turn_start || state.over || !has_pending_changes()) {
        return;
    }
    state.move_stack = [{
        rack: state.turn_start.rack.slice(),
        table: state.turn_start.table.map(function(meld) { return meld.slice(); }),
        moved_pending: []
    }];
}

/* ---------- Game end (empty pool) ---------- */

// Ends the game when the pool runs out: the player with the fewest tiles
// left wins (standard Rummikub ending); a tie is a draw (winner = null).
export function end_by_empty_pool() {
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

export function same_tiles(a, b) {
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
export function has_pending_changes() {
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

/* ---------- persistence ----------

   The current game (pool, rack, table, opponents, history) and the settings
   are saved to localStorage whenever a turn is committed — validate, draw —
   or a new game starts, not on every tile move: pending (unvalidated)
   rearrangements are lost on reload, by design. A finished game is kept
   only when it was won; a lost or drawn game clears the save, so a reload
   starts fresh. The UI boot restores the saved game instead of dealing a
   new one. Storage is optional: headless tests and browsers with storage
   blocked simply play without persistence. While an AI opponent plays
   (run_as swaps the racks into state), saving is suspended so that
   intermediate state is never written. */

export var RUMMIKUB_STORAGE_KEY = 'rummikub-game';
// true while run_as() has an opponent's rack swapped into state
export var save_suspended = false;
export function set_save_suspended(v) { save_suspended = v; }

// rummikub-dump.mjs registers its log_state_dump here at load time. The dump
// module imports this one, so this module must not import it back (that would
// cycle); the indirection keeps save_game's commit-point logging working.
var state_dump_logger = null;
export function set_state_dump_logger(fn) { state_dump_logger = fn; }

export function valid_tile(t) {
    return !!t && Number.isInteger(t.id) && t.id > 0 &&
        (t.color === 'joker' ||
         (Number.isInteger(t.color) && t.color >= 0 && t.color < COLORS.length)) &&
        Number.isInteger(t.number) && t.number >= 0 && t.number <= 13 &&
        (t.color === 'joker' ? t.number === 0 : t.number >= 1);
}

export function valid_tile_list(tiles) {
    return Array.isArray(tiles) && tiles.every(valid_tile);
}

export function valid_tile_table(table) {
    return Array.isArray(table) && table.every(valid_tile_list);
}

// The exact payload persisted under RUMMIKUB_STORAGE_KEY. dump_state('json')
// emits the same shape, so a dump and the save are interchangeable.
export function save_payload() {
    return {
        counter: game_counter,
        settings: {
            mode: settings.mode,
            allow_hint: settings.allow_hint,
            allow_auto: settings.allow_auto,
            include_jokers: settings.include_jokers,
            ai_opponents: settings.ai_opponents,
            ai_difficulty: settings.ai_difficulty
        },
        game: {
            pool: state.pool,
            rack: state.rack,
            table: state.table,
            initial_done: state.initial_done,
            // canonical position shape is rack/table only: moved_pending
            // rides on the undo entries, never on the committed baseline
            turn_start: state.turn_start ? {
                rack: state.turn_start.rack,
                table: state.turn_start.table
            } : null,
            over: state.over,
            won: state.won,
            win_by: state.win_by,
            winner: state.winner,
            opponents: state.opponents,
            game_id: state.game_id,
            history: state.history,
            last_played: state.last_played || [],
            last_moved: state.last_moved || [],
            ai_round_pending: state.ai_round_pending === true
        }
    };
}

export function save_game() {
    if (!state || save_suspended) {
        return;
    }
    if (state_dump_logger) {
        state_dump_logger(); // no-op unless the dump log is on (?dumplog / set_dump_log)
    }
    if (state.over && !state.won) {
        // lost or drawn game: drop the save so a reload starts fresh
        remove_raw(RUMMIKUB_STORAGE_KEY);
        return;
    }
    save_json(RUMMIKUB_STORAGE_KEY, save_payload());
}

// Load and strictly validate a saved game; returns true when a valid game
// was restored (settings included), false otherwise — the caller then
// starts a fresh game. The raw read + JSON.parse live in ../storage.mjs.
export function load_saved_game() {
    return restore_saved_payload(load_json(RUMMIKUB_STORAGE_KEY));
}

// Validates a save payload ({ counter, settings, game }) and installs it as
// the live state when valid. Shared by load_saved_game (localStorage) and
// load_dump (a pasted save in the same JSON format). Returns true when a
// valid game was restored, false otherwise — the live state is left
// untouched on failure.
export function restore_saved_payload(data) {
    if (!data || !data.game) {
        return false;
    }
    // highlight windows: arrays of live tile ids — every entry must be a
    // positive integer, otherwise a corrupted save could crash the render
    // (ids are coerced to object keys in compute_play_highlight_ids)
    function valid_id_list(list) {
        if (list === undefined) {
            return true;
        }
        if (!Array.isArray(list)) {
            return false;
        }
        for (var i = 0; i < list.length; i++) {
            if (!Number.isInteger(list[i]) || list[i] <= 0) {
                return false;
            }
        }
        return true;
    }
    var g = data.game;
    if (!valid_tile_list(g.pool) || !valid_tile_list(g.rack) || !valid_tile_table(g.table) ||
        !g.turn_start || !valid_tile_list(g.turn_start.rack) || !valid_tile_table(g.turn_start.table) ||
        typeof g.initial_done !== 'boolean' || typeof g.over !== 'boolean' ||
        typeof g.won !== 'boolean' ||
        (g.win_by !== null && g.win_by !== 'rack' && g.win_by !== 'points') ||
        (g.winner !== null && typeof g.winner !== 'string') ||
        !Number.isInteger(g.game_id) || g.game_id < 0 ||
        (g.ai_round_pending !== undefined && typeof g.ai_round_pending !== 'boolean') ||
        !valid_id_list(g.last_played) ||
        !valid_id_list(g.last_moved) ||
        !Array.isArray(g.opponents) || !Array.isArray(g.history)) {
        return false;
    }
    var i;
    for (i = 0; i < g.opponents.length; i++) {
        var o = g.opponents[i];
        if (!o || typeof o.name !== 'string' || !valid_tile_list(o.rack) ||
            typeof o.initial_done !== 'boolean') {
            return false;
        }
    }
    for (i = 0; i < g.history.length; i++) {
        var h = g.history[i];
        if (!h || (h.type !== 'play' && h.type !== 'draw') || !valid_tile_list(h.tiles) ||
            !Number.isInteger(h.points) || h.points < 0 ||
            !Number.isInteger(h.turn) || h.turn < 1 ||
            (h.player !== undefined && typeof h.player !== 'string')) {
            return false;
        }
    }
    // every tile in play (pool + racks + table) must be unique; turn_start
    // entries are matched to these same live objects below
    var seen = {};
    var live_by_id = {};
    var max_id = 0;
    function scan(tiles) {
        for (var k = 0; k < tiles.length; k++) {
            if (seen[tiles[k].id]) {
                return false;
            }
            seen[tiles[k].id] = true;
            live_by_id[tiles[k].id] = tiles[k];
            if (tiles[k].id > max_id) {
                max_id = tiles[k].id;
            }
        }
        return true;
    }
    if (!scan(g.pool) || !scan(g.rack)) {
        return false;
    }
    for (i = 0; i < g.table.length; i++) {
        if (!scan(g.table[i])) {
            return false;
        }
    }
    for (i = 0; i < g.opponents.length; i++) {
        if (!scan(g.opponents[i].rack)) {
            return false;
        }
    }
    var start_seen = {};
    function canonical_tiles(tiles) {
        var canonical = [];
        for (var k = 0; k < tiles.length; k++) {
            var id = tiles[k].id;
            if (start_seen[id] || !live_by_id[id]) {
                return null;
            }
            start_seen[id] = true;
            canonical.push(live_by_id[id]);
        }
        return canonical;
    }
    var start_rack = canonical_tiles(g.turn_start.rack);
    if (!start_rack) {
        return false;
    }
    var start_table = [];
    for (i = 0; i < g.turn_start.table.length; i++) {
        var start_meld = canonical_tiles(g.turn_start.table[i]);
        if (!start_meld) {
            return false;
        }
        start_table.push(start_meld);
    }
    // settings: fall back to the defaults for anything unknown
    var s = data.settings || {};
    settings.mode = (s.mode === 'ai' || s.mode === 'training') ? s.mode : 'training';
    settings.allow_hint = typeof s.allow_hint === 'boolean' ? s.allow_hint : true;
    settings.allow_auto = typeof s.allow_auto === 'boolean' ? s.allow_auto : true;
    settings.include_jokers = typeof s.include_jokers === 'boolean' ? s.include_jokers : true;
    settings.ai_opponents = Number.isInteger(s.ai_opponents) ?
        Math.min(3, Math.max(1, s.ai_opponents)) : 2;
    settings.ai_difficulty = ['easy', 'normal', 'hard'].indexOf(s.ai_difficulty) !== -1 ?
        s.ai_difficulty : 'normal';
    if (Number.isInteger(data.counter) && data.counter >= 0) {
        game_counter = data.counter;
    }
    set_next_tile_id(max_id + 1); // no future tile may reuse a restored id
    state = {
        pool: g.pool,
        rack: g.rack,
        table: g.table,
        initial_done: g.initial_done,
        turn_start: { rack: start_rack, table: start_table },
        over: g.over,
        won: g.won,
        win_by: g.win_by,
        winner: g.winner,
        opponents: g.opponents.map(function(opp) {
            return { name: opp.name, rack: opp.rack, initial_done: opp.initial_done, thinking: false };
        }),
        game_id: g.game_id,
        history: g.history,
        move_stack: [],
        // filter to ids that reference a live tile (defensive: a stale id is
        // dropped rather than rejecting the whole save) and clone the arrays
        last_played: Array.isArray(g.last_played) ?
            g.last_played.filter(function(id) { return !!live_by_id[id]; }) : [],
        moved_pending: [],
        last_moved: Array.isArray(g.last_moved) ?
            g.last_moved.filter(function(id) { return !!live_by_id[id]; }) : [],
        ai_round_pending: g.ai_round_pending === true
    };
    selected = [];
    // a payload can capture a pending (unvalidated) position: seed one undo
    // snapshot of the turn_start baseline so « Annuler le coup » can revert
    // the loaded moves (collapsed to a single full-turn undo — the per-move
    // history is not serialized). Without it undo and draw would both be
    // disabled on an invalid loaded position, with no escape.
    seed_loaded_pending_undo();
    return true;
}
