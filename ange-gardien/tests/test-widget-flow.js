function widgetFlowFixture(options) {
    const opts = options || {};
    const calls = [];
    let screen = opts.screen || 'levels';
    let modal = opts.modal === undefined ? null : opts.modal;
    let focus = opts.focus === undefined ? 'first' : opts.focus;
    let hover = 'hover';
    let pressed = 'pressed';
    let status = opts.status === undefined ? 'status' : opts.status;
    const save = { id: 'save',
        total_score: opts.totalScore === undefined ? 0 : opts.totalScore,
        coin_wallet: opts.coinWallet === undefined ? 0 : opts.coinWallet };
    const run = { id: 'run' };
    const renderer = {
        reduced: !!opts.reduced,
        hudLayout: opts.hudLayout,
        text_width: (text, scale) => {
            calls.push(['width', text, scale]);
            return text.length * scale;
        },
        text_line_height: scale => { calls.push(['line_height', scale]); return 12; },
        intro_ui_metrics: () => { calls.push(['intro_metrics']); return { metric: 1 }; },
        fit_text_scale: (text, maxW, desired, big) => {
            calls.push(['fit', text, maxW, desired, big]);
            return desired;
        }
    };
    const els = {
        status: {
            get textContent() { return status; },
            set textContent(value) { status = value; }
        }
    };
    const AGLayout = {
        levels: (w, h, scale, count, text) => {
            calls.push(['levels', w, h, scale, count, text]);
            return { kind: 'levels', maxScroll: 50 };
        },
        game: (w, h, scale) => {
            calls.push(['game', w, h, scale]);
            return { kind: 'game', maxScroll: 0 };
        },
        shop: (w, h, scale, buyables, shopStatus, wrap, lineHeight) => {
            calls.push(['shop', w, h, scale, buyables, shopStatus, lineHeight]);
            return { kind: 'shop', maxScroll: 75, wrapped: wrap(shopStatus, 20, 1) };
        },
        settings: (w, h, scale) => {
            calls.push(['settings', w, h, scale]);
            return { kind: 'settings', maxScroll: 25 };
        },
        to_canvas: (point, frame) => {
            calls.push(['to_canvas', point, frame]);
            return { x: point.x + frame.x, y: point.y + frame.y };
        }
    };
    const AGIntroLayout = {
        intro_screen_frame: (frame, scale, metrics, texts, measure) => {
            calls.push(['intro', frame, scale, metrics, texts,
                measure.width('A', 1, false), measure.lineHeight(1, false),
                measure.fit('A', 10, 2, false), measure.titleSprite]);
            return { kind: 'intro', maxScroll: 0 };
        }
    };
    const AGWidgets = {
        cache_key: (state, offset) => {
            calls.push(['cache_key', state.screen, state.status, offset]);
            return state.screen + '|' + state.status + '|' + offset;
        },
        build_structural: (state, layout, offset) => {
            calls.push(['build_structural', state.screen, layout.kind, offset]);
            return [
                { action: 'first', x: 1, y: 2, w: 10, h: 10 },
                { action: 'second', x: 20, y: 30, w: 10, h: 10 }
            ];
        },
        apply_dynamic: (widgets, state) => {
            calls.push(['apply_dynamic', state.focus_action, state.hover_action]);
            widgets.forEach(widget => { widget.dynamic = state.focus_action; });
        },
        by_action: (list, action) => {
            calls.push(['by_action', action]);
            return list.find(widget => widget.action === action) || null;
        },
        center_in_canvas: (widget, frame, converter) => {
            calls.push(['center', widget && widget.action, frame]);
            return widget ? converter({ x: widget.x + widget.w / 2, y: widget.y + widget.h / 2 }, frame) : null;
        },
        next_focus: (list, current, dir) => {
            calls.push(['next_focus', current, dir]);
            return opts.noNext ? null : { action: 'second', x: 20, y: 30, w: 10, h: 10 };
        },
        is_scrollable: (widget, currentScreen, currentModal) => {
            calls.push(['scrollable', widget.action, currentScreen, currentModal]);
            return !!opts.scrollable;
        }
    };
    const scroll = {
        offset: currentScreen => { calls.push(['offset', currentScreen]); return 5; },
        target: currentScreen => { calls.push(['target', currentScreen]); return 6; },
        set_target: (name, layout, offset, immediate, reduced) => {
            calls.push(['set_target', name, layout.kind, offset, immediate, reduced]);
        },
        clamp: (currentScreen, layout) => {
            calls.push(['clamp', currentScreen, layout.kind]);
            return opts.clamp === undefined ? 5 : opts.clamp;
        },
        reveal: (currentScreen, layout, widget, offset) => {
            calls.push(['reveal', currentScreen, layout.kind, widget.action, offset]);
            return 42;
        }
    };
    const api = E.createWidgetFlow({
        AG_VERSION: 'v56', LEVELS: new Array(18), VEGETABLES: E.VEGETABLES, BUYABLES: ['buy'], SPRITES: E.SPRITES,
        AGLayout, AGIntroLayout, AGWidgets,
        scroll_gesture: scroll,
        activate: action => { calls.push(['activate', action]); },
        get_screen: () => screen,
        get_modal: () => modal,
        get_save: () => save,
        get_run: () => run,
        get_renderer: () => renderer,
        get_elements: () => els,
        get_focus_action: () => focus,
        set_focus_action: value => { focus = value; calls.push(['focus', value]); },
        get_hover_action: () => hover,
        get_pressed_action: () => pressed,
        get_pressed_at: () => 123,
        frame: () => ({ x: 5, y: 7 }),
        fw: () => 320,
        fh: () => 240,
        ui_s: () => 2,
        ts: value => value * 2
    });
    return {
        api, calls, renderer,
        getFocus: () => focus,
        getWidgets: () => api.get_widgets(),
        setScreen: value => { screen = value; },
        setModal: value => { modal = value; },
        setFocus: value => { focus = value; },
        setStatus: value => { status = value; },
        setScore: value => { save.total_score = value; },
        setWallet: value => { save.coin_wallet = value; }
    };
}

function widgetFlowCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

test('widget flow: wrap_text splits a word wider than the line instead of emitting it whole', () => {
    const f = widgetFlowFixture({ screen: 'intro' });
    // The fixture measures text.length * scale: 20 chars into a 10px line
    // at scale 1 must become two 10-char chunks — emitted whole, the
    // modal's clip would cut glyphs away.
    assertDeepEqual(f.api.wrap_text('supercalifragilistic', 10, 1),
        ['supercalif', 'ragilistic']);
    // The chunks rejoin the surrounding text greedily afterwards.
    assertDeepEqual(f.api.wrap_text('un supercalifragilistic mot', 10, 1),
        ['un', 'supercalif', 'ragilistic', 'mot']);
    // A word that fits is untouched.
    assertDeepEqual(f.api.wrap_text('one two three', 7, 1), ['one two', 'three']);
});

test('widget flow: wrapping, intro metrics, screen layouts, and layout cache are preserved', () => {
    const f = widgetFlowFixture({ screen: 'intro' });
    assertDeepEqual(f.api.wrap_text('one two three', 7, 1), ['one two', 'three']);
    const intro = f.api.current_layout();
    assertEqual(intro.kind, 'intro');
    const introCall = widgetFlowCalls(f.calls, 'intro')[0];
    assertEqual(introCall[4].version, 'beta build v56');
    assertEqual(introCall[4].title, undefined, 'no title text: the emblem sprite carries it');
    assertDeepEqual(introCall[8], { w: E.SPRITES['title'].w, h: E.SPRITES['title'].h },
        'the emblem native size comes from the packed atlas data');
    assertDeepEqual(introCall.slice(5, 8), [1, 12, 2]);
    assertEqual(f.api.current_layout(), intro);
    assertEqual(widgetFlowCalls(f.calls, 'intro').length, 1);
    f.setScreen('levels');
    assertEqual(f.api.current_layout().kind, 'levels');
    f.setScreen('game');
    assertEqual(f.api.current_layout().kind, 'game');
    f.setScreen('settings');
    assertEqual(f.api.current_layout().kind, 'settings');
    f.setScreen('shop');
    const shop = f.api.current_layout();
    assertEqual(shop.kind, 'shop');
    assertDeepEqual(widgetFlowCalls(f.calls, 'shop')[0].slice(1, 6), [320, 240, 2, ['buy'], 'status']);
    f.setStatus('changed');
    assertEqual(f.api.current_layout().kind, 'shop');
    assertEqual(widgetFlowCalls(f.calls, 'shop').length, 2);
    const hud = { kind: 'hud' };
    const game = widgetFlowFixture({ screen: 'game', hudLayout: hud });
    assertEqual(game.api.current_layout(), hud);
});

test('widget flow: level layout takes a measure object and ignores save totals', () => {
    const f = widgetFlowFixture({ screen: 'levels', totalScore: 12, coinWallet: 34 });
    f.api.current_layout();
    const call = widgetFlowCalls(f.calls, 'levels')[0];
    assertDeepEqual(call.slice(1, 5), [320, 240, 2, 18]);
    assertEqual(call[5].scale, 2, 'the integer text scale');
    assertEqual(typeof call[5].width, 'function', 'the width function for the horizontal fit gate');
    assertEqual(call[5].vegetables, E.VEGETABLES.length, 'the vegetable count for the fit gate');
    f.api.current_layout();
    assertEqual(widgetFlowCalls(f.calls, 'levels').length, 1);
    // The layout no longer reads the save (the score/wallet readouts left
    // the level-select header in v60): total changes must not rebuild it.
    f.setScore(13);
    f.api.current_layout();
    assertEqual(widgetFlowCalls(f.calls, 'levels').length, 1);
    f.setWallet(35);
    f.api.current_layout();
    assertEqual(widgetFlowCalls(f.calls, 'levels').length, 1);
});

test('widget flow: structural cache, dynamic state, modal lists, lookup, and centers agree', () => {
    const f = widgetFlowFixture({});
    const first = f.api.build_widgets();
    const second = f.api.build_widgets();
    assertEqual(first, second);
    assertEqual(widgetFlowCalls(f.calls, 'build_structural').length, 1);
    assertEqual(widgetFlowCalls(f.calls, 'apply_dynamic').length, 2);
    assertEqual(f.api.get_widgets(), first);
    assertEqual(f.api.current_list(), first);
    assertEqual(f.api.widget_by_action('second').action, 'second');
    assertDeepEqual(f.api.widget_center('second'), { x: 30, y: 42 });
    const modalWidgets = [{ action: 'modal_0' }];
    f.setModal({ widgets: modalWidgets });
    assertEqual(f.api.current_list(), modalWidgets);
    assertEqual(f.api.widget_by_action('modal_0'), modalWidgets[0]);
    assertEqual(widgetFlowCalls(f.calls, 'build_structural').length, 1);
});

test('widget flow: focus reveal scrolls and rebuilds while activation uses current focus', () => {
    const f = widgetFlowFixture({ scrollable: true, reduced: true });
    f.api.move_focus(1);
    assertEqual(f.getFocus(), 'second');
    assertDeepEqual(widgetFlowCalls(f.calls, 'reveal'), [['reveal', 'levels', 'levels', 'second', 5]]);
    assertDeepEqual(widgetFlowCalls(f.calls, 'set_target'), [
        ['set_target', 'levels', 'levels', 42, false, true]
    ]);
    assertEqual(widgetFlowCalls(f.calls, 'build_structural').length, 1);
    assertEqual(widgetFlowCalls(f.calls, 'apply_dynamic').length, 2);
    f.api.activate_focused();
    assertDeepEqual(widgetFlowCalls(f.calls, 'activate'), [['activate', 'second']]);
    const none = widgetFlowFixture({ noNext: true });
    none.api.move_focus(-1);
    assertDeepEqual(none.calls[none.calls.length - 1], ['next_focus', 'first', -1]);
    assertEqual(none.getFocus(), 'first');
    assertEqual(widgetFlowCalls(none.calls, 'scrollable').length, 0);
    assertEqual(widgetFlowCalls(none.calls, 'reveal').length, 0);
    const idle = widgetFlowFixture({ focus: null });
    idle.api.activate_focused();
    assertDeepEqual(idle.calls, []);
});

test('widget flow: invalidation recomputes both layout and structural widget caches', () => {
    const f = widgetFlowFixture({});
    f.api.current_layout();
    f.api.build_widgets();
    f.api.current_layout();
    f.api.build_widgets();
    assertEqual(widgetFlowCalls(f.calls, 'levels').length, 1);
    assertEqual(widgetFlowCalls(f.calls, 'build_structural').length, 1);
    f.api.invalidate_caches();
    f.api.current_layout();
    f.api.build_widgets();
    assertEqual(widgetFlowCalls(f.calls, 'levels').length, 2);
    assertEqual(widgetFlowCalls(f.calls, 'build_structural').length, 2);
});

test('widget flow: the draw-path scroll offset snaps to the virtual pixel grid', () => {
    // Scroll sync: the draw primitives round differently (wood faces snap
    // to the virtual grid, text and buttons round to whole frame px,
    // panels draw at exact coordinates), so a fractional offset makes them
    // advance in different step sizes and desyncs text from background
    // during animated scrolls. clamp_current_scroll quantizes the offset
    // to the UI scale so every primitive moves in identical steps; the
    // gesture itself keeps the raw fractional offset for its physics.
    const f = widgetFlowFixture({ clamp: 5 });
    assertEqual(f.api.clamp_current_scroll(), 6, 'offset 5 at scale 2 snaps to the grid (6)');
    const g = widgetFlowFixture({ clamp: 4.7 });
    assertEqual(g.api.clamp_current_scroll(), 4, 'fractional offset snaps down to the grid');
    const z = widgetFlowFixture({ clamp: 0 });
    assertEqual(z.api.clamp_current_scroll(), 0, 'zero stays zero');
    // Rest positions return the raw offset: at an off-grid maxScroll the
    // content draws exactly as before instead of snapping past the end.
    const rest = widgetFlowFixture({ screen: 'shop', clamp: 75 });
    assertEqual(rest.api.clamp_current_scroll(), 75, 'off-grid maxScroll rest position is preserved');
    // Overscroll still draws (the rubber band stays visible), in grid steps.
    const over = widgetFlowFixture({ screen: 'shop', clamp: -3 });
    assertEqual(over.api.clamp_current_scroll(), -2, 'top overscroll draws, snapped to the grid');
    const overBottom = widgetFlowFixture({ screen: 'shop', clamp: 80 });
    assertEqual(overBottom.api.clamp_current_scroll(), 80, 'bottom overscroll draws past maxScroll');
    // build_widgets feeds the quantized offset to the structural cache,
    // so hit targets and drawn content share the same positions.
    f.api.build_widgets();
    assertDeepEqual(widgetFlowCalls(f.calls, 'cache_key').map(call => call[3]), [6]);
    assertDeepEqual(widgetFlowCalls(f.calls, 'build_structural').map(call => call[3]), [6]);
});

test('widget flow: app consumers, loaders, offline shell, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    const menuActions = read_src('src/ui/menu-actions.mjs');
    const debug = read_src('src/ui/debug-flow.mjs');
    assertTrue(app.includes("import { createWidgetFlow } from './widget-flow.mjs';"));
    assertTrue(app.includes('var AGWidgetFlow = createWidgetFlow({'));
    assertTrue(app.includes('wrap_text: AGWidgetFlow.wrap_text'));
    assertTrue(app.includes('current_layout: AGWidgetFlow.current_layout'));
    assertTrue(app.includes('build_widgets: AGWidgetFlow.build_widgets'));
    assertTrue(app.includes('get_widgets: AGWidgetFlow.get_widgets'));
    assertTrue(app.includes('widget_by_action: AGWidgetFlow.widget_by_action'));
    assertTrue(app.includes('invalidate_caches: AGWidgetFlow.invalidate_caches'));
    assertTrue(app.includes('move_focus: AGWidgetFlow.move_focus'));
    assertTrue(app.includes('activate_focused: AGWidgetFlow.activate_focused'));
    assertTrue(app.includes('AGWidgetFlow: AGWidgetFlow'));
    assertTrue(menuActions.includes('AGWidgetFlow.widget_center(action)'));
    assertTrue(debug.includes('AGWidgetFlow.current_list()'));
    ['current_layout', 'intro_layout', 'wrap_text', 'build_widgets', 'current_list',
        'widget_by_action', 'widget_center', 'move_focus', 'activate_focused'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    ['var widgets =', 'var widgets_cache_key', 'var layout_cache_key', 'var layout_cache'].forEach(fragment => {
        assertTrue(!app.includes(fragment), fragment + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const widgets = index.indexOf('src="src/ui/widgets.mjs"');
    const flow = index.indexOf('src="src/ui/widget-flow.mjs"');
    const menu = index.indexOf('src="src/ui/menu-screens.mjs"');
    assertTrue(widgets >= 0 && flow > widgets && menu > flow);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/widget-flow.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/widgets.mjs'") < sw.indexOf("'./src/ui/widget-flow.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/widget-flow.mjs'") < sw.indexOf("'./src/ui/menu-screens.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/widget-flow.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/widget-flow.mjs`'));
});
