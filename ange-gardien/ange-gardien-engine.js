/* ange-gardien-engine.js — pure game logic for Ange gardien. No DOM, no canvas,
   no storage: this file only defines data and functions, so it is headless-safe
   and the gjs test suite loads it with new Function(src + export statement).
   On the page it is the first of the game scripts, loaded before
   ange-gardien-gen.js / ange-gardien-save.js / ange-gardien-render.js /
   ange-gardien-audio.js / ange-gardien-ui.js, all in one shared global scope
   like every other page script.

   Model: a map is a plain object built by generate_map (deterministic in
   (tier, seed)); a run is the mutable per-attempt state from new_run. The
   simulation is step-based and deterministic: step_run() advances Toudou one
   cell per call; the renderer interpolates between steps for fluid motion.

   Rules (validated against Prizee fan archives, see SPEC.md §2):
   - Toudou walks one cell per step in his current direction; a player arrow on
     the entered cell turns him AND is consumed (removed from the board, A14).
   - Bush: bounces him (demi-tour, no cell entered). Raised wall: touching it
     loses the level. Lowered wall: walkable (A17). Stepping off the grid loses
     the level. Revisiting the same (cell, facing) state loses the level
     ("boucle").
   - Toggle cell (A17): stepping on it flips every wall raised <-> lowered.
   - Cut grass (A16): walkable, but no arrow/katana may be placed on it.
   - Mine: a mine is triggered by walking NEXT TO it (4-neighborhood): the first
     adjacent pass arms it, a second adjacent pass makes it explode (level
     lost). Stepping on the mine cell itself also loses the level.
   - Katana: a placed object (own stock). When Toudou lands on a katana cell, the
     katana is consumed and cuts the bushes on the 3 cells in front of him
     (front, front-left diagonal, front-right diagonal, relative to his facing
     after any arrow turn on that cell).
   - Collecting the last carrot wins the level immediately. Coins are bonus.
   - Vegetable (A18, Jackpotager): at most one per map, on the solution path
     before the last carrot; stepping on it collects it once per attempt (event
     `vegetable` with the id) — it is NOT a win condition.
   - The timer runs from the start of the attempt (placement included). At 0 it
     does NOT lose the level: Toudou auto-launches with the current placement
     (A15); the loss then only comes from the usual causes above.
   - A20: a run can be stopped at any time (button / key), and a loss (wall,
     mine, off-grid, loop) is NOT game over: Toudou poofs back to his start
     cell (fog animation) and the attempt continues in placement phase — same
     map, consumed arrows stay consumed, walls stay in their current state, and
     the timer is not affected. "Recommencer" starts a fresh attempt (same map,
     timer reset). */

/* ---------- constants ---------- */

var DIR_NAMES = ['up', 'right', 'down', 'left'];
var DX = [0, 1, 0, -1];
var DY = [-1, 0, 1, 0];
var OPP = [2, 3, 0, 1]; // opposite direction index per direction

var CELL_EMPTY = 0;
var CELL_WALL = 1;   // raised wall: touching it loses the level (A17)
var CELL_BUSH = 2;   // bounces Toudou back; cuttable by a katana
var CELL_CARROT = 3;
var CELL_START = 4;  // walkable, but no arrow/katana may be placed on it
var CELL_MINE = 5;   // arms when Toudou walks next to it, explodes on 2nd pass
var CELL_CUT_GRASS = 6; // walkable, but no arrow/katana may be placed on it (A16)
var CELL_WALL_DOWN = 7; // lowered wall: walkable (A17)
var CELL_TOGGLE = 8;    // stepping on it flips all walls raised <-> lowered (A17)
var CELL_VEGETABLE = 9; // Jackpotager vegetable (A18): walkable, collected on entry, blocks item placement

var COIN_VALUES = [0, 10, 25, 50]; // indexed by coin tier 1..3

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

function rand_int(rng, n) { return Math.floor(rng() * n); } // random int in [0, n)

function shuffle_arr(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
        var j = rand_int(rng, i + 1);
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

function copy_grid(g) {
    var c = [];
    for (var y = 0; y < g.length; y++) { c.push(g[y].slice()); }
    return c;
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
   map behaves identically under both. world = make_world(map, arrows, katanas)
   = {w, h, cells, coins, arrows, katanas, vegetable} — cells/katanas are
   mutated by katana cuts. st = {x, y, dir,
   visited, carrots_left, mine_state} is mutated. Returns one event object. */

// Canonical world view handed to advance_core: built from the map plus the
// current player layers. arrows are consumed (A14); the Jackpotager vegetable
// id comes from the map (A18).
function make_world(map, arrows, katanas) {
    return {
        w: map.w, h: map.h, cells: map.cells,
        coins: map.coins, arrows: arrows, katanas: katanas,
        vegetable: map.vegetable || null
    };
}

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
    if (a >= 0) {
        // A14: a player arrow is consumed when Toudou walks on it
        world.arrows[ny][nx] = -1;
        ev.arrow_consumed = a;
    }
    if (c === CELL_TOGGLE) {
        // A17: stepping on the toggle flips every wall raised <-> lowered
        var flipped = 0;
        for (var ty = 0; ty < world.h; ty++) {
            for (var tx = 0; tx < world.w; tx++) {
                if (world.cells[ty][tx] === CELL_WALL) {
                    world.cells[ty][tx] = CELL_WALL_DOWN; flipped++;
                } else if (world.cells[ty][tx] === CELL_WALL_DOWN) {
                    world.cells[ty][tx] = CELL_WALL; flipped++;
                }
            }
        }
        ev.toggle = { x: nx, y: ny, flipped: flipped };
    }
    if (c === CELL_CARROT) {
        // a carrot is eaten once: the cell may legally be re-entered with another
        // facing (only (cell, facing) repeats are loops), so track taken carrots
        if (!st.carrot_taken) { st.carrot_taken = {}; }
        var ctk = nx + ',' + ny;
        if (!st.carrot_taken[ctk]) {
            st.carrot_taken[ctk] = 1;
            st.carrots_left--;
            ev.carrot = true;
        }
    }
    var coin = world.coins[ny][nx];
    if (coin > 0) {
        // like carrots, a coin is collected once per attempt (A20: relaunches
        // within the same attempt must not collect it again)
        if (!st.coins_taken) { st.coins_taken = {}; }
        var ctk2 = nx + ',' + ny;
        if (!st.coins_taken[ctk2]) {
            st.coins_taken[ctk2] = 1;
            ev.coin = coin;
        }
    }
    if (c === CELL_VEGETABLE && !st.vegetable_taken) {
        // A18: Jackpotager vegetable — collected once per attempt (like carrots
        // and coins, a relaunch within the same attempt must not re-collect);
        // not a win condition
        st.vegetable_taken = true;
        // A18 invariant: a CELL_VEGETABLE always has map.vegetable (pinned by tests)
        ev.vegetable = world.vegetable.id;
    }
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
    // A5: collecting the last carrot wins immediately — the win takes precedence
    // over a mine explosion on the same step (this step may also pass next to an
    // already-armed mine)
    if (ev.carrot && st.carrots_left === 0) { return ev; }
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
function arm_mines_around(st, map) {
    for (var dd = 0; dd < 4; dd++) {
        var ax = st.x + DX[dd], ay = st.y + DY[dd];
        if (in_grid(map.w, map.h, ax, ay) && map.cells[ay][ax] === CELL_MINE) {
            st.mine_state[ax + ',' + ay] = 1;
        }
    }
}

/* ---------- run state ---------- */

function new_run(map) {
    return {
        map: map,
        state: 'placing', // placing | running | won (a loss poofs back to 'placing', A20)
        reason: null,     // last poof reason: 'stop' | 'mur' | 'mine' | 'sortie' | 'boucle' (never 'temps', A15)
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        arrows: fresh_grid(map.w, map.h, -1),
        stock: map.budget.slice(),
        katanas: fresh_grid(map.w, map.h, false),
        katana_stock: map.katana_stock,
        placed_arrows: null,  // placement snapshot taken at each launch (A20)
        placed_katanas: null,
        visited: {},
        mine_state: {},
        carrots_left: map.carrots_total,
        carrot_taken: {},
        coins_taken: {},
        coins_collected: [],
        vegetable_taken: false, // A18: once per attempt, persists across relaunches (A20)
        time_left: map.time,
        auto_launched: false, // A15: the 0 s auto-launch happens once per attempt
        steps: 0
    };
}

// cells that reject placed items: everything except EMPTY and CARROT (A16: cut
// grass included; A17: both wall kinds and the toggle included; A18: vegetable)
function cell_blocks_item(c) { return c !== CELL_EMPTY && c !== CELL_CARROT; }

// what already occupies a cell: 'arrow' | 'katana' | null
function occupied_at(run, x, y) {
    if (!in_grid(run.map.w, run.map.h, x, y)) { return null; }
    if (run.arrows[y][x] >= 0) { return 'arrow'; }
    if (run.katanas[y][x]) { return 'katana'; }
    return null;
}

function can_place(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    if (cell_blocks_item(run.map.cells[y][x])) { return false; }
    if (occupied_at(run, x, y)) { return false; }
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
    if (cell_blocks_item(run.map.cells[y][x])) { return false; }
    if (occupied_at(run, x, y)) { return false; }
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

function launch_run(run) {
    if (run.state !== 'placing') { return false; }
    run.state = 'running';
    run.reason = null;
    run.x = run.map.start.x;
    run.y = run.map.start.y;
    run.dir = run.map.start.dir;
    // per-run-phase state resets; per-attempt state (carrots/coins collected,
    // consumed arrows, cut bushes, flipped walls, timer) persists across relaunches
    // within the same attempt (A20)
    run.visited = {};
    run.visited[skey(run.x, run.y, run.dir)] = 1;
    run.mine_state = {};
    run.steps = 0;
    // snapshot the current placement: poof_back restores it (A20)
    run.placed_arrows = copy_grid(run.arrows);
    run.placed_katanas = copy_grid(run.katanas);
    arm_mines_around(run, run.map);
    return true;
}

// A20: send Toudou back to his start cell with a poof; the attempt continues
// in placement phase (same map, timer unaffected). Used by stop_run and by the
// loss branch of step_run — a loss is never game over. Player-placed items
// (arrows, katanas) return on the map: the placement snapshot taken at launch
// is restored (owner decision 2026-12-17). Board effects of the run (cut bushes,
// flipped walls, collected carrots/coins) stay as they are.
function poof_back(run, reason, x, y) {
    run.reason = reason;
    run.state = 'placing';
    run.x = run.map.start.x;
    run.y = run.map.start.y;
    run.dir = run.map.start.dir;
    if (run.placed_arrows) { run.arrows = copy_grid(run.placed_arrows); }
    if (run.placed_katanas) { run.katanas = copy_grid(run.placed_katanas); }
    return { kind: 'poof', reason: reason, x: x, y: y };
}

// Stop the run on demand (button / S key). Returns the poof event, or []
// when not running.
function stop_run(run) {
    if (run.state !== 'running') { return []; }
    return [poof_back(run, 'stop', run.x, run.y)];
}

// Advance one cell while running. Returns the events that happened (for the
// renderer/audio); empty when not running or nothing happened.
function step_run(run) {
    if (run.state !== 'running') { return []; }
    var world = make_world(run.map, run.arrows, run.katanas);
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
            run.reason = null;
            evs.push({ kind: 'won', x: ev.x, y: ev.y });
        }
    } else if (ev.kind === 'bounce') {
        evs.push(ev);
    } else {
        // wall / mine / mine_boom / off_grid / loop: not game over (A20) —
        // Toudou poofs back to the start cell, the attempt goes on
        var reason = ev.kind === 'wall' ? 'mur'
            : (ev.kind === 'mine' || ev.kind === 'mine_boom') ? 'mine'
            : ev.kind === 'off_grid' ? 'sortie' : 'boucle';
        evs.push(ev);
        evs.push(poof_back(run, reason, ev.x, ev.y));
    }
    return evs;
}

// Timer tick (seconds). The clock runs during placement and during the run.
// A15: at 0 the level is NOT lost — while still placing, Toudou auto-launches
// with the current arrows (as if "Lancer" was pressed); while running, the
// clock just stops at 0 and the loss can only come from the usual causes.
function tick_timer(run, dt) {
    if (run.state !== 'placing' && run.state !== 'running') { return []; }
    run.time_left -= dt;
    if (run.time_left <= 0) {
        run.time_left = 0;
        if (run.state === 'placing' && !run.auto_launched) {
            run.auto_launched = true; // once per attempt: no launch->poof->launch loop at 0 s
            launch_run(run);
            return [{ kind: 'auto_launch' }];
        }
        return [];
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
