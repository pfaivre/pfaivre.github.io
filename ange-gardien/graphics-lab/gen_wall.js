
var PD = (typeof PXDRAW !== 'undefined') ? PXDRAW : (function() {
    if (typeof require !== 'function' || typeof __dirname === 'undefined') {
        throw new Error('pxdraw.js must be loaded before gen_wall.js');
    }
    const fs = require('node:fs');
    const path = require('node:path');
    return new Function(fs.readFileSync(path.join(__dirname, 'pxdraw.js'), 'utf8') + '\n;return PXDRAW;')();
})();

// deterministic hash -> [0,1)
function hash2(x, y, salt) {
    let h = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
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

const PRIM_NAMES = ['fill', 'n', 'e', 's', 'w', 'onw', 'one', 'ose', 'osw', 'inw', 'ine', 'ise', 'isw'];

// Reads the committed wall-* primitives through the injected readText(name)
// (Node CLI: fs reads of sprites-pixel/autotile/; unit tests: read_src) and
// returns the footprint masks + inner-corner colors buildPrimitives needs.
// Keeps every file access out of the top level so the generator stays
// evaluable through new Function in the tests.
function loadFootData(PX, readText) {
    const foot = {};
    const innerCols = {};
    for (const pn of PRIM_NAMES) {
        const px = PX.parse_px('wall-' + pn + '.px', readText('wall-' + pn + '.px'));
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
    return { foot: foot, innerCols: innerCols };
}

function edgePrimitive(name, style, foot) {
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

const CORNERS = {
    onw: { x0: 0, y0: 0, edge: (x, y) => (y === 0 || x === 0) },
    one: { x0: 28, y0: 0, edge: (x, y) => (y === 0 || x === 31) },
};
function outerCorner(name, style, foot) {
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


function buildPrimitives(style, data) {
    const foot = data.foot, innerCols = data.innerCols;
    const prims = {};
    const fill = PD.newGrid(32, 32);
    for (let y = 0; y < 32; y++) { for (let x = 0; x < 32; x++) {
        if (foot.fill[y][x]) { PD.set(fill, x, y, style.top(x, y)); }
    } }
    prims.fill = fill.px;
    const front = PD.newGrid(32, 8);
    for (let y = 0; y < 8; y++) { for (let x = 0; x < 32; x++) {
        PD.set(front, x, y, style.frontMid(x, y));
    } }
    prims.front = front.px;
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
                PD.set(fronte, 31 - i, y, row[i]);
            }
        }
    }
    prims.frontw = frontw.px;
    prims.fronte = fronte.px;
    for (const d of ['n', 'e', 's', 'w']) { prims[d] = edgePrimitive(d, style, foot); }
    prims.onw = outerCorner('onw', style, foot);
    prims.one = outerCorner('one', style, foot);
    prims.osw = southCorner('osw', style, arc);
    prims.ose = southCorner('ose', style, arc);
    for (const c of ['inw', 'ine', 'ise', 'isw']) { prims[c] = innerCols[c]; }
    return prims;
}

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
        if (mask & c.bit) { continue; }
        const aSet = !!(mask & c.a), bSet = !!(mask & c.b);
        if (aSet && bSet) { overlay('i' + c.n); }
        else if (!aSet && !bSet) { overlay('o' + c.n); }
    }
    const extra = [];
    for (let y = 0; y < 8; y++) {
        extra.push((mask & 16) ? out[24 + y].slice() : prims.front[y].slice());
    }
    const full = out.concat(extra);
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

const stoneTones = ['#8f8778', '#c0b8a5', '#d8d2c4'];
const mossTones = ['#4a9c38', '#5cb544', '#74cc58'];
const STYLE_MOSSY = {
    outline: '#4a4238', shade: '#6e675a', arc: '#5d5649',
    top: (x, y) => {
        const m = vnoise(x / 6, y / 6, 23) * 0.7 + vnoise(x / 2.5, y / 2.5, 24) * 0.3;
        const bias = (40 - (x + y)) / 80;
        if (m + bias * 0.3 + (hash2(x, y, 25) - 0.5) * 0.08 > 0.74) {
            return pick(mossTones, vnoise(x / 3, y / 3, 31));
        }
        if (hash2(x, y, 17) < 0.03) { return STYLE_MOSSY.shade; }
        const t = vnoise(x / 9, y / 9, 5) * 0.8 + vnoise(x / 3, y / 3, 6) * 0.2;
        return t > 0.62 ? stoneTones[2] : t > 0.42 ? stoneTones[1] : stoneTones[0];
    },
    frontMid: (x, y) => {
        const course = Math.floor(y / 4), within = y % 4;
        if (within === 0) { return STYLE_MOSSY.shade; }
        if (within === 3) { return y === 7 ? STYLE_MOSSY.outline : STYLE_MOSSY.shade; }
        const off = (course % 2) * 4;
        if ((x + off) % 8 === 0) { return STYLE_MOSSY.shade; }
        if (course === 1 && vnoiseP(x, y, 4, 2, 37) > 0.72 && hash2(x, y, 41) > 0.25) {
            return pick(mossTones, hash2(x, y, 42));
        }
        const block = Math.floor(((x + off) % 32) / 8);
        return pick(stoneTones, hash2(block, course, 51 + course));
    },
};

const STYLES = [
    ['mossy', STYLE_MOSSY],
];

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const rootDir = path.join(__dirname, '..');
    const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
    const PX = PNG_NODE.loadPx(rootDir);
    const autoDir = path.join(rootDir, 'sprites-pixel', 'autotile');
    const data = loadFootData(PX, function(name) {
        return fs.readFileSync(path.join(autoDir, name), 'utf8');
    });

    let failures = 0;
    const emitStyle = process.env.WALL_EMIT;
    for (const s of STYLES) {
        const styleName = s[0], style = s[1];
        const prims = buildPrimitives(style, data);
        if (emitStyle === styleName) {
            const headers = {
                fill: 'Autotile primitive: wall top-face fill, « ' + styleName + ' » style (graphics-lab gen_wall.js) — outline stripped, edges add it back',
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
                fs.writeFileSync(path.join(autoDir, 'wall-' + pn + '.px'),
                    PX.serialize_px(headers[pn], prims[pn]));
            }
            console.log('emitted « ' + styleName + ' » primitives to ' + autoDir);
        }
        const chars = { [style.outline]: 'o', [style.shade]: 's' };
        console.log('=== wall style « ' + styleName + ' » — lone wall (mask 0) ascii:');
        const lone = composeVariant(prims, 0);
        const asciiRows = lone.map((row) => row.map((c) => {
            if (c === null) { return '.'; }
            if (!chars[c]) { chars[c] = String.fromCharCode(97 + Object.keys(chars).length - 2); }
            return chars[c];
        }).join('')).join('\n');
        console.log(asciiRows);
        const topGrid = { w: 32, h: 32, px: lone.slice(0, 32) };
        const frontGrid = { w: 32, h: 8, px: lone.slice(32, 40) };
        const problems = PD.checkSeal(topGrid, styleName + ' top', style.outline)
            .concat(PD.checkSeal(frontGrid, styleName + ' front', style.outline));
        if (problems.length > 0) {
            failures += problems.length;
            for (const p of problems.slice(0, 5)) { console.log('SEAL BREACH: ' + p); }
        } else { console.log('seal: OK'); }
        console.log('');
    }
    if (failures > 0) { throw new Error(failures + ' seal breach(es)'); }
    console.log('done');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
