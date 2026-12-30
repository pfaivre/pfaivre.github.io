/* rummikub-rules.mjs — constants, settings, tile/pool helpers and meld
   validation. Pure functions: no game state, no DOM. Loaded first. */

/**
 * Rummikub (solo training or vs AI) by pfaivre
 *
 * Training mode: you play alone against the draw pile. Vs-IA mode: 1-3 AI
 * opponents take a turn after each of yours. In both modes you lay down
 * melds (runs of the same color or sets of the same number, 3 tiles
 * minimum) from your rack onto the table, rearrange the table as you
 * like, and win by emptying your rack. The first meld you lay must be
 * worth at least 30 points (a joker is worth 30) and must come entirely
 * from your rack as new group(s): existing table groups may not be
 * extended or rearranged until your initial meld is down. If you cannot
 * play, draw a tile — drawing ends your turn. When the pool runs out, the
 * player with the fewest tiles left wins.
 *
 * The rules engine (everything above the UI section) is pure and runs
 * without a DOM, so it can be unit-tested headlessly.
 */

/* ---------- Rules engine ---------- */

export var COLORS = ['noir', 'rouge', 'bleu', 'orange'];
export var MIN_MELD = 3;
export var INITIAL_MIN_POINTS = 30;
export var RACK_SIZE = 14;
export var JOKER_POINTS = 30;
// Pool of common French first names for AI opponents, 8 letters max each.
// Every new AI game draws distinct names at random from this pool and
// prefixes them with "IA " (see new_game in rummikub-engine.mjs), so status
// messages and history entries read naturally ("IA Camille réfléchit…").
// Names must stay single words without spaces: the dump format separates
// the opponent name from its fields with spaces (rummikub-dump.mjs).
// The pool is balanced: 50 male first names, then 50 female (a few names
// are unisex in French — Sacha, Alexis, Camille, Charlie — and sit in
// either block).
export var AI_NAMES = [
    // 50 male first names
    'Lucas', 'Hugo', 'Louis', 'Gabriel', 'Arthur', 'Jules', 'Adam',
    'Raphaël', 'Léo', 'Maël', 'Ethan', 'Noah', 'Mathis', 'Nathan', 'Enzo',
    'Evan', 'Sacha', 'Timéo', 'Naël', 'Paul', 'Félix',
    'Oscar', 'Léon', 'César', 'Augustin',
    'Théo', 'Tom', 'Noé', 'Robin', 'Aaron', 'Isaac', 'Eliott', 'Martin',
    'Axel', 'Victor', 'Simon', 'Joseph', 'Antoine', 'Maxime', 'Alexis',
    'Clément', 'Nicolas', 'Julien', 'Thomas', 'Baptiste', 'Damien',
    'Édouard', 'Fabien', 'Quentin', 'Rémi',
    // 50 female first names
    'Emma', 'Jade', 'Louise', 'Alice', 'Chloé', 'Lina', 'Rose', 'Anna',
    'Mia', 'Léa', 'Romy', 'Julia', 'Mila', 'Charlie', 'Eve', 'Alma',
    'Inès', 'Nina', 'Clara', 'Léna', 'Zoé', 'Lily', 'Manon', 'Camille',
    'Jeanne', 'Lucie', 'Sarah', 'Laura', 'Marie', 'Juliette', 'Léonie',
    'Suzanne', 'Adèle', 'Agathe', 'Ariane', 'Aurélie', 'Capucine',
    'Céleste', 'Delphine', 'Éloïse', 'Estelle', 'Rosalie', 'Sidonie',
    'Valérie', 'Sophie', 'Claire', 'Pauline', 'Hélène', 'Maya', 'Leïla'
];
// Hint search mode: 'any' returns the first valid move found, 'best' the
// move playing the most rack tiles (tie-break: most points). The hint
// button uses 'best' (training mode); the toggle can later back an AI
// difficulty level.
export var hint_mode = 'best';

// Game settings, chosen in the new-game pop-up. mode: 'training' (solo
// against the draw pile) or 'ai' (against 1-3 AI opponents, ai_difficulty:
// 'easy' plays a single shallow move per turn, 'normal' loops its best
// moves, 'hard' searches reorgs deeper — see AI_LEVELS in rummikub-ai.mjs).
// include_jokers shrinks the pool to 104 tiles; allow_hint / allow_auto
// disable the two helper buttons.
// Cross-file code mutates this object's properties (never reassigns it), which
// is allowed through an imported binding.
export var settings = {
    mode: 'training',
    allow_hint: true,
    allow_auto: true,
    include_jokers: true,
    ai_opponents: 2,
    ai_difficulty: 'normal'
};

export function ai_opponent_count() {
    var n = parseInt(settings.ai_opponents, 10);
    return isNaN(n) ? 1 : Math.min(3, Math.max(1, n));
}

export var next_tile_id = 1;

// ES module imports are read-only live bindings, so a module that needs to
// reset the id counter (rummikub-engine.mjs after restoring a save) goes
// through this setter instead of assigning to the imported binding.
export function set_next_tile_id(v) {
    next_tile_id = v;
}

export function make_tile(color, number) {
    // color: index into COLORS, or 'joker'; joker tiles have number 0
    return { id: next_tile_id++, color: color, number: number };
}

export function build_pool() {
    var pool = [];
    for (var copy = 0; copy < 2; copy++) {
        for (var c = 0; c < COLORS.length; c++) {
            for (var n = 1; n <= 13; n++) {
                pool.push(make_tile(c, n));
            }
        }
    }
    if (settings.include_jokers) {
        pool.push(make_tile('joker', 0));
        pool.push(make_tile('joker', 0));
    }
    return pool; // 106 tiles, or 104 without jokers
}

export function shuffle(array) {
    for (var i = array.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = array[i];
        array[i] = array[j];
        array[j] = tmp;
    }
    return array;
}

export function tile_points(tile) {
    return tile.color === 'joker' ? JOKER_POINTS : tile.number;
}

export function tile_label(tile) {
    return tile.color === 'joker' ? 'J' : String(tile.number);
}

// A run: every non-joker tile has the same color, their numbers are
// distinct, and together with the jokers they form a consecutive sequence
// within 1..13. With span = max - min + 1 over the non-jokers and
// L = tiles.length, that is possible iff span <= L and the jokers left
// after filling the internal gaps can extend the sequence at both ends
// without leaving 1..13.
export function is_valid_run(tiles) {
    var color = null;
    var min = 14;
    var max = 0;
    var seen = {};
    for (var i = 0; i < tiles.length; i++) {
        var t = tiles[i];
        if (t.color === 'joker') {
            continue;
        }
        if (color === null) {
            color = t.color;
        } else if (t.color !== color) {
            return false;
        }
        if (seen[t.number]) {
            return false; // duplicate number in a run
        }
        seen[t.number] = true;
        if (t.number < min) { min = t.number; }
        if (t.number > max) { max = t.number; }
    }
    if (color === null) {
        return false; // only jokers: not a run
    }
    var span = max - min + 1;
    var length = tiles.length;
    return span <= length && (min - 1) + (13 - max) >= length - span;
}

// A set: every non-joker tile has the same number, all colors are
// distinct (jokers take the missing colors), 3 or 4 tiles (only 4 colors).
export function is_valid_set(tiles) {
    if (tiles.length < MIN_MELD || tiles.length > COLORS.length) {
        return false;
    }
    var number = null;
    var seen = {};
    for (var i = 0; i < tiles.length; i++) {
        var t = tiles[i];
        if (t.color === 'joker') {
            continue;
        }
        if (number === null) {
            number = t.number;
        } else if (t.number !== number) {
            return false;
        }
        if (seen[t.color]) {
            return false; // duplicate color in a set
        }
        seen[t.color] = true;
    }
    return number !== null; // only jokers: not a set
}

export function is_valid_meld(tiles) {
    return tiles.length >= MIN_MELD && (is_valid_run(tiles) || is_valid_set(tiles));
}

// Display helpers: classify a meld and extract its sort key. A meld that
// is both a valid set and a valid run (only possible with jokers) is
// treated as a set.
export function meld_set_value(tiles) {
    for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].color !== 'joker') {
            return tiles[i].number;
        }
    }
    return 0;
}

export function meld_run_min(tiles) {
    var min = 14;
    for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].color !== 'joker' && tiles[i].number < min) {
            min = tiles[i].number;
        }
    }
    return min;
}

// The color shared by every non-joker tile of a meld, or null when the meld
// mixes colors or has no numbered tile. Used for display: a single-color
// group goes in that color's row even when it is not a contiguous run yet.
export function meld_single_color(tiles) {
    var color = null;
    for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].color === 'joker') {
            continue;
        }
        if (color === null) {
            color = tiles[i].color;
        } else if (tiles[i].color !== color) {
            return null;
        }
    }
    return color;
}

// Checks every meld on the table. Returns { ok: true } or
// { ok: false, meld: index, reason: '...' } in French for the UI.
export function validate_table(table) {
    for (var i = 0; i < table.length; i++) {
        if (!is_valid_meld(table[i])) {
            return { ok: false, meld: i, reason: 'Groupe ' + (i + 1) + ' invalide : il faut une suite de 3+ tuiles de même couleur ou un brelan/quadruple de même numéro et de couleurs différentes.' };
        }
    }
    return { ok: true };
}
