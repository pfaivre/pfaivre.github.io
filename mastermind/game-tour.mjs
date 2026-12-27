// Guided tour for the Mastermind regular game (game.html). Imported by
// game.mjs, which guarantees this module is fully evaluated before its own
// boot block runs. The tour temporarily replaces the game state, so it
// imports that state from game.mjs (circular import, resolved through live
// bindings: nothing here calls into game.mjs at evaluation time). ES module
// imports are read-only, so state replacement goes through the setters.
import { save_raw, load_raw } from '../storage.mjs';
import { CODE_LENGTH, LETTERS, code_to_string, tap_feedback } from './mastermind.mjs';
import { PHASE_PLAYING, PHASE_WON, secret_code, guess_rows, current_guess, game_phase, game_save_suspended, set_secret_code, set_guess_rows, set_current_guess, set_game_phase, set_game_save_suspended, can_submit, place_color, remove_last_peg, submit_guess, render_game } from './game.mjs';

export var MASTERMIND_TOUR_STORAGE_KEY = 'mastermind-game-guided-tour-seen';

export var MASTERMIND_TOUR_STEPS = [
    {
        id: 'objectif',
        title: 'Bienvenue dans Mastermind',
        text: 'Trouvez le code secret de 4 pions en 12 essais. Les couleurs A à F peuvent se répéter. Cette démonstration utilise une fausse partie : votre partie réelle sera restaurée à la fin.',
        setup: function() {
            return { secret: 'ABCD' };
        },
        highlights: [{ id: 'secret-row' }, { id: 'game-status' }],
        verify: function() {
            return code_to_string(secret_code) === 'ABCD' && guess_rows.length === 0 &&
                current_guess.length === 0 && game_phase === PHASE_PLAYING;
        }
    },
    {
        id: 'placement',
        title: 'Placez les pions',
        text: 'Cliquez sur les couleurs de la palette pour remplir une ligne de gauche à droite. Cliquez sur « Jouer et continuer » pour placer A, B, C puis D dans cette démonstration.',
        setup: function() {
            return { secret: 'ABCD' };
        },
        highlights: [{ id: 'palette' }, { row: 0 }],
        action: function() {
            mastermind_tour_place('ABCD');
        },
        verify: function() {
            return mastermind_tour_current_is('ABCD') && can_submit() && guess_rows.length === 0;
        }
    },
    {
        id: 'correction',
        title: 'Corrigez un essai',
        text: 'Pour corriger, ⌫ retire le dernier pion ; un clic sur un pion le retire avec ceux situés à sa droite. Ici, l’action retire D et laisse A B C.',
        setup: function() {
            return { secret: 'ABCD', current: 'ABCD' };
        },
        highlights: [{ id: 'btn-back' }, { row: 0 }],
        action: function() {
            if (!remove_last_peg()) {
                throw new Error('Retrait de démonstration impossible.');
            }
        },
        verify: function() {
            return mastermind_tour_current_is('ABC') && !can_submit() && guess_rows.length === 0;
        }
    },
    {
        id: 'validation',
        title: 'Validez une ligne',
        text: 'Quand les 4 cases sont remplies, « Valider » verrouille l’essai et ouvre la ligne suivante. Cliquez sur « Jouer et continuer » pour valider AABC.',
        setup: function() {
            return { secret: 'ABCD', current: 'AABC' };
        },
        highlights: [{ id: 'btn-submit' }, { row: 0 }],
        action: function() {
            mastermind_tour_submit();
        },
        verify: function() {
            var row = guess_rows[0];
            return guess_rows.length === 1 && row && code_to_string(row.code) === 'AABC' &&
                row.black === 1 && row.white === 2 && current_guess.length === 0 &&
                game_phase === PHASE_PLAYING;
        }
    },
    {
        id: 'indices',
        title: 'Lisez les indices',
        text: 'Les pions noirs indiquent une couleur bien placée ; les blancs une couleur présente mais mal placée. Ici, AABC contre ABCD donne 1 noir (le A initial) et 2 blancs (le B et le C).',
        setup: function() {
            return { secret: 'ABCD', rows: [mastermind_tour_row('AABC', 1, 2)] };
        },
        highlights: [{ row: 0, feedback: true }],
        verify: function() {
            var row = guess_rows[0];
            return guess_rows.length === 1 && row && code_to_string(row.code) === 'AABC' &&
                row.black === 1 && row.white === 2 && current_guess.length === 0 &&
                game_phase === PHASE_PLAYING;
        }
    },
    {
        id: 'doublons',
        title: 'Comptez les couleurs répétées',
        text: 'Une couleur peut être répétée, mais chaque pion du secret n’est compté qu’une fois. Contre ABCD, AAAA ne donne donc qu’1 pion noir. Cliquez sur « Jouer et continuer » pour vérifier.',
        setup: function() {
            return { secret: 'ABCD', current: 'AAAA' };
        },
        highlights: [{ row: 0, feedback: true }],
        action: function() {
            mastermind_tour_submit();
        },
        verify: function() {
            var row = guess_rows[0];
            return guess_rows.length === 1 && row && code_to_string(row.code) === 'AAAA' &&
                row.black === 1 && row.white === 0 && game_phase === PHASE_PLAYING;
        }
    },
    {
        id: 'gagne',
        title: 'Trouvez le code secret',
        text: 'Quatre pions noirs signifient que le code est trouvé : la partie est gagnée et le secret est révélé. Cliquez sur « Jouer et terminer » pour valider ABCD.',
        setup: function() {
            return { secret: 'ABCD', current: 'ABCD' };
        },
        highlights: [{ id: 'secret-row' }, { row: 0 }],
        action: function() {
            mastermind_tour_submit();
        },
        verify: function() {
            var row = guess_rows[0];
            return game_phase === PHASE_WON && guess_rows.length === 1 && row &&
                row.black === CODE_LENGTH && row.white === 0 && current_guess.length === 0;
        }
    }
];

export var mastermind_tour_active = false;
export var mastermind_tour_action_complete = false;
export var mastermind_tour_completed = false;
export var mastermind_tour_step_index = 0;
export var mastermind_tour_saved = null;
export var mastermind_tour_seen = false;
export var mastermind_tour_last_focus = null;

export function mastermind_tour_clamp_index(index) {
    return Math.max(0, Math.min(MASTERMIND_TOUR_STEPS.length - 1, index));
}

export function mastermind_tour_code(text) {
    if (text.length > CODE_LENGTH) {
        throw new Error('Code de démonstration trop long : ' + text);
    }
    var code = [];
    for (var i = 0; i < text.length; i++) {
        var value = LETTERS.indexOf(text.charAt(i));
        if (value < 0) {
            throw new Error('Couleur de démonstration invalide : ' + text.charAt(i));
        }
        code.push(value);
    }
    return code;
}

export function mastermind_tour_row(text, black, white) {
    var code = mastermind_tour_code(text);
    if (code.length !== CODE_LENGTH) {
        throw new Error('Ligne de démonstration incomplète : ' + text);
    }
    return { code: code, black: black, white: white };
}

export function mastermind_tour_current_is(text) {
    var expected = mastermind_tour_code(text);
    if (current_guess.length !== expected.length) {
        return false;
    }
    for (var i = 0; i < expected.length; i++) {
        if (current_guess[i] !== expected[i]) {
            return false;
        }
    }
    return true;
}

export function mastermind_tour_place(text) {
    var code = mastermind_tour_code(text);
    for (var i = 0; i < code.length; i++) {
        if (!place_color(code[i])) {
            throw new Error('Placement de démonstration impossible : ' + text.charAt(i));
        }
    }
}

export function mastermind_tour_submit() {
    if (!submit_guess()) {
        throw new Error('Validation de démonstration impossible.');
    }
}

export function mastermind_tour_apply_highlight() {
    if (typeof document === 'undefined') {
        return;
    }
    var previous = document.querySelectorAll('.mastermind-tour-spotlight');
    for (var i = 0; i < previous.length; i++) {
        previous[i].classList.remove('mastermind-tour-spotlight');
    }
    if (!mastermind_tour_active || mastermind_tour_completed) {
        return;
    }
    var highlights = MASTERMIND_TOUR_STEPS[mastermind_tour_step_index].highlights || [];
    highlights.forEach(function(highlight) {
        if (highlight.id) {
            var el = document.getElementById(highlight.id);
            if (el) {
                el.classList.add('mastermind-tour-spotlight');
            }
        }
        if (highlight.row !== undefined) {
            var rows = document.querySelectorAll('#rows .board-row');
            var row = rows[highlight.row];
            if (row) {
                var target = highlight.feedback ? row.querySelector('.feedback-grid') : row;
                if (target) {
                    target.classList.add('mastermind-tour-spotlight');
                }
            }
        }
    });
}

export function mastermind_tour_render_panel() {
    if (typeof document === 'undefined') {
        return;
    }
    var step = MASTERMIND_TOUR_STEPS[mastermind_tour_step_index];
    var progress = 'Étape ' + (mastermind_tour_step_index + 1) + ' sur ' + MASTERMIND_TOUR_STEPS.length +
        (mastermind_tour_action_complete ? ' · Action terminée' : '');
    document.getElementById('mastermind-tour-progress').textContent = mastermind_tour_completed ?
        'Démonstration terminée' : progress;
    document.getElementById('mastermind-tour-title').textContent = mastermind_tour_completed ?
        'À vous de jouer !' : step.title;
    document.getElementById('mastermind-tour-text').textContent = mastermind_tour_completed ?
        'La démonstration est terminée. Cliquez sur « Terminer » pour retrouver votre partie réelle.' :
        step.text;
    document.getElementById('btn-mastermind-tour-previous').disabled =
        mastermind_tour_completed ||
        (!mastermind_tour_action_complete && mastermind_tour_step_index === 0);
    var next = document.getElementById('btn-mastermind-tour-next');
    next.textContent = mastermind_tour_completed ? 'Terminer' :
        mastermind_tour_action_complete ? 'Continuer' :
        mastermind_tour_step_index === MASTERMIND_TOUR_STEPS.length - 1 ? 'Jouer et terminer' :
        step.action ? 'Jouer et continuer' : 'Suivant';
}

export function mastermind_tour_begin() {
    if (mastermind_tour_active || !secret_code) {
        return false;
    }
    mastermind_tour_saved = {
        secret_code: secret_code,
        guess_rows: guess_rows,
        current_guess: current_guess,
        game_phase: game_phase,
        save_suspended: game_save_suspended
    };
    mastermind_tour_active = true;
    mastermind_tour_action_complete = false;
    mastermind_tour_completed = false;
    set_game_save_suspended(true);
    return true;
}

export function mastermind_tour_install_step(index) {
    mastermind_tour_step_index = mastermind_tour_clamp_index(index);
    mastermind_tour_action_complete = false;
    mastermind_tour_completed = false;
    var spec = MASTERMIND_TOUR_STEPS[mastermind_tour_step_index].setup();
    set_secret_code(mastermind_tour_code(spec.secret));
    if (secret_code.length !== CODE_LENGTH) {
        throw new Error('Code secret de démonstration incomplet.');
    }
    set_guess_rows((spec.rows || []).map(function(row) {
        return { code: row.code.slice(), black: row.black, white: row.white };
    }));
    set_current_guess(mastermind_tour_code(spec.current || ''));
    set_game_phase(PHASE_PLAYING);
    render_game();
    mastermind_tour_apply_highlight();
    mastermind_tour_render_panel();
}

export function mastermind_tour_restore() {
    if (!mastermind_tour_active || !mastermind_tour_saved) {
        return;
    }
    var saved = mastermind_tour_saved;
    set_secret_code(saved.secret_code);
    set_guess_rows(saved.guess_rows);
    set_current_guess(saved.current_guess);
    set_game_phase(saved.game_phase);
    set_game_save_suspended(saved.save_suspended);
    mastermind_tour_active = false;
    mastermind_tour_action_complete = false;
    mastermind_tour_completed = false;
    mastermind_tour_step_index = 0;
    mastermind_tour_saved = null;
}

export function mastermind_tour_mark_seen() {
    mastermind_tour_seen = true;
    save_raw(MASTERMIND_TOUR_STORAGE_KEY, '1');
}

export function mastermind_tour_open() {
    if (mastermind_tour_active || !mastermind_tour_begin()) {
        return;
    }
    mastermind_tour_mark_seen();
    mastermind_tour_last_focus = document.activeElement;
    document.getElementById('game-section').classList.add('mastermind-tour-active');
    document.getElementById('mastermind-tour-panel').classList.remove('hidden');
    mastermind_tour_install_step(0);
    document.getElementById('mastermind-tour-panel').focus();
}

export function mastermind_tour_close() {
    if (!mastermind_tour_active) {
        return;
    }
    mastermind_tour_restore();
    document.getElementById('mastermind-tour-panel').classList.add('hidden');
    document.getElementById('game-section').classList.remove('mastermind-tour-active');
    mastermind_tour_apply_highlight();
    render_game();
    if (mastermind_tour_last_focus && mastermind_tour_last_focus !== document.body &&
        document.contains(mastermind_tour_last_focus)) {
        mastermind_tour_last_focus.focus();
    }
    mastermind_tour_last_focus = null;
}

export function mastermind_tour_maybe_open() {
    if (mastermind_tour_seen || load_raw(MASTERMIND_TOUR_STORAGE_KEY) === '1') {
        return false;
    }
    mastermind_tour_open();
    return mastermind_tour_active;
}

export function on_mastermind_tour_next() {
    if (!mastermind_tour_active) {
        return;
    }
    if (mastermind_tour_completed) {
        mastermind_tour_close();
        return;
    }
    if (mastermind_tour_action_complete) {
        mastermind_tour_action_complete = false;
        mastermind_tour_install_step(mastermind_tour_step_index + 1);
        return;
    }
    var step = MASTERMIND_TOUR_STEPS[mastermind_tour_step_index];
    try {
        if (step.action) {
            step.action();
            if (!step.verify()) {
                throw new Error('La démonstration a produit une position inattendue.');
            }
            if (mastermind_tour_step_index === MASTERMIND_TOUR_STEPS.length - 1) {
                mastermind_tour_completed = true;
            } else {
                mastermind_tour_action_complete = true;
            }
        } else if (mastermind_tour_step_index === MASTERMIND_TOUR_STEPS.length - 1) {
            mastermind_tour_completed = true;
        } else {
            mastermind_tour_install_step(mastermind_tour_step_index + 1);
            return;
        }
        mastermind_tour_apply_highlight();
        mastermind_tour_render_panel();
    } catch (error) {
        mastermind_tour_action_complete = false;
        if (typeof document !== 'undefined') {
            document.getElementById('game-status').textContent =
                'La démonstration n’a pas pu jouer cette action.';
        }
        mastermind_tour_apply_highlight();
        mastermind_tour_render_panel();
    }
}

export function on_mastermind_tour_previous() {
    if (!mastermind_tour_active || mastermind_tour_completed ||
        (!mastermind_tour_action_complete && mastermind_tour_step_index === 0)) {
        return;
    }
    mastermind_tour_install_step(mastermind_tour_action_complete ?
        mastermind_tour_step_index : mastermind_tour_step_index - 1);
}

// Wire the tour buttons only in the browser (this module is imported by
// game.mjs, loaded solely on game.html). Tests strip the module syntax and
// run headless; globalThis.__MASTERMIND_NO_BOOT__ skips the wiring too.
if (typeof document !== 'undefined' && !globalThis.__MASTERMIND_NO_BOOT__) {
    document.getElementById('btn-mastermind-tour').addEventListener('click', function() {
        tap_feedback();
        mastermind_tour_open();
    });
    document.getElementById('btn-mastermind-tour-exit').addEventListener('click', mastermind_tour_close);
    document.getElementById('btn-mastermind-tour-previous').addEventListener('click', on_mastermind_tour_previous);
    document.getElementById('btn-mastermind-tour-next').addEventListener('click', on_mastermind_tour_next);
    document.addEventListener('keydown', function(event) {
        if (event.key === 'Escape' && mastermind_tour_active) {
            event.preventDefault();
            event.stopImmediatePropagation();
            mastermind_tour_close();
        }
    });
}
