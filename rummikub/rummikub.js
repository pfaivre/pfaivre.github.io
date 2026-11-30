/**
 * Rummikub (mode solo) by pfaivre
 *
 * You play alone against the draw pile: lay down melds (runs of the same
 * color or sets of the same number, 3 tiles minimum) from your rack onto
 * the table, rearrange the table as you like, and win by emptying your
 * rack. The first meld you lay must be worth at least 30 points (a joker
 * is worth 30). If you cannot play, draw a tile — drawing ends your turn.
 *
 * The rules engine (everything above the UI section) is pure and runs
 * without a DOM, so it can be unit-tested headlessly.
 */

/* ---------- Rules engine ---------- */

var COLORS = ['noir', 'rouge', 'bleu', 'orange'];
var MIN_MELD = 3;
var INITIAL_MIN_POINTS = 30;
var RACK_SIZE = 14;
var JOKER_POINTS = 30;
// Hint search mode: 'any' returns the first valid move found, 'best' the
// move playing the most rack tiles (tie-break: most points). The hint
// button uses 'best' (training mode); the toggle can later back an AI
// difficulty level.
var hint_mode = 'best';

// Game settings, chosen in the new-game pop-up. include_jokers shrinks the
// pool to 104 tiles; allow_hint / allow_auto disable the two helper buttons.
var settings = {
    mode: 'training',
    allow_hint: true,
    allow_auto: true,
    include_jokers: true
};

var next_tile_id = 1;

function make_tile(color, number) {
    // color: index into COLORS, or 'joker'; joker tiles have number 0
    return { id: next_tile_id++, color: color, number: number };
}

function build_pool() {
    var pool = [];
    for (var copy = 0; copy < 2; copy++) {
        for (var c = 0; c < COLORS.length; c++) {
            for (var n = 1; n <= 13; n++) {
                pool.push(make_tile(c, n));
            }
        }
    }
    if (settings.include_jokers) {
        pool.push(make_tile('joker', 0));
        pool.push(make_tile('joker', 0));
    }
    return pool; // 106 tiles, or 104 without jokers
}

function shuffle(array) {
    for (var i = array.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = array[i];
        array[i] = array[j];
        array[j] = tmp;
    }
    return array;
}

function tile_points(tile) {
    return tile.color === 'joker' ? JOKER_POINTS : tile.number;
}

function tile_label(tile) {
    return tile.color === 'joker' ? 'J' : String(tile.number);
}

// A run: every non-joker tile has the same color, their numbers are
// distinct, and together with the jokers they form a consecutive sequence
// within 1..13. With span = max - min + 1 over the non-jokers and
// L = tiles.length, that is possible iff span <= L and the jokers left
// after filling the internal gaps can extend the sequence at both ends
// without leaving 1..13.
function is_valid_run(tiles) {
    var color = null;
    var min = 14;
    var max = 0;
    var seen = {};
    for (var i = 0; i < tiles.length; i++) {
        var t = tiles[i];
        if (t.color === 'joker') {
            continue;
        }
        if (color === null) {
            color = t.color;
        } else if (t.color !== color) {
            return false;
        }
        if (seen[t.number]) {
            return false; // duplicate number in a run
        }
        seen[t.number] = true;
        if (t.number < min) { min = t.number; }
        if (t.number > max) { max = t.number; }
    }
    if (color === null) {
        return false; // only jokers: not a run
    }
    var span = max - min + 1;
    var length = tiles.length;
    return span <= length && (min - 1) + (13 - max) >= length - span;
}

// A set: every non-joker tile has the same number, all colors are
// distinct (jokers take the missing colors), 3 or 4 tiles (only 4 colors).
function is_valid_set(tiles) {
    if (tiles.length < MIN_MELD || tiles.length > COLORS.length) {
        return false;
    }
    var number = null;
    var seen = {};
    for (var i = 0; i < tiles.length; i++) {
        var t = tiles[i];
        if (t.color === 'joker') {
            continue;
        }
        if (number === null) {
            number = t.number;
        } else if (t.number !== number) {
            return false;
        }
        if (seen[t.color]) {
            return false; // duplicate color in a set
        }
        seen[t.color] = true;
    }
    return number !== null; // only jokers: not a set
}

function is_valid_meld(tiles) {
    return tiles.length >= MIN_MELD && (is_valid_run(tiles) || is_valid_set(tiles));
}

// Display helpers: classify a meld and extract its sort key. A meld that
// is both a valid set and a valid run (only possible with jokers) is
// treated as a set.
function meld_set_value(tiles) {
    for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].color !== 'joker') {
            return tiles[i].number;
        }
    }
    return 0;
}

function meld_run_color(tiles) {
    for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].color !== 'joker') {
            return tiles[i].color;
        }
    }
    return 0;
}

function meld_run_min(tiles) {
    var min = 14;
    for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].color !== 'joker' && tiles[i].number < min) {
            min = tiles[i].number;
        }
    }
    return min;
}

// The color shared by every non-joker tile of a meld, or null when the meld
// mixes colors or has no numbered tile. Used for display: a single-color
// group goes in that color's row even when it is not a contiguous run yet.
function meld_single_color(tiles) {
    var color = null;
    for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].color === 'joker') {
            continue;
        }
        if (color === null) {
            color = tiles[i].color;
        } else if (tiles[i].color !== color) {
            return null;
        }
    }
    return color;
}

// Checks every meld on the table. Returns { ok: true } or
// { ok: false, meld: index, reason: '...' } in French for the UI.
function validate_table(table) {
    for (var i = 0; i < table.length; i++) {
        if (!is_valid_meld(table[i])) {
            return { ok: false, meld: i, reason: 'Groupe ' + (i + 1) + ' invalide : il faut une suite de 3+ tuiles de même couleur ou un brelan/quadruple de même numéro et de couleurs différentes.' };
        }
    }
    return { ok: true };
}

/* ---------- Game state ---------- */

var state = null;
var selected = []; // selected tiles (UI only)

function snapshot() {
    return {
        rack: state.rack.slice(),
        table: state.table.map(function(meld) { return meld.slice(); })
    };
}

function new_game() {
    var pool = shuffle(build_pool());
    state = {
        pool: pool.slice(RACK_SIZE),
        rack: pool.slice(0, RACK_SIZE),
        table: [],
        initial_done: false,
        turn_start: null,
        over: false,
        won: false,
        history: []
    };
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
            break; // no room left within 1..13 (cannot happen for a valid run)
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
        state.over = true;
        state.won = false;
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

// Verifies a hint plan by applying it for real, then reverting in place
// (same rack/table/meld objects, so plans built earlier still reference
// valid melds afterwards). The repairs computed in donors_repair are checked
// independently against one shared `eff`, but they interact when applied:
// two repairs can pull different tiles from the same meld (leaving it with
// two tiles), move the same tile twice, or move a tile into a meld that a
// later split replaces. So every plan is accepted only if the simulated
// result is a valid table holding exactly the same tiles, with no turn-start
// table tile removed.
function plan_is_safe(plan) {
    var rack_backup = state.rack.slice();
    var table_backup = state.table.map(function(m) { return m.slice(); });
    var meld_arrays = state.table.slice();
    var sel_backup = selected.slice();
    for (var i = 0; i < plan.length; i++) {
        apply_plan_step(plan[i]);
    }
    var before_ids = [];
    rack_backup.forEach(function(t) { before_ids.push(t.id); });
    table_backup.forEach(function(m) { m.forEach(function(t) { before_ids.push(t.id); }); });
    var after_ids = [];
    state.rack.forEach(function(t) { after_ids.push(t.id); });
    state.table.forEach(function(m) { m.forEach(function(t) { after_ids.push(t.id); }); });
    before_ids.sort(function(a, b) { return a < b ? -1 : a > b ? 1 : 0; });
    after_ids.sort(function(a, b) { return a < b ? -1 : a > b ? 1 : 0; });
    var same_tiles = before_ids.length === after_ids.length;
    for (var s = 0; same_tiles && s < before_ids.length; s++) {
        if (before_ids[s] !== after_ids[s]) {
            same_tiles = false;
        }
    }
    var ok = same_tiles && validate_table(state.table).ok && table_tiles_removed().length === 0;
    state.rack.length = 0;
    rack_backup.forEach(function(t) { state.rack.push(t); });
    state.table.length = 0;
    meld_arrays.forEach(function(m) { state.table.push(m); });
    for (var k = 0; k < meld_arrays.length; k++) {
        meld_arrays[k].length = 0;
        table_backup[k].forEach(function(t) { meld_arrays[k].push(t); });
    }
    selected.length = 0;
    sel_backup.forEach(function(t) { selected.push(t); });
    return ok;
}

// Finds a playable move, for the hint button. Returns null, or
// { tiles: [rack tiles to play], meld: target table meld or null, kind:
//   'extend' | 'new' | 'reorg', points: number }.
// mode: 'any' returns the first valid move found, 'best' (the hint_mode
// default) the move playing the most rack tiles, tie-broken by points.
// Strategy:
//  1. extend an existing table meld with one rack tile
//  2. a brand new meld made of rack tiles only
//  3. reorganize: build a new meld from rack tiles plus table tile(s)
//     taken from meld(s) that stay valid without them
// Before the initial meld is done, only rack-only melds worth at least
// INITIAL_MIN_POINTS are legal, so steps 1 and 3 are skipped.
function find_hint(mode) {
    mode = mode || hint_mode;
    if (!state || state.over) {
        return null;
    }
    var rack = state.rack;
    var i, j;
    var candidates = []; // used in 'best' mode
    // Points already played (pending) this turn; before the initial meld is
    // done, the 30-point rule can be reached partly with those pending tiles.
    var pending_points = 0;
    if (!state.initial_done) {
        tiles_played_this_turn().forEach(function(t) { pending_points += tile_points(t); });
    }
    var initial_ok = state.initial_done || pending_points >= INITIAL_MIN_POINTS;

    // Best candidate by (most rack tiles, most points) whose plan is safe:
    // plans are verified by simulation, in preference order, so that
    // typically only the top candidate has to be simulated.
    function pick_best() {
        var sorted = candidates.slice().sort(function(a, b) {
            return (b.tiles.length - a.tiles.length) || (b.points - a.points);
        });
        for (var c = 0; c < sorted.length; c++) {
            if (plan_is_safe(sorted[c].plan)) {
                return sorted[c];
            }
        }
        return null;
    }

    if (initial_ok) {
        for (i = 0; i < state.table.length; i++) {
            for (j = 0; j < rack.length; j++) {
                if (is_valid_meld(state.table[i].concat([rack[j]]))) {
                    var c1 = { tiles: [rack[j]], meld: state.table[i], kind: 'extend', points: tile_points(rack[j]),
                        plan: [{ op: 'move', tiles: [rack[j]], meld: state.table[i] }] };
                    if (mode === 'any') {
                        if (plan_is_safe(c1.plan)) {
                            return c1;
                        }
                    } else {
                        candidates.push(c1);
                    }
                }
            }
        }
    }

    // entries: [{ tile, from_rack, meld, pos }]; meld/pos identify the donor
    // meld for table tiles (-1 for rack tiles)
    function build_pools(entries) {
        var pools = [];
        var jokers = [];
        var by_number = {};
        var by_color = {};
        entries.forEach(function(e) {
            if (e.tile.color === 'joker') {
                jokers.push(e);
                return;
            }
            (by_number[e.tile.number] = by_number[e.tile.number] || []).push(e);
            (by_color[e.tile.color] = by_color[e.tile.color] || []).push(e);
        });
        var v, c;
        for (v = 1; v <= 13; v++) {
            if (by_number[v]) {
                pools.push(by_number[v].concat(jokers));
            }
        }
        for (c = 0; c < COLORS.length; c++) {
            if (by_color[c]) {
                pools.push(by_color[c].concat(jokers));
            }
        }
        return pools;
    }

    function rack_entries() {
        return rack.map(function(t) { return { tile: t, from_rack: true, meld: -1, pos: -1 }; });
    }

    // Calls cb(subset) for every subset of `entries` of size MIN_MELD..4,
    // smallest sizes first.
    function each_subset(entries, cb) {
        var m = entries.length;
        var cur = [];
        function rec(start, depth, target) {
            if (depth === target) {
                cb(cur.slice());
                return;
            }
            for (var x = start; x <= m - (target - depth); x++) {
                cur.push(entries[x]);
                rec(x + 1, depth + 1, target);
                cur.pop();
            }
        }
        rec(0, 0, MIN_MELD);
        rec(0, 0, MIN_MELD + 1);
    }

    function subset_points(subset) {
        var pts = 0;
        for (var s = 0; s < subset.length; s++) {
            pts += tile_points(subset[s].tile);
        }
        return pts;
    }

    function subset_tiles(subset) {
        return subset.map(function(e) { return e.tile; });
    }

    // 2. a brand new meld made of rack tiles only
    var found = null;
    build_pools(rack_entries()).forEach(function(pool) {
        if (found) {
            return;
        }
        each_subset(pool, function(subset) {
            if (found) {
                return;
            }
            if (!is_valid_meld(subset_tiles(subset))) {
                return;
            }
            var points = subset_points(subset);
            if (!state.initial_done && pending_points + points < INITIAL_MIN_POINTS) {
                return;
            }
            var c = { tiles: subset_tiles(subset), meld: null, kind: 'new', points: points,
                plan: [{ op: 'create', tiles: subset_tiles(subset) }] };
            if (mode === 'any') {
                if (plan_is_safe(c.plan)) {
                    found = c;
                }
            } else {
                candidates.push(c);
            }
        });
    });
    if (found) {
        return found;
    }

    if (!initial_ok) {
        return mode === 'any' ? null : pick_best();
    }

    // the rest of a meld after removing donor tiles at `positions` must stay
    // a valid meld (or be empty, i.e. the meld disappears)
    // Returns a partition of `tiles` into two valid melds (a severed run
    // split in two), or null.
    function split_parts(tiles) {
        var n = tiles.length;
        for (var mask = 1; mask < (1 << n) - 1; mask++) {
            var p1 = [];
            var p2 = [];
            for (var b = 0; b < n; b++) {
                if (mask & (1 << b)) {
                    p1.push(tiles[b]);
                } else {
                    p2.push(tiles[b]);
                }
            }
            if (is_valid_meld(p1) && is_valid_meld(p2)) {
                return [p1, p2];
            }
        }
        return null;
    }

    // A donor meld must stay valid without its taken tiles. If the rest is
    // invalid, three repairs are attempted:
    //  - move a single remaining tile of the rest into another existing meld
    //    (e.g. take the 5 out of the run 4-5-6-7-8 and move the 4 into a set
    //    of 4s, leaving the valid run 6-7-8);
    //  - pull a single tile from another meld into the rest (e.g. to free a
    //    joker from a set {1 red, J, 1 orange}, move a 1 of another color
    //    from a full set of 1s into it);
    //  - split the rest into two valid melds, optionally after adding one
    //    rack tile to it (e.g. sever the blue run 4-5-J-7-8-9-10 at the
    //    joker and split 3-4-5 / 7-8-9-10 using a rack 3 blue).
    // Returns { actions: [...plan steps...], rack: [rack tiles used] } or
    // null if the rest cannot be repaired. `eff` is the effective table:
    // eff[k] is meld k without its donor tiles (they leave with the new
    // meld), so repair checks account for donors already being gone.
    function rest_repair(meld_index, rest, eff, subset_rack_ids) {
        if (rest.length === 0 || is_valid_meld(rest)) {
            return { actions: [], rack: [] };
        }
        var x, k, p, r;
        for (x = 0; x < rest.length; x++) {
            var rest2 = rest.slice(0, x).concat(rest.slice(x + 1));
            if (rest2.length > 0 && !is_valid_meld(rest2)) {
                continue;
            }
            for (k = 0; k < eff.length; k++) {
                if (k === meld_index) {
                    continue;
                }
                if (is_valid_meld(eff[k].concat([rest[x]]))) {
                    return { actions: [{ op: 'move', tiles: [rest[x]], meld: state.table[k] }], rack: [] };
                }
            }
        }
        // pull-in repair: bring one tile from another meld into the rest
        for (k = 0; k < eff.length; k++) {
            if (k === meld_index) {
                continue;
            }
            for (p = 0; p < eff[k].length; p++) {
                var donor2 = eff[k].slice(0, p).concat(eff[k].slice(p + 1));
                if (donor2.length > 0 && !is_valid_meld(donor2)) {
                    continue;
                }
                if (is_valid_meld(rest.concat([eff[k][p]]))) {
                    return { actions: [{ op: 'move', tiles: [eff[k][p]], meld: state.table[meld_index] }], rack: [] };
                }
            }
        }
        var parts = split_parts(rest);
        if (parts) {
            return { actions: [{ op: 'split', meld: state.table[meld_index], parts: parts }], rack: [] };
        }
        for (r = 0; r < rack.length; r++) {
            if (subset_rack_ids[rack[r].id]) {
                continue; // already part of the new meld
            }
            parts = split_parts(rest.concat([rack[r]]));
            if (parts) {
                return { actions: [{ op: 'split', meld: state.table[meld_index], parts: parts, extra: rack[r] }], rack: [rack[r]] };
            }
        }
        return null;
    }

    // Every donor meld involved in `subset` must stay valid without its
    // tiles, possibly after a repair. Returns the plan steps for the repairs
    // plus the rack tiles used by them, or null if not possible.
    function donors_repair(subset) {
        var by_meld = {};
        var rack_ids = {};
        subset.forEach(function(e) {
            if (e.from_rack) {
                rack_ids[e.tile.id] = true;
                return;
            }
            (by_meld[e.meld] = by_meld[e.meld] || []).push(e.pos);
        });
        // effective melds: donor tiles removed
        var eff = state.table.map(function(meld, k) {
            var positions = by_meld[k] || [];
            return meld.filter(function(t, p) { return positions.indexOf(p) === -1; });
        });
        var actions = [];
        var rack_used = [];
        for (var mi in by_meld) {
            var rep = rest_repair(Number(mi), eff[Number(mi)], eff, rack_ids);
            if (rep === null) {
                return null;
            }
            actions = actions.concat(rep.actions);
            rack_used = rack_used.concat(rep.rack);
        }
        // apply splits after moves into melds
        actions.sort(function(a, b) { return (a.op === 'split' ? 1 : 0) - (b.op === 'split' ? 1 : 0); });
        return { actions: actions, rack: rack_used };
    }

    // 3. reorganize: a NEW meld built from rack tiles plus table tile(s) taken from
    //     meld(s) that stay valid without them — e.g. 11-12 from the rack
    //     plus a 13 taken from a set of 13s, 2+J taken from a run to form a
    //     set with a rack 2, or a rack 6 plus a 6 and a joker taken from two
    //     different melds
    var entries = rack_entries();
    state.table.forEach(function(meld, mi) {
        meld.forEach(function(t, ti) {
            entries.push({ tile: t, from_rack: false, meld: mi, pos: ti });
        });
    });
    var pools = build_pools(entries);
    for (var pi = 0; pi < pools.length; pi++) {
        var found3 = null;
        each_subset(pools[pi], function(subset) {
            if (found3) {
                return;
            }
            var rack_tiles = subset.filter(function(e) { return e.from_rack; });
            if (rack_tiles.length === 0) {
                return; // must play at least one rack tile
            }
            var donors = subset.filter(function(e) { return !e.from_rack; });
            if (donors.length === 0) {
                return; // rack-only meld: already covered by step 2
            }
            if (!is_valid_meld(subset_tiles(subset))) {
                return;
            }
            var repair = donors_repair(subset);
            if (repair === null) {
                return;
            }
            var donor = donors[0];
            var played = rack_tiles.map(function(e) { return e.tile; }).concat(repair.rack);
            var c = {
                tiles: played,
                meld: state.table[donor.meld],
                kind: 'reorg',
                points: subset_points(rack_tiles) + subset_points(repair.rack.map(function(t) { return { tile: t }; })),
                plan: [{ op: 'create', tiles: subset_tiles(subset) }].concat(repair.actions)
            };
            if (mode === 'any') {
                if (plan_is_safe(c.plan)) {
                    found3 = c;
                }
            } else {
                candidates.push(c);
            }
        });
        if (found3) {
            return found3;
        }
    }
    return mode === 'any' ? null : pick_best();
}

/* ---------- UI ---------- */

var COLOR_HEX = ['#3a3a3a', '#c0392b', '#2e6da4', '#d68910']; // noir, rouge, bleu, orange

function tile_color_hex(tile) {
    return tile.color === 'joker' ? '#7d3c98' : COLOR_HEX[tile.color];
}

function is_selected(tile) {
    return selected.indexOf(tile) !== -1;
}

// One DOM element per tile, kept across renders so tile movements can be
// animated (FLIP: measure before, animate the delta after).
var tile_elements = {};
var tile_by_id = {};
// history length seen at the last render, to detect newly added entries
var last_history_length = 0;
// current hint (result of find_hint), highlighted until the next action
var hint = null;
// true while the auto-play button is animating a move
var auto_playing = false;
// when true (auto-play only), melds are not re-sorted as tiles join them,
// so each tile visibly lands where it is dropped; melds are normalized once
// at the end of the animation
var defer_normalize = false;

function make_tile_element(tile) {
    var el = tile_elements[tile.id];
    if (!el) {
        el = document.createElement('div');
        el.tileId = tile.id;
        el.addEventListener('click', function() { on_tile_click(tile); });
        el.addEventListener('pointerdown', function(event) { on_tile_pointer_down(event, tile); });
        tile_elements[tile.id] = el;
        tile_by_id[tile.id] = tile;
    }
    el.className = 'tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]) +
        (is_selected(tile) ? ' selected' : '') +
        (hint && hint.tiles.indexOf(tile) !== -1 ? ' hint' : '');
    el.style.color = tile.color === 'joker' ? '#7d3c98' : COLOR_HEX[tile.color];
    el.textContent = tile_label(tile);
    el.title = tile.color === 'joker' ? 'Joker (30 points)' :
        tile_label(tile) + ' ' + COLORS[tile.color];
    return el;
}

function animations_enabled() {
    return typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' &&
        typeof window !== 'undefined' && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

// Records the current on-screen position of every tile element
function capture_tile_positions() {
    var rects = {};
    var tiles = document.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
        rects[tiles[i].tileId] = tiles[i].getBoundingClientRect();
    }
    return rects;
}

// After a re-render, animates each tile from its previous position to its
// new one; tiles that just appeared (e.g. drawn) fade in.
function animate_tile_movements(old_rects) {
    var tiles = document.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
        var el = tiles[i];
        var old = old_rects[el.tileId];
        if (!old) {
            el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
            continue;
        }
        var rect = el.getBoundingClientRect();
        var dx = old.left - rect.left;
        var dy = old.top - rect.top;
        if (dx !== 0 || dy !== 0) {
            el.animate(
                [{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'translate(0px, 0px)' }],
                { duration: 200, easing: 'ease-out' }
            );
        }
    }
}

// Click rules:
//  - empty selection: select the tile
//  - tile already selected: deselect it
//  - tile in the rack: add it to the selection (multi-select)
//  - tile on the table: move the current selection just before it
function on_tile_click(tile) {
    if (auto_playing) {
        return;
    }
    hint = null;
    if (suppress_next_click) {
        // the click that follows a drag-and-drop must not act as a click
        suppress_next_click = false;
        return;
    }
    if (state.over) {
        return;
    }
    if (is_selected(tile)) {
        selected.splice(selected.indexOf(tile), 1);
    } else if (selected.length === 0) {
        selected.push(tile);
    } else if (container_of(tile).zone === 'rack') {
        selected.push(tile);
    } else {
        move_tiles_to_meld(selected.slice(), state.table[container_of(tile).meld], tile);
    }
    render();
}

function on_rack_background_click() {
    if (selected.length > 0 && !state.over) {
        move_tiles_to_rack(selected.slice());
        render();
    }
}

function on_meld_background_click(meld_index) {
    if (selected.length > 0 && !state.over) {
        move_tiles_to_meld(selected.slice(), state.table[meld_index], null);
        render();
    }
}

// Meld wrapper elements by table index, rebuilt on each render; used to
// highlight the offending meld when a turn is rejected.
var meld_elements = {};

function make_meld_element(meld, meld_index) {
    var el = document.createElement('div');
    el.className = 'meld' + (hint && hint.meld === meld ? ' hint-target' : '');
    el.meldIndex = meld_index;
    meld_elements[meld_index] = el;
    el.addEventListener('click', function(event) {
        if (event.target === el) {
            on_meld_background_click(meld_index);
        }
    });
    meld.forEach(function(tile) {
        el.appendChild(make_tile_element(tile));
    });
    return el;
}

// Table display: sets first (sorted by value), then one row per color with
// every single-color group (runs, but also non-contiguous groups still being
// built), and any other undetermined melds at the end of the sets row.
// Several melds share a row; a meld never breaks across rows (see .meld {
// flex-wrap: nowrap }). This only affects the display order; the game state
// is untouched.
function render_table() {
    var table_el = document.getElementById('table');
    table_el.innerHTML = '';

    if (state.table.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'table-empty';
        empty.textContent = 'La table est vide : posez vos groupes ici.';
        table_el.appendChild(empty);
        return;
    }

    var sets = [];
    var runs_by_color = [[], [], [], []];
    var others = [];
    state.table.forEach(function(meld, meld_index) {
        var info = { meld: meld, index: meld_index };
        if (is_valid_set(meld)) {
            info.value = meld_set_value(meld);
            sets.push(info);
        } else {
            // single-color group (jokers allowed): shown in that color's row
            // even when not a contiguous/valid run yet, so it stays in place
            // while being built instead of jumping between rows
            var color = meld_single_color(meld);
            if (color !== null) {
                info.color = color;
                info.min = meld_run_min(meld);
                runs_by_color[color].push(info);
            } else {
                others.push(info);
            }
        }
    });

    sets.sort(function(a, b) { return a.value - b.value; });

    function append_row(infos, row_class) {
        if (infos.length === 0) {
            return;
        }
        var row = document.createElement('div');
        row.className = 'table-row' + (row_class ? ' ' + row_class : '');
        infos.forEach(function(info) {
            row.appendChild(make_meld_element(info.meld, info.index));
        });
        table_el.appendChild(row);
    }

    // Undetermined melds (e.g. a group still being built) are shown at the
    // end of the sets row rather than in a separate bottom row, so they stay
    // in the first row and don't jump between rows as they become valid.
    append_row(sets.concat(others), 'sets-row');
    for (var c = 0; c < COLORS.length; c++) {
        runs_by_color[c].sort(function(a, b) {
            return a.min - b.min || a.meld.length - b.meld.length;
        });
        append_row(runs_by_color[c], 'run-row run-color-' + COLORS[c]);
    }
}

function render() {
    var old_rects = animations_enabled() ? capture_tile_positions() : null;

    render_table();

    // Rack display: two rows, two colors by row (noir+rouge, then
    // bleu+orange), tiles sorted by value inside each color, jokers last.
    // This only affects the display order; the game state is untouched.
    var groups = [[], [], [], [], []]; // 4 colors + jokers
    state.rack.forEach(function(tile) {
        groups[tile.color === 'joker' ? 4 : tile.color].push(tile);
    });
    groups.forEach(function(group) {
        group.sort(function(a, b) { return a.number - b.number; });
    });
    var rack_el = document.getElementById('rack');
    rack_el.innerHTML = '';
    [[groups[0], groups[1]], [groups[2], groups[3], groups[4]]].forEach(function(row_groups) {
        var row = document.createElement('div');
        row.className = 'rack-row';
        row.addEventListener('click', function(event) {
            if (event.target === row) {
                on_rack_background_click();
            }
        });
        var first_in_row = true;
        row_groups.forEach(function(group) {
            var prev_in_group = null;
            group.forEach(function(tile) {
                var el = make_tile_element(tile);
                if (first_in_row) {
                    first_in_row = false;
                } else if (prev_in_group === null) {
                    // first tile of a new color group on this row
                    el.classList.add('group-start');
                } else if (tile.number !== prev_in_group.number + 1) {
                    el.classList.add('gap-start');
                }
                prev_in_group = tile;
                row.appendChild(el);
            });
        });
        rack_el.appendChild(row);
    });

    var history_el = document.getElementById('history');
    var history_grew = state.history.length > last_history_length;
    history_el.innerHTML = '';
    if (state.history.length === 0) {
        var empty_h = document.createElement('div');
        empty_h.className = 'history-empty';
        empty_h.textContent = 'Aucun tour joué pour le moment.';
        history_el.appendChild(empty_h);
    } else {
        // newest first
        for (var h = state.history.length - 1; h >= 0; h--) {
            var entry = state.history[h];
            var row = document.createElement('div');
            row.className = 'history-entry' + (entry.type === 'draw' ? ' draw' : '');
            var label = document.createElement('span');
            label.className = 'history-turn';
            label.textContent = 'Tour ' + entry.turn + (entry.type === 'draw' ? ' — pioché' : ' — posé');
            row.appendChild(label);
            var minis = document.createElement('div');
            minis.className = 'history-tiles';
            entry.tiles.forEach(function(tile) {
                var mini = document.createElement('span');
                mini.className = 'mini-tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]);
                mini.style.color = tile.color === 'joker' ? '#7d3c98' : COLOR_HEX[tile.color];
                mini.textContent = tile_label(tile);
                mini.title = tile_full_label(tile);
                minis.appendChild(mini);
            });
            row.appendChild(minis);
            if (entry.type === 'play') {
                var pts = document.createElement('span');
                pts.className = 'history-points';
                pts.textContent = entry.points + ' points';
                row.appendChild(pts);
            }
            history_el.appendChild(row);
        }
        if (history_grew && history_el.firstChild) {
            // animate the newest entry (first row, newest first)
            history_el.firstChild.classList.add('history-new');
        }
    }
    last_history_length = state.history.length;

    document.getElementById('pool-count').textContent = String(state.pool.length);

    var initial_label = document.getElementById('initial-label');
    initial_label.textContent = state.initial_done ?
        'Première pose effectuée.' :
        'Première pose : au moins ' + INITIAL_MIN_POINTS + ' points.';

    document.getElementById('btn-new-meld').disabled = selected.length === 0 || state.over || auto_playing;
    document.getElementById('btn-undo').disabled = state.over || auto_playing || !has_pending_changes();
    document.getElementById('btn-validate').disabled = state.over || auto_playing || !has_pending_changes();
    // drawing is not allowed while there are unvalidated changes: the
    // player must validate or explicitly undo the turn first
    document.getElementById('btn-draw').disabled = state.over || auto_playing || has_pending_changes();
    document.getElementById('btn-draw').textContent = state.pool.length === 0 ? 'Fin de partie' : 'Piocher';
    document.getElementById('btn-hint').disabled = state.over || auto_playing || !settings.allow_hint;
    document.getElementById('btn-auto').disabled = state.over || auto_playing || !settings.allow_auto;
    // a helper disallowed in the settings is hidden entirely, so the toggle's
    // effect is unmistakable (when allowed, the button is only disabled by
    // game state, e.g. mid-autoplay)
    document.getElementById('btn-hint').classList.toggle('hidden', !settings.allow_hint);
    document.getElementById('btn-auto').classList.toggle('hidden', !settings.allow_auto);
    document.getElementById('pool-note').textContent = settings.include_jokers ? '' : ' · sans jokers';

    var status = document.getElementById('status');
    if (state.over) {
        status.textContent = state.won ?
            'Gagné ! Vous avez vidé votre rack.' :
            'Partie terminée : la pioche est vide, il reste ' + state.rack.length + ' tuile' + (state.rack.length > 1 ? 's' : '') + ' dans votre rack.';
        status.className = state.won ? 'won' : 'lost';
    } else if (status_override) {
        status.textContent = status_override.message;
        status.className = status_override.cls;
    } else {
        status.textContent = '';
        status.className = '';
    }

    if (old_rects) {
        animate_tile_movements(old_rects);
    }
}

// Transient status message that survives re-renders (render() would
// otherwise clear it); cleared by the next action or successful turn.
var status_override = null;

function set_status(message, cls) {
    status_override = message ? { message: message, cls: cls || '' } : null;
}

// Horizontal shake, used to flag an invalid meld or message
function shake_element(el) {
    el.animate([
        { transform: 'translateX(0)' },
        { transform: 'translateX(-6px)' },
        { transform: 'translateX(6px)' },
        { transform: 'translateX(-4px)' },
        { transform: 'translateX(4px)' },
        { transform: 'translateX(0)' }
    ], { duration: 300, easing: 'ease-out' });
}

// End-of-turn feedback: on success the table pulses green and the tiles do
// a small wave bounce (bigger when the game is won); on failure the invalid
// meld and the status message shake.
function animate_turn_feedback(result) {
    if (!animations_enabled()) {
        return;
    }
    if (result.ok) {
        var table = document.getElementById('table');
        table.animate([
            { boxShadow: '0 0 0 5px rgba(63, 166, 74, 1), 0 0 24px 4px rgba(63, 166, 74, 0.55)' },
            { boxShadow: '0 0 0 0 rgba(63, 166, 74, 0), 0 0 0 0 rgba(63, 166, 74, 0)' }
        ], { duration: result.won ? 1400 : 800, easing: 'ease-out' });
        var tiles = document.querySelectorAll('.tile');
        for (var i = 0; i < tiles.length; i++) {
            tiles[i].animate([
                { transform: 'scale(1)' },
                { transform: 'scale(' + (result.won ? 1.22 : 1.12) + ')' },
                { transform: 'scale(1)' }
            ], { duration: 380, delay: Math.min(i * 12, 600), easing: 'ease-out' });
        }
    } else {
        if (typeof result.meld === 'number' && meld_elements[result.meld]) {
            shake_element(meld_elements[result.meld]);
        }
        shake_element(document.getElementById('status'));
    }
}

function on_validate() {
    hint = null;
    var result = validate_turn();
    set_status(result.ok ? null : result.reason, result.ok ? '' : 'error');
    render();
    animate_turn_feedback(result);
}

function hint_message(h) {
    var labels = h.tiles.map(tile_full_label).join(', ');
    var where = h.kind === 'extend' ? ' sur un groupe de la table' :
        h.kind === 'reorg' ? ' en réorganisant la table' : ' dans un nouveau groupe';
    return 'Indice : ' + labels + where + '.';
}

function on_hint() {
    if (state.over || !settings.allow_hint) {
        return;
    }
    hint = find_hint();
    if (has_pending_changes() && can_validate_now().ok) {
        // The pending placement is valid: keep suggesting the best
        // additional move for this same turn, and remind to validate.
        if (hint) {
            set_status(hint_message(hint) + ' Puis validez le tour.', 'hint');
        } else {
            set_status('Votre pose est valide : validez le tour.', 'hint');
        }
    } else if (hint) {
        set_status(hint_message(hint), 'hint');
    } else {
        set_status('Aucune tuile jouable pour le moment : piochez.', 'hint');
    }
    render();
}

function sleep(ms) {
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

// Delay before animating a tile: tiles pulled from another meld
// (reorganizations) get a small extra pause so the move is easier to follow.
// Must be called BEFORE the tile is moved.
function auto_delay_for(tile) {
    return container_of(tile).zone === 'table' ? 550 : 300;
}

// Plays all possible moves automatically, tile by tile (each move animated)
// so the player can watch what happens. Everything stays pending (not
// validated), so the player can still undo it all.
async function on_auto() {
    if (state.over || auto_playing || !settings.allow_auto) {
        return;
    }
    hint = null;
    auto_playing = true;
    defer_normalize = true;
    render();
    set_status('Meilleurs coups en cours…', 'hint');
    var played_any = false;
    var h;
    // each iteration plays at least one rack tile, so this terminates
    while ((h = find_hint()) && h.plan && h.tiles.length > 0) {
        played_any = true;
        for (var s = 0; s < h.plan.length; s++) {
            var step = h.plan[s];
            var t, d;
            if (step.op === 'create') {
                // the first tile creates the meld, the rest join one by one
                d = auto_delay_for(step.tiles[0]);
                apply_plan_step({ op: 'create', tiles: [step.tiles[0]] });
                render();
                await sleep(d);
                var meld = state.table[state.table.length - 1];
                for (t = 1; t < step.tiles.length; t++) {
                    d = auto_delay_for(step.tiles[t]);
                    apply_plan_step({ op: 'move', tiles: [step.tiles[t]], meld: meld });
                    render();
                    await sleep(d);
                }
            } else if (step.op === 'move') {
                for (t = 0; t < step.tiles.length; t++) {
                    d = auto_delay_for(step.tiles[t]);
                    apply_plan_step({ op: 'move', tiles: [step.tiles[t]], meld: step.meld });
                    render();
                    await sleep(d);
                }
            } else { // split: structural, no single tile to animate
                apply_plan_step(step);
                render();
                await sleep(450);
            }
        }
        await sleep(250); // pause between groups
    }
    // re-sort every meld once at the end, so during the animation each tile
    // simply lands where it is dropped
    defer_normalize = false;
    auto_playing = false;
    state.table.forEach(normalize_meld);
    if (played_any) {
        set_status('Coups joués : validez le tour, ou annulez pour revenir en arrière.', 'hint');
    } else {
        set_status('Aucune tuile jouable pour le moment : piochez.', 'hint');
    }
    render();
}

function on_draw() {
    hint = null;
    if (has_pending_changes()) {
        // safety net: the button is disabled in this state, but never draw
        // over unvalidated changes
        set_status('Validez ou annulez le tour en cours avant de piocher.', 'error');
        render();
        return;
    }
    set_status(null);
    // remember where the draw button is, so the drawn tile can fly from
    // there to its place on the rack
    var btn = document.getElementById('btn-draw');
    var from_rect = animations_enabled() && btn ? btn.getBoundingClientRect() : null;
    var history_length = state.history.length;
    draw_tile();
    render();
    if (from_rect && state.history.length > history_length && !state.over && state.rack.length > 0) {
        var drawn = state.rack[state.rack.length - 1];
        var el = tile_elements[drawn.id];
        if (el) {
            var rect = el.getBoundingClientRect();
            var dx = from_rect.left + from_rect.width / 2 - (rect.left + rect.width / 2);
            var dy = from_rect.top + from_rect.height / 2 - (rect.top + rect.height / 2);
            if (dx !== 0 || dy !== 0) {
                el.animate(
                    [{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'translate(0px, 0px)' }],
                    { duration: 350, easing: 'ease-in-out' }
                );
            }
        }
    }
}

function on_undo() {
    hint = null;
    set_status(null);
    undo_turn();
    render();
}

function on_new_meld() {
    hint = null;
    if (selected.length > 0 && !state.over) {
        create_meld(selected.slice());
        render();
    }
}

/* ---------- New-game pop-up ---------- */

function open_new_game_modal() {
    document.getElementById('opt-hint').checked = settings.allow_hint;
    document.getElementById('opt-auto').checked = settings.allow_auto;
    document.getElementById('opt-jokers').checked = settings.include_jokers;
    var mode = document.querySelector('input[name="game-mode"][value="' + settings.mode + '"]');
    if (mode) {
        mode.checked = true;
    }
    document.getElementById('new-game-modal').classList.remove('hidden');
}

function close_new_game_modal() {
    document.getElementById('new-game-modal').classList.add('hidden');
}

function on_start_new_game() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    settings.mode = mode ? mode.value : 'training';
    settings.allow_hint = document.getElementById('opt-hint').checked;
    settings.allow_auto = document.getElementById('opt-auto').checked;
    settings.include_jokers = document.getElementById('opt-jokers').checked;
    close_new_game_modal();
    hint = null;
    set_status(null);
    new_game();
    render();
}

/* ---------- Drag & drop ---------- */

var drag = null;            // { tiles, startX, startY, active, ghost, target }
var suppress_next_click = false;
var DRAG_THRESHOLD_PX = 6;

function on_tile_pointer_down(event, tile) {
    if (state.over || auto_playing || event.button !== 0) {
        return;
    }
    // drag the whole selection if the pressed tile is part of it
    drag = {
        tiles: is_selected(tile) ? selected.slice() : [tile],
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        ghost: null,
        target: null
    };
}

function start_drag_ghost(event) {
    var ghost = document.createElement('div');
    ghost.id = 'drag-ghost';
    drag.tiles.forEach(function(tile) {
        var g = document.createElement('div');
        g.className = 'tile ghost-tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]);
        g.style.color = tile.color === 'joker' ? '#7d3c98' : COLOR_HEX[tile.color];
        g.textContent = tile_label(tile);
        ghost.appendChild(g);
    });
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    move_drag_ghost(event);
    drag.tiles.forEach(function(tile) {
        if (tile_elements[tile.id]) {
            tile_elements[tile.id].classList.add('dragging');
        }
    });
}

function move_drag_ghost(event) {
    drag.ghost.style.left = (event.clientX + 10) + 'px';
    drag.ghost.style.top = (event.clientY + 10) + 'px';
}

// Drop target under the pointer: { type: 'before-tile', tile } |
// { type: 'meld-end', meld } | { type: 'rack' } | { type: 'new-meld' }
function drop_target_at(x, y) {
    var el = document.elementFromPoint(x, y);
    while (el) {
        if (el.tileId != null && tile_by_id[el.tileId]) {
            var tile = tile_by_id[el.tileId];
            var c = container_of(tile);
            return c.zone === 'table' ?
                { type: 'before-tile', tile: tile } :
                { type: 'rack' };
        }
        if (el.meldIndex != null) {
            return { type: 'meld-end', meld: state.table[el.meldIndex] };
        }
        if (el.id === 'rack' || el.classList.contains('rack-row')) {
            return { type: 'rack' };
        }
        if (el.classList.contains('table-row') || el.id === 'table') {
            return { type: 'new-meld' };
        }
        el = el.parentElement;
    }
    return null;
}

function clear_drop_highlights() {
    var els = document.querySelectorAll('.drop-target, .drop-before');
    for (var i = 0; i < els.length; i++) {
        els[i].classList.remove('drop-target');
        els[i].classList.remove('drop-before');
    }
}

function highlight_drop_target(target) {
    clear_drop_highlights();
    if (!target) {
        return;
    }
    if (target.type === 'before-tile') {
        if (tile_elements[target.tile.id]) {
            tile_elements[target.tile.id].classList.add('drop-before');
        }
    } else if (target.type === 'meld-end') {
        var meld_el = null;
        for (var k in meld_elements) {
            if (meld_elements[k] && state.table[k] === target.meld) {
                meld_el = meld_elements[k];
            }
        }
        if (meld_el) {
            meld_el.classList.add('drop-target');
        }
    } else if (target.type === 'rack') {
        document.getElementById('rack').classList.add('drop-target');
    } else if (target.type === 'new-meld') {
        document.getElementById('table').classList.add('drop-target');
    }
}

function on_pointer_move(event) {
    if (!drag) {
        return;
    }
    if (!drag.active) {
        if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD_PX &&
            Math.abs(event.clientY - drag.startY) < DRAG_THRESHOLD_PX) {
            return;
        }
        drag.active = true;
        start_drag_ghost(event);
    }
    move_drag_ghost(event);
    drag.target = drop_target_at(event.clientX, event.clientY);
    highlight_drop_target(drag.target);
}

function apply_drop() {
    hint = null;
    var target = drag.target;
    if (!target) {
        return;
    }
    if (target.type === 'before-tile') {
        if (drag.tiles.indexOf(target.tile) !== -1) {
            return; // dropped on itself
        }
        move_tiles_to_meld(drag.tiles, state.table[container_of(target.tile).meld], target.tile);
    } else if (target.type === 'meld-end') {
        move_tiles_to_meld(drag.tiles, target.meld, null);
    } else if (target.type === 'rack') {
        move_tiles_to_rack(drag.tiles);
    } else if (target.type === 'new-meld') {
        create_meld(drag.tiles);
    }
}

function cleanup_drag() {
    if (drag.ghost) {
        drag.ghost.remove();
    }
    clear_drop_highlights();
    drag.tiles.forEach(function(tile) {
        if (tile_elements[tile.id]) {
            tile_elements[tile.id].classList.remove('dragging');
        }
    });
}

function on_pointer_up(event) {
    if (!drag) {
        return;
    }
    if (drag.active) {
        drag.target = drop_target_at(event.clientX, event.clientY);
        apply_drop();
        cleanup_drag();
        suppress_next_click = true;
        render();
    }
    drag = null;
}

function on_pointer_cancel() {
    if (drag && drag.active) {
        cleanup_drag();
        suppress_next_click = true;
    }
    drag = null;
}

if (typeof document !== 'undefined') {
    document.getElementById('rack').addEventListener('click', function(event) {
        if (event.target === this) {
            on_rack_background_click();
        }
    });
    document.getElementById('btn-draw').addEventListener('click', on_draw);
    document.getElementById('btn-undo').addEventListener('click', on_undo);
    document.getElementById('btn-validate').addEventListener('click', on_validate);
    document.getElementById('btn-new-meld').addEventListener('click', on_new_meld);
    document.getElementById('btn-new-game').addEventListener('click', open_new_game_modal);
    document.getElementById('btn-start-new-game').addEventListener('click', on_start_new_game);
    document.getElementById('btn-cancel-new-game').addEventListener('click', close_new_game_modal);
    // close the pop-up by clicking the backdrop or pressing Escape
    document.getElementById('new-game-modal').addEventListener('click', function(event) {
        if (event.target === this) {
            close_new_game_modal();
        }
    });
    document.addEventListener('keydown', function(event) {
        if (event.key === 'Escape') {
            close_new_game_modal();
        }
    });
    document.getElementById('btn-hint').addEventListener('click', on_hint);
    document.getElementById('btn-auto').addEventListener('click', on_auto);
    document.addEventListener('pointermove', on_pointer_move);
    document.addEventListener('pointerup', on_pointer_up);
    document.addEventListener('pointercancel', on_pointer_cancel);
    new_game();
    render();
}

// CommonJS export so the engine can be unit-tested under Node
// (`node --test rummikub/`); in the browser `module` is undefined and this
// block is a no-op.
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        COLORS: COLORS,
        MIN_MELD: MIN_MELD,
        INITIAL_MIN_POINTS: INITIAL_MIN_POINTS,
        RACK_SIZE: RACK_SIZE,
        JOKER_POINTS: JOKER_POINTS,
        build_pool: build_pool,
        tile_points: tile_points,
        is_valid_run: is_valid_run,
        is_valid_set: is_valid_set,
        is_valid_meld: is_valid_meld,
        validate_table: validate_table,
        snapshot: snapshot,
        new_game: new_game,
        normalize_meld: normalize_meld,
        create_meld: create_meld,
        move_tiles_to_rack: move_tiles_to_rack,
        can_validate_now: can_validate_now,
        validate_turn: validate_turn,
        draw_tile: draw_tile,
        undo_turn: undo_turn,
        has_pending_changes: has_pending_changes,
        find_hint: find_hint,
        apply_plan_step: apply_plan_step,
        settings: settings,
        getState: function() { return state; }
    };
}
