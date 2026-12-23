
var AGGestures = (function() {
    var SCROLL_LERP = 0.25;
    var SCROLL_EPSILON = 0.5;
    var RUBBER_BAND_FACTOR = 0.35;
    var FLING_MIN_VELOCITY = 0.3;
    var FLING_STOP_VELOCITY = 0.02;
    var FLING_DECAY = 0.95;
    var DRAG_VELOCITY_WINDOW_MS = 100;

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
            if (clamped !== current) {
                mode = 'snapping';
                targets[name] = clamped;
                fling_velocity = 0;
            } else if (Math.abs(velocity) >= FLING_MIN_VELOCITY && layout.maxScroll > 0) {
                mode = 'flinging';
                fling_velocity = velocity;
                targets[name] = current;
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
                var next = offset(name) + fling_velocity * dt;
                var clamped = AGLayout.clamp_offset(layout, next);
                offsets[name] = clamped;
                targets[name] = clamped;
                if (clamped !== next) {
                    reset_motion();
                    return;
                }
                fling_velocity *= Math.pow(FLING_DECAY, dt / 16.667);
                if (Math.abs(fling_velocity) < FLING_STOP_VELOCITY) { reset_motion(); }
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
            if ((mode === 'dragging' || mode === 'snapping') && active === name) {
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

    function create_pan() {
        var mode = 'idle';
        var start_cam_x = 0;
        var start_cam_y = 0;
        var pointer_start_x = 0;
        var pointer_start_y = 0;
        var last_x = 0;
        var last_y = 0;
        var last_t = 0;
        var vel_x = 0;
        var vel_y = 0;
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
            last_x = 0;
            last_y = 0;
            last_t = 0;
            vel_x = 0;
            vel_y = 0;
            fling_vx = 0;
            fling_vy = 0;
        }

        function start(camera, pointer_start_x_value, pointer_start_y_value,
                current_x, current_y, time) {
            reset();
            mode = 'dragging';
            start_cam_x = camera.x;
            start_cam_y = camera.y;
            pointer_start_x = pointer_start_x_value;
            pointer_start_y = pointer_start_y_value;
            last_x = current_x;
            last_y = current_y;
            last_t = time;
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
            var dt = time - last_t;
            if (dt > 0) {
                vel_x = vel_x * 0.6 + ((current_x - last_x) / dt) * 0.4;
                vel_y = vel_y * 0.6 + ((current_y - last_y) / dt) * 0.4;
            }
            last_x = current_x;
            last_y = current_y;
            last_t = time;
        }

        function end(camera, bounds, time, allow_fling, reduced) {
            if (mode !== 'dragging') { return mode; }
            var fx = 0;
            var fy = 0;
            if (allow_fling && !reduced && time - last_t <= DRAG_VELOCITY_WINDOW_MS) {
                fx = -vel_x;
                fy = -vel_y;
            }
            vel_x = 0;
            vel_y = 0;
            var clamped_x = Math.max(bounds.minX, Math.min(bounds.maxX, camera.x));
            var clamped_y = Math.max(bounds.minY, Math.min(bounds.maxY, camera.y));
            if (clamped_x !== camera.x || clamped_y !== camera.y) {
                fling_vx = 0;
                fling_vy = 0;
                if (reduced) {
                    reset();
                } else {
                    mode = 'snapping';
                    camera.targetX = clamped_x;
                    camera.targetY = clamped_y;
                }
            } else if (camera.mode === 'manual' &&
                    (Math.abs(fx) >= FLING_MIN_VELOCITY || Math.abs(fy) >= FLING_MIN_VELOCITY)) {
                mode = 'flinging';
                fling_vx = fx;
                fling_vy = fy;
                camera.targetX = camera.x;
                camera.targetY = camera.y;
            } else {
                reset();
            }
            return mode;
        }

        function update_fling(camera, bounds, zoom, dt) {
            if (mode !== 'flinging') { return; }
            var next_x = camera.x + fling_vx / zoom * dt;
            var next_y = camera.y + fling_vy / zoom * dt;
            var clamped_x = Math.max(bounds.minX, Math.min(bounds.maxX, next_x));
            var clamped_y = Math.max(bounds.minY, Math.min(bounds.maxY, next_y));
            camera.x = camera.targetX = clamped_x;
            camera.y = camera.targetY = clamped_y;
            if (clamped_x !== next_x) { fling_vx = 0; }
            if (clamped_y !== next_y) { fling_vy = 0; }
            var decay = Math.pow(FLING_DECAY, dt / 16.667);
            fling_vx *= decay;
            fling_vy *= decay;
            if (Math.abs(fling_vx) < FLING_STOP_VELOCITY) { fling_vx = 0; }
            if (Math.abs(fling_vy) < FLING_STOP_VELOCITY) { fling_vy = 0; }
            if (fling_vx === 0 && fling_vy === 0) { reset(); }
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
