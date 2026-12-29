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
        // Clear status when leaving game or entering shop, so stale
        // announcements (guide pages, purchase feedback) don't leak into
        // unrelated screens. Game entry and same-screen changes preserve
        // status for accessibility continuity.
        if (name === 'shop' || (screen === 'game' && name !== 'game')) {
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
        // Environment themes (SPEC §3.4) re-scope on every screen switch:
        // non-game screens draw the meadow, the game screen derives from the
        // retained map's tier (set_map re-derives on level entry).
        renderer.sync_theme_to_screen();
        renderer.guide_open = false;
        renderer.compute_ui_layout();
        // Board zoom (SPEC §4.6) resets to the default S on every screen
        // switch — which every level entry flows through (start_level calls
        // show_screen). Poofs and map rerolls stay on the same screen and
        // keep the player's zoom.
        renderer.reset_board_zoom();
        renderer.cancel_pan();
        // No background build here: every draw path ensures its own kind
        // lazily through the self-guarded builders (background.mjs), so a
        // game entry never bakes the previous map's island for nothing and
        // a direct or map-less entry still gets its background on the first
        // frame. set_map still builds eagerly for the new map.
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
