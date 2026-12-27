/* rummikub-remeld.mjs — stage 4: budgeted multi-meld reorganization.
   Depends on rummikub-rules.mjs and rummikub-engine.mjs. */

import {
    COLORS, MIN_MELD, tile_points, is_valid_run, is_valid_set, is_valid_meld
} from './rummikub-rules.mjs';
import { state } from './rummikub-engine.mjs';

/* ---------- stage 4: budgeted multi-meld reorganization ---------- */

// A legal turn may rearrange several table melds at once: a set of donor
// melds is "opened" (freed whole, or severed/popped so their rest stays a
// valid meld), and the freed tiles plus rack tiles are re-partitioned into
// valid melds. The cheaper single-meld stages above cannot express such
// coordinated moves (e.g. four sets re-dealt as runs in one turn), so this
// stage enumerates donor combinations (bounded) and, for each, runs a
// backtracking partition of the pool. The node budget bounds the worst case;
// on exhaustion it returns null, which the caller treats as "no move found".
export var REMELD_RUN_CAP = 8;       // longest run the partition will form
export var REMELD_MAX_DONORS = 4;     // whole melds opened per combo
export var REMELD_FREE_CAP = 16;      // max freed table tiles per combo
export var REMELD_SEVER_MAX = 3;     // max tiles severed from one run
export var REMELD_PART_BUDGET = 2500; // partition nodes per donor combo

// Ways to free tiles from meld mi such that the rest stays valid or empty:
// the whole meld, a severed run suffix/prefix, or one popped tile.
export function remeld_free_options(mi) {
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
export function partition_pool(entries, budget) {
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

    function unique_indices(idxs) {
        for (var i = 0; i < idxs.length; i++) {
            if (idxs.indexOf(idxs[i]) !== i) {
                return false;
            }
        }
        return true;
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
                if (unique_indices(tmp[j]) && is_valid_set(tiles_of(tmp[j]))) {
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
                                if (!used[j] && idxs.indexOf(j) === -1 &&
                                    entries[j].tile.color === t.color && entries[j].tile.number === num) {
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
                                    if (!used[j] && idxs.indexOf(j) === -1 &&
                                        entries[j].tile.color === 'joker') {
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
                        if (unique_indices(idxs) && is_valid_run(tiles_of(idxs))) {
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
            while (placed.length > 0) {
                var part = placed.pop();
                for (j = 0; j < part.length; j++) {
                    used[part[j]] = false;
                }
            }
        }
    }
    return best;
}

// Enumerates donor combinations (one optional partial free + up to
// REMELD_MAX_DONORS whole melds) and partitions freed tiles + rack into
// valid melds. Returns the parts of the first combination that works, or
// null when the budget runs out.
export function search_remeld(max_nodes) {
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
export function rebuild_candidate(parts) {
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
