// Unit tests for the Ange gardien engine, run with gjs:
//   gjs ange-gardien/ange-gardien.test.js        (from the repo root)
//   gjs ange-gardien.test.js                     (from the ange-gardien/ directory)
//
// The engine is headless-safe (pure logic, no DOM), so we load the sources into
// a Function scope and export their internals — no globals are touched.
// The test cases themselves live in ange-gardien.test-gen.js (tiers + map
// generation), ange-gardien.test-run.js (movement/run/placement/timer/scoring),
// ange-gardien.test-save.js (save validation), ange-gardien.test-audio.js
// (music-box piece structure), ange-gardien.test-placement.js (canonical
// placement decision, snapshot, win rewards), ange-gardien.test-render.js
// (renderer core) and ange-gardien.test-render-fx.js (M12 FX suites), each run
// in this scope below.

const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);

function read_src(name) {
    const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, name]));
    if (!ok) {
        throw new Error('cannot read ' + name + ' next to ' + scriptPath);
    }
    return byteArray.toString(bytes);
}

const src = ['ange-gardien-engine.js', 'ange-gardien-autotile.js', 'ange-gardien-gen.js',
    'ange-gardien-save.js',
    'ange-gardien-audio.js'] // audio is pure JS at load (no AudioContext until a gesture)
    .map(read_src).join('\n');

const E = new Function(src + '\n;return {' +
    'DIR_NAMES, DX, DY, OPP, CELL_EMPTY, CELL_WALL, CELL_BUSH, CELL_CARROT, CELL_START, CELL_MINE,' +
    'CELL_CUT_GRASS, CELL_WALL_DOWN, CELL_TOGGLE, CELL_VEGETABLE, CELL_CARROT_CUT, CELL_BUSH_CUT,' +
    'is_carrot_cell, is_bush_cell, is_cut_cell,' +
    'COIN_VALUES, SAVE_VERSION, SAVE_KEY, LEVELS, VEGETABLES, VEGETABLE_BY_ID, roll_vegetable_levels,' +
    'BUYABLES, BUYABLE_BY_ID, OPTION_DEFAULTS, default_options, option_level, buy_option, apply_options, credit_coin_wallet,' +
    'make_rng, fresh_grid, skey, dir_index, katana_front_cell, generate_map, new_run, can_place,' +
    'BUSH_SPRITES, bush_sprite_index, cell_hash, carrot_flipped,' +
    'cell_blocks_item, occupied_at, placement_decision,' +
    'place_arrow, remove_arrow, can_place_katana, place_katana, remove_katana, launch_run, step_run, tick_timer,' +
    'poof_back, stop_run,' +
    'advance_core, score_run, stars_for, total_coins, validate_save, apply_win_rewards, AGAUDIO,' +
    'AUTOTILE_VARIANTS, autotile_mask, autotile_index, autotile_sprite_name,' +
    'autotile_flip_v, autotile_flip_h, autotile_kind, autotile_cell_mask' +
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
            if (E.is_carrot_cell(c)) { carrots++; }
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
        toggle: opts.toggle || null,
        vegetable: opts.vegetable || null,
        solution: { arrows: [], katanas: [], wall_adj: false, mines: 0, steps: 0 }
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
    assertTrue(E.launch_run(run), 'launch after placing solution');
    let guard = map.w * map.h * 8 + 64;
    while (run.state === 'running' && guard-- > 0) { E.step_run(run); }
    return run;
}

/* ---------- run the case files in this scope ---------- */

const CASE_FILES = [
    'ange-gardien.test-gen.js',    // tiers + generation + A16/A17
    'ange-gardien.test-run.js',    // movement, placement, timer, scoring
    'ange-gardien.test-veg.js',    // Jackpotager (A18): vegetable levels, pickup, save fields
    'ange-gardien.test-shop.js',   // boutique (A19): BUYABLES, buy_option, apply_options, aimant, wallet
    'ange-gardien.test-save.js',   // validate_save + migrations
    'ange-gardien.test-audio.js',  // music-box piece structure + loop wrap
    'ange-gardien.test-autotile.js', // M8: blob autotiling (mask canonicalization, symmetry, sprite presence)
    'ange-gardien.test-bush.js',    // bush sprite variants (per-cell pick from map seed)
    'ange-gardien.test-carrot.js',  // carrot orientation (per-cell horizontal flip from map seed)
    'ange-gardien.test-placement.js', // canonical placement decision + snapshot + win rewards (thermos review)
    'ange-gardien.test-render.js',    // renderer core: board-rebuild coalescing, animator, event wiring
    'ange-gardien.test-render-fx.js', // M12 FX suites + thermos review regressions (plunge, bush shake, glints)
    'ange-gardien.test-render-shadows.js', // M12 slice 6 map cast shadows (SPEC §9.4)
    'ange-gardien.test-render-toudou-shadow.js', // M12 slice 7 Toudou ground shadow (SPEC §9.5)
    'ange-gardien.test-intro.js',     // M12 slice 12: title meadow + Toudou stroll
    'ange-gardien.test-butterfly.js', // M12 slice 13: the roaming butterfly (fly/rest roam machine)
    'ange-gardien.test-anims.js',     // M11: ANIMS data + player (frame existence, sizes, semantics)
    'ange-gardien.test-start.js',    // M12: start.px <-> gen_start.gjs correspondence (pixel-exact + seal)
    'ange-gardien.test-png.js',      // direct .px -> PNG encoder + pack pixel-exactness
    'ange-gardien.test-sw.js'       // sw.js lifecycle vs fake CacheStorage (thermos review: atomic install, app-scoped match, awaited writes)
];
for (const name of CASE_FILES) {
    const run_cases = new Function(
        'E', 'test', 'assertEqual', 'assertTrue', 'assertDeepEqual', 'hand_map', 'solve_map',
        'SPRITES_SRC', 'read_src',
        read_src(name));
    run_cases(E, test, assertEqual, assertTrue, assertDeepEqual, hand_map, solve_map,
        read_src('sprites-pixel-data.js'), read_src);
}

/* ---------- summary ---------- */

print('');
print(passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
    throw new Error(failed + ' test(s) failed');
}
