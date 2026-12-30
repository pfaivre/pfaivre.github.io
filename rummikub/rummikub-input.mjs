/* rummikub-input.mjs — click input (tile selection, background clicks, the
   action buttons) and drag & drop. Uses UI state declared in rummikub-ui.mjs
   at call time. */

import { COLORS, tile_label } from './rummikub-rules.mjs';
import {
    state, selected, tile_full_label, container_of, move_tiles_to_meld,
    move_tiles_to_rack, create_meld, draw_tile, undo_turn, has_pending_changes,
    push_move_snapshot, undo_last_move
} from './rummikub-engine.mjs';
import { animations_enabled, tap_feedback } from './rummikub-anim.mjs';
import { maybe_run_ai_turns } from './rummikub-auto.mjs';
import {
    is_selected, tile_elements, tile_by_id, auto_playing, tile_color_letter,
    meld_elements, render, set_status, set_hint, set_pending_announcement
} from './rummikub-ui.mjs';

// Click rules:
//  - empty selection: select the tile
//  - tile already selected: deselect it
//  - tile in the rack: add it to the selection (multi-select)
//  - tile on the table: move the current selection just before it
export function on_tile_click(tile) {
    if (auto_playing) {
        return;
    }
    set_hint(null);
    if (suppress_next_click) {
        // the click that follows a drag-and-drop must not act as a click
        suppress_next_click = false;
        return;
    }
    if (state.over) {
        return;
    }
    if (is_selected(tile)) {
        selected.splice(selected.indexOf(tile), 1);
        set_pending_announcement(tile_full_label(tile) + ' désélectionnée.');
    } else if (selected.length === 0) {
        selected.push(tile);
        set_pending_announcement(tile_full_label(tile) + ' sélectionnée.');
    } else if (container_of(tile).zone === 'rack') {
        selected.push(tile);
        set_pending_announcement(tile_full_label(tile) + ' ajoutée à la sélection.');
    } else {
        var c = container_of(tile);
        set_pending_announcement(selected.map(tile_full_label).join(', ') +
            (selected.length > 1 ? ' déplacées avant ' : ' déplacée avant ') +
            tile_full_label(tile) + ' (groupe ' + (c.meld + 1) + ').');
        push_move_snapshot();
        move_tiles_to_meld(selected.slice(), state.table[c.meld], tile);
    }
    tap_feedback();
    render();
}

export function on_rack_background_click() {
    if (selected.length > 0 && !state.over && !auto_playing) {
        set_pending_announcement(selected.map(tile_full_label).join(', ') +
            (selected.length > 1 ? ' remises au rack.' : ' remise au rack.'));
        push_move_snapshot();
        move_tiles_to_rack(selected.slice());
        tap_feedback();
        render();
    }
}

export function on_meld_background_click(meld_index) {
    if (selected.length > 0 && !state.over && !auto_playing) {
        set_pending_announcement(selected.map(tile_full_label).join(', ') +
            (selected.length > 1 ? ' ajoutées' : ' ajoutée') +
            ' à la fin du groupe ' + (meld_index + 1) + '.');
        push_move_snapshot();
        move_tiles_to_meld(selected.slice(), state.table[meld_index], null);
        tap_feedback();
        render();
    }
}

export function on_draw() {
    set_hint(null);
    if (has_pending_changes()) {
        // safety net: the button is disabled in this state, but never draw
        // over unvalidated changes
        set_status('Validez ou annulez le tour en cours avant de piocher.', 'error');
        render();
        return;
    }
    set_status(null);
    // remember where the draw button is, so the drawn tile can fly from
    // there to its place on the rack
    var btn = document.getElementById('btn-draw');
    var from_rect = animations_enabled() && btn ? btn.getBoundingClientRect() : null;
    var history_length = state.history.length;
    draw_tile();
    render();
    if (from_rect && state.history.length > history_length && !state.over && state.rack.length > 0) {
        var drawn = state.rack[state.rack.length - 1];
        var el = tile_elements[drawn.id];
        if (el) {
            var rect = el.getBoundingClientRect();
            var dx = from_rect.left + from_rect.width / 2 - (rect.left + rect.width / 2);
            var dy = from_rect.top + from_rect.height / 2 - (rect.top + rect.height / 2);
            if (dx !== 0 || dy !== 0) {
                el.animate(
                    [{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'translate(0px, 0px)' }],
                    { duration: 350, easing: 'ease-in-out' }
                );
            }
        }
    }
    if (!state.over) {
        maybe_run_ai_turns();
    }
}

export function on_undo() {
    set_hint(null);
    set_status(null);
    undo_turn();
    render();
}

export function on_undo_move() {
    set_hint(null);
    if (undo_last_move()) {
        set_status(null);
    }
    render();
}

export function on_new_meld() {
    set_hint(null);
    if (selected.length > 0 && !state.over) {
        set_pending_announcement(selected.map(tile_full_label).join(', ') +
            ' : nouveau groupe créé sur la table.');
        push_move_snapshot();
        create_meld(selected.slice());
        render();
    }
}

/* ---------- Drag & drop ---------- */

export var drag = null;            // { tiles, startX, startY, active, ghost, target }
export var suppress_next_click = false;
export var DRAG_THRESHOLD_PX = 6;
// gap kept between the fingertip and the bottom of the drag ghost on touch
export var DRAG_GHOST_FINGER_GAP_PX = 40;
export var DRAG_GHOST_VIEWPORT_MARGIN_PX = 8;

export function on_tile_pointer_down(event, tile) {
    if (state.over || auto_playing || event.button !== 0) {
        return;
    }
    // drag the whole selection if the pressed tile is part of it
    drag = {
        tiles: is_selected(tile) ? selected.slice() : [tile],
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        ghost: null,
        target: null
    };
}

export function start_drag_ghost(event) {
    var ghost = document.createElement('div');
    ghost.id = 'drag-ghost';
    // purely visual drag clone: keep it out of the accessibility tree (its
    // ghost tiles would otherwise be announced as extra tiles)
    ghost.setAttribute('aria-hidden', 'true');
    drag.tiles.forEach(function(tile) {
        var g = document.createElement('div');
        g.className = 'tile ghost-tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]);
        g.textContent = tile_label(tile);
        var g_letter = document.createElement('span');
        g_letter.className = 'tile-letter';
        g_letter.setAttribute('aria-hidden', 'true');
        g_letter.textContent = tile_color_letter(tile);
        g.appendChild(g_letter);
        ghost.appendChild(g);
    });
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    move_drag_ghost(event);
    drag.tiles.forEach(function(tile) {
        if (tile_elements[tile.id]) {
            tile_elements[tile.id].classList.add('dragging');
        }
    });
}

export function move_drag_ghost(event) {
    if (event.pointerType === 'mouse') {
        drag.ghost.style.left = (event.clientX + 10) + 'px';
        drag.ghost.style.top = (event.clientY + 10) + 'px';
        return;
    }
    // touch/pen: the finger covers the area around the contact point, so the
    // ghost would sit under it — put it above the finger instead, centered
    // horizontally on the contact point and clamped inside the viewport
    var w = drag.ghost.offsetWidth;
    var h = drag.ghost.offsetHeight;
    var x = Math.max(DRAG_GHOST_VIEWPORT_MARGIN_PX,
        Math.min(event.clientX - w / 2, window.innerWidth - w - DRAG_GHOST_VIEWPORT_MARGIN_PX));
    var y = Math.max(DRAG_GHOST_VIEWPORT_MARGIN_PX,
        event.clientY - DRAG_GHOST_FINGER_GAP_PX - h);
    drag.ghost.style.left = x + 'px';
    drag.ghost.style.top = y + 'px';
}

// Point used to find the drop target: the pointer for a mouse; on touch the
// finger covers the contact point and the ghost floats above it, so target
// what is behind the hovering tiles. The ghost is measured with
// getBoundingClientRect, which shares its coordinate space with
// elementFromPoint and clientX/Y (style left/top can be offset on iOS).
export function drop_point(event) {
    if (event.pointerType !== 'mouse' && drag && drag.ghost) {
        var r = drag.ghost.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: event.clientX, y: event.clientY };
}

// Drop target under the pointer: { type: 'before-tile', tile } |
// { type: 'meld-end', meld } | { type: 'rack' } | { type: 'new-meld' }
export function drop_target_at(x, y) {
    var el = document.elementFromPoint(x, y);
    while (el) {
        if (el.tileId != null && tile_by_id[el.tileId]) {
            var tile = tile_by_id[el.tileId];
            var c = container_of(tile);
            return c.zone === 'table' ?
                { type: 'before-tile', tile: tile, meld: state.table[c.meld] } :
                { type: 'rack' };
        }
        if (el.meldIndex != null) {
            return { type: 'meld-end', meld: state.table[el.meldIndex] };
        }
        if (el.id === 'rack' || el.classList.contains('rack-row')) {
            return { type: 'rack' };
        }
        if (el.classList.contains('table-row') || el.id === 'table') {
            return { type: 'new-meld' };
        }
        el = el.parentElement;
    }
    return null;
}

export function clear_drop_highlights() {
    var els = document.querySelectorAll('.drop-target, .drop-before');
    for (var i = 0; i < els.length; i++) {
        els[i].classList.remove('drop-target');
        els[i].classList.remove('drop-before');
    }
}

export function highlight_drop_target(target) {
    clear_drop_highlights();
    if (!target) {
        return;
    }
    if (target.type === 'before-tile') {
        if (tile_elements[target.tile.id]) {
            tile_elements[target.tile.id].classList.add('drop-before');
        }
        // the whole group holding the tile is highlighted too, so the drop
        // zone reads as a group and not only as an insert bar
        highlight_meld(target.meld);
    } else if (target.type === 'meld-end') {
        highlight_meld(target.meld);
    } else if (target.type === 'rack') {
        document.getElementById('rack').classList.add('drop-target');
    } else if (target.type === 'new-meld') {
        document.getElementById('table').classList.add('drop-target');
    }
}

// Highlight the DOM element of a table meld (array identity, like the engine).
function highlight_meld(meld) {
    for (var k in meld_elements) {
        if (meld_elements[k] && state.table[k] === meld) {
            meld_elements[k].classList.add('drop-target');
            return;
        }
    }
}

export function on_pointer_move(event) {
    if (!drag) {
        return;
    }
    if (!drag.active) {
        if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD_PX &&
            Math.abs(event.clientY - drag.startY) < DRAG_THRESHOLD_PX) {
            return;
        }
        drag.active = true;
        start_drag_ghost(event);
    }
    move_drag_ghost(event);
    var point = drop_point(event);
    drag.target = drop_target_at(point.x, point.y);
    highlight_drop_target(drag.target);
}

export function apply_drop() {
    set_hint(null);
    var target = drag.target;
    if (!target) {
        return;
    }
    if (target.type === 'before-tile') {
        if (drag.tiles.indexOf(target.tile) !== -1) {
            return; // dropped on itself
        }
        push_move_snapshot();
        move_tiles_to_meld(drag.tiles, state.table[container_of(target.tile).meld], target.tile);
    } else if (target.type === 'meld-end') {
        push_move_snapshot();
        move_tiles_to_meld(drag.tiles, target.meld, null);
    } else if (target.type === 'rack') {
        push_move_snapshot();
        move_tiles_to_rack(drag.tiles);
    } else if (target.type === 'new-meld') {
        push_move_snapshot();
        create_meld(drag.tiles);
    }
}

export function cleanup_drag() {
    if (drag.ghost) {
        drag.ghost.remove();
    }
    clear_drop_highlights();
    drag.tiles.forEach(function(tile) {
        if (tile_elements[tile.id]) {
            tile_elements[tile.id].classList.remove('dragging');
        }
    });
}

export function on_pointer_up(event) {
    if (!drag) {
        return;
    }
    if (drag.active) {
        // reposition the ghost at the final pointer position first, so the
        // applied target matches the highlighted one even when pointer-up
        // lands somewhere the last move never reached
        move_drag_ghost(event);
        var point = drop_point(event);
        drag.target = drop_target_at(point.x, point.y);
        apply_drop();
        cleanup_drag();
        suppress_next_click = true;
        // swallow only the click that follows this drag; clear the flag on
        // the next tick so a later real click is never eaten
        setTimeout(function() { suppress_next_click = false; }, 0);
        render();
    }
    drag = null;
}

export function on_pointer_cancel() {
    if (drag && drag.active) {
        cleanup_drag();
        suppress_next_click = true;
        setTimeout(function() { suppress_next_click = false; }, 0);
    }
    drag = null;
}
