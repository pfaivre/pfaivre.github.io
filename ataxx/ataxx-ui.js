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

// WAAPI is used for the move animation; skip it entirely when the user
// prefers reduced motion or the browser lacks Element.animate
function animations_enabled() {
    return typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' &&
        typeof window !== 'undefined' && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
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
        // a re-render always shows the final position; the move animation
        // re-adds 'landing' on the destination cell while the flyer is in flight
        b.classList.remove('landing');
        b.disabled = state.over;
        b.innerHTML = v === EMPTY ? '' :
            '<span class="disc ' + (v === RED ? 'red' : 'blue') + '" aria-hidden="true">' +
            PLAYER_LETTERS[v] + '</span>';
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
    document.getElementById('status').classList.toggle('thinking', ai_thinking);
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
    after_move(state.last_move);
}

function after_move(move) {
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

/* ---------- win celebration ----------
   On a win: the board pulses gold twice, every winning disc does a full
   360deg golden spin waving across the board, and sparkles pop over it.
   On a draw: the board pulses and every disc does a small bounce wave. */

function animate_game_over() {
    if (!animations_enabled()) {
        return;
    }
    var board = document.getElementById('board');
    board.animate([
        { boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)' },
        { boxShadow: '0 0 0 6px rgba(255, 193, 7, 0.9), 0 0 30px 8px rgba(255, 193, 7, 0.55)', offset: 0.25 },
        { boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)', offset: 0.5 },
        { boxShadow: '0 0 0 8px rgba(255, 193, 7, 0.95), 0 0 44px 14px rgba(255, 193, 7, 0.6)', offset: 0.75 },
        { boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)' }
    ], { duration: 1600, easing: 'ease-in-out' });
    var i, disc;
    if (state.winner) {
        for (i = 0; i < CELL_COUNT; i++) {
            if (state.board[i] !== state.winner) {
                continue;
            }
            disc = cell_buttons[i].querySelector('.disc');
            if (disc && disc.animate) {
                // wave: delay grows with the diagonal (row + col), so the
                // spin sweeps the board corner to corner with no two pieces
                // clumped at a capped delay
                disc.animate([
                    { transform: 'perspective(600px) rotateY(0deg) scale(1)', boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)' },
                    { transform: 'perspective(600px) rotateY(180deg) scale(1.35)', boxShadow: '0 0 18px 5px rgba(255, 193, 7, 0.85)', offset: 0.5 },
                    { transform: 'perspective(600px) rotateY(360deg) scale(1)', boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)' }
                ], { duration: 1400, delay: (row_of(i) + col_of(i)) * 55, easing: 'ease-in-out' });
            }
        }
        spawn_sparkles(board);
    } else {
        for (i = 0; i < CELL_COUNT; i++) {
            if (state.board[i] === EMPTY) {
                continue;
            }
            disc = cell_buttons[i].querySelector('.disc');
            if (disc && disc.animate) {
                disc.animate([
                    { transform: 'scale(1)' },
                    { transform: 'scale(1.15)' },
                    { transform: 'scale(1)' }
                ], { duration: 380, delay: (row_of(i) + col_of(i)) * 45, easing: 'ease-out' });
            }
        }
    }
}

function spawn_sparkle(board, k) {
    var s = document.createElement('span');
    s.className = 'sparkle';
    s.setAttribute('aria-hidden', 'true');
    // bigger and varied: 16-30px stars
    var size = 16 + Math.random() * 14;
    s.style.width = size + 'px';
    s.style.height = size + 'px';
    s.style.margin = (-size / 2) + 'px 0 0 ' + (-size / 2) + 'px';
    s.style.left = (5 + Math.random() * 90) + '%';
    s.style.top = (5 + Math.random() * 90) + '%';
    board.appendChild(s);
    var anim = s.animate([
        { transform: 'scale(0) rotate(0deg)', opacity: 0 },
        { transform: 'scale(1.8) rotate(50deg)', opacity: 1, offset: 0.35 },
        { transform: 'scale(0) rotate(120deg)', opacity: 0 }
    ], { duration: 1100 + Math.random() * 800, delay: 200 + k * 70, easing: 'ease-out' });
    anim.onfinish = function() { s.remove(); };
}

function spawn_sparkles(board) {
    for (var k = 0; k < 16; k++) {
        spawn_sparkle(board, k);
    }
}

/* ---------- move animation ----------
   The board re-renders from state on every move, so the moving piece is
   drawn as a temporary "flyer" disc that flies from the origin cell to the
   destination cell on top of the rendered board; captured discs pulse once
   they have flipped color. All WAAPI, skipped under prefers-reduced-motion. */

function spawn_flyer(move, player, on_landed) {
    var board = document.getElementById('board');
    // the flyer is absolutely positioned inside #board, so its left/top must
    // be board-relative: viewport rects minus the board's own rect
    var board_rect = board.getBoundingClientRect();
    var from_rect = cell_buttons[move.from].getBoundingClientRect();
    var to_rect = cell_buttons[move.to].getBoundingClientRect();
    var size = Math.min(from_rect.width, from_rect.height) * 0.78; // same inset as .cell .disc
    var f = document.createElement('span');
    f.className = 'disc flyer ' + (player === RED ? 'red' : 'blue');
    f.setAttribute('aria-hidden', 'true');
    f.textContent = PLAYER_LETTERS[player];
    f.style.width = size + 'px';
    f.style.height = size + 'px';
    f.style.fontSize = Math.round(size * 0.55) + 'px';
    f.style.left = (from_rect.left - board_rect.left + from_rect.width / 2 - size / 2) + 'px';
    f.style.top = (from_rect.top - board_rect.top + from_rect.height / 2 - size / 2) + 'px';
    board.appendChild(f);
    var dx = (to_rect.left + to_rect.width / 2) - (from_rect.left + from_rect.width / 2);
    var dy = (to_rect.top + to_rect.height / 2) - (from_rect.top + from_rect.height / 2);
    var keyframes;
    if (move.jump) {
        // the origin is already empty in the re-render: the flyer is the
        // piece in flight and lands exactly on the rendered destination disc
        keyframes = [
            { transform: 'translate(0px, 0px) scale(0.85)', opacity: 1 },
            { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(1)', opacity: 1 }
        ];
    } else {
        // clone: the origin disc stays. The flyer must stay fully opaque
        // until it reaches the destination — the destination disc is hidden
        // ('landing') until onfinish, so fading the flyer out first would
        // make the piece dissolve and pop back. Landing on an identical
        // disc and swapping at onfinish is seamless.
        keyframes = [
            { transform: 'translate(0px, 0px) scale(0.6)', opacity: 1 },
            { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(1)', opacity: 1 }
        ];
    }
    var anim = f.animate(keyframes, { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' });
    anim.onfinish = function() {
        f.remove();
        if (on_landed) {
            on_landed();
        }
    };
}

function color_class(player) {
    return player === RED ? 'red' : 'blue';
}

// Two-sided flip for a converted piece: the cell temporarily holds a rig
// with a front face in the OLD color and a back face (pre-rotated 180deg) in
// the NEW color, both backface-visibility:hidden. Spinning the rig 0->180deg
// shows the old face up to 90deg (edge-on), then the new face — the color
// swap happens while the disc is edge-on, like a real two-sided coin.
// At the end the rig is replaced by the plain disc the render produced.
function flip_cell(cell, from_player, to_player, delay) {
    var rig = document.createElement('span');
    rig.className = 'flip-rig';
    rig.setAttribute('aria-hidden', 'true');
    var front = document.createElement('span');
    front.className = 'disc flip-face flip-front ' + color_class(from_player);
    front.textContent = PLAYER_LETTERS[from_player];
    var back = document.createElement('span');
    back.className = 'disc flip-face flip-back ' + color_class(to_player);
    back.textContent = PLAYER_LETTERS[to_player];
    rig.appendChild(front);
    rig.appendChild(back);
    cell.innerHTML = '';
    cell.appendChild(rig);
    var anim = rig.animate([
        { transform: 'perspective(600px) rotateY(0deg)' },
        { transform: 'perspective(600px) rotateY(180deg)' }
    ], { duration: 340, delay: delay, easing: 'ease-in-out' });
    anim.onfinish = function() {
        // a newer render may already have replaced the rig: leave the cell alone then
        if (cell.contains(rig)) {
            cell.innerHTML = '<span class="disc ' + color_class(to_player) + '" aria-hidden="true">' +
                PLAYER_LETTERS[to_player] + '</span>';
        }
    };
}

function animate_move(move) {
    if (!animations_enabled()) {
        return;
    }
    // hide the destination disc while the flyer is in flight, so a clone
    // never shows three discs (origin + destination + flyer) at once
    var mover = state.board[move.to];
    var dest_cell = cell_buttons[move.to];
    dest_cell.classList.add('landing');
    spawn_flyer(move, mover, function() {
        dest_cell.classList.remove('landing');
    });
    var cells = state.last_captured_cells || [];
    for (var k = 0; k < cells.length; k++) {
        flip_cell(cell_buttons[cells[k]], other(mover), mover, 140 + k * 60);
    }
}

/* ---------- AI turn ----------
   The search runs in a Web Worker (ataxx-worker.js) so even the hardest
   level never blocks the page; while it thinks, the status line says so.
   Without Worker support (e.g. file:// in some browsers) it falls back to
   the synchronous call. Stale replies are dropped via game_id, and the
   move still goes through apply_move, so legality is never bypassed. */

var ai_worker = null; // Worker instance, or false when unavailable
var ai_pending = null; // { gid } while a worker reply is in flight

// Workers are blocked on file:// in some browsers: never create one there.
// If one fails anyway (async error event, not a throw), fall back to the
// synchronous search so the game never hangs.
function get_ai_worker() {
    if (ai_worker === null && typeof Worker !== 'undefined' &&
        (typeof location === 'undefined' || location.protocol !== 'file:')) {
        try {
            ai_worker = new Worker('ataxx-worker.js');
            ai_worker.addEventListener('error', function() {
                ai_worker = false;
                if (ai_pending) {
                    var gid = ai_pending.gid;
                    ai_pending = null;
                    fallback_sync_ai(gid);
                }
            });
        } catch (err) {
            ai_worker = false;
        }
    }
    return ai_worker || null;
}

// Fallback for when no worker is available (e.g. file://, where browsers
// block workers): the search runs on the main thread, but sliced — one
// depth per macrotask with a short per-slice deadline, so the page keeps
// painting and reacting while the AI thinks. The overall level budget
// still bounds the total thinking time.
var AI_SLICE_MS = 120; // min slice: keeps the UI breathing between depths
var AI_SLICE_MAX_MS = 350; // max slice: lets a deeper depth finish in one go

function fallback_sync_ai(gid) {
    if (!ai_thinking || !state || state.game_id !== gid) {
        return;
    }
    var level = AI_LEVELS[settings.difficulty] || AI_LEVELS.normal;
    var deadline = Date.now() + level.budget_ms;
    var best = null;
    var depth = 1;
    var last_ms = 0;
    function step() {
        if (!ai_thinking || !state || state.game_id !== gid) {
            return; // a new game started meanwhile
        }
        var remaining = deadline - Date.now();
        if (remaining <= 0 && best) {
            var m0 = best.moves[Math.floor(Math.random() * best.moves.length)];
            finish_ai_move(m0.from, m0.to, gid);
            return;
        }
        // adaptive slice: the next depth costs roughly 8x the previous one
        // (branching), so grow the slice accordingly, within [MIN, MAX]
        var slice = Math.min(Math.max(AI_SLICE_MS, last_ms * 8), AI_SLICE_MAX_MS, Math.max(remaining, AI_SLICE_MS));
        var t0 = Date.now();
        var res = ai_root_moves(state.board, state.turn, depth, new_search_ctx(slice));
        last_ms = Date.now() - t0;
        if (res) {
            best = res; // depth 1 always completes, so best is set from step 1
        }
        if (!res || depth >= level.max_depth || Date.now() >= deadline ||
            Math.abs(best.score) >= 100000) {
            var move = best.moves[Math.floor(Math.random() * best.moves.length)];
            finish_ai_move(move.from, move.to, gid);
            return;
        }
        depth++;
        setTimeout(step, 0); // yield to the UI between depths
    }
    step();
}

function finish_ai_move(from, to, gid) {
    if (!state || state.game_id !== gid) {
        return; // a new game started meanwhile
    }
    ai_thinking = false;
    var move = null;
    if (from >= 0 && to >= 0 && apply_move(from, to)) {
        move = state.last_move;
        var msg = 'L\u2019IA joue ' + move_description(move) + '.';
        if (state.last_captured > 0) {
            msg += ' ' + state.last_captured + (state.last_captured > 1 ? ' pions capturés.' : ' pion capturé.');
        }
        announce(msg);
    }
    after_move(move);
}

function maybe_ai_turn() {
    if (settings.mode !== 'ai' || !state || state.over || state.turn !== BLUE || ai_thinking) {
        return;
    }
    ai_thinking = true;
    set_status('L\u2019IA réfléchit\u2026');
    render();
    var gid = state.game_id;
    var worker = get_ai_worker();
    setTimeout(function() {
        if (!state || state.game_id !== gid) {
            return; // a new game started meanwhile
        }
        if (worker) {
            ai_pending = { gid: gid };
            var onmsg = function(ev) {
                var d = ev.data || {};
                if (d.game_id !== gid) {
                    return;
                }
                worker.removeEventListener('message', onmsg);
                ai_pending = null;
                finish_ai_move(d.from, d.to, gid);
            };
            worker.addEventListener('message', onmsg);
            worker.postMessage({
                game_id: gid,
                board: state.board,
                turn: state.turn,
                difficulty: settings.difficulty
            });
            // safety net: a worker that silently never answers must not
            // freeze the game — after the budget plus slack, search sync
            var budget = (AI_LEVELS[settings.difficulty] || AI_LEVELS.normal).budget_ms;
            setTimeout(function() {
                if (ai_pending && ai_pending.gid === gid && ai_thinking &&
                    state && state.game_id === gid) {
                    worker.removeEventListener('message', onmsg);
                    ai_pending = null;
                    fallback_sync_ai(gid);
                }
            }, budget + 3000);
        } else {
            // no worker (file://, old browser): sliced main-thread search
            fallback_sync_ai(gid);
        }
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
    after_move(null);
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
