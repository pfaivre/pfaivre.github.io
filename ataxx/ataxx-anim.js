/* ataxx-anim.js — all board animation and hover effects: tunables, the
   cursor-proximity lean of the movable discs, the WAAPI flyer / capture-flip /
   jelly-landing move animation, and the golden win celebration with sparkles.
   Depends on ataxx-engine.js (board model) and on UI state; every DOM touch is
   runtime-only, so the file stays loadable headless by the tests. Loaded
   before ataxx-ui.js, whose boot runs last. */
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

