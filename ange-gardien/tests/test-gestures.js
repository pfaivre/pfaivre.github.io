
const G = { AGLayout: E.AGLayout, AGGestures: E.AGGestures };

// Shared pan fixture: a fresh pan gesture, a manual-mode camera and bounds.
function fresh_pan(camX, camY, maxX, maxY) {
    const x = camX === undefined ? 50 : camX;
    const y = camY === undefined ? 50 : camY;
    return {
        pan: G.AGGestures.create_pan(),
        camera: { x: x, y: y, targetX: x, targetY: y, mode: 'manual' },
        bounds: {
            minX: 0, maxX: maxX === undefined ? 300 : maxX,
            minY: 0, maxY: maxY === undefined ? 300 : maxY
        }
    };
}

test('gestures: focus reveal uses rectangles in target scroll coordinates', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    // The reset button sits below the viewport at this frame size.
    assertTrue(layout.reset.y + layout.reset.h > layout.viewportTop + layout.viewportH,
        'reset starts offscreen');
    scroll.set_target('settings', layout, layout.maxScroll, true, false);
    scroll.set_target('settings', layout, 0, false, false);
    const rect = {
        x: layout.reset.x,
        y: layout.reset.y - scroll.offset('settings'),
        w: layout.reset.w,
        h: layout.reset.h
    };
    const revealed = scroll.reveal('settings', layout, rect, scroll.offset('settings'));
    const expected = layout.reset.y + layout.reset.h -
        (layout.viewportTop + layout.viewportH);
    assertEqual(revealed, expected, 'reveal accounts for the current-to-target delta');
    scroll.set_target('settings', layout, revealed, true, false);
    assertEqual(layout.reset.y - scroll.offset('settings') + layout.reset.h,
        layout.viewportTop + layout.viewportH, 'focused widget is visible at the target');
});

test('gestures: setting an unchanged scroll target still cancels fling', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    // The initial target stays well inside maxScroll so the fling
    // destination below remains in bounds (the settings viewport grew when
    // Retour moved to the bottom, shrinking maxScroll).
    scroll.set_target('settings', layout, 24, true, false);
    scroll.begin_drag('settings', 200, 180, 0);
    scroll.move_drag('settings', layout, 170, 10);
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
    scroll.move_drag('settings', layout, -160, 10); // well past maxScroll
    assertTrue(scroll.offset('settings') > layout.maxScroll, 'drag starts overscrolled');
    scroll.cancel('settings', layout);
    assertEqual(scroll.mode(), 'idle');
    assertEqual(scroll.offset('settings'), layout.maxScroll, 'current offset is clamped');
    assertEqual(scroll.target('settings'), layout.maxScroll, 'target cannot restart the overscroll');
});

test('gestures: scroll fling over-scrolls past the end and springs back', function() {
    const layout = G.AGLayout.settings(320, 240, 1);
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
    const f = fresh_pan(20, 20, 100, 100);
    f.pan.start(f.camera, 0, 0, 0, 0, 0);
    f.pan.move(f.camera, f.bounds, 1, -10, 0, 10);
    assertEqual(f.pan.end(f.camera, f.bounds, 20, true, false), 'flinging');
    f.pan.cancel();
    assertEqual(f.pan.mode(), 'idle');
    const x = f.camera.x;
    const y = f.camera.y;
    f.pan.update_fling(f.camera, f.bounds, 1, 16.667);
    assertEqual(f.camera.x, x, 'cancelled horizontal velocity stays cleared');
    assertEqual(f.camera.y, y, 'cancelled vertical velocity stays cleared');
});

test('gestures: pan fling starts for a gentle flick with few move samples', function() {
    // A short, slow flick used to fall below FLING_MIN_VELOCITY because the
    // per-event EMA lagged behind the real finger velocity.
    const f = fresh_pan(50, 50, 200, 200);
    f.pan.start(f.camera, 100, 100, 100, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 89.5, 100, 30); // 0.35 px/ms leftward
    assertEqual(f.pan.end(f.camera, f.bounds, 40, true, false), 'flinging');
});

test('gestures: pan fling velocity survives coalesced, jittered move delivery', function() {
    // Mobile browsers deliver pointermove in bursts aligned to animation
    // frames; the release estimate must still match the finger velocity.
    const f = fresh_pan();
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 184, 100, 16);
    f.pan.move(f.camera, f.bounds, 1, 183, 100, 17); // same-frame coalesced pair
    f.pan.move(f.camera, f.bounds, 1, 160, 100, 40);
    f.pan.move(f.camera, f.bounds, 1, 159, 100, 41);
    f.pan.move(f.camera, f.bounds, 1, 120, 100, 80); // steady 1 px/ms leftward
    assertEqual(f.pan.end(f.camera, f.bounds, 90, true, false), 'flinging');
    const x0 = f.camera.x;
    f.pan.update_fling(f.camera, f.bounds, 1, 16.667);
    const v = (f.camera.x - x0) / 16.667;
    assertTrue(v > 0.9 && v < 1.1, 'estimated release velocity matches the finger (got ' + v + ')');
});

test('gestures: pan release estimate ignores future-dated samples (clock skew)', function() {
    // A coalesced pointermove can carry a timestamp later than the pointerup.
    const f = fresh_pan();
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 180, 100, 20);
    f.pan.move(f.camera, f.bounds, 1, 160, 100, 40);
    f.pan.move(f.camera, f.bounds, 1, 155, 100, 55); // future-dated vs the lift at 50
    assertEqual(f.pan.end(f.camera, f.bounds, 50, true, false), 'flinging');
    const x0 = f.camera.x;
    f.pan.update_fling(f.camera, f.bounds, 1, 16.667);
    const v = (f.camera.x - x0) / 16.667;
    assertTrue(v > 0.9 && v < 1.1, 'future-dated sample excluded from the estimate (got ' + v + ')');
});

test('gestures: pan ignores duplicate and out-of-order sample timestamps', function() {
    const f = fresh_pan();
    f.pan.start(f.camera, 200, 100, 200, 100, 100);
    f.pan.move(f.camera, f.bounds, 1, 180, 100, 120);
    f.pan.move(f.camera, f.bounds, 1, 180, 100, 120); // synthetic re-fire: same timestamp
    f.pan.move(f.camera, f.bounds, 1, 999, 100, 110); // out-of-order: ignored
    f.pan.move(f.camera, f.bounds, 1, 160, 100, 140);
    assertEqual(f.pan.end(f.camera, f.bounds, 150, true, false), 'flinging');
    const x0 = f.camera.x;
    f.pan.update_fling(f.camera, f.bounds, 1, 16.667);
    const v = (f.camera.x - x0) / 16.667;
    assertTrue(v > 0.9 && v < 1.1, 'only ordered real samples feed the estimate (got ' + v + ')');
});

test('gestures: pan does not fling when the finger rested before lifting', function() {
    const f = fresh_pan();
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 120, 100, 80); // fast drag...
    // ...but 220ms of stillness before the lift means no fling
    assertEqual(f.pan.end(f.camera, f.bounds, 300, true, false), 'idle');
});

test('gestures: pan flings after a brief rest inside the velocity window', function() {
    const f = fresh_pan();
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 160, 100, 40);
    f.pan.move(f.camera, f.bounds, 1, 120, 100, 80);
    // lift 60ms after the last move: motion inside the 100ms window still counts
    assertEqual(f.pan.end(f.camera, f.bounds, 140, true, false), 'flinging');
});

test('gestures: pan fling decays to a stop after a visible glide', function() {
    const f = fresh_pan(50, 50, 2000, 2000);
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 100, 100, 60); // ~1.67 px/ms leftward
    assertEqual(f.pan.end(f.camera, f.bounds, 100, true, false), 'flinging');
    let frames = 0;
    while (f.pan.mode() === 'flinging' && frames < 1000) {
        f.pan.update_fling(f.camera, f.bounds, 1, 16.667);
        frames++;
    }
    assertEqual(f.pan.mode(), 'idle', 'fling eventually stops');
    assertTrue(frames > 30, 'fling glides for a visible duration (got ' + frames + ' frames)');
    assertTrue(f.camera.x >= f.bounds.minX && f.camera.x <= f.bounds.maxX, 'camera stays in bounds');
});

test('gestures: pan fling over-scrolls past the bound and springs back', function() {
    const f = fresh_pan(290, 50);
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 190, 100, 30); // camera lands exactly on maxX
    assertEqual(f.pan.end(f.camera, f.bounds, 40, true, false), 'flinging');
    let sawOverscroll = false;
    let frames = 0;
    while (f.pan.mode() === 'flinging' && frames < 100) {
        f.pan.update_fling(f.camera, f.bounds, 1, 16.667);
        if (f.camera.x > f.bounds.maxX) { sawOverscroll = true; }
        frames++;
    }
    assertTrue(sawOverscroll, 'fling over-scrolls past the bound with resistance');
    assertEqual(f.pan.mode(), 'snapping', 'stopped fling springs back instead of freezing');
    assertEqual(f.camera.targetX, f.bounds.maxX, 'spring-back targets the bound');
});

test('gestures: pan lift past an edge with inward velocity flings back in', function() {
    const f = fresh_pan(290, 50);
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 100, 100, 120); // drag left past the edge
    f.pan.move(f.camera, f.bounds, 1, 140, 100, 140); // reverse, still overscrolled
    f.pan.move(f.camera, f.bounds, 1, 180, 100, 160); // finger moving right at 2 px/ms
    const atLift = f.camera.x;
    assertTrue(atLift > f.bounds.maxX, 'lift happens past the edge');
    assertEqual(f.pan.end(f.camera, f.bounds, 170, true, false), 'flinging');
    f.pan.update_fling(f.camera, f.bounds, 1, 16.667);
    assertTrue(f.camera.x < atLift, 'fling glides back toward the content');
});

test('gestures: pan lift past an edge without velocity still snaps back', function() {
    const f = fresh_pan(290, 50);
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 100, 100, 30); // drag left past the edge
    assertTrue(f.camera.x > f.bounds.maxX, 'overscrolled at lift');
    assertEqual(f.pan.end(f.camera, f.bounds, 500, true, false), 'snapping');
    assertEqual(f.camera.targetX, f.bounds.maxX, 'snap-back targets the bound');
});

test('gestures: pan reduced motion clamps instantly at lift past an edge', function() {
    const f = fresh_pan(290, 50);
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 100, 100, 30);
    assertEqual(f.pan.end(f.camera, f.bounds, 40, true, true), 'idle');
});

// --- Regression tests for review findings ---

test('gestures: pan release velocity follows the final direction on in-window reversal', function() {
    // A direction reversal inside the trailing window must fling along the
    // finger's FINAL motion, not the net displacement over the whole window.
    // Finger moves right, then big left, then slight right, then lifts:
    // the final segment is rightward, so the fling must push the camera left
    // (fx = -v.x, v.x > 0 → fx < 0 → camera.x decreases).
    const f = fresh_pan();
    f.pan.start(f.camera, 200, 100, 200, 100, 0);
    f.pan.move(f.camera, f.bounds, 1, 250, 100, 30);  // right
    f.pan.move(f.camera, f.bounds, 1, 180, 100, 60);  // big left
    f.pan.move(f.camera, f.bounds, 1, 190, 100, 80);  // slight right (final direction)
    assertEqual(f.pan.end(f.camera, f.bounds, 90, true, false), 'flinging');
    const x0 = f.camera.x;
    f.pan.update_fling(f.camera, f.bounds, 1, 16.667);
    assertTrue(f.camera.x < x0,
        'fling follows the final rightward finger motion (camera moves left), got dx=' + (f.camera.x - x0));
});

test('gestures: scroll release velocity follows the final direction on in-window reversal', function() {
    // Same reversal scenario as the pan test, but for the scroll lists which
    // now share the trailing-window velocity tracker.
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, 40, true, false);
    scroll.begin_drag('settings', 200, 200, 0);
    scroll.move_drag('settings', layout, 150, 30);  // up (offset increases)
    scroll.move_drag('settings', layout, 220, 60);  // big down
    scroll.move_drag('settings', layout, 210, 80);  // slight up (final direction)
    // Final segment: y went 220→210 (upward finger = offset increases).
    // release().y < 0, velocity = -release().y > 0 → fling scrolls down-list.
    assertEqual(scroll.end_drag('settings', layout, 90, true, false), 'flinging');
    const before = scroll.offset('settings');
    scroll.update('settings', layout, 16.667, false);
    assertTrue(scroll.offset('settings') > before,
        'fling follows the final upward finger motion (offset increases)');
});

test('gestures: scroll set_target during over-scrolled fling clamps the offset', function() {
    // Wheel or keyboard input during an over-scroll fling used to leave the
    // offset over-scrolled in idle mode, so the next draw-path clamp snapped
    // it in one frame. set_target now clamps immediately.
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, layout.maxScroll, true, false);
    scroll.begin_drag('settings', 500, 500, 0);
    scroll.move_drag('settings', layout, 440, 30);
    assertEqual(scroll.end_drag('settings', layout, 40, true, false), 'flinging');
    scroll.update('settings', layout, 16.667, false);
    assertTrue(scroll.offset('settings') > layout.maxScroll, 'fling is over-scrolled');
    // Wheel input arrives mid-bounce:
    scroll.set_target('settings', layout, layout.maxScroll - 10, false, false);
    assertTrue(scroll.offset('settings') <= layout.maxScroll,
        'offset is clamped immediately, no one-frame snap on the next clamp()');
    assertEqual(scroll.mode(), 'idle', 'fling is cancelled');
});

test('gestures: scroll reduced motion mid-fling clamps the over-scroll', function() {
    // Toggling reduced motion during an over-scrolled fling used to leave the
    // offset past the edge in idle mode. The reduced branch now clamps.
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, layout.maxScroll, true, false);
    scroll.begin_drag('settings', 500, 500, 0);
    scroll.move_drag('settings', layout, 440, 30);
    assertEqual(scroll.end_drag('settings', layout, 40, true, false), 'flinging');
    scroll.update('settings', layout, 16.667, false);
    assertTrue(scroll.offset('settings') > layout.maxScroll, 'fling is over-scrolled');
    // Reduced motion kicks in mid-fling:
    scroll.update('settings', layout, 16.667, true);
    assertEqual(scroll.mode(), 'idle');
    assertTrue(scroll.offset('settings') <= layout.maxScroll,
        'over-scroll is clamped, not left resting past the edge');
});

test('gestures: scroll fling starts for a gentle flick (trailing-window tracker)', function() {
    // The scroll lists now share the pan's trailing-window velocity tracker
    // instead of the old per-event EMA that lagged behind the finger.
    const layout = G.AGLayout.settings(320, 240, 1);
    const scroll = G.AGGestures.create_scroll(['settings']);
    scroll.set_target('settings', layout, 40, true, false);
    scroll.begin_drag('settings', 200, 200, 0);
    scroll.move_drag('settings', layout, 189.5, 30); // ~0.35 px/ms upward
    assertEqual(scroll.end_drag('settings', layout, 40, true, false), 'flinging');
});
