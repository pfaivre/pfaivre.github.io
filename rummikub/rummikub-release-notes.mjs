/* rummikub-release-notes.mjs — release notes shown in the "Notes de version"
   modal. Newest first. The modal lists at most RELEASE_NOTES_CAP entries,
   so a future release just prepends an entry here (and bumps
   RUMMIKUB_VERSION in rummikub-version.mjs + CACHE in sw.js).
   User-facing text is French; straight apostrophes only. Notes are stored
   as plain text without list markers — the rendering layer adds those. */

export var RELEASE_NOTES_CAP = 8;

export var RELEASE_NOTES = [
    { version: 'v12',
        notes: [
            'Neuf étapes de visite guidée pour découvrir les règles.',
            'Mode contre l\'IA : 1 à 3 adversaires, trois niveaux de difficulté.',
            'Indice et jeu automatique pour explorer les coups possibles.',
            'Sauvegarde locale : retrouvez votre partie en rechargeant.'
        ] }
];
