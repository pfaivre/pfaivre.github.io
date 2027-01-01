/**
 * Sudoku — UI module.
 *
 * DOM rendering, click/keyboard input, modal, controls, and boot.
 * Loaded last; boots on DOMContentLoaded (guarded for headless tests).
 *
 * Owns the render-state variables (cell_buttons, conflict_set,
 * pending_announcement) and their setters. Cross-module writes to engine
 * state go through the engine's exported setters.
 */

import {
    CELL_COUNT, EMPTY, DIFFICULTIES,
    PHASE_PLAYING, PHASE_WON,
    grid, given, phase, selected, difficulty, daily_date,
    hints_enabled, highlights_enabled,
    set_selected,
    row_of, col_of, peer_indices,
    find_conflicts,
    new_game, new_daily_game, date_string,
    place_value, undo, redo, erase_cell, explain_hint,
    restore_game
} from './sudoku-engine.mjs';
import {
    sudoku_tour_active,
    sudoku_tour_open, sudoku_tour_close, sudoku_tour_maybe_open,
    on_sudoku_tour_next, on_sudoku_tour_previous
} from './sudoku-tour.mjs';
import { SUDOKU_VERSION, RELEASE_NOTES, filter_release_notes } from './sudoku-release-notes.mjs';
import { is_newer_version, load_last_version_seen, save_last_version_seen } from './sudoku-version.mjs';

// --- Render-state (owned here) ---
export var cell_buttons = [];
export var conflict_set = new Set();
export var pending_announcement = '';
export var number_buttons = [];
export var win_animation_played = false;
// Message on the hint line: a teachable-hint result (from explain_hint,
// drives the gold/error cell highlights) or a clean Vérifier result
// ({ type: 'check' }, text only). Cleared on any grid interaction.
export var hint_info = null;

// Cached DOM elements (populated during boot, never change).
var board_el = null;
var pad_el = null;
var controls_el = null;
var hint_button = null;

export function set_cell_buttons(v) { cell_buttons = v; }
export function set_conflict_set(v) { conflict_set = v; }
export function set_pending_announcement(v) { pending_announcement = v; }
export function set_number_buttons(v) { number_buttons = v; }
export function set_hint_info(v) { hint_info = v; }

/* ---------- rendering ---------- */

export function render_board() {
    if (typeof document === 'undefined') return;
    if (!board_el) board_el = document.getElementById('board');
    if (!board_el || !grid) return;

    // Conflicts are NOT recomputed here: they are only shown on demand
    // (« Vérifier » button) and cleared whenever the grid changes.

    // Build cells once, then update.
    if (cell_buttons.length === 0) {
        build_board(board_el);
    }
    update_board();
    render_number_pad();
    render_status();
    render_hint_line();
    maybe_play_win_animation();
}

function build_board(el) {
    el.innerHTML = '';
    cell_buttons = [];
    for (var i = 0; i < CELL_COUNT; i++) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sudoku-cell';
        btn.dataset.index = String(i);
        btn.setAttribute('role', 'gridcell');
        var r = row_of(i);
        var c = col_of(i);
        btn.setAttribute('aria-rowindex', String(r + 1));
        btn.setAttribute('aria-colindex', String(c + 1));
        // Box borders
        if (c % 3 === 0 && c !== 0) btn.classList.add('box-left');
        if (r % 3 === 0 && r !== 0) btn.classList.add('box-top');
        btn.addEventListener('click', on_cell_click);
        btn.addEventListener('keydown', on_cell_keydown);
        el.appendChild(btn);
        cell_buttons.push(btn);
    }
}

function update_board() {
    var peers = selected >= 0 ? peer_indices(selected) : [];
    for (var i = 0; i < CELL_COUNT; i++) {
        var btn = cell_buttons[i];
        var v = grid[i];
        var is_given = given[i];
        var is_selected = (i === selected);
        var has_conflict = conflict_set.has(i);
        var is_peer = highlights_enabled && selected >= 0 && !is_selected &&
            peers.indexOf(i) !== -1;
        var is_same_value = highlights_enabled && selected >= 0 && v !== EMPTY &&
            grid[selected] === v && !is_selected;
        // The ghost digit derives from the current hint message: a placement
        // technique ghosts its digit in the target cell. No separate engine
        // state — replacing or clearing hint_info removes the ghost.
        var is_hint_ghost = false;
        var ghost_value = 0;
        if (hint_info && hint_info.type === 'technique' &&
            hint_info.explanation.action === 'place') {
            is_hint_ghost = (i === hint_info.explanation.target && v === EMPTY);
            ghost_value = hint_info.explanation.digit;
        }
        var is_player_filled = !is_given && v !== EMPTY;
        var is_hint_target = false;
        var is_hint_focus = false;
        var is_hint_error = false;
        if (hint_info) {
            if (hint_info.type === 'error') {
                // `cells` lists every cell to highlight; `cell` is the blamed
                // cell (-1 when the board proves only a conflict, not a culprit).
                var err_cells = hint_info.cells ||
                    (hint_info.cell >= 0 ? [hint_info.cell] : []);
                is_hint_error = err_cells.indexOf(i) !== -1;
            } else if (hint_info.type === 'technique') {
                // The target cell dominates; the other involved cells are
                // context (dimmer ring).
                is_hint_focus = (i === hint_info.explanation.target);
                is_hint_target = !is_hint_focus &&
                    hint_info.explanation.cells.indexOf(i) !== -1;
            }
        }

        btn.textContent = v === EMPTY ? (is_hint_ghost ? String(ghost_value) : '') : String(v);
        btn.className = 'sudoku-cell';
        var r = row_of(i);
        var c = col_of(i);
        if (c % 3 === 0 && c !== 0) btn.classList.add('box-left');
        if (r % 3 === 0 && r !== 0) btn.classList.add('box-top');
        if (is_given) btn.classList.add('given');
        if (is_player_filled) btn.classList.add('player-filled');
        if (is_selected) btn.classList.add('selected');
        if (has_conflict) btn.classList.add('conflict');
        if (is_peer) btn.classList.add('peer');
        if (is_same_value) btn.classList.add('same-value');
        if (v === EMPTY) btn.classList.add('empty');
        if (is_hint_ghost) btn.classList.add('hint-ghost');
        if (is_hint_target) btn.classList.add('hint-target');
        if (is_hint_focus) btn.classList.add('hint-focus');
        if (is_hint_error) btn.classList.add('hint-error');

        var label = 'Ligne ' + (r + 1) + ', colonne ' + (c + 1);
        if (v !== EMPTY) label += ', ' + v;
        else if (is_hint_ghost) label += ', indice ' + ghost_value;
        if (is_given) label += ' (donné)';
        if (has_conflict) label += ' (conflit)';
        if (is_hint_target) label += ' (case liée à l\'indice)';
        if (is_hint_focus) label += ' (case de l\'indice)';
        if (is_hint_error) label += hint_info.cell >= 0 ? ' (erreur)' : ' (chiffre en double)';
        btn.setAttribute('aria-label', label);
        btn.setAttribute('aria-selected', is_selected ? 'true' : 'false');
    }
}

function render_number_pad() {
    if (typeof document === 'undefined') return;
    if (!pad_el) pad_el = document.getElementById('number-pad');
    if (!pad_el) return;

    if (number_buttons.length === 0) {
        pad_el.innerHTML = '';
        number_buttons = [];
        for (var n = 1; n <= 9; n++) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'number-button';
            btn.textContent = String(n);
            btn.dataset.value = String(n);
            btn.setAttribute('aria-label', 'Placer ' + n);
            btn.addEventListener('click', on_number_click);
            pad_el.appendChild(btn);
            number_buttons.push(btn);
        }
        var erase_btn = document.createElement('button');
        erase_btn.type = 'button';
        erase_btn.className = 'number-button erase';
        erase_btn.textContent = '⌫';
        erase_btn.setAttribute('aria-label', 'Effacer la case');
        erase_btn.addEventListener('click', on_erase_click);
        pad_el.appendChild(erase_btn);
        number_buttons.push(erase_btn);
    }

    // Update disabled state: buttons stay disabled when no editable cell
    // is selected. Digits are never blocked by count — conflict feedback
    // is on demand via the « Vérifier » button.
    for (var n = 1; n <= 9; n++) {
        var btn = number_buttons[n - 1];
        btn.disabled = selected < 0 || given[selected];
    }
}

function render_status() {
    if (typeof document === 'undefined') return;
    var status_el = document.getElementById('status');
    if (!status_el) return;

    if (phase === PHASE_WON) {
        var won_msg = daily_date
            ? 'Bravo ! Défi du jour terminé.'
            : 'Bravo ! Grille complétée.';
        status_el.textContent = won_msg;
        status_el.className = 'status-won';
        announce(won_msg);
    } else {
        var conflicts = conflict_set.size;
        if (conflicts > 0) {
            status_el.textContent = conflicts + ' conflit' + (conflicts > 1 ? 's' : '') + ' détecté' + (conflicts > 1 ? 's' : '') + '.';
            status_el.className = 'status-conflict';
        } else {
            var empty_count = 0;
            for (var i = 0; i < CELL_COUNT; i++) {
                if (grid[i] === EMPTY) empty_count++;
            }
            var remaining = empty_count + ' case' + (empty_count > 1 ? 's' : '') + ' restante' + (empty_count > 1 ? 's' : '') + '.';
            status_el.textContent = (daily_date ? 'Défi du jour : ' : '') + remaining;
            status_el.className = '';
        }
    }
}

// Visible message line under the board: the current teachable hint or a
// clean Vérifier result. Not a live region itself: announcements go through
// announce() (move-echo). The line keeps its fixed height whether empty or
// not (CSS :empty hides it visually), so showing a message never shifts
// the layout.
function render_hint_line() {
    if (typeof document === 'undefined') return;
    var line = document.getElementById('hint-line');
    if (!line) return;
    line.textContent = hint_info && hint_info.text ? hint_info.text : '';
}

function maybe_play_win_animation() {
    if (typeof document === 'undefined') return;
    if (phase !== PHASE_WON || win_animation_played) return;
    win_animation_played = true;
    if (!board_el) board_el = document.getElementById('board');
    if (!board_el) return;
    board_el.classList.add('win-animation');
    // Stagger cells in a diagonal wave from top-left to bottom-right.
    for (var i = 0; i < cell_buttons.length; i++) {
        var r = row_of(i);
        var c = col_of(i);
        var delay = (r + c) * 40;
        cell_buttons[i].style.animationDelay = delay + 'ms';
        cell_buttons[i].classList.add('win-cell');
    }
}

export function reset_win_animation() {
    win_animation_played = false;
    if (typeof document === 'undefined') return;
    if (!board_el) board_el = document.getElementById('board');
    if (board_el) board_el.classList.remove('win-animation');
    for (var i = 0; i < cell_buttons.length; i++) {
        cell_buttons[i].classList.remove('win-cell');
        cell_buttons[i].style.animationDelay = '';
    }
}

export function update_hint_button() {
    if (typeof document === 'undefined') return;
    if (!hint_button) hint_button = document.getElementById('btn-hint');
    if (hint_button) {
        hint_button.classList.toggle('hidden', !hints_enabled);
    }
}

function announce(msg) {
    pending_announcement = msg;
    if (typeof document === 'undefined') return;
    var echo = document.getElementById('move-echo');
    if (echo) echo.textContent = msg;
}

/* ---------- input handlers ---------- */

function on_cell_click(e) {
    if (sudoku_tour_active) return;
    var idx = parseInt(e.currentTarget.dataset.index, 10);
    handle_cell_select(idx);
}

function on_cell_keydown(e) {
    if (sudoku_tour_active) return;
    var idx = parseInt(e.currentTarget.dataset.index, 10);
    var r = row_of(idx);
    var c = col_of(idx);
    var handled = true;

    switch (e.key) {
        case 'ArrowUp':
            if (r > 0) handle_cell_select(idx - 9);
            break;
        case 'ArrowDown':
            if (r < 8) handle_cell_select(idx + 9);
            break;
        case 'ArrowLeft':
            if (c > 0) handle_cell_select(idx - 1);
            break;
        case 'ArrowRight':
            if (c < 8) handle_cell_select(idx + 1);
            break;
        case 'Enter':
        case ' ':
            handle_cell_select(idx);
            break;
        case 'Backspace':
        case 'Delete':
        case '0':
            if (!given[idx]) do_erase(idx);
            break;
        default:
            if (e.key >= '1' && e.key <= '9') {
                if (!given[idx]) do_place(idx, parseInt(e.key, 10));
            } else {
                handled = false;
            }
    }
    if (handled) {
        e.preventDefault();
        e.stopPropagation();
    }
}

function on_number_click(e) {
    if (sudoku_tour_active) return;
    var val = parseInt(e.currentTarget.dataset.value, 10);
    if (selected >= 0 && !given[selected]) {
        do_place(selected, val);
    }
}

function on_erase_click() {
    if (sudoku_tour_active) return;
    if (selected >= 0 && !given[selected]) {
        do_erase(selected);
    }
}

function handle_cell_select(idx) {
    clear_hint_display();
    // Activating the already-selected cell again toggles the selection off.
    set_selected(idx === selected ? -1 : idx);
    if (typeof document !== 'undefined') {
        var btn = cell_buttons[idx];
        if (btn) btn.focus();
    }
    render_board();
}

function do_place(idx, value) {
    if (place_value(idx, value)) {
        // The grid changed: any shown conflicts are stale.
        conflict_set = new Set();
        hint_info = null;
        var r = row_of(idx);
        var c = col_of(idx);
        announce('Ligne ' + (r + 1) + ', colonne ' + (c + 1) + ' : ' + value);
    }
    render_board();
}

function do_erase(idx) {
    if (erase_cell(idx)) {
        conflict_set = new Set();
        hint_info = null;
        announce('Case effacée.');
    }
    render_board();
}

function deselect() {
    clear_hint_display();
    set_selected(-1);
    render_board();
}

// Clear the hint display: the ghost derives from hint_info, so clearing
// the message removes the ghost digit and the cell highlights together.
function clear_hint_display() {
    hint_info = null;
}

/* ---------- controls ---------- */

function on_undo_click() {
    if (sudoku_tour_active) return;
    if (undo()) {
        conflict_set = new Set();
        hint_info = null;
        announce('Coup annulé.');
    }
    render_board();
}

function on_redo_click() {
    if (sudoku_tour_active) return;
    if (redo()) {
        conflict_set = new Set();
        hint_info = null;
        announce('Coup rétabli.');
    }
    render_board();
}

// Exported for headless command-level tests (sudoku-ui.test.js).
export function on_check_click() {
    if (sudoku_tour_active) return;
    conflict_set = find_conflicts(grid);
    var n = conflict_set.size;
    if (n === 0) {
        // A clean check must give visible feedback too: show the result on
        // the hint line (cleared on the next grid interaction, like hints).
        // Replacing hint_info also removes any previous hint ghost, which
        // derives from it.
        hint_info = { type: 'check', text: 'Aucun conflit visible.' };
        announce('Aucun conflit visible.');
    } else {
        announce(n + ' conflit' + (n > 1 ? 's' : '') + ' détecté' + (n > 1 ? 's' : '') + '.');
    }
    render_board();
}

export function on_hint_click() {
    if (sudoku_tour_active) return;
    var result = explain_hint();
    hint_info = result;
    if (result) {
        announce(result.text);
        // Draw attention to the relevant cell when the hint names one:
        // the erroneous cell or the placement target.
        if (result.type === 'error') {
            if (result.cell >= 0) set_selected(result.cell);
        } else if (result.type === 'technique' && result.explanation.action === 'place') {
            set_selected(result.explanation.target);
        }
    }
    render_board();
}

function on_new_game_click() {
    if (sudoku_tour_active) return;
    open_modal();
}

function on_daily_click() {
    if (sudoku_tour_active) return;
    var today = date_string(new Date());
    // The button lives in the new-game modal: close it first.
    if (is_new_game_modal_open()) close_modal();
    if (daily_date === today) {
        // Today's challenge is already the current game: keep progress.
        announce(phase === PHASE_WON
            ? 'Défi du jour déjà terminé.'
            : 'Défi du jour en cours.');
        render_board();
        return;
    }
    conflict_set = new Set();
    hint_info = null;
    reset_win_animation();
    new_daily_game(today);
    update_hint_button();
    render_board();
    announce('Défi du jour : ' + DIFFICULTIES[difficulty].name + ' (sans indice)');
}

/* ---------- modal ---------- */

// Element that had focus before a modal opened, restored on close.
export var modal_last_focus = null;

function is_new_game_modal_open() {
    if (typeof document === 'undefined') return false;
    var modal = document.getElementById('new-game-modal');
    return modal && !modal.classList.contains('hidden');
}

function is_release_notes_modal_open() {
    if (typeof document === 'undefined') return false;
    var modal = document.getElementById('release-notes-modal');
    return modal && !modal.classList.contains('hidden');
}

function is_modal_open() {
    return is_new_game_modal_open() || is_release_notes_modal_open();
}

// Focusable elements of the open modal (new-game first, then release
// notes), for the Tab focus trap. A radio group counts as a single Tab
// stop — the checked radio, or the first radio when none is checked —
// matching native keyboard navigation (listing every radio would let the
// trap's first/last logic disagree with the browser and let focus escape).
function modal_focusables() {
    if (typeof document === 'undefined') return [];
    var overlay = document.getElementById('new-game-modal');
    if (!overlay || overlay.classList.contains('hidden')) {
        overlay = document.getElementById('release-notes-modal');
    }
    if (!overlay || overlay.classList.contains('hidden')) {
        return [];
    }
    var els = overlay.querySelectorAll('button, input, select, a[href], [tabindex="0"]');
    var items = [];
    var radio_stop = {};
    for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.disabled) {
            continue;
        }
        if (el.type === 'radio' && el.name) {
            if (radio_stop[el.name] === undefined) {
                radio_stop[el.name] = items.length;
                items.push(el);
            }
            if (el.checked) {
                items[radio_stop[el.name]] = el;
            }
            continue;
        }
        items.push(el);
    }
    return items;
}

function open_modal() {
    if (typeof document === 'undefined') return;
    var modal = document.getElementById('new-game-modal');
    if (modal) {
        modal.classList.remove('hidden');
        modal_last_focus = document.activeElement;
        var dialog = modal.querySelector('.modal');
        if (dialog) dialog.focus();
    }
}

function close_modal() {
    if (typeof document === 'undefined') return;
    var modal = document.getElementById('new-game-modal');
    if (modal) modal.classList.add('hidden');
    if (modal_last_focus && modal_last_focus !== document.body &&
        document.contains(modal_last_focus)) {
        modal_last_focus.focus();
    }
    modal_last_focus = null;
}

function on_start_new_game() {
    if (typeof document === 'undefined') return;
    var selected_diff = document.querySelector('input[name="game-difficulty"]:checked');
    var diff = selected_diff ? selected_diff.value : 'medium';
    var hints_cb = document.getElementById('opt-hints');
    var highlights_cb = document.getElementById('opt-highlights');
    var options = {
        hints_enabled: hints_cb ? hints_cb.checked : true,
        highlights_enabled: highlights_cb ? highlights_cb.checked : true
    };
    close_modal();
    conflict_set = new Set();
    hint_info = null;
    reset_win_animation();
    new_game(diff, options);
    update_hint_button();
    render_board();
    announce('Nouvelle partie : ' + DIFFICULTIES[diff].name);
}

/* ---------- release notes modal ---------- */

// Header button state: orange while the running version is newer than the
// seen one, neutral once consulted. Called at boot and when the modal closes.
export function update_notes_link() {
    if (typeof document === 'undefined') return;
    var link = document.getElementById('btn-release-notes');
    if (!link) {
        return;
    }
    var unseen = is_newer_version(SUDOKU_VERSION, load_last_version_seen());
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
    if (typeof document === 'undefined') return;
    // No tour guard: the notes modal opens above the guided tour too (the
    // overlay covers the panel); Escape closes the modal first, then the tour.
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
    if (typeof document === 'undefined') return;
    document.getElementById('release-notes-modal').classList.add('hidden');
    update_notes_link();
    if (modal_last_focus && modal_last_focus !== document.body &&
        document.contains(modal_last_focus)) {
        modal_last_focus.focus();
    }
    modal_last_focus = null;
}

/* ---------- boot ---------- */

function boot() {
    if (typeof document === 'undefined') return;
    if (globalThis.__SUDOKU_NO_BOOT__) return;

    // Cache static DOM elements.
    board_el = document.getElementById('board');
    pad_el = document.getElementById('number-pad');
    controls_el = document.getElementById('controls');
    hint_button = document.getElementById('btn-hint');

    // Try to restore a saved game; otherwise start fresh.
    var restored = restore_game();
    if (!restored) {
        new_game('medium');
    } else if (phase === PHASE_WON) {
        // Don't replay the win animation for an already-won restored game.
        win_animation_played = true;
    }

    // Wire up controls.
    var btn_new = document.getElementById('btn-new-game');
    if (btn_new) btn_new.addEventListener('click', on_new_game_click);

    var btn_daily = document.getElementById('btn-daily');
    if (btn_daily) btn_daily.addEventListener('click', on_daily_click);

    var btn_undo = document.getElementById('btn-undo');
    if (btn_undo) btn_undo.addEventListener('click', on_undo_click);

    var btn_redo = document.getElementById('btn-redo');
    if (btn_redo) btn_redo.addEventListener('click', on_redo_click);

    if (hint_button) hint_button.addEventListener('click', on_hint_click);

    var btn_check = document.getElementById('btn-check');
    if (btn_check) btn_check.addEventListener('click', on_check_click);

    var btn_cancel = document.getElementById('btn-cancel-new-game');
    if (btn_cancel) btn_cancel.addEventListener('click', close_modal);

    var btn_start = document.getElementById('btn-start-new-game');
    if (btn_start) btn_start.addEventListener('click', on_start_new_game);

    var btn_notes = document.getElementById('btn-release-notes');
    if (btn_notes) btn_notes.addEventListener('click', open_release_notes_modal);

    var btn_close_notes = document.getElementById('btn-close-release-notes');
    if (btn_close_notes) btn_close_notes.addEventListener('click', close_release_notes_modal);

    update_notes_link();

    // Wire up guided tour.
    var btn_tour = document.getElementById('btn-sudoku-tour');
    if (btn_tour) btn_tour.addEventListener('click', sudoku_tour_open);

    var btn_tour_exit = document.getElementById('btn-sudoku-tour-exit');
    if (btn_tour_exit) btn_tour_exit.addEventListener('click', sudoku_tour_close);

    var btn_tour_prev = document.getElementById('btn-sudoku-tour-previous');
    if (btn_tour_prev) btn_tour_prev.addEventListener('click', on_sudoku_tour_previous);

    var btn_tour_next = document.getElementById('btn-sudoku-tour-next');
    if (btn_tour_next) btn_tour_next.addEventListener('click', on_sudoku_tour_next);

    // Close modal on overlay click.
    var modal = document.getElementById('new-game-modal');
    if (modal) {
        modal.addEventListener('click', function(e) {
            if (e.target === modal) close_modal();
        });
    }
    var notes_modal = document.getElementById('release-notes-modal');
    if (notes_modal) {
        notes_modal.addEventListener('click', function(e) {
            if (e.target === notes_modal) close_release_notes_modal();
        });
    }

    // Deselect when clicking outside the grid, number pad, and controls.
    document.addEventListener('click', function(e) {
        // Clicks inside a modal overlay (close button, backdrop) must not
        // reach the deselect logic: the overlay's own click handler has
        // already hidden it by the time this document-level handler runs,
        // so is_modal_open() alone cannot tell these clicks apart from
        // genuine outside clicks.
        if (e.target && e.target.closest && e.target.closest('.modal-overlay')) return;
        if (is_modal_open() || sudoku_tour_active) return;
        var target = e.target;
        if (board_el && board_el.contains(target)) return;
        if (pad_el && pad_el.contains(target)) return;
        if (controls_el && controls_el.contains(target)) return;
        if (selected >= 0) {
            deselect();
        }
    });

    // Escape closes the topmost layer: an open modal (either one) first,
    // then the guided tour, then the cell selection.
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            if (is_new_game_modal_open()) {
                close_modal();
            } else if (is_release_notes_modal_open()) {
                close_release_notes_modal();
            } else if (sudoku_tour_active) {
                e.preventDefault();
                e.stopImmediatePropagation();
                sudoku_tour_close();
            } else if (selected >= 0) {
                deselect();
            }
        }
    });

    // Keep Tab focus cycling inside the open modal (either one); Escape
    // closes it, handled above.
    document.addEventListener('keydown', function(e) {
        if (e.key !== 'Tab' || !is_modal_open()) {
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
        if (e.shiftKey && (!inside || active === first)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (!inside || active === last)) {
            e.preventDefault();
            first.focus();
        }
    });

    // Global keyboard: digits 1-9 place in selected cell when focus is not
    // on a cell (the cell-level handler covers that case). Inert while the
    // new-game modal or guided tour is open.
    document.addEventListener('keydown', function(e) {
        if (is_modal_open() || sudoku_tour_active) return;
        if (selected >= 0 && !given[selected] && e.key >= '1' && e.key <= '9') {
            var active = document.activeElement;
            if (active && active.classList && active.classList.contains('sudoku-cell')) return;
            do_place(selected, parseInt(e.key, 10));
            e.preventDefault();
        }
    });

    update_hint_button();
    render_board();

    // Auto-open the guided tour on first visit.
    sudoku_tour_maybe_open();
}

if (typeof document !== 'undefined' && !globalThis.__SUDOKU_NO_BOOT__) {
    // Deferred module scripts evaluate while readyState is 'interactive',
    // before DOMContentLoaded — never 'loading'. Booting immediately would
    // run inside the tour module's own evaluation (circular import: the tour
    // imports this module, so this body runs while the tour's var
    // initializers have not executed yet), crashing on first start.
    // Defer to DOMContentLoaded, which fires after every module has been
    // evaluated; boot at once only when the document is already complete
    // (late dynamic import).
    if (document.readyState === 'complete') {
        boot();
    } else {
        document.addEventListener('DOMContentLoaded', boot);
    }
}
