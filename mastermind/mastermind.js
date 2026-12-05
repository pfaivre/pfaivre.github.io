/**
 * Mastermind by pfaivre
 *
 * Enter your tries with the on-screen keypad (or keyboard), one per row:
 *   ABCD12
 *   EEFF01
 * Four letters (A-F) for the guess, then the number of correct pegs,
 * then the number of badly placed pegs. Once a try is complete the next
 * one starts automatically. The page lists the remaining possible
 * solutions, best next guesses first (minimax ranking).
 */

var CODE_LENGTH = 4;
var LETTERS = 'ABCDEF';
// Slightly desaturated: A green, B orange, C blue, D yellow, E purple, F brown
var COLOR_HEX = ['#3FA64A', '#EE6A1C', '#3F7FE8', '#E0B000', '#9B45B0', '#B5612A'];
var SHOW_SOLUTIONS = 24;
var RANK_THRESHOLD = 512;

var ALL_CODES = null;

// The entered tries, one per line ("ABCD12\nEEFF01\n..."). The trailing
// newline after each completed try only marks where the next one starts.
var input_text = '';

// True when at most one candidate solution remains: further tries cannot
// help, so input is blocked (backspace still works to correct a mistake)
var solutions_blocked = false;

// Keypad buttons that insert a character (disabled while solutions_blocked)
var input_buttons = [];

// Returns black * 10 + white (white is always < 10)
function score_fast(a, b) {
    var black = 0;
    var i;
    var count_a = [];
    var count_b = [];
    for (i = 0; i < LETTERS.length; i++) {
        count_a[i] = 0;
        count_b[i] = 0;
    }
    for (i = 0; i < CODE_LENGTH; i++) {
        if (a[i] === b[i]) {
            black++;
        } else {
            count_a[a[i]]++;
            count_b[b[i]]++;
        }
    }
    var white = 0;
    for (i = 0; i < LETTERS.length; i++) {
        white += Math.min(count_a[i], count_b[i]);
    }
    return black * 10 + white;
}

function build_all_codes() {
    if (ALL_CODES) {
        return ALL_CODES;
    }
    ALL_CODES = [];
    for (var a = 0; a < LETTERS.length; a++) {
        for (var b = 0; b < LETTERS.length; b++) {
            for (var c = 0; c < LETTERS.length; c++) {
                for (var d = 0; d < LETTERS.length; d++) {
                    ALL_CODES.push([a, b, c, d]);
                }
            }
        }
    }
    return ALL_CODES;
}

function code_to_string(code) {
    var s = '';
    for (var i = 0; i < CODE_LENGTH; i++) {
        s += LETTERS[code[i]];
    }
    return s;
}

// Each valid line looks like "ABCD12": 4 letters then two digits.
function parse_input(text) {
    var tries = [];
    var invalid = [];
    var lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim().toUpperCase();
        if (!line) {
            continue;
        }
        var m = line.match(/^([A-F]{4})(\d)(\d)$/);
        if (!m) {
            invalid.push(lines[i].trim());
            continue;
        }
        var code = [];
        for (var k = 0; k < CODE_LENGTH; k++) {
            code.push(LETTERS.indexOf(m[1].charAt(k)));
        }
        tries.push({ code: code, key: Number(m[2]) * 10 + Number(m[3]) });
    }
    return { tries: tries, invalid: invalid };
}

// All codes consistent with every entered try
function compute_possible(tries) {
    build_all_codes();
    var possible = ALL_CODES.slice();
    for (var r = 0; r < tries.length; r++) {
        var t = tries[r];
        possible = possible.filter(function(c) { return score_fast(c, t.code) === t.key; });
    }
    return possible;
}

// Worst-case number of remaining candidates if this code is guessed next
function minimax_worst(guess, set) {
    var counts = [];
    var max = 0;
    for (var i = 0; i < set.length; i++) {
        var k = score_fast(set[i], guess);
        counts[k] = (counts[k] || 0) + 1;
        if (counts[k] > max) {
            max = counts[k];
        }
    }
    return max;
}

// Possible solutions sorted by preference: lowest worst-case first.
// Ranking is skipped while too many candidates remain (it gets expensive
// and barely matters before the first try is entered).
function rank_solutions(possible) {
    var ranked = possible.map(function(c) { return { code: c, worst: null }; });
    if (possible.length > 0 && possible.length <= RANK_THRESHOLD) {
        for (var i = 0; i < ranked.length; i++) {
            ranked[i].worst = minimax_worst(ranked[i].code, possible);
        }
        ranked.sort(function(a, b) {
            if (a.worst !== b.worst) {
                return a.worst - b.worst;
            }
            for (var k = 0; k < CODE_LENGTH; k++) {
                if (a.code[k] !== b.code[k]) {
                    return a.code[k] - b.code[k];
                }
            }
            return 0;
        });
    }
    return ranked;
}

/* ---------- On-screen keypad ---------- */

// Would this character be accepted right now? Input is blocked when at most
// one candidate solution remains, and each try only takes letters in its
// first CODE_LENGTH positions and digits in its last two.
function can_insert(text) {
    if (solutions_blocked) {
        return false;
    }
    var lines = input_text.split('\n');
    var line = lines[lines.length - 1];
    if (line.length >= CODE_LENGTH + 2) {
        line = ''; // complete try without trailing newline: input starts a fresh one
    }
    var is_digit = text >= '0' && text <= '9';
    return is_digit ? line.length >= CODE_LENGTH : line.length < CODE_LENGTH;
}

// Append a character to the current try. Once a try is complete (4 letters +
// 2 digits), the next one starts automatically — no manual newline needed.
function insert_text(text) {
    if (!can_insert(text)) {
        return;
    }
    var lines = input_text.split('\n');
    var line = lines[lines.length - 1];
    // A complete try without a trailing newline (reachable by backspacing
    // over the automatic one): any accepted input starts a fresh try, so
    // there is never a state where no input is accepted.
    var fresh = line.length >= CODE_LENGTH + 2;
    if (fresh) {
        input_text += '\n';
        line = '';
    }
    input_text += text;
    if (line.length + 1 === CODE_LENGTH + 2) {
        input_text += '\n';
    }
    render();
}

function keypad_backspace() {
    // A trailing newline only marks "the next guess starts here" — it is not
    // an input. Consume it together with the last entered character, so one
    // press removes exactly one peg/digit and the cursor stays on the line
    // being edited instead of jumping to a fresh empty line.
    if (input_text.length > 1 && input_text.charAt(input_text.length - 1) === '\n') {
        input_text = input_text.slice(0, -2);
    } else {
        input_text = input_text.slice(0, -1);
    }
    render();
}

// Same gate as the Rummikub animations
function animations_enabled() {
    return typeof window !== 'undefined' && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

// Short haptic pulse on keypad taps. navigator.vibrate is missing on desktop
// browsers and on iOS Safari (it only fires for home-screen web apps there),
// so guard before calling. A click counts as the required user gesture.
function tap_feedback() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(15);
    }
}

// Keypad click: insert right away, then FLIP-animate the new peg/digit from
// the button's position to its slot in the guesses display (like the tile
// draw in Rummikub). A rejected character (wrong position, blocked input)
// just shakes the button — no flight. Inserting first means fast clicks
// each animate to their own successive slot.
function insert_text_animated(text, button) {
    if (!can_insert(text)) {
        if (button && animations_enabled()) {
            button.animate(
                [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' },
                 { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' },
                 { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }],
                { duration: 200, easing: 'ease-out' }
            );
        }
        return;
    }
    var from = button ? button.getBoundingClientRect() : null;
    // The active row is the last one; its index is unchanged by the insert
    // (a completed try only appends a new empty row after it).
    var row_index = document.querySelectorAll('#guesses .guess-row').length - 1;
    insert_text(text);
    if (!from || !animations_enabled()) {
        return;
    }
    var row = document.querySelectorAll('#guesses .guess-row')[row_index];
    if (!row) {
        return;
    }
    var is_digit = text >= '0' && text <= '9';
    var el;
    if (is_digit) {
        // animate only the digit slot that was just filled
        var filled = row.querySelectorAll('.guess-digit.filled');
        el = filled.length ? filled[filled.length - 1] : null;
    } else {
        var pegs = row.querySelectorAll('.code-peg');
        el = pegs.length ? pegs[pegs.length - 1] : null;
    }
    if (!el) {
        return;
    }
    var to = el.getBoundingClientRect();
    if (!(to.width > 0)) {
        return;
    }
    var dx = from.left - to.left;
    var dy = from.top - to.top;
    var s = from.width / to.width;
    el.animate(
        [{ transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(' + s + ')', transformOrigin: 'top left' },
         { transform: 'translate(0px, 0px) scale(1)', transformOrigin: 'top left' }],
        { duration: 260, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' }
    );
}

// Dark text on light colors, white text on dark colors
function key_text_color(hex) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 200 ? '#1a1a1a' : '#ffffff';
}

// A colored peg showing its letter, used for both entered tries and solutions
function make_peg(index) {
    var peg = document.createElement('span');
    peg.className = 'code-peg';
    peg.textContent = LETTERS.charAt(index);
    peg.style.backgroundColor = COLOR_HEX[index];
    peg.style.color = key_text_color(COLOR_HEX[index]);
    return peg;
}

// An empty slot for a letter not entered yet
function make_hole() {
    var hole = document.createElement('span');
    hole.className = 'code-hole';
    return hole;
}

// Display the entered tries as rows of pegs plus their two feedback digits
function render_guesses() {
    var box = document.getElementById('guesses');
    box.innerHTML = '';
    var lines = input_text.split('\n');
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim().toUpperCase();
        var is_current = i === lines.length - 1;
        // The last line is the active one: show it even when still empty, so
        // the new row started after a completed try is visible.
        if (!line && !is_current) {
            continue;
        }
        var row = document.createElement('div');
        row.className = 'guess-row' + (is_current ? ' current' : '');
        var code = document.createElement('span');
        code.className = 'solution-code';
        var letters = 0;
        var digits = '';
        for (var k = 0; k < line.length; k++) {
            var ch = line.charAt(k);
            var li = LETTERS.indexOf(ch);
            if (li >= 0 && letters < CODE_LENGTH) {
                code.appendChild(make_peg(li));
                letters++;
            } else if (ch >= '0' && ch <= '9') {
                digits += ch;
            }
        }
        var peg_count = letters;
        var holes = [];
        for (; letters < CODE_LENGTH; letters++) {
            var hole = make_hole();
            holes.push(hole);
            code.appendChild(hole);
        }
        row.appendChild(code);
        var score = document.createElement('span');
        score.className = 'guess-score';
        var digit_slots = [];
        for (var d = 0; d < 2; d++) {
            var ds = document.createElement('span');
            ds.className = 'guess-digit' + (d < digits.length ? ' filled' : '');
            ds.textContent = d < digits.length ? digits.charAt(d) : '';
            score.appendChild(ds);
            digit_slots.push(ds);
        }
        row.appendChild(score);
        // In the active row, outline the slot where the next input will land
        if (is_current) {
            var pos = line.length;
            var hole_idx = pos - peg_count;
            if (pos < CODE_LENGTH && hole_idx >= 0 && hole_idx < holes.length) {
                holes[hole_idx].className += ' next';
            } else if (pos >= CODE_LENGTH && pos < CODE_LENGTH + 2) {
                digit_slots[pos - CODE_LENGTH].className += ' next';
            }
        }
        box.appendChild(row);
    }
}

function build_keypad() {
    var color_keys = document.getElementById('color-keys');
    for (var i = 0; i < LETTERS.length; i++) {
        (function(index) {
            var button = document.createElement('button');
            button.className = 'color-key';
            button.type = 'button';
            button.textContent = LETTERS.charAt(index);
            button.title = 'Couleur ' + LETTERS.charAt(index);
            button.style.backgroundColor = COLOR_HEX[index];
            button.style.color = key_text_color(COLOR_HEX[index]);
            button.onclick = function() { tap_feedback(); insert_text_animated(LETTERS.charAt(index), button); };
            input_buttons.push(button);
            color_keys.appendChild(button);
        })(i);
    }
    var digit_keys = document.getElementById('digit-keys');
    for (var n = 0; n <= CODE_LENGTH; n++) {
        (function(digit) {
            var button = document.createElement('button');
            button.className = 'digit-key';
            button.type = 'button';
            button.textContent = String(digit);
            button.title = 'Nombre de pions : ' + digit;
            button.onclick = function() { tap_feedback(); insert_text_animated(String(digit), button); };
            input_buttons.push(button);
            digit_keys.appendChild(button);
        })(n);
    }
    var back = document.createElement('button');
    back.className = 'digit-key';
    back.type = 'button';
    back.textContent = '⌫';
    back.title = 'Supprimer le dernier caractère';
    back.onclick = function() { tap_feedback(); keypad_backspace(); };
    digit_keys.appendChild(back);
}

// Enable/disable the inserting keypad buttons (backspace always stays active)
function update_keypad_enabled() {
    for (var i = 0; i < input_buttons.length; i++) {
        input_buttons[i].disabled = solutions_blocked;
    }
}

function render() {
    render_guesses();
    // Parse only up to the last newline: a trailing line may still be in
    // progress and must not be reported as malformed.
    var complete = input_text;
    if (complete && complete.charAt(complete.length - 1) !== '\n') {
        complete = complete.slice(0, complete.lastIndexOf('\n') + 1);
    }
    var parsed = parse_input(complete);
    var status = document.getElementById('status');
    var label = document.getElementById('solutions-label');
    var list = document.getElementById('solutions');
    list.innerHTML = '';

    if (parsed.invalid.length > 0) {
        status.textContent = 'Ligne mal formée ignorée' + (parsed.invalid.length > 1 ? 's' : '') + ' : ' +
            parsed.invalid.join(', ') + ' (ex. ABCD12 attendu)';
    } else {
        status.textContent = '';
    }

    var possible = compute_possible(parsed.tries);
    var ranked = rank_solutions(possible);
    // With at most one candidate left, more tries cannot help: block input
    solutions_blocked = possible.length <= 1;
    update_keypad_enabled();

    if (possible.length === 0) {
        label.textContent = 'Aucune solution possible — vérifiez vos essais.';
        status.textContent = 'Saisie fermée — utilisez ⌫ pour supprimer des essais.';
        return;
    }
    if (parsed.tries.length === 0) {
        label.textContent = possible.length + ' solutions possibles. Entrez un essai ci-dessus pour des recommandations.';
    } else if (possible.length === 1) {
        label.textContent = '1 solution possible — saisie fermée (⌫ fonctionne encore) :';
    } else {
        label.textContent = possible.length + ' solution' + (possible.length > 1 ? 's' : '') + ' possible' + (possible.length > 1 ? 's' : '') +
            ' — meilleurs essais suivants d\'abord' +
            (possible.length > SHOW_SOLUTIONS ? ' (' + SHOW_SOLUTIONS + ' affichés)' : '') + ':';
    }

    var shown = ranked.slice(0, SHOW_SOLUTIONS);
    for (var s = 0; s < shown.length; s++) {
        var row = document.createElement('div');
        row.className = 'solution-row' + (parsed.tries.length > 0 && s === 0 ? ' best' : '');
        var tag = document.createElement('span');
        tag.className = 'solution-tag';
        tag.textContent = (parsed.tries.length > 0 && s === 0) ? 'mieux' : '';
        row.appendChild(tag);
        var code = document.createElement('span');
        code.className = 'solution-code';
        code.title = code_to_string(shown[s].code);
        code.setAttribute('aria-label', code_to_string(shown[s].code));
        for (var p = 0; p < CODE_LENGTH; p++) {
            code.appendChild(make_peg(shown[s].code[p]));
        }
        row.appendChild(code);
        var badge = document.createElement('span');
        badge.className = 'worst-badge';
        badge.textContent = shown[s].worst === null ? '' : String(shown[s].worst);
        row.appendChild(badge);
        list.appendChild(row);
    }
}

if (typeof document !== 'undefined') {
    // Physical keyboard: A-F insert a color, 0-4 a peg count, Backspace
    // deletes the last character. New lines start automatically once a try
    // is complete, so Enter has no role here.
    document.addEventListener('keydown', function(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) {
            return;
        }
        if (e.key === 'Backspace') {
            keypad_backspace();
            e.preventDefault();
        } else if (e.key.length === 1) {
            var k = e.key.toUpperCase();
            if (LETTERS.indexOf(k) >= 0 || (k >= '0' && k <= String(CODE_LENGTH))) {
                insert_text(k);
                e.preventDefault();
            }
        }
    });
    build_keypad();
    render();
}
