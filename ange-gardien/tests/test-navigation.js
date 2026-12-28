function navigationFixture(options) {
    const opts = options || {};
    const calls = [];
    let screen = opts.screen || 'intro';
    let modal = opts.modal === undefined ? { title: 'old' } : opts.modal;
    let focus = opts.focus === undefined ? 'old-focus' : opts.focus;
    let layoutKey = 'layout';
    let widgetsKey = 'widgets';
    let statusText = opts.status === undefined ? 'status' : opts.status;
    let cursor = opts.cursor === undefined ? 'pointer' : opts.cursor;
    const els = {
        status: {
            get textContent() { return statusText; },
            set textContent(value) { statusText = value; calls.push(['status', value]); }
        },
        canvas: {
            style: {
                get cursor() { return cursor; },
                set cursor(value) { cursor = value; calls.push(['cursor', value]); }
            }
        }
    };
    const renderer = {
        screen_name: screen,
        guide_open: true,
        begin_transition: (style, origin, dir) => {
            calls.push(['begin', style, origin, dir, screen]);
        },
        compute_ui_layout: () => { calls.push(['compute']); },
        sync_theme_to_screen: () => { calls.push(['sync_theme']); },
        reset_board_zoom: () => { calls.push(['reset_zoom']); },
        cancel_pan: () => { calls.push(['cancel_pan']); },
        build_bg: () => { calls.push(['build_bg']); }
    };
    const transition = opts.transition === undefined ? {
        for_pair: (from, to) => {
            calls.push(['pair', from, to]);
            return opts.policy === undefined ? null : opts.policy;
        }
    } : opts.transition;
    const scroll = {
        cancel: () => { calls.push(['scroll_cancel']); },
        reset: name => { calls.push(['scroll_reset', name]); }
    };
    const api = E.createNavigation({
        get_transition: () => transition,
        get_screen: () => screen,
        set_screen: value => { screen = value; calls.push(['screen', value]); },
        get_renderer: () => renderer,
        get_elements: () => els,
        set_modal: value => { modal = value; calls.push(['modal', value]); },
        scroll_gesture: scroll,
        clear_guides: () => { calls.push(['clear_guides']); },
        invalidate_caches: () => {
            layoutKey = null;
            widgetsKey = null;
            calls.push(['invalidate']);
        },
        set_focus_action: value => { focus = value; calls.push(['focus', value]); },
        audio: { set_level: value => { calls.push(['level', value]); } }
    });
    return {
        api, calls, renderer,
        state: () => ({
            screen, modal, focus, layoutKey, widgetsKey, statusText, cursor,
            renderer: {
                screen_name: renderer.screen_name,
                guide_open: renderer.guide_open
            }
        })
    };
}

test('navigation: transition capture precedes every screen and renderer mutation', () => {
    const origin = { x: 4, y: 5 };
    const f = navigationFixture({ policy: { style: 'iris', dir: 1 } });
    f.api.show_screen('levels', origin);
    assertDeepEqual(f.calls, [
        ['pair', 'intro', 'levels'], ['begin', 'iris', origin, 1, 'intro'],
        ['clear_guides'], ['screen', 'levels'], ['modal', null],
        ['scroll_cancel'], ['scroll_reset', 'levels'], ['cursor', ''], ['invalidate'],
        ['sync_theme'], ['compute'], ['reset_zoom'], ['cancel_pan'], ['focus', null], ['level', false]
    ]);
    assertDeepEqual(f.state(), {
        screen: 'levels', modal: null, focus: null, layoutKey: null, widgetsKey: null,
        statusText: 'status', cursor: '',
        renderer: { screen_name: 'levels', guide_open: false }
    });
});

test('navigation: game exit clears status while game entry preserves it and guides', () => {
    const exit = navigationFixture({ screen: 'game', status: 'level status' });
    exit.api.show_screen('levels');
    assertDeepEqual(exit.calls.slice(0, 4), [
        ['pair', 'game', 'levels'], ['status', ''], ['clear_guides'], ['screen', 'levels']
    ]);
    assertEqual(exit.state().statusText, '');
    assertDeepEqual(exit.calls[exit.calls.length - 1], ['level', false]);
    const enter = navigationFixture({ screen: 'levels', status: 'menu status' });
    enter.api.show_screen('game');
    assertEqual(enter.state().statusText, 'menu status');
    assertEqual(enter.calls.some(call => call[0] === 'clear_guides'), false);
    assertEqual(enter.calls.some(call => call[0] === 'status'), false);
    assertDeepEqual(enter.calls[enter.calls.length - 1], ['level', true]);
    const missing = navigationFixture({ transition: null });
    missing.api.show_screen('settings');
    assertEqual(missing.calls.some(call => call[0] === 'pair'), false);
    assertEqual(missing.state().screen, 'settings');
});

test('navigation: Escape maps levels to intro, intro to no-op, and others to levels', () => {
    const levels = navigationFixture({ screen: 'levels' });
    levels.api.esc_back();
    assertEqual(levels.state().screen, 'intro');
    const intro = navigationFixture({ screen: 'intro' });
    intro.api.esc_back();
    assertDeepEqual(intro.calls, []);
    assertEqual(intro.state().screen, 'intro');
    const game = navigationFixture({ screen: 'game', status: 'level status' });
    game.api.esc_back();
    assertEqual(game.state().screen, 'levels');
    assertEqual(game.state().statusText, '');
    const shop = navigationFixture({ screen: 'shop' });
    shop.api.esc_back();
    assertEqual(shop.state().screen, 'levels');
});

test('navigation: same-screen changes still reset transient state without game cleanup', () => {
    const f = navigationFixture({ screen: 'game', status: 'level status' });
    f.api.show_screen('game');
    assertEqual(f.state().statusText, 'level status');
    assertEqual(f.state().modal, null);
    assertEqual(f.state().focus, null);
    assertEqual(f.state().layoutKey, null);
    assertEqual(f.state().widgetsKey, null);
    assertEqual(f.state().cursor, '');
    assertEqual(f.calls.some(call => call[0] === 'clear_guides'), false);
    assertEqual(f.calls.some(call => call[0] === 'status'), false);
    assertDeepEqual(f.calls[f.calls.length - 1], ['level', true]);
});

test('navigation: app, loaders, offline shell, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { createNavigation } from './navigation.mjs';"));
    assertTrue(app.includes('var AGNavigation = createNavigation({'));
    assertTrue(app.includes('get_screen: function() { return screen; }'));
    assertTrue(app.includes('set_screen: function(value) { screen = value; }'));
    assertTrue(app.includes('invalidate_caches: AGWidgetFlow.invalidate_caches'));
    assertTrue(app.includes('show_screen: AGNavigation.show_screen'));
    assertTrue(app.includes('esc_back: AGNavigation.esc_back'));
    assertTrue(app.includes('AGNavigation.show_screen('));
    ['show_screen', 'esc_back'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const modal = index.indexOf('src="src/ui/modal-flow.mjs"');
    const navigation = index.indexOf('src="src/ui/navigation.mjs"');
    const actions = index.indexOf('src="src/ui/game-actions.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(modal >= 0 && navigation > modal && actions > navigation && entry > actions);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/navigation.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/modal-flow.mjs'") < sw.indexOf("'./src/ui/navigation.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/navigation.mjs'") < sw.indexOf("'./src/ui/game-actions.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/navigation.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/navigation.mjs`'));
});

test('navigation: show_screen builds no background — every draw path ensures its own kind lazily', () => {
    // Thermos review: game entry used to skip build_bg on the implicit
    // invariant that the caller follows with set_map synchronously — a direct
    // or map-less entry drew no background at all. Now NO screen entry builds
    // anything: the self-guarded builders run from the draw paths themselves
    // (background.mjs), so a game entry never bakes the previous map's island
    // for nothing and any entry still gets its background on the first frame.
    // set_map still builds eagerly for the new map (renderer.mjs).
    const f = navigationFixture({ screen: 'levels' });
    f.api.show_screen('game', { x: 1, y: 2 });
    assertTrue(!f.calls.some(c => c[0] === 'build_bg'),
        'no build_bg on game entry (the draw path ensures lazily)');
    assertEqual(f.state().screen, 'game', 'screen switched');
    assertTrue(f.calls.some(c => c[0] === 'compute'), 'ui layout still computed for the HUD');
    const g = navigationFixture({ screen: 'game' });
    g.api.show_screen('levels');
    assertTrue(!g.calls.some(c => c[0] === 'build_bg'),
        'no build_bg on menu entry either (draw_menu_screen ensures)');
});
