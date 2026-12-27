export function createDebugFlow({
    document, window, get_hash, AGLayout,
    AGAUDIO, AGGameActions, AGFrameFlow, AGAttemptFlow, AGWidgetFlow,
    get_renderer, get_elements,
    get_screen, get_run, get_map, get_save, get_tier, get_modal,
    get_focus_action, get_hover_action,
    set_selected, on_pointer_down, on_pointer_up, on_pointer_move, on_key,
    pick, frame
}) {
    function slice_header_logo() {
        var renderer = get_renderer();
        var imgs = document.querySelectorAll('.header-logo img');
        if (!imgs.length || !renderer.atlas) { return; }
        var f = renderer.frames && renderer.frames['toudou-idle'];
        if (!f) { return; }
        var c = document.createElement('canvas');
        c.width = f.w; c.height = f.h;
        var cx = c.getContext('2d');
        cx.imageSmoothingEnabled = false;
        cx.drawImage(renderer.atlas, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
        var uri = c.toDataURL('image/png');
        for (var i = 0; i < imgs.length; i++) { imgs[i].src = uri; }
    }

    function install_debug_harness() {
        if (!/[#&]debug/.test(get_hash() || '')) { return; }
        window.__AG = {
            audio: function() { return AGAUDIO; },
            place_at: function(x, y, dir) { set_selected({ type: 'arrow', dir: dir !== undefined ? dir : 1 }); AGGameActions.try_place(x, y); },
            katana_at: function(x, y) { set_selected({ type: 'katana' }); AGGameActions.try_place(x, y); },
            launch_run: AGGameActions.do_launch,
            frame: AGFrameFlow.tick_once,
            transitioning: function() {
                return get_renderer().transition_active();
            },
            start_level: AGAttemptFlow.start_level,
            tap: function(fx, fy) {
                var r = get_elements().canvas.getBoundingClientRect();
                on_pointer_down({ button: 0, clientX: r.left + fx, clientY: r.top + fy, pointerId: 1 });
                on_pointer_up({ button: 0, clientX: r.left + fx, clientY: r.top + fy, pointerId: 1 });
            },
            tap_world: function(wx, wy) {
                var renderer = get_renderer();
                var r = get_elements().canvas.getBoundingClientRect();
                // Same transform as the game draw: camera rounded to whole
                // world px (see screen_to_world in camera.mjs).
                var p = AGLayout.to_canvas({
                    x: (wx - Math.round(renderer.camera.x)) * renderer.boardZoom,
                    y: (wy - Math.round(renderer.camera.y)) * renderer.boardZoom
                }, { x: renderer.uiLayout.worldX, y: renderer.uiLayout.worldY });
                on_pointer_down({ button: 0, clientX: r.left + p.x, clientY: r.top + p.y, pointerId: 1 });
                on_pointer_up({ button: 0, clientX: r.left + p.x, clientY: r.top + p.y, pointerId: 1 });
            },
            tap_action: function(action) {
                var w = AGWidgetFlow.widget_by_action(action);
                if (!w || w.disabled) { return false; }
                var c = AGLayout.to_canvas({ x: w.x + w.w / 2, y: w.y + w.h / 2 }, frame());
                window.__AG.tap(c.x, c.y);
                return true;
            },
            key: function(k, opts) { on_key({ key: k, repeat: !!(opts && opts.repeat), preventDefault: function() {} }); },
            move: function(fx, fy) {
                var r = get_elements().canvas.getBoundingClientRect();
                on_pointer_move({
                    clientX: r.left + fx,
                    clientY: r.top + fy
                });
            },
            pick_fb: function(fx, fy) {
                var r = get_elements().canvas.getBoundingClientRect();
                return pick(r.left + fx, r.top + fy);
            },
            widgets: function() {
                return AGWidgetFlow.current_list().map(function(w) {
                    var c = AGLayout.to_canvas({ x: w.x, y: w.y }, frame());
                    return { action: w.action, x: c.x, y: c.y, w: w.w, h: w.h, disabled: !!w.disabled, label: w.label || '' };
                });
            },
            state: function() {
                var renderer = get_renderer();
                var run = get_run();
                var modal = get_modal();
                return {
                    screen: get_screen(),
                    state: run && run.state,
                    reason: run && run.reason,
                    map: get_map(),
                    run: run,
                    save: get_save(),
                    level_label: 'Niveau ' + (get_tier() + 1),
                    status: get_elements().status.textContent,
                    modal_title: modal ? modal.titleLines.join(' ') : '',
                    modal_hidden: !modal,
                    focus: get_focus_action(),
                    hover: get_hover_action(),
                    toudou_anim: renderer ? renderer.toudou.anim : null,
                    toudou_poof: !!(renderer && renderer.toudou.poof),
                    intro_stroll: !!(renderer && renderer.introToudou),
                    intro_phaseT: renderer && renderer.introToudou ? renderer.introToudou.phaseT : null,
                    menu_glints: renderer ? renderer.active_bg_state().glints.length : -1,
                    board_zoom: renderer ? renderer.boardZoom : null,
                    board_zoom_min: renderer ? renderer.min_board_zoom() : null,
                    board_zoom_max: renderer ? renderer.max_board_zoom() : null,
                    ui_scale: renderer ? renderer.zoom : null,
                    butterfly: !!(renderer && renderer.butterfly),
                    butterfly_phaseT: renderer && renderer.butterfly ? renderer.butterfly.phaseT : null,
                    butterfly_mode: renderer && renderer.butterfly ? renderer.butterfly.mode : null
                };
            },
            modal_info: function() {
                var m = get_modal();
                if (!m) { return null; }
                return {
                    title: m.titleLines ? m.titleLines.join(' ') : '',
                    guide: !!m.guide,
                    x: m.x, y: m.y, w: m.w, h: m.h,
                    maxScroll: m.maxScroll || 0,
                    scrollOffset: m.scrollOffset || 0,
                    contentTop: m.contentTop,
                    contentViewportH: m.contentViewportH,
                    layoutKey: m.layoutKey || ''
                };
            }
        };
    }

    return {
        slice_header_logo: slice_header_logo,
        install_debug_harness: install_debug_harness
    };
}
