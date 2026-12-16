/* ange-gardien-engine.js — pure game logic for Ange gardien. No DOM, no canvas,
   no storage: this file only defines data and functions, so it is headless-safe
   and the gjs test suite loads it with new Function(src + export statement).
   On the page it is loaded before ange-gardien-ui.js, in one shared global
   scope like every other page script.

   Model: a map is a plain object built by generate_map (deterministic in
   (tier, seed)); a run is the mutable per-attempt state from new_run. The
   simulation is step-based and deterministic: step_run() advances Toudou one
   cell per call; the renderer interpolates between steps for fluid motion.

   Rules (validated against Prizee fan archives, see SPEC.md §2):
   - Toudou walks one cell per step in his current direction; a player arrow on
     the entered cell turns him (the arrow stays on the map).
   - Bush: bounces him (demi-tour, no cell entered). Wall: touching it loses
     the level. Stepping off the grid loses the level. Revisiting the same
     (cell, facing) state loses the level ("boucle").
   - Mine: a mine is triggered by walking NEXT TO it (4-neighborhood): the first
     adjacent pass arms it, a second adjacent pass makes it explode (level
     lost). Stepping on the mine cell itself also loses the level.
   - Katana: a placed object (own stock). When Toudou lands on a katana cell, the
     katana is consumed and cuts the bushes on the 3 cells in front of him
     (front, front-left diagonal, front-right diagonal, relative to his facing
     after any arrow turn on that cell).
   - Collecting the last carrot wins the level immediately. Coins are bonus.
   - The timer runs from the start of the attempt (placement included). */

/* ---------- constants ---------- */

var DIR_NAMES = ['up', 'right', 'down', 'left'];
var DX = [0, 1, 0, -1];
var DY = [-1, 0, 1, 0];
var OPP = [2, 3, 0, 1]; // opposite direction index per direction

var CELL_EMPTY = 0;
var CELL_WALL = 1;   // touching a wall loses the level
var CELL_BUSH = 2;   // bounces Toudou back; cuttable by a katana
var CELL_CARROT = 3;
var CELL_START = 4;  // walkable, but no arrow/katana may be placed on it
var CELL_MINE = 5;   // arms when Toudou walks next to it, explodes on 2nd pass

var COIN_VALUES = [0, 10, 25, 50]; // indexed by coin tier 1..3

var SAVE_VERSION = 1;
var SAVE_KEY = 'ange-gardien-save-v1';

// 18 difficulty tiers (SPEC.md §4). All levels are 15x10 like the original;
// difficulty comes from the object counts. time in seconds (the original
// started at one minute). Level 18: dense bushes, 6 walls, 6 mines.
var LEVELS = [
    { w: 15, h: 10, carrots: 2, bushes: 30, walls: 0, mines: 0, katanas: 0, time: 60 },
    { w: 15, h: 10, carrots: 2, bushes: 30, walls: 0, mines: 0, katanas: 0, time: 60 },
    { w: 15, h: 10, carrots: 3, bushes: 31, walls: 1, mines: 0, katanas: 0, time: 55 },
    { w: 15, h: 10, carrots: 3, bushes: 31, walls: 2, mines: 0, katanas: 1, time: 55 },
    { w: 15, h: 10, carrots: 3, bushes: 32, walls: 2, mines: 0, katanas: 1, time: 50 },
    { w: 15, h: 10, carrots: 4, bushes: 34, walls: 3, mines: 1, katanas: 1, time: 50 },
    { w: 15, h: 10, carrots: 4, bushes: 36, walls: 4, mines: 1, katanas: 1, time: 45 },
    { w: 15, h: 10, carrots: 4, bushes: 38, walls: 4, mines: 1, katanas: 1, time: 45 },
    { w: 15, h: 10, carrots: 5, bushes: 40, walls: 5, mines: 2, katanas: 1, time: 40 },
    { w: 15, h: 10, carrots: 5, bushes: 43, walls: 5, mines: 2, katanas: 2, time: 40 },
    { w: 15, h: 10, carrots: 5, bushes: 46, walls: 6, mines: 3, katanas: 2, time: 40 },
    { w: 15, h: 10, carrots: 6, bushes: 49, walls: 6, mines: 3, katanas: 2, time: 35 },
    { w: 15, h: 10, carrots: 6, bushes: 52, walls: 6, mines: 4, katanas: 2, time: 35 },
    { w: 15, h: 10, carrots: 6, bushes: 56, walls: 6, mines: 4, katanas: 3, time: 30 },
    { w: 15, h: 10, carrots: 7, bushes: 60, walls: 6, mines: 5, katanas: 3, time: 30 },
    { w: 15, h: 10, carrots: 7, bushes: 64, walls: 6, mines: 5, katanas: 3, time: 30 },
    { w: 15, h: 10, carrots: 8, bushes: 68, walls: 6, mines: 6, katanas: 3, time: 25 },
    { w: 15, h: 10, carrots: 8, bushes: 73, walls: 6, mines: 6, katanas: 3, time: 25 }
];

/* ---------- small helpers ---------- */

// mulberry32: tiny seeded PRNG, deterministic across runs and engines.
function make_rng(seed) {
    var a = seed >>> 0;
    return function() {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        var t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function ri(rng, n) { return Math.floor(rng() * n); } // random int in [0, n)

function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
        var j = ri(rng, i + 1);
        var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
}

function fresh_grid(w, h, fill) {
    var g = [];
    for (var y = 0; y < h; y++) {
        var row = [];
        for (var x = 0; x < w; x++) { row.push(fill); }
        g.push(row);
    }
    return g;
}

function skey(x, y, d) { return x + ',' + y + ',' + d; }

function dir_index(name) { return DIR_NAMES.indexOf(name); }

function total_coins(map) {
    var n = 0;
    for (var y = 0; y < map.h; y++) {
        for (var x = 0; x < map.w; x++) {
            if (map.coins[y][x] > 0) { n++; }
        }
    }
    return n;
}

function in_grid(w, h, x, y) { return x >= 0 && y >= 0 && x < w && y < h; }

// the 3 cells a katana cuts when Toudou lands on (x, y) facing dir:
// front, front-left diagonal, front-right diagonal
function katana_front_cells(x, y, dir) {
    var f = dir, l = (dir + 3) % 4, r = (dir + 1) % 4;
    return [
        [x + DX[f], y + DY[f]],
        [x + DX[f] + DX[l], y + DY[f] + DY[l]],
        [x + DX[f] + DX[r], y + DY[f] + DY[r]]
    ];
}

/* ---------- core step simulation ----------
   Shared by the real run (step_run) and by map verification, so a verified
   map behaves identically under both. world = {w, h, cells, coins, arrows,
   katanas} — cells/katanas are mutated by katana cuts. st = {x, y, dir,
   visited, carrots_left, mine_state} is mutated. Returns one event object. */

function advance_core(st, world) {
    var nx = st.x + DX[st.dir];
    var ny = st.y + DY[st.dir];
    if (!in_grid(world.w, world.h, nx, ny)) {
        return { kind: 'off_grid', x: st.x, y: st.y, dir: st.dir };
    }
    var c = world.cells[ny][nx];
    if (c === CELL_WALL) {
        return { kind: 'wall', x: st.x, y: st.y, dir: st.dir };
    }
    if (c === CELL_MINE) {
        return { kind: 'mine', x: st.x, y: st.y, dir: st.dir, mine: { x: nx, y: ny } };
    }
    if (c === CELL_BUSH) {
        var bd = OPP[st.dir];
        var bk = skey(st.x, st.y, bd);
        if (st.visited[bk]) {
            return { kind: 'loop', x: st.x, y: st.y, dir: st.dir };
        }
        st.dir = bd;
        st.visited[bk] = 1;
        return { kind: 'bounce', x: st.x, y: st.y, dir: bd };
    }
    // enterable cell: a player arrow on it sets the facing after entry
    var a = world.arrows[ny][nx];
    var facing = (a >= 0) ? a : st.dir;
    var mk = skey(nx, ny, facing);
    if (st.visited[mk]) {
        return { kind: 'loop', x: st.x, y: st.y, dir: st.dir };
    }
    var ev = {
        kind: 'move', x: nx, y: ny, dir: facing,
        from_dir: st.dir, turn: (a >= 0 && a !== st.dir) ? a : -1
    };
    st.x = nx; st.y = ny; st.dir = facing;
    st.visited[mk] = 1;
    if (c === CELL_CARROT) { st.carrots_left--; ev.carrot = true; }
    var coin = world.coins[ny][nx];
    if (coin > 0) { ev.coin = coin; }
    // katana: landing on it consumes it and cuts the bushes on the 3 cells in
    // front of Toudou: front, front-left diagonal, front-right diagonal
    if (world.katanas[ny][nx]) {
        world.katanas[ny][nx] = false;
        var cutCells = katana_front_cells(nx, ny, facing);
        var cut = [];
        for (var fi = 0; fi < cutCells.length; fi++) {
            var fx = cutCells[fi][0], fy = cutCells[fi][1];
            if (in_grid(world.w, world.h, fx, fy) && world.cells[fy][fx] === CELL_BUSH) {
                world.cells[fy][fx] = CELL_EMPTY;
                cut.push({ x: fx, y: fy });
            }
        }
        ev.katana = { x: nx, y: ny, cut: cut };
    }
    // mines arm on first adjacent pass, explode on the second
    var armed = [];
    for (var dd = 0; dd < 4; dd++) {
        var ax = nx + DX[dd], ay = ny + DY[dd];
        if (in_grid(world.w, world.h, ax, ay) && world.cells[ay][ax] === CELL_MINE) {
            var minek = ax + ',' + ay;
            if (st.mine_state[minek]) {
                return { kind: 'mine_boom', x: nx, y: ny, dir: facing, mine: { x: ax, y: ay } };
            }
            st.mine_state[minek] = 1;
            armed.push({ x: ax, y: ay });
        }
    }
    if (armed.length) { ev.mines_armed = armed; }
    return ev;
}

// arm mines adjacent to a position (used at launch; cannot explode yet)
function arm_mines_around(st, world) {
    for (var dd = 0; dd < 4; dd++) {
        var ax = st.x + DX[dd], ay = st.y + DY[dd];
        if (in_grid(world.w, world.h, ax, ay) && world.cells[ay][ax] === CELL_MINE) {
            st.mine_state[ax + ',' + ay] = 1;
        }
    }
}

/* ---------- map generation (solvable by construction) ----------
   The generator walks a valid route first (pre-placing a few bushes so the
   route can bounce off them), then lays carrots evenly spaced along the route
   and coins on the rest, places a katana on the route with bushes in front of
   it, places mines on cells adjacent to exactly one route entry (so the
   solution arms each mine exactly once), and fills the remaining budget with
   wall/bush segments on off-route cells. A feature checklist requires the
   solution to use at least one of each object type present on the map. Every
   candidate is verified by simulating it with advance_core. */

function build_candidate(L, tierIndex, subSeed) {
    var rng = make_rng(subSeed);
    var w = L.w, h = L.h;
    var cells = fresh_grid(w, h, CELL_EMPTY);
    var coins = fresh_grid(w, h, 0);
    var wa = fresh_grid(w, h, -1);    // working arrow layer for the walk
    var wk = fresh_grid(w, h, false); // working katana layer
    var sx = 1 + ri(rng, w - 2), sy = 1 + ri(rng, h - 2); // interior start
    var sd = ri(rng, 4);
    cells[sy][sx] = CELL_START;

    // pre-place a few feature obstacles so the walk can bounce off bushes
    // and run alongside walls
    var spots = [];
    for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
            if (x !== sx || y !== sy) { spots.push({ x: x, y: y }); }
        }
    }
    shuffle(spots, rng);
    var si = 0, i;
    var preBushes = Math.min(4, L.bushes);
    var preWalls = Math.min(2, L.walls);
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
    var wpCount = 5 + ri(rng, 3);
    var empties = [];
    for (y = 0; y < h; y++) {
        for (x = 0; x < w; x++) {
            if (cells[y][x] === CELL_EMPTY) { empties.push({ x: x, y: y }); }
        }
    }
    if (empties.length) {
        waypoints.push(empties[ri(rng, empties.length)]);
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
        shuffle(waypoints, rng);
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
    var reserve = L.walls + L.bushes + L.mines + 8;
    var target = Math.min(w * h - 1 - reserve,
        L.carrots * 2 + 6 + ri(rng, 6) + Math.floor(w * h * 0.25));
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
        var cands = shuffle([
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
    var world = { w: w, h: h, cells: cells, coins: coins, arrows: wa, katanas: wk };
    var solArrows = [];
    for (i = 1; i < routeCells.length - 1; i++) {
        var dIn = dir_between(routeCells[i - 1], routeCells[i]);
        var dOut = dir_between(routeCells[i], routeCells[i + 1]);
        if (dOut !== dIn) {
            wa[routeCells[i].y][routeCells[i].x] = dOut;
            solArrows.push({ x: routeCells[i].x, y: routeCells[i].y, dir: dOut });
        }
    }
    // replay the route with advance_core so the recorded state matches exactly
    var st = { x: sx, y: sy, dir: sd, visited: {}, carrots_left: 0, mine_state: {} };
    st.visited[skey(sx, sy, sd)] = 1;
    var route = [{ x: sx, y: sy, dir: sd }];
    var entryCount = {};
    entryCount[sx + ',' + sy] = 1;
    var bounces = 0;
    var steps = 0;
    for (i = 1; i < routeCells.length; i++) {
        var ev = advance_core(st, world);
        if (ev.kind !== 'move') { break; }
        route.push({ x: ev.x, y: ev.y, dir: st.dir });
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
    if (uniq.length < L.carrots){ return null; }

    // carrots evenly spaced along the route (walk order) -> scattered, not aligned
    var carrotSet = {};
    var carrotCells = [];
    for (i = 0; i < L.carrots; i++) {
        var ci2 = Math.floor(i * uniq.length / L.carrots);
        cells[uniq[ci2].y][uniq[ci2].x] = CELL_CARROT;
        carrotSet[uniq[ci2].x + ',' + uniq[ci2].y] = 1;
        carrotCells.push(uniq[ci2]);
    }
    // carrots must not be collinear (not all on one row or one column)
    if (L.carrots >= 3) {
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
    shuffle(rest, rng);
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

    // katana on a route cell, with bushes in front of it to cut (off-route)
    var solKatanas = [];
    var bushesLeft = L.bushes - preBushes;
    if (L.katanas > 0 && route.length > 3) {
        var kBest = null, kBestScore = -1;
        for (i = 1; i < route.length - 1; i++) {
            var rc = route[i];
            if (wa[rc.y][rc.x] >= 0) { continue; } // katana and arrow cannot share a cell
            var front3 = katana_front_cells(rc.x, rc.y, rc.dir);
            var sc = 0;
            for (var f2 = 0; f2 < 3; f2++) {
                if (free_cell(front3[f2][0], front3[f2][1])) { sc++; }
            }
            if (sc > kBestScore) { kBestScore = sc; kBest = rc; }
        }
        if (kBest) {
            wk[kBest.y][kBest.x] = true;
            solKatanas.push({ x: kBest.x, y: kBest.y });
            var front3b = katana_front_cells(kBest.x, kBest.y, kBest.dir);
            for (i = 0; i < 3; i++) {
                if (free_cell(front3b[i][0], front3b[i][1]) && bushesLeft > 0) {
                    cells[front3b[i][1]][front3b[i][0]] = CELL_BUSH;
                    bushesLeft--;
                }
            }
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
    shuffle(mineArming, rng);
    shuffle(mineSafe, rng);
    var minesPlaced = 0, minesArming = 0;
    // targeted: if random candidates lack an arming spot, place one next to a
    // suitable route cell directly
    if (L.mines > 0 && mineArming.length === 0) {
        var routeOrder = shuffle(route.slice(1), rng);
        for (i = 0; i < routeOrder.length && mineArming.length === 0; i++) {
            var rc2 = routeOrder[i];
            if ((entryCount[rc2.x + ',' + rc2.y] || 0) !== 1) { continue; }
            var neigh = shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]], rng);
            for (var ni = 0; ni < 4; ni++) {
                var mx2 = rc2.x + neigh[ni][0], my2 = rc2.y + neigh[ni][1];
                if (free_cell(mx2, my2) && !(mx2 === sx - 1 && my2 === sy) ) {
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
    for (i = 0; i < L.mines && i < mineSpots.length; i++) {
        cells[mineSpots[i].y][mineSpots[i].x] = CELL_MINE;
        minesPlaced++;
        if (mineArming.indexOf(mineSpots[i]) >= 0) { minesArming++; }
    }

    // remaining walls/bushes as segments (lanes/corridors) on off-route cells
    var wallsLeft = L.walls - preWalls, guard = 0;
    while ((wallsLeft > 0 || bushesLeft > 0) && guard++ < 800) {
        var ox3 = ri(rng, w), oy3 = ri(rng, h);
        if (!free_cell(ox3, oy3)) { continue; }
        var horiz = rng() < 0.5;
        var type = (wallsLeft > 0 && (bushesLeft === 0 || rng() < 0.4)) ? CELL_WALL : CELL_BUSH;
        var len = Math.min(1 + ri(rng, 4), type === CELL_WALL ? wallsLeft : bushesLeft);
        var placed = 0;
        for (i = 0; i < len; i++) {
            var cx = ox3 + (horiz ? i : 0), cy = oy3 + (horiz ? 0 : i);
            if (!free_cell(cx, cy)) { break; }
            cells[cy][cx] = type;
            placed++;
        }
        if (type === CELL_WALL) { wallsLeft -= placed; } else { bushesLeft -= placed; }
    }
    // fill any remaining budget with single cells so tier counts are exact
    var freeSpots = [];
    for (var oy4 = 0; oy4 < h; oy4++) {
        for (var ox4 = 0; ox4 < w; ox4++) {
            if (free_cell(ox4, oy4)) { freeSpots.push({ x: ox4, y: oy4 }); }
        }
    }
    shuffle(freeSpots, rng);
    for (i = 0; i < freeSpots.length && (wallsLeft > 0 || bushesLeft > 0); i++) {
        var sp = freeSpots[i];
        var t = wallsLeft > 0 ? CELL_WALL : CELL_BUSH;
        cells[sp.y][sp.x] = t;
        if (t === CELL_WALL) { wallsLeft--; } else { bushesLeft--; }
    }

    // adjacency features: some route cell must run alongside a wall / a bush
    var wallAdj = false, bushAdj = false;
    for (i = 0; i < route.length; i++) {
        for (var dd3 = 0; dd3 < 4; dd3++) {
            var wx = route[i].x + DX[dd3], wy = route[i].y + DY[dd3];
            if (in_grid(w, h, wx, wy)) {
                if (cells[wy][wx] === CELL_WALL) { wallAdj = true; }
                if (cells[wy][wx] === CELL_BUSH) { bushAdj = true; }
            }
        }
    }
    // feature checklist: the expected path must take into account at least one
    // of each object type present on the map
    var katanaCutBush = solKatanas.length > 0 && kBestScore > 0;
    if (L.bushes > 0 && bounces === 0 && !katanaCutBush && !bushAdj){ return null; }
    if (L.walls > 0 && !wallAdj){ return null; }
    if (L.mines > 0 && minesArming === 0){ return null; }
    if (L.katanas > 0 && solKatanas.length === 0){ return null; }
    // the expected path must be complex: enough turns (arrows) to zigzag, and
    // enough of the waypoints actually visited to cover the map
    if (solArrows.length < Math.max(3, Math.min(L.carrots, 5))){ return null; }
    if (wpReached < Math.max(2, Math.ceil(waypoints.length / 3))){ return null; }

    // arrow budget = required arrows per direction + slack 0..2
    var budget = [0, 0, 0, 0];
    for (i = 0; i < solArrows.length; i++) { budget[solArrows[i].dir]++; }
    for (var d = 0; d < 4; d++) { budget[d] += ri(rng, 3); }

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
        katana_stock: L.katanas,
        time: L.time,
        carrots_total: L.carrots,
        solution: {
            arrows: solArrows,
            katanas: solKatanas,
            bounces: bounces,
            wall_adj: wallAdj,
            bush_adj: bushAdj,
            mines: minesArming,
            waypoints: wpReached,
            waypoint_total: waypoints.length,
            steps: steps
        }
    };
    return { map: map, wa: wa, wk: wk };
}

// Simulate the candidate with its working layers; accept only if it wins.
function verify_map(map, wa, wk) {
    var cells2 = [];
    for (var y = 0; y < map.h; y++) { cells2.push(map.cells[y].slice()); }
    var world = { w: map.w, h: map.h, cells: cells2, coins: map.coins, arrows: wa, katanas: wk };
    var st = {
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        visited: {}, carrots_left: map.carrots_total, mine_state: {}
    };
    st.visited[skey(st.x, st.y, st.dir)] = 1;
    arm_mines_around(st, world);
    var cap = map.w * map.h * 4 + 16;
    for (var i = 0; i < cap; i++) {
        var ev = advance_core(st, world);
        if (ev.kind === 'move' && ev.carrot && st.carrots_left === 0) { return true; }
        if (ev.kind !== 'move' && ev.kind !== 'bounce') { return false; }
    }
    return false;
}

// Deterministic fallback (a straight corridor): should never be reached,
// but guarantees generate_map always returns a winnable map.
function build_fallback(tierIndex, seed) {
    var L = LEVELS[tierIndex];
    var w = L.w, h = L.h;
    var cells = fresh_grid(w, h, CELL_EMPTY);
    var coins = fresh_grid(w, h, 0);
    cells[1][0] = CELL_START;
    for (var i = 0; i < L.carrots; i++) { cells[1][w - 1 - i] = CELL_CARROT; }
    coins[1][Math.max(1, Math.floor(w / 2))] = 2;
    return {
        tier: tierIndex, seed: seed,
        w: w, h: h, cells: cells, coins: coins,
        arrows: fresh_grid(w, h, -1),
        katanas: fresh_grid(w, h, false),
        start: { x: 0, y: 1, dir: 1 },
        budget: [1, 1, 1, 1],
        katana_stock: L.katanas,
        time: L.time,
        carrots_total: L.carrots,
        solution: { arrows: [], katanas: [], bounces: 0, wall_adj: false, bush_adj: false, mines: 0,
                    waypoints: 0, waypoint_total: 0, steps: w - 1 }
    };
}

function generate_map(tierIndex, seed) {
    var L = LEVELS[tierIndex];
    for (var attempt = 0; attempt < 200; attempt++) {
        var sub = (Math.imul(seed >>> 0, 2654435761) + attempt * 97 + 11) >>> 0;
        var cand = build_candidate(L, tierIndex, sub);
        if (cand && verify_map(cand.map, cand.wa, cand.wk)) {
            cand.map.seed = seed;
            return cand.map;
        }
    }
    return build_fallback(tierIndex, seed);
}

/* ---------- run state ---------- */

function new_run(map) {
    return {
        map: map,
        state: 'placing', // placing | running | won | lost
        reason: null,     // lost reason: 'temps' | 'mur' | 'mine' | 'sortie' | 'boucle'
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        arrows: fresh_grid(map.w, map.h, -1),
        stock: map.budget.slice(),
        katanas: fresh_grid(map.w, map.h, false),
        katana_stock: map.katana_stock,
        visited: {},
        mine_state: {},
        carrots_left: map.carrots_total,
        coins_collected: [],
        time_left: map.time,
        steps: 0
    };
}

function can_place(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    var c = run.map.cells[y][x];
    if (c === CELL_WALL || c === CELL_BUSH || c === CELL_MINE || c === CELL_START) { return false; }
    if (run.arrows[y][x] >= 0 || run.katanas[y][x]) { return false; }
    return true;
}

// dir is a direction index 0..3. Returns true when the arrow was placed.
function place_arrow(run, x, y, dir) {
    if (dir < 0 || dir > 3) { return false; }
    if (!can_place(run, x, y)) { return false; }
    if (run.stock[dir] <= 0) { return false; }
    run.arrows[y][x] = dir;
    run.stock[dir]--;
    return true;
}

function can_place_katana(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    var c = run.map.cells[y][x];
    if (c === CELL_WALL || c === CELL_BUSH || c === CELL_MINE || c === CELL_START) { return false; }
    if (run.arrows[y][x] >= 0 || run.katanas[y][x]) { return false; }
    return run.katana_stock > 0;
}

// Place a katana object on a walkable cell (own stock, one cell per object).
function place_katana(run, x, y) {
    if (!can_place_katana(run, x, y)) { return false; }
    run.katanas[y][x] = true;
    run.katana_stock--;
    return true;
}

function remove_katana(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    if (!run.katanas[y][x]) { return false; }
    run.katanas[y][x] = false;
    run.katana_stock++;
    return true;
}

// Removing an arrow refunds its stock. Returns true when one was removed.
function remove_arrow(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    var a = run.arrows[y][x];
    if (a < 0) { return false; }
    run.arrows[y][x] = -1;
    run.stock[a]++;
    return true;
}

function launch(run) {
    if (run.state !== 'placing') { return false; }
    run.state = 'running';
    run.x = run.map.start.x;
    run.y = run.map.start.y;
    run.dir = run.map.start.dir;
    run.visited = {};
    run.visited[skey(run.x, run.y, run.dir)] = 1;
    run.mine_state = {};
    run.carrots_left = run.map.carrots_total;
    run.steps = 0;
    arm_mines_around(run, {
        w: run.map.w, h: run.map.h, cells: run.map.cells,
        coins: run.map.coins, arrows: run.arrows, katanas: run.katanas
    });
    return true;
}

// Advance one cell while running. Returns the events that happened (for the
// renderer/audio); empty when not running or nothing happened.
function step_run(run) {
    if (run.state !== 'running') { return []; }
    var world = {
        w: run.map.w, h: run.map.h, cells: run.map.cells,
        coins: run.map.coins, arrows: run.arrows, katanas: run.katanas
    };
    var ev = advance_core(run, world);
    run.steps++;
    var evs = [];
    if (ev.kind === 'move') {
        if (ev.coin) {
            ev.coin_value = COIN_VALUES[ev.coin];
            run.coins_collected.push({ x: ev.x, y: ev.y, tier: ev.coin, value: ev.coin_value });
        }
        evs.push(ev);
        if (ev.carrot && run.carrots_left === 0) {
            run.state = 'won';
            evs.push({ kind: 'won', x: ev.x, y: ev.y });
        }
    } else if (ev.kind === 'bounce') {
        evs.push(ev);
    } else {
        // wall / mine / mine_boom / off_grid / loop all lose the level
        run.state = 'lost';
        run.reason = ev.kind === 'wall' ? 'mur'
            : (ev.kind === 'mine' || ev.kind === 'mine_boom') ? 'mine'
            : ev.kind === 'off_grid' ? 'sortie' : 'boucle';
        evs.push(ev);
        evs.push({ kind: 'lost', reason: run.reason });
    }
    return evs;
}

// Timer tick (seconds). The clock runs during placement and during the run.
function tick(run, dt) {
    if (run.state !== 'placing' && run.state !== 'running') { return []; }
    run.time_left -= dt;
    if (run.time_left <= 0) {
        run.time_left = 0;
        run.state = 'lost';
        run.reason = 'temps';
        return [{ kind: 'lost', reason: 'temps' }];
    }
    return [];
}

/* ---------- scoring ---------- */

function score_run(map, run) {
    if (run.state !== 'won') { return null; }
    var coins = 0;
    for (var i = 0; i < run.coins_collected.length; i++) {
        coins += run.coins_collected[i].value;
    }
    var time_bonus = Math.floor(run.time_left) * 5;
    var completion = 100 * (map.tier + 1) + (map.tier === LEVELS.length - 1 ? 500 : 0);
    return {
        coins: coins,
        time_bonus: time_bonus,
        completion: completion,
        total: coins + time_bonus + completion
    };
}

function stars_for(map, run) {
    if (run.state !== 'won') { return 0; }
    var s = 1;
    if (run.coins_collected.length === total_coins(map)) { s++; }
    if (run.time_left >= 0.3 * map.time) { s++; }
    return Math.min(3, s);
}

/* ---------- save validation ----------
   Tolerant normalizer: anything invalid makes the whole save null (the UI
   then starts fresh); partial but well-typed fields are kept. */

function is_int(n) {
    return typeof n === 'number' && isFinite(n) && Math.floor(n) === n;
}

function validate_save(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { return null; }
    if (obj.version !== SAVE_VERSION) { return null; }
    if (!is_int(obj.unlocked_level) || obj.unlocked_level < 1 || obj.unlocked_level > LEVELS.length) {
        return null;
    }
    if (typeof obj.total_score !== 'number' || !isFinite(obj.total_score) || obj.total_score < 0) {
        return null;
    }
    var stars = {}, best = {}, k, lv;
    if (obj.stars && typeof obj.stars === 'object' && !Array.isArray(obj.stars)) {
        for (k in obj.stars) {
            lv = parseInt(k, 10);
            if (is_int(lv) && lv >= 1 && lv <= LEVELS.length &&
                is_int(obj.stars[k]) && obj.stars[k] >= 0 && obj.stars[k] <= 3) {
                stars[lv] = obj.stars[k];
            }
        }
    }
    if (obj.best && typeof obj.best === 'object' && !Array.isArray(obj.best)) {
        for (k in obj.best) {
            lv = parseInt(k, 10);
            if (is_int(lv) && lv >= 1 && lv <= LEVELS.length &&
                typeof obj.best[k] === 'number' && isFinite(obj.best[k]) && obj.best[k] >= 0) {
                best[lv] = obj.best[k];
            }
        }
    }
    var settings = { sound: true, music: true };
    if (obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)) {
        if (typeof obj.settings.sound === 'boolean') { settings.sound = obj.settings.sound; }
        if (typeof obj.settings.music === 'boolean') { settings.music = obj.settings.music; }
    }
    return {
        version: SAVE_VERSION,
        unlocked_level: obj.unlocked_level,
        stars: stars,
        best: best,
        total_score: obj.total_score,
        settings: settings
    };
}
