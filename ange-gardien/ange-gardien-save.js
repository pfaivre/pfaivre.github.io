/* ange-gardien-save.js — save schema and validation for Ange gardien. Pure
   logic, no DOM: headless-safe. On the page it is loaded after
   ange-gardien-gen.js (validate_save reads LEVELS), in one shared global scope.
   Owns: SAVE_VERSION, SAVE_KEY, is_int, validate_save.
   Bump SAVE_VERSION ONLY together with a migration branch in validate_save
   (SPEC §6): foreign/unreadable versions reset to a fresh save. */

// Current save schema version. Bump ONLY together with a migration branch in
// validate_save (SPEC §6): foreign/unreadable versions reset to a fresh save.
var SAVE_VERSION = 1;
var SAVE_KEY = 'ange-gardien-save-v1';

/* ---------- save validation ----------
   Tolerant normalizer: anything invalid makes the whole save null (the UI
   then starts fresh); partial but well-typed fields are kept. */

function is_int(n) {
    return typeof n === 'number' && isFinite(n) && Math.floor(n) === n;
}

function validate_save(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { return null; }
    if (obj.version !== SAVE_VERSION) { return null; } // no migration yet: v1 is current (SPEC §6)
    if (!is_int(obj.unlocked_level) || obj.unlocked_level < 1 || obj.unlocked_level > LEVELS.length) {
        return null;
    }
    if (typeof obj.total_score !== 'number' || !isFinite(obj.total_score) || obj.total_score < 0) {
        return null;
    }
    var stars = {}, best = {}, k, lv;
    if (obj.stars && typeof obj.stars === 'object' && !Array.isArray(obj.stars)) {
        for (k in obj.stars) {
            lv = parseInt(k, 10);
            if (is_int(lv) && lv >= 1 && lv <= LEVELS.length &&
                is_int(obj.stars[k]) && obj.stars[k] >= 0 && obj.stars[k] <= 3) {
                stars[lv] = obj.stars[k];
            }
        }
    }
    if (obj.best && typeof obj.best === 'object' && !Array.isArray(obj.best)) {
        for (k in obj.best) {
            lv = parseInt(k, 10);
            if (is_int(lv) && lv >= 1 && lv <= LEVELS.length &&
                typeof obj.best[k] === 'number' && isFinite(obj.best[k]) && obj.best[k] >= 0) {
                best[lv] = obj.best[k];
            }
        }
    }
    var settings = { sound: true, music: true };
    if (obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)) {
        if (typeof obj.settings.sound === 'boolean') { settings.sound = obj.settings.sound; }
        if (typeof obj.settings.music === 'boolean') { settings.music = obj.settings.music; }
    }
    return {
        version: SAVE_VERSION,
        unlocked_level: obj.unlocked_level,
        stars: stars,
        best: best,
        total_score: obj.total_score,
        settings: settings
    };
}
