import { version_number } from './mastermind-version.mjs';

export var RELEASE_NOTES = [
    { version: 'v12',
        notes: [
            'Solveur : correction des essais terminés, calcul des suggestions optimisé et saisie clavier fiabilisée.',
            'Partie : restauration des sauvegardes validée et fonctionnement hors ligne fiabilisé.',
            'Accessibilité : navigation clavier et affichage mobile améliorés.',
            'Pions : lettres blanches rétablies sur toutes les couleurs de la palette.',
            'Visite guidée : pions animés depuis la palette, surbrillance dorée pulsée et focus clavier préservé.',
            'En-tête : lien de changement de mode placé à côté de « Nouveautés » et mise en page mobile ajustée.',
            'Notes de version : modal accessible, badges « Nouveau » et suivi des versions non lues.'
        ] }
];

export var MASTERMIND_VERSION = RELEASE_NOTES.length > 0 ? RELEASE_NOTES[0].version : '';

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
