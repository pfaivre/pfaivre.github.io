// Bush sprite variants (graphics lab): three 24x36 bushes chosen per bush cell
// by bush_sprite_index(map.seed, x, y) — deterministic per map, reshuffled by a
// new seed. Runs inside ange-gardien.test.js's scope (E, test, assert*,
// SPRITES_SRC, META_SRC, read_src).

test('bush variants: index in range and deterministic for every cell', function() {
    for (let s = 0; s < 50; s++) {
        for (let y = 0; y < 10; y++) {
            for (let x = 0; x < 15; x++) {
                const i = E.bush_sprite_index(s, x, y);
                assertTrue(i >= 0 && i < E.BUSH_SPRITES.length,
                    'index in range at seed ' + s + ' cell ' + x + ',' + y);
                assertEqual(E.bush_sprite_index(s, x, y), i, 'deterministic at ' + x + ',' + y);
            }
        }
    }
});

test('bush variants: all three appear on a map, roughly uniformly', function() {
    const seen = [0, 0, 0];
    for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 15; x++) { seen[E.bush_sprite_index(42, x, y)]++; }
    }
    for (let i = 0; i < E.BUSH_SPRITES.length; i++) {
        assertTrue(seen[i] >= 25, 'variant ' + i + ' appears enough (got ' + seen[i] + '/150)');
        assertTrue(seen[i] <= 90, 'variant ' + i + ' not over-represented (got ' + seen[i] + '/150)');
    }
});

test('bush variants: a new seed reshuffles most cells, same seed keeps them', function() {
    let changed = 0;
    for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 15; x++) {
            if (E.bush_sprite_index(42, x, y) !== E.bush_sprite_index(43, x, y)) { changed++; }
        }
    }
    assertTrue(changed > 60, 'seed 42 -> 43 reshuffles most cells (got ' + changed + '/150)');
    // restart with the same seed (R key) keeps every cell identical
    for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 15; x++) {
            assertEqual(E.bush_sprite_index(42, x, y), E.bush_sprite_index(42, x, y),
                'same seed same variant at ' + x + ',' + y);
        }
    }
});

test('bush variants: missing seed hashes as 0 (hand-made maps stay safe)', function() {
    const i = E.bush_sprite_index(undefined, 3, 4);
    assertEqual(i, E.bush_sprite_index(0, 3, 4), 'undefined seed behaves like seed 0');
});

test('bush variants: the three sprites are packed at 24x36, old single bush gone', function() {
    const SPRITES = new Function(SPRITES_SRC + '\n;return SPRITES;')();
    const META = new Function(META_SRC + '\n;return SPRITES_META;')();
    assertEqual(E.BUSH_SPRITES.length, 3, 'three bush variants');
    for (const n of E.BUSH_SPRITES) {
        assertTrue(!!SPRITES[n], 'SPRITES has ' + n);
        assertTrue(String(SPRITES[n]).indexOf('data:image/png;base64,') === 0, n + ' is a PNG data URI');
        assertTrue(!!META[n], 'META has ' + n);
        assertEqual(META[n].w, 24, n + ' width');
        assertEqual(META[n].h, 36, n + ' height');
        let px = null;
        try { px = read_src('sprites-pixel/' + n + '.px'); } catch (e) { /* missing */ }
        assertTrue(px !== null, 'sprites-pixel/' + n + '.px exists');
    }
    assertTrue(!SPRITES['bush'], 'old single bush sprite removed from the pack');
});
