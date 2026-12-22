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
   - Bush: bounces him (demi-tour, no cell entered). Raised wall, mine, stepping
     off the grid and revisiting the same (cell, facing) state ("boucle") all
     POOF him back to his start cell — stop-like, the attempt continues on the
     same map (owner decision 2026-12-18). Lowered wall: walkable (A17).
   - Toggle cell (A17): stepping on it flips every wall raised <-> lowered.
   - Cut grass (A16): walkable; NO arrow/katana may be placed on it (owner
     decision 2026-12-19 — placing an arrow on cut grass was reported as a bug;
     matches the generator, which keeps solution items off cut grass). Carrots
     CAN grow on cut grass (CELL_CARROT_CUT, owner request 2026-12-20): the
     cell is walkable, the carrot is eaten like on plain grass, and the cut
     rule still refuses player items there. Bushes CAN grow on cut grass too
     (CELL_BUSH_CUT, owner request 2026-12-21): the bush bounces Toudou like
     on plain grass, a katana cut leaves CELL_CUT_GRASS behind, and the cut
     rule still refuses player items there.
   - Mine: a mine is triggered by walking NEXT TO it (4-neighborhood): the first
     adjacent pass arms it, a second adjacent pass makes it explode (poof).
     Stepping on the mine cell itself also explodes (poof).
   - Katana: a placed object (own stock). When Toudou lands on a katana cell, the
     katana is consumed and cuts the bush on the cell directly in front of him
     (relative to his facing after any arrow turn on that cell).
   - Collecting the last carrot wins the level immediately. Coins are bonus.
   - Vegetable (A18, Jackpotager): at most one per map, on the solution path
     before the last carrot; stepping on it collects it once per attempt (event
     `vegetable` with the id) — it is NOT a win condition.
   - A19 boutique options modify the attempt at start (new_run's options):
     Flèche+ = +1 joker arrow per level (spendable in any direction), Katana+ =
     +katana stock, Katana infini = ∞, Sablier = +15 s per level (max 4,
     time_total), Aimant = coins within 1 cell (8-neighborhood) are
     auto-collected (ev.aimant_coins). Coin pickups
     also feed the save's coin wallet (credit_coin_wallet), the only shop
     currency; buy_option spends it on the BUYABLES.
   - The timer runs from the start of the attempt (placement included). At 0,
     while placing, Toudou auto-launches once with the current placement (A15).
   - Wall / mine / off-grid / loop poof Toudou back to his start cell (stop-like, the
     attempt continues on the same map — owner decision 2026-12-18: a simple restart,
     not game over; the loop "Toudou tourne en rond !" is just another failure, back to
     the base) — but ONLY while time remains. Once the clock is out (time_left <= 0),
     any failure in the run in progress (auto-launched or manual) ends the run in
     state 'lost' (reason 'temps' — game over, A15/A20).
     The UI's STOP button goes through stop_run (below): a voluntary poof back
     through this same path (reason 'stop') while time remains, and a FORFEIT —
     the same 'lost'/'temps' game over as any failure at 0 s — once the clock is
     out (owner decision 2026-12-20, thermos review: an escapable final run
     allowed endless zero-clock planning/retries).
     "Nouvelle carte" (N) rerolls the map. */

/* ---------- constants ---------- */

var DIR_NAMES = ['up', 'right', 'down', 'left'];
var DX = [0, 1, 0, -1];
var DY = [-1, 0, 1, 0];
var OPP = [2, 3, 0, 1]; // opposite direction index per direction
var NEIGH8 = [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]]; // 8-neighborhood offsets (A19 aimant)

var CELL_EMPTY = 0;
var CELL_WALL = 1;   // raised wall: touching it loses the level (A17)
var CELL_BUSH = 2;   // bounces Toudou back; cuttable by a katana
var CELL_CARROT = 3;
var CELL_START = 4;  // walkable, but no arrow/katana may be placed on it
var CELL_MINE = 5;   // arms when Toudou walks next to it, explodes on 2nd pass
var CELL_CUT_GRASS = 6; // walkable; no item may be placed on it (A16, owner decision 2026-12-19)
var CELL_WALL_DOWN = 7; // lowered wall: walkable (A17)
var CELL_TOGGLE = 8;    // stepping on it flips all walls raised <-> lowered (A17)
var CELL_VEGETABLE = 9; // Jackpotager vegetable (A18): walkable, collected on entry, item placement allowed (like carrots)
var CELL_CARROT_CUT = 10; // carrot growing on cut grass (owner request 2026-12-20): walkable, eaten like a carrot; the A16 cut rule still refuses player items on the cell
var CELL_BUSH_CUT = 11; // bush growing on cut grass (owner request 2026-12-21): bounces like a bush, cuttable by a katana (leaves CELL_CUT_GRASS); the A16 cut rule still refuses player items on the cell

// Canonical cell-class predicates (owner request 2026-12-20, thermos review):
// a carrot growing on cut grass (CELL_CARROT_CUT) is BOTH a carrot (eaten,
// counted, drawn) and cut terrain (autotiled as cut, refuses placed items);
// a bush growing on cut grass (CELL_BUSH_CUT, owner request 2026-12-21) is
// BOTH a bush (bounces, katana-cuttable, drawn) and cut terrain.
// Every consumer uses these instead of hand-rolled CELL_X || CELL_X_CUT
// pairs, which already drifted once (a test matched only CELL_CARROT).
function is_carrot_cell(c) { return c === CELL_CARROT || c === CELL_CARROT_CUT; }
function is_bush_cell(c) { return c === CELL_BUSH || c === CELL_BUSH_CUT; }
function is_cut_cell(c) { return c === CELL_CUT_GRASS || c === CELL_CARROT_CUT || c === CELL_BUSH_CUT; }

var COIN_VALUES = [0, 10, 25, 50]; // indexed by coin tier 1..3

// failure event kind -> poof reason (A20: every failure is stop-like while time
// remains; at 0 s the same failure is the final loss, reason 'temps')
var POOF_REASON = { loop: 'boucle', wall: 'mur', mine: 'mine', mine_boom: 'mine', off_grid: 'sortie' };

/* ---------- boutique (A19) ----------
   Permanent per-save unlocks bought with the coin wallet (coin_wallet), the
   only shop currency — fed exclusively by coin pickups (credit_coin_wallet).
   No real money. Leveled options (max 3) cost an escalating price per level;
   one-shot options (max 1) are stored as booleans in save.options. */
var BUYABLES = [
    { id: 'fleche_plus',    name: 'Flèche +',   icon: 'shop-fleche',        max: 3, prices: [50, 100, 200],
      desc: '+1 flèche joker par niveau acheté (direction au choix)' },
    { id: 'katana_plus',    name: 'Katana +',   icon: 'shop-katana',        max: 3, prices: [50, 100, 200],
      desc: '+1 katana en stock, par niveau acheté' },
    { id: 'katana_infini', name: 'Katana ∞',   icon: 'shop-katana-infini', max: 1, prices: [1000],
      desc: 'Katanas illimités' },
    { id: 'sablier',        name: 'Sablier',    icon: 'shop-sablier',       max: 4, prices: [150, 300, 600, 1200],
      desc: '+15 s sur chaque niveau, par niveau acheté' },
    { id: 'aimant',         name: 'Aimant',     icon: 'shop-aimant',        max: 1, prices: [150],
      desc: 'Les pièces à 1 case autour de Toudou sont ramassées automatiquement' }
];
var OPTION_DEFAULTS = { fleche_plus: 0, katana_plus: 0, katana_infini: false, sablier: 0, aimant: false };

// BUYABLES is the single source of truth for the boutique schema: id lookup via
// BUYABLE_BY_ID, defaults via default_options, level normalization via
// option_level — shared by buy_option, the shop UI and the save validation.
var BUYABLE_BY_ID = {};
for (var bi = 0; bi < BUYABLES.length; bi++) { BUYABLE_BY_ID[BUYABLES[bi].id] = BUYABLES[bi]; }

function default_options() {
    var o = {};
    for (var k in OPTION_DEFAULTS) { o[k] = OPTION_DEFAULTS[k]; }
    return o;
}

// int level of an owned option: leveled options are ints, one-shot (max 1)
// options are booleans; junk (negative, NaN, non-number) counts as 0
function option_level(raw) {
    var lv = (typeof raw === 'boolean') ? (raw ? 1 : 0) : (raw | 0);
    return lv < 0 ? 0 : lv;
}

// Buy a boutique option from the save's coin wallet. Mutates the save only on
// success. Returns { ok, reason?, price?, level?, buyable? } — reason 'unknown' |
// 'max' | 'funds' on failure (save untouched).
function buy_option(save, id) {
    var b = BUYABLE_BY_ID[id];
    if (!b) { return { ok: false, reason: 'unknown' }; }
    var cur = option_level(save.options ? save.options[id] : undefined);
    if (cur >= b.max) { return { ok: false, reason: 'max' }; }
    var price = b.prices[cur]; // cur < b.max and prices.length === b.max: always a real price
    var wallet = (typeof save.coin_wallet === 'number' && isFinite(save.coin_wallet)) ? save.coin_wallet : 0;
    if (wallet < price) { return { ok: false, reason: 'funds', price: price }; }
    if (!save.options || typeof save.options !== 'object') { save.options = default_options(); }
    save.coin_wallet = wallet - price;
    save.options[id] = (b.max === 1) ? true : (cur + 1);
    return { ok: true, price: price, level: save.options[id], buyable: b };
}

// A19: bonuses the owned options give on an attempt (SPEC §3.2) — flat per
// level. Returns { arrows_wild: +n joker arrows (any direction),
// katana: +n or Infinity, time: +s (15 per sablier level), aimant }.
function apply_options(options) {
    var o = options || {};
    var f = option_level(o.fleche_plus);
    var kat = o.katana_infini ? Infinity : option_level(o.katana_plus);
    return {
        arrows_wild: f,                     // Flèche+ : +1 joker arrow per level
        katana: kat,
        time: 15 * option_level(o.sablier), // Sablier : +15 s per level (max 4)
        aimant: !!o.aimant
    };
}

// §6/A19: a coin pickup feeds the coin wallet (boutique currency) as well as
// the run score. Returns the new balance.
function credit_coin_wallet(save, value) {
    if (!(value > 0)) { return save.coin_wallet; }
    var w = (typeof save.coin_wallet === 'number' && isFinite(save.coin_wallet)) ? save.coin_wallet : 0;
    save.coin_wallet = w + value;
    return save.coin_wallet;
}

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

// Bush sprite variants (graphics lab): four 24x36 bushes — bush-a « touffes »
// (big clumps), bush-b « feuilles » (small leaves), bush-c « mixte » (both),
// bush-d « dôme » (single central peak + leaf-fringed edges, owner request
// 2026-12-21).
// Each bush cell picks one via cell_hash (see below). No save-format change:
// maps are regenerated from (tier, seed).
var BUSH_SPRITES = ['bush-a', 'bush-b', 'bush-c', 'bush-d'];
// Shared per-cell hash (map seed + coordinates): deterministic per map, so a
// given map always renders the same variants (poof/STOP retry, URL #seed) while a
// new seed (N) reshuffles them. A missing seed hashes as 0.
function cell_hash(seed, x, y) {
    var h = ((seed >>> 0) ^ Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
}
function bush_sprite_index(seed, x, y) {
    return cell_hash(seed, x, y) % BUSH_SPRITES.length;
}

// Carrot orientation (graphics lab): the 24x24 carrot lies horizontally, so
// each carrot cell is mirrored or not — picked deterministically from the map
// seed + coordinates like the bush variants (same map, same orientations).
// Returns 1 when the sprite must be flipped horizontally, 0 otherwise.
// Bit 1 of the hash, not bit 0: measured over 100 seed pairs, bit 0 only
// reshuffles ~44% of cells between adjacent seeds while bit 1 reshuffles
// ~63% (both are balanced ~50/50 within a map).
function carrot_flipped(seed, x, y) {
    return (cell_hash(seed, x, y) >>> 1) % 2;
}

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

// the cell a katana cuts when Toudou lands on (x, y) facing dir:
// the cell directly in front (A12 amended 2026-12-21: ONE cell, not three)
function katana_front_cell(x, y, dir) {
    return { x: x + DX[dir], y: y + DY[dir] };
}

/* ---------- core step simulation ----------
   Shared by the real run (step_run) and by map verification, so a verified
   map behaves identically under both. world = make_world(map, arrows, katanas)
   = {w, h, cells, coins, arrows, katanas, vegetable} — cells/katanas are
   mutated by katana cuts. world.aimant (optional, A19) auto-collects the
   8-neighborhood coins of the entered cell. st = {x, y, dir,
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
    if (is_bush_cell(c)) {
        var bd = OPP[st.dir];
        var bk = skey(st.x, st.y, bd);
        if (st.visited[bk]) {
            return { kind: 'loop', x: st.x, y: st.y, dir: st.dir };
        }
        st.dir = bd;
        st.visited[bk] = 1;
        // M12 slice 3: carry the hit bush's cell so the renderer can shake
        // it and eject leaves from it (owner request 2026-12-21)
        return { kind: 'bounce', x: st.x, y: st.y, dir: bd, bush: { x: nx, y: ny } };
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
    if (is_carrot_cell(c)) {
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
        // like carrots, a coin is collected once per run (a cell may legally be
        // re-entered with another facing, but not its coin twice)
        if (!st.coins_taken) { st.coins_taken = {}; }
        var ctk2 = nx + ',' + ny;
        if (!st.coins_taken[ctk2]) {
            st.coins_taken[ctk2] = 1;
            ev.coin = coin;
        }
    }
    // A19 Aimant: coins within 1 cell (8-neighborhood) of the entered cell are
    // gathered too, but only marked taken when the move survives — a mine
    // explosion discards the step's pickups (still once per run)
    var magnet = [];
    if (world.aimant) {
        for (var ni = 0; ni < NEIGH8.length; ni++) {
            var gx = nx + NEIGH8[ni][0], gy = ny + NEIGH8[ni][1];
            if (!in_grid(world.w, world.h, gx, gy)) { continue; }
            var gc = world.coins[gy][gx];
            if (gc > 0 && !(st.coins_taken && st.coins_taken[gx + ',' + gy])) {
                magnet.push({ x: gx, y: gy, tier: gc, value: COIN_VALUES[gc] });
            }
        }
    }
    function commit_magnet() {
        if (!magnet.length) { return; }
        if (!st.coins_taken) { st.coins_taken = {}; }
        for (var mi = 0; mi < magnet.length; mi++) {
            st.coins_taken[magnet[mi].x + ',' + magnet[mi].y] = 1;
        }
        ev.aimant_coins = magnet;
    }
    if (c === CELL_VEGETABLE && !st.vegetable_taken) {
        // A18: Jackpotager vegetable — collected once per attempt (like carrots
        // and coins, re-entering the cell must not re-collect);
        // not a win condition
        st.vegetable_taken = true;
        // A18 invariant: a CELL_VEGETABLE always has map.vegetable (pinned by tests)
        ev.vegetable = world.vegetable.id;
    }
    // katana: landing on it consumes it and cuts the bush on the cell directly
    // in front of Toudou. A bush on cut grass (CELL_BUSH_CUT) leaves the cut
    // grass behind (CELL_CUT_GRASS), a plain bush leaves CELL_EMPTY.
    if (world.katanas[ny][nx]) {
        world.katanas[ny][nx] = false;
        var fc = katana_front_cell(nx, ny, facing);
        var cut = [];
        if (in_grid(world.w, world.h, fc.x, fc.y) && is_bush_cell(world.cells[fc.y][fc.x])) {
            world.cells[fc.y][fc.x] = world.cells[fc.y][fc.x] === CELL_BUSH_CUT ? CELL_CUT_GRASS : CELL_EMPTY;
            cut.push({ x: fc.x, y: fc.y });
        }
        ev.katana = { x: nx, y: ny, cut: cut };
    }
    // A5: collecting the last carrot wins immediately — the win takes precedence
    // over a mine explosion on the same step (this step may also pass next to an
    // already-armed mine)
    if (ev.carrot && st.carrots_left === 0) { commit_magnet(); return ev; }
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
    commit_magnet();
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

// new_run(map, options?) — options are the save's owned boutique options (A19):
// Flèche+ adds joker arrows (stock_wild, usable in any direction), katana+ /
// katana_infini add katana stock, the sablier adds +15 s per level (via
// time_total) and the aimant flag auto-collects adjacent coins — all applied
// at attempt start.
function new_run(map, options) {
    var bonus = apply_options(options);
    var run = {
        map: map,
        state: 'placing', // placing | running | won | lost (lost only when the clock is out, reason 'temps')
        reason: null,     // 'boucle'|'mur'|'mine'|'sortie' on a poof; 'temps' on a loss at 0 s
        stop_forfeit: false, // true when a 0 s loss came from the voluntary STOP button
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        arrows: fresh_grid(map.w, map.h, -1),
        stock: map.budget.slice(),
        stock_wild: bonus.arrows_wild, // A19 Flèche+ : joker arrows, any direction
        arrow_wild: fresh_grid(map.w, map.h, false), // placed arrows paid by a joker
        katanas: fresh_grid(map.w, map.h, false),
        katana_stock: map.katana_stock + bonus.katana,
        // ONE placement snapshot taken at each launch and restored on a poof:
        // { arrows, arrow_wild, katanas } — a single object, not parallel fields
        placement_snapshot: null,
        visited: {},
        mine_state: {},
        carrots_left: map.carrots_total,
        carrot_taken: {},
        coins_taken: {},
        coins_collected: [],
        vegetable_taken: false, // A18: once per run
        time_total: map.time + bonus.time, // A19 sablier: the level's time + 15 s per level
        time_left: map.time + bonus.time,
        aimant: bonus.aimant,   // A19: auto-collect coins within 1 cell
        auto_launched: false, // A15: the 0 s auto-launch happens once per attempt
        steps: 0,
        // pristine snapshot of the map's cells: toggle flips (A17) and katana cuts
        // are written through to map.cells during a run, and a poof restores them
        pristine_cells: copy_grid(map.cells)
    };
    return run;
}

// cells that reject placed items: everything except EMPTY, CARROT and
// VEGETABLE. A16: cut grass is walkable but takes NO placed item (owner
// decision 2026-12-19 — the generator already kept solution arrows/katanas off
// cut grass);
// A17: both wall kinds and the toggle still included;
// A18: the vegetable cell takes items like a carrot cell;
// a carrot or a bush on cut grass (CELL_CARROT_CUT, CELL_BUSH_CUT) also
// refuses items — the cut rule wins)
function cell_blocks_item(c) {
    return c !== CELL_EMPTY && c !== CELL_CARROT && c !== CELL_VEGETABLE;
}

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
    // an arrow-occupied cell is a remove-click, not a placement; a katana cell
    // is a SWAP target: place_arrow refunds the katana and takes the cell
    // (owner request 2026-12-20 — placing the other tool replaces the object)
    if (run.arrows[y][x] >= 0) { return false; }
    return true;
}

// dir is a direction index 0..3. Returns true when the arrow was placed.
// The direction's own stock is spent first; when it is empty an A19 Flèche+
// joker arrow (stock_wild) is spent instead. arrow_wild tracks which pool
// paid so remove_arrow refunds the right one.
function place_arrow(run, x, y, dir) {
    if (dir < 0 || dir > 3) { return false; }
    if (!can_place(run, x, y)) { return false; }
    if (run.stock[dir] > 0) {
        run.stock[dir]--;
        run.arrow_wild[y][x] = false;
    } else if (run.stock_wild > 0) {
        run.stock_wild--;
        run.arrow_wild[y][x] = true;
    } else {
        return false;
    }
    // swap: a katana on the cell is refunded before the arrow takes it (all
    // failure checks — cell, stock — happened above, so nothing is lost)
    if (run.katanas[y][x]) { remove_katana(run, x, y); }
    run.arrows[y][x] = dir;
    return true;
}

function can_place_katana(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    if (cell_blocks_item(run.map.cells[y][x])) { return false; }
    // a katana-occupied cell is a remove-click; an arrow cell is a SWAP target
    if (run.katanas[y][x]) { return false; }
    return run.katana_stock > 0;
}

// Place a katana object on a walkable cell (own stock, one cell per object).
// Swap: an arrow on the cell is refunded to its own pool first.
function place_katana(run, x, y) {
    if (!can_place_katana(run, x, y)) { return false; }
    if (run.arrows[y][x] >= 0) { remove_arrow(run, x, y); }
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

// Removing an arrow refunds the pool that paid for it (direction stock or
// A19 joker). Returns true when one was removed.
function remove_arrow(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    var a = run.arrows[y][x];
    if (a < 0) { return false; }
    run.arrows[y][x] = -1;
    if (run.arrow_wild[y][x]) { run.stock_wild++; } else { run.stock[a]++; }
    run.arrow_wild[y][x] = false;
    return true;
}

// Canonical, PURE placement decision for a click on cell (x, y) with the
// selection sel ({ type: 'arrow', dir: 0..3 } or { type: 'katana' }). Returns
// { action: 'place' | 'remove' | 'none', reason: 'ok' | 'stock' | 'cell' | 'state' }:
// - 'remove' : an object of the selected type sits on the cell (click removes it)
// - 'place'  : the selected object can be placed there — including a SWAP onto a
//              cell holding the OTHER object type (place_arrow/place_katana
//              refund the previous object and take the cell, owner request
//              2026-12-20); stock must be left for the selected object
// - 'none'   : nothing happens — reason 'stock' (out of stock), 'cell' (the cell
//              rejects items) or 'state' (not in the placement phase / off-grid)
// ONE decision function consumed by both the UI's hover highlight and its
// mutation path, so the two can never disagree. Never mutates run. The placed
// arrow's payment provenance (direction stock vs A19 joker) stays encapsulated
// in place_arrow/remove_arrow via the arrow_wild grid.
function placement_decision(run, x, y, sel) {
    if (!run || run.state !== 'placing') { return { action: 'none', reason: 'state' }; }
    var occ = occupied_at(run, x, y);
    if (sel && sel.type === 'katana') {
        if (occ === 'katana') { return { action: 'remove', reason: 'ok' }; }
        if (can_place_katana(run, x, y)) { return { action: 'place', reason: 'ok' }; }
        return { action: 'none', reason: run.katana_stock <= 0 ? 'stock' : 'cell' };
    }
    var dir = (sel && sel.dir >= 0 && sel.dir <= 3) ? sel.dir : 0;
    if (occ === 'arrow') { return { action: 'remove', reason: 'ok' }; }
    if (can_place(run, x, y)) {
        return (run.stock[dir] > 0 || run.stock_wild > 0)
            ? { action: 'place', reason: 'ok' }
            : { action: 'none', reason: 'stock' };
    }
    return { action: 'none', reason: 'cell' };
}

function launch_run(run) {
    if (run.state !== 'placing') { return false; }
    run.state = 'running';
    run.reason = null;
    run.stop_forfeit = false;
    run.x = run.map.start.x;
    run.y = run.map.start.y;
    run.dir = run.map.start.dir;
    // per-run state resets at each launch; the run then plays out to won or lost
    run.visited = {};
    run.visited[skey(run.x, run.y, run.dir)] = 1;
    run.mine_state = {};
    run.steps = 0;
    // snapshot the current placement in ONE object: an off-grid poof restores it
    run.placement_snapshot = {
        arrows: copy_grid(run.arrows),
        arrow_wild: copy_grid(run.arrow_wild),
        katanas: copy_grid(run.katanas)
    };
    arm_mines_around(run, run.map);
    return true;
}

// Wall / mine / off-grid / loop: Toudou poofs back to his start cell and the attempt
// continues in placement phase (same map, timer unaffected); player-placed
// arrows/katanas are restored from the launch snapshot and the map is restored to its
// original state. Stop-like, NOT a loss (owner decision 2026-12-18: these — including
// the loop "Toudou tourne en rond !" — are simple restarts, back to the base).
function poof_back(run, reason, x, y) {
    run.reason = reason;
    run.state = 'placing';
    run.x = run.map.start.x;
    run.y = run.map.start.y;
    run.dir = run.map.start.dir;
    var snap = run.placement_snapshot;
    if (snap) {
        run.arrows = copy_grid(snap.arrows);
        run.arrow_wild = copy_grid(snap.arrow_wild);
        run.katanas = copy_grid(snap.katanas);
    }
    // the poof is a full restart of the attempt: the map goes back to its
    // original state (toggle flips and katana cuts were written through to
    // map.cells during the run) and collected pickups come back
    run.map.cells = copy_grid(run.pristine_cells);
    run.carrot_taken = {};
    run.carrots_left = run.map.carrots_total;
    run.coins_taken = {};
    run.coins_collected = [];
    run.vegetable_taken = false;
    run.mine_state = {};
    return { kind: 'poof', reason: reason, x: x, y: y };
}

// Voluntary STOP (owner decision 2026-12-20) — the ONE canonical stop operation
// consumed by the UI's deck button and Space bar (thermos review: routing both
// through here keeps them from ever disagreeing with the engine's rules).
// While time remains: a stop-like poof back to the start cell (reason 'stop',
// timer NOT reset — same path as a wall poof). Once the clock is out the run in
// progress is final (A15/A20): STOP FORFEITS it — the same 'lost'/'temps' game
// over as any other failure at 0 s (owner decision 2026-12-20) — so a
// zero-clock run can never return to an editable placement phase. Returns the
// event for the renderer, or null when no run is in progress.
function stop_run(run) {
    if (!run || run.state !== 'running') { return null; }
    if (run.time_left > 0) {
        return poof_back(run, 'stop', run.x, run.y);
    }
    run.state = 'lost';
    run.reason = 'temps';
    run.stop_forfeit = true; // the UI words the fail modal for a voluntary stop
    return { kind: 'lost', reason: 'temps', x: run.x, y: run.y, forfeit: true };
}

// Advance one cell while running. Returns the events that happened (for the
// renderer/audio); empty when not running or nothing happened.
function step_run(run) {
    if (run.state !== 'running') { return []; }
    var world = make_world(run.map, run.arrows, run.katanas);
    world.aimant = !!run.aimant; // A19
    var ev = advance_core(run, world);
    run.steps++;
    var evs = [];
    if (ev.kind === 'move') {
        if (ev.coin) {
            ev.coin_value = COIN_VALUES[ev.coin];
            run.coins_collected.push({ x: ev.x, y: ev.y, tier: ev.coin, value: ev.coin_value });
        }
        if (ev.aimant_coins) {
            // A19: magnet-collected coins count like walked-on coins
            for (var ai = 0; ai < ev.aimant_coins.length; ai++) {
                run.coins_collected.push(ev.aimant_coins[ai]);
            }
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
        // loop / wall / mine / mine_boom / off_grid
        var reason = POOF_REASON[ev.kind] || 'sortie';
        evs.push(ev);
        if (run.time_left <= 0) {
            // the clock ran out: the run in progress is FINAL — a failure at 0 s is a
            // game over, not a retry, whoever launched the run (owner decision 2026-12-18)
            run.state = 'lost';
            run.reason = 'temps';
            evs.push({ kind: 'lost', reason: 'temps' });
        } else {
            // stop-like poof back to start (owner decision 2026-12-18: a simple restart
            // of the attempt on the same map, not game over — incl. the loop "Toudou
            // tourne en rond !")
            evs.push(poof_back(run, reason, ev.x, ev.y));
        }
    }
    return evs;
}

// Timer tick (seconds). The clock runs during placement and during the run.
// A15: while still placing at 0, Toudou auto-launches once with the current
// arrows (as if "Lancer" was pressed); while running, the clock just stops at 0.
// Once the clock is out, any failure in the run in progress is a loss
// (reason 'temps') — see step_run; the level is NOT lost by the clock itself.
function tick_timer(run, dt) {
    if (run.state !== 'placing' && run.state !== 'running') { return []; }
    run.time_left -= dt;
    if (run.time_left <= 0) {
        run.time_left = 0;
        if (run.state === 'placing' && !run.auto_launched) {
            run.auto_launched = true; // once per attempt: no repeated auto-launch at 0 s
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
    // the 30% threshold is against the attempt's total time (A19 sablier extends it)
    if (run.time_left >= 0.3 * (run.time_total || map.time)) { s++; }
    return Math.min(3, s);
}
