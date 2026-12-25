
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

test('gestures: scroll fling over-scrolls past the end and springs back', function() {
    const layout = G.AGLayout.settings(320, 240, 1); // maxScroll = 92
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, layout.maxScroll - 40, true, false);
    scroll.begin_drag('settings', 500, 500, 0);
    scroll.move_drag('settings', layout, 470, 30); // ~1 px/ms upward, lift in bounds
    assertEqual(scroll.end_drag('settings', layout, 40, true, false), 'flinging');
    let sawOverscroll = false;
    let frames = 0;
    while (scroll.mode() !== 'idle' && frames < 200) {
        scroll.update('settings', layout, 16.667, false);
        if (scroll.offset('settings') > layout.maxScroll) { sawOverscroll = true; }
        frames++;
    }
    assertTrue(sawOverscroll, 'fling over-scrolls past the end with resistance');
    assertEqual(scroll.mode(), 'idle', 'spring-back completes');
    assertEqual(scroll.offset('settings'), layout.maxScroll, 'offset rests exactly on the end');
});

test('gestures: scroll lift past an edge with velocity keeps flinging', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, layout.maxScroll, true, false);
    scroll.begin_drag('settings', 500, 500, 0);
    scroll.move_drag('settings', layout, 440, 30); // drag past the end, still moving
    const atLift = scroll.offset('settings');
    assertTrue(atLift > layout.maxScroll, 'lift happens past the edge');
    // old code discarded the fling here and only snapped back
    assertEqual(scroll.end_drag('settings', layout, 40, true, false), 'flinging');
    scroll.update('settings', layout, 16.667, false);
    const after = scroll.offset('settings');
    assertTrue(after > atLift, 'fling keeps moving out, resisted');
    assertTrue(after < atLift + 0.8 * 16.667, 'resistance damps the step (no jump)');
    let frames = 0;
    while (scroll.mode() !== 'idle' && frames < 200) {
        scroll.update('settings', layout, 16.667, false);
        frames++;
    }
    assertEqual(scroll.offset('settings'), layout.maxScroll, 'springs back to the end');
});

test('gestures: scroll lift past an edge without velocity still snaps back', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, layout.maxScroll, true, false);
    scroll.begin_drag('settings', 500, 500, 0);
    scroll.move_drag('settings', layout, 440, 30);
    assertTrue(scroll.offset('settings') > layout.maxScroll, 'overscrolled at lift');
    assertEqual(scroll.end_drag('settings', layout, 500, true, false), 'snapping');
    assertEqual(scroll.target('settings'), layout.maxScroll, 'snap-back targets the end');
});

test('gestures: scroll clamp spares an active fling over-scroll', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, layout.maxScroll, true, false);
    scroll.begin_drag('settings', 500, 500, 0);
    scroll.move_drag('settings', layout, 440, 30);
    assertEqual(scroll.end_drag('settings', layout, 40, true, false), 'flinging');
    scroll.update('settings', layout, 16.667, false);
    const before = scroll.offset('settings');
    assertTrue(before > layout.maxScroll, 'fling is over-scrolled');
    scroll.clamp('settings', layout); // called every frame by the draw paths
    assertEqual(scroll.offset('settings'), before, 'clamp does not flatten the over-scroll');
});

test('gestures: scroll reduced motion clamps an over-scroll instantly', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, layout.maxScroll, true, false);
    scroll.begin_drag('settings', 500, 500, 0);
    scroll.move_drag('settings', layout, 440, 30);
    assertEqual(scroll.end_drag('settings', layout, 40, true, true), 'snapping');
    scroll.update('settings', layout, 16.667, true);
    assertEqual(scroll.mode(), 'idle');
    assertEqual(scroll.offset('settings'), layout.maxScroll, 'reduced motion clamps instantly');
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

test('gestures: pan fling starts for a gentle flick with few move samples', function() {
    // A short, slow flick used to fall below FLING_MIN_VELOCITY because the
    // per-event EMA lagged behind the real finger velocity.
    const pan = G.AGGestures.create_pan();
    const camera = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 200, minY: 0, maxY: 200 };
    pan.start(camera, 100, 100, 100, 100, 0);
    pan.move(camera, bounds, 1, 89.5, 100, 30); // 0.35 px/ms leftward
    assertEqual(pan.end(camera, bounds, 40, true, false), 'flinging');
});

test('gestures: pan fling velocity survives coalesced, jittered move delivery', function() {
    // Mobile browsers deliver pointermove in bursts aligned to animation
    // frames; the release estimate must still match the finger velocity.
    const pan = G.AGGestures.create_pan();
    const camera = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 184, 100, 16);
    pan.move(camera, bounds, 1, 183, 100, 17); // same-frame coalesced pair
    pan.move(camera, bounds, 1, 160, 100, 40);
    pan.move(camera, bounds, 1, 159, 100, 41);
    pan.move(camera, bounds, 1, 120, 100, 80); // steady 1 px/ms leftward
    assertEqual(pan.end(camera, bounds, 90, true, false), 'flinging');
    const x0 = camera.x;
    pan.update_fling(camera, bounds, 1, 16.667);
    const v = (camera.x - x0) / 16.667;
    assertTrue(v > 0.9 && v < 1.1, 'estimated release velocity matches the finger (got ' + v + ')');
});

test('gestures: pan release estimate ignores future-dated samples (clock skew)', function() {
    // A coalesced pointermove can carry a timestamp later than the pointerup.
    const pan = G.AGGestures.create_pan();
    const camera = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 180, 100, 20);
    pan.move(camera, bounds, 1, 160, 100, 40);
    pan.move(camera, bounds, 1, 155, 100, 55); // future-dated vs the lift at 50
    assertEqual(pan.end(camera, bounds, 50, true, false), 'flinging');
    const x0 = camera.x;
    pan.update_fling(camera, bounds, 1, 16.667);
    const v = (camera.x - x0) / 16.667;
    assertTrue(v > 0.9 && v < 1.1, 'future-dated sample excluded from the estimate (got ' + v + ')');
});

test('gestures: pan ignores duplicate and out-of-order sample timestamps', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 100);
    pan.move(camera, bounds, 1, 180, 100, 120);
    pan.move(camera, bounds, 1, 180, 100, 120); // synthetic re-fire: same timestamp
    pan.move(camera, bounds, 1, 999, 100, 110); // out-of-order: ignored
    pan.move(camera, bounds, 1, 160, 100, 140);
    assertEqual(pan.end(camera, bounds, 150, true, false), 'flinging');
    const x0 = camera.x;
    pan.update_fling(camera, bounds, 1, 16.667);
    const v = (camera.x - x0) / 16.667;
    assertTrue(v > 0.9 && v < 1.1, 'only ordered real samples feed the estimate (got ' + v + ')');
});

test('gestures: pan does not fling when the finger rested before lifting', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 120, 100, 80); // fast drag...
    // ...but 220ms of stillness before the lift means no fling
    assertEqual(pan.end(camera, bounds, 300, true, false), 'idle');
});

test('gestures: pan flings after a brief rest inside the velocity window', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 160, 100, 40);
    pan.move(camera, bounds, 1, 120, 100, 80);
    // lift 60ms after the last move: motion inside the 100ms window still counts
    assertEqual(pan.end(camera, bounds, 140, true, false), 'flinging');
});

test('gestures: pan fling decays to a stop after a visible glide', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 50, y: 50, targetX: 50, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 2000, minY: 0, maxY: 2000 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 100, 100, 60); // ~1.67 px/ms leftward
    assertEqual(pan.end(camera, bounds, 100, true, false), 'flinging');
    let frames = 0;
    while (pan.mode() === 'flinging' && frames < 1000) {
        pan.update_fling(camera, bounds, 1, 16.667);
        frames++;
    }
    assertEqual(pan.mode(), 'idle', 'fling eventually stops');
    assertTrue(frames > 30, 'fling glides for a visible duration (got ' + frames + ' frames)');
    assertTrue(camera.x >= bounds.minX && camera.x <= bounds.maxX, 'camera stays in bounds');
});

test('gestures: pan fling over-scrolls past the bound and springs back', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 290, y: 50, targetX: 290, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 190, 100, 30); // camera lands exactly on maxX
    assertEqual(pan.end(camera, bounds, 40, true, false), 'flinging');
    let sawOverscroll = false;
    let frames = 0;
    while (pan.mode() === 'flinging' && frames < 100) {
        pan.update_fling(camera, bounds, 1, 16.667);
        if (camera.x > bounds.maxX) { sawOverscroll = true; }
        frames++;
    }
    assertTrue(sawOverscroll, 'fling over-scrolls past the bound with resistance');
    assertEqual(pan.mode(), 'snapping', 'stopped fling springs back instead of freezing');
    assertEqual(camera.targetX, bounds.maxX, 'spring-back targets the bound');
});

test('gestures: pan lift past an edge with inward velocity flings back in', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 290, y: 50, targetX: 290, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 100, 100, 120); // drag left past the edge
    pan.move(camera, bounds, 1, 140, 100, 140); // reverse, still overscrolled
    pan.move(camera, bounds, 1, 180, 100, 160); // finger moving right at 2 px/ms
    const atLift = camera.x;
    assertTrue(atLift > bounds.maxX, 'lift happens past the edge');
    // old code discarded the fling here and only snapped back
    assertEqual(pan.end(camera, bounds, 170, true, false), 'flinging');
    pan.update_fling(camera, bounds, 1, 16.667);
    assertTrue(camera.x < atLift, 'fling glides back toward the content');
});

test('gestures: pan lift past an edge without velocity still snaps back', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 290, y: 50, targetX: 290, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 100, 100, 30); // drag left past the edge
    assertTrue(camera.x > bounds.maxX, 'overscrolled at lift');
    assertEqual(pan.end(camera, bounds, 500, true, false), 'snapping');
    assertEqual(camera.targetX, bounds.maxX, 'snap-back targets the bound');
});

test('gestures: pan reduced motion clamps instantly at lift past an edge', function() {
    const pan = G.AGGestures.create_pan();
    const camera = { x: 290, y: 50, targetX: 290, targetY: 50, mode: 'manual' };
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 300 };
    pan.start(camera, 200, 100, 200, 100, 0);
    pan.move(camera, bounds, 1, 100, 100, 30);
    assertEqual(pan.end(camera, bounds, 40, true, true), 'idle');
});
