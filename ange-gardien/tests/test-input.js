test('input: event time prefers positive timestamps before falling back to performance', () => {
    let performanceCalls = 0;
    let dateCalls = 0;
    const input = E.createInput({
        performance: { now: () => { performanceCalls++; return 50; } },
        date_now: () => { dateCalls++; return 100; }
    });
    assertEqual(input.event_time({ timeStamp: 25 }), 25);
    assertEqual(performanceCalls, 0);
    assertEqual(dateCalls, 0);
    assertEqual(input.event_time({ timeStamp: 0 }), 50);
    assertEqual(input.event_time(null), 50);
    assertEqual(performanceCalls, 2);
    assertEqual(dateCalls, 0);
});

test('input: event time uses Date.now when performance is unavailable', () => {
    let dateCalls = 0;
    function dateNow() { dateCalls++; return 123; }
    const withoutPerformance = E.createInput({ performance: null, date_now: dateNow });
    assertEqual(withoutPerformance.event_time({ timeStamp: -1 }), 123);
    const withoutNow = E.createInput({ performance: {}, date_now: dateNow });
    assertEqual(withoutNow.event_time({ timeStamp: '25' }), 123);
    assertEqual(dateCalls, 2);
});

test('input: canvas and frame coordinates compose through the injected converters', () => {
    const frame = { x: 3, y: 4 };
    let rectCalls = 0;
    let frameCalls = 0;
    let convertCalls = 0;
    const input = E.createInput({
        get_canvas: () => ({
            getBoundingClientRect: () => { rectCalls++; return { left: 10, top: 20 }; }
        }),
        get_frame: () => { frameCalls++; return frame; },
        to_frame: (point, receivedFrame) => {
            convertCalls++;
            assertTrue(receivedFrame === frame);
            return { x: point.x - receivedFrame.x, y: point.y - receivedFrame.y };
        }
    });
    assertDeepEqual(input.fb_coords(15, 27), { x: 5, y: 7 });
    assertDeepEqual(input.fcoords(15, 27), { x: 2, y: 3 });
    assertEqual(rectCalls, 2, 'each coordinate conversion reads the canvas rect once');
    assertEqual(frameCalls, 1);
    assertEqual(convertCalls, 1);
});

function pickFixture(options) {
    const opts = options || {};
    const calls = { rect: 0, renderer: 0, order: [] };
    const list = opts.list || [];
    const layout = opts.layout === undefined ? null : opts.layout;
    const scrollable = opts.scrollable_widget || (() => false);
    const renderer = {
        uiLayout: { worldX: 0, worldY: 0, worldW: 100, worldH: 100 },
        pick: (clientX, clientY) => {
            calls.renderer++;
            calls.client = [clientX, clientY];
            return opts.cell || null;
        }
    };
    const input = E.createInput({
        get_canvas: () => ({
            getBoundingClientRect: () => { calls.rect++; return { left: 10, top: 20 }; }
        }),
        get_frame: () => ({ x: 3, y: 4 }),
        to_frame: (point, frame) => ({ x: point.x - frame.x, y: point.y - frame.y }),
        pick_widget: (receivedList, fp, viewport, receivedScrollable) => {
            calls.order.push('widget');
            calls.list = receivedList;
            calls.fp = fp;
            calls.viewport = viewport;
            calls.scrollable = receivedScrollable;
            return opts.widget || null;
        },
        point_in_rect: (point, rect) => {
            calls.point = point;
            calls.worldRect = rect;
            return point.x >= rect.x && point.x < rect.x + rect.w &&
                point.y >= rect.y && point.y < rect.y + rect.h;
        }
    });
    const state = {
        current_layout: () => { calls.order.push('layout'); return layout; },
        current_list: () => { calls.order.push('list'); return list; },
        scrollable_widget: scrollable,
        modal: opts.modal || null,
        screen: opts.screen || 'game',
        run: opts.run === undefined ? {} : opts.run,
        renderer: renderer
    };
    return { input, state, calls, list, scrollable };
}

test('input: pick returns a UI hit before considering the game world', () => {
    const widget = { action: 'launch', x: 0, y: 0, w: 20, h: 20 };
    const f = pickFixture({
        widget,
        list: [widget],
        layout: { viewportTop: 40, viewportH: 100 },
        screen: 'levels',
        run: null
    });
    const result = f.input.pick(15, 27, f.state);
    assertEqual(result.type, 'ui');
    assertEqual(result.action, 'launch');
    assertTrue(result.widget === widget);
    assertDeepEqual(f.calls.fp, { x: 2, y: 3 });
    assertDeepEqual(f.calls.viewport, { y: 40, h: 100 });
    assertTrue(f.calls.list === f.list);
    assertTrue(f.calls.scrollable === f.scrollable);
    assertDeepEqual(f.calls.order, ['layout', 'list', 'widget']);
    assertEqual(f.calls.rect, 1);
    assertEqual(f.calls.renderer, 0);
});

test('input: pick delegates an in-world miss with the original client coordinates', () => {
    const f = pickFixture({ cell: { x: 4, y: 5, ignored: true } });
    assertDeepEqual(f.input.pick(15, 27, f.state), { type: 'cell', x: 4, y: 5 });
    assertDeepEqual(f.calls.client, [15, 27]);
    assertDeepEqual(f.calls.point, { x: 5, y: 7 });
    assertDeepEqual(f.calls.worldRect, { x: 0, y: 0, w: 100, h: 100 });
    assertEqual(f.calls.rect, 1);
    assertEqual(f.calls.renderer, 1);
});

test('input: pick rejects an out-of-world miss without asking the renderer', () => {
    const f = pickFixture({ cell: { x: 4, y: 5 } });
    assertEqual(f.input.pick(200, 220, f.state), null);
    assertDeepEqual(f.calls.point, { x: 190, y: 200 });
    assertEqual(f.calls.rect, 1);
    assertEqual(f.calls.renderer, 0);
});

test('input: pick suppresses cell fallback while a modal is open', () => {
    const f = pickFixture({ modal: { type: 'win' }, cell: { x: 4, y: 5 } });
    assertEqual(f.input.pick(15, 27, f.state), null);
    assertEqual(f.calls.point, undefined);
    assertEqual(f.calls.rect, 1);
    assertEqual(f.calls.renderer, 0);
});

function wheelFixture(options) {
    const opts = options || {};
    const calls = { rect: 0, blocked: 0, layout: 0, prevent: 0, target: 0, scroll: 0, zoom: [] };
    let blockedNow = !!opts.blocked;
    const layout = opts.layout === undefined
        ? { viewportTop: 40, viewportH: 100, maxScroll: 200 }
        : opts.layout;
    const input = E.createInput({
        get_canvas: () => ({
            getBoundingClientRect: () => { calls.rect++; return { left: 10, top: 20 }; }
        }),
        get_frame: () => ({ x: 3, y: 4 }),
        to_frame: (point, frame) => ({ x: point.x - frame.x, y: point.y - frame.y }),
        point_in_rect: (p, r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h
    });
    // Game-screen fake: world viewport 300x200 at the canvas origin; the
    // default event (clientX 15, clientY 127 -> canvas 5,107) lands inside.
    const renderer = opts.renderer === undefined ? {
        uiLayout: { worldX: 0, worldY: 0, worldW: 300, worldH: 200 },
        step_board_zoom_detent: (dir, x, y) => { calls.zoom.push([dir, x, y]); }
    } : opts.renderer;
    const state = {
        input_blocked: () => { calls.blocked++; return blockedNow; },
        modal: opts.modal || null,
        screen: opts.screen || 'levels',
        renderer: renderer,
        current_layout: () => { calls.layout++; return layout; },
        scroll_target: () => { calls.target++; return opts.target === undefined ? 50 : opts.target; },
        set_scroll_target: (screen, target, immediate) => {
            calls.scroll++;
            calls.args = [screen, target, immediate];
        },
        scroll_modal_by: delta => {
            calls.modalScroll = (calls.modalScroll || 0) + 1;
            calls.modalDelta = delta;
        }
    };
    function event(overrides) {
        return Object.assign({
            clientX: 15,
            clientY: 127,
            deltaY: 5,
            deltaMode: 0,
            preventDefault: () => { calls.prevent++; }
        }, overrides);
    }
    return { input, state, calls, event, setBlocked: value => { blockedNow = value; } };
}

function assertWheelIdle(f, layoutCalls, rectCalls) {
    assertEqual(f.calls.layout, layoutCalls);
    assertEqual(f.calls.rect, rectCalls);
    assertEqual(f.calls.prevent, 0);
    assertEqual(f.calls.target, 0);
    assertEqual(f.calls.scroll, 0);
}

test('input: wheel respects transition, modal, and screen gates', () => {
    const blocked = wheelFixture({ blocked: true });
    blocked.input.wheel(blocked.event(), blocked.state);
    assertEqual(blocked.calls.blocked, 1);
    assertWheelIdle(blocked, 0, 0);
    [{ modal: {} }, { screen: 'intro' }].forEach(options => {
        const f = wheelFixture(options);
        f.input.wheel(f.event(), f.state);
        assertEqual(f.calls.blocked, 1);
        assertWheelIdle(f, 0, 0);
    });
    // Game screen: the wheel over the world viewport zooms (next test);
    // outside it (here below the world viewport, over the HUD) it is inert.
    const g = wheelFixture({ screen: 'game' });
    g.input.wheel(g.event({ clientY: 270 }), g.state);
    assertWheelIdle(g, 0, 1);
    assertEqual(g.calls.zoom.length, 0, 'no zoom step outside the world viewport');
});

test('input: wheel zooms the board on the game screen in accumulated steps', () => {
    // One step per 100 normalized px; wheel down zooms out, up zooms in,
    // anchored at the cursor (canvas px: client - rect origin 10,20).
    const f = wheelFixture({ screen: 'game' });
    f.input.wheel(f.event({ deltaY: 40 }), f.state);
    assertEqual(f.calls.zoom.length, 0, 'small deltas accumulate without stepping');
    assertEqual(f.calls.prevent, 1, 'the wheel is captured over the world viewport');
    f.input.wheel(f.event({ deltaY: 70 }), f.state);
    assertDeepEqual(f.calls.zoom, [[-1, 5, 107]], 'one step out at the cursor');
    f.input.wheel(f.event({ deltaY: -250 }), f.state);
    assertDeepEqual(f.calls.zoom, [[-1, 5, 107], [1, 5, 107], [1, 5, 107]],
        'the accumulated remainder carries across events');
    // Line-based deltas normalize like the menu scroll (x16).
    const g = wheelFixture({ screen: 'game' });
    g.input.wheel(g.event({ deltaY: 7, deltaMode: 1 }), g.state);
    assertEqual(g.calls.zoom.length, 1, 'line delta mode normalized');
    // Handling the wheel anywhere else resets the accumulator, so no stale
    // remainder fires a step on the next game entry.
    const h = wheelFixture({ screen: 'game' });
    h.input.wheel(h.event({ deltaY: 60 }), h.state);
    h.state.screen = 'levels';
    h.input.wheel(h.event({ deltaY: 60 }), h.state);
    h.state.screen = 'game';
    h.input.wheel(h.event({ deltaY: 60 }), h.state);
    assertEqual(h.calls.zoom.length, 0, 'accumulator resets when handled elsewhere');
});

test('input: wheel zoom accumulator resets on blocked input and on demand', () => {
    // Blocked input (a transition) clears the remainder: 60 px accumulated,
    // a blocked event, then 40 px must not complete a step (review repro).
    const f = wheelFixture({ screen: 'game' });
    f.input.wheel(f.event({ deltaY: 60 }), f.state);
    f.setBlocked(true);
    f.input.wheel(f.event({ deltaY: 60 }), f.state);
    f.setBlocked(false);
    f.input.wheel(f.event({ deltaY: 40 }), f.state);
    assertEqual(f.calls.zoom.length, 0, 'blocked input reset the accumulator');
    // The explicit reset (wired to pointer/key presses in app.mjs) clears a
    // remainder between wheel events, so a modal opened and closed without
    // any wheel event in between cannot leave a stale fraction behind.
    const g = wheelFixture({ screen: 'game' });
    g.input.wheel(g.event({ deltaY: 60 }), g.state);
    g.input.reset_wheel_zoom();
    g.input.wheel(g.event({ deltaY: 40 }), g.state);
    assertEqual(g.calls.zoom.length, 0, 'reset_wheel_zoom cleared the remainder');
    g.input.wheel(g.event({ deltaY: 60 }), g.state);
    assertEqual(g.calls.zoom.length, 1, 'accumulation still works after a reset');
});

test('input: wheel ignores unavailable scroll layouts and points outside the viewport', () => {
    [
        { options: { layout: null }, rect: 0 },
        { options: { layout: { viewportTop: 40, viewportH: 100 } }, rect: 0 },
        { options: { layout: { viewportTop: 40, viewportH: 100, maxScroll: 0 } }, rect: 0 },
        { options: {}, event: { clientY: 50 }, rect: 1 },
        { options: {}, event: { clientY: 200 }, rect: 1 }
    ].forEach(scenario => {
        const f = wheelFixture(scenario.options);
        f.input.wheel(f.event(scenario.event), f.state);
        assertWheelIdle(f, 1, scenario.rect);
    });
});

test('input: wheel applies pixel deltas inside the viewport', () => {
    const f = wheelFixture({ target: 50 });
    f.input.wheel(f.event({ deltaY: -7, deltaMode: 0 }), f.state);
    assertEqual(f.calls.rect, 1);
    assertEqual(f.calls.prevent, 1);
    assertEqual(f.calls.target, 1);
    assertEqual(f.calls.scroll, 1);
    assertDeepEqual(f.calls.args, ['levels', 43, false]);
});

test('input: wheel normalizes line and page delta modes', () => {
    const line = wheelFixture({ target: 10 });
    line.input.wheel(line.event({ deltaY: 2, deltaMode: 1 }), line.state);
    assertDeepEqual(line.calls.args, ['levels', 42, false]);
    assertEqual(line.calls.prevent, 1);
    const page = wheelFixture({ target: 50 });
    page.input.wheel(page.event({ deltaY: 2, deltaMode: 2 }), page.state);
    assertDeepEqual(page.calls.args, ['levels', 250, false]);
    assertEqual(page.calls.prevent, 1);
});

test('input: wheel scrolls scrollable modal content under the pointer', () => {
    // Default event lands at frame coords (2, 103): inside this content region.
    const modal = { x: 0, y: 10, w: 300, h: 200, contentTop: 50, contentViewportH: 100, maxScroll: 150 };
    const f = wheelFixture({ modal });
    f.input.wheel(f.event({ deltaY: 30, deltaMode: 0 }), f.state);
    assertEqual(f.calls.prevent, 1);
    assertEqual(f.calls.modalDelta, 30);
    assertEqual(f.calls.scroll, 0, 'screen scroll stays untouched');
    const line = wheelFixture({ modal });
    line.input.wheel(line.event({ deltaY: 2, deltaMode: 1 }), line.state);
    assertEqual(line.calls.modalDelta, 32, 'line mode counts 16px lines');
    const page = wheelFixture({ modal });
    page.input.wheel(page.event({ deltaY: 2, deltaMode: 2 }), page.state);
    assertEqual(page.calls.modalDelta, 200, 'page mode counts content viewports');
    // Outside the content region the wheel is inert, as on fitting modals.
    const above = wheelFixture({ modal });
    above.input.wheel(above.event({ clientY: 20 }), above.state);
    assertEqual(above.calls.prevent, 0);
    assertEqual(above.calls.modalScroll || 0, 0);
    const right = wheelFixture({ modal });
    right.input.wheel(right.event({ clientX: 313 }), right.state);
    assertEqual(right.calls.prevent, 0);
    assertEqual(right.calls.modalScroll || 0, 0);
    const fitting = wheelFixture({ modal: Object.assign({}, modal, { maxScroll: 0 }) });
    fitting.input.wheel(fitting.event(), fitting.state);
    assertEqual(fitting.calls.prevent, 0);
    assertEqual(fitting.calls.modalScroll || 0, 0);
});

test('input: app delegates timing, coordinates, hit-testing, and wheel handling to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { createInput } from './input.mjs';"));
    assertTrue(app.includes('input: AGInput'));
    assertTrue(!app.includes('AGInput.event_time('));
    assertTrue(!app.includes('AGInput.fb_coords('));
    assertTrue(!app.includes('AGInput.fcoords('));
    const pointer = read_src('src/ui/pointer.mjs');
    assertTrue(pointer.includes('input.event_time('));
    assertTrue(pointer.includes('input.fcoords('));
    assertTrue(app.includes('return AGInput.pick(clientX, clientY, {'));
    assertTrue(app.includes('AGInput.wheel(e, {'));
    assertTrue(app.includes('pick_widget: AGLayout.pick_widget'));
    assertTrue(app.includes('point_in_rect: AGLayout.point_in_rect'));
    assertTrue(!app.includes('function event_time'));
    assertTrue(!app.includes('function fb_coords'));
    assertTrue(!app.includes('function fcoords'));
    const pickStart = app.indexOf('    function pick(clientX, clientY) {');
    const pickEnd = app.indexOf('    function on_pointer_down', pickStart);
    const pick = app.slice(pickStart, pickEnd);
    assertTrue(!pick.includes('AGLayout.pick_widget('));
    assertTrue(!pick.includes('renderer.pick('));
    assertTrue(!pick.includes('getBoundingClientRect'));
    const wheelStart = app.indexOf('    function on_wheel(e) {');
    const wheelEnd = app.indexOf('    function on_key', wheelStart);
    const wheel = app.slice(wheelStart, wheelEnd);
    assertTrue(!wheel.includes('AGInput.fcoords('));
    assertTrue(!wheel.includes('deltaMode'));
    assertTrue(!wheel.includes('preventDefault'));
});
