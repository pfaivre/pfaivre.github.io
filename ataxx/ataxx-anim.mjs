/* ataxx-anim.mjs — all board animation and hover effects: tunables, the
   cursor-proximity lean of the movable discs, the WAAPI flyer / capture-flip /
   jelly-landing move animation, and the golden win celebration with sparkles.
   Depends on ataxx-engine.mjs (board model) and on UI state (ataxx-ui.mjs);
   every DOM touch is runtime-only, so the file stays loadable headless by the
   tests. Loaded before ataxx-ui.mjs, whose boot runs last. */

import {
    fx_hover_capable, make_hover_lean, fx_jelly_land,
    JELLY_FLIGHT_EASE, JELLY_WHOOSH_ALONG, JELLY_WHOOSH_ACROSS, JELLY_WHOOSH_AT,
    JELLY_IMPACT_ALONG, JELLY_IMPACT_ACROSS
} from '../fx.mjs';
import {
    CELL_COUNT, EMPTY, RED, PLAYER_LETTERS, state,
    other, row_of, col_of
} from './ataxx-engine.mjs';
import {
    cell_buttons, ai_thinking, is_human_turn, animations_enabled
} from './ataxx-ui.mjs';

/* ---------- animation tunables ----------
   The shared hover/jelly tunables (HOVER_*, JELLY_*) live in ../fx.mjs, loaded
   before this file; only the ataxx-specific durations stay here. JELLY_FLIGHT_MS
   is per-app (mastermind uses a different flight duration). The impact pose
   (JELLY_IMPACT_ALONG / JELLY_IMPACT_ACROSS) is shared by spawn_flyer's final
   frame and jelly_land's first keyframe, so the landing swap stays seamless. */
export var JELLY_FLIGHT_MS = 260;           // fluid flyer duration ('full' level)
export var FLIP_MS = 340;                   // capture flip (coin spin) duration
export var WIN_SPIN_MS = 1400;              // win celebration: winning discs' 360° spin


/* ---------- hover proximity lean ----------
   The shared hover-lean engine lives in ../fx.mjs (make_hover_lean); here we
   just bind it to the board cells. On a fine pointer, the discs of the side
   to move lean a few pixels toward the cursor and elongate along that axis.
   Purely decorative: touch pointers and prefers-reduced-motion get nothing,
   and game state is never touched. The effect rides on --hx/--hy/--ha/--hs
   custom properties, so the per-move re-render (which rebuilds the disc
   spans) never wipes it. */
export var hover_lean = make_hover_lean({
    elements: function() { return cell_buttons.length === CELL_COUNT ? cell_buttons : []; },
    movable: function(el, i) {
        return is_human_turn() && !ai_thinking && !state.over && state.board[i] === state.turn;
    }
});

export function hover_capable() { return fx_hover_capable(); }
export function clear_hover_shifts() { hover_lean.clear(); }
// Recompute the lean of every movable disc. Runs on a rAF after each
// pointermove, and synchronously at the end of render() so the lean
// survives re-renders and disappears as soon as the turn changes.
export function apply_hover_shifts() { hover_lean.apply(); }
export function on_board_pointermove(e) { hover_lean.on_pointermove(e); }
export function on_board_pointerleave() { hover_lean.on_pointerleave(); }


/* ---------- win celebration ----------
   On a win: the board pulses gold twice, every winning disc does a full
   360deg golden spin waving across the board, and sparkles pop over it.
   On a draw: the board pulses and every disc does a small bounce wave. */

// Win celebration spin for one cell: same coin rig as flip_cell (two faces
// + edge plane, so the piece keeps its thickness while edge-on), spun a
// full 360deg. The gold glow is added on top of each face's real jelly shadow
// (read via getComputedStyle) so the shading is never flattened mid-spin.
export function spin_cell_coin(cell, player, delay) {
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
    var edge = make_flip_edge(cell, player);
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
    // Same rules as flip_cell: uniform transform lists (perspective +
    // rotateY + scale) on every keyframe for clean interpolation, and
    // scale(0.96) on the endpoints to cancel the z=+4px perspective zoom at
    // the rig->disc swap.
    var anim = rig.animate([
        { transform: 'perspective(100px) rotateY(0deg) scale(0.96)' },
        { transform: 'perspective(100px) rotateY(180deg) scale(1.35)', offset: 0.5 },
        { transform: 'perspective(100px) rotateY(360deg) scale(0.96)' }
    ], { duration: WIN_SPIN_MS, delay: delay, easing: 'ease-in-out' });
    anim.onfinish = function() {
        if (cell.contains(rig)) {
            cell.innerHTML = '<span class="disc ' + color_class(player) +
                '" aria-hidden="true">' + PLAYER_LETTERS[player] + '</span>';
        }
    };
}

export function animate_game_over() {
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

export function spawn_sparkle(board, k) {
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

export function spawn_sparkles(board) {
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

export function spawn_flyer(move, player, on_landed) {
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

export function color_class(player) {
    return player === RED ? 'red' : 'blue';
}

export var FLIP_EDGE_STRIPS = 20;      // strips around the coin's rim
export var FLIP_EDGE_THICKNESS = 8;    // px, the coin's thickness along its axis

// The coin's edge: a hollow cylinder around the disc's axis, without its two
// cap faces — N strips placed on a circle of radius R in the disc plane, each
// spanning the 8px thickness along the axis. At rest the wall is edge-on
// (invisible) and the faces cap the ends; mid-flip the near strips render as
// the curved wall and the open ends show the background through. R is read
// from the cell (the rig box is inset 11%), the strip height from the
// circumference. Shared by flip_cell and spin_cell_coin.
export function make_flip_edge(cell, player) {
    var edge = document.createElement('span');
    edge.className = 'flip-edge ' + color_class(player);
    // 6% under the disc radius (the rig box is inset 11% of the cell): the
    // tube wall then sits just inside the rim instead of flush with it
    var R = cell.getBoundingClientRect().width * 0.78 / 2 * 0.94;
    // exact arc per strip plus a half-pixel: edges overlap just enough to
    // hide anti-aliasing seams, not enough to be visible
    var stripH = 2 * Math.PI * R / FLIP_EDGE_STRIPS + 0.5;
    for (var s = 0; s < FLIP_EDGE_STRIPS; s++) {
        var strip = document.createElement('span');
        strip.className = 'flip-edge-strip';
        strip.style.width = FLIP_EDGE_THICKNESS + 'px';
        strip.style.height = stripH + 'px';
        strip.style.marginLeft = (-FLIP_EDGE_THICKNESS / 2) + 'px';
        strip.style.marginTop = (-stripH / 2) + 'px';
        var a = s * 360 / FLIP_EDGE_STRIPS;
        // centred on the rig, then swung onto the radius-R circle around the
        // disc axis: strip width -> thickness (axis), height -> rim tangent
        strip.style.transform = 'rotateZ(' + a + 'deg) translateX(' + R + 'px) rotateY(90deg)';
        edge.appendChild(strip);
    }
    return edge;
}

// Two-sided flip for a converted piece: the cell temporarily holds a rig
// with a front face in the OLD color and a back face (pre-rotated 180deg) in
// the NEW color, both backface-visibility:hidden. Spinning the rig 0->180deg
// shows the old face up to 90deg (edge-on), then the new face — the color
// swap happens while the disc is edge-on, like a real two-sided coin.
// At the end the rig is replaced by the plain disc the render produced.
export function flip_cell(cell, from_player, to_player, delay) {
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
    var edge = make_flip_edge(cell, to_player);
    rig.appendChild(front);
    rig.appendChild(back);
    rig.appendChild(edge);
    cell.innerHTML = '';
    cell.appendChild(rig);
    // All keyframes keep the same transform list (perspective + rotateY +
    // scale) so WAAPI interpolates them component-wise instead of falling
    // back to matrix interpolation, which reverses the rotation mid-flip.
    // The endpoints carry scale(0.96) to cancel the perspective zoom of a
    // face at z=+4px (100/96): the rig then matches the plain disc's size at
    // the swap, instead of shrinking visibly when the animation ends.
    var anim = rig.animate([
        { transform: 'perspective(100px) rotateY(0deg) scale(0.96)' },
        { transform: 'perspective(100px) rotateY(90deg) scale(1)', offset: 0.5 },
        { transform: 'perspective(100px) rotateY(180deg) scale(0.96)' }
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
   direction of travel. Its first keyframe is the flyer's final impact pose,
   so the wobble continues the flight seamlessly. The wobble itself lives in
   ../fx.mjs (fx_jelly_land); here we just resolve the move's rects. */
export function jelly_land(cell, move) {
    fx_jelly_land(cell.querySelector('.disc'),
        cell_buttons[move.from].getBoundingClientRect(), cell.getBoundingClientRect());
}

export function animate_move(move) {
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

