function pointerFixture(options) {
    const opts = options || {};
    const calls = [];
    let blocked = !!opts.blocked;
    let panning = !!opts.panning;
    let pickResult = opts.pick === undefined ? null : opts.pick;
    let decision = opts.decision || { action: 'place' };
    const layout = opts.layout === undefined ? null : opts.layout;
    const canvas = {
        style: { cursor: '' },
        setPointerCapture: id => { calls.push(['capture', id]); },
        releasePointerCapture: id => {
            calls.push(['release', id]);
            if (opts.releaseThrows) { throw new Error('release failed'); }
        }
    };
    const input = {
        event_time: event => {
            const value = event && typeof event.timeStamp === 'number' ? event.timeStamp : 1000;
            calls.push(['time', event ? event.timeStamp : null]);
            return value;
        },
        fcoords: (x, y) => {
            calls.push(['fcoords', x, y]);
            return { x, y };
        },
        fb_coords: (x, y) => {
            calls.push(['fb_coords', x, y]);
            return { x, y }; // identity: canvas origin at (0,0) in these tests
        }
    };
    const scroll = {
        dragging: !!opts.dragging,
        cancel: (screen, current) => { calls.push(['scroll_cancel', screen, current]); },
        is_dragging: screen => { calls.push(['is_dragging', screen]); return scroll.dragging; },
        begin_drag: (screen, startY, clientY, time) => {
            calls.push(['begin_drag', screen, startY, clientY, time]);
            scroll.dragging = true;
        },
        move_drag: (screen, current, clientY, time) => {
            calls.push(['move_drag', screen, current, clientY, time]);
        },
        end_drag: (screen, current, time, commit, reduced) => {
            calls.push(['end_drag', screen, current, time, commit, reduced]);
            scroll.dragging = false;
        }
    };
    const renderer = {
        hover_cell: null,
        elapsed: opts.elapsed === undefined ? 50 : opts.elapsed,
        reduced: !!opts.reduced,
        // World viewport 500x400 at the canvas origin: the default event
        // positions land inside; clientY 900 lands outside (over the HUD).
        uiLayout: { worldX: 0, worldY: 0, worldW: 500, worldH: 400 },
        boardZoom: opts.boardZoom === undefined ? 1 : opts.boardZoom,
        camera: { x: 0, y: 0, targetX: 0, targetY: 0, mode: 'follow' },
        set_board_zoom: (z, ax, ay) => {
            calls.push(['set_board_zoom', z, ax, ay]);
            renderer.boardZoom = z;
        },
        snap_board_zoom: () => { calls.push(['snap_zoom']); },
        clamp_camera: () => { calls.push(['clamp_camera']); },
        cancel_pan: () => { calls.push(['cancel_pan']); panning = false; },
        is_panning: () => { calls.push(['is_panning']); return panning; },
        start_pan: (...args) => { calls.push(['start_pan', ...args]); panning = true; },
        move_pan: (...args) => { calls.push(['move_pan', ...args]); },
        end_pan: (time, commit) => { calls.push(['end_pan', time, commit]); panning = false; },
        sync: () => { calls.push(['sync']); },
        arrow_fx: (...args) => { calls.push(['arrow_fx', ...args]); }
    };
    const state = {
        renderer,
        screen: opts.screen || 'game',
        modal: opts.modal === undefined ? null : opts.modal,
        run: opts.run === undefined ? { state: 'placing', arrows: [[1, 2], [3, 4]] } : opts.run,
        selected: opts.selected || { type: 'arrow', dir: 1 },
        hover_action: null,
        pressed_action: null,
        pressed_at: 0,
        set_hover_action: value => { state.hover_action = value; calls.push(['hover', value]); },
        set_pressed: (action, at) => {
            state.pressed_action = action;
            state.pressed_at = at;
            calls.push(['pressed', action, at]);
        },
        modal_drag_begin: (startY, clientY, time) => {
            calls.push(['modal_drag_begin', startY, clientY, time]);
        },
        modal_drag_move: (clientY, time) => {
            calls.push(['modal_drag_move', clientY, time]);
        },
        modal_drag_end: (time, allow_fling) => {
            calls.push(['modal_drag_end', time, allow_fling]);
            return true;
        },
        modal_drag_cancel: () => { calls.push(['modal_drag_cancel']); }
    };
    const api = E.createPointer({
        get_canvas: () => canvas,
        input,
        pick: (x, y) => { calls.push(['pick', x, y]); return pickResult; },
        scroll_gesture: scroll,
        placement_decision: (run, x, y, selected) => {
            calls.push(['decision', x, y, selected]);
            return decision;
        },
        occupied_at: (run, x, y) => {
            calls.push(['occupied', x, y]);
            return opts.occupied || 'empty';
        },
        remove_arrow: (run, x, y) => { calls.push(['remove_arrow', x, y]); },
        audio: {
            unlock: () => { calls.push(['unlock']); },
            remove: () => { calls.push(['audio_remove']); }
        },
        input_blocked: () => { calls.push(['blocked']); return blocked; },
        current_layout: () => { calls.push(['layout']); return layout; },
        build_widgets: () => { calls.push(['build_widgets']); },
        try_place: (x, y) => { calls.push(['try_place', x, y]); },
        activate: action => { calls.push(['activate', action]); },
        announce: message => { calls.push(['announce', message]); },
        update_mirror: opts.mirror ? () => { calls.push(['mirror']); } : undefined,
        coord_label: (x, y) => {
            calls.push(['coord_label', x, y]);
            return String.fromCharCode(65 + x) + (y + 1);
        }
    });
    function event(overrides) {
        return Object.assign({
            button: 0,
            clientX: 15,
            clientY: 25,
            pointerId: 7,
            timeStamp: 100,
            preventDefault: () => { calls.push(['prevent']); }
        }, overrides);
    }
    return {
        api,
        state,
        calls,
        canvas,
        renderer,
        scroll,
        event,
        setBlocked: value => { blocked = value; },
        setPanning: value => { panning = value; },
        setPick: value => { pickResult = value; },
        setDecision: value => { decision = value; }
    };
}

function pointerCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

test('pointer: down preserves right-click, transition gate, capture, and cancellation', () => {
    const right = pointerFixture({});
    right.api.on_pointer_down(right.event({ button: 2 }), right.state);
    assertDeepEqual(right.calls, []);
    const blocked = pointerFixture({ blocked: true });
    blocked.api.on_pointer_down(blocked.event(), blocked.state);
    assertDeepEqual(blocked.calls, [['unlock'], ['blocked']]);
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event(), f.state);
    assertDeepEqual(f.calls, [
        ['unlock'], ['blocked'], ['cancel_pan'], ['layout'],
        ['scroll_cancel', 'game', null], ['capture', 7]
    ]);
});

test('pointer: movement starts pan only beyond the threshold and then owns the drag', () => {
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ clientX: 10, clientY: 10, timeStamp: 1 }), f.state);
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ clientX: 13, clientY: 14, timeStamp: 2 }), f.state);
    assertEqual(pointerCalls(f.calls, 'start_pan').length, 0);
    assertEqual(pointerCalls(f.calls, 'pick').length, 1);
    f.api.on_pointer_move(f.event({ clientX: 19, clientY: 10, timeStamp: 3 }), f.state);
    assertDeepEqual(pointerCalls(f.calls, 'start_pan'), [['start_pan', 10, 10, 19, 10, 3]]);
    assertDeepEqual(pointerCalls(f.calls, 'move_pan'), [['move_pan', 19, 10, 3]]);
    assertEqual(f.canvas.style.cursor, 'grabbing');
    assertEqual(pointerCalls(f.calls, 'pick').length, 1);
    f.api.on_pointer_move(f.event({ clientX: 20, clientY: 11, timeStamp: 4 }), f.state);
    assertEqual(pointerCalls(f.calls, 'move_pan').length, 2);
    assertEqual(pointerCalls(f.calls, 'pick').length, 1);
});

test('pointer: scroll dragging starts inside the viewport and rebuilds widgets', () => {
    const layout = { viewportTop: 0, viewportH: 100 };
    const f = pointerFixture({ screen: 'levels', layout });
    f.api.on_pointer_down(f.event({ clientX: 15, clientY: 20, timeStamp: 1 }), f.state);
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ clientX: 15, clientY: 35, timeStamp: 2 }), f.state);
    assertDeepEqual(pointerCalls(f.calls, 'begin_drag'), [['begin_drag', 'levels', 20, 35, 2]]);
    assertDeepEqual(pointerCalls(f.calls, 'move_drag'), [['move_drag', 'levels', layout, 35, 2]]);
    assertEqual(pointerCalls(f.calls, 'build_widgets').length, 1);
    assertEqual(pointerCalls(f.calls, 'pick').length, 0);
    assertEqual(f.canvas.style.cursor, 'grabbing');
    f.api.on_pointer_move(f.event({ clientX: 15, clientY: 45, timeStamp: 3 }), f.state);
    assertEqual(pointerCalls(f.calls, 'begin_drag').length, 1);
    assertEqual(pointerCalls(f.calls, 'move_drag').length, 2);
    assertEqual(pointerCalls(f.calls, 'build_widgets').length, 2);
});

test('pointer: a new down cancels modal scroll motion before tracking the drag', () => {
    // New-pointer cancellation, like the screen scroll gesture: a tap or a
    // second finger stops a modal fling/snap-back/drag instead of leaving
    // it running (or stranding it in 'dragging' mode).
    const modal = { x: 0, y: 0, w: 300, h: 200, contentTop: 50, contentViewportH: 100, maxScroll: 150, scrollOffset: 0 };
    const f = pointerFixture({ modal, screen: 'settings' });
    f.api.on_pointer_down(f.event({ clientX: 100, clientY: 100 }), f.state);
    assertEqual(pointerCalls(f.calls, 'modal_drag_cancel').length, 1,
        'a down with a modal open cancels modal motion');
    // Without a modal, no modal cancellation is attempted.
    const plain = pointerFixture({ screen: 'settings' });
    plain.api.on_pointer_down(plain.event({ clientX: 100, clientY: 100 }), plain.state);
    assertEqual(pointerCalls(plain.calls, 'modal_drag_cancel').length, 0,
        'no modal: no modal cancellation');
});

test('pointer: scrollable modal content drags through the gesture adapters', () => {
    // The fixture's fcoords is the identity: client coords are frame coords.
    const modal = { x: 0, y: 0, w: 300, h: 200, contentTop: 50, contentViewportH: 100, maxScroll: 150, scrollOffset: 0 };
    const f = pointerFixture({ modal, screen: 'settings', pick: { type: 'ui', action: 'modal_0' } });
    f.api.on_pointer_down(f.event({ clientX: 100, clientY: 100, timeStamp: 1 }), f.state);
    f.api.on_pointer_move(f.event({ clientX: 100, clientY: 95, timeStamp: 2 }), f.state);
    assertEqual(pointerCalls(f.calls, 'modal_drag_begin').length, 0, 'below the 8px threshold');
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ clientX: 100, clientY: 60, timeStamp: 3 }), f.state);
    assertDeepEqual(pointerCalls(f.calls, 'modal_drag_begin'), [['modal_drag_begin', 100, 60, 3]]);
    assertDeepEqual(pointerCalls(f.calls, 'modal_drag_move'), [['modal_drag_move', 60, 3]]);
    assertEqual(f.canvas.style.cursor, 'grabbing');
    assertEqual(pointerCalls(f.calls, 'pick').length, 0, 'no hover pick while scrolling');
    f.api.on_pointer_move(f.event({ clientX: 100, clientY: 50, timeStamp: 4 }), f.state);
    assertDeepEqual(pointerCalls(f.calls, 'modal_drag_move'),
        [['modal_drag_move', 60, 3], ['modal_drag_move', 50, 4]]);
    // The release hands the drag to the gesture (fling or snap-back): no click.
    f.calls.length = 0;
    f.api.on_pointer_up(f.event({ clientX: 100, clientY: 50, timeStamp: 5 }), f.state);
    assertDeepEqual(pointerCalls(f.calls, 'modal_drag_end'), [['modal_drag_end', 5, true]]);
    assertEqual(pointerCalls(f.calls, 'pick').length, 0);
    assertEqual(pointerCalls(f.calls, 'activate').length, 0);
    // A tap inside the region (no drag) still clicks through.
    const tap = pointerFixture({ modal: Object.assign({}, modal), screen: 'settings', pick: { type: 'ui', action: 'modal_0' } });
    tap.api.on_pointer_down(tap.event({ clientX: 100, clientY: 100 }), tap.state);
    tap.api.on_pointer_up(tap.event({ clientX: 100, clientY: 100 }), tap.state);
    assertDeepEqual(pointerCalls(tap.calls, 'activate').map(call => call[1]), ['modal_0']);
    assertEqual(pointerCalls(tap.calls, 'modal_drag_begin').length, 0);
    // Down outside the content region never starts a modal drag.
    const outside = pointerFixture({ modal: Object.assign({}, modal), screen: 'settings' });
    outside.api.on_pointer_down(outside.event({ clientX: 100, clientY: 20 }), outside.state);
    outside.calls.length = 0;
    outside.api.on_pointer_move(outside.event({ clientX: 100, clientY: 0 }), outside.state);
    assertEqual(pointerCalls(outside.calls, 'modal_drag_begin').length, 0);
    // Leaving mid-drag ends it without a fling; cancel drops it outright.
    const leave = pointerFixture({ modal: Object.assign({}, modal), screen: 'settings' });
    leave.api.on_pointer_down(leave.event({ clientX: 100, clientY: 100, timeStamp: 1 }), leave.state);
    leave.api.on_pointer_move(leave.event({ clientX: 100, clientY: 40, timeStamp: 2 }), leave.state);
    leave.calls.length = 0;
    leave.api.on_pointer_leave(leave.state);
    assertDeepEqual(pointerCalls(leave.calls, 'modal_drag_end'), [['modal_drag_end', 1000, false]]);
    const cancel = pointerFixture({ modal: Object.assign({}, modal), screen: 'settings' });
    cancel.api.on_pointer_down(cancel.event({ clientX: 100, clientY: 100 }), cancel.state);
    cancel.api.on_pointer_move(cancel.event({ clientX: 100, clientY: 40 }), cancel.state);
    cancel.calls.length = 0;
    cancel.api.on_pointer_cancel(cancel.event(), cancel.state);
    assertEqual(pointerCalls(cancel.calls, 'modal_drag_cancel').length, 1);
});

test('pointer: hover preserves UI actions, cell placement decisions, and cursor style', () => {
    const ui = pointerFixture({ pick: { type: 'ui', action: 'shop' } });
    ui.api.on_pointer_move(ui.event(), ui.state);
    assertEqual(ui.state.hover_action, 'shop');
    assertEqual(ui.renderer.hover_cell, null);
    assertEqual(ui.canvas.style.cursor, 'pointer');
    assertEqual(pointerCalls(ui.calls, 'decision').length, 0);
    const cell = pointerFixture({ pick: { type: 'cell', x: 1, y: 1 } });
    cell.api.on_pointer_move(cell.event(), cell.state);
    assertEqual(cell.state.hover_action, 'cell');
    assertDeepEqual(cell.renderer.hover_cell, { x: 1, y: 1 });
    assertEqual(pointerCalls(cell.calls, 'decision').length, 1);
    cell.setDecision({ action: 'none' });
    cell.api.on_pointer_move(cell.event({ timeStamp: 101 }), cell.state);
    assertEqual(cell.state.hover_action, 'cell');
    assertEqual(cell.renderer.hover_cell, null);
    assertEqual(cell.canvas.style.cursor, 'pointer');
});

test('pointer: up preserves UI press, cell placement, and no-down behavior', () => {
    const ui = pointerFixture({ pick: { type: 'ui', action: 'shop' }, elapsed: 75 });
    ui.api.on_pointer_down(ui.event(), ui.state);
    ui.calls.length = 0;
    ui.api.on_pointer_up(ui.event({ timeStamp: 9 }), ui.state);
    assertEqual(ui.state.pressed_action, 'shop');
    assertEqual(ui.state.pressed_at, 75);
    assertDeepEqual(pointerCalls(ui.calls, 'pressed'), [['pressed', 'shop', 75]]);
    assertDeepEqual(pointerCalls(ui.calls, 'activate'), [['activate', 'shop']]);
    assertEqual(pointerCalls(ui.calls, 'release').length, 1);
    const cell = pointerFixture({ pick: { type: 'cell', x: 1, y: 2 } });
    cell.api.on_pointer_down(cell.event(), cell.state);
    cell.calls.length = 0;
    cell.api.on_pointer_up(cell.event(), cell.state);
    assertDeepEqual(pointerCalls(cell.calls, 'try_place'), [['try_place', 1, 2]]);
    assertEqual(pointerCalls(cell.calls, 'activate').length, 0);
    assertEqual(pointerCalls(cell.calls, 'pressed').length, 0);
    const idle = pointerFixture({});
    idle.api.on_pointer_up(idle.event(), idle.state);
    assertDeepEqual(idle.calls, []);
});

test('pointer: release preserves transition, pan, and scroll cancellation paths', () => {
    const blocked = pointerFixture({});
    blocked.api.on_pointer_down(blocked.event(), blocked.state);
    blocked.setBlocked(true);
    blocked.calls.length = 0;
    blocked.api.on_pointer_up(blocked.event(), blocked.state);
    assertEqual(pointerCalls(blocked.calls, 'cancel_pan').length, 1);
    assertEqual(pointerCalls(blocked.calls, 'scroll_cancel').length, 1);
    assertEqual(pointerCalls(blocked.calls, 'pick').length, 0);
    assertEqual(blocked.canvas.style.cursor, '');
    const pan = pointerFixture({});
    pan.api.on_pointer_down(pan.event(), pan.state);
    pan.setPanning(true);
    pan.calls.length = 0;
    pan.api.on_pointer_up(pan.event({ timeStamp: 11 }), pan.state);
    assertDeepEqual(pointerCalls(pan.calls, 'end_pan'), [['end_pan', 11, true]]);
    assertEqual(pointerCalls(pan.calls, 'pick').length, 0);
    const scroll = pointerFixture({ dragging: true, reduced: true });
    scroll.api.on_pointer_down(scroll.event(), scroll.state);
    scroll.scroll.dragging = true;
    scroll.calls.length = 0;
    scroll.api.on_pointer_up(scroll.event({ timeStamp: 12 }), scroll.state);
    assertEqual(pointerCalls(scroll.calls, 'end_drag').length, 1);
    assertDeepEqual(pointerCalls(scroll.calls, 'end_drag')[0].slice(3), [12, true, true]);
    assertEqual(pointerCalls(scroll.calls, 'pick').length, 0);
});

test('pointer: refresh reuses event time and leave or cancel clears tracking', () => {
    const refresh = pointerFixture({ pick: { type: 'ui', action: 'shop' } });
    refresh.api.on_pointer_move(refresh.event({ timeStamp: 42 }), refresh.state);
    refresh.calls.length = 0;
    refresh.api.refresh_hover(refresh.state);
    assertDeepEqual(pointerCalls(refresh.calls, 'time'), [['time', 42]]);
    assertEqual(pointerCalls(refresh.calls, 'pick').length, 1);
    refresh.setPanning(true);
    refresh.scroll.dragging = true;
    refresh.api.on_pointer_leave(refresh.state);
    assertEqual(refresh.state.hover_action, null);
    assertEqual(refresh.renderer.hover_cell, null);
    assertEqual(refresh.canvas.style.cursor, '');
    assertEqual(pointerCalls(refresh.calls, 'end_pan').length, 1);
    assertEqual(pointerCalls(refresh.calls, 'end_drag').length, 1);
    refresh.calls.length = 0;
    refresh.api.refresh_hover(refresh.state);
    assertDeepEqual(refresh.calls, []);
    const cancel = pointerFixture({ releaseThrows: true });
    cancel.api.on_pointer_cancel(cancel.event(), cancel.state);
    assertEqual(pointerCalls(cancel.calls, 'release').length, 1);
    assertEqual(pointerCalls(cancel.calls, 'cancel_pan').length, 1);
    assertEqual(pointerCalls(cancel.calls, 'scroll_cancel').length, 1);
    assertEqual(cancel.state.hover_action, null);
});

test('pointer: context menu prevents default and removes only placed arrows', () => {
    const blocked = pointerFixture({ blocked: true });
    blocked.api.on_context(blocked.event(), blocked.state);
    assertDeepEqual(blocked.calls, [['prevent'], ['blocked']]);
    const f = pointerFixture({ pick: { type: 'cell', x: 1, y: 0 }, occupied: 'arrow' });
    f.api.on_context(f.event(), f.state);
    assertDeepEqual(pointerCalls(f.calls, 'remove_arrow'), [['remove_arrow', 1, 0]]);
    assertDeepEqual(pointerCalls(f.calls, 'arrow_fx'), [['arrow_fx', 1, 0, 'fx_arrow_shrink', 2]]);
    assertEqual(pointerCalls(f.calls, 'sync').length, 1);
    assertEqual(pointerCalls(f.calls, 'audio_remove').length, 1);
    assertDeepEqual(pointerCalls(f.calls, 'announce'), [['announce', 'Flèche retirée en B1.']]);
    const mirrored = pointerFixture({ pick: { type: 'cell', x: 1, y: 0 }, occupied: 'arrow', mirror: true });
    mirrored.api.on_context(mirrored.event(), mirrored.state);
    assertEqual(pointerCalls(mirrored.calls, 'mirror').length, 1);
    const empty = pointerFixture({ pick: { type: 'cell', x: 1, y: 0 }, occupied: 'empty' });
    empty.api.on_context(empty.event(), empty.state);
    assertEqual(pointerCalls(empty.calls, 'remove_arrow').length, 0);
    assertEqual(pointerCalls(empty.calls, 'sync').length, 0);
    assertEqual(pointerCalls(empty.calls, 'announce').length, 0);
});

test('pointer: app and loaders delegate to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { createPointer } from './pointer.mjs';"));
    assertTrue(app.includes('var AGPointer = createPointer({'));
    assertTrue(app.includes('input: AGInput'));
    assertTrue(app.includes('pick: pick'));
    assertTrue(app.includes('scroll_gesture: scroll_gesture'));
    assertTrue(app.includes('set_hover_action: function(value) { hover_action = value; }'));
    assertTrue(app.includes('set_pressed: function(action, at) { pressed_action = action; pressed_at = at; }'));
    assertTrue(app.includes('AGPointer.on_pointer_down(e, pointer_event_state())'));
    assertTrue(app.includes('AGPointer.on_pointer_move(e, pointer_event_state())'));
    assertTrue(app.includes('AGPointer.on_pointer_up(e, pointer_event_state())'));
    assertTrue(app.includes('AGPointer.refresh_hover(pointer_event_state())'));
    assertTrue(app.includes('AGPointer.on_context(e, pointer_event_state())'));
    ['var pointer_down', 'var pointer_start_x', 'var pointer_start_y', 'var last_pointer', 'var PAN_THRESHOLD_PX',
        'function clear_pointer', 'function placeable_at'].forEach(fragment => {
        assertTrue(!app.includes(fragment), fragment + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const keyboard = index.indexOf('src="src/ui/keyboard.mjs"');
    const pointer = index.indexOf('src="src/ui/pointer.mjs"');
    const widgets = index.indexOf('src="src/ui/widgets.mjs"');
    assertTrue(keyboard >= 0 && pointer > keyboard && widgets > pointer);
    const harness = read_src('tests/test-ui.html');
    assertTrue(harness.includes('src="../src/ui/pointer.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.includes("'./src/ui/pointer.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/keyboard.mjs'") < sw.indexOf("'./src/ui/pointer.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/pointer.mjs'") < sw.indexOf("'./src/ui/widgets.mjs'"));
});

test('pointer: two fingers on the board engage pinch-to-zoom and own the gesture', () => {
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 1 }), f.state);
    f.calls.length = 0;
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 200, clientY: 100, timeStamp: 2 }), f.state);
    assertEqual(pointerCalls(f.calls, 'cancel_pan').length, 1, 'the new pointer stops active motions');
    assertEqual(f.renderer.camera.mode, 'manual', 'pinch takes the camera out of follow mode');
    assertDeepEqual(pointerCalls(f.calls, 'hover'), [['hover', null]], 'hover cleared at pinch start');
    // Spread the fingers: distance 100 -> 200, midpoint (150,100) -> (200,100).
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ pointerId: 2, clientX: 300, clientY: 100, timeStamp: 3 }), f.state);
    const zooms = pointerCalls(f.calls, 'set_board_zoom');
    assertEqual(zooms.length, 1, 'one zoom per move');
    assertEqual(zooms[0][1], 2, 'zoom scales with the finger distance ratio (startZoom 1)');
    assertDeepEqual([zooms[0][2], zooms[0][3]], [200, 100], 'zoom anchored at the midpoint');
    assertEqual(f.renderer.camera.x, -50, 'the midpoint drag pans the camera (50px at zoom 1)');
    assertEqual(pointerCalls(f.calls, 'clamp_camera').length >= 1, true, 'camera clamped after the gesture step');
    assertEqual(pointerCalls(f.calls, 'pick').length, 0, 'a pinch never hit-tests');
    // Either finger lifting ends the pinch; the remaining finger is dropped.
    f.api.on_pointer_up(f.event({ pointerId: 2, clientX: 300, clientY: 100, timeStamp: 4 }), f.state);
    assertEqual(pointerCalls(f.calls, 'snap_zoom').length, 1,
        'pinch release snaps to the nearest detent');
    f.calls.length = 0;
    f.api.on_pointer_up(f.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 5 }), f.state);
    assertEqual(pointerCalls(f.calls, 'pick').length, 0, 'no click-through after a pinch');
    assertEqual(pointerCalls(f.calls, 'try_place').length, 0, 'no placement after a pinch');
    assertEqual(pointerCalls(f.calls, 'activate').length, 0, 'no activation after a pinch');
});

test('pointer: pinch engages only on the game board with both fingers over the world', () => {
    // Second finger over the HUD (outside the world viewport): no pinch.
    const hud = pointerFixture({});
    hud.api.on_pointer_down(hud.event({ pointerId: 1, clientX: 100, clientY: 100 }), hud.state);
    hud.api.on_pointer_down(hud.event({ pointerId: 2, clientX: 100, clientY: 900 }), hud.state);
    hud.calls.length = 0;
    hud.api.on_pointer_move(hud.event({ pointerId: 2, clientX: 300, clientY: 900 }), hud.state);
    assertEqual(pointerCalls(hud.calls, 'set_board_zoom').length, 0, 'no pinch with a finger off the board');
    // Menu screen: no pinch.
    const menu = pointerFixture({ screen: 'levels' });
    menu.api.on_pointer_down(menu.event({ pointerId: 1, clientX: 100, clientY: 100 }), menu.state);
    menu.api.on_pointer_down(menu.event({ pointerId: 2, clientX: 200, clientY: 100 }), menu.state);
    menu.calls.length = 0;
    menu.api.on_pointer_move(menu.event({ pointerId: 2, clientX: 300, clientY: 100 }), menu.state);
    assertEqual(pointerCalls(menu.calls, 'set_board_zoom').length, 0, 'no pinch on menu screens');
    // Modal open: no pinch.
    const modal = pointerFixture({ modal: {} });
    modal.api.on_pointer_down(modal.event({ pointerId: 1, clientX: 100, clientY: 100 }), modal.state);
    modal.api.on_pointer_down(modal.event({ pointerId: 2, clientX: 200, clientY: 100 }), modal.state);
    modal.calls.length = 0;
    modal.api.on_pointer_move(modal.event({ pointerId: 2, clientX: 300, clientY: 100 }), modal.state);
    assertEqual(pointerCalls(modal.calls, 'set_board_zoom').length, 0, 'no pinch under a modal');
});

test('pointer: a second pointer off the board never steals the running gesture', () => {
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 10, clientY: 10, timeStamp: 1 }), f.state);
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 100, clientY: 900, timeStamp: 2 }), f.state);
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ pointerId: 1, clientX: 30, clientY: 10, timeStamp: 3 }), f.state);
    assertEqual(pointerCalls(f.calls, 'start_pan').length, 1, 'the first finger keeps its gesture');
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ pointerId: 2, clientX: 300, clientY: 900, timeStamp: 4 }), f.state);
    assertEqual(pointerCalls(f.calls, 'move_pan').length, 0, 'the second finger never drives the pan');
    assertEqual(pointerCalls(f.calls, 'pick').length, 0, 'the second finger never hit-tests');
    f.api.on_pointer_up(f.event({ pointerId: 2, clientX: 300, clientY: 900, timeStamp: 5 }), f.state);
    assertEqual(pointerCalls(f.calls, 'pick').length, 0, 'the second finger lifting never clicks through');
});

test('pointer: pinch cancellation, extra fingers, and screen changes are owned', () => {
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 100, clientY: 100 }), f.state);
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 200, clientY: 100 }), f.state);
    // Third finger: tracked, never gestures.
    f.api.on_pointer_down(f.event({ pointerId: 3, clientX: 150, clientY: 150 }), f.state);
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ pointerId: 3, clientX: 400, clientY: 400 }), f.state);
    assertEqual(pointerCalls(f.calls, 'set_board_zoom').length, 0, 'a third finger never zooms');
    // Screen change under the gesture drops the pinch through the snapping
    // path (in production navigation already reset the zoom, making the snap
    // a no-op; the fixture records the call).
    f.state.screen = 'levels';
    f.api.on_pointer_move(f.event({ pointerId: 2, clientX: 300, clientY: 100 }), f.state);
    assertEqual(pointerCalls(f.calls, 'set_board_zoom').length, 0, 'a screen change drops the pinch');
    assertEqual(pointerCalls(f.calls, 'clamp_camera').length >= 1, true, 'camera re-clamped on the drop');
    assertEqual(pointerCalls(f.calls, 'snap_zoom').length, 1,
        'the drop snaps (a no-op in production: navigation already reset the zoom)');
    // pointercancel ends the gesture cleanly.
    const g = pointerFixture({});
    g.api.on_pointer_down(g.event({ pointerId: 1, clientX: 100, clientY: 100 }), g.state);
    g.api.on_pointer_down(g.event({ pointerId: 2, clientX: 200, clientY: 100 }), g.state);
    g.api.on_pointer_cancel(g.event({ pointerId: 1 }), g.state);
    assertEqual(pointerCalls(g.calls, 'snap_zoom').length, 1,
        'pointercancel snaps to the nearest detent');
    g.calls.length = 0;
    g.api.on_pointer_move(g.event({ pointerId: 2, clientX: 500, clientY: 100 }), g.state);
    assertEqual(pointerCalls(g.calls, 'set_board_zoom').length, 0, 'no zoom after pointercancel');
    assertEqual(pointerCalls(g.calls, 'pick').length, 0, 'no hit-test after pointercancel');
});

test('pointer: a second finger on the HUD keeps its button press', () => {
    // Board finger first, HUD finger second: the HUD press must still
    // activate (SPEC §4.6) — the down order must not matter.
    const f = pointerFixture({ pick: { type: 'ui', action: 'launch_stop' } });
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 1 }), f.state);
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 100, clientY: 900, timeStamp: 2 }), f.state);
    f.calls.length = 0;
    f.api.on_pointer_up(f.event({ pointerId: 2, clientX: 100, clientY: 900, timeStamp: 3 }), f.state);
    assertDeepEqual(pointerCalls(f.calls, 'activate'), [['activate', 'launch_stop']],
        'the HUD finger activates its button');
    assertEqual(pointerCalls(f.calls, 'try_place').length, 0, 'never a cell placement');
    // The board finger is untouched: it still owns its gesture and click.
    f.calls.length = 0;
    f.api.on_pointer_up(f.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 4 }), f.state);
    assertEqual(pointerCalls(f.calls, 'try_place').length + pointerCalls(f.calls, 'activate').length, 1,
        'the first finger keeps its own click');
    // A press that lifts over a DIFFERENT widget does not activate.
    const g = pointerFixture({ pick: { type: 'ui', action: 'launch_stop' } });
    g.api.on_pointer_down(g.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 1 }), g.state);
    g.api.on_pointer_down(g.event({ pointerId: 2, clientX: 100, clientY: 900, timeStamp: 2 }), g.state);
    g.setPick({ type: 'ui', action: 'levels' });
    g.calls.length = 0;
    g.api.on_pointer_up(g.event({ pointerId: 2, clientX: 100, clientY: 900, timeStamp: 3 }), g.state);
    assertEqual(pointerCalls(g.calls, 'activate').length, 0, 'lifting over another widget does not activate');
});

test('pointer: a second finger during a pan consumes the click, never places', () => {
    // Review repro: board down -> drag past the pan threshold -> second
    // finger down on the HUD -> first finger up must NOT try_place, and the
    // cancelled pan must not restart from the stale origin.
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 10, clientY: 10, timeStamp: 1 }), f.state);
    f.api.on_pointer_move(f.event({ pointerId: 1, clientX: 30, clientY: 10, timeStamp: 2 }), f.state);
    assertEqual(pointerCalls(f.calls, 'start_pan').length, 1, 'the drag started a pan');
    f.calls.length = 0;
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 100, clientY: 900, timeStamp: 3 }), f.state);
    assertEqual(pointerCalls(f.calls, 'cancel_pan').length, 1, 'the new pointer cancels the pan (SPEC §4.4)');
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ pointerId: 1, clientX: 50, clientY: 10, timeStamp: 4 }), f.state);
    assertEqual(pointerCalls(f.calls, 'start_pan').length, 0, 'no stale-origin re-pan');
    assertEqual(pointerCalls(f.calls, 'move_pan').length, 0, 'the dropped finger never pans');
    f.api.on_pointer_up(f.event({ pointerId: 1, clientX: 50, clientY: 10, timeStamp: 5 }), f.state);
    assertEqual(pointerCalls(f.calls, 'try_place').length, 0, 'the cancelled pan never turns into a placement');
    assertEqual(pointerCalls(f.calls, 'pick').length, 0, 'no hit-test on the dropped release');
    assertEqual(pointerCalls(f.calls, 'activate').length, 0, 'no activation on the dropped release');
});

test('pointer: a third finger cancelling leaves the owning pinch alive', () => {
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 1 }), f.state);
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 200, clientY: 100, timeStamp: 2 }), f.state);
    f.api.on_pointer_down(f.event({ pointerId: 3, clientX: 150, clientY: 150, timeStamp: 3 }), f.state);
    f.calls.length = 0;
    f.api.on_pointer_cancel(f.event({ pointerId: 3 }), f.state);
    assertEqual(pointerCalls(f.calls, 'snap_zoom').length, 0, 'a third-finger cancel does not end the pinch');
    f.api.on_pointer_move(f.event({ pointerId: 2, clientX: 300, clientY: 100, timeStamp: 4 }), f.state);
    assertEqual(pointerCalls(f.calls, 'set_board_zoom').length, 1, 'the pinch still zooms afterwards');
    f.calls.length = 0;
    f.api.on_pointer_cancel(f.event({ pointerId: 1 }), f.state);
    assertEqual(pointerCalls(f.calls, 'snap_zoom').length, 1, 'an owning cancel still snaps');
});

test('pointer: a modal opening mid-pinch snaps the zoom to a detent', () => {
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 1 }), f.state);
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 200, clientY: 100, timeStamp: 2 }), f.state);
    f.api.on_pointer_move(f.event({ pointerId: 2, clientX: 300, clientY: 100, timeStamp: 3 }), f.state);
    assertEqual(pointerCalls(f.calls, 'set_board_zoom').length, 1, 'the pinch zoomed');
    f.calls.length = 0;
    f.state.modal = {};
    f.api.on_pointer_move(f.event({ pointerId: 1, clientX: 120, clientY: 100, timeStamp: 4 }), f.state);
    assertEqual(pointerCalls(f.calls, 'set_board_zoom').length, 0, 'no zoom under the modal');
    assertEqual(pointerCalls(f.calls, 'snap_zoom').length, 1, 'the interruption snaps to the nearest detent');
    f.calls.length = 0;
    f.api.on_pointer_up(f.event({ pointerId: 2, clientX: 300, clientY: 100, timeStamp: 5 }), f.state);
    assertEqual(pointerCalls(f.calls, 'pick').length, 0, 'no click-through after the interrupted pinch');
});

test('pointer: a transition interrupts a pinch so a stale ratio cannot resume', () => {
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 1 }), f.state);
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 200, clientY: 100, timeStamp: 2 }), f.state);
    f.setBlocked(true);
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ pointerId: 1, clientX: 150, clientY: 100, timeStamp: 3 }), f.state);
    assertEqual(pointerCalls(f.calls, 'snap_zoom').length, 1, 'the blocked move ends the pinch via the snap path');
    f.setBlocked(false);
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ pointerId: 2, clientX: 400, clientY: 100, timeStamp: 4 }), f.state);
    assertEqual(pointerCalls(f.calls, 'set_board_zoom').length, 0, 'no stale pinch resumes after the transition');
    assertEqual(pointerCalls(f.calls, 'pick').length, 0, 'no hit-test either');
});

test('pointer: a second finger never overwrites the hover refresh position', () => {
    const f = pointerFixture({});
    f.api.on_pointer_down(f.event({ pointerId: 1, clientX: 100, clientY: 100, timeStamp: 1 }), f.state);
    f.api.on_pointer_move(f.event({ pointerId: 1, clientX: 104, clientY: 104, timeStamp: 2 }), f.state);
    f.api.on_pointer_down(f.event({ pointerId: 2, clientX: 100, clientY: 900, timeStamp: 3 }), f.state);
    f.calls.length = 0;
    f.api.on_pointer_move(f.event({ pointerId: 2, clientX: 300, clientY: 900, timeStamp: 4 }), f.state);
    f.api.refresh_hover(f.state);
    const picks = pointerCalls(f.calls, 'pick');
    assertTrue(picks.length >= 1, 'hover refresh re-fired');
    assertDeepEqual(picks[picks.length - 1].slice(1), [104, 104],
        'the refresh uses the owning finger position, not the second finger');
});
