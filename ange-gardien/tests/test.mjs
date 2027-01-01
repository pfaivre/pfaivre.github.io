// Ange Gardien test harness — native ESM.
// Builds the flat test environment E from real module imports (no source
// transformation). Test case files are loaded via new Function and receive
// E, helpers, and utilities as parameters.
//
// Run from the repository root: node --test ange-gardien/tests/test.mjs

import { test as node_test } from 'node:test';
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import assert from 'node:assert/strict';

// ---- Runtime modules: core ----
import * as versionModule from '../src/core/version.mjs';
import * as storageModule from '../src/core/storage.mjs';
import * as levelsModule from '../src/core/levels.mjs';
import * as releaseNotesModule from '../src/core/release-notes.mjs';
import * as engineModule from '../src/core/engine.mjs';
import * as autotileModule from '../src/core/autotile.mjs';
import * as mapGeneratorModule from '../src/core/map-generator.mjs';
import * as saveModule from '../src/core/save.mjs';
import * as runLoopModule from '../src/core/run-loop.mjs';

// ---- Runtime modules: generated ----
import * as spritesDataModule from '../src/generated/sprites-pixel-data.mjs';
import * as fontMetricsModule from '../src/generated/font-metrics-data.mjs';

// ---- Runtime modules: UI ----
import * as layoutModule from '../src/ui/layout.mjs';
import * as introLayoutModule from '../src/ui/intro-layout.mjs';
import * as gesturesModule from '../src/ui/gestures.mjs';
import * as frameModule from '../src/ui/frame.mjs';
import * as guideModule from '../src/ui/guide.mjs';
import * as guideFlowModule from '../src/ui/guide-flow.mjs';
import * as modalFlowModule from '../src/ui/modal-flow.mjs';
import * as navigationModule from '../src/ui/navigation.mjs';
import * as attemptFlowModule from '../src/ui/attempt-flow.mjs';
import * as frameFlowModule from '../src/ui/frame-flow.mjs';
import * as menuActionsModule from '../src/ui/menu-actions.mjs';
import * as debugFlowModule from '../src/ui/debug-flow.mjs';
import * as widgetsModule from '../src/ui/widgets.mjs';
import * as widgetFlowModule from '../src/ui/widget-flow.mjs';
import * as accessibilityModule from '../src/ui/accessibility.mjs';
import * as inputModule from '../src/ui/input.mjs';
import * as keyboardModule from '../src/ui/keyboard.mjs';
import * as pointerModule from '../src/ui/pointer.mjs';
import * as menuScreensModule from '../src/ui/menu-screens.mjs';
import * as overlayScreensModule from '../src/ui/overlay-screens.mjs';
import * as gameScreenModule from '../src/ui/game-screen.mjs';
import * as gameActionsModule from '../src/ui/game-actions.mjs';

// ---- Runtime modules: audio ----
import * as audioModule from '../src/audio/engine.mjs';
import * as scoreModule from '../src/audio/score.mjs';
import * as audioDebugModule from '../debug/audio-debug.mjs';

// ---- Runtime modules: render ----
// Import order matters for Renderer.prototype side effects: renderer.mjs
// defines Renderer, then extension modules add methods to its prototype.
import * as animationsModule from '../src/render/animations.mjs';
import * as grassModule from '../src/render/grass.mjs';
import * as themesModule from '../src/render/themes.mjs';
import * as clipStateModule from '../src/render/clip-state.mjs';
import * as rendererModule from '../src/render/renderer.mjs';
import * as cameraModule from '../src/render/camera.mjs';
import * as spritesModule from '../src/render/sprites.mjs';
import * as textModule from '../src/render/text.mjs';
import * as particlesModule from '../src/render/particles.mjs';
import * as effectsModule from '../src/render/effects.mjs';
import * as toudouModule from '../src/render/toudou.mjs';
import * as butterflyModule from '../src/render/butterfly.mjs';
import * as boardModule from '../src/render/board.mjs';
import * as backgroundModule from '../src/render/background.mjs';
import * as seasonalButtonCacheModule from '../src/render/seasonal-button-cache.mjs';
import * as uiModule from '../src/render/ui.mjs';
import * as transitionModule from '../src/render/transition.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..');

// Strip ES module syntax to make a source loadable via new Function().
// Still needed by test files that build custom scopes with injected fakes
// (fake document, fake Renderer) — those cannot use real module imports.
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
    return fs.readFileSync(path.join(import.meta.dirname, name), 'utf8');
}

// ---- Build the flat test environment E from real module namespaces ----
// Spreading captures all named exports. Side-effect imports (camera, sprites,
// particles) extend Renderer.prototype at module evaluation time.
const E = {
    ...versionModule,
    ...storageModule,
    ...spritesDataModule,
    ...fontMetricsModule,
    ...levelsModule,
    ...releaseNotesModule,
    ...engineModule,
    ...autotileModule,
    ...mapGeneratorModule,
    ...layoutModule,
    AGIntroLayout: introLayoutModule.AGIntroLayout,
    ...gesturesModule,
    ...animationsModule,
    ...grassModule,
    ...themesModule,
    ...clipStateModule,
    ...rendererModule,
    ...cameraModule,
    ...spritesModule,
    ...textModule,
    ...particlesModule,
    ...effectsModule,
    ...toudouModule,
    ...butterflyModule,
    ...boardModule,
    ...backgroundModule,
    ...seasonalButtonCacheModule,
    ...uiModule,
    ...transitionModule,
    ...frameModule,
};

// Raw module namespaces for tests that need direct module access.
E.mjs = {
    levels: levelsModule,
    engine: engineModule,
    mapGenerator: mapGeneratorModule,
    autotile: autotileModule,
    layout: layoutModule,
    gestures: gesturesModule,
};

// ---- UI factory functions ----
E.createAudio = audioModule.createAudio;
E.compileArrangement = scoreModule.build_arrangement;
E.sfxGallery = audioDebugModule.SFX_GALLERY;
E.createGuideFlow = guideFlowModule.createGuideFlow;
E.createModalFlow = modalFlowModule.createModalFlow;
E.createNavigation = navigationModule.createNavigation;
E.createAttemptFlow = attemptFlowModule.createAttemptFlow;
E.createFrameFlow = frameFlowModule.createFrameFlow;
E.createMenuActions = menuActionsModule.createMenuActions;
E.createDebugFlow = debugFlowModule.createDebugFlow;
E.createWidgetFlow = widgetFlowModule.createWidgetFlow;
E.createAccessibility = accessibilityModule.createAccessibility;
E.createInput = inputModule.createInput;
E.createKeyboard = keyboardModule.createKeyboard;
E.createPointer = pointerModule.createPointer;
E.createMenuScreens = menuScreensModule.createMenuScreens;
E.createOverlayScreens = overlayScreensModule.createOverlayScreens;
E.createGameScreen = gameScreenModule.createGameScreen;
E.createGameActions = gameActionsModule.createGameActions;

// ---- Factory instances that depend on E values ----
E.AGAUDIO = E.createAudio();
E.AGWidgets = widgetsModule.createWidgets({ LEVELS: E.LEVELS, option_level: E.option_level });
E.AGRunLoop = runLoopModule.createRunLoop({
    step_run: E.step_run,
    tick_timer: E.tick_timer,
});
E.SIM_STEP_MS = runLoopModule.SIM_STEP_MS;
E.AGGuide = guideModule.createGuide({
    LEVELS: E.LEVELS,
    CELL: E.CELL,
    CELL_CUT_GRASS: E.CELL_CUT_GRASS,
    CELL_CARROT_CUT: E.CELL_CARROT_CUT,
    CELL_BUSH_CUT: E.CELL_BUSH_CUT,
    CELL_MINE: E.CELL_MINE,
    CELL_TOGGLE: E.CELL_TOGGLE,
});
E.GUIDE_SCENE_COLS = guideModule.GUIDE_SCENE_COLS;
E.GUIDE_SCENE_ROWS = guideModule.GUIDE_SCENE_ROWS;
const AGSave = saveModule.createSave({
    LEVELS: E.LEVELS,
    VEGETABLES: E.VEGETABLES,
    BUYABLES: E.BUYABLES,
    default_options: E.default_options,
    credit_coin_wallet: E.credit_coin_wallet,
    roll_vegetable_levels: E.roll_vegetable_levels,
});
E.SAVE_VERSION = saveModule.SAVE_VERSION;
E.SAVE_KEY = saveModule.SAVE_KEY;
E.DEFAULT_RENDER_QUALITY = saveModule.DEFAULT_RENDER_QUALITY;
E.RENDER_QUALITY_CYCLE = saveModule.RENDER_QUALITY_CYCLE;
E.validate_save = AGSave.validate_save;
E.apply_win_rewards = AGSave.apply_win_rewards;
E.fresh_save = AGSave.fresh_save;

// ---- Test helpers ----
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
        solution: { arrows: [], katanas: [], wall_adj: false, mines: 0, steps: 0 },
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

// ---- Load test case files ----
const CASE_FILES = [
    'test-gen.js',
    'test-run.js',
    'test-run-loop.js',
    'test-veg.js',
    'test-shop.js',
    'test-save.js',
    'test-guide.js',
    'test-release-notes.js',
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
    'test-debug-font.js',
    'test-debug-themes.js',
    'test-render-fx.js',
    'test-render-shadows.js',
    'test-render-toudou-shadow.js',
    'test-start-hint.js',
    'test-intro.js',
    'test-background.js',
    'test-themes.js',
    'test-butterfly.js',
    'test-anims.js',
    'test-title.js',
    'test-start.js',
    'test-png.js',
    'test-icons.js',
    'test-sw.js',
    'test-storage.js',
    'test-app.js',
];
for (const name of CASE_FILES) {
    const run_cases = new Function(
        'E', 'test', 'assertEqual', 'assertTrue', 'assertDeepEqual', 'hand_map', 'solve_map',
        'read_src', 'mjsToClassic', 'require', 'base_dir',
        read_case(name));
    run_cases(E, test, assertEqual, assertTrue, assertDeepEqual, hand_map, solve_map,
        read_src, mjsToClassic, require, ROOT);
}
