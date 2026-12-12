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

// Animations are always full now (the picker was removed from the new-game
// modal); the OS-level prefers-reduced-motion is the only switch left.
// WAAPI is used for the move animation; skip it entirely under reduced
// motion or when the browser lacks Element.animate.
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
    board.addEventListener('pointermove', on_board_pointermove);
    board.addEventListener('pointerleave', on_board_pointerleave);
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
        b.classList.toggle('blocked', v === BLOCKED);
        b.classList.toggle('selected', i === selected);
        b.classList.toggle('dest', is_dest);
        b.classList.toggle('jump', is_dest && dests[i] === true);
        b.classList.toggle('last-move', !!state.last_move && state.last_move.to === i);
        // a re-render always shows the final position; the move animation
        // re-adds 'landing' on the destination cell while the flyer is in flight
        b.classList.remove('landing');
        b.disabled = state.over;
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
    document.getElementById('btn-undo').disabled = state.history.length === 0 || ai_thinking;
    // AI search trace: panel + toggle button, only in vs-AI mode
    var trace_btn = document.getElementById('btn-trace');
    if (trace_btn) {
        trace_btn.classList.toggle('hidden', settings.mode !== 'ai');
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

/* ---------- animation tunables ----------
   HOVER_*: cursor-proximity lean/stretch of the movable discs (hover
   section below). JELLY_*: the 'full'-level landing effect — the flyer's
   fluid flight and the jelly wobble. The impact pose (JELLY_IMPACT_ALONG /
   JELLY_IMPACT_ACROSS) is shared by spawn_flyer's final frame and
   jelly_land's first keyframe, so the landing swap stays seamless. In the
   rotated travel frame, "along" is the travel axis, "across" is
   perpendicular to it. */
var HOVER_RADIUS_CELLS = 0.8;    // proximity radius, in cell widths
var HOVER_MAX_SHIFT = 0.05;      // max lean, as a fraction of the cell width
var HOVER_MAX_STRETCH = 0.07;    // max elongation along the cursor axis (scale = 1 + this)

var JELLY_FLIGHT_MS = 260;           // fluid flyer duration ('full' level)
var JELLY_FLIGHT_EASE = 'cubic-bezier(.3,.6,.35,1)';
var JELLY_WHOOSH_ALONG = 1.07;       // mid-flight stretch, along / across travel
var JELLY_WHOOSH_ACROSS = 0.93;
var JELLY_WHOOSH_AT = 0.55;          // whoosh keyframe offset (also the translate fraction)
var JELLY_IMPACT_ALONG = 1.18;       // flyer's final frame = wobble's first keyframe
var JELLY_IMPACT_ACROSS = 0.82;
var JELLY_WOBBLE = [                 // rebound keyframes: [scaleAlong, scaleAcross, offset]
    [0.93, 1.07, 0.35],
    [1.04, 0.96, 0.65],
    [0.99, 1.01, 0.85]
];
var JELLY_LAND_MS = 400;             // wobble duration once the flyer has landed
var FLIP_MS = 340;                   // capture flip (coin spin) duration
var WIN_SPIN_MS = 1400;              // win celebration: winning discs' 360° spin

/* ---------- hover proximity lean ----------
   On a fine pointer (mouse/trackpad), the discs of the side to move lean a
   few pixels toward the cursor and elongate along that axis when it comes
   close, like pieces reacting to a hand hovering above them. Purely
   decorative: touch pointers and prefers-reduced-motion get nothing, and
   game state is never touched. The effect is carried by --hx/--hy (lean),
   --ha (cursor angle) and --hs (stretch) custom properties set on the cell,
   so the per-move re-render (which rebuilds the disc spans) never wipes it. */

var last_pointer = null;       // last board pointermove, client coords {x, y}
var hover_raf = 0;             // pending requestAnimationFrame id

function hover_capable() {
    return typeof window !== 'undefined' && window.matchMedia &&
        window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function clear_hover_shifts() {
    for (var i = 0; i < cell_buttons.length; i++) {
        cell_buttons[i].style.removeProperty('--hx');
        cell_buttons[i].style.removeProperty('--hy');
        cell_buttons[i].style.removeProperty('--ha');
        cell_buttons[i].style.removeProperty('--hs');
    }
}

// Recompute the lean of every movable disc from last_pointer. Runs on a rAF
// after each pointermove, and synchronously at the end of render() so the
// lean survives re-renders and disappears as soon as the turn changes.
function apply_hover_shifts() {
    if (cell_buttons.length !== CELL_COUNT || !last_pointer) {
        return;
    }
    if (!hover_capable()) {
        // reduced motion: drop any lean left over from before
        clear_hover_shifts();
        return;
    }
    var movable = is_human_turn() && !ai_thinking && !state.over;
    for (var i = 0; i < CELL_COUNT; i++) {
        var cell = cell_buttons[i];
        if (!movable || state.board[i] !== state.turn) {
            cell.style.removeProperty('--hx');
            cell.style.removeProperty('--hy');
            cell.style.removeProperty('--ha');
            cell.style.removeProperty('--hs');
            continue;
        }
        var r = cell.getBoundingClientRect();
        var dx = last_pointer.x - (r.left + r.width / 2);
        var dy = last_pointer.y - (r.top + r.height / 2);
        var dist = Math.sqrt(dx * dx + dy * dy);
        var radius = r.width * HOVER_RADIUS_CELLS;
        if (dist <= 0 || dist >= radius) {
            cell.style.removeProperty('--hx');
            cell.style.removeProperty('--hy');
            cell.style.removeProperty('--ha');
            cell.style.removeProperty('--hs');
            continue;
        }
        // lean profile: 0 when the cursor sits on the disc center or at the
        // rim, maximal halfway out — the direction never jitters near the
        // center and the effect fades smoothly at the edge
        var u = dist / radius;
        var lean = 4 * u * (1 - u); // 0..1
        var k = lean * HOVER_MAX_SHIFT * r.width;
        cell.style.setProperty('--hx', (dx / dist * k).toFixed(2) + 'px');
        cell.style.setProperty('--hy', (dy / dist * k).toFixed(2) + 'px');
        // elongation along the cursor axis: the CSS rotates by --ha, scales X
        // by --hs, then rotates back, so the disc stretches toward the cursor
        cell.style.setProperty('--ha', (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1) + 'deg');
        cell.style.setProperty('--hs', (1 + lean * HOVER_MAX_STRETCH).toFixed(4));
    }
}

function on_board_pointermove(e) {
    if (e.pointerType === 'touch' || !hover_capable()) {
        return;
    }
    last_pointer = { x: e.clientX, y: e.clientY };
    if (!hover_raf && typeof requestAnimationFrame === 'function') {
        hover_raf = requestAnimationFrame(function() {
            hover_raf = 0;
            apply_hover_shifts();
        });
    }
}

function on_board_pointerleave() {
    last_pointer = null;
    if (hover_raf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(hover_raf);
        hover_raf = 0;
    }
    clear_hover_shifts();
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

/* ---------- win celebration ----------
   On a win: the board pulses gold twice, every winning disc does a full
   360deg golden spin waving across the board, and sparkles pop over it.
   On a draw: the board pulses and every disc does a small bounce wave. */

// Win celebration spin for one cell: same coin rig as flip_cell (two faces
// + edge plane, so the piece keeps its thickness while edge-on), spun a
// full 360deg. The gold glow is added on top of each face's real jelly shadow
// (read via getComputedStyle) so the shading is never flattened mid-spin.
function spin_cell_coin(cell, player, delay) {
    var old = cell.querySelector(':scope > .disc');
    if (!old || !old.animate) {
        return;
    }
    var base_shadow = getComputedStyle(old).boxShadow;
    var rig = document.createElement('span');
    rig.className = 'flip-rig';
    rig.setAttribute('aria-hidden', 'true');
    var front = document.createElement('span');
    front.className = 'disc flip-face flip-front ' + color_class(player);
    front.textContent = PLAYER_LETTERS[player];
    var back = document.createElement('span');
    back.className = 'disc flip-face flip-back ' + color_class(player);
    back.textContent = PLAYER_LETTERS[player];
    var edge = document.createElement('span');
    edge.className = 'flip-edge ' + color_class(player);
    rig.appendChild(front);
    rig.appendChild(back);
    rig.appendChild(edge);
    cell.innerHTML = '';
    cell.appendChild(rig);
    [front, back].forEach(function(f) {
        f.animate([
            { boxShadow: base_shadow },
            { boxShadow: base_shadow + ', 0 0 18px 5px rgba(255, 193, 7, 0.85)', offset: 0.5 },
            { boxShadow: base_shadow }
        ], { duration: WIN_SPIN_MS, delay: delay, easing: 'ease-in-out' });
    });
    var anim = rig.animate([
        { transform: 'perspective(100px) rotateY(0deg) scale(1)' },
        { transform: 'perspective(100px) rotateY(180deg) scale(1.35)', offset: 0.5 },
        { transform: 'perspective(100px) rotateY(360deg) scale(1)' }
    ], { duration: WIN_SPIN_MS, delay: delay, easing: 'ease-in-out' });
    anim.onfinish = function() {
        if (cell.contains(rig)) {
            cell.innerHTML = '<span class="disc ' + color_class(player) +
                '" aria-hidden="true">' + PLAYER_LETTERS[player] + '</span>';
        }
    };
}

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
    // The celebration starts while the last move's animation may still be in
    // flight (flyer + landing hide, capture flip-rig): settle those cells
    // first — show the landing disc and replace any rig by the plain disc —
    // so every piece is visible and actually spins.
    for (i = 0; i < CELL_COUNT; i++) {
        if (state.board[i] === EMPTY) {
            continue;
        }
        var cell = cell_buttons[i];
        cell.classList.remove('landing');
        var rig = cell.querySelector('.flip-rig');
        if (rig) {
            cell.innerHTML = '<span class="disc ' + color_class(state.board[i]) +
                '" aria-hidden="true">' + PLAYER_LETTERS[state.board[i]] + '</span>';
        }
    }
    if (state.winner) {
        for (i = 0; i < CELL_COUNT; i++) {
            if (state.board[i] !== state.winner) {
                continue;
            }
            // wave: delay grows with the diagonal (row + col), so the
            // spin sweeps the board corner to corner with no two pieces
            // clumped at a capped delay
            spin_cell_coin(cell_buttons[i], state.winner, (row_of(i) + col_of(i)) * 55);
        }
        spawn_sparkles(board);
    } else {
        for (i = 0; i < CELL_COUNT; i++) {
            if (state.board[i] === EMPTY) {
                continue;
            }
            disc = cell_buttons[i].querySelector(':scope > .disc');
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
   drawn as a temporary "flyer" disc that translates from the origin cell to
   the destination cell on top of the rendered board; captured discs flip
   color once they have turned. At the 'full' animation level the flight is
   one fluid motion — stretch mid-flight, impact squash, jelly rebound on
   landing; at 'moves' it is the plain translation only. All WAAPI, skipped
   under prefers-reduced-motion. */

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
    // Both variants keep the flyer fully opaque until it reaches the
    // destination — the destination disc is hidden ('landing') until
    // onfinish, so fading the flyer out first would make the piece dissolve
    // and pop back. Landing on an identical disc and swapping at onfinish
    // is seamless. Start scale: jump = the origin is already empty in the
    // re-render; clone = the origin disc stays, the flyer is the new piece.
    var start = move.jump ?
        'translate(0px, 0px) scale(0.85)' :
        'translate(0px, 0px) scale(0.6)';
    // one fluid motion — whoosh stretch along the direction of travel
    // mid-flight (JELLY_WHOOSH_*), then the impact pose as the final frame
    // (JELLY_IMPACT_*), the exact pose jelly_land starts from, so the swap at
    // landing is seamless.
    var a = Math.atan2(dy, dx) * 180 / Math.PI;
    var rot = 'rotate(' + a.toFixed(1) + 'deg) ';
    var back = ' rotate(' + (-a).toFixed(1) + 'deg)';
    var keyframes = [
        { transform: start, opacity: 1 },
        { transform: 'translate(' + (dx * JELLY_WHOOSH_AT).toFixed(1) + 'px, ' + (dy * JELLY_WHOOSH_AT).toFixed(1) + 'px) ' +
            rot + 'scale(' + JELLY_WHOOSH_ALONG + ', ' + JELLY_WHOOSH_ACROSS + ')' + back,
            opacity: 1, offset: JELLY_WHOOSH_AT },
        { transform: 'translate(' + dx + 'px, ' + dy + 'px) ' +
            rot + 'scale(' + JELLY_IMPACT_ALONG + ', ' + JELLY_IMPACT_ACROSS + ')' + back, opacity: 1 }
    ];
    var anim = f.animate(keyframes, {
        duration: JELLY_FLIGHT_MS,
        easing: JELLY_FLIGHT_EASE
    });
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
    // the coin's edge, visible while the rig is near edge-on
    var edge = document.createElement('span');
    edge.className = 'flip-edge ' + color_class(to_player);
    rig.appendChild(front);
    rig.appendChild(back);
    rig.appendChild(edge);
    cell.innerHTML = '';
    cell.appendChild(rig);
    var anim = rig.animate([
        { transform: 'perspective(100px) rotateY(0deg)' },
        { transform: 'perspective(100px) rotateY(180deg)' }
    ], { duration: FLIP_MS, delay: delay, easing: 'ease-in-out' });
    anim.onfinish = function() {
        // a newer render may already have replaced the rig: leave the cell alone then
        if (cell.contains(rig)) {
            cell.innerHTML = '<span class="disc ' + color_class(to_player) + '" aria-hidden="true">' +
                PLAYER_LETTERS[to_player] + '</span>';
        }
    };
}

/* Jelly landing ('full' animation level only): when a move's flyer lands,
   the destination disc rebounds with a quick elastic wobble along the
   direction of travel, like a jelly piece hitting the board. Its first
   keyframe is the flyer's final impact pose (spawn_flyer ends squashed in
   'full' mode), so the wobble continues the flight seamlessly instead of
   starting abruptly. Human and AI moves both go through animate_move. The
   squash axis is the move's direction: rotate so the local Y axis points
   along it, scale, rotate back. */
function jelly_land(cell, move) {
    var disc = cell.querySelector('.disc');
    if (!disc || typeof disc.animate !== 'function') {
        return;
    }
    var from = cell_buttons[move.from].getBoundingClientRect();
    var to = cell.getBoundingClientRect();
    var dx = (to.left + to.width / 2) - (from.left + from.width / 2);
    var dy = (to.top + to.height / 2) - (from.top + from.height / 2);
    var a = Math.atan2(dy, dx) * 180 / Math.PI;
    var rot = 'rotate(' + a.toFixed(1) + 'deg) ';
    var back = ' rotate(' + (-a).toFixed(1) + 'deg)';
    // keyframes from the tunables: impact pose (= the flyer's last frame),
    // then the JELLY_WOBBLE rebound, then rest
    var kfs = [{
        transform: rot + 'scale(' + JELLY_IMPACT_ALONG + ', ' + JELLY_IMPACT_ACROSS + ')' + back
    }];
    for (var w = 0; w < JELLY_WOBBLE.length; w++) {
        kfs.push({
            transform: rot + 'scale(' + JELLY_WOBBLE[w][0] + ', ' + JELLY_WOBBLE[w][1] + ')' + back,
            offset: JELLY_WOBBLE[w][2]
        });
    }
    kfs.push({ transform: rot + 'scale(1, 1)' + back });
    disc.animate(kfs, { duration: JELLY_LAND_MS, easing: 'ease-out' });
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
        jelly_land(dest_cell, move);
    });
    var cells = state.last_captured_cells || [];
    for (var k = 0; k < cells.length; k++) {
        flip_cell(cell_buttons[cells[k]], other(mover), mover, 140 + k * 60);
    }
}

/* ---------- AI search trace (near-real-time visualization) ----------
   While the AI thinks, the search (in the worker, or the sliced sync
   fallback) streams progress events through the ctx.report hook: this UI
   merges them into `ai_trace` and re-renders the panel on a rAF (events
   can arrive much faster than frames). On the board, two outline colors
   follow the root scan: violet = the move currently being evaluated, gold =
   the best move found so far (gold marks the valuable one). Purely
   cosmetic: the events never influence the search, and they are dropped
   when their game_id is stale. */

var ai_trace_on = false; // "Recherche IA" toggle, off by default, persisted in localStorage
try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('ataxx-ai-trace') === '1') {
        ai_trace_on = true;
    }
} catch (err) { /* storage unavailable (private mode): keep the default */ }

var ai_trace = null; // merged progress of the latest search (null = none yet)
var trace_raf = 0;   // pending requestAnimationFrame id
var trace_marks = { cur: [-1, -1], best: [-1, -1] }; // highlighted cell indexes
var TRACE_LOG_MAX = 8;  // rows kept in the per-depth log
var TRACE_EVAL_SCALE = 120; // eval score mapping to half of the eval bar (and sparkline)
// Relative score over the whole game: one point per applied move plus the
// initial position, from Rouge's perspective. evaluate_on is zero-sum
// (verified: eval(RED) + eval(BLUE) === 0), so the sign alone says who has
// the advantage globally.
var game_score_hist = [];

function trace_notation(from, to) {
    if (from < 0 || to < 0) {
        return '—';
    }
    var n = cell_name(from) + '-' + cell_name(to);
    if (state && state.board) {
        var caps = captures_on(state.board, to, other(state.turn));
        if (caps > 0) {
            n += 'x' + caps;
        }
    }
    return n;
}

function trace_score_text(score) {
    if (typeof score !== 'number') {
        return '';
    }
    if (Math.abs(score) >= WIN_SCORE) {
        return score > 0 ? '+mat' : '-mat';
    }
    return (score > 0 ? '+' : '') + Math.round(score);
}

function trace_fmt_nodes(n) {
    return Math.round(n).toLocaleString('fr-FR');
}

function trace_fmt_time(ms) {
    if (ms >= 1000) {
        return (ms / 1000).toFixed(2).replace('.', ',') + ' s';
    }
    return Math.round(ms) + ' ms';
}

function on_ai_progress(info, gid) {
    if (typeof document === 'undefined' || !info || !state || gid !== state.game_id) {
        return; // stale event from a previous game
    }
    if (!ai_trace || ai_trace.gid !== gid || info.type === 'start') {
        ai_trace = {
            gid: gid, log: [], done_depth: 0, cur_depth: 0, nodes: 0, ms: 0,
            root_index: -1, root_count: 0,
            cur_from: -1, cur_to: -1, cur_score: null,
            best_from: -1, best_to: -1, best_score: null, best_all: null,
            pv: null, eval: null
        };
    }
    var t = ai_trace;
    if (typeof info.nodes === 'number') {
        t.nodes = info.nodes;
    }
    if (typeof info.ms === 'number') {
        t.ms = info.ms;
    }
    if (info.type === 'root') {
        t.cur_depth = info.depth;
        t.root_index = info.index;
        t.root_count = info.count;
        t.cur_from = info.from;
        t.cur_to = info.to;
        t.cur_score = info.score;
        t.best_from = info.best_from;
        t.best_to = info.best_to;
        t.best_score = info.best_score;
    } else if (info.type === 'depth' || info.type === 'done') {
        if (info.depth) {
            t.cur_depth = info.depth;
            t.done_depth = info.depth;
        }
        if (typeof info.from === 'number') {
            t.best_from = info.from;
            t.best_to = info.to;
            t.best_score = info.score;
        }
        if (info.type === 'depth') {
            t.log.unshift({
                depth: info.depth, from: info.from, to: info.to,
                score: info.score, nodes: info.nodes, ms: info.ms
            });
            if (t.log.length > TRACE_LOG_MAX) {
                t.log.pop();
            }
        }
    } else if (info.type === 'nodes' && info.depth) {
        t.cur_depth = info.depth;
    }
    if (info.pv) {
        t.pv = info.pv; // principal variation of the best move so far
    }
    if (info.eval) {
        t.eval = info.eval; // eval-terms breakdown of the position after it
    }
    if (info.best_all) {
        t.best_all = info.best_all; // the whole tied best set (done: the move played)
    }
    schedule_trace_render();
}

function schedule_trace_render() {
    if (!trace_raf && typeof requestAnimationFrame === 'function') {
        trace_raf = requestAnimationFrame(function() {
            trace_raf = 0;
            render_ai_trace();
        });
    }
}

// Move the violet (cur) / gold (best) outlines to the given cell indexes.
// The best mark takes a list: several root moves can tie for the best score,
// and all of them are highlighted (the final pick is random among the ties).
function set_trace_mark(kind, cells) {
    var cls = kind === 'cur' ? 'ai-cur' : 'ai-best';
    var prev = trace_marks[kind];
    for (var k = 0; k < prev.length; k++) {
        if (prev[k] >= 0 && cell_buttons[prev[k]]) {
            cell_buttons[prev[k]].classList.remove(cls);
        }
    }
    var next = [];
    for (var j = 0; j < cells.length; j++) {
        if (cells[j] >= 0 && cell_buttons[cells[j]]) {
            cell_buttons[cells[j]].classList.add(cls);
            next.push(cells[j]);
        }
    }
    trace_marks[kind] = next;
}

function clear_trace_marks() {
    set_trace_mark('cur', []);
    set_trace_mark('best', []);
}

function render_ai_trace() {
    if (typeof document === 'undefined') {
        return;
    }
    var panel = document.getElementById('ai-trace');
    if (!panel) {
        return;
    }
    var t = ai_trace;
    document.getElementById('trace-depth').textContent =
        t ? 'prof. ' + (t.done_depth || t.cur_depth || 1) : 'prof. —';
    document.getElementById('trace-nodes').textContent =
        t ? trace_fmt_nodes(t.nodes) + ' nœuds' : '—';
    document.getElementById('trace-time').textContent = t ? trace_fmt_time(t.ms) : '—';
    var speed = t && t.ms > 0 ? t.nodes / t.ms * 1000 : 0;
    document.getElementById('trace-speed').textContent = speed > 0 ? trace_fmt_nodes(speed) + ' n/s' : '';
    var fill = document.getElementById('trace-bar-fill');
    fill.style.width = (t && t.root_count > 0) ?
        Math.min(100, (t.root_index + 1) / t.root_count * 100) + '%' : '0%';
    document.getElementById('trace-current').textContent = t ? trace_notation(t.cur_from, t.cur_to) : '—';
    document.getElementById('trace-current-score').textContent = t ? trace_score_text(t.cur_score) : '';
    document.getElementById('trace-best').textContent = t ? trace_notation(t.best_from, t.best_to) : '—';
    var best_txt = t ? trace_score_text(t.best_score) : '';
    if (t && t.best_all && t.best_all.length > 1) {
        // several moves tie for the best score: the played one is random among them
        best_txt += ' · ' + (t.best_all.length - 1) + ' autre' + (t.best_all.length > 2 ? 's' : '') + ' à égalité';
    }
    document.getElementById('trace-best-score').textContent = best_txt;
    // eval bar: centered on 0 (the AI's perspective), half bar = ±TRACE_EVAL_SCALE, mat = full
    var eval = document.getElementById('trace-eval-fill');
    var sc = t ? t.best_score : null;
    if (typeof sc === 'number') {
        var half = Math.abs(sc) >= WIN_SCORE ? 1 : Math.min(1, Math.abs(sc) / TRACE_EVAL_SCALE);
        eval.style.width = (half * 50) + '%';
        eval.style.left = sc >= 0 ? '50%' : (50 - half * 50) + '%';
        eval.classList.toggle('pos', sc >= 0);
        eval.classList.toggle('neg', sc < 0);
    } else {
        eval.style.width = '0%';
        eval.classList.remove('pos', 'neg');
    }
    // PV line of the best move so far (plain notation: capture counts would
    // need each ply's own board, not the current one)
    var pv_el = document.getElementById('trace-pv');
    if (t && t.pv && t.pv.length) {
        var parts = [];
        for (var p = 0; p < t.pv.length && p < 10; p++) {
            parts.push(cell_name(t.pv[p].from) + '-' + cell_name(t.pv[p].to));
        }
        pv_el.textContent = parts.join(' → ') + (t.pv.length > 10 ? ' …' : '');
    } else {
        pv_el.textContent = '—';
    }
    // eval-terms breakdown of the position after the best move: why the score
    var terms_el = document.getElementById('trace-eval-terms');
    terms_el.innerHTML = '';
    if (t && t.eval) {
        var order = ['piece', 'mob', 'hang', 'corner', 'edge', 'pot'];
        var labels = { piece: 'pièces', mob: 'mobilité', hang: 'suspendus', corner: 'coins', edge: 'bords', pot: 'potentiel' };
        for (var q = 0; q < order.length; q++) {
            var key = order[q];
            var v = Math.round(t.eval[key]);
            var chip = document.createElement('span');
            chip.className = 'term';
            var name = document.createElement('span');
            name.className = 'term-name';
            name.textContent = labels[key];
            var val = document.createElement('span');
            val.className = 'term-val ' + (v >= 0 ? 'pos' : 'neg');
            val.textContent = (v > 0 ? '+' : '') + v;
            chip.appendChild(name);
            chip.appendChild(val);
            terms_el.appendChild(chip);
        }
    }
    // sparkline of the relative score over the whole game: one point per
    // applied move, from Rouge's perspective (up = Rouge advantage, mid line
    // = 0). Clamped to ±TRACE_EVAL_SCALE so a mate sits on the edge, like the
    // eval bar. The last point is the current position.
    var spark = document.getElementById('trace-spark-line');
    var hist = game_score_hist;
    if (hist.length) {
        var n = hist.length;
        var pts = [];
        for (var s2 = 0; s2 < n; s2++) {
            var sc2 = hist[s2].score;
            if (typeof sc2 !== 'number') {
                continue;
            }
            var cl = Math.max(-1, Math.min(1, sc2 / TRACE_EVAL_SCALE));
            var x = n > 1 ? s2 / (n - 1) * 100 : 50;
            var y = 12 - cl * 10; // up = Rouge advantage
            pts.push(x.toFixed(1) + ',' + y.toFixed(1));
        }
        spark.setAttribute('points', pts.join(' '));
    } else {
        spark.setAttribute('points', '');
    }
    var log = document.getElementById('trace-log');
    log.innerHTML = '';
    if (t) {
        for (var i = 0; i < t.log.length; i++) {
            var e = t.log[i];
            var li = document.createElement('li');
            li.textContent = 'prof. ' + e.depth + ' — ' + trace_notation(e.from, e.to) + ' — ' +
                trace_score_text(e.score) + ' — ' + trace_fmt_nodes(e.nodes) + ' nœuds, ' + trace_fmt_time(e.ms);
            log.appendChild(li);
        }
    }
    // board highlights only make sense while a search is in flight
    if (t && ai_trace_on && ai_thinking) {
        set_trace_mark('cur', [t.cur_from, t.cur_to]);
        var best_cells = [t.best_from, t.best_to];
        if (t.best_all) {
            best_cells = [];
            for (var b = 0; b < t.best_all.length; b++) {
                best_cells.push(t.best_all[b].from, t.best_all[b].to);
            }
        }
        set_trace_mark('best', best_cells);
    } else {
        clear_trace_marks();
    }
}

function reset_ai_trace() {
    ai_trace = null;
    clear_trace_marks();
    // seed the game sparkline with the initial position
    game_score_hist = state ? [{ ply: state.move_count, score: evaluate_on(state.board, RED) }] : [];
    render_ai_trace();
}

// Eval-terms breakdown of the position after `move` (for the fallback path,
// which synthesizes its own depth/done events instead of ai_choose_move's).
function trace_eval_after(board, turn, move) {
    var child = board.slice();
    apply_on(child, move);
    return eval_terms(child, turn);
}

function on_toggle_trace() {
    ai_trace_on = !ai_trace_on;
    try {
        localStorage.setItem('ataxx-ai-trace', ai_trace_on ? '1' : '0');
    } catch (err) { /* storage unavailable: the toggle just won't persist */ }
    tap_feedback();
    render();
}

/* ---------- AI turn ----------
   The search (ataxx-ai.js) runs in a Web Worker (ataxx-ai-worker.js) so
   even the hardest level never blocks the page; while it thinks, the status
   line says so. Without Worker support (e.g. file:// in some browsers) it
   falls back to a sliced synchronous search. Stale replies are dropped via
   game_id, and the move still goes through apply_move, so legality never
   depends on the AI. */

var ai_worker = null; // Worker instance, or false when unavailable
var ai_pending = null; // { gid } while a worker reply is in flight

// Workers are blocked on file:// in some browsers: never create one there.
// If one fails anyway (async error event, not a throw), fall back to the
// synchronous search so the game never hangs.
function get_ai_worker() {
    if (ai_worker === null && typeof Worker !== 'undefined' &&
        (typeof location === 'undefined' || location.protocol !== 'file:')) {
        try {
            ai_worker = new Worker('ataxx-ai-worker.js');
            ai_worker.addEventListener('error', function() {
                ai_worker = false;
                if (settings.log_moves && typeof console !== 'undefined' && console.log) {
                    console.log('[ataxx] le worker a levé une erreur, repli synchrone');
                }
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
// depth per macrotask so the page keeps painting between depths. The
// transposition table is shared by all slices, and a depth that outgrows
// its slice is retried with the whole remaining budget (like the worker's
// single deadline), so the reached depth matches the worker's.
var AI_SLICE_MS = 120; // min slice: keeps the UI breathing between depths

function fallback_sync_ai(gid) {
    if (!ai_thinking || !state || state.game_id !== gid) {
        return;
    }
    if (settings.log_moves && typeof console !== 'undefined' && console.log) {
        console.log('[ataxx] repli synchrone sur le thread principal (pas de worker)');
    }
    var level = AI_LEVELS[settings.difficulty] || AI_LEVELS.normal;
    var t_start = Date.now();
    var deadline = t_start + level.budget_ms;
    var tt = level.tt ? new Map() : null; // one table shared by all slices, like the worker's single ctx
    var best = null;
    var depth = 1;
    var last_ms = 0;
    var last_aborted = false;
    var nodes_total = 0; // ctx restarts per slice: accumulate for the trace
    if (ai_trace_on) {
        on_ai_progress({ type: 'start', difficulty: settings.difficulty,
            max_depth: level.max_depth, budget_ms: level.budget_ms }, gid);
    }
    function step() {
        if (!ai_thinking || !state || state.game_id !== gid) {
            return; // a new game started meanwhile
        }
        var remaining = deadline - Date.now();
        if (remaining <= 0 && best) {
            var m0 = best.moves[Math.floor(Math.random() * best.moves.length)];
            if (ai_trace_on) {
                on_ai_progress({ type: 'done', depth: depth - 1, score: best.score,
                    from: m0.from, to: m0.to,
                    best_all: [{ from: m0.from, to: m0.to }],
                    pv: pv_with_root(state.board, state.turn, depth - 1, tt, m0),
                    eval: trace_eval_after(state.board, state.turn, m0),
                    nodes: nodes_total, ms: Date.now() - t_start }, gid);
            }
            finish_ai_move(m0.from, m0.to, gid);
            return;
        }
        // adaptive slice: the next depth costs roughly 8x the previous one
        // (branching), so grow the slice accordingly, capped by the whole
        // level budget — a deep iteration can then finish in one slice,
        // exactly like in the worker. If the previous slice aborted, give
        // this depth all the remaining time instead of stopping early.
        var slice = last_aborted && remaining > 0
            ? remaining
            : Math.min(Math.max(AI_SLICE_MS, last_ms * 8), level.budget_ms, Math.max(remaining, AI_SLICE_MS));
        var t0 = Date.now();
        var ctx = new_search_ctx(slice);
        ctx.tt = tt;
        ctx.jump_cut = !!level.jump_cut;
        ctx.margin = level.margin || 0;
        // same live-search events as the worker path (root moves + node ticks)
        ctx.report = ai_trace_on ? function(info) { on_ai_progress(info, gid); } : null;
        var res = ai_root_moves(state.board, state.turn, depth, ctx);
        last_ms = Date.now() - t0;
        last_aborted = !res;
        nodes_total += ctx.nodes;
        if (res) {
            best = res; // depth 1 always completes, so best is set from step 1
            if (ai_trace_on) {
                on_ai_progress({ type: 'depth', depth: depth, score: res.score,
                    from: res.moves[0].from, to: res.moves[0].to,
                    best_all: res.moves.map(function(mv) { return { from: mv.from, to: mv.to }; }),
                    pv: pv_with_root(state.board, state.turn, depth, tt, res.moves[0]),
                    eval: trace_eval_after(state.board, state.turn, res.moves[0]),
                    nodes: nodes_total, ms: Date.now() - t_start }, gid);
            }
            depth++;
        }
        if ((!res && remaining <= 0) || depth >= level.max_depth || Date.now() >= deadline ||
            (best && Math.abs(best.score) >= WIN_SCORE)) {
            var move = best.moves[Math.floor(Math.random() * best.moves.length)];
            if (ai_trace_on) {
                on_ai_progress({ type: 'done', depth: depth - 1, score: best.score,
                    from: move.from, to: move.to,
                    best_all: [{ from: move.from, to: move.to }],
                    pv: pv_with_root(state.board, state.turn, depth - 1, tt, move),
                    eval: trace_eval_after(state.board, state.turn, move),
                    nodes: nodes_total, ms: Date.now() - t_start }, gid);
            }
            finish_ai_move(move.from, move.to, gid);
            return;
        }
        setTimeout(step, 0); // yield to the UI between depths
    }
    step();
}

function finish_ai_move(from, to, gid) {
    if (!ai_thinking || !state || state.game_id !== gid) {
        return; // already finished (e.g. late worker reply after the fallback), or new game
    }
    ai_thinking = false;
    clear_trace_marks(); // the search highlights make way for the real move animation
    var move = null;
    if (from >= 0 && to >= 0 && apply_move(from, to)) {
        move = state.last_move;
        var msg = 'L\u2019IA joue ' + move_description(move) + '.';
        if (state.last_captured > 0) {
            msg += ' ' + state.last_captured + (state.last_captured > 1 ? ' pions captur\u00e9s.' : ' pion captur\u00e9.');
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
    set_status('L\u2019IA r\u00e9fl\u00e9chit\u2026');
    render();
    var gid = state.game_id;
    var worker = get_ai_worker();
    setTimeout(function() {
        if (!state || state.game_id !== gid) {
            return; // a new game started meanwhile
        }
        if (worker) {
            ai_pending = { gid: gid };
            var safety = null; // timer id of the sync-fallback safety net
            var onmsg = function(ev) {
                var d = ev.data || {};
                if (d.game_id !== gid) {
                    return;
                }
                if (d.type === 'progress') {
                    on_ai_progress(d.info, d.game_id); // live search events, not a move
                    return;
                }
                clearTimeout(safety); // the worker answered: cancel the fallback
                if (settings.log_moves && typeof console !== 'undefined' && console.log) {
                    console.log('[ataxx] coup reçu du worker');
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
                difficulty: settings.difficulty,
                trace: ai_trace_on // stream the search progress for the live panel
            });
            // safety net: a worker that silently never answers must not
            // freeze the game — after the budget plus slack, search sync
            var budget = (AI_LEVELS[settings.difficulty] || AI_LEVELS.normal).budget_ms;
            safety = setTimeout(function() {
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
    var diff_radio = document.querySelector('input[name="game-difficulty"]:checked');
    var diff = diff_radio ? diff_radio.value : 'normal';
    settings.difficulty = AI_LEVELS[diff] !== undefined ? diff : 'normal';
    var pat_radio = document.querySelector('input[name="game-pattern"]:checked');
    var pat = pat_radio ? pat_radio.value : 'none';
    settings.pattern = BOARD_PATTERNS[pat] ? pat : 'none';
    close_new_game_modal();
    selected = null;
    ai_thinking = false;
    new_game();
    reset_ai_trace();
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
    document.getElementById('btn-trace').addEventListener('click', on_toggle_trace);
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
    // console helper to study a game: re-print and return the full move log
    window.ataxx_log = function() {
        var s = game_log().join('\n');
        console.log(s);
        return s;
    };
    new_game();
    reset_ai_trace();
    set_status('À ' + player_label(state.turn).toLowerCase() + ' de jouer.');
    render();
}
