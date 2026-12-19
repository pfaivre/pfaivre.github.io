// gen_cut.gjs — cut-grass style proposals (graphics lab), same workflow as
// gen_wall.gjs for the walls. Each style paints the autotile primitives
// (fill, n/s/e/w edges, oXX outer corners, iXX inner corners — 32x32 grids,
// null outside their region) so a chosen style drops into the existing
// composition in tools/px_pack.js unchanged. Formations are composed with the
// NEW corner rule (2026-12-19: outer corner only when both cardinals open).
//
// Cut corner regions are 8x8 at (0,0)/(24,0)/(24,24)/(0,24) — larger than the
// walls' 4x4 — so the rounded dirt corner and its wrapped shadow/blade bands
// fit inside the corner primitive. tools/px_pack.js uses the same regions for
// kind 'cut'.
//
// Styles:
//   A « actuel »   — the M8 art, loaded from sprites-pixel/autotile (baseline)
//   B « tonte »    — mown stubble: striped floor, jagged overhanging stems
//   C « terre »    — cut down to soil: brown floor, grass roots on the N rim
//                    (ADOPTED 2026-12-19)
//   D « fosse »    — deep pit: side walls treated (W shadow, E lit)
//   E « lisière »  — terre floor + N roots kept, grass fringes on ALL open
//                    sides (W/E/S too) and rounded dirt corners (2026-12-19
//                    review: "left/right/bottom too clean, round the corners")
//
// Run:  gjs ange-gardien/graphics-lab/gen_cut.gjs
// Adopt: CUT_EMIT=<style> gjs ange-gardien/graphics-lab/gen_cut.gjs
// Out:  .sheet/cutstyle-<style>-<formation>.svg (x4) + lab draft .px files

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
function pick(arr, r) { return arr[Math.min(arr.length - 1, Math.floor(r * arr.length))]; }
function hexRgb(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
function lerp(a, b, t) {
    const A = hexRgb(a), B = hexRgb(b);
    const h = (v) => ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2);
    return '#' + h(A[0] + (B[0] - A[0]) * t) + h(A[1] + (B[1] - A[1]) * t) + h(A[2] + (B[2] - A[2]) * t);
}

// grass field color (for the formation background) — authored grass fill
const [okG, bG] = GLib.file_get_contents(GLib.build_filenamev([autoDir, 'grass-fill.px']));
const grassFill = PX.px_colors(PX.parse_px('grass-fill', byteArray.toString(bG)));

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
    // outer corners: procedural builder (lisière) or static 4x4 char art
    for (const c of ['nw', 'ne', 'se', 'sw']) {
        const g = PD.newGrid(W, H);
        if (style.cornerBuild) {
            style.cornerBuild(g, c);
        } else {
            const art = (c === 'nw' || c === 'ne') ? style.onw : style.osw;
            const x0 = (c === 'nw' || c === 'sw') ? 0 : 28;
            const y0 = (c === 'nw' || c === 'ne') ? 0 : 28;
            const mirrorX = (c === 'ne' || c === 'se');
            for (let y = 0; y < 4; y++) {
                for (let x = 0; x < 4; x++) {
                    const ch = art[y][mirrorX ? 3 - x : x];
                    if (ch !== '.') { PD.set(g, x0 + x, y0 + y, style.cmap[ch]); }
                }
            }
        }
        P['o' + c] = g.px;
    }
    // inner corners: procedural tuft (lisière) or empty
    for (const c of ['nw', 'ne', 'se', 'sw']) {
        const g = PD.newGrid(W, H);
        if (style.innerBuild) { style.innerBuild(g, c); }
        P['i' + c] = g.px;
    }
    return P;
}

// current art, loaded from the authored primitives (baseline style A)
function loadCurrent() {
    const P = {};
    for (const pn of ['fill', 'n', 'e', 's', 'w', 'onw', 'one', 'ose', 'osw', 'inw', 'ine', 'ise', 'isw']) {
        const [ok, b] = GLib.file_get_contents(GLib.build_filenamev([autoDir, 'cut-' + pn + '.px']));
        if (!ok) { throw new Error('missing cut-' + pn); }
        P[pn] = PX.px_colors(PX.parse_px('cut-' + pn, byteArray.toString(b)));
    }
    return P;
}

/* ---------- composition (new corner rule, cut branch of px_pack.js) ---------- */
function compose(P, mask) {
    const out = P.fill.map((r) => r.slice());
    function overlay(name) {
        const p = P[name];
        const oc = name[0] === 'o' ? CUT_CORNER_XY[name.slice(1)] : null;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                if (oc && x >= oc[0] && x < oc[0] + CUT_CORNER_SIZE && y >= oc[1] && y < oc[1] + CUT_CORNER_SIZE) {
                    out[y][x] = p[y][x];
                } else if (!oc && p[y][x] !== null) {
                    out[y][x] = p[y][x];
                }
            }
        }
    }
    const edgeBit = { n: 1, e: 4, s: 16, w: 64 };
    for (const d of ['n', 'e', 's', 'w']) { if (!(mask & edgeBit[d])) { overlay(d); } }
    const corners = [
        { bit: 128, a: 64, b: 1, n: 'nw' }, { bit: 2, a: 1, b: 4, n: 'ne' },
        { bit: 8, a: 4, b: 16, n: 'se' }, { bit: 32, a: 16, b: 64, n: 'sw' }
    ];
    for (const c of corners) {
        if (mask & c.bit) { continue; }
        const aSet = !!(mask & c.a), bSet = !!(mask & c.b);
        if (aSet && bSet) { overlay('i' + c.n); }
        else if (!aSet && !bSet) { overlay('o' + c.n); }
        // exactly one open: nothing — edge runs straight through
    }
    return out;
}

// canonicalize (copy of autotile_mask)
const CCORNERS = [
    { bit: 2, a: 1, b: 4 }, { bit: 8, a: 4, b: 16 },
    { bit: 32, a: 16, b: 64 }, { bit: 128, a: 64, b: 1 }
];
function canonical(mask) {
    let m = 0;
    for (const b of [1, 4, 16, 64]) { if (mask & b) { m |= b; } }
    for (const c of CCORNERS) {
        if ((mask & c.bit) && (mask & c.a) && (mask & c.b)) { m |= c.bit; }
    }
    return m;
}
const DIRS8 = [
    { dx: 0, dy: -1, bit: 1 }, { dx: 1, dy: -1, bit: 2 }, { dx: 1, dy: 0, bit: 4 },
    { dx: 1, dy: 1, bit: 8 }, { dx: 0, dy: 1, bit: 16 }, { dx: -1, dy: 1, bit: 32 },
    { dx: -1, dy: 0, bit: 64 }, { dx: -1, dy: -1, bit: 128 }
];

/* ---------- styles ---------------------------------------------------------- */
// palette family (M7 grass/bush tones + soil browns)
const G = {
  outline: '#2e4a26', dark: '#35702c', deep: '#3f7d46', mid: '#4a9c38',
  grass: '#5cb544', light: '#74cc58', hi: '#a5e3ae',
};
const SOIL = {
  dark: '#4a3524', deep: '#3d2c1e', base: '#7a5a3a', mid: '#6b4f33',
  light: '#8f6b45', lip: '#a5834f', pebble: '#9a7b58', pebbleDark: '#5d4630',
};

// shared soil floor painter (terre + lisière)
function soilFloor(x, y) {
    if (hash2(Math.floor(x / 3), Math.floor(y / 3), 21) < 0.05) {
        return (y % 3 === 2) ? SOIL.pebbleDark : SOIL.pebble; // pebbles
    }
    if (hash2(x, y, 22) < 0.06) { return SOIL.mid; }
    if (hash2(x, y, 23) < 0.05) { return SOIL.light; }
    if (hash2(Math.floor(x / 2), y, 24) < 0.03) { return SOIL.pebbleDark; } // root strands
    return SOIL.base;
}

// shared jagged N roots painter (terre + lisière — user approved the top)
function nRoots(x, y) {
    const len = 1 + Math.floor(hash2(x, 0, 31) * 3);
    if (y < len) { return hash2(x, 0, 32) < 0.5 ? G.grass : G.mid; } // grass roots
    if (y === 2 || y < len + 1) { return SOIL.dark; }
    return '#5d4630';                                                // softened deep shadow
}

// B « tonte » — mown stubble: striped floor, jagged stems, lit lip
const STYLE_TONTE = {
    cmap: { a: G.grass, b: G.mid, c: G.dark, d: G.deep, l: G.light },
    fill: (x, y) => {
        const stripe = Math.floor(y / 8) % 2 === 0 ? G.grass : '#55ad40';
        if (hash2(x, y, 7) < 0.06) { return G.mid; }
        if (hash2(x, y, 8) < 0.03) { return G.light; }
        if (hash2(x, Math.floor(y / 3), 9) < 0.08 && y % 3 !== 0) { return G.mid; }
        return stripe;
    },
    n: (x, y) => {
        const len = 1 + Math.floor(hash2(x, 0, 11) * 3);
        if (y < len) { return hash2(x, 0, 12) < 0.5 ? G.grass : G.mid; }
        if (y === 2 || y < len + 1) { return G.dark; }
        return G.deep;
    },
    s: (x, y) => G.light,
    onw: ['..ab', '.aba', 'cddd', 'cddd'],
    osw: ['abbb', 'abbb', '.abb', '..ab'],
};

// C « terre » — cut down to soil (ADOPTED)
const STYLE_TERRE = {
    cmap: { a: G.grass, b: G.mid, c: SOIL.dark, d: '#5d4630' },
    fill: soilFloor,
    n: nRoots,
    s: (x, y) => '#b08d5f',
    onw: ['..ab', '.aba', 'cddd', 'cddd'],
    osw: ['abbb', 'abbb', '.abb', '..ab'],
};

// D « fosse » — deep pit with treated side walls
const STYLE_FOSSE = {
    cmap: { a: G.grass, b: G.mid, c: G.dark, d: G.deep, e: G.light },
    fill: (x, y) => {
        let base = G.mid;
        if (hash2(x, y, 41) < 0.06) { base = G.deep; }
        if (hash2(x, y, 42) < 0.05) { base = G.grass; }
        if (hash2(Math.floor(x / 4), Math.floor(y / 4), 43) < 0.08) { base = lerp(base, G.dark, 0.35); }
        return base;
    },
    n: (x, y) => {
        const len = 1 + Math.floor(hash2(x, 0, 51) * 2);
        if (y < len) { return hash2(x, 0, 52) < 0.5 ? G.grass : G.mid; }
        if (y <= 3) { return G.dark; }
        return G.deep;
    },
    s: (x, y) => G.light,
    w: (x, y) => (x === 0 ? G.dark : G.deep),
    e: (x, y) => (x === 31 ? G.grass : G.mid),
    onw: ['..ab', '.aba', 'cddd', 'cddd'],
    osw: ['abbb', 'abbb', '.abb', '..ab'],
};

// E « lisière » — terre floor + N roots kept; grass fringes on ALL open sides
// (W/E/S too), recessed look (2026-12-19 review: "make it look recessed, S no
// darker strip, W/E thinner; corners: no brown pixels on the outside").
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
    ['actuel', 'A — actuel (M8 art, baseline)', null],       // null -> loadCurrent()
    ['tonte', 'B — tonte (mown stubble)', STYLE_TONTE],
    ['terre', 'C — terre (soil, adopted)', STYLE_TERRE],
    ['fosse', 'D — fosse (deep pit, side walls)', STYLE_FOSSE],
    ['lisiere', 'E — lisière (fringes all sides, round corners)', STYLE_LISSIERE],
];

/* ---------- formations + output --------------------------------------------- */
const FORMATIONS = {
    lone: [[0, 0]],
    hpair: [[0, 0], [1, 0]],
    vpair: [[0, 0], [0, 1]],
    L: [[0, 0], [1, 0], [0, 1]],
    block2x2: [[0, 0], [1, 0], [0, 1], [1, 1]],
    row3: [[0, 0], [1, 0], [2, 0]],
    col3: [[0, 0], [0, 1], [0, 2]],
    ring: [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]],
};

const outDir = GLib.build_filenamev([dir, '.sheet']);
GLib.mkdir_with_parents(outDir, 0o755);

// CUT_EMIT=<style> adopts that style's primitives into sprites-pixel/autotile/
// with game headers (same pattern as WALL_EMIT / BUSH_EMIT).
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
    const P = s[2] ? buildPrims(s[2]) : loadCurrent();
    if (emitStyle === name) {
        for (const pn of Object.keys(EMIT_HEADERS)) {
            GLib.file_set_contents(GLib.build_filenamev([autoDir, 'cut-' + pn + '.px']),
                PX.serialize_px(EMIT_HEADERS[pn], P[pn]));
        }
        print('emitted « ' + name + ' » cut primitives to ' + autoDir);
    }
    print('=== style ' + name + ' — ' + label);
    for (const fname of Object.keys(FORMATIONS)) {
        const cells = FORMATIONS[fname];
        const has = (x, y) => cells.some((c) => c[0] === x && c[1] === y);
        let maxX = 0, maxY = 0;
        for (const c of cells) { maxX = Math.max(maxX, c[0]); maxY = Math.max(maxY, c[1]); }
        const Wc = (maxX + 3) * 32, Hc = (maxY + 3) * 32;
        const canvas = [];
        for (let y = 0; y < Hc; y++) {
            canvas.push([]);
            for (let x = 0; x < Wc; x++) { canvas[y].push(grassFill[y % 32][x % 32]); }
        }
        for (const c of cells) {
            let mask = 0;
            for (const d of DIRS8) { if (has(c[0] + d.dx, c[1] + d.dy)) { mask |= d.bit; } }
            const tile = compose(P, canonical(mask));
            const ox = (c[0] + 1) * 32, oy = (c[1] + 1) * 32;
            for (let y = 0; y < 32; y++) {
                for (let x = 0; x < 32; x++) {
                    const col = tile[y][x];
                    if (col !== null) { canvas[oy + y][ox + x] = col; }
                }
            }
        }
        const px = PX.parse_px(fname, PX.serialize_px('cut style ' + name + ' ' + fname, canvas));
        let svg = PX.px_to_svg(px);
        svg = svg.replace('width="' + px.w + '" height="' + px.h + '"',
            'width="' + (px.w * 4) + '" height="' + (px.h * 4) + '"');
        GLib.file_set_contents(GLib.build_filenamev([outDir, 'cutstyle-' + name + '-' + fname + '.svg']), svg);
    }
    // lab draft of the lone cell for preview.html
    const lone = compose(P, 0);
    GLib.file_set_contents(GLib.build_filenamev([dir, 'cut_' + name + '_lone.px']),
        PX.serialize_px('cut_' + name + '_lone.px — GRAPHICS LAB DRAFT (style ' + name + ').', lone));
    print('  formations + lone draft written');
}
print('done — rasterize .sheet/cutstyle-*.svg and montage per style');
