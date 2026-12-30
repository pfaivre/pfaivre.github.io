function widget_rect(x, y, w, h) {
    return { x: x, y: y, w: w, h: h };
}

function widget_action(list, action) {
    return list.find(widget => widget.action === action);
}

test('widgets: intro construction preserves the effective label scale', () => {
    const layout = { button: widget_rect(10, 20, 100, 30), scale: 1.6 };
    const list = E.AGWidgets.build_structural({ screen: 'intro', save: {}, run: null }, layout, 0);
    assertDeepEqual(list, [{
        action: 'jouer', x: 10, y: 20, w: 100, h: 30,
        label: 'Jouer', accent: true, text_scale: 1, big: true, scale: 2
    }]);
    assertDeepEqual(E.AGWidgets.build_structural({ screen: 'unknown', save: {}, run: null }, {}, 0), []);
});

test('widgets: level construction preserves locking, data, labels, and scroll offsets', () => {
    const layout = {
        cells: E.LEVELS.map((level, index) => widget_rect(index, 100 + index, 20, 20)),
        settings: widget_rect(5, 200, 30, 12),
        shop: widget_rect(40, 200, 30, 12)
    };
    const list = E.AGWidgets.build_structural({
        screen: 'levels', save: { unlocked_level: 2 }, run: null
    }, layout, 10);
    assertEqual(list.length, E.LEVELS.length + 2);
    assertDeepEqual(list[0], {
        action: 'level_1', x: 0, y: 90, w: 20, h: 20, disabled: false, data: { n: 1 }
    });
    assertEqual(list[1].disabled, false);
    assertEqual(list[2].disabled, true);
    assertDeepEqual(list[2].data, { n: 3 });
    assertEqual(widget_action(list, 'settings').label, 'Réglages');
    assertEqual(widget_action(list, 'settings').y, 200);
    assertEqual(widget_action(list, 'shop').label, 'Boutique');
    assertEqual(widget_action(list, 'shop').y, 200);
});

test('widgets: game construction preserves tool availability and launch state', () => {
    const layout = {
        tools: [0, 1, 2, 3, 4].map(index => widget_rect(index * 10, 50, 8, 8)),
        launch: widget_rect(100, 50, 40, 12),
        levels: widget_rect(150, 50, 40, 12),
        timer: widget_rect(200, 50, 40, 12)
    };
    const run = { state: 'placing', stock: [1, 0, 2, 0, 0], stock_wild: 0, katana_stock: 0 };
    const list = E.AGWidgets.build_structural({ screen: 'game', save: {}, run: run }, layout, 0);
    assertDeepEqual(list.map(widget => widget.action),
        ['tool_0', 'tool_1', 'tool_2', 'tool_3', 'tool_4', 'launch_stop', 'levels', 'timer']);
    assertDeepEqual(list.slice(0, 5).map(widget => widget.disabled),
        [false, true, false, true, true]);
    assertEqual(widget_action(list, 'launch_stop').label, 'Lancer');
    assertEqual(widget_action(list, 'launch_stop').disabled, false);
    assertEqual(widget_action(list, 'launch_stop').accent, true);
    assertEqual(widget_action(list, 'levels').label, 'Niveaux');
    assertEqual(widget_action(list, 'timer').disabled, true);

    run.state = 'running';
    const running = E.AGWidgets.build_structural({ screen: 'game', save: {}, run: run }, layout, 0);
    assertEqual(widget_action(running, 'launch_stop').label, 'Stop');
    assertEqual(widget_action(running, 'launch_stop').disabled, false);
    assertTrue(running.slice(0, 5).every(widget => widget.disabled));

    run.state = 'won';
    const won = E.AGWidgets.build_structural({ screen: 'game', save: {}, run: run }, layout, 0);
    assertEqual(widget_action(won, 'launch_stop').disabled, true);
});

test('widgets: shop construction preserves prices, ownership, and wallet limits', () => {
    const item = E.BUYABLES[0];
    const layout = {
        back: widget_rect(0, 0, 20, 10),
        rows: [{ item: item, buttonX: 5, y: 20, buttonY: 3, buttonW: 40, buttonH: 12 }]
    };
    const save = { options: E.default_options(), coin_wallet: 50 };
    const list = E.AGWidgets.build_structural({ screen: 'shop', save: save, run: null }, layout, 4);
    const buy = widget_action(list, 'buy_' + item.id);
    assertEqual(widget_action(list, 'back').label, 'Retour');
    assertEqual(buy.y, 19);
    assertEqual(buy.label, '50');
    assertEqual(buy.icon, 'coin-1');
    assertEqual(buy.disabled, false);

    save.coin_wallet = 49;
    assertEqual(widget_action(E.AGWidgets.build_structural({
        screen: 'shop', save: save, run: null
    }, layout, 4), 'buy_' + item.id).disabled, true);

    save.options[item.id] = item.max;
    const maxed = widget_action(E.AGWidgets.build_structural({
        screen: 'shop', save: save, run: null
    }, layout, 4), 'buy_' + item.id);
    assertEqual(maxed.label, 'Possédé');
    assertEqual(maxed.icon, null);
    assertEqual(maxed.disabled, true);
});

test('widgets: settings construction preserves row and fixed-button offsets', () => {
    const layout = {
        rows: [{ action: 'toggle_sound', rect: widget_rect(10, 30, 100, 12) }],
        rules: widget_rect(10, 50, 100, 12),
        notes: widget_rect(10, 70, 100, 12),
        reset: widget_rect(10, 90, 100, 12),
        back: widget_rect(110, 110, 40, 12)
    };
    const list = E.AGWidgets.build_structural({ screen: 'settings', save: {}, run: null }, layout, 6);
    assertDeepEqual(list.map(widget => widget.action),
        ['toggle_sound', 'rules', 'notes', 'reset', 'back']);
    assertEqual(widget_action(list, 'toggle_sound').y, 24);
    assertEqual(widget_action(list, 'rules').y, 44);
    assertEqual(widget_action(list, 'rules').label, 'Guide');
    assertEqual(widget_action(list, 'rules').link, true, 'Guide is a text link');
    assertEqual(widget_action(list, 'notes').y, 64);
    assertEqual(widget_action(list, 'notes').label, 'Notes de version');
    assertEqual(widget_action(list, 'notes').link, true, 'Notes de version is a text link');
    assertEqual(widget_action(list, 'reset').y, 84);
    assertEqual(widget_action(list, 'reset').label, 'Réinitialiser');
    assertEqual(widget_action(list, 'reset').danger, true, 'reset carries the danger style');
    assertEqual(widget_action(list, 'back').y, 110, 'back ignores the scroll offset');
    assertEqual(widget_action(list, 'back').label, 'Retour');
});

test('widgets: cache key captures structural inputs but not dynamic state', () => {
    const base = {
        screen: 'levels', width: 390, height: 844, scale: 1.5, status: null,
        save: { unlocked_level: 2 }, run: null, focus_action: 'level_1'
    };
    const expected = 'levels|390|844|1.5|20|2';
    assertEqual(E.AGWidgets.cache_key(base, 20), expected);
    assertEqual(E.AGWidgets.cache_key({
        ...base, focus_action: 'level_2', hover_action: 'shop', pressed_action: 'level_1'
    }, 20), expected);

    assertEqual(E.AGWidgets.cache_key({
        ...base, screen: 'game', save: {},
        run: { state: 'placing', stock: [1, 2, 3, 4], stock_wild: 5, katana_stock: 6 }
    }, 20), 'game|390|844|1.5|20|placing|1,2,3,4|5|6');

    const shop = {
        ...base, screen: 'shop', status: '',
        save: { coin_wallet: 50, options: { fleche_plus: 1, katana_infini: false } }
    };
    assertEqual(E.AGWidgets.cache_key(shop, 20), 'shop|390|844|1.5|20||50|1|false');
    assertEqual(E.AGWidgets.cache_key({ ...shop, status: null }, 20),
        'shop|390|844|1.5|20|50|1|false');
});

test('widgets: dynamic refresh preserves disabled and pressed-timing rules', () => {
    const list = [
        { action: 'a', disabled: false },
        { action: 'b', disabled: true },
        { action: 'c', disabled: false }
    ];
    const state = {
        focus_action: 'a', hover_action: 'b', pressed_action: 'a',
        pressed_at: 900, renderer: { elapsed: 1000 }
    };
    const result = E.AGWidgets.apply_dynamic(list, state);
    assertTrue(result === list, 'the existing widget objects are refreshed in place');
    assertDeepEqual(list.map(widget => [widget.focused, widget.hover, widget.pressed]),
        [[true, false, true], [false, false, false], [false, false, false]]);

    state.hover_action = 'c';
    state.pressed_action = 'b';
    E.AGWidgets.apply_dynamic(list, state);
    assertDeepEqual(list.map(widget => [widget.focused, widget.hover, widget.pressed]),
        [[true, false, false], [false, false, true], [false, true, false]]);

    state.renderer.elapsed = 1100;
    E.AGWidgets.apply_dynamic(list, state);
    assertEqual(list[1].pressed, false, 'pressed expires outside the 150 ms window');
});

test('widgets: action lookup returns the first match or null', () => {
    const first = { action: 'same' };
    const second = { action: 'same' };
    const list = [first, second, { action: 'other' }];
    assertTrue(E.AGWidgets.by_action(list, 'same') === first);
    assertTrue(E.AGWidgets.by_action(list, 'other') === list[2]);
    assertEqual(E.AGWidgets.by_action(list, 'missing'), null);
    assertEqual(E.AGWidgets.by_action([], 'same'), null);
});

test('widgets: focus navigation skips disabled widgets and wraps in both directions', () => {
    const list = [
        { action: 'a', disabled: false },
        { action: 'b', disabled: true },
        { action: 'c', disabled: false },
        { action: 'd', disabled: false }
    ];
    assertTrue(E.AGWidgets.next_focus(list, 'a', 1) === list[2]);
    assertTrue(E.AGWidgets.next_focus(list, 'c', 1) === list[3]);
    assertTrue(E.AGWidgets.next_focus(list, 'd', 1) === list[0]);
    assertTrue(E.AGWidgets.next_focus(list, 'a', -1) === list[3]);
    assertTrue(E.AGWidgets.next_focus(list, 'c', -1) === list[0]);
    assertTrue(E.AGWidgets.next_focus(list, null, 1) === list[0]);
    assertTrue(E.AGWidgets.next_focus(list, null, -1) === list[3]);
    assertTrue(E.AGWidgets.next_focus(list, 'missing', -1) === list[3]);
    assertEqual(E.AGWidgets.next_focus([], null, 1), null);
    assertEqual(E.AGWidgets.next_focus([{ action: 'x', disabled: true }], null, 1), null);
});

test('widgets: scrollability follows screen, action, and modal policy', () => {
    const level = { action: 'level_1' };
    const buy = { action: 'buy_fleche_plus' };
    const back = { action: 'back' };
    const toggle = { action: 'toggle_sound' };
    assertEqual(E.AGWidgets.is_scrollable(level, 'levels', null), true);
    assertEqual(E.AGWidgets.is_scrollable(back, 'levels', null), false);
    assertEqual(E.AGWidgets.is_scrollable(buy, 'shop', null), true);
    assertEqual(E.AGWidgets.is_scrollable(back, 'shop', null), false);
    assertEqual(E.AGWidgets.is_scrollable(toggle, 'settings', null), true);
    assertEqual(E.AGWidgets.is_scrollable(back, 'settings', null), false);
    assertEqual(E.AGWidgets.is_scrollable(level, 'game', null), false);
    assertEqual(E.AGWidgets.is_scrollable(level, 'levels', {}), false);
    assertEqual(E.AGWidgets.is_scrollable(buy, 'shop', {}), false);
    assertEqual(E.AGWidgets.is_scrollable(toggle, 'settings', {}), false);
});

test('widgets: center conversion uses the widget midpoint and injected frame converter', () => {
    const frame = { x: 5, y: 7 };
    let calls = 0;
    function to_canvas(point, receivedFrame) {
        calls++;
        assertTrue(receivedFrame === frame);
        return { x: point.x + receivedFrame.x, y: point.y + receivedFrame.y };
    }
    const widget = { x: 10, y: 20, w: 30, h: 40 };
    assertDeepEqual(E.AGWidgets.center_in_canvas(widget, frame, to_canvas), { x: 30, y: 47 });
    assertEqual(calls, 1);
    assertEqual(E.AGWidgets.center_in_canvas(null, frame, function() {
        throw new Error('converter must not run for a missing widget');
    }), null);
    assertEqual(calls, 1);
});

test('widgets: app delegates construction, state, lookup, focus, and interaction policy', () => {
    const app = read_src('src/ui/app.mjs');
    const flow = read_src('src/ui/widget-flow.mjs');
    assertTrue(app.includes("import { createWidgets } from './widgets.mjs';"));
    assertTrue(app.includes("import { createWidgetFlow } from './widget-flow.mjs';"));
    assertTrue(app.includes('var AGWidgetFlow = createWidgetFlow({'));
    assertTrue(flow.includes('AGWidgets.cache_key(widget_state, offset)'));
    assertTrue(flow.includes('AGWidgets.build_structural(widget_state, layout, offset)'));
    assertTrue(flow.includes('AGWidgets.apply_dynamic(widgets, widget_state)'));
    assertTrue(flow.includes('AGWidgets.by_action(current_list(), action)'));
    assertTrue(flow.includes('AGWidgets.next_focus(current_list(), get_focus_action(), dir)'));
    assertTrue(flow.includes('AGWidgets.is_scrollable(w, get_screen(), get_modal())'));
    assertTrue(flow.includes('AGWidgets.center_in_canvas(widget_by_action(action), frame(), AGLayout.to_canvas)'));
    assertTrue(!app.includes('function build_widgets_structural'));
    assertTrue(!app.includes('function make_widget'));
    assertTrue(!app.includes('function widget_cache_key'));
    assertTrue(!app.includes('function base_widget'));
});
