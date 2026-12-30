export function createFrameFlow({
    AGRunLoop, run_loop, scroll_gesture,
    AGWidgetFlow, AGMenuScreens, AGOverlayScreens, AGGameScreen,
    AGGuideFlow, AGModalFlow, AGAttemptFlow,
    get_screen, get_run, get_modal, get_renderer,
    announce, update_timer_mirror, request_animation_frame
}) {
    var last_ts = -1;

    function get_last_ts() {
        return last_ts;
    }

    function draw_ui(r, dt) {
        var modal = get_modal();
        if (modal && modal.guide) { AGGuideFlow.ensure_guide_layout(); }
        else if (modal) { AGModalFlow.ensure_modal_layout(); }
        AGWidgetFlow.build_widgets();
        var screen = get_screen();
        if (screen === 'intro') { AGMenuScreens.draw_intro(r); }
        else if (screen === 'levels') { AGMenuScreens.draw_levels(r); }
        else if (screen === 'game') { AGGameScreen.draw_game_chrome(r); }
        else if (screen === 'shop') { AGMenuScreens.draw_shop(r); }
        else if (screen === 'settings') { AGMenuScreens.draw_settings(r); }
        if (get_modal()) { AGOverlayScreens.draw_modal(r); }
    }

    function tick_once(ts) {
        var dt = last_ts < 0 ? 0 : Math.min(ts - last_ts, 100);
        last_ts = ts;
        var renderer = get_renderer();
        var screen = get_screen();
        var run = get_run();
        scroll_gesture.update(screen, AGWidgetFlow.current_layout(), dt, renderer.reduced);
        // Modal content scrolls on the same per-frame update as the screens.
        if (get_modal()) { AGModalFlow.update_scroll(dt, renderer.reduced); }
        var simulation_active = run && screen === 'game' && !renderer.simulation_paused();
        var tick_evs = AGRunLoop.advance_timer(run_loop, dt, simulation_active, function(evs) {
            renderer.apply_events(evs);
        });
        if (tick_evs.some(function(e) { return e.kind === 'auto_launch'; })) {
            renderer.cancel_pan();
            renderer.camera.mode = 'follow';
            announce('Temps écoulé — Toudou se met à courir !');
        }
        renderer.frame(ts, function(frame_dt) {
            AGRunLoop.advance_steps(run_loop, frame_dt, simulation_active, function(evs) {
                renderer.apply_events(evs);
            });
            renderer.move_progress = AGRunLoop.progress(run_loop);
        });
        AGAttemptFlow.on_state_change();
        AGGuideFlow.open_next_guide();
        AGAttemptFlow.open_pending_win(ts);
        if (update_timer_mirror) { update_timer_mirror(); }
    }

    function loop(ts) {
        request_animation_frame(loop);
        tick_once(ts);
    }

    return {
        get_last_ts: get_last_ts,
        draw_ui: draw_ui,
        tick_once: tick_once,
        loop: loop
    };
}
