// Carrot orientation (graphics lab): the 24x24 carrot lies horizontally and
// each carrot cell is mirrored or not via carrot_flipped(map.seed, x, y) —
// deterministic per map, reshuffled by a new seed, like the bush variants.
// Runs inside ange-gardien.test.js's scope (E, test, assert*,
// SPRITES_SRC, META_SRC, read_src).

test('carrot flip: 0/1 and deterministic for every cell', function() {
    for (let s = 0; s < 50; s++) {
        for (let y = 0; y < 10; y++) {
            for (let x = 0; x < 15; x++) {
                const f = E.carrot_flipped(s, x, y);
                assertTrue(f === 0 || f === 1,
                    'flip in {0,1} at seed ' + s + ' cell ' + x + ',' + y);
                assertEqual(E.carrot_flipped(s, x, y), f, 'deterministic at ' + x + ',' + y);
            }
        }
    }
});

test('carrot flip: both orientations appear on a map, roughly balanced', function() {
    const seen = [0, 0];
    for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 15; x++) { seen[E.carrot_flipped(42, x, y)]++; }
    }
    for (let i = 0; i < 2; i++) {
        assertTrue(seen[i] >= 50, 'orientation ' + i + ' appears enough (got ' + seen[i] + '/150)');
        assertTrue(seen[i] <= 100, 'orientation ' + i + ' not over-represented (got ' + seen[i] + '/150)');
    }
});

test('carrot flip: a new seed reshuffles most cells, same seed keeps them', function() {
    let changed = 0;
    for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 15; x++) {
            if (E.carrot_flipped(42, x, y) !== E.carrot_flipped(43, x, y)) { changed++; }
        }
    }
    assertTrue(changed > 60, 'seed 42 -> 43 reshuffles most cells (got ' + changed + '/150)');
    for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 15; x++) {
            assertEqual(E.carrot_flipped(42, x, y), E.carrot_flipped(42, x, y),
                'same seed same orientation at ' + x + ',' + y);
        }
    }
});

test('carrot flip: missing seed hashes as 0 (hand-made maps stay safe)', function() {
    assertEqual(E.carrot_flipped(undefined, 3, 4), E.carrot_flipped(0, 3, 4),
        'undefined seed behaves like seed 0');
});

test('carrot flip: bush picking still works after the shared-hash refactor', function() {
    // cell_hash is now shared with bush_sprite_index — same values as before
    for (let s = 0; s < 10; s++) {
        for (let y = 0; y < 10; y++) {
            for (let x = 0; x < 15; x++) {
                const i = E.bush_sprite_index(s, x, y);
                assertTrue(i >= 0 && i < E.BUSH_SPRITES.length, 'bush index in range');
                assertEqual(i, E.cell_hash(s, x, y) % E.BUSH_SPRITES.length, 'bush uses cell_hash');
            }
        }
    }
});

test('carrot sprite: packed at 24x24, .px source present', function() {
    const SPRITES = new Function(SPRITES_SRC + '\n;return SPRITES;')();
    const META = new Function(META_SRC + '\n;return SPRITES_META;')();
    assertTrue(!!SPRITES['carrot'], 'SPRITES has carrot');
    assertTrue(String(SPRITES['carrot']).indexOf('data:image/png;base64,') === 0, 'carrot is a PNG data URI');
    assertTrue(!!META['carrot'], 'META has carrot');
    assertEqual(META['carrot'].w, 24, 'carrot width');
    assertEqual(META['carrot'].h, 24, 'carrot height');
    let px = null;
    try { px = read_src('sprites-pixel/carrot.px'); } catch (e) { /* missing */ }
    assertTrue(px !== null, 'sprites-pixel/carrot.px exists');
});
