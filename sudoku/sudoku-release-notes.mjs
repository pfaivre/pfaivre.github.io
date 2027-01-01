/* sudoku-release-notes.mjs — release notes shown in the "Notes de version"
   modal, plus the current version derived from them. Newest first: a release
   prepends an entry here and bumps the CACHE name in sw.js to match — that
   pair IS the version bump (SUDOKU_VERSION follows the newest entry, so it
   cannot drift from the notes). User-facing text is French; straight
   apostrophes only. Notes are stored as plain text without list markers —
   the rendering layer adds those. Depends on sudoku-version.mjs; DOM-free. */

import { version_number } from './sudoku-version.mjs';

export var RELEASE_NOTES = [
    { version: 'v4',
        notes: [
            'Défi du jour : une nouvelle grille chaque jour, identique sur tous les appareils, sans indice, avec une difficulté qui alterne (facile, moyen, difficile).',
            'Rétablir : le bouton « Rétablir » rétablit le dernier coup annulé, tant qu\'aucun nouveau coup n\'a été joué.',
            'Vérifier : les conflits ne sont plus surlignés automatiquement ; le bouton « Vérifier » les révèle à la demande.',
            'Indices pédagogiques : le bouton « Indice » explique désormais la technique logique à appliquer (single nu, single caché, candidats verrouillés, paires, X-Wing) et surligne les cases concernées. Il ne compare jamais à la solution : un coup incorrect n\'est signalé que lorsqu\'il est prouvable depuis la grille.',
            'Correction : la génération des grilles respecte désormais la difficulté choisie — les grilles « Difficile » sont réellement difficiles.',
            'Icône : grille en gros plan inclinée à 45° sur un fond bleu dégradé, avec une variante « maskable » qui montre davantage de grille.',
            'Nouveautés : consultez les notes de version depuis le bouton « Nouveautés » en haut de la page.',
            'Le bouton « Nouveautés » reste orange tant que les nouveautés de la version en cours n\'ont pas été consultées.'
        ] }
];

// The running version is the newest release-notes entry: prepending an entry
// for a release is the version bump itself.
export var SUDOKU_VERSION = RELEASE_NOTES.length > 0 ? RELEASE_NOTES[0].version : '';

// Pure filter: the entries newer than `seen_version`, newest first, with no
// cap — every unseen version stays reachable. The notes array is an explicit
// input so tests can pass synthetic fixtures. No DOM — directly testable.
export function filter_release_notes(notes, seen_version) {
    var seen_num = version_number(seen_version);
    var shown = [];
    for (var i = 0; i < notes.length; i++) {
        if (version_number(notes[i].version) > seen_num) {
            shown.push(notes[i]);
        }
    }
    return shown;
}
