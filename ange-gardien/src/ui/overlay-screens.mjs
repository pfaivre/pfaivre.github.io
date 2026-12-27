export function createOverlayScreens({
    guide_title, get_modal, guide_page, get_focus_action, get_hover_action, fw, ts
}) {
    function draw_guide(r, modal) {
        var page = guide_page();
        if (!page) { return; }
        var cx = Math.round(modal.x + modal.w / 2);
        r.dim(0.55);
        r.draw_panel(modal.x, modal.y, modal.w, modal.h);
        var titleScale = r.fit_text_scale(guide_title, modal.headerW, modal.titleScale, true);
        var subtitleScale = r.fit_text_scale(page.title, modal.headerW, modal.subtitleScale, true);
        r.draw_text_sh(cx, modal.titleY, guide_title, '#3a2f26', titleScale, true);
        r.draw_text_sh(cx, modal.subtitleY, page.title, '#8a5a1a', subtitleScale, true);
        if (modal.preview) { r.draw_guide_preview(modal.preview, modal.scene); }
        modal.lines.forEach(function(line) {
            r.draw_text_left(modal.textX, line.y, line.text, '#3a2f26', modal.textScale);
        });
        r.draw_text(cx, modal.pageY, modal.pageLabel, '#8a5a1a', modal.textScale);
        var focus_action = get_focus_action();
        var hover_action = get_hover_action();
        modal.widgets.forEach(function(w) {
            r.draw_button({
                action: w.action, x: w.x, y: w.y, w: w.w, h: w.h,
                label: w.label, accent: w.accent, scale: w.scale,
                focused: w.action === focus_action,
                hover: w.action === hover_action
            });
        });
    }

    function draw_modal(r) {
        var modal = get_modal();
        if (modal.guide) { draw_guide(r, modal); return; }
        var W = fw();
        var cx = Math.round(W / 2);
        r.dim(0.55);
        r.draw_panel(modal.x, modal.y, modal.w, modal.h);
        modal.titleLines.forEach(function(t, i) {
            r.draw_text_sh(cx, modal.titleY0 + i * modal.titleLineH, t,
                '#3a2f26', ts(1), true);
        });
        // Content lines are left-aligned at textX and scroll vertically
        // inside the content region (below the header, above the buttons).
        // When the content overflows, it is clipped to that region and the
        // scroll fade hints at the hidden ends; the title and buttons stay
        // fixed. Content that fits (maxScroll 0) draws exactly as before,
        // unclipped at offset 0.
        var offset = modal.scrollOffset || 0;
        var maxScroll = modal.maxScroll || 0;
        // Clip whenever the content overflows OR a nonzero offset is being
        // rendered: a stale offset with maxScroll 0 (e.g. mid-resize) must
        // not draw over the title or buttons.
        var clipped = (maxScroll > 0 || offset !== 0)
            ? r.clip_rect(modal.x, modal.contentTop, modal.w, modal.contentViewportH)
            : false;
        modal.lines.forEach(function(ln) {
            var ly = ln.y - offset;
            if (ln.stars !== undefined) { r.draw_stars(cx, ly, ln.stars, ln.size); }
            else { r.draw_text_left(modal.textX, ly, ln.text, ln.color, ts(ln.scale)); }
        });
        r.restore_scroll_clip(clipped);
        if (maxScroll > 0) {
            r.draw_scroll_fade(modal.x, modal.contentTop, modal.w,
                modal.contentViewportH, offset, maxScroll);
        }
        var focus_action = get_focus_action();
        var hover_action = get_hover_action();
        modal.widgets.forEach(function(w) {
            r.draw_button({
                action: w.action, x: w.x, y: w.y, w: w.w, h: w.h,
                label: w.label, accent: w.accent,
                focused: w.action === focus_action,
                hover: w.action === hover_action
            });
        });
    }

    return { draw_modal: draw_modal };
}
