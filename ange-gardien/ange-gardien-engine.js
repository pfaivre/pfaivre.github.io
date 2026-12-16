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
   - Collecting the last carrot wins the level immediately. Coins are bonus.
   - The timer runs from the start of the attempt (placement included). */

/* ---------- constants ---------- */

var DIR_NAMES = ['up', 'right', 'down', 'left'];
var DX = [0, 1, 0, -1];
var DY = [-1, 0, 1, 0];
var OPP = [2, 3, 0, 1]; // opposite direction index per direction

var CELL_EMPTY = 0;
var CELL_WALL = 1;   // touching a wall loses the level
var CELL_BUSH = 2;   // bounces Toudou back
var CELL_CARROT = 3;
var CELL_START = 4;  // walkable, but no arrow may be placed on it

var COIN_VALUES = [0, 10, 25, 50]; // indexed by coin tier 1..3

var SAVE_VERSION = 1;
var SAVE_KEY = 'ange-gardien-save-v1';

// 18 difficulty tiers (SPEC.md §4). time in seconds (the original started at
// one minute); counts are per map.
var LEVELS = [
    { w: 5,  h: 5, carrots: 1, bushes: 0, walls: 0, time: 60 },
    { w: 5,  h: 5, carrots: 2, bushes: 1, walls: 0, time: 60 },
    { w: 6,  h: 5, carrots: 2, bushes: 1, walls: 1, time: 55 },
    { w: 6,  h: 5, carrots: 3, bushes: 2, walls: 1, time: 55 },
    { w: 6,  h: 6, carrots: 3, bushes: 2, walls: 2, time: 50 },
    { w: 7,  h: 6, carrots: 3, bushes: 3, walls: 2, time: 50 },
    { w: 7,  h: 6, carrots: 4, bushes: 3, walls: 3, time: 45 },
    { w: 7,  h: 6, carrots: 4, bushes: 4, walls: 3, time: 45 },
    { w: 8,  h: 6, carrots: 4, bushes: 4, walls: 4, time: 40 },
    { w: 8,  h: 6, carrots: 5, bushes: 4, walls: 4, time: 40 },
    { w: 8,  h: 7, carrots: 5, bushes: 5, walls: 5, time: 40 },
    { w: 8,  h: 7, carrots: 5, bushes: 5, walls: 5, time: 35 },
    { w: 9,  h: 7, carrots: 6, bushes: 5, walls: 6, time: 35 },
    { w: 9,  h: 7, carrots: 6, bushes: 6, walls: 6, time: 30 },
    { w: 9,  h: 7, carrots: 7, bushes: 6, walls: 7, time: 30 },
    { w: 9,  h: 8, carrots: 7, bushes: 6, walls: 7, time: 30 },
    { w: 9,  h: 8, carrots: 8, bushes: 7, walls: 8, time: 25 },
    { w: 10, h: 8, carrots: 8, bushes: 7, walls: 8, time: 25 }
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

/* ---------- core step simulation ----------
   Shared by the real run (step_run) and by map verification, so a verified
   map is guaranteed to behave identically under both. Mutates st, which must
   hold {x, y, dir, visited, carrots_left}. Returns one event object. */

function advance_core(st, map, arrows) {
    var nx = st.x + DX[st.dir];
    var ny = st.y + DY[st.dir];
    if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) {
        return { kind: 'off_grid', x: st.x, y: st.y, dir: st.dir };
    }
    var c = map.cells[ny][nx];
    if (c === CELL_WALL) {
        return { kind: 'wall', x: st.x, y: st.y, dir: st.dir };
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
    var a = arrows[ny][nx];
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
    var coin = map.coins[ny][nx];
    if (coin > 0) { ev.coin = coin; }
    return ev;
}

/* ---------- map generation (solvable by construction) ----------
   The generator first walks a valid route from the start (turns become the
   required arrows, bushes are bounced off), then lays carrots and coins on
   route cells and derives the arrow budget = required + slack. Every accepted
   candidate is verified by simulating it with advance_core, so a generated map
   is always winnable with its recorded solution. */

function build_candidate(L, tierIndex, subSeed) {
    var rng = make_rng(subSeed);
    var w = L.w, h = L.h;
    var cells = fresh_grid(w, h, CELL_EMPTY);
    var coins = fresh_grid(w, h, 0);
    var wa = fresh_grid(w, h, -1); // working arrow layer for the walk
    var sx = 1 + ri(rng, w - 2), sy = 1 + ri(rng, h - 2); // interior: first step never dead
    var sd = ri(rng, 4);
    cells[sy][sx] = CELL_START;

    // Random walk driven by the same advance_core the real run uses, so the
    // recorded route is exactly what the simulation will do. At each step the
    // only choice is the arrow placed on the next cell (arrows redirect when
    // stepped on): try none / each direction, keep the first outcome that is
    // a move or a bounce, undo the rest.
    var view = { w: w, h: h, cells: cells, coins: coins };
    // one-step lookahead: would the cell ahead of this state be survivable?
    // (enterable, bush for a bounce; off-grid / wall / start are dead ends)
    function safe_after(s2) {
        var ax = s2.x + DX[s2.dir], ay = s2.y + DY[s2.dir];
        if (ax < 0 || ay < 0 || ax >= w || ay >= h) { return false; }
        var c = cells[ay][ax];
        return c !== CELL_WALL && c !== CELL_START;
    }
    var st = { x: sx, y: sy, dir: sd, visited: {}, carrots_left: 0 };
    st.visited[skey(sx, sy, sd)] = 1;
    var visitedCells = {};
    visitedCells[sx + ',' + sy] = 1;
    var route = [{ x: sx, y: sy }];
    var solArrows = [];
    var target = L.carrots * 2 + 4 + ri(rng, 5);
    var maxSteps = w * h * 3;
    var steps = 0;
    while (steps < target && steps < maxSteps) {
        var nx = st.x + DX[st.dir], ny = st.y + DY[st.dir];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) { break; } // off-grid ahead: dead end
        var ahead = cells[ny][nx];
        if (ahead === CELL_WALL) { break; }                     // wall ahead: dead end
        if (ahead === CELL_START) { break; }                    // never route through the start
        var hadArrow = wa[ny][nx]; // pre-existing arrow on the next cell (re-entry)
        // an arrow may only be placed on a cell never entered before: placing
        // one on an already-visited cell would change its first entry too,
        // and the simulation would no longer replay the walk
        var options;
        if (ahead === CELL_BUSH || hadArrow >= 0 || visitedCells[nx + ',' + ny]) {
            options = [null];                                   // forced: bounce, fixed arrow, revisit
        } else {
            options = shuffle([null, 0, 1, 2, 3], rng);
        }
        // try every option with advance_core; keep the accepted ones, safe first
        var tries = [];
        for (var ci = 0; ci < options.length; ci++) {
            var opt = options[ci];
            if (opt !== null && opt === st.dir) { opt = null; }  // same as no arrow
            var st2 = { x: st.x, y: st.y, dir: st.dir, carrots_left: 0, visited: {} };
            for (var vk in st.visited) { st2.visited[vk] = 1; }
            wa[ny][nx] = (opt !== null) ? opt : hadArrow; // each try sees its own arrow
            var ev = advance_core(st2, view, wa);
            if (ev.kind === 'move' || ev.kind === 'bounce') {
                // prefer tries that keep going and step onto a fresh cell
                var safe = safe_after(st2) &&
                    (ev.kind === 'bounce' || !visitedCells[ev.x + ',' + ev.y]);
                tries.push({ opt: opt, st2: st2, ev: ev, safe: safe });
            }
        }
        wa[ny][nx] = hadArrow; // restore; re-applied when a try is committed below
        if (tries.length === 0) { break; }
        tries.sort(function(a, b) { return (b.safe ? 1 : 0) - (a.safe ? 1 : 0); });
        var t0 = tries[0];
        if (t0.opt !== null) { wa[ny][nx] = t0.opt; solArrows.push({ x: nx, y: ny, dir: t0.opt }); }
        st = t0.st2;
        if (t0.ev.kind === 'move') {
            route.push({ x: t0.ev.x, y: t0.ev.y });
            visitedCells[t0.ev.x + ',' + t0.ev.y] = 1;
        }
        steps++;
    }
    // the route may cross the same cell twice with different facings; dedupe
    var seen = {}, uniq = [], i;
    for (i = 1; i < route.length; i++) {
        var ck = route[i].x + ',' + route[i].y;
        if (!seen[ck]) { seen[ck] = 1; uniq.push(route[i]); }
    }
    if (uniq.length < L.carrots) { return null; } // not enough room for carrots

    // carrots on route cells (never the start), coins on the remaining ones
    var tail = shuffle(uniq, rng);
    for (i = 0; i < L.carrots; i++) {
        cells[tail[i].y][tail[i].x] = CELL_CARROT;
    }
    var rest = tail.slice(L.carrots);
    shuffle(rest, rng);
    var coinCount = Math.min(rest.length, 2 + (tierIndex >= 5 ? 1 : 0) + (tierIndex >= 11 ? 1 : 0));
    for (i = 0; i < coinCount; i++) {
        coins[rest[i].y][rest[i].x] = rng() < 0.5 ? 1 : (rng() < 0.7 ? 2 : 3);
    }

    // obstacles go on cells the route does not use (never on the start):
    // they shape the map without ever breaking the constructed solution
    var used = {};
    used[sx + ',' + sy] = 1;
    for (i = 0; i < uniq.length; i++) { used[uniq[i].x + ',' + uniq[i].y] = 1; }
    var spots = [];
    for (var oy = 0; oy < h; oy++) {
        for (var ox = 0; ox < w; ox++) {
            if (!used[ox + ',' + oy]) { spots.push({ x: ox, y: oy }); }
        }
    }
    shuffle(spots, rng);
    var si = 0;
    for (i = 0; i < L.walls && si < spots.length; i++, si++) {
        cells[spots[si].y][spots[si].x] = CELL_WALL;
    }
    for (i = 0; i < L.bushes && si < spots.length; i++, si++) {
        cells[spots[si].y][spots[si].x] = CELL_BUSH;
    }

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
        arrows: fresh_grid(w, h, -1), // player layer, empty at start
        start: { x: sx, y: sy, dir: sd },
        budget: budget,
        time: L.time,
        carrots_total: L.carrots,
        solution: { arrows: solArrows, steps: steps }
    };
    return { map: map, wa: wa };
}

// Simulate the candidate with its working arrows; accept only if it wins.
function verify_map(map, wa) {
    var st = {
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        visited: {}, carrots_left: map.carrots_total
    };
    st.visited[skey(st.x, st.y, st.dir)] = 1;
    var cap = map.w * map.h * 4 + 16;
    for (var i = 0; i < cap; i++) {
        var ev = advance_core(st, map, wa);
        if (ev.kind === 'move' && ev.carrot && st.carrots_left === 0) { return true; }
        if (ev.kind !== 'move' && ev.kind !== 'bounce') { return false; }
    }
    return false;
}

// Deterministic fallback (a straight corridor): should never be reached,
// but guarantees generate_map always returns a winnable map.
function build_fallback(tierIndex, seed) {
    var L = LEVELS[tierIndex];
    var w = Math.max(L.w, L.carrots + 2), h = 3;
    var cells = fresh_grid(w, h, CELL_EMPTY);
    var coins = fresh_grid(w, h, 0);
    cells[1][0] = CELL_START;
    for (var i = 0; i < L.carrots; i++) { cells[1][w - 1 - i] = CELL_CARROT; }
    coins[1][Math.max(1, Math.floor(w / 2))] = 2;
    return {
        tier: tierIndex, seed: seed,
        w: w, h: h, cells: cells, coins: coins,
        arrows: fresh_grid(w, h, -1),
        start: { x: 0, y: 1, dir: 1 },
        budget: [1, 1, 1, 1],
        time: L.time,
        carrots_total: L.carrots,
        solution: { arrows: [], steps: w - 1 }
    };
}

function generate_map(tierIndex, seed) {
    var L = LEVELS[tierIndex];
    for (var attempt = 0; attempt < 200; attempt++) {
        var sub = (Math.imul(seed >>> 0, 2654435761) + attempt * 97 + 11) >>> 0;
        var cand = build_candidate(L, tierIndex, sub);
        if (cand && verify_map(cand.map, cand.wa)) {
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
        reason: null,     // lost reason: 'temps' | 'mur' | 'sortie' | 'boucle'
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        arrows: fresh_grid(map.w, map.h, -1),
        stock: map.budget.slice(),
        visited: {},
        carrots_left: map.carrots_total,
        coins_collected: [],
        time_left: map.time,
        steps: 0
    };
}

function can_place(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (x < 0 || y < 0 || x >= run.map.w || y >= run.map.h) { return false; }
    var c = run.map.cells[y][x];
    if (c === CELL_WALL || c === CELL_BUSH || c === CELL_START) { return false; }
    if (run.arrows[y][x] >= 0) { return false; }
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

// Removing an arrow refunds its stock. Returns true when one was removed.
function remove_arrow(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (x < 0 || y < 0 || x >= run.map.w || y >= run.map.h) { return false; }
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
    run.carrots_left = run.map.carrots_total;
    run.steps = 0;
    return true;
}

// Advance one cell while running. Returns the events that happened (for the
// renderer/audio); empty when not running or nothing happened.
function step_run(run) {
    if (run.state !== 'running') { return []; }
    var ev = advance_core(run, run.map, run.arrows);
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
        // wall / off_grid / loop all lose the level
        run.state = 'lost';
        run.reason = ev.kind === 'wall' ? 'mur' : (ev.kind === 'off_grid' ? 'sortie' : 'boucle');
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
