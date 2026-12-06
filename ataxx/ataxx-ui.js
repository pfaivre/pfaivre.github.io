/* ataxx-ui.js — DOM rendering, input (click + keyboard), the new-game modal
   and the AI turns. Depends on ataxx-engine.js (loaded before this file).
   Everything DOM is guarded so the file stays loadable headless by the tests. */

var selected = null; // index of the selected piece of the current player
var ai_thinking = false;
var cell_buttons = [];
var pending_announcement = null;

// Short haptic pulse on taps. navigator.vibrate is missing on desktop.
function tap_feedback() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(15);
    }
}

function player_label(p) {
    return PLAYER_NAMES[p];
}

function is_human_turn() {
    return !!state && !state.over && (settings.mode !== 'ai' || state.turn === RED);
}

function set_status(msg) {
    var el = document.getElementById('status');
    if (el) {
        el.textContent = msg || '';
    }
}

// Quiet live echo: #status is the visible turn banner, the echo carries the
// per-action details so each move is announced without re-reading the board
function announce(msg) {
    pending_announcement = msg;
    var el = document.getElementById('move-echo');
    if (el) {
        el.textContent = msg;
    }
}

/* ---------- board ---------- */

function build_board() {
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
}

function on_board_keydown(e) {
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

function render() {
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
        b.classList.toggle('selected', i === selected);
        b.classList.toggle('dest', is_dest);
        b.classList.toggle('jump', is_dest && dests[i] === true);
        b.classList.toggle('last-move', !!state.last_move && state.last_move.to === i);
        b.disabled = state.over;
        b.innerHTML = v === EMPTY ? '' :
            '<span class="disc" aria-hidden="true">' + PLAYER_LETTERS[v] + '</span>';
        var label = cell_name(i) + ', ';
        if (v === EMPTY) {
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
    document.getElementById('btn-undo').disabled = state.history.length === 0 || ai_thinking;
}

/* ---------- input ---------- */

function on_cell_click(e) {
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

function move_description(move) {
    return cell_name(move.from) + ' vers ' + cell_name(move.to) +
        (move.jump ? ' (saut)' : ' (clone)');
}

function do_move(from, to) {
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
    after_move();
}

function after_move() {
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
}

/* ---------- AI turn ---------- */

function maybe_ai_turn() {
    if (settings.mode !== 'ai' || !state || state.over || state.turn !== BLUE) {
        return;
    }
    ai_thinking = true;
    render();
    var gid = state.game_id;
    setTimeout(function() {
        if (!state || state.game_id !== gid) {
            return; // a new game started meanwhile
        }
        var move = ai_choose_move(settings.difficulty);
        ai_thinking = false;
        if (move) {
            apply_move(move.from, move.to);
            var msg = 'L\u2019IA joue ' + move_description(state.last_move) + '.';
            if (state.last_captured > 0) {
                msg += ' ' + state.last_captured + (state.last_captured > 1 ? ' pions capturés.' : ' pion capturé.');
            }
            announce(msg);
        }
        after_move();
    }, 400);
}

/* ---------- controls ---------- */

function on_undo() {
    if (!state || ai_thinking || state.history.length === 0) {
        return;
    }
    // in vs-AI mode, revert until it is the human's turn again
    do {
        undo_move();
    } while (settings.mode === 'ai' && !state.over && state.turn !== RED &&
             state.history.length > 0);
    selected = null;
    announce('Coup annulé. À ' + player_label(state.turn).toLowerCase() + ' de jouer.');
    tap_feedback();
    after_move();
}

/* ---------- new-game modal ---------- */

var modal_last_focus = null;

function update_ai_options_visibility() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    document.getElementById('ai-options').classList.toggle('hidden', !mode || mode.value !== 'ai');
}

function modal_focusables() {
    var overlay = document.getElementById('new-game-modal');
    var els = overlay.querySelectorAll('button, input, select, a[href]');
    var items = [];
    for (var i = 0; i < els.length; i++) {
        if (!els[i].disabled) {
            items.push(els[i]);
        }
    }
    return items;
}

function open_new_game_modal() {
    document.getElementById('opt-difficulty').value = settings.difficulty;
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

function close_new_game_modal() {
    document.getElementById('new-game-modal').classList.add('hidden');
    if (modal_last_focus && modal_last_focus !== document.body &&
        document.contains(modal_last_focus)) {
        modal_last_focus.focus();
    }
    modal_last_focus = null;
}

function on_start_new_game() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    settings.mode = mode && mode.value === 'local' ? 'local' : 'ai';
    var diff = document.getElementById('opt-difficulty').value;
    settings.difficulty = AI_LEVELS[diff] !== undefined ? diff : 'normal';
    close_new_game_modal();
    selected = null;
    ai_thinking = false;
    new_game();
    set_status('À ' + player_label(state.turn).toLowerCase() + ' de jouer.');
    announce('Nouvelle partie. Rouge joue en premier, depuis a1.');
    render();
}

/* ---------- boot ---------- */

if (typeof document !== 'undefined') {
    build_board();
    document.getElementById('btn-new-game').addEventListener('click', function() {
        tap_feedback();
        open_new_game_modal();
    });
    document.getElementById('btn-undo').addEventListener('click', on_undo);
    document.getElementById('btn-cancel-new-game').addEventListener('click', function() {
        tap_feedback();
        close_new_game_modal();
    });
    document.getElementById('btn-start-new-game').addEventListener('click', on_start_new_game);
    var mode_radios = document.querySelectorAll('input[name="game-mode"]');
    for (var i = 0; i < mode_radios.length; i++) {
        mode_radios[i].addEventListener('change', update_ai_options_visibility);
    }
    // keep Tab focus cycling inside the open dialog; Escape closes it
    document.addEventListener('keydown', function(event) {
        var overlay = document.getElementById('new-game-modal');
        if (!overlay || overlay.classList.contains('hidden')) {
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            close_new_game_modal();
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
    new_game();
    set_status('À ' + player_label(state.turn).toLowerCase() + ' de jouer.');
    render();
}
