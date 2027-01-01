

test('validate_save: valid save normalizes, corrupt saves are rejected', () => {
    const good = {
        version: 1, unlocked_level: 3, total_score: 4000,
        stars: { '1': 3, '2': 2 }, best: { '1': 1520 },
        settings: { sound: false, music: true }
    };
    const v = E.validate_save(good);
    assertTrue(v !== null);
    assertEqual(v.unlocked_level, 3);
    assertEqual(v.stars['1'], 3);
    assertEqual(v.settings.sound, false);
    assertEqual(E.validate_save(null), null);
    assertEqual(E.validate_save('x'), null);
    assertEqual(E.validate_save({ version: 99, unlocked_level: 1, total_score: 0, coin_wallet: 0 }), null, 'foreign version');
    assertEqual(E.validate_save({ version: 0, unlocked_level: 1, total_score: 0, coin_wallet: 0 }), null, 'version 0 rejected');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 0, total_score: 0 }), null, 'level 0 invalid');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 19, total_score: 0 }), null, 'level 19 invalid');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 1.5, total_score: 0 }), null, 'non-int level');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 1, total_score: -5 }), null, 'negative score');
    const mixed = E.validate_save({
        version: 1, unlocked_level: 2, total_score: 10,
        stars: { '1': 2, '2': 9, 'x': 1 }, best: { '1': 100, '3': 'no' }
    });
    assertTrue(mixed !== null);
    assertDeepEqual(Object.keys(mixed.stars), ['1']);
    assertDeepEqual(Object.keys(mixed.best), ['1']);
    assertDeepEqual(mixed.settings, { sound: true, music: true, timer_disabled: false, render_quality: 'auto' }, 'default settings');
});

test('validate_save: Jackpotager fields (vegetable_levels / vegetables / jackpotager, A18)', () => {
    const legacy = E.validate_save({ version: 1, unlocked_level: 2, total_score: 5 });
    assertTrue(legacy !== null);
    assertDeepEqual(legacy.vegetable_levels, {}, 'missing vegetable_levels -> {}');
    assertDeepEqual(legacy.vegetables, [], 'missing vegetables -> []');
    assertEqual(legacy.jackpotager, false, 'missing jackpotager -> false');
    const full = E.validate_save({
        version: 1, unlocked_level: 2, total_score: 5,
        vegetable_levels: { '3': 'radis', '7': 'mais' },
        vegetables: ['radis'],
        jackpotager: false
    });
    assertTrue(full !== null);
    assertDeepEqual(full.vegetable_levels, { '3': 'radis', '7': 'mais' });
    assertDeepEqual(full.vegetables, ['radis']);
    assertEqual(full.jackpotager, false);
    const mixed = E.validate_save({
        version: 1, unlocked_level: 2, total_score: 5,
        vegetable_levels: { '0': 'radis', '19': 'mais', 'x': 'tomate', '3': 'radis', '4': 'radis', '5': 'zzz' },
        vegetables: ['radis', 'radis', 'nope', 'mais'],
        jackpotager: 'yes'
    });
    assertTrue(mixed !== null);
    assertDeepEqual(mixed.vegetable_levels, { '3': 'radis' }, 'only valid, distinct entries kept');
    assertDeepEqual(mixed.vegetables, ['radis', 'mais'], 'valid ids, deduped');
    assertEqual(mixed.jackpotager, false, 'non-boolean -> false');
    // inherited property names are not vegetable ids (null-prototype lookup maps)
    const proto = E.validate_save({
        version: 1, unlocked_level: 2, total_score: 5,
        vegetable_levels: { '5': 'constructor' },
        vegetables: ['constructor', '__proto__', 'toString']
    });
    assertTrue(proto !== null);
    assertDeepEqual(proto.vegetable_levels, {}, 'inherited names rejected as level vegetables');
    assertDeepEqual(proto.vegetables, [], 'inherited names rejected as collected vegetables');
    const rolled = E.roll_vegetable_levels(42);
    const ok = E.validate_save({
        version: 1, unlocked_level: 18, total_score: 999,
        vegetable_levels: rolled,
        vegetables: E.VEGETABLES.map(v => v.id),
        jackpotager: true
    });
    assertTrue(ok !== null);
    assertDeepEqual(ok.vegetable_levels, rolled, '8 rolled levels kept');
    assertEqual(ok.vegetables.length, 8);
    assertEqual(ok.jackpotager, true);
});

test('validate_save: v1 -> v4 migration chain keeps everything and defaults wallet/options', () => {
    const v1 = {
        version: 1, unlocked_level: 3, total_score: 4000,
        stars: { '1': 3 }, best: { '1': 1520 },
        vegetable_levels: { '5': 'radis', '9': 'mais' },
        vegetables: ['radis'], jackpotager: false,
        settings: { sound: false, music: true }
    };
    const v = E.validate_save(v1);
    assertTrue(v !== null, 'v1 save migrates instead of resetting');
    assertEqual(v.version, 4, 'migrated to the current version');
    assertEqual(v.unlocked_level, 3);
    assertEqual(v.stars['1'], 3);
    assertEqual(v.best['1'], 1520);
    assertEqual(v.total_score, 4000);
    assertEqual(v.coin_wallet, 0, 'wallet defaulted');
    assertDeepEqual(v.options,
        { fleche_plus: 0, katana_plus: 0, katana_infini: false, sablier: 0, aimant: false },
        'options defaulted');
    assertDeepEqual(v.vegetable_levels, { '5': 'radis', '9': 'mais' }, 'M5 fields kept');
    assertDeepEqual(v.vegetables, ['radis']);
    assertEqual(v.settings.sound, false);
    const v1w = E.validate_save({ version: 1, unlocked_level: 1, total_score: 0, coin_wallet: 250 });
    assertTrue(v1w !== null && v1w.coin_wallet === 250, 'v1 wallet preserved by the migration');
    const v1c = E.validate_save({ version: 1, unlocked_level: 1, total_score: 0, coin_wallet: 'lots' });
    assertTrue(v1c !== null && v1c.coin_wallet === 0);
});

test('validate_save: v2 -> v4 migration — wallet + options normalized, sablier bool -> level', () => {
    const good = {
        version: 2, unlocked_level: 2, total_score: 10, coin_wallet: 120,
        options: { fleche_plus: 2, katana_plus: 0, katana_infini: true, sablier: false, aimant: true },
        settings: { sound: true, music: true, timer_disabled: false, render_quality: 'native' }
    };
    const v = E.validate_save(good);
    assertTrue(v !== null);
    assertEqual(v.version, 4, 'migrated to the current version');
    assertEqual(v.settings.render_quality, 'native', 'an explicit native choice survives migration');
    assertEqual(v.coin_wallet, 120);
    assertDeepEqual(v.options,
        { fleche_plus: 2, katana_plus: 0, katana_infini: true, sablier: 0, aimant: true });
    const owned = E.validate_save({
        version: 2, unlocked_level: 1, total_score: 0, coin_wallet: 0,
        options: { sablier: true }
    });
    assertTrue(owned !== null);
    assertEqual(owned.options.sablier, 1, 'v2 sablier true -> level 1 (+15 s, new rate)');
    const d = E.validate_save({ version: 2, unlocked_level: 1, total_score: 0, coin_wallet: 0 });
    assertTrue(d !== null);
    assertDeepEqual(d.options,
        { fleche_plus: 0, katana_plus: 0, katana_infini: false, sablier: 0, aimant: false });
    assertDeepEqual(d.vegetable_levels, {});
    assertDeepEqual(d.vegetables, []);
    assertEqual(d.jackpotager, false);
    assertEqual(E.validate_save({ version: 2, unlocked_level: 1, total_score: 0, coin_wallet: -5 }), null,
        'negative wallet');
    assertEqual(E.validate_save({ version: 2, unlocked_level: 1, total_score: 0, coin_wallet: 'x' }), null,
        'non-numeric wallet');
    const m = E.validate_save({
        version: 2, unlocked_level: 1, total_score: 0, coin_wallet: 5,
        options: { fleche_plus: 9, katana_plus: 1, katana_infini: 'yes', sablier: true, aimant: 1, extra: 3 }
    });
    assertTrue(m !== null);
    assertEqual(m.options.fleche_plus, 0, 'out-of-range level -> default');
    assertEqual(m.options.katana_plus, 1, 'valid level kept');
    assertEqual(m.options.katana_infini, false, 'non-bool -> default');
    assertEqual(m.options.sablier, 1, 'v2 boolean sablier migrates to level 1');
    assertEqual(m.options.aimant, false, 'non-bool -> default');
});

test('validate_save: v4 schema — sablier is a leveled option 0..4', () => {
    const good = E.validate_save({
        version: 4, unlocked_level: 2, total_score: 10, coin_wallet: 120,
        options: { fleche_plus: 2, katana_plus: 0, katana_infini: true, sablier: 4, aimant: true }
    });
    assertTrue(good !== null);
    assertEqual(good.version, 4);
    assertEqual(good.options.sablier, 4, 'max sablier level kept');
    const over = E.validate_save({
        version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0,
        options: { sablier: 5 }
    });
    assertEqual(over.options.sablier, 0, 'level 5 > max 4 -> default');
    const bool = E.validate_save({
        version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0,
        options: { sablier: true }
    });
    assertEqual(bool.options.sablier, 0, 'boolean in a v4 save -> default (leveled options are ints)');
});

test('validate_save: v3 -> v4 migration — help_seen starts false so old saves see the help once', () => {
    const v3 = {
        version: 3, unlocked_level: 5, total_score: 3000, coin_wallet: 40,
        stars: { '1': 3 }, best: { '1': 800 },
        options: { fleche_plus: 1, katana_plus: 0, katana_infini: false, sablier: 2, aimant: false },
        settings: { sound: false, music: true }
    };
    const v = E.validate_save(v3);
    assertTrue(v !== null, 'v3 save migrates instead of resetting');
    assertEqual(v.version, 4);
    assertEqual(v.help_seen, false, 'old save has not seen the illustrated help yet');
    assertDeepEqual(v.mechanics_seen, { cut_grass: false, katana: false, mine: false, toggle: false },
        'old save has not seen any mechanic guide');
    assertEqual(v.unlocked_level, 5, 'progress kept');
    assertEqual(v.coin_wallet, 40);
    assertDeepEqual(v.options, v3.options, 'options kept');
    assertEqual(v.settings.sound, false);
    assertEqual(v.settings.render_quality, 'auto',
        'an existing v3 save without a render choice adopts the default');
    const inherited = { cut_grass: true, katana: true, mine: true, toggle: true };
    const v1 = E.validate_save({ version: 1, unlocked_level: 2, total_score: 10,
        help_seen: true, mechanics_seen: inherited });
    assertEqual(v1.help_seen, false, 'v1 save also gets help_seen false through the chain');
    assertDeepEqual(v1.mechanics_seen, { cut_grass: false, katana: false, mine: false, toggle: false },
        'v1 save passes through the v3 mechanic-guide reset');
    const v2 = E.validate_save({ version: 2, unlocked_level: 2, total_score: 10, coin_wallet: 0,
        help_seen: true, mechanics_seen: inherited });
    assertEqual(v2.help_seen, false, 'v2 save also gets help_seen false through the chain');
    assertDeepEqual(v2.mechanics_seen, { cut_grass: false, katana: false, mine: false, toggle: false },
        'v2 save passes through the v3 mechanic-guide reset');
});

test('validate_save: v4 schema — help_seen is a boolean, default false', () => {
    const seen = E.validate_save({
        version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0, help_seen: true
    });
    assertTrue(seen !== null);
    assertEqual(seen.help_seen, true, 'true kept');
    const missing = E.validate_save({ version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0 });
    assertEqual(missing.help_seen, false, 'missing -> false');
    const junk = E.validate_save({
        version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0, help_seen: 'yes'
    });
    assertEqual(junk.help_seen, false, 'non-boolean -> false');
});

test('validate_save: mechanic guide flags are independent booleans with safe defaults', () => {
    const save = E.validate_save({
        version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0,
        mechanics_seen: { cut_grass: true, katana: true, mine: 'yes', toggle: true, extra: true }
    });
    assertTrue(save !== null);
    assertDeepEqual(save.mechanics_seen, { cut_grass: true, katana: true, mine: false, toggle: true });
    const missing = E.validate_save({ version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0 });
    assertDeepEqual(missing.mechanics_seen, { cut_grass: false, katana: false, mine: false, toggle: false });
    const junk = E.validate_save({
        version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0, mechanics_seen: 'all'
    });
    assertDeepEqual(junk.mechanics_seen, { cut_grass: false, katana: false, mine: false, toggle: false });
    const inheritedFlags = Object.create({ cut_grass: true, katana: true });
    inheritedFlags.mine = true;
    const inherited = E.validate_save({
        version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0, mechanics_seen: inheritedFlags
    });
    assertDeepEqual(inherited.mechanics_seen,
        { cut_grass: false, katana: false, mine: true, toggle: false },
        'inherited flags are ignored');
});

test('fresh_save: native factory creates a complete valid save from an explicit seed', () => {
    const seed = 123456789;
    const save = E.fresh_save(seed);
    assertEqual(save.version, E.SAVE_VERSION);
    assertEqual(save.unlocked_level, 1);
    assertEqual(save.total_score, 0);
    assertEqual(save.coin_wallet, 0);
    assertDeepEqual(save.stars, {});
    assertDeepEqual(save.best, {});
    assertDeepEqual(save.vegetable_levels, E.roll_vegetable_levels(seed));
    assertEqual(Object.keys(save.vegetable_levels).length, E.VEGETABLES.length);
    assertDeepEqual(save.vegetables, []);
    assertEqual(save.jackpotager, false);
    assertDeepEqual(save.options, E.default_options());
    assertDeepEqual(save.settings, { sound: true, music: true, timer_disabled: false, render_quality: 'auto' });
    assertEqual(save.help_seen, false);
    assertDeepEqual(save.mechanics_seen,
        { cut_grass: false, katana: false, mine: false, toggle: false });
    assertDeepEqual(E.validate_save(save), save, 'fresh save round-trips through validation');
    assertDeepEqual(E.fresh_save(seed), save, 'the same seed is deterministic');
});

test('save: timer accessibility setting persists as a normalized boolean', () => {
    const save = E.fresh_save(1);
    save.settings.timer_disabled = true;
    const restored = E.validate_save(JSON.parse(JSON.stringify(save)));
    assertEqual(restored.settings.timer_disabled, true);
    restored.settings.timer_disabled = 'yes';
    assertEqual(E.validate_save(restored).settings.timer_disabled, false);
    delete restored.settings.timer_disabled;
    assertEqual(E.validate_save(restored).settings.timer_disabled, false);
});

test('save: render quality defaults to auto and preserves explicit choices', () => {
    const save = E.fresh_save(1);
    assertEqual(E.DEFAULT_RENDER_QUALITY, 'auto', 'one shared default drives creation and validation');
    assertEqual(save.settings.render_quality, 'auto', 'fresh saves and resets default to automatic');
    save.settings.render_quality = 'native';
    let restored = E.validate_save(JSON.parse(JSON.stringify(save)));
    assertEqual(restored.settings.render_quality, 'native', 'an explicit native choice persists');
    restored.settings.render_quality = 'auto';
    restored = E.validate_save(restored);
    assertEqual(restored.settings.render_quality, 'auto', 'automatic persists');
    restored.settings.render_quality = 'performance';
    restored = E.validate_save(restored);
    assertEqual(restored.settings.render_quality, 'performance', 'performance persists');
    restored.settings.render_quality = 'invalid';
    restored = E.validate_save(restored);
    assertEqual(restored.settings.render_quality, 'auto', 'invalid value adopts the default');
    delete restored.settings.render_quality;
    restored = E.validate_save(restored);
    assertEqual(restored.settings.render_quality, 'auto', 'missing value adopts the default');
    const existing = E.validate_save({
        version: 4, unlocked_level: 1, total_score: 0, coin_wallet: 0,
        settings: { sound: false, music: true }
    });
    assertEqual(existing.settings.render_quality, 'auto',
        'an existing save without a render choice adopts the default');
    assertDeepEqual(E.RENDER_QUALITY_CYCLE.map(choice => choice.value),
        ['native', 'auto', 'performance'], 'one shared cycle drives UI and actions');
});

test('fresh_save: app composition and menu actions supply a seed at both call sites', () => {
    const app = read_src('src/ui/app.mjs');
    const menu = read_src('src/ui/menu-actions.mjs');
    assertTrue(app.includes('var fresh_save = AGSave.fresh_save;'),
        'app uses the native factory method');
    assertTrue(app.includes('fresh_save: fresh_save,'),
        'app supplies the native factory to menu actions');
    assertTrue(!app.includes('function fresh_save()'), 'app no longer owns the save shape');
    assertTrue(!app.includes('default_mechanics_seen'),
        'app has no reference to the factory-private default helper');
    assertEqual(menu.split('fresh_save(rand_seed())').length - 1, 2,
        'load and reset both supply an explicit random seed');
});
