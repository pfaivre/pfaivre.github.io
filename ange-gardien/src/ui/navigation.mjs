export function createNavigation({
    get_transition, get_screen, set_screen, get_renderer, get_elements,
    set_modal, scroll_gesture, clear_guides, invalidate_caches,
    set_focus_action, audio
}) {
    function show_screen(name, origin) {
        var screen = get_screen();
        var transition = get_transition();
        var renderer = get_renderer();
        if (transition) {
            var policy = transition.for_pair(screen, name);
            if (policy) {
                renderer.begin_transition(policy.style, origin, policy.dir);
            }
        }
        var els = get_elements();
        if (screen === 'game' && name !== 'game') {
            els.status.textContent = '';
        }
        if (name !== 'game') { clear_guides(); }
        set_screen(name);
        set_modal(null);
        scroll_gesture.cancel();
        scroll_gesture.reset(name);
        els.canvas.style.cursor = '';
        invalidate_caches();
        renderer.screen_name = name;
        renderer.guide_open = false;
        renderer.menu_bg = (name !== 'game');
        renderer.compute_ui_layout();
        renderer.cancel_pan();
        // Game entry skips build_bg: the only caller (attempt-flow
        // start_level) synchronously follows with new_attempt -> set_map,
        // which builds the island background for the new map. Building here
        // would bake the previous map's island (or the map-less water bg)
        // for nothing — no frame can render in between (same call stack).
        if (name !== 'game') { renderer.build_bg(); }
        set_focus_action(null);
        audio.set_level(name === 'game');
    }

    function esc_back() {
        var screen = get_screen();
        if (screen === 'levels') { show_screen('intro'); }
        else if (screen !== 'intro') { show_screen('levels'); }
    }

    return {
        show_screen: show_screen,
        esc_back: esc_back
    };
}
