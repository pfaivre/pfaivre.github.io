export function createGameScreen({
    current_layout, widget_by_action, ux, ts,
    get_run, get_map, get_selected, arrow_angle_for
}) {
    function draw_game_chrome(r) {
        // Chrome painting (bar + outside-frame strips) lives on the renderer
        // as draw_chrome (src/render/ui.js), geometry pinned in
        // AGLayout.chrome_rects; this keeps the screen dispatch thin.
        r.draw_chrome(current_layout());
        draw_deck(r);
    }

    function draw_deck(r) {
        var ctx = r.ctx, i;
        var layout = current_layout();
        var run = get_run();
        var map = get_map();
        var selected = get_selected();

        for (i = 0; i < 5; i++) {
            var w = widget_by_action('tool_' + i);
            if (!w) { continue; }
            var sx = w.x, sy = w.y, sz = w.w;
            var pad = ux(2);
            r.sprite('ui-slot-wood', sx - pad, sy - pad, sz + pad * 2, sz + pad * 2);
            if (w.hover && !w.disabled) {
                ctx.fillStyle = 'rgba(255,255,255,0.10)';
                ctx.fillRect(sx - pad, sy - pad, sz + pad * 2, sz + pad * 2);
            }
            var iconSize = sz - ux(8);
            var iconOff = ux(4);
            if (i === 4) { r.sprite('katana', sx + iconOff, sy + iconOff, iconSize, iconSize); }
            else { r.sprite_rot('arrow', sx + sz / 2, sy + sz / 2, arrow_angle_for(i), iconSize, iconSize); }
            var badge = i === 4 ? (run.katana_stock === Infinity ? '∞' : String(run.katana_stock))
                               : String(run.stock[i]);
            r.draw_text_left_sh(sx + sz - ux(14), sy + sz - ux(12), badge, '#ffffff', ts(1));
            if (w.disabled) {
                ctx.fillStyle = 'rgba(8,14,26,0.55)';
                ctx.fillRect(sx - pad, sy - pad, sz + pad * 2, sz + pad * 2);
            }
        }
        for (i = 0; i < 5; i++) {
            var w2 = widget_by_action('tool_' + i);
            if (!w2) { continue; }
            var sx2 = w2.x, sy2 = w2.y, sz2 = w2.w;
            var pad2 = ux(2);
            if (selected.type === (i === 4 ? 'katana' : 'arrow') && (i === 4 || selected.dir === i)) {
                ctx.strokeStyle = '#f2c14e';
                ctx.lineWidth = Math.max(1, ux(2));
                ctx.strokeRect(sx2 - pad2, sy2 - pad2, sz2 + pad2 * 2, sz2 + pad2 * 2);
            }
            if (w2.focused) {
                ctx.strokeStyle = '#ffd166';
                ctx.lineWidth = Math.max(1, ux(2));
                ctx.strokeRect(sx2 - ux(6), sy2 - ux(6), sz2 + ux(12), sz2 + ux(12));
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1;
                ctx.strokeRect(sx2 - ux(8), sy2 - ux(8), sz2 + ux(16), sz2 + ux(16));
            }
        }

        var total = run.time_total || map.time;
        var pct = run.timer_disabled ? 1 : Math.max(0, Math.min(1, run.time_left / total));
        var tb = layout.timerBar;
        ctx.fillStyle = '#0f3350';
        ctx.fillRect(tb.x, tb.y, tb.w, tb.h);
        ctx.fillStyle = !run.timer_disabled && run.time_left < 10 ? '#d84b3b' : '#6cc47a';
        ctx.fillRect(tb.x + 1, tb.y + 1, Math.round((tb.w - 2) * pct), tb.h - 2);
        r.draw_text_sh(tb.x + tb.w / 2, tb.y + ux(5),
            run.timer_disabled ? '∞' : Math.ceil(run.time_left) + ' s', '#ffffff', ts(1));
        if (r.elapsed < r.deck_flash && (((r.elapsed / 120) | 0) % 2 === 0)) {
            ctx.strokeStyle = '#ffd166';
            ctx.lineWidth = Math.max(1, ux(2));
            ctx.strokeRect(tb.x - ux(2), tb.y - ux(2), tb.w + ux(4), tb.h + ux(4));
        }
        if (run.stock_wild > 0) {
            var wx = layout.wild.x, wy = layout.wild.y;
            r.sprite('arrow-small', wx, wy, ux(20), ux(20));
            r.draw_text_left_sh(wx + ux(22), wy + ux(6), '+' + run.stock_wild, '#ffd166', ts(1));
        }
        ['launch_stop', 'levels'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
    }

    return { draw_game_chrome: draw_game_chrome };
}
