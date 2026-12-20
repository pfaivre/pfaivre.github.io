/* ange-gardien-save.js — save schema and validation for Ange gardien. Pure
   logic, no DOM: headless-safe. On the page it is loaded after
   ange-gardien-gen.js (validate_save reads LEVELS, VEGETABLES, OPTION_DEFAULTS
   and BUYABLES), in one shared global scope.
   Owns: SAVE_VERSION, SAVE_KEY, is_int, migrate_save_v1, validate_save,
   apply_win_rewards.
   Bump SAVE_VERSION ONLY together with a migration branch in validate_save
   (SPEC §6): foreign/unreadable versions reset to a fresh save.
   - v1 (pre-M5): no Jackpotager fields — they were optional inside v1 from M5.
   - v2 (M6, boutique A19): adds coin_wallet and options; v1 saves migrate via
     migrate_save_v1 (everything kept, wallet/options defaulted).
   - v3 (boutique rebalance): the sablier becomes a leveled option (0..4,
     +15 s per level) instead of a one-shot boolean (+60 s); v2 saves migrate
     via migrate_save_v2 (existing owners keep one sablier at the new rate). */

// Current save schema version. Bump ONLY together with a migration branch in
// validate_save (SPEC §6): foreign/unreadable versions reset to a fresh save.
var SAVE_VERSION = 3;
var SAVE_KEY = 'ange-gardien-save-v1'; // key name kept on purpose: the v1 saves live under it

/* ---------- migrations ---------- */

// v1 -> v2 (M6, boutique): keep every v1 field (stars, best, Jackpotager
// fields, settings…) and add the new fields with defaults.
function migrate_save_v1(obj) {
    var v2 = {};
    for (var k in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, k)) { v2[k] = obj[k]; }
    }
    v2.version = 2; // v1 -> v2; validate_save then runs the v2 -> v3 branch
    if (typeof v2.coin_wallet !== 'number' || !isFinite(v2.coin_wallet) || v2.coin_wallet < 0) {
        v2.coin_wallet = 0;
    }
    if (!v2.options || typeof v2.options !== 'object' || Array.isArray(v2.options)) {
        v2.options = {};
    }
    return v2;
}

// v2 -> v3 (boutique rebalance): the sablier becomes a leveled option
// (0..4, +15 s per level) instead of a one-shot boolean (+60 s). Existing
// owners keep ONE sablier at the new rate (owner decision). The other
// options are unchanged (fleche_plus/katana_plus ints, katana_infini and
// aimant one-shot booleans).
function migrate_save_v2(obj) {
    var v3 = {};
    for (var k in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, k)) { v3[k] = obj[k]; }
    }
    v3.version = SAVE_VERSION;
    var opts = {};
    if (v3.options && typeof v3.options === 'object' && !Array.isArray(v3.options)) {
        for (var ok in v3.options) {
            if (Object.prototype.hasOwnProperty.call(v3.options, ok)) { opts[ok] = v3.options[ok]; }
        }
    }
    opts.sablier = opts.sablier === true ? 1 : 0; // boolean -> level
    v3.options = opts;
    return v3;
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
    if (obj.version === 2) { obj = migrate_save_v2(obj); } // v2 -> v3 (sablier leveled)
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

/* ---------- win rewards ---------- */

// Applies ALL win rewards to the save in one call (mutates save, returns what
// the UI needs to announce): next-level unlock, stars, best, total score, coin
// wallet (A19) and the earned Jackpotager vegetable (A18 — earned ONLY on a
// won run, owner decision). The UI calls this once and then persists ONCE, so
// a failure cannot leave a half-applied reward.
// level is 1-based; total/stars/coins come from score_run/stars_for; vegId is
// the map's vegetable id when the run took it, else null.
// Returns { veg: <id actually recorded, or null if none/already collected>,
//           count: <vegetables.length>, jackpotager: <bool> }.
function apply_win_rewards(save, level, total, stars, coins, vegId) {
    save.unlocked_level = Math.min(LEVELS.length, Math.max(save.unlocked_level, level + 1));
    save.stars[level] = Math.max(save.stars[level] || 0, stars);
    save.best[level] = Math.max(save.best[level] || 0, total);
    save.total_score += total;
    credit_coin_wallet(save, coins); // A19: only a WON attempt feeds the wallet
    var veg = null;
    if (vegId && save.vegetables.indexOf(vegId) < 0) {
        save.vegetables.push(vegId);
        veg = vegId;
        if (save.vegetables.length >= VEGETABLES.length) { save.jackpotager = true; }
    }
    return { veg: veg, count: save.vegetables.length, jackpotager: save.jackpotager === true };
}
