function accessibilityFixture(options) {
    const opts = options || {};
    const map = opts.map || hand_map(3, 2, (x, y) => {
        if (y === 0 && x === 0) { return E.CELL_START; }
        if ((y === 0 && x === 1) || (y === 1 && x === 1)) { return E.CELL_WALL; }
        if ((y === 0 && x === 2) || (y === 1 && x === 2)) { return E.CELL_WALL_DOWN; }
        return E.CELL_EMPTY;
    }, { start: { x: 0, y: 0, dir: 1 }, carrots_total: 5 });
    if (opts.toggle !== false) { map.toggle = { x: 2, y: 1 }; }
    if (opts.vegetable !== false) { map.vegetable = { id: opts.vegetable || 'radis', x: 1, y: 0 }; }
    let run = opts.run === undefined ? E.new_run(map) : opts.run;
    if (run && opts.defaultRun !== false) {
        run.x = 1; run.y = 0; run.dir = 2; run.carrots_left = 3;
        run.coins_collected = [{}, {}];
        run.stock = [1, 2, 3, 4];
        run.stock_wild = opts.wild === undefined ? 2 : opts.wild;
        run.katana_stock = opts.katana === undefined ? Infinity : opts.katana;
        run.vegetable_taken = opts.taken === undefined ? true : opts.taken;
    }
    let tier = opts.tier || 0;
    let screen = opts.screen || 'game';
    const elements = {
        status: { textContent: opts.status || '' },
        mirror: { textContent: opts.mirror || 'old-mirror' }
    };
    const api = E.createAccessibility({
        CELL_WALL: E.CELL_WALL,
        CELL_WALL_DOWN: E.CELL_WALL_DOWN,
        VEGETABLE_BY_ID: E.VEGETABLE_BY_ID,
        DIR_LABEL: ['haut', 'droite', 'bas', 'gauche'],
        coord_label: (x, y) => String.fromCharCode(65 + x) + (y + 1),
        get_elements: () => elements,
        get_run: () => run,
        get_map: () => map,
        get_tier: () => tier,
        get_screen: () => screen
    });
    return {
        api, elements, map,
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

test('accessibility: board mirror preserves counts, labels, walls, toggle, vegetable, and stock text', () => {
    const f = accessibilityFixture({ tier: 2 });
    f.api.update_mirror();
    assertEqual(f.elements.mirror.textContent,
        'Niveau 3. Grille 3x2. Toudou case B1, face bas. ' +
        'Carottes restantes : 3 sur 5. Pièces ramassées : 2. ' +
        'Murs levés : 2, murs baissés : 2, case interrupteur en C2. ' +
        'Légume Radis en B1 (récolté). ' +
        'Flèches restantes — haut : 1, droite : 2, bas : 3, gauche : 4' +
        ' — plus 2 jokers, utilisables dans toute direction. Katanas restants : ∞.');
    assertEqual(f.api.veg_label('radis'), 'Radis');
    assertEqual(f.api.veg_label('unknown'), 'unknown');
});

test('accessibility: mirror preserves singular wild, finite katana, and absent optional text', () => {
    const f = accessibilityFixture({ wild: 1, katana: 3, taken: false,
        toggle: false, vegetable: false });
    f.api.update_mirror();
    const text = f.elements.mirror.textContent;
    assertTrue(text.includes(' — plus 1 joker, utilisable dans toute direction. Katanas restants : 3.'));
    assertTrue(!text.includes('case interrupteur'));
    assertTrue(!text.includes('Légume'));
    assertTrue(!text.includes('(récolté)'));
    const zero = accessibilityFixture({ wild: 0, katana: 0, toggle: false, vegetable: false });
    zero.api.update_mirror();
    assertTrue(!zero.elements.mirror.textContent.includes('joker'));
    assertTrue(zero.elements.mirror.textContent.includes('Katanas restants : 0.'));
    const unknown = accessibilityFixture({ vegetable: 'mystery', taken: false });
    unknown.api.update_mirror();
    assertTrue(unknown.elements.mirror.textContent.includes('Légume mystery en B1.'));
});

test('accessibility: app consumers, loaders, offline shell, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    const menuActions = read_src('src/ui/menu-actions.mjs');
    assertTrue(app.includes("import { createAccessibility } from './accessibility.mjs';"));
    assertTrue(app.includes('var AGAccessibility = createAccessibility({'));
    assertTrue(app.includes('announce: AGAccessibility.announce'));
    assertTrue(app.includes('announce_level: AGAccessibility.announce_level'));
    assertTrue(app.includes('update_mirror: AGAccessibility.update_mirror'));
    assertTrue(app.includes('veg_label: AGAccessibility.veg_label'));
    assertTrue(menuActions.includes('announce(save.settings.sound'));
    assertTrue(app.includes('AGAccessibility.update_mirror()'));
    ['veg_label', 'announce', 'update_mirror', 'announce_level'].forEach(name => {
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
