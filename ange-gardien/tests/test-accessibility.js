function accessibilityFixture(options) {
    const opts = options || {};
    const map = hand_map(4, 3, (x, y) => {
        if (y === 0 && x === 0) { return E.CELL_START; }
        if (y === 0 && x === 1) { return E.CELL_CARROT; }
        if (y === 0 && x === 2) { return E.CELL_BUSH; }
        if (y === 0 && x === 3) { return E.CELL_MINE; }
        if (y === 1 && x === 0) { return E.CELL_WALL; }
        if (y === 1 && x === 1) { return E.CELL_WALL_DOWN; }
        if (y === 1 && x === 2) { return E.CELL_CUT_GRASS; }
        if (y === 1 && x === 3) { return E.CELL_TOGGLE; }
        if (y === 2 && x === 0) { return E.CELL_VEGETABLE; }
        if (y === 2 && x === 1) { return E.CELL_CARROT_CUT; }
        if (y === 2 && x === 2) { return E.CELL_BUSH_CUT; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 5 });
    map.toggle = { x: 3, y: 1 };
    map.vegetable = { id: opts.vegetable || 'radis', x: 0, y: 2 };
    map.coins[0][1] = 2;
    if (opts.toggle === false) {
        map.cells[1][3] = E.CELL_EMPTY;
        map.toggle = null;
    }
    if (opts.vegetable === false) {
        map.cells[2][0] = E.CELL_EMPTY;
        map.vegetable = null;
    }
    let run = opts.run === undefined ? E.new_run(map) : opts.run;
    if (run && opts.defaultRun !== false) {
        run.x = 1; run.y = 0; run.dir = 2; run.carrots_left = 3;
        run.carrot_taken['1,0'] = 1;
        run.coins_taken['1,0'] = 1;
        run.mine_state['3,0'] = 1;
        run.coins_collected = [{}, {}];
        run.stock = [1, 2, 3, 4];
        run.stock_wild = opts.wild === undefined ? 2 : opts.wild;
        run.katana_stock = opts.katana === undefined ? Infinity : opts.katana;
        run.vegetable_taken = opts.taken === undefined ? true : opts.taken;
        run.arrows[2][3] = 1;
        run.arrow_wild[2][3] = true;
        run.katanas[2][0] = opts.vegetable === false ? false : true;
    }
    let tier = opts.tier || 0;
    let screen = opts.screen || 'game';
    const renderer = { cursor: opts.cursor === undefined ? { x: 3, y: 2 } : opts.cursor };
    const elements = {
        status: { textContent: opts.status || '' },
        mirror: { textContent: opts.mirror || 'old-mirror' }
    };
    const api = E.createAccessibility({
        CELL_START: E.CELL_START,
        CELL_WALL: E.CELL_WALL,
        CELL_WALL_DOWN: E.CELL_WALL_DOWN,
        CELL_MINE: E.CELL_MINE,
        CELL_TOGGLE: E.CELL_TOGGLE,
        CELL_VEGETABLE: E.CELL_VEGETABLE,
        COIN_VALUES: E.COIN_VALUES,
        VEGETABLE_BY_ID: E.VEGETABLE_BY_ID,
        DIR_LABEL: ['haut', 'droite', 'bas', 'gauche'],
        coord_label: (x, y) => String.fromCharCode(65 + x) + (y + 1),
        is_carrot_cell: E.is_carrot_cell,
        is_bush_cell: E.is_bush_cell,
        is_cut_cell: E.is_cut_cell,
        get_elements: () => elements,
        get_run: () => run,
        get_map: () => map,
        get_tier: () => tier,
        get_screen: () => screen,
        get_renderer: () => renderer
    });
    return {
        api, elements, map, renderer,
        getRun: () => run,
        setRun: value => { run = value; },
        setTier: value => { tier = value; },
        setScreen: value => { screen = value; }
    };
}

test('accessibility: live announcements and level instructions preserve screen and run gates', () => {
    const f = accessibilityFixture({ tier: 2 });
    f.api.announce('Bonjour');
    assertEqual(f.elements.status.textContent, 'Bonjour');
    f.api.announce_level();
    assertEqual(f.elements.status.textContent,
        'Niveau 3 — placez vos flèches, puis lancez Toudou (espace).');
    f.setScreen('levels');
    f.api.announce_level();
    assertEqual(f.elements.status.textContent,
        'Niveau 3 — placez vos flèches, puis lancez Toudou (espace).');
    f.setScreen('game');
    f.setRun(null);
    f.api.announce_level();
    assertEqual(f.elements.status.textContent,
        'Niveau 3 — placez vos flèches, puis lancez Toudou (espace).');
    f.api.update_mirror();
    assertEqual(f.elements.mirror.textContent, 'old-mirror');
});

test('accessibility: board mirror exposes terrain, objects, pickups, placements, cursor, and stocks', () => {
    const f = accessibilityFixture({ tier: 2 });
    f.api.update_mirror();
    const text = f.elements.mirror.textContent;
    assertTrue(text.includes('Niveau 3. Grille 4x3. Toudou case B1, face bas. Curseur case D3.'));
    assertTrue(text.includes('A1 : départ'));
    assertTrue(text.includes('B1 : Toudou, carotte ramassée, pièce 25 ramassée'));
    assertTrue(text.includes('C1 : buisson'));
    assertTrue(text.includes('D1 : mine armée'));
    assertTrue(text.includes('A2 : mur levé'));
    assertTrue(text.includes('B2 : mur baissé'));
    assertTrue(text.includes('C2 : herbe coupée'));
    assertTrue(text.includes('D2 : interrupteur'));
    assertTrue(text.includes('A3 : légume Radis ramassé, katana'));
    assertTrue(text.includes('B3 : carotte sur herbe coupée'));
    assertTrue(text.includes('C3 : buisson sur herbe coupée'));
    assertTrue(text.includes('D3 : flèche droite joker'));
    assertTrue(text.includes('Carottes restantes : 3 sur 5. Pièces ramassées : 2.'));
    assertTrue(/Temps restant : \d+ s\./.test(text));
    assertTrue(text.includes('Flèches restantes — haut : 1, droite : 2, bas : 3, gauche : 4 — plus 2 jokers, utilisables dans toute direction. Katanas restants : ∞.'));
});

test('accessibility: board mirror announces the opt-in untimed state', () => {
    const f = accessibilityFixture({});
    f.setRun(E.new_run(f.map, null, { timer_disabled: true }));
    f.api.update_mirror();
    const text = f.elements.mirror.textContent;
    assertTrue(text.includes('Minuteur désactivé.'));
    assertTrue(!text.includes('Temps restant'));
});

test('accessibility: timer mirror refreshes only when the displayed second changes', () => {
    const f = accessibilityFixture({});
    const run = f.getRun();
    let writes = 0;
    let text = '';
    Object.defineProperty(f.elements.mirror, 'textContent', {
        get: () => text,
        set: value => { writes++; text = value; }
    });
    run.time_left = 60;
    f.api.update_mirror();
    assertEqual(writes, 1);
    assertTrue(text.includes('Temps restant : 60 s.'));
    run.time_left = 59.5;
    f.api.update_timer_mirror();
    assertEqual(writes, 1, 'the same displayed second does not rebuild the board');
    run.time_left = 59;
    f.api.update_timer_mirror();
    assertEqual(writes, 2);
    assertTrue(text.includes('Temps restant : 59 s.'));
    run.time_left = 58.5;
    f.api.update_timer_mirror();
    assertEqual(writes, 2);
    run.timer_disabled = true;
    run.time_left = Infinity;
    f.api.update_timer_mirror();
    assertEqual(writes, 3);
    assertTrue(text.includes('Minuteur désactivé.'));
    f.api.update_timer_mirror();
    assertEqual(writes, 3, 'the static untimed state is not rewritten');
});

test('accessibility: mirror preserves singular wild, finite katana, and absent optional text', () => {
    const f = accessibilityFixture({ wild: 1, katana: 3, taken: false,
        toggle: false, vegetable: false, cursor: null });
    f.api.update_mirror();
    const text = f.elements.mirror.textContent;
    assertTrue(text.includes(' — plus 1 joker, utilisable dans toute direction. Katanas restants : 3.'));
    assertTrue(!text.includes('Curseur case'));
    assertTrue(!text.includes('interrupteur'));
    assertTrue(!text.includes('légume'));
    const unknown = accessibilityFixture({ vegetable: 'mystery' });
    unknown.api.update_mirror();
    assertTrue(unknown.elements.mirror.textContent.includes('légume mystery ramassé'));
    assertEqual(unknown.api.veg_label('radis'), 'Radis');
    assertEqual(unknown.api.veg_label('unknown'), 'unknown');
});

test('accessibility: app consumers, loaders, offline shell, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    const menuActions = read_src('src/ui/menu-actions.mjs');
    assertTrue(app.includes("import { createAccessibility } from './accessibility.mjs';"));
    assertTrue(app.includes('var AGAccessibility = createAccessibility({'));
    assertTrue(app.includes('announce: AGAccessibility.announce'));
    assertTrue(app.includes('announce_level: AGAccessibility.announce_level'));
    assertTrue(app.includes('update_mirror: AGAccessibility.update_mirror'));
    assertTrue(app.includes('update_timer_mirror: AGAccessibility.update_timer_mirror'));
    assertTrue(app.includes('veg_label: AGAccessibility.veg_label'));
    assertTrue(menuActions.includes('announce(save.settings.sound'));
    assertTrue(app.includes('AGAccessibility.update_mirror()'));
    ['veg_label', 'announce', 'update_mirror', 'update_timer_mirror', 'announce_level'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const flow = index.indexOf('src="src/ui/widget-flow.mjs"');
    const accessibility = index.indexOf('src="src/ui/accessibility.mjs"');
    const menu = index.indexOf('src="src/ui/menu-screens.mjs"');
    assertTrue(flow >= 0 && accessibility > flow && menu > accessibility);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/accessibility.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/widget-flow.mjs'") < sw.indexOf("'./src/ui/accessibility.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/accessibility.mjs'") < sw.indexOf("'./src/ui/menu-screens.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/accessibility.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/accessibility.mjs`'));
});
