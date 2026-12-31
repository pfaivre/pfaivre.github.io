import { version_number } from './mastermind-version.mjs';

export var RELEASE_NOTES = [
    { version: 'v12',
        notes: [
            'Solveur : correction des essais terminés et calcul des suggestions optimisé.',
            'Accessibilité : contraste des pions, navigation clavier et affichage mobile améliorés.',
            'Partie : restauration des sauvegardes validée et fonctionnement hors ligne fiabilisé.',
            'Ajout du workflow de release et des notes de version avec suivi des nouveautés non lues.'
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
