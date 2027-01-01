// Release notes shown in the settings "Notes de version" modal.
// Newest first. The v55 entry covers every commit since the last published
// build (main's v45): the branch bumped the version file v45 -> v49 -> v55
// without publishing, so one entry spans the whole range. Older entries
// were drafted from main's published history — the version file on main
// jumped within single commits (v30 -> v34, v38 -> v42), so the listed
// versions are the distinct committed build versions, not every integer.
// The modal lists at most RELEASE_NOTES_CAP entries, so a future release
// just prepends an entry here (and bumps AG_VERSION).
// Every string stays inside FONT_CHARSET (src/render/text.mjs) — audited by
// tests/test-font.js. Straight apostrophes only, no guillemets.
export const RELEASE_NOTES_CAP = 8;

export const RELEASE_NOTES = [
    { version: 'v61',
        notes: [
            '- Boutons de niveaux : décors saisonniers mis en cache à l\'échelle 1 et aux translations entières.',
            '- Étoiles, focus, survol et pression restent dynamiques ; les transformations fractionnaires gardent le rendu direct.',
            '- Échelle fractionnaire : les boutons gardent leur bois et leurs commandes, sans neige ni feuilles.',
        ] },
    { version: 'v60',
        notes: [
            '- Accessibilité : plateau décrit ligne par ligne et curseur clavier annoncé.',
            '- Option Minuteur désactivé : jeu sans chrono, sans bonus de temps et avec l\'étoile de temps.',
            '- Clavier : Maj+Tab sans focus sélectionne le dernier contrôle.',
            '- Défilement : retour au bord après un dépassement, même avec élan.',
            '- Audio : interrupteurs audibles et carotte silencieuse quand le son est coupé.',
            '- Sauvegardes anciennes : migration et guides de mécanique corrigés.',
            '- Documentation technique et branches de version corrigées.',
        ] },
    { version: 'v59',
        notes: [
            '- Boutons de niveaux : détails saisonniers (neige en hiver, feuilles en automne).',
            '- Boutons verrouillés et étoiles vides semi-transparents.',
            '- Splash quand Toudou tombe à l\'eau côté sud.',
            '- Interrupteurs requis dans la solution.',
            '- Budget de flèches ajusté au plus court chemin.',
            '- Premiers niveaux : trajets plus courts et plus simples.',
            '- Guide, fin de niveau et réglages : textes sans ombre.',
            '- Boutique : correctifs d\'affichage (message, icône pièce).',
        ] },
    { version: 'v58',
        notes: [
            '- Nouveaux décors : automne aux niveaux 7-12, hiver aux niveaux 13-18.',
            '- En hiver : neige, eau glacée, sans fleurs ni papillons.',
            '- Coins des boutons, panneaux et cases adoucis d\'un pixel.',
        ] },
    { version: 'v57',
        notes: [
            '- Nouvel artwork pour le titre.',
            '- Listes (niveaux, boutique, réglages) : défilement synchronisé au pixel près.',
            '- Boutique : la liste des articles est limitée en largeur et centrée sur grand écran.',
            '- Boutique : le bouton Retour passe en bas, comme sur les autres pages.',
            '- Réglages : le bouton Retour passe en bas, comme sur les autres pages.',
            '- Texte : espacement proportionnel des lettres, plus compact et lisible.',
        ] },
    { version: 'v56',
        notes: [
            '- Zoom du plateau de jeu : molette, pincement ou clavier.',
            '- La direction initiale de Toudou est indiquée sur le plateau.',
            '- Correction du placement des carottes.',
        ] },
    { version: 'v55',
        notes: [
            '- Échelle pixel unique et entière : sprites, décors et halos nets à toutes les tailles.',
            '- Menus plus fluides : arrière-plans en cache, fini les reconstructions à chaque écran.',
            '- Petits écrans : commandes, niveaux et textes restent lisibles sans chevauchement.',
            '- Guide : scènes d\'aperçu alignées sur la grille pixel.',
            '- Page de réglages améliorée.',
            '- Ajout des notes de version.',
            '- Refonte de l\'architecture en modules ES.'
        ] },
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
