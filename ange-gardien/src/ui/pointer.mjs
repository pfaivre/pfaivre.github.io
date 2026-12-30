import { AGLayout } from './layout.mjs';

var PAN_THRESHOLD_PX = 8;

export function createPointer({
    get_canvas, input, pick, scroll_gesture, placement_decision, occupied_at, remove_arrow,
    audio, input_blocked, current_layout, build_widgets, try_place, activate, announce, update_mirror, coord_label
}) {
    var pointer_down = false;
    var gesture_id = null; // pointerId owning the single-pointer gesture
    var pointer_start_x = 0;
    var pointer_start_y = 0;
    var last_pointer = null;
    // Modal content drag-scroll state: null unless the pointer went down
    // inside a scrollable modal's content region.
    var modal_drag = null;
    // Multi-pointer tracking for pinch-to-zoom (SPEC §4.6): every active
    // pointerId -> last client position, plus the active pinch gesture.
    // A pinch owns both fingers — no placement, pan or click-through — and
    // ends when either finger lifts or is cancelled.
    var pointers = {};
    var pinch = null; // { ids, startDist, startZoom, lastMidX, lastMidY }
    // Fingers that took part in a multi-touch gesture stay dropped until
    // they lift: their moves neither hover nor gesture, and their up never
    // clicks through. A fresh down with the same pointerId revives it.
    var dropped = {};
    // UI widgets pressed by a non-gesture finger (SPEC §4.6: a finger on the
    // HUD keeps its button press): pointerId -> action, tracked on the down
    // so the up can activate only over the same widget — never a cell.
    var presses = {};

    // Scrollable modal content hit test: the cheap guards stay here (no
    // coordinate read unless a scrollable modal is open), while the region
    // policy itself lives in AGLayout.modal_content_hit — shared with the
    // wheel path in input.mjs so the two cannot drift apart.
    function modal_content_hit(state, clientX, clientY) {
        var m = state.modal;
        if (!m || !m.maxScroll || m.maxScroll <= 0) { return false; }
        var fp = input.fcoords(clientX, clientY);
        return AGLayout.modal_content_hit(m, fp.x, fp.y);
    }

    // Inside the world viewport (canvas px)? Shared gate for pinch engagement.
    function world_hit(state, clientX, clientY) {
        var p = input.fb_coords(clientX, clientY);
        var L = state.renderer.uiLayout;
        return AGLayout.point_in_rect(p, { x: L.worldX, y: L.worldY, w: L.worldW, h: L.worldH });
    }

    // Current finger distance and midpoint of the active pinch (client px).
    function pinch_metrics() {
        var a = pointers[pinch.ids[0]], b = pointers[pinch.ids[1]];
        var dx = b.x - a.x, dy = b.y - a.y;
        return { dist: Math.max(1, Math.sqrt(dx * dx + dy * dy)),
            midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2 };
    }

    // Capturing is best-effort: setPointerCapture throws for pointerIds the
    // browser does not consider active (synthetic events in tests, some edge
    // browsers) — the gesture logic must not depend on it.
    function capture_pointer(id) {
        try { get_canvas().setPointerCapture(id); } catch (err) {}
    }

    // ONE termination path for every pinch ending (owning finger up or
    // cancel, modal or screen change, pointer leave, transition): the
    // remaining fingers stay dropped until they lift — no click-through —
    // and the zoom rests on the nearest detent (SPEC §4.6). A screen change
    // already reset the zoom (navigation.show_screen), which makes the snap
    // a no-op there.
    function finish_pinch(state) {
        for (var id in pointers) { dropped[id] = true; }
        pinch = null;
        pointer_down = false;
        gesture_id = null;
        presses = {};
        state.renderer.clamp_camera();
        state.renderer.snap_board_zoom();
        get_canvas().style.cursor = '';
    }

    function on_pointer_down(e, state) {
        if (e.button === 2) { return; }
        audio.unlock(); // idempotent, safe during transitions
        if (input_blocked()) { return; }
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        delete dropped[e.pointerId];
        delete presses[e.pointerId];
        if (pinch) {
            // Third finger during a pinch: tracked, never gestures.
            capture_pointer(e.pointerId);
            return;
        }
        if (pointer_down) {
            // A new pointer gesture cancels active motions (SPEC §4.3/§4.4).
            // When a motion was actually running, the first pointer's
            // gesture is consumed with it — its owner stays dropped until it
            // lifts, so the cancelled motion never turns into a click on
            // release (no placement, no stale-origin re-pan). The new
            // pointer either engages pinch-to-zoom — game board, BOTH
            // fingers over the world viewport — or may press UI widgets
            // itself (SPEC §4.6: a finger on the HUD keeps its button
            // press).
            var had_motion = state.renderer.is_panning() ||
                scroll_gesture.is_dragging(state.screen) ||
                !!(modal_drag && modal_drag.scrolling);
            state.renderer.cancel_pan();
            scroll_gesture.cancel(state.screen, current_layout());
            if (state.modal_drag_cancel) { state.modal_drag_cancel(); }
            modal_drag = null;
            var first = pointers[gesture_id] ||
                { x: pointer_start_x, y: pointer_start_y };
            if (state.screen === 'game' && !state.modal && state.run &&
                    world_hit(state, first.x, first.y) &&
                    world_hit(state, e.clientX, e.clientY)) {
                var dx = e.clientX - first.x, dy = e.clientY - first.y;
                // The fingers own the zoom now: cancel any running step/snap
                // before capturing the start ratio.
                state.renderer.zoomAnim = null;
                pinch = { ids: [gesture_id, e.pointerId],
                    startDist: Math.max(1, Math.sqrt(dx * dx + dy * dy)),
                    startZoom: state.renderer.boardZoom,
                    lastMidX: (first.x + e.clientX) / 2,
                    lastMidY: (first.y + e.clientY) / 2 };
                // The pinch owns the gesture: drop the single-pointer
                // gesture entirely — no placement, pan or click-through.
                state.renderer.camera.mode = 'manual'; // like start_pan: follow yields
                pointer_down = false;
                gesture_id = null;
                state.set_hover_action(null);
                state.renderer.hover_cell = null;
                get_canvas().style.cursor = '';
            } else {
                if (had_motion && gesture_id !== null) {
                    // The cancelled motion must not fire a click on release.
                    dropped[gesture_id] = true;
                    pointer_down = false;
                    gesture_id = null;
                    state.set_hover_action(null);
                    state.renderer.hover_cell = null;
                    get_canvas().style.cursor = '';
                }
                var p = pick(e.clientX, e.clientY);
                if (p && p.type === 'ui') { presses[e.pointerId] = p.action; }
            }
            capture_pointer(e.pointerId);
            return;
        }
        // First pointer: the existing single-pointer gesture.
        gesture_id = e.pointerId;
        state.renderer.cancel_pan();
        scroll_gesture.cancel(state.screen, current_layout());
        // A new pointer owns the gesture: stop any modal fling, snap-back
        // or drag like the screen scroll above (new-pointer cancellation),
        // so a tap or a second finger cannot strand the modal scroll.
        if (state.modal && state.modal_drag_cancel) { state.modal_drag_cancel(); }
        pointer_down = true;
        pointer_start_x = e.clientX;
        pointer_start_y = e.clientY;
        modal_drag = modal_content_hit(state, e.clientX, e.clientY)
            ? { startY: e.clientY, scrolling: false }
            : null;
        capture_pointer(e.pointerId);
    }

    function on_pointer_move(e, state) {
        // Gate motion too: a pan/scroll drag must not start or continue on the
        // incoming screen while the overlay runs (a pointer held down before
        // the transition began would otherwise hit-test the new screen). A
        // transition also interrupts a pinch: drop it here so a stale ratio
        // cannot resume on the incoming screen (navigation resets the zoom
        // itself on screen changes, making the snap a no-op).
        if (input_blocked()) {
            if (pinch) { finish_pinch(state); }
            return;
        }
        if (pointers[e.pointerId]) {
            pointers[e.pointerId].x = e.clientX;
            pointers[e.pointerId].y = e.clientY;
        }
        if (dropped[e.pointerId]) { return; }
        if (pointer_down && gesture_id !== null && e.pointerId !== undefined &&
                gesture_id !== undefined && e.pointerId !== gesture_id) {
            // A second tracked pointer must not drive the running gesture,
            // and must not overwrite last_pointer (hover refresh re-fires
            // it through these same guards).
            return;
        }
        if (pinch) {
            if (e.pointerId !== pinch.ids[0] && e.pointerId !== pinch.ids[1] &&
                    e.pointerId !== undefined) { return; }
            if (state.screen !== 'game' || state.modal) {
                // The screen changed under the gesture (Escape, modal): end
                // the pinch through the snapping path instead of zooming the
                // incoming screen.
                finish_pinch(state);
                return;
            }
            var m = pinch_metrics();
            var r = state.renderer;
            var p = input.fb_coords(m.midX, m.midY);
            // The midpoint drag pans (content follows the fingers) and the
            // distance ratio zooms about the midpoint; at the zoom bounds
            // set_board_zoom clamps and the pan continues alone.
            r.camera.x -= (m.midX - pinch.lastMidX) / r.boardZoom;
            r.camera.y -= (m.midY - pinch.lastMidY) / r.boardZoom;
            r.camera.targetX = r.camera.x;
            r.camera.targetY = r.camera.y;
            pinch.lastMidX = m.midX;
            pinch.lastMidY = m.midY;
            r.set_board_zoom(pinch.startZoom * (m.dist / pinch.startDist), p.x, p.y);
            r.clamp_camera();
            get_canvas().style.cursor = 'grabbing';
            return;
        }
        // Keep the event time on synthetic re-fires (refresh_hover) so they
        // stay on the same clock and carry no new motion sample.
        last_pointer = { clientX: e.clientX, clientY: e.clientY,
            timeStamp: input.event_time(e), pointerId: e.pointerId };

        // Scrollable modal content drags through the same gesture machinery
        // as the menu screens: past the pan threshold the drag begins, then
        // the gesture owns the physics (1:1, rubber band, fling on release).
        if (pointer_down && modal_drag && state.modal) {
            if (!modal_drag.scrolling &&
                    Math.abs(e.clientY - modal_drag.startY) > PAN_THRESHOLD_PX) {
                modal_drag.scrolling = true;
                state.set_hover_action(null);
                state.modal_drag_begin(modal_drag.startY, e.clientY, input.event_time(e));
            }
            if (modal_drag.scrolling) {
                state.modal_drag_move(e.clientY, input.event_time(e));
                get_canvas().style.cursor = 'grabbing';
                return;
            }
        }

        if (pointer_down && state.screen === 'game' && !state.modal) {
            var totalDx = e.clientX - pointer_start_x;
            var totalDy = e.clientY - pointer_start_y;
            if (!state.renderer.is_panning() &&
                    (totalDx * totalDx + totalDy * totalDy) > PAN_THRESHOLD_PX * PAN_THRESHOLD_PX) {
                state.renderer.start_pan(pointer_start_x, pointer_start_y, e.clientX, e.clientY, input.event_time(e));
                state.set_hover_action(null);
                state.renderer.hover_cell = null;
            }
            if (state.renderer.is_panning()) {
                state.renderer.move_pan(e.clientX, e.clientY, input.event_time(e));
                get_canvas().style.cursor = 'grabbing';
                return;
            }
        }

        if (pointer_down && !state.modal) {
            var layout = current_layout();
            if (layout && layout.viewportH !== undefined && layout.viewportH > 0) {
                var sTotalDy = e.clientY - pointer_start_y;
                if (!scroll_gesture.is_dragging(state.screen) && Math.abs(sTotalDy) > PAN_THRESHOLD_PX) {
                    var fp = input.fcoords(pointer_start_x, pointer_start_y);
                    if (fp.y >= layout.viewportTop && fp.y < layout.viewportTop + layout.viewportH) {
                        scroll_gesture.begin_drag(state.screen, pointer_start_y, e.clientY, input.event_time(e));
                        state.set_hover_action(null);
                    }
                }
                if (scroll_gesture.is_dragging(state.screen)) {
                    scroll_gesture.move_drag(state.screen, layout, e.clientY, input.event_time(e));
                    build_widgets();
                    get_canvas().style.cursor = 'grabbing';
                    return;
                }
            }
        }

        var p = pick(e.clientX, e.clientY);
        var h = null;
        if (p) {
            h = p.type === 'ui' ? p.action :
                (state.screen === 'game' && state.run && state.run.state === 'placing' ? 'cell' : null);
        }
        state.set_hover_action(h);
        state.renderer.hover_cell = (p && p.type === 'cell' && placeable_at(p.x, p.y, state))
            ? { x: p.x, y: p.y } : null;
        get_canvas().style.cursor = h ? 'pointer' : '';
    }

    function on_pointer_up(e, state) {
        if (dropped[e.pointerId]) {
            // A dropped finger lifting: silent cleanup, never a click.
            delete dropped[e.pointerId];
            delete pointers[e.pointerId];
            delete presses[e.pointerId];
            try { get_canvas().releasePointerCapture(e.pointerId); } catch (err) {}
            return;
        }
        delete pointers[e.pointerId];
        if (presses[e.pointerId] !== undefined) {
            // A non-gesture finger that pressed a UI widget on the way down
            // (SPEC §4.6: a finger on the HUD keeps its button press):
            // activate only if it lifts over the same widget — never a cell
            // placement, never a pan.
            var action = presses[e.pointerId];
            delete presses[e.pointerId];
            try { get_canvas().releasePointerCapture(e.pointerId); } catch (err) {}
            if (input_blocked()) { return; }
            var pp = pick(e.clientX, e.clientY);
            if (pp && pp.type === 'ui' && pp.action === action) {
                state.set_pressed(action, state.renderer.elapsed);
                activate(action);
            }
            return;
        }
        if (pinch) {
            try { get_canvas().releasePointerCapture(e.pointerId); } catch (err) {}
            if (e.pointerId === pinch.ids[0] || e.pointerId === pinch.ids[1] ||
                    e.pointerId === undefined) {
                // Either owning finger lifting ends the pinch (SPEC §4.6).
                finish_pinch(state);
            }
            return;
        }
        if (pointer_down && gesture_id !== null && e.pointerId !== undefined &&
                gesture_id !== undefined && e.pointerId !== gesture_id) {
            // A non-gesture pointer lifting must not click through.
            try { get_canvas().releasePointerCapture(e.pointerId); } catch (err) {}
            return;
        }
        gesture_id = null;
        if (!pointer_down) { return; }
        pointer_down = false;
        var was_modal_scrolling = !!(modal_drag && modal_drag.scrolling);
        modal_drag = null;
        try { get_canvas().releasePointerCapture(e.pointerId); } catch (err) {}
        // A transition may have started AFTER this pointer went down (e.g.
        // mousedown then Escape): the release must not hit-test the incoming
        // screen's widgets through the overlay. Drop any pan/scroll drag too.
        if (input_blocked()) {
            state.renderer.cancel_pan();
            scroll_gesture.cancel(state.screen, current_layout());
            state.modal_drag_cancel();
            get_canvas().style.cursor = '';
            return;
        }
        if (state.renderer.is_panning()) {
            state.renderer.end_pan(input.event_time(e), true);
            get_canvas().style.cursor = '';
            return;
        }
        if (scroll_gesture.is_dragging(state.screen)) {
            scroll_gesture.end_drag(state.screen, current_layout(), input.event_time(e), true, state.renderer.reduced);
            get_canvas().style.cursor = '';
            return;
        }
        if (was_modal_scrolling) {
            // The gesture scrolled the modal content: it is not a click.
            // Releasing hands the drag to the gesture (fling or snap-back).
            state.modal_drag_end(input.event_time(e), true);
            get_canvas().style.cursor = '';
            return;
        }
        var p = pick(e.clientX, e.clientY);
        if (!p) { return; }
        if (p.type === 'cell') { try_place(p.x, p.y); return; }
        state.set_pressed(p.action, state.renderer.elapsed);
        activate(p.action);
    }

    function clear_pointer(state) {
        if (pinch) { finish_pinch(state); }
        pointer_down = false;
        gesture_id = null;
        pointers = {};
        presses = {};
        modal_drag = null;
        state.set_hover_action(null);
        state.renderer.hover_cell = null;
        last_pointer = null;
        get_canvas().style.cursor = '';
    }

    function on_pointer_leave(state) {
        if (state.renderer.is_panning()) { state.renderer.end_pan(input.event_time(null), false); }
        if (scroll_gesture.is_dragging(state.screen)) {
            scroll_gesture.end_drag(state.screen, current_layout(), input.event_time(null), false, state.renderer.reduced);
        }
        if (modal_drag && modal_drag.scrolling) {
            state.modal_drag_end(input.event_time(null), false);
        }
        clear_pointer(state);
    }

    function on_pointer_cancel(e, state) {
        var id = e.pointerId;
        delete pointers[id];
        delete presses[id];
        try { get_canvas().releasePointerCapture(id); } catch (err) {}
        if (pinch) {
            if (id === pinch.ids[0] || id === pinch.ids[1] || id === undefined) {
                // An owning finger cancelled: end the pinch through the
                // snapping path (SPEC §4.6); the remaining fingers stay
                // dropped until they lift.
                finish_pinch(state);
                state.renderer.cancel_pan();
                scroll_gesture.cancel(state.screen, current_layout());
                state.modal_drag_cancel();
                clear_pointer(state);
            }
            // A third finger cancelling leaves the owning pinch untouched.
            return;
        }
        if (pointer_down && gesture_id !== null && id !== undefined &&
                gesture_id !== undefined && id !== gesture_id) {
            // A non-gesture pointer cancelling must not disturb the running
            // gesture — only its own tracking goes away.
            return;
        }
        // The gesture owner (or a lone pointer) cancelled: stop all motion
        // and drop any other tracked fingers so they cannot click through.
        for (var pid in pointers) { dropped[pid] = true; }
        state.renderer.cancel_pan();
        scroll_gesture.cancel(state.screen, current_layout());
        state.modal_drag_cancel();
        clear_pointer(state);
    }

    // would a click on this cell place the selected object (or remove an
    // existing one)? Drives the mouse hover highlight on the board — the SAME
    // canonical engine decision (placement_decision) that try_place mutates
    // from, so hover and mutation can never disagree.
    function placeable_at(x, y, state) {
        return placement_decision(state.run, x, y, state.selected).action !== 'none';
    }

    function refresh_hover(state) {
        if (last_pointer) { on_pointer_move(last_pointer, state); }
    }

    function on_context(e, state) {
        e.preventDefault();
        if (input_blocked()) { return; }
        var p = pick(e.clientX, e.clientY);
        if (p && p.type === 'cell' && state.run && state.run.state === 'placing' &&
            occupied_at(state.run, p.x, p.y) === 'arrow') {
            var removedDir = state.run.arrows[p.y][p.x];
            remove_arrow(state.run, p.x, p.y);
            state.renderer.sync();
            if (update_mirror) { update_mirror(); }
            state.renderer.arrow_fx(p.x, p.y, 'fx_arrow_shrink', removedDir);
            audio.remove();
            announce('Flèche retirée en ' + coord_label(p.x, p.y) + '.');
        }
    }

    return {
        on_pointer_down: on_pointer_down,
        on_pointer_move: on_pointer_move,
        on_pointer_up: on_pointer_up,
        on_pointer_leave: on_pointer_leave,
        on_pointer_cancel: on_pointer_cancel,
        refresh_hover: refresh_hover,
        on_context: on_context
    };
}
