/* rummikub-modal.mjs — shared modal lifecycle (open/close, focus trapping
   and restoration, Escape and backdrop handling) plus the new-game dialog
   and the release-notes dialog. Uses settings and UI state from the other
   files at call time. */

import { settings } from './rummikub-rules.mjs';
import { new_game, set_defer_normalize } from './rummikub-engine.mjs';
import { AI_LEVELS } from './rummikub-ai.mjs';
import { animate_initial_deal } from './rummikub-anim.mjs';
import { load_last_version_seen, save_last_version_seen } from './rummikub-version.mjs';
import { RELEASE_NOTES, filter_release_notes } from './rummikub-release-notes.mjs';
import { dump_state } from './rummikub-dump.mjs';
import {
    render, set_status, set_hint, set_auto_playing, set_ai_view,
    set_tile_elements, set_tile_by_id, set_last_history_length, update_notes_link
} from './rummikub-ui.mjs';

// The AI options (opponent count, difficulty) only make sense in vs-IA mode
export function update_ai_options_visibility() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    document.getElementById('ai-options').classList.toggle('hidden', !mode || mode.value !== 'ai');
}

/* ---------- Shared modal lifecycle ---------- */

// Overlay ids, topmost first: the release-notes dialog wins if both are
// somehow open (they are mutually exclusive in practice — an overlay covers
// the page and the focus trap keeps keyboard users inside it).
var MODAL_OVERLAY_IDS = ['release-notes-modal', 'bug-report-modal', 'new-game-modal'];

// The currently open modal overlay, or null. Read from the DOM so it cannot
// drift from the visible state.
export function open_modal_overlay() {
    for (var i = 0; i < MODAL_OVERLAY_IDS.length; i++) {
        var overlay = document.getElementById(MODAL_OVERLAY_IDS[i]);
        if (overlay && !overlay.classList.contains('hidden')) {
            return overlay;
        }
    }
    return null;
}

export function any_modal_open() {
    return open_modal_overlay() !== null;
}

// True when the element or one of its ancestors carries the .hidden utility
// class (display: none) — such an element cannot hold keyboard focus.
export function is_hidden(el) {
    var node = el;
    while (node) {
        if (node.classList && node.classList.contains('hidden')) {
            return true;
        }
        node = node.parentElement;
    }
    return false;
}

// Focusable elements inside an overlay: controls plus explicitly focusable
// regions ([tabindex="0"], e.g. the scrollable release-notes content), minus
// disabled and hidden ones.
export function modal_focusables(overlay) {
    var els = overlay.querySelectorAll('button, input, select, a[href], [tabindex="0"]');
    var items = [];
    for (var i = 0; i < els.length; i++) {
        if (!els[i].disabled && !is_hidden(els[i])) {
            items.push(els[i]);
        }
    }
    return items;
}

// The element that had focus before the open modal, so close restores it.
export var modal_last_focus = null;

// Show an overlay and move focus into it. `focus_target` defaults to the
// .modal card (tabindex=-1); the release-notes dialog passes its scrollable
// content instead so keyboard users can scroll long notes immediately.
// The body gets .modal-open, which locks the page scroll (see rummikub.css)
// so the content behind the overlay cannot be scrolled while it is open.
export function open_modal(overlay, focus_target) {
    modal_last_focus = document.activeElement;
    overlay.classList.remove('hidden');
    document.body.classList.add('modal-open');
    (focus_target || overlay.querySelector('.modal')).focus();
}

// Hide an overlay and hand focus back to the control that opened it. When
// that control is gone or hidden (e.g. the Nouveautés button once the notes
// have been seen), fall back to the main content so focus never stays
// inside a hidden dialog. The scroll lock is lifted only once no overlay
// remains open.
export function close_modal(overlay) {
    overlay.classList.add('hidden');
    if (!open_modal_overlay()) {
        document.body.classList.remove('modal-open');
    }
    var target = modal_last_focus;
    modal_last_focus = null;
    if (target && target !== document.body && document.contains(target) && !is_hidden(target)) {
        target.focus();
        return;
    }
    var fallback = document.getElementById('main-content');
    if (fallback && typeof fallback.focus === 'function') {
        fallback.focus();
    }
}

// Close the open modal through its own wrapper, so modal-specific close
// behavior (e.g. hiding the Nouveautés opener) always runs.
function close_active_modal(overlay) {
    if (overlay.id === 'release-notes-modal') {
        close_release_notes_modal();
    } else if (overlay.id === 'bug-report-modal') {
        close_bug_report_modal();
    } else {
        close_new_game_modal();
    }
}

// Shared keyboard handler for every modal, registered in the capture phase
// so it runs before the guided tour's bubble-phase Escape listener whatever
// the script load order: while a modal is open it owns Escape (consuming the
// event so the tour never closes underneath the dialog) and traps Tab.
export function on_modal_keydown(event) {
    var overlay = open_modal_overlay();
    if (!overlay) {
        return;
    }
    if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close_active_modal(overlay);
        return;
    }
    if (event.key !== 'Tab') {
        return;
    }
    var items = modal_focusables(overlay);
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
}

// Clicking the dimmed backdrop (the overlay itself, not the card) closes.
function wire_backdrop(id, close_fn) {
    document.getElementById(id).addEventListener('click', function(event) {
        if (event.target === this) {
            close_fn();
        }
    });
}

if (typeof document !== 'undefined' && !globalThis.__RUMMIKUB_NO_BOOT__) {
    document.addEventListener('keydown', on_modal_keydown, true);
    wire_backdrop('new-game-modal', close_new_game_modal);
    wire_backdrop('release-notes-modal', close_release_notes_modal);
    wire_backdrop('bug-report-modal', close_bug_report_modal);
}

/* ---------- New-game modal ---------- */

export function open_new_game_modal() {
    document.getElementById('opt-hint').checked = settings.allow_hint;
    document.getElementById('opt-auto').checked = settings.allow_auto;
    document.getElementById('opt-jokers').checked = settings.include_jokers;
    document.getElementById('opt-opponents').value = String(settings.ai_opponents);
    document.getElementById('opt-difficulty').value = settings.ai_difficulty;
    var mode = document.querySelector('input[name="game-mode"][value="' + settings.mode + '"]');
    if (mode) {
        mode.checked = true;
    }
    update_ai_options_visibility();
    open_modal(document.getElementById('new-game-modal'));
}

export function close_new_game_modal() {
    close_modal(document.getElementById('new-game-modal'));
}

export function on_start_new_game() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    settings.mode = mode ? mode.value : 'training';
    settings.allow_hint = document.getElementById('opt-hint').checked;
    settings.allow_auto = document.getElementById('opt-auto').checked;
    settings.include_jokers = document.getElementById('opt-jokers').checked;
    var n = parseInt(document.getElementById('opt-opponents').value, 10);
    settings.ai_opponents = isNaN(n) ? 1 : Math.min(3, Math.max(1, n));
    var diff = document.getElementById('opt-difficulty').value;
    settings.ai_difficulty = AI_LEVELS[diff] ? diff : 'normal';
    close_new_game_modal();
    set_hint(null);
    set_auto_playing(false); // abandon any AI turn still running
    set_defer_normalize(false); // a new game never inherits the autoplay flag
    set_ai_view(null);
    // drop the previous game's DOM references and per-game render state
    set_tile_elements({});
    set_tile_by_id({});
    set_last_history_length(0);
    set_status(settings.mode === 'ai' ? 'À vous de jouer.' : null, '');
    new_game();
    render();
    animate_initial_deal();
}

/* ---------- Release notes modal ---------- */

// Build the release-notes DOM from already-filtered entries: one block per
// entry, a colored version heading followed by its bullet list. Entries whose
// version appears in `fresh_versions` (newer than the seen marker on this
// device) get a "Nouveau" badge next to the version number; the badge reads
// as plain text in the heading for screen readers. Filtering and seen-version
// bookkeeping stay with the caller.
export function build_release_notes_content(shown, fresh_versions) {
    var content = document.getElementById('release-notes-content');
    content.textContent = '';
    for (var i = 0; i < shown.length; i++) {
        var entry = shown[i];
        var section = document.createElement('section');
        section.className = 'release-notes-entry';
        var heading = document.createElement('h3');
        heading.className = 'release-notes-version';
        var fresh = fresh_versions && fresh_versions.indexOf(entry.version) !== -1;
        // trailing space before the badge: without it the accessible name
        // reads « v14Nouveau » as one word (a CSS margin only fixes visuals)
        heading.textContent = fresh ? entry.version + ' ' : entry.version;
        if (fresh) {
            var badge = document.createElement('span');
            badge.className = 'release-notes-new';
            badge.textContent = 'Nouveau';
            heading.appendChild(badge);
        }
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

// Open the release-notes modal and return the entries shown. The header
// link is a permanent entry point: when nothing is newer, the latest notes
// are shown rather than an empty dialog.
export function open_release_notes_modal() {
    var shown = filter_release_notes(RELEASE_NOTES, load_last_version_seen());
    // Every entry newer than the seen marker is "new" on this device and
    // gets the "Nouveau" badge; capture the set BEFORE recording the marker.
    var fresh = shown.map(function(entry) { return entry.version; });
    if (shown.length > 0) {
        // Genuinely newer entries: record the newest as seen.
        save_last_version_seen(shown[0].version);
    } else if (RELEASE_NOTES.length > 0) {
        // Display-only fallback: never moves the seen marker, so an older
        // tab cannot overwrite a newer tab's recorded version. Nothing is
        // new here, so the fallback entry gets no badge.
        shown = [RELEASE_NOTES[0]];
        fresh = [];
    } else {
        return []; // no release notes at all: nothing to show
    }
    build_release_notes_content(shown, fresh);
    // Focus the scrollable content (tabindex="0") rather than the card, so
    // keyboard users can scroll long notes immediately.
    open_modal(document.getElementById('release-notes-modal'),
        document.getElementById('release-notes-content'));
    return shown;
}

export function close_release_notes_modal() {
    // The news have been consulted: refresh the header button — it recomputes
    // from the seen version recorded at open, so it turns neutral. The button
    // is never hidden, so close_modal can restore focus to it.
    update_notes_link();
    close_modal(document.getElementById('release-notes-modal'));
}

/* ---------- Bug report modal ---------- */

// Open the bug-report dialog with a dump of the current game state, so the
// player can copy it and send it with a bug description. Uses the compact
// rummikub/1 dump format (same as rummikub_dump() in the console).
export function open_bug_report_modal() {
    var text = dump_state();
    var content = document.getElementById('bug-report-content');
    content.textContent = text || 'Aucun état de partie disponible.';
    open_modal(document.getElementById('bug-report-modal'),
        document.getElementById('bug-report-content'));
}

export function close_bug_report_modal() {
    close_modal(document.getElementById('bug-report-modal'));
}

// Copy the dump text to the clipboard. Uses the async Clipboard API with a
// execCommand fallback for older browsers; shows brief feedback on the
// button only when the copy actually succeeded (execCommand reports failure
// by returning false, not by throwing).
// Copy feedback state: the canonical label is captured on the first click
// (while the button still shows its pristine label), and a single shared
// timer is cancelled and rescheduled on each success — capturing the label
// inside the async callback let a second click within the feedback window
// record « Copié ! » as the "original", leaving the button stuck on it.
var copy_feedback_label = null;
var copy_feedback_timer = null;

export function copy_bug_report() {
    var content = document.getElementById('bug-report-content');
    var btn = document.getElementById('btn-copy-bug-report');
    var text = content.textContent;
    if (copy_feedback_label === null) {
        copy_feedback_label = btn.textContent;
    }
    function done() {
        btn.textContent = 'Copié !';
        if (copy_feedback_timer !== null) {
            clearTimeout(copy_feedback_timer);
        }
        copy_feedback_timer = setTimeout(function() {
            btn.textContent = copy_feedback_label;
            copy_feedback_timer = null;
        }, 1500);
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function() { fallback_copy(text, done); });
    } else {
        fallback_copy(text, done);
    }
}

function fallback_copy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try {
        ok = document.execCommand('copy');
    } catch (e) {
        ok = false;
    }
    document.body.removeChild(ta);
    if (ok) {
        done();
    }
}
