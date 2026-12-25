
var AGGestures = (function() {
    var SCROLL_LERP = 0.25;
    var SCROLL_EPSILON = 0.5;
    var RUBBER_BAND_FACTOR = 0.35;
    var FLING_MIN_VELOCITY = 0.3;
    var FLING_STOP_VELOCITY = 0.02;
    var FLING_DECAY = 0.95;
    // Hard velocity damping applied while a fling pushes into an edge, so the
    // over-scroll bounce stays short before the spring-back.
    var FLING_EDGE_DAMPING = 0.5;
    var DRAG_VELOCITY_WINDOW_MS = 100;

    // Incremental rubber-band resistance for inertial motion: a step that
    // crosses an edge, or pushes further out while already past it, is damped
    // by the factor; steps back toward the content are unresisted. Unlike
    // applying rubber_band() to the absolute position, this stays continuous
    // when the motion starts from an already over-scrolled position (no
    // double-damping jump). A locked axis (max <= min) never moves.
    function resist_step(current, step, min, max, factor) {
        if (max <= min) { return current; }
        var next = current + step;
        if (step > 0) {
            if (current >= max) { return current + step * factor; }
            if (next > max) { return max + (next - max) * factor; }
        } else if (step < 0) {
            if (current <= min) { return current + step * factor; }
            if (next < min) { return min + (next - min) * factor; }
        }
        return next;
    }

    function create_scroll(names) {
        var offsets = {};
        var targets = {};
        var mode = 'idle';
        var active = null;
        var start_offset = 0;
        var start_y = 0;
        var last_y = 0;
        var last_t = 0;
        var drag_velocity = 0;
        var fling_velocity = 0;

        names.forEach(function(name) {
            offsets[name] = 0;
            targets[name] = 0;
        });

        function offset(name) { return offsets[name] || 0; }
        function target(name) { return targets[name] || 0; }
        function get_mode() { return mode; }
        function is_dragging(name) { return mode === 'dragging' && active === name; }

        function reset_motion() {
            mode = 'idle';
            active = null;
            drag_velocity = 0;
            fling_velocity = 0;
        }

        function cancel(name, layout) {
            if (mode === 'idle') { return; }
            if (active !== null && offsets[active] !== undefined) {
                var current = offset(active);
                if (active === name && layout && layout.maxScroll !== undefined) {
                    current = AGLayout.clamp_offset(layout, current);
                }
                offsets[active] = current;
                targets[active] = current;
            }
            reset_motion();
        }

        function reset(name) {
            if (offsets[name] === undefined) { return; }
            if (active === name) { reset_motion(); }
            offsets[name] = 0;
            targets[name] = 0;
        }

        function set_target(name, layout, value, immediate, reduced) {
            if (targets[name] === undefined) { return; }
            if (mode === 'flinging') { reset_motion(); }
            var clamped = layout && layout.maxScroll !== undefined ?
                AGLayout.clamp_offset(layout, value) : value;
            targets[name] = clamped;
            if (immediate || reduced) { offsets[name] = clamped; }
        }

        function begin_drag(name, pointer_start_y, current_y, time) {
            if (offsets[name] === undefined) { return; }
            reset_motion();
            mode = 'dragging';
            active = name;
            start_offset = offset(name);
            start_y = pointer_start_y;
            last_y = current_y;
            last_t = time;
            targets[name] = start_offset;
        }

        function move_drag(name, layout, current_y, time) {
            if (!is_dragging(name) || !layout || layout.maxScroll === undefined) {
                return offset(name);
            }
            var raw = start_offset - (current_y - start_y);
            var next = AGLayout.rubber_band(raw, layout.maxScroll || 0, RUBBER_BAND_FACTOR);
            offsets[name] = next;
            targets[name] = next;
            var dt = time - last_t;
            if (dt > 0) {
                var instant = (current_y - last_y) / dt;
                drag_velocity = drag_velocity * 0.6 + instant * 0.4;
            }
            last_y = current_y;
            last_t = time;
            return next;
        }

        function end_drag(name, layout, time, allow_fling, reduced) {
            if (!is_dragging(name)) { return mode; }
            var velocity = 0;
            if (allow_fling && !reduced && time - last_t <= DRAG_VELOCITY_WINDOW_MS) {
                velocity = -drag_velocity;
            }
            drag_velocity = 0;
            if (!layout || layout.maxScroll === undefined) {
                reset_motion();
                return mode;
            }
            var current = offset(name);
            var clamped = AGLayout.clamp_offset(layout, current);
            if (Math.abs(velocity) >= FLING_MIN_VELOCITY && layout.maxScroll > 0) {
                // Inertia continues even when the lift happens past an edge:
                // the fling over-scrolls with resistance and springs back.
                mode = 'flinging';
                fling_velocity = velocity;
                targets[name] = current;
            } else if (clamped !== current) {
                mode = 'snapping';
                targets[name] = clamped;
                fling_velocity = 0;
            } else {
                targets[name] = clamped;
                reset_motion();
            }
            return mode;
        }

        function update(name, layout, dt, reduced) {
            if (reduced) {
                Object.keys(targets).forEach(function(key) { offsets[key] = targets[key]; });
                if (mode === 'flinging' || mode === 'snapping') { reset_motion(); }
                return;
            }
            if (mode === 'dragging') { return; }
            if (mode === 'flinging') {
                if (active !== name || !layout || layout.maxScroll === undefined) {
                    reset_motion();
                    return;
                }
                var step = fling_velocity * dt;
                var next = offset(name) + step;
                var banded = resist_step(offset(name), step, 0, layout.maxScroll || 0, RUBBER_BAND_FACTOR);
                offsets[name] = banded;
                targets[name] = banded;
                if (banded !== next) {
                    fling_velocity *= Math.pow(FLING_EDGE_DAMPING, dt / 16.667);
                }
                fling_velocity *= Math.pow(FLING_DECAY, dt / 16.667);
                if (Math.abs(fling_velocity) < FLING_STOP_VELOCITY) {
                    fling_velocity = 0;
                    var stopped = AGLayout.clamp_offset(layout, offset(name));
                    if (stopped !== offset(name)) {
                        // Stopped past an edge: spring back instead of freezing.
                        mode = 'snapping';
                        targets[name] = stopped;
                    } else {
                        reset_motion();
                    }
                }
            }
            if (targets[name] === undefined) { return; }
            var current = offset(name);
            var destination = target(name);
            var diff = destination - current;
            if (Math.abs(diff) < SCROLL_EPSILON) {
                offsets[name] = destination;
                if (mode === 'snapping') { reset_motion(); }
                return;
            }
            var factor = 1 - Math.pow(1 - SCROLL_LERP, dt / 16.667);
            offsets[name] = current + diff * factor;
        }

        function clamp(name, layout) {
            if (!layout || layout.maxScroll === undefined) { return 0; }
            // Dragging, snapping and flinging own the offset — a fling may
            // legitimately over-scroll past the edges before springing back.
            if ((mode === 'dragging' || mode === 'snapping' || mode === 'flinging') && active === name) {
                return offset(name);
            }
            var current = AGLayout.clamp_offset(layout, offset(name));
            offsets[name] = current;
            targets[name] = AGLayout.clamp_offset(layout, target(name));
            return current;
        }

        function reveal(name, layout, rect, rect_offset) {
            var destination = target(name);
            var target_rect = {
                x: rect.x,
                y: rect.y + rect_offset - destination,
                w: rect.w,
                h: rect.h
            };
            return AGLayout.reveal(layout, destination, target_rect);
        }

        return {
            offset: offset,
            target: target,
            mode: get_mode,
            is_dragging: is_dragging,
            cancel: cancel,
            reset: reset,
            set_target: set_target,
            begin_drag: begin_drag,
            move_drag: move_drag,
            end_drag: end_drag,
            update: update,
            clamp: clamp,
            reveal: reveal
        };
    }

    // Release velocity is estimated from a short history of pointer samples
    // over a trailing window instead of a per-event EMA: mobile browsers
    // coalesce pointermove delivery (often aligned to animation frames), so
    // the last event before a lift can be stale or unrepresentative, which
    // made flings start unreliably on touch screens.
    var PAN_SAMPLE_MAX_AGE_MS = 400;
    var PAN_SAMPLE_MIN_SPAN_MS = 8;

    function create_pan() {
        var mode = 'idle';
        var start_cam_x = 0;
        var start_cam_y = 0;
        var pointer_start_x = 0;
        var pointer_start_y = 0;
        var samples = [];
        var fling_vx = 0;
        var fling_vy = 0;

        function get_mode() { return mode; }
        function is_dragging() { return mode === 'dragging'; }

        function reset() {
            mode = 'idle';
            start_cam_x = 0;
            start_cam_y = 0;
            pointer_start_x = 0;
            pointer_start_y = 0;
            samples = [];
            fling_vx = 0;
            fling_vy = 0;
        }

        function push_sample(x, y, time) {
            var last = samples.length ? samples[samples.length - 1] : null;
            // Duplicate or out-of-order timestamps (synthetic hover re-fires,
            // coalesced events) carry no new motion information.
            if (last && time <= last.t) { return; }
            samples.push({ t: time, x: x, y: y });
            var cutoff = time - PAN_SAMPLE_MAX_AGE_MS;
            while (samples.length > 2 && samples[0].t < cutoff) { samples.shift(); }
        }

        function start(camera, pointer_start_x_value, pointer_start_y_value,
                current_x, current_y, time) {
            reset();
            mode = 'dragging';
            start_cam_x = camera.x;
            start_cam_y = camera.y;
            pointer_start_x = pointer_start_x_value;
            pointer_start_y = pointer_start_y_value;
            push_sample(current_x, current_y, time);
        }

        function move(camera, bounds, zoom, current_x, current_y, time) {
            if (mode !== 'dragging') { return; }
            var total_dx = current_x - pointer_start_x;
            var total_dy = current_y - pointer_start_y;
            var raw_x = start_cam_x - total_dx / zoom;
            var raw_y = start_cam_y - total_dy / zoom;
            camera.x = camera.targetX = bounds.minX + AGLayout.rubber_band(
                raw_x - bounds.minX, bounds.maxX - bounds.minX, RUBBER_BAND_FACTOR);
            camera.y = camera.targetY = bounds.minY + AGLayout.rubber_band(
                raw_y - bounds.minY, bounds.maxY - bounds.minY, RUBBER_BAND_FACTOR);
            push_sample(current_x, current_y, time);
        }

        // Average pointer velocity over the trailing DRAG_VELOCITY_WINDOW_MS
        // before the lift. Samples outside the window (stale motion, or
        // future-dated timestamps from clock skew) do not count, so a finger
        // held still before lifting still produces no fling.
        function release_velocity(time) {
            var oldest = null;
            var newest = null;
            for (var i = 0; i < samples.length; i++) {
                var s = samples[i];
                if (s.t > time || s.t < time - DRAG_VELOCITY_WINDOW_MS) { continue; }
                if (!oldest) { oldest = s; }
                newest = s;
            }
            if (!oldest || oldest === newest) { return { x: 0, y: 0 }; }
            var span = newest.t - oldest.t;
            if (span < PAN_SAMPLE_MIN_SPAN_MS) { return { x: 0, y: 0 }; }
            return { x: (newest.x - oldest.x) / span, y: (newest.y - oldest.y) / span };
        }

        function end(camera, bounds, time, allow_fling, reduced) {
            if (mode !== 'dragging') { return mode; }
            var fx = 0;
            var fy = 0;
            if (allow_fling && !reduced) {
                var v = release_velocity(time);
                fx = -v.x;
                fy = -v.y;
            }
            var clamped_x = Math.max(bounds.minX, Math.min(bounds.maxX, camera.x));
            var clamped_y = Math.max(bounds.minY, Math.min(bounds.maxY, camera.y));
            var overscrolled = clamped_x !== camera.x || clamped_y !== camera.y;
            var fling = camera.mode === 'manual' &&
                (Math.abs(fx) >= FLING_MIN_VELOCITY || Math.abs(fy) >= FLING_MIN_VELOCITY);
            if (fling) {
                // Inertia continues even when the lift happens past an edge:
                // the fling over-scrolls with resistance (or glides back in)
                // and springs back to the bounds when it stops.
                mode = 'flinging';
                fling_vx = fx;
                fling_vy = fy;
                camera.targetX = camera.x;
                camera.targetY = camera.y;
            } else if (overscrolled) {
                fling_vx = 0;
                fling_vy = 0;
                if (reduced) {
                    reset();
                } else {
                    mode = 'snapping';
                    camera.targetX = clamped_x;
                    camera.targetY = clamped_y;
                }
            } else {
                reset();
            }
            return mode;
        }

        function update_fling(camera, bounds, zoom, dt) {
            if (mode !== 'flinging') { return; }
            var step_x = fling_vx / zoom * dt;
            var step_y = fling_vy / zoom * dt;
            var next_x = camera.x + step_x;
            var next_y = camera.y + step_y;
            // Over-scroll past the bounds with rubber-band resistance instead
            // of dead-stopping; velocity is damped hard while pushing into an
            // edge so the bounce stays short.
            var banded_x = resist_step(camera.x, step_x, bounds.minX, bounds.maxX, RUBBER_BAND_FACTOR);
            var banded_y = resist_step(camera.y, step_y, bounds.minY, bounds.maxY, RUBBER_BAND_FACTOR);
            camera.x = camera.targetX = banded_x;
            camera.y = camera.targetY = banded_y;
            if (banded_x !== next_x) { fling_vx *= Math.pow(FLING_EDGE_DAMPING, dt / 16.667); }
            if (banded_y !== next_y) { fling_vy *= Math.pow(FLING_EDGE_DAMPING, dt / 16.667); }
            var decay = Math.pow(FLING_DECAY, dt / 16.667);
            fling_vx *= decay;
            fling_vy *= decay;
            if (Math.abs(fling_vx) < FLING_STOP_VELOCITY) { fling_vx = 0; }
            if (Math.abs(fling_vy) < FLING_STOP_VELOCITY) { fling_vy = 0; }
            if (fling_vx === 0 && fling_vy === 0) {
                var clamped_x = Math.max(bounds.minX, Math.min(bounds.maxX, camera.x));
                var clamped_y = Math.max(bounds.minY, Math.min(bounds.maxY, camera.y));
                if (clamped_x !== camera.x || clamped_y !== camera.y) {
                    // Stopped past an edge: spring back instead of freezing.
                    mode = 'snapping';
                    camera.targetX = clamped_x;
                    camera.targetY = clamped_y;
                } else {
                    reset();
                }
            }
        }

        function finish_snap(camera) {
            if (mode !== 'snapping') { return; }
            if (Math.abs(camera.targetX - camera.x) < SCROLL_EPSILON &&
                    Math.abs(camera.targetY - camera.y) < SCROLL_EPSILON) {
                camera.x = camera.targetX;
                camera.y = camera.targetY;
                reset();
            }
        }

        return {
            mode: get_mode,
            is_dragging: is_dragging,
            cancel: reset,
            start: start,
            move: move,
            end: end,
            update_fling: update_fling,
            finish_snap: finish_snap
        };
    }

    return { create_scroll: create_scroll, create_pan: create_pan };
})();
