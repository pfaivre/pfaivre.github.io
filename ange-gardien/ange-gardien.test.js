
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
    'ange-gardien-audio.js']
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


const CASE_FILES = [
    'ange-gardien.test-gen.js',
    'ange-gardien.test-run.js',
    'ange-gardien.test-veg.js',
    'ange-gardien.test-shop.js',
    'ange-gardien.test-save.js',
    'ange-gardien.test-audio.js',
    'ange-gardien.test-autotile.js',
    'ange-gardien.test-bush.js',
    'ange-gardien.test-carrot.js',
    'ange-gardien.test-placement.js',
    'ange-gardien.test-layout.js',
    'ange-gardien.test-gestures.js',
    'ange-gardien.test-render.js',
    'ange-gardien.test-render-fx.js',
    'ange-gardien.test-render-shadows.js',
    'ange-gardien.test-render-toudou-shadow.js',
    'ange-gardien.test-intro.js',
    'ange-gardien.test-butterfly.js',
    'ange-gardien.test-anims.js',
    'ange-gardien.test-start.js',
    'ange-gardien.test-png.js',
    'ange-gardien.test-sw.js'
];
for (const name of CASE_FILES) {
    const run_cases = new Function(
        'E', 'test', 'assertEqual', 'assertTrue', 'assertDeepEqual', 'hand_map', 'solve_map',
        'SPRITES_SRC', 'read_src',
        read_src(name));
    run_cases(E, test, assertEqual, assertTrue, assertDeepEqual, hand_map, solve_map,
        read_src('sprites-pixel-data.js'), read_src);
}


print('');
print(passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
    throw new Error(failed + ' test(s) failed');
}
