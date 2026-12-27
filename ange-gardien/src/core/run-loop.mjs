export const SIM_STEP_MS = 220;

export function createRunLoop({ step_run, tick_timer }) {
    function create(run) {
        return { run: run || null, acc: 0 };
    }

    function reset(loop, run) {
        loop.run = run || null;
        loop.acc = 0;
    }

    function advance_timer(loop, dt, active, emit) {
        if (!active || !loop.run) { return []; }
        var evs = tick_timer(loop.run, dt / 1000);
        if (evs.length && emit) { emit(evs); }
        return evs;
    }

    function advance_steps(loop, dt, active, emit) {
        var run = loop.run;
        if (run && active) {
            var was_running = run.state === 'running';
            if (was_running) {
                loop.acc += dt;
                var guard = 0;
                while (loop.acc >= SIM_STEP_MS && run.state === 'running' && guard++ < 8) {
                    loop.acc -= SIM_STEP_MS;
                    var evs = step_run(run);
                    if (emit) { emit(evs); }
                }
            }
            if (run.state === 'won') {
                if (!was_running) { loop.acc = Math.min(loop.acc + dt, SIM_STEP_MS); }
            } else if (run.state !== 'running') {
                loop.acc = 0;
            }
        } else {
            loop.acc = 0;
        }
        return loop.acc;
    }

    function progress(loop) {
        return Math.max(0, Math.min(1, loop.acc / SIM_STEP_MS));
    }

    return {
        create: create,
        reset: reset,
        advance_timer: advance_timer,
        advance_steps: advance_steps,
        progress: progress
    };
}
