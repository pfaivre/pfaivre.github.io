/* ange-gardien-save.js — save schema and validation for Ange gardien. Pure
   logic, no DOM: headless-safe. On the page it is loaded after
   ange-gardien-gen.js (validate_save reads LEVELS, VEGETABLES, OPTION_DEFAULTS
   and BUYABLES), in one shared global scope.
   Owns: SAVE_VERSION, SAVE_KEY, is_int, migrate_save_v1, validate_save.
   Bump SAVE_VERSION ONLY together with a migration branch in validate_save
   (SPEC §6): foreign/unreadable versions reset to a fresh save.
   - v1 (pre-M5): no Jackpotager fields — they were optional inside v1 from M5.
   - v2 (M6, boutique A19): adds coin_wallet and options; v1 saves migrate via
     migrate_save_v1 (everything kept, wallet/options defaulted). */

// Current save schema version. Bump ONLY together with a migration branch in
// validate_save (SPEC §6): foreign/unreadable versions reset to a fresh save.
var SAVE_VERSION = 2;
var SAVE_KEY = 'ange-gardien-save-v1'; // key name kept on purpose: the v1 saves live under it

/* ---------- migrations ---------- */

// v1 -> v2 (M6, boutique): keep every v1 field (stars, best, Jackpotager
// fields, settings…) and add the new fields with defaults.
function migrate_save_v1(obj) {
    var v2 = {};
    for (var k in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, k)) { v2[k] = obj[k]; }
    }
    v2.version = SAVE_VERSION;
    if (typeof v2.coin_wallet !== 'number' || !isFinite(v2.coin_wallet) || v2.coin_wallet < 0) {
        v2.coin_wallet = 0;
    }
    if (!v2.options || typeof v2.options !== 'object' || Array.isArray(v2.options)) {
        v2.options = {};
    }
    return v2;
}

/* ---------- save validation ----------
   Tolerant normalizer: anything invalid makes the whole save null (the UI
   then starts fresh); partial but well-typed fields are kept. */

function is_int(n) {
    return typeof n === 'number' && isFinite(n) && Math.floor(n) === n;
}

function validate_save(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { return null; }
    if (obj.version === 1) { obj = migrate_save_v1(obj); } // v1 -> v2 migration (M6)
    if (obj.version !== SAVE_VERSION) { return null; } // foreign/unreadable version -> fresh save
    if (!is_int(obj.unlocked_level) || obj.unlocked_level < 1 || obj.unlocked_level > LEVELS.length) {
        return null;
    }
    if (typeof obj.total_score !== 'number' || !isFinite(obj.total_score) || obj.total_score < 0) {
        return null;
    }
    // coin wallet (A19): the only boutique currency, fed by coin pickups only
    if (typeof obj.coin_wallet !== 'number' || !isFinite(obj.coin_wallet) || obj.coin_wallet < 0) {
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
    // Jackpotager fields (A18, M5): optional since they predate M5 saves.
    // vegetable_levels: { "level 1..18": vegetableId } — each vegetable used
    // at most once, at most one entry per level, capped at VEGETABLES.length.
    // null-prototype maps: inherited property names (constructor, __proto__…)
    // must not pass as vegetable ids
    var veg_ids = Object.create(null);
    for (var vi = 0; vi < VEGETABLES.length; vi++) { veg_ids[VEGETABLES[vi].id] = true; }
    var vegetable_levels = {}, usedVeg = Object.create(null), nVeg = 0;
    if (obj.vegetable_levels && typeof obj.vegetable_levels === 'object' && !Array.isArray(obj.vegetable_levels)) {
        for (k in obj.vegetable_levels) {
            lv = parseInt(k, 10);
            var vid = obj.vegetable_levels[k];
            if (is_int(lv) && lv >= 1 && lv <= LEVELS.length && veg_ids[vid] &&
                !usedVeg[vid] && nVeg < VEGETABLES.length) {
                usedVeg[vid] = 1;
                vegetable_levels[lv] = vid;
                nVeg++;
            }
        }
    }
    // vegetables: collected vegetable ids, valid and deduped
    var vegetables = [];
    if (Array.isArray(obj.vegetables)) {
        for (var wi = 0; wi < obj.vegetables.length && vegetables.length < VEGETABLES.length; wi++) {
            var vid2 = obj.vegetables[wi];
            if (veg_ids[vid2] && vegetables.indexOf(vid2) < 0) { vegetables.push(vid2); }
        }
    }
    // boutique options (A19, v2): schema driven by BUYABLES — leveled options
    // are ints 0..max, one-shot (max 1) options are booleans; anything else
    // falls back to the defaults
    var options = default_options();
    if (obj.options && typeof obj.options === 'object' && !Array.isArray(obj.options)) {
        for (var bi = 0; bi < BUYABLES.length; bi++) {
            var bb = BUYABLES[bi];
            var raw = obj.options[bb.id];
            if (bb.max === 1) {
                if (typeof raw === 'boolean') { options[bb.id] = raw; }
            } else if (is_int(raw) && raw >= 0 && raw <= bb.max) {
                options[bb.id] = raw;
            }
        }
    }
    return {
        version: SAVE_VERSION,
        unlocked_level: obj.unlocked_level,
        stars: stars,
        best: best,
        total_score: obj.total_score,
        coin_wallet: obj.coin_wallet,
        vegetable_levels: vegetable_levels,
        vegetables: vegetables,
        jackpotager: obj.jackpotager === true,
        options: options,
        settings: settings
    };
}
