// Tests for the theme debug page logic (debug/themes.html + debug/themes-debug.mjs).
// The factory is evaluated bare (mjsToClassic + new Function) with the same
// injected dependencies the browser page passes, against the real theme data
// from E, so the page's measurable logic is pinned without a browser.

const TD = new Function(
    mjsToClassic(read_src('debug/themes-debug.mjs')) +
    '\n;return createThemesDebug;')()({
    THEME_ORDER: E.THEME_ORDER,
    THEME_BAND_SIZE: E.THEME_BAND_SIZE,
    theme_for_tier: E.theme_for_tier
});

test('debug-themes: data_rows covers every theme-driven value', () => {
    for (const id of E.THEME_ORDER) {
        const theme = E.THEMES[id];
        const rows = TD.data_rows(theme);
        const map = {};
        for (const row of rows) { map[row[0]] = row[1]; }
        assertEqual(map['id'], id, id + ': id row');
        assertEqual(map['eau base'], theme.water.base, id + ': water base row');
        assertEqual(map['marge canvas (CSS)'], theme.water.base,
            id + ': the canvas margin row mirrors the water base (set_theme)');
        assertEqual(map['herbe (échelle)'], theme.grass.ladder.join(' '),
            id + ': grass ladder row');
        assertEqual(map['couleurs de feuilles'], theme.leafColors.join(' '),
            id + ': leaf colors row');
        assertEqual(map['liseré de feuille'], theme.leafRim, id + ': leaf rim row');
        assertEqual(map['règles de recoloration'], String(theme.recolor.length),
            id + ': recolor rule count row');
        assertEqual(map['fleurs'], theme.flowers ? 'oui' : 'non', id + ': flowers flag');
        assertEqual(map['papillon'], theme.butterfly ? 'oui' : 'non', id + ': butterfly flag');
        assertTrue(rows.length >= 15, id + ': rows cover the whole theme surface');
    }
});

test('debug-themes: band_rows follows THEME_BAND_SIZE and clamps past the last band', () => {
    const rows = TD.band_rows(18);
    assertDeepEqual(rows.map(r => r.levels + '=' + r.theme),
        ['1-6=meadow', '7-12=autumn', '13-18=winter'],
        'the three canonical bands');
    // Every band start derives through the real theme_for_tier.
    for (const r of rows) {
        const tier = parseInt(r.levels, 10) - 1;
        assertEqual(r.theme, E.theme_for_tier(tier).id,
            'band ' + r.levels + ' matches theme_for_tier');
    }
    const extended = TD.band_rows(24);
    assertEqual(extended.length, 4, 'a clamp row appears past the last band');
    assertEqual(extended[3].levels, '19+', 'the clamp row starts after the last band');
    assertEqual(extended[3].theme, 'winter (clamp)', 'the clamp row names the last theme');
    assertDeepEqual(TD.band_rows(0), [], 'no levels, no rows');
    assertDeepEqual(TD.band_rows(6).map(r => r.levels), ['1-6'],
        'a single partial band');
});

test('debug-themes: preview sprites all exist in the atlas', () => {
    assertTrue(TD.PREVIEW_SPRITES.length >= 8, 'a representative per recolor family');
    for (const name of TD.PREVIEW_SPRITES) {
        assertTrue(!!E.SPRITES[name], 'preview sprite ' + name + ' exists in SPRITES');
    }
    // The four bushes are always previewed — the frost-cap sentinels live there.
    for (const b of ['bush-a', 'bush-b', 'bush-c', 'bush-d']) {
        assertTrue(TD.PREVIEW_SPRITES.indexOf(b) !== -1, b + ' is previewed');
    }
});

test('debug-themes: the page wires the factory to the real modules and the hub', () => {
    const html = read_src('debug/themes.html');
    assertTrue(html.includes("import { createThemesDebug } from './themes-debug.mjs';"),
        'page imports the factory');
    assertTrue(html.includes("from '../src/render/themes.mjs'"),
        'page imports the real themes module');
    assertTrue(html.includes("from '../src/render/grass.mjs'"),
        'page imports the real grass bake');
    assertTrue(html.includes("from '../src/render/background.mjs'"),
        'page imports the real water bake');
    assertTrue(html.includes("from '../src/render/sprites.mjs'"),
        'page imports the real remap module');
    assertTrue(html.includes('recolor_rect'),
        'page drives the canonical recolor_rect helper shared with _theme_atlas');
    assertTrue(html.includes('all_ok'),
        'page reports a real pixel self-check on its RESULT line');
    assertTrue(html.includes("from '../src/generated/sprites-pixel-data.mjs'"),
        'page imports the real atlas');
    assertTrue(html.includes('id="themes"'), 'columns host present');
    assertTrue(html.includes('id="bands"'), 'bands table present');
    assertTrue(html.includes('id="result"'), 'error/result readout present');
    const hub = read_src('debug/index.html');
    assertTrue(hub.includes('href="themes.html"'), 'debug hub links the themes page');
});
