export function createKeyboard() {
    function move_cursor(dx, dy, state) {
        if (!state.map) { return; }
        var c = state.renderer.cursor || { x: state.map.start.x, y: state.map.start.y };
        var x = Math.max(0, Math.min(state.map.w - 1, c.x + dx));
        var y = Math.max(0, Math.min(state.map.h - 1, c.y + dy));
        state.renderer.set_cursor(x, y);
        // Keep the keyboard cursor inside the camera view (SPEC §4.2): the
        // camera leads the cursor by up to two tiles, so at board zooms above
        // the whole-grid minimum it pans before the selector reaches the
        // view edge. Placement only — during a run the camera follows Toudou.
        if (state.run && state.run.state === 'placing') { state.renderer.reveal_cell(x, y); }
        state.update_mirror();
        state.announce('Case ' + state.coord_label(x, y) + '.');
    }

    function on_key(e, state) {
        state.unlock_audio(); // idempotent, safe during transitions
        if (state.input_blocked()) { return; }
        var k = e.key;
        if (k === 'm' || k === 'M') { state.toggle_sound(); e.preventDefault(); return; }
        var modal = state.modal;
        if (modal) {
            if (k === 'Escape') {
                if (modal.guide) { state.close_guide(); } else { state.set_modal(null); }
                e.preventDefault();
                return;
            }
            if (modal.guide && (k === 'ArrowLeft' || k === 'ArrowRight')) {
                state.set_guide_page(modal.pageIndex + (k === 'ArrowRight' ? 1 : -1));
                e.preventDefault();
                return;
            }
            if (modal.guide && (k === 'Home' || k === 'End')) {
                state.set_guide_page(k === 'Home' ? 0 : modal.pages.length - 1);
                e.preventDefault();
                return;
            }
            if (!modal.guide && modal.maxScroll > 0) {
                // Scrollable modal content: PageUp/PageDown scroll by one
                // viewport, Home/End jump to the ends. Arrows keep their
                // focus-moving duty.
                if (k === 'PageDown' || k === 'PageUp') {
                    // One full viewport per page, like the wheel's page
                    // delta mode and SPEC §4.3.
                    var page = Math.max(1, modal.contentViewportH || 0);
                    state.scroll_modal_by(k === 'PageDown' ? page : -page);
                    e.preventDefault();
                    return;
                }
                if (k === 'Home' || k === 'End') {
                    state.scroll_modal_to(k === 'Home' ? 0 : modal.maxScroll);
                    e.preventDefault();
                    return;
                }
            }
            if (k === 'Tab' || k === 'ArrowRight' || k === 'ArrowDown') { state.move_focus(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
            if (k === 'ArrowLeft' || k === 'ArrowUp') { state.move_focus(-1); e.preventDefault(); return; }
            if (k === 'Enter' || k === ' ') { state.activate_focused(); e.preventDefault(); return; }
            return;
        }
        if (state.screen === 'game' && state.run) {
            if (k >= '1' && k <= '4') { state.set_selected({ type: 'arrow', dir: parseInt(k, 10) - 1 }); state.refresh_hover(); e.preventDefault(); }
            else if (k === '5') { state.set_selected({ type: 'katana' }); state.refresh_hover(); e.preventDefault(); }
            else if (k === 'ArrowUp') { move_cursor(0, -1, state); state.set_focus_action(null); e.preventDefault(); }
            else if (k === 'ArrowDown') { move_cursor(0, 1, state); state.set_focus_action(null); e.preventDefault(); }
            else if (k === 'ArrowLeft') { move_cursor(-1, 0, state); state.set_focus_action(null); e.preventDefault(); }
            else if (k === 'ArrowRight') { move_cursor(1, 0, state); state.set_focus_action(null); e.preventDefault(); }
            else if (k === 'Tab') { state.move_focus(e.shiftKey ? -1 : 1); e.preventDefault(); }
            else if (k === 'Enter') {
                if (state.focus_action) { state.activate_focused(); }
                else if (state.renderer.cursor && state.run.state === 'placing') { state.try_place(state.renderer.cursor.x, state.renderer.cursor.y); }
                e.preventDefault();
            }
            else if (k === ' ') {
                if (!e.repeat) {
                    if (state.run && state.run.state === 'running') { state.do_stop(); } else { state.do_launch(); }
                }
                e.preventDefault();
            }
            else if (k === 'n' || k === 'N') { state.new_attempt(state.rand_seed()); }
            else if ((k === '+' || k === '=') && !e.ctrlKey && !e.metaKey) {
                // Board zoom (SPEC §4.6): one detent per press, anchored at
                // the viewport center. Modified presses (Ctrl/Cmd +/-) stay
                // with the browser's own zoom shortcuts.
                state.renderer.step_board_zoom_detent(1);
                e.preventDefault();
            }
            else if ((k === '-' || k === '_') && !e.ctrlKey && !e.metaKey) {
                state.renderer.step_board_zoom_detent(-1);
                e.preventDefault();
            }
            else if (k === 'Escape') { state.show_screen('levels'); }
        } else {
            if (k === 'Tab' || k === 'ArrowRight' || k === 'ArrowDown') { state.move_focus(e.shiftKey ? -1 : 1); e.preventDefault(); }
            else if (k === 'ArrowLeft' || k === 'ArrowUp') { state.move_focus(-1); e.preventDefault(); }
            else if (k === 'Enter' || k === ' ') { state.activate_focused(); e.preventDefault(); }
            else if (k === 'Escape') { state.esc_back(); }
        }
    }

    return { on_key: on_key };
}
