/* ataxx-release-notes.mjs — release notes shown in the "Notes de version"
   modal, plus the current version derived from them. Newest first: a release
   prepends an entry here and bumps the CACHE name in sw.js to match — that
   pair IS the version bump (ATAXX_VERSION follows the newest entry, so it
   cannot drift from the notes). User-facing text is French; straight
   apostrophes only. Notes are stored as plain text without list markers —
   the rendering layer adds those. Depends on ataxx-version.mjs; DOM-free. */

import { version_number } from './ataxx-version.mjs';

export var RELEASE_NOTES = [
    { version: 'v26',
        notes: [
            'Nouveautés : consultez les notes de version depuis le bouton « Nouveautés » en haut de la page.',
            'Le surlignage du guide interactif brille désormais d\'une lueur dorée pulsée, plus visible en mode sombre.',
            'Correction : les surbrillances (joueur courant, dernier coup, option sélectionnée) s\'affichent désormais sur Chrome Android.',
            'Tests modernisés : chargement natif des modules ES, sans transformation du code source.'
        ] },
    { version: 'v25',
        notes: [
            'Correction : une erreur temporaire du worker IA ne désactive plus définitivement l\'adversaire.',
            'Correction : la validation des parties sauvegardées rejette les entrées invalides au lieu de les filtrer silencieusement.',
            'Correction : le guide ne plante plus au chargement si un bouton est absent de la page.',
            'Fiabilisation interne du moteur de recherche IA (tampons de travail isolés par appel).'
        ] }
];

// The running version is the newest release-notes entry: prepending an entry
// for a release is the version bump itself.
export var ATAXX_VERSION = RELEASE_NOTES.length > 0 ? RELEASE_NOTES[0].version : '';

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
