import { GUIDE_SCENE_COLS, GUIDE_SCENE_ROWS } from './guide.mjs';
import { CELL } from '../render/renderer.mjs';

export function createGuideFlow({
    AGGuide, AGLayout, scroll_gesture, input_blocked,
    get_save, get_map, get_modal, set_modal,
    get_focus_action, set_focus_action,
    set_hover_action, set_pressed_action,
    get_renderer, fw, fh, guide_scale,
    wrap_text, announce, announce_level, persist
}) {
    var guide_queue = [];

    function guide_page() {
        var modal = get_modal();
        return modal && modal.guide ? modal.pages[modal.pageIndex] : null;
    }

    function layout_guide(preserveFocus) {
        var modal = get_modal();
        if (!modal || !modal.guide) { return; }
        var renderer = get_renderer();
        var previousFocus = get_focus_action();
        var page = guide_page();
        if (modal.manual && page.group) { modal.viewedGroups[page.group] = true; }
        var scale = guide_scale();
        var textScale = Math.max(1, Math.round(scale));
        var titleScale = scale <= 1 ? 1 : Math.max(1, Math.floor(scale * 2));
        var scene = page.scene || null;
        // The preview's world-pixel size flows to AGLayout.guide via the
        // spec: derived here from the page's scene (canonical dims in
        // guide.mjs) and the renderer's CELL, so layout.mjs reserves exactly
        // what draw_guide_preview draws — no scene-size literals in layout.
        var preview = scene ? {
            worldW: (scene.w || GUIDE_SCENE_COLS) * CELL,
            worldH: (scene.h || GUIDE_SCENE_ROWS) * CELL
        } : null;
        modal.buttons = [
            { label: modal.pageIndex === 0 ? 'Fermer' : 'Précédent',
                fn: guide_previous, keepOpen: true },
            { label: modal.pageIndex === modal.pages.length - 1 ? 'Compris' : 'Suivant',
                accent: true, fn: guide_next, keepOpen: true }
        ];
        modal.pageLabel = (modal.pageIndex + 1) + ' / ' + modal.pages.length;
        var geo = AGLayout.guide(fw(), fh(), scale, {
            title: AGGuide.TITLE, subtitle: page.title, text: page.text,
            titleLineH: renderer.text_line_height(titleScale, true),
            subtitleLineH: renderer.text_line_height(textScale, true),
            pageLabel: modal.pageLabel, preview: preview, buttons: modal.buttons
        }, function(text, maxW) { return wrap_text(text, maxW, textScale); },
            renderer.text_line_height(textScale));
        modal.x = geo.x; modal.y = geo.y; modal.w = geo.w; modal.h = geo.h;
        modal.titleY = geo.titleY; modal.subtitleY = geo.subtitleY;
        modal.preview = geo.preview; modal.scene = scene;
        modal.textX = geo.textX; modal.lines = geo.lines; modal.pageY = geo.pageY;
        modal.headerW = geo.headerW || geo.textW;
        modal.textScale = textScale; modal.titleScale = titleScale; modal.subtitleScale = textScale;
        modal.widgets = geo.buttons.map(function(r, i) {
            return { action: 'modal_' + i, x: r.x, y: r.y, w: r.w, h: r.h,
                label: modal.buttons[i].label, accent: !!modal.buttons[i].accent,
                scale: textScale };
        });
        modal.titleLines = [AGGuide.TITLE, page.title];
        modal.layoutKey = [fw(), fh(), scale, modal.pageIndex].join('|');
        set_focus_action(preserveFocus && previousFocus ? previousFocus : 'modal_1');
    }

    function ensure_guide_layout() {
        var modal = get_modal();
        if (!modal || !modal.guide) { return; }
        var key = [fw(), fh(), guide_scale(), modal.pageIndex].join('|');
        if (key !== modal.layoutKey) { layout_guide(true); }
    }

    function announce_guide_page() {
        var page = guide_page();
        if (page) { announce(page.title + '. ' + page.text); }
    }

    function open_guide(group, manual) {
        var pages = AGGuide.pages(group);
        if (!pages.length) { return; }
        var renderer = get_renderer();
        scroll_gesture.cancel();
        renderer.cancel_pan();
        renderer.hover_cell = null;
        renderer.guide_open = true;
        set_modal({ guide: true, group: group, manual: !!manual, pages: pages,
            pageIndex: 0, titleLines: [AGGuide.TITLE], buttons: [], viewedGroups: {} });
        layout_guide(false);
        announce_guide_page();
    }

    function open_next_guide() {
        var save = get_save();
        while (guide_queue.length && AGGuide.seen(save, guide_queue[0])) { guide_queue.shift(); }
        if (get_modal() || !guide_queue.length || input_blocked()) { return; }
        open_guide(guide_queue.shift(), false);
    }

    function queue_guides() {
        guide_queue = AGGuide.due(get_map(), get_save());
        open_next_guide();
    }

    function clear_guides() {
        guide_queue = [];
    }

    function set_guide_page(index) {
        var modal = get_modal();
        if (!modal || !modal.guide) { return; }
        var next = Math.max(0, Math.min(modal.pages.length - 1, index));
        if (next === modal.pageIndex) { return; }
        modal.pageIndex = next;
        layout_guide(false);
        announce_guide_page();
    }

    function guide_previous() {
        var modal = get_modal();
        if (!modal || !modal.guide) { return; }
        if (modal.pageIndex === 0) { close_guide(); }
        else { set_guide_page(modal.pageIndex - 1); }
    }

    function guide_next() {
        var modal = get_modal();
        if (!modal || !modal.guide) { return; }
        if (modal.pageIndex >= modal.pages.length - 1) { close_guide(); }
        else { set_guide_page(modal.pageIndex + 1); }
    }

    function close_guide() {
        var modal = get_modal();
        if (!modal || !modal.guide) { return; }
        var group = modal.group;
        var automatic = !modal.manual;
        var viewedGroups = modal.viewedGroups || {};
        set_modal(null);
        var renderer = get_renderer();
        renderer.guide_open = false;
        set_focus_action(null);
        set_hover_action(null);
        set_pressed_action(null);
        var changed = false;
        if (automatic) {
            changed = AGGuide.mark_seen(get_save(), group);
        } else {
            changed = AGGuide.mark_viewed(get_save(), viewedGroups);
        }
        if (changed) { persist(); }
        if (automatic) {
            if (guide_queue.length) { open_next_guide(); }
            else { announce_level(); }
        }
    }

    return {
        guide_page: guide_page,
        ensure_guide_layout: ensure_guide_layout,
        open_guide: open_guide,
        open_next_guide: open_next_guide,
        queue_guides: queue_guides,
        clear_guides: clear_guides,
        set_guide_page: set_guide_page,
        close_guide: close_guide
    };
}
