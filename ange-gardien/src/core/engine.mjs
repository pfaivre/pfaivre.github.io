import { LEVELS } from './levels.mjs';

export const DIR_NAMES = ['up', 'right', 'down', 'left'];
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
export const OPP = [2, 3, 0, 1];
export const NEIGH8 = [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];

export const CELL_EMPTY = 0;
export const CELL_WALL = 1;
export const CELL_BUSH = 2;
export const CELL_CARROT = 3;
export const CELL_START = 4;
export const CELL_MINE = 5;
export const CELL_CUT_GRASS = 6;
export const CELL_WALL_DOWN = 7;
export const CELL_TOGGLE = 8;
export const CELL_VEGETABLE = 9;
export const CELL_CARROT_CUT = 10;
export const CELL_BUSH_CUT = 11;

export function is_carrot_cell(c) { return c === CELL_CARROT || c === CELL_CARROT_CUT; }
export function is_bush_cell(c) { return c === CELL_BUSH || c === CELL_BUSH_CUT; }
export function is_cut_cell(c) { return c === CELL_CUT_GRASS || c === CELL_CARROT_CUT || c === CELL_BUSH_CUT; }

export const COIN_VALUES = [0, 10, 25, 50];

export const POOF_REASON = { loop: 'boucle', wall: 'mur', mine: 'mine', mine_boom: 'mine', off_grid: 'sortie' };

export const BUYABLES = [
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
export const OPTION_DEFAULTS = { fleche_plus: 0, katana_plus: 0, katana_infini: false, sablier: 0, aimant: false };

export const BUYABLE_BY_ID = {};
for (var bi = 0; bi < BUYABLES.length; bi++) { BUYABLE_BY_ID[BUYABLES[bi].id] = BUYABLES[bi]; }

export function default_options() {
    var o = {};
    for (var k in OPTION_DEFAULTS) { o[k] = OPTION_DEFAULTS[k]; }
    return o;
}

// int level of an owned option: leveled options are ints, one-shot (max 1)
// options are booleans; junk (negative, NaN, non-number) counts as 0
export function option_level(raw) {
    var lv = (typeof raw === 'boolean') ? (raw ? 1 : 0) : (raw | 0);
    return lv < 0 ? 0 : lv;
}

export function buy_option(save, id) {
    var b = BUYABLE_BY_ID[id];
    if (!b) { return { ok: false, reason: 'unknown' }; }
    var cur = option_level(save.options ? save.options[id] : undefined);
    if (cur >= b.max) { return { ok: false, reason: 'max' }; }
    var price = b.prices[cur];
    var wallet = (typeof save.coin_wallet === 'number' && isFinite(save.coin_wallet)) ? save.coin_wallet : 0;
    if (wallet < price) { return { ok: false, reason: 'funds', price: price }; }
    if (!save.options || typeof save.options !== 'object') { save.options = default_options(); }
    save.coin_wallet = wallet - price;
    save.options[id] = (b.max === 1) ? true : (cur + 1);
    return { ok: true, price: price, level: save.options[id], buyable: b };
}

export function apply_options(options) {
    var o = options || {};
    var f = option_level(o.fleche_plus);
    var kat = o.katana_infini ? Infinity : option_level(o.katana_plus);
    return {
        arrows_wild: f,
        katana: kat,
        time: 15 * option_level(o.sablier),
        aimant: !!o.aimant
    };
}

export function credit_coin_wallet(save, value) {
    if (!(value > 0)) { return save.coin_wallet; }
    var w = (typeof save.coin_wallet === 'number' && isFinite(save.coin_wallet)) ? save.coin_wallet : 0;
    save.coin_wallet = w + value;
    return save.coin_wallet;
}


// mulberry32: tiny seeded PRNG, deterministic across runs and engines.
export function make_rng(seed) {
    var a = seed >>> 0;
    return function() {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        var t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function rand_int(rng, n) { return Math.floor(rng() * n); }

export const BUSH_SPRITES = ['bush-a', 'bush-b', 'bush-c', 'bush-d'];
export function cell_hash(seed, x, y) {
    var h = ((seed >>> 0) ^ Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
}
export function bush_sprite_index(seed, x, y) {
    return cell_hash(seed, x, y) % BUSH_SPRITES.length;
}

export function carrot_flipped(seed, x, y) {
    return (cell_hash(seed, x, y) >>> 1) % 2;
}

export function shuffle_arr(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
        var j = rand_int(rng, i + 1);
        var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
}

export function fresh_grid(w, h, fill) {
    var g = [];
    for (var y = 0; y < h; y++) {
        var row = [];
        for (var x = 0; x < w; x++) { row.push(fill); }
        g.push(row);
    }
    return g;
}

export function copy_grid(g) {
    var c = [];
    for (var y = 0; y < g.length; y++) { c.push(g[y].slice()); }
    return c;
}

export function skey(x, y, d) { return x + ',' + y + ',' + d; }

export function dir_index(name) { return DIR_NAMES.indexOf(name); }

export function total_coins(map) {
    var n = 0;
    for (var y = 0; y < map.h; y++) {
        for (var x = 0; x < map.w; x++) {
            if (map.coins[y][x] > 0) { n++; }
        }
    }
    return n;
}

export function in_grid(w, h, x, y) { return x >= 0 && y >= 0 && x < w && y < h; }

export function katana_front_cell(x, y, dir) {
    return { x: x + DX[dir], y: y + DY[dir] };
}


export function make_world(map, arrows, katanas) {
    return {
        w: map.w, h: map.h, cells: map.cells,
        coins: map.coins, arrows: arrows, katanas: katanas,
        vegetable: map.vegetable || null
    };
}

export function advance_core(st, world) {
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
        return { kind: 'bounce', x: st.x, y: st.y, dir: bd, bush: { x: nx, y: ny } };
    }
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
        world.arrows[ny][nx] = -1;
        ev.arrow_consumed = a;
    }
    if (c === CELL_TOGGLE) {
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
        if (!st.coins_taken) { st.coins_taken = {}; }
        var ctk2 = nx + ',' + ny;
        if (!st.coins_taken[ctk2]) {
            st.coins_taken[ctk2] = 1;
            ev.coin = coin;
        }
    }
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
        st.vegetable_taken = true;
        ev.vegetable = world.vegetable.id;
    }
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
    if (ev.carrot && st.carrots_left === 0) { commit_magnet(); return ev; }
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
export function arm_mines_around(st, map) {
    for (var dd = 0; dd < 4; dd++) {
        var ax = st.x + DX[dd], ay = st.y + DY[dd];
        if (in_grid(map.w, map.h, ax, ay) && map.cells[ay][ax] === CELL_MINE) {
            st.mine_state[ax + ',' + ay] = 1;
        }
    }
}


export function new_run(map, options, settings) {
    var bonus = apply_options(options);
    var timer_disabled = !!(settings && settings.timer_disabled);
    var run = {
        map: map,
        state: 'placing',
        reason: null,
        stop_forfeit: false,
        x: map.start.x, y: map.start.y, dir: map.start.dir,
        arrows: fresh_grid(map.w, map.h, -1),
        stock: map.budget.slice(),
        stock_wild: bonus.arrows_wild,
        arrow_wild: fresh_grid(map.w, map.h, false),
        katanas: fresh_grid(map.w, map.h, false),
        katana_stock: map.katana_stock + bonus.katana,
        placement_snapshot: null,
        visited: {},
        mine_state: {},
        carrots_left: map.carrots_total,
        carrot_taken: {},
        coins_taken: {},
        coins_collected: [],
        vegetable_taken: false,
        timer_disabled: timer_disabled,
        time_total: map.time + bonus.time,
        time_left: timer_disabled ? Infinity : map.time + bonus.time,
        aimant: bonus.aimant,
        auto_launched: false,
        steps: 0,
        pristine_cells: copy_grid(map.cells)
    };
    return run;
}

export function cell_blocks_item(c) {
    return c !== CELL_EMPTY && c !== CELL_CARROT && c !== CELL_VEGETABLE;
}

export function occupied_at(run, x, y) {
    if (!in_grid(run.map.w, run.map.h, x, y)) { return null; }
    if (run.arrows[y][x] >= 0) { return 'arrow'; }
    if (run.katanas[y][x]) { return 'katana'; }
    return null;
}

export function can_place(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    if (cell_blocks_item(run.map.cells[y][x])) { return false; }
    if (run.arrows[y][x] >= 0) { return false; }
    return true;
}

export function place_arrow(run, x, y, dir) {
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
    if (run.katanas[y][x]) { remove_katana(run, x, y); }
    run.arrows[y][x] = dir;
    return true;
}

export function can_place_katana(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    if (cell_blocks_item(run.map.cells[y][x])) { return false; }
    if (run.katanas[y][x]) { return false; }
    return run.katana_stock > 0;
}

export function place_katana(run, x, y) {
    if (!can_place_katana(run, x, y)) { return false; }
    if (run.arrows[y][x] >= 0) { remove_arrow(run, x, y); }
    run.katanas[y][x] = true;
    run.katana_stock--;
    return true;
}

export function remove_katana(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    if (!run.katanas[y][x]) { return false; }
    run.katanas[y][x] = false;
    run.katana_stock++;
    return true;
}

export function remove_arrow(run, x, y) {
    if (run.state !== 'placing') { return false; }
    if (!in_grid(run.map.w, run.map.h, x, y)) { return false; }
    var a = run.arrows[y][x];
    if (a < 0) { return false; }
    run.arrows[y][x] = -1;
    if (run.arrow_wild[y][x]) { run.stock_wild++; } else { run.stock[a]++; }
    run.arrow_wild[y][x] = false;
    return true;
}

export function placement_decision(run, x, y, sel) {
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

export function launch_run(run) {
    if (run.state !== 'placing') { return false; }
    run.state = 'running';
    run.reason = null;
    run.stop_forfeit = false;
    run.x = run.map.start.x;
    run.y = run.map.start.y;
    run.dir = run.map.start.dir;
    run.visited = {};
    run.visited[skey(run.x, run.y, run.dir)] = 1;
    run.mine_state = {};
    run.steps = 0;
    run.placement_snapshot = {
        arrows: copy_grid(run.arrows),
        arrow_wild: copy_grid(run.arrow_wild),
        katanas: copy_grid(run.katanas)
    };
    arm_mines_around(run, run.map);
    return true;
}

export function poof_back(run, reason, x, y) {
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
    run.map.cells = copy_grid(run.pristine_cells);
    run.carrot_taken = {};
    run.carrots_left = run.map.carrots_total;
    run.coins_taken = {};
    run.coins_collected = [];
    run.vegetable_taken = false;
    run.mine_state = {};
    return { kind: 'poof', reason: reason, x: x, y: y };
}

export function stop_run(run) {
    if (!run || run.state !== 'running') { return null; }
    if (run.time_left > 0) {
        return poof_back(run, 'stop', run.x, run.y);
    }
    run.state = 'lost';
    run.reason = 'temps';
    run.stop_forfeit = true;
    return { kind: 'lost', reason: 'temps', x: run.x, y: run.y, forfeit: true };
}

export function step_run(run) {
    if (run.state !== 'running') { return []; }
    var world = make_world(run.map, run.arrows, run.katanas);
    world.aimant = !!run.aimant;
    var ev = advance_core(run, world);
    run.steps++;
    var evs = [];
    if (ev.kind === 'move') {
        if (ev.coin) {
            ev.coin_value = COIN_VALUES[ev.coin];
            run.coins_collected.push({ x: ev.x, y: ev.y, tier: ev.coin, value: ev.coin_value });
        }
        if (ev.aimant_coins) {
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
        var reason = POOF_REASON[ev.kind] || 'sortie';
        evs.push(ev);
        if (run.time_left <= 0) {
            run.state = 'lost';
            run.reason = 'temps';
            evs.push({ kind: 'lost', reason: 'temps' });
        } else {
            evs.push(poof_back(run, reason, ev.x, ev.y));
        }
    }
    return evs;
}

export function tick_timer(run, dt) {
    if (run.state !== 'placing' && run.state !== 'running') { return []; }
    if (run.timer_disabled) { return []; }
    run.time_left -= dt;
    if (run.time_left <= 0) {
        run.time_left = 0;
        if (run.state === 'placing' && !run.auto_launched) {
            run.auto_launched = true;
            launch_run(run);
            return [{ kind: 'auto_launch' }];
        }
        return [];
    }
    return [];
}


export function score_run(map, run) {
    if (run.state !== 'won') { return null; }
    var coins = 0;
    for (var i = 0; i < run.coins_collected.length; i++) {
        coins += run.coins_collected[i].value;
    }
    var time_bonus = run.timer_disabled ? 0 : Math.floor(run.time_left) * 5;
    var completion = 100 * (map.tier + 1) + (map.tier === LEVELS.length - 1 ? 500 : 0);
    return {
        coins: coins,
        time_bonus: time_bonus,
        completion: completion,
        total: coins + time_bonus + completion
    };
}

export function stars_for(map, run) {
    if (run.state !== 'won') { return 0; }
    var s = 1;
    if (run.coins_collected.length === total_coins(map)) { s++; }
    if (run.timer_disabled || run.time_left >= 0.3 * (run.time_total || map.time)) { s++; }
    return Math.min(3, s);
}
