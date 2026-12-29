import {
    CELL_EMPTY, CELL_WALL, CELL_BUSH, CELL_CARROT, CELL_START, CELL_MINE,
    CELL_CUT_GRASS, CELL_WALL_DOWN, CELL_TOGGLE, CELL_VEGETABLE,
    CELL_CARROT_CUT, CELL_BUSH_CUT,
    DX, DY,
    make_rng, rand_int, shuffle_arr,
    fresh_grid, skey, in_grid,
    make_world, advance_core, arm_mines_around,
    is_bush_cell
} from './engine.mjs';
import { LEVELS, VEGETABLES } from './levels.mjs';

export function roll_vegetable_levels(saveSeed) {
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

function roll_counts(L, rng) {
    function r(pair) { return pair[0] + rand_int(rng, pair[1] - pair[0] + 1); }
    return {
        carrots: r(L.carrots), bushes: r(L.bushes),
        walls_up: r(L.walls_up), walls_down: r(L.walls_down),
        mines: r(L.mines), katanas: r(L.katanas), cut_grass: r(L.cut_grass)
    };
}

// ---- Tier-scaled complexity (SPEC §3.1) ----
// Early tiers get short, simple routes; the last tier keeps today's full
// values. Exported so tests can pin the floors without duplicating formulas.

// Arrow floor: cap ramps from 2 (tier 0) to 5 (last tier); the floor is the
// cap clamped by the carrot count, with a minimum of 2.
export function arrow_floor(carrots, tierIndex) {
    var cap = 2 + Math.floor(tierIndex * 3 / (LEVELS.length - 1));
    return Math.max(2, Math.min(carrots, cap));
}

// Waypoint coverage floor: a quarter of the waypoints at tier 0 (minimum 1),
// a third at the last tier — matching the old max(2, ceil(total/3)) there.
export function waypoint_floor(total, tierIndex) {
    if (total <= 0) { return 0; }
    var frac = 0.25 + 0.08 * tierIndex / (LEVELS.length - 1);
    return Math.max(1, Math.ceil(total * frac));
}

// Route-length term: replaces the flat floor(w*h*0.25) — 6% of the grid at
// tier 0, 25% (today's value) at the last tier.
export function route_length_term(w, h, tierIndex) {
    return Math.floor(w * h * (0.06 + 0.19 * tierIndex / (LEVELS.length - 1)));
}

// Waypoint count: 2-4 at tier 0, 5-7 at the last tier (today's 5 + rand(3)).
// Consumes exactly one rand_int(rng, 3) like the old formula, so the random
// stream is unchanged.
export function waypoint_count(tierIndex, rng) {
    return 2 + Math.round(tierIndex * 3 / (LEVELS.length - 1)) + rand_int(rng, 3);
}


function build_candidate(L, tierIndex, subSeed, vegetableId) {
    var rng = make_rng(subSeed);
    var C = roll_counts(L, rng);
    var w = L.w, h = L.h;
    var cells = fresh_grid(w, h, CELL_EMPTY);
    var coins = fresh_grid(w, h, 0);
    var wa = fresh_grid(w, h, -1);
    var wk = fresh_grid(w, h, false);
    var sx = 1 + rand_int(rng, w - 2), sy = 1 + rand_int(rng, h - 2);
    var sd = rand_int(rng, 4);
    cells[sy][sx] = CELL_START;

    var spots = [];
    for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
            if (x !== sx || y !== sy) { spots.push({ x: x, y: y }); }
        }
    }
    shuffle_arr(spots, rng);
    var si = 0, i;
    var preBushes = Math.min(4, C.bushes);
    var preWalls = Math.min(2, Math.max(0, C.walls_up - (C.walls_down > 0 ? 1 : 0)));
    for (i = 0; i < preBushes && si < spots.length; i++, si++) {
        cells[spots[si].y][spots[si].x] = CELL_BUSH;
    }
    for (i = 0; i < preWalls && si < spots.length; i++, si++) {
        cells[spots[si].y][spots[si].x] = CELL_WALL;
    }

    var waypoints = [];
    var wpCount = waypoint_count(tierIndex, rng);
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
                if (cells[ny][nx] !== CELL_EMPTY) { continue; }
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
        C.carrots * 2 + 6 + rand_int(rng, 6) + route_length_term(w, h, tierIndex));
    var visitedCells = {};
    visitedCells[sx + ',' + sy] = 1;
    var routeCells = [{ x: sx, y: sy }];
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
    sd = dir_between(routeCells[0], routeCells[1]);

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
    var waReplay = fresh_grid(w, h, -1);
    for (var ry = 0; ry < h; ry++) {
        for (var rx = 0; rx < w; rx++) { waReplay[ry][rx] = wa[ry][rx]; }
    }
    world.arrows = waReplay;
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
    var seen = {}, uniq = [];
    for (i = 1; i < route.length; i++) {
        var ck = route[i].x + ',' + route[i].y;
        if (!seen[ck]) { seen[ck] = 1; uniq.push(route[i]); }
    }
    // Carrots are spread evenly along the route, but never on a cell
    // orthogonally adjacent to the start: a carrot right next to Toudou
    // reads as a placement mistake (the first-step cell would also sit
    // under the start-direction hint).
    var carrotPool = [];
    for (i = 0; i < uniq.length; i++) {
        if (Math.abs(uniq[i].x - sx) + Math.abs(uniq[i].y - sy) > 1) {
            carrotPool.push(uniq[i]);
        }
    }
    if (carrotPool.length < C.carrots){ return null; }

    var carrotSet = {};
    var carrotCells = [];
    for (i = 0; i < C.carrots; i++) {
        var ci2 = Math.floor(i * carrotPool.length / C.carrots);
        cells[carrotPool[ci2].y][carrotPool[ci2].x] = CELL_CARROT;
        carrotSet[carrotPool[ci2].x + ',' + carrotPool[ci2].y] = 1;
        carrotCells.push(carrotPool[ci2]);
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

    var firstIdx = {};
    for (i = 0; i < route.length; i++) {
        var fik = route[i].x + ',' + route[i].y;
        if (!(fik in firstIdx)) { firstIdx[fik] = i; }
    }

    var solKatanas = [];
    var bushesLeft = C.bushes - preBushes;
    var katanaCutBush = false;
    if (C.katanas > 0 && route.length > 3 && bushesLeft > 0) {
        var pairs = [];
        for (i = 1; i < route.length - 1; i++) {
            var rck = route[i].x + ',' + route[i].y;
            if (firstIdx[rck] !== i) { continue; }
            var rc = route[i], fn = route[i + 1];
            if (firstIdx[fn.x + ',' + fn.y] !== i + 1) { continue; } // bush cell never entered before the cut
            if (wa[rc.y][rc.x] >= 0 || wk[rc.y][rc.x]) { continue; } // katana and arrow cannot share a cell
            if (cells[rc.y][rc.x] !== CELL_EMPTY || coins[rc.y][rc.x] > 0) { continue; }
            if (wa[fn.y][fn.x] >= 0) { continue; }
            if (cells[fn.y][fn.x] !== CELL_EMPTY || coins[fn.y][fn.x] > 0) { continue; }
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
    if (C.mines > 0 && mineArming.length === 0) {
        var routeOrder = shuffle_arr(route.slice(1), rng);
        for (i = 0; i < routeOrder.length && mineArming.length === 0; i++) {
            var rc2 = routeOrder[i];
            if ((entryCount[rc2.x + ',' + rc2.y] || 0) !== 1) { continue; }
            var neigh = shuffle_arr([[1, 0], [-1, 0], [0, 1], [0, -1]], rng);
            for (var ni = 0; ni < 4; ni++) {
                var mx2 = rc2.x + neigh[ni][0], my2 = rc2.y + neigh[ni][1];
                if (free_cell(mx2, my2)) {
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

    var lastCarrot = carrotCells[carrotCells.length - 1];
    var lastCarrotIdx = routeIndexOf[lastCarrot.x + ',' + lastCarrot.y] || 0;
    var toggleCell = null;
    var wallsUpLeft = C.walls_up - preWalls;
    var wallsDownLeft = C.walls_down;
    function free_route_cell(ri, straightOnly) {
        if (ri >= lastCarrotIdx) { return null; }
        if (straightOnly &&
            dir_between(route[ri - 1], route[ri]) !== dir_between(route[ri], route[ri + 1])) { return null; }
        var rc = route[ri];
        if (cells[rc.y][rc.x] !== CELL_EMPTY) { return null; }
        if (wa[rc.y][rc.x] >= 0 || wk[rc.y][rc.x]) { return null; }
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
        var pick = early[Math.floor(early.length / 2)];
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

    var vegetableCell = null;
    if (vegetableId) {
        var vegCands = [];
        for (i = 1; i < route.length; i++) {
            var fc2 = free_route_cell(i, false);
            if (fc2) { vegCands.push(fc2); }
        }
        if (!vegCands.length) { return null; }
        shuffle_arr(vegCands, rng);
        vegetableCell = vegCands[vegCands.length >> 1];
        cells[vegetableCell.y][vegetableCell.x] = CELL_VEGETABLE;
    }
    var veg = vegetableCell ? { x: vegetableCell.x, y: vegetableCell.y, id: vegetableId } : null;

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

    function cut_safe(x, y) {
        return (cells[y][x] === CELL_EMPTY || cells[y][x] === CELL_CARROT ||
            cells[y][x] === CELL_BUSH) &&
            wa[y][x] < 0 && !wk[y][x];
    }
    function cover_with_cut(c) {
        if (c === CELL_CARROT) { return CELL_CARROT_CUT; }
        if (c === CELL_BUSH) { return CELL_BUSH_CUT; }
        return CELL_CUT_GRASS;
    }
    var cutLeft = C.cut_grass;
    if (cutLeft > 0) {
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
    // placement checklist: every rolled object type that must appear on the
    // route actually got placed. The route-FEATURE checklist (wall/bush
    // adjacency, mine arming, waypoint coverage, load-bearing toggle) runs on
    // the REPLAYED route right after the map literal below: the
    // construction-time counts can overstate coverage (a waypoint whose BFS
    // segment was truncated before arrival was still counted here).
    if (C.katanas > 0 && solKatanas.length === 0){ return null; }
    if (C.walls_down > 0 && !toggleCell){ return null; } // toggle must be on the route
    if (vegetableId && !vegetableCell){ return null; }
    // the expected path must be complex enough for its tier (SPEC §3.1)
    if (solArrows.length < arrow_floor(C.carrots, tierIndex)){ return null; }

    var map = {
        tier: tierIndex,
        seed: 0,
        w: w, h: h,
        cells: cells,
        coins: coins,
        arrows: fresh_grid(w, h, -1),
        katanas: fresh_grid(w, h, false),
        start: { x: sx, y: sy, dir: sd },
        budget: [0, 0, 0, 0],
        katana_stock: Math.min(C.katanas, solKatanas.length + rand_int(rng, 2)),
        time: L.time,
        carrots_total: C.carrots,
        counts: C,
        toggle: toggleCell,
        vegetable: veg,
        solution: {
            arrows: solArrows,
            katanas: solKatanas,
            wall_adj: wallAdj,
            bush_adj: bushAdj,
            mines: minesArming,
            toggle: toggleCell,
            toggles: 0,
            vegetable: veg,
            vegetable_collected: false,
            waypoints: wpReached,
            waypoint_total: waypoints.length,
            steps: steps
        }
    };

    // Route-feature checklist on the REPLAYED original route, measured with
    // the same simulator verify_map and the post-simplification metadata
    // use. The map literal's initial solution metadata fields are
    // placeholders — they are overwritten from the final replay after
    // simplification below.
    var baseProfile = simulate_solution(map, wa, wk, waypoints);
    if (!baseProfile.success) { return null; }
    if (C.bushes > 0 && !baseProfile.bushAdj && baseProfile.katanaCut === 0) { return null; }
    if (C.walls_up + C.walls_down > 0 && !baseProfile.wallAdj) { return null; }
    if (C.mines > 0 && baseProfile.minesArmed === 0) { return null; }
    if (map.toggle && !baseProfile.enteredExRaised) { return null; }
    if (baseProfile.wpReached < waypoint_floor(waypoints.length, tierIndex)) { return null; }

    // Simplify the solution: greedily remove unnecessary arrows, then compute
    // the budget from the simplified count + 1 spare in a random direction.
    // Preserve the minimum complexity threshold.
    var minArrows = arrow_floor(C.carrots, tierIndex);
    var simplified = simplify_solution(map, wk, solArrows, minArrows, waypoints);
    // Rebuild the arrow grid from the simplified solution.
    for (var sy2 = 0; sy2 < h; sy2++) {
        for (var sx2 = 0; sx2 < w; sx2++) { wa[sy2][sx2] = -1; }
    }
    for (i = 0; i < simplified.length; i++) {
        wa[simplified[i].y][simplified[i].x] = simplified[i].dir;
    }
    // Replay the simplified route once and rebuild the solution from what
    // the replay actually did:
    // - dead placements (arrows/katanas the simplified route never steps
    //   on — they can survive at the minArrows floor) are dropped, so the
    //   recorded solution and the arrow budget match real consumption;
    // - every metadata field (wall_adj, bush_adj, mines, waypoints, steps,
    //   toggles, vegetable_collected) is recomputed from the FINAL route.
    //   The construction-time values described the original route and could
    //   claim features the simplified route no longer exercises.
    var profile = simulate_solution(map, wa, wk, waypoints);
    var consumedA = {}, consumedK = {};
    for (i = 0; i < profile.consumedArrows.length; i++) {
        consumedA[profile.consumedArrows[i].x + ',' + profile.consumedArrows[i].y] = 1;
    }
    for (i = 0; i < profile.consumedKatanas.length; i++) {
        consumedK[profile.consumedKatanas[i].x + ',' + profile.consumedKatanas[i].y] = 1;
    }
    var finalArrows = [], finalKatanas = [];
    for (i = 0; i < simplified.length; i++) {
        if (consumedA[simplified[i].x + ',' + simplified[i].y]) { finalArrows.push(simplified[i]); }
    }
    for (i = 0; i < solKatanas.length; i++) {
        if (consumedK[solKatanas[i].x + ',' + solKatanas[i].y]) { finalKatanas.push(solKatanas[i]); }
    }
    // The complexity floor applies to the FINAL recorded solution: if dead
    // placements dropped the arrow count below minArrows, reject the
    // candidate rather than ship a simpler puzzle than the tier promises.
    if (finalArrows.length < minArrows) { return null; }
    // Rebuild both placement grids from the filtered lists.
    for (sy2 = 0; sy2 < h; sy2++) {
        for (sx2 = 0; sx2 < w; sx2++) { wa[sy2][sx2] = -1; wk[sy2][sx2] = false; }
    }
    for (i = 0; i < finalArrows.length; i++) {
        wa[finalArrows[i].y][finalArrows[i].x] = finalArrows[i].dir;
    }
    for (i = 0; i < finalKatanas.length; i++) {
        wk[finalKatanas[i].y][finalKatanas[i].x] = true;
    }
    map.solution.arrows = finalArrows;
    map.solution.katanas = finalKatanas;
    map.solution.wall_adj = profile.wallAdj;
    map.solution.bush_adj = profile.bushAdj;
    map.solution.mines = profile.minesArmed;
    map.solution.toggles = profile.toggles;
    map.solution.vegetable_collected = profile.vegCollected;
    map.solution.waypoints = profile.wpReached;
    map.solution.steps = profile.steps;
    for (i = 0; i < finalArrows.length; i++) { map.budget[finalArrows[i].dir]++; }
    map.budget[rand_int(rng, 4)] += 1;

    return { map: map, wa: wa, wk: wk, waypoints: waypoints };
}

// Pure simulation: no side effects on map. Returns a profile object.
// Copies ALL mutable state (cells, coins, arrows, katanas) because
// advance_core consumes coins, arrows, katanas, and modifies cells
// (bush cutting, toggle flipping) during simulation. Besides success,
// the profile describes the REPLAYED route (adjacency vs the pristine
// terrain, mines armed, waypoints reached, steps, whether the route
// entered a formerly-raised wall, and which arrow/katana placements
// were actually consumed) so callers can recompute solution metadata
// from the final route instead of trusting construction-time values.
// waypoints is optional; without it wpReached stays 0.
function simulate_solution(map, wa, wk, waypoints) {
    var cells2 = [], coins2 = [], arrows2 = [], katanas2 = [];
    for (var y = 0; y < map.h; y++) {
        cells2.push(map.cells[y].slice());
        coins2.push(map.coins[y].slice());
        arrows2.push(wa[y].slice());
        katanas2.push(wk[y].slice());
    }
    var world = {
        w: map.w, h: map.h,
        cells: cells2, coins: coins2,
        arrows: arrows2, katanas: katanas2,
        vegetable: map.vegetable || null
    };
    var st = {
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        visited: {}, carrots_left: map.carrots_total, mine_state: {}
    };
    st.visited[skey(st.x, st.y, st.dir)] = 1;
    arm_mines_around(st, map);
    var toggles = 0, katanaUsed = 0, katanaCut = 0, vegCollected = false;
    var wallAdj = false, bushAdj = false, enteredExRaised = false, steps = 0;
    var wpSeen = {}, wpReached = 0;
    // Record one route cell: feature adjacency is measured against the
    // PRISTINE terrain (map.cells), never the mutating simulation grid.
    function noteCell(cx, cy) {
        for (var dd = 0; dd < 4; dd++) {
            var ax = cx + DX[dd], ay = cy + DY[dd];
            if (!in_grid(map.w, map.h, ax, ay)) { continue; }
            var tc = map.cells[ay][ax];
            if (tc === CELL_WALL || tc === CELL_WALL_DOWN) { wallAdj = true; }
            if (is_bush_cell(tc)) { bushAdj = true; }
        }
        // Entering a pristine RAISED wall cell is only possible after the
        // toggle flip lowered it — the proxy for a load-bearing flip.
        if (map.cells[cy][cx] === CELL_WALL) { enteredExRaised = true; }
        if (waypoints) {
            for (var wi = 0; wi < waypoints.length; wi++) {
                var wp = waypoints[wi];
                var wkey = wp.x + ',' + wp.y;
                if (wp.x === cx && wp.y === cy && !wpSeen[wkey]) {
                    wpSeen[wkey] = 1; wpReached++;
                }
            }
        }
    }
    noteCell(st.x, st.y);
    var result = { success: false };
    function finish() {
        result.toggles = toggles;
        result.vegCollected = vegCollected;
        result.katanaUsed = katanaUsed;
        result.katanaCut = katanaCut;
        result.wallAdj = wallAdj;
        result.bushAdj = bushAdj;
        result.minesArmed = Object.keys(st.mine_state).length;
        result.wpReached = wpReached;
        result.steps = steps;
        result.enteredExRaised = enteredExRaised;
        // Consumed placements = grid diffs: arrows/katanas the replay used.
        result.consumedArrows = [];
        result.consumedKatanas = [];
        for (var yy = 0; yy < map.h; yy++) {
            for (var xx = 0; xx < map.w; xx++) {
                if (wa[yy][xx] >= 0 && arrows2[yy][xx] < 0) {
                    result.consumedArrows.push({ x: xx, y: yy, dir: wa[yy][xx] });
                }
                if (wk[yy][xx] && !katanas2[yy][xx]) {
                    result.consumedKatanas.push({ x: xx, y: yy });
                }
            }
        }
        return result;
    }
    var cap = map.w * map.h * 4 + 16;
    for (var i = 0; i < cap; i++) {
        var ev = advance_core(st, world);
        if (ev.toggle) { toggles++; }
        if (ev.vegetable) { vegCollected = true; }
        if (ev.katana) { katanaUsed++; katanaCut += ev.katana.cut.length; }
        if (ev.kind === 'move' || ev.kind === 'bounce') { steps++; }
        if (ev.kind === 'move') {
            noteCell(ev.x, ev.y);
            if (ev.carrot && st.carrots_left === 0) {
                var ok = true;
                if (map.vegetable && !vegCollected) { ok = false; }
                if (map.solution.katanas.length > 0 && (katanaUsed === 0 || katanaCut === 0)) { ok = false; }
                if (map.toggle && toggles === 0) { ok = false; }
                result.success = ok;
                return finish();
            }
        }
        if (ev.kind !== 'move' && ev.kind !== 'bounce') {
            return finish();
        }
    }
    return finish();
}

function verify_map(map, wa, wk, waypoints) {
    var result = simulate_solution(map, wa, wk, waypoints);
    if (!result.success) { return false; }
    // The toggle flip must be load-bearing for the intended route: the
    // route has to enter at least one cell that was a RAISED wall before
    // the flip (only reachable once the toggle lowered it). Construction
    // places such a wall on the route after the toggle, but simplification
    // can route around it — rejecting those candidates keeps "the solution
    // requires the interrupteur" true for the final route, not just for
    // the pre-simplification one.
    if (map.toggle && !result.enteredExRaised) { return false; }
    map.solution.toggles = result.toggles;
    map.solution.vegetable_collected = result.vegCollected;
    return true;
}

// Greedily try removing each solution arrow. A removal is accepted only if
// the replay still succeeds AND keeps every route feature the construction
// checklist guarantees (SPEC §3.1): wall/bush adjacency, mine arming,
// waypoint coverage, and a load-bearing toggle flip. Without these floors,
// simplification could silently produce a route that no longer exercises
// the tier's objects. Pure function: returns the simplified arrows array
// without mutating inputs. Stops at minArrows to preserve the minimum
// puzzle complexity.
function simplify_solution(map, wk, solArrows, minArrows, waypoints) {
    var arrows = solArrows.slice();
    var C = map.counts;
    var needWall = (C.walls_up + C.walls_down) > 0;
    var needBush = C.bushes > 0;
    var needMines = C.mines > 0;
    var wpFloor = waypoint_floor(map.solution.waypoint_total, map.tier);
    function featuresKept(r) {
        if (!r.success) { return false; }
        if (needWall && !r.wallAdj) { return false; }
        if (needBush && !r.bushAdj && r.katanaCut === 0) { return false; }
        if (needMines && r.minesArmed === 0) { return false; }
        if (wpFloor > 0 && r.wpReached < wpFloor) { return false; }
        if (map.toggle && !r.enteredExRaised) { return false; }
        return true;
    }
    var improved = true;
    while (improved && arrows.length > minArrows) {
        improved = false;
        for (var i = 0; i < arrows.length && arrows.length > minArrows; i++) {
            var testArrows = arrows.slice(0, i).concat(arrows.slice(i + 1));
            var testWa = fresh_grid(map.w, map.h, -1);
            for (var j = 0; j < testArrows.length; j++) {
                testWa[testArrows[j].y][testArrows[j].x] = testArrows[j].dir;
            }
            if (featuresKept(simulate_solution(map, testWa, wk, waypoints))) {
                arrows = testArrows;
                improved = true;
                break;
            }
        }
    }
    return arrows;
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
    var vegetable = null;
    if (vegetableId) {
        for (i = 1; i < w - C.carrots; i++) {
            if (cells[1][i] === CELL_EMPTY && coins[1][i] === 0) {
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
    var toggleCell = null;
    if (C.walls_down > 0) {
        for (i = 1; i < w - 1; i++) {
            if (cells[1][i] === CELL_EMPTY) { cells[1][i] = CELL_TOGGLE; toggleCell = { x: i, y: 1 }; break; }
        }
    }
    // One spare arrow for the straight corridor (SPEC: the budget covers the
    // intended route plus at most one spare), not one per direction. The
    // corridor route itself needs no arrows.
    var budget = [0, 0, 0, 0];
    budget[rand_int(rng, 4)] = 1;
    return {
        tier: tierIndex, seed: seed,
        w: w, h: h, cells: cells, coins: coins,
        arrows: fresh_grid(w, h, -1),
        katanas: fresh_grid(w, h, false),
        start: { x: 0, y: 1, dir: 1 },
        budget: budget,
        katana_stock: C.katanas,
        time: L.time,
        carrots_total: C.carrots,
        counts: C,
        toggle: toggleCell,
        vegetable: vegetable,
        solution: { arrows: [], katanas: [], wall_adj: false, bush_adj: false, mines: 0,
                    toggle: toggleCell, toggles: toggleCell ? 1 : 0, vegetable: vegetable,
                    vegetable_collected: !!vegetable,
                    waypoints: 0, waypoint_total: 0, steps: w - 1 }
    };
}

export function generate_map(tierIndex, seed, vegetableId) {
    var L = LEVELS[tierIndex];
    for (var attempt = 0; attempt < 200; attempt++) {
        var sub = (Math.imul(seed >>> 0, 2654435761) + attempt * 97 + 11) >>> 0;
        var cand = build_candidate(L, tierIndex, sub, vegetableId || null);
        if (cand && verify_map(cand.map, cand.wa, cand.wk, cand.waypoints)) {
            cand.map.seed = seed;
            return cand.map;
        }
    }
    return build_fallback(tierIndex, seed, vegetableId || null);
}
