
const G = new Function(
    read_src('ange-gardien-layout.js') + '\n' +
    read_src('ange-gardien-gestures.js') +
    '\n;return { AGLayout: AGLayout, AGGestures: AGGestures };')();

test('gestures: focus reveal uses rectangles in target scroll coordinates', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, 92, true, false);
    scroll.set_target('settings', layout, 40, false, false);
    const rect = {
        x: layout.rules.x,
        y: layout.rules.y - scroll.offset('settings'),
        w: layout.rules.w,
        h: layout.rules.h
    };
    const revealed = scroll.reveal('settings', layout, rect, scroll.offset('settings'));
    const expected = layout.rules.y + layout.rules.h -
        (layout.viewportTop + layout.viewportH);
    assertEqual(revealed, expected, 'reveal accounts for the current-to-target delta');
    scroll.set_target('settings', layout, revealed, true, false);
    assertEqual(layout.rules.y - scroll.offset('settings') + layout.rules.h,
        layout.viewportTop + layout.viewportH, 'focused widget is visible at the target');
});

test('gestures: setting an unchanged scroll target still cancels fling', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, 40, true, false);
    scroll.begin_drag('settings', 200, 180, 0);
    scroll.move_drag('settings', layout, 160, 10);
    assertEqual(scroll.end_drag('settings', layout, 20, true, false), 'flinging');
    const destination = scroll.target('settings');
    scroll.set_target('settings', layout, destination, false, false);
    assertEqual(scroll.mode(), 'idle', 'focus cancellation does not depend on a target change');
    assertEqual(scroll.target('settings'), destination, 'the requested destination is preserved');
});

test('gestures: scroll cancellation clamps an active overscroll', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.begin_drag('settings', 0, 0, 0);
    scroll.move_drag('settings', layout, -100, 10);
    assertTrue(scroll.offset('settings') > layout.maxScroll, 'drag starts overscrolled');
    scroll.cancel('settings', layout);
    assertEqual(scroll.mode(), 'idle');
    assertEqual(scroll.offset('settings'), layout.maxScroll, 'current offset is clamped');
    assertEqual(scroll.target('settings'), layout.maxScroll, 'target cannot restart the overscroll');
});

test('gestures: pan cancellation clears drag and fling motion', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 20, y: 20, targetX: 20, targetY: 20, mode: 'manual' };
    const bounds = { minX: 0, maxX: 100, minY: 0, maxY: 100 };
    pan.start(camera, 0, 0, 0, 0, 0);
    pan.move(camera, bounds, 1, -10, 0, 10);
    assertEqual(pan.end(camera, bounds, 20, true, false), 'flinging');
    pan.cancel();
    assertEqual(pan.mode(), 'idle');
    const x = camera.x;
    const y = camera.y;
    pan.update_fling(camera, bounds, 1, 16.667);
    assertEqual(camera.x, x, 'cancelled horizontal velocity stays cleared');
    assertEqual(camera.y, y, 'cancelled vertical velocity stays cleared');
});
