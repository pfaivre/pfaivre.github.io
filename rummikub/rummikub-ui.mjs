/* rummikub-ui.mjs — shared UI state, rendering and boot wiring. Depends on
   all engine files and on rummikub-anim/input/modal/auto. Loaded last. */

import {
    COLORS, INITIAL_MIN_POINTS, hint_mode, settings, tile_label, is_valid_set,
    meld_set_value, meld_run_min, meld_single_color
} from './rummikub-rules.mjs';
import {
    state, selected, new_game, tile_full_label, container_of, can_validate_now,
    validate_turn, has_pending_changes, load_saved_game, tiles_played_this_turn,
    save_suspended
} from './rummikub-engine.mjs';
import { find_hint } from './rummikub-hint.mjs';
import { AI_LEVELS } from './rummikub-ai.mjs';
import {
    animations_enabled, tap_feedback, capture_tile_positions,
    animate_tile_movements, animate_turn_feedback, animate_initial_deal
} from './rummikub-anim.mjs';
import {
    on_tile_click, on_rack_background_click, on_meld_background_click, on_draw,
    on_undo_move, on_new_meld, on_tile_pointer_down, on_pointer_move,
    on_pointer_up, on_pointer_cancel
} from './rummikub-input.mjs';
import {
    update_ai_options_visibility, open_new_game_modal, close_new_game_modal,
    on_start_new_game, open_release_notes_modal, close_release_notes_modal,
    open_bug_report_modal, close_bug_report_modal, copy_bug_report
} from './rummikub-modal.mjs';
import { maybe_open_board_tour } from './rummikub-board-tour.mjs';
import { maybe_run_ai_turns, on_auto } from './rummikub-auto.mjs';
import { is_newer_version, load_last_version_seen } from './rummikub-version.mjs';
import { RUMMIKUB_VERSION } from './rummikub-release-notes.mjs';

/* ---------- UI ---------- */

// Tile colors (noir/rouge/bleu/orange/joker) live in rummikub.css on the
// .color-* / .joker classes — light values as base rules, dark-mode variants
// in the media block there — so no inline style is needed here.

// Shared mutable UI state. ES module imports are read-only live bindings, so
// other modules READ these directly (always current) but WRITE through the
// exported setters below. `selected` lives in rummikub-engine.mjs (the
// engine's backup/restore transactions manage it).

// One DOM element per tile, kept across renders so tile movements can be
// animated (FLIP: measure before, animate the delta after).
export var tile_elements = {};
export function set_tile_elements(v) { tile_elements = v; }
export var tile_by_id = {};
export function set_tile_by_id(v) { tile_by_id = v; }
// history length seen at the last render, to detect newly added entries
export var last_history_length = 0;
export function set_last_history_length(v) { last_history_length = v; }
// current hint (result of find_hint), highlighted until the next action
export var hint = null;
export function set_hint(v) { hint = v; }
// true while the auto-play button is animating a move
export var auto_playing = false;
export function set_auto_playing(v) { auto_playing = v; }
// while AI opponents are playing, the rack display keeps showing the
// human's tiles (dimmed): { human_rack: [...] }, null otherwise
export var ai_view = null;
export function set_ai_view(v) { ai_view = v; }

// Played-tile highlight id sets, recomputed ONCE per render by
// compute_play_highlight_ids() — deriving them inside make_tile_element
// would recompute them for every tile (O(n²) per render). pending: tiles
// moved from the rack to the table during the current unvalidated turn;
// last: tiles played from a rack in the committed window — state.last_played
// (in AI mode the window resets when the human's turn ends, so the
// opponents' round accumulates from a clean slate). pending_moved /
// last_moved: the same two windows for table tiles RELOCATED from one
// group to another (grey dot) — state.moved_pending / state.last_moved.
// The moved sets only flag tiles currently on the table (a tile dragged
// back to the rack shows no dot), and a tile marked as played is never
// also marked moved — one dot per tile, played wins. The committed windows
// (last / last_moved) are hidden while the human has unvalidated changes
// (has_pending_changes(), excluding AI execution via save_suspended and the
// AI round via ai_round_pending): once the player starts moving tiles, only
// their own marks show — the opponents' dots have done their job. A no-op
// rearrangement that leaves the position identical keeps the committed dots
// visible, and undoing every move brings them back too.
export var play_highlight_ids = { pending: {}, last: {}, pending_moved: {}, last_moved: {} };
export function set_play_highlight_ids(v) { play_highlight_ids = v; }

export function compute_play_highlight_ids() {
    var on_table = {};
    state.table.forEach(function(meld) {
        meld.forEach(function(t) { on_table[t.id] = true; });
    });
    var pending = {};
    var pending_moved = {};
    if (!state.over) {
        if (has_pending_changes()) {
            tiles_played_this_turn().forEach(function(t) { pending[t.id] = true; });
        }
        (state.moved_pending || []).forEach(function(id) {
            if (on_table[id] && !pending[id]) { pending_moved[id] = true; }
        });
    }
    // "the human is mid-move" derives from the position itself, not from the
    // undo stack: a no-op rearrangement (snapshot pushed, ids unchanged)
    // must not hide the committed dots while showing no pending ones.
    // Two guards keep the opponents' accumulating dots visible: save_suspended
    // excludes AI execution (run_as swaps the racks), and ai_round_pending
    // excludes the gaps between opponents — mid-round the table already
    // carries the AI's moves while the human baseline only resets at the
    // round end, so has_pending_changes() alone would hide the dots there.
    var humanMoving = has_pending_changes() && !save_suspended && !state.ai_round_pending;
    var last = {};
    var last_moved = {};
    if (!humanMoving) {
        (state.last_played || []).forEach(function(id) { last[id] = true; });
        (state.last_moved || []).forEach(function(id) {
            if (on_table[id] && !last[id]) { last_moved[id] = true; }
        });
    }
    return { pending: pending, last: last, pending_moved: pending_moved, last_moved: last_moved };
}

export function is_selected(tile) {
    return selected.indexOf(tile) !== -1;
}

// First letter of the tile's color (N/R/B/O), shown only in high-contrast /
// forced-colors mode (see rummikub.css) — the color-blind cue, like the peg
// letters in Mastermind. Jokers already read "J".
export function tile_color_letter(tile) {
    return tile.color === 'joker' ? '' : COLORS[tile.color].charAt(0).toUpperCase();
}

export function tile_aria_label(tile) {
    var c = container_of(tile);
    var label = tile_full_label(tile) + ', ' +
        (c.zone === 'rack' ? 'dans votre rack' : 'groupe ' + (c.meld + 1) + ' de la table');
    // the dots are CSS pseudo-elements, invisible to screen readers: mirror
    // them in the accessible name (played wins over moved, like the dots)
    if (play_highlight_ids.pending[tile.id] || play_highlight_ids.last[tile.id]) {
        label += ', jouée';
    } else if (play_highlight_ids.pending_moved[tile.id] || play_highlight_ids.last_moved[tile.id]) {
        label += ', déplacée';
    }
    return label;
}

export function make_tile_element(tile) {
    var el = tile_elements[tile.id];
    if (!el) {
        el = document.createElement('div');
        el.tileId = tile.id;
        // a tile is a button: focusable and activatable with Enter/Space, so
        // the whole game stays playable from the keyboard
        el.setAttribute('role', 'button');
        el.tabIndex = 0;
        el.addEventListener('click', function() { on_tile_click(tile_by_id[el.tileId] || tile); });
        el.addEventListener('keydown', function(event) {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                on_tile_click(tile_by_id[el.tileId] || tile);
            }
        });
        el.addEventListener('pointerdown', function(event) {
            on_tile_pointer_down(event, tile_by_id[el.tileId] || tile);
        });
        tile_elements[tile.id] = el;
    }
    tile_by_id[tile.id] = tile;
    var locked = state.over || auto_playing;
    el.tabIndex = locked ? -1 : 0;
    el.setAttribute('aria-disabled', locked ? 'true' : 'false');
    el.className = 'tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]) +
        (is_selected(tile) ? ' selected' : '') +
        (hint && hint.tiles.indexOf(tile) !== -1 ? ' hint' : '') +
        (play_highlight_ids.pending[tile.id] ? ' just-played-pending' : '') +
        (play_highlight_ids.last[tile.id] && !play_highlight_ids.pending[tile.id] ? ' just-played' : '') +
        (play_highlight_ids.pending_moved[tile.id] ? ' just-moved-pending' : '') +
        (play_highlight_ids.last_moved[tile.id] && !play_highlight_ids.pending_moved[tile.id] ? ' just-moved' : '');
    el.textContent = tile_label(tile);
    // letter span, hidden by default and shown in high-contrast mode
    var letter = document.createElement('span');
    letter.className = 'tile-letter';
    letter.setAttribute('aria-hidden', 'true');
    letter.textContent = tile_color_letter(tile);
    el.appendChild(letter);
    el.title = tile.color === 'joker' ? 'Joker (30 points)' :
        tile_label(tile) + ' ' + COLORS[tile.color];
    el.setAttribute('aria-label', tile_aria_label(tile));
    el.setAttribute('aria-pressed', is_selected(tile) ? 'true' : 'false');
    return el;
}

// Meld wrapper elements by table index, rebuilt on each render; used to
// highlight the offending meld when a turn is rejected.
export var meld_elements = {};
export function set_meld_elements(v) { meld_elements = v; }

export function make_meld_element(meld, meld_index) {
    var el = document.createElement('div');
    el.className = 'meld' + (hint && hint.meld === meld ? ' hint-target' : '');
    el.meldIndex = meld_index;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Groupe ' + (meld_index + 1) + ' : ' +
        meld.map(tile_full_label).join(', '));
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
export function render_table() {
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
    var runs_by_color = COLORS.map(function() { return []; });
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
export function render_opponents() {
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
        chip.setAttribute('role', 'listitem');
        chip.setAttribute('aria-label', opp.name + ', ' +
            opp.rack.length + ' tuile' + (opp.rack.length > 1 ? 's' : '') +
            (opp.thinking ? ', réfléchit' : '') +
            (state.over && state.winner === opp.name ? ', gagnant' : '') +
            (opp.initial_done ? ', pose initiale faite' : ''));
        el.appendChild(chip);
    });
}

export function render() {
    play_highlight_ids = compute_play_highlight_ids();
    var old_rects = animations_enabled() ? capture_tile_positions() : null;
    // Rebuilding the table/rack re-appends the cached tile elements, which
    // drops keyboard focus (removing a focused node resets it to <body>):
    // remember a focused tile and restore focus after the rebuild.
    var active_tile = document.activeElement && document.activeElement.tileId != null ?
        document.activeElement : null;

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
                if (entry.type === 'draw' && entry.player) {
                    // an opponent's draw stays hidden: tile back, not the face
                    mini.className = 'mini-tile back';
                    mini.title = 'Tuile piochée par ' + entry.player;
                    minis.appendChild(mini);
                    return;
                }
                mini.className = 'mini-tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]);
                mini.textContent = tile_label(tile);
                var mini_letter = document.createElement('span');
                mini_letter.className = 'tile-letter';
                mini_letter.setAttribute('aria-hidden', 'true');
                mini_letter.textContent = tile_color_letter(tile);
                mini.appendChild(mini_letter);
                mini.title = tile_full_label(tile);
                mini.setAttribute('aria-label', tile_full_label(tile));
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
    document.getElementById('btn-undo-move').disabled = state.over || auto_playing || state.move_stack.length === 0;
    document.getElementById('btn-validate').disabled = state.over || auto_playing || !has_pending_changes();
    // drawing is not allowed while there are unvalidated changes: the
    // player must validate or undo their moves first
    document.getElementById('btn-draw').disabled = state.over || auto_playing || has_pending_changes();
    document.getElementById('btn-draw').textContent = state.pool.length === 0 ? 'Fin de partie' : 'Piocher';
    document.getElementById('btn-hint').disabled = state.over || auto_playing || !settings.allow_hint;
    document.getElementById('btn-auto').disabled = state.over || auto_playing || !settings.allow_auto;
    // starting a new game mid-animation would race the running async loops
    // (on_auto / maybe_run_ai_turns), so lock it while they animate
    document.getElementById('btn-new-game').disabled = auto_playing;
    document.getElementById('btn-guided-tour').disabled = auto_playing;
    // a helper disallowed in the settings is hidden entirely, so the toggle's
    // effect is unmistakable (when allowed, the button is only disabled by
    // game state, e.g. mid-autoplay)
    document.getElementById('btn-hint').classList.toggle('hidden', !settings.allow_hint);
    document.getElementById('btn-auto').classList.toggle('hidden', !settings.allow_auto);
    document.getElementById('pool-note').textContent = settings.include_jokers ? '' : ' · sans jokers';
    // restore focus on the tile the user was on before the rebuild
    if (active_tile && document.contains(active_tile)) {
        if (active_tile.getAttribute('aria-disabled') === 'true') {
            document.getElementById('status').focus();
        } else {
            active_tile.focus();
        }
    }
    // A focused control that just became disabled (game over, mid-autoplay)
    // would lose focus to <body>: move focus to the status line (tabindex=-1,
    // live region) so keyboard users land on the announcement.
    var active_el = document.activeElement;
    if (active_el && active_el !== document.body &&
        (active_el.disabled || active_el.getAttribute('aria-disabled') === 'true')) {
        document.getElementById('status').focus();
    }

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

    render_selection_echo();

    if (old_rects) {
        animate_tile_movements(old_rects);
    }
}

// Transient status message that survives re-renders (render() would
// otherwise clear it); cleared by the next action or successful turn.
export var status_override = null;
export function set_status_override(v) { status_override = v; }

// Visually-hidden live region echoing the current selection, plus one-shot
// announcements of tile moves set by the input handlers (pending_announcement
// is consumed by the next render). Only writes when the message changes, so
// screen readers don't re-announce on every render.
export var pending_announcement = null;
export function set_pending_announcement(v) { pending_announcement = v; }
export var last_echo = '';
export function set_last_echo(v) { last_echo = v; }

export function render_selection_echo() {
    var el = document.getElementById('selection-echo');
    if (!el) {
        return;
    }
    var msg;
    if (pending_announcement) {
        msg = pending_announcement;
        pending_announcement = null;
    } else if (selected.length > 0) {
        msg = 'Sélection : ' + selected.map(tile_full_label).join(', ') +
            ' — ' + selected.length + ' tuile' + (selected.length > 1 ? 's' : '');
    } else {
        msg = '';
    }
    if (msg !== last_echo) {
        el.textContent = msg;
        last_echo = msg;
    }
}

export function set_status(message, cls) {
    status_override = message ? { message: message, cls: cls || '' } : null;
}

export function on_validate() {
    hint = null;
    var result = validate_turn();
    set_status(result.ok ? null : result.reason, result.ok ? '' : 'error');
    render();
    animate_turn_feedback(result);
    if (result.ok) {
        maybe_run_ai_turns();
    }
}

export function hint_message(h) {
    var labels = h.tiles.map(tile_full_label).join(', ');
    var where = h.kind === 'extend' ? ' sur un groupe de la table' :
        h.kind === 'reorg' ? ' en réorganisant la table' : ' dans un nouveau groupe';
    return 'Indice : ' + labels + where + '.';
}

// When the pending pose is valid but no further move exists — shared by
// hint_status_message and the auto-play loop so both buttons agree.
export var NO_FURTHER_MOVE_MESSAGE = 'Pas d\'autre pose possible. Vous pouvez valider le tour.';

export function hint_status_message(h) {
    var pending = has_pending_changes();
    var check = pending ? can_validate_now() : null;
    if (pending && check.ok) {
        return h ? hint_message(h) + ' Puis validez le tour.' :
            NO_FURTHER_MOVE_MESSAGE;
    }
    if (h) {
        return hint_message(h);
    }
    if (pending) {
        return check.reason;
    }
    if (state.pool.length === 0) {
        // the draw button reads "Fin de partie" when the pool is empty
        return 'Aucune tuile jouable pour le moment : pioche vide, utilisez « Fin de partie ».';
    }
    return 'Aucune tuile jouable pour le moment : piochez.';
}

export function on_hint() {
    if (state.over || !settings.allow_hint) {
        return;
    }
    // same depth as on_auto, so Indice and Jouer le coup always agree
    hint = find_hint(hint_mode, AI_LEVELS.hard);
    set_status(hint_status_message(hint), 'hint');
    render();
}

// Release-notes header button state: orange with a dot badge and a
// "non lues" label while the running version is newer than the seen one,
// neutral otherwise. Single place that owns the link state, called at boot
// and whenever the notes modal closes.
export function update_notes_link() {
    var link = document.getElementById('btn-release-notes');
    if (!link) {
        return;
    }
    var unseen = is_newer_version(RUMMIKUB_VERSION, load_last_version_seen());
    link.classList.toggle('has-news', unseen);
    link.setAttribute('aria-label', unseen ? 'Nouveautés, non lues' : 'Nouveautés');
}

if (typeof document !== 'undefined' && !globalThis.__RUMMIKUB_NO_BOOT__) {
    document.getElementById('rack').addEventListener('click', function(event) {
        if (event.target === this) {
            on_rack_background_click();
        }
    });
    // Action buttons pulse briefly on press (haptic feedback on mobile)
    function bind_button(id, fn) {
        document.getElementById(id).addEventListener('click', function() {
            tap_feedback();
            fn();
        });
    }
    bind_button('btn-draw', on_draw);
    bind_button('btn-undo-move', on_undo_move);
    bind_button('btn-validate', on_validate);
    bind_button('btn-new-meld', on_new_meld);
    bind_button('btn-new-game', open_new_game_modal);
    bind_button('btn-start-new-game', on_start_new_game);
    bind_button('btn-cancel-new-game', close_new_game_modal);
    // backdrop clicks and Escape are handled centrally in rummikub-modal.mjs
    bind_button('btn-hint', on_hint);
    bind_button('btn-auto', on_auto);
    bind_button('btn-bug-report', open_bug_report_modal);
    bind_button('btn-close-bug-report', close_bug_report_modal);
    bind_button('btn-copy-bug-report', copy_bug_report);
    var mode_radios = document.querySelectorAll('input[name="game-mode"]');
    for (var i = 0; i < mode_radios.length; i++) {
        mode_radios[i].addEventListener('change', update_ai_options_visibility);
    }
    document.addEventListener('pointermove', on_pointer_move);
    document.addEventListener('pointerup', on_pointer_up);
    document.addEventListener('pointercancel', on_pointer_cancel);

    // Release notes: the header button is always present — orange with a
    // "non lues" label while there are unseen news, neutral once consulted.
    update_notes_link();
    bind_button('btn-release-notes', open_release_notes_modal);
    bind_button('btn-close-release-notes', close_release_notes_modal);

    // resume the saved game when there is one, else deal a fresh one
    // (animated tile by tile)
    if (load_saved_game()) {
        render();
    } else {
        new_game();
        render();
        if (!maybe_open_board_tour()) {
            animate_initial_deal();
        }
    }
    // a reload during an AI round left the save marked as pending: the
    // persisted position is the pre-round one, so re-run the round from it
    if (state && state.ai_round_pending) {
        maybe_run_ai_turns();
    }
}
