import { AGLayout } from './layout.mjs';

export function createInput({
    get_canvas, get_frame, to_frame, pick_widget, point_in_rect,
    performance: performanceImpl, date_now: dateNowImpl
} = {}) {
    // Gesture timing must stay on one clock: event.timeStamp shares its time
    // origin with performance.now() in modern browsers, but not with
    // Date.now() — mixing them corrupts drag velocity windows.
    function event_time(e) {
        if (e && typeof e.timeStamp === 'number' && e.timeStamp > 0) { return e.timeStamp; }
        var clock = performanceImpl === undefined ? globalThis.performance : performanceImpl;
        if (clock && typeof clock.now === 'function') { return clock.now(); }
        return typeof dateNowImpl === 'function' ? dateNowImpl() : Date.now();
    }

    function fb_coords(clientX, clientY) {
        var r = get_canvas().getBoundingClientRect();
        return { x: clientX - r.left, y: clientY - r.top };
    }

    // Same point in UI-frame coordinates: the space widgets, layouts and
    // scroll viewports are expressed in (the UI draw is translated by the
    // frame origin). Canvas-space users (the game world) keep fb_coords.
    function fcoords(clientX, clientY) {
        return to_frame(fb_coords(clientX, clientY), get_frame());
    }

    // One getBoundingClientRect read per pick: canvas space for the world
    // gate, frame space (to_frame) for the widget hit-test. The widget policy
    // itself stays pure and pinned in AGLayout.pick_widget. The world gate
    // checks BOTH axes so pointer capture cannot place a cell outside the
    // canvas horizontally.
    function pick(clientX, clientY, state) {
        var p = fb_coords(clientX, clientY);
        var fp = to_frame(p, get_frame());
        var layout = state.current_layout();
        var viewport = layout && layout.viewportH !== undefined
            ? { y: layout.viewportTop, h: layout.viewportH } : null;
        var w = pick_widget(state.current_list(), fp, viewport, state.scrollable_widget);
        if (w) { return { type: 'ui', action: w.action, widget: w }; }
        if (!state.modal && state.screen === 'game' && state.run) {
            var L = state.renderer.uiLayout;
            if (!point_in_rect(p, { x: L.worldX, y: L.worldY, w: L.worldW, h: L.worldH })) {
                return null;
            }
            var c = state.renderer.pick(clientX, clientY);
            if (c) { return { type: 'cell', x: c.x, y: c.y }; }
        }
        return null;
    }

    // Board zoom wheel accumulation (game screen, SPEC §4.6): normalized
    // pixel deltas accumulate until one detent step completes, so trackpad
    // trickles and mouse notches both feel like steps. The remainder resets
    // whenever the wheel is handled anywhere else (modal, menus, other
    // screens, outside the world viewport), on blocked input, and on any
    // pointer/key press (reset_wheel_zoom, wired in app.mjs) so a stale
    // fraction never fires a step on the next game entry. Each step moves
    // one detent (camera.mjs step_board_zoom_detent) — integers plus the
    // range bounds.
    var wheel_zoom_accum = 0;
    var WHEEL_ZOOM_STEP_PX = 100;

    function reset_wheel_zoom() { wheel_zoom_accum = 0; }

    // One delta normalization for every wheel consumer (SPEC §4.3):
    // line-based deltas are multiplied by 16 px, page-based deltas by the
    // viewport height.
    function wheel_delta(e, pageH) {
        var d = e.deltaY;
        if (e.deltaMode === 1) { d *= 16; }
        else if (e.deltaMode === 2) { d *= pageH; }
        return d;
    }

    function wheel(e, state) {
        if (state.input_blocked()) { wheel_zoom_accum = 0; return; }
        if (state.modal) {
            wheel_zoom_accum = 0;
            // Scrollable modal content (release notes): the wheel scrolls the
            // content region when the pointer is over it. Modals whose
            // content fits, and wheel events outside the region, stay inert.
            var m = state.modal;
            if (!m.maxScroll || m.maxScroll <= 0 || !state.scroll_modal_by) { return; }
            var fp = fcoords(e.clientX, e.clientY);
            if (!AGLayout.modal_content_hit(m, fp.x, fp.y)) { return; }
            e.preventDefault();
            state.scroll_modal_by(wheel_delta(e, m.contentViewportH));
            return;
        }
        if (state.screen === 'game' && state.renderer) {
            // Board zoom: the wheel over the world viewport zooms out/in in
            // discrete steps anchored at the cursor (wheel down = out).
            // Over the HUD bar or outside the world viewport it stays inert.
            var p = fb_coords(e.clientX, e.clientY);
            var L = state.renderer.uiLayout;
            if (!point_in_rect(p, { x: L.worldX, y: L.worldY, w: L.worldW, h: L.worldH })) {
                wheel_zoom_accum = 0;
                return;
            }
            e.preventDefault();
            wheel_zoom_accum += wheel_delta(e, L.worldH);
            while (wheel_zoom_accum >= WHEEL_ZOOM_STEP_PX) {
                wheel_zoom_accum -= WHEEL_ZOOM_STEP_PX;
                state.renderer.step_board_zoom_detent(-1, p.x, p.y);
            }
            while (wheel_zoom_accum <= -WHEEL_ZOOM_STEP_PX) {
                wheel_zoom_accum += WHEEL_ZOOM_STEP_PX;
                state.renderer.step_board_zoom_detent(1, p.x, p.y);
            }
            return;
        }
        wheel_zoom_accum = 0;
        if (state.screen === 'intro') { return; }
        var layout = state.current_layout();
        if (!layout || layout.maxScroll === undefined || layout.maxScroll <= 0) { return; }
        var fp2 = fcoords(e.clientX, e.clientY);
        if (fp2.y < layout.viewportTop || fp2.y >= layout.viewportTop + layout.viewportH) { return; }
        e.preventDefault();
        state.set_scroll_target(state.screen, state.scroll_target() + wheel_delta(e, layout.viewportH), false);
    }

    return {
        event_time: event_time,
        fb_coords: fb_coords,
        fcoords: fcoords,
        pick: pick,
        wheel: wheel,
        reset_wheel_zoom: reset_wheel_zoom
    };
}
