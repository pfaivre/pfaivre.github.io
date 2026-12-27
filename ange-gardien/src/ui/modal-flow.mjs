export function createModalFlow({
    AGLayout, audio, get_modal, set_modal, set_focus_action,
    get_renderer, fw, fh, ui_s, ts, frame, wrap_text
}) {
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
        modal.scrollOffset = 0;
        set_focus_action(modal.buttons.length ? 'modal_0' : null);
    }

    // Re-derive the geometry when the frame or UI scale changed since the
    // modal opened (window resize): the modal re-layouts around its own spec
    // and the scroll offset clamps to the new range. Guide modals lay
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
        scroll_modal_to(modal.scrollOffset || 0);
    }

    function scroll_modal_to(offset) {
        var modal = get_modal();
        if (!modal) { return 0; }
        modal.scrollOffset = Math.max(0, Math.min(modal.maxScroll || 0, offset));
        return modal.scrollOffset;
    }

    function scroll_modal_by(delta) {
        var modal = get_modal();
        if (!modal) { return 0; }
        return scroll_modal_to((modal.scrollOffset || 0) + delta);
    }

    function activate_modal_button(i) {
        var modal = get_modal();
        if (!modal) { return; }
        var b = modal.buttons[i];
        audio.click();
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
        scroll_modal_by: scroll_modal_by,
        scroll_modal_to: scroll_modal_to,
        activate_modal_button: activate_modal_button
    };
}
