function running_loop(width) {
    const map = hand_map(width, 1, function(x) {
        return x === 0 ? E.CELL_START : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch_run(run);
    return E.AGRunLoop.create(run);
}

test('run loop: fixed steps consume the accumulator only at 220 ms', function() {
    const loop = running_loop(5);
    const batches = [];
    const emit = function(evs) { batches.push(evs); };
    E.AGRunLoop.advance_steps(loop, 100, true, emit);
    E.AGRunLoop.advance_steps(loop, 100, true, emit);
    assertEqual(loop.run.steps, 0, 'no step before 220 ms');
    assertEqual(loop.acc, 200, 'time remains accumulated');
    E.AGRunLoop.advance_steps(loop, 100, true, emit);
    assertEqual(loop.run.steps, 1, 'one fixed step at 300 ms');
    assertEqual(loop.acc, 80, 'only one 220 ms step is consumed');
    assertEqual(batches.length, 1, 'one event batch emitted');
    assertEqual(batches[0][0].kind, 'move', 'the fixed step emits its move');
    assertEqual(E.AGRunLoop.progress(loop), 80 / E.SIM_STEP_MS, 'progress exposes interpolation');
});

test('run loop: one advance is capped at eight fixed steps', function() {
    const loop = running_loop(30);
    E.AGRunLoop.advance_steps(loop, E.SIM_STEP_MS * 20, true, function() {});
    assertEqual(loop.run.steps, 8, 'eight steps maximum');
    assertEqual(loop.acc, E.SIM_STEP_MS * 12, 'unconsumed time remains accumulated');
});

test('run loop: inactive frames reset accumulation without ticking or stepping', function() {
    const loop = running_loop(5);
    E.AGRunLoop.advance_steps(loop, 100, true, function() {});
    const time_left = loop.run.time_left;
    const batches = [];
    const emit = function(evs) { batches.push(evs); };
    assertDeepEqual(E.AGRunLoop.advance_timer(loop, 100, false, emit), [], 'no timer events');
    E.AGRunLoop.advance_steps(loop, 100, false, emit);
    assertEqual(loop.run.time_left, time_left, 'countdown is paused');
    assertEqual(loop.run.steps, 0, 'simulation is paused');
    assertEqual(loop.acc, 0, 'accumulator resets');
    assertEqual(E.AGRunLoop.progress(loop), 0, 'interpolation resets');
    assertDeepEqual(batches, [], 'no events while inactive');
});

test('run loop: countdown auto-launches once before fixed steps resume', function() {
    const map = hand_map(3, 1, function(x) {
        return x === 0 ? E.CELL_START : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    run.time_left = 0.05;
    const loop = E.AGRunLoop.create(run);
    const batches = [];
    const emit = function(evs) { batches.push(evs); };
    const evs = E.AGRunLoop.advance_timer(loop, 100, true, emit);
    assertEqual(run.state, 'running', 'countdown launches the run');
    assertTrue(run.auto_launched, 'auto-launch is recorded');
    assertEqual(run.time_left, 0, 'countdown clamps at zero');
    assertEqual(evs.length, 1, 'one timer event');
    assertEqual(evs[0].kind, 'auto_launch', 'auto-launch event returned');
    assertDeepEqual(batches, [evs], 'auto-launch event emitted once');
    assertDeepEqual(E.AGRunLoop.advance_timer(loop, 100, true, emit), [], 'no second auto-launch');
    E.AGRunLoop.advance_steps(loop, 100, true, emit);
    assertEqual(run.steps, 0, 'fixed steps still require 220 ms');
    assertEqual(loop.acc, 100, 'post-launch accumulation starts cleanly');
});

test('run loop: winning interpolation advances to one without another step', function() {
    const map = hand_map(3, 1, function(x) {
        if (x === 0) { return E.CELL_START; }
        return x === 2 ? E.CELL_CARROT : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.launch_run(run);
    const loop = E.AGRunLoop.create(run);
    E.AGRunLoop.advance_steps(loop, E.SIM_STEP_MS, true, function() {});
    assertEqual(run.state, 'running', 'first step is not the win');
    E.AGRunLoop.advance_steps(loop, E.SIM_STEP_MS, true, function() {});
    assertEqual(run.state, 'won', 'second step collects the last carrot');
    assertEqual(run.steps, 2, 'no extra step on the winning frame');
    assertEqual(loop.acc, 0, 'winning step consumes its fixed step');
    E.AGRunLoop.advance_steps(loop, 100, true, function() {});
    E.AGRunLoop.advance_steps(loop, 100, true, function() {});
    assertEqual(loop.acc, 200, 'won frames advance interpolation only');
    assertEqual(run.steps, 2, 'interpolation never advances game rules');
    E.AGRunLoop.advance_steps(loop, 100, true, function() {});
    assertEqual(loop.acc, E.SIM_STEP_MS, 'interpolation clamps at one step');
    assertEqual(E.AGRunLoop.progress(loop), 1, 'winning interpolation completes');
});

test('run loop: reset replaces the run and non-running states clear progress', function() {
    const loop = running_loop(5);
    E.AGRunLoop.advance_steps(loop, 100, true, function() {});
    const map = hand_map(3, 1, function(x) {
        return x === 0 ? E.CELL_START : E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 } });
    const run = E.new_run(map);
    E.AGRunLoop.reset(loop, run);
    assertEqual(loop.run, run, 'reset installs the new run');
    assertEqual(loop.acc, 0, 'reset clears the accumulator');
    loop.acc = 100;
    E.AGRunLoop.advance_steps(loop, 100, true, function() {});
    assertEqual(loop.acc, 0, 'placing state clears interpolation');
    assertEqual(E.AGRunLoop.progress(loop), 0, 'placing progress is zero');
});
