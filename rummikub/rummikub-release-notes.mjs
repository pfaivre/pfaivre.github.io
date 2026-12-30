/* rummikub-release-notes.mjs — release notes shown in the "Notes de version"
   modal, plus the current version derived from them. Newest first: a release
   prepends an entry here and bumps the CACHE name in sw.js to match — that
   pair IS the version bump (RUMMIKUB_VERSION follows the newest entry, so it
   cannot drift from the notes). User-facing text is French; straight
   apostrophes only. Notes are stored as plain text without list markers —
   the rendering layer adds those. Depends on rummikub-version.mjs; DOM-free. */

import { version_number } from './rummikub-version.mjs';

export var RELEASE_NOTES = [
    { version: 'v14',
        notes: [
            'Les adversaires IA ont des prénoms tirés au hasard (« IA Camille », « IA Théo »…)',
            'Bouton « Annuler le coup » : annule le dernier déplacement de tuile sans tout annuler.',
            'Bouton « Signaler un bug » : copie l\'état de la partie pour nous aider à reproduire un problème.',
            'Les tuiles dernièrement déplacées sont maintenant signalées par un point doré pour les tuiles jouées et un point gris pour les tuiles de la table déplacées',
            'Correction : le surlignage des tuiles sélectionnées s\'affiche mieux sur Chrome Android.',
            'Correction : « Jouer le coup » ne bloque plus la pioche quand aucun coup n\'est trouvé, et charger une partie avec des tuiles identiques (jokers…) restaure l\'état exact.',
            'Dans les notes de version, un badge « Nouveau » signale les versions pas encore consultées sur cet appareil.',
            'Mode sombre : l\'orange des tuiles tire moins sur le jaune.'
        ] },
    { version: 'v13',
        notes: [
            'Ajout des notes de versions.',
            'Glisser-déposer tactile amélioré : zone de dépôt lumineuse qui pulse, groupe surligné au survol.',
            'Visite guidée : surbrillance dorée avec halo lumineux et pulsation.'
        ] },
    { version: 'v12',
        notes: [
            'Neuf étapes de visite guidée pour découvrir les règles.',
            'Mode contre l\'IA : 1 à 3 adversaires, trois niveaux de difficulté.',
            'Indice et jeu automatique pour explorer les coups possibles.',
            'Sauvegarde locale : retrouvez votre partie en rechargeant.'
        ] }
];

// The running version is the newest release-notes entry: prepending an entry
// for a release is the version bump itself.
export var RUMMIKUB_VERSION = RELEASE_NOTES.length > 0 ? RELEASE_NOTES[0].version : '';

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
