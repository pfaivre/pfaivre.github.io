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

test('input: app delegates timing and coordinate conversion to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { createInput } from './input.mjs';"));
    assertTrue(app.includes('AGInput.event_time('));
    assertTrue(app.includes('AGInput.fb_coords('));
    assertTrue(app.includes('AGInput.fcoords('));
    assertTrue(!app.includes('function event_time'));
    assertTrue(!app.includes('function fb_coords'));
    assertTrue(!app.includes('function fcoords'));
});
