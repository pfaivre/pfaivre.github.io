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

import { save_json, load_json, remove_raw } from '../storage.mjs';
import {
    GRID_SIZE, CELL_COUNT, EMPTY, DIFFICULTIES,
    PHASE_PLAYING, PHASE_WON,
    puzzle, solution, grid, given, history, phase, selected, difficulty,
    game_counter,
    set_puzzle, set_solution, set_grid, set_given, set_history,
    set_phase, set_selected, set_difficulty, set_save_suspended,
    row_of, col_of, box_of,
    row_indices, col_indices, box_indices, peer_indices,
    is_valid_placement, is_valid_solution, find_conflicts, is_complete,
    count_solutions, solve_board, generate_solution, generate_puzzle, shuffle,
    new_game, place_value, undo, erase_cell, hint,
    persist_game, clear_saved_game, restore_game,
    GAME_STORAGE_KEY
} from './sudoku-engine.mjs';

// --- Render-state (owned here) ---
export var cell_buttons = [];
export var conflict_set = new Set();
export var pending_announcement = '';
export var number_buttons = [];

export function set_cell_buttons(v) { cell_buttons = v; }
export function set_conflict_set(v) { conflict_set = v; }
export function set_pending_announcement(v) { pending_announcement = v; }
export function set_number_buttons(v) { number_buttons = v; }

/* ---------- rendering ---------- */

export function render_board() {
    if (typeof document === 'undefined') return;
    var board_el = document.getElementById('board');
    if (!board_el || !grid) return;

    conflict_set = find_conflicts(grid);

    // Build cells once, then update.
    if (cell_buttons.length === 0) {
        build_board(board_el);
    }
    update_board();
    render_number_pad();
    render_status();
}

function build_board(board_el) {
    board_el.innerHTML = '';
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
        board_el.appendChild(btn);
        cell_buttons.push(btn);
    }
}

function update_board() {
    for (var i = 0; i < CELL_COUNT; i++) {
        var btn = cell_buttons[i];
        var v = grid[i];
        var is_given = given[i];
        var is_selected = (i === selected);
        var has_conflict = conflict_set.has(i);
        var is_peer = selected >= 0 && !is_selected &&
            peer_indices(selected).indexOf(i) !== -1;
        var is_same_value = selected >= 0 && v !== EMPTY &&
            grid[selected] === v && !is_selected;

        btn.textContent = v === EMPTY ? '' : String(v);
        btn.className = 'sudoku-cell';
        var r = row_of(i);
        var c = col_of(i);
        if (c % 3 === 0 && c !== 0) btn.classList.add('box-left');
        if (r % 3 === 0 && r !== 0) btn.classList.add('box-top');
        if (is_given) btn.classList.add('given');
        if (is_selected) btn.classList.add('selected');
        if (has_conflict) btn.classList.add('conflict');
        if (is_peer) btn.classList.add('peer');
        if (is_same_value) btn.classList.add('same-value');
        if (v === EMPTY) btn.classList.add('empty');

        var label = 'Ligne ' + (r + 1) + ', colonne ' + (c + 1);
        if (v !== EMPTY) label += ', ' + v;
        if (is_given) label += ' (donné)';
        if (has_conflict) label += ' (conflit)';
        btn.setAttribute('aria-label', label);
        btn.setAttribute('aria-selected', is_selected ? 'true' : 'false');
    }
}

function render_number_pad() {
    if (typeof document === 'undefined') return;
    var pad_el = document.getElementById('number-pad');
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

    // Update disabled state based on remaining counts.
    var counts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (var i = 0; i < CELL_COUNT; i++) {
        if (grid[i] !== EMPTY) counts[grid[i]]++;
    }
    for (var n = 1; n <= 9; n++) {
        var btn = number_buttons[n - 1];
        var remaining = 9 - counts[n];
        btn.disabled = remaining <= 0 || selected < 0 || given[selected];
        var badge = btn.querySelector('.count-badge');
        if (remaining <= 0) {
            if (!badge) {
                badge = document.createElement('span');
                badge.className = 'count-badge';
                btn.appendChild(badge);
            }
            badge.textContent = '';
        } else if (badge) {
            badge.remove();
        }
    }
}

function render_status() {
    if (typeof document === 'undefined') return;
    var status_el = document.getElementById('status');
    if (!status_el) return;

    if (phase === PHASE_WON) {
        status_el.textContent = 'Bravo ! Grille complétée.';
        status_el.className = 'status-won';
        announce('Bravo ! Grille complétée.');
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
            status_el.textContent = empty_count + ' case' + (empty_count > 1 ? 's' : '') + ' restante' + (empty_count > 1 ? 's' : '') + '.';
            status_el.className = '';
        }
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
    var idx = parseInt(e.currentTarget.dataset.index, 10);
    handle_cell_select(idx);
}

function on_cell_keydown(e) {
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
    var val = parseInt(e.currentTarget.dataset.value, 10);
    if (selected >= 0 && !given[selected]) {
        do_place(selected, val);
    }
}

function on_erase_click() {
    if (selected >= 0 && !given[selected]) {
        do_erase(selected);
    }
}

function handle_cell_select(idx) {
    set_selected(idx);
    if (typeof document !== 'undefined') {
        var btn = cell_buttons[idx];
        if (btn) btn.focus();
    }
    render_board();
}

function do_place(idx, value) {
    if (place_value(idx, value)) {
        var r = row_of(idx);
        var c = col_of(idx);
        announce('Ligne ' + (r + 1) + ', colonne ' + (c + 1) + ' : ' + value);
        // Auto-advance to next empty cell in the same row.
        advance_selection(idx);
    }
    render_board();
}

function do_erase(idx) {
    if (erase_cell(idx)) {
        announce('Case effacée.');
    }
    render_board();
}

function advance_selection(from_idx) {
    // Move selection to the next empty, non-given cell (row-major order).
    for (var step = 1; step <= CELL_COUNT; step++) {
        var idx = (from_idx + step) % CELL_COUNT;
        if (!given[idx] && grid[idx] === EMPTY) {
            set_selected(idx);
            return;
        }
    }
}

/* ---------- controls ---------- */

function on_undo_click() {
    if (undo()) {
        announce('Coup annulé.');
    }
    render_board();
}

function on_hint_click() {
    var idx = hint();
    if (idx >= 0) {
        var r = row_of(idx);
        var c = col_of(idx);
        announce('Indice : ligne ' + (r + 1) + ', colonne ' + (c + 1) + ' = ' + grid[idx]);
        set_selected(idx);
    }
    render_board();
}

function on_new_game_click() {
    open_modal();
}

/* ---------- modal ---------- */

function open_modal() {
    if (typeof document === 'undefined') return;
    var modal = document.getElementById('new-game-modal');
    if (modal) {
        modal.classList.remove('hidden');
        var dialog = modal.querySelector('.modal');
        if (dialog) dialog.focus();
    }
}

function close_modal() {
    if (typeof document === 'undefined') return;
    var modal = document.getElementById('new-game-modal');
    if (modal) modal.classList.add('hidden');
}

function on_start_new_game() {
    if (typeof document === 'undefined') return;
    var selected_diff = document.querySelector('input[name="game-difficulty"]:checked');
    var diff = selected_diff ? selected_diff.value : 'medium';
    close_modal();
    new_game(diff);
    render_board();
    announce('Nouvelle partie : ' + DIFFICULTIES[diff].name);
}

/* ---------- boot ---------- */

function boot() {
    if (typeof document === 'undefined') return;
    if (globalThis.__SUDOKU_NO_BOOT__) return;

    // Try to restore a saved game; otherwise start fresh.
    if (!restore_game()) {
        new_game('medium');
    }

    // Wire up controls.
    var btn_new = document.getElementById('btn-new-game');
    if (btn_new) btn_new.addEventListener('click', on_new_game_click);

    var btn_undo = document.getElementById('btn-undo');
    if (btn_undo) btn_undo.addEventListener('click', on_undo_click);

    var btn_hint = document.getElementById('btn-hint');
    if (btn_hint) btn_hint.addEventListener('click', on_hint_click);

    var btn_cancel = document.getElementById('btn-cancel-new-game');
    if (btn_cancel) btn_cancel.addEventListener('click', close_modal);

    var btn_start = document.getElementById('btn-start-new-game');
    if (btn_start) btn_start.addEventListener('click', on_start_new_game);

    // Close modal on overlay click.
    var modal = document.getElementById('new-game-modal');
    if (modal) {
        modal.addEventListener('click', function(e) {
            if (e.target === modal) close_modal();
        });
    }

    // Escape closes modal.
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') close_modal();
    });

    // Global keyboard: digits 1-9 place in selected cell.
    document.addEventListener('keydown', function(e) {
        if (selected >= 0 && !given[selected] && e.key >= '1' && e.key <= '9') {
            // Only handle if focus is not already on a cell (cell handler covers that).
            var active = document.activeElement;
            if (active && active.classList && active.classList.contains('sudoku-cell')) return;
            do_place(selected, parseInt(e.key, 10));
            e.preventDefault();
        }
    });

    render_board();
}

if (typeof document !== 'undefined' && !globalThis.__SUDOKU_NO_BOOT__) {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
}
