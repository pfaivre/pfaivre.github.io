import { AG_VERSION } from '../core/version.mjs';
import { load_json, save_json, remove_raw } from '../core/storage.mjs';
import { LEVELS, VEGETABLES, VEGETABLE_BY_ID } from '../core/levels.mjs';
import { RELEASE_NOTES, RELEASE_NOTES_CAP } from '../core/release-notes.mjs';
import {
    CELL_START, CELL_WALL, CELL_WALL_DOWN, CELL_CUT_GRASS, CELL_CARROT_CUT, CELL_BUSH_CUT,
    CELL_MINE, CELL_TOGGLE, CELL_VEGETABLE, COIN_VALUES,
    is_carrot_cell, is_bush_cell, is_cut_cell,
    BUYABLES, default_options, credit_coin_wallet, option_level, buy_option,
    step_run, tick_timer, new_run, score_run, stars_for,
    placement_decision, occupied_at,
    place_arrow, remove_arrow, place_katana, remove_katana,
    launch_run, stop_run
} from '../core/engine.mjs';
import { generate_map, roll_vegetable_levels } from '../core/map-generator.mjs';
import { SPRITES } from '../generated/sprites-pixel-data.mjs';
import { AGLayout } from './layout.mjs';
import { AGIntroLayout } from './intro-layout.mjs';
import { AGGestures } from './gestures.mjs';
// Render layer: import Renderer and all prototype extension modules.
// The extension modules import Renderer from renderer.mjs and add methods
// to its prototype as a side effect. Import order ensures all extensions
// are applied before boot() constructs the first Renderer.
import { Renderer, arrow_angle_for, CELL } from '../render/renderer.mjs';
import { theme_for_tier } from '../render/themes.mjs';
import '../render/camera.mjs';
import '../render/sprites.mjs';
import '../render/text.mjs';
import '../render/particles.mjs';
import '../render/effects.mjs';
import '../render/toudou.mjs';
import '../render/butterfly.mjs';
import '../render/board.mjs';
import '../render/background.mjs';
import '../render/ui.mjs';
import { AGTransition } from '../render/transition.mjs';
import '../ui/frame.mjs';
import { createRunLoop } from '../core/run-loop.mjs';
import { createGuide } from './guide.mjs';
import { createGuideFlow } from './guide-flow.mjs';
import { createModalFlow } from './modal-flow.mjs';
import { createNavigation } from './navigation.mjs';
import { createAttemptFlow } from './attempt-flow.mjs';
import { createFrameFlow } from './frame-flow.mjs';
import { createMenuActions } from './menu-actions.mjs';
import { createDebugFlow } from './debug-flow.mjs';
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
import { createSave, SAVE_KEY, RENDER_QUALITY_CYCLE } from '../core/save.mjs';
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
        CELL: CELL,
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
        VEGETABLES: VEGETABLES,
        BUYABLES: BUYABLES,
        SPRITES: SPRITES,
        AGLayout: AGLayout,
        AGIntroLayout: AGIntroLayout,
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
        CELL_START: CELL_START,
        CELL_WALL: CELL_WALL,
        CELL_WALL_DOWN: CELL_WALL_DOWN,
        CELL_MINE: CELL_MINE,
        CELL_TOGGLE: CELL_TOGGLE,
        CELL_VEGETABLE: CELL_VEGETABLE,
        COIN_VALUES: COIN_VALUES,
        VEGETABLE_BY_ID: VEGETABLE_BY_ID,
        DIR_LABEL: DIR_LABEL,
        coord_label: coord_label,
        is_carrot_cell: is_carrot_cell,
        is_bush_cell: is_bush_cell,
        is_cut_cell: is_cut_cell,
        get_elements: function() { return els; },
        get_run: function() { return run; },
        get_map: function() { return map; },
        get_tier: function() { return tier; },
        get_screen: function() { return screen; },
        get_renderer: function() { return renderer; }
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
        AGGestures: AGGestures,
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
        get_transition: function() { return AGTransition; },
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
        update_mirror: AGAccessibility.update_mirror,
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
        update_mirror: AGAccessibility.update_mirror,
        coord_label: coord_label
    });
    var AGMenuScreens = createMenuScreens({
        VEGETABLES: VEGETABLES,
        wrap_text: AGWidgetFlow.wrap_text,
        option_level: option_level,
        get_save: function() { return save; },
        get_widgets: AGWidgetFlow.get_widgets,
        widget_by_action: AGWidgetFlow.widget_by_action,
        current_layout: AGWidgetFlow.current_layout,
        fw: fw,
        ux: ux,
        ts: ts,
        scroll_offset: AGWidgetFlow.scroll_offset,
        clamp_current_scroll: AGWidgetFlow.clamp_current_scroll,
        theme_for_tier: theme_for_tier,
        RENDER_QUALITY_CYCLE: RENDER_QUALITY_CYCLE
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
        AGModalFlow: AGModalFlow,
        AGAttemptFlow: AGAttemptFlow,
        get_screen: function() { return screen; },
        get_run: function() { return run; },
        get_modal: function() { return modal; },
        get_renderer: function() { return renderer; },
        announce: AGAccessibility.announce,
        update_timer_mirror: AGAccessibility.update_timer_mirror,
        request_animation_frame: function(callback) { requestAnimationFrame(callback); }
    });
    var AGMenuActions = createMenuActions({
        LEVELS: LEVELS,
        VEGETABLES: VEGETABLES,
        SAVE_KEY: SAVE_KEY,
        RELEASE_NOTES: RELEASE_NOTES,
        RELEASE_NOTES_CAP: RELEASE_NOTES_CAP,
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
        refresh_hover: refresh_hover,
        RENDER_QUALITY_CYCLE: RENDER_QUALITY_CYCLE,
        apply_render_quality: apply_render_quality
    });
    var AGDebugFlow = createDebugFlow({
        document: document,
        window: window,
        get_hash: function() { return location.hash || ''; },
        AGLayout: AGLayout,
        AGAUDIO: AGAUDIO,
        AGGameActions: AGGameActions,
        AGFrameFlow: AGFrameFlow,
        AGAttemptFlow: AGAttemptFlow,
        AGWidgetFlow: AGWidgetFlow,
        get_renderer: function() { return renderer; },
        get_elements: function() { return els; },
        get_screen: function() { return screen; },
        get_run: function() { return run; },
        get_map: function() { return map; },
        get_save: function() { return save; },
        get_tier: function() { return tier; },
        get_modal: function() { return modal; },
        get_focus_action: function() { return focus_action; },
        get_hover_action: function() { return hover_action; },
        set_selected: function(value) { selected = value; },
        on_pointer_down: on_pointer_down,
        on_pointer_up: on_pointer_up,
        on_pointer_move: on_pointer_move,
        on_key: on_key,
        pick: pick,
        frame: frame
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
            modal_drag_begin: AGModalFlow.modal_drag_begin,
            modal_drag_move: AGModalFlow.modal_drag_move,
            modal_drag_end: AGModalFlow.modal_drag_end,
            modal_drag_cancel: AGModalFlow.modal_drag_cancel,
            set_hover_action: function(value) { hover_action = value; },
            set_pressed: function(action, at) { pressed_action = action; pressed_at = at; }
        };
    }

    function on_pointer_down(e) {
        // Any pointer press breaks a wheel-zoom accumulation in progress:
        // the remainder must not fire a stale detent step afterwards.
        AGInput.reset_wheel_zoom();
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

    function apply_render_quality(setting) {
        if (!renderer) { return; }
        renderer.renderQuality = setting;
        // Coalesce the backing-store reset with the next repaint, just like
        // viewport resizes, instead of exposing a cleared canvas between frames.
        renderer.request_resize();
    }

    function on_context(e) {
        AGPointer.on_context(e, pointer_event_state());
    }

    function on_wheel(e) {
        AGInput.wheel(e, {
            input_blocked: input_blocked,
            modal: modal,
            screen: screen,
            renderer: renderer,
            current_layout: AGWidgetFlow.current_layout,
            scroll_target: AGWidgetFlow.scroll_target,
            set_scroll_target: AGWidgetFlow.set_scroll_target,
            scroll_modal_by: AGModalFlow.scroll_modal_by
        });
    }

    function on_key(e) {
        // Same wheel-accumulation reset as pointer presses (see above).
        AGInput.reset_wheel_zoom();
        AGKeyboard.on_key(e, {
            unlock_audio: function() { AGAUDIO.unlock(); },
            input_blocked: input_blocked,
            announce: AGAccessibility.announce,
            update_mirror: AGAccessibility.update_mirror,
            coord_label: coord_label,
            toggle_sound: AGMenuActions.toggle_sound,
            modal: modal,
            set_modal: function(value) { modal = value; },
            close_guide: AGGuideFlow.close_guide,
            set_guide_page: AGGuideFlow.set_guide_page,
            scroll_modal_by: AGModalFlow.scroll_modal_by,
            scroll_modal_to: AGModalFlow.scroll_modal_to,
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


    function boot() {
        els = {
            canvas: $('board-canvas'),
            status: $('game-status'),
            mirror: $('board-mirror')
        };
        AGMenuActions.load_save();
        renderer = new Renderer(els.canvas, save.settings.render_quality);
        renderer.ui_draw = AGFrameFlow.draw_ui;
        renderer.on_event = function(kind, ev) {
            AGAUDIO.event(kind, ev);
            // Every event that mutates what the mirror describes must refresh
            // it — including bounce, which turns Toudou (engine st.dir). In
            // untimed mode the per-second timer refresh no-ops (null second),
            // so without this the mirror keeps a stale facing (v60 review).
            if (kind === 'toggle' || kind === 'move' || kind === 'auto_launch' || kind === 'bounce') { AGAccessibility.update_mirror(); }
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
            AGDebugFlow.slice_header_logo();
            AGNavigation.show_screen('intro');
            // Attempt title autoplay when enabled; pointer/key retry if suspended.
            if (save.settings.music) { AGAUDIO.unlock(); }
            requestAnimationFrame(AGFrameFlow.loop);
        });

        AGDebugFlow.install_debug_harness();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
