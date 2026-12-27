// Canonical guide preview scene geometry: every scene is GUIDE_SCENE_COLS x
// GUIDE_SCENE_ROWS cells of CELL px, stamped ONCE here as w/h (cells) and
// worldW/worldH (world px). Consumers read the stamped contract — guide-flow
// passes worldW/worldH to AGLayout.guide through its spec, draw_guide_preview
// (render/ui.mjs) draws scene.w/scene.h cells of the renderer's CELL — so no
// other module carries scene-size literals or re-derives the world size.
export const GUIDE_SCENE_COLS = 4;
export const GUIDE_SCENE_ROWS = 3;

export function createGuide({
    LEVELS, CELL, CELL_CUT_GRASS, CELL_CARROT_CUT, CELL_BUSH_CUT, CELL_MINE, CELL_TOGGLE
}) {
    var TITLE = 'Ange gardien';

    function item(sprite, x, y, dir, options) {
        var out = { sprite: sprite, x: x, y: y, dir: dir || 0 };
        if (options) {
            for (var key in options) {
                if (Object.prototype.hasOwnProperty.call(options, key)) { out[key] = options[key]; }
            }
        }
        return out;
    }

    function scene(items, ground) {
        return { w: GUIDE_SCENE_COLS, h: GUIDE_SCENE_ROWS,
            worldW: GUIDE_SCENE_COLS * CELL, worldH: GUIDE_SCENE_ROWS * CELL,
            items: items, ground: ground || [] };
    }

    var SWITCH_SCENE = scene([
        item('toggle', 0, 1), item('wall-down', 2, 1), item('tile-wall-blob00', 3, 1)
    ]);
    var SWITCH_THROWN_SCENE = scene([
        item('toggle', 0, 1, 0, { flip: true }),
        item('tile-wall-blob00', 2, 1), item('wall-down', 3, 1)
    ]);

    var GENERAL = [
        { id: 'goal', title: 'Le but', text: 'Amenez Toudou sur toutes les carottes.',
            scene: scene([item('toudou-air-right', 1, 1), item('carrot', 3, 1)]) },
        { id: 'arrows', title: 'Les flèches',
            text: 'Posez une flèche pour changer sa direction. Elle disparaît après son passage.',
            scene: scene([item('toudou-air', 1, 1), item('arrow', 1, 2, 1), item('carrot', 3, 2)]) },
        { id: 'bushes', title: 'Les buissons', text: 'Toudou fait demi-tour devant un buisson.',
            scene: scene([item('toudou-air-right', 1, 1), item('bush-a', 2, 1)]) }
    ];
    var MECHANICS = {
        cut_grass: [
            { id: 'cut_grass', title: 'L\'herbe coupée',
                text: 'L\'herbe coupée se franchit, mais on ne peut rien y poser.',
                scene: scene([], [
                    item('tile-cut-blob10', 1, 1), item('tile-cut-blob26', 2, 1),
                    item('tile-cut-blob04', 1, 2), item('tile-cut-blob34', 2, 2)
                ]) }
        ],
        toggle: [
            { id: 'walls', title: 'Les murs', text: 'Un mur levé bloque Toudou. Un mur baissé se franchit.',
                scene: SWITCH_SCENE },
            { id: 'toggle', title: 'L\'interrupteur',
                text: 'L\'interrupteur bascule les murs levés et baissés.', scene: SWITCH_THROWN_SCENE }
        ],
        mine: [
            { id: 'mine', title: 'Les mines',
                text: 'Une mine s\'arme au premier passage à côté, puis explose au second.',
                scene: scene([item('mine', 2, 1)]) }
        ],
        katana: [
            { id: 'katana', title: 'Le katana',
                text: 'Il coupe le buisson devant Toudou',
                scene: scene([item('toudou-air-right', 1, 1), item('katana', 2, 1), item('bush-a', 3, 1)]) }
        ]
    };
    var MECHANIC_ORDER = ['cut_grass', 'toggle', 'mine', 'katana'];
    var GROUPS = {
        general: GENERAL, cut_grass: MECHANICS.cut_grass, toggle: MECHANICS.toggle,
        mine: MECHANICS.mine, katana: MECHANICS.katana
    };
    GENERAL.forEach(function(page) { page.group = 'general'; });
    MECHANIC_ORDER.forEach(function(group) {
        MECHANICS[group].forEach(function(page) { page.group = group; });
    });

    function pages(group) {
        if (group === 'all') {
            return GENERAL.concat(MECHANICS.cut_grass, MECHANICS.toggle, MECHANICS.mine, MECHANICS.katana);
        }
        return GROUPS[group] || [];
    }

    function first_level(id) {
        if (typeof LEVELS === 'undefined') { return 0; }
        for (var i = 0; i < LEVELS.length; i++) {
            var L = LEVELS[i];
            if (id === 'cut_grass' && L.cut_grass && L.cut_grass[1] > 0) { return i + 1; }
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

    function present(map, id) {
        if (!map) { return false; }
        if (id === 'cut_grass') {
            return !!scan(map, function(c) {
                return c === CELL_CUT_GRASS || c === CELL_CARROT_CUT || c === CELL_BUSH_CUT;
            }) || !!(map.counts && map.counts.cut_grass > 0);
        }
        if (id === 'katana') {
            return !!(map.katana_stock > 0 || (map.counts && map.counts.katanas > 0) ||
                (map.solution && map.solution.katanas && map.solution.katanas.length));
        }
        if (id === 'mine') {
            return !!scan(map, function(c) { return c === CELL_MINE; });
        }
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
            var introduction = first_level(id);
            if (introduction > 0 && level >= introduction && present(map, id) && !seen(save, id)) {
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

    return {
        TITLE: TITLE, pages: pages, first_level: first_level, present: present,
        seen: seen, due: due, mark_seen: mark_seen, mark_viewed: mark_viewed,
        GENERAL: GENERAL, MECHANICS: MECHANICS, MECHANIC_ORDER: MECHANIC_ORDER
    };
}
