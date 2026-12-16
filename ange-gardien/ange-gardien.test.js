// Unit tests for the Ange gardien engine (ange-gardien-engine.js), run with gjs:
//   gjs ange-gardien/ange-gardien.test.js        (from the repo root)
//   gjs ange-gardien.test.js                     (from the ange-gardien/ directory)
//
// The engine is headless-safe (pure logic, no DOM), so we load it into a
// Function scope and export its internals — no globals are touched.

const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'ange-gardien-engine.js']));
if (!ok) {
    throw new Error('cannot read ange-gardien-engine.js next to ' + scriptPath);
}
const src = byteArray.toString(bytes);

const E = new Function(src + '\n;return {' +
    'DIR_NAMES, DX, DY, OPP, CELL_EMPTY, CELL_WALL, CELL_BUSH, CELL_CARROT, CELL_START, CELL_MINE,' +
    'COIN_VALUES, SAVE_VERSION, SAVE_KEY, LEVELS,' +
    'make_rng, fresh_grid, skey, dir_index, katana_front_cells, generate_map, new_run, can_place,' +
    'place_arrow, remove_arrow, can_place_katana, place_katana, remove_katana, launch, step_run, tick,' +
    'advance_core, score_run, stars_for, total_coins, validate_save' +
    '};')();

/* ---------- tiny test harness ---------- */

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        passed++;
        print('ok   - ' + name);
    } catch (e) {
        failed++;
        print('FAIL - ' + name + ': ' + e.message);
    }
}

function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
        throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) +
            ', got ' + JSON.stringify(actual));
    }
}

function assertTrue(cond, msg) {
    if (!cond) {
        throw new Error(msg || 'assertion failed');
    }
}

function assertDeepEqual(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) {
        throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ', got ' + a);
    }
}

/* ---------- helpers ---------- */

// Build a hand-made map literal for movement tests.
function hand_map(w, h, cellAt, opts) {
    opts = opts || {};
    const cells = E.fresh_grid(w, h, E.CELL_EMPTY);
    const coins = E.fresh_grid(w, h, 0);
    let carrots = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = cellAt(x, y);
            cells[y][x] = c;
            if (c === E.CELL_CARROT) { carrots++; }
        }
    }
    if (opts.coins) {
        for (const k of Object.keys(opts.coins)) {
            const [x, y] = k.split(',').map(Number);
            coins[y][x] = opts.coins[k];
        }
    }
    return {
        tier: opts.tier || 0, seed: 0,
        w, h, cells, coins,
        arrows: E.fresh_grid(w, h, -1),
        katanas: E.fresh_grid(w, h, false),
        start: opts.start,
        budget: opts.budget || [9, 9, 9, 9],
        katana_stock: opts.katana_stock || 0,
        time: opts.time || 60,
        carrots_total: opts.carrots_total !== undefined ? opts.carrots_total : carrots,
        solution: { arrows: [], katanas: [], bounces: 0, wall_adj: false, mines: 0, steps: 0 }
    };
}

// Play a generated map with its recorded solution; returns the run.
function solve_map(map) {
    const run = E.new_run(map);
    for (const a of map.solution.arrows) {
        assertTrue(E.place_arrow(run, a.x, a.y, a.dir),
            'solution arrow placeable at ' + a.x + ',' + a.y);
    }
    for (const k of map.solution.katanas) {
        assertTrue(E.place_katana(run, k.x, k.y),
            'solution katana placeable at ' + k.x + ',' + k.y);
    }
    assertTrue(E.launch(run), 'launch after placing solution');
    let guard = map.w * map.h * 8 + 64;
    while (run.state === 'running' && guard-- > 0) { E.step_run(run); }
    return run;
}

/* ---------- rng / constants ---------- */

test('make_rng: deterministic per seed, differs across seeds', () => {
    const a = E.make_rng(7), b = E.make_rng(7), c = E.make_rng(8);
    const sa = [a(), a(), a(), a(), a()];
    const sb = [b(), b(), b(), b(), b()];
    const sc = [c(), c(), c(), c(), c()];
    assertDeepEqual(sa, sb);
    assertTrue(JSON.stringify(sa) !== JSON.stringify(sc), 'different seeds differ');
    for (const v of sa) { assertTrue(v >= 0 && v < 1, 'rng in [0,1)'); }
});

test('directions: names, deltas, opposites', () => {
    assertDeepEqual(E.DIR_NAMES, ['up', 'right', 'down', 'left']);
    assertEqual(E.dir_index('up'), 0);
    assertEqual(E.dir_index('left'), 3);
    assertDeepEqual(E.DX, [0, 1, 0, -1]);
    assertDeepEqual(E.DY, [-1, 0, 1, 0]);
    assertDeepEqual(E.OPP, [2, 3, 0, 1]);
});

test('LEVELS: 18 tiers, all 15x10 like the original, level 18 has 6 mines/6 walls', () => {
    assertEqual(E.LEVELS.length, 18);
    for (const L of E.LEVELS) {
        assertEqual(L.w, 15, 'all levels 15 wide');
        assertEqual(L.h, 10, 'all levels 10 tall');
        assertTrue(L.carrots >= 1, 'at least one carrot');
        assertTrue(L.time >= 20, 'time limit sane');
        assertTrue(L.bushes >= 0 && L.walls >= 0 && L.mines >= 0 && L.katanas >= 0, 'counts sane');
    }
    const last = E.LEVELS[17];
    assertEqual(last.mines, 6);
    assertEqual(last.walls, 6);
    assertTrue(last.bushes >= 70, 'dense bushes on level 18');
});

/* ---------- map generation ---------- */

test('generate_map: deterministic in (tier, seed)', () => {
    const a = E.generate_map(5, 123);
    const b = E.generate_map(5, 123);
    assertDeepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
    const c = E.generate_map(5, 124);
    assertTrue(JSON.stringify(a) !== JSON.stringify(c), 'different seed -> different map');
});

test('generate_map: structure matches the tier, all tiers x seeds', () => {
    for (let t = 0; t < 18; t++) {
        for (let s = 1; s <= 10; s++) {
            const map = E.generate_map(t, s);
            const L = E.LEVELS[t];
            assertEqual(map.w, L.w, 'w'); assertEqual(map.h, L.h, 'h');
            assertEqual(map.time, L.time, 'time');
            assertEqual(map.tier, t);
            assertEqual(map.seed, s);
            assertTrue(map.start.x >= 0 && map.start.x < map.w && map.start.y >= 0 && map.start.y < map.h,
                'start in grid');
            assertEqual(map.cells[map.start.y][map.start.x], E.CELL_START, 'start cell marked');
            assertTrue(map.start.dir >= 0 && map.start.dir <= 3, 'start dir valid');
            let carrots = 0, walls = 0, bushes = 0, mines = 0;
            for (let y = 0; y < map.h; y++) {
                for (let x = 0; x < map.w; x++) {
                    const c = map.cells[y][x];
                    if (c === E.CELL_CARROT) { carrots++; }
                    if (c === E.CELL_WALL) { walls++; }
                    if (c === E.CELL_BUSH) { bushes++; }
                    if (c === E.CELL_MINE) { mines++; }
                    assertTrue(c >= 0 && c <= 5, 'cell code valid');
                    assertTrue(map.coins[y][x] >= 0 && map.coins[y][x] <= 3, 'coin tier valid');
                }
            }
            assertEqual(carrots, map.carrots_total, 'carrot count');
            assertEqual(carrots, L.carrots, 'carrot count matches tier');
            assertEqual(walls, L.walls, 'wall count matches tier');
            assertEqual(bushes, L.bushes, 'bush count matches tier');
            assertEqual(mines, L.mines, 'mine count matches tier');
            assertEqual(map.katana_stock, L.katanas, 'katana stock matches tier');
            assertTrue(map.solution.katanas.length <= L.katanas, 'solution katanas within stock');
            for (const k of map.solution.katanas) {
                const c = map.cells[k.y][k.x];
                assertTrue(c !== E.CELL_WALL && c !== E.CELL_BUSH && c !== E.CELL_MINE && c !== E.CELL_START,
                    'solution katana on a walkable cell');
            }
            // budget covers the recorded solution, per direction
            const need = [0, 0, 0, 0];
            for (const a of map.solution.arrows) {
                need[a.dir]++;
                assertTrue(a.x >= 0 && a.x < map.w && a.y >= 0 && a.y < map.h, 'solution arrow in grid');
                const c = map.cells[a.y][a.x];
                assertTrue(c !== E.CELL_WALL && c !== E.CELL_BUSH && c !== E.CELL_START,
                    'no solution arrow on obstacle/start');
            }
            for (let d = 0; d < 4; d++) {
                assertTrue(map.budget[d] >= need[d], 'budget covers solution dir ' + E.DIR_NAMES[d]);
            }
        }
    }
});

test('generate_map: carrots are scattered, not clustered (per-tier averages)', () => {
    for (let t = 8; t < 18; t++) { // smaller grids have too few carrots to span much
        let sumX = 0, sumY = 0, worst = 1, n = 0;
        for (let s = 1; s <= 20; s++) {
            const map = E.generate_map(t, s);
            let minX = 99, maxX = -1, minY = 99, maxY = -1;
            for (let y = 0; y < map.h; y++) {
                for (let x = 0; x < map.w; x++) {
                    if (map.cells[y][x] === E.CELL_CARROT) {
                        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
                    }
                }
            }
            const fx = (maxX - minX + 1) / map.w;
            const fy = (maxY - minY + 1) / map.h;
            sumX += fx; sumY += fy;
            worst = Math.min(worst, Math.max(fx, fy));
            n++;
        }
        assertTrue(sumX / n >= 0.4, 'tier ' + t + ' avg carrot span x too small: ' + (sumX / n).toFixed(2));
        assertTrue(sumY / n >= 0.55, 'tier ' + t + ' avg carrot span y too small: ' + (sumY / n).toFixed(2));
        assertTrue(worst >= 0.25, 'tier ' + t + ' has a fully clustered map (worst span ' + worst.toFixed(2) + ')');
    }
});

test('generate_map: every generated map is solvable with its recorded solution', () => {
    for (let t = 0; t < 18; t++) {
        for (let s = 1; s <= 25; s++) {
            const map = E.generate_map(t, s);
            const run = solve_map(map);
            assertEqual(run.state, 'won', 'tier ' + t + ' seed ' + s + ' is winnable');
            assertEqual(run.carrots_left, 0, 'all carrots collected');
        }
    }
});

test('generate_map: the expected path is complex (turns, waypoint coverage, carrots not collinear)', () => {
    for (let t = 0; t < 18; t++) {
        const L = E.LEVELS[t];
        for (let s = 1; s <= 10; s++) {
            const map = E.generate_map(t, s);
            assertTrue(map.solution.arrows.length >= Math.max(3, Math.min(L.carrots, 5)),
                'tier ' + t + ' seed ' + s + ' has too few turns: ' + map.solution.arrows.length);
            assertTrue(map.solution.waypoints >= Math.max(2, Math.ceil(map.solution.waypoint_total / 3)),
                'tier ' + t + ' seed ' + s + ' covers too few waypoints: ' +
                map.solution.waypoints + '/' + map.solution.waypoint_total);
            if (L.carrots >= 3) {
                const cells = [];
                for (let y = 0; y < map.h; y++) {
                    for (let x = 0; x < map.w; x++) {
                        if (map.cells[y][x] === E.CELL_CARROT) { cells.push([x, y]); }
                    }
                }
                const sameX = cells.every(c => c[0] === cells[0][0]);
                const sameY = cells.every(c => c[1] === cells[0][1]);
                assertTrue(!sameX && !sameY,
                    'tier ' + t + ' seed ' + s + ' carrots are collinear');
            }
        }
    }
});

test('generate_map: the expected path uses each object type present on the map', () => {
    for (let t = 0; t < 18; t++) {
        const L = E.LEVELS[t];
        for (let s = 1; s <= 8; s++) {
            const map = E.generate_map(t, s);
            const sol = map.solution;
            if (L.bushes > 0) {
                assertTrue(sol.bounces > 0 || sol.katanas.length > 0 || sol.bush_adj,
                    'tier ' + t + ' seed ' + s + ': path must bounce off, cut, or run alongside a bush');
            }
            if (L.walls > 0) {
                assertTrue(sol.wall_adj, 'tier ' + t + ' seed ' + s + ': path must run alongside a wall');
            }
            if (L.mines > 0) {
                assertTrue(sol.mines > 0, 'tier ' + t + ' seed ' + s + ': path must pass next to a mine');
            }
            if (L.katanas > 0) {
                assertTrue(sol.katanas.length > 0, 'tier ' + t + ' seed ' + s + ': path must step on a katana');
            }
        }
    }
});

/* ---------- movement on hand-built maps ---------- */

test('step: Toudou moves one cell per step in his facing', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    assertEqual(run.state, 'placing');
    assertDeepEqual(E.step_run(run), [], 'no steps while placing');
    assertTrue(E.launch(run));
    const evs = E.step_run(run);
    assertEqual(evs[0].kind, 'move');
    assertEqual(run.x, 1); assertEqual(run.y, 0); assertEqual(run.dir, 1);
});

test('arrow on the entered cell turns Toudou', () => {
    const map = hand_map(3, 3, (x, y) => (x === 0 && y === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    assertTrue(E.place_arrow(run, 2, 0, 2), 'place down arrow at (2,0)'); // dir 2 = down
    E.launch(run);
    E.step_run(run); // -> (1,0), still facing right
    assertEqual(run.dir, 1);
    const evs = E.step_run(run); // -> (2,0), arrow turns him down
    assertEqual(run.x, 2); assertEqual(run.y, 0);
    assertEqual(run.dir, 2, 'turned down');
    assertEqual(evs[0].turn, 2, 'turn event carries new dir');
});

test('bush bounces Toudou back (demi-tour), then repeated state is a loop loss', () => {
    // 1x3 corridor with bushes on both ends, start in the middle facing up
    const map = hand_map(1, 3, (x, y) => (y === 1 ? E.CELL_START : E.CELL_BUSH),
        { start: { x: 0, y: 1, dir: 0 } });
    const run = E.new_run(map);
    E.launch(run);
    const ev1 = E.step_run(run);
    assertEqual(ev1[0].kind, 'bounce');
    assertEqual(run.x, 0); assertEqual(run.y, 1, 'bounce does not move');
    assertEqual(run.dir, 2, 'faced down after bounce');
    const ev2 = E.step_run(run); // bounces on the lower bush back to up = visited state
    assertEqual(run.state, 'lost');
    assertEqual(run.reason, 'boucle');
    assertTrue(ev2.some(e => e.kind === 'lost' && e.reason === 'boucle'));
});

test('wall loses the level (reason mur)', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : (x === 1 ? E.CELL_WALL : E.CELL_EMPTY)),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch(run);
    const evs = E.step_run(run);
    assertEqual(run.state, 'lost');
    assertEqual(run.reason, 'mur');
    assertTrue(evs.some(e => e.kind === 'wall'));
});

test('mine loses the level (reason mine)', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : (x === 1 ? E.CELL_MINE : E.CELL_EMPTY)),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch(run);
    const evs = E.step_run(run);
    assertEqual(run.state, 'lost');
    assertEqual(run.reason, 'mine');
    assertTrue(evs.some(e => e.kind === 'mine'));
});

test('katana is a placed object: stock, cell rules, refund, lock while running', () => {
    const map = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 2) { return E.CELL_BUSH; }
        if (x === 3) { return E.CELL_WALL; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, katana_stock: 1 });
    const run = E.new_run(map);
    assertEqual(run.katana_stock, 1);
    assertTrue(E.can_place_katana(run, 1, 0));
    assertTrue(!E.can_place_katana(run, 2, 0), 'not on a bush');
    assertTrue(!E.can_place_katana(run, 3, 0), 'not on a wall');
    assertTrue(!E.can_place_katana(run, 0, 0), 'not on start');
    assertTrue(E.place_katana(run, 1, 0));
    assertTrue(run.katanas[0][1]);
    assertEqual(run.katana_stock, 0);
    assertTrue(!E.can_place_katana(run, 1, 0), 'occupied');
    assertTrue(!E.place_katana(run, 1, 0), 'stock exhausted');
    assertTrue(!E.can_place(run, 1, 0), 'no arrow on a katana cell');
    assertTrue(E.remove_katana(run, 1, 0));
    assertEqual(run.katana_stock, 1);
    assertTrue(E.can_place(run, 1, 0), 'arrow ok once katana removed');
    // lock while running
    const run2 = E.new_run(map);
    E.place_katana(run2, 1, 0);
    E.launch(run2);
    assertTrue(!E.place_katana(run2, 1, 0), 'no placement while running');
    assertTrue(!E.remove_katana(run2, 1, 0), 'no removal while running');
});

test('landing on a katana consumes it and cuts the 3 bushes in front', () => {
    // 5x3: start (0,1) facing right, katana placed at (1,1), bushes at the
    // front (2,1), front-left (2,0) and front-right (2,2) of the katana cell
    const map = hand_map(5, 3, (x, y) => {
        if (x === 0 && y === 1) { return E.CELL_START; }
        if (x === 2) { return E.CELL_BUSH; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 1, dir: 1 }, katana_stock: 1, carrots_total: 99 });
    const run = E.new_run(map);
    assertTrue(E.place_katana(run, 1, 1));
    E.launch(run);
    const evs = E.step_run(run); // -> (1,1), katana triggers
    assertEqual(run.x, 1); assertEqual(run.y, 1);
    const move = evs.find(e => e.kind === 'move');
    assertTrue(move && move.katana, 'katana event on landing');
    assertEqual(move.katana.cut.length, 3, 'cut front + both diagonals');
    assertEqual(map.cells[1][2], E.CELL_EMPTY, 'front bush cut');
    assertEqual(map.cells[0][2], E.CELL_EMPTY, 'front-left bush cut');
    assertEqual(map.cells[2][2], E.CELL_EMPTY, 'front-right bush cut');
    assertTrue(!run.katanas[1][1], 'katana consumed');
    const evs2 = E.step_run(run); // now walks through the cut front cell
    assertEqual(evs2[0].kind, 'move');
    assertEqual(run.x, 2);
});

test('katana_front_cells: front, front-left, front-right relative to facing', () => {
    // facing right (dir 1) at (3,3): front (4,3), front-left (4,2), front-right (4,4)
    assertDeepEqual(E.katana_front_cells(3, 3, 1), [[4, 3], [4, 2], [4, 4]]);
    // facing up (dir 0) at (3,3): front (3,2), front-left (2,2), front-right (4,2)
    assertDeepEqual(E.katana_front_cells(3, 3, 0), [[3, 2], [2, 2], [4, 2]]);
});

test('mine arms on first adjacent pass, explodes on the second', () => {
    // 5x3, start (0,1) facing right, mine at (2,0) (adjacent to (2,1)),
    // arrow at (3,1) turning left so Toudou comes back through (2,1)
    const map = hand_map(5, 3, (x, y) => {
        if (x === 0 && y === 1) { return E.CELL_START; }
        if (x === 2 && y === 0) { return E.CELL_MINE; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 1, dir: 1 }, carrots_total: 99 });
    const run = E.new_run(map);
    E.place_arrow(run, 3, 1, 3); // left
    E.launch(run);
    let evs = E.step_run(run); // -> (1,1): no mine adjacent
    assertTrue(!evs.some(e => e.mines_armed), 'nothing armed yet');
    evs = E.step_run(run); // -> (2,1): adjacent to mine -> arms it, no loss
    assertEqual(run.state, 'running');
    assertTrue(evs.some(e => e.mines_armed && e.mines_armed.length === 1), 'mine armed');
    assertTrue(run.mine_state['2,0'], 'mine marked armed');
    evs = E.step_run(run); // -> (3,1), arrow turns left
    assertEqual(run.dir, 3);
    evs = E.step_run(run); // -> (2,1) again: adjacent to armed mine -> boom
    assertEqual(run.state, 'lost');
    assertEqual(run.reason, 'mine');
    assertTrue(evs.some(e => e.kind === 'mine_boom' && e.mine.x === 2 && e.mine.y === 0));
});

test('stepping on a mine cell loses the level immediately', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : (x === 1 ? E.CELL_MINE : E.CELL_EMPTY)),
        { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99 });
    const run = E.new_run(map);
    E.launch(run);
    const evs = E.step_run(run);
    assertEqual(run.state, 'lost');
    assertEqual(run.reason, 'mine');
    assertTrue(evs.some(e => e.kind === 'mine' && e.mine.x === 1 && e.mine.y === 0));
});

test('launch arms mines adjacent to the start without exploding', () => {
    const map = hand_map(3, 3, (x, y) => {
        if (x === 1 && y === 1) { return E.CELL_START; }
        if (x === 1 && y === 0) { return E.CELL_MINE; }
        return E.CELL_EMPTY;
    }, { start: { x: 1, y: 1, dir: 1 }, carrots_total: 99 });
    const run = E.new_run(map);
    E.launch(run);
    assertTrue(run.mine_state['1,0'], 'mine adjacent to start armed at launch');
    assertEqual(run.state, 'running');
});

test('stepping off the grid loses the level (reason sortie)', () => {
    const map = hand_map(2, 2, (x, y) => (x === 1 && y === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 1, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch(run);
    E.step_run(run);
    assertEqual(run.state, 'lost');
    assertEqual(run.reason, 'sortie');
});

test('collecting the last carrot wins immediately', () => {
    const map = hand_map(3, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        return x === 2 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    assertEqual(run.carrots_left, 1);
    E.launch(run);
    E.step_run(run); // (1,0)
    assertEqual(run.state, 'running');
    const evs = E.step_run(run); // (2,0) carrot
    assertEqual(run.state, 'won');
    assertTrue(evs.some(e => e.carrot), 'carrot event');
    assertTrue(evs.some(e => e.kind === 'won'), 'won event');
    assertDeepEqual(E.step_run(run), [], 'no steps after won');
});

test('coins are collected with their tier value', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, coins: { '1,0': 2, '2,0': 3 } });
    const run = E.new_run(map);
    E.launch(run);
    const ev1 = E.step_run(run);
    assertEqual(ev1[0].coin, 2);
    assertEqual(run.coins_collected.length, 1);
    assertEqual(run.coins_collected[0].value, E.COIN_VALUES[2]);
    const ev2 = E.step_run(run);
    assertEqual(ev2[0].coin, 3);
    assertEqual(run.coins_collected.length, 2);
});

/* ---------- placement rules and stock ---------- */

test('placement: stock limits, refund on remove, invalid cells rejected', () => {
    const map = hand_map(3, 3, (x, y) => {
        if (x === 0 && y === 0) { return E.CELL_START; }
        if (x === 2 && y === 2) { return E.CELL_WALL; }
        if (x === 1 && y === 2) { return E.CELL_BUSH; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, budget: [1, 0, 2, 0] });
    const run = E.new_run(map);
    assertDeepEqual(run.stock, [1, 0, 2, 0]);
    assertTrue(E.place_arrow(run, 1, 0, 0), 'one up arrow allowed');
    assertTrue(!E.place_arrow(run, 2, 0, 0), 'stock exhausted for up');
    assertTrue(!E.place_arrow(run, 0, 1, 1), 'no right arrows in budget');
    assertTrue(!E.place_arrow(run, 2, 2, 2), 'cannot place on wall');
    assertTrue(!E.place_arrow(run, 1, 2, 2), 'cannot place on bush');
    assertTrue(!E.place_arrow(run, 0, 0, 2), 'cannot place on start');
    assertTrue(!E.place_arrow(run, 9, 9, 2), 'cannot place off-grid');
    assertTrue(!E.place_arrow(run, 1, 0, 2), 'cannot place on existing arrow');
    assertTrue(E.can_place(run, 1, 1), 'empty cell placeable');
    assertTrue(E.place_arrow(run, 2, 1, 2), 'down arrow allowed');
    assertDeepEqual(run.stock, [0, 0, 1, 0]);
    assertTrue(E.remove_arrow(run, 1, 0), 'remove refunds stock');
    assertDeepEqual(run.stock, [1, 0, 1, 0]);
    assertTrue(!E.remove_arrow(run, 1, 0), 'nothing to remove');
    assertTrue(E.place_arrow(run, 1, 0, 0), 'stock reusable after refund');
    // carrot cells are walkable: arrows may be placed on them
    const map2 = hand_map(2, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_CARROT),
        { start: { x: 0, y: 0, dir: 1 } });
    const run2 = E.new_run(map2);
    assertTrue(E.can_place(run2, 1, 0), 'carrot cell placeable');
});

test('placement is locked once launched', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch(run);
    assertTrue(!E.place_arrow(run, 1, 0, 2), 'no placement while running');
    assertTrue(!E.remove_arrow(run, 1, 0), 'no removal while running');
    assertTrue(!E.launch(run), 'cannot launch twice');
});

test('new_run copies the budget (mutating the run does not touch the map)', () => {
    const map = E.generate_map(2, 5);
    const run = E.new_run(map);
    run.stock[0] = 99;
    assertTrue(map.budget[0] !== 99, 'map budget untouched');
});

/* ---------- timer ---------- */

test('tick: timer runs during placement and the run, expiry loses (temps)', () => {
    const map = hand_map(3, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_EMPTY),
        { start: { x: 0, y: 0, dir: 1 }, time: 10 });
    const run = E.new_run(map);
    assertDeepEqual(E.tick(run, 4), []);
    assertEqual(run.time_left, 6);
    assertTrue(E.launch(run));
    assertDeepEqual(E.tick(run, 2), []);
    assertEqual(run.time_left, 4);
    const evs = E.tick(run, 5);
    assertEqual(run.state, 'lost');
    assertEqual(run.reason, 'temps');
    assertEqual(run.time_left, 0);
    assertTrue(evs.some(e => e.kind === 'lost' && e.reason === 'temps'));
    assertDeepEqual(E.tick(run, 1), [], 'no ticking after loss');
});

/* ---------- scoring and stars ---------- */

test('score_run: coins + time bonus + completion, null when not won', () => {
    const map = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        return x === 3 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, time: 60, tier: 0, coins: { '1,0': 1, '2,0': 2 } });
    const run = E.new_run(map);
    assertEqual(E.score_run(map, run), null, 'not won -> null');
    E.launch(run);
    E.step_run(run); E.step_run(run); E.step_run(run); // collect both coins + carrot
    assertEqual(run.state, 'won');
    run.time_left = 40;
    const s = E.score_run(map, run);
    assertEqual(s.coins, 10 + 25);
    assertEqual(s.time_bonus, 40 * 5);
    assertEqual(s.completion, 100 * 1, 'tier 0 -> level 1 -> 100');
    assertEqual(s.total, s.coins + s.time_bonus + s.completion);
});

test('score_run: level 18 adds the flat completion bonus', () => {
    const map = hand_map(2, 1, (x, y) => (x === 0 ? E.CELL_START : E.CELL_CARROT),
        { start: { x: 0, y: 0, dir: 1 }, time: 25, tier: 17 });
    const run = E.new_run(map);
    E.launch(run);
    E.step_run(run);
    assertEqual(run.state, 'won');
    const s = E.score_run(map, run);
    assertEqual(s.completion, 100 * 18 + 500);
});

test('stars_for: 1 for a win, +1 all coins, +1 >=30% time left, max 3', () => {
    const mk = () => hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        return x === 3 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, time: 60, coins: { '1,0': 1 } });
    const run = E.new_run(mk());
    assertEqual(E.stars_for(run.map, run), 0, 'not won -> 0 stars');
    E.launch(run);
    E.step_run(run); E.step_run(run); E.step_run(run);
    assertEqual(run.state, 'won');
    run.time_left = 10; // < 30% of 60, coin collected though
    assertEqual(E.stars_for(run.map, run), 2, 'win + all coins');
    run.time_left = 50; // >= 30%
    assertEqual(E.stars_for(run.map, run), 3, 'win + coins + time');
    // leave the coin behind: 2 stars max with plenty of time
    const run2 = E.new_run(mk());
    E.launch(run2);
    E.step_run(run2); // skips (1,0)? no: (1,0) has the coin... build map without coin on path instead
    const map3 = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        return x === 3 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, time: 60, coins: { '0,0': 1 } }); // coin on start: never collected
    const run3 = E.new_run(map3);
    E.launch(run3);
    E.step_run(run3); E.step_run(run3); E.step_run(run3);
    run3.time_left = 50;
    assertEqual(E.stars_for(map3, run3), 2, 'win + time but coin missed');
});

/* ---------- save validation ---------- */

test('validate_save: valid save normalizes, corrupt saves are rejected', () => {
    const good = {
        version: 1, unlocked_level: 3, total_score: 4000,
        stars: { '1': 3, '2': 2 }, best: { '1': 1520 },
        settings: { sound: false, music: true }
    };
    const v = E.validate_save(good);
    assertTrue(v !== null);
    assertEqual(v.unlocked_level, 3);
    assertEqual(v.stars['1'], 3);
    assertEqual(v.settings.sound, false);
    assertEqual(E.validate_save(null), null);
    assertEqual(E.validate_save('x'), null);
    assertEqual(E.validate_save({ version: 2, unlocked_level: 1, total_score: 0 }), null, 'wrong version');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 0, total_score: 0 }), null, 'level 0 invalid');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 19, total_score: 0 }), null, 'level 19 invalid');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 1.5, total_score: 0 }), null, 'non-int level');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 1, total_score: -5 }), null, 'negative score');
    // partial garbage inside stars/best is filtered, not fatal
    const mixed = E.validate_save({
        version: 1, unlocked_level: 2, total_score: 10,
        stars: { '1': 2, '2': 9, 'x': 1 }, best: { '1': 100, '3': 'no' }
    });
    assertTrue(mixed !== null);
    assertDeepEqual(Object.keys(mixed.stars), ['1']);
    assertDeepEqual(Object.keys(mixed.best), ['1']);
    assertDeepEqual(mixed.settings, { sound: true, music: true }, 'default settings');
});

/* ---------- summary ---------- */

print('');
print(passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
    throw new Error(failed + ' test(s) failed');
}
