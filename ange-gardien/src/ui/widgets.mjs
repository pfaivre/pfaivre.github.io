export function createWidgets({ LEVELS, option_level }) {
    function make_widget(action, r, offset, props) {
        var w = { action: action, x: r.x, y: r.y - (offset || 0), w: r.w, h: r.h };
        if (props) {
            for (var k in props) { w[k] = props[k]; }
        }
        return w;
    }
    function by_action(list, action) {
        for (var i = 0; i < list.length; i++) {
            if (list[i].action === action) { return list[i]; }
        }
        return null;
    }

    function next_focus(list, current_action, dir) {
        var enabled = list.filter(function(w) { return !w.disabled; });
        if (!enabled.length) { return null; }
        var idx = -1;
        for (var i = 0; i < enabled.length; i++) {
            if (enabled[i].action === current_action) { idx = i; break; }
        }
        if (idx === -1) { return enabled[dir < 0 ? enabled.length - 1 : 0]; }
        idx = (idx + dir + enabled.length) % enabled.length;
        return enabled[idx];
    }

    function is_scrollable(widget, screen, modal) {
        if (modal) { return false; }
        if (screen === 'levels') { return widget.action.indexOf('level_') === 0; }
        if (screen === 'shop') { return widget.action.indexOf('buy_') === 0; }
        if (screen === 'settings') { return widget.action !== 'back'; }
        return false;
    }

    // Center of a widget in canvas CSS px — the iris origin when a button
    // triggers a screen transition (the black circle grows from the button
    // that was pressed). Widgets live in frame space, the iris in canvas
    // space, hence the frame origin add.
    function center_in_canvas(widget, frame, to_canvas) {
        if (!widget) { return null; }
        // Widgets are frame-space, the iris is canvas-space: one canonical
        // conversion (AGLayout.to_canvas), not hand-rolled origin arithmetic.
        return to_canvas({ x: widget.x + widget.w / 2, y: widget.y + widget.h / 2 }, frame);
    }

    function apply_dynamic(list, state) {
        var focus_action = state.focus_action, hover_action = state.hover_action;
        var pressed_action = state.pressed_action, pressed_at = state.pressed_at;
        var renderer = state.renderer;
        for (var i = 0; i < list.length; i++) {
            var w = list[i];
            w.focused = (w.action === focus_action && !w.disabled);
            w.hover = (w.action === hover_action && !w.disabled);
            w.pressed = (w.action === pressed_action && renderer && renderer.elapsed - pressed_at < 150);
        }
        return list;
    }

    // Cache key for the structural widget list: captures every input that
    // affects widget geometry or static properties (disabled, label, data).
    // Dynamic state (focused/hover/pressed) is NOT in the key — it is
    // re-applied to every widget on every build_widgets() call.
    function cache_key(state, offset) {
        var screen = state.screen, save = state.save, run = state.run;
        var parts = [screen, state.width, state.height, state.scale, offset];
        if (screen === 'shop' && state.status !== null) { parts.push(state.status); }
        if (screen === 'levels') {
            parts.push(save.unlocked_level);
        } else if (screen === 'game' && run) {
            parts.push(run.state, run.stock.join(','), run.stock_wild, run.katana_stock);
        } else if (screen === 'shop') {
            parts.push(save.coin_wallet);
            for (var id in save.options) { parts.push(save.options[id]); }
        }
        return parts.join('|');
    }

    // Structural widget build: pure geometry + static properties, no dynamic
    // state. Called only when the cache key changes (screen/resize/scroll/
    // game-state change), not every frame.
    function build_structural(state, layout, offset) {
        var screen = state.screen, save = state.save, run = state.run;
        var list = [];
        var i, n;

        if (screen === 'intro') {
            var ib = layout.button;
            list.push({ action: 'jouer',
                x: ib.x, y: ib.y, w: ib.w, h: ib.h,
                label: 'Jouer', accent: true, text_scale: 1, big: true,
                // Draw the label at the layout's effective (height-capped)
                // scale, not the raw ui scale, so it matches the button.
                scale: Math.max(1, Math.round(layout.scale)) });
        } else if (screen === 'levels') {
            for (n = 1; n <= LEVELS.length; n++) {
                list.push(make_widget('level_' + n, layout.cells[n - 1], offset, {
                    disabled: n > save.unlocked_level, data: { n: n }
                }));
            }
            list.push(make_widget('settings', layout.settings, 0, { label: 'Réglages' }));
            list.push(make_widget('shop', layout.shop, 0, { label: 'Boutique' }));
        } else if (screen === 'game' && run) {
            for (i = 0; i < 5; i++) {
                var dis = run.state !== 'placing' ||
                    (i === 4 ? run.katana_stock <= 0 : run.stock[i] + run.stock_wild <= 0);
                list.push(make_widget('tool_' + i, layout.tools[i], 0, {
                    disabled: dis, data: { slot: i }
                }));
            }
            list.push(make_widget('launch_stop', layout.launch, 0, {
                label: run.state === 'running' ? 'Stop' : 'Lancer', accent: true,
                disabled: run.state !== 'running' && run.state !== 'placing'
            }));
            list.push(make_widget('levels', layout.levels, 0, { label: 'Niveaux' }));
            list.push(make_widget('timer', layout.timer, 0, { disabled: true }));
        } else if (screen === 'shop') {
            list.push(make_widget('back', layout.back, 0, { label: 'Retour' }));
            layout.rows.forEach(function(row) {
                var b = row.item;
                var lvl = option_level(save.options[b.id]);
                var maxed = lvl >= b.max;
                var price = maxed ? null : b.prices[lvl];
                var r = { x: row.buttonX, y: row.y + row.buttonY, w: row.buttonW, h: row.buttonH };
                list.push(make_widget('buy_' + b.id, r, offset, {
                    label: maxed ? 'Possédé' : String(price),
                    icon: maxed ? null : 'coin-1',
                    disabled: maxed || save.coin_wallet < price
                }));
            });
        } else if (screen === 'settings') {
            layout.rows.forEach(function(row) {
                list.push(make_widget(row.action, row.rect, offset));
            });
            list.push(make_widget('rules', layout.rules, offset, { label: 'Guide', link: true }));
            list.push(make_widget('notes', layout.notes, offset, { label: 'Notes de version', link: true }));
            list.push(make_widget('reset', layout.reset, offset, { label: 'Réinitialiser', danger: true }));
            list.push(make_widget('back', layout.back, 0, { label: 'Retour' }));
        }
        return list;
    }

    return {
        build_structural: build_structural, cache_key: cache_key,
        apply_dynamic: apply_dynamic, by_action: by_action, next_focus: next_focus,
        is_scrollable: is_scrollable, center_in_canvas: center_in_canvas
    };
}
