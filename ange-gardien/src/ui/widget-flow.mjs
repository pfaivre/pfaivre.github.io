export function createWidgetFlow({
    AG_VERSION, LEVELS, BUYABLES, SPRITES, AGLayout, AGIntroLayout, AGWidgets, scroll_gesture, activate,
    get_screen, get_modal, get_save, get_run, get_renderer, get_elements,
    get_focus_action, set_focus_action, get_hover_action, get_pressed_action,
    get_pressed_at, frame, fw, fh, ui_s, ts
}) {
    var widgets = [];
    var widgets_cache_key = null;
    var layout_cache_key = null;
    var layout_cache = null;
    // The title itself is the emblem sprite (sprites-pixel/title.px, baked by
    // graphics-lab/gen_title.js) — no display string for it here; its native
    // size comes from the packed atlas data below.
    var INTRO_TEXTS = { footer: 'Hommage non officiel au jeu Ange gardien de Prizee',
        version: (typeof AG_VERSION !== 'undefined') ? 'beta build ' + AG_VERSION : null };

    function wrap_text(text, max_w, text_scale) {
        var renderer = get_renderer();
        var words = String(text).split(/\s+/);
        var lines = [], cur = '';
        var scale = text_scale || ts(1);
        function fits(t) { return renderer.text_width(t, scale) <= max_w; }
        for (var i = 0; i < words.length; i++) {
            var word = words[i];
            if (!fits(word)) {
                // A single word wider than the line (long French words on
                // narrow modals): split it into fitting chunks. Emitted
                // whole, the modal's clip would cut glyphs away.
                if (cur) { lines.push(cur); cur = ''; }
                var chunk = '';
                for (var c = 0; c < word.length; c++) {
                    if (chunk && !fits(chunk + word.charAt(c))) {
                        lines.push(chunk);
                        chunk = '';
                    }
                    chunk += word.charAt(c);
                }
                cur = chunk;
                continue;
            }
            var t = cur ? cur + ' ' + word : word;
            if (!cur || fits(t)) { cur = t; }
            else { lines.push(cur); cur = word; }
        }
        if (cur) { lines.push(cur); }
        return lines;
    }

    function intro_layout() {
        var renderer = get_renderer();
        var titleFrame = SPRITES && SPRITES['title'];
        return AGIntroLayout.intro_screen_frame(frame(), ui_s(), renderer.intro_ui_metrics(),
            INTRO_TEXTS, {
                width: function(text, scale, big) { return renderer.text_width(text, scale, big); },
                lineHeight: function(scale, big) { return renderer.text_line_height(scale, big); },
                fit: function(text, maxW, desired, big) {
                    return renderer.fit_text_scale(text, maxW, desired, big);
                },
                titleSprite: titleFrame ? { w: titleFrame.w, h: titleFrame.h } : null
            });
    }

    function current_layout() {
        var screen = get_screen();
        var els = get_elements();
        var renderer = get_renderer();
        var status = screen === 'shop' && els.status ? els.status.textContent : '';
        var save = screen === 'levels' ? get_save() : null;
        var key = [screen, fw(), fh(), ui_s(), status,
            save ? save.total_score : '', save ? save.coin_wallet : ''].join('|');
        if (key === layout_cache_key) { return layout_cache; }
        var w = fw(), h = fh(), s = ui_s();
        if (screen === 'levels') {
            layout_cache = AGLayout.levels(w, h, s, LEVELS.length, {
                score: save.total_score, wallet: save.coin_wallet,
                scoreLabel: 'Score : ', walletLabel: 'Pièces : ', scale: ts(1),
                width: function(text, scale, big) { return renderer.text_width(text, scale, big); },
                lineHeight: function(scale, big) { return renderer.text_line_height(scale, big); },
                fit: function(text, maxW, desired, big) {
                    return renderer.fit_text_scale(text, maxW, desired, big);
                },
                wrap: wrap_text
            });
        } else if (screen === 'game') { layout_cache = renderer.hudLayout || AGLayout.game(w, h, s); }
        else if (screen === 'shop') { layout_cache = AGLayout.shop(w, h, s, BUYABLES, status, wrap_text, renderer.text_line_height(ts(1))); }
        else if (screen === 'settings') { layout_cache = AGLayout.settings(w, h, s); }
        else if (screen === 'intro') { layout_cache = intro_layout(); }
        else { layout_cache = null; }
        layout_cache_key = key;
        return layout_cache;
    }

    function scroll_offset() {
        return scroll_gesture.offset(get_screen());
    }

    function scroll_target() {
        return scroll_gesture.target(get_screen());
    }

    function set_scroll_target(name, offset, immediate) {
        var renderer = get_renderer();
        scroll_gesture.set_target(name, current_layout(), offset, immediate, renderer && renderer.reduced);
    }

    function clamp_current_scroll() {
        var screen = get_screen();
        var layout = current_layout();
        if (!layout || layout.maxScroll === undefined) { return 0; }
        var offset = scroll_gesture.clamp(screen, layout);
        // Draw-path quantization (scroll sync): the draw primitives round
        // differently — wood faces snap to the virtual pixel grid, text and
        // buttons round to whole frame px, panels draw at exact
        // coordinates — so a fractional offset makes them advance in
        // different step sizes and visibly desync during animated scrolls
        // (text and background not scrolling 1:1). Snapping the offset to
        // the virtual grid makes every primitive move in identical steps.
        // The gesture keeps the raw fractional offset for its physics;
        // only the draw/build path reads this quantized value. The two rest
        // positions (0 and maxScroll) return the raw offset so content at
        // rest draws exactly as before, even when maxScroll is off-grid;
        // overscroll offsets stay negative/above maxScroll so the rubber
        // band still draws, in grid steps.
        if (offset === 0 || offset === layout.maxScroll) { return offset; }
        var s = ui_s();
        return Math.round(offset / s) * s;
    }

    function scrollable_widget(w) {
        return AGWidgets.is_scrollable(w, get_screen(), get_modal());
    }

    function invalidate_caches() {
        layout_cache_key = null;
        widgets_cache_key = null;
    }

    function build_widgets() {
        var renderer = get_renderer();
        var els = get_elements();
        var layout = current_layout();
        var offset = clamp_current_scroll();
        var widget_state = {
            screen: get_screen(), width: fw(), height: fh(), scale: ui_s(),
            status: els.status ? els.status.textContent : null,
            save: get_save(), run: get_run(),
            focus_action: get_focus_action(), hover_action: get_hover_action(),
            pressed_action: get_pressed_action(), pressed_at: get_pressed_at(),
            renderer: renderer
        };
        var key = AGWidgets.cache_key(widget_state, offset);
        if (key !== widgets_cache_key) {
            widgets = AGWidgets.build_structural(widget_state, layout, offset);
            widgets_cache_key = key;
        }
        AGWidgets.apply_dynamic(widgets, widget_state);
        return widgets;
    }

    function get_widgets() {
        return widgets;
    }

    function current_list() {
        var modal = get_modal();
        if (!modal) { build_widgets(); }
        return modal ? modal.widgets : widgets;
    }

    function widget_by_action(action) {
        return AGWidgets.by_action(current_list(), action);
    }

    function widget_center(action) {
        return AGWidgets.center_in_canvas(widget_by_action(action), frame(), AGLayout.to_canvas);
    }

    function move_focus(dir) {
        var next = AGWidgets.next_focus(current_list(), get_focus_action(), dir);
        if (!next) { return; }
        set_focus_action(next.action);
        if (scrollable_widget(next)) {
            var screen = get_screen();
            var layout = current_layout();
            var offset = scroll_gesture.reveal(screen, layout, next, scroll_offset());
            set_scroll_target(screen, offset, false);
            build_widgets();
        }
    }

    function activate_focused() {
        var focus_action = get_focus_action();
        if (focus_action) { activate(focus_action); }
    }

    return {
        wrap_text: wrap_text,
        current_layout: current_layout,
        scroll_offset: scroll_offset,
        scroll_target: scroll_target,
        set_scroll_target: set_scroll_target,
        clamp_current_scroll: clamp_current_scroll,
        scrollable_widget: scrollable_widget,
        invalidate_caches: invalidate_caches,
        build_widgets: build_widgets,
        get_widgets: get_widgets,
        current_list: current_list,
        widget_by_action: widget_by_action,
        widget_center: widget_center,
        move_focus: move_focus,
        activate_focused: activate_focused
    };
}
