import { AG_VERSION } from '../core/version.mjs';
import { createRunLoop } from '../core/run-loop.mjs';
import { createGuide } from './guide.mjs';
import { createGuideFlow } from './guide-flow.mjs';
import { createModalFlow } from './modal-flow.mjs';
import { createNavigation } from './navigation.mjs';
import { createAttemptFlow } from './attempt-flow.mjs';
import { createFrameFlow } from './frame-flow.mjs';
import { createMenuActions } from './menu-actions.mjs';
import { createInput } from './input.mjs';
import { createKeyboard } from './keyboard.mjs';
import { createPointer } from './pointer.mjs';
import { createWidgets } from './widgets.mjs';
import { createWidgetFlow } from './widget-flow.mjs';
import { createAccessibility } from './accessibility.mjs';
import { createMenuScreens } from './menu-screens.mjs';
import { createOverlayScreens } from './overlay-screens.mjs';
import { createGameScreen } from './game-screen.mjs';
import { createGameActions } from './game-actions.mjs';
import { createSave, SAVE_KEY } from '../core/save.mjs';
import { createAudio } from '../audio/engine.mjs';

(function() {
    if (typeof document === 'undefined') { return; }

    var AGAUDIO = createAudio();
    var AGSave = createSave({
        LEVELS: LEVELS,
        VEGETABLES: VEGETABLES,
        BUYABLES: BUYABLES,
        default_options: default_options,
        credit_coin_wallet: credit_coin_wallet,
        roll_vegetable_levels: roll_vegetable_levels
    });
    var validate_save = AGSave.validate_save;
    var apply_win_rewards = AGSave.apply_win_rewards;
    var fresh_save = AGSave.fresh_save;
    var AGGuide = createGuide({
        LEVELS: LEVELS,
        CELL_CUT_GRASS: CELL_CUT_GRASS,
        CELL_CARROT_CUT: CELL_CARROT_CUT,
        CELL_BUSH_CUT: CELL_BUSH_CUT,
        CELL_MINE: CELL_MINE,
        CELL_TOGGLE: CELL_TOGGLE
    });
    var AGWidgets = createWidgets({ LEVELS: LEVELS, option_level: option_level });
    var AGRunLoop = createRunLoop({ step_run: step_run, tick_timer: tick_timer });
    var els = {};
    var renderer = null;
    var save = null;
    var tier = 0;
    var map = null;
    var run = null;
    var run_loop = AGRunLoop.create(null);
    var selected = { type: 'arrow', dir: 1 };
    var screen = 'intro';
    var focus_action = null;
    var hover_action = null;
    var pressed_action = null;
    var pressed_at = 0;
    var modal = null;
    var scroll_gesture = AGGestures.create_scroll(['levels', 'shop', 'settings']);
    var AGWidgetFlow = createWidgetFlow({
        AG_VERSION: AG_VERSION,
        LEVELS: LEVELS,
        BUYABLES: BUYABLES,
        AGLayout: AGLayout,
        AGWidgets: AGWidgets,
        scroll_gesture: scroll_gesture,
        activate: function(action) { AGMenuActions.activate(action); },
        get_screen: function() { return screen; },
        get_modal: function() { return modal; },
        get_save: function() { return save; },
        get_run: function() { return run; },
        get_renderer: function() { return renderer; },
        get_elements: function() { return els; },
        get_focus_action: function() { return focus_action; },
        set_focus_action: function(value) { focus_action = value; },
        get_hover_action: function() { return hover_action; },
        get_pressed_action: function() { return pressed_action; },
        get_pressed_at: function() { return pressed_at; },
        frame: frame,
        fw: fw,
        fh: fh,
        ui_s: ui_s,
        ts: ts
    });
    var DIR_LABEL = ['haut', 'droite', 'bas', 'gauche'];
    var AGAccessibility = createAccessibility({
        CELL_WALL: CELL_WALL,
        CELL_WALL_DOWN: CELL_WALL_DOWN,
        VEGETABLE_BY_ID: VEGETABLE_BY_ID,
        DIR_LABEL: DIR_LABEL,
        coord_label: coord_label,
        get_elements: function() { return els; },
        get_run: function() { return run; },
        get_map: function() { return map; },
        get_tier: function() { return tier; },
        get_screen: function() { return screen; }
    });
    var AGGuideFlow = createGuideFlow({
        AGGuide: AGGuide,
        AGLayout: AGLayout,
        scroll_gesture: scroll_gesture,
        input_blocked: input_blocked,
        get_save: function() { return save; },
        get_map: function() { return map; },
        get_modal: function() { return modal; },
        set_modal: function(value) { modal = value; },
        get_focus_action: function() { return focus_action; },
        set_focus_action: function(value) { focus_action = value; },
        set_hover_action: function(value) { hover_action = value; },
        set_pressed_action: function(value) { pressed_action = value; },
        get_renderer: function() { return renderer; },
        fw: fw,
        fh: fh,
        guide_scale: guide_scale,
        wrap_text: AGWidgetFlow.wrap_text,
        announce: AGAccessibility.announce,
        announce_level: AGAccessibility.announce_level,
        persist: function() { AGMenuActions.persist(); }
    });
    var AGModalFlow = createModalFlow({
        AGLayout: AGLayout,
        audio: AGAUDIO,
        get_modal: function() { return modal; },
        set_modal: function(value) { modal = value; },
        set_focus_action: function(value) { focus_action = value; },
        get_renderer: function() { return renderer; },
        fw: fw,
        fh: fh,
        ui_s: ui_s,
        ts: ts,
        frame: frame,
        wrap_text: AGWidgetFlow.wrap_text
    });
    var AGNavigation = createNavigation({
        get_transition: function() { return typeof AGTransition !== 'undefined' ? AGTransition : null; },
        get_screen: function() { return screen; },
        set_screen: function(value) { screen = value; },
        get_renderer: function() { return renderer; },
        get_elements: function() { return els; },
        set_modal: function(value) { modal = value; },
        scroll_gesture: scroll_gesture,
        clear_guides: AGGuideFlow.clear_guides,
        invalidate_caches: AGWidgetFlow.invalidate_caches,
        set_focus_action: function(value) { focus_action = value; },
        audio: AGAUDIO
    });
    var LOST_LABEL = {
        mur: 'Toudou a heurté un mur !',
        mine: 'Toudou a fait exploser une mine !',
        sortie: 'Toudou est sorti du plateau !',
        boucle: 'Toudou tourne en rond !',
        stop: 'Course arrêtée !',
        temps: 'Temps écoulé !'
    };
    var AGAttemptFlow = createAttemptFlow({
        LEVELS: LEVELS,
        VEGETABLES: VEGETABLES,
        LOST_LABEL: LOST_LABEL,
        AGRunLoop: AGRunLoop,
        run_loop: run_loop,
        generate_map: generate_map,
        new_run: new_run,
        score_run: score_run,
        stars_for: stars_for,
        apply_win_rewards: apply_win_rewards,
        get_save: function() { return save; },
        get_tier: function() { return tier; },
        set_tier: function(value) { tier = value; },
        get_map: function() { return map; },
        set_map: function(value) { map = value; },
        get_run: function() { return run; },
        set_run: function(value) { run = value; },
        get_renderer: function() { return renderer; },
        get_screen: function() { return screen; },
        get_modal: function() { return modal; },
        set_modal: function(value) { modal = value; },
        get_last_ts: function() { return AGFrameFlow.get_last_ts(); },
        set_focus_action: function(value) { focus_action = value; },
        set_hover_action: function(value) { hover_action = value; },
        set_pressed_action: function(value) { pressed_action = value; },
        clear_guides: AGGuideFlow.clear_guides,
        queue_guides: AGGuideFlow.queue_guides,
        update_mirror: AGAccessibility.update_mirror,
        announce_level: AGAccessibility.announce_level,
        announce: AGAccessibility.announce,
        persist: function() { AGMenuActions.persist(); },
        veg_label: AGAccessibility.veg_label,
        seed_from_hash: function() { return AGMenuActions.seed_from_hash(); },
        open_modal: AGModalFlow.open_modal,
        show_screen: AGNavigation.show_screen
    });
    var AGGameActions = createGameActions({
        get_run: function() { return run; },
        get_selected: function() { return selected; },
        get_renderer: function() { return renderer; },
        placement_decision: placement_decision,
        occupied_at: occupied_at,
        place_arrow: place_arrow,
        remove_arrow: remove_arrow,
        place_katana: place_katana,
        remove_katana: remove_katana,
        launch_run: launch_run,
        stop_run: stop_run,
        audio: AGAUDIO,
        announce: AGAccessibility.announce,
        coord_label: coord_label,
        DIR_LABEL: DIR_LABEL,
        on_state_change: AGAttemptFlow.on_state_change
    });
    var AGInput = createInput({
        get_canvas: function() { return els.canvas; },
        get_frame: frame,
        to_frame: AGLayout.to_frame,
        pick_widget: AGLayout.pick_widget,
        point_in_rect: AGLayout.point_in_rect
    });
    var AGKeyboard = createKeyboard();
    var AGPointer = createPointer({
        get_canvas: function() { return els.canvas; },
        input: AGInput,
        pick: pick,
        scroll_gesture: scroll_gesture,
        placement_decision: placement_decision,
        occupied_at: occupied_at,
        remove_arrow: remove_arrow,
        audio: AGAUDIO,
        input_blocked: input_blocked,
        current_layout: AGWidgetFlow.current_layout,
        build_widgets: AGWidgetFlow.build_widgets,
        try_place: AGGameActions.try_place,
        activate: function(action) { AGMenuActions.activate(action); },
        announce: AGAccessibility.announce,
        coord_label: coord_label
    });
    var AGMenuScreens = createMenuScreens({
        VEGETABLES: VEGETABLES,
        option_level: option_level,
        get_save: function() { return save; },
        get_widgets: AGWidgetFlow.get_widgets,
        widget_by_action: AGWidgetFlow.widget_by_action,
        current_layout: AGWidgetFlow.current_layout,
        fw: fw,
        ux: ux,
        ts: ts,
        scroll_offset: AGWidgetFlow.scroll_offset,
        clamp_current_scroll: AGWidgetFlow.clamp_current_scroll
    });
    var AGOverlayScreens = createOverlayScreens({
        guide_title: AGGuide.TITLE,
        get_modal: function() { return modal; },
        guide_page: AGGuideFlow.guide_page,
        get_focus_action: function() { return focus_action; },
        get_hover_action: function() { return hover_action; },
        fw: fw,
        ts: ts
    });
    var AGGameScreen = createGameScreen({
        current_layout: AGWidgetFlow.current_layout,
        widget_by_action: AGWidgetFlow.widget_by_action,
        ux: ux,
        ts: ts,
        get_run: function() { return run; },
        get_map: function() { return map; },
        get_selected: function() { return selected; },
        arrow_angle_for: arrow_angle_for
    });
    var AGFrameFlow = createFrameFlow({
        AGRunLoop: AGRunLoop,
        run_loop: run_loop,
        scroll_gesture: scroll_gesture,
        AGWidgetFlow: AGWidgetFlow,
        AGMenuScreens: AGMenuScreens,
        AGOverlayScreens: AGOverlayScreens,
        AGGameScreen: AGGameScreen,
        AGGuideFlow: AGGuideFlow,
        AGAttemptFlow: AGAttemptFlow,
        get_screen: function() { return screen; },
        get_run: function() { return run; },
        get_modal: function() { return modal; },
        get_renderer: function() { return renderer; },
        announce: AGAccessibility.announce,
        request_animation_frame: function(callback) { requestAnimationFrame(callback); }
    });
    var AGMenuActions = createMenuActions({
        LEVELS: LEVELS,
        VEGETABLES: VEGETABLES,
        SAVE_KEY: SAVE_KEY,
        validate_save: validate_save,
        fresh_save: fresh_save,
        load_json: load_json,
        save_json: save_json,
        remove_raw: remove_raw,
        roll_vegetable_levels: roll_vegetable_levels,
        buy_option: buy_option,
        get_save: function() { return save; },
        set_save: function(value) { save = value; },
        get_modal: function() { return modal; },
        get_run: function() { return run; },
        set_selected: function(value) { selected = value; },
        get_hash: function() { return location.hash || ''; },
        random: function() { return Math.random(); },
        AGModalFlow: AGModalFlow,
        AGNavigation: AGNavigation,
        AGGuideFlow: AGGuideFlow,
        AGGameActions: AGGameActions,
        AGAttemptFlow: AGAttemptFlow,
        AGWidgetFlow: AGWidgetFlow,
        audio: AGAUDIO,
        announce: AGAccessibility.announce,
        refresh_hover: refresh_hover
    });

    // Screen-pair transition policy lives in AGTransition.for_pair (src/render/transition.js)
    // — the single source of truth for which switches animate and in which
    // direction. Nothing here duplicates it.

    function $(id) { return document.getElementById(id); }
    function coord_label(x, y) { return String.fromCharCode(65 + x) + (y + 1); }
    function ui_s() { return renderer.uiLayout.scale; }
    function guide_scale() { return AGLayout.guide_scale(fh(), ui_s()); }
    function ux(n) { return Math.round(n * renderer.uiLayout.scale); }
    function ts(n) { return Math.max(1, Math.round(n * renderer.uiLayout.scale)); }
    // The canvas is full-bleed; all UI geometry (layouts, widgets, drawing)
    // lives in the safe frame the renderer derives from the safe-area insets.
    // fw()/fh() are the FRAME size, and the UI draw runs translated by the
    // frame origin (Renderer.draw_ui_framed in src/ui/frame.js).
    // Conversions between canvas and frame space go through AGLayout.to_frame
    // / AGLayout.to_canvas — never hand-rolled arithmetic. The renderer
    // constructor always sets ui_frame, so no fallback here.
    function frame() { return renderer.ui_frame; }
    function fw() { return renderer.ui_frame.w; }
    function fh() { return renderer.ui_frame.h; }

    // Canonical input gate: while a transition overlay covers the canvas, no
    // pointer or keyboard input reaches the game. Named here so every handler
    // shares one policy instead of copy-pasting the check. No-op when the
    // transition module is absent (Renderer.prototype.transition_active
    // defaults to false). Handlers may do idempotent pre-gate side effects
    // (AGAUDIO.unlock, e.preventDefault) before checking — those are safe
    // during transitions; everything after the gate must not run.
    function input_blocked() {
        return renderer.transition_active();
    }

    function pick(clientX, clientY) {
        return AGInput.pick(clientX, clientY, {
            current_layout: AGWidgetFlow.current_layout,
            current_list: AGWidgetFlow.current_list,
            scrollable_widget: AGWidgetFlow.scrollable_widget,
            modal: modal,
            screen: screen,
            run: run,
            renderer: renderer
        });
    }

    function pointer_event_state() {
        return {
            renderer: renderer,
            screen: screen,
            modal: modal,
            run: run,
            selected: selected,
            set_hover_action: function(value) { hover_action = value; },
            set_pressed: function(action, at) { pressed_action = action; pressed_at = at; }
        };
    }

    function on_pointer_down(e) {
        AGPointer.on_pointer_down(e, pointer_event_state());
    }

    function on_pointer_move(e) {
        AGPointer.on_pointer_move(e, pointer_event_state());
    }

    function on_pointer_up(e) {
        AGPointer.on_pointer_up(e, pointer_event_state());
    }

    function on_pointer_leave() {
        AGPointer.on_pointer_leave(pointer_event_state());
    }

    function on_pointer_cancel(e) {
        AGPointer.on_pointer_cancel(e, pointer_event_state());
    }

    function refresh_hover() {
        AGPointer.refresh_hover(pointer_event_state());
    }

    function on_context(e) {
        AGPointer.on_context(e, pointer_event_state());
    }

    function on_wheel(e) {
        AGInput.wheel(e, {
            input_blocked: input_blocked,
            modal: modal,
            screen: screen,
            current_layout: AGWidgetFlow.current_layout,
            scroll_target: AGWidgetFlow.scroll_target,
            set_scroll_target: AGWidgetFlow.set_scroll_target
        });
    }

    function on_key(e) {
        AGKeyboard.on_key(e, {
            unlock_audio: function() { AGAUDIO.unlock(); },
            input_blocked: input_blocked,
            toggle_sound: AGMenuActions.toggle_sound,
            modal: modal,
            set_modal: function(value) { modal = value; },
            close_guide: AGGuideFlow.close_guide,
            set_guide_page: AGGuideFlow.set_guide_page,
            move_focus: AGWidgetFlow.move_focus,
            activate_focused: AGWidgetFlow.activate_focused,
            screen: screen,
            run: run,
            renderer: renderer,
            map: map,
            set_selected: function(value) { selected = value; },
            refresh_hover: refresh_hover,
            focus_action: focus_action,
            set_focus_action: function(value) { focus_action = value; },
            try_place: AGGameActions.try_place,
            do_stop: AGGameActions.do_stop,
            do_launch: AGGameActions.do_launch,
            new_attempt: AGAttemptFlow.new_attempt,
            rand_seed: AGMenuActions.rand_seed,
            show_screen: AGNavigation.show_screen,
            esc_back: AGNavigation.esc_back
        });
    }


    function slice_header_logo() {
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

    function boot() {
        els = {
            canvas: $('board-canvas'),
            status: $('game-status'),
            mirror: $('board-mirror')
        };
        AGMenuActions.load_save();
        renderer = new Renderer(els.canvas);
        renderer.ui_draw = AGFrameFlow.draw_ui;
        renderer.on_event = function(kind, ev) {
            AGAUDIO.event(kind, ev);
            if (kind === 'toggle' || kind === 'move' || kind === 'auto_launch') { AGAccessibility.update_mirror(); }
        };

        els.canvas.addEventListener('pointerdown', on_pointer_down);
        els.canvas.addEventListener('pointermove', on_pointer_move);
        els.canvas.addEventListener('pointerup', on_pointer_up);
        els.canvas.addEventListener('pointerleave', on_pointer_leave);
        els.canvas.addEventListener('pointercancel', on_pointer_cancel);
        els.canvas.addEventListener('contextmenu', on_context);
        els.canvas.addEventListener('wheel', on_wheel, { passive: false });
        document.addEventListener('keydown', on_key);
        document.addEventListener('pointerdown', function() { AGAUDIO.unlock(); });

        // Resize handling, coalesced: the ResizeObserver (canvas box) and the
        // window resize event (viewport + safe-area insets) often fire for the
        // SAME change, and renderer.resize() reads the insets through a DOM
        // probe — a forced style recalc. Requests only set a flag that the
        // renderer consumes at the top of its next frame(), BEFORE the draw:
        // assigning canvas.width/height clears the bitmap, and presenting that
        // cleared state for one composited frame was the blue flash on resize
        // (the old code resized in a standalone rAF that ran AFTER the draw).
        // No orientationchange listener: the trailing resize event covers
        // rotation (and firing earlier would read stale mid-rotation metrics).
        function schedule_resize() { renderer.request_resize(); }
        if (typeof ResizeObserver !== 'undefined') {
            var ro = new ResizeObserver(schedule_resize);
            ro.observe(els.canvas);
        }
        // The insets can change without the canvas box changing (orientation
        // swap, or the installed app growing to the full screen shortly after
        // launch), so viewport resizes must re-run resize() too.
        window.addEventListener('resize', schedule_resize);

        renderer.load(function() {
            slice_header_logo();
            AGNavigation.show_screen('intro');
            // Attempt title autoplay when enabled; pointer/key retry if suspended.
            if (save.settings.music) { AGAUDIO.unlock(); }
            requestAnimationFrame(AGFrameFlow.loop);
        });

        if (/[#&]debug/.test(location.hash || '')) {
            window.__AG = {
                audio: function() { return AGAUDIO; },
                place_at: function(x, y, dir) { selected = { type: 'arrow', dir: dir !== undefined ? dir : 1 }; AGGameActions.try_place(x, y); },
                katana_at: function(x, y) { selected = { type: 'katana' }; AGGameActions.try_place(x, y); },
                launch_run: AGGameActions.do_launch,
                frame: AGFrameFlow.tick_once,
                transitioning: function() {
                    return renderer.transition_active();
                },
                start_level: AGAttemptFlow.start_level,
                tap: function(fx, fy) {
                    var r = els.canvas.getBoundingClientRect();
                    on_pointer_down({ button: 0, clientX: r.left + fx, clientY: r.top + fy, pointerId: 1 });
                    on_pointer_up({ button: 0, clientX: r.left + fx, clientY: r.top + fy, pointerId: 1 });
                },
                tap_world: function(wx, wy) {
                    var r = els.canvas.getBoundingClientRect();
                    // World px -> canvas px via the canonical converter, with
                    // the world origin (worldX/worldY) as the offset.
                    var p = AGLayout.to_canvas({
                        x: (wx - renderer.camera.x) * renderer.zoom,
                        y: (wy - renderer.camera.y) * renderer.zoom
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
                    var r = els.canvas.getBoundingClientRect();
                    on_pointer_move({
                        clientX: r.left + fx,
                        clientY: r.top + fy
                    });
                },
                pick_fb: function(fx, fy) {
                    var r = els.canvas.getBoundingClientRect();
                    return pick(r.left + fx, r.top + fy);
                },
                widgets: function() {
                    // Canvas CSS px (AGLayout.to_canvas) so debug taps line up.
                    return AGWidgetFlow.current_list().map(function(w) {
                        var c = AGLayout.to_canvas({ x: w.x, y: w.y }, frame());
                        return { action: w.action, x: c.x, y: c.y, w: w.w, h: w.h, disabled: !!w.disabled, label: w.label || '' };
                    });
                },
                state: function() {
                    return {
                        screen: screen,
                        state: run && run.state,
                        reason: run && run.reason,
                        map: map,
                        run: run,
                        save: save,
                        level_label: 'Niveau ' + (tier + 1),
                        status: els.status.textContent,
                        modal_title: modal ? modal.titleLines.join(' ') : '',
                        modal_hidden: !modal,
                        focus: focus_action,
                        hover: hover_action,
                        toudou_anim: renderer ? renderer.toudou.anim : null,
                        toudou_poof: !!(renderer && renderer.toudou.poof),
                        intro_stroll: !!(renderer && renderer.introToudou),
                        intro_phaseT: renderer && renderer.introToudou ? renderer.introToudou.phaseT : null,
                        menu_glints: renderer ? renderer.waterGlints.length : -1,
                        butterfly: !!(renderer && renderer.butterfly),
                        butterfly_phaseT: renderer && renderer.butterfly ? renderer.butterfly.phaseT : null,
                        butterfly_mode: renderer && renderer.butterfly ? renderer.butterfly.mode : null
                    };
                }
            };
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
