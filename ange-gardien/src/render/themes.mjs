// Environment themes: pure data tables and lookups for the per-band map
// environments (SPEC §3.4, §7.1). Leaf module — zero imports.
//
// Every 6 levels (THEME_BAND_SIZE) the map environment changes: tiers 0-5
// (levels 1-6) meadow, 6-11 (7-12) autumn, 12-17 (13-18) winter. Themes are
// purely cosmetic: game rules, object semantics and sprite shapes never
// change — only palettes, procedural-bake colors and per-sprite-rect recolor
// maps. Gameplay-critical sprites (carrot, mines, coins, vegetables, Toudou,
// arrows, katana, halo, fonts, UI) are NEVER matched by a recolor rule; the
// audit test in tests/test-themes.js pins that.
//
// The meadow theme carries today's exact constants (grass.mjs GRASS_*,
// renderer.mjs W_*, background.mjs island literals, board.mjs cell shade,
// sprites.mjs ground-shadow stops, particles.mjs leaf colors): the golden
// bake tests cross-pin them byte-identically, so a drifted meadow value
// fails there, not here.

export const THEME_BAND_SIZE = 6;
export const THEME_ORDER = ['meadow', 'autumn', 'winter'];

// A grass palette drives bake_grass_field (grass.mjs): the 9-tone ladder
// (dark to light) plus the named roles the baker samples. `index` maps each
// ladder tone to its position (the baker's per-pixel jitter walks the ladder).
function grass_palette(roles) {
    var ladder = [roles.deep, roles.deep2, roles.shade, roles.shade2, roles.base,
        roles.base2, roles.sun, roles.sun2, roles.hi];
    var index = {};
    ladder.forEach(function(t, i) { index[t] = i; });
    return { base: roles.base, shade: roles.shade, deep: roles.deep,
        sun: roles.sun, hi: roles.hi, deep2: roles.deep2, shade2: roles.shade2,
        base2: roles.base2, sun2: roles.sun2, ladder: ladder, index: index };
}

// recolor rules: { prefix, map } matches every frame whose name starts with
// `prefix`; { names, map } matches exactly the listed frames. `map` maps
// source hex (#rrggbb, lower case) to destination hex; unmapped pixels and
// transparent pixels pass through untouched. Rules apply per sprite RECT of
// the atlas — never atlas-wide — so a shared hex (e.g. the carrot tops'
// #58b368, identical to the bush base green) only changes inside the listed
// sprites.
function rule(prefix, map) { return { prefix: prefix, map: map }; }
function rule_names(names, map) { return { names: names, map: map }; }

export function recolor_applies_to(recolorRule, name) {
    if (recolorRule.prefix) { return name.indexOf(recolorRule.prefix) === 0; }
    return (recolorRule.names || []).indexOf(name) !== -1;
}

const MEADOW = {
    id: 'meadow',
    grass: grass_palette({ deep: '#438935', deep2: '#4a9739', shade: '#51a53c',
        shade2: '#56ad41', base: '#5cb544', base2: '#65bd4c', sun: '#6ec653',
        sun2: '#79ce5a', hi: '#85d561' }),
    water: { base: '#3f8fd2', deep: '#3584c8', crest: '#4f9cda', crestHi: '#5aa8e0' },
    glints: [null, '#6cbce8', '#a5d8f2', '#d8f0ff', '#ffffff'],
    island: { fringeDark: '#356e2c', fringeMid: '#4a9c38', fringeLit: '#74cc58',
        fringeBase: '#5cb544', cliffDark: '#4a3524', cliffMid: '#7a5a3a',
        cliffLit: '#8f6b45', cliffHi: '#9a7b58', waterline: '#d8f3ff' },
    cellShade: 'rgba(10,40,5,0.08)',
    shadowBand: 'rgba(25, 45, 18, 0.28)',
    groundShadow: [[0, 'rgba(25, 45, 18, 0.30)'], [0.6, 'rgba(25, 45, 18, 0.13)'],
        [1, 'rgba(25, 45, 18, 0)']],
    leafColors: ['#58b368', '#6cc47a', '#a5e3ae', '#3f7d46'],
    leafRim: '#2e4a26',
    recolor: [],
    flowers: true,
    butterfly: true
};

const AUTUMN = {
    id: 'autumn',
    grass: grass_palette({ deep: '#7c5a1e', deep2: '#8f6a24', shade: '#a87f2a',
        shade2: '#b98f31', base: '#c99a3a', base2: '#d4a845', sun: '#dfae4e',
        sun2: '#e8bc5e', hi: '#f2cd76' }),
    // Lakes stay blue in autumn; only the land changes.
    water: { base: '#3f8fd2', deep: '#3584c8', crest: '#4f9cda', crestHi: '#5aa8e0' },
    glints: [null, '#6cbce8', '#a5d8f2', '#d8f0ff', '#ffffff'],
    island: { fringeDark: '#7c5a1e', fringeMid: '#a87f2a', fringeLit: '#dfae4e',
        fringeBase: '#c99a3a', cliffDark: '#4a3524', cliffMid: '#7a5a3a',
        cliffLit: '#8f6b45', cliffHi: '#9a7b58', waterline: '#d8f3ff' },
    cellShade: 'rgba(60,35,5,0.08)',
    shadowBand: 'rgba(45, 25, 10, 0.28)',
    groundShadow: [[0, 'rgba(45, 25, 10, 0.30)'], [0.6, 'rgba(45, 25, 10, 0.13)'],
        [1, 'rgba(45, 25, 10, 0)']],
    leafColors: ['#c25e22', '#d97e2e', '#eba24a', '#8f3f1c'],
    leafRim: '#4a2417',
    recolor: [
        // Bushes turn orange (roles: outline, dark, base, light, highlight).
        // The frost-cap sentinels (#6cc47b/#a5e3af, authored by frost_caps()
        // in graphics-lab/gen_bush.js) follow their parent tones, so autumn
        // stays pixel-exact.
        rule('bush-', { '#2e4a26': '#4a2417', '#3f7d46': '#8f3f1c',
            '#58b368': '#c25e22', '#6cc47a': '#d97e2e', '#a5e3ae': '#eba24a',
            '#6cc47b': '#d97e2e', '#a5e3af': '#eba24a' }),
        rule('tuft', { '#4a9c38': '#8f6a24', '#94e183': '#dfae4e',
            '#c6eea9': '#f2cd76' }),
        // Flower petals are already autumnal; only the stems follow the grass.
        rule('flower-', { '#3f7d46': '#8f6a24' }),
        rule('tile-grass-', { '#438935': '#7c5a1e', '#4a9739': '#8f6a24',
            '#51a53c': '#a87f2a', '#56ad41': '#b98f31' }),
        // Cut cells keep their dirt browns; the stubble blades turn gold.
        rule('tile-cut-', { '#4a9c38': '#8f6a24', '#5cb544': '#c99a3a' }),
        // A lowered wall is a grassy slab: it follows the grass like in the
        // meadow. Raised walls keep their stone and green moss (moss stays
        // green in autumn) — no tile-wall rule.
        rule_names(['wall-down'], { '#537c3e': '#8f6a24', '#658e4f': '#a87f2a',
            '#8eb775': '#dfae4e', '#769e5e': '#b98f31', '#68c14e': '#c99a3a',
            '#5cb544': '#c99a3a', '#53a93e': '#b98f31', '#9ac484': '#f2cd76' })
    ],
    flowers: true,
    butterfly: true
};

const WINTER = {
    id: 'winter',
    // Snow reads as light blue, never near-white on large areas: white UI
    // (cursor, hover, floating text shadow) keeps its contrast, and the white
    // start-direction band is recolored below instead.
    grass: grass_palette({ deep: '#a8c4d8', deep2: '#b4cddd', shade: '#c2d8e6',
        shade2: '#cfe2ee', base: '#dcebf5', base2: '#e4f0f8', sun: '#edf6fb',
        sun2: '#f4fafd', hi: '#ffffff' }),
    water: { base: '#6fa8d8', deep: '#5f98c8', crest: '#8fc0e8', crestHi: '#a8d4f0' },
    glints: [null, '#cfe8f8', '#e8f4fc', '#f4fbff', '#ffffff'],
    island: { fringeDark: '#a8c4d8', fringeMid: '#c2d8e6', fringeLit: '#e8f2fa',
        fringeBase: '#dcebf5', cliffDark: '#4a3524', cliffMid: '#7a5a3a',
        cliffLit: '#8f6b45', cliffHi: '#9a7b58', waterline: '#ffffff' },
    cellShade: 'rgba(40,60,90,0.05)',
    shadowBand: 'rgba(30, 45, 70, 0.28)',
    groundShadow: [[0, 'rgba(30, 45, 70, 0.30)'], [0.6, 'rgba(30, 45, 70, 0.13)'],
        [1, 'rgba(30, 45, 70, 0)']],
    // Bush hits poof snow instead of leaves.
    leafColors: ['#ffffff', '#dcebf5', '#a8c4d8', '#e8f4fc'],
    leafRim: '#8fa8bc',
    recolor: [
        // Per-leaf frost over a cooled green: frost_caps() in
        // graphics-lab/gen_bush.js authors sentinel hexes on the top edge of
        // every leaf's lit patch (#6cc47b on light pixels, #a5e3af on
        // highlight pixels — one blue unit off the parent tone, so the
        // rule-less meadow stays near-identical: only cap pixels differ, by
        // one blue unit, pinned numerically in tests/test-themes.js; the .px
        // letters are assigned by scan order at emit time and carry no
        // meaning here).
        // The body keeps the cool green ramp; only the authored cap pixels
        // take the snow tone #e4f0f8 (the winter grass base2), so each leaf
        // wears a cool-white cap that belongs to the snow field's palette
        // instead of stark white. Autumn maps the sentinels to their parent
        // tones' destinations and stays pixel-exact.
        rule('bush-', { '#2e4a26': '#20362b', '#3f7d46': '#2f5a41',
            '#58b368': '#4d8a63', '#6cc47a': '#79b48d', '#a5e3ae': '#c2e6d2',
            '#6cc47b': '#e4f0f8', '#a5e3af': '#e4f0f8' }),
        rule('tuft', { '#4a9c38': '#a8c4d8', '#94e183': '#dcebf5',
            '#c6eea9': '#ffffff' }),
        rule('tile-grass-', { '#438935': '#a8c4d8', '#4a9739': '#b4cddd',
            '#51a53c': '#c2d8e6', '#56ad41': '#cfe2ee' }),
        // Cut cells become trampled blue-gray paths — clearly darker than the
        // ordinary snow so the no-placement rule stays readable.
        rule('tile-cut-', { '#4a3524': '#5f7288', '#5d4630': '#6b7f94',
            '#6b4f33': '#7a8ea3', '#7a5a3a': '#8a9eb3', '#8f6b45': '#9aaec2',
            '#9a7b58': '#aabed0', '#4a9c38': '#c2d8e6', '#5cb544': '#dcebf5' }),
        // Snow-capped walls: the moss turns to snow, the stone stays gray.
        // (The tile-wall family uses exactly these four moss greens; the
        // other wall greens live in wall-down.px, covered by its own rule.)
        rule('tile-wall-', { '#35702c': '#8fa8bc', '#4a9c38': '#a8c4d8',
            '#5cb544': '#c2d8e6', '#74cc58': '#dcebf5' }),
        rule_names(['wall-down'], { '#537c3e': '#a8c4d8', '#658e4f': '#b4cddd',
            '#8eb775': '#e4f0f8', '#769e5e': '#c2d8e6', '#68c14e': '#dcebf5',
            '#5cb544': '#dcebf5', '#53a93e': '#cfe2ee', '#9ac484': '#ffffff' }),
        // The start-direction band is white on every other theme; on snow it
        // takes an ice blue so it stays distinct from the terrain (SPEC §2.1).
        rule_names(['start-chevron'], { '#ffffff': '#4a7fb5' })
    ],
    flowers: false,
    butterfly: false
};

export const THEMES = { meadow: MEADOW, autumn: AUTUMN, winter: WINTER };

// The theme of a 0-based tier index. Missing/invalid tiers (test fakes,
// hand-built maps) resolve to the meadow; tiers past the last band clamp to
// the last theme so a future level table extension degrades gracefully.
export function theme_for_tier(tier) {
    var t = (typeof tier === 'number' && isFinite(tier)) ? Math.floor(tier) : 0;
    var i = Math.floor(t / THEME_BAND_SIZE);
    if (i < 0) { i = 0; }
    if (i >= THEME_ORDER.length) { i = THEME_ORDER.length - 1; }
    return THEMES[THEME_ORDER[i]];
}

export function theme_by_id(id) {
    // Own-property check: inherited names ('constructor', '__proto__',
    // 'toString') must fall back to the meadow like any unknown id, so the
    // stored theme is always a canonical THEMES entry.
    return Object.prototype.hasOwnProperty.call(THEMES, id) ? THEMES[id] : MEADOW;
}
