// Theme debug page logic — pure factory, no DOM and no imports: every
// dependency is injected, so tests/test-debug-themes.js can evaluate this
// file bare (mjsToClassic + new Function) with the same injected
// dependencies the browser page passes. The page itself is debug/themes.html;
// it boots the real bakes and the real atlas there and calls back into these
// helpers for everything measurable.
//
// Conventions: data_rows values are plain strings; the page renders every
// #rrggbb token it finds as a color swatch next to its code.

export function createThemesDebug(deps) {
    var THEME_ORDER = deps.THEME_ORDER;
    var THEME_BAND_SIZE = deps.THEME_BAND_SIZE;
    var theme_for_tier = deps.theme_for_tier;

    // Sprite frames previewed per theme — the four bushes (the frost-cap
    // sentinels live there) plus one representative per recolor family.
    // Tile blobs chosen for ink coverage (blob00 is the fullest grass tile,
    // blob23 a full cut/wall tile).
    var PREVIEW_SPRITES = ['bush-a', 'bush-b', 'bush-c', 'bush-d', 'tuft',
        'flower-1', 'tile-grass-blob00', 'tile-cut-blob23', 'tile-wall-blob23',
        'wall-down', 'start-chevron'];

    // [label, value] rows describing everything a theme drives. Hex tokens
    // stay raw: the page turns them into swatches.
    function data_rows(theme) {
        var g = theme.grass;
        var isl = theme.island;
        return [
            ['id', theme.id],
            ['herbe (échelle)', g.ladder.join(' ')],
            ['eau base', theme.water.base],
            ['eau deep', theme.water.deep],
            ['eau crest', theme.water.crest],
            ['eau crestHi', theme.water.crestHi],
            ['marge canvas (CSS)', theme.water.base],
            ['reflets (glints)', theme.glints.filter(function(s) { return !!s; }).join(' ')],
            ['îlot frange', [isl.fringeDark, isl.fringeMid, isl.fringeLit,
                isl.fringeBase].join(' ')],
            ['îlot falaise', [isl.cliffDark, isl.cliffMid, isl.cliffLit,
                isl.cliffHi].join(' ')],
            ["ligne d'eau", isl.waterline],
            ['ombre de case', theme.cellShade],
            ["bande d'ombre", theme.shadowBand],
            ['ombre au sol', theme.groundShadow.map(function(s) {
                return s[0] + ' ' + s[1];
            }).join(' | ')],
            ['couleurs de feuilles', theme.leafColors.join(' ')],
            ['liseré de feuille', theme.leafRim],
            ['fleurs', theme.flowers ? 'oui' : 'non'],
            ['papillon', theme.butterfly ? 'oui' : 'non'],
            ['règles de recoloration', String(theme.recolor.length)]
        ];
    }

    // Level bands: which theme each band of THEME_BAND_SIZE levels uses,
    // derived through the real theme_for_tier. Tiers past the last band
    // clamp to the last theme, shown as an extra row when nLevels exceeds
    // the covered range.
    function band_rows(nLevels) {
        var rows = [];
        var n = Math.max(0, nLevels | 0);
        for (var i = 0; i < THEME_ORDER.length; i++) {
            var first = i * THEME_BAND_SIZE + 1;
            if (first > n) { break; }
            var last = Math.min((i + 1) * THEME_BAND_SIZE, n);
            rows.push({ levels: first + '-' + last,
                theme: theme_for_tier(i * THEME_BAND_SIZE).id });
        }
        var covered = THEME_ORDER.length * THEME_BAND_SIZE;
        if (n > covered) {
            rows.push({ levels: (covered + 1) + '+',
                theme: theme_for_tier(covered).id + ' (clamp)' });
        }
        return rows;
    }

    return { PREVIEW_SPRITES: PREVIEW_SPRITES, data_rows: data_rows,
        band_rows: band_rows };
}
