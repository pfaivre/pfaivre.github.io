function frameFlowFixture(options) {
    const opts = options || {};
    const calls = [];
    let screen = opts.screen || 'game';
    let run = opts.run === undefined ? { state: 'placing' } : opts.run;
    let modal = opts.modal === undefined ? null : opts.modal;
    let scheduled = null;
    const renderer = {
        reduced: !!opts.reduced,
        camera: { mode: 'manual' },
        move_progress: null,
        simulation_paused: () => { calls.push(['paused']); return !!opts.paused; },
        apply_events: events => { calls.push(['events', events]); },
        cancel_pan: () => { calls.push(['cancel_pan']); },
        frame: (ts, callback) => {
            calls.push(['frame', ts]);
            callback(opts.frameDt === undefined ? 16 : opts.frameDt);
        }
    };
    const AGRunLoop = {
        advance_timer: (loop, dt, active, apply) => {
            calls.push(['timer', dt, active]);
            const events = opts.timerEvents || [];
            if (events.length) { apply(events); }
            return events;
        },
        advance_steps: (loop, dt, active, apply) => {
            calls.push(['steps', dt, active]);
            if (opts.stepEvents) { apply(opts.stepEvents); }
        },
        progress: () => { calls.push(['progress']); return 0.25; }
    };
    const scroll = {
        update: (currentScreen, layout, dt, reduced) => {
            calls.push(['scroll', currentScreen, layout.kind, dt, reduced]);
        }
    };
    const AGWidgetFlow = {
        current_layout: () => { calls.push(['layout']); return { kind: 'layout' }; },
        build_widgets: () => { calls.push(['build']); }
    };
    const AGMenuScreens = {
        draw_intro: r => { calls.push(['draw_intro', r]); },
        draw_levels: r => { calls.push(['draw_levels', r]); },
        draw_shop: r => { calls.push(['draw_shop', r]); },
        draw_settings: r => { calls.push(['draw_settings', r]); }
    };
    const AGOverlayScreens = { draw_modal: r => { calls.push(['draw_modal', r]); } };
    const AGGameScreen = { draw_game_chrome: r => { calls.push(['draw_game', r]); } };
    const AGGuideFlow = {
        ensure_guide_layout: () => { calls.push(['ensure_guide']); },
        open_next_guide: () => { calls.push(['open_guide']); }
    };
    const AGModalFlow = {
        ensure_modal_layout: () => { calls.push(['ensure_modal']); },
        update_scroll: (dt, reduced) => { calls.push(['modal_scroll', dt, reduced]); }
    };
    const AGAttemptFlow = {
        on_state_change: () => { calls.push(['state_change']); },
        open_pending_win: ts => { calls.push(['pending_win', ts]); }
    };
    const api = E.createFrameFlow({
        AGRunLoop, run_loop: {}, scroll_gesture: scroll,
        AGWidgetFlow, AGMenuScreens, AGOverlayScreens, AGGameScreen,
        AGGuideFlow, AGModalFlow, AGAttemptFlow,
        get_screen: () => screen,
        get_run: () => run,
        get_modal: () => modal,
        get_renderer: () => renderer,
        announce: message => { calls.push(['announce', message]); },
        update_timer_mirror: () => { calls.push(['timer_mirror']); },
        request_animation_frame: callback => { calls.push(['request']); scheduled = callback; }
    });
    return {
        api, calls, renderer,
        getScheduled: () => scheduled,
        setScreen: value => { screen = value; },
        setRun: value => { run = value; },
        setModal: value => { modal = value; }
    };
}

function frameFlowCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

test('frame flow: draw dispatch preserves screen order, guide layout, widgets, and modal overlay', () => {
    const cases = [
        ['intro', 'draw_intro'], ['levels', 'draw_levels'], ['game', 'draw_game'],
        ['shop', 'draw_shop'], ['settings', 'draw_settings']
    ];
    cases.forEach(([screen, expected]) => {
        const f = frameFlowFixture({ screen });
        const r = { screen };
        f.api.draw_ui(r, 0);
        assertDeepEqual(f.calls, [['build'], [expected, r]]);
    });
    const guide = frameFlowFixture({ modal: { guide: true } });
    const r = {};
    guide.api.draw_ui(r, 0);
    assertDeepEqual(guide.calls, [
        ['ensure_guide'], ['build'], ['draw_game', r], ['draw_modal', r]
    ]);
    const generic = frameFlowFixture({ modal: { guide: false } });
    generic.api.draw_ui(r, 0);
    assertDeepEqual(generic.calls, [
        ['ensure_modal'], ['build'], ['draw_game', r], ['draw_modal', r]
    ]);
});

test('frame flow: ticks preserve timestamp clamping, event order, progress, and auto-launch', () => {
    const f = frameFlowFixture({ stepEvents: [{ kind: 'move' }] });
    f.api.tick_once(1000);
    assertEqual(f.api.get_last_ts(), 1000);
    assertDeepEqual(f.calls.slice(0, 8), [
        ['layout'], ['scroll', 'game', 'layout', 0, false], ['paused'],
        ['timer', 0, true], ['frame', 1000], ['steps', 16, true],
        ['events', [{ kind: 'move' }]], ['progress']
    ]);
    assertDeepEqual(f.calls.slice(8), [
        ['state_change'], ['open_guide'], ['pending_win', 1000], ['timer_mirror']
    ]);
    assertEqual(f.renderer.move_progress, 0.25);
    f.calls.length = 0;
    f.api.tick_once(1050);
    f.api.tick_once(1200);
    assertDeepEqual(frameFlowCalls(f.calls, 'timer').map(call => call[1]), [50, 100]);
    assertEqual(f.api.get_last_ts(), 1200);
    const auto = frameFlowFixture({ timerEvents: [{ kind: 'auto_launch' }] });
    auto.api.tick_once(10);
    assertDeepEqual(auto.calls.slice(0, 7), [
        ['layout'], ['scroll', 'game', 'layout', 0, false], ['paused'],
        ['timer', 0, true], ['events', [{ kind: 'auto_launch' }]],
        ['cancel_pan'], ['announce', 'Temps écoulé — Toudou se met à courir !']
    ]);
    assertEqual(auto.renderer.camera.mode, 'follow');
});

test('frame flow: ticks delegate the timer mirror refresh after state processing', () => {
    const f = frameFlowFixture({});
    f.api.tick_once(1000);
    assertDeepEqual(f.calls.slice(-2), [['pending_win', 1000], ['timer_mirror']]);
});

test('frame flow: simulation gates and loop scheduling preserve active-state and request order', () => {
    const level = frameFlowFixture({ screen: 'levels' });
    level.api.tick_once(1);
    assertDeepEqual(frameFlowCalls(level.calls, 'timer')[0], ['timer', 0, false]);
    const idle = frameFlowFixture({ run: null });
    idle.api.tick_once(1);
    assertDeepEqual(frameFlowCalls(idle.calls, 'timer')[0], ['timer', 0, null]);
    const paused = frameFlowFixture({ paused: true });
    paused.api.tick_once(1);
    assertDeepEqual(frameFlowCalls(paused.calls, 'timer')[0], ['timer', 0, false]);
    const loop = frameFlowFixture({});
    loop.api.loop(50);
    assertEqual(loop.calls[0][0], 'request');
    assertEqual(loop.getScheduled(), loop.api.loop);
    assertEqual(loop.api.get_last_ts(), 50);
    assertDeepEqual(loop.calls.slice(-2), [['pending_win', 50], ['timer_mirror']]);
});

test('frame flow: ticks update the modal scroll only while a modal is open', () => {
    const closed = frameFlowFixture({});
    closed.api.tick_once(1000);
    assertEqual(frameFlowCalls(closed.calls, 'modal_scroll').length, 0);
    const open = frameFlowFixture({ modal: { guide: false } });
    open.api.tick_once(1000);
    assertDeepEqual(frameFlowCalls(open.calls, 'modal_scroll'), [['modal_scroll', 0, false]]);
    open.api.tick_once(1016);
    assertDeepEqual(frameFlowCalls(open.calls, 'modal_scroll'),
        [['modal_scroll', 0, false], ['modal_scroll', 16, false]]);
});

test('frame flow: app, attempt timestamp adapter, loaders, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    const frame = read_src('src/ui/frame-flow.mjs');
    const debug = read_src('src/ui/debug-flow.mjs');
    assertTrue(app.includes("import { createFrameFlow } from './frame-flow.mjs';"));
    assertTrue(app.includes('var AGFrameFlow = createFrameFlow({'));
    assertTrue(app.includes('get_last_ts: function() { return AGFrameFlow.get_last_ts(); }'));
    assertTrue(app.includes('renderer.ui_draw = AGFrameFlow.draw_ui'));
    assertTrue(app.includes('requestAnimationFrame(AGFrameFlow.loop)'));
    assertTrue(debug.includes('frame: AGFrameFlow.tick_once'));
    assertTrue(frame.includes('AGAttemptFlow.on_state_change()'));
    assertTrue(frame.includes('AGGuideFlow.open_next_guide()'));
    assertTrue(frame.includes('AGAttemptFlow.open_pending_win(ts)'));
    assertTrue(frame.includes('update_timer_mirror();'));
    assertTrue(!frame.includes('if (update_timer_mirror)'),
        'the timer mirror refresh is a required dependency, not an optional guard');
    ['draw_ui', 'tick_once', 'loop'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    assertTrue(!app.includes('var last_ts'));
    const index = read_src('index.html');
    const actions = index.indexOf('src="src/ui/game-actions.mjs"');
    const flow = index.indexOf('src="src/ui/frame-flow.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(actions >= 0 && flow > actions && entry > flow);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/frame-flow.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/game-actions.mjs'") < sw.indexOf("'./src/ui/frame-flow.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/frame-flow.mjs'") < sw.indexOf("'./src/ui/app.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/frame-flow.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/frame-flow.mjs`'));
});
