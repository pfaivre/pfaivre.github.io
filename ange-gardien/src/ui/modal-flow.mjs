export function createModalFlow({
    AGLayout, AGGestures, audio, get_modal, set_modal, set_focus_action,
    get_renderer, fw, fh, ui_s, ts, frame, wrap_text
}) {
    // Modal content scrolls through the SAME gesture machinery as the menu
    // screens: animated targets, rubber-band overscroll and fling all come
    // from AGGestures.create_scroll, so the scroll physics are never
    // duplicated here. A dedicated instance keeps the modal's drag/fling
    // state machine isolated from the screen scroll channels (create_scroll
    // runs one shared mode across its names).
    var scroll = AGGestures.create_scroll(['modal']);

    // The gesture works against a scroll layout; the modal's content region
    // (below the header, above the button row) is that layout.
    function modal_layout(m) {
        return { viewportTop: m.contentTop, viewportH: m.contentViewportH, maxScroll: m.maxScroll || 0 };
    }

    // The renderer reads modal.scrollOffset: mirror the gesture offset onto
    // the modal whenever it may have moved.
    function sync_offset(m) { m.scrollOffset = scroll.offset('modal'); }

    function apply_geo(modal, geo) {
        modal.x = geo.x; modal.y = geo.y; modal.w = geo.w; modal.h = geo.h;
        modal.titleY0 = geo.titleY0;
        modal.titleLineH = geo.titleLineH;
        modal.lines = geo.lines;
        modal.textX = geo.textX;
        modal.contentTop = geo.contentTop;
        modal.contentViewportH = geo.contentViewportH;
        modal.contentH = geo.contentH;
        modal.maxScroll = geo.maxScroll;
        modal.widgets = geo.buttons.map(function(r, i) {
            return {
                action: 'modal_' + i, x: r.x, y: r.y, w: r.w, h: r.h,
                label: modal.buttons[i].label, accent: !!modal.buttons[i].accent
            };
        });
    }

    function compute_geo(modal, w, h, s) {
        var renderer = get_renderer();
        return AGLayout.modal(w, h, s, {
            title: modal.titleLines, stars: modal.stars, text: modal.text,
            extra: modal.extra, buttons: modal.buttons
        }, wrap_text, renderer.text_line_height(ts(1)));
    }

    function open_modal(m) {
        var modal = m;
        modal.titleLines = Array.isArray(m.title) ? m.title : [m.title];
        modal.buttons = modal.buttons || [];
        var w = fw(), h = fh(), s = ui_s();
        var geo = compute_geo(modal, w, h, s);
        set_modal(modal);
        apply_geo(modal, geo);
        modal.layoutKey = w + 'x' + h + 'x' + s;
        scroll.reset('modal');
        modal.scrollOffset = 0;
        set_focus_action(modal.buttons.length ? 'modal_0' : null);
    }

    // Re-derive the geometry when the frame or UI scale changed since the
    // modal opened (window resize): the modal re-layouts around its own spec
    // and the scroll position clamps to the new range. Guide modals lay
    // themselves out (AGGuideFlow) and are skipped, as is any modal not
    // opened through open_modal (no titleLines). The common path only reads
    // the three dimensions — no wrap, no layout — when nothing changed.
    function ensure_modal_layout() {
        var modal = get_modal();
        if (!modal || modal.guide || !modal.titleLines) { return; }
        var w = fw(), h = fh(), s = ui_s();
        var key = w + 'x' + h + 'x' + s;
        if (key === modal.layoutKey) { return; }
        apply_geo(modal, compute_geo(modal, w, h, s));
        modal.layoutKey = key;
        // A resize invalidates any in-flight gesture: drop it and clamp both
        // the offset and the target into the new range. clamp() alone no-ops
        // while a drag, fling or snap-back owns the position, and a held
        // drag never re-clamps on update — the stale offset would draw
        // unclipped over the modal chrome when the new maxScroll is zero.
        scroll.cancel('modal', modal_layout(modal));
        scroll.clamp('modal', modal_layout(modal));
        sync_offset(modal);
    }

    // Once per frame, before the draw: advance the scroll animation (target
    // approach, fling, snap-back) and mirror the offset for the renderer.
    function update_scroll(dt, reduced) {
        var modal = get_modal();
        if (!modal || modal.guide || !modal.titleLines) { return; }
        var layout = modal_layout(modal);
        scroll.clamp('modal', layout);
        scroll.update('modal', layout, dt, reduced);
        sync_offset(modal);
    }

    // Wheel and PageUp/PageDown: an animated target, like the menu screens.
    function scroll_modal_by(delta) {
        var modal = get_modal();
        if (!modal) { return 0; }
        var renderer = get_renderer();
        scroll.set_target('modal', modal_layout(modal), scroll.target('modal') + delta, false,
            renderer && renderer.reduced);
        return scroll.target('modal');
    }

    // Home/End: an animated target to an end of the content.
    function scroll_modal_to(offset) {
        var modal = get_modal();
        if (!modal) { return 0; }
        var renderer = get_renderer();
        scroll.set_target('modal', modal_layout(modal), offset, false, renderer && renderer.reduced);
        return scroll.target('modal');
    }

    // Pointer drag adapters: the pointer owns the content hit test and the
    // 8 px threshold; the gesture owns the drag physics (1:1 in bounds,
    // rubber band past the edges, fling on release).
    function modal_drag_begin(startY, clientY, time) {
        if (!get_modal()) { return; }
        scroll.begin_drag('modal', startY, clientY, time);
    }

    function modal_drag_move(clientY, time) {
        var modal = get_modal();
        if (!modal) { return; }
        scroll.move_drag('modal', modal_layout(modal), clientY, time);
        sync_offset(modal);
    }

    function modal_drag_end(time, allow_fling) {
        var modal = get_modal();
        // The modal may have closed mid-drag (Escape, navigation): drop the
        // gesture outright so it cannot strand in 'dragging' mode.
        if (!modal) { scroll.cancel('modal'); return false; }
        var dragging = scroll.is_dragging('modal');
        if (dragging) {
            var renderer = get_renderer();
            scroll.end_drag('modal', modal_layout(modal), time, allow_fling,
                renderer && renderer.reduced);
            sync_offset(modal);
        }
        return dragging;
    }

    function modal_drag_cancel() {
        var modal = get_modal();
        // No modal: still drop any stranded drag (the modal may have closed
        // mid-gesture); cancel() is a no-op while the gesture is idle.
        if (!modal) { scroll.cancel('modal'); return; }
        scroll.cancel('modal', modal_layout(modal));
        sync_offset(modal);
    }

    function activate_modal_button(i) {
        var modal = get_modal();
        if (!modal) { return; }
        var b = modal.buttons[i];
        audio.sfx('click');
        var origin = null;
        if (b && b.wantsOrigin) {
            var w = modal.widgets && modal.widgets[i];
            origin = w ? AGLayout.to_canvas({ x: w.x + w.w / 2, y: w.y + w.h / 2 }, frame()) : null;
        }
        if (b && b.keepOpen) {
            if (b.fn) { b.fn(origin); }
            return;
        }
        set_modal(null);
        if (b && b.fn) { b.fn(origin); }
    }

    return {
        open_modal: open_modal,
        ensure_modal_layout: ensure_modal_layout,
        update_scroll: update_scroll,
        scroll_modal_by: scroll_modal_by,
        scroll_modal_to: scroll_modal_to,
        modal_drag_begin: modal_drag_begin,
        modal_drag_move: modal_drag_move,
        modal_drag_end: modal_drag_end,
        modal_drag_cancel: modal_drag_cancel,
        activate_modal_button: activate_modal_button
    };
}
