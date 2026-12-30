/* ataxx-ui.mjs — DOM rendering, input (click + keyboard), the new-game modal
   and boot. Loaded last: ataxx-engine.mjs, ataxx-ai.mjs, ataxx-anim.mjs
   (hover + move/win animations), ataxx-trace.mjs (live search panel),
   ataxx-ai-turn.mjs (worker orchestration) and ataxx-tour.mjs (guided tour)
   come before it. The modules form a circular import graph (the UI both uses
   and is used by them); every cross-module access happens at call time, never
   at module-evaluation time. Everything DOM is guarded so the file stays
   loadable headless by the tests. */

import {
    BOARD_SIZE, CELL_COUNT, EMPTY, RED, BLUE, BLOCKED,
    PLAYER_NAMES, PLAYER_LETTERS, state, settings, BOARD_PATTERNS,
    idx, row_of, col_of, cell_name, counts_on, moves_from_on,
    apply_move, undo_move, new_game, load_saved_game, game_log
} from './ataxx-engine.mjs';
import { AI_LEVELS, evaluate_on } from './ataxx-ai.mjs';
import {
    animate_move, animate_game_over, apply_hover_shifts,
    on_board_pointermove, on_board_pointerleave
} from './ataxx-anim.mjs';
import {
    ai_trace_on, game_score_hist,
    on_toggle_trace, render_ai_trace, reset_ai_trace
} from './ataxx-trace.mjs';
import { ai_pending, set_ai_pending, maybe_ai_turn } from './ataxx-ai-turn.mjs';
import { ataxx_tour_active, ataxx_tour_maybe_open } from './ataxx-tour.mjs';
import { ATAXX_VERSION, RELEASE_NOTES, filter_release_notes } from './ataxx-release-notes.mjs';
import { is_newer_version, load_last_version_seen, save_last_version_seen } from './ataxx-version.mjs';

export var selected = null; // index of the selected piece of the current player
export var ai_thinking = false;
export var cell_buttons = [];
export var pending_announcement = null;

// Cross-module writers (ataxx-ai-turn.mjs, ataxx-tour.mjs) cannot assign to
// an imported binding — ES module imports are read-only live bindings — so
// reassignments of this module's mutable vars go through these setters.
// Reads use the imported live bindings directly, which always see the
// current value. cell_buttons is only ever reassigned here (build_board).
export function set_selected(v) { selected = v; }
export function set_ai_thinking(v) { ai_thinking = v; }
export function set_pending_announcement(v) { pending_announcement = v; }

// Short haptic pulse on taps. navigator.vibrate is missing on desktop.
export function tap_feedback() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(15);
    }
}

// Animations are always full now (the picker was removed from the new-game
// modal); the OS-level prefers-reduced-motion is the only switch left.
// WAAPI is used for the move animation; skip it entirely under reduced
// motion or when the browser lacks Element.animate.
export function animations_enabled() {
    return typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' &&
        typeof window !== 'undefined' && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

export function player_label(p) {
    return PLAYER_NAMES[p];
}

export function is_human_turn() {
    return !ataxx_tour_active && !!state && !state.over &&
        (settings.mode !== 'ai' || state.turn === RED);
}

export function set_status(msg) {
    var el = document.getElementById('status');
    if (el) {
        el.textContent = msg || '';
    }
}

// Quiet live echo: #status is the visible turn banner, the echo carries the
// per-action details so each move is announced without re-reading the board
export function announce(msg) {
    pending_announcement = msg;
    var el = document.getElementById('move-echo');
    if (el) {
        el.textContent = msg;
    }
}

/* ---------- board ---------- */

export function build_board() {
    var board = document.getElementById('board');
    board.innerHTML = '';
    cell_buttons = [];
    for (var i = 0; i < CELL_COUNT; i++) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'cell';
        b.setAttribute('data-idx', String(i));
        // roving tabindex: one tab stop on the board, arrows move the focus
        b.tabIndex = i === 0 ? 0 : -1;
        b.addEventListener('click', on_cell_click);
        board.appendChild(b);
        cell_buttons.push(b);
    }
    board.addEventListener('keydown', on_board_keydown);
    board.addEventListener('pointermove', on_board_pointermove);
    board.addEventListener('pointerleave', on_board_pointerleave);
}

export function on_board_keydown(e) {
    var i = cell_buttons.indexOf(document.activeElement);
    if (i === -1) {
        return;
    }
    var r = row_of(i);
    var c = col_of(i);
    var j = -1;
    if (e.key === 'ArrowUp' && r > 0) {
        j = idx(r - 1, c);
    } else if (e.key === 'ArrowDown' && r < BOARD_SIZE - 1) {
        j = idx(r + 1, c);
    } else if (e.key === 'ArrowLeft' && c > 0) {
        j = idx(r, c - 1);
    } else if (e.key === 'ArrowRight' && c < BOARD_SIZE - 1) {
        j = idx(r, c + 1);
    } else {
        return;
    }
    e.preventDefault();
    cell_buttons[i].tabIndex = -1;
    cell_buttons[j].tabIndex = 0;
    cell_buttons[j].focus();
}

export function render() {
    if (typeof document === 'undefined' || !state) {
        return;
    }
    var dests = {};
    if (selected !== null && state.board[selected] === state.turn) {
        var moves = moves_from_on(state.board, selected);
        for (var m = 0; m < moves.length; m++) {
            dests[moves[m].to] = moves[m].jump;
        }
    }
    var counts = counts_on(state.board);
    for (var i = 0; i < CELL_COUNT; i++) {
        var b = cell_buttons[i];
        var v = state.board[i];
        var is_dest = Object.prototype.hasOwnProperty.call(dests, i);
        b.classList.toggle('red', v === RED);
        b.classList.toggle('blue', v === BLUE);
        b.classList.toggle('blocked', v === BLOCKED);
        b.classList.toggle('selected', i === selected);
        b.classList.toggle('dest', is_dest);
        b.classList.toggle('jump', is_dest && dests[i] === true);
        b.classList.toggle('last-move', !!state.last_move && state.last_move.to === i);
        // a re-render always shows the final position; the move animation
        // re-adds 'landing' on the destination cell while the flyer is in flight
        b.classList.remove('landing');
        b.disabled = state.over || ataxx_tour_active;
        b.innerHTML = (v === EMPTY || v === BLOCKED) ? '' :
            '<span class="disc ' + (v === RED ? 'red' : 'blue') + '" aria-hidden="true">' +
            PLAYER_LETTERS[v] + '</span>';
        var label = cell_name(i) + ', ';
        if (v === BLOCKED) {
            label += 'bloquée';
        } else if (v === EMPTY) {
            label += is_dest ? 'vide, destination possible' : 'vide';
        } else {
            label += 'pion ' + player_label(v).toLowerCase();
            if (i === selected) {
                label += ', sélectionné';
            }
        }
        b.setAttribute('aria-label', label);
    }
    // scoreboard
    document.getElementById('score-red-count').textContent = String(counts.red);
    document.getElementById('score-blue-count').textContent = String(counts.blue);
    document.getElementById('chip-red').classList.toggle('current', !state.over && state.turn === RED);
    document.getElementById('chip-blue').classList.toggle('current', !state.over && state.turn === BLUE);
    document.getElementById('chip-blue-name').textContent =
        settings.mode === 'ai' ? 'Bleu (IA)' : 'Bleu';
    document.getElementById('status').classList.toggle('thinking', ai_thinking);
    document.getElementById('btn-undo').disabled =
        ataxx_tour_active || state.history.length === 0 || ai_thinking;
    document.getElementById('btn-new-game').disabled = ataxx_tour_active || ai_thinking;
    document.getElementById('btn-ataxx-tour').disabled = ataxx_tour_active || ai_thinking;
    // AI search trace: panel + toggle button, only in vs-AI mode
    var trace_btn = document.getElementById('btn-trace');
    if (trace_btn) {
        trace_btn.classList.toggle('hidden', settings.mode !== 'ai');
        trace_btn.disabled = ataxx_tour_active || ai_thinking;
        trace_btn.setAttribute('aria-pressed', ai_trace_on ? 'true' : 'false');
    }
    var trace_panel = document.getElementById('ai-trace');
    if (trace_panel) {
        var show_trace = ai_trace_on && settings.mode === 'ai';
        trace_panel.classList.toggle('hidden', !show_trace);
        // the board coordinates are part of the trace view
        document.body.classList.toggle('trace-on', show_trace);
        if (show_trace) {
            render_ai_trace();
        }
    }
    // re-sync the hover lean: the turn may have changed which discs move
    apply_hover_shifts();
}


/* ---------- input ---------- */

export function on_cell_click(e) {
    if (!is_human_turn() || ai_thinking) {
        return;
    }
    var i = Number(e.currentTarget.getAttribute('data-idx'));
    if (selected !== null && state.board[selected] === state.turn) {
        var moves = moves_from_on(state.board, selected);
        for (var m = 0; m < moves.length; m++) {
            if (moves[m].to === i) {
                do_move(selected, i);
                return;
            }
        }
    }
    if (state.board[i] === state.turn) {
        selected = (selected === i) ? null : i;
        announce(selected === null ?
            'Pion ' + cell_name(i) + ' désélectionné.' :
            'Pion ' + player_label(state.turn).toLowerCase() + ' en ' + cell_name(i) +
            ' sélectionné — choisissez une destination.');
    } else {
        selected = null;
    }
    tap_feedback();
    render();
}

export function move_description(move) {
    return cell_name(move.from) + ' vers ' + cell_name(move.to) +
        (move.jump ? ' (saut)' : ' (clone)');
}

export function do_move(from, to) {
    var mover = state.turn;
    if (!apply_move(from, to)) {
        return;
    }
    selected = null;
    var msg = player_label(mover) + ' joue ' + move_description(state.last_move) + '.';
    if (state.last_captured > 0) {
        msg += ' ' + state.last_captured + (state.last_captured > 1 ? ' pions capturés.' : ' pion capturé.');
    }
    announce(msg);
    tap_feedback();
    after_move(state.last_move);
}

export function after_move(move) {
    if (move) {
        // one sparkline point per applied move: the relative score of the
        // resulting position, from Rouge's perspective (zero-sum)
        game_score_hist.push({ ply: state.move_count, score: evaluate_on(state.board, RED) });
    }
    if (state.over) {
        var c = state.final_counts || counts_on(state.board);
        if (state.winner === 0) {
            set_status('Partie terminée : égalité, ' + c.red + ' à ' + c.blue + '.');
        } else {
            set_status('Partie terminée : ' + player_label(state.winner) +
                ' gagne ' + Math.max(c.red, c.blue) + ' à ' + Math.min(c.red, c.blue) + '.');
        }
    } else if (state.passed_player) {
        set_status(player_label(state.passed_player) +
            ' ne peut pas jouer et passe son tour. À ' + player_label(state.turn).toLowerCase() + ' de jouer.');
    } else {
        set_status('À ' + player_label(state.turn).toLowerCase() + ' de jouer.');
    }
    render();
    maybe_ai_turn();
    // animate last: maybe_ai_turn may re-render (thinking state), and render
    // clears the 'landing' class the animation sets on the destination cell
    if (move) {
        animate_move(move);
    }
    if (state.over) {
        // let the final move's flyer/flip settle, then celebrate
        var gid = state.game_id;
        setTimeout(function() {
            if (state && state.game_id === gid) {
                animate_game_over();
            }
        }, 450);
    }
}


/* ---------- controls ---------- */

export function on_undo() {
    if (ataxx_tour_active || !state || ai_thinking || state.history.length === 0) {
        return;
    }
    // in vs-AI mode, revert until it is the human's turn again
    do {
        undo_move();
    } while (settings.mode === 'ai' && !state.over && state.turn !== RED &&
             state.history.length > 0);
    // keep the game sparkline in sync with the reverted plies
    // (one point per move, plus the initial position)
    if (game_score_hist.length > state.move_count + 1) {
        game_score_hist.length = state.move_count + 1;
    }
    selected = null;
    announce('Coup annulé. À ' + player_label(state.turn).toLowerCase() + ' de jouer.');
    tap_feedback();
    after_move(null);
}


/* ---------- new-game modal ---------- */

export var modal_last_focus = null;

export function update_ai_options_visibility() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    document.getElementById('ai-options').classList.toggle('hidden', !mode || mode.value !== 'ai');
}

export function modal_focusables() {
    var overlay = document.getElementById('new-game-modal');
    if (!overlay || overlay.classList.contains('hidden')) {
        overlay = document.getElementById('release-notes-modal');
    }
    if (!overlay || overlay.classList.contains('hidden')) {
        return [];
    }
    var els = overlay.querySelectorAll('button, input, select, a[href], [tabindex="0"]');
    var items = [];
    for (var i = 0; i < els.length; i++) {
        if (!els[i].disabled) {
            items.push(els[i]);
        }
    }
    return items;
}

export function open_new_game_modal() {
    if (ataxx_tour_active || ai_thinking) {
        return;
    }
    var diff_radio = document.querySelector('input[name="game-difficulty"][value="' + settings.difficulty + '"]');
    if (diff_radio) {
        diff_radio.checked = true;
    }
    var pat_radio = document.querySelector('input[name="game-pattern"][value="' + (settings.pattern || 'none') + '"]');
    if (pat_radio) {
        pat_radio.checked = true;
    }
    var mode = document.querySelector('input[name="game-mode"][value="' + settings.mode + '"]');
    if (mode) {
        mode.checked = true;
    }
    update_ai_options_visibility();
    var overlay = document.getElementById('new-game-modal');
    overlay.classList.remove('hidden');
    modal_last_focus = document.activeElement;
    overlay.querySelector('.modal').focus();
}

export function close_new_game_modal() {
    document.getElementById('new-game-modal').classList.add('hidden');
    if (modal_last_focus && modal_last_focus !== document.body &&
        document.contains(modal_last_focus)) {
        modal_last_focus.focus();
    }
    modal_last_focus = null;
}

export function on_start_new_game() {
    if (ataxx_tour_active) {
        return;
    }
    var mode = document.querySelector('input[name="game-mode"]:checked');
    settings.mode = mode && mode.value === 'local' ? 'local' : 'ai';
    var diff_radio = document.querySelector('input[name="game-difficulty"]:checked');
    var diff = diff_radio ? diff_radio.value : 'normal';
    settings.difficulty = AI_LEVELS[diff] !== undefined ? diff : 'normal';
    var pat_radio = document.querySelector('input[name="game-pattern"]:checked');
    var pat = pat_radio ? pat_radio.value : 'none';
    settings.pattern = BOARD_PATTERNS[pat] ? pat : 'none';
    close_new_game_modal();
    selected = null;
    ai_thinking = false;
    if (ai_pending) {
        clearTimeout(ai_pending.safety); // a late worker reply finds no pending request
        set_ai_pending(null);
    }
    new_game();
    reset_ai_trace();
    set_status('À ' + player_label(state.turn).toLowerCase() + ' de jouer.');
    announce('Nouvelle partie. Rouge joue en premier, depuis a1.');
    render();
}


/* ---------- release notes modal ---------- */

// Header button state: orange while the running version is newer than the
// seen one, neutral once consulted. Called at boot and when the modal closes.
export function update_notes_link() {
    var link = document.getElementById('btn-release-notes');
    if (!link) {
        return;
    }
    var unseen = is_newer_version(ATAXX_VERSION, load_last_version_seen());
    link.classList.toggle('has-news', unseen);
    link.setAttribute('aria-label', unseen ? 'Nouveautés, non lues' : 'Nouveautés');
}

// Build the release-notes DOM from already-filtered entries: one block per
// entry, a colored version heading followed by its bullet list.
export function build_release_notes_content(shown) {
    var content = document.getElementById('release-notes-content');
    content.textContent = '';
    for (var i = 0; i < shown.length; i++) {
        var entry = shown[i];
        var section = document.createElement('section');
        section.className = 'release-notes-entry';
        var heading = document.createElement('h3');
        heading.className = 'release-notes-version';
        heading.textContent = entry.version;
        section.appendChild(heading);
        var list = document.createElement('ul');
        list.className = 'release-notes-list';
        for (var j = 0; j < entry.notes.length; j++) {
            var item = document.createElement('li');
            item.textContent = entry.notes[j];
            list.appendChild(item);
        }
        section.appendChild(list);
        content.appendChild(section);
    }
}

export function open_release_notes_modal() {
    if (ataxx_tour_active || ai_thinking) {
        return;
    }
    var shown = filter_release_notes(RELEASE_NOTES, load_last_version_seen());
    if (shown.length > 0) {
        // Genuinely newer entries: record the newest as seen.
        save_last_version_seen(shown[0].version);
    } else if (RELEASE_NOTES.length > 0) {
        // Display-only fallback: never moves the seen marker, so an older
        // tab cannot overwrite a newer tab's recorded version.
        shown = [RELEASE_NOTES[0]];
    } else {
        return; // no release notes at all: nothing to show
    }
    build_release_notes_content(shown);
    var overlay = document.getElementById('release-notes-modal');
    overlay.classList.remove('hidden');
    modal_last_focus = document.activeElement;
    // Focus the scrollable content (tabindex="0") rather than the card, so
    // keyboard users can scroll long notes immediately.
    document.getElementById('release-notes-content').focus();
}

export function close_release_notes_modal() {
    document.getElementById('release-notes-modal').classList.add('hidden');
    update_notes_link();
    if (modal_last_focus && modal_last_focus !== document.body &&
        document.contains(modal_last_focus)) {
        modal_last_focus.focus();
    }
    modal_last_focus = null;
}


/* ---------- boot ---------- */

// Boot runs on DOMContentLoaded, not at module-evaluation time. The modules
// form a circular import graph (this module both imports and is imported by
// ataxx-anim/trace/ai-turn/tour.mjs), so a script tag earlier in index.html
// can trigger this module's evaluation while those modules' top-level
// initializers (e.g. ataxx-anim.mjs's hover_lean) have not run yet. Every
// module script has executed by DOMContentLoaded, so the whole graph is
// fully initialized when boot runs.
export function boot() {
    build_board();
    document.getElementById('btn-new-game').addEventListener('click', function() {
        tap_feedback();
        open_new_game_modal();
    });
    document.getElementById('btn-undo').addEventListener('click', on_undo);
    document.getElementById('btn-trace').addEventListener('click', on_toggle_trace);
    document.getElementById('btn-cancel-new-game').addEventListener('click', function() {
        tap_feedback();
        close_new_game_modal();
    });
    document.getElementById('btn-start-new-game').addEventListener('click', on_start_new_game);
    document.getElementById('btn-release-notes').addEventListener('click', function() {
        tap_feedback();
        open_release_notes_modal();
    });
    document.getElementById('btn-close-release-notes').addEventListener('click', function() {
        tap_feedback();
        close_release_notes_modal();
    });
    update_notes_link();
    var mode_radios = document.querySelectorAll('input[name="game-mode"]');
    for (var i = 0; i < mode_radios.length; i++) {
        mode_radios[i].addEventListener('change', update_ai_options_visibility);
    }
    // keep Tab focus cycling inside the open dialog; Escape closes it
    document.addEventListener('keydown', function(event) {
        var overlay = document.getElementById('new-game-modal');
        var is_new_game = overlay && !overlay.classList.contains('hidden');
        if (!is_new_game) {
            overlay = document.getElementById('release-notes-modal');
            if (!overlay || overlay.classList.contains('hidden')) {
                return;
            }
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            if (is_new_game) {
                close_new_game_modal();
            } else {
                close_release_notes_modal();
            }
            return;
        }
        if (event.key !== 'Tab') {
            return;
        }
        var items = modal_focusables();
        if (items.length === 0) {
            return;
        }
        var first = items[0];
        var last = items[items.length - 1];
        var active = document.activeElement;
        var inside = items.indexOf(active) !== -1;
        if (event.shiftKey && (!inside || active === first)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (!inside || active === last)) {
            event.preventDefault();
            first.focus();
        }
    });
    // console helper to study a game: re-print and return the full move log
    window.ataxx_log = function() {
        var s = game_log().join('\n');
        console.log(s);
        return s;
    };
    // resume the game saved before the page was left, if any; otherwise fresh
    var ataxx_restored_game = load_saved_game();
    if (!ataxx_restored_game) {
        new_game();
    }
    reset_ai_trace();
    // Open an unseen tour before a restored AI turn starts; closing it
    // restores the game and resumes that turn through after_move().
    if (!ataxx_tour_maybe_open()) {
        after_move(null);
    }
}

if (typeof document !== 'undefined' && !globalThis.__ATAXX_NO_BOOT__) {
    if (document.readyState === 'complete') {
        boot();
    } else {
        document.addEventListener('DOMContentLoaded', boot);
    }
}
