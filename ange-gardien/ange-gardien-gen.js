/* ange-gardien-gen.js — procedural map generation for Ange gardien, solvable by
   construction. Pure logic, no DOM: headless-safe. On the page it is loaded
   after ange-gardien-engine.js (uses its constants, RNG and step simulation) and
   before ange-gardien-save.js, in one shared global scope like every page script.
   Owns: LEVELS, VEGETABLES, roll_vegetable_levels, roll_counts, build_candidate,
   verify_map, build_fallback, generate_map. */

/* ---------- Jackpotager vegetables (A18) ----------
   The 8 vegetables of the original, each carried by one of the 8 vegetable
   levels rolled once per save (roll_vegetable_levels). VEGETABLE_BY_ID indexes
   them by id; each entry's sprite name is "veg-" + id (single source). */
var VEGETABLES = [
    { id: 'tomate',        label: 'Tomate' },
    { id: 'radis',         label: 'Radis' },
    { id: 'poireau',       label: 'Poireau' },
    { id: 'chou-fleur',    label: 'Chou-fleur' },
    { id: 'mais',          label: 'Maïs' },
    { id: 'poivron-jaune', label: 'Poivron jaune' },
    { id: 'poivron-rouge', label: 'Poivron rouge' },
    { id: 'aubergine',     label: 'Aubergine' }
];
var VEGETABLE_BY_ID = {};
VEGETABLES.forEach(function(v) {
    v.sprite = 'veg-' + v.id;
    VEGETABLE_BY_ID[v.id] = v;
});

// Roll which 8 of the 18 levels carry a vegetable, and which vegetable each
// carries — once per save, deterministic in saveSeed, persisted in
// save.vegetable_levels as { "level (1-based)": vegetableId } (A18).
function roll_vegetable_levels(saveSeed) {
    var rng = make_rng((saveSeed >>> 0) ^ 0xA18A11CE);
    var levels = [];
    for (var i = 1; i <= LEVELS.length; i++) { levels.push(i); }
    shuffle_arr(levels, rng);
    var vegs = VEGETABLES.map(function(v) { return v.id; });
    shuffle_arr(vegs, rng);
    var out = {};
    for (var k = 0; k < VEGETABLES.length && k < levels.length; k++) {
        out[levels[k]] = vegs[k];
    }
    return out;
}

// 18 difficulty tiers (SPEC.md §4, v1.2). All levels are 15x10 like the original.
// Every item count is a [min, max] RANGE rolled randomly per map (owner decision
// 2026-12-17) — the design is intentionally non-linear: e.g. level 4 has few
// bushes to highlight the new cut grass, mines first appear at level 7, disappear
// on levels 9-11 and come back later, the katana appears at level 11. walls are
// split into raised (walls_up, dangerous) and lowered (walls_down, walkable)
// toggleable walls (A17); when walls_down > 0 a toggle cell is placed on the map.
// cut_grass cells are walkable but take no placed item (A16), placed as large
// blocks. Carrots CAN grow on cut grass (CELL_CARROT_CUT, owner request
// 2026-12-20) and so can bushes (CELL_BUSH_CUT, owner request 2026-12-21):
// a block may cover carrot/bush cells, converting them.
// time in seconds: 60 s up to level 11, then 75/90/105, 120 s at level 18.
var LEVELS = [
    { w: 15, h: 10, carrots: [2, 2], bushes: [30, 32], walls_up: [0, 0], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [2, 3], bushes: [34, 39], walls_up: [0, 0], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [3, 3], bushes: [29, 33], walls_up: [1, 1], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [24, 24], time: 60 },
    { w: 15, h: 10, carrots: [3, 3], bushes: [2, 4],   walls_up: [0, 0], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [30, 40], time: 60 },
    { w: 15, h: 10, carrots: [3, 4], bushes: [8, 12],  walls_up: [1, 2], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [20, 30], time: 60 },
    { w: 15, h: 10, carrots: [4, 4], bushes: [16, 22], walls_up: [2, 2], walls_down: [1, 1], mines: [0, 0], katanas: [0, 0], cut_grass: [10, 20], time: 60 },
    { w: 15, h: 10, carrots: [4, 4], bushes: [24, 30], walls_up: [2, 3], walls_down: [1, 1], mines: [1, 2], katanas: [0, 0], cut_grass: [0, 10],  time: 60 },
    { w: 15, h: 10, carrots: [4, 5], bushes: [30, 36], walls_up: [3, 3], walls_down: [1, 1], mines: [1, 2], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [5, 5], bushes: [34, 40], walls_up: [3, 3], walls_down: [2, 2], mines: [0, 0], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [5, 5], bushes: [38, 44], walls_up: [3, 3], walls_down: [2, 2], mines: [0, 0], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [5, 6], bushes: [42, 48], walls_up: [4, 4], walls_down: [2, 2], mines: [0, 0], katanas: [1, 1], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [6, 6], bushes: [46, 52], walls_up: [4, 4], walls_down: [2, 2], mines: [2, 3], katanas: [1, 2], cut_grass: [0, 0],   time: 75 },
    { w: 15, h: 10, carrots: [6, 6], bushes: [50, 56], walls_up: [4, 4], walls_down: [2, 2], mines: [3, 4], katanas: [2, 2], cut_grass: [0, 0],   time: 75 },
    { w: 15, h: 10, carrots: [6, 7], bushes: [54, 60], walls_up: [4, 4], walls_down: [2, 2], mines: [4, 4], katanas: [2, 2], cut_grass: [0, 0],   time: 90 },
    { w: 15, h: 10, carrots: [7, 7], bushes: [58, 64], walls_up: [4, 4], walls_down: [2, 2], mines: [5, 5], katanas: [3, 3], cut_grass: [0, 0],   time: 90 },
    { w: 15, h: 10, carrots: [7, 8], bushes: [62, 68], walls_up: [4, 4], walls_down: [2, 2], mines: [5, 5], katanas: [3, 3], cut_grass: [0, 0],   time: 105 },
    { w: 15, h: 10, carrots: [8, 8], bushes: [66, 72], walls_up: [4, 4], walls_down: [2, 2], mines: [6, 6], katanas: [3, 3], cut_grass: [0, 0],   time: 105 },
    { w: 15, h: 10, carrots: [8, 8], bushes: [70, 76], walls_up: [4, 4], walls_down: [2, 2], mines: [6, 6], katanas: [3, 3], cut_grass: [0, 0],   time: 120 }
];

// roll a tier's [min,max] ranges into concrete per-map counts
function roll_counts(L, rng) {
    function r(pair) { return pair[0] + rand_int(rng, pair[1] - pair[0] + 1); }
    return {
        carrots: r(L.carrots), bushes: r(L.bushes),
        walls_up: r(L.walls_up), walls_down: r(L.walls_down),
        mines: r(L.mines), katanas: r(L.katanas), cut_grass: r(L.cut_grass)
    };
}

/* ---------- map generation (solvable by construction) ----------
   The generator walks a valid route first (pre-placing a few bushes so the
   route runs alongside them), then lays carrots evenly spaced along the route
   and coins on the rest, anchors a katana+bush pair on the route (the bush on
   the cell directly ahead, cut when Toudou lands on the katana — without it he
   would bounce, so the recorded solution requires the katana), places mines on
   cells adjacent to exactly one route entry (so the
   solution arms each mine exactly once), and fills the remaining budget with
   wall/bush segments on off-route cells. When the tier has lowered walls
   (A17), a toggle cell is placed on a straight-through route cell with one
   lowered wall before it and one raised wall after it, so the solution must
   flip the toggle. Cut grass (A16) goes on empty cells that never need a
   placed item. The Jackpotager vegetable (A18), when this level carries one,
   is placed on a route cell BEFORE the last carrot in walk order, on a cell
   that needs no placed item. A feature checklist requires the solution to use
   at least one of each object type present on the map. Every candidate is
   verified by simulating it with advance_core (toggle flips, katana cuts and
   the vegetable pickup included). */

function build_candidate(L, tierIndex, subSeed, vegetableId) {
    var rng = make_rng(subSeed);
    var C = roll_counts(L, rng); // per-map rolled counts (ranges, SPEC §4)
    var w = L.w, h = L.h;
    var cells = fresh_grid(w, h, CELL_EMPTY);
    var coins = fresh_grid(w, h, 0);
    var wa = fresh_grid(w, h, -1);    // working arrow layer for the walk
    var wk = fresh_grid(w, h, false); // working katana layer
    var sx = 1 + rand_int(rng, w - 2), sy = 1 + rand_int(rng, h - 2); // interior start
    var sd = rand_int(rng, 4);
    cells[sy][sx] = CELL_START;

    // pre-place a few feature obstacles so the route runs alongside bushes
    // and walls
    var spots = [];
    for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
            if (x !== sx || y !== sy) { spots.push({ x: x, y: y }); }
        }
    }
    shuffle_arr(spots, rng);
    var si = 0, i;
    var preBushes = Math.min(4, C.bushes);
    // when the tier has lowered walls, reserve one raised wall for the route
    // cell placed after the toggle (the toggle block below consumes it)
    var preWalls = Math.min(2, Math.max(0, C.walls_up - (C.walls_down > 0 ? 1 : 0)));
    for (i = 0; i < preBushes && si < spots.length; i++, si++) {
        cells[spots[si].y][spots[si].x] = CELL_BUSH;
    }
    for (i = 0; i < preWalls && si < spots.length; i++, si++) {
        cells[spots[si].y][spots[si].x] = CELL_WALL;
    }

    // waypoints: farthest-point sampling over empty cells, visited in random
    // order — the walk is attracted to them, so the route zigzags across the
    // whole map instead of running near-straight
    var waypoints = [];
    var wpCount = 5 + rand_int(rng, 3);
    var empties = [];
    for (y = 0; y < h; y++) {
        for (x = 0; x < w; x++) {
            if (cells[y][x] === CELL_EMPTY) { empties.push({ x: x, y: y }); }
        }
    }
    if (empties.length) {
        waypoints.push(empties[rand_int(rng, empties.length)]);
        while (waypoints.length < wpCount) {
            var best = null, bestD = -1;
            for (i = 0; i < empties.length; i++) {
                var dmin = 1e9;
                for (var wj = 0; wj < waypoints.length; wj++) {
                    var dd = Math.abs(empties[i].x - waypoints[wj].x) +
                        Math.abs(empties[i].y - waypoints[wj].y);
                    if (dd < dmin) { dmin = dd; }
                }
                if (dmin > bestD) { bestD = dmin; best = empties[i]; }
            }
            waypoints.push(best);
        }
        shuffle_arr(waypoints, rng);
    }
    // Build the route deterministically: connect farthest-point waypoints with
    // BFS paths over enterable, unvisited cells (nearest-neighbor order from
    // the start), then pad with a short random zigzag. BFS guarantees waypoint
    // coverage and that each cell is entered once; arrows are derived from the
    // direction changes, so advance_core replays the route exactly.
    function bfs_path(from, to) {
        var prev = {};
        prev[from.x + ',' + from.y] = null;
        var queue = [from];
        while (queue.length) {
            var cur = queue.shift();
            if (cur.x === to.x && cur.y === to.y) {
                var path = [];
                var k = cur.x + ',' + cur.y;
                while (prev[k] !== null) {
                    var pr = k.split(',');
                    path.unshift({ x: +pr[0], y: +pr[1] });
                    k = prev[k];
                }
                return path;
            }
            for (var dd = 0; dd < 4; dd++) {
                var nx = cur.x + DX[dd], ny = cur.y + DY[dd];
                var key = nx + ',' + ny;
                if (!in_grid(w, h, nx, ny) || prev[key] !== undefined) { continue; }
                if (cells[ny][nx] !== CELL_EMPTY) { continue; } // obstacles/start block
                if (visitedCells[key]) { continue; }
                prev[key] = cur.x + ',' + cur.y;
                queue.push({ x: nx, y: ny });
            }
        }
        return null;
    }
    function dir_between(a, b) {
        if (b.x > a.x) { return 1; }
        if (b.x < a.x) { return 3; }
        if (b.y > a.y) { return 2; }
        return 0;
    }
    var reserve = C.walls_up + C.walls_down + C.bushes + C.mines + C.cut_grass + 8;
    var target = Math.min(w * h - 1 - reserve,
        C.carrots * 2 + 6 + rand_int(rng, 6) + Math.floor(w * h * 0.25));
    var visitedCells = {};
    visitedCells[sx + ',' + sy] = 1;
    var routeCells = [{ x: sx, y: sy }];
    // nearest-neighbor waypoint order from the start
    var order = [], remaining = waypoints.slice(), curWp = { x: sx, y: sy };
    while (remaining.length) {
        var bi = 0, bd = 1e9;
        for (i = 0; i < remaining.length; i++) {
            var ddw = Math.abs(remaining[i].x - curWp.x) + Math.abs(remaining[i].y - curWp.y);
            if (ddw < bd) { bd = ddw; bi = i; }
        }
        var wsel = remaining.splice(bi, 1)[0];
        order.push(wsel);
        curWp = wsel;
    }
    var wpReached = 0;
    for (var oi = 0; oi < order.length; oi++) {
        var seg = bfs_path(routeCells[routeCells.length - 1], order[oi]);
        if (!seg) { continue; }
        wpReached++;
        for (i = 0; i < seg.length && routeCells.length - 1 < target; i++) {
            routeCells.push(seg[i]);
            visitedCells[seg[i].x + ',' + seg[i].y] = 1;
        }
    }
    // pad with a random zigzag extension (prefer turning over going straight)
    while (routeCells.length - 1 < target) {
        var last = routeCells[routeCells.length - 1];
        var lastDir = routeCells.length > 1 ? dir_between(routeCells[routeCells.length - 2], last) : -1;
        var cands = shuffle_arr([
            { x: last.x + 1, y: last.y, d: 1 }, { x: last.x - 1, y: last.y, d: 3 },
            { x: last.x, y: last.y - 1, d: 0 }, { x: last.x, y: last.y + 1, d: 2 }
        ], rng).filter(function(c) {
            return in_grid(w, h, c.x, c.y) && !visitedCells[c.x + ',' + c.y] &&
                cells[c.y][c.x] === CELL_EMPTY;
        });
        if (!cands.length) { break; }
        var pick = null;
        for (i = 0; i < cands.length; i++) {
            if (cands[i].d !== lastDir) { pick = cands[i]; break; }
        }
        if (!pick) { pick = cands[0]; }
        routeCells.push({ x: pick.x, y: pick.y });
        visitedCells[pick.x + ',' + pick.y] = 1;
    }
    if (routeCells.length < 2){ return null; }
    // start facing = direction of the first route cell
    sd = dir_between(routeCells[0], routeCells[1]);

    // derive the arrows from the direction changes (arrow sits on the entered cell)
    // map under construction (the vegetable cell is placed further below)
    var world = make_world({ w: w, h: h, cells: cells, coins: coins, vegetable: null }, wa, wk);
    var solArrows = [];
    for (i = 1; i < routeCells.length - 1; i++) {
        var dIn = dir_between(routeCells[i - 1], routeCells[i]);
        var dOut = dir_between(routeCells[i], routeCells[i + 1]);
        if (dOut !== dIn) {
            wa[routeCells[i].y][routeCells[i].x] = dOut;
            solArrows.push({ x: routeCells[i].x, y: routeCells[i].y, dir: dOut });
        }
    }
    // replay the route with advance_core so the recorded state matches exactly.
    // The replay runs on a COPY of the working arrow layer: since A14 advance_core
    // consumes arrows, the original wa must stay intact for verify_map and for
    // the later item placement checks (katana/toggle/cut grass).
    var waReplay = fresh_grid(w, h, -1);
    for (var ry = 0; ry < h; ry++) {
        for (var rx = 0; rx < w; rx++) { waReplay[ry][rx] = wa[ry][rx]; }
    }
    world.arrows = waReplay; // replay consumes arrows (A14); keep wa intact
    var st = { x: sx, y: sy, dir: sd, visited: {}, carrots_left: 0, mine_state: {} };
    st.visited[skey(sx, sy, sd)] = 1;
    var route = [{ x: sx, y: sy, dir: sd }];
    var routeIndexOf = {};
    routeIndexOf[sx + ',' + sy] = 0;
    var entryCount = {};
    entryCount[sx + ',' + sy] = 1;
    var steps = 0;
    for (i = 1; i < routeCells.length; i++) {
        var ev = advance_core(st, world);
        if (ev.kind !== 'move') { break; }
        route.push({ x: ev.x, y: ev.y, dir: st.dir });
        routeIndexOf[ev.x + ',' + ev.y] = route.length - 1;
        var ec = entryCount[ev.x + ',' + ev.y] || 0;
        entryCount[ev.x + ',' + ev.y] = ec + 1;
        steps++;
    }
    // dedupe route cells (a cell can be entered twice with different facings)
    var seen = {}, uniq = [];
    for (i = 1; i < route.length; i++) {
        var ck = route[i].x + ',' + route[i].y;
        if (!seen[ck]) { seen[ck] = 1; uniq.push(route[i]); }
    }
    if (uniq.length < C.carrots){ return null; }

    // carrots evenly spaced along the route (walk order) -> scattered, not aligned
    var carrotSet = {};
    var carrotCells = [];
    for (i = 0; i < C.carrots; i++) {
        var ci2 = Math.floor(i * uniq.length / C.carrots);
        cells[uniq[ci2].y][uniq[ci2].x] = CELL_CARROT;
        carrotSet[uniq[ci2].x + ',' + uniq[ci2].y] = 1;
        carrotCells.push(uniq[ci2]);
    }
    // carrots must not be collinear (not all on one row or one column)
    if (C.carrots >= 3) {
        var allSameX = true, allSameY = true;
        for (i = 1; i < carrotCells.length; i++) {
            if (carrotCells[i].x !== carrotCells[0].x) { allSameX = false; }
            if (carrotCells[i].y !== carrotCells[0].y) { allSameY = false; }
        }
        if (allSameX || allSameY){ return null; }
    }
    var rest = [];
    for (i = 0; i < uniq.length; i++) {
        if (!carrotSet[uniq[i].x + ',' + uniq[i].y]) { rest.push(uniq[i]); }
    }
    shuffle_arr(rest, rng);
    var coinCount = Math.min(rest.length, 3 + Math.floor(tierIndex / 4));
    for (i = 0; i < coinCount; i++) {
        coins[rest[i].y][rest[i].x] = rng() < 0.5 ? 1 : (rng() < 0.7 ? 2 : 3);
    }

    var routeSet = {};
    routeSet[sx + ',' + sy] = 1;
    for (i = 0; i < uniq.length; i++) { routeSet[uniq[i].x + ',' + uniq[i].y] = 1; }
    function on_route(x, y) { return !!routeSet[x + ',' + y]; }
    function free_cell(x, y) {
        return in_grid(w, h, x, y) && !on_route(x, y) && cells[y][x] === CELL_EMPTY;
    }

    // first walk-order index of each route cell (a cell can be entered twice
    // with different facings) — the katana pair anchors at FIRST landings
    var firstIdx = {};
    for (i = 0; i < route.length; i++) {
        var fik = route[i].x + ',' + route[i].y;
        if (!(fik in firstIdx)) { firstIdx[fik] = i; }
    }

    // katana on a route cell with the bush it cuts ON the route (A12 amended
    // 2026-12-21: ONE cell directly ahead — thermos review 2026-12-22: with the
    // single-front-cell rule the front cell of any route cell is always the
    // NEXT route cell, so the old off-route diagonal placement could never
    // fire; the pair is anchored at the FIRST landing on the katana cell:
    // landing there consumes the katana and cuts the bush directly ahead
    // BEFORE Toudou enters it — without the katana he would bounce off that
    // bush, so the recorded solution genuinely requires it)
    var solKatanas = [];
    var bushesLeft = C.bushes - preBushes;
    var katanaCutBush = false;
    if (C.katanas > 0 && route.length > 3 && bushesLeft > 0) {
        var pairs = [];
        for (i = 1; i < route.length - 1; i++) {
            var rck = route[i].x + ',' + route[i].y;
            if (firstIdx[rck] !== i) { continue; } // first landing on the katana cell
            var rc = route[i], fn = route[i + 1]; // fn = the cell directly ahead (non-arrow rc)
            if (firstIdx[fn.x + ',' + fn.y] !== i + 1) { continue; } // bush cell never entered before the cut
            if (wa[rc.y][rc.x] >= 0 || wk[rc.y][rc.x]) { continue; } // katana and arrow cannot share a cell
            if (cells[rc.y][rc.x] !== CELL_EMPTY || coins[rc.y][rc.x] > 0) { continue; } // plain katana cell
            if (wa[fn.y][fn.x] >= 0) { continue; } // a bush cell takes no placed arrow
            if (cells[fn.y][fn.x] !== CELL_EMPTY || coins[fn.y][fn.x] > 0) { continue; } // plain bush cell (no carrot/coin)
            pairs.push({ kx: rc.x, ky: rc.y, fx: fn.x, fy: fn.y });
        }
        if (pairs.length > 0) {
            var pr = pairs[rand_int(rng, pairs.length)];
            wk[pr.ky][pr.kx] = true;
            solKatanas.push({ x: pr.kx, y: pr.ky });
            cells[pr.fy][pr.fx] = CELL_BUSH;
            bushesLeft--;
            katanaCutBush = true;
        }
    }

    // mines: safe cells are off-route, not adjacent to the start, and adjacent
    // to at most one route entry (arming once never explodes). At least one
    // mine must sit next to the route so the expected path arms a mine.
    var mineSafe = [], mineArming = [];
    for (var oy = 0; oy < h; oy++) {
        for (var ox = 0; ox < w; ox++) {
            if (!free_cell(ox, oy)) { continue; }
            var adjEntries = 0, adjStart = false;
            for (var dd2 = 0; dd2 < 4; dd2++) {
                var ax2 = ox + DX[dd2], ay2 = oy + DY[dd2];
                if (!in_grid(w, h, ax2, ay2)) { continue; }
                if (ax2 === sx && ay2 === sy) { adjStart = true; }
                if (on_route(ax2, ay2)) { adjEntries += entryCount[ax2 + ',' + ay2] || 0; }
            }
            if (adjStart || adjEntries > 1) { continue; }
            (adjEntries === 1 ? mineArming : mineSafe).push({ x: ox, y: oy });
        }
    }
    shuffle_arr(mineArming, rng);
    shuffle_arr(mineSafe, rng);
    var minesPlaced = 0, minesArming = 0;
    // targeted: if random candidates lack an arming spot, place one next to a
    // suitable route cell directly
    if (C.mines > 0 && mineArming.length === 0) {
        var routeOrder = shuffle_arr(route.slice(1), rng);
        for (i = 0; i < routeOrder.length && mineArming.length === 0; i++) {
            var rc2 = routeOrder[i];
            if ((entryCount[rc2.x + ',' + rc2.y] || 0) !== 1) { continue; }
            var neigh = shuffle_arr([[1, 0], [-1, 0], [0, 1], [0, -1]], rng);
            for (var ni = 0; ni < 4; ni++) {
                var mx2 = rc2.x + neigh[ni][0], my2 = rc2.y + neigh[ni][1];
                if (free_cell(mx2, my2)) {
                    // recompute adjacency of this specific cell
                    var adjE = 0, adjS = false;
                    for (var dd4 = 0; dd4 < 4; dd4++) {
                        var ax4 = mx2 + DX[dd4], ay4 = my2 + DY[dd4];
                        if (!in_grid(w, h, ax4, ay4)) { continue; }
                        if (ax4 === sx && ay4 === sy) { adjS = true; }
                        if (on_route(ax4, ay4)) { adjE += entryCount[ax4 + ',' + ay4] || 0; }
                    }
                    if (!adjS && adjE === 1) { mineArming.push({ x: mx2, y: my2 }); }
                }
            }
        }
    }
    // first the arming mine(s), then decoys on safe cells
    var mineSpots = mineArming.concat(mineSafe);
    for (i = 0; i < C.mines && i < mineSpots.length; i++) {
        cells[mineSpots[i].y][mineSpots[i].x] = CELL_MINE;
        minesPlaced++;
        if (mineArming.indexOf(mineSpots[i]) >= 0) { minesArming++; }
    }
    // exact-count fill: leftover mine budget goes on off-route cells that are not
    // adjacent to the start and touch at most one route entry (arming once is
    // safe), so the on-map mine count always matches the rolled count
    if (minesPlaced < C.mines) {
        var mineFill = [];
        for (var fy2 = 0; fy2 < h; fy2++) {
            for (var fx2 = 0; fx2 < w; fx2++) {
                if (!free_cell(fx2, fy2)) { continue; }
                var adjS2 = false, adjE2 = 0;
                for (var dd5 = 0; dd5 < 4; dd5++) {
                    var ax5 = fx2 + DX[dd5], ay5 = fy2 + DY[dd5];
                    if (!in_grid(w, h, ax5, ay5)) { continue; }
                    if (ax5 === sx && ay5 === sy) { adjS2 = true; }
                    if (on_route(ax5, ay5)) { adjE2 += entryCount[ax5 + ',' + ay5] || 0; }
                }
                if (!adjS2 && adjE2 <= 1) { mineFill.push({ x: fx2, y: fy2 }); }
            }
        }
        shuffle_arr(mineFill, rng);
        for (i = 0; i < mineFill.length && minesPlaced < C.mines; i++) {
            cells[mineFill[i].y][mineFill[i].x] = CELL_MINE;
            minesPlaced++;
        }
    }

    // wall toggle (A17): when the tier has lowered walls, place the toggle cell
    // on a straight-through route cell, one lowered wall on a route cell BEFORE
    // it and one raised wall on a route cell AFTER it — so the recorded
    // solution must step on the toggle to open the raised wall's cell
    // (verify_map replays the flips with advance_core).
    // The toggle, its two wall route cells and the vegetable (below) must all
    // lie BEFORE the last carrot in walk order: the level is won on the last
    // carrot (A5), so the flip, the crossing of the (ex-)raised wall and the
    // vegetable pickup must happen before the win.
    var lastCarrot = uniq[Math.floor((C.carrots - 1) * uniq.length / C.carrots)];
    var lastCarrotIdx = routeIndexOf[lastCarrot.x + ',' + lastCarrot.y] || 0;
    var toggleCell = null;
    var wallsUpLeft = C.walls_up - preWalls;
    var wallsDownLeft = C.walls_down;
    // candidate route cells for the toggle (A17) and the vegetable (A18): a
    // free route cell before the last carrot that needs no placed item
    // (plain EMPTY, no arrow/katana, no coin) — { i, x, y } or null
    function free_route_cell(ri, straightOnly) {
        if (ri >= lastCarrotIdx) { return null; }
        if (straightOnly &&
            dir_between(route[ri - 1], route[ri]) !== dir_between(route[ri], route[ri + 1])) { return null; }
        var rc = route[ri];
        if (cells[rc.y][rc.x] !== CELL_EMPTY) { return null; } // carrot/toggle/walls
        if (wa[rc.y][rc.x] >= 0 || wk[rc.y][rc.x]) { return null; } // needs an item
        if (coins[rc.y][rc.x] > 0) { return null; }
        return { i: ri, x: rc.x, y: rc.y };
    }
    if (C.walls_down > 0) {
        var early = [];
        for (i = 1; i < route.length - 1; i++) {
            var fc = free_route_cell(i, true);
            if (fc) { early.push(fc); }
        }
        if (early.length < 3) { return null; }
        shuffle_arr(early, rng);
        var pick = early[Math.floor(early.length / 2)]; // middle of the pre-carrot route
        toggleCell = { x: pick.x, y: pick.y };
        cells[pick.y][pick.x] = CELL_TOGGLE;
        var beforeT = early.filter(function(s) { return s.i < pick.i; });
        var afterT = early.filter(function(s) { return s.i > pick.i; });
        if (!beforeT.length || !afterT.length) { return null; }
        var downCell = beforeT[rand_int(rng, beforeT.length)];
        var upCell = afterT[rand_int(rng, afterT.length)];
        cells[downCell.y][downCell.x] = CELL_WALL_DOWN;
        cells[upCell.y][upCell.x] = CELL_WALL;
        wallsDownLeft--;
        wallsUpLeft--;
    }

    // Jackpotager vegetable (A18): when this level carries one, place it on a
    // route cell BEFORE the last carrot in walk order (the level is won on the
    // last carrot, A5, so the vegetable must be collected earlier to lie "on a
    // path that also collects all carrots"). The cell must be plain EMPTY with no
    // arrow/katana/coin: no item may be placed on a vegetable cell, so the
    // recorded solution must not need one there.
    var vegetableCell = null;
    if (vegetableId) {
        var vegCands = [];
        for (i = 1; i < route.length; i++) {
            var fc2 = free_route_cell(i, false);
            if (fc2) { vegCands.push(fc2); }
        }
        if (!vegCands.length) { return null; }
        shuffle_arr(vegCands, rng);
        vegetableCell = vegCands[vegCands.length >> 1]; // middle of the pre-carrot route
        cells[vegetableCell.y][vegetableCell.x] = CELL_VEGETABLE;
    }
    var veg = vegetableCell ? { x: vegetableCell.x, y: vegetableCell.y, id: vegetableId } : null; // A18

    // remaining walls/bushes as segments (lanes/corridors) on off-route cells;
    // same-kind walls are grouped: finish the lowered cluster first, then raised
    var guard = 0;
    while ((wallsUpLeft > 0 || wallsDownLeft > 0 || bushesLeft > 0) && guard++ < 800) {
        var ox3 = rand_int(rng, w), oy3 = rand_int(rng, h);
        if (!free_cell(ox3, oy3)) { continue; }
        var horiz = rng() < 0.5;
        var type;
        if (wallsDownLeft > 0 && (wallsUpLeft === 0 || bushesLeft === 0 || rng() < 0.5)) { type = CELL_WALL_DOWN; }
        else if (wallsUpLeft > 0 && (wallsDownLeft === 0 || bushesLeft === 0 || rng() < 0.4)) { type = CELL_WALL; }
        else { type = CELL_BUSH; }
        var left = type === CELL_WALL ? wallsUpLeft : (type === CELL_WALL_DOWN ? wallsDownLeft : bushesLeft);
        var len = Math.min(1 + rand_int(rng, 4), left);
        var placed = 0;
        for (i = 0; i < len; i++) {
            var cx = ox3 + (horiz ? i : 0), cy = oy3 + (horiz ? 0 : i);
            if (!free_cell(cx, cy)) { break; }
            cells[cy][cx] = type;
            placed++;
        }
        if (type === CELL_WALL) { wallsUpLeft -= placed; }
        else if (type === CELL_WALL_DOWN) { wallsDownLeft -= placed; }
        else { bushesLeft -= placed; }
    }
    // fill any remaining budget with single cells so tier counts are exact
    var freeSpots = [];
    for (var oy4 = 0; oy4 < h; oy4++) {
        for (var ox4 = 0; ox4 < w; ox4++) {
            if (free_cell(ox4, oy4)) { freeSpots.push({ x: ox4, y: oy4 }); }
        }
    }
    shuffle_arr(freeSpots, rng);
    for (i = 0; i < freeSpots.length && (wallsUpLeft > 0 || wallsDownLeft > 0 || bushesLeft > 0); i++) {
        var sp = freeSpots[i];
        var t = wallsDownLeft > 0 ? CELL_WALL_DOWN : (wallsUpLeft > 0 ? CELL_WALL : CELL_BUSH);
        cells[sp.y][sp.x] = t;
        if (t === CELL_WALL) { wallsUpLeft--; }
        else if (t === CELL_WALL_DOWN) { wallsDownLeft--; }
        else { bushesLeft--; }
    }

    // cut grass (A16): walkable, no item placement — placed as ONE OR SEVERAL
    // LARGE BLOCKS (not scattered). A cell is safe iff it is EMPTY or holds a
    // CARROT or a BUSH (covered carrots become CELL_CARROT_CUT — carrots can
    // grow on cut grass, owner request 2026-12-20; covered bushes become
    // CELL_BUSH_CUT — bushes can too, owner request 2026-12-21) with no arrow
    // and no katana (turn cells carry arrows; toggle/wall cells are already
    // non-empty), on or off the route. Bushes are always off-route (the BFS
    // walks only EMPTY cells), so covering one never breaks the solution.
    // NB: cut_safe accepts a plain CARROT/BUSH but NOT a CELL_CARROT_CUT /
    // CELL_BUSH_CUT — an already-cut cell must refuse a new block, or
    // place_block would count it twice against cutLeft (it returns the whole
    // rectangle's area). This is deliberately NOT is_carrot_cell() /
    // is_bush_cell(): those predicates include the _CUT variants.
    function cut_safe(x, y) {
        return (cells[y][x] === CELL_EMPTY || cells[y][x] === CELL_CARROT ||
            cells[y][x] === CELL_BUSH) &&
            wa[y][x] < 0 && !wk[y][x];
    }
    // the cell value once cut grass covers it: carrots and bushes keep their
    // object on the cut terrain (_CUT variants), anything else becomes plain
    // CELL_CUT_GRASS
    function cover_with_cut(c) {
        if (c === CELL_CARROT) { return CELL_CARROT_CUT; }
        if (c === CELL_BUSH) { return CELL_BUSH_CUT; }
        return CELL_CUT_GRASS;
    }
    var cutLeft = C.cut_grass;
    if (cutLeft > 0) {
        // place up to 3 large rectangular blocks: for each, try all block
        // sizes (2..6 x 2..4) largest-first over all positions, take the first
        // fully safe rectangle
        var place_block = function(target) {
            var sizes = [];
            for (var bw = 1; bw <= 6; bw++) {
                for (var bh = 1; bh <= 4; bh++) {
                    if (bw * bh <= target) { sizes.push([bw * bh, bw, bh]); }
                }
            }
            sizes.sort(function(a, b2) { return b2[0] - a[0]; });
            for (var s = 0; s < sizes.length; s++) {
                var bw2 = sizes[s][1], bh2 = sizes[s][2], xx, yy, ok;
                for (var by = 0; by <= h - bh2; by++) {
                    for (var bx = 0; bx <= w - bw2; bx++) {
                        ok = true;
                        for (yy = by; yy < by + bh2 && ok; yy++) {
                            for (xx = bx; xx < bx + bw2; xx++) {
                                if (!cut_safe(xx, yy)) { ok = false; break; }
                            }
                        }
                        if (!ok) { continue; }
                        for (yy = by; yy < by + bh2; yy++) {
                            for (xx = bx; xx < bx + bw2; xx++) {
                                cells[yy][xx] = cover_with_cut(cells[yy][xx]);
                            }
                        }
                        return bw2 * bh2;
                    }
                }
            }
            return 0;
        };
        var attempts = 0;
        while (cutLeft > 0 && attempts++ < 4) {
            var placed = place_block(cutLeft);
            if (!placed) { break; }
            cutLeft -= placed;
        }
    }
    // fallback: any leftover cells one by one, so the tier count stays exact
    var guard3 = 0;
    while (cutLeft > 0 && guard3++ < 800) {
        var gx = rand_int(rng, w), gy = rand_int(rng, h);
        if (!cut_safe(gx, gy)) { continue; }
        cells[gy][gx] = cover_with_cut(cells[gy][gx]);
        cutLeft--;
    }

    // adjacency features: some route cell must run alongside a wall / a bush
    var wallAdj = false, bushAdj = false;
    for (i = 0; i < route.length; i++) {
        for (var dd3 = 0; dd3 < 4; dd3++) {
            var wx = route[i].x + DX[dd3], wy = route[i].y + DY[dd3];
            if (in_grid(w, h, wx, wy)) {
                if (cells[wy][wx] === CELL_WALL || cells[wy][wx] === CELL_WALL_DOWN) { wallAdj = true; }
                if (is_bush_cell(cells[wy][wx])) { bushAdj = true; }
            }
        }
    }
    // feature checklist: the expected path must take into account at least one
    // of each object type present on the map
    if (C.bushes > 0 && !katanaCutBush && !bushAdj){ return null; }
    if (C.walls_up + C.walls_down > 0 && !wallAdj){ return null; }
    if (C.mines > 0 && minesArming === 0){ return null; }
    if (C.katanas > 0 && solKatanas.length === 0){ return null; }
    if (C.walls_down > 0 && !toggleCell){ return null; } // toggle must be on the route
    if (vegetableId && !vegetableCell){ return null; } // A18: vegetable must be on the route
    // the expected path must be complex: enough turns (arrows) to zigzag, and
    // enough of the waypoints actually visited to cover the map
    if (solArrows.length < Math.max(3, Math.min(C.carrots, 5))){ return null; }
    if (wpReached < Math.max(2, Math.ceil(waypoints.length / 3))){ return null; }

    // arrow budget = exactly the required arrows + ONE spare arrow in a single
    // random direction — not more than necessary (owner decision 2026-12-17)
    var budget = [0, 0, 0, 0];
    for (i = 0; i < solArrows.length; i++) { budget[solArrows[i].dir]++; }
    budget[rand_int(rng, 4)] += 1;

    var map = {
        tier: tierIndex,
        seed: 0, // set by generate_map
        w: w, h: h,
        cells: cells,
        coins: coins,
        arrows: fresh_grid(w, h, -1),     // player arrow layer, empty at start
        katanas: fresh_grid(w, h, false), // player katana layer, empty at start
        start: { x: sx, y: sy, dir: sd },
        budget: budget,
        // katana stock = what the solution needs + at most 1 (just a bit more
        // than necessary; capped by the tier count)
        katana_stock: Math.min(C.katanas, solKatanas.length + rand_int(rng, 2)),
        time: L.time,
        carrots_total: C.carrots,
        counts: C,
        toggle: toggleCell, // null when the tier has no lowered walls (A17)
        vegetable: veg, // A18
        solution: {
            arrows: solArrows,
            katanas: solKatanas,
            wall_adj: wallAdj,
            bush_adj: bushAdj,
            mines: minesArming,
            toggle: toggleCell,
            toggles: 0, // counted by verify_map during the replay
            vegetable: veg,
            vegetable_collected: false, // set by verify_map when the replay picks it up
            waypoints: wpReached,
            waypoint_total: waypoints.length,
            steps: steps
        }
    };
    return { map: map, wa: wa, wk: wk };
}

// Simulate the candidate with its working layers; accept only if it wins.
// Counts the toggle flips and records the vegetable pickup the solution
// performs (stored in map.solution). A vegetable level only verifies if the
// replay collects the vegetable BEFORE the last carrot (A18). A recorded
// solution katana only verifies if the replay consumes it AND cuts at least
// one bush with it (thermos review 2026-12-22 — the recording must not
// promise a cut that never happens).
function verify_map(map, wa, wk) {
    var cells2 = [];
    for (var y = 0; y < map.h; y++) { cells2.push(map.cells[y].slice()); }
    var world = make_world(map, wa, wk);
    world.cells = cells2; // replay mutates a copy: the candidate's map stays intact
    var st = {
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        visited: {}, carrots_left: map.carrots_total, mine_state: {}
    };
    st.visited[skey(st.x, st.y, st.dir)] = 1;
    arm_mines_around(st, map);
    var toggles = 0, katanaUsed = 0, katanaCut = 0;
    var cap = map.w * map.h * 4 + 16;
    for (var i = 0; i < cap; i++) {
        var ev = advance_core(st, world);
        if (ev.toggle) { toggles++; }
        if (ev.vegetable) { map.solution.vegetable_collected = true; }
        if (ev.katana) { katanaUsed++; katanaCut += ev.katana.cut.length; }
        if (ev.kind === 'move' && ev.carrot && st.carrots_left === 0) {
            map.solution.toggles = toggles;
            // A18: on a vegetable level the vegetable must lie on the winning
            // path, before the last carrot — at the win it must be collected
            if (map.vegetable && !map.solution.vegetable_collected) { return false; }
            if (map.solution.katanas.length > 0 && (katanaUsed === 0 || katanaCut === 0)) { return false; }
            return true;
        }
        if (ev.kind !== 'move' && ev.kind !== 'bounce') { return false; }
    }
    return false;
}

// Deterministic fallback (a straight corridor): should never be reached,
// but guarantees generate_map always returns a winnable map.
function build_fallback(tierIndex, seed, vegetableId) {
    var L = LEVELS[tierIndex];
    var rng = make_rng(seed ^ 0x9e3779b9);
    var C = roll_counts(L, rng);
    var w = L.w, h = L.h;
    var cells = fresh_grid(w, h, CELL_EMPTY);
    var coins = fresh_grid(w, h, 0);
    cells[1][0] = CELL_START;
    for (var i = 0; i < C.carrots; i++) { cells[1][w - 1 - i] = CELL_CARROT; }
    coins[1][Math.max(1, Math.floor(w / 2))] = 2;
    // A18: the vegetable goes on a free corridor cell before the last carrot
    var vegetable = null;
    if (vegetableId) {
        for (i = 1; i < w - C.carrots; i++) {
            if (cells[1][i] === CELL_EMPTY && coins[1][i] === 0) { // no coin on the vegetable cell, like build_candidate
                cells[1][i] = CELL_VEGETABLE;
                vegetable = { x: i, y: 1, id: vegetableId };
                break;
            }
        }
    }
    // place the rolled obstacle counts OFF the corridor row, so map.counts matches
    // the terrain and the straight corridor stays a guaranteed win (each corridor
    // cell is entered once, so off-corridor mines arm at most once, never boom)
    var off = [];
    for (var y2 = 0; y2 < h; y2++) {
        for (var x2 = 0; x2 < w; x2++) {
            if (y2 !== 1 && cells[y2][x2] === CELL_EMPTY) { off.push({ x: x2, y: y2 }); }
        }
    }
    shuffle_arr(off, rng);
    var oi = 0;
    function put(type, n) {
        while (n-- > 0 && oi < off.length) { cells[off[oi].y][off[oi].x] = type; oi++; }
    }
    put(CELL_BUSH, C.bushes);
    put(CELL_WALL, C.walls_up);
    put(CELL_WALL_DOWN, C.walls_down);
    put(CELL_CUT_GRASS, C.cut_grass);
    put(CELL_MINE, C.mines);
    if (C.walls_down > 0) {
        // keep the A17 invariant (lowered walls => a toggle cell): put it on a
        // free corridor cell; flipping off-corridor walls cannot break the win
        for (i = 1; i < w - 1; i++) {
            if (cells[1][i] === CELL_EMPTY) { cells[1][i] = CELL_TOGGLE; break; }
        }
    }
    return {
        tier: tierIndex, seed: seed,
        w: w, h: h, cells: cells, coins: coins,
        arrows: fresh_grid(w, h, -1),
        katanas: fresh_grid(w, h, false),
        start: { x: 0, y: 1, dir: 1 },
        budget: [1, 1, 1, 1],
        katana_stock: C.katanas,
        time: L.time,
        carrots_total: C.carrots,
        counts: C,
        toggle: null,
        vegetable: vegetable,
        solution: { arrows: [], katanas: [], wall_adj: false, bush_adj: false, mines: 0,
                    toggle: null, toggles: 0, vegetable: vegetable, vegetable_collected: !!vegetable,
                    waypoints: 0, waypoint_total: 0, steps: w - 1 }
    };
}

// vegetableId is optional: the id of the Jackpotager vegetable this map carries
// (from save.vegetable_levels), or null/undefined for a plain map (A18).
function generate_map(tierIndex, seed, vegetableId) {
    var L = LEVELS[tierIndex];
    for (var attempt = 0; attempt < 200; attempt++) {
        var sub = (Math.imul(seed >>> 0, 2654435761) + attempt * 97 + 11) >>> 0;
        var cand = build_candidate(L, tierIndex, sub, vegetableId || null);
        if (cand && verify_map(cand.map, cand.wa, cand.wk)) {
            cand.map.seed = seed;
            return cand.map;
        }
    }
    return build_fallback(tierIndex, seed, vegetableId || null);
}
