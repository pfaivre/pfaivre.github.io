
function guide_test_map(tier, cells, counts) {
    const map = hand_map(15, 10, function(x, y) {
        return cells && cells[x + ',' + y] !== undefined ? cells[x + ',' + y] : E.CELL_EMPTY;
    }, { tier: tier, start: { x: 1, y: 1, dir: 1 } });
    map.tier = tier;
    map.counts = counts || { katanas: 0, walls_down: 0 };
    map.solution = { arrows: [], katanas: [] };
    return map;
}

function guide_test_save() {
    return { help_seen: false, mechanics_seen: { katana: false, mine: false, toggle: false } };
}

test('guide: content is paged and mechanic introduction levels come from LEVELS', () => {
    assertEqual(E.AGGuide.TITLE, 'Ange gardien');
    assertTrue(E.AGGuide.pages('general').length > 1, 'general guide has multiple pages');
    assertEqual(E.AGGuide.pages('all').length,
        E.AGGuide.pages('general').length + E.AGGuide.pages('katana').length +
        E.AGGuide.pages('mine').length + E.AGGuide.pages('toggle').length,
        'manual guide includes every topic');
    assertEqual(E.AGGuide.first_level('toggle'), 6);
    assertEqual(E.AGGuide.first_level('mine'), 7);
    assertEqual(E.AGGuide.first_level('katana'), 11);
    ['general', 'katana', 'mine', 'toggle'].forEach(function(group) {
        const pages = E.AGGuide.pages(group);
        assertTrue(pages.length > 0, group + ' has content');
        const ids = pages.map(function(page) { return page.id; });
        assertEqual(new Set(ids).size, ids.length, group + ' page ids are unique');
        pages.forEach(function(page) {
            assertTrue(page.title && page.text, group + ' page has a title and text');
            assertTrue(page.title !== 'Règles', 'formal rules title is not used');
        });
    });
});

test('guide: general and mechanic guides are independent and only due once', () => {
    const save = guide_test_save();
    const first = guide_test_map(0, { '3,3': E.CELL_CARROT });
    assertDeepEqual(E.AGGuide.due(first, save), ['general']);
    assertTrue(E.AGGuide.mark_seen(save, 'general'));
    assertDeepEqual(E.AGGuide.due(first, save), []);
    assertTrue(!E.AGGuide.mark_seen(save, 'general'), 'general guide is not marked twice');

    const toggle = guide_test_map(5, { '3,3': E.CELL_TOGGLE, '4,3': E.CELL_WALL_DOWN }, { walls_down: 1 });
    assertDeepEqual(E.AGGuide.due(toggle, save), ['toggle']);
    assertDeepEqual(E.AGGuide.due(guide_test_map(4, { '3,3': E.CELL_TOGGLE }), save), [],
        'toggle guide is tied to its introduction level');
    assertTrue(E.AGGuide.mark_seen(save, 'toggle'));
    assertDeepEqual(E.AGGuide.due(toggle, save), []);
    assertEqual(save.mechanics_seen.mine, false, 'toggle does not mark mines');
    assertEqual(save.mechanics_seen.katana, false, 'toggle does not mark katanas');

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

test('guide: manual reference marks only the topic groups actually viewed', () => {
    const save = guide_test_save();
    assertTrue(E.AGGuide.mark_viewed(save, { general: true, toggle: true }));
    assertEqual(save.help_seen, true);
    assertEqual(save.mechanics_seen.toggle, true);
    assertEqual(save.mechanics_seen.mine, false);
    assertEqual(save.mechanics_seen.katana, false);
    assertTrue(!E.AGGuide.mark_viewed(save, { general: true, toggle: true }),
        'viewed groups are not persisted twice');
});

test('guide: general guide queues before a mechanic due on the same level', () => {
    const save = guide_test_save();
    const map = guide_test_map(5, { '3,3': E.CELL_TOGGLE }, { walls_down: 1 });
    assertDeepEqual(E.AGGuide.due(map, save), ['general', 'toggle']);
    E.AGGuide.mark_seen(save, 'general');
    assertDeepEqual(E.AGGuide.due(map, save), ['toggle']);
});

test('guide: excerpts are clamped map portions with page-specific markers', () => {
    const map = guide_test_map(10, {
        '1,1': E.CELL_START,
        '4,4': E.CELL_BUSH,
        '8,8': E.CELL_MINE,
        '12,8': E.CELL_CARROT
    }, { katanas: 1 });
    map.solution.arrows = [{ x: 12, y: 8, dir: 0 }];
    map.solution.katanas = [{ x: 12, y: 8 }];
    map.arrows[4][4] = 2;
    map.coins[6][6] = 3;
    const arrowPage = E.AGGuide.pages('general').filter(function(page) { return page.id === 'arrows'; })[0];
    const arrow = E.AGGuide.excerpt(map, arrowPage);
    assertTrue(arrow !== null);
    assertEqual(arrow.w, 6);
    assertEqual(arrow.h, 3);
    assertDeepEqual({ x: arrow.focus.x, y: arrow.focus.y }, { x: 4, y: 4 });
    assertEqual(arrow.markers[0].sprite, 'arrow');
    assertEqual(arrow.markers[0].dir, 2);
    arrow.markers.forEach(function(marker) {
        assertTrue(marker.x >= arrow.x && marker.x < arrow.x + arrow.w, 'marker is inside the crop');
        assertTrue(marker.y >= arrow.y && marker.y < arrow.y + arrow.h, 'marker is inside the crop vertically');
    });
    const neutral = guide_test_map(0, {});
    neutral.solution.arrows = [{ x: 12, y: 8, dir: 3 }];
    const neutralCrop = E.AGGuide.excerpt(neutral, arrowPage);
    assertDeepEqual({ x: neutralCrop.focus.x, y: neutralCrop.focus.y }, { x: 1, y: 1 },
        'an unplaced example never reveals the solution');
    const coinPage = E.AGGuide.pages('general').filter(function(page) { return page.id === 'coins'; })[0];
    const coin = E.AGGuide.excerpt(map, coinPage);
    assertEqual(coin.markers[0].sprite, 'coin-3', 'the preview uses the actual coin tier');
    const minePage = E.AGGuide.pages('mine')[0];
    const mine = E.AGGuide.excerpt(map, minePage);
    assertDeepEqual({ x: mine.focus.x, y: mine.focus.y }, { x: 8, y: 8 });
    assertEqual(mine.markers[0].sprite, 'mine-armed');
    const controls = E.AGGuide.pages('general').filter(function(page) { return page.id === 'controls'; })[0];
    assertEqual(E.AGGuide.excerpt(map, controls), null, 'controls need no map excerpt');
    const empty = guide_test_map(0, {});
    const walls = E.AGGuide.pages('general').filter(function(page) { return page.id === 'walls'; })[0];
    assertEqual(E.AGGuide.excerpt(empty, walls), null, 'an absent concept has no misleading excerpt');
    const edge = guide_test_map(0, { '14,9': E.CELL_CARROT });
    const goal = E.AGGuide.pages('general')[0];
    const edgeCrop = E.AGGuide.excerpt(edge, goal);
    assertEqual(edgeCrop.x, 9);
    assertEqual(edgeCrop.y, 7);
});
