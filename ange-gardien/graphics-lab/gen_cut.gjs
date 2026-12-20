// gen_cut.gjs — cut-grass autotile primitives source of truth (graphics lab),
// same workflow as gen_wall.gjs for the walls. The kept style paints the
// autotile primitives (fill, n/s/e/w edges, oXX outer corners, iXX inner
// corners — 32x32 grids, null outside their region) so it drops into the
// existing composition in tools/px_pack.js unchanged.
//
// Kept design — « lisière » (owner reviews 2026-12-19/20): soil floor with
// pebbles/roots, jagged grass roots overhanging the N rim, grass fringes on
// ALL open sides (W/E/S too) for the recessed look (S rim: blades only, NO
// darker strip; W/E rims: blades + a single 1px shadow line), and rounded dirt
// corners built as a pure arc model in the 8x8 corner regions (shadow hugs the
// arc, blades wrap outside, field beyond — no brown pixel ever floats outside
// the rounded silhouette). The unkept style proposals (actuel baseline, tonte
// stubble, terre plain soil, fosse deep pit) have been removed.
//
// Cut corner regions are 8x8 at (0,0)/(24,0)/(24,24)/(0,24) — larger than the
// walls' 4x4 — so the rounded dirt corner and its wrapped shadow/blade bands
// fit inside the corner primitive. tools/px_pack.js uses the same regions for
// kind 'cut'.
//
// Run:  gjs ange-gardien/graphics-lab/gen_cut.gjs
// Emit: CUT_EMIT=lisiere gjs ange-gardien/graphics-lab/gen_cut.gjs
//       (writes the cut-* primitives into sprites-pixel/autotile/, then
//       re-run tools/px_pack.js to recompose the 47 tile-cut-blob*.px)

const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const rootDir = GLib.path_get_dirname(dir);

function loadLib(path, name) {
    const [ok, bytes] = GLib.file_get_contents(path);
    if (!ok) { throw new Error('cannot read ' + path); }
    return new Function(byteArray.toString(bytes) + '\n;return ' + name + ';')();
}
const PX = loadLib(GLib.build_filenamev([rootDir, 'tools', 'px_lib.js']), 'PX_LIB');
const PD = loadLib(GLib.build_filenamev([dir, 'pxdraw.js']), 'PXDRAW');

const autoDir = GLib.build_filenamev([rootDir, 'sprites-pixel', 'autotile']);
const W = 32, H = 32;

// Cut corner regions (must match tools/px_pack.js compose_variant for 'cut').
// 8x8 at the tile corners: the dirt corner sits at ~(5,5) inside the 5px
// grass fringes, and the rounding arc needs room around it.
const CUT_CORNER_XY = { nw: [0, 0], ne: [24, 0], se: [24, 24], sw: [0, 24] };
const CUT_CORNER_SIZE = 8;

// deterministic hash -> [0,1)
function hash2(x, y, salt) {
    let h = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/* ---------- primitive construction helpers --------------------------------- */
// Style painters paint inside their span; null = leave transparent (fill or
// grass-under shows through depending on the primitive).
function buildPrims(style) {
    const P = {};
    const fill = PD.newGrid(W, H);
    for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) { PD.set(fill, x, y, style.fill(x, y)); } }
    P.fill = fill.px;
    const n = PD.newGrid(W, H);
    const nRows = style.nRows || [0, 4];
    for (let y = nRows[0]; y <= nRows[1]; y++) { for (let x = 0; x < W; x++) { PD.set(n, x, y, style.n(x, y)); } }
    P.n = n.px;
    const s = PD.newGrid(W, H);
    const sRows = style.sRows || [31, 31];
    for (let y = sRows[0]; y <= sRows[1]; y++) { for (let x = 0; x < W; x++) { PD.set(s, x, y, style.s(x, y)); } }
    P.s = s.px;
    const w = PD.newGrid(W, H);
    if (style.w) {
        const wCols = style.wCols || [0, 1];
        for (let y = 0; y < H; y++) { for (let x = wCols[0]; x <= wCols[1]; x++) { PD.set(w, x, y, style.w(x, y)); } }
    }
    P.w = w.px;
    const e = PD.newGrid(W, H);
    if (style.e) {
        const eCols = style.eCols || [30, 31];
        for (let y = 0; y < H; y++) { for (let x = eCols[0]; x <= eCols[1]; x++) { PD.set(e, x, y, style.e(x, y)); } }
    }
    P.e = e.px;
    // outer corners: procedural arc builder (lisière)
    for (const c of ['nw', 'ne', 'se', 'sw']) {
        const g = PD.newGrid(W, H);
        style.cornerBuild(g, c);
        P['o' + c] = g.px;
    }
    // inner corners: procedural tuft (lisière)
    for (const c of ['nw', 'ne', 'se', 'sw']) {
        const g = PD.newGrid(W, H);
        style.innerBuild(g, c);
        P['i' + c] = g.px;
    }
    return P;
}

/* ---------- the kept style -------------------------------------------------- */
// palette family (M7 grass/bush tones + soil browns) — only the tones the
// lisière style uses
const G = {
  mid: '#4a9c38', grass: '#5cb544',
};
const SOIL = {
  dark: '#4a3524', base: '#7a5a3a', mid: '#6b4f33',
  light: '#8f6b45', pebble: '#9a7b58', pebbleDark: '#5d4630',
};

// shared soil floor painter
function soilFloor(x, y) {
    if (hash2(Math.floor(x / 3), Math.floor(y / 3), 21) < 0.05) {
        return (y % 3 === 2) ? SOIL.pebbleDark : SOIL.pebble; // pebbles
    }
    if (hash2(x, y, 22) < 0.06) { return SOIL.mid; }
    if (hash2(x, y, 23) < 0.05) { return SOIL.light; }
    if (hash2(Math.floor(x / 2), y, 24) < 0.03) { return SOIL.pebbleDark; } // root strands
    return SOIL.base;
}

// shared jagged N roots painter (owner approved the top)
function nRoots(x, y) {
    const len = 1 + Math.floor(hash2(x, 0, 31) * 3);
    if (y < len) { return hash2(x, 0, 32) < 0.5 ? G.grass : G.mid; } // grass roots
    if (y === 2 || y < len + 1) { return SOIL.dark; }
    return '#5d4630';                                                // softened deep shadow
}

// STYLE_LISSIERE — the kept style (full design notes in the header comment).
// Lighting model (camera from the south, grass floor elevated above the soil):
//   N rim (far):   approved roots + deep shadow band (rows 0..4, untouched)
//   S rim (near):  grass blades at the outer rows only, NO shadow strip —
//                  the dirt floor shows directly against the blades
//   W/E rims:      grass blades + a single 1px SOIL.dark shadow line
//   corners:       pure arc model in the 8x8 corner region, local frame
//                  (u,v from the tile corner), arc centre (8,8), dirt inside
//                  d8<=3.2; the shadow band HUGS the arc (width 1px at the
//                  W/E tangency, up to 2.6px toward N on far corners, tapering
//                  to 0 toward S on near corners), grass blades wrap outside
//                  the band, null (field) beyond — so no brown pixel ever
//                  floats outside the rounded silhouette.
// Fringe spans: N rows 0..4 (kept), S rows 27..31, W cols 0..4, E cols 27..31.
const STYLE_LISSIERE = {
    fill: soilFloor,
    n: nRoots,
    nRows: [0, 4],
    sRows: [27, 31],
    // near rim: jagged grass blades at the outer (bottom) rows, no shadow
    s: (x, y) => {
        const yy = 31 - y;
        const len = 1 + Math.floor(hash2(x, 3, 61) * 3);
        if (yy < len) { return hash2(x, 3, 62) < 0.5 ? G.grass : G.mid; }
        return null;   // dirt floor shows directly — no darker strip
    },
    wCols: [0, 4],
    // side rim: jagged blades + one thin shadow line on the dirt side
    w: (x, y) => {
        const len = 1 + Math.floor(hash2(2, y, 71) * 3);
        if (x < len) { return hash2(2, y, 72) < 0.5 ? G.grass : G.mid; }
        if (x === len) { return SOIL.dark; }
        return null;
    },
    eCols: [27, 31],
    // mirror of w from the right edge (d = 31-x)
    e: (x, y) => {
        const d = 31 - x;
        const len = 1 + Math.floor(hash2(29, y, 81) * 3);
        if (d < len) { return hash2(29, y, 82) < 0.5 ? G.grass : G.mid; }
        if (d === len) { return SOIL.dark; }
        return null;
    },
    // outer corners: arc-wrapped bands (see style comment). Local frame:
    // u,v = distance from the tile corner along x/y (mirrored per corner),
    // arc centre local (8,8) for all four corners.
    cornerBuild: (g, c) => {
        const fx = (c === 'nw' || c === 'sw') ? (x) => x : (x) => 31 - x;
        const fy = (c === 'nw' || c === 'ne') ? (y) => y : (y) => 31 - y;
        const far = (c === 'nw' || c === 'ne');   // far corners face the camera
        const xy = CUT_CORNER_XY[c];
        for (let y = xy[1]; y < xy[1] + CUT_CORNER_SIZE; y++) {
            for (let x = xy[0]; x < xy[0] + CUT_CORNER_SIZE; x++) {
                const u = fx(x), v = fy(y);
                const d8 = Math.sqrt((u - 8) * (u - 8) + (v - 8) * (v - 8))
                    + (hash2(x, y, 97) - 0.5) * 0.8;
                // band width: thin (1px) at the W/E tangency; far corners deepen
                // toward the N tangency (2.6px), near corners taper to 0 toward S
                const north = Math.max(0, Math.min(1, (8 - v) / d8));
                const west = Math.max(0, Math.min(1, (8 - u) / d8));
                const w = far ? (1 + 1.6 * north) : west;
                let col;
                if (d8 <= 3.2) {
                    col = soilFloor(x, y);                       // dirt inside the arc
                } else if (d8 <= 3.2 + w) {
                    const t = (d8 - 3.2) / w;                    // shadow hugging the arc
                    col = (t > 0.5 || w < 1.5) ? SOIL.dark : '#5d4630';
                } else if (d8 <= 3.2 + w + 2.6) {
                    col = hash2(x, y, 93) < 0.5 ? G.grass : G.mid; // blades wrap outside
                } else {
                    col = null;                                  // field shows through
                }
                PD.set(g, x, y, col);
            }
        }
    },
    // inner corners: grass tuft poking in from the diagonal grass cell.
    // 2026-12-19 fix: paint in the corner's OWN 6x6 region with local coords
    // measured from that corner — the old code looped the top-left 6x6 and
    // mirrored only the test coords, so ne/se/sw never painted anything
    // (empty primitives collapsed many cut variants into identical art).
    innerBuild: (g, c) => {
        const x0 = (c === 'nw' || c === 'sw') ? 0 : 26;
        const y0 = (c === 'nw' || c === 'ne') ? 0 : 26;
        for (let y = y0; y < y0 + 6; y++) {
            for (let x = x0; x < x0 + 6; x++) {
                const u = (c === 'nw' || c === 'sw') ? x - x0 : x0 + 5 - x;
                const v = (c === 'nw' || c === 'ne') ? y - y0 : y0 + 5 - y;
                const t = u + v;
                const lim = 2 + Math.floor(hash2(x, y, 95) * 2);
                if (t <= lim) {
                    PD.set(g, x, y, hash2(x, y, 96) < 0.5 ? G.grass : G.mid);
                } else if (t === lim + 1) {
                    PD.set(g, x, y, SOIL.dark);               // shadow under the tuft
                }
            }
        }
    },
};


const STYLES = [
    ['lisiere', 'lisière (fringes all sides, round corners) — the kept style', STYLE_LISSIERE],
];

/* ---------- output ---------------------------------------------------------- */

// CUT_EMIT=lisiere adopts the kept style's primitives into
// sprites-pixel/autotile/ with game headers (same pattern as WALL_EMIT /
// BUSH_EMIT). Headers kept byte-identical to the adopted draft.
const emitStyle = GLib.getenv('CUT_EMIT');
const EMIT_HEADERS = {
    fill: 'Autotile primitive: cut fill — soil floor with pebbles/roots (graphics-lab gen_cut.gjs STYLE_LISSIERE); composes tile-cut-blob46',
    n: 'Autotile primitive: cut N rim — jagged grass roots overhanging, soil shadow band (rows 0..4) « lisière »',
    s: 'Autotile primitive: cut S edge « lisière » — near rim: jagged grass blades at the outer rows, NO shadow strip (recessed look), rows 27..31',
    e: 'Autotile primitive: cut E edge « lisière » — grass blades + single 1px SOIL.dark shadow line (thin side rim), cols 27..31',
    w: 'Autotile primitive: cut W edge « lisière » — grass blades + single 1px SOIL.dark shadow line (thin side rim), cols 0..4',
    onw: 'Autotile primitive: cut outer corner NW « lisière » — 8x8 at (0,0), arc-wrapped bands: shadow hugs the dirt arc (deep toward N, thin toward W), blades outside, field beyond',
    one: 'Autotile primitive: cut outer corner NE « lisière » — 8x8 at (24,0), same arc model mirrored',
    ose: 'Autotile primitive: cut outer corner SE « lisière » — 8x8 at (24,24), near corner: shadow tapers to 0 toward S',
    osw: 'Autotile primitive: cut outer corner SW « lisière » — 8x8 at (0,24), near corner: shadow tapers to 0 toward S',
    inw: 'Autotile primitive: cut inner corner NW « lisière » — grass tuft from the diagonal cell',
    ine: 'Autotile primitive: cut inner corner NE « lisière » — grass tuft',
    ise: 'Autotile primitive: cut inner corner SE « lisière » — grass tuft',
    isw: 'Autotile primitive: cut inner corner SW « lisière » — grass tuft',
};

for (const s of STYLES) {
    const name = s[0], label = s[1];
    const P = buildPrims(s[2]);
    if (emitStyle === name) {
        for (const pn of Object.keys(EMIT_HEADERS)) {
            GLib.file_set_contents(GLib.build_filenamev([autoDir, 'cut-' + pn + '.px']),
                PX.serialize_px(EMIT_HEADERS[pn], P[pn]));
        }
        print('emitted « ' + name + ' » cut primitives to ' + autoDir);
    }
    print('=== style ' + name + ' — ' + label + ' (primitives built)');
}
print('done');
