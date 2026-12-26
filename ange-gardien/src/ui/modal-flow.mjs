export function createModalFlow({
    AGLayout, audio, get_modal, set_modal, set_focus_action,
    get_renderer, fw, fh, ui_s, ts, frame, wrap_text
}) {
    function open_modal(m) {
        var titleLines = Array.isArray(m.title) ? m.title : [m.title];
        var renderer = get_renderer();
        var geo = AGLayout.modal(fw(), fh(), ui_s(), {
            title: titleLines, stars: m.stars, text: m.text, extra: m.extra,
            buttons: m.buttons
        }, wrap_text, renderer.text_line_height(ts(1)));
        var modal = m;
        set_modal(modal);
        modal.titleLines = titleLines;
        modal.x = geo.x; modal.y = geo.y; modal.w = geo.w; modal.h = geo.h;
        modal.titleY0 = geo.titleY0;
        modal.titleLineH = geo.titleLineH;
        modal.lines = geo.lines;
        modal.widgets = geo.buttons.map(function(r, i) {
            return {
                action: 'modal_' + i, x: r.x, y: r.y, w: r.w, h: r.h,
                label: m.buttons[i].label, accent: !!m.buttons[i].accent
            };
        });
        set_focus_action(m.buttons.length ? 'modal_0' : null);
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
        activate_modal_button: activate_modal_button
    };
}
