/* rummikub-hint.js — move search (find_hint), hint-plan execution and the
   AI turn driver. Depends on rummikub-rules.js and rummikub-engine.js. */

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

// Caps keeping the reorganize search polynomial: a meld created with the
// help of table tiles holds at most REORG_CREATE_MAX tiles, and at most
// REORG_ADD_MAX tiles are added to an existing meld in a single move.
var REORG_CREATE_MAX = MIN_MELD + 2;
var REORG_ADD_MAX = MIN_MELD + 1;

/* ---------- stage 4: budgeted multi-meld reorganization ---------- */

// A legal turn may rearrange several table melds at once: a set of donor
// melds is "opened" (freed whole, or severed/popped so their rest stays a
// valid meld), and the freed tiles plus rack tiles are re-partitioned into
// valid melds. The cheaper single-meld stages above cannot express such
// coordinated moves (e.g. four sets re-dealt as runs in one turn), so this
// stage enumerates donor combinations (bounded) and, for each, runs a
// backtracking partition of the pool. The node budget bounds the worst case;
// on exhaustion it returns null, which the caller treats as "no move found".
var REMELD_RUN_CAP = 8;       // longest run the partition will form
var REMELD_MAX_DONORS = 4;     // whole melds opened per combo
var REMELD_FREE_CAP = 16;      // max freed table tiles per combo
var REMELD_SEVER_MAX = 3;     // max tiles severed from one run
var REMELD_PART_BUDGET = 2500; // partition nodes per donor combo

// Ways to free tiles from meld mi such that the rest stays valid or empty:
// the whole meld, a severed run suffix/prefix, or one popped tile.
function remeld_free_options(mi) {
    var meld = state.table[mi];
    var opts = [{ positions: meld.map(function(t, i) { return i; }), whole: true }];
    var cands = [];
    var i, len;
    for (i = 0; i < meld.length; i++) {
        cands.push([i]);
    }
    if (is_valid_run(meld)) {
        for (len = 1; len <= REMELD_SEVER_MAX && len < meld.length; len++) {
            var suf = [];
            var pre = [];
            for (i = 0; i < len; i++) {
                suf.push(meld.length - 1 - i);
                pre.push(i);
            }
            cands.push(suf);
            cands.push(pre);
        }
    }
    cands.forEach(function(positions) {
        var rest = meld.filter(function(t, i) { return positions.indexOf(i) === -1; });
        if (rest.length === 0 || is_valid_meld(rest)) {
            opts.push({ positions: positions, whole: false });
        }
    });
    return opts;
}

// Backtracking partition of `entries` into valid melds: every non-rack
// (freed table) entry must be placed; at least one rack entry must be used
// (the driver forces rack tiles one at a time). Returns the parts (arrays of
// entries) or null when the budget runs out. budget = { count } is
// decremented per node.
function partition_pool(entries, budget) {
    var n = entries.length;
    var used = [];
    for (var i = 0; i < n; i++) {
        used.push(false);
    }
    var placed = [];
    var failed = {};

    function tiles_of(idxs) {
        return idxs.map(function(j) { return entries[j].tile; });
    }

    function key() {
        var k = [];
        for (var i = 0; i < n; i++) {
            if (!used[i]) {
                k.push(entries[i].tile.id);
            }
        }
        k.sort(function(a, b) { return a - b; });
        return k.join(',');
    }

    // every subset of `pool` of size k containing all of req
    function combos(pool, k, req, out) {
        var in_req = {};
        req.forEach(function(r) { in_req[r] = true; });
        var others = pool.filter(function(x) { return !in_req[x]; });
        var need = k - req.length;
        if (need < 0 || need > others.length) {
            return;
        }
        var cur = req.slice();
        (function rec(start, left) {
            if (left === 0) {
                out.push(cur.slice());
                return;
            }
            for (var i = start; i <= others.length - left; i++) {
                cur.push(others[i]);
                rec(i + 1, left - 1);
                cur.pop();
            }
        })(0, need);
    }

    // candidate melds (arrays of entry indices, all currently unused) that
    // contain `anchor` and every index in `req`
    function gen_melds(anchor, req, out) {
        var t = entries[anchor].tile;
        var j, k;
        if (t.color !== 'joker') {
            // sets of t.number
            var poolN = [];
            for (j = 0; j < n; j++) {
                var tj = entries[j].tile;
                if (!used[j] && (tj.color === 'joker' || tj.number === t.number)) {
                    poolN.push(j);
                }
            }
            var tmp = [];
            for (k = MIN_MELD; k <= COLORS.length; k++) {
                combos(poolN, k, req, tmp);
            }
            for (j = 0; j < tmp.length; j++) {
                if (is_valid_set(tiles_of(tmp[j]))) {
                    out.push(tmp[j]);
                }
            }
            // runs of t.color: intervals of consecutive numbers containing
            // t.number, each number filled by a same-color entry or a joker
            for (var len = MIN_MELD; len <= REMELD_RUN_CAP; len++) {
                var start_min = Math.max(1, t.number - len + 1);
                var start_max = Math.min(t.number, 13 - len + 1);
                for (var start = start_min; start <= start_max; start++) {
                    var idxs = [];
                    var req_left = req.slice();
                    var ok = true;
                    for (var num = start; num <= start + len - 1 && ok; num++) {
                        var pick = -1;
                        for (j = 0; j < req_left.length; j++) {
                            var tr = entries[req_left[j]].tile;
                            if (tr.color === t.color && tr.number === num) {
                                pick = req_left[j];
                                break;
                            }
                        }
                        if (pick === -1) {
                            for (j = 0; j < n; j++) {
                                if (!used[j] && entries[j].tile.color === t.color &&
                                    entries[j].tile.number === num) {
                                    pick = j;
                                    break;
                                }
                            }
                        }
                        if (pick === -1) {
                            // gap: fill with a joker, required ones first
                            for (j = 0; j < req_left.length; j++) {
                                if (entries[req_left[j]].tile.color === 'joker') {
                                    pick = req_left[j];
                                    break;
                                }
                            }
                            if (pick === -1) {
                                for (j = 0; j < n; j++) {
                                    if (!used[j] && entries[j].tile.color === 'joker') {
                                        pick = j;
                                        break;
                                    }
                                }
                            }
                        }
                        if (pick === -1) {
                            ok = false;
                        } else {
                            idxs.push(pick);
                            var p = req_left.indexOf(pick);
                            if (p !== -1) {
                                req_left.splice(p, 1);
                            }
                        }
                    }
                    if (ok) {
                        // leftover required jokers may extend the run's end
                        for (j = 0; j < req_left.length; j++) {
                            if (entries[req_left[j]].tile.color === 'joker') {
                                idxs.push(req_left[j]);
                                req_left.splice(j, 1);
                                j--;
                            }
                        }
                        if (is_valid_run(tiles_of(idxs))) {
                            out.push(idxs);
                        }
                    }
                }
            }
        } else {
            // joker anchor: try it alongside every unused non-joker entry
            for (j = 0; j < n; j++) {
                if (!used[j] && entries[j].tile.color !== 'joker') {
                    gen_melds(j, [anchor, j], out);
                }
            }
        }
    }

    function rec() {
        if (budget.count-- <= 0) {
            return false;
        }
        var ai = -1;
        for (var i = 0; i < n; i++) {
            if (!used[i] && !entries[i].from_rack) {
                ai = i;
                break;
            }
        }
        if (ai === -1) {
            return true; // all freed tiles placed; a rack tile was forced
        }
        var k = key();
        if (failed[k]) {
            return false;
        }
        var out = [];
        gen_melds(ai, [ai], out);
        out.sort(function(a, b) { return b.length - a.length; }); // bigger first
        for (var c = 0; c < out.length; c++) {
            var m = out[c];
            var j;
            for (j = 0; j < m.length; j++) {
                used[m[j]] = true;
            }
            placed.push(m);
            if (rec()) {
                return true;
            }
            placed.pop();
            for (j = 0; j < m.length; j++) {
                used[m[j]] = false;
            }
        }
        failed[k] = true;
        return false;
    }

    // force each rack tile, one at a time, into some meld; keep the solution
    // playing the most rack tiles
    var rack_count = 0;
    for (var i = 0; i < n; i++) {
        if (entries[i].from_rack) {
            rack_count++;
        }
    }
    var best = null;
    var best_rack = 0;
    for (var r = 0; r < n && budget.count > 0 && best_rack < rack_count; r++) {
        if (!entries[r].from_rack || used[r]) {
            continue;
        }
        var out = [];
        gen_melds(r, [r], out);
        out.sort(function(a, b) { return b.length - a.length; });
        for (var c = 0; c < out.length && budget.count > 0 && best_rack < rack_count; c++) {
            var m = out[c];
            var j;
            for (j = 0; j < m.length; j++) {
                used[m[j]] = true;
            }
            placed.push(m);
            if (rec()) {
                var rack_used = 0;
                placed.forEach(function(mm) {
                    mm.forEach(function(j) {
                        if (entries[j].from_rack) {
                            rack_used++;
                        }
                    });
                });
                if (rack_used > best_rack) {
                    best_rack = rack_used;
                    best = placed.map(function(mm) {
                        return mm.map(function(j) { return entries[j]; });
                    });
                }
            }
            placed.pop();
            for (j = 0; j < m.length; j++) {
                used[m[j]] = false;
            }
        }
    }
    return best;
}

// Enumerates donor combinations (one optional partial free + up to
// REMELD_MAX_DONORS whole melds) and partitions freed tiles + rack into
// valid melds. Returns the parts of the first combination that works, or
// null when the budget runs out.
function search_remeld(max_nodes) {
    var budget = { count: max_nodes };
    var table_entries = [];
    state.table.forEach(function(meld, mi) {
        var arr = [];
        meld.forEach(function(t, ti) {
            arr.push({ tile: t, from_rack: false, meld: mi, pos: ti });
        });
        table_entries.push(arr);
    });
    var rack_list = state.rack.map(function(t) {
        return { tile: t, from_rack: true, meld: -1, pos: -1 };
    });
    var opts_per_meld = state.table.map(function(meld, mi) { return remeld_free_options(mi); });

    // quick necessary condition: every freed tile must have a possible meld
    // in the pool (>=3 entries sharing its number, or sharing its color,
    // jokers counting for both)
    function feasible(freed) {
        var pool = freed.concat(rack_list);
        for (var i = 0; i < freed.length; i++) {
            var t = freed[i].tile;
            var by_num = 0;
            var by_col = 0;
            for (var j = 0; j < pool.length; j++) {
                var tj = pool[j].tile;
                if (tj.color === 'joker') {
                    by_num++;
                    by_col++;
                } else if (tj.number === t.number) {
                    by_num++;
                } else if (tj.color === t.color) {
                    by_col++;
                }
            }
            if (t.color !== 'joker' && by_num < MIN_MELD && by_col < MIN_MELD) {
                return false;
            }
        }
        return true;
    }

    function try_combo(freed) {
        if (freed.length === 0 || budget.count <= 0) {
            return null;
        }
        if (!feasible(freed)) {
            budget.count--;
            return null;
        }
        var cap = Math.min(budget.count, REMELD_PART_BUDGET);
        var sub = { count: cap };
        var parts = partition_pool(freed.concat(rack_list), sub);
        budget.count -= (cap - sub.count);
        return parts;
    }

    function dfs(mi, donors, freed) {
        if (budget.count <= 0) {
            return null;
        }
        var parts = try_combo(freed);
        if (parts) {
            return parts;
        }
        if (donors >= REMELD_MAX_DONORS) {
            return null;
        }
        for (var i = mi; i < state.table.length; i++) {
            if (freed.length + state.table[i].length > REMELD_FREE_CAP) {
                continue;
            }
            var r = dfs(i + 1, donors + 1, freed.concat(table_entries[i]));
            if (r) {
                return r;
            }
        }
        return null;
    }

    // first pass: one partial free (sever/pop) plus whole melds
    for (var mi = 0; mi < state.table.length && budget.count > 0; mi++) {
        var opts = opts_per_meld[mi];
        for (var o = 0; o < opts.length && budget.count > 0; o++) {
            if (opts[o].whole) {
                continue;
            }
            var freed = table_entries[mi].filter(function(e, i) {
                return opts[o].positions.indexOf(i) !== -1;
            });
            var r = dfs(mi + 1, 0, freed);
            if (r) {
                return r;
            }
        }
    }
    // second pass: whole melds only
    return dfs(0, 0, []);
}

// Turns a rebuild solution (a partition of rack+table entries into melds)
// into a hint candidate: one 'create' step per part that is not already a
// current table meld (unchanged melds need no step). The plan is verified by
// plan_is_safe like every other candidate.
function rebuild_candidate(parts) {
    var current_keys = {};
    state.table.forEach(function(meld) {
        var k = meld.map(function(t) { return t.id; }).sort().join(',');
        current_keys[k] = (current_keys[k] || 0) + 1;
    });
    var plan = [];
    var rack_tiles = [];
    var points = 0;
    var first_meld = null;
    parts.forEach(function(part) {
        var key = part.map(function(e) { return e.tile.id; }).sort().join(',');
        if (current_keys[key] > 0) {
            current_keys[key]--; // unchanged meld: no step needed
            return;
        }
        part.forEach(function(e) {
            if (e.from_rack) {
                rack_tiles.push(e.tile);
                points += tile_points(e.tile);
            } else if (!first_meld) {
                first_meld = state.table[e.meld];
            }
        });
        plan.push({ op: 'create', tiles: part.map(function(e) { return e.tile; }) });
    });
    if (rack_tiles.length === 0) {
        return null;
    }
    return { tiles: rack_tiles, meld: first_meld, kind: 'reorg', points: points, plan: plan };
}

// Finds a playable move, for the hint button. Returns null, or
// { tiles: [rack tiles to play], meld: target table meld or null, kind:
//   'extend' | 'new' | 'reorg', points: number }.
// mode: 'any' returns the first valid move found, 'best' (the hint_mode
// default) the move playing the most rack tiles, tie-broken by points.
// profile: optional { create_max, add_max, remeld } overriding the reorg
// search depth caps and the stage-4 budget (used by the AI difficulty
// levels); the hint and auto-play buttons both search at AI_LEVELS.hard.
// Strategy:
//  1. extend an existing table meld with one rack tile
//  2. a brand new meld made of rack tiles only
//  3. reorganize: rack tiles plus table tile(s) from other meld(s), either
//     forming a brand-new meld or added to an existing one; donor melds
//     must stay valid without their tiles, possibly after a repair
//  4. multi-meld reorganization (budgeted, profile.remeld nodes): several
//     donor melds are opened at once and their tiles plus rack tiles are
//     re-partitioned into valid melds, which finds coordinated moves that no
//     single-meld move can express
// Before the initial meld is done, only rack-only melds worth at least
// INITIAL_MIN_POINTS are legal, so steps 1, 3 and 4 are skipped.
function find_hint(mode, profile) {
    mode = mode || hint_mode;
    var create_max = profile && profile.create_max ? profile.create_max : REORG_CREATE_MAX;
    var add_max = profile && profile.add_max ? profile.add_max : REORG_ADD_MAX;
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
    // Before the initial meld is down, only brand-new melds made of rack
    // tiles are legal (existing table groups may not be touched), so table
    // extension / reorg are only suggested once initial_done is true — even
    // if pending rack tiles already reach 30 points in this same turn.
    var initial_ok = state.initial_done;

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

    // Calls cb(subset) for every subset of `entries` of size
    // min_size..max_size, smallest sizes first (min_size defaults to MIN_MELD).
    function each_subset(entries, max_size, cb, min_size) {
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
        for (var size = min_size || MIN_MELD; size <= max_size; size++) {
            rec(0, 0, size);
        }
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
        // rack-only pools are small (at most the rack plus the jokers), so
        // enumerate every size: a legal first meld can need 5+ tiles to
        // reach 30 points (e.g. a run 1..8), and 'best' prefers long melds
        each_subset(pool, pool.length, function(subset) {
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
    //  - fill the rest with a single rack tile (e.g. the set {1R, J, 1O}
    //    left as {1R, 1O} when its joker is taken becomes {1R, 1O, 1K});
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
        for (r = 0; r < rack.length; r++) {
            if (subset_rack_ids[rack[r].id]) {
                continue; // already part of the new meld
            }
            if (is_valid_meld(rest.concat([rack[r]]))) {
                return { actions: [{ op: 'move', tiles: [rack[r]], meld: state.table[meld_index] }], rack: [rack[r]] };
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

    // 3. reorganize: rack tiles plus table tile(s) taken from OTHER meld(s)
    //    that stay valid without them (possibly after a repair). The tiles
    //    either form a brand-new meld (target = null) or are added to an
    //    existing meld (target = its index) — e.g. 11-12 from the rack plus
    //    a 13 taken from a set of 13s, 2+J taken from a run to form a set
    //    with a rack 2, several rack tiles extending one run at once, or a
    //    joker freed from a set and added to a run while a rack tile fills
    //    the set.
    function search_target(target) {
        var entries = rack_entries();
        state.table.forEach(function(meld, mi) {
            if (target !== null && mi === target) {
                return; // the target only grows; its own tiles are not donors
            }
            meld.forEach(function(t, ti) {
                entries.push({ tile: t, from_rack: false, meld: mi, pos: ti });
            });
        });
        var pools = build_pools(entries);
        // reorg pools also contain table tiles and can be large, so subset
        // sizes stay capped to keep the search polynomial
        var min_size = target === null ? MIN_MELD : 1;
        var max_size = target === null ? create_max : add_max;
        for (var pi = 0; pi < pools.length; pi++) {
            var found3 = null;
            each_subset(pools[pi], max_size, function(subset) {
                if (found3) {
                    return;
                }
                var rack_tiles = subset.filter(function(e) { return e.from_rack; });
                if (rack_tiles.length === 0) {
                    return; // must play at least one rack tile
                }
                var donors = subset.filter(function(e) { return !e.from_rack; });
                if (target === null && donors.length === 0) {
                    return; // rack-only meld: already covered by step 2
                }
                var tiles = subset_tiles(subset);
                if (target === null) {
                    if (!is_valid_meld(tiles)) {
                        return;
                    }
                } else if (!is_valid_meld(state.table[target].concat(tiles))) {
                    return;
                }
                var repair = donors_repair(subset);
                if (repair === null) {
                    return;
                }
                var played = rack_tiles.map(function(e) { return e.tile; }).concat(repair.rack);
                var first = { op: target === null ? 'create' : 'move', tiles: tiles };
                if (target !== null) {
                    first.meld = state.table[target];
                }
                var c = {
                    tiles: played,
                    meld: target === null ? state.table[donors[0].meld] : state.table[target],
                    kind: donors.length > 0 ? 'reorg' : 'extend',
                    points: subset_points(rack_tiles) + subset_points(repair.rack.map(function(t) { return { tile: t }; })),
                    plan: [first].concat(repair.actions)
                };
                if (mode === 'any') {
                    if (plan_is_safe(c.plan)) {
                        found3 = c;
                    }
                } else {
                    candidates.push(c);
                }
            }, min_size);
            if (found3) {
                return found3;
            }
        }
        return null;
    }

    var found3 = search_target(null);
    if (found3) {
        return found3;
    }
    for (var ti = 0; ti < state.table.length; ti++) {
        found3 = search_target(ti);
        if (found3) {
            return found3;
        }
    }
    // 4. multi-meld reorganization, only when the profile allows it
    //    (remeld node budget)
    var remeld_budget = profile && profile.remeld ? profile.remeld : 0;
    if (initial_ok && remeld_budget > 0 && state.table.length > 0) {
        var parts = search_remeld(remeld_budget);
        if (parts) {
            var c4 = rebuild_candidate(parts);
            if (c4) {
                if (mode === 'any') {
                    if (plan_is_safe(c4.plan)) {
                        return c4;
                    }
                } else {
                    candidates.push(c4);
                }
            }
        }
    }
    return mode === 'any' ? null : pick_best();
}

/* ---------- Plan execution & AI opponents (vs-IA mode) ---------- */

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
    // while the opponent's rack is swapped in, the state is not a valid
    // human game: never serialize it (see save_game)
    save_suspended = true;
    var result;
    try {
        result = fn();
    } finally {
        save_suspended = false;
    }
    opp.rack = state.rack;
    opp.initial_done = state.initial_done;
    state.rack = saved_rack;
    state.initial_done = saved_initial;
    state.turn_start = saved_turn_start;
    selected = saved_selected;
    return result;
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
