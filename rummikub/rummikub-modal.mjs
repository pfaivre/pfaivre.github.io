/* rummikub-modal.mjs — the new-game pop-up and the release-notes pop-up.
   Uses settings and UI state from the other files at call time. */

import { settings } from './rummikub-rules.mjs';
import { new_game, set_defer_normalize, save_last_version_seen } from './rummikub-engine.mjs';
import { AI_LEVELS } from './rummikub-ai.mjs';
import { animate_initial_deal } from './rummikub-anim.mjs';
import { RUMMIKUB_VERSION, version_number } from './rummikub-version.mjs';
import { RELEASE_NOTES, RELEASE_NOTES_CAP } from './rummikub-release-notes.mjs';
import {
    render, set_status, set_hint, set_auto_playing, set_ai_view,
    set_tile_elements, set_tile_by_id, set_last_history_length
} from './rummikub-ui.mjs';

// The AI options (opponent count, difficulty) only make sense in vs-IA mode
export function update_ai_options_visibility() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    document.getElementById('ai-options').classList.toggle('hidden', !mode || mode.value !== 'ai');
}

// The element that had focus before the dialog opened, so close restores it
export var modal_last_focus = null;

export function modal_focusables() {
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
    var overlay = document.getElementById('new-game-modal');
    overlay.classList.remove('hidden');
    modal_last_focus = document.activeElement;
    // move focus into the dialog (the .modal card has tabindex=-1)
    overlay.querySelector('.modal').focus();
}

export function close_new_game_modal() {
    document.getElementById('new-game-modal').classList.add('hidden');
    // hand focus back to the control that opened the dialog
    if (modal_last_focus && modal_last_focus !== document.body &&
        document.contains(modal_last_focus)) {
        modal_last_focus.focus();
    }
    modal_last_focus = null;
}

if (typeof document !== 'undefined' && !globalThis.__RUMMIKUB_NO_BOOT__) {
    // keep Tab focus cycling inside the open dialog
    document.addEventListener('keydown', function(event) {
        if (event.key !== 'Tab') {
            return;
        }
        var overlay = document.getElementById('new-game-modal');
        if (!overlay || overlay.classList.contains('hidden')) {
            overlay = document.getElementById('release-notes-modal');
            if (!overlay || overlay.classList.contains('hidden')) {
                return;
            }
        }
        var els = overlay.querySelectorAll('button, input, select, a[href]');
        var items = [];
        for (var i = 0; i < els.length; i++) {
            if (!els[i].disabled) {
                items.push(els[i]);
            }
        }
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

// The element that had focus before the release-notes dialog opened.
export var release_notes_last_focus = null;

// Build the release-notes content: one block per version newer than
// `seen_version`, newest first, capped at RELEASE_NOTES_CAP entries.
// Returns the entries shown so the caller can record the newest as seen.
export function build_release_notes_content(seen_version) {
    var content = document.getElementById('release-notes-content');
    content.textContent = '';
    var seen_num = version_number(seen_version);
    var shown = [];
    var count = 0;
    for (var i = 0; i < RELEASE_NOTES.length && count < RELEASE_NOTES_CAP; i++) {
        var entry = RELEASE_NOTES[i];
        if (version_number(entry.version) <= seen_num) {
            continue;
        }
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
            // strip the leading '- ' used in the data files
            item.textContent = entry.notes[j].replace(/^- /, '');
            list.appendChild(item);
        }
        section.appendChild(list);
        content.appendChild(section);
        shown.push(entry);
        count++;
    }
    return shown;
}

export function open_release_notes_modal(seen_version) {
    var shown = build_release_notes_content(seen_version);
    var overlay = document.getElementById('release-notes-modal');
    overlay.classList.remove('hidden');
    release_notes_last_focus = document.activeElement;
    overlay.querySelector('.modal').focus();
    // Record the newest version shown as seen, so the link hides next time.
    if (shown.length > 0) {
        save_last_version_seen(shown[0].version);
    } else {
        save_last_version_seen(RUMMIKUB_VERSION);
    }
    return shown;
}

export function close_release_notes_modal() {
    document.getElementById('release-notes-modal').classList.add('hidden');
    if (release_notes_last_focus && release_notes_last_focus !== document.body &&
        document.contains(release_notes_last_focus)) {
        release_notes_last_focus.focus();
    }
    release_notes_last_focus = null;
}
