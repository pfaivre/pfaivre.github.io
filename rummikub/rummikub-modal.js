/* rummikub-modal.js — the new-game pop-up. Uses settings and UI state from
   the other files at call time. */

// The AI options (opponent count, difficulty) only make sense in vs-IA mode
function update_ai_options_visibility() {
    var mode = document.querySelector('input[name="game-mode"]:checked');
    document.getElementById('ai-options').classList.toggle('hidden', !mode || mode.value !== 'ai');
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
    document.getElementById('new-game-modal').classList.remove('hidden');
}

function close_new_game_modal() {
    document.getElementById('new-game-modal').classList.add('hidden');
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
}
