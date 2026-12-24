
var PD = (typeof PXDRAW !== 'undefined') ? PXDRAW : (function() {
    if (typeof require !== 'function' || typeof __dirname === 'undefined') {
        throw new Error('pxdraw.js must be loaded before gen_cut.js');
    }
    const fs = require('node:fs');
    const path = require('node:path');
    return new Function(fs.readFileSync(path.join(__dirname, 'pxdraw.js'), 'utf8') + '\n;return PXDRAW;')();
})();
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
    for (const c of ['nw', 'ne', 'se', 'sw']) {
        const g = PD.newGrid(W, H);
        style.cornerBuild(g, c);
        P['o' + c] = g.px;
    }
    for (const c of ['nw', 'ne', 'se', 'sw']) {
        const g = PD.newGrid(W, H);
        style.innerBuild(g, c);
        P['i' + c] = g.px;
    }
    return P;
}

const G = {
  mid: '#4a9c38', grass: '#5cb544',
};
const SOIL = {
  dark: '#4a3524', base: '#7a5a3a', mid: '#6b4f33',
  light: '#8f6b45', pebble: '#9a7b58', pebbleDark: '#5d4630',
};

function soilFloor(x, y) {
    if (hash2(Math.floor(x / 3), Math.floor(y / 3), 21) < 0.05) {
        return (y % 3 === 2) ? SOIL.pebbleDark : SOIL.pebble;
    }
    if (hash2(x, y, 22) < 0.06) { return SOIL.mid; }
    if (hash2(x, y, 23) < 0.05) { return SOIL.light; }
    if (hash2(Math.floor(x / 2), y, 24) < 0.03) { return SOIL.pebbleDark; }
    return SOIL.base;
}

function nRoots(x, y) {
    const len = 1 + Math.floor(hash2(x, 0, 31) * 3);
    if (y < len) { return hash2(x, 0, 32) < 0.5 ? G.grass : G.mid; }
    if (y === 2 || y < len + 1) { return SOIL.dark; }
    return '#5d4630';
}

const STYLE_LISSIERE = {
    fill: soilFloor,
    n: nRoots,
    nRows: [0, 4],
    sRows: [27, 31],
    s: (x, y) => {
        const yy = 31 - y;
        const len = 1 + Math.floor(hash2(x, 3, 61) * 3);
        if (yy < len) { return hash2(x, 3, 62) < 0.5 ? G.grass : G.mid; }
        return null;
    },
    wCols: [0, 4],
    w: (x, y) => {
        const len = 1 + Math.floor(hash2(2, y, 71) * 3);
        if (x < len) { return hash2(2, y, 72) < 0.5 ? G.grass : G.mid; }
        if (x === len) { return SOIL.dark; }
        return null;
    },
    eCols: [27, 31],
    e: (x, y) => {
        const d = 31 - x;
        const len = 1 + Math.floor(hash2(29, y, 81) * 3);
        if (d < len) { return hash2(29, y, 82) < 0.5 ? G.grass : G.mid; }
        if (d === len) { return SOIL.dark; }
        return null;
    },
    cornerBuild: (g, c) => {
        const fx = (c === 'nw' || c === 'sw') ? (x) => x : (x) => 31 - x;
        const fy = (c === 'nw' || c === 'ne') ? (y) => y : (y) => 31 - y;
        const far = (c === 'nw' || c === 'ne');
        const xy = CUT_CORNER_XY[c];
        for (let y = xy[1]; y < xy[1] + CUT_CORNER_SIZE; y++) {
            for (let x = xy[0]; x < xy[0] + CUT_CORNER_SIZE; x++) {
                const u = fx(x), v = fy(y);
                const d8 = Math.sqrt((u - 8) * (u - 8) + (v - 8) * (v - 8))
                    + (hash2(x, y, 97) - 0.5) * 0.8;
                const north = Math.max(0, Math.min(1, (8 - v) / d8));
                const west = Math.max(0, Math.min(1, (8 - u) / d8));
                const w = far ? (1 + 1.6 * north) : west;
                let col;
                if (d8 <= 3.2) {
                    col = soilFloor(x, y);
                } else if (d8 <= 3.2 + w) {
                    const t = (d8 - 3.2) / w;
                    col = (t > 0.5 || w < 1.5) ? SOIL.dark : '#5d4630';
                } else if (d8 <= 3.2 + w + 2.6) {
                    col = hash2(x, y, 93) < 0.5 ? G.grass : G.mid;
                } else {
                    col = null;
                }
                PD.set(g, x, y, col);
            }
        }
    },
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
                    PD.set(g, x, y, SOIL.dark);
                }
            }
        }
    },
};


const STYLES = [
    ['lisiere', 'lisière (fringes all sides, round corners) — the kept style', STYLE_LISSIERE],
];


const EMIT_HEADERS = {
    fill: 'Autotile primitive: cut fill — soil floor with pebbles/roots (graphics-lab gen_cut.js STYLE_LISSIERE); composes tile-cut-blob46',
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

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const rootDir = path.join(__dirname, '..');
    const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
    const PX = PNG_NODE.loadPx(rootDir);
    const autoDir = path.join(rootDir, 'sprites-pixel', 'autotile');
    const emitStyle = process.env.CUT_EMIT;

    for (const s of STYLES) {
        const name = s[0], label = s[1];
        const P = buildPrims(s[2]);
        if (emitStyle === name) {
            for (const pn of Object.keys(EMIT_HEADERS)) {
                fs.writeFileSync(path.join(autoDir, 'cut-' + pn + '.px'),
                    PX.serialize_px(EMIT_HEADERS[pn], P[pn]));
            }
            console.log('emitted « ' + name + ' » cut primitives to ' + autoDir);
        }
        console.log('=== style ' + name + ' — ' + label + ' (primitives built)');
    }
    console.log('done');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
