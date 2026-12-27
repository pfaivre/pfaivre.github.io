// Release notes shown in the settings "Notes de version" modal.
// Newest first. Drafted from the published build history (main): each entry
// covers the commits since the previous published build version — the version
// file on main jumped within single commits (v30 -> v34, v38 -> v42), so the
// listed versions are the distinct committed build versions, not every integer.
// The modal lists at most RELEASE_NOTES_CAP entries, so a future release just
// prepends an entry here (and bumps AG_VERSION).
// Every string stays inside FONT_CHARSET (src/render/text.mjs) — audited by
// tests/test-font.js. Straight apostrophes only, no guillemets.
export const RELEASE_NOTES_CAP = 5;

export const RELEASE_NOTES = [
    { version: 'v45',
        notes: ['Le halo lumineux épouse enfin la silhouette des sprites sur iPhone.'] },
    { version: 'v44',
        notes: ['Le halo des légumes ne forme plus un carré sur iOS (atlas RGBA).'] },
    { version: 'v43',
        notes: ['Halo des légumes : fini le carré dû aux translations fractionnaires.'] },
    { version: 'v42',
        notes: ['Barre du bas récupérée sur iPhone, lignes de sprites et flash au redimensionnement corrigés.'] },
    { version: 'v38',
        notes: ['Correctifs d\'affichage : encoche, cadres et redimensionnement fiabilisés.'] }
];
