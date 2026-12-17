// Test cases: save validation. Run by ange-gardien.test.js (gjs) — do not run standalone.

/* ---------- save validation ---------- */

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
    assertEqual(E.validate_save({ version: 2, unlocked_level: 1, total_score: 0 }), null, 'wrong version');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 0, total_score: 0 }), null, 'level 0 invalid');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 19, total_score: 0 }), null, 'level 19 invalid');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 1.5, total_score: 0 }), null, 'non-int level');
    assertEqual(E.validate_save({ version: 1, unlocked_level: 1, total_score: -5 }), null, 'negative score');
    // partial garbage inside stars/best is filtered, not fatal
    const mixed = E.validate_save({
        version: 1, unlocked_level: 2, total_score: 10,
        stars: { '1': 2, '2': 9, 'x': 1 }, best: { '1': 100, '3': 'no' }
    });
    assertTrue(mixed !== null);
    assertDeepEqual(Object.keys(mixed.stars), ['1']);
    assertDeepEqual(Object.keys(mixed.best), ['1']);
    assertDeepEqual(mixed.settings, { sound: true, music: true }, 'default settings');
});

