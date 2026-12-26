export function createInput({
    get_canvas, get_frame, to_frame, performance: performanceImpl, date_now: dateNowImpl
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

    return { event_time: event_time, fb_coords: fb_coords, fcoords: fcoords };
}
