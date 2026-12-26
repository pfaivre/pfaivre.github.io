import { AGLayout } from './layout.mjs';


const AGGestures = (function() {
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
    // Sample history is kept for twice the velocity window: enough for
    // release() to walk back and find a pair spanning SAMPLE_MIN_SPAN_MS.
    var SAMPLE_MAX_AGE_MS = 2 * DRAG_VELOCITY_WINDOW_MS;
    var SAMPLE_MIN_SPAN_MS = 8;

    // One fling step on a single axis: advance the position with rubber-band
    // resistance at the edges (AGLayout.resist_step), damp the velocity hard
    // while pushing into an edge, apply the regular decay, and zero the
    // velocity below the stop threshold. Shared by the scroll lists and the
    // game-board pan so both fling identically.
    function step_fling_axis(pos, velocity, min, max, dt, zoom) {
        var step = velocity / zoom * dt;
        var r = AGLayout.resist_step(pos, step, min, max, RUBBER_BAND_FACTOR);
        var v = velocity;
        if (r.resisted) { v *= Math.pow(FLING_EDGE_DAMPING, dt / 16.667); }
        v *= Math.pow(FLING_DECAY, dt / 16.667);
        if (Math.abs(v) < FLING_STOP_VELOCITY) { v = 0; }
        return { pos: r.value, velocity: v };
    }

    // Release-velocity tracker shared by the scroll lists and the pan.
    // Mobile browsers coalesce pointermove delivery (often aligned to
    // animation frames), so a per-event EMA sampled at the last pointermove
    // is frequently stale or unrepresentative, which made flings start
    // unreliably on touch screens. Instead, a short history of pointer
    // samples is kept and the release velocity is estimated from the most
    // recent motion segment of sufficient duration inside a trailing window.
    function create_velocity_tracker() {
        var samples = [];

        function reset() { samples = []; }

        function push(x, y, time) {
            var last = samples.length ? samples[samples.length - 1] : null;
            // Duplicate or out-of-order timestamps (synthetic hover re-fires,
            // coalesced events) carry no new motion information.
            if (last && time <= last.t) { return; }
            samples.push({ t: time, x: x, y: y });
            var cutoff = time - SAMPLE_MAX_AGE_MS;
            while (samples.length > 2 && samples[0].t < cutoff) { samples.shift(); }
        }

        // Velocity of the most recent segment spanning at least
        // SAMPLE_MIN_SPAN_MS inside the trailing DRAG_VELOCITY_WINDOW_MS
        // before the lift. Samples outside the window (stale motion, or
        // future-dated timestamps from clock skew) do not count, so a finger
        // held still before lifting still produces no fling. Unlike a
        // net-displacement average over the whole window, following the most
        // recent segment means a direction reversal inside the window flings
        // along the finger's final direction, not the net displacement.
        function release(time) {
            var windowStart = time - DRAG_VELOCITY_WINDOW_MS;
            var newestIdx = -1;
            for (var i = samples.length - 1; i >= 0; i--) {
                if (samples[i].t > time) { continue; }
                if (samples[i].t < windowStart) { break; }
                newestIdx = i;
                break;
            }
            if (newestIdx < 0) { return { x: 0, y: 0 }; }
            var newest = samples[newestIdx];
            for (var j = newestIdx - 1; j >= 0; j--) {
                var s = samples[j];
                if (s.t < windowStart) { break; }
                var span = newest.t - s.t;
                if (span >= SAMPLE_MIN_SPAN_MS) {
                    return { x: (newest.x - s.x) / span, y: (newest.y - s.y) / span };
                }
            }
            return { x: 0, y: 0 };
        }

        return { reset: reset, push: push, release: release };
    }

    function create_scroll(names) {
        var offsets = {};
        var targets = {};
        var mode = 'idle';
        var active = null;
        var start_offset = 0;
        var start_y = 0;
        var fling_velocity = 0;
        var tracker = create_velocity_tracker();

        names.forEach(function(name) {
            offsets[name] = 0;
            targets[name] = 0;
        });

        function offset(name) { return offsets[name] || 0; }
        function target(name) { return targets[name] || 0; }
        function get_mode() { return mode; }
        function is_dragging(name) { return mode === 'dragging' && active === name; }
        // Whether the gesture currently owns the named offset (dragging,
        // snapping or flinging): callers must not clamp an owned offset,
        // which may legitimately be over-scrolled before springing back.
        function owns_position(name) {
            return (mode === 'dragging' || mode === 'snapping' || mode === 'flinging') &&
                active === name;
        }

        function reset_motion() {
            mode = 'idle';
            active = null;
            fling_velocity = 0;
            tracker.reset();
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
            if (mode === 'flinging') {
                // Cancelling a fling that over-scrolled: clamp the offset now
                // so the next draw-path clamp does not snap it in one frame.
                reset_motion();
                if (layout && layout.maxScroll !== undefined) {
                    offsets[name] = AGLayout.clamp_offset(layout, offsets[name]);
                }
            }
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
            targets[name] = start_offset;
            tracker.push(0, current_y, time);
        }

        function move_drag(name, layout, current_y, time) {
            if (!is_dragging(name) || !layout || layout.maxScroll === undefined) {
                return offset(name);
            }
            var raw = start_offset - (current_y - start_y);
            var next = AGLayout.rubber_band(raw, layout.maxScroll || 0, RUBBER_BAND_FACTOR);
            offsets[name] = next;
            targets[name] = next;
            tracker.push(0, current_y, time);
            return next;
        }

        function end_drag(name, layout, time, allow_fling, reduced) {
            if (!is_dragging(name)) { return mode; }
            var velocity = 0;
            if (allow_fling && !reduced) {
                velocity = -tracker.release(time).y;
            }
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
                if (mode === 'flinging' || mode === 'snapping') {
                    // Clamp any over-scroll before going idle so the offset
                    // never rests past an edge under reduced motion.
                    if (layout && layout.maxScroll !== undefined) {
                        Object.keys(offsets).forEach(function(key) {
                            offsets[key] = AGLayout.clamp_offset(layout, offsets[key]);
                            targets[key] = offsets[key];
                        });
                    }
                    reset_motion();
                }
                return;
            }
            if (mode === 'dragging') { return; }
            if (mode === 'flinging') {
                if (active !== name || !layout || layout.maxScroll === undefined) {
                    reset_motion();
                    return;
                }
                var r = step_fling_axis(offset(name), fling_velocity,
                    0, layout.maxScroll || 0, dt, 1);
                offsets[name] = r.pos;
                targets[name] = r.pos;
                fling_velocity = r.velocity;
                if (fling_velocity === 0) {
                    var stopped = AGLayout.clamp_offset(layout, offset(name));
                    if (stopped !== offset(name)) {
                        // Stopped past an edge: spring back instead of freezing.
                        mode = 'snapping';
                        targets[name] = stopped;
                    } else {
                        reset_motion();
                        return;
                    }
                }
                if (mode === 'flinging') { return; }
                // mode === 'snapping': fall through to start the spring-back.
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
            if (owns_position(name)) { return offset(name); }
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
            owns_position: owns_position,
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

    function create_pan() {
        var mode = 'idle';
        var start_cam_x = 0;
        var start_cam_y = 0;
        var pointer_start_x = 0;
        var pointer_start_y = 0;
        var fling_vx = 0;
        var fling_vy = 0;
        var tracker = create_velocity_tracker();

        function get_mode() { return mode; }
        function is_dragging() { return mode === 'dragging'; }
        function owns_position() {
            return mode === 'dragging' || mode === 'snapping' || mode === 'flinging';
        }

        function reset() {
            mode = 'idle';
            start_cam_x = 0;
            start_cam_y = 0;
            pointer_start_x = 0;
            pointer_start_y = 0;
            fling_vx = 0;
            fling_vy = 0;
            tracker.reset();
        }

        function start(camera, pointer_start_x_value, pointer_start_y_value,
                current_x, current_y, time) {
            reset();
            mode = 'dragging';
            start_cam_x = camera.x;
            start_cam_y = camera.y;
            pointer_start_x = pointer_start_x_value;
            pointer_start_y = pointer_start_y_value;
            tracker.push(current_x, current_y, time);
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
            tracker.push(current_x, current_y, time);
        }

        function end(camera, bounds, time, allow_fling, reduced) {
            if (mode !== 'dragging') { return mode; }
            var fx = 0;
            var fy = 0;
            if (allow_fling && !reduced) {
                var v = tracker.release(time);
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
            var rx = step_fling_axis(camera.x, fling_vx, bounds.minX, bounds.maxX, dt, zoom);
            var ry = step_fling_axis(camera.y, fling_vy, bounds.minY, bounds.maxY, dt, zoom);
            camera.x = camera.targetX = rx.pos;
            camera.y = camera.targetY = ry.pos;
            fling_vx = rx.velocity;
            fling_vy = ry.velocity;
            if (fling_vx === 0 && fling_vy === 0) {
                var cx = Math.max(bounds.minX, Math.min(bounds.maxX, camera.x));
                var cy = Math.max(bounds.minY, Math.min(bounds.maxY, camera.y));
                if (cx !== camera.x || cy !== camera.y) {
                    // Stopped past an edge: spring back instead of freezing.
                    mode = 'snapping';
                    camera.targetX = cx;
                    camera.targetY = cy;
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

        // Per-frame pan update: cancel the gesture when interaction is no
        // longer allowed (wrong screen, follow mode, reduced motion mid-fling
        // or mid-snap), then advance the fling. Returns 'cancelled' when the
        // guard triggered so the caller can clamp the camera, otherwise the
        // current mode. Owns the mode vocabulary so the renderer never
        // branches on gesture state names.
        function update(camera, bounds, zoom, dt, reduced, active) {
            if (mode !== 'idle' && (!active || (reduced && mode !== 'dragging'))) {
                reset();
                return 'cancelled';
            }
            if (mode === 'flinging') {
                update_fling(camera, bounds, zoom, dt);
            }
            return mode;
        }

        return {
            mode: get_mode,
            is_dragging: is_dragging,
            owns_position: owns_position,
            cancel: reset,
            start: start,
            move: move,
            end: end,
            update: update,
            update_fling: update_fling,
            finish_snap: finish_snap
        };
    }

    return { create_scroll: create_scroll, create_pan: create_pan };
})();

export { AGGestures };
export default AGGestures;
