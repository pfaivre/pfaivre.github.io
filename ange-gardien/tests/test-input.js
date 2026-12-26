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

test('input: app delegates timing, coordinates, and hit-testing to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { createInput } from './input.mjs';"));
    assertTrue(app.includes('AGInput.event_time('));
    assertTrue(!app.includes('AGInput.fb_coords('));
    assertTrue(app.includes('AGInput.fcoords('));
    assertTrue(app.includes('return AGInput.pick(clientX, clientY, {'));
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
});
