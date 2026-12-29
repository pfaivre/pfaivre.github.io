
test('LEVELS: 18 tiers, all 15x10, item RANGES, level 18 dense/6 walls/6 mines/120s', () => {
    assertEqual(E.LEVELS.length, 18);
    const range = (v) => Array.isArray(v) && v.length === 2 && Number.isInteger(v[0]) &&
        Number.isInteger(v[1]) && v[0] >= 0 && v[0] <= v[1];
    for (const L of E.LEVELS) {
        assertEqual(L.w, 15, 'all levels 15 wide');
        assertEqual(L.h, 10, 'all levels 10 tall');
        for (const k of ['carrots', 'bushes', 'walls_up', 'walls_down', 'mines', 'katanas', 'cut_grass']) {
            assertTrue(range(L[k]), k + ' is a [min,max] range');
        }
        assertTrue(L.carrots[0] >= 1, 'at least one carrot');
        assertTrue(L.time >= 20, 'time limit sane');
        if (L.walls_down[1] > 0) { assertTrue(L.walls_up[1] > 0, 'lowered>0 => raised>0'); }
    }
    for (let t = 0; t < 11; t++) { assertEqual(E.LEVELS[t].time, 60, 'levels 1-11 are 60s'); }
    assertEqual(E.LEVELS[17].time, 120, 'level 18 is 120s');
    for (let t = 1; t < 18; t++) {
        assertTrue(E.LEVELS[t].time >= E.LEVELS[t - 1].time, 'time ramp is non-decreasing');
    }
    for (let t = 0; t < 10; t++) { assertDeepEqual(E.LEVELS[t].katanas, [0, 0], 'no katana before level 11'); }
    assertDeepEqual(E.LEVELS[10].katanas, [1, 1], 'level 11 introduces the katana, stock 1');
    for (let t = 0; t < 6; t++) { assertDeepEqual(E.LEVELS[t].mines, [0, 0], 'no mines before level 7'); }
    assertTrue(E.LEVELS[6].mines[1] > 0, 'level 7 is the first with mines');
    for (let t = 8; t < 11; t++) { assertDeepEqual(E.LEVELS[t].mines, [0, 0], 'levels 9-11 have no mines'); }
    assertTrue(E.LEVELS[11].mines[0] > 0, 'mines come back at level 12');
    assertDeepEqual(E.LEVELS[0].cut_grass, [0, 0]);
    assertDeepEqual(E.LEVELS[1].cut_grass, [0, 0]);
    assertDeepEqual(E.LEVELS[2].cut_grass, [24, 24], 'level 3 has 24 cut-grass cells');
    assertDeepEqual(E.LEVELS[3].cut_grass, [30, 40], 'level 4 highlights cut grass (30-40)');
    assertDeepEqual(E.LEVELS[3].bushes, [2, 4], 'level 4 has few bushes to highlight cut grass');
    assertDeepEqual(E.LEVELS[1].bushes, [34, 39]);
    assertDeepEqual(E.LEVELS[1].carrots, [2, 3]);
    const last = E.LEVELS[17];
    assertEqual(last.mines[1], 6);
    assertEqual(last.walls_up[1] + last.walls_down[1], 6);
    assertTrue(last.bushes[0] >= 70, 'dense bushes on level 18');
});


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
            let carrots = 0, wallsUp = 0, wallsDown = 0, bushes = 0, mines = 0, cutGrass = 0, toggles = 0;
            for (let y = 0; y < map.h; y++) {
                for (let x = 0; x < map.w; x++) {
                    const c = map.cells[y][x];
                    if (E.is_carrot_cell(c)) { carrots++; }
                    if (c === E.CELL_WALL) { wallsUp++; }
                    if (c === E.CELL_WALL_DOWN) { wallsDown++; }
                    if (E.is_bush_cell(c)) { bushes++; }
                    if (c === E.CELL_MINE) { mines++; }
                    if (E.is_cut_cell(c)) { cutGrass++; }
                    if (c === E.CELL_TOGGLE) { toggles++; }
                    assertTrue(c >= E.CELL_EMPTY && c <= E.CELL_BUSH_CUT, 'cell code valid');
                    assertTrue(map.coins[y][x] >= 0 && map.coins[y][x] <= 3, 'coin tier valid');
                }
            }
            const C = map.counts;
            assertTrue(C, 'map carries rolled counts');
            assertEqual(carrots, map.carrots_total, 'carrot count');
            assertEqual(carrots, C.carrots, 'carrot count matches rolled count');
            assertTrue(carrots >= L.carrots[0] && carrots <= L.carrots[1], 'carrots within tier range');
            assertEqual(wallsUp, C.walls_up, 'raised wall count matches rolled count');
            assertTrue(wallsUp >= L.walls_up[0] && wallsUp <= L.walls_up[1], 'raised walls within range');
            assertEqual(wallsDown, C.walls_down, 'lowered wall count matches rolled count');
            assertTrue(wallsDown >= L.walls_down[0] && wallsDown <= L.walls_down[1], 'lowered walls within range');
            assertEqual(bushes, C.bushes, 'bush count matches rolled count');
            assertTrue(bushes >= L.bushes[0] && bushes <= L.bushes[1], 'bushes within range');
            assertEqual(mines, C.mines, 'mine count matches rolled count');
            assertTrue(mines >= L.mines[0] && mines <= L.mines[1], 'mines within range');
            assertEqual(cutGrass, C.cut_grass, 'cut grass count matches rolled count');
            assertTrue(cutGrass >= L.cut_grass[0] && cutGrass <= L.cut_grass[1], 'cut grass within range');
            assertEqual(toggles, C.walls_down > 0 ? 1 : 0, 'toggle cell iff lowered walls (A17)');
            if (C.walls_down > 0) {
                assertTrue(map.toggle && map.cells[map.toggle.y][map.toggle.x] === E.CELL_TOGGLE,
                    'map.toggle points at the toggle cell');
                assertTrue(map.solution.toggles > 0,
                    'solution path triggers the toggle (v59: toggle required like katana)');
            } else {
                assertEqual(map.toggle, null, 'no toggle when no lowered walls');
            }
            assertTrue(map.katana_stock <= C.katanas && map.katana_stock >= map.solution.katanas.length,
                'katana stock: needs + at most 1, capped by rolled tier count');
            let totalBudget = 0;
            for (let d = 0; d < 4; d++) { totalBudget += map.budget[d]; }
            assertEqual(totalBudget, map.solution.arrows.length + 1,
                'arrow budget = required + exactly one spare arrow');
            assertTrue(map.solution.katanas.length <= C.katanas, 'solution katanas within rolled stock');
            for (const k of map.solution.katanas) {
                const c = map.cells[k.y][k.x];
                assertTrue(c !== E.CELL_WALL && c !== E.CELL_WALL_DOWN && c !== E.CELL_BUSH &&
                    c !== E.CELL_MINE && c !== E.CELL_START && c !== E.CELL_TOGGLE && !E.is_cut_cell(c),
                    'solution katana on a walkable, placeable cell');
            }
            const need = [0, 0, 0, 0];
            for (const a of map.solution.arrows) {
                need[a.dir]++;
                assertTrue(a.x >= 0 && a.x < map.w && a.y >= 0 && a.y < map.h, 'solution arrow in grid');
                const c = map.cells[a.y][a.x];
                assertTrue(c !== E.CELL_WALL && c !== E.CELL_WALL_DOWN && c !== E.CELL_BUSH &&
                    c !== E.CELL_START && c !== E.CELL_TOGGLE && !E.is_cut_cell(c),
                    'no solution arrow on obstacle/start/toggle/cut grass (nothing placeable there)');
            }
            for (let d = 0; d < 4; d++) {
                assertTrue(map.budget[d] >= need[d], 'budget covers solution dir ' + E.DIR_NAMES[d]);
            }
        }
    }
});

test('generate_map: no carrot on a cell adjacent to the start (owner request 2026-12-27)', () => {
    for (let t = 0; t < 18; t++) {
        for (let s = 1; s <= 25; s++) {
            const map = E.generate_map(t, s);
            for (let y = 0; y < map.h; y++) {
                for (let x = 0; x < map.w; x++) {
                    if (!E.is_carrot_cell(map.cells[y][x])) { continue; }
                    const d = Math.abs(x - map.start.x) + Math.abs(y - map.start.y);
                    assertTrue(d > 1, 'tier ' + t + ' seed ' + s + ': carrot at ' + x + ',' + y +
                        ' next to start ' + map.start.x + ',' + map.start.y);
                }
            }
        }
    }
});

test('generate_map: carrots are scattered, not clustered (per-tier averages)', () => {
    for (let t = 8; t < 18; t++) {
        let sumX = 0, sumY = 0, worst = 1, n = 0;
        for (let s = 1; s <= 20; s++) {
            const map = E.generate_map(t, s);
            let minX = 99, maxX = -1, minY = 99, maxY = -1;
            for (let y = 0; y < map.h; y++) {
                for (let x = 0; x < map.w; x++) {
                    if (E.is_carrot_cell(map.cells[y][x])) {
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

test('generate_map: the expected path is complex enough for its tier (turns, waypoint coverage, carrots not collinear)', () => {
    for (let t = 0; t < 18; t++) {
        for (let s = 1; s <= 10; s++) {
            const map = E.generate_map(t, s);
            // Floors come from the generator's own exported helpers (SPEC §3.1:
            // early tiers are simple, the last tier keeps the full floors).
            assertTrue(map.solution.arrows.length >= E.arrow_floor(map.carrots_total, t),
                'tier ' + t + ' seed ' + s + ' has too few turns: ' + map.solution.arrows.length);
            assertTrue(map.solution.waypoints >= E.waypoint_floor(map.solution.waypoint_total, t),
                'tier ' + t + ' seed ' + s + ' covers too few waypoints: ' +
                map.solution.waypoints + '/' + map.solution.waypoint_total);
            if (map.carrots_total >= 3) {
                const cells = [];
                for (let y = 0; y < map.h; y++) {
                    for (let x = 0; x < map.w; x++) {
                        if (E.is_carrot_cell(map.cells[y][x])) { cells.push([x, y]); }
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
        for (let s = 1; s <= 8; s++) {
            const map = E.generate_map(t, s);
            const sol = map.solution;
            const C = map.counts;
            if (C.bushes > 0) {
                assertTrue(sol.katanas.length > 0 || sol.bush_adj,
                    'tier ' + t + ' seed ' + s + ': path must cut or run alongside a bush');
            }
            if (C.walls_up + C.walls_down > 0) {
                assertTrue(sol.wall_adj, 'tier ' + t + ' seed ' + s + ': path must run alongside a wall');
            }
            if (C.mines > 0) {
                assertTrue(sol.mines > 0, 'tier ' + t + ' seed ' + s + ': path must pass next to a mine');
            }
            if (C.katanas > 0) {
                assertTrue(sol.katanas.length > 0, 'tier ' + t + ' seed ' + s + ': path must step on a katana');
            }
            if (C.walls_down > 0) {
                assertTrue(sol.toggle, 'tier ' + t + ' seed ' + s + ': toggle must be on the route');
                assertTrue(sol.toggles > 0, 'tier ' + t + ' seed ' + s + ': solution must flip the toggle');
            }
        }
    }
});

test('generate_map: the recorded solution katana is consumed AND cuts a bush (thermos review 2026-12-22)', () => {
    for (let t = 10; t <= 17; t++) {
        for (let s = 1; s <= 25; s++) {
            const map = E.generate_map(t, s);
            assertTrue(map.solution.katanas.length > 0,
                'tier ' + t + ' seed ' + s + ': katana tier never falls back');
            const run = E.new_run(map);
            for (const a of map.solution.arrows) {
                assertTrue(E.place_arrow(run, a.x, a.y, a.dir),
                    'tier ' + t + ' seed ' + s + ': solution arrow placeable');
            }
            for (const k of map.solution.katanas) {
                assertTrue(E.place_katana(run, k.x, k.y),
                    'tier ' + t + ' seed ' + s + ': solution katana placeable');
            }
            assertTrue(E.launch_run(run), 'tier ' + t + ' seed ' + s + ': launch after placing solution');
            let guard = map.w * map.h * 8 + 64, consumed = 0, cut = 0;
            while (run.state === 'running' && guard-- > 0) {
                for (const ev of E.step_run(run)) {
                    if (ev.katana) { consumed++; cut += ev.katana.cut.length; }
                }
            }
            assertEqual(run.state, 'won', 'tier ' + t + ' seed ' + s + ': recorded solution wins');
            assertTrue(consumed > 0, 'tier ' + t + ' seed ' + s + ': the solution steps on the katana');
            assertTrue(cut > 0, 'tier ' + t + ' seed ' + s + ': the katana cuts at least one bush');
        }
    }
});



test('cut grass: walkable, but NO arrow/katana may be placed on it (A16, owner decision 2026-12-19)', () => {
    const map = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 1) { return E.CELL_CUT_GRASS; }
        if (x === 3) { return E.CELL_CARROT; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, katana_stock: 1 });
    const run = E.new_run(map);
    assertTrue(!E.can_place(run, 1, 0), 'no arrow on cut grass');
    const stockBefore = run.stock[2];
    assertTrue(!E.place_arrow(run, 1, 0, 2), 'place_arrow refused on cut grass');
    assertEqual(run.stock[2], stockBefore, 'refused placement does not consume stock');
    assertTrue(run.arrows[0][1] === -1, 'no arrow written on the cut grass cell');
    assertTrue(!E.can_place_katana(run, 1, 0), 'no katana on cut grass');
    assertTrue(!E.place_katana(run, 1, 0), 'place_katana refused on cut grass');
    assertEqual(run.katana_stock, 1, 'refused katana does not consume stock');
    assertTrue(E.can_place(run, 2, 0), 'plain empty cell still placeable');
    E.launch_run(run);
    const evs = E.step_run(run);
    assertEqual(evs[0].kind, 'move');
    assertEqual(run.x, 1);
    assertEqual(run.state, 'running', 'cut grass is walkable');
    E.step_run(run); E.step_run(run);
    assertEqual(run.state, 'won');
});

test('carrot on cut grass (CELL_CARROT_CUT): walkable, eaten like a carrot, no item placement (owner request 2026-12-20)', () => {
    const map = hand_map(4, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 1) { return E.CELL_CARROT_CUT; }
        if (x === 3) { return E.CELL_CARROT; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, katana_stock: 1 });
    const run = E.new_run(map);
    assertEqual(run.carrots_left, 2, 'both carrots counted (plain + on cut grass)');
    assertTrue(!E.can_place(run, 1, 0), 'no arrow on a carrot-on-cut-grass cell (the A16 cut rule wins)');
    assertTrue(!E.can_place_katana(run, 1, 0), 'no katana either');
    assertTrue(E.can_place(run, 2, 0), 'plain empty cell still placeable');
    E.launch_run(run);
    const evs = E.step_run(run);
    assertEqual(evs[0].kind, 'move');
    assertTrue(evs[0].carrot, 'carrot eaten on cut grass');
    assertEqual(run.carrots_left, 1);
    assertEqual(run.state, 'running', 'carrot-on-cut-grass cell is walkable');
    E.step_run(run); E.step_run(run);
    assertEqual(run.state, 'won');
});

test('bush on cut grass (CELL_BUSH_CUT): bounces like a bush, no item placement (owner request 2026-12-21)', () => {
    const map = hand_map(1, 3, (x, y) => {
        if (y === 1) { return E.CELL_START; }
        if (y === 0) { return E.CELL_BUSH_CUT; }
        return E.CELL_BUSH;
    }, { start: { x: 0, y: 1, dir: 0 } });
    assertTrue(E.is_bush_cell(E.CELL_BUSH_CUT), 'BUSH_CUT is a bush');
    assertTrue(E.is_cut_cell(E.CELL_BUSH_CUT), 'BUSH_CUT is cut terrain');
    assertTrue(E.is_bush_cell(E.CELL_BUSH) && !E.is_cut_cell(E.CELL_BUSH), 'plain bush: bush, not cut');
    const run = E.new_run(map);
    assertTrue(!E.can_place(run, 0, 0), 'no arrow on a bush-on-cut-grass cell');
    assertTrue(!E.can_place_katana(run, 0, 0), 'no katana either');
    E.launch_run(run);
    const ev1 = E.step_run(run);
    assertEqual(ev1[0].kind, 'bounce', 'bounces like a plain bush');
    assertEqual(ev1[0].bush.x, 0); assertEqual(ev1[0].bush.y, 0,
        'the bounce carries the hit bush cell');
    assertEqual(run.dir, 2, 'faced down after the bounce');
    assertEqual(map.cells[0][0], E.CELL_BUSH_CUT, 'the bounce leaves the bush in place');
});

test('katana cut on a bush on cut grass leaves CUT grass behind, and a poof restores the bush (owner request 2026-12-21)', () => {
    const map = hand_map(4, 1, (x) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 2) { return E.CELL_BUSH_CUT; }
        if (x === 3) { return E.CELL_WALL; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99, katana_stock: 1 });
    const run = E.new_run(map);
    assertTrue(E.place_katana(run, 1, 0));
    E.launch_run(run);
    let evs = E.step_run(run);
    const move = evs.find(e => e.kind === 'move');
    assertTrue(move && move.katana, 'katana fired');
    assertEqual(move.katana.cut.length, 1, 'the bush on cut grass is cut');
    assertEqual(map.cells[0][2], E.CELL_CUT_GRASS,
        'cutting a bush on cut grass leaves CUT_GRASS, not EMPTY');
    evs = E.step_run(run);
    assertEqual(evs[0].kind, 'move');
    assertEqual(run.x, 2);
    evs = E.step_run(run);
    assertTrue(evs.some(e => e.kind === 'poof' && e.reason === 'mur'), 'poof event');
    assertEqual(map.cells[0][2], E.CELL_BUSH_CUT, 'bush on cut grass restored after the poof');
    assertTrue(run.katanas[0][1], 'katana back on the board after the poof');
});

test('generate_map: carrots can grow on cut grass and maps stay solvable (owner request 2026-12-20)', () => {
    let cutCarrots = 0, maps = 0;
    for (let t = 2; t <= 6; t++) {
        for (let s = 1; s <= 25; s++) {
            const map = E.generate_map(t, s);
            maps++;
            let carrots = 0;
            for (let y = 0; y < map.h; y++) {
                for (let x = 0; x < map.w; x++) {
                    const c = map.cells[y][x];
                    if (E.is_carrot_cell(c)) { carrots++; }
                    if (c === E.CELL_CARROT_CUT) { cutCarrots++; }
                }
            }
            assertEqual(carrots, map.carrots_total, 'tier ' + t + ' seed ' + s + ': every carrot counted');
            const run = solve_map(map);
            assertEqual(run.state, 'won', 'tier ' + t + ' seed ' + s + ' still solvable');
            assertEqual(run.carrots_left, 0, 'tier ' + t + ' seed ' + s + ': all carrots collected');
        }
    }
    assertTrue(cutCarrots > 0, 'carrots actually grow on cut grass across ' + maps + ' generated maps');
});

test('generate_map: bushes can grow on cut grass and maps stay solvable (owner request 2026-12-21)', () => {
    let cutBushes = 0, maps = 0;
    for (let t = 2; t <= 6; t++) {
        for (let s = 1; s <= 25; s++) {
            const map = E.generate_map(t, s);
            maps++;
            let bushes = 0, cutGrass = 0;
            for (let y = 0; y < map.h; y++) {
                for (let x = 0; x < map.w; x++) {
                    const c = map.cells[y][x];
                    if (E.is_bush_cell(c)) { bushes++; }
                    if (E.is_cut_cell(c)) { cutGrass++; }
                    if (c === E.CELL_BUSH_CUT) { cutBushes++; }
                }
            }
            assertEqual(bushes, map.counts.bushes,
                'tier ' + t + ' seed ' + s + ': every bush counted (plain + on cut grass)');
            assertEqual(cutGrass, map.counts.cut_grass,
                'tier ' + t + ' seed ' + s + ': cut count exact (covered bushes included)');
            const run = solve_map(map);
            assertEqual(run.state, 'won', 'tier ' + t + ' seed ' + s + ' still solvable');
        }
    }
    assertTrue(cutBushes > 0, 'bushes actually grow on cut grass across ' + maps + ' generated maps');
});

test('wall toggle: stepping on it flips all walls raised<->lowered (A17)', () => {
    const map = hand_map(5, 3, (x, y) => {
        if (x === 0 && y === 1) { return E.CELL_START; }
        if (x === 1 && y === 1) { return E.CELL_TOGGLE; }
        if (x === 3 && y === 1) { return E.CELL_WALL; }
        if (x === 2 && y === 0) { return E.CELL_WALL_DOWN; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 1, dir: 1 }, carrots_total: 99 });
    const run = E.new_run(map);
    assertTrue(!E.can_place(run, 1, 1), 'no item on the toggle cell');
    assertTrue(!E.can_place(run, 3, 1), 'no item on a raised wall');
    assertTrue(!E.can_place(run, 2, 0), 'no item on a lowered wall either');
    const run2 = E.new_run(map);
    E.launch_run(run2);
    const ev1 = E.step_run(run2);
    assertEqual(ev1[0].kind, 'move');
    assertTrue(ev1[0].toggle, 'toggle event on entry');
    assertEqual(ev1[0].toggle.flipped, 2, 'both walls flipped');
    assertEqual(map.cells[1][3], E.CELL_WALL_DOWN, 'raised wall became lowered');
    assertEqual(map.cells[0][2], E.CELL_WALL, 'lowered wall became raised');
    E.step_run(run2);
    const ev3 = E.step_run(run2);
    assertEqual(ev3[0].kind, 'move');
    assertEqual(run2.x, 3);
});

test('raised wall poofs back (mur, stop-like), lowered wall is walkable (A17)', () => {
    const mk = (wallCode) => hand_map(3, 1, (x, y) => {
        if (x === 0) { return E.CELL_START; }
        if (x === 1) { return wallCode; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 99 });
    const runUp = E.new_run(mk(E.CELL_WALL));
    E.launch_run(runUp);
    const evUp = E.step_run(runUp);
    assertEqual(runUp.state, 'placing', 'raised wall poofs back (mur, stop-like)');
    assertEqual(runUp.reason, 'mur');
    assertTrue(evUp.some(e => e.kind === 'wall'));
    const runDown = E.new_run(mk(E.CELL_WALL_DOWN));
    E.launch_run(runDown);
    const evDown = E.step_run(runDown);
    assertEqual(evDown[0].kind, 'move', 'lowered wall is walkable');
    assertEqual(runDown.state, 'running');
    assertEqual(runDown.x, 1);
});

test('generate_map: toggle levels have the toggle on the solution path, and the win needs the flip (A17)', () => {
    for (let t = 0; t < 18; t++) {
        for (let s = 1; s <= 10; s++) {
            const map = E.generate_map(t, s);
            if (map.counts.walls_down === 0) { continue; }
            assertTrue(map.toggle, 'tier ' + t + ' seed ' + s + ' has a toggle cell');
            const pristine = map.cells.map(r => r.slice());
            const run = E.new_run(map);
            for (const a of map.solution.arrows) { assertTrue(E.place_arrow(run, a.x, a.y, a.dir)); }
            for (const k of map.solution.katanas) { assertTrue(E.place_katana(run, k.x, k.y)); }
            E.launch_run(run);
            let togglesSeen = 0, enteredExRaised = false;
            let guard = map.w * map.h * 8 + 64;
            while (run.state === 'running' && guard-- > 0) {
                const evs = E.step_run(run);
                for (const ev of evs) {
                    if (ev.toggle) { togglesSeen++; }
                    if (ev.kind === 'move' && pristine[ev.y][ev.x] === E.CELL_WALL) {
                        enteredExRaised = true;
                    }
                }
            }
            assertEqual(run.state, 'won', 'tier ' + t + ' seed ' + s + ' winnable');
            assertTrue(togglesSeen > 0, 'tier ' + t + ' seed ' + s + ': solution steps on the toggle');
            assertTrue(enteredExRaised,
                'tier ' + t + ' seed ' + s + ': path crosses a cell that was raised before the flip');
            assertTrue(map.solution.toggles > 0, 'solution.toggles recorded by verify_map');
        }
    }
});

test('generate_map: cut grass count matches the rolled count and never blocks the solution (A16)', () => {
    for (let t = 0; t < 18; t++) {
        const L = E.LEVELS[t];
        for (let s = 1; s <= 8; s++) {
            const map = E.generate_map(t, s);
            let n = 0;
            for (let y = 0; y < map.h; y++) {
                for (let x = 0; x < map.w; x++) {
                    if (E.is_cut_cell(map.cells[y][x])) { n++; }
                }
            }
            assertEqual(n, map.counts.cut_grass, 'tier ' + t + ' seed ' + s + ' cut grass count');
            assertTrue(n >= L.cut_grass[0] && n <= L.cut_grass[1], 'within tier range');
            if (map.counts.cut_grass > 0) {
                for (const a of map.solution.arrows) {
                    assertTrue(!E.is_cut_cell(map.cells[a.y][a.x]),
                        'no solution arrow on cut grass');
                }
                for (const k of map.solution.katanas) {
                    assertTrue(!E.is_cut_cell(map.cells[k.y][k.x]),
                        'no solution katana on cut grass');
                }
            }
        }
    }
    const map = E.generate_map(2, 7);
    let n = 0;
    for (let y = 0; y < map.h; y++) {
        for (let x = 0; x < map.w; x++) {
            if (E.is_cut_cell(map.cells[y][x])) { n++; }
        }
    }
    assertEqual(n, 24, 'level 3 has exactly 24 cut-grass cells');
});

test('generate_map: cut grass forms one or several large blocks, not scattered cells (A16)', () => {
    for (let s = 1; s <= 12; s++) {
        const map = E.generate_map(2, s);
        const isCut = (v) => E.is_cut_cell(v);
        const seen = {};
        let components = 0, biggest = 0;
        for (let y = 0; y < map.h; y++) {
            for (let x = 0; x < map.w; x++) {
                const k = x + ',' + y;
                if (!isCut(map.cells[y][x]) || seen[k]) { continue; }
                components++;
                let size = 0;
                const stack = [[x, y]];
                seen[k] = 1;
                while (stack.length) {
                    const c = stack.pop();
                    size++;
                    for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                        const nx = c[0] + d[0], ny = c[1] + d[1];
                        const nk = nx + ',' + ny;
                        if (nx >= 0 && ny >= 0 && nx < map.w && ny < map.h &&
                            isCut(map.cells[ny][nx]) && !seen[nk]) {
                            seen[nk] = 1;
                            stack.push([nx, ny]);
                        }
                    }
                }
                biggest = Math.max(biggest, size);
            }
        }
        assertTrue(components <= 4, 'seed ' + s + ': cut grass in a few large blocks, got ' + components + ' components');
        assertTrue(biggest >= 8, 'seed ' + s + ': at least one large block (biggest ' + biggest + ' of 24)');
    }
});


test('generate_map: the arrow budget covers the recorded solution plus exactly one spare (v59 fix)', () => {
    for (let t = 0; t < 18; t++) {
        for (let s = 1; s <= 10; s++) {
            const map = E.generate_map(t, s);
            const sol = map.solution;
            const perDir = [0, 0, 0, 0];
            sol.arrows.forEach(a => { perDir[a.dir]++; });
            let total = 0;
            for (let d = 0; d < 4; d++) {
                assertTrue(map.budget[d] >= perDir[d],
                    'tier ' + t + ' seed ' + s + ': budget covers direction ' + d);
                total += map.budget[d];
            }
            // Dead placements are filtered out of the recorded solution, so
            // the budget is exactly the recorded arrows + one spare (SPEC:
            // "the intended route plus at most one spare arrow").
            assertEqual(total, sol.arrows.length + 1,
                'tier ' + t + ' seed ' + s + ': budget = arrows + 1 spare');
        }
    }
});

test('generate_map: complexity floors ramp with the tier (SPEC §3.1)', () => {
    // Arrow floor: 2 at tier 0, 5 at the last tier, non-decreasing between.
    assertEqual(E.arrow_floor(2, 0), 2, 'tier 0: 2-carrot levels need 2 arrows');
    assertEqual(E.arrow_floor(8, 0), 2, 'tier 0 cap is 2 even with many carrots');
    assertEqual(E.arrow_floor(8, 17), 5, 'last tier: cap 5 arrows');
    assertEqual(E.arrow_floor(1, 0), 2, 'floor never drops below 2');
    for (let t = 1; t < 18; t++) {
        assertTrue(E.arrow_floor(5, t) >= E.arrow_floor(5, t - 1), 'arrow floor non-decreasing at tier ' + t);
    }
    // Waypoint floor: a quarter at tier 0 (min 1), a third at the last tier.
    assertEqual(E.waypoint_floor(3, 0), 1, 'tier 0: a quarter of 3 waypoints, min 1');
    assertEqual(E.waypoint_floor(6, 17), 2, 'last tier: a third of 6 waypoints');
    assertEqual(E.waypoint_floor(7, 17), 3, 'last tier: a third of 7 waypoints');
    assertEqual(E.waypoint_floor(0, 5), 0, 'no waypoints -> no floor');
    for (let t = 1; t < 18; t++) {
        assertTrue(E.waypoint_floor(6, t) >= E.waypoint_floor(6, t - 1), 'waypoint floor non-decreasing at tier ' + t);
    }
    // Route-length term: 6% of the grid at tier 0, the old 25% at the last tier.
    assertEqual(E.route_length_term(15, 10, 17), Math.floor(15 * 10 * 0.25), 'last tier keeps the old route term');
    assertTrue(E.route_length_term(15, 10, 0) < E.route_length_term(15, 10, 17) / 2, 'tier 0 route term is less than half');
    for (let t = 1; t < 18; t++) {
        assertTrue(E.route_length_term(15, 10, t) >= E.route_length_term(15, 10, t - 1), 'route term non-decreasing at tier ' + t);
    }
    // Waypoint counts ramp too: 2-4 at tier 0, 5-7 at the last tier.
    const isFb = (m) => m.solution.arrows.length === 0 && m.solution.katanas.length === 0;
    let checked0 = 0, checked17 = 0;
    for (let s = 1; s <= 8 && (checked0 < 3 || checked17 < 3); s++) {
        const m0 = E.generate_map(0, s), m17 = E.generate_map(17, s);
        if (!isFb(m0)) {
            assertTrue(m0.solution.waypoint_total >= 2 && m0.solution.waypoint_total <= 4,
                'tier 0 seed ' + s + ': waypoint count 2-4, got ' + m0.solution.waypoint_total);
            checked0++;
        }
        if (!isFb(m17)) {
            assertTrue(m17.solution.waypoint_total >= 5 && m17.solution.waypoint_total <= 7,
                'last tier seed ' + s + ': waypoint count 5-7, got ' + m17.solution.waypoint_total);
            checked17++;
        }
    }
    assertTrue(checked0 >= 3 && checked17 >= 3, 'enough non-fallback maps sampled');
});
