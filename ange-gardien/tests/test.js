
const fs = require('node:fs');
const path = require('node:path');
const { test: node_test, before: node_before } = require('node:test');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');

// Strip ES module syntax to make a source loadable via new Function().
// Used to build the flat test environment E from native .mjs sources.
function mjsToClassic(src) {
    src = src.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^import\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
    src = src.replace(/^export\s+default\s+.*?;?\s*$/gm, '');
    src = src.replace(/^export\s+(const|let|var|function|class)\s/gm, '$1 ');
    return src;
}

function read_src(name) {
    return fs.readFileSync(path.join(ROOT, name), 'utf8');
}

function read_case(name) {
    return fs.readFileSync(path.join(__dirname, name), 'utf8');
}

// Topological order: each module's dependencies come before it.
const RUNTIME_MODULES = [
    'src/core/version.mjs',
    'src/core/storage.mjs',
    'src/generated/sprites-pixel-data.mjs',
    'src/core/levels.mjs',
    'src/core/engine.mjs',
    'src/ui/layout.mjs',
    'src/ui/gestures.mjs',
    'src/render/animations.mjs',
    'src/render/grass.mjs',
    'src/core/autotile.mjs',
    'src/core/map-generator.mjs',
    'src/render/renderer.mjs',
    'src/render/camera.mjs',
    'src/render/sprites.mjs',
    'src/render/text.mjs',
    'src/render/particles.mjs',
    'src/render/effects.mjs',
    'src/render/toudou.mjs',
    'src/render/butterfly.mjs',
    'src/render/board.mjs',
    'src/render/background.mjs',
    'src/render/ui.mjs',
    'src/render/transition.mjs',
    'src/ui/frame.mjs',
];

// All runtime modules are now native ES modules. The generated
// sprites-pixel-data.mjs is included in RUNTIME_MODULES below.
// No classic files remain in the test environment.

const src = RUNTIME_MODULES.map(f => mjsToClassic(read_src(f))).join('\n');

const E = new Function(src + '\n;return {' +
    'DIR_NAMES, DX, DY, OPP, NEIGH8, CELL_EMPTY, CELL_WALL, CELL_BUSH, CELL_CARROT, CELL_START, CELL_MINE,' +
    'CELL_CUT_GRASS, CELL_WALL_DOWN, CELL_TOGGLE, CELL_VEGETABLE, CELL_CARROT_CUT, CELL_BUSH_CUT,' +
    'is_carrot_cell, is_bush_cell, is_cut_cell,' +
    'COIN_VALUES, POOF_REASON, LEVELS, VEGETABLES, VEGETABLE_BY_ID, roll_vegetable_levels,' +
    'BUYABLES, BUYABLE_BY_ID, OPTION_DEFAULTS, default_options, option_level, buy_option, apply_options, credit_coin_wallet,' +
    'make_rng, rand_int, shuffle_arr, fresh_grid, copy_grid, skey, dir_index, katana_front_cell, generate_map, new_run, can_place,' +
    'BUSH_SPRITES, bush_sprite_index, cell_hash, carrot_flipped,' +
    'cell_blocks_item, occupied_at, placement_decision,' +
    'place_arrow, remove_arrow, can_place_katana, place_katana, remove_katana, launch_run, step_run, tick_timer,' +
    'poof_back, stop_run,' +
    'advance_core, arm_mines_around, make_world, in_grid, score_run, stars_for, total_coins,' +
    'AUTOTILE_VARIANTS, autotile_mask, autotile_index, autotile_sprite_name,' +
    'autotile_flip_v, autotile_flip_h, autotile_kind, autotile_cell_mask,' +
    'Renderer, AGLayout, AGGestures, AGFrame, AGTransition,' +
    'ANIMS, anim_frames, anim_frame, anim_frame_phase, anim_duration,' +
    'GRASS_LADDER, bake_grass_field,' +
    'FONT_CHARSET, FONT_COLS, FONT_CELL_W, FONT_CELL_H, FONT_GW, FONT_GH,' +
    'FONT_BIG_COLS, FONT_BIG_CELL_W, FONT_BIG_CELL_H, FONT_BIG_GW, FONT_BIG_GH,' +
    'font_metrics, text_shadow_style,' +
    'plunge_pos, arrow_angle_for, angle_for_dir,' +
    'load_json, save_json, remove_raw, storage_available, save_raw, load_raw,' +
    'AG_VERSION, SPRITES_ATLAS, SPRITES' +
    '};')();

node_before(async () => {
    const [runLoopModule, guideModule, guideFlowModule, modalFlowModule, navigationModule, attemptFlowModule, frameFlowModule, menuActionsModule, debugFlowModule, saveModule, audioModule, widgetsModule, widgetFlowModule, accessibilityModule, inputModule, keyboardModule, pointerModule, menuScreensModule, overlayScreensModule, gameScreenModule, gameActionsModule, levelsModule, engineModule, mapGeneratorModule, autotileModule, layoutModule, gesturesModule] = await Promise.all([
        import(pathToFileURL(path.join(ROOT, 'src/core/run-loop.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/guide.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/guide-flow.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/modal-flow.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/navigation.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/attempt-flow.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/frame-flow.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/menu-actions.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/debug-flow.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/core/save.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/audio/engine.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/widgets.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/widget-flow.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/accessibility.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/input.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/keyboard.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/pointer.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/menu-screens.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/overlay-screens.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/game-screen.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/game-actions.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/core/levels.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/core/engine.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/core/map-generator.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/core/autotile.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/layout.mjs')).href),
        import(pathToFileURL(path.join(ROOT, 'src/ui/gestures.mjs')).href)
    ]);
    E.mjs = {
        levels: levelsModule,
        engine: engineModule,
        mapGenerator: mapGeneratorModule,
        autotile: autotileModule,
        layout: layoutModule,
        gestures: gesturesModule
    };
    E.createAudio = audioModule.createAudio;
    E.createGuideFlow = guideFlowModule.createGuideFlow;
    E.createModalFlow = modalFlowModule.createModalFlow;
    E.createNavigation = navigationModule.createNavigation;
    E.createAttemptFlow = attemptFlowModule.createAttemptFlow;
    E.createFrameFlow = frameFlowModule.createFrameFlow;
    E.createMenuActions = menuActionsModule.createMenuActions;
    E.createDebugFlow = debugFlowModule.createDebugFlow;
    E.AGAUDIO = E.createAudio();
    E.AGWidgets = widgetsModule.createWidgets({ LEVELS: E.LEVELS, option_level: E.option_level });
    E.createWidgetFlow = widgetFlowModule.createWidgetFlow;
    E.createAccessibility = accessibilityModule.createAccessibility;
    E.createInput = inputModule.createInput;
    E.createKeyboard = keyboardModule.createKeyboard;
    E.createPointer = pointerModule.createPointer;
    E.createMenuScreens = menuScreensModule.createMenuScreens;
    E.createOverlayScreens = overlayScreensModule.createOverlayScreens;
    E.createGameScreen = gameScreenModule.createGameScreen;
    E.createGameActions = gameActionsModule.createGameActions;
    E.AGRunLoop = runLoopModule.createRunLoop({
        step_run: E.step_run,
        tick_timer: E.tick_timer
    });
    E.SIM_STEP_MS = runLoopModule.SIM_STEP_MS;
    E.AGGuide = guideModule.createGuide({
        LEVELS: E.LEVELS,
        CELL_CUT_GRASS: E.CELL_CUT_GRASS,
        CELL_CARROT_CUT: E.CELL_CARROT_CUT,
        CELL_BUSH_CUT: E.CELL_BUSH_CUT,
        CELL_MINE: E.CELL_MINE,
        CELL_TOGGLE: E.CELL_TOGGLE
    });
    const AGSave = saveModule.createSave({
        LEVELS: E.LEVELS,
        VEGETABLES: E.VEGETABLES,
        BUYABLES: E.BUYABLES,
        default_options: E.default_options,
        credit_coin_wallet: E.credit_coin_wallet,
        roll_vegetable_levels: E.roll_vegetable_levels
    });
    E.SAVE_VERSION = saveModule.SAVE_VERSION;
    E.SAVE_KEY = saveModule.SAVE_KEY;
    E.validate_save = AGSave.validate_save;
    E.apply_win_rewards = AGSave.apply_win_rewards;
    E.fresh_save = AGSave.fresh_save;
});


function test(name, fn) {
    node_test(name, fn);
}

function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
        assert.fail((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) +
            ', got ' + JSON.stringify(actual));
    }
}

function assertTrue(cond, msg) {
    assert.ok(cond, msg);
}

function assertDeepEqual(actual, expected, msg) {
    assert.deepStrictEqual(actual, expected, msg);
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
    'test-gen.js',
    'test-run.js',
    'test-run-loop.js',
    'test-veg.js',
    'test-shop.js',
    'test-save.js',
    'test-guide.js',
    'test-guide-flow.js',
    'test-modal-flow.js',
    'test-navigation.js',
    'test-attempt-flow.js',
    'test-frame-flow.js',
    'test-menu-actions.js',
    'test-debug-flow.js',
    'test-audio.js',
    'test-autotile.js',
    'test-bush.js',
    'test-carrot.js',
    'test-placement.js',
    'test-game-actions.js',
    'test-layout.js',
    'test-widgets.js',
    'test-widget-flow.js',
    'test-accessibility.js',
    'test-menu-screens.js',
    'test-overlay-screens.js',
    'test-game-screen.js',
    'test-input.js',
    'test-keyboard.js',
    'test-pointer.js',
    'test-safe-area.js',
    'test-shell.js',
    'test-loaders.js',
    'test-gestures.js',
    'test-transition.js',
    'test-render.js',
    'test-font.js',
    'test-render-fx.js',
    'test-render-shadows.js',
    'test-render-toudou-shadow.js',
    'test-intro.js',
    'test-butterfly.js',
    'test-anims.js',
    'test-start.js',
    'test-png.js',
    'test-icons.js',
    'test-sw.js',
    'test-storage.js',
    'test-app.js'
];
for (const name of CASE_FILES) {
    const run_cases = new Function(
        'E', 'test', 'assertEqual', 'assertTrue', 'assertDeepEqual', 'hand_map', 'solve_map',
        'SPRITES_SRC', 'read_src', 'mjsToClassic', 'require', 'base_dir',
        read_case(name));
    run_cases(E, test, assertEqual, assertTrue, assertDeepEqual, hand_map, solve_map,
        mjsToClassic(read_src('src/generated/sprites-pixel-data.mjs')), read_src, mjsToClassic, require, ROOT);
}
