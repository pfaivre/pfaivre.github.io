/* rummikub-board-tour.mjs — nine-step interactive guided tour.
   Depends on rummikub-rules.mjs, rummikub-engine.mjs, rummikub-anim.mjs,
   rummikub-ui.mjs and ../storage.mjs. */

import { COLORS, settings, validate_table } from './rummikub-rules.mjs';
import { save_raw, load_raw } from '../storage.mjs';
import {
    state, set_state, selected, set_selected, snapshot, create_meld,
    move_tiles_to_meld, validate_turn, draw_tile,
    save_suspended, set_save_suspended, defer_normalize, set_defer_normalize
} from './rummikub-engine.mjs';
import { animations_enabled, tap_feedback } from './rummikub-anim.mjs';
import {
    render, hint, set_hint, status_override, set_status_override,
    auto_playing, set_auto_playing, ai_view, set_ai_view,
    tile_elements, set_tile_elements, tile_by_id, set_tile_by_id,
    meld_elements, set_meld_elements, last_history_length, set_last_history_length,
    pending_announcement, set_pending_announcement, last_echo, set_last_echo
} from './rummikub-ui.mjs';
import { any_modal_open } from './rummikub-modal.mjs';

export var BOARD_TOUR_STORAGE_KEY = 'rummikub-guided-tour-seen';

export var BOARD_TOUR_STEPS = [
    {
        id: 'objectif',
        title: 'Bienvenue dans Rummikub',
        text: 'Le but est de vider votre rack en posant vos tuiles sur la table. Cette démonstration utilise une fausse partie : votre jeu réel sera restauré à la fin.',
        setup: function() {
            return {
                initial_done: false,
                rack: [
                    ['n1', 0, 1], ['n4', 0, 4], ['n7', 0, 7], ['n10', 0, 10],
                    ['r2', 1, 2], ['r5', 1, 5], ['r8', 1, 8], ['r11', 1, 11],
                    ['b3', 2, 3], ['b6', 2, 6], ['b9', 2, 9], ['b12', 2, 12],
                    ['o4', 3, 4], ['o13', 3, 13]
                ],
                table: []
            };
        },
        highlights: [{ id: 'rack-section' }, { id: 'table-section' }],
        verify: function() {
            return state.rack.length === 14 && state.table.length === 0;
        }
    },
    {
        id: 'suite',
        title: 'Posez une suite',
        text: 'Une suite contient au moins 3 tuiles de la même couleur avec des numéros qui se suivent. Cliquez sur « Jouer et continuer » : les tuiles 5, 6 et 7 rouge vont quitter le rack pour former un groupe.',
        setup: function() {
            return {
                initial_done: true,
                rack: [['r5', 1, 5], ['r6', 1, 6], ['r7', 1, 7], ['b2', 2, 2]],
                table: []
            };
        },
        highlights: [{ id: 'rack' }, { id: 'table' }],
        action: async function() {
            await board_tour_create(['r5', 'r6', 'r7']);
        },
        verify: function() {
            return board_tour_has_meld(['r5', 'r6', 'r7']) && validate_table(state.table).ok;
        }
    },
    {
        id: 'brelan',
        title: 'Posez un brelan',
        text: 'Un brelan réunit 3 ou 4 tuiles de même numéro, chacune d’une couleur différente. L’action va poser les trois 8 sur la table.',
        setup: function() {
            return {
                initial_done: true,
                rack: [['n8', 0, 8], ['r8', 1, 8], ['b8', 2, 8], ['o2', 3, 2]],
                table: []
            };
        },
        highlights: [{ id: 'rack' }, { id: 'table' }],
        action: async function() {
            await board_tour_create(['n8', 'r8', 'b8']);
        },
        verify: function() {
            return board_tour_has_meld(['n8', 'r8', 'b8']) && validate_table(state.table).ok;
        }
    },
    {
        id: 'premiere-pose',
        title: 'La première pose : 30 points',
        text: 'La première pose validée doit totaliser au moins 30 points en nouveaux groupes depuis le rack. Ici, deux suites de 15 points sont posées puis validées ensemble : 15 + 15 = 30.',
        setup: function() {
            return {
                initial_done: false,
                rack: [
                    ['n4', 0, 4], ['n5', 0, 5], ['n6', 0, 6],
                    ['o4', 3, 4], ['o5', 3, 5], ['o6', 3, 6]
                ],
                table: []
            };
        },
        highlights: [{ id: 'rack' }, { id: 'table' }, { id: 'btn-validate' }],
        action: async function() {
            await board_tour_create(['n4', 'n5', 'n6']);
            await board_tour_create(['o4', 'o5', 'o6']);
            await board_tour_validate();
        },
        verify: function() {
            return state.initial_done && state.history.length === 1 &&
                state.history[0].points === 30 &&
                board_tour_has_meld(['n4', 'n5', 'n6']) &&
                board_tour_has_meld(['o4', 'o5', 'o6']);
        }
    },
    {
        id: 'validation',
        title: 'Complétez puis validez',
        text: 'Après la première pose, vous pouvez ajouter une tuile à un groupe existant. Le 8 rouge rejoint la suite, puis « Valider » enregistre le tour.',
        setup: function() {
            return {
                initial_done: true,
                rack: [['r8', 1, 8]],
                table: [[['r5', 1, 5], ['r6', 1, 6], ['r7', 1, 7]]]
            };
        },
        highlights: [{ meld: 0 }, { id: 'btn-validate' }],
        action: async function() {
            await board_tour_extend(0, ['r8']);
            await board_tour_validate();
        },
        verify: function() {
            return board_tour_has_meld(['r5', 'r6', 'r7', 'r8']) &&
                state.history.length === 1 && state.history[0].points === 8;
        }
    },
    {
        id: 'pioche',
        title: 'Si vous ne pouvez pas jouer, piochez',
        text: '« Piocher » ajoute une tuile à votre rack et termine le tour. L’action va piocher une tuile dans cette fausse partie.',
        setup: function() {
            return {
                initial_done: true,
                poolCount: 31,
                rack: [
                    ['n1', 0, 1], ['n4', 0, 4], ['n7', 0, 7], ['n10', 0, 10],
                    ['r2', 1, 2], ['r5', 1, 5], ['r8', 1, 8], ['r11', 1, 11],
                    ['b3', 2, 3], ['b6', 2, 6], ['b9', 2, 9], ['b12', 2, 12],
                    ['o4', 3, 4], ['o13', 3, 13]
                ],
                table: []
            };
        },
        highlights: [{ id: 'btn-draw' }, { id: 'rack-section' }],
        action: async function() {
            await board_tour_draw();
        },
        verify: function() {
            return state.rack.length === 15 && state.pool.length === 30 &&
                state.history.length === 1 && state.history[0].type === 'draw';
        }
    },
    {
        id: 'reorganisation',
        title: 'Réorganisez la table',
        text: 'Après la première pose, les tuiles de la table peuvent changer de groupe. Ici, le 7 noir est emprunté à la suite 4-5-6-7 pour former un brelan avec les 7 rouge et bleu du rack. La suite 4-5-6 reste valide.',
        setup: function() {
            return {
                initial_done: true,
                rack: [['r7', 1, 7], ['b7', 2, 7]],
                table: [[['n4', 0, 4], ['n5', 0, 5], ['n6', 0, 6], ['n7', 0, 7]]]
            };
        },
        highlights: [{ meld: 0 }, { id: 'rack' }, { id: 'table' }],
        action: async function() {
            await board_tour_create(['n7', 'r7', 'b7']);
        },
        verify: function() {
            return board_tour_has_meld(['n4', 'n5', 'n6']) &&
                board_tour_has_meld(['n7', 'r7', 'b7']) && validate_table(state.table).ok;
        }
    },
    {
        id: 'joker',
        title: 'Utilisez un joker',
        text: 'Un joker remplace n’importe quelle tuile dans une suite ou un brelan et vaut 30 points pour la première pose. Ici, il remplace le 5 rouge entre le 4 et le 6.',
        setup: function() {
            return {
                initial_done: true,
                rack: [['r4', 1, 4], ['joker', 'joker', 0], ['r6', 1, 6]],
                table: []
            };
        },
        highlights: [{ id: 'rack' }, { id: 'table' }],
        action: async function() {
            await board_tour_create(['r4', 'joker', 'r6']);
        },
        verify: function() {
            return board_tour_has_meld(['r4', 'joker', 'r6']) && validate_table(state.table).ok;
        }
    },
    {
        id: 'gagne',
        title: 'Videz votre rack pour gagner',
        text: 'La dernière tuile rejoint la suite et le rack devient vide. La validation remporte immédiatement la partie. Cliquez ensuite sur « Terminer » pour restaurer votre vrai jeu.',
        setup: function() {
            return {
                initial_done: true,
                rack: [['n13', 0, 13]],
                table: [[['n10', 0, 10], ['n11', 0, 11], ['n12', 0, 12]]]
            };
        },
        highlights: [{ meld: 0 }, { id: 'btn-validate' }],
        action: async function() {
            await board_tour_extend(0, ['n13']);
            await board_tour_validate();
        },
        verify: function() {
            return state.over && state.won && state.rack.length === 0 &&
                board_tour_has_meld(['n10', 'n11', 'n12', 'n13']);
        }
    }
];

export var board_tour_active = false;
export var board_tour_busy = false;
export var board_tour_action_complete = false;
export var board_tour_completed = false;
export var board_tour_step_index = 0;
export var board_tour_saved = null;
export var board_tour_seen = false;
export var board_tour_last_focus = null;

export function board_tour_clamp_index(index) {
    return Math.max(0, Math.min(index, BOARD_TOUR_STEPS.length - 1));
}

export function board_tour_tile(descriptor) {
    return { id: descriptor[0], color: descriptor[1], number: descriptor[2] };
}

export function board_tour_pool(count) {
    var tiles = [];
    for (var i = 0; i < count; i++) {
        tiles.push({ id: 'pool-' + i, color: i % COLORS.length, number: (i % 13) + 1 });
    }
    return tiles;
}

export function board_tour_find(id) {
    var i;
    for (i = 0; i < state.rack.length; i++) {
        if (state.rack[i].id === id) {
            return state.rack[i];
        }
    }
    for (i = 0; i < state.table.length; i++) {
        for (var j = 0; j < state.table[i].length; j++) {
            if (state.table[i][j].id === id) {
                return state.table[i][j];
            }
        }
    }
    throw new Error('Tuile de démonstration introuvable : ' + id);
}

export function board_tour_has_meld(ids) {
    var expected = ids.slice().sort().join(',');
    return state.table.some(function(meld) {
        return meld.map(function(tile) { return tile.id; }).sort().join(',') === expected;
    });
}

export function board_tour_pause(ms) {
    if (typeof document === 'undefined' || !animations_enabled()) {
        return Promise.resolve();
    }
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

export function board_tour_apply_highlight() {
    if (typeof document === 'undefined') {
        return;
    }
    var previous = document.querySelectorAll('.board-tour-spotlight');
    for (var i = 0; i < previous.length; i++) {
        previous[i].classList.remove('board-tour-spotlight');
    }
    if (!board_tour_active || board_tour_completed) {
        return;
    }
    var highlights = BOARD_TOUR_STEPS[board_tour_step_index].highlights || [];
    highlights.forEach(function(highlight) {
        var el = null;
        if (highlight.id) {
            el = document.getElementById(highlight.id);
        } else if (highlight.meld !== undefined) {
            el = meld_elements[highlight.meld];
        } else if (highlight.tile) {
            el = tile_elements[highlight.tile];
        }
        if (el) {
            el.classList.add('board-tour-spotlight');
        }
    });
}

export function board_tour_refresh() {
    if (typeof document !== 'undefined') {
        render();
        board_tour_apply_highlight();
    }
}

export function board_tour_render_panel() {
    if (typeof document === 'undefined') {
        return;
    }
    var step = BOARD_TOUR_STEPS[board_tour_step_index];
    var panel = document.getElementById('board-tour-panel');
    var progress = 'Étape ' + (board_tour_step_index + 1) + ' sur ' + BOARD_TOUR_STEPS.length +
        (board_tour_action_complete ? ' · Action terminée' : '');
    panel.setAttribute('aria-busy', board_tour_busy ? 'true' : 'false');
    document.getElementById('board-tour-progress').textContent = board_tour_completed ?
        'Démonstration terminée' : progress;
    document.getElementById('board-tour-title').textContent = board_tour_completed ?
        'À vous de jouer !' : step.title;
    document.getElementById('board-tour-text').textContent = board_tour_completed ?
        'La démonstration est terminée. Cliquez sur « Terminer » pour retrouver votre partie réelle.' :
        step.text;
    document.getElementById('btn-board-tour-previous').disabled =
        board_tour_busy || board_tour_completed ||
        (!board_tour_action_complete && board_tour_step_index === 0);
    document.getElementById('btn-board-tour-exit').disabled = board_tour_busy;
    var next = document.getElementById('btn-board-tour-next');
    next.disabled = board_tour_busy;
    next.textContent = board_tour_completed ? 'Terminer' :
        board_tour_action_complete ? 'Continuer' :
        board_tour_step_index === BOARD_TOUR_STEPS.length - 1 ? 'Jouer et terminer' :
        step.action ? 'Jouer et continuer' : 'Suivant';
}

export function board_tour_begin() {
    if (board_tour_active || !state || auto_playing) {
        return false;
    }
    board_tour_saved = {
        state: state,
        selected: selected,
        hint: hint,
        status_override: status_override,
        auto_playing: auto_playing,
        ai_view: ai_view,
        defer_normalize: defer_normalize,
        tile_elements: tile_elements,
        tile_by_id: tile_by_id,
        meld_elements: meld_elements,
        last_history_length: last_history_length,
        pending_announcement: pending_announcement,
        last_echo: last_echo,
        mode: settings.mode,
        allow_hint: settings.allow_hint,
        allow_auto: settings.allow_auto,
        save_suspended: save_suspended
    };
    board_tour_active = true;
    board_tour_completed = false;
    board_tour_action_complete = false;
    board_tour_busy = false;
    set_auto_playing(true);
    set_save_suspended(true);
    settings.mode = 'training';
    settings.allow_hint = true;
    settings.allow_auto = true;
    return true;
}

export function board_tour_install_step(index) {
    board_tour_step_index = board_tour_clamp_index(index);
    board_tour_completed = false;
    board_tour_action_complete = false;
    board_tour_busy = false;
    var spec = BOARD_TOUR_STEPS[board_tour_step_index].setup();
    set_state({
        pool: board_tour_pool(spec.poolCount === undefined ? 24 : spec.poolCount),
        rack: (spec.rack || []).map(board_tour_tile),
        table: (spec.table || []).map(function(meld) { return meld.map(board_tour_tile); }),
        initial_done: !!spec.initial_done,
        turn_start: null,
        over: false,
        won: false,
        win_by: null,
        winner: null,
        opponents: [],
        game_id: -1,
        history: [],
        // every state constructor must initialize these: render() and the
        // input handlers read them unguarded (move_stack.length etc.)
        move_stack: [],
        last_played: [],
        moved_pending: [],
        last_moved: [],
        ai_round_pending: false
    });
    state.turn_start = snapshot();
    set_selected([]);
    set_hint(null);
    set_status_override(null);
    set_ai_view(null);
    set_defer_normalize(false);
    set_tile_elements({});
    set_tile_by_id({});
    set_meld_elements({});
    set_last_history_length(0);
    set_pending_announcement(null);
    set_last_echo('');
    board_tour_refresh();
    board_tour_render_panel();
}

export function board_tour_restore() {
    if (!board_tour_active || !board_tour_saved) {
        return;
    }
    var saved = board_tour_saved;
    set_state(saved.state);
    set_selected(saved.selected);
    set_hint(saved.hint);
    set_status_override(saved.status_override);
    set_auto_playing(saved.auto_playing);
    set_ai_view(saved.ai_view);
    set_defer_normalize(saved.defer_normalize);
    set_tile_elements(saved.tile_elements);
    set_tile_by_id(saved.tile_by_id);
    set_meld_elements(saved.meld_elements);
    set_last_history_length(saved.last_history_length);
    set_pending_announcement(saved.pending_announcement);
    set_last_echo(saved.last_echo);
    settings.mode = saved.mode;
    settings.allow_hint = saved.allow_hint;
    settings.allow_auto = saved.allow_auto;
    set_save_suspended(saved.save_suspended);
    board_tour_active = false;
    board_tour_busy = false;
    board_tour_action_complete = false;
    board_tour_completed = false;
    board_tour_step_index = 0;
    board_tour_saved = null;
}

async function board_tour_create(ids) {
    var tiles = ids.map(board_tour_find);
    create_meld([tiles[0]]);
    board_tour_refresh();
    await board_tour_pause(450);
    var meld = state.table[state.table.length - 1];
    for (var i = 1; i < tiles.length; i++) {
        move_tiles_to_meld([tiles[i]], meld, null);
        board_tour_refresh();
        await board_tour_pause(450);
    }
}

async function board_tour_extend(meld_index, ids) {
    var meld = state.table[meld_index];
    for (var i = 0; i < ids.length; i++) {
        move_tiles_to_meld([board_tour_find(ids[i])], meld, null);
        board_tour_refresh();
        await board_tour_pause(450);
    }
}

async function board_tour_validate() {
    var result = validate_turn();
    if (!result.ok) {
        throw new Error(result.reason || 'Validation de démonstration impossible.');
    }
    board_tour_refresh();
    await board_tour_pause(550);
}

async function board_tour_draw() {
    draw_tile();
    board_tour_refresh();
    await board_tour_pause(550);
}

export function board_tour_mark_seen() {
    board_tour_seen = true;
    save_raw(BOARD_TOUR_STORAGE_KEY, '1');
}

export function open_board_tour() {
    if (board_tour_active || !board_tour_begin()) {
        return;
    }
    board_tour_mark_seen();
    board_tour_last_focus = document.activeElement;
    document.getElementById('game-section').classList.add('board-tour-active');
    document.getElementById('board-tour-panel').classList.remove('hidden');
    board_tour_install_step(0);
    document.getElementById('board-tour-panel').focus();
}

export function close_board_tour() {
    if (!board_tour_active || board_tour_busy) {
        return;
    }
    board_tour_restore();
    document.getElementById('board-tour-panel').classList.add('hidden');
    document.getElementById('game-section').classList.remove('board-tour-active');
    board_tour_apply_highlight();
    render();
    if (board_tour_last_focus && board_tour_last_focus !== document.body &&
        document.contains(board_tour_last_focus)) {
        board_tour_last_focus.focus();
    }
    board_tour_last_focus = null;
}

export function maybe_open_board_tour() {
    if (board_tour_seen || load_raw(BOARD_TOUR_STORAGE_KEY) === '1') {
        return false;
    }
    open_board_tour();
    return true;
}

async function on_board_tour_next() {
    if (!board_tour_active || board_tour_busy) {
        return;
    }
    if (board_tour_completed) {
        close_board_tour();
        return;
    }
    if (board_tour_action_complete) {
        board_tour_action_complete = false;
        if (board_tour_step_index === BOARD_TOUR_STEPS.length - 1) {
            board_tour_completed = true;
            board_tour_apply_highlight();
            board_tour_render_panel();
        } else {
            board_tour_install_step(board_tour_step_index + 1);
        }
        return;
    }
    var step = BOARD_TOUR_STEPS[board_tour_step_index];
    board_tour_busy = true;
    board_tour_render_panel();
    try {
        if (step.action) {
            await step.action();
            if (!step.verify()) {
                throw new Error('La démonstration a produit une position inattendue.');
            }
            if (board_tour_step_index === BOARD_TOUR_STEPS.length - 1) {
                board_tour_completed = true;
            } else {
                board_tour_action_complete = true;
            }
            board_tour_busy = false;
            board_tour_apply_highlight();
            board_tour_render_panel();
            return;
        }
        if (board_tour_step_index === BOARD_TOUR_STEPS.length - 1) {
            board_tour_completed = true;
            board_tour_busy = false;
            board_tour_apply_highlight();
            board_tour_render_panel();
            return;
        }
        board_tour_busy = false;
        board_tour_install_step(board_tour_step_index + 1);
    } catch (error) {
        board_tour_busy = false;
        board_tour_action_complete = false;
        set_status_override({ message: 'La démonstration n’a pas pu jouer cette action.', cls: 'error' });
        board_tour_refresh();
        board_tour_render_panel();
    }
}

export function on_board_tour_previous() {
    if (!board_tour_active || board_tour_busy || board_tour_completed ||
        (!board_tour_action_complete && board_tour_step_index === 0)) {
        return;
    }
    board_tour_install_step(board_tour_action_complete ? board_tour_step_index : board_tour_step_index - 1);
}

// Escape closes the tour — unless a modal is open: modals own Escape while
// open (their capture-phase handler consumes the event before this bubble
// listener runs), and the tour must never close underneath a dialog.
export function on_board_tour_keydown(event) {
    if (event.key !== 'Escape' || !board_tour_active || board_tour_busy) {
        return;
    }
    if (any_modal_open()) {
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    close_board_tour();
}

if (typeof document !== 'undefined' && !globalThis.__RUMMIKUB_NO_BOOT__) {
    document.getElementById('btn-guided-tour').addEventListener('click', function() {
        tap_feedback();
        open_board_tour();
    });
    document.getElementById('btn-board-tour-exit').addEventListener('click', close_board_tour);
    document.getElementById('btn-board-tour-previous').addEventListener('click', on_board_tour_previous);
    document.getElementById('btn-board-tour-next').addEventListener('click', on_board_tour_next);
    document.addEventListener('keydown', on_board_tour_keydown);
}

// Async functions are exported here (not inline) so the test loader's
// mjsToClassic helper — which strips `export` before `var`/`function` but not
// `export async function` — can evaluate this file in a classic scope.
export {
    board_tour_create,
    board_tour_extend,
    board_tour_validate,
    board_tour_draw,
    on_board_tour_next
};
