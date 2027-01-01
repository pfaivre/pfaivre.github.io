function keyboardFixture(options) {
    const opts = options || {};
    const calls = [];
    const state = {
        modal: opts.modal === undefined ? null : opts.modal,
        screen: opts.screen || 'game',
        run: opts.run === undefined ? { state: 'placing' } : opts.run,
        map: opts.map === undefined ? { w: 15, h: 10, start: { x: 2, y: 3 } } : opts.map,
        focus_action: opts.focusAction === undefined ? null : opts.focusAction,
        selected: opts.selected || { type: 'arrow', dir: 1 }
    };
    state.renderer = opts.renderer || {
        cursor: opts.cursor === undefined ? { x: 2, y: 3 } : opts.cursor,
        set_cursor: (x, y) => {
            calls.push(['cursor', x, y]);
            state.renderer.cursor = { x, y };
        },
        reveal_cell: (x, y) => { calls.push(['reveal', x, y]); },
        step_board_zoom_detent: dir => { calls.push(['zoom_detent', dir]); }
    };
    Object.assign(state, {
        unlock_audio: () => { calls.push(['unlock']); },
        input_blocked: () => { calls.push(['blocked']); return !!opts.blocked; },
        announce: message => { calls.push(['announce', message]); },
        update_mirror: () => { calls.push(['mirror']); },
        coord_label: (x, y) => String.fromCharCode(65 + x) + (y + 1),
        toggle_sound: () => { calls.push(['toggle_sound']); },
        set_modal: value => { state.modal = value; },
        close_guide: () => { calls.push(['close_guide']); },
        set_guide_page: value => { calls.push(['set_guide_page', value]); },
        scroll_modal_by: delta => { calls.push(['modal_scroll_by', delta]); },
        scroll_modal_to: offset => { calls.push(['modal_scroll_to', offset]); },
        move_focus: value => { calls.push(['move_focus', value]); },
        activate_focused: () => { calls.push(['activate_focused']); },
        set_selected: value => { state.selected = value; },
        refresh_hover: () => { calls.push(['refresh_hover']); },
        set_focus_action: value => { state.focus_action = value; },
        try_place: (x, y) => { calls.push(['try_place', x, y]); },
        do_stop: () => { calls.push(['do_stop']); },
        do_launch: () => { calls.push(['do_launch']); },
        new_attempt: value => { calls.push(['new_attempt', value]); },
        rand_seed: () => { calls.push(['rand_seed']); return 12345; },
        show_screen: value => { calls.push(['show_screen', value]); },
        esc_back: () => { calls.push(['esc_back']); }
    });
    const keyboard = E.createKeyboard();
    function press(key, eventOptions) {
        const event = Object.assign({
            key,
            repeat: false,
            shiftKey: false,
            preventDefault: () => { calls.push(['prevent']); }
        }, eventOptions);
        keyboard.on_key(event, state);
    }
    return { state, calls, press };
}

test('keyboard: unlock and transition gating precede every key action', () => {
    const blocked = keyboardFixture({ blocked: true });
    blocked.press('1');
    assertDeepEqual(blocked.calls, [['unlock'], ['blocked']]);
    assertDeepEqual(blocked.state.selected, { type: 'arrow', dir: 1 });
    const sound = keyboardFixture({});
    sound.press('m');
    assertDeepEqual(sound.calls, [['unlock'], ['blocked'], ['toggle_sound'], ['prevent']]);
    const upper = keyboardFixture({});
    upper.press('M');
    assertDeepEqual(upper.calls, [['unlock'], ['blocked'], ['toggle_sound'], ['prevent']]);
});

test('keyboard: guide keys preserve escape and page navigation', () => {
    const escape = keyboardFixture({ modal: { guide: true } });
    escape.press('Escape');
    assertDeepEqual(escape.calls, [['unlock'], ['blocked'], ['close_guide'], ['prevent']]);
    [
        { key: 'ArrowRight', expected: 3 },
        { key: 'ArrowLeft', expected: 1 },
        { key: 'Home', expected: 0 },
        { key: 'End', expected: 3 }
    ].forEach(scenario => {
        const f = keyboardFixture({ modal: { guide: true, pageIndex: 2, pages: [0, 1, 2, 3] } });
        f.press(scenario.key);
        assertDeepEqual(f.calls, [
            ['unlock'], ['blocked'], ['set_guide_page', scenario.expected], ['prevent']
        ]);
    });
});

test('keyboard: modal focus, activation, and non-guide escape are preserved', () => {
    const escape = keyboardFixture({ modal: { guide: false } });
    escape.press('Escape');
    assertEqual(escape.state.modal, null);
    assertDeepEqual(escape.calls, [['unlock'], ['blocked'], ['prevent']]);
    [
        { key: 'Tab', event: { shiftKey: true }, expected: [['move_focus', -1], ['prevent']] },
        { key: 'ArrowDown', event: {}, expected: [['move_focus', 1], ['prevent']] },
        { key: 'ArrowLeft', event: {}, expected: [['move_focus', -1], ['prevent']] },
        { key: 'Enter', event: {}, expected: [['activate_focused'], ['prevent']] },
        { key: ' ', event: {}, expected: [['activate_focused'], ['prevent']] },
        { key: 'x', event: {}, expected: [] }
    ].forEach(scenario => {
        const f = keyboardFixture({ modal: { guide: false } });
        f.press(scenario.key, scenario.event);
        assertDeepEqual(f.calls.slice(2), scenario.expected);
    });
});

test('keyboard: scrollable modals page and jump with PageUp, PageDown, Home, and End', () => {
    const modal = { guide: false, maxScroll: 150, contentViewportH: 100, scrollOffset: 0 };
    const f = keyboardFixture({ modal });
    // One full viewport per page (SPEC §4.3), like the wheel's page mode.
    [['PageDown', [['modal_scroll_by', 100], ['prevent']]],
     ['PageUp', [['modal_scroll_by', -100], ['prevent']]],
     ['End', [['modal_scroll_to', 150], ['prevent']]],
     ['Home', [['modal_scroll_to', 0], ['prevent']]],
     ['ArrowDown', [['move_focus', 1], ['prevent']]]
    ].forEach(([key, expected]) => {
        f.calls.length = 0;
        f.press(key);
        assertDeepEqual(f.calls.slice(2), expected, key);
    });
    // Modals whose content fits ignore the scroll keys entirely.
    const fitting = keyboardFixture({ modal: { guide: false, maxScroll: 0 } });
    fitting.press('PageDown');
    assertDeepEqual(fitting.calls.slice(2), []);
    const guide = keyboardFixture({ modal: { guide: true, pageIndex: 0, pages: [0, 1], maxScroll: 150, contentViewportH: 100 } });
    guide.press('PageDown');
    assertDeepEqual(guide.calls.slice(2), [], 'guide modals keep their own key policy');
});

test('keyboard: game number keys update selection before refreshing hover', () => {
    const f = keyboardFixture({});
    f.press('4');
    assertDeepEqual(f.state.selected, { type: 'arrow', dir: 3 });
    f.press('5');
    assertDeepEqual(f.state.selected, { type: 'katana' });
    assertDeepEqual(f.calls, [
        ['unlock'], ['blocked'], ['refresh_hover'], ['prevent'],
        ['unlock'], ['blocked'], ['refresh_hover'], ['prevent']
    ]);
    const first = keyboardFixture({});
    first.press('1');
    assertDeepEqual(first.state.selected, { type: 'arrow', dir: 0 });
});

test('keyboard: game arrows clamp the cursor and clear widget focus', () => {
    const f = keyboardFixture({ cursor: { x: 0, y: 9 }, focusAction: 'tool_1' });
    f.press('ArrowDown');
    assertDeepEqual(f.state.renderer.cursor, { x: 0, y: 9 });
    assertEqual(f.state.focus_action, null);
    f.press('ArrowRight');
    assertDeepEqual(f.state.renderer.cursor, { x: 1, y: 9 });
    assertDeepEqual(f.calls, [
        ['unlock'], ['blocked'], ['cursor', 0, 9], ['reveal', 0, 9], ['mirror'], ['announce', 'Case A10.'], ['prevent'],
        ['unlock'], ['blocked'], ['cursor', 1, 9], ['reveal', 1, 9], ['mirror'], ['announce', 'Case B10.'], ['prevent']
    ]);
    const fallback = keyboardFixture({ cursor: null });
    fallback.press('ArrowUp');
    assertDeepEqual(fallback.state.renderer.cursor, { x: 2, y: 2 });
    const noMap = keyboardFixture({ map: null, focusAction: 'tool_1' });
    noMap.press('ArrowLeft');
    assertDeepEqual(noMap.calls, [['unlock'], ['blocked'], ['prevent']]);
    assertEqual(noMap.state.focus_action, null);
});

test('keyboard: cursor movement announces coordinates and refreshes the board mirror', () => {
    const f = keyboardFixture({ cursor: { x: 2, y: 3 }, accessibility: true });
    f.press('ArrowRight');
    assertDeepEqual(f.calls, [
        ['unlock'], ['blocked'], ['cursor', 3, 3], ['reveal', 3, 3], ['mirror'],
        ['announce', 'Case D4.'], ['prevent']
    ]);
});

test('keyboard: the camera reveal follows the cursor in placement only', () => {
    const placing = keyboardFixture({ cursor: { x: 2, y: 3 } });
    placing.press('ArrowRight');
    assertDeepEqual(placing.calls, [
        ['unlock'], ['blocked'], ['cursor', 3, 3], ['reveal', 3, 3], ['mirror'],
        ['announce', 'Case D4.'], ['prevent']
    ]);
    const running = keyboardFixture({ run: { state: 'running' }, cursor: { x: 2, y: 3 } });
    running.press('ArrowRight');
    assertDeepEqual(running.calls, [
        ['unlock'], ['blocked'], ['cursor', 3, 3], ['mirror'],
        ['announce', 'Case D4.'], ['prevent']
    ]);
});

test('keyboard: game enter, space, new-attempt, and escape policies are preserved', () => {
    [
        {
            options: { cursor: { x: 4, y: 5 } }, key: 'Enter', event: {},
            expected: [['try_place', 4, 5], ['prevent']]
        },
        {
            options: { focusAction: 'tool_1' }, key: 'Enter', event: {},
            expected: [['activate_focused'], ['prevent']]
        },
        {
            options: {}, key: ' ', event: {},
            expected: [['do_launch'], ['prevent']]
        },
        {
            options: { run: { state: 'running' } }, key: ' ', event: {},
            expected: [['do_stop'], ['prevent']]
        },
        {
            options: { run: { state: 'running' } }, key: ' ', event: { repeat: true },
            expected: [['prevent']]
        },
        {
            options: {}, key: 'n', event: {},
            expected: [['rand_seed'], ['new_attempt', 12345]]
        },
        {
            options: {}, key: 'Escape', event: {},
            expected: [['show_screen', 'levels']]
        }
    ].forEach(scenario => {
        const f = keyboardFixture(scenario.options);
        f.press(scenario.key, scenario.event);
        assertDeepEqual(f.calls.slice(2), scenario.expected);
    });
});

test('keyboard: +/- zoom the board on the game screen only', () => {
    const f = keyboardFixture({});
    ['+', '=', '-', '_'].forEach(k => f.press(k));
    assertDeepEqual(f.calls, [
        ['unlock'], ['blocked'], ['zoom_detent', 1], ['prevent'],
        ['unlock'], ['blocked'], ['zoom_detent', 1], ['prevent'],
        ['unlock'], ['blocked'], ['zoom_detent', -1], ['prevent'],
        ['unlock'], ['blocked'], ['zoom_detent', -1], ['prevent']
    ]);
    const menu = keyboardFixture({ screen: 'levels', run: null });
    menu.press('+');
    assertDeepEqual(menu.calls, [['unlock'], ['blocked']], 'no zoom off the game screen');
    const modal = keyboardFixture({ modal: {} });
    modal.press('-');
    assertDeepEqual(modal.calls, [['unlock'], ['blocked']], 'no zoom under a modal');
});

test('keyboard: Ctrl/Cmd +/- stay with the browser zoom shortcuts', () => {
    const f = keyboardFixture({});
    f.press('+', { ctrlKey: true });
    f.press('=', { metaKey: true });
    f.press('-', { ctrlKey: true });
    f.press('_', { metaKey: true });
    assertDeepEqual(f.calls, [
        ['unlock'], ['blocked'],
        ['unlock'], ['blocked'],
        ['unlock'], ['blocked'],
        ['unlock'], ['blocked']
    ], 'modified presses neither zoom nor preventDefault');
    // Unmodified presses still zoom one detent.
    const g = keyboardFixture({});
    g.press('+');
    assertDeepEqual(g.calls, [['unlock'], ['blocked'], ['zoom_detent', 1], ['prevent']]);
});

test('keyboard: non-game navigation keeps focus and back behavior', () => {
    [
        { key: 'Tab', event: { shiftKey: true }, expected: [['move_focus', -1], ['prevent']] },
        { key: 'ArrowLeft', event: {}, expected: [['move_focus', -1], ['prevent']] },
        { key: 'Enter', event: {}, expected: [['activate_focused'], ['prevent']] },
        { key: ' ', event: {}, expected: [['activate_focused'], ['prevent']] },
        { key: 'Escape', event: {}, expected: [['esc_back']] }
    ].forEach(scenario => {
        const f = keyboardFixture({ screen: 'levels', run: null });
        f.press(scenario.key, scenario.event);
        assertDeepEqual(f.calls.slice(2), scenario.expected);
    });
    const noRun = keyboardFixture({ screen: 'game', run: null });
    noRun.press('Enter');
    assertDeepEqual(noRun.calls.slice(2), [['activate_focused'], ['prevent']]);
});

test('keyboard: app and loaders delegate to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { createKeyboard } from './keyboard.mjs';"));
    assertTrue(app.includes('var AGKeyboard = createKeyboard();'));
    assertTrue(app.includes('AGKeyboard.on_key(e, {'));
    assertTrue(app.includes('set_modal: function(value) { modal = value; }'));
    assertTrue(app.includes('set_selected: function(value) { selected = value; }'));
    assertTrue(app.includes('set_focus_action: function(value) { focus_action = value; }'));
    assertTrue(!app.includes('function move_cursor'));
    const start = app.indexOf('    function on_key(e) {');
    const end = app.indexOf('    function activate(', start);
    const wrapper = app.slice(start, end);
    assertTrue(!wrapper.includes("k === 'Tab'"));
    assertTrue(!wrapper.includes('parseInt'));
    const index = read_src('index.html');
    const input = index.indexOf('src="src/ui/input.mjs"');
    const keyboard = index.indexOf('src="src/ui/keyboard.mjs"');
    const widgets = index.indexOf('src="src/ui/widgets.mjs"');
    assertTrue(input >= 0 && keyboard > input && widgets > keyboard);
    const harness = read_src('tests/test-ui.html');
    assertTrue(harness.includes('src="../src/ui/keyboard.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.includes("'./src/ui/keyboard.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/input.mjs'") < sw.indexOf("'./src/ui/keyboard.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/keyboard.mjs'") < sw.indexOf("'./src/ui/widgets.mjs'"));
});
