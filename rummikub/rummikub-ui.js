/* rummikub-ui.js — rendering, input (click + drag & drop), animations,
   new-game pop-up and boot. Depends on all engine files. Loaded last. */

/* ---------- UI ---------- */

var COLOR_HEX = ['#3a3a3a', '#c0392b', '#2e6da4', '#d68910']; // noir, rouge, bleu, orange

function tile_color_hex(tile) {
    return tile.color === 'joker' ? '#7d3c98' : COLOR_HEX[tile.color];
}

function is_selected(tile) {
    return selected.indexOf(tile) !== -1;
}

// One DOM element per tile, kept across renders so tile movements can be
// animated (FLIP: measure before, animate the delta after).
var tile_elements = {};
var tile_by_id = {};
// history length seen at the last render, to detect newly added entries
var last_history_length = 0;
// current hint (result of find_hint), highlighted until the next action
var hint = null;
// true while the auto-play button is animating a move
var auto_playing = false;
// while AI opponents are playing, the rack display keeps showing the
// human's tiles (dimmed): { human_rack: [...] }, null otherwise
var ai_view = null;

function make_tile_element(tile) {
    var el = tile_elements[tile.id];
    if (!el) {
        el = document.createElement('div');
        el.tileId = tile.id;
        el.addEventListener('click', function() { on_tile_click(tile); });
        el.addEventListener('pointerdown', function(event) { on_tile_pointer_down(event, tile); });
        tile_elements[tile.id] = el;
        tile_by_id[tile.id] = tile;
    }
    el.className = 'tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]) +
        (is_selected(tile) ? ' selected' : '') +
        (hint && hint.tiles.indexOf(tile) !== -1 ? ' hint' : '');
    el.style.color = tile.color === 'joker' ? '#7d3c98' : COLOR_HEX[tile.color];
    el.textContent = tile_label(tile);
    el.title = tile.color === 'joker' ? 'Joker (30 points)' :
        tile_label(tile) + ' ' + COLORS[tile.color];
    return el;
}

function animations_enabled() {
    return typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' &&
        typeof window !== 'undefined' && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

// Records the current on-screen position of every tile element
function capture_tile_positions() {
    var rects = {};
    var tiles = document.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
        rects[tiles[i].tileId] = tiles[i].getBoundingClientRect();
    }
    return rects;
}

// After a re-render, animates each tile from its previous position to its
// new one; tiles that just appeared (e.g. drawn) fade in.
function animate_tile_movements(old_rects) {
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

// Click rules:
//  - empty selection: select the tile
//  - tile already selected: deselect it
//  - tile in the rack: add it to the selection (multi-select)
//  - tile on the table: move the current selection just before it
function on_tile_click(tile) {
    if (auto_playing) {
        return;
    }
    hint = null;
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
    } else if (selected.length === 0) {
        selected.push(tile);
    } else if (container_of(tile).zone === 'rack') {
        selected.push(tile);
    } else {
        move_tiles_to_meld(selected.slice(), state.table[container_of(tile).meld], tile);
    }
    render();
}

function on_rack_background_click() {
    if (selected.length > 0 && !state.over) {
        move_tiles_to_rack(selected.slice());
        render();
    }
}

function on_meld_background_click(meld_index) {
    if (selected.length > 0 && !state.over) {
        move_tiles_to_meld(selected.slice(), state.table[meld_index], null);
        render();
    }
}

// Meld wrapper elements by table index, rebuilt on each render; used to
// highlight the offending meld when a turn is rejected.
var meld_elements = {};

function make_meld_element(meld, meld_index) {
    var el = document.createElement('div');
    el.className = 'meld' + (hint && hint.meld === meld ? ' hint-target' : '');
    el.meldIndex = meld_index;
    meld_elements[meld_index] = el;
    el.addEventListener('click', function(event) {
        if (event.target === el) {
            on_meld_background_click(meld_index);
        }
    });
    meld.forEach(function(tile) {
        el.appendChild(make_tile_element(tile));
    });
    return el;
}

// Table display: sets first (sorted by value), then one row per color with
// every single-color group (runs, but also non-contiguous groups still being
// built), and any other undetermined melds at the end of the sets row.
// Several melds share a row; a meld never breaks across rows (see .meld {
// flex-wrap: nowrap }). This only affects the display order; the game state
// is untouched.
function render_table() {
    var table_el = document.getElementById('table');
    table_el.innerHTML = '';

    if (state.table.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'table-empty';
        empty.textContent = 'La table est vide : posez vos groupes ici.';
        table_el.appendChild(empty);
        return;
    }

    var sets = [];
    var runs_by_color = [[], [], [], []];
    var others = [];
    state.table.forEach(function(meld, meld_index) {
        var info = { meld: meld, index: meld_index };
        if (is_valid_set(meld)) {
            info.value = meld_set_value(meld);
            sets.push(info);
        } else {
            // single-color group (jokers allowed): shown in that color's row
            // even when not a contiguous/valid run yet, so it stays in place
            // while being built instead of jumping between rows
            var color = meld_single_color(meld);
            if (color !== null) {
                info.color = color;
                info.min = meld_run_min(meld);
                runs_by_color[color].push(info);
            } else {
                others.push(info);
            }
        }
    });

    sets.sort(function(a, b) { return a.value - b.value; });

    function append_row(infos, row_class) {
        if (infos.length === 0) {
            return;
        }
        var row = document.createElement('div');
        row.className = 'table-row' + (row_class ? ' ' + row_class : '');
        infos.forEach(function(info) {
            row.appendChild(make_meld_element(info.meld, info.index));
        });
        table_el.appendChild(row);
    }

    // Undetermined melds (e.g. a group still being built) are shown at the
    // end of the sets row rather than in a separate bottom row, so they stay
    // in the first row and don't jump between rows as they become valid.
    append_row(sets.concat(others), 'sets-row');
    for (var c = 0; c < COLORS.length; c++) {
        runs_by_color[c].sort(function(a, b) {
            return a.min - b.min || a.meld.length - b.meld.length;
        });
        append_row(runs_by_color[c], 'run-row run-color-' + COLORS[c]);
    }
}

// Opponents panel (AI mode only): one chip per AI player with its tile
// backs and a "thinking" highlight while it is its turn.
function render_opponents() {
    var el = document.getElementById('opponents');
    if (settings.mode !== 'ai' || !state.opponents) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }
    el.classList.remove('hidden');
    el.innerHTML = '';
    state.opponents.forEach(function(opp) {
        var chip = document.createElement('div');
        chip.className = 'opponent' +
            (opp.thinking ? ' thinking' : '') +
            (state.over && state.winner === opp.name ? ' winner' : '');
        var name = document.createElement('span');
        name.className = 'opp-name';
        name.textContent = opp.name;
        chip.appendChild(name);
        var backs = document.createElement('span');
        backs.className = 'opp-backs';
        for (var i = 0; i < opp.rack.length; i++) {
            var b = document.createElement('span');
            b.className = 'opp-back';
            backs.appendChild(b);
        }
        chip.appendChild(backs);
        var meta = document.createElement('span');
        meta.className = 'opp-meta';
        meta.textContent = opp.rack.length + ' tuile' + (opp.rack.length > 1 ? 's' : '') +
            (opp.initial_done ? ' · pose initiale faite' : '');
        chip.appendChild(meta);
        el.appendChild(chip);
    });
}

function render() {
    var old_rects = animations_enabled() ? capture_tile_positions() : null;

    document.querySelector('#game-section .title').textContent =
        settings.mode === 'ai' ? 'Rummikub — contre l\'IA' : 'Rummikub — mode solo';

    render_table();
    render_opponents();

    // While the AI plays, the engine's state.rack temporarily holds the
    // AI's tiles (see run_as): keep displaying the human's rack, dimmed.
    var rack_tiles = ai_view ? ai_view.human_rack : state.rack;
    document.getElementById('rack-section').classList.toggle('ai-thinking', !!ai_view);

    // Rack display: two rows, two colors by row (noir+rouge, then
    // bleu+orange), tiles sorted by value inside each color, jokers last.
    // This only affects the display order; the game state is untouched.
    var groups = [[], [], [], [], []]; // 4 colors + jokers
    rack_tiles.forEach(function(tile) {
        groups[tile.color === 'joker' ? 4 : tile.color].push(tile);
    });
    groups.forEach(function(group) {
        group.sort(function(a, b) { return a.number - b.number; });
    });
    var rack_el = document.getElementById('rack');
    rack_el.innerHTML = '';
    [[groups[0], groups[1]], [groups[2], groups[3], groups[4]]].forEach(function(row_groups) {
        var row = document.createElement('div');
        row.className = 'rack-row';
        row.addEventListener('click', function(event) {
            if (event.target === row) {
                on_rack_background_click();
            }
        });
        var first_in_row = true;
        row_groups.forEach(function(group) {
            var prev_in_group = null;
            group.forEach(function(tile) {
                var el = make_tile_element(tile);
                if (first_in_row) {
                    first_in_row = false;
                } else if (prev_in_group === null) {
                    // first tile of a new color group on this row
                    el.classList.add('group-start');
                } else if (tile.number !== prev_in_group.number + 1) {
                    el.classList.add('gap-start');
                }
                prev_in_group = tile;
                row.appendChild(el);
            });
        });
        rack_el.appendChild(row);
    });

    var history_el = document.getElementById('history');
    var history_grew = state.history.length > last_history_length;
    history_el.innerHTML = '';
    if (state.history.length === 0) {
        var empty_h = document.createElement('div');
        empty_h.className = 'history-empty';
        empty_h.textContent = 'Aucun tour joué pour le moment.';
        history_el.appendChild(empty_h);
    } else {
        // newest first
        for (var h = state.history.length - 1; h >= 0; h--) {
            var entry = state.history[h];
            var row = document.createElement('div');
            row.className = 'history-entry' + (entry.type === 'draw' ? ' draw' : '');
            var label = document.createElement('span');
            label.className = 'history-turn';
            label.textContent = 'Tour ' + entry.turn + ' — ' +
                (entry.player ? entry.player + ' a ' : '') +
                (entry.type === 'draw' ? 'pioché' : 'posé');
            row.appendChild(label);
            var minis = document.createElement('div');
            minis.className = 'history-tiles';
            entry.tiles.forEach(function(tile) {
                var mini = document.createElement('span');
                mini.className = 'mini-tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]);
                mini.style.color = tile.color === 'joker' ? '#7d3c98' : COLOR_HEX[tile.color];
                mini.textContent = tile_label(tile);
                mini.title = tile_full_label(tile);
                minis.appendChild(mini);
            });
            row.appendChild(minis);
            if (entry.type === 'play') {
                var pts = document.createElement('span');
                pts.className = 'history-points';
                pts.textContent = entry.points + ' points';
                row.appendChild(pts);
            }
            history_el.appendChild(row);
        }
        if (history_grew && history_el.firstChild) {
            // animate the newest entry (first row, newest first)
            history_el.firstChild.classList.add('history-new');
        }
    }
    last_history_length = state.history.length;

    document.getElementById('pool-count').textContent = String(state.pool.length);

    var initial_label = document.getElementById('initial-label');
    initial_label.textContent = state.initial_done ?
        'Première pose effectuée.' :
        'Première pose : au moins ' + INITIAL_MIN_POINTS + ' points.';

    document.getElementById('btn-new-meld').disabled = selected.length === 0 || state.over || auto_playing;
    document.getElementById('btn-undo').disabled = state.over || auto_playing || !has_pending_changes();
    document.getElementById('btn-validate').disabled = state.over || auto_playing || !has_pending_changes();
    // drawing is not allowed while there are unvalidated changes: the
    // player must validate or explicitly undo the turn first
    document.getElementById('btn-draw').disabled = state.over || auto_playing || has_pending_changes();
    document.getElementById('btn-draw').textContent = state.pool.length === 0 ? 'Fin de partie' : 'Piocher';
    document.getElementById('btn-hint').disabled = state.over || auto_playing || !settings.allow_hint;
    document.getElementById('btn-auto').disabled = state.over || auto_playing || !settings.allow_auto;
    // starting a new game mid-animation would race the running async loops
    // (on_auto / maybe_run_ai_turns), so lock it while they animate
    document.getElementById('btn-new-game').disabled = auto_playing;
    // a helper disallowed in the settings is hidden entirely, so the toggle's
    // effect is unmistakable (when allowed, the button is only disabled by
    // game state, e.g. mid-autoplay)
    document.getElementById('btn-hint').classList.toggle('hidden', !settings.allow_hint);
    document.getElementById('btn-auto').classList.toggle('hidden', !settings.allow_auto);
    document.getElementById('pool-note').textContent = settings.include_jokers ? '' : ' · sans jokers';

    var status = document.getElementById('status');
    if (state.over) {
        if (state.won) {
            status.textContent = state.win_by === 'points' ?
                'Gagné ! La pioche est vide et vous avez le moins de tuiles.' :
                'Gagné ! Vous avez vidé votre rack.';
            status.className = 'won';
        } else if (settings.mode === 'ai' && state.winner) {
            status.textContent = state.winner + (state.win_by === 'rack' ?
                ' a vidé son rack et remporte la partie !' :
                ' remporte la partie (moins de tuiles en main).');
            status.className = 'lost';
        } else if (settings.mode === 'ai') {
            status.textContent = 'Match nul : la pioche est vide, personne n\'a le moins de tuiles.';
            status.className = 'lost';
        } else {
            status.textContent = 'Partie terminée : la pioche est vide, il reste ' + state.rack.length + ' tuile' + (state.rack.length > 1 ? 's' : '') + ' dans votre rack.';
            status.className = 'lost';
        }
    } else if (status_override) {
        status.textContent = status_override.message;
        status.className = status_override.cls;
    } else {
        status.textContent = '';
        status.className = '';
    }

    if (old_rects) {
        animate_tile_movements(old_rects);
    }
}

// Transient status message that survives re-renders (render() would
// otherwise clear it); cleared by the next action or successful turn.
var status_override = null;

function set_status(message, cls) {
    status_override = message ? { message: message, cls: cls || '' } : null;
}

// Horizontal shake, used to flag an invalid meld or message
function shake_element(el) {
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
function animate_turn_feedback(result) {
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
            ], { duration: 1800, easing: 'ease-in-out' });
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
                ], { duration: 380, delay: Math.min(i * 12, 600), easing: 'ease-out' });
            }
        }
    } else {
        if (typeof result.meld === 'number' && meld_elements[result.meld]) {
            shake_element(meld_elements[result.meld]);
        }
        shake_element(document.getElementById('status'));
    }
}

// Win celebration: every tile on the table does a full 360° spin around the
// vertical axis (perspective() in the transform gives the flip its depth),
// peaking at half a turn with a golden glow and a small lift. At 90°/270°
// the tile is edge-on: a thin golden edge line stands in for its thickness.
// The wave runs across the melds (left to right, top to bottom).
function animate_win_spin() {
    var tiles = document.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
        tiles[i].animate([
            { transform: 'perspective(700px) rotateY(0deg) scale(1) translateY(0)', boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)' },
            { transform: 'perspective(700px) rotateY(90deg) scale(1.15) translateY(-4px)', boxShadow: '0 0 0 2px rgba(255, 193, 7, 0.9)', offset: 0.25 },
            { transform: 'perspective(700px) rotateY(180deg) scale(1.3) translateY(-6px)', boxShadow: '0 0 18px 4px rgba(255, 193, 7, 0.8)', offset: 0.5 },
            { transform: 'perspective(700px) rotateY(270deg) scale(1.15) translateY(-4px)', boxShadow: '0 0 0 2px rgba(255, 193, 7, 0.9)', offset: 0.75 },
            { transform: 'perspective(700px) rotateY(360deg) scale(1) translateY(0)', boxShadow: '0 0 0 0 rgba(255, 193, 7, 0)' }
        ], { duration: 1100, delay: Math.min(i * 35, 700), easing: 'ease-in-out' });
    }
}

function on_validate() {
    hint = null;
    var result = validate_turn();
    set_status(result.ok ? null : result.reason, result.ok ? '' : 'error');
    render();
    animate_turn_feedback(result);
    if (result.ok) {
        maybe_run_ai_turns();
    }
}

// After the human's turn (validate or draw), each AI opponent plays in
// turn. Input is locked (auto_playing) while they play, and the rack keeps
// showing the human's tiles, dimmed (ai_view).
async function maybe_run_ai_turns() {
    if (settings.mode !== 'ai' || !state || state.over || auto_playing) {
        return;
    }
    if (!state.opponents || state.opponents.length === 0) {
        return;
    }
    auto_playing = true;
    ai_view = { human_rack: state.rack.slice() };
    var gid = state.game_id;
    render();
    for (var i = 0; i < state.opponents.length; i++) {
        if (state.over || state.game_id !== gid) {
            break; // a new game was started meanwhile: abandon this loop
        }
        var opp = state.opponents[i];
        opp.thinking = true;
        set_status(opp.name + ' réfléchit…', 'hint');
        render();
        await sleep(700);
        if (state.over || state.game_id !== gid) {
            break; // a new game was started meanwhile: abandon this loop
        }
        var summary = ai_play_turn(opp, settings.ai_difficulty);
        opp.thinking = false;
        if (!state.over) {
            if (summary.drew) {
                set_status(opp.name + ' n\'a rien pu poser et pioche.', 'hint');
            } else {
                set_status(opp.name + ' a posé ' + summary.played.length + ' tuile' +
                    (summary.played.length > 1 ? 's' : '') + ' (' + summary.points + ' points).', 'hint');
            }
        } else {
            set_status(null);
        }
        render();
        await sleep(650);
    }
    if (state.game_id !== gid) {
        return; // a new game was started meanwhile; it owns the UI now
    }
    // fresh turn baseline for the human: the AI committed table changes
    state.turn_start = snapshot();
    ai_view = null;
    auto_playing = false;
    set_status(state.over ? null : 'À vous de jouer.', '');
    render();
}

function hint_message(h) {
    var labels = h.tiles.map(tile_full_label).join(', ');
    var where = h.kind === 'extend' ? ' sur un groupe de la table' :
        h.kind === 'reorg' ? ' en réorganisant la table' : ' dans un nouveau groupe';
    return 'Indice : ' + labels + where + '.';
}

function on_hint() {
    if (state.over || !settings.allow_hint) {
        return;
    }
    hint = find_hint();
    if (has_pending_changes() && can_validate_now().ok) {
        // The pending placement is valid: keep suggesting the best
        // additional move for this same turn, and remind to validate.
        if (hint) {
            set_status(hint_message(hint) + ' Puis validez le tour.', 'hint');
        } else {
            set_status('Votre pose est valide : validez le tour.', 'hint');
        }
    } else if (hint) {
        set_status(hint_message(hint), 'hint');
    } else {
        set_status('Aucune tuile jouable pour le moment : piochez.', 'hint');
    }
    render();
}

function sleep(ms) {
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

// Delay before animating a tile: tiles pulled from another meld
// (reorganizations) get a small extra pause so the move is easier to follow.
// Must be called BEFORE the tile is moved.
function auto_delay_for(tile) {
    return container_of(tile).zone === 'table' ? 550 : 300;
}

// Plays all possible moves automatically, tile by tile (each move animated)
// so the player can watch what happens. Everything stays pending (not
// validated), so the player can still undo it all.
async function on_auto() {
    if (state.over || auto_playing || !settings.allow_auto) {
        return;
    }
    hint = null;
    auto_playing = true;
    defer_normalize = true;
    var gid = state.game_id;
    // once a new game starts, this loop must stop touching the shared state
    function stale() {
        return !state || state.game_id !== gid || state.over;
    }
    render();
    set_status('Meilleurs coups en cours…', 'hint');
    var played_any = false;
    var h;
    // each iteration plays at least one rack tile, so this terminates
    auto_loop:
    while (!stale() && (h = find_hint()) && h.plan && h.tiles.length > 0) {
        played_any = true;
        for (var s = 0; s < h.plan.length; s++) {
            var step = h.plan[s];
            var t, d;
            if (step.op === 'create') {
                // the first tile creates the meld, the rest join one by one
                d = auto_delay_for(step.tiles[0]);
                apply_plan_step({ op: 'create', tiles: [step.tiles[0]] });
                render();
                await sleep(d);
                if (stale()) { break auto_loop; }
                var meld = state.table[state.table.length - 1];
                for (t = 1; t < step.tiles.length; t++) {
                    d = auto_delay_for(step.tiles[t]);
                    apply_plan_step({ op: 'move', tiles: [step.tiles[t]], meld: meld });
                    render();
                    await sleep(d);
                    if (stale()) { break auto_loop; }
                }
            } else if (step.op === 'move') {
                for (t = 0; t < step.tiles.length; t++) {
                    d = auto_delay_for(step.tiles[t]);
                    apply_plan_step({ op: 'move', tiles: [step.tiles[t]], meld: step.meld });
                    render();
                    await sleep(d);
                    if (stale()) { break auto_loop; }
                }
            } else { // split: structural, no single tile to animate
                apply_plan_step(step);
                render();
                await sleep(450);
                if (stale()) { break auto_loop; }
            }
        }
        await sleep(250); // pause between groups
        if (stale()) { break auto_loop; }
    }
    if (stale()) {
        return; // a new game owns the UI now; leave its state untouched
    }
    // re-sort every meld once at the end, so during the animation each tile
    // simply lands where it is dropped
    defer_normalize = false;
    auto_playing = false;
    state.table.forEach(normalize_meld);
    if (played_any) {
        set_status('Coups joués : validez le tour, ou annulez pour revenir en arrière.', 'hint');
    } else {
        set_status('Aucune tuile jouable pour le moment : piochez.', 'hint');
    }
    render();
}

function on_draw() {
    hint = null;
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

function on_undo() {
    hint = null;
    set_status(null);
    undo_turn();
    render();
}

function on_new_meld() {
    hint = null;
    if (selected.length > 0 && !state.over) {
        create_meld(selected.slice());
        render();
    }
}

/* ---------- New-game pop-up ---------- */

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
    settings.ai_difficulty = document.getElementById('opt-difficulty').value === 'easy' ? 'easy' : 'normal';
    close_new_game_modal();
    hint = null;
    auto_playing = false; // abandon any AI turn still running
    defer_normalize = false; // a new game never inherits the autoplay flag
    ai_view = null;
    set_status(settings.mode === 'ai' ? 'À vous de jouer.' : null, '');
    new_game();
    render();
}

/* ---------- Drag & drop ---------- */

var drag = null;            // { tiles, startX, startY, active, ghost, target }
var suppress_next_click = false;
var DRAG_THRESHOLD_PX = 6;

function on_tile_pointer_down(event, tile) {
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

function start_drag_ghost(event) {
    var ghost = document.createElement('div');
    ghost.id = 'drag-ghost';
    drag.tiles.forEach(function(tile) {
        var g = document.createElement('div');
        g.className = 'tile ghost-tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]);
        g.style.color = tile.color === 'joker' ? '#7d3c98' : COLOR_HEX[tile.color];
        g.textContent = tile_label(tile);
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

function move_drag_ghost(event) {
    drag.ghost.style.left = (event.clientX + 10) + 'px';
    drag.ghost.style.top = (event.clientY + 10) + 'px';
}

// Drop target under the pointer: { type: 'before-tile', tile } |
// { type: 'meld-end', meld } | { type: 'rack' } | { type: 'new-meld' }
function drop_target_at(x, y) {
    var el = document.elementFromPoint(x, y);
    while (el) {
        if (el.tileId != null && tile_by_id[el.tileId]) {
            var tile = tile_by_id[el.tileId];
            var c = container_of(tile);
            return c.zone === 'table' ?
                { type: 'before-tile', tile: tile } :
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

function clear_drop_highlights() {
    var els = document.querySelectorAll('.drop-target, .drop-before');
    for (var i = 0; i < els.length; i++) {
        els[i].classList.remove('drop-target');
        els[i].classList.remove('drop-before');
    }
}

function highlight_drop_target(target) {
    clear_drop_highlights();
    if (!target) {
        return;
    }
    if (target.type === 'before-tile') {
        if (tile_elements[target.tile.id]) {
            tile_elements[target.tile.id].classList.add('drop-before');
        }
    } else if (target.type === 'meld-end') {
        var meld_el = null;
        for (var k in meld_elements) {
            if (meld_elements[k] && state.table[k] === target.meld) {
                meld_el = meld_elements[k];
            }
        }
        if (meld_el) {
            meld_el.classList.add('drop-target');
        }
    } else if (target.type === 'rack') {
        document.getElementById('rack').classList.add('drop-target');
    } else if (target.type === 'new-meld') {
        document.getElementById('table').classList.add('drop-target');
    }
}

function on_pointer_move(event) {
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
    drag.target = drop_target_at(event.clientX, event.clientY);
    highlight_drop_target(drag.target);
}

function apply_drop() {
    hint = null;
    var target = drag.target;
    if (!target) {
        return;
    }
    if (target.type === 'before-tile') {
        if (drag.tiles.indexOf(target.tile) !== -1) {
            return; // dropped on itself
        }
        move_tiles_to_meld(drag.tiles, state.table[container_of(target.tile).meld], target.tile);
    } else if (target.type === 'meld-end') {
        move_tiles_to_meld(drag.tiles, target.meld, null);
    } else if (target.type === 'rack') {
        move_tiles_to_rack(drag.tiles);
    } else if (target.type === 'new-meld') {
        create_meld(drag.tiles);
    }
}

function cleanup_drag() {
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

function on_pointer_up(event) {
    if (!drag) {
        return;
    }
    if (drag.active) {
        drag.target = drop_target_at(event.clientX, event.clientY);
        apply_drop();
        cleanup_drag();
        suppress_next_click = true;
        render();
    }
    drag = null;
}

function on_pointer_cancel() {
    if (drag && drag.active) {
        cleanup_drag();
        suppress_next_click = true;
    }
    drag = null;
}

if (typeof document !== 'undefined') {
    document.getElementById('rack').addEventListener('click', function(event) {
        if (event.target === this) {
            on_rack_background_click();
        }
    });
    document.getElementById('btn-draw').addEventListener('click', on_draw);
    document.getElementById('btn-undo').addEventListener('click', on_undo);
    document.getElementById('btn-validate').addEventListener('click', on_validate);
    document.getElementById('btn-new-meld').addEventListener('click', on_new_meld);
    document.getElementById('btn-new-game').addEventListener('click', open_new_game_modal);
    document.getElementById('btn-start-new-game').addEventListener('click', on_start_new_game);
    document.getElementById('btn-cancel-new-game').addEventListener('click', close_new_game_modal);
    // close the pop-up by clicking the backdrop or pressing Escape
    document.getElementById('new-game-modal').addEventListener('click', function(event) {
        if (event.target === this) {
            close_new_game_modal();
        }
    });
    document.addEventListener('keydown', function(event) {
        if (event.key === 'Escape') {
            close_new_game_modal();
        }
    });
    document.getElementById('btn-hint').addEventListener('click', on_hint);
    document.getElementById('btn-auto').addEventListener('click', on_auto);
    var mode_radios = document.querySelectorAll('input[name="game-mode"]');
    for (var i = 0; i < mode_radios.length; i++) {
        mode_radios[i].addEventListener('change', update_ai_options_visibility);
    }
    document.addEventListener('pointermove', on_pointer_move);
    document.addEventListener('pointerup', on_pointer_up);
    document.addEventListener('pointercancel', on_pointer_cancel);
    new_game();
    render();
}

// CommonJS export so the engine can be unit-tested under Node
