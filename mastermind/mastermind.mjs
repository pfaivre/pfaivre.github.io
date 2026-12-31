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

import { save_raw, load_raw, remove_raw } from '../storage.mjs';

export var CODE_LENGTH = 4;
export var LETTERS = 'ABCDEF';
// Slightly desaturated: A green, B orange, C blue, D yellow, E purple, F brown
export var COLOR_HEX = ['#3FA64A', '#EE6A1C', '#3F7FE8', '#E0B000', '#9B45B0', '#B5612A'];
// French color names for accessible labels (A vert, B orange, ...)
export var COLOR_NAMES_FR = ['vert', 'orange', 'bleu', 'jaune', 'violet', 'marron'];
export var SHOW_SOLUTIONS = 24;

// A valid try line: CODE_LENGTH letters followed by two digits ("ABCD12")
export var TRY_REGEX = new RegExp('^([' + LETTERS + ']{' + CODE_LENGTH + '})(\\d)(\\d)$');

export var ALL_CODES = null;

// The entered tries, one per line ("ABCD12\nEEFF01\n..."). The trailing
// newline after each completed try only marks where the next one starts.
export var input_text = '';

// True when at most one candidate solution remains: further tries cannot
// help, so input is blocked (backspace still works to correct a mistake)
export var solutions_blocked = false;

// Keypad buttons that insert a character (disabled while solutions_blocked)
export var input_buttons = [];

// The slot clone currently flying from a keypad button to its slot, if any.
// Every re-render shows the entered characters right away, so a stale flyer
// would look like an extra one: cancel it whenever the display re-renders.
export var active_flyer_anim = null;

/* ---------- persistence ----------

   The solver's whole state is input_text; everything else is re-derived by
   render(). Only the completed try lines (up to the last newline) are
   saved — when a try completes and when backspace removes a line boundary,
   not on every keystroke — and restored on load, so leaving the page
   mid-analysis keeps the entered history. Storage is optional: headless
   tests and browsers with storage blocked simply start empty. */

export var SOLVER_STORAGE_KEY = 'mastermind-solver';

// A saved line must be a complete, reachable try: CODE_LENGTH letters then
// two digits, each at most CODE_LENGTH.
export var SAVED_LINE_REGEX = new RegExp('^([' + LETTERS + ']{' + CODE_LENGTH + '})([0-' + CODE_LENGTH + '])([0-' + CODE_LENGTH + '])$');

// The completed tries: input_text up to and including the last newline
export function completed_tries_text() {
    var i = input_text.lastIndexOf('\n');
    return i === -1 ? '' : input_text.slice(0, i + 1);
}

export function parseable_input_text() {
    if (!input_text || input_text.charAt(input_text.length - 1) === '\n') {
        return input_text;
    }
    var line_start = input_text.lastIndexOf('\n') + 1;
    var trailing = input_text.slice(line_start).trim().toUpperCase();
    return TRY_REGEX.test(trailing) ? input_text : input_text.slice(0, line_start);
}

export function save_solver() {
    save_raw(SOLVER_STORAGE_KEY, completed_tries_text());
}

// Restore the saved tries into input_text; returns true when valid saved
// data was found, false otherwise (the caller keeps the empty input).
// The raw read lives in ../storage.mjs.
export function load_saved_solver() {
    var raw = load_raw(SOLVER_STORAGE_KEY);
    if (!raw) {
        return false;
    }
    var lines = raw.split('\n');
    if (lines[lines.length - 1] !== '') {
        return false; // saved text must end at a line boundary
    }
    for (var i = 0; i < lines.length - 1; i++) {
        if (!SAVED_LINE_REGEX.test(lines[i].trim().toUpperCase())) {
            return false;
        }
    }
    input_text = raw;
    return true;
}

// Returns black * 10 + white (white is always < 10)
export function score_fast(a, b) {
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

export function build_all_codes() {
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

export function code_to_string(code) {
    var s = '';
    for (var i = 0; i < CODE_LENGTH; i++) {
        s += LETTERS[code[i]];
    }
    return s;
}

// Each valid line looks like "ABCD12": 4 letters then two digits.
export function parse_input(text) {
    var tries = [];
    var invalid = [];
    var lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim().toUpperCase();
        if (!line) {
            continue;
        }
        var m = line.match(TRY_REGEX);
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
export function compute_possible(tries) {
    build_all_codes();
    var possible = ALL_CODES.slice();
    for (var r = 0; r < tries.length; r++) {
        var t = tries[r];
        possible = possible.filter(function(c) { return score_fast(c, t.code) === t.key; });
    }
    return possible;
}

// Worst-case number of remaining candidates if this code is guessed next
export function minimax_worst(guess, set) {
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

// Ranking is deterministic, so the opening and latest narrowed set can be
// reused while partial input leaves the completed tries unchanged.
export var RANKED_ALL_CODES = null;
var ranked_possible_key = null;
var ranked_possible = null;

export function rank_solutions(possible) {
    var all = build_all_codes();
    if (possible.length === all.length) {
        if (!RANKED_ALL_CODES) {
            RANKED_ALL_CODES = rank_codes(all);
        }
        return RANKED_ALL_CODES;
    }
    var key = possible.map(code_to_string).join(',');
    if (key === ranked_possible_key) {
        return ranked_possible;
    }
    ranked_possible = rank_codes(possible);
    ranked_possible_key = key;
    return ranked_possible;
}

// Possible solutions sorted by preference: lowest worst-case first (minimax,
// Knuth's strategy)
export function rank_codes(possible) {
    var ranked = possible.map(function(c) { return { code: c, worst: null }; });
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
    return ranked;
}

/* ---------- On-screen keypad ---------- */

// The line currently being edited, plus whether the last line is a complete
// try missing its trailing newline (reachable by backspacing over the
// automatic newline): accepted input then starts a fresh try after it.
export function active_line() {
    var lines = input_text.split('\n');
    var line = lines[lines.length - 1];
    var fresh = line.length >= CODE_LENGTH + 2;
    return { line: fresh ? '' : line, fresh: fresh };
}

// Would this character be accepted right now? Input is blocked when at most
// one candidate solution remains, and each try only takes letters in its
// first CODE_LENGTH positions and peg counts (digits 0..CODE_LENGTH) in its
// last two.
export function can_insert(text) {
    if (solutions_blocked) {
        return false;
    }
    var line = active_line().line;
    var is_digit = text >= '0' && text <= '9';
    if (is_digit) {
        return text <= String(CODE_LENGTH) && line.length >= CODE_LENGTH;
    }
    return line.length < CODE_LENGTH;
}

// Append a character to the current try. Once a try is complete (4 letters +
// 2 digits), the next one starts automatically — no manual newline needed.
export function insert_text(text) {
    if (!can_insert(text)) {
        return;
    }
    var active = active_line();
    if (active.fresh) {
        input_text += '\n';
        save_solver(); // the completed line above becomes part of the history
    }
    input_text += text;
    if (active.line.length + 1 === CODE_LENGTH + 2) {
        input_text += '\n';
        save_solver(); // the try just completed: persist the history
    }
    render();
}

// Clear all entered tries (the "Effacer" button): also drops the saved
// history so a reload does not bring the tries back.
export function clear_input() {
    input_text = '';
    remove_raw(SOLVER_STORAGE_KEY);
    render();
}

export function keypad_backspace() {
    // Remove exactly one character per press. A trailing newline only marks
    // "the next guess starts here": it gets its own press, and the complete
    // line left without it is handled as fresh by active_line().
    var removed_newline = input_text.charAt(input_text.length - 1) === '\n';
    input_text = input_text.slice(0, -1);
    if (removed_newline) {
        save_solver(); // a line boundary was removed: persist the shrunken history
    }
    render();
}

// Same gate as the Rummikub animations
export function animations_enabled() {
    return typeof window !== 'undefined' && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

// Short haptic pulse on keypad taps. navigator.vibrate is missing on desktop
// browsers and on iOS Safari (it only fires for home-screen web apps there),
// so guard before calling. A click counts as the required user gesture.
export function tap_feedback() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(15);
    }
}

// Wrap a button's action so that one physical press = one action. Touch
// presses are handled on touchend and canceled there: the browser then does
// not synthesize a click for the tap, which is what otherwise duplicates a
// rapid double-tap as a "ghost" click ~300ms later (two rapid presses on the
// backspace button would remove three characters). Mouse and keyboard
// activation still go through click, with a short dedup window so a
// re-delivered click within PRESS_DEDUP_MS of the previous accepted press on
// the same button is ignored — a human double-tap is slower than that, so
// genuinely rapid presses, including on different buttons, all go through.
export var PRESS_DEDUP_MS = 50;

export function on_press(button, action) {
    var last = 0;
    var last_touch = 0;
    function run() {
        var now = Date.now();
        if (now - last < PRESS_DEDUP_MS) {
            return;
        }
        last = now;
        tap_feedback();
        action();
    }
    button.addEventListener('touchend', function(e) {
        // A touch that slid off the button is not a press (click wouldn't fire)
        var t = e.changedTouches[0];
        var r = button.getBoundingClientRect();
        if (t.clientX < r.left || t.clientX > r.right ||
            t.clientY < r.top || t.clientY > r.bottom) {
            return;
        }
        e.preventDefault();
        last_touch = Date.now();
        run();
    }, { passive: false });
    button.onclick = function() {
        // Skip the click synthesized from a touch already handled above
        if (Date.now() - last_touch < 500) {
            return;
        }
        run();
    };
}

// Keypad click: insert right away, then fly the new peg/digit from the
// button's position to its slot in the guesses display (like the tile
// draw in Rummikub). A rejected character (wrong position, blocked input)
// just shakes the button — no flight. Inserting first means fast clicks
// each animate to their own successive slot.
export function insert_text_animated(text, button) {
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
    // render() rebuilds #guesses from scratch, so the row must be re-queried
    // after the insert — a NodeList captured before it holds detached nodes.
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
    // #guesses clips its overflow (overflow-y: auto with a fixed max-height),
    // so a slot animated in place stays invisible while it is still outside
    // the box — and the keypad sits below it. Fly a fixed-position clone
    // appended to <body> instead, which nothing clips, and reveal the real
    // slot when the flight lands.
    var flyer = el.cloneNode(true);
    // Purely visual flight clone: keep it out of the accessibility tree (it
    // inherits the slot's aria-label/title and would otherwise be announced)
    flyer.setAttribute('aria-hidden', 'true');
    flyer.style.position = 'fixed';
    flyer.style.left = '0px';
    flyer.style.top = '0px';
    flyer.style.width = from.width + 'px';
    flyer.style.height = from.height + 'px';
    flyer.style.margin = '0';
    flyer.style.pointerEvents = 'none';
    flyer.style.zIndex = '200';
    document.body.appendChild(flyer);
    el.style.visibility = 'hidden';
    // The digit slot is not square, so scale each axis to land exactly on it
    var sx = to.width / from.width;
    var sy = to.height / from.height;
    var anim = flyer.animate(
        [{ transform: 'translate(' + from.left + 'px, ' + from.top + 'px) scale(1)', transformOrigin: 'top left' },
         { transform: 'translate(' + to.left + 'px, ' + to.top + 'px) scale(' + sx + ', ' + sy + ')', transformOrigin: 'top left' }],
        { duration: 260, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' }
    );
    active_flyer_anim = anim;
    var land = function() {
        if (active_flyer_anim === anim) {
            active_flyer_anim = null;
        }
        flyer.remove();
        el.style.visibility = '';
    };
    anim.onfinish = land;
    anim.oncancel = land;
}

function relative_luminance(hex) {
    var channels = [1, 3, 5].map(function(offset) {
        var value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

// Dark text on light colors, white text on dark colors
export function key_text_color(hex) {
    var luminance = relative_luminance(hex);
    var dark_contrast = (luminance + 0.05) / 0.05;
    var light_contrast = 1.05 / (luminance + 0.05);
    return dark_contrast >= light_contrast ? '#000000' : '#ffffff';
}

// A colored peg showing its letter, used for both entered tries and solutions
export function make_peg(index) {
    var peg = document.createElement('span');
    peg.className = 'code-peg';
    peg.textContent = LETTERS.charAt(index);
    peg.style.backgroundColor = COLOR_HEX[index];
    peg.style.color = key_text_color(COLOR_HEX[index]);
    return peg;
}

// An empty slot for a letter not entered yet
export function make_hole() {
    var hole = document.createElement('span');
    hole.className = 'code-hole';
    return hole;
}

// Split a raw line into its letter part (at most CODE_LENGTH) and digit part
export function classify_line(line) {
    var letters = '';
    var digits = '';
    for (var k = 0; k < line.length; k++) {
        var ch = line.charAt(k);
        if (LETTERS.indexOf(ch) >= 0 && letters.length < CODE_LENGTH) {
            letters += ch;
        } else if (ch >= '0' && ch <= '9') {
            digits += ch;
        }
    }
    return { letters: letters, digits: digits };
}

// Display the entered tries as rows of pegs plus their two feedback digits
export function render_guesses() {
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
        var parts = classify_line(line);
        var letters = 0;
        for (var k = 0; k < parts.letters.length; k++) {
            code.appendChild(make_peg(LETTERS.indexOf(parts.letters.charAt(k))));
            letters++;
        }
        var digits = parts.digits;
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
    // Keep the active row visible once the list overflows its box
    box.scrollTop = box.scrollHeight;
}

export function build_keypad() {
    var color_keys = document.getElementById('color-keys');
    for (var i = 0; i < LETTERS.length; i++) {
        (function(index) {
            var button = document.createElement('button');
            button.className = 'color-key';
            button.type = 'button';
            button.textContent = LETTERS.charAt(index);
            button.title = 'Couleur ' + LETTERS.charAt(index);
            button.setAttribute('aria-label', 'Couleur ' + LETTERS.charAt(index) + ' — ' + COLOR_NAMES_FR[index]);
            button.style.backgroundColor = COLOR_HEX[index];
            button.style.color = key_text_color(COLOR_HEX[index]);
            on_press(button, function() { insert_text_animated(LETTERS.charAt(index), button); });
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
            button.setAttribute('aria-label', 'Nombre de pions : ' + digit);
            on_press(button, function() { insert_text_animated(String(digit), button); });
            input_buttons.push(button);
            digit_keys.appendChild(button);
        })(n);
    }
    var back = document.createElement('button');
    back.className = 'digit-key';
    back.type = 'button';
    back.textContent = '⌫';
    back.title = 'Supprimer le dernier caractère';
    back.setAttribute('aria-label', 'Supprimer le dernier caractère');
    on_press(back, keypad_backspace);
    digit_keys.appendChild(back);
}

// Enable/disable the inserting keypad buttons (backspace always stays active)
export function update_keypad_enabled() {
    var active = document.activeElement;
    for (var i = 0; i < input_buttons.length; i++) {
        input_buttons[i].disabled = solutions_blocked;
    }
    // A focused key that just became disabled loses focus to <body>: move
    // focus to the solutions label (tabindex=-1, live region) so keyboard
    // users land on the "saisie fermée" announcement instead of nowhere.
    if (solutions_blocked && active && active !== document.body && active.disabled) {
        var label = document.getElementById('solutions-label');
        if (label) {
            label.focus();
        }
    }
}

// Visually-hidden live region echoing the row currently being typed, so screen
// readers hear each keystroke without #guesses (no longer a live region)
// re-announcing the whole list on every change.
export function render_input_echo() {
    var echo = document.getElementById('input-echo');
    if (!echo) {
        return;
    }
    var lines = input_text.split('\n');
    var active = active_line();
    var complete = 0;
    for (var i = 0; i < lines.length - 1; i++) {
        if (lines[i].trim()) {
            complete++;
        }
    }
    // a complete last line without its trailing newline (backspaced over it)
    // already counts as a finished try
    if (active.fresh) {
        complete++;
    }
    var parts = classify_line(active.line);
    var msg = 'Essai ' + (complete + 1) + ' en cours : ';
    if (parts.letters.length === 0 && parts.digits.length === 0) {
        msg += 'vide';
    } else {
        if (parts.letters.length > 0) {
            msg += 'lettres ' + parts.letters.split('').join(' ');
        }
        if (parts.digits.length > 0) {
            msg += (parts.letters.length > 0 ? ', ' : '') + 'pions ' + parts.digits.split('').join(' ');
        }
    }
    if (solutions_blocked) {
        msg += ' — saisie fermée';
    }
    echo.textContent = msg;
}

export function render() {
    if (active_flyer_anim) {
        active_flyer_anim.cancel();
    }
    render_guesses();
    render_input_echo();
    var parsed = parse_input(parseable_input_text());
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
        // Keep any malformed-line message in #status; the blocked-input hint
        // goes to the label, which wraps instead of truncating like #status.
        label.textContent = 'Aucune solution possible — vérifiez vos essais. Saisie fermée (⌫ fonctionne encore).';
        return;
    }
    if (parsed.tries.length === 0) {
        label.textContent = possible.length + ' solutions possibles — meilleur premier essai d\'abord' +
            (possible.length > SHOW_SOLUTIONS ? ' (' + SHOW_SOLUTIONS + ' affichés)' : '') + ':';
    } else if (possible.length === 1) {
        label.textContent = '1 solution possible — saisie fermée (⌫ fonctionne encore) :';
    } else {
        label.textContent = possible.length + (possible.length > 1 ? ' solutions possibles' : ' solution possible') +
            ' — meilleurs essais suivants d\'abord' +
            (possible.length > SHOW_SOLUTIONS ? ' (' + SHOW_SOLUTIONS + ' affichés)' : '') + ':';
    }

    var shown = ranked.slice(0, SHOW_SOLUTIONS);
    for (var s = 0; s < shown.length; s++) {
        var row = document.createElement('div');
        row.className = 'solution-row' + (s === 0 ? ' best' : '');
        row.setAttribute('role', 'listitem');
        var tag = document.createElement('span');
        tag.className = 'solution-tag';
        tag.textContent = s === 0 ? 'meilleur' : '';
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
        if (shown[s].worst !== null) {
            badge.setAttribute('aria-label', 'pire cas : ' + shown[s].worst +
                (shown[s].worst === 1 ? ' candidat' : ' candidats'));
        }
        row.appendChild(badge);
        list.appendChild(row);
    }
}

// The solver UI boots only on its own page (index.html has #guesses); the
// game page (game.html) imports this module just for the shared helpers
// above. Tests strip the module syntax with mjsToClassic and inject stubs,
// so the boot is also skipped when globalThis.__MASTERMIND_NO_BOOT__ is set.
if (typeof document !== 'undefined' && !globalThis.__MASTERMIND_NO_BOOT__ &&
    document.getElementById('guesses')) {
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
                // Same gate and feedback path as the keypad (no button to
                // shake or animate from on a physical key)
                insert_text_animated(k, null);
                e.preventDefault();
            }
        }
    });
    build_keypad();
    var clear_btn = document.getElementById('btn-clear');
    if (clear_btn) {
        clear_btn.addEventListener('click', function() { tap_feedback(); clear_input(); });
    }
    // resume the tries saved before the page was left, if any
    load_saved_solver();
    render();
}
