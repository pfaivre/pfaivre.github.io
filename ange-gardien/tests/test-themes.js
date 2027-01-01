// Environment themes (SPEC §3.4/§7.1): the per-band map environments —
// meadow (tiers 0-5), autumn (6-11), winter (12-17). Purely cosmetic:
// palettes, procedural-bake colors and per-sprite-rect recolor maps.
//
// Coverage: band mapping, meadow cross-pins against the legacy constants,
// bake parameterization byte-identity, theme bake tones, the pixel remap,
// the recolor audit (gameplay-critical sprites are never matched), set_theme
// cache invalidation, set_map theme derivation, themed island/grass bakes,
// and the winter ambient gates (no flowers, no butterfly).

const H = new Function('read_src', 'mjsToClassic', read_src('tests/test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src, mjsToClassic);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src, mjsToClassic);

// ---- band mapping ----

test('themes: every 6 levels the environment changes (meadow/autumn/winter)', () => {
    assertEqual(E.THEME_BAND_SIZE, 6, 'band size');
    assertDeepEqual(E.THEME_ORDER, ['meadow', 'autumn', 'winter'], 'band order');
    for (let t = 0; t < 6; t++) {
        assertEqual(E.theme_for_tier(t).id, 'meadow', 'tier ' + t + ' (level ' + (t + 1) + ')');
    }
    for (let t = 6; t < 12; t++) {
        assertEqual(E.theme_for_tier(t).id, 'autumn', 'tier ' + t + ' (level ' + (t + 1) + ')');
    }
    for (let t = 12; t < 18; t++) {
        assertEqual(E.theme_for_tier(t).id, 'winter', 'tier ' + t + ' (level ' + (t + 1) + ')');
    }
});

test('themes: missing or out-of-range tiers degrade gracefully', () => {
    assertEqual(E.theme_for_tier(undefined).id, 'meadow', 'missing tier (test fakes)');
    assertEqual(E.theme_for_tier(NaN).id, 'meadow', 'NaN tier');
    assertEqual(E.theme_for_tier(-3).id, 'meadow', 'negative tier clamps to the first band');
    assertEqual(E.theme_for_tier(18).id, 'winter', 'past-the-end tier clamps to the last band');
    assertEqual(E.theme_for_tier(100).id, 'winter', 'far-future tier clamps to the last band');
    assertEqual(E.theme_by_id('nope').id, 'meadow', 'unknown id falls back to the meadow');
    assertEqual(E.theme_by_id('constructor').id, 'meadow', 'inherited names fall back');
    assertEqual(E.theme_by_id('__proto__').id, 'meadow', '__proto__ falls back');
    assertEqual(E.theme_by_id('toString').id, 'meadow', 'toString falls back');
    assertEqual(E.theme_by_id('autumn').id, 'autumn', 'known id resolves');
});

// ---- meadow cross-pins ----

test('themes: the meadow theme carries the legacy constants exactly', () => {
    const m = E.THEMES.meadow;
    // Grass ladder pinned INDEPENDENTLY of the production constants (a
    // drifted value must fail here, not redefine the pin) and cross-pinned
    // against grass.mjs.
    assertDeepEqual(m.grass.ladder, ['#438935', '#4a9739', '#51a53c', '#56ad41', '#5cb544',
        '#65bd4c', '#6ec653', '#79ce5a', '#85d561'], 'meadow ladder (independent pin)');
    assertDeepEqual(m.grass.ladder, E.GRASS_LADDER, 'meadow ladder == GRASS_LADDER');
    assertEqual(m.grass.base, E.GRASS_BASE, 'base role');
    assertEqual(m.grass.shade, E.GRASS_SHADE, 'shade role');
    assertEqual(m.grass.deep, E.GRASS_DEEP, 'deep role');
    assertEqual(m.grass.sun, E.GRASS_SUN, 'sun role');
    assertEqual(m.grass.hi, E.GRASS_HI, 'hi role');
    assertDeepEqual(m.grass, E.DEFAULT_GRASS_PALETTE, 'meadow palette == the baker default');
    // Water and glints cross-pinned against renderer.mjs.
    assertEqual(m.water.base, E.W_BASE, 'water base');
    assertEqual(m.water.deep, E.W_DEEP, 'water deep');
    assertEqual(m.water.crest, E.W_CREST, 'water crest');
    assertEqual(m.water.crestHi, E.W_CREST_HI, 'water crest hi');
    assertDeepEqual(m.glints, E.W_GLINT_STEPS, 'glint steps');
    // Island literals pinned independently (background.mjs function locals).
    assertDeepEqual(m.island, {
        fringeDark: '#356e2c', fringeMid: '#4a9c38', fringeLit: '#74cc58',
        fringeBase: '#5cb544', cliffDark: '#4a3524', cliffMid: '#7a5a3a',
        cliffLit: '#8f6b45', cliffHi: '#9a7b58', waterline: '#d8f3ff'
    }, 'island colors (independent pin)');
    // Overlays, shadows and particles cross-pinned against their modules.
    assertEqual(m.cellShade, 'rgba(10,40,5,0.08)', 'cell shade (independent pin)');
    assertEqual(m.shadowBand, E.SHADOW_COLOR, 'shadow band == board.mjs SHADOW_COLOR');
    assertDeepEqual(m.groundShadow, E.GROUND_SHADOW_COLOR_STOPS, 'ground shadow stops');
    assertDeepEqual(m.leafColors, E.LEAF_COLORS, 'leaf colors');
    assertEqual(m.leafRim, E.LEAF_RIM, 'leaf rim');
    assertDeepEqual(m.recolor, [], 'the meadow recolors nothing');
    assertTrue(m.flowers === true && m.butterfly === true, 'meadow keeps all ambient life');
});

// ---- bake parameterization ----

test('themes: default bakes are byte-identical with and without the meadow palette', () => {
    function grassLog(palette) {
        const cv = recording_canvas();
        E.bake_grass_field(cv.getContext('2d'), E.make_rng(123), 0, 0, 64, 48, palette);
        return cv.calls;
    }
    assertDeepEqual(grassLog(undefined), grassLog(E.THEMES.meadow.grass),
        'grass field: no palette == explicit meadow palette');
    function waterLog(water) {
        const cv = recording_canvas();
        E.bake_pond_water(cv.getContext('2d'), E.make_rng(123), 0, 0, 64, 48, water);
        return cv.calls;
    }
    assertDeepEqual(waterLog(undefined), waterLog(E.THEMES.meadow.water),
        'pond water: no water == explicit meadow water');
});

test('themes: theme bakes emit only their own ladder tones', () => {
    function grassTones(theme) {
        const cv = recording_canvas();
        E.bake_grass_field(cv.getContext('2d'), E.make_rng(7), 0, 0, 64, 48, theme.grass);
        const tones = new Set();
        for (const call of cv.calls) {
            if (call[0] === 'fillRect') { tones.add(call[5]); }
        }
        return tones;
    }
    const meadowTones = grassTones(E.THEMES.meadow);
    for (const id of ['autumn', 'winter']) {
        const theme = E.THEMES[id];
        const tones = grassTones(theme);
        const allowed = new Set(theme.grass.ladder);
        assertTrue(tones.size > 1, id + ' grass bake is textured');
        for (const t of tones) {
            assertTrue(allowed.has(t), id + ' grass tone ' + t + ' is in its ladder');
        }
        let shared = 0;
        for (const t of tones) { if (meadowTones.has(t)) { shared++; } }
        assertTrue(shared === 0, id + ' grass shares no tone with the meadow');
    }
    // Winter water is icy: no meadow blue survives.
    const cv = recording_canvas();
    E.bake_pond_water(cv.getContext('2d'), E.make_rng(7), 0, 0, 64, 48, E.THEMES.winter.water);
    const styles = new Set();
    for (const call of cv.calls) { if (call[0] === 'fillRect') { styles.add(call[5]); } }
    assertTrue(styles.has('#6fa8d8'), 'winter water base present');
    assertTrue(!styles.has('#3f8fd2'), 'no meadow blue in the winter water');
});

// ---- pixel remap ----

test('themes: hex_to_rgb and compile_recolor_map encode colors as int keys', () => {
    assertDeepEqual(E.hex_to_rgb('#58b368'), [0x58, 0xb3, 0x68], 'hex parsing');
    const lookup = E.compile_recolor_map({ '#58b368': '#c25e22' });
    assertDeepEqual(lookup[(0x58 << 16) | (0xb3 << 8) | 0x68], [0xc2, 0x5e, 0x22],
        'lookup keyed by (r<<16|g<<8|b)');
});

test('themes: remap_pixels remaps exact matches and preserves everything else', () => {
    const lookup = E.compile_recolor_map({ '#58b368': '#c25e22' });
    const data = new Uint8ClampedArray([
        0x58, 0xb3, 0x68, 0xff, // exact match, opaque -> remapped
        0x58, 0xb3, 0x68, 0x00, // same rgb but transparent -> untouched
        0x11, 0x22, 0x33, 0x80, // unmapped -> untouched, alpha preserved
    ]);
    E.remap_pixels(data, lookup);
    assertDeepEqual(Array.from(data), [
        0xc2, 0x5e, 0x22, 0xff,
        0x58, 0xb3, 0x68, 0x00,
        0x11, 0x22, 0x33, 0x80,
    ], 'remap is exact-match only, alpha-aware');
});

test('themes: recolor rules match by prefix or exact names only', () => {
    assertTrue(E.recolor_applies_to({ prefix: 'bush-' }, 'bush-a'), 'prefix match');
    assertTrue(!E.recolor_applies_to({ prefix: 'bush-' }, 'carrot'), 'prefix non-match');
    assertTrue(E.recolor_applies_to({ names: ['wall-down'] }, 'wall-down'), 'exact name match');
    assertTrue(!E.recolor_applies_to({ names: ['wall-down'] }, 'wall-down-f2'),
        'exact names do not prefix-match');
});

// ---- recolor audit ----

test('themes: recolor rules never touch gameplay-critical sprites', () => {
    // Readability contract: pickups, hazards, the player, placed tools and
    // UI never change color with the environment. 'start-chevron' is the one
    // intentional exception (winter recolors the white band for snow
    // contrast) — pinned by the next test, and matched exactly here.
    const CRITICAL = [/^carrot/, /^mine/, /^coin-/, /^veg-/, /^toudou/, /^arrow/,
        /^katana/, /^halo/, /^star$/, /^font/, /^cloud-/, /^sun/, /^butterfly/,
        /^confetti/, /^sparkle/, /^boom/, /^slash/, /^shop-/, /^title/, /^toggle/,
        /^start$/, /^ui/];
    const names = Object.keys(E.SPRITES);
    assertTrue(names.length > 0, 'the atlas frame list is available');
    for (const theme of Object.values(E.THEMES)) {
        for (const rule of theme.recolor) {
            for (const name of names) {
                if (!E.recolor_applies_to(rule, name)) { continue; }
                for (const re of CRITICAL) {
                    assertTrue(!re.test(name),
                        theme.id + ' rule must not match critical sprite ' + name);
                }
            }
        }
    }
});

test('themes: winter recolors the white start band for snow contrast', () => {
    // SPEC §2.1: the band stays distinct from the terrain — white on the
    // meadow and autumn, ice blue on the snow.
    const rule = E.THEMES.winter.recolor.find(
        r => (r.names || []).indexOf('start-chevron') !== -1);
    assertTrue(!!rule, 'winter carries a start-chevron rule');
    assertEqual(rule.map['#ffffff'], '#4a7fb5', 'white -> ice blue');
    for (const id of ['meadow', 'autumn']) {
        const found = E.THEMES[id].recolor.some(
            r => E.recolor_applies_to(r, 'start-chevron'));
        assertTrue(!found, id + ' keeps the white band');
    }
});

test('themes: every recolor source hex exists in its matched sprite palettes', () => {
    // Audit against the .px sources: a typo'd source hex would silently
    // recolor nothing; a dead rule (no matched frame) would signal a renamed
    // sprite family.
    const paletteCache = {};
    function paletteOf(name) {
        if (paletteCache[name]) { return paletteCache[name]; }
        const src = read_src('sprites-pixel/' + name + '.px');
        const m = src.match(/palette:\n([\s\S]*?)\nrows:/);
        const hexes = new Set();
        if (m) {
            for (const line of m[1].split('\n')) {
                const mm = line.match(/=\s*(#[0-9a-fA-F]{6})\b/);
                if (mm) { hexes.add(mm[1].toLowerCase()); }
            }
        }
        paletteCache[name] = hexes;
        return hexes;
    }
    const names = Object.keys(E.SPRITES);
    for (const theme of Object.values(E.THEMES)) {
        for (const rule of theme.recolor) {
            const matched = names.filter(n => E.recolor_applies_to(rule, n));
            assertTrue(matched.length > 0, theme.id + ': rule matches real frames');
            const union = new Set();
            for (const n of matched) {
                for (const h of paletteOf(n)) { union.add(h); }
            }
            for (const src of Object.keys(rule.map)) {
                assertTrue(union.has(src.toLowerCase()),
                    theme.id + ': source ' + src + ' exists in the matched palettes');
                assertTrue(/^#[0-9a-f]{6}$/.test(rule.map[src]),
                    theme.id + ': destination ' + rule.map[src] + ' is a #rrggbb color');
            }
        }
    }
});

// ---- renderer integration ----

test('themes: set_theme switches the theme and clears derived caches only on change', () => {
    const r = new R.Renderer(recording_canvas());
    assertEqual(r.theme.id, 'meadow', 'the constructor defaults to the meadow');
    r._tintCache = { sentinel: 1 };
    r._groundShadowCache = { sentinel: 1 };
    r._shadowBands = { sentinel: 1 };
    r._glowCache = { sentinel: 1 };
    r.set_theme('meadow');
    assertTrue(r._tintCache.sentinel === 1, 'same theme keeps the caches');
    assertTrue(r._groundShadowCache.sentinel === 1, 'same theme keeps the ground cache');
    r.set_theme('autumn');
    assertEqual(r.theme.id, 'autumn', 'id form');
    assertTrue(!r._tintCache.sentinel, 'tint cache cleared on change');
    assertTrue(!r._groundShadowCache.sentinel, 'ground shadow cache cleared on change');
    assertTrue(!r._shadowBands.sentinel, 'shadow band cache cleared on change');
    assertTrue(!r._glowCache.sentinel, 'glow cache cleared on change');
    r.set_theme('winter');
    assertEqual(r.theme.id, 'winter', 'second switch');
    r.set_theme('nope');
    assertEqual(r.theme.id, 'meadow', 'unknown id falls back to the meadow');
});

test('themes: set_theme keeps the canvas CSS margin on the theme water base', () => {
    // The frame clearRect leaves bitmap pixels the world rect does not cover
    // transparent, so the canvas CSS background shows as a solid margin
    // around the world — it must follow the theme's water, not stay meadow.
    const canvas = recording_canvas();
    canvas.style = {};
    const r = new R.Renderer(canvas);
    r.set_theme('winter');
    assertEqual(canvas.style.background, E.THEMES.winter.water.base,
        'winter margin is the winter water base');
    r.set_theme('autumn');
    assertEqual(canvas.style.background, E.THEMES.autumn.water.base,
        'autumn margin is the autumn water base');
    r.set_theme('meadow');
    assertEqual(canvas.style.background, E.THEMES.meadow.water.base,
        'meadow margin is the meadow water base (the CSS default)');
    r.set_theme('nope');
    assertEqual(canvas.style.background, E.THEMES.meadow.water.base,
        'unknown id falls back to the meadow margin');
    // A canvas without style (test fakes, offscreen canvases) must not crash.
    const r2 = new R.Renderer(recording_canvas());
    r2.set_theme('winter');
    assertEqual(r2.theme.id, 'winter', 'style-less canvas still switches theme');
});

test('themes: set_map derives the environment theme from the map tier', () => {
    const r = new R.Renderer(recording_canvas());
    function mapAt(tier) {
        return hand_map(15, 10, () => E.CELL_EMPTY,
            { tier: tier, start: { x: 7, y: 5, dir: 0 } });
    }
    r.set_map(mapAt(0), null);
    assertEqual(r.theme.id, 'meadow', 'tier 0 -> meadow');
    r.set_map(mapAt(6), null);
    assertEqual(r.theme.id, 'autumn', 'tier 6 -> autumn');
    r.set_map(mapAt(12), null);
    assertEqual(r.theme.id, 'winter', 'tier 12 -> winter');
    // A map without a tier (hand-built fakes) stays on the meadow.
    const noTier = mapAt(0);
    delete noTier.tier;
    r.set_map(noTier, null);
    assertEqual(r.theme.id, 'meadow', 'missing tier -> meadow');
});

test('themes: the island cache key carries the theme and the bake uses theme colors', () => {
    function islandFor(themeId) {
        const r = new R.Renderer(recording_canvas());
        r.screen_name = 'game';
        r.theme = E.theme_by_id(themeId);
        r.map = { seed: 42, w: 15, h: 10 };
        r.build_bg();
        return r.bgCache.island;
    }
    const meadow = islandFor('meadow');
    const autumn = islandFor('autumn');
    const winter = islandFor('winter');
    assertTrue(meadow.key !== autumn.key && autumn.key !== winter.key,
        'different themes never share an island cache entry');
    assertTrue(autumn.key.indexOf('autumn') !== -1 && winter.key.indexOf('winter') !== -1,
        'the key names the theme');
    assertEqual(islandFor('autumn').key, autumn.key, 'same theme + map -> same key');
    function stylesOf(state) {
        const styles = new Set();
        for (const call of state.canvas.calls) {
            if (call[0] === 'fillRect') { styles.add(call[5]); }
        }
        return styles;
    }
    const meadowStyles = stylesOf(meadow);
    assertTrue(meadowStyles.has('#4a9c38') && meadowStyles.has('#3f8fd2'),
        'meadow island keeps its greens and blue');
    const autumnStyles = stylesOf(autumn);
    assertTrue(autumnStyles.has('#a87f2a'), 'autumn fringe uses the gold ramp');
    assertTrue(autumnStyles.has('#3f8fd2'), 'autumn keeps the meadow water');
    assertTrue(!autumnStyles.has('#4a9c38'), 'no meadow fringe green in autumn');
    const winterStyles = stylesOf(winter);
    assertTrue(winterStyles.has('#6fa8d8'), 'winter water is icy');
    assertTrue(winterStyles.has('#dcebf5'), 'winter fringe is snow');
    assertTrue(!winterStyles.has('#3f8fd2'), 'no meadow blue in winter');
    assertDeepEqual(winter.glintSteps, E.THEMES.winter.glints,
        'the island carries its theme glint steps');
    assertDeepEqual(meadow.glintSteps, E.W_GLINT_STEPS, 'meadow glint steps');
});

test('themes: build_grass_field bakes the theme palette', () => {
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'game';
    r.theme = E.theme_by_id('winter');
    r.map = { seed: 42, w: 15, h: 10 };
    r.build_grass_field();
    const styles = new Set();
    for (const call of r.grassField.calls) {
        if (call[0] === 'fillRect') { styles.add(call[5]); }
    }
    const ladder = new Set(E.THEMES.winter.grass.ladder);
    assertTrue(styles.size > 1, 'the winter field is textured');
    for (const s of styles) {
        assertTrue(ladder.has(s), 'winter grass tone ' + s + ' is in the winter ladder');
    }
    assertTrue(styles.has('#dcebf5'), 'the winter base tone is present');
});

test('themes: winter decor grows no flowers', () => {
    function decorFor(themeId, seed) {
        const r = new R.Renderer(recording_canvas());
        r.theme = E.theme_by_id(themeId);
        const map = hand_map(15, 10, () => E.CELL_EMPTY, { start: { x: 7, y: 5, dir: 0 } });
        map.seed = seed;
        r.map = map;
        r.build_decor();
        return r.decor;
    }
    // Across deterministic seeds the meadow grows flowers; winter never does.
    let meadowFlowers = 0;
    let winterTufts = 0;
    for (let seed = 1; seed <= 20; seed++) {
        const meadow = decorFor('meadow', seed);
        const winter = decorFor('winter', seed);
        if (meadow.some(d => d.anim.indexOf('ambient_flower') === 0)) { meadowFlowers++; }
        assertTrue(winter.every(d => d.anim === 'ambient_tuft'),
            'winter seed ' + seed + ' grows no flowers');
        winterTufts += winter.length;
    }
    assertTrue(meadowFlowers > 0, 'the meadow grows flowers across the seeds');
    assertTrue(winterTufts > 0, 'winter keeps its tufts');
    assertTrue(E.THEMES.winter.flowers === false && E.THEMES.winter.butterfly === false,
        'winter flags');
    assertTrue(E.THEMES.autumn.flowers === true && E.THEMES.autumn.butterfly === true,
        'autumn flags');
});

test('themes: screen switches re-scope the theme — menus and title keep the meadow', () => {
    const r = new R.Renderer(recording_canvas());
    r.screen_name = 'game';
    r.set_map(hand_map(15, 10, () => E.CELL_EMPTY,
        { tier: 12, start: { x: 7, y: 5, dir: 0 } }), null);
    assertEqual(r.theme.id, 'winter', 'winter map loaded');
    const field = r.grassField;
    r.screen_name = 'levels';
    r.sync_theme_to_screen();
    assertEqual(r.theme.id, 'meadow', 'level select resets to the meadow');
    assertEqual(r.grassField, null, 'level select clears current grass exposure');
    assertEqual(r.grassFieldCache.canvas, field, 'level select retains only the cached canvas');
    r.screen_name = 'intro';
    r.sync_theme_to_screen();
    assertEqual(r.theme.id, 'meadow', 'title keeps the meadow');
    assertEqual(r.grassField, null, 'title also clears current grass exposure');
    r.screen_name = 'game';
    r.sync_theme_to_screen();
    assertEqual(r.theme.id, 'winter', 'game re-derives from the retained map');
    assertEqual(r.grassField, field, 'game restores the key-matching cached field without rebaking');
    r.map = null;
    r.sync_theme_to_screen();
    assertEqual(r.theme.id, 'meadow', 'map-less game screen resolves to the meadow');
    assertEqual(r.grassField, null, 'map-less game clears current grass exposure');
    // set_map itself is a game-screen operation (renderer.mjs contract): its
    // callers enter through show_screen('game'), and navigation re-scopes
    // the theme on every screen switch — derivation is covered above.
});

test('themes: the butterfly neither spawns nor draws on a winter map', () => {
    const cv = recording_canvas();
    const r = new R.Renderer(cv);
    r.screen_name = 'game';
    r.map = hand_map(15, 10, () => E.CELL_EMPTY, { start: { x: 7, y: 5, dir: 0 } });
    r.draw = function() {}; // isolate the ambient gates from the full draw
    r.theme = E.theme_by_id('winter');
    r.frame(16, function() {});
    assertEqual(r.butterfly, null, 'winter: no spawn');
    let before = cv.calls.length;
    r.draw_butterfly();
    assertEqual(cv.calls.length, before, 'winter: draw_butterfly emits nothing');
    r.theme = E.theme_by_id('meadow');
    r.frame(32, function() {});
    assertTrue(!!r.butterfly, 'meadow: the butterfly spawns');
    before = cv.calls.length;
    r.draw_butterfly();
    assertTrue(cv.calls.length > before, 'meadow: draw_butterfly draws');
});

test('themes: guide previews use the board grass only in game and the theme cell shade', () => {
    const scene = { w: 4, h: 3, worldW: 128, worldH: 96, items: [], ground: [] };
    const box = { x: 0, y: 0, w: 128, h: 96 };
    const sentinel = recording_canvas();
    sentinel.width = 128; sentinel.height = 96;
    // in game (with a map): the board's (themed) field is blitted, with the
    // theme's shade
    const cv = recording_canvas();
    const r = new R.Renderer(cv);
    r.grassField = sentinel;
    r.theme = E.theme_by_id('winter');
    r.screen_name = 'game';
    r.map = hand_map(4, 3, () => E.CELL_EMPTY, { start: { x: 1, y: 1, dir: 0 } });
    r.draw_guide_preview(box, scene);
    const inGameBlits = cv.calls.filter(c => c[0] === 'drawImage');
    assertTrue(inGameBlits.some(c => c[1] === sentinel),
        'game guide blits the board grass field');
    const shades = cv.calls.filter(c => c[0] === 'fillRect').map(c => c[5]);
    assertTrue(shades.indexOf('rgba(40,60,90,0.05)') !== -1,
        'guide preview uses the winter cell shade, not the meadow literal');
    // on a menu screen: the meadow fallback bake, never the retained field
    const cv2 = recording_canvas();
    const r2 = new R.Renderer(cv2);
    r2.grassField = sentinel;
    r2.theme = E.theme_by_id('winter');
    r2.screen_name = 'levels';
    r2.map = hand_map(4, 3, () => E.CELL_EMPTY, { start: { x: 1, y: 1, dir: 0 } });
    r2.draw_guide_preview(box, scene);
    const menuBlits = cv2.calls.filter(c => c[0] === 'drawImage');
    assertTrue(menuBlits.length > 0, 'menu guide still draws a grass field');
    assertTrue(!menuBlits.some(c => c[1] === sentinel),
        'menu guide never blits the retained themed field');
    // map-less game screen: same fallback — the field needs an island context
    const cv3 = recording_canvas();
    const r3 = new R.Renderer(cv3);
    r3.grassField = sentinel;
    r3.theme = E.theme_by_id('winter');
    r3.screen_name = 'game';
    r3.draw_guide_preview(box, scene);
    const maplessBlits = cv3.calls.filter(c => c[0] === 'drawImage');
    assertTrue(maplessBlits.length > 0, 'map-less game guide still draws a grass field');
    assertTrue(!maplessBlits.some(c => c[1] === sentinel),
        'map-less game guide never blits the retained themed field');
});

test('themes: the atlas bake remaps listed rects only, caches variants, spares direct atlases', () => {
    // Minimal pixel-backed canvas with real drawImage/getImageData/putImageData
    // — the recording fake has no pixel access, so the production bake
    // (_theme_atlas) falls back there; this test drives the real path.
    function pixelCanvas(w, h) {
        const cv = {
            _w: w, _h: h, data: new Uint8ClampedArray(w * h * 4),
            get width() { return this._w; },
            set width(v) { this._w = v; this.data = new Uint8ClampedArray(v * this._h * 4); },
            get height() { return this._h; },
            set height(v) { this._h = v; this.data = new Uint8ClampedArray(this._w * v * 4); },
            getContext() {
                const self = this;
                return {
                    imageSmoothingEnabled: false,
                    drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
                        if (arguments.length === 3) {
                            dx = sx; dy = sy; sx = 0; sy = 0;
                            sw = img.width; sh = img.height; dw = sw; dh = sh;
                        }
                        for (let y = 0; y < dh; y++) {
                            for (let x = 0; x < dw; x++) {
                                const so = ((sy + Math.floor(y * sh / dh)) * img.width
                                    + sx + Math.floor(x * sw / dw)) * 4;
                                const d = ((dy + y) * self._w + (dx + x)) * 4;
                                self.data[d] = img.data[so]; self.data[d + 1] = img.data[so + 1];
                                self.data[d + 2] = img.data[so + 2]; self.data[d + 3] = img.data[so + 3];
                            }
                        }
                    },
                    getImageData(x, y, w2, h2) {
                        const data = new Uint8ClampedArray(w2 * h2 * 4);
                        for (let yy = 0; yy < h2; yy++) {
                            for (let xx = 0; xx < w2; xx++) {
                                const so = ((y + yy) * self._w + (x + xx)) * 4;
                                const d = (yy * w2 + xx) * 4;
                                data[d] = self.data[so]; data[d + 1] = self.data[so + 1];
                                data[d + 2] = self.data[so + 2]; data[d + 3] = self.data[so + 3];
                            }
                        }
                        return { data, width: w2, height: h2 };
                    },
                    putImageData(imgData, x, y) {
                        for (let yy = 0; yy < imgData.height; yy++) {
                            for (let xx = 0; xx < imgData.width; xx++) {
                                const so = (yy * imgData.width + xx) * 4;
                                const d = ((y + yy) * self._w + (x + xx)) * 4;
                                self.data[d] = imgData.data[so]; self.data[d + 1] = imgData.data[so + 1];
                                self.data[d + 2] = imgData.data[so + 2]; self.data[d + 3] = imgData.data[so + 3];
                            }
                        }
                    }
                };
            }
        };
        return cv;
    }
    function fillSolid(cv, x, y, w, h, rgba) {
        for (let yy = y; yy < y + h; yy++) {
            for (let xx = x; xx < x + w; xx++) {
                const o = (yy * cv.width + xx) * 4;
                cv.data[o] = rgba[0]; cv.data[o + 1] = rgba[1];
                cv.data[o + 2] = rgba[2]; cv.data[o + 3] = rgba[3];
            }
        }
    }
    function rectColors(cv, f) {
        const seen = new Set();
        for (let y = 0; y < f.h; y++) {
            for (let x = 0; x < f.w; x++) {
                const o = ((f.y + y) * cv.width + (f.x + x)) * 4;
                if (cv.data[o + 3] === 0) { continue; }
                seen.add('#' + [cv.data[o], cv.data[o + 1], cv.data[o + 2]]
                    .map(v => v.toString(16).padStart(2, '0')).join(''));
            }
        }
        return seen;
    }
    const previousDocument = globalThis.document;
    globalThis.document = { createElement: () => pixelCanvas(1, 1) };
    try {
        // Synthetic 8x2 atlas: a bush rect and a carrot rect, BOTH solid
        // #58b368 — the hex the real atlas shares between bushes and carrot
        // tops, and one the AUTUMN bush rule remaps. The unlisted carrot
        // rect proves the remap is per-rect: same color, untouched there.
        const atlas = pixelCanvas(8, 2);
        fillSolid(atlas, 0, 0, 8, 2, [0x58, 0xb3, 0x68, 0xff]);
        const frames = {
            'bush-a': { x: 0, y: 0, w: 4, h: 2 },
            'carrot': { x: 4, y: 0, w: 4, h: 2 }
        };
        const r = Object.create(E.Renderer.prototype);
        r.theme = E.THEMES.meadow;
        r.frames = frames;
        r._baseAtlas = atlas;
        r.atlas = atlas;
        r._themeAtlases = {};
        r.set_theme('autumn');
        const baked = r.atlas;
        assertTrue(baked !== atlas, 'a variant atlas is baked');
        assertTrue(rectColors(baked, frames['bush-a']).has('#c25e22'),
            'bush rect recolored to the autumn orange');
        assertTrue(!rectColors(baked, frames['bush-a']).has('#58b368'),
            'bush rect lost the meadow green');
        assertTrue(rectColors(baked, frames['carrot']).has('#58b368'),
            'carrot rect untouched despite the shared hex');
        r.set_theme('meadow');
        assertTrue(r.atlas === atlas, 'meadow restores the base atlas');
        r.set_theme('autumn');
        assertTrue(r.atlas === baked, 'the autumn variant is cached across switches');
        // Winter leg: re-fill the bush rect with a frost-sentinel hex and
        // switch to winter — the bake must remap it to the frost tone while
        // the carrot rect (no matching rule) keeps its meadow green. This
        // drives the shared recolor_rect helper through the real _theme_atlas.
        fillSolid(atlas, 0, 0, 4, 2, [0x6c, 0xc4, 0x7b, 0xff]); // #6cc47b
        r.set_theme('winter');
        assertTrue(rectColors(r.atlas, frames['bush-a']).has('#e4f0f8'),
            'winter: sentinel rect takes the frost tone (grass base2)');
        assertTrue(rectColors(r.atlas, frames['carrot']).has('#58b368'),
            'winter: carrot rect untouched (no matching rule)');
        // a renderer whose atlas was assigned directly (no load) is left alone
        const r2 = Object.create(E.Renderer.prototype);
        r2.theme = E.THEMES.meadow;
        r2.frames = frames;
        r2.atlas = atlas;
        r2.set_theme('autumn');
        assertTrue(r2.atlas === atlas, 'directly assigned atlas untouched without a base');
        assertEqual(r2.theme.id, 'autumn', 'theme still tracked');
    } finally {
        if (previousDocument === undefined) { delete globalThis.document; }
        else { globalThis.document = previousDocument; }
    }
});

test('themes: recolor destinations stay relationally pinned to their palettes', () => {
    // The hex-validity audit alone would not catch a theme whose grass
    // ladder changed without its tile-grass rule (or autumn leaf colors
    // drifting from the bush destinations) — these relationships are
    // pinned EXACTLY here: role-by-role maps, not sorted-set comparisons
    // (a destination swap or a collapsed palette must fail).
    for (const id of ['autumn', 'winter']) {
        const theme = E.THEMES[id];
        const rule = theme.recolor.find(r => r.prefix === 'tile-grass-');
        assertTrue(!!rule, id + ' has a tile-grass rule');
        // Sources are the meadow blade tones; each maps to the same role in
        // the theme's own ladder (deep/deep2/shade/shade2).
        const meadow = E.THEMES.meadow.grass;
        const expected = {};
        expected[meadow.deep] = theme.grass.deep;
        expected[meadow.deep2] = theme.grass.deep2;
        expected[meadow.shade] = theme.grass.shade;
        expected[meadow.shade2] = theme.grass.shade2;
        assertDeepEqual(rule.map, expected,
            id + ' tile-grass map is role-exact against the ladders');
    }
    // Autumn leaf particles match the bush recolor destinations exactly,
    // in role order (base, light, highlight, dark) — falling leaves are
    // bush leaves. Winter deliberately poofs snow instead.
    const autumn = E.THEMES.autumn;
    const bushRule = autumn.recolor.find(r => r.prefix === 'bush-');
    const m = bushRule.map;
    assertDeepEqual(autumn.leafColors,
        [m['#58b368'], m['#6cc47a'], m['#a5e3ae'], m['#3f7d46']],
        'autumn leaf colors are the bush base/light/highlight/dark destinations');
    assertEqual(autumn.leafRim, m['#2e4a26'],
        'autumn leaf rim is the bush outline destination');
});

test('themes: frost-cap sentinels keep the meadow near-identical and map relationally', () => {
    // The frost caps are authored art (graphics-lab/gen_bush.js frost_caps):
    // sentinel hexes one blue unit off the light/highlight tones on the top
    // edge of every leaf's lit patch. This pins the full contract in BOTH
    // directions: the parent-normalized grids are golden-hashed (the approved
    // pre-frost art — every pixel, cap or not), the expected cap mask is
    // recomputed independently from the normalized grids and must equal the
    // actual sentinel set exactly (completeness AND validity), with role
    // correctness carried by the golden hash (a swapped role moves it).
    // The meadow delta is pinned numerically (one blue unit, cap pixels
    // only) and the rule maps relationally (autumn parent destinations,
    // winter grass base2).
    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();
    const CAP_LIGHT = '#6cc47b', CAP_HI = '#a5e3af';
    const PARENT = { '#6cc47b': '#6cc47a', '#a5e3af': '#a5e3ae' };
    // FNV-1a over the parent-normalized color grids — the approved pre-frost
    // art. Any change to any pixel (cap or not) moves the hash.
    const GOLDEN = { 'bush-a': 0x1d972213, 'bush-b': 0x484a63ff,
        'bush-c': 0x07d38c79, 'bush-d': 0x2414cf5d };
    function fnv1a(str) {
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return h >>> 0;
    }

    // Relational pins on the rule maps.
    const autumnMap = E.THEMES.autumn.recolor.find(r => r.prefix === 'bush-').map;
    assertEqual(autumnMap[CAP_LIGHT], autumnMap['#6cc47a'],
        'autumn: light sentinel follows its parent tone destination');
    assertEqual(autumnMap[CAP_HI], autumnMap['#a5e3ae'],
        'autumn: highlight sentinel follows its parent tone destination');
    const winterMap = E.THEMES.winter.recolor.find(r => r.prefix === 'bush-').map;
    assertEqual(winterMap[CAP_LIGHT], E.THEMES.winter.grass.base2,
        'winter: cap tone is the winter grass base2');
    assertEqual(winterMap[CAP_HI], E.THEMES.winter.grass.base2,
        'winter: both sentinels take the same snow tone');

    for (const name of ['bush-a', 'bush-b', 'bush-c', 'bush-d']) {
        const px = PX.parse_px(name, read_src('sprites-pixel/' + name + '.px'));
        const colors = PX.px_colors(px);
        // Parent-normalize: sentinels back to their parent tones — this
        // recovers the approved pre-frost art exactly.
        const norm = colors.map(row => row.map(c => (c && PARENT[c]) ? PARENT[c] : c));
        const joined = norm.map(row => row.map(c => (c === null ? '.' : c.slice(1))).join('')).join('');
        assertEqual(fnv1a(joined), GOLDEN[name], name + ': pre-frost art golden hash');

        // Expected cap mask, recomputed independently from the normalized
        // grid with the authoring rule (top edge of each lit patch).
        const expected = new Set();
        for (let y = 0; y < px.h; y++) {
            for (let x = 0; x < px.w; x++) {
                const c = norm[y][x];
                if (c !== '#6cc47a' && c !== '#a5e3ae') { continue; }
                const above = y > 0 ? norm[y - 1][x] : null;
                if (above === '#6cc47a' || above === '#a5e3ae') { continue; }
                expected.add(x + ',' + y);
            }
        }
        // The actual sentinel set must equal the expected mask exactly —
        // both directions (no missing caps, no extra caps). Role correctness
        // (CAP_LIGHT on former light pixels, CAP_HI on former highlight
        // pixels) is covered by the golden hash: a swapped role changes the
        // normalized grid and moves the hash. A per-pixel role assertion
        // derived from the normalized grid would be tautological (the
        // normalization maps each sentinel through its own parent entry).
        const actual = new Set();
        let maxDelta = 0;
        for (let y = 0; y < px.h; y++) {
            for (let x = 0; x < px.w; x++) {
                const c = colors[y][x];
                if (c !== CAP_LIGHT && c !== CAP_HI) { continue; }
                actual.add(x + ',' + y);
                const a = parseInt(c.slice(1), 16), b = parseInt(PARENT[c].slice(1), 16);
                const d = Math.max(
                    Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)),
                    Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)),
                    Math.abs((a & 255) - (b & 255)));
                maxDelta = Math.max(maxDelta, d);
            }
        }
        assertDeepEqual([...actual].sort(), [...expected].sort(),
            name + ': cap mask matches the authoring rule exactly (both directions)');
        assertTrue(actual.size > 0, name + ': carries cap pixels');
        assertEqual(maxDelta, 1, name + ': meadow delta is one blue unit, cap pixels only');
    }
});
