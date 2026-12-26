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
        rules: widget_rect(10, 50, 40, 12),
        reset: widget_rect(60, 50, 40, 12),
        back: widget_rect(110, 50, 40, 12)
    };
    const list = E.AGWidgets.build_structural({ screen: 'settings', save: {}, run: null }, layout, 6);
    assertDeepEqual(list.map(widget => widget.action),
        ['toggle_sound', 'rules', 'reset', 'back']);
    assertEqual(widget_action(list, 'toggle_sound').y, 24);
    assertEqual(widget_action(list, 'rules').y, 44);
    assertEqual(widget_action(list, 'rules').label, 'Guide');
    assertEqual(widget_action(list, 'reset').y, 44);
    assertEqual(widget_action(list, 'reset').label, 'Réinit.');
    assertEqual(widget_action(list, 'back').y, 50);
    assertEqual(widget_action(list, 'back').label, 'Retour');
});

test('widgets: app delegates structural construction to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { createWidgets } from './widgets.mjs';"));
    assertTrue(app.includes('AGWidgets.build_structural({'));
    assertTrue(!app.includes('function build_widgets_structural'));
    assertTrue(!app.includes('function make_widget'));
});
