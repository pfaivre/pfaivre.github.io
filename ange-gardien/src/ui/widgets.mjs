export function createWidgets({ LEVELS, option_level }) {
    function make_widget(action, r, offset, props) {
        var w = { action: action, x: r.x, y: r.y - (offset || 0), w: r.w, h: r.h };
        if (props) {
            for (var k in props) { w[k] = props[k]; }
        }
        return w;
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
            list.push(make_widget('rules', layout.rules, offset, { label: 'Guide' }));
            list.push(make_widget('reset', layout.reset, offset, { label: 'Réinit.' }));
            list.push(make_widget('back', layout.back, 0, { label: 'Retour' }));
        }
        return list;
    }

    return { build_structural: build_structural };
}
