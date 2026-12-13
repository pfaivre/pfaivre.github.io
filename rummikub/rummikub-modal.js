/* rummikub-modal.js — the new-game pop-up. Uses settings and UI state from
   the other files at call time. */

// The AI options (opponent count, difficulty) only make sense in vs-IA mode
function update_ai_options_visibility() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    document.getElementById('ai-options').classList.toggle('hidden', !mode || mode.value !== 'ai');
}

// The element that had focus before the dialog opened, so close restores it
var modal_last_focus = null;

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

function close_new_game_modal() {
    document.getElementById('new-game-modal').classList.add('hidden');
    // hand focus back to the control that opened the dialog
    if (modal_last_focus && modal_last_focus !== document.body &&
        document.contains(modal_last_focus)) {
        modal_last_focus.focus();
    }
    modal_last_focus = null;
}

if (typeof document !== 'undefined') {
    // keep Tab focus cycling inside the open dialog
    document.addEventListener('keydown', function(event) {
        if (event.key !== 'Tab') {
            return;
        }
        var overlay = document.getElementById('new-game-modal');
        if (!overlay || overlay.classList.contains('hidden')) {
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
}

function on_start_new_game() {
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
    hint = null;
    auto_playing = false; // abandon any AI turn still running
    defer_normalize = false; // a new game never inherits the autoplay flag
    ai_view = null;
    // drop the previous game's DOM references and per-game render state
    tile_elements = {};
    tile_by_id = {};
    last_history_length = 0;
    set_status(settings.mode === 'ai' ? 'À vous de jouer.' : null, '');
    new_game();
    render();
    animate_initial_deal();
}
