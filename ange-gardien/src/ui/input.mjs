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

    function wheel(e, state) {
        if (state.input_blocked()) { return; }
        if (state.modal) {
            // Scrollable modal content (release notes): the wheel scrolls the
            // content region when the pointer is over it. Modals whose
            // content fits, and wheel events outside the region, stay inert.
            var m = state.modal;
            if (!m.maxScroll || m.maxScroll <= 0 || !state.scroll_modal_by) { return; }
            var fp = fcoords(e.clientX, e.clientY);
            if (fp.x < m.x || fp.x >= m.x + m.w ||
                fp.y < m.contentTop || fp.y >= m.contentTop + m.contentViewportH) { return; }
            e.preventDefault();
            var delta = e.deltaY;
            if (e.deltaMode === 1) { delta *= 16; }
            else if (e.deltaMode === 2) { delta *= m.contentViewportH; }
            state.scroll_modal_by(delta);
            return;
        }
        if (state.screen === 'game' || state.screen === 'intro') { return; }
        var layout = state.current_layout();
        if (!layout || layout.maxScroll === undefined || layout.maxScroll <= 0) { return; }
        var fp = fcoords(e.clientX, e.clientY);
        if (fp.y < layout.viewportTop || fp.y >= layout.viewportTop + layout.viewportH) { return; }
        e.preventDefault();
        var delta = e.deltaY;
        if (e.deltaMode === 1) { delta *= 16; }
        else if (e.deltaMode === 2) { delta *= layout.viewportH; }
        state.set_scroll_target(state.screen, state.scroll_target() + delta, false);
    }

    return {
        event_time: event_time,
        fb_coords: fb_coords,
        fcoords: fcoords,
        pick: pick,
        wheel: wheel
    };
}
