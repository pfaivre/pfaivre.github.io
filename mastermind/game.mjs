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
 * Board rendering and browser controls live here; game-model.mjs owns game
 * state, scoring, and persistence. Shared helpers are imported from
 * mastermind.mjs. game.html loads this module as its single entry point:
 * importing game-tour.mjs here guarantees the guided tour is fully
 * evaluated before the boot block below calls mastermind_tour_maybe_open().
 */

import { fx_jelly_land, make_hover_lean, fx_hover_capable, JELLY_FLIGHT_EASE, JELLY_WHOOSH_ALONG, JELLY_WHOOSH_ACROSS, JELLY_WHOOSH_AT, JELLY_IMPACT_ALONG, JELLY_IMPACT_ACROSS } from '../fx.mjs';
import { CODE_LENGTH, LETTERS, COLOR_HEX, COLOR_NAMES_FR, code_to_string, key_text_color, animations_enabled, tap_feedback, on_press } from './mastermind.mjs';
import { mastermind_tour_active, mastermind_tour_maybe_open, set_mastermind_tour_place_callback } from './game-tour.mjs';
import { MAX_ROWS, PHASE_PLAYING, PHASE_WON, PHASE_LOST, game_state, load_saved_game, new_game, can_place, place_color, remove_last_peg, remove_peg_at, can_submit, submit_guess, feedback_pegs, row_pegs, set_game_renderer } from './game-model.mjs';
import { any_modal_open, boot_release_notes } from './mastermind-modal.mjs';

// Palette buttons (disabled once the game is over)
export var palette_buttons = [];

// The peg clone currently flying from the palette to its hole, if any.
// Every re-render shows the placed pegs right away, so a stale flyer would
// look like an extra peg entered: cancel it whenever the board re-renders
// (fast clicks, backspace, submit, new game). Named game_flyer_anim (not
// active_flyer_anim) because mastermind.mjs declares a same-named var: a
// shared name would let the two UIs clobber each other's flyer tracking.
export var game_flyer_anim = null;

/* ---------- Board UI ---------- */

// A colored peg with its letter always shown: color alone is not enough for
// color-blind users. The color name also stays available via title/aria-label.
export function make_board_peg(index) {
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

export function build_row_shell(row_index) {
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

export function render_rows() {
    var box = document.getElementById('rows');
    box.innerHTML = '';
    for (var i = 0; i < MAX_ROWS; i++) {
        var shell = build_row_shell(i);
        var row = shell.row;
        var submitted = i < game_state.guess_rows.length;
        var is_current = !submitted && i === game_state.guess_rows.length && game_state.game_phase === PHASE_PLAYING;
        if (submitted) {
            row.classList.add('locked');
        }
        if (is_current) {
            row.classList.add('current');
        }
        if (submitted && game_state.game_phase === PHASE_WON && i === game_state.guess_rows.length - 1) {
            row.classList.add('winning');
        }
        if (is_current) {
            // spell the placed pegs (code_to_string pads to CODE_LENGTH, so
            // build the partial label from game_state.current_guess directly)
            var placed = '';
            for (var p = 0; p < game_state.current_guess.length; p++) {
                placed += (p > 0 ? ' ' : '') + LETTERS[game_state.current_guess[p]];
            }
            row.setAttribute('aria-label', 'Essai ' + (i + 1) + ' en cours' +
                (placed ? ' : ' + placed : ''));
        }
        if (submitted) {
            var g = game_state.guess_rows[i];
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
                if (k === game_state.current_guess.length) {
                    hole.classList.add('next');
                }
                // Clicking a placed peg lifts it (and the ones after it) out
                (function(pos, h) {
                    h.addEventListener('click', function() {
                        if (!mastermind_tour_active && pos < game_state.current_guess.length) {
                            tap_feedback();
                            remove_peg_at(pos);
                        }
                    });
                })(k, hole);
            }
            shell.holes.appendChild(hole);
        }
        var fb_pegs = submitted ? feedback_pegs(game_state.guess_rows[i].black, game_state.guess_rows[i].white)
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
    var active_index = game_state.game_phase === PHASE_PLAYING ? game_state.guess_rows.length : game_state.guess_rows.length - 1;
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
export function render_secret() {
    var row = document.getElementById('secret-row');
    var holes = row.querySelector('.peg-holes');
    holes.innerHTML = '';
    for (var i = 0; i < CODE_LENGTH; i++) {
        var hole = document.createElement('span');
        hole.className = 'peg-hole';
        hole.appendChild(make_board_peg(game_state.secret_code[i]));
        holes.appendChild(hole);
    }
    var revealed = game_state.game_phase !== PHASE_PLAYING;
    row.classList.toggle('revealed', revealed);
    row.setAttribute('aria-label', revealed ?
        'Code secret : ' + code_to_string(game_state.secret_code) : 'Code secret caché');
}

export function render_status() {
    var el = document.getElementById('game-status');
    if (game_state.game_phase === PHASE_WON) {
        el.textContent = 'Gagné en ' + game_state.guess_rows.length + ' essai' +
            (game_state.guess_rows.length > 1 ? 's' : '') + ' — le code était ' +
            code_to_string(game_state.secret_code) + '.';
    } else if (game_state.game_phase === PHASE_LOST) {
        el.textContent = 'Perdu, il ne reste plus de ligne — le code était ' +
            code_to_string(game_state.secret_code) + '.';
    } else {
        var msg = '';
        if (game_state.guess_rows.length > 0) {
            var last = game_state.guess_rows[game_state.guess_rows.length - 1];
            msg += 'Dernier essai : ' + last.black + ' bien placé' + (last.black > 1 ? 's' : '') +
                ', ' + last.white + ' mal placé' + (last.white > 1 ? 's' : '') + ' — ';
        }
        msg += 'Essai ' + (game_state.guess_rows.length + 1) + ' / ' + MAX_ROWS + ' : ';
        if (game_state.current_guess.length === 0) {
            msg += 'placez ' + CODE_LENGTH + ' pions dans la palette';
        } else if (game_state.current_guess.length < CODE_LENGTH) {
            var left = CODE_LENGTH - game_state.current_guess.length;
            msg += 'encore ' + left + ' pion' + (left > 1 ? 's' : '');
        } else {
            msg += 'validez votre essai';
        }
        el.textContent = msg;
    }
    el.classList.toggle('won', game_state.game_phase === PHASE_WON);
    el.classList.toggle('lost', game_state.game_phase === PHASE_LOST);
}

export function update_controls() {
    var playing = game_state.game_phase === PHASE_PLAYING && !mastermind_tour_active;
    var active = document.activeElement;
    for (var i = 0; i < palette_buttons.length; i++) {
        palette_buttons[i].disabled = !playing;
    }
    document.getElementById('btn-submit').disabled = !playing || !can_submit();
    document.getElementById('btn-back').disabled = !playing || game_state.current_guess.length === 0;
    document.getElementById('btn-new-game').disabled = mastermind_tour_active;
    document.getElementById('btn-mastermind-tour').disabled = mastermind_tour_active;
    // A focused control that just became disabled (game over, or backspace
    // emptied the row) loses focus to <body>: move focus to the status line
    // (tabindex=-1, live region) so keyboard users land on the message.
    if (active && active !== document.body && active.disabled) {
        document.getElementById('game-status').focus();
    }
}

export function render_game() {
    if (game_flyer_anim) {
        game_flyer_anim.cancel();
    }
    render_rows();
    render_secret();
    render_status();
    update_controls();
    apply_hover_shifts(); // keep the lean after the re-render
}

/* ---------- Palette and buttons ---------- */

export function build_palette() {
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
    on_press(document.getElementById('btn-back'), function() {
        if (!mastermind_tour_active) {
            remove_last_peg();
        }
    });
    on_press(document.getElementById('btn-submit'), submit_current_animated);
    document.getElementById('btn-new-game').onclick = function() {
        if (!mastermind_tour_active) {
            tap_feedback();
            new_game();
        }
    };
}

/* ---------- Animations (same gates as the solver keypad) ---------- */

/* Jelly flight duration — per-app (ataxx uses 260). The shared jelly tunables
   (JELLY_FLIGHT_EASE, JELLY_WHOOSH_*, JELLY_IMPACT_*, JELLY_WOBBLE,
   JELLY_LAND_MS) and the landing wobble (fx_jelly_land) are imported from
   ../fx.mjs. The impact pose is shared by the flight's last
   keyframe and the wobble's first, so the landing swap is seamless. */
export var JELLY_FLIGHT_MS = 320;

// Jelly landing: when the flown peg lands in its hole, the real peg rebounds
// with a quick elastic wobble along the flight direction (shared engine in
// ../fx.mjs). Starts from the flyer's final impact pose.
export function jelly_peg(peg, from_rect, to_rect) {
    fx_jelly_land(peg, from_rect, to_rect);
}

/* ---------- hover proximity lean (shared engine in ../fx.mjs) ----------
   Bind make_hover_lean to the palette buttons: on a fine pointer, the
   playable pegs lean a few pixels toward the cursor and elongate along that
   axis. Purely decorative: touch pointers and prefers-reduced-motion get
   nothing, and game state is never touched. The effect rides on
   --hx/--hy/--ha/--hs custom properties, so the per-move re-render never
   wipes it. */
export var hover_lean = make_hover_lean({
    elements: function() { return palette_buttons; },
    movable: function(el) { return game_state.game_phase === PHASE_PLAYING && !el.disabled; }
});

export function hover_capable() { return fx_hover_capable(); }
export function clear_hover_shifts() { hover_lean.clear(); }
// Recompute the lean of every palette peg. Runs on a rAF after each
// pointermove, and synchronously at the end of render_game() so the lean
// survives re-renders and disappears once the game is over.
export function apply_hover_shifts() { hover_lean.apply(); }
export function on_palette_pointermove(e) { hover_lean.on_pointermove(e); }
export function on_palette_pointerleave() { hover_lean.on_pointerleave(); }

export function shake_button(button) {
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
export function place_color_animated(index, button, allow_tour) {
    if (mastermind_tour_active && !allow_tour) {
        return Promise.resolve(false);
    }
    if (!can_place()) {
        shake_button(button);
        return Promise.resolve(false);
    }
    var from = button ? button.getBoundingClientRect() : null;
    // The active row is the first unsubmitted one; the peg lands in the
    // slot at the current fill level
    var row_index = game_state.guess_rows.length;
    var peg_index = game_state.current_guess.length;
    if (!place_color(index)) {
        return Promise.resolve(false);
    }
    if (!from || !animations_enabled()) {
        return Promise.resolve(true);
    }
    // render_game() rebuilds #rows, so the row must be re-queried after the
    // insert — a NodeList captured before it holds detached nodes.
    var rows = document.querySelectorAll('#rows .board-row');
    var row = rows[row_index];
    if (!row) {
        return Promise.resolve(true);
    }
    var holes = row.querySelectorAll('.peg-hole');
    var peg = holes[peg_index] ? holes[peg_index].querySelector('.peg') : null;
    if (!peg) {
        return Promise.resolve(true);
    }
    var to = peg.getBoundingClientRect();
    if (!(to.width > 0)) {
        return Promise.resolve(true);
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
    // one fluid motion like Ataxx: whoosh stretch mid-flight along the
    // travel direction, then the impact squash as the final frame — the
    // exact pose jelly_peg starts from, so the landing swap is seamless
    var dx = to.left - from.left;
    var dy = to.top - from.top;
    var a = Math.atan2(dy, dx) * 180 / Math.PI;
    var rot = 'rotate(' + a.toFixed(1) + 'deg) ';
    var back = ' rotate(' + (-a).toFixed(1) + 'deg)';
    var anim = flyer.animate(
        [{ transform: 'translate(' + from.left + 'px, ' + from.top + 'px) scale(1)', transformOrigin: 'top left' },
         { transform: 'translate(' + (from.left + dx * JELLY_WHOOSH_AT).toFixed(1) + 'px, ' +
             (from.top + dy * JELLY_WHOOSH_AT).toFixed(1) + 'px) ' +
             rot + 'scale(' + (s * JELLY_WHOOSH_ALONG).toFixed(3) + ', ' + (s * JELLY_WHOOSH_ACROSS).toFixed(3) + ')' + back,
           transformOrigin: 'top left', offset: JELLY_WHOOSH_AT },
         { transform: 'translate(' + to.left + 'px, ' + to.top + 'px) ' +
             rot + 'scale(' + (s * JELLY_IMPACT_ALONG).toFixed(3) + ', ' + (s * JELLY_IMPACT_ACROSS).toFixed(3) + ')' + back,
           transformOrigin: 'top left' }],
        { duration: JELLY_FLIGHT_MS, easing: JELLY_FLIGHT_EASE }
    );
    game_flyer_anim = anim;
    return new Promise(function(resolve) {
        var landed = false;
        var land = function() {
            if (landed) {
                return;
            }
            landed = true;
            if (game_flyer_anim === anim) {
                game_flyer_anim = null;
            }
            flyer.remove();
            peg.style.visibility = '';
            jelly_peg(peg, from, to); // the landed peg wobbles like jelly
            resolve(true);
        };
        anim.onfinish = land;
        anim.oncancel = land;
    });
}

export function place_color_tour_animated(index) {
    return place_color_animated(index, palette_buttons[index], true);
}

// Validate the active row, then pop the feedback pegs in one by one
export function submit_current_animated() {
    if (mastermind_tour_active) {
        return;
    }
    if (!can_submit()) {
        shake_button(document.getElementById('btn-submit'));
        return;
    }
    var row_index = game_state.guess_rows.length;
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

export function on_game_keydown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
    }
    if (any_modal_open()) {
        return;
    }
    if (mastermind_tour_active) {
        if (e.key === 'Backspace') {
            e.preventDefault();
        }
        return;
    }
    if (e.key === 'Backspace') {
        remove_last_peg();
        e.preventDefault();
    } else if (e.key === 'Enter') {
        if (e.target && typeof e.target.closest === 'function' &&
            e.target.closest('button, a, input, select, textarea, [contenteditable="true"]')) {
            return;
        }
        submit_current_animated();
        e.preventDefault();
    } else if (e.key.length === 1) {
        var k = e.key.toUpperCase();
        if (LETTERS.indexOf(k) >= 0) {
            place_color_animated(LETTERS.indexOf(k), null);
            e.preventDefault();
        }
    }
}

// The game UI boots only on its own page (game.html has #board); on other
// pages this module only provides the model functions. Tests strip the
// module syntax with mjsToClassic and inject stubs, so the boot is also
// skipped when globalThis.__MASTERMIND_NO_BOOT__ is set.
set_mastermind_tour_place_callback(place_color_tour_animated);
if (typeof document !== 'undefined' && !globalThis.__MASTERMIND_NO_BOOT__ &&
    document.getElementById('board')) {
    boot_release_notes();
    set_game_renderer(render_game);
    document.addEventListener('keydown', on_game_keydown);
    build_palette();
    var palette_el = document.getElementById('palette');
    palette_el.addEventListener('pointermove', on_palette_pointermove);
    palette_el.addEventListener('pointerleave', on_palette_pointerleave);
    // resume the in-progress game saved before the page was left, if any
    if (!load_saved_game()) {
        new_game();
    } else {
        render_game();
    }
    mastermind_tour_maybe_open();
}
