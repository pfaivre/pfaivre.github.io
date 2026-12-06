/**
 * Mastermind — regular game mode (game.html).
 *
 * The computer picks a secret code of CODE_LENGTH colored pegs at the start
 * of the game. The player fills the current board row from the color
 * palette and validates it; the row then shows its feedback pegs in the 2x2
 * grid (black = well placed, white = misplaced), like a physical Mastermind
 * board, and the next row becomes active. The secret stays under its lid at
 * the top of the board until the game ends (win, or no rows left).
 *
 * This file is headless-safe: the logic below is pure model state and only
 * the render/build functions touch the DOM; the boot block runs only on
 * game.html. Shared helpers (CODE_LENGTH, LETTERS, COLOR_HEX, score_fast,
 * code_to_string, animations_enabled, tap_feedback) come from
 * mastermind.js, loaded before this file on game.html.
 */

// Number of guess rows on the board, as on a physical Mastermind board
var MAX_ROWS = 12;

var PHASE_PLAYING = 'playing';
var PHASE_WON = 'won';
var PHASE_LOST = 'lost';

// Secret code (array of COLOR_HEX indices), the submitted rows
// ({code, black, white}), the pegs placed in the active row, and the phase.
var secret_code = null;
var guess_rows = [];
var current_guess = [];
var game_phase = PHASE_PLAYING;

// Palette buttons (disabled once the game is over)
var palette_buttons = [];

// The peg clone currently flying from the palette to its hole, if any.
// Every re-render shows the placed pegs right away, so a stale flyer would
// look like an extra peg entered: cancel it whenever the board re-renders
// (fast clicks, backspace, submit, new game). Named game_flyer_anim (not
// active_flyer_anim) because mastermind.js declares a same-named var and both
// scripts share one global scope on game.html — a shared name would let the
// two UIs clobber each other's flyer tracking.
var game_flyer_anim = null;

function random_code() {
    var code = [];
    for (var i = 0; i < CODE_LENGTH; i++) {
        code.push(Math.floor(Math.random() * LETTERS.length));
    }
    return code;
}

// Start a new game. `secret` is injectable for tests; random otherwise.
function new_game(secret) {
    secret_code = secret ? secret.slice() : random_code();
    guess_rows = [];
    current_guess = [];
    game_phase = PHASE_PLAYING;
    render_game();
}

function can_place() {
    return game_phase === PHASE_PLAYING && current_guess.length < CODE_LENGTH;
}

// Put a peg of the given color in the next hole of the active row
function place_color(index) {
    if (index < 0 || index >= LETTERS.length || !can_place()) {
        return false;
    }
    current_guess.push(index);
    render_game();
    return true;
}

// Lift the last placed peg out of the active row
function remove_last_peg() {
    if (game_phase !== PHASE_PLAYING || current_guess.length === 0) {
        return false;
    }
    current_guess.pop();
    render_game();
    return true;
}

// Lift the peg at position `at` out, along with every peg to its right
function remove_peg_at(at) {
    if (game_phase !== PHASE_PLAYING || at < 0 || at >= current_guess.length) {
        return false;
    }
    current_guess.length = at;
    render_game();
    return true;
}

function can_submit() {
    return game_phase === PHASE_PLAYING && current_guess.length === CODE_LENGTH;
}

// Validate the active row: score it against the secret, lock it in, and
// move to the next row (or end the game). Returns the locked row, or null.
function submit_guess() {
    if (!can_submit()) {
        return null;
    }
    var key = score_fast(secret_code, current_guess);
    var row = {
        code: current_guess.slice(),
        black: Math.floor(key / 10),
        white: key % 10
    };
    guess_rows.push(row);
    current_guess = [];
    if (row.black === CODE_LENGTH) {
        game_phase = PHASE_WON;
    } else if (guess_rows.length >= MAX_ROWS) {
        game_phase = PHASE_LOST;
    }
    render_game();
    return row;
}

function remaining_rows() {
    return MAX_ROWS - guess_rows.length;
}

// Contents of the 2x2 feedback grid: black pegs first, then white, then
// empty slots (black + white never exceeds CODE_LENGTH)
function feedback_pegs(black, white) {
    var pegs = [];
    var i;
    for (i = 0; i < black; i++) {
        pegs.push('black');
    }
    for (i = 0; i < white; i++) {
        pegs.push('white');
    }
    while (pegs.length < CODE_LENGTH) {
        pegs.push('empty');
    }
    return pegs;
}

/* ---------- Board UI ---------- */

// A colored peg with its letter always shown: color alone is not enough for
// color-blind users. The color name also stays available via title/aria-label.
function make_board_peg(index) {
    var peg = document.createElement('span');
    peg.className = 'peg';
    peg.style.backgroundColor = COLOR_HEX[index];
    peg.title = 'Couleur ' + LETTERS.charAt(index);
    peg.setAttribute('aria-label', 'Couleur ' + LETTERS.charAt(index));
    var letter = document.createElement('span');
    letter.className = 'peg-letter';
    letter.setAttribute('aria-hidden', 'true');
    letter.textContent = LETTERS.charAt(index);
    letter.style.color = key_text_color(COLOR_HEX[index]);
    peg.appendChild(letter);
    return peg;
}

function build_row_shell(row_index) {
    var row = document.createElement('div');
    row.className = 'board-row';
    row.setAttribute('role', 'listitem');
    // The visual internals (number, peg holes, feedback grid) are aria-hidden:
    // the row's own aria-label already summarizes it ("Essai 2 : ABCD — 1 bien
    // placé, ..."), so screen readers don't wade through every peg span.
    var num = document.createElement('span');
    num.className = 'row-num';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = String(row_index + 1);
    row.appendChild(num);
    var holes = document.createElement('span');
    holes.className = 'peg-holes';
    holes.setAttribute('aria-hidden', 'true');
    row.appendChild(holes);
    var fb = document.createElement('span');
    fb.className = 'feedback-grid';
    fb.setAttribute('aria-hidden', 'true');
    row.appendChild(fb);
    return { row: row, holes: holes, fb: fb };
}

// Which pegs board row `i` displays: locked rows show their submitted code,
// the active row shows the pegs being placed, and rows below it stay empty
function row_pegs(i) {
    if (i < guess_rows.length) {
        return guess_rows[i].code;
    }
    if (i === guess_rows.length && game_phase === PHASE_PLAYING) {
        return current_guess;
    }
    return [];
}

function render_rows() {
    var box = document.getElementById('rows');
    box.innerHTML = '';
    for (var i = 0; i < MAX_ROWS; i++) {
        var shell = build_row_shell(i);
        var row = shell.row;
        var submitted = i < guess_rows.length;
        var is_current = !submitted && i === guess_rows.length && game_phase === PHASE_PLAYING;
        if (submitted) {
            row.classList.add('locked');
        }
        if (is_current) {
            row.classList.add('current');
        }
        if (submitted && game_phase === PHASE_WON && i === guess_rows.length - 1) {
            row.classList.add('winning');
        }
        if (is_current) {
            // spell the placed pegs (code_to_string pads to CODE_LENGTH, so
            // build the partial label from current_guess directly)
            var placed = '';
            for (var p = 0; p < current_guess.length; p++) {
                placed += (p > 0 ? ' ' : '') + LETTERS[current_guess[p]];
            }
            row.setAttribute('aria-label', 'Essai ' + (i + 1) + ' en cours' +
                (placed ? ' : ' + placed : ''));
        }
        if (submitted) {
            var g = guess_rows[i];
            row.setAttribute('aria-label', 'Essai ' + (i + 1) + ' : ' + code_to_string(g.code) +
                ' — ' + g.black + ' bien placé' + (g.black > 1 ? 's' : '') +
                ', ' + g.white + ' mal placé' + (g.white > 1 ? 's' : ''));
        }
        var pegs = row_pegs(i);
        for (var k = 0; k < CODE_LENGTH; k++) {
            var hole = document.createElement('span');
            hole.className = 'peg-hole';
            if (k < pegs.length) {
                hole.appendChild(make_board_peg(pegs[k]));
            }
            if (is_current) {
                hole.classList.add('editable');
                if (k === current_guess.length) {
                    hole.classList.add('next');
                }
                // Clicking a placed peg lifts it (and the ones after it) out
                (function(pos, h) {
                    h.addEventListener('click', function() {
                        if (pos < current_guess.length) {
                            tap_feedback();
                            remove_peg_at(pos);
                        }
                    });
                })(k, hole);
            }
            shell.holes.appendChild(hole);
        }
        var fb_pegs = submitted ? feedback_pegs(guess_rows[i].black, guess_rows[i].white)
                                 : feedback_pegs(0, 0);
        for (var f = 0; f < CODE_LENGTH; f++) {
            var fb_hole = document.createElement('span');
            fb_hole.className = 'fb-hole';
            if (fb_pegs[f] !== 'empty') {
                var p = document.createElement('span');
                p.className = 'fb-peg ' + fb_pegs[f];
                fb_hole.appendChild(p);
            }
            shell.fb.appendChild(fb_hole);
        }
        box.appendChild(row);
    }
    // Keep the active row visible once the board overflows on mobile, but
    // scroll only the minimum needed: jumping to the bottom on every input
    // would hide the first rows (the active row starts at the top of the
    // board, not at the bottom).
    var board = document.getElementById('board');
    var row_els = box.querySelectorAll('.board-row');
    var active_index = game_phase === PHASE_PLAYING ? guess_rows.length : guess_rows.length - 1;
    var active_row = active_index >= 0 ? row_els[active_index] : null;
    if (active_row) {
        var board_rect = board.getBoundingClientRect();
        var row_rect = active_row.getBoundingClientRect();
        if (row_rect.bottom > board_rect.bottom) {
            board.scrollTop += row_rect.bottom - board_rect.bottom;
        } else if (row_rect.top < board_rect.top) {
            board.scrollTop -= board_rect.top - row_rect.top;
        }
    }
}

// The secret row is always rendered (pegs under the lid); the lid lifts
// when the game ends
function render_secret() {
    var row = document.getElementById('secret-row');
    var holes = row.querySelector('.peg-holes');
    holes.innerHTML = '';
    for (var i = 0; i < CODE_LENGTH; i++) {
        var hole = document.createElement('span');
        hole.className = 'peg-hole';
        hole.appendChild(make_board_peg(secret_code[i]));
        holes.appendChild(hole);
    }
    var revealed = game_phase !== PHASE_PLAYING;
    row.classList.toggle('revealed', revealed);
    row.setAttribute('aria-label', revealed ?
        'Code secret : ' + code_to_string(secret_code) : 'Code secret caché');
}

function render_status() {
    var el = document.getElementById('game-status');
    if (game_phase === PHASE_WON) {
        el.textContent = 'Gagné en ' + guess_rows.length + ' essai' +
            (guess_rows.length > 1 ? 's' : '') + ' — le code était ' +
            code_to_string(secret_code) + '.';
    } else if (game_phase === PHASE_LOST) {
        el.textContent = 'Perdu, il ne reste plus de ligne — le code était ' +
            code_to_string(secret_code) + '.';
    } else {
        var msg = '';
        if (guess_rows.length > 0) {
            var last = guess_rows[guess_rows.length - 1];
            msg += 'Dernier essai : ' + last.black + ' bien placé' + (last.black > 1 ? 's' : '') +
                ', ' + last.white + ' mal placé' + (last.white > 1 ? 's' : '') + ' — ';
        }
        msg += 'Essai ' + (guess_rows.length + 1) + ' / ' + MAX_ROWS + ' : ';
        if (current_guess.length === 0) {
            msg += 'placez ' + CODE_LENGTH + ' pions dans la palette';
        } else if (current_guess.length < CODE_LENGTH) {
            var left = CODE_LENGTH - current_guess.length;
            msg += 'encore ' + left + ' pion' + (left > 1 ? 's' : '');
        } else {
            msg += 'validez votre essai';
        }
        el.textContent = msg;
    }
    el.classList.toggle('won', game_phase === PHASE_WON);
    el.classList.toggle('lost', game_phase === PHASE_LOST);
}

function update_controls() {
    var playing = game_phase === PHASE_PLAYING;
    var active = document.activeElement;
    for (var i = 0; i < palette_buttons.length; i++) {
        palette_buttons[i].disabled = !playing;
    }
    document.getElementById('btn-submit').disabled = !can_submit();
    document.getElementById('btn-back').disabled = !playing || current_guess.length === 0;
    // A focused control that just became disabled (game over, or backspace
    // emptied the row) loses focus to <body>: move focus to the status line
    // (tabindex=-1, live region) so keyboard users land on the message.
    if (active && active !== document.body && active.disabled) {
        document.getElementById('game-status').focus();
    }
}

function render_game() {
    if (game_flyer_anim) {
        game_flyer_anim.cancel();
    }
    render_rows();
    render_secret();
    render_status();
    update_controls();
}

/* ---------- Palette and buttons ---------- */

function build_palette() {
    var palette = document.getElementById('palette');
    for (var i = 0; i < LETTERS.length; i++) {
        (function(index) {
            var button = document.createElement('button');
            button.className = 'palette-peg';
            button.type = 'button';
            button.title = 'Couleur ' + LETTERS.charAt(index);
            button.setAttribute('aria-label', 'Placer un pion ' + LETTERS.charAt(index) + ' — ' + COLOR_NAMES_FR[index]);
            button.style.backgroundColor = COLOR_HEX[index];
            // Letter always shown (see game.css) so the palette stays
            // readable without color vision
            var letter = document.createElement('span');
            letter.className = 'palette-letter';
            letter.setAttribute('aria-hidden', 'true');
            letter.textContent = LETTERS.charAt(index);
            letter.style.color = key_text_color(COLOR_HEX[index]);
            button.appendChild(letter);
            on_press(button, function() { place_color_animated(index, button); });
            palette_buttons.push(button);
            palette.appendChild(button);
        })(i);
    }
    on_press(document.getElementById('btn-back'), remove_last_peg);
    on_press(document.getElementById('btn-submit'), submit_current_animated);
    document.getElementById('btn-new-game').onclick = function() { tap_feedback(); new_game(); };
}

/* ---------- Animations (same gates as the solver keypad) ---------- */

function shake_button(button) {
    if (button && animations_enabled()) {
        button.animate(
            [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' },
             { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' },
             { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }],
            { duration: 200, easing: 'ease-out' }
        );
    }
}

// Palette click: place right away, then fly the new peg from the palette
// button to its hole. A rejected tap (row full or game over) just shakes
// the button.
function place_color_animated(index, button) {
    if (!can_place()) {
        shake_button(button);
        return;
    }
    var from = button ? button.getBoundingClientRect() : null;
    // The active row is the first unsubmitted one; the peg lands in the
    // slot at the current fill level
    var row_index = guess_rows.length;
    var peg_index = current_guess.length;
    place_color(index);
    if (!from || !animations_enabled()) {
        return;
    }
    // render_game() rebuilds #rows, so the row must be re-queried after the
    // insert — a NodeList captured before it holds detached nodes.
    var rows = document.querySelectorAll('#rows .board-row');
    var row = rows[row_index];
    if (!row) {
        return;
    }
    var holes = row.querySelectorAll('.peg-hole');
    var peg = holes[peg_index] ? holes[peg_index].querySelector('.peg') : null;
    if (!peg) {
        return;
    }
    var to = peg.getBoundingClientRect();
    if (!(to.width > 0)) {
        return;
    }
    // The board clips its overflow (overflow-y: auto on mobile), so a peg
    // animated inside its hole stays invisible while it is still outside
    // the board — and the palette sits below the board. Fly a
    // fixed-position clone appended to <body> instead, which nothing
    // clips, and reveal the real peg in its hole when the flight lands.
    var flyer = peg.cloneNode(true);
    // Purely visual flight clone: keep it out of the accessibility tree (it
    // inherits the peg's aria-label/title and would otherwise be announced)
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
    peg.style.visibility = 'hidden';
    var s = to.width / from.width;
    var anim = flyer.animate(
        [{ transform: 'translate(' + from.left + 'px, ' + from.top + 'px) scale(1)', transformOrigin: 'top left' },
         { transform: 'translate(' + to.left + 'px, ' + to.top + 'px) scale(' + s + ')', transformOrigin: 'top left' }],
        { duration: 260, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' }
    );
    game_flyer_anim = anim;
    var land = function() {
        if (game_flyer_anim === anim) {
            game_flyer_anim = null;
        }
        flyer.remove();
        peg.style.visibility = '';
    };
    anim.onfinish = land;
    anim.oncancel = land;
}

// Validate the active row, then pop the feedback pegs in one by one
function submit_current_animated() {
    if (!can_submit()) {
        shake_button(document.getElementById('btn-submit'));
        return;
    }
    var row_index = guess_rows.length;
    var row = submit_guess();
    if (!row || !animations_enabled()) {
        return;
    }
    var rows = document.querySelectorAll('#rows .board-row');
    var row_el = rows[row_index];
    if (!row_el) {
        return;
    }
    var pegs = row_el.querySelectorAll('.fb-peg');
    for (var i = 0; i < pegs.length; i++) {
        pegs[i].animate(
            [{ transform: 'scale(0)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }],
            { duration: 220, delay: 150 + i * 130, easing: 'ease-out', fill: 'backwards' }
        );
    }
}

// The game UI boots only on its own page (game.html has #board); on other
// pages this file only provides the model functions.
if (typeof document !== 'undefined' && document.getElementById('board')) {
    // Physical keyboard: A-F place a color, Backspace lifts the last peg,
    // Enter validates the row
    document.addEventListener('keydown', function(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) {
            return;
        }
        if (e.key === 'Backspace') {
            remove_last_peg();
            e.preventDefault();
        } else if (e.key === 'Enter') {
            submit_current_animated();
            e.preventDefault();
        } else if (e.key.length === 1) {
            var k = e.key.toUpperCase();
            if (LETTERS.indexOf(k) >= 0) {
                place_color_animated(LETTERS.indexOf(k), null);
                e.preventDefault();
            }
        }
    });
    build_palette();
    new_game();
}
