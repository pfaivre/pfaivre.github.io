/**
 * Sudoku — guided tour.
 *
 * Interactive step-by-step introduction to the game. The tour temporarily
 * replaces the game state with a demo puzzle, then restores the player's
 * real game when the tour ends. Persistence is suspended during the tour.
 *
 * Imported by sudoku-ui.mjs. Circular import with the engine is safe:
 * all cross-module access happens at call time, never at evaluation time.
 * ES module imports are read-only, so state replacement goes through the
 * engine's setters.
 */

import { save_raw, load_raw } from '../storage.mjs';
import {
    EMPTY, PHASE_PLAYING, PHASE_WON,
    puzzle, solution, grid, given, history, redo_stack, phase, selected, difficulty, daily_date,
    hints_enabled, highlights_enabled, hint_cell, hint_value, save_suspended,
    set_puzzle, set_solution, set_grid, set_given, set_history, set_redo_stack,
    set_phase, set_selected, set_difficulty, set_daily_date,
    set_hints_enabled, set_highlights_enabled,
    set_hint_cell, set_hint_value, set_save_suspended,
    place_value, undo, clear_hint, explain_hint, find_conflicts
} from './sudoku-engine.mjs';
import { render_board, reset_win_animation, set_conflict_set, conflict_set, set_hint_info, hint_info, update_hint_button } from './sudoku-ui.mjs';

export var SUDOKU_TOUR_STORAGE_KEY = 'sudoku-guided-tour-seen';

// Demo puzzle: a classic easy Sudoku with a known unique solution.
// Index = row * 9 + col, 0 = empty.
var DEMO_SOLUTION = [
    5, 3, 4, 6, 7, 8, 9, 1, 2,
    6, 7, 2, 1, 9, 5, 3, 4, 8,
    1, 9, 8, 3, 4, 2, 5, 6, 7,
    8, 5, 9, 7, 6, 1, 4, 2, 3,
    4, 2, 6, 8, 5, 3, 7, 9, 1,
    7, 1, 3, 9, 2, 4, 8, 5, 6,
    9, 6, 1, 5, 3, 7, 2, 8, 4,
    2, 8, 7, 4, 1, 9, 6, 3, 5,
    3, 4, 5, 2, 8, 6, 1, 7, 9
];

var DEMO_PUZZLE = [
    5, 3, 0, 0, 7, 0, 0, 0, 0,
    6, 0, 0, 1, 9, 5, 0, 0, 0,
    0, 9, 8, 0, 0, 0, 0, 6, 0,
    8, 0, 0, 0, 6, 0, 0, 0, 3,
    4, 0, 0, 8, 0, 3, 0, 0, 1,
    7, 0, 0, 0, 2, 0, 0, 0, 6,
    0, 6, 0, 0, 0, 0, 2, 8, 0,
    0, 0, 0, 4, 1, 9, 0, 0, 5,
    0, 0, 0, 0, 8, 0, 0, 7, 9
];

// Cell indices for demo actions (row * 9 + col).
// Cell (0,2) = index 2: empty in puzzle, solution is 4.
// Cell (0,3) = index 3: empty in puzzle, solution is 6.
var DEMO_CELL_A = 2;   // row 0, col 2 — solution: 4
var DEMO_CELL_B = 3;   // row 0, col 3 — solution: 6

var DEMO_ALMOST_COMPLETE = DEMO_SOLUTION.slice();
DEMO_ALMOST_COMPLETE[DEMO_CELL_A] = 0;

export var SUDOKU_TOUR_STEPS = [
    {
        id: 'objectif',
        title: 'Bienvenue dans Sudoku',
        text: 'Remplissez la grille 9×9 avec les chiffres 1 à 9 : chaque ligne, chaque colonne et chaque bloc 3×3 doit contenir tous les chiffres une seule fois. Cette démonstration utilise une fausse partie : votre partie réelle sera restaurée à la fin.',
        setup: function() {
            return { puzzle: DEMO_PUZZLE, solution: DEMO_SOLUTION };
        },
        highlights: [{ id: 'board' }],
        verify: function() {
            return puzzle !== null && phase === PHASE_PLAYING;
        }
    },
    {
        id: 'grille',
        title: 'La grille',
        text: 'La grille contient 9 lignes, 9 colonnes et 9 blocs de 3×3. Les chiffres déjà placés (en gras) sont des indices : ils ne peuvent pas être modifiés. Les cases vides sont à remplir.',
        setup: function() {
            return { puzzle: DEMO_PUZZLE, solution: DEMO_SOLUTION };
        },
        highlights: [{ id: 'board' }, { cell: 0 }, { cell: 2 }],
        verify: function() {
            return given[0] === true && given[2] === false;
        }
    },
    {
        id: 'selection',
        title: 'Sélectionnez une case',
        text: 'Cliquez sur une case vide pour la sélectionner. Les cases de la même ligne, colonne et bloc sont mises en évidence par un contour pointillé. Cliquez sur « Jouer et continuer » pour sélectionner la case en haut à gauche.',
        setup: function() {
            return { puzzle: DEMO_PUZZLE, solution: DEMO_SOLUTION };
        },
        highlights: [{ cell: DEMO_CELL_A }],
        action: function() {
            set_selected(DEMO_CELL_A);
        },
        verify: function() {
            return selected === DEMO_CELL_A;
        }
    },
    {
        id: 'placement',
        title: 'Placez un chiffre',
        text: 'Avec une case sélectionnée, cliquez sur un chiffre du clavier (ou appuyez sur la touche correspondante) pour le placer. Cliquez sur « Jouer et continuer » pour placer 4 dans la case sélectionnée.',
        setup: function() {
            return { puzzle: DEMO_PUZZLE, solution: DEMO_SOLUTION, selected: DEMO_CELL_A };
        },
        highlights: [{ id: 'number-pad' }, { cell: DEMO_CELL_A }],
        action: function() {
            if (!place_value(DEMO_CELL_A, 4)) {
                throw new Error('Placement de démonstration impossible.');
            }
        },
        verify: function() {
            return grid[DEMO_CELL_A] === 4 && history.length === 1;
        }
    },
    {
        id: 'conflits',
        title: 'Détectez les conflits',
        text: 'Les conflits ne sont signalés que sur demande : le bouton « Vérifier » colore en rouge les cases en conflit. Ici, placer 3 dans la case sélectionnée crée un conflit avec le 3 voisin, puis « Vérifier » le révèle. Cliquez sur « Jouer et continuer » pour voir.',
        setup: function() {
            return { puzzle: DEMO_PUZZLE, solution: DEMO_SOLUTION, selected: DEMO_CELL_B };
        },
        highlights: [{ cell: DEMO_CELL_B }, { cell: 1 }, { id: 'btn-check' }],
        action: function() {
            // Place 3 at cell B (index 3). Cell 1 already has 3 in the same row,
            // then reveal the conflict as the « Vérifier » button would.
            if (!place_value(DEMO_CELL_B, 3)) {
                throw new Error('Placement de conflit impossible.');
            }
            set_conflict_set(find_conflicts(grid));
        },
        verify: function() {
            return grid[DEMO_CELL_B] === 3 && grid[1] === 3 && conflict_set.size > 0;
        }
    },
    {
        id: 'indices',
        title: 'Utilisez les indices',
        text: 'Le bouton « Indice » explique la prochaine étape logique : un texte sous la grille décrit une technique simple, la case concernée est surlignée et un fantôme du chiffre à placer apparaît. Cliquez sur « Jouer et continuer » pour demander un indice. Le fantôme disparaît dès que vous interagissez avec la grille.',
        setup: function() {
            return { puzzle: DEMO_PUZZLE, solution: DEMO_SOLUTION };
        },
        highlights: [{ id: 'btn-hint' }],
        action: function() {
            var result = explain_hint();
            if (!result || result.type !== 'technique') {
                throw new Error('Indice de démonstration impossible.');
            }
            set_hint_info(result);
        },
        verify: function() {
            return hint_cell >= 0 && hint_value >= 1 && hint_value <= 9;
        }
    },
    {
        id: 'annuler',
        title: 'Annulez un coup',
        text: 'Le bouton « Annuler » retire le dernier chiffre placé. Cliquez sur « Jouer et continuer » pour annuler le conflit précédent.',
        setup: function() {
            return { puzzle: DEMO_PUZZLE, solution: DEMO_SOLUTION, pre_place: [{ index: DEMO_CELL_B, value: 3 }] };
        },
        highlights: [{ id: 'btn-undo' }],
        action: function() {
            clear_hint();
            if (!undo()) {
                throw new Error('Annulation de démonstration impossible.');
            }
        },
        verify: function() {
            return grid[DEMO_CELL_B] === EMPTY;
        }
    },
    {
        id: 'gagne',
        title: 'Complétez la grille',
        text: 'La partie est gagnée quand toutes les cases sont remplies sans conflit. Les cases s\'animent alors en vague diagonale. Placez le dernier chiffre pour voir l\'animation, puis cliquez sur « Terminer » pour retrouver votre partie.',
        setup: function() {
            return { puzzle: DEMO_ALMOST_COMPLETE, solution: DEMO_SOLUTION };
        },
        highlights: [{ id: 'board' }],
        action: function() {
            if (!place_value(DEMO_CELL_A, 4)) {
                throw new Error('Placement final impossible.');
            }
        },
        verify: function() {
            return phase === PHASE_WON;
        }
    }
];

export var sudoku_tour_active = false;
export var sudoku_tour_action_complete = false;
export var sudoku_tour_completed = false;
export var sudoku_tour_step_index = 0;
export var sudoku_tour_saved = null;
export var sudoku_tour_seen = false;
export var sudoku_tour_last_focus = null;

export function sudoku_tour_clamp_index(index) {
    return Math.max(0, Math.min(SUDOKU_TOUR_STEPS.length - 1, index));
}

/* ---------- highlight ---------- */

export function sudoku_tour_apply_highlight() {
    if (typeof document === 'undefined') return;
    var previous = document.querySelectorAll('.sudoku-tour-spotlight');
    for (var i = 0; i < previous.length; i++) {
        previous[i].classList.remove('sudoku-tour-spotlight');
    }
    if (!sudoku_tour_active || sudoku_tour_completed) return;
    var highlights = SUDOKU_TOUR_STEPS[sudoku_tour_step_index].highlights || [];
    highlights.forEach(function(highlight) {
        if (highlight.id) {
            var el = document.getElementById(highlight.id);
            if (el) el.classList.add('sudoku-tour-spotlight');
        }
        if (highlight.cell !== undefined) {
            var cells = document.querySelectorAll('#board .sudoku-cell');
            var cell = cells[highlight.cell];
            if (cell) cell.classList.add('sudoku-tour-spotlight');
        }
    });
}

/* ---------- panel rendering ---------- */

export function sudoku_tour_render_panel() {
    if (typeof document === 'undefined') return;
    var step = SUDOKU_TOUR_STEPS[sudoku_tour_step_index];
    var progress = 'Étape ' + (sudoku_tour_step_index + 1) + ' sur ' + SUDOKU_TOUR_STEPS.length +
        (sudoku_tour_action_complete ? ' · Action terminée' : '');
    document.getElementById('sudoku-tour-progress').textContent = sudoku_tour_completed ?
        'Démonstration terminée' : progress;
    document.getElementById('sudoku-tour-title').textContent = sudoku_tour_completed ?
        'À vous de jouer !' : step.title;
    document.getElementById('sudoku-tour-text').textContent = sudoku_tour_completed ?
        'La démonstration est terminée. Cliquez sur « Terminer » pour retrouver votre partie réelle.' :
        step.text;
    document.getElementById('btn-sudoku-tour-previous').disabled =
        sudoku_tour_completed ||
        (!sudoku_tour_action_complete && sudoku_tour_step_index === 0);
    var next = document.getElementById('btn-sudoku-tour-next');
    next.textContent = sudoku_tour_completed ? 'Terminer' :
        sudoku_tour_action_complete ? 'Continuer' :
        sudoku_tour_step_index === SUDOKU_TOUR_STEPS.length - 1 ? 'Jouer et terminer' :
        step.action ? 'Jouer et continuer' : 'Suivant';
}

/* ---------- state save / restore ---------- */

export function sudoku_tour_begin() {
    if (sudoku_tour_active || !puzzle) return false;
    sudoku_tour_saved = {
        puzzle: puzzle ? puzzle.slice() : null,
        solution: solution ? solution.slice() : null,
        grid: grid ? grid.slice() : null,
        given: given ? given.slice() : null,
        history: history ? history.slice() : null,
        redo_stack: redo_stack ? redo_stack.slice() : null,
        phase: phase,
        selected: selected,
        difficulty: difficulty,
        daily_date: daily_date,
        hints_enabled: hints_enabled,
        highlights_enabled: highlights_enabled,
        hint_cell: hint_cell,
        hint_value: hint_value,
        hint_info: hint_info,
        save_suspended: save_suspended
    };
    sudoku_tour_active = true;
    sudoku_tour_action_complete = false;
    sudoku_tour_completed = false;
    set_save_suspended(true);
    return true;
}

export function sudoku_tour_install_step(index) {
    sudoku_tour_step_index = sudoku_tour_clamp_index(index);
    sudoku_tour_action_complete = false;
    sudoku_tour_completed = false;
    var spec = SUDOKU_TOUR_STEPS[sudoku_tour_step_index].setup();

    set_puzzle(spec.puzzle.slice());
    set_solution(spec.solution.slice());
    set_grid(spec.puzzle.slice());
    set_given(spec.puzzle.map(function(v) { return v !== EMPTY; }));
    set_history([]);
    set_redo_stack([]);
    set_conflict_set(new Set());
    set_hint_info(null);
    set_phase(PHASE_PLAYING);
    set_selected(spec.selected !== undefined ? spec.selected : -1);
    set_difficulty('easy');
    set_daily_date(null);
    set_hint_cell(-1);
    set_hint_value(0);
    set_hints_enabled(true);
    set_highlights_enabled(true);
    // The demo enables hints even on a daily game: sync the button visibility.
    update_hint_button();

    // Pre-place any demo moves specified by the step.
    if (spec.pre_place) {
        spec.pre_place.forEach(function(move) {
            place_value(move.index, move.value);
        });
    }

    // Re-render via the UI module's render function.
    if (typeof document !== 'undefined') {
        reset_win_animation();
        render_board();
    }
    sudoku_tour_apply_highlight();
    sudoku_tour_render_panel();
}

export function sudoku_tour_restore() {
    if (!sudoku_tour_active || !sudoku_tour_saved) return;
    var saved = sudoku_tour_saved;
    set_puzzle(saved.puzzle);
    set_solution(saved.solution);
    set_grid(saved.grid);
    set_given(saved.given);
    set_history(saved.history);
    set_redo_stack(saved.redo_stack || []);
    set_phase(saved.phase);
    set_selected(saved.selected);
    set_difficulty(saved.difficulty);
    set_daily_date(saved.daily_date || null);
    set_hints_enabled(saved.hints_enabled);
    set_highlights_enabled(saved.highlights_enabled);
    set_hint_cell(saved.hint_cell);
    set_hint_value(saved.hint_value);
    set_save_suspended(saved.save_suspended);
    // Demo conflicts must not linger on the restored player board.
    set_conflict_set(new Set());
    // Restore the hint display with its ghost: an orphan ghost without its
    // explanation would confuse the player.
    set_hint_info(saved.hint_info || null);
    update_hint_button();
    sudoku_tour_active = false;
    sudoku_tour_action_complete = false;
    sudoku_tour_completed = false;
    sudoku_tour_step_index = 0;
    sudoku_tour_saved = null;
}

/* ---------- open / close ---------- */

export function sudoku_tour_mark_seen() {
    sudoku_tour_seen = true;
    save_raw(SUDOKU_TOUR_STORAGE_KEY, '1');
}

export function sudoku_tour_open() {
    if (sudoku_tour_active || !sudoku_tour_begin()) return;
    if (typeof document === 'undefined') return;
    sudoku_tour_mark_seen();
    sudoku_tour_last_focus = document.activeElement;
    document.getElementById('game-section').classList.add('sudoku-tour-active');
    document.getElementById('sudoku-tour-panel').classList.remove('hidden');
    sudoku_tour_install_step(0);
    document.getElementById('sudoku-tour-panel').focus();
}

export function sudoku_tour_close() {
    if (!sudoku_tour_active) return;
    sudoku_tour_restore();
    if (typeof document === 'undefined') return;
    document.getElementById('sudoku-tour-panel').classList.add('hidden');
    document.getElementById('game-section').classList.remove('sudoku-tour-active');
    sudoku_tour_apply_highlight();
    render_board();
    if (sudoku_tour_last_focus && sudoku_tour_last_focus !== document.body &&
        document.contains(sudoku_tour_last_focus)) {
        sudoku_tour_last_focus.focus();
    }
    sudoku_tour_last_focus = null;
}

export function sudoku_tour_maybe_open() {
    if (sudoku_tour_seen || load_raw(SUDOKU_TOUR_STORAGE_KEY) === '1') {
        return false;
    }
    sudoku_tour_open();
    return sudoku_tour_active;
}

/* ---------- navigation ---------- */

export function on_sudoku_tour_next() {
    if (!sudoku_tour_active) return;
    if (sudoku_tour_completed) {
        sudoku_tour_close();
        return;
    }
    if (sudoku_tour_action_complete) {
        sudoku_tour_action_complete = false;
        sudoku_tour_install_step(sudoku_tour_step_index + 1);
        return;
    }
    var step = SUDOKU_TOUR_STEPS[sudoku_tour_step_index];
    try {
        if (step.action) {
            step.action();
            if (!step.verify()) {
                throw new Error('La démonstration a produit une position inattendue.');
            }
            if (sudoku_tour_step_index === SUDOKU_TOUR_STEPS.length - 1) {
                sudoku_tour_completed = true;
            } else {
                sudoku_tour_action_complete = true;
            }
        } else if (sudoku_tour_step_index === SUDOKU_TOUR_STEPS.length - 1) {
            sudoku_tour_completed = true;
        } else {
            sudoku_tour_install_step(sudoku_tour_step_index + 1);
            return;
        }
        render_board();
        sudoku_tour_apply_highlight();
        sudoku_tour_render_panel();
    } catch (error) {
        sudoku_tour_action_complete = false;
        if (typeof document !== 'undefined') {
            document.getElementById('status').textContent =
                'La démonstration n’a pas pu jouer cette action.';
        }
        render_board();
        sudoku_tour_apply_highlight();
        sudoku_tour_render_panel();
    }
}

export function on_sudoku_tour_previous() {
    if (!sudoku_tour_active || sudoku_tour_completed ||
        (!sudoku_tour_action_complete && sudoku_tour_step_index === 0)) {
        return;
    }
    sudoku_tour_install_step(sudoku_tour_action_complete ?
        sudoku_tour_step_index : sudoku_tour_step_index - 1);
}
