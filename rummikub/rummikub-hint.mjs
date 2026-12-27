/* rummikub-hint.mjs — move search (find_hint) and hint-plan execution.
   Depends on rummikub-rules.mjs, rummikub-engine.mjs and rummikub-remeld.mjs. */

import {
    COLORS, MIN_MELD, INITIAL_MIN_POINTS, RACK_SIZE, hint_mode, tile_points,
    is_valid_meld, validate_table
} from './rummikub-rules.mjs';
import {
    state, backup_position, restore_position, detach, move_tiles_to_meld,
    create_meld, split_meld, tiles_played_this_turn, table_tiles_removed
} from './rummikub-engine.mjs';
import { search_remeld, rebuild_candidate } from './rummikub-remeld.mjs';

// Verifies a hint plan by applying it for real, then reverting in place
// (same rack/table/meld objects, so plans built earlier still reference
// valid melds afterwards). The repairs computed in donors_repair are checked
// independently against one shared `eff`, but they interact when applied:
// two repairs can pull different tiles from the same meld (leaving it with
// two tiles), move the same tile twice, or move a tile into a meld that a
// later split replaces. So every plan is accepted only if the simulated
// result is a valid table holding exactly the same tiles, with no turn-start
// table tile removed.
export function plan_is_safe(plan) {
    if (!Array.isArray(plan) || plan.length === 0) {
        return false;
    }
    var position = backup_position();
    try {
        for (var i = 0; i < plan.length; i++) {
            if (!apply_plan_step(plan[i])) {
                return false;
            }
        }
        var before_ids = [];
        position.rack_contents.forEach(function(t) { before_ids.push(t.id); });
        position.table_contents.forEach(function(m) { m.forEach(function(t) { before_ids.push(t.id); }); });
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
        return same_tiles && validate_table(state.table).ok && table_tiles_removed().length === 0;
    } finally {
        restore_position(position);
    }
}

// Caps keeping the reorganize search polynomial: a meld created with the
// help of table tiles holds at most REORG_CREATE_MAX tiles, and at most
// REORG_ADD_MAX tiles are added to an existing meld in a single move.
export var REORG_CREATE_MAX = MIN_MELD + 2;
export var REORG_ADD_MAX = MIN_MELD + 1;

// Cap for the bitmask DP in max_meld_points. JavaScript bitwise operators
// are 32-bit and the DP is exponential in the tile count, so the input is
// limited to the MAX_DP_TILES highest-point tiles. The result is a lower
// bound of the true maximum — the safe direction: it may under-estimate
// (occasionally denying a hint on very large racks) but never over-estimates
// (never suggesting a move when the threshold is unreachable). Racks can
// grow beyond RACK_SIZE through draws before the initial meld.
export var MAX_DP_TILES = 20;

// Maximum points achievable from disjoint valid melds formed from `tiles`
// (each tile used at most once). Bitmask DP over subsets, capped at
// MAX_DP_TILES tiles (see the constant above). Used before the initial meld
// to check whether the INITIAL_MIN_POINTS threshold is reachable at all from
// the remaining rack.
export function max_meld_points(tiles) {
    var n = tiles.length;
    if (n < MIN_MELD) {
        return 0;
    }
    if (n > MAX_DP_TILES) {
        tiles = tiles.slice().sort(function(a, b) { return tile_points(b) - tile_points(a); })
            .slice(0, MAX_DP_TILES);
        n = MAX_DP_TILES;
    }
    // enumerate every valid meld as { mask, points }, grouped by lowest bit;
    // masks with fewer than MIN_MELD bits are skipped before building the
    // subset array (popcount via Brian Kernighan's loop)
    var melds_by_lowbit = {};
    for (var mask = 1; mask < (1 << n); mask++) {
        var popcount = 0;
        for (var m2 = mask; m2; m2 &= m2 - 1) {
            popcount++;
        }
        if (popcount < MIN_MELD) {
            continue;
        }
        var subset = [];
        for (var b = 0; b < n; b++) {
            if (mask & (1 << b)) {
                subset.push(tiles[b]);
            }
        }
        if (!is_valid_meld(subset)) {
            continue;
        }
        var pts = 0;
        for (var s = 0; s < subset.length; s++) {
            pts += tile_points(subset[s]);
        }
        var lowbit = mask & (-mask);
        (melds_by_lowbit[lowbit] = melds_by_lowbit[lowbit] || []).push({ mask: mask, points: pts });
    }
    // dp[mask] = max points using a subset of the tiles in `mask`; for the
    // lowest set bit, either leave that tile unused or spend it in a meld
    // (any meld containing it and contained in `mask` has it as lowest bit)
    var dp = {};
    function solve(mask) {
        if (mask === 0) {
            return 0;
        }
        if (dp[mask] !== undefined) {
            return dp[mask];
        }
        var lowbit = mask & (-mask);
        var best = solve(mask & ~lowbit);
        var list = melds_by_lowbit[lowbit] || [];
        for (var m = 0; m < list.length; m++) {
            if ((list[m].mask & mask) === list[m].mask) {
                var val = list[m].points + solve(mask & ~list[m].mask);
                if (val > best) {
                    best = val;
                }
            }
        }
        dp[mask] = best;
        return best;
    }
    return solve((1 << n) - 1);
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
// Before the initial meld is done, only brand-new melds made of rack
// tiles are legal (existing table groups may not be touched), so steps 1,
// 3 and 4 are skipped. Several sub-threshold melds played in the same turn
// count cumulatively toward INITIAL_MIN_POINTS, but a hint is only suggested
// when the threshold is still reachable: pending points plus the best
// possible additional melds from the remaining rack must total at least
// INITIAL_MIN_POINTS, otherwise every suggestion would lead to a dead end
// (the turn could never be validated).
export function find_hint(mode, profile) {
    mode = mode || hint_mode;
    var create_max = profile && profile.create_max ? profile.create_max : REORG_CREATE_MAX;
    var add_max = profile && profile.add_max ? profile.add_max : REORG_ADD_MAX;
    if (!state || state.over) {
        return null;
    }
    var rack = state.rack;
    var i, j;
    var candidates = []; // used in 'best' mode
    // Before the initial meld is down, only brand-new melds made of rack
    // tiles are legal (existing table groups may not be touched), so table
    // extension / reorg are only suggested once initial_done is true.
    var initial_ok = state.initial_done;

    // Before the initial meld, a hint is only useful when the 30-point
    // threshold is reachable: pending points plus the best possible additional
    // melds from the remaining rack must total at least INITIAL_MIN_POINTS.
    // Otherwise every suggestion would lead to a dead end, so report no move.
    var initial_pending = 0;
    if (!initial_ok) {
        tiles_played_this_turn().forEach(function(t) { initial_pending += tile_points(t); });
        if (initial_pending + max_meld_points(rack) < INITIAL_MIN_POINTS) {
            return null;
        }
    }

    // True when playing these rack tiles keeps the initial-meld threshold
    // reachable (pending + these tiles + best remaining rack melds >= 30).
    // Skipped for racks larger than RACK_SIZE: the per-candidate DP calls
    // would multiply the exponential cost by the number of candidates, and
    // the global check above already prevents the reported dead-end bug.
    function initial_still_reachable(tiles) {
        if (initial_ok || rack.length > RACK_SIZE) {
            return true;
        }
        var used = {};
        var pts = initial_pending;
        tiles.forEach(function(t) { used[t.id] = true; pts += tile_points(t); });
        var remaining = rack.filter(function(t) { return !used[t.id]; });
        return pts + max_meld_points(remaining) >= INITIAL_MIN_POINTS;
    }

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
            var c = { tiles: subset_tiles(subset), meld: null, kind: 'new', points: points,
                plan: [{ op: 'create', tiles: subset_tiles(subset) }] };
            if (!initial_still_reachable(c.tiles)) {
                return;
            }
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

/* ---------- Plan execution ---------- */

// Executes one step of a hint plan (see find_hint):
//  - { op: 'create', tiles }            create a new meld
//  - { op: 'move', tiles, meld }        move tiles into an existing meld
//  - { op: 'split', meld, parts, extra } split a meld in two, optionally
//    detaching `extra` (a rack tile) first so it joins one of the parts
export function apply_plan_step(step) {
    if (!step) {
        return false;
    }
    if (step.op === 'create') {
        if (!step.tiles || step.tiles.length === 0) {
            return false;
        }
        return create_meld(step.tiles);
    }
    if (step.op === 'move') {
        if (!step.meld || !step.tiles || step.tiles.length === 0) {
            return false;
        }
        return move_tiles_to_meld(step.tiles, step.meld, null);
    }
    if (step.op === 'split') {
        if (state.table.indexOf(step.meld) === -1 || !Array.isArray(step.parts) || step.parts.length < 2) {
            return false;
        }
        if (step.extra && !detach(step.extra)) {
            return false;
        }
        return split_meld(step.meld, step.parts);
    }
    return false;
}
