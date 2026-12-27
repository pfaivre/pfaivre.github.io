function debugRenderer(calls) {
    return {
        atlas: { id: 'atlas' },
        frames: { 'toudou-idle': { x: 1, y: 2, w: 3, h: 4 } },
        camera: { x: 10, y: 20 }, zoom: 2, boardZoom: 2,
        min_board_zoom: () => 0.5, max_board_zoom: () => 3,
        uiLayout: { worldX: 30, worldY: 40 },
        transition_active: () => { calls.push(['transitioning']); return true; },
        toudou: { anim: 'hop', poof: true },
        introToudou: { phaseT: 0.25 },
        active_bg_state: () => ({ glints: [{}, {}] }),
        butterfly: { phaseT: 0.5, mode: 'fly' }
    };
}

function debugFixture(options) {
    const opts = options || {};
    const calls = [];
    let renderer = opts.renderer === undefined ? debugRenderer(calls) : opts.renderer;
    let hash = opts.hash || '';
    let widgets = opts.widgets || [];
    let createdCanvas = null;
    const imgs = opts.imgs || [];
    const frameValue = opts.frame || { x: 0, y: 0, w: 544, h: 384 };
    const state = {
        screen: opts.screen || 'game',
        run: opts.run === undefined ? { state: 'running', reason: null } : opts.run,
        map: opts.map === undefined ? { id: 'map' } : opts.map,
        save: opts.save || { id: 'save' },
        tier: opts.tier === undefined ? 2 : opts.tier,
        modal: opts.modal === undefined ? { titleLines: ['Guide', 'bienvenue'] } : opts.modal,
        focus: opts.focus || 'launch_stop',
        hover: opts.hover || 'level_1',
        selected: { type: 'arrow', dir: 1 }
    };
    const els = {
        canvas: {
            getBoundingClientRect: () => {
                calls.push(['rect']);
                return { left: 100, top: 200 };
            }
        },
        status: { textContent: opts.status || 'Status' }
    };
    const document = {
        querySelectorAll: selector => {
            calls.push(['querySelectorAll', selector]);
            return imgs;
        },
        createElement: tag => {
            calls.push(['createElement', tag]);
            const cx = {
                imageSmoothingEnabled: true,
                drawImage: (...args) => { calls.push(['drawImage', ...args]); }
            };
            createdCanvas = {
                width: 0, height: 0,
                getContext: type => { calls.push(['getContext', type]); return cx; },
                toDataURL: type => {
                    calls.push(['toDataURL', type]);
                    return opts.dataUrl || 'data:image/png;base64,debug';
                },
                cx: cx
            };
            return createdCanvas;
        }
    };
    const window = {};
    const AGLayout = {
        to_canvas: (point, origin) => {
            calls.push(['to_canvas', point, origin]);
            return opts.toCanvas ? opts.toCanvas(point, origin) : { x: point.x + 1, y: point.y + 1 };
        }
    };
    const AGAUDIO = { click: () => { calls.push(['audio_click']); } };
    const AGGameActions = {
        try_place: (x, y) => { calls.push(['try_place', x, y]); },
        do_launch: () => { calls.push(['do_launch']); }
    };
    const AGFrameFlow = { tick_once: ts => { calls.push(['frame', ts]); } };
    const AGAttemptFlow = {
        start_level: (tier, origin) => { calls.push(['start_level', tier, origin]); }
    };
    const AGWidgetFlow = {
        widget_by_action: action => {
            calls.push(['widget_by_action', action]);
            return widgets.find(widget => widget.action === action) || null;
        },
        current_list: () => { calls.push(['current_list']); return widgets; }
    };
    const api = E.createDebugFlow({
        document, window,
        get_hash: () => hash,
        AGLayout, AGAUDIO, AGGameActions, AGFrameFlow, AGAttemptFlow, AGWidgetFlow,
        get_renderer: () => renderer,
        get_elements: () => els,
        get_screen: () => state.screen,
        get_run: () => state.run,
        get_map: () => state.map,
        get_save: () => state.save,
        get_tier: () => state.tier,
        get_modal: () => state.modal,
        get_focus_action: () => state.focus,
        get_hover_action: () => state.hover,
        set_selected: value => { state.selected = value; calls.push(['set_selected', value]); },
        on_pointer_down: event => {
            calls.push(['down', event.button, event.clientX, event.clientY, event.pointerId]);
        },
        on_pointer_up: event => {
            calls.push(['up', event.button, event.clientX, event.clientY, event.pointerId]);
        },
        on_pointer_move: event => { calls.push(['move', event.clientX, event.clientY]); },
        on_key: event => { calls.push(['key', event.key, event.repeat, typeof event.preventDefault]); },
        pick: (x, y) => {
            calls.push(['pick', x, y]);
            return { kind: 'pick', x: x, y: y };
        },
        frame: () => frameValue
    });
    return {
        api, calls, window, state, els, imgs,
        audio: AGAUDIO, gameActions: AGGameActions, frameFlow: AGFrameFlow, attemptFlow: AGAttemptFlow,
        frameValue,
        getRenderer: () => renderer,
        setRenderer: value => { renderer = value; },
        getCreatedCanvas: () => createdCanvas,
        setHash: value => { hash = value; },
        setWidgets: value => { widgets = value; }
    };
}

test('debug flow: header slicing preserves guards, canvas pixels, and image assignment', () => {
    const empty = debugFixture({ imgs: [] });
    empty.api.slice_header_logo();
    assertDeepEqual(empty.calls, [['querySelectorAll', '.header-logo img']]);
    assertEqual(empty.getCreatedCanvas(), null);
    const noAtlas = debugFixture({ imgs: [{}] });
    noAtlas.getRenderer().atlas = null;
    noAtlas.api.slice_header_logo();
    assertDeepEqual(noAtlas.calls, [['querySelectorAll', '.header-logo img']]);
    const noFrame = debugFixture({ imgs: [{}] });
    noFrame.getRenderer().frames = {};
    noFrame.api.slice_header_logo();
    assertDeepEqual(noFrame.calls, [['querySelectorAll', '.header-logo img']]);
    const f = debugFixture({ imgs: [{}, {}] });
    f.api.slice_header_logo();
    assertDeepEqual(f.calls.map(call => call[0]), [
        'querySelectorAll', 'createElement', 'getContext', 'drawImage', 'toDataURL'
    ]);
    const canvas = f.getCreatedCanvas();
    assertEqual(canvas.width, 3);
    assertEqual(canvas.height, 4);
    assertEqual(canvas.cx.imageSmoothingEnabled, false);
    assertDeepEqual(f.calls[3].slice(1), [f.getRenderer().atlas, 1, 2, 3, 4, 0, 0, 3, 4]);
    assertDeepEqual(f.calls[4], ['toDataURL', 'image/png']);
    assertDeepEqual(f.imgs.map(img => img.src), [
        'data:image/png;base64,debug', 'data:image/png;base64,debug'
    ]);
});

test('debug flow: hash gating and direct action references preserve the debug surface', () => {
    const f = debugFixture({ hash: '' });
    const sentinel = { sentinel: true };
    f.window.__AG = sentinel;
    f.api.install_debug_harness();
    assertTrue(f.window.__AG === sentinel);
    f.setHash('#debug');
    f.api.install_debug_harness();
    const A = f.window.__AG;
    assertTrue(A !== sentinel);
    assertTrue(A.audio() === f.audio);
    assertTrue(A.launch_run === f.gameActions.do_launch);
    assertTrue(A.frame === f.frameFlow.tick_once);
    assertTrue(A.start_level === f.attemptFlow.start_level);
    assertEqual(A.transitioning(), true);
    assertDeepEqual(f.calls, [['transitioning']]);
    const amp = debugFixture({ hash: '&debug' });
    amp.api.install_debug_harness();
    assertTrue(!!amp.window.__AG);
    const other = debugFixture({ hash: '#other' });
    other.api.install_debug_harness();
    assertEqual(other.window.__AG, undefined);
});

test('debug flow: placement, taps, keyboard, movement, and picking preserve event payloads', () => {
    const f = debugFixture({ hash: '#debug' });
    f.api.install_debug_harness();
    const A = f.window.__AG;
    A.place_at(2, 3);
    A.place_at(4, 5, 3);
    A.katana_at(6, 7);
    assertDeepEqual(f.calls, [
        ['set_selected', { type: 'arrow', dir: 1 }], ['try_place', 2, 3],
        ['set_selected', { type: 'arrow', dir: 3 }], ['try_place', 4, 5],
        ['set_selected', { type: 'katana' }], ['try_place', 6, 7]
    ]);
    f.calls.length = 0;
    A.tap(10, 20);
    assertDeepEqual(f.calls, [
        ['rect'], ['down', 0, 110, 220, 1], ['up', 0, 110, 220, 1]
    ]);
    f.calls.length = 0;
    A.key('Enter', { repeat: true });
    A.key('Tab');
    assertDeepEqual(f.calls, [
        ['key', 'Enter', true, 'function'], ['key', 'Tab', false, 'function']
    ]);
    f.calls.length = 0;
    A.move(5, 6);
    assertDeepEqual(f.calls, [['rect'], ['move', 105, 206]]);
    f.calls.length = 0;
    assertDeepEqual(A.pick_fb(7, 8), { kind: 'pick', x: 107, y: 208 });
    assertDeepEqual(f.calls, [['rect'], ['pick', 107, 208]]);
});

test('debug flow: world, action, and widget coordinates preserve conversion and disabled policy', () => {
    const f = debugFixture({
        hash: '#debug',
        widgets: [
            { action: 'level_1', x: 10, y: 20, w: 30, h: 40, label: 'One' },
            { action: 'disabled', x: 1, y: 2, w: 3, h: 4, disabled: true },
            { action: 'plain', x: 5, y: 6, w: 7, h: 8 }
        ]
    });
    f.api.install_debug_harness();
    const A = f.window.__AG;
    assertEqual(A.tap_action('missing'), false);
    assertEqual(A.tap_action('disabled'), false);
    assertDeepEqual(f.calls, [
        ['widget_by_action', 'missing'], ['widget_by_action', 'disabled']
    ]);
    f.calls.length = 0;
    assertEqual(A.tap_action('level_1'), true);
    assertDeepEqual(f.calls, [
        ['widget_by_action', 'level_1'],
        ['to_canvas', { x: 25, y: 40 }, f.frameValue],
        ['rect'], ['down', 0, 126, 241, 1], ['up', 0, 126, 241, 1]
    ]);
    f.window.__AG.tap = (x, y) => { f.calls.push(['override_tap', x, y]); };
    f.calls.length = 0;
    assertEqual(A.tap_action('level_1'), true);
    assertDeepEqual(f.calls, [
        ['widget_by_action', 'level_1'],
        ['to_canvas', { x: 25, y: 40 }, f.frameValue], ['override_tap', 26, 41]
    ]);
    f.calls.length = 0;
    A.tap_world(15, 25);
    assertDeepEqual(f.calls, [
        ['rect'], ['to_canvas', { x: 10, y: 10 }, { x: 30, y: 40 }],
        ['down', 0, 111, 211, 1], ['up', 0, 111, 211, 1]
    ]);
    f.calls.length = 0;
    assertDeepEqual(A.widgets(), [
        { action: 'level_1', x: 11, y: 21, w: 30, h: 40, disabled: false, label: 'One' },
        { action: 'disabled', x: 2, y: 3, w: 3, h: 4, disabled: true, label: '' },
        { action: 'plain', x: 6, y: 7, w: 7, h: 8, disabled: false, label: '' }
    ]);
    assertDeepEqual(f.calls.map(call => call[0]), [
        'current_list', 'to_canvas', 'to_canvas', 'to_canvas'
    ]);
});

test('debug flow: state snapshots preserve full and absent renderer, run, and modal fields', () => {
    const f = debugFixture({ hash: '#debug' });
    f.api.install_debug_harness();
    const A = f.window.__AG;
    assertDeepEqual(A.state(), {
        screen: 'game', state: 'running', reason: null,
        map: { id: 'map' }, run: { state: 'running', reason: null }, save: { id: 'save' },
        level_label: 'Niveau 3', status: 'Status',
        modal_title: 'Guide bienvenue', modal_hidden: false,
        focus: 'launch_stop', hover: 'level_1',
        toudou_anim: 'hop', toudou_poof: true,
        intro_stroll: true, intro_phaseT: 0.25, menu_glints: 2,
        board_zoom: 2, board_zoom_min: 0.5, board_zoom_max: 3, ui_scale: 2,
        butterfly: true, butterfly_phaseT: 0.5, butterfly_mode: 'fly'
    });
    f.setRenderer(null);
    f.state.run = null;
    f.state.map = null;
    f.state.modal = null;
    f.state.tier = 0;
    const empty = A.state();
    assertEqual(empty.state, null);
    assertEqual(empty.reason, null);
    assertEqual(empty.map, null);
    assertEqual(empty.run, null);
    assertEqual(empty.level_label, 'Niveau 1');
    assertEqual(empty.modal_title, '');
    assertEqual(empty.modal_hidden, true);
    assertEqual(empty.toudou_anim, null);
    assertEqual(empty.toudou_poof, false);
    assertEqual(empty.intro_stroll, false);
    assertEqual(empty.intro_phaseT, null);
    assertEqual(empty.menu_glints, -1);
    assertEqual(empty.board_zoom, null);
    assertEqual(empty.board_zoom_min, null);
    assertEqual(empty.board_zoom_max, null);
    assertEqual(empty.ui_scale, null);
    assertEqual(empty.butterfly, false);
    assertEqual(empty.butterfly_phaseT, null);
    assertEqual(empty.butterfly_mode, null);
});

test('debug flow: modal_info exposes geometry and scroll state, null when closed', () => {
    const f = debugFixture({ hash: '#debug', modal: {
        titleLines: ['Notes de version'], guide: false,
        x: 10, y: 20, w: 300, h: 200,
        maxScroll: 150, scrollOffset: 40,
        contentTop: 60, contentViewportH: 100, layoutKey: '320x240x2'
    } });
    f.api.install_debug_harness();
    const A = f.window.__AG;
    assertDeepEqual(A.modal_info(), {
        title: 'Notes de version', guide: false,
        x: 10, y: 20, w: 300, h: 200,
        maxScroll: 150, scrollOffset: 40,
        contentTop: 60, contentViewportH: 100, layoutKey: '320x240x2'
    });
    f.state.modal = null;
    assertEqual(A.modal_info(), null);
    // Modals without scroll metrics (guide modals) report zeroed defaults.
    f.state.modal = { titleLines: ['Guide'], guide: true };
    const info = A.modal_info();
    assertEqual(info.title, 'Guide');
    assertEqual(info.guide, true);
    assertEqual(info.maxScroll, 0);
    assertEqual(info.scrollOffset, 0);
    assertEqual(info.layoutKey, '');
});

test('debug flow: app boot composition, loaders, offline shell, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    const debug = read_src('src/ui/debug-flow.mjs');
    assertTrue(app.includes("import { createDebugFlow } from './debug-flow.mjs';"));
    assertTrue(app.includes('var AGDebugFlow = createDebugFlow({'));
    assertTrue(app.includes('AGDebugFlow.slice_header_logo()'));
    assertTrue(app.includes('AGDebugFlow.install_debug_harness()'));
    assertTrue(app.includes('function boot()'));
    assertTrue(app.includes("document.addEventListener('keydown', on_key)"));
    assertTrue(app.includes('new ResizeObserver(schedule_resize)'));
    assertTrue(app.includes('renderer.load(function()'));
    assertTrue(!app.includes('function slice_header_logo('));
    assertTrue(!app.includes('window.__AG'));
    assertTrue(debug.includes("document.querySelectorAll('.header-logo img')"));
    assertTrue(debug.includes('window.__AG = {'));
    const index = read_src('index.html');
    const menu = index.indexOf('src="src/ui/menu-actions.mjs"');
    const flow = index.indexOf('src="src/ui/debug-flow.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(menu >= 0 && flow > menu && entry > flow);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/debug-flow.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/menu-actions.mjs'") < sw.indexOf("'./src/ui/debug-flow.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/debug-flow.mjs'") < sw.indexOf("'./src/ui/app.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/debug-flow.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/debug-flow.mjs`'));
});
