/* ataxx-tour.mjs — seven-step guided tour with fake-state save/restore.
   The tour saves the real game state, plays scripted demo moves on a fake
   state, then restores everything. Cross-module reassignments go through the
   owning module's setter (ES module imports are read-only live bindings);
   reads use the imported live bindings directly. Every DOM touch is
   runtime-only, so the file stays loadable headless by the tests. Loaded
   before ataxx-ui.mjs, whose boot runs last. */

import { save_raw, load_raw } from '../storage.mjs';
import {
    BOARD_SIZE, CELL_COUNT, EMPTY, RED, BLUE, BLOCKED,
    state, settings, save_suspended, set_state, set_save_suspended,
    in_board, idx, counts_on, moves_from_on, apply_move
} from './ataxx-engine.mjs';
import { evaluate_on } from './ataxx-ai.mjs';
import {
    ai_trace, ai_trace_on, game_score_hist,
    set_ai_trace, set_ai_trace_on, set_game_score_hist, clear_trace_marks
} from './ataxx-trace.mjs';
import { ai_pending } from './ataxx-ai-turn.mjs';
import {
    selected, ai_thinking, pending_announcement, cell_buttons,
    set_selected, set_ai_thinking, set_pending_announcement,
    after_move, do_move, set_status, render, animations_enabled, tap_feedback
} from './ataxx-ui.mjs';

export var ATAXX_TOUR_STORAGE_KEY = 'ataxx-guided-tour-seen';

export var ATAXX_TOUR_STEPS = [
    {
        id: 'objectif',
        title: 'Bienvenue dans Ataxx',
        text: 'Le but est de terminer la partie avec plus de pions que votre adversaire. Rouge commence, avec deux pions dans les coins opposés. Cette démonstration utilise une fausse partie : votre jeu réel sera restauré à la fin.',
        setup: function() {
            return { board: ataxx_tour_initial_board(), turn: RED };
        },
        highlights: [{ id: 'board-wrap' }, { id: 'scoreboard' }],
        verify: function() {
            var c = counts_on(state.board);
            return c.red === 2 && c.blue === 2 && state.turn === RED && !state.over;
        }
    },
    {
        id: 'clone',
        title: 'Clonez un pion',
        text: 'Vers une case voisine, à distance 1, le pion est cloné : celui d’origine reste sur place et un nouveau pion arrive sur la destination. Cliquez sur « Jouer et continuer » pour cloner d4 vers d5.',
        setup: function() {
            return { board: ataxx_tour_board([['d4', RED], ['a7', BLUE]]), turn: RED };
        },
        highlights: [{ cells: ['d4', 'd5'] }],
        action: async function() {
            ataxx_tour_play('d4', 'd5');
            await ataxx_tour_pause(450);
        },
        verify: function() {
            return ataxx_tour_is('d4', RED) && ataxx_tour_is('d5', RED) &&
                ataxx_tour_move_played('d4', 'd5', false) && counts_on(state.board).red === 2;
        }
    },
    {
        id: 'saut',
        title: 'Sautez à distance 2',
        text: 'À distance 2, le pion saute : la case d’origine devient vide. Ici, le pion rouge saute de d4 vers f4. Les cases intermédiaires ne bloquent pas le saut.',
        setup: function() {
            return { board: ataxx_tour_board([['d4', RED], ['a7', BLUE]]), turn: RED };
        },
        highlights: [{ cells: ['d4', 'f4'] }],
        action: async function() {
            ataxx_tour_play('d4', 'f4');
            await ataxx_tour_pause(450);
        },
        verify: function() {
            return ataxx_tour_is('d4', EMPTY) && ataxx_tour_is('f4', RED) &&
                ataxx_tour_move_played('d4', 'f4', true) && counts_on(state.board).red === 1;
        }
    },
    {
        id: 'capture',
        title: 'Capturez les pions adjacents',
        text: 'Tous les pions adverses adjacents à la destination changent de couleur. En clonant d4 vers e4, les pions bleus en e5 et f4 deviennent rouges ; celui en a7, trop lointain, survit.',
        setup: function() {
            return { board: ataxx_tour_board([['d4', RED], ['e5', BLUE], ['f4', BLUE], ['a7', BLUE]]), turn: RED };
        },
        highlights: [{ cells: ['e4', 'e5', 'f4', 'a7'] }],
        action: async function() {
            ataxx_tour_play('d4', 'e4');
            await ataxx_tour_pause(450);
        },
        verify: function() {
            return state.last_captured === 2 && ataxx_tour_is('e4', RED) &&
                ataxx_tour_is('e5', RED) && ataxx_tour_is('f4', RED) && ataxx_tour_is('a7', BLUE);
        }
    },
    {
        id: 'obstacles',
        title: 'Évitez les cases bloquées',
        text: 'Les cases hachurées sont bloquées : aucun pion ne peut s’y poser. Les clones vers d5, e4 ou e5 sont impossibles ici, mais le clone vers c4 reste légal.',
        setup: function() {
            return { board: ataxx_tour_board([['d4', RED], ['d5', BLOCKED], ['e4', BLOCKED], ['e5', BLOCKED], ['a7', BLUE]]), turn: RED };
        },
        highlights: [{ cells: ['d5', 'e4', 'e5', 'c4'] }],
        action: async function() {
            ataxx_tour_play('d4', 'c4');
            await ataxx_tour_pause(450);
        },
        verify: function() {
            return ataxx_tour_is('d5', BLOCKED) && ataxx_tour_is('e4', BLOCKED) &&
                ataxx_tour_is('e5', BLOCKED) && ataxx_tour_is('c4', RED) &&
                ataxx_tour_move_played('d4', 'c4', false);
        }
    },
    {
        id: 'passe',
        title: 'Quand un joueur ne peut pas jouer',
        text: 'Si un joueur n’a aucune destination légale, il passe son tour. Ici, Bleu est enfermé : après le coup rouge, Bleu passe et Rouge joue à nouveau.',
        setup: function() {
            return { board: ataxx_tour_pass_board(), turn: RED };
        },
        highlights: [{ cells: ['a7', 'e3'] }],
        action: async function() {
            ataxx_tour_play('d4', 'e4');
            await ataxx_tour_pause(450);
        },
        verify: function() {
            return state.passed_player === BLUE && state.turn === RED && !state.over &&
                counts_on(state.board).empty === 1;
        }
    },
    {
        id: 'gagne',
        title: 'Terminez avec le plus de pions',
        text: 'Capturer le dernier pion adverse termine immédiatement la partie. Sinon, la partie s’arrête quand le plateau est plein ou que personne ne peut jouer : le plus grand nombre de pions l’emporte.',
        setup: function() {
            return { board: ataxx_tour_board([['d4', RED], ['e5', BLUE]]), turn: RED };
        },
        highlights: [{ cells: ['e4', 'e5'] }],
        action: async function() {
            ataxx_tour_play('d4', 'e4');
            await ataxx_tour_pause(450);
        },
        verify: function() {
            return state.over && state.winner === RED && ataxx_tour_is('e5', RED) &&
                counts_on(state.board).blue === 0;
        }
    }
];

export var ataxx_tour_active = false;
export var ataxx_tour_busy = false;
export var ataxx_tour_action_complete = false;
export var ataxx_tour_completed = false;
export var ataxx_tour_step_index = 0;
export var ataxx_tour_saved = null;
export var ataxx_tour_seen = false;
export var ataxx_tour_last_focus = null;

export function ataxx_tour_clamp_index(index) {
    return Math.max(0, Math.min(ATAXX_TOUR_STEPS.length - 1, index));
}

export function ataxx_tour_cell(name) {
    var col = 'abcdefg'.indexOf(name.charAt(0));
    var row = BOARD_SIZE - Number(name.slice(1));
    if (col < 0 || !in_board(row, col)) {
        throw new Error('Case de démonstration invalide : ' + name);
    }
    return idx(row, col);
}

export function ataxx_tour_board(entries) {
    var board = new Array(CELL_COUNT).fill(EMPTY);
    entries.forEach(function(entry) {
        board[ataxx_tour_cell(entry[0])] = entry[1];
    });
    return board;
}

export function ataxx_tour_initial_board() {
    return ataxx_tour_board([['a1', RED], ['g7', RED], ['a7', BLUE], ['g1', BLUE]]);
}

export function ataxx_tour_pass_board() {
    var board = new Array(CELL_COUNT).fill(RED);
    board[ataxx_tour_cell('a7')] = BLUE;
    board[ataxx_tour_cell('e4')] = EMPTY;
    board[ataxx_tour_cell('e3')] = EMPTY;
    return board;
}

export function ataxx_tour_is(name, value) {
    return state.board[ataxx_tour_cell(name)] === value;
}

export function ataxx_tour_move_played(from, to, jump) {
    var move = state.last_move;
    return !!move && move.from === ataxx_tour_cell(from) && move.to === ataxx_tour_cell(to) &&
        move.jump === jump;
}

export function ataxx_tour_apply_highlight() {
    if (typeof document === 'undefined') {
        return;
    }
    var previous = document.querySelectorAll('.ataxx-tour-spotlight');
    for (var i = 0; i < previous.length; i++) {
        previous[i].classList.remove('ataxx-tour-spotlight');
    }
    if (!ataxx_tour_active || ataxx_tour_completed) {
        return;
    }
    var highlights = ATAXX_TOUR_STEPS[ataxx_tour_step_index].highlights || [];
    highlights.forEach(function(highlight) {
        if (highlight.id) {
            var el = document.getElementById(highlight.id);
            if (el) {
                el.classList.add('ataxx-tour-spotlight');
            }
        }
        (highlight.cells || []).forEach(function(name) {
            var cell = cell_buttons[ataxx_tour_cell(name)];
            if (cell) {
                cell.classList.add('ataxx-tour-spotlight');
            }
        });
    });
}

export function ataxx_tour_render_panel() {
    if (typeof document === 'undefined') {
        return;
    }
    var step = ATAXX_TOUR_STEPS[ataxx_tour_step_index];
    var panel = document.getElementById('ataxx-tour-panel');
    var progress = 'Étape ' + (ataxx_tour_step_index + 1) + ' sur ' + ATAXX_TOUR_STEPS.length +
        (ataxx_tour_action_complete ? ' · Action terminée' : '');
    panel.setAttribute('aria-busy', ataxx_tour_busy ? 'true' : 'false');
    document.getElementById('ataxx-tour-progress').textContent = ataxx_tour_completed ?
        'Démonstration terminée' : progress;
    document.getElementById('ataxx-tour-title').textContent = ataxx_tour_completed ?
        'À vous de jouer !' : step.title;
    document.getElementById('ataxx-tour-text').textContent = ataxx_tour_completed ?
        'La démonstration est terminée. Cliquez sur « Terminer » pour retrouver votre partie réelle.' :
        step.text;
    document.getElementById('btn-ataxx-tour-previous').disabled =
        ataxx_tour_busy || ataxx_tour_completed ||
        (!ataxx_tour_action_complete && ataxx_tour_step_index === 0);
    document.getElementById('btn-ataxx-tour-exit').disabled = ataxx_tour_busy;
    var next = document.getElementById('btn-ataxx-tour-next');
    next.disabled = ataxx_tour_busy;
    next.textContent = ataxx_tour_completed ? 'Terminer' :
        ataxx_tour_action_complete ? 'Continuer' :
        ataxx_tour_step_index === ATAXX_TOUR_STEPS.length - 1 ? 'Jouer et terminer' :
        step.action ? 'Jouer et continuer' : 'Suivant';
}

export function ataxx_tour_begin() {
    if (ataxx_tour_active || !state || ai_thinking || ai_pending) {
        return false;
    }
    ataxx_tour_saved = {
        state: state,
        selected: selected,
        ai_thinking: ai_thinking,
        pending_announcement: pending_announcement,
        mode: settings.mode,
        difficulty: settings.difficulty,
        pattern: settings.pattern,
        log_moves: settings.log_moves,
        save_suspended: save_suspended,
        game_score_hist: game_score_hist,
        ai_trace: ai_trace,
        ai_trace_on: ai_trace_on
    };
    ataxx_tour_active = true;
    ataxx_tour_completed = false;
    ataxx_tour_action_complete = false;
    ataxx_tour_busy = false;
    set_save_suspended(true);
    settings.mode = 'local';
    settings.log_moves = false;
    set_ai_trace_on(false);
    set_ai_trace(null);
    clear_trace_marks();
    return true;
}

export function ataxx_tour_install_step(index) {
    ataxx_tour_step_index = ataxx_tour_clamp_index(index);
    ataxx_tour_completed = false;
    ataxx_tour_action_complete = false;
    ataxx_tour_busy = false;
    var spec = ATAXX_TOUR_STEPS[ataxx_tour_step_index].setup();
    set_state({
        board: spec.board.slice(),
        turn: spec.turn || RED,
        over: false,
        winner: 0,
        final_counts: null,
        passed_player: 0,
        last_move: null,
        last_captured: 0,
        last_captured_cells: [],
        move_count: 0,
        history: [],
        moves_log: [],
        game_id: -1
    });
    set_selected(null);
    set_ai_thinking(false);
    set_pending_announcement(null);
    ataxx_tour_echo('');
    set_game_score_hist([{ ply: 0, score: evaluate_on(state.board, RED) }]);
    if (typeof document !== 'undefined') {
        after_move(null);
    }
    ataxx_tour_apply_highlight();
    ataxx_tour_render_panel();
}

export function ataxx_tour_restore() {
    if (!ataxx_tour_active || !ataxx_tour_saved) {
        return;
    }
    var saved = ataxx_tour_saved;
    clear_trace_marks();
    set_state(saved.state);
    set_selected(saved.selected);
    set_ai_thinking(saved.ai_thinking);
    set_pending_announcement(saved.pending_announcement);
    ataxx_tour_echo(saved.pending_announcement);
    settings.mode = saved.mode;
    settings.difficulty = saved.difficulty;
    settings.pattern = saved.pattern;
    settings.log_moves = saved.log_moves;
    set_save_suspended(saved.save_suspended);
    set_game_score_hist(saved.game_score_hist);
    set_ai_trace(saved.ai_trace);
    set_ai_trace_on(saved.ai_trace_on);
    ataxx_tour_active = false;
    ataxx_tour_busy = false;
    ataxx_tour_action_complete = false;
    ataxx_tour_completed = false;
    ataxx_tour_step_index = 0;
    ataxx_tour_saved = null;
}

export function ataxx_tour_echo(text) {
    if (typeof document === 'undefined') {
        return;
    }
    var el = document.getElementById('move-echo');
    if (el) {
        el.textContent = text || '';
    }
}

export function ataxx_tour_pause(ms) {
    if (typeof document === 'undefined' || !animations_enabled()) {
        return Promise.resolve();
    }
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

export function ataxx_tour_play(from, to) {
    var from_idx = ataxx_tour_cell(from);
    var to_idx = ataxx_tour_cell(to);
    var legal = moves_from_on(state.board, from_idx).some(function(move) {
        return move.to === to_idx;
    });
    if (!legal) {
        throw new Error('Coup de démonstration illégal : ' + from + '-' + to);
    }
    if (typeof document !== 'undefined') {
        do_move(from_idx, to_idx);
    } else if (!apply_move(from_idx, to_idx)) {
        throw new Error('Coup de démonstration refusé : ' + from + '-' + to);
    }
    ataxx_tour_apply_highlight();
}

export function ataxx_tour_mark_seen() {
    ataxx_tour_seen = true;
    save_raw(ATAXX_TOUR_STORAGE_KEY, '1');
}

export function ataxx_tour_open() {
    if (ataxx_tour_active || !ataxx_tour_begin()) {
        return;
    }
    ataxx_tour_mark_seen();
    ataxx_tour_last_focus = document.activeElement;
    document.getElementById('game-section').classList.add('ataxx-tour-active');
    document.getElementById('ataxx-tour-panel').classList.remove('hidden');
    ataxx_tour_install_step(0);
    document.getElementById('ataxx-tour-panel').focus();
}

export function ataxx_tour_close() {
    if (!ataxx_tour_active || ataxx_tour_busy) {
        return;
    }
    ataxx_tour_restore();
    document.getElementById('ataxx-tour-panel').classList.add('hidden');
    document.getElementById('game-section').classList.remove('ataxx-tour-active');
    ataxx_tour_apply_highlight();
    after_move(null);
    if (ataxx_tour_last_focus && ataxx_tour_last_focus !== document.body &&
        document.contains(ataxx_tour_last_focus)) {
        ataxx_tour_last_focus.focus();
    }
    ataxx_tour_last_focus = null;
}

export function ataxx_tour_maybe_open() {
    if (ataxx_tour_seen || load_raw(ATAXX_TOUR_STORAGE_KEY) === '1') {
        return false;
    }
    ataxx_tour_open();
    return ataxx_tour_active;
}

// Declared without the `export` prefix (mjsToClassic, the test helper, does
// not strip `export async function`), exported via the list below.
async function on_ataxx_tour_next() {
    if (!ataxx_tour_active || ataxx_tour_busy) {
        return;
    }
    if (ataxx_tour_completed) {
        ataxx_tour_close();
        return;
    }
    if (ataxx_tour_action_complete) {
        ataxx_tour_action_complete = false;
        if (ataxx_tour_step_index === ATAXX_TOUR_STEPS.length - 1) {
            ataxx_tour_completed = true;
            ataxx_tour_apply_highlight();
            ataxx_tour_render_panel();
        } else {
            ataxx_tour_install_step(ataxx_tour_step_index + 1);
        }
        return;
    }
    var step = ATAXX_TOUR_STEPS[ataxx_tour_step_index];
    ataxx_tour_busy = true;
    ataxx_tour_render_panel();
    try {
        if (step.action) {
            await step.action();
            if (!step.verify()) {
                throw new Error('La démonstration a produit une position inattendue.');
            }
            if (ataxx_tour_step_index === ATAXX_TOUR_STEPS.length - 1) {
                ataxx_tour_completed = true;
            } else {
                ataxx_tour_action_complete = true;
            }
            ataxx_tour_busy = false;
            ataxx_tour_apply_highlight();
            ataxx_tour_render_panel();
            return;
        }
        if (ataxx_tour_step_index === ATAXX_TOUR_STEPS.length - 1) {
            ataxx_tour_completed = true;
            ataxx_tour_busy = false;
            ataxx_tour_apply_highlight();
            ataxx_tour_render_panel();
            return;
        }
        ataxx_tour_busy = false;
        ataxx_tour_install_step(ataxx_tour_step_index + 1);
    } catch (error) {
        ataxx_tour_busy = false;
        ataxx_tour_action_complete = false;
        if (typeof document !== 'undefined') {
            set_status('La démonstration n’a pas pu jouer cette action.');
            render();
        }
        ataxx_tour_apply_highlight();
        ataxx_tour_render_panel();
    }
}
export { on_ataxx_tour_next };

export function on_ataxx_tour_previous() {
    if (!ataxx_tour_active || ataxx_tour_busy || ataxx_tour_completed ||
        (!ataxx_tour_action_complete && ataxx_tour_step_index === 0)) {
        return;
    }
    ataxx_tour_install_step(ataxx_tour_action_complete ? ataxx_tour_step_index : ataxx_tour_step_index - 1);
}

// Button wiring (the buttons previously relied on shared global scope).
// Deferred to DOMContentLoaded like ataxx-ui.mjs's boot: registering at
// module-evaluation time would throw if any button ID is missing from the
// HTML, crashing the whole module graph at load. Guarded so the file stays
// loadable headless; the flag lets browser-side test stubs suppress the
// wiring. Only listeners are registered here — the handlers run at click
// time, when every module is fully evaluated.
function ataxx_tour_wire_buttons() {
    document.getElementById('btn-ataxx-tour').addEventListener('click', function() {
        tap_feedback();
        ataxx_tour_open();
    });
    document.getElementById('btn-ataxx-tour-exit').addEventListener('click', ataxx_tour_close);
    document.getElementById('btn-ataxx-tour-previous').addEventListener('click', on_ataxx_tour_previous);
    document.getElementById('btn-ataxx-tour-next').addEventListener('click', on_ataxx_tour_next);
    document.addEventListener('keydown', function(event) {
        if (event.key === 'Escape' && ataxx_tour_active && !ataxx_tour_busy) {
            event.preventDefault();
            event.stopImmediatePropagation();
            ataxx_tour_close();
        }
    });
}

if (typeof document !== 'undefined' && !globalThis.__ATAXX_NO_BOOT__) {
    if (document.readyState === 'complete') {
        ataxx_tour_wire_buttons();
    } else {
        document.addEventListener('DOMContentLoaded', ataxx_tour_wire_buttons);
    }
}
