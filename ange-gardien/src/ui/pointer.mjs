import { AGLayout } from './layout.mjs';

var PAN_THRESHOLD_PX = 8;

export function createPointer({
    get_canvas, input, pick, scroll_gesture, placement_decision, occupied_at, remove_arrow,
    audio, input_blocked, current_layout, build_widgets, try_place, activate, announce, coord_label
}) {
    var pointer_down = false;
    var pointer_start_x = 0;
    var pointer_start_y = 0;
    var last_pointer = null;
    // Modal content drag-scroll state: null unless the pointer went down
    // inside a scrollable modal's content region.
    var modal_drag = null;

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

    function on_pointer_down(e, state) {
        if (e.button === 2) { return; }
        audio.unlock(); // idempotent, safe during transitions
        if (input_blocked()) { return; }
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
        get_canvas().setPointerCapture(e.pointerId);
    }

    function on_pointer_move(e, state) {
        // Gate motion too: a pan/scroll drag must not start or continue on the
        // incoming screen while the overlay runs (a pointer held down before
        // the transition began would otherwise hit-test the new screen).
        if (input_blocked()) { return; }
        // Keep the event time on synthetic re-fires (refresh_hover) so they
        // stay on the same clock and carry no new motion sample.
        last_pointer = { clientX: e.clientX, clientY: e.clientY, timeStamp: input.event_time(e) };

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
        pointer_down = false;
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
        try { get_canvas().releasePointerCapture(e.pointerId); } catch (err) {}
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
