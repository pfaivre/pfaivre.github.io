export function createAccessibility({
    CELL_START, CELL_WALL, CELL_WALL_DOWN, CELL_MINE, CELL_TOGGLE, CELL_VEGETABLE,
    COIN_VALUES, VEGETABLE_BY_ID, DIR_LABEL, coord_label,
    is_carrot_cell, is_bush_cell, is_cut_cell,
    get_elements, get_run, get_map, get_tier, get_screen, get_renderer
}) {
    function announce(msg) {
        get_elements().status.textContent = msg;
    }

    function veg_label(id) {
        var v = VEGETABLE_BY_ID[id];
        return v ? v.label : id;
    }

    function cell_text(run, map, x, y) {
        var c = map.cells[y][x];
        var key = x + ',' + y;
        var labels = [];
        if (run.x === x && run.y === y) { labels.push('Toudou'); }
        if (c === CELL_START) { labels.push('départ'); }
        else if (c === CELL_WALL) { labels.push('mur levé'); }
        else if (c === CELL_WALL_DOWN) { labels.push('mur baissé'); }
        else if (is_bush_cell(c)) { labels.push(is_cut_cell(c) ? 'buisson sur herbe coupée' : 'buisson'); }
        else if (is_carrot_cell(c)) {
            labels.push((is_cut_cell(c) ? 'carotte sur herbe coupée' : 'carotte') +
                (run.carrot_taken && run.carrot_taken[key] ? ' ramassée' : ''));
        } else if (c === CELL_MINE) {
            labels.push('mine' + (run.mine_state && run.mine_state[key] ? ' armée' : ''));
        } else if (c === CELL_TOGGLE) { labels.push('interrupteur'); }
        else if (c === CELL_VEGETABLE) {
            labels.push('légume ' + veg_label(map.vegetable ? map.vegetable.id : '') +
                (run.vegetable_taken ? ' ramassé' : ''));
        } else if (is_cut_cell(c)) { labels.push('herbe coupée'); }
        if (map.coins[y][x] > 0) {
            labels.push('pièce ' + COIN_VALUES[map.coins[y][x]] +
                (run.coins_taken && run.coins_taken[key] ? ' ramassée' : ''));
        }
        if (run.arrows[y][x] >= 0) {
            labels.push('flèche ' + DIR_LABEL[run.arrows[y][x]] +
                (run.arrow_wild[y][x] ? ' joker' : ''));
        }
        if (run.katanas[y][x]) { labels.push('katana'); }
        return labels.length ? coord_label(x, y) + ' : ' + labels.join(', ') : null;
    }

    var mirror_timer_second;

    function update_mirror() {
        var run = get_run();
        if (!run) { return; }
        var map = get_map();
        var tier = get_tier();
        var s = run.stock;
        var rows = [];
        for (var y = 0; y < map.h; y++) {
            var cells = [];
            for (var x = 0; x < map.w; x++) {
                var text = cell_text(run, map, x, y);
                if (text) { cells.push(text); }
            }
            rows.push('Ligne ' + (y + 1) + ' : ' + (cells.length ? cells.join(' ; ') : 'aucun objet') + '.');
        }
        var renderer = get_renderer ? get_renderer() : null;
        var cursor = renderer && renderer.cursor;
        var timer_second = run.timer_disabled ? null : Math.ceil(run.time_left);
        get_elements().mirror.textContent =
            'Niveau ' + (tier + 1) + '. Grille ' + map.w + 'x' + map.h + '. ' +
            'Toudou case ' + coord_label(run.x, run.y) + ', face ' + DIR_LABEL[run.dir] + '. ' +
            (cursor ? 'Curseur case ' + coord_label(cursor.x, cursor.y) + '. ' : '') +
            'Carottes restantes : ' + run.carrots_left + ' sur ' + map.carrots_total + '. ' +
            'Pièces ramassées : ' + run.coins_collected.length + '. ' +
            (run.timer_disabled ? 'Minuteur désactivé. ' : 'Temps restant : ' + timer_second + ' s. ') +
            'Plateau. ' + rows.join(' ') + ' ' +
            'Flèches restantes — haut : ' + s[0] + ', droite : ' + s[1] +
            ', bas : ' + s[2] + ', gauche : ' + s[3] +
            (run.stock_wild > 0 ? ' — plus ' + run.stock_wild + ' joker' +
                (run.stock_wild > 1 ? 's' : '') + ', utilisable' +
                (run.stock_wild > 1 ? 's' : '') + ' dans toute direction' : '') + '. ' +
            'Katanas restants : ' + (run.katana_stock === Infinity ? '∞' : run.katana_stock) + '.';
        mirror_timer_second = timer_second;
    }

    function update_timer_mirror() {
        var run = get_run();
        if (!run) { return; }
        var timer_second = run.timer_disabled ? null : Math.ceil(run.time_left);
        if (!Object.is(timer_second, mirror_timer_second)) { update_mirror(); }
    }

    function announce_level() {
        var run = get_run();
        if (get_screen() === 'game' && run) {
            announce('Niveau ' + (get_tier() + 1) + ' — placez vos flèches, puis lancez Toudou (espace).');
        }
    }

    return {
        announce: announce,
        veg_label: veg_label,
        update_mirror: update_mirror,
        update_timer_mirror: update_timer_mirror,
        announce_level: announce_level
    };
}
