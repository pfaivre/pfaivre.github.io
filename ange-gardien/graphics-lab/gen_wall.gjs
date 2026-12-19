// gen_wall.gjs — wall style proposals (graphics lab).
//
// Walls are AUTOTILED (SPEC §9.2): 47 mask variants composed by tools/px_pack.js
// from authored primitives in sprites-pixel/autotile/wall-*.px (fill, front
// 32x8 middle strip + frontw/fronte end caps, n/e/s/w edges, oXX outer corners,
// iXX inner corners showing grass through the crack), plus wall-down.px
// (lowered slab = lone-wall top face blended 50% with grass).
//
// Border design (2026-12-19 review): outer corners (rounded chamfer) apply ONLY
// when both adjacent cardinals are open — at a junction where the wall continues
// in one direction the open side's edge runs straight through (seamless). The
// front face is a wrap-periodic middle texture plus rounded end caps (frontw /
// fronte) applied only on open W/E sides, so adjacent walls merge without a
// seam and lone ends read as vertical rounded edges continuing the top face.
// VARIANT=F1 fills the top-face south chamfer notches with the rounded edge
// surface (continuous silhouette); VARIANT=F4 keeps them (grass notches).
//
// This generator reuses the EXISTING primitive footprints (null vs painted)
// so the autotile composition and its tests stay structurally identical, and
// repaints the two big surfaces (top face fill, front strip) with procedural
// style textures; edges/corners are recolored by role (outline line vs shade).
// Inner corners (grass crack) are copied unchanged — they show the ground.
//
// Styles: brick, wood, mossy stone. For each style it composes sample mask
// variants (lone, N/E/S/W edges, inner corner, block corner, full interior)
// and derives the lowered slab, written as lab .px drafts:
//   wall-<style>-blob<NN>.px, walldown-<style>.px
//
// Run:  gjs ange-gardien/graphics-lab/gen_wall.gjs
// Then: gjs ange-gardien/graphics-lab/build_preview.gjs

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
const AT = loadLib(GLib.build_filenamev([rootDir, 'ange-gardien-autotile.js']),
    '{ AUTOTILE_VARIANTS: AUTOTILE_VARIANTS, autotile_mask: autotile_mask }');

const GRASS = '#5cb544';
const autoDir = GLib.build_filenamev([rootDir, 'sprites-pixel', 'autotile']);

// deterministic hash -> [0,1)
function hash2(x, y, salt) {
    let h = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
// smooth value noise: bilinear-smoothstep interpolation of lattice hashes —
// organic fields instead of blocky cell grids.
function vnoise(x, y, salt) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const h00 = hash2(xi, yi, salt), h10 = hash2(xi + 1, yi, salt);
    const h01 = hash2(xi, yi + 1, salt), h11 = hash2(xi + 1, yi + 1, salt);
    return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
}
function pick(arr, r) { return arr[Math.min(arr.length - 1, Math.floor(r * arr.length))]; }
// value noise periodic in x with period 32px (sx = px per lattice cell, must
// divide 32): adjacent wall tiles share the same field, so front-face textures
// meet seamlessly at horizontal junctions.
function vnoiseP(x, y, sx, sy, salt) {
    const px = 32 / sx;
    const xi = Math.floor(x / sx), yi = Math.floor(y / sy);
    const xf = x / sx - xi, yf = y / sy - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const wx = (i) => ((i % px) + px) % px;
    const h00 = hash2(wx(xi), yi, salt), h10 = hash2(wx(xi + 1), yi, salt);
    const h01 = hash2(wx(xi), yi + 1, salt), h11 = hash2(wx(xi + 1), yi + 1, salt);
    return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
}
function hexRgb(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
function rgbHex(r, g, b) {
    const h = (v) => ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2);
    return '#' + h(r) + h(g) + h(b);
}
function blend50(a, b) {
    const A = hexRgb(a), B = hexRgb(b);
    return rgbHex((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2);
}

/* ---------- load existing primitives: footprints + inner-corner colors ------ */
const PRIM_NAMES = ['fill', 'n', 'e', 's', 'w', 'onw', 'one', 'ose', 'osw', 'inw', 'ine', 'ise', 'isw'];
const foot = {};   // name -> 32x32 bool painted
const innerCols = {}; // iXX -> 32x32 colors (copied unchanged)
for (const pn of PRIM_NAMES) {
    const [ok, b] = GLib.file_get_contents(GLib.build_filenamev([autoDir, 'wall-' + pn + '.px']));
    if (!ok) { throw new Error('missing primitive wall-' + pn + '.px'); }
    const px = PX.parse_px('wall-' + pn + '.px', byteArray.toString(b));
    if (px.w !== 32 || px.h !== 32) { throw new Error('wall-' + pn + ' must be 32x32'); }
    const f = [], cols = [];
    for (let y = 0; y < 32; y++) {
        f.push([]); cols.push([]);
        for (let x = 0; x < 32; x++) {
            const c = px.palette[px.rows[y][x]];
            f[y].push(c !== null);
            cols[y].push(c);
        }
    }
    foot[pn] = f;
    if (pn[0] === 'i') { innerCols[pn] = cols; }
}
const [okF, bF] = GLib.file_get_contents(GLib.build_filenamev([autoDir, 'wall-front.px']));
const frontPx = PX.parse_px('wall-front.px', byteArray.toString(bF));
const frontFoot = [];
for (let y = 0; y < 8; y++) {
    frontFoot.push([]);
    for (let x = 0; x < 32; x++) { frontFoot[y].push(frontPx.palette[frontPx.rows[y][x]] !== null); }
}

/* ---------- primitive construction per style --------------------------------- */
// Edge role: outermost footprint line = outline, inner lines = shade.
function edgePrimitive(name, style) {
    const g = PD.newGrid(32, 32);
    const f = foot[name];
    let minX = 32, maxX = -1, minY = 32, maxY = -1;
    for (let y = 0; y < 32; y++) { for (let x = 0; x < 32; x++) {
        if (!f[y][x]) { continue; }
        if (x < minX) { minX = x; } if (x > maxX) { maxX = x; }
        if (y < minY) { minY = y; } if (y > maxY) { maxY = y; }
    } }
    for (let y = 0; y < 32; y++) { for (let x = 0; x < 32; x++) {
        if (!f[y][x]) { continue; }
        let outer = false;
        if (name === 'n') { outer = (y === minY); }
        else if (name === 's') { outer = (y === maxY); }
        else if (name === 'w') { outer = (x === minX); }
        else if (name === 'e') { outer = (x === maxX); }
        PD.set(g, x, y, outer ? style.outline : style.shade);
    } }
    return g.px;
}

// Outer corner: outline on the tile's outer edges and along the chamfer
// (painted pixels 4-adjacent to a transparent cell inside the 4x4 region),
// shade elsewhere. Corner regions and their tile edges:
const CORNERS = {
    onw: { x0: 0, y0: 0, edge: (x, y) => (y === 0 || x === 0) },
    one: { x0: 28, y0: 0, edge: (x, y) => (y === 0 || x === 31) },
    ose: { x0: 28, y0: 28, edge: (x, y) => (y === 31 || x === 31) },
    osw: { x0: 0, y0: 28, edge: (x, y) => (y === 31 || x === 0) },
};
function outerCorner(name, style) {
    const g = PD.newGrid(32, 32);
    const f = foot[name];
    const c = CORNERS[name];
    const inRegion = (x, y) => (x >= c.x0 && x < c.x0 + 4 && y >= c.y0 && y < c.y0 + 4);
    for (let y = 0; y < 32; y++) { for (let x = 0; x < 32; x++) {
        if (!f[y][x]) { continue; }
        let chamferEdge = false;
        for (const n of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
            if (inRegion(n[0], n[1]) && !f[n[1]][n[0]]) { chamferEdge = true; }
        }
        PD.set(g, x, y, (c.edge(x, y) || chamferEdge) ? style.outline : style.shade);
    } }
    return g.px;
}

// Border variant: F1 fills the top-face south chamfer notches with the rounded
// edge surface (continuous silhouette down the front face); F4 keeps them as
// grass notches. Caps are identical in both.
const VARIANT = GLib.getenv('VARIANT') || 'F1';

function buildPrimitives(style) {
    const prims = {};
    // fill: top-face texture on the whole footprint
    const fill = PD.newGrid(32, 32);
    for (let y = 0; y < 32; y++) { for (let x = 0; x < 32; x++) {
        if (foot.fill[y][x]) { PD.set(fill, x, y, style.top(x, y)); }
    } }
    prims.fill = fill.px;
    // front middle: fully opaque wrap-periodic texture, no end treatment
    // (end caps add the rounded ends only on open W/E sides)
    const front = PD.newGrid(32, 8);
    for (let y = 0; y < 8; y++) { for (let x = 0; x < 32; x++) {
        PD.set(front, x, y, style.frontMid(x, y));
    } }
    prims.front = front.px;
    // front end caps: rounded vertical edge continuing the top face's rounding
    // down the front face. Painted wholly over their 4-column region (nulls =
    // bottom rim notches that erase the middle texture). Left cap cols 0-3:
    //   rows 0-5: outline | arc | arc | shade
    //   row 6:    null   | outline(rim curve) | arc | shade
    //   row 7:    null   | null | outline(rim meets bottom edge) | outline
    const arc = style.arc || style.shade;
    const capRow = (r) => (r < 6 ? [style.outline, arc, arc, style.shade]
        : r === 6 ? [null, style.outline, arc, style.shade]
        : [null, null, style.outline, style.outline]);
    const frontw = PD.newGrid(32, 8);
    const fronte = PD.newGrid(32, 8);
    for (let y = 0; y < 8; y++) {
        const row = capRow(y);
        for (let i = 0; i < 4; i++) {
            if (row[i] !== null) {
                PD.set(frontw, i, y, row[i]);
                PD.set(fronte, 31 - i, y, row[i]); // mirror: col i <-> col 31-i
            }
        }
    }
    prims.frontw = frontw.px;
    prims.fronte = fronte.px;
    for (const d of ['n', 'e', 's', 'w']) { prims[d] = edgePrimitive(d, style); }
    prims.onw = outerCorner('onw', style);
    prims.one = outerCorner('one', style);
    // south corners: F1 fills the chamfer notches with silhouette outline +
    // arc surface so the rounded edge continues into the front cap; F4 keeps
    // the footprint art (transparent grass notches).
    if (VARIANT === 'F1') {
        prims.osw = southCorner('osw', style, arc);
        prims.ose = southCorner('ose', style, arc);
    } else {
        prims.osw = outerCorner('osw', style);
        prims.ose = outerCorner('ose', style);
    }
    for (const c of ['inw', 'ine', 'ise', 'isw']) { prims[c] = innerCols[c]; } // grass crack, unchanged
    return prims;
}

// F1 south outer corner art (4x4 region painted wholly). osw cols 0-3 rows
// 28-31; ose mirrored. Only the notch pixels change vs the footprint art:
// (0,30)/(0,31) become silhouette outline, (1,31) becomes arc surface.
function southCorner(name, style, arc) {
    const g = PD.newGrid(32, 32);
    const o = style.outline, s = style.shade;
    const art = name === 'osw'
        ? [[o, s, s, s], [o, s, s, s], [o, o, s, s], [o, arc, o, o]]
        : [[s, s, s, o], [s, s, s, o], [s, s, o, o], [o, o, arc, o]];
    const x0 = name === 'osw' ? 0 : 28;
    for (let y = 0; y < 4; y++) { for (let x = 0; x < 4; x++) {
        PD.set(g, x0 + x, 28 + y, art[y][x]);
    } }
    return g.px;
}

/* ---------- variant composition (same logic as tools/px_pack.js) ------------- */
function composeVariant(prims, mask) {
    const out = prims.fill.map((r) => r.slice());
    const cornerXY = { nw: [0, 0], ne: [28, 0], se: [28, 28], sw: [0, 28] };
    function overlay(name) {
        const p = prims[name];
        const oc = name[0] === 'o' ? cornerXY[name.slice(1)] : null;
        for (let y = 0; y < 32; y++) { for (let x = 0; x < 32; x++) {
            if (oc && x >= oc[0] && x < oc[0] + 4 && y >= oc[1] && y < oc[1] + 4) {
                out[y][x] = p[y][x];
            } else if (!oc && p[y][x] !== null) {
                out[y][x] = p[y][x];
            }
        } }
    }
    const edgeBit = { n: 1, e: 4, s: 16, w: 64 };
    for (const d of ['n', 'e', 's', 'w']) { if (!(mask & edgeBit[d])) { overlay(d); } }
    const corners = [
        { bit: 128, a: 64, b: 1, n: 'nw' }, { bit: 2, a: 1, b: 4, n: 'ne' },
        { bit: 8, a: 4, b: 16, n: 'se' }, { bit: 32, a: 16, b: 64, n: 'sw' },
    ];
    for (const c of corners) {
        if (mask & c.bit) { continue; }                 // diagonal wall: interior
        const aSet = !!(mask & c.a), bSet = !!(mask & c.b);
        if (aSet && bSet) { overlay('i' + c.n); }       // inner corner (grass crack)
        else if (!aSet && !bSet) { overlay('o' + c.n); } // true convex corner: rounded
        // exactly one cardinal open: no corner overlay — the open side's edge
        // (full-length footprint) runs straight through the junction.
    }
    const extra = [];
    for (let y = 0; y < 8; y++) {
        extra.push((mask & 16) ? out[24 + y].slice() : prims.front[y].slice());
    }
    const full = out.concat(extra); // 32x40
    // front end caps on open W/E sides (only when the front strip is drawn):
    // painted wholly over their 4-column region, nulls erase the middle.
    if (!(mask & 16)) {
        const cap = (name, x0) => {
            const p = prims[name];
            for (let y = 0; y < 8; y++) { for (let x = x0; x < x0 + 4; x++) {
                full[32 + y][x] = p[y][x];
            } }
        };
        if (!(mask & 64)) { cap('frontw', 0); }
        if (!(mask & 4)) { cap('fronte', 28); }
    }
    return full;
}

/* ---------- styles ---------------------------------------------------------- */
// brick: running-bond terracotta courses with mortar joints
const brickTones = ['#b5603c', '#a85434', '#c06a44', '#9c4c30'];
const brickFrontTones = ['#9c4c30', '#8a4028', '#a85434', '#93482c'];
const STYLE_BRICK = {
    outline: '#5a3428', shade: '#8a4028', mortar: '#d9c9a8', hi: '#d08a5e', arc: '#6e3420',
    top: (x, y) => {
        const course = Math.floor(y / 8), within = y % 8;
        if (within === 7) { return STYLE_BRICK.mortar; }             // bed joint
        const off = (course % 2) * 8;
        if (within >= 1 && within <= 6 && (x + off) % 16 === 0) { return STYLE_BRICK.mortar; } // head joint
        if (within === 0) { return STYLE_BRICK.hi; }                  // lit top edge of the brick
        return pick(brickTones, hash2(Math.floor((x + off) / 16), course, 7));
    },
    frontMid: (x, y) => {
        // wrap-periodic in x (period 32): joints at x%16==0 / offset 8 per course
        const course = Math.floor(y / 4), within = y % 4;
        if (within === 0) { return STYLE_BRICK.shade; }               // shadow under the top face
        if (within === 3) { return STYLE_BRICK.shade; }               // recessed bed joint
        const off = (course % 2) * 8;
        if ((x + off) % 16 === 0) { return STYLE_BRICK.mortar; }
        return pick(brickFrontTones, hash2(Math.floor(((x + off) % 32) / 16), course, 9));
    },
};

// wood: horizontal planks with grain, dark separations
const woodTones = ['#8a5a34', '#96643a', '#7e5230', '#a06a3c'];
const STYLE_WOOD = {
    outline: '#4a3524', shade: '#5e3d22', grain: '#6e4526', hi: '#c08a52', arc: '#3d2c1e',
    top: (x, y) => {
        const plank = Math.floor(y / 8), within = y % 8;
        if (within === 7) { return STYLE_WOOD.shade; }               // plank separation
        if (within === 0) { return STYLE_WOOD.hi; }                   // lit top edge
        if (hash2(x, y, 11) < 0.05) { return STYLE_WOOD.grain; }      // grain speckle
        if ((within === 3 || within === 5) && hash2(Math.floor(x / 5), y, 13) < 0.25) { return STYLE_WOOD.grain; }
        return pick(woodTones, hash2(plank, 0, 3));
    },
    frontMid: (x, y) => {
        const within = y % 4;
        if (within === 0) { return STYLE_WOOD.shade; }
        if (within === 3) { return STYLE_WOOD.shade; }                // recessed plank joint
        if (hash2(x, y, 19) < 0.06) { return STYLE_WOOD.grain; }
        return pick(woodTones, hash2(0, Math.floor(y / 4), 5));
    },
};

// mossy stone: smooth stone tonal fields + organic moss blobs (value noise,
// biased to the top-left, fuzzy edges) instead of blocky cell grids.
const stoneTones = ['#8f8778', '#c0b8a5', '#d8d2c4'];
const mossTones = ['#4a9c38', '#5cb544', '#74cc58'];
const STYLE_MOSSY = {
    outline: '#4a4238', shade: '#6e675a', arc: '#5d5649',
    top: (x, y) => {
        // moss: two octaves of value noise + a top-left bias, fuzzy threshold
        const m = vnoise(x / 6, y / 6, 23) * 0.7 + vnoise(x / 2.5, y / 2.5, 24) * 0.3;
        const bias = (40 - (x + y)) / 80;           // +0.5 top-left .. -0.27 bottom-right
        if (m + bias * 0.3 + (hash2(x, y, 25) - 0.5) * 0.08 > 0.74) {
            return pick(mossTones, vnoise(x / 3, y / 3, 31));
        }
        // stone: smooth tonal field + sparse cracks
        if (hash2(x, y, 17) < 0.03) { return STYLE_MOSSY.shade; }
        const t = vnoise(x / 9, y / 9, 5) * 0.8 + vnoise(x / 3, y / 3, 6) * 0.2;
        return t > 0.62 ? stoneTones[2] : t > 0.42 ? stoneTones[1] : stoneTones[0];
    },
    frontMid: (x, y) => {
        // wrap-periodic in x (period 32) so adjacent walls merge seamlessly:
        // running-bond courses, joints at x%8==0 (offset 4 on the lower course),
        // per-block tones that wrap, sparse moss on the lower course only.
        const course = Math.floor(y / 4), within = y % 4;
        if (within === 0) { return STYLE_MOSSY.shade; }               // shadow under the course above
        if (within === 3) { return y === 7 ? STYLE_MOSSY.outline : STYLE_MOSSY.shade; } // bottom edge / joint
        const off = (course % 2) * 4;
        if ((x + off) % 8 === 0) { return STYLE_MOSSY.shade; }         // vertical joint
        if (course === 1 && vnoiseP(x, y, 4, 2, 37) > 0.72 && hash2(x, y, 41) > 0.25) {
            return pick(mossTones, hash2(x, y, 42));
        }
        const block = Math.floor(((x + off) % 32) / 8);
        return pick(stoneTones, hash2(block, course, 51 + course));
    },
};

const STYLES = [
    ['brick', STYLE_BRICK],
    ['wood', STYLE_WOOD],
    ['mossy', STYLE_MOSSY],
];

/* ---------- output ---------------------------------------------------------- */
// sample masks -> real variant indices (AUTOTILE_VARIANTS order)
const SAMPLE_MASKS = [0, 1, 4, 16, 20, 28, 64, 255];

// Multi-tile formations for visual review (env FORM=1 writes x4 SVGs to
// .sheet/form-<tag>-<name>.svg). Cells are [x,y] wall positions.
const FORMATIONS = {
    lone: [[0, 0]],
    hpair: [[0, 0], [1, 0]],
    vpair: [[0, 0], [0, 1]],
    L: [[0, 0], [1, 0], [0, 1]],
    block2x2: [[0, 0], [1, 0], [0, 1], [1, 1]],
    row3: [[0, 0], [1, 0], [2, 0]],
    col3: [[0, 0], [0, 1], [0, 2]],
    T: [[0, 0], [1, 0], [2, 0], [1, 1]],
};
const DIRS8 = [
    { dx: 0, dy: -1, bit: 1 }, { dx: 1, dy: -1, bit: 2 }, { dx: 1, dy: 0, bit: 4 },
    { dx: 1, dy: 1, bit: 8 }, { dx: 0, dy: 1, bit: 16 }, { dx: -1, dy: 1, bit: 32 },
    { dx: -1, dy: 0, bit: 64 }, { dx: -1, dy: -1, bit: 128 }
];
function renderFormations(prims, tag) {
    const outDir = GLib.build_filenamev([dir, '.sheet']);
    GLib.mkdir_with_parents(outDir, 0o755);
    for (const name of Object.keys(FORMATIONS)) {
        const cells = FORMATIONS[name];
        const has = (x, y) => cells.some((c) => c[0] === x && c[1] === y);
        let maxX = 0, maxY = 0;
        for (const c of cells) { maxX = Math.max(maxX, c[0]); maxY = Math.max(maxY, c[1]); }
        const W = (maxX + 1) * 32, H = (maxY + 1) * 40;
        const canvas = [];
        for (let y = 0; y < H; y++) { canvas.push(new Array(W).fill(GRASS)); }
        for (const c of cells) {
            let mask = 0;
            for (const d of DIRS8) { if (has(c[0] + d.dx, c[1] + d.dy)) { mask |= d.bit; } }
            const tile = composeVariant(prims, AT.autotile_mask(mask));
            for (let y = 0; y < 40; y++) {
                for (let x = 0; x < 32; x++) {
                    const col = tile[y][x];
                    if (col !== null) { canvas[c[1] * 40 + y][c[0] * 32 + x] = col; }
                }
            }
        }
        const px = PX.parse_px(name, PX.serialize_px('formation ' + name, canvas));
        let svg = PX.px_to_svg(px);
        svg = svg.replace('width="' + px.w + '" height="' + px.h + '"',
            'width="' + (px.w * 4) + '" height="' + (px.h * 4) + '"');
        GLib.file_set_contents(GLib.build_filenamev([outDir, 'form-' + tag + '-' + name + '.svg']), svg);
    }
    print('formations written to .sheet (tag ' + tag + ')');
}
const CHARS = {}; // filled per style below

let failures = 0;
// WALL_EMIT=<style> writes that style's primitives straight into
// sprites-pixel/autotile/ with game headers (adoption step; wall-down.px is
// re-derived automatically by tools/px_pack.js on the next pack).
const emitStyle = GLib.getenv('WALL_EMIT');
for (const s of STYLES) {
    const styleName = s[0], style = s[1];
    const prims = buildPrimitives(style);
    if (emitStyle === styleName) {
        const headers = {
            fill: 'Autotile primitive: wall top-face fill, « ' + styleName + ' » style (graphics-lab gen_wall.gjs) — outline stripped, edges add it back',
            front: 'Autotile primitive: wall front face MIDDLE texture 32x8, « ' + styleName + ' » style (wrap-periodic in x; end caps frontw/fronte add the rounded ends on open W/E sides)',
        };
        for (const d of ['n', 'e', 's', 'w']) {
            headers[d] = 'Autotile primitive: wall top-face ' + d + ' edge (only vs non-wall), « ' + styleName + ' » style';
        }
        for (const c of ['onw', 'one', 'ose', 'osw']) {
            headers[c] = 'Autotile primitive: wall outer corner ' + c + ' — 2px chamfer (transparent, shows the grass under the wall) + outline/shade, « ' + styleName + ' » style';
        }
        headers.frontw = 'Autotile primitive: wall front face LEFT end cap (rounded vertical edge + bottom rim notches), « ' + styleName + ' » style — applied only when the W neighbour is not a wall';
        headers.fronte = 'Autotile primitive: wall front face RIGHT end cap (mirror of frontw), « ' + styleName + ' » style — applied only when the E neighbour is not a wall';
        for (const pn of ['fill', 'front', 'frontw', 'fronte', 'n', 'e', 's', 'w', 'onw', 'one', 'ose', 'osw']) {
            GLib.file_set_contents(GLib.build_filenamev([autoDir, 'wall-' + pn + '.px']),
                PX.serialize_px(headers[pn], prims[pn]));
        }
        print('emitted « ' + styleName + ' » primitives to ' + autoDir);
    }
    const chars = { [style.outline]: 'o', [style.shade]: 's' };
    print('=== wall style « ' + styleName + ' » — lone wall (mask 0) ascii:');
    const lone = composeVariant(prims, 0);
    // ascii of the top face + front strip
    const asciiRows = lone.map((row) => row.map((c) => {
        if (c === null) { return '.'; }
        if (!chars[c]) { chars[c] = String.fromCharCode(97 + Object.keys(chars).length - 2); }
        return chars[c];
    }).join('')).join('\n');
    print(asciiRows);
    // Seal check: top face and front strip as separate grids. The row-31/32
    // junction under the chamfered bottom corners is design-inherent (the
    // front strip spans the full width below the notches — M7 blob00 has the
    // exact same two junction pixels), so it is not checked here.
    const topGrid = { w: 32, h: 32, px: lone.slice(0, 32) };
    const frontGrid = { w: 32, h: 8, px: lone.slice(32, 40) };
    const problems = PD.checkSeal(topGrid, styleName + ' top', style.outline)
        .concat(PD.checkSeal(frontGrid, styleName + ' front', style.outline));
    if (problems.length > 0) {
        failures += problems.length;
        for (const p of problems.slice(0, 5)) { print('SEAL BREACH: ' + p); }
    } else { print('seal: OK'); }
    // write sample variants + derived lowered slab
    for (const m of SAMPLE_MASKS) {
        const idx = AT.AUTOTILE_VARIANTS.indexOf(m);
        const nn = (idx < 10 ? '0' + idx : '' + idx);
        const colors = composeVariant(prims, m);
        const header = 'wall-' + styleName + '-blob' + nn + '.px — GRAPHICS LAB DRAFT (wall style « ' +
            styleName + ' »), composed from procedural primitives; mask=0x' + m.toString(16) + '.';
        GLib.file_set_contents(GLib.build_filenamev([dir, 'wall-' + styleName + '-blob' + nn + '.px']),
            PX.serialize_px(header, colors));
    }
    // lowered slab: lone top face blended 50% with grass
    const down = [];
    for (let y = 0; y < 32; y++) {
        down.push(lone[y].map((c) => (c === null ? null : blend50(c, GRASS))));
    }
    GLib.file_set_contents(GLib.build_filenamev([dir, 'walldown-' + styleName + '.px']),
        PX.serialize_px('walldown-' + styleName + '.px — GRAPHICS LAB DRAFT: lone-wall top face blended 50% with grass ' + GRASS + '.', down));
    if (GLib.getenv('FORM')) { renderFormations(prims, styleName + '-' + VARIANT); }
    print('');
}
if (failures > 0) { throw new Error(failures + ' seal breach(es)'); }
print('wrote wall style drafts to ' + dir);
