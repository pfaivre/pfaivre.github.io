export const SAVE_VERSION = 4;
export const SAVE_KEY = 'ange-gardien-save-v1';
export const DEFAULT_RENDER_QUALITY = 'auto';
export const RENDER_QUALITY_CYCLE = [
    { value: 'native', label: 'Natif' },
    { value: 'auto', label: 'Automatique' },
    { value: 'performance', label: 'Performance' }
];

export function createSave({
    LEVELS, VEGETABLES, BUYABLES, default_options, credit_coin_wallet,
    roll_vegetable_levels
}) {
    function default_mechanics_seen() {
        return { cut_grass: false, katana: false, mine: false, toggle: false };
    }

    function fresh_save(seed) {
        return {
            version: SAVE_VERSION,
            unlocked_level: 1,
            stars: {},
            best: {},
            total_score: 0,
            coin_wallet: 0,
            vegetable_levels: roll_vegetable_levels(seed),
            vegetables: [],
            jackpotager: false,
            options: default_options(),
            settings: { sound: true, music: true, timer_disabled: false, render_quality: DEFAULT_RENDER_QUALITY },
            help_seen: false,
            mechanics_seen: default_mechanics_seen()
        };
    }

    function normalize_mechanics_seen(raw) {
        var out = default_mechanics_seen();
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            if (Object.prototype.hasOwnProperty.call(raw, 'cut_grass') && typeof raw.cut_grass === 'boolean') {
                out.cut_grass = raw.cut_grass;
            }
            if (Object.prototype.hasOwnProperty.call(raw, 'katana') && typeof raw.katana === 'boolean') {
                out.katana = raw.katana;
            }
            if (Object.prototype.hasOwnProperty.call(raw, 'mine') && typeof raw.mine === 'boolean') {
                out.mine = raw.mine;
            }
            if (Object.prototype.hasOwnProperty.call(raw, 'toggle') && typeof raw.toggle === 'boolean') {
                out.toggle = raw.toggle;
            }
        }
        return out;
    }


    function migrate_save_v1(obj) {
        var v2 = {};
        for (var k in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, k)) { v2[k] = obj[k]; }
        }
        v2.version = 2;
        if (typeof v2.coin_wallet !== 'number' || !isFinite(v2.coin_wallet) || v2.coin_wallet < 0) {
            v2.coin_wallet = 0;
        }
        if (!v2.options || typeof v2.options !== 'object' || Array.isArray(v2.options)) {
            v2.options = {};
        }
        return v2;
    }

    function migrate_save_v2(obj) {
        var v3 = {};
        for (var k in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, k)) { v3[k] = obj[k]; }
        }
        v3.version = 3;
        var opts = {};
        if (v3.options && typeof v3.options === 'object' && !Array.isArray(v3.options)) {
            for (var ok in v3.options) {
                if (Object.prototype.hasOwnProperty.call(v3.options, ok)) { opts[ok] = v3.options[ok]; }
            }
        }
        opts.sablier = opts.sablier === true ? 1 : 0;
        v3.options = opts;
        return v3;
    }

    function migrate_save_v3(obj) {
        var v4 = {};
        for (var k in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, k)) { v4[k] = obj[k]; }
        }
        v4.version = SAVE_VERSION;
        v4.help_seen = false;
        v4.mechanics_seen = default_mechanics_seen();
        return v4;
    }


    function is_int(n) {
        return typeof n === 'number' && isFinite(n) && Math.floor(n) === n;
    }

    function validate_save(obj) {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { return null; }
        if (obj.version === 1) { obj = migrate_save_v1(obj); }
        if (obj.version === 2) { obj = migrate_save_v2(obj); }
        if (obj.version === 3) { obj = migrate_save_v3(obj); }
        if (obj.version !== SAVE_VERSION) { return null; }
        if (!is_int(obj.unlocked_level) || obj.unlocked_level < 1 || obj.unlocked_level > LEVELS.length) {
            return null;
        }
        if (typeof obj.total_score !== 'number' || !isFinite(obj.total_score) || obj.total_score < 0) {
            return null;
        }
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
        var settings = { sound: true, music: true, timer_disabled: false, render_quality: DEFAULT_RENDER_QUALITY };
        if (obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)) {
            if (typeof obj.settings.sound === 'boolean') { settings.sound = obj.settings.sound; }
            if (typeof obj.settings.music === 'boolean') { settings.music = obj.settings.music; }
            if (typeof obj.settings.timer_disabled === 'boolean') {
                settings.timer_disabled = obj.settings.timer_disabled;
            }
            if (obj.settings.render_quality === 'auto' || obj.settings.render_quality === 'native' ||
                obj.settings.render_quality === 'performance') {
                settings.render_quality = obj.settings.render_quality;
            }
        }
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
        var vegetables = [];
        if (Array.isArray(obj.vegetables)) {
            for (var wi = 0; wi < obj.vegetables.length && vegetables.length < VEGETABLES.length; wi++) {
                var vid2 = obj.vegetables[wi];
                if (veg_ids[vid2] && vegetables.indexOf(vid2) < 0) { vegetables.push(vid2); }
            }
        }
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
        var mechanics_seen = normalize_mechanics_seen(obj.mechanics_seen);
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
            settings: settings,
            help_seen: obj.help_seen === true,
            mechanics_seen: mechanics_seen
        };
    }


    function apply_win_rewards(save, level, total, stars, coins, vegId) {
        save.unlocked_level = Math.min(LEVELS.length, Math.max(save.unlocked_level, level + 1));
        save.stars[level] = Math.max(save.stars[level] || 0, stars);
        save.best[level] = Math.max(save.best[level] || 0, total);
        save.total_score += total;
        credit_coin_wallet(save, coins);
        var veg = null;
        if (vegId && save.vegetables.indexOf(vegId) < 0) {
            save.vegetables.push(vegId);
            veg = vegId;
            if (save.vegetables.length >= VEGETABLES.length) { save.jackpotager = true; }
        }
        return { veg: veg, count: save.vegetables.length, jackpotager: save.jackpotager === true };
    }
    return { validate_save: validate_save, apply_win_rewards: apply_win_rewards, fresh_save: fresh_save };
}
