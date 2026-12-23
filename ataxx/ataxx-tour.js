var ATAXX_TOUR_STORAGE_KEY = 'ataxx-guided-tour-seen';

var ATAXX_TOUR_STEPS = [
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

var ataxx_tour_active = false;
var ataxx_tour_busy = false;
var ataxx_tour_action_complete = false;
var ataxx_tour_completed = false;
var ataxx_tour_step_index = 0;
var ataxx_tour_saved = null;
var ataxx_tour_seen = false;
var ataxx_tour_last_focus = null;

function ataxx_tour_clamp_index(index) {
    return Math.max(0, Math.min(ATAXX_TOUR_STEPS.length - 1, index));
}

function ataxx_tour_cell(name) {
    var col = 'abcdefg'.indexOf(name.charAt(0));
    var row = BOARD_SIZE - Number(name.slice(1));
    if (col < 0 || !in_board(row, col)) {
        throw new Error('Case de démonstration invalide : ' + name);
    }
    return idx(row, col);
}

function ataxx_tour_board(entries) {
    var board = new Array(CELL_COUNT).fill(EMPTY);
    entries.forEach(function(entry) {
        board[ataxx_tour_cell(entry[0])] = entry[1];
    });
    return board;
}

function ataxx_tour_initial_board() {
    return ataxx_tour_board([['a1', RED], ['g7', RED], ['a7', BLUE], ['g1', BLUE]]);
}

function ataxx_tour_pass_board() {
    var board = new Array(CELL_COUNT).fill(RED);
    board[ataxx_tour_cell('a7')] = BLUE;
    board[ataxx_tour_cell('e4')] = EMPTY;
    board[ataxx_tour_cell('e3')] = EMPTY;
    return board;
}

function ataxx_tour_is(name, value) {
    return state.board[ataxx_tour_cell(name)] === value;
}

function ataxx_tour_move_played(from, to, jump) {
    var move = state.last_move;
    return !!move && move.from === ataxx_tour_cell(from) && move.to === ataxx_tour_cell(to) &&
        move.jump === jump;
}

function ataxx_tour_apply_highlight() {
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

function ataxx_tour_render_panel() {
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

function ataxx_tour_begin() {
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
    save_suspended = true;
    settings.mode = 'local';
    settings.log_moves = false;
    ai_trace_on = false;
    ai_trace = null;
    clear_trace_marks();
    return true;
}

function ataxx_tour_install_step(index) {
    ataxx_tour_step_index = ataxx_tour_clamp_index(index);
    ataxx_tour_completed = false;
    ataxx_tour_action_complete = false;
    ataxx_tour_busy = false;
    var spec = ATAXX_TOUR_STEPS[ataxx_tour_step_index].setup();
    state = {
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
    };
    selected = null;
    ai_thinking = false;
    pending_announcement = null;
    ataxx_tour_echo('');
    game_score_hist = [{ ply: 0, score: evaluate_on(state.board, RED) }];
    if (typeof document !== 'undefined') {
        after_move(null);
    }
    ataxx_tour_apply_highlight();
    ataxx_tour_render_panel();
}

function ataxx_tour_restore() {
    if (!ataxx_tour_active || !ataxx_tour_saved) {
        return;
    }
    var saved = ataxx_tour_saved;
    clear_trace_marks();
    state = saved.state;
    selected = saved.selected;
    ai_thinking = saved.ai_thinking;
    pending_announcement = saved.pending_announcement;
    ataxx_tour_echo(saved.pending_announcement);
    settings.mode = saved.mode;
    settings.difficulty = saved.difficulty;
    settings.pattern = saved.pattern;
    settings.log_moves = saved.log_moves;
    save_suspended = saved.save_suspended;
    game_score_hist = saved.game_score_hist;
    ai_trace = saved.ai_trace;
    ai_trace_on = saved.ai_trace_on;
    ataxx_tour_active = false;
    ataxx_tour_busy = false;
    ataxx_tour_action_complete = false;
    ataxx_tour_completed = false;
    ataxx_tour_step_index = 0;
    ataxx_tour_saved = null;
}

function ataxx_tour_echo(text) {
    if (typeof document === 'undefined') {
        return;
    }
    var el = document.getElementById('move-echo');
    if (el) {
        el.textContent = text || '';
    }
}

function ataxx_tour_pause(ms) {
    if (typeof document === 'undefined' || !animations_enabled()) {
        return Promise.resolve();
    }
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

function ataxx_tour_play(from, to) {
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

function ataxx_tour_mark_seen() {
    ataxx_tour_seen = true;
    save_raw(ATAXX_TOUR_STORAGE_KEY, '1');
}

function ataxx_tour_open() {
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

function ataxx_tour_close() {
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

function ataxx_tour_maybe_open() {
    if (ataxx_tour_seen || load_raw(ATAXX_TOUR_STORAGE_KEY) === '1') {
        return false;
    }
    ataxx_tour_open();
    return ataxx_tour_active;
}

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

function on_ataxx_tour_previous() {
    if (!ataxx_tour_active || ataxx_tour_busy || ataxx_tour_completed ||
        (!ataxx_tour_action_complete && ataxx_tour_step_index === 0)) {
        return;
    }
    ataxx_tour_install_step(ataxx_tour_action_complete ? ataxx_tour_step_index : ataxx_tour_step_index - 1);
}

if (typeof document !== 'undefined') {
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
