/* rummikub-anim.mjs — FLIP tile movements, shake, turn feedback and the win
   celebration. Uses UI state declared in rummikub-ui.mjs at call time. */

import { state } from './rummikub-engine.mjs';
import { meld_elements } from './rummikub-ui.mjs';

export function animations_enabled() {
    return typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' &&
        typeof window !== 'undefined' && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

// Short haptic pulse on button and tile taps. navigator.vibrate is missing on
// desktop browsers and on iOS Safari (it only fires for home-screen web apps
// there), so guard before calling. A click counts as the required user
// gesture.
export function tap_feedback() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(15);
    }
}

// Records the current on-screen position of every tile element
export function capture_tile_positions() {
    var rects = {};
    var tiles = document.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
        rects[tiles[i].tileId] = tiles[i].getBoundingClientRect();
    }
    return rects;
}

// After a re-render, animates each tile from its previous position to its
// new one; tiles that just appeared (e.g. drawn) fade in.
export function animate_tile_movements(old_rects) {
    var tiles = document.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
        var el = tiles[i];
        var old = old_rects[el.tileId];
        if (!old) {
            el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
            continue;
        }
        var rect = el.getBoundingClientRect();
        var dx = old.left - rect.left;
        var dy = old.top - rect.top;
        if (dx !== 0 || dy !== 0) {
            el.animate(
                [{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'translate(0px, 0px)' }],
                { duration: 200, easing: 'ease-out' }
            );
        }
    }
}

// Horizontal shake, used to flag an invalid meld or message
export function shake_element(el) {
    el.animate([
        { transform: 'translateX(0)' },
        { transform: 'translateX(-6px)' },
        { transform: 'translateX(6px)' },
        { transform: 'translateX(-4px)' },
        { transform: 'translateX(4px)' },
        { transform: 'translateX(0)' }
    ], { duration: 300, easing: 'ease-out' });
}

// End-of-turn feedback: on success the table pulses green and the tiles do
// a small wave bounce; on a win the celebration is majestic instead — the
// table pulses twice and every tile does a full golden spin (see
// animate_win_spin). On failure the invalid meld and the status shake.
export function animate_turn_feedback(result) {
    if (!animations_enabled()) {
        return;
    }
    if (result.ok) {
        var table = document.getElementById('table');
        if (result.won) {
            table.animate([
                { boxShadow: '0 0 0 0 rgba(63, 166, 74, 0), 0 0 0 0 rgba(63, 166, 74, 0)' },
                { boxShadow: '0 0 0 5px rgba(63, 166, 74, 1), 0 0 24px 4px rgba(63, 166, 74, 0.55)', offset: 0.25 },
                { boxShadow: '0 0 0 0 rgba(63, 166, 74, 0), 0 0 0 0 rgba(63, 166, 74, 0)', offset: 0.5 },
                { boxShadow: '0 0 0 6px rgba(63, 166, 74, 1), 0 0 30px 6px rgba(63, 166, 74, 0.6)', offset: 0.75 },
                { boxShadow: '0 0 0 0 rgba(63, 166, 74, 0), 0 0 0 0 rgba(63, 166, 74, 0)' }
            ], { duration: 2600, easing: 'ease-in-out' });
            animate_win_spin();
        } else {
            table.animate([
                { boxShadow: '0 0 0 5px rgba(63, 166, 74, 1), 0 0 24px 4px rgba(63, 166, 74, 0.55)' },
                { boxShadow: '0 0 0 0 rgba(63, 166, 74, 0), 0 0 0 0 rgba(63, 166, 74, 0)' }
            ], { duration: 800, easing: 'ease-out' });
            var tiles = document.querySelectorAll('.tile');
            for (var i = 0; i < tiles.length; i++) {
                tiles[i].animate([
                    { transform: 'scale(1)' },
                    { transform: 'scale(1.12)' },
                    { transform: 'scale(1)' }
                ], { duration: 380, delay: i * 12, easing: 'ease-out' });
            }
        }
    } else {
        if (typeof result.meld === 'number' && meld_elements[result.meld]) {
            shake_element(meld_elements[result.meld]);
        }
        shake_element(document.getElementById('status'));
    }
}

// Opening deal: when a fresh game is dealt (boot without a saved game, or
// "Commencer" in the new-game pop-up), the rack tiles fly in one by one from
// the draw button — the same origin as a regular draw — to their slot.
// fill:'backwards' keeps each tile invisible at the button until its turn
// comes, so the deal reads as a real one-by-one draw. A restored game is
// not animated: its tiles are already in play.
export function animate_initial_deal() {
    if (!animations_enabled() || !state || state.over || state.rack.length === 0) {
        return;
    }
    var origin = document.getElementById('btn-draw') || document.getElementById('pool-count');
    var rack_el = document.getElementById('rack');
    if (!origin || !rack_el) {
        return;
    }
    var from = origin.getBoundingClientRect();
    var from_x = from.left + from.width / 2;
    var from_y = from.top + from.height / 2;
    var tiles = rack_el.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
        var rect = tiles[i].getBoundingClientRect();
        var dx = from_x - (rect.left + rect.width / 2);
        var dy = from_y - (rect.top + rect.height / 2);
        tiles[i].animate(
            [
                { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(1.15)', opacity: 0 },
                { transform: 'translate(0px, 0px) scale(1)', opacity: 1 }
            ],
            { duration: 300, delay: 150 + i * 80, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'backwards' }
        );
    }
}

// Win celebration: every tile on the table does a full 360° spin around the
// vertical axis (perspective() in the transform gives the flip its depth),
// peaking at half a turn with a golden glow and a small lift. At 90°/270°
// the tile is edge-on: a thin golden edge line stands in for its thickness.
// The wave runs across the melds (left to right, top to bottom). The delay
// is proportional to the tile's position with no cap, so the wave stays
// visible even on a crowded table (a cap made the last tiles flip together).
// The spin is deliberately slow (1.7 s per tile, 55 ms stagger) so the
// celebration lasts long enough to be enjoyed.
export function animate_win_spin() {
    var tiles = document.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
        tiles[i].animate([
            { transform: 'perspective(700px) rotateY(0deg) scale(1) translateY(0)', boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)' },
            { transform: 'perspective(700px) rotateY(90deg) scale(1.15) translateY(-4px)', boxShadow: '0 0 0 2px rgba(255, 193, 7, 0.9)', offset: 0.25 },
            { transform: 'perspective(700px) rotateY(180deg) scale(1.3) translateY(-6px)', boxShadow: '0 0 18px 4px rgba(255, 193, 7, 0.8)', offset: 0.5 },
            { transform: 'perspective(700px) rotateY(270deg) scale(1.15) translateY(-4px)', boxShadow: '0 0 0 2px rgba(255, 193, 7, 0.9)', offset: 0.75 },
            { transform: 'perspective(700px) rotateY(360deg) scale(1) translateY(0)', boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)' }
        ], { duration: 1700, delay: i * 55, easing: 'ease-in-out' });
    }
}
