var AGGuide = (function() {
    var TITLE = 'Ange gardien';
    var GENERAL = [
        { id: 'goal', title: 'Le but', text: 'Amenez Toudou sur toutes les carottes.',
            focus: 'carrot', markers: [{ at: 'carrot' }, { at: 'start', sprite: 'toudou-idle' }] },
        { id: 'arrows', title: 'Les flèches',
            text: 'Posez une flèche pour changer sa direction. Elle disparaît après son passage.',
            focus: 'arrow', markers: [{ at: 'arrow', sprite: 'arrow', dir: 'auto' }] },
        { id: 'bushes', title: 'Les buissons', text: 'Toudou fait demi-tour devant un buisson.',
            focus: 'bush', markers: [{ at: 'bush' }] },
        { id: 'walls', title: 'Les murs', text: 'Un mur levé bloque Toudou. Un mur baissé se franchit.',
            focus: 'wall', markers: [{ at: 'wall' }] },
        { id: 'coins', title: 'Les pièces', text: 'Ramassez les pièces pour gagner des points.',
            focus: 'coin', markers: [{ at: 'coin', sprite: 'coin-1' }] },
        { id: 'time', title: 'Le temps', text: 'À la fin du temps, Toudou se lance tout seul.',
            focus: 'start', markers: [{ at: 'start', sprite: 'shop-sablier' }] },
        { id: 'controls', title: 'Les commandes', text: 'Espace : lancer ou arrêter. N : nouvelle carte.',
            focus: null, markers: [] },
        { id: 'vegetables', title: 'Les légumes', text: 'Huit niveaux cachent un légume à récolter.',
            focus: 'vegetable', markers: [{ at: 'vegetable', sprite: 'veg-radis' }] }
    ];
    var MECHANICS = {
        katana: [
            { id: 'katana', title: 'Le katana',
                text: 'Avec l\'outil 5, posez le katana : il coupe le buisson devant Toudou.',
                focus: 'katana', markers: [{ at: 'katana', sprite: 'katana' }, { at: 'bush' }] }
        ],
        mine: [
            { id: 'mine', title: 'Les mines',
                text: 'Une mine s\'arme au premier passage à côté, puis explose au second.',
                focus: 'mine', markers: [{ at: 'mine', sprite: 'mine-armed' }] }
        ],
        toggle: [
            { id: 'toggle', title: 'La herse',
                text: 'La herse bascule les murs. Les murs baissés se franchissent.',
                focus: 'toggle', markers: [{ at: 'toggle' }, { at: 'wall-down' }] }
        ]
    };
    var MECHANIC_ORDER = ['toggle', 'mine', 'katana'];
    var GROUPS = { general: GENERAL, katana: MECHANICS.katana, mine: MECHANICS.mine, toggle: MECHANICS.toggle };
    GENERAL.forEach(function(page) { page.group = 'general'; });
    MECHANIC_ORDER.forEach(function(group) {
        MECHANICS[group].forEach(function(page) { page.group = group; });
    });

    function pages(group) {
        if (group === 'all') {
            return GENERAL.concat(MECHANICS.toggle, MECHANICS.mine, MECHANICS.katana);
        }
        return GROUPS[group] || [];
    }

    function first_level(id) {
        if (typeof LEVELS === 'undefined') { return 0; }
        for (var i = 0; i < LEVELS.length; i++) {
            var L = LEVELS[i];
            if (id === 'katana' && L.katanas && L.katanas[1] > 0) { return i + 1; }
            if (id === 'mine' && L.mines && L.mines[1] > 0) { return i + 1; }
            if (id === 'toggle' && L.walls_down && L.walls_down[1] > 0) { return i + 1; }
        }
        return 0;
    }

    function scan(map, predicate) {
        if (!map || !map.cells) { return null; }
        for (var y = 0; y < map.h; y++) {
            for (var x = 0; x < map.w; x++) {
                if (predicate(map.cells[y][x], x, y)) { return { x: x, y: y }; }
            }
        }
        return null;
    }

    function carrot_cell(c) {
        return c === CELL_CARROT || c === CELL_CARROT_CUT;
    }

    function bush_cell(c) {
        return c === CELL_BUSH || c === CELL_BUSH_CUT;
    }

    function valid_cell(map, cell) {
        return cell && cell.x >= 0 && cell.y >= 0 && cell.x < map.w && cell.y < map.h;
    }

    function find_cell(map, selector) {
        if (!map) { return null; }
        var found = null;
        if (selector === 'start') {
            return valid_cell(map, map.start) ? { x: map.start.x, y: map.start.y, dir: map.start.dir } : null;
        }
        if (selector === 'carrot') { return scan(map, carrot_cell); }
        if (selector === 'bush') { return scan(map, bush_cell); }
        if (selector === 'wall') {
            found = scan(map, function(c) { return c === CELL_WALL; });
            return found || scan(map, function(c) { return c === CELL_WALL_DOWN; });
        }
        if (selector === 'wall-down') { return scan(map, function(c) { return c === CELL_WALL_DOWN; }); }
        if (selector === 'mine') { return scan(map, function(c) { return c === CELL_MINE; }); }
        if (selector === 'toggle') {
            if (valid_cell(map, map.toggle)) { return { x: map.toggle.x, y: map.toggle.y }; }
            found = scan(map, function(c) { return c === CELL_TOGGLE; });
            return found || scan(map, function(c) { return c === CELL_WALL_DOWN; });
        }
        if (selector === 'coin') {
            return scan(map, function(c, x, y) { return map.coins && map.coins[y][x] > 0; });
        }
        if (selector === 'vegetable') {
            if (valid_cell(map, map.vegetable)) { return { x: map.vegetable.x, y: map.vegetable.y }; }
            return scan(map, function(c) { return c === CELL_VEGETABLE; });
        }
        if (selector === 'arrow') {
            if (map.arrows) {
                for (var ay = 0; ay < map.h; ay++) {
                    for (var ax = 0; ax < map.w; ax++) {
                        if (map.arrows[ay][ax] >= 0) {
                            return { x: ax, y: ay, dir: map.arrows[ay][ax] };
                        }
                    }
                }
            }
            return find_cell(map, 'start');
        }
        if (selector === 'katana') {
            if (map.katanas) {
                for (var ky = 0; ky < map.h; ky++) {
                    for (var kx = 0; kx < map.w; kx++) {
                        if (map.katanas[ky][kx]) { return { x: kx, y: ky }; }
                    }
                }
            }
            var bush = find_cell(map, 'bush');
            if (bush) {
                var directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];
                for (var di = 0; di < directions.length; di++) {
                    var nx = bush.x + directions[di][0], ny = bush.y + directions[di][1];
                    if (nx >= 0 && ny >= 0 && nx < map.w && ny < map.h &&
                        map.cells[ny][nx] === CELL_EMPTY) {
                        return { x: nx, y: ny };
                    }
                }
            }
            return find_cell(map, 'start');
        }
        return null;
    }

    function present(map, id) {
        if (!map) { return false; }
        if (id === 'katana') {
            return !!(map.katana_stock > 0 || (map.counts && map.counts.katanas > 0) ||
                (map.solution && map.solution.katanas && map.solution.katanas.length));
        }
        if (id === 'mine') { return !!find_cell(map, 'mine'); }
        if (id === 'toggle') {
            return !!scan(map, function(c) { return c === CELL_TOGGLE; }) ||
                !!(map.counts && map.counts.walls_down > 0);
        }
        return false;
    }

    function seen(save, id) {
        if (!save) { return false; }
        if (id === 'general') { return save.help_seen === true; }
        return !!(save.mechanics_seen && save.mechanics_seen[id] === true);
    }

    function due(map, save) {
        var result = [];
        if (!seen(save, 'general')) { result.push('general'); }
        var level = map && typeof map.tier === 'number' ? map.tier + 1 : 0;
        for (var i = 0; i < MECHANIC_ORDER.length; i++) {
            var id = MECHANIC_ORDER[i];
            if (level === first_level(id) && present(map, id) && !seen(save, id)) {
                result.push(id);
            }
        }
        return result;
    }

    function mark_seen(save, id) {
        if (!save || seen(save, id)) { return false; }
        if (id === 'general') {
            save.help_seen = true;
            return true;
        }
        if (MECHANIC_ORDER.indexOf(id) < 0) { return false; }
        if (!save.mechanics_seen || typeof save.mechanics_seen !== 'object' || Array.isArray(save.mechanics_seen)) {
            save.mechanics_seen = {};
        }
        save.mechanics_seen[id] = true;
        return true;
    }

    function mark_viewed(save, groups) {
        groups = groups || {};
        var changed = false;
        for (var id in groups) {
            if (Object.prototype.hasOwnProperty.call(groups, id) && mark_seen(save, id)) {
                changed = true;
            }
        }
        return changed;
    }

    function excerpt(map, page) {
        if (!map || !page || !page.focus || !map.w || !map.h) { return null; }
        var focus = find_cell(map, page.focus);
        if (!focus) { return null; }
        var cw = Math.min(6, map.w), ch = Math.min(3, map.h);
        var cx = Math.max(0, Math.min(map.w - cw, focus.x - Math.floor(cw / 2)));
        var cy = Math.max(0, Math.min(map.h - ch, focus.y - Math.floor(ch / 2)));
        var markers = [];
        (page.markers || []).forEach(function(m) {
            var cell = find_cell(map, m.at);
            if (!cell || cell.x < cx || cell.y < cy || cell.x >= cx + cw || cell.y >= cy + ch) { return; }
            var sprite = m.sprite || null;
            if (m.at === 'coin' && map.coins && map.coins[cell.y][cell.x] > 0) {
                sprite = 'coin-' + map.coins[cell.y][cell.x];
            }
            if (m.at === 'vegetable' && map.vegetable && typeof VEGETABLE_BY_ID !== 'undefined' &&
                VEGETABLE_BY_ID[map.vegetable.id]) {
                sprite = VEGETABLE_BY_ID[map.vegetable.id].sprite;
            }
            markers.push({
                x: cell.x, y: cell.y, sprite: sprite,
                dir: m.dir === 'auto' ? (cell.dir === undefined ? 0 : cell.dir) : (m.dir || 0),
                highlight: m.highlight !== false
            });
        });
        var focusMarked = markers.some(function(m) { return m.x === focus.x && m.y === focus.y; });
        if (!focusMarked) {
            markers.unshift({ x: focus.x, y: focus.y, sprite: null, dir: 0, highlight: true });
        }
        return { x: cx, y: cy, w: cw, h: ch, focus: focus, markers: markers };
    }

    return {
        TITLE: TITLE, pages: pages, first_level: first_level, find_cell: find_cell,
        present: present, seen: seen, due: due, mark_seen: mark_seen,
        mark_viewed: mark_viewed, excerpt: excerpt,
        GENERAL: GENERAL, MECHANICS: MECHANICS, MECHANIC_ORDER: MECHANIC_ORDER
    };
})();
