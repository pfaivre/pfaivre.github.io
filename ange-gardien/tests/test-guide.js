
function guide_test_map(tier, cells, counts) {
    const map = hand_map(15, 10, function(x, y) {
        return cells && cells[x + ',' + y] !== undefined ? cells[x + ',' + y] : E.CELL_EMPTY;
    }, { tier: tier, start: { x: 1, y: 1, dir: 1 } });
    map.tier = tier;
    map.counts = counts || { cut_grass: 0, katanas: 0, walls_down: 0 };
    map.solution = { arrows: [], katanas: [] };
    return map;
}

function guide_test_save() {
    return { help_seen: false,
        mechanics_seen: { cut_grass: false, katana: false, mine: false, toggle: false } };
}

function guide_page(group, id) {
    return E.AGGuide.pages(group).filter(function(page) { return page.id === id; })[0];
}

function guide_sprites(page) {
    return page.scene.items.map(function(item) { return item.sprite; });
}

test('guide: page set and introduction levels match the requested onboarding', () => {
    assertEqual(E.AGGuide.TITLE, 'Ange gardien');
    assertDeepEqual(E.AGGuide.pages('general').map(function(page) { return page.id; }),
        ['goal', 'arrows', 'bushes']);
    assertEqual(guide_page('general', 'coins'), undefined, 'the coins page is removed');
    assertEqual(E.AGGuide.first_level('cut_grass'), 3);
    assertEqual(E.AGGuide.first_level('toggle'), 6);
    assertEqual(E.AGGuide.first_level('mine'), 7);
    assertEqual(E.AGGuide.first_level('katana'), 11);
    assertDeepEqual(E.AGGuide.pages('toggle').map(function(page) { return page.id; }), ['walls', 'toggle']);
    assertEqual(guide_page('toggle', 'toggle').title, 'L\'interrupteur');
    assertEqual(E.AGGuide.pages('all').length,
        E.AGGuide.pages('general').length + E.AGGuide.pages('cut_grass').length +
        E.AGGuide.pages('toggle').length + E.AGGuide.pages('mine').length +
        E.AGGuide.pages('katana').length, 'manual guide includes every topic');
    assertEqual(E.GUIDE_SCENE_COLS, 4, 'canonical scene columns stay 4');
    assertEqual(E.GUIDE_SCENE_ROWS, 3, 'canonical scene rows stay 3');
    E.AGGuide.pages('all').forEach(function(page) {
        assertTrue(page.title !== 'Règles' && page.title !== 'La herse', 'old formal titles are removed');
        assertTrue(['time', 'controls', 'vegetables'].indexOf(page.id) < 0, 'removed pages stay removed');
        assertTrue(page.scene && page.scene.w === E.GUIDE_SCENE_COLS && page.scene.h === E.GUIDE_SCENE_ROWS,
            'every page scene uses the canonical dims');
        assertEqual(page.scene.worldW, E.GUIDE_SCENE_COLS * E.CELL,
            'every scene stamps its world width (cols x CELL): ' + page.id);
        assertEqual(page.scene.worldH, E.GUIDE_SCENE_ROWS * E.CELL,
            'every scene stamps its world height (rows x CELL): ' + page.id);
        page.scene.items.forEach(function(item) {
            assertEqual(item.highlight, undefined, 'scenes do not request highlight squares');
            assertTrue(item.x >= 0 && item.x < page.scene.w && item.y >= 0 && item.y < page.scene.h,
                'scene items stay inside the 4x3 scene: ' + page.id + ' ' + item.sprite);
        });
        page.scene.ground.forEach(function(item) {
            assertTrue(item.x >= 0 && item.x < page.scene.w && item.y >= 0 && item.y < page.scene.h,
                'scene ground stays inside the 4x3 scene: ' + page.id + ' ' + item.sprite);
        });
    });
});

test('guide: scenes contain only the requested aligned items', () => {
    const goal = guide_page('general', 'goal');
    assertDeepEqual(guide_sprites(goal), ['toudou-air-right', 'carrot']);
    assertEqual(goal.scene.items[0].x, 1);
    assertEqual(goal.scene.items[1].x, 3);
    assertEqual(goal.scene.items[0].y, goal.scene.items[1].y, 'Toudou faces the carrot on the same row');

    const arrows = guide_page('general', 'arrows');
    assertDeepEqual(guide_sprites(arrows), ['toudou-air', 'arrow', 'carrot']);
    assertEqual(arrows.scene.items[0].x, arrows.scene.items[1].x,
        'Toudou is directly above the arrow');
    assertEqual(arrows.scene.items[0].y, 1, 'Toudou stays inside the scene vertically');
    assertEqual(arrows.scene.items[0].y + 1, arrows.scene.items[1].y,
        'Toudou is one tile above the arrow');
    assertEqual(arrows.scene.items[1].dir, 1, 'the arrow points right');
    assertEqual(arrows.scene.items[2].y, arrows.scene.items[1].y,
        'the carrot is on the arrow row');
    assertTrue(arrows.scene.items[2].x > arrows.scene.items[1].x,
        'the carrot is in the arrow direction');
    assertTrue(guide_sprites(arrows).indexOf('start') < 0, 'the starting base is not shown');

    const bushes = guide_page('general', 'bushes');
    assertDeepEqual(guide_sprites(bushes), ['toudou-air-right', 'bush-a']);
    assertEqual(bushes.scene.items[0].x + 1, bushes.scene.items[1].x, 'Toudou is directly in front of the bush');

    const walls = guide_page('toggle', 'walls');
    assertDeepEqual(guide_sprites(walls), ['toggle', 'wall-down', 'tile-wall-blob00']);
    const thrown = guide_page('toggle', 'toggle');
    assertDeepEqual(guide_sprites(thrown), ['toggle', 'tile-wall-blob00', 'wall-down']);
    assertTrue(thrown.scene.items[0].flip === true, 'the second page shows the thrown switch');
    assertTrue(walls.scene.items[0].flip !== true, 'the first page shows the initial switch');
    assertEqual(thrown.scene.items[1].x, walls.scene.items[1].x,
        'the raised wall moves to the initially lowered wall cell');
    assertEqual(thrown.scene.items[2].x, walls.scene.items[2].x,
        'the lowered wall moves to the initially raised wall cell');
    assertEqual(guide_page('general', 'walls'), undefined, 'walls are absent from the general guide');

    assertDeepEqual(guide_sprites(guide_page('mine', 'mine')), ['mine']);
    const katana = guide_page('katana', 'katana');
    assertEqual(katana.text, 'Il coupe le buisson devant Toudou');
    assertDeepEqual(guide_sprites(katana), ['toudou-air-right', 'katana', 'bush-a']);
    katana.scene.items.forEach(function(item) { assertEqual(item.y, 1, 'katana example is aligned'); });

    const grass = guide_page('cut_grass', 'cut_grass');
    assertDeepEqual(guide_sprites(grass), [], 'Toudou is absent from the cut grass page');
    assertDeepEqual(grass.scene.ground.map(function(item) { return item.sprite; }),
        ['tile-cut-blob10', 'tile-cut-blob26', 'tile-cut-blob04', 'tile-cut-blob34']);
    assertDeepEqual(grass.scene.ground.map(function(item) { return [item.x, item.y]; }),
        [[1, 1], [2, 1], [1, 2], [2, 2]], 'the cut grass forms a centered 2x2 patch');
});

test('guide: general and mechanic guides are independent and only due once', () => {
    const save = guide_test_save();
    const first = guide_test_map(0, { '3,3': E.CELL_CARROT });
    assertDeepEqual(E.AGGuide.due(first, save), ['general']);
    assertTrue(E.AGGuide.mark_seen(save, 'general'));
    assertDeepEqual(E.AGGuide.due(first, save), []);
    assertTrue(!E.AGGuide.mark_seen(save, 'general'));

    const grass = guide_test_map(2, { '3,3': E.CELL_CUT_GRASS }, { cut_grass: 1 });
    assertDeepEqual(E.AGGuide.due(grass, save), ['cut_grass']);
    assertDeepEqual(E.AGGuide.due(guide_test_map(1, { '3,3': E.CELL_CUT_GRASS }), save), [],
        'cut grass guide is not due before its introduction level');
    assertDeepEqual(E.AGGuide.due(guide_test_map(3, { '3,3': E.CELL_CUT_GRASS },
        { cut_grass: 1 }), save), ['cut_grass'], 'old saves receive a missed guide on a later level');
    assertTrue(E.AGGuide.mark_seen(save, 'cut_grass'));
    assertDeepEqual(E.AGGuide.due(grass, save), []);
    assertEqual(save.mechanics_seen.toggle, false);

    const toggle = guide_test_map(5, { '3,3': E.CELL_TOGGLE, '4,3': E.CELL_WALL_DOWN }, { walls_down: 1 });
    assertDeepEqual(E.AGGuide.due(toggle, save), ['toggle']);
    assertTrue(E.AGGuide.mark_seen(save, 'toggle'));
    assertDeepEqual(E.AGGuide.due(toggle, save), []);
    assertEqual(save.mechanics_seen.mine, false);
    assertEqual(save.mechanics_seen.katana, false);

    const mine = guide_test_map(6, { '5,5': E.CELL_MINE });
    assertDeepEqual(E.AGGuide.due(mine, save), ['mine']);
    assertTrue(E.AGGuide.mark_seen(save, 'mine'));
    assertDeepEqual(E.AGGuide.due(mine, save), []);

    const katana = guide_test_map(10, {}, { katanas: 1 });
    katana.katana_stock = 1;
    assertDeepEqual(E.AGGuide.due(katana, save), ['katana']);
    assertTrue(E.AGGuide.mark_seen(save, 'katana'));
    assertDeepEqual(E.AGGuide.due(katana, save), []);
});

test('guide: general guide queues before a mechanic due on the same level', () => {
    const save = guide_test_save();
    const map = guide_test_map(2, { '3,3': E.CELL_CUT_GRASS }, { cut_grass: 1 });
    assertDeepEqual(E.AGGuide.due(map, save), ['general', 'cut_grass']);
    E.AGGuide.mark_seen(save, 'general');
    assertDeepEqual(E.AGGuide.due(map, save), ['cut_grass']);
});

test('guide: manual reference marks only the topic groups actually viewed', () => {
    const save = guide_test_save();
    assertTrue(E.AGGuide.mark_viewed(save, { general: true, cut_grass: true, toggle: true }));
    assertEqual(save.help_seen, true);
    assertEqual(save.mechanics_seen.cut_grass, true);
    assertEqual(save.mechanics_seen.toggle, true);
    assertEqual(save.mechanics_seen.mine, false);
    assertEqual(save.mechanics_seen.katana, false);
    assertTrue(!E.AGGuide.mark_viewed(save, { general: true, cut_grass: true, toggle: true }));
});
