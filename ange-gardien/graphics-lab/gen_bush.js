
var PD = (typeof PXDRAW !== 'undefined') ? PXDRAW : (function() {
    if (typeof require !== 'function' || typeof __dirname === 'undefined') {
        throw new Error('pxdraw.js must be loaded before gen_bush.js');
    }
    const fs = require('node:fs');
    const path = require('node:path');
    return new Function(fs.readFileSync(path.join(__dirname, 'pxdraw.js'), 'utf8') + '\n;return PXDRAW;')();
})();

const W = 24, H = 36;

const C = {
    outline: '#2e4a26',
    dark:    '#3f7d46',
    mid:     '#58b368',
    light:   '#6cc47a',
    hi:      '#a5e3ae',
};
const CHARS = { [C.outline]: 'o', [C.dark]: 'D', [C.mid]: 'b', [C.light]: 'B', [C.hi]: 'l' };

// Frost-cap sentinels: the top edge of every leaf's lit (light/highlight)
// patch becomes CAP_LIGHT/CAP_HI — hexes one blue unit off their parent
// tone. The meadow applies no recolor rules, so it stays visually identical;
// the winter bush rule (src/render/themes.mjs) whitens exactly these authored
// pixels, capping the top of each leaf with snow instead of whitening clumps
// distributed over the whole bush. Autumn maps the sentinels to their parent
// tones' destinations, so it stays pixel-exact.
const CAP_LIGHT = '#6cc47b'; // one blue unit off C.light (#6cc47a)
const CAP_HI = '#a5e3af';    // one blue unit off C.hi (#a5e3ae)
const FROST_DEPTH = 1;       // frost rows below each lit top edge
CHARS[CAP_LIGHT] = 'g';
CHARS[CAP_HI] = 'f';

function frost_caps(g) {
    const marked = g.px.map(function(row) {
        return row.map(function() { return false; });
    });
    function isLit(c) {
        return c === C.light || c === C.hi || c === CAP_LIGHT || c === CAP_HI;
    }
    for (let iter = 0; iter < FROST_DEPTH; iter++) {
        for (let y = 0; y < g.h; y++) {
            for (let x = 0; x < g.w; x++) {
                const c = g.px[y][x];
                if ((c !== C.light && c !== C.hi) || marked[y][x]) { continue; }
                const above = y > 0 ? g.px[y - 1][x] : null;
                // Top edge of a lit patch: nothing lit above. Deeper passes
                // grow one more row below an existing cap.
                if (isLit(above) && !(iter > 0 && marked[y - 1][x])) { continue; }
                marked[y][x] = true;
            }
        }
    }
    for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
            if (!marked[y][x]) { continue; }
            g.px[y][x] = g.px[y][x] === C.light ? CAP_LIGHT : CAP_HI;
        }
    }
}

function clump(g, cx, cy, rx, ry) {
    PD.blob(g, cx, cy + 1, rx, ry, 2.8, C.dark);
    PD.blob(g, cx, cy, rx, ry, 2.8, C.mid);
    PD.blob(g, cx - 0.5, cy - 0.5, rx * 0.6, ry * 0.6, 2.8, C.light);
    PD.set(g, Math.round(cx - rx * 0.4), Math.round(cy - ry * 0.5), C.hi);
}

function roundBase(g) {
    const cx = 11.5, cy = 20, R = 15.5;
    for (let y = 28; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
            if (g.px[y][x] === null) { continue; }
            const dx = x - cx, dy = y - cy;
            if (dx * dx + dy * dy > R * R) { g.px[y][x] = null; }
        }
    }
    for (let x = 0; x < g.w; x++) {
        let yb = -1;
        for (let y = g.h - 1; y >= 0; y--) { if (g.px[y][x] !== null) { yb = y; break; } }
        if (yb >= 0) { g.px[yb][x] = C.dark; }
    }
}

function bushA() {
    const g = PD.newGrid(W, H);
    PD.blob(g, 11.5, 21, 9.5, 14.5, 3, C.dark);
    PD.blob(g, 6, 28, 4.5, 7, 3, C.dark);
    PD.blob(g, 17.5, 28, 4.5, 7, 3, C.dark);
    clump(g, 8, 8, 3.5, 3); clump(g, 15, 7, 3.5, 3); clump(g, 11.5, 11, 4, 3.5);
    clump(g, 5, 14, 3, 2.5); clump(g, 18, 14, 3, 2.5);
    clump(g, 8, 17, 3.5, 3); clump(g, 15, 17, 3.5, 3); clump(g, 11.5, 16, 4, 3);
    clump(g, 4.5, 22, 3, 2.5); clump(g, 19, 22, 3, 2.5);
    clump(g, 7, 24, 3.5, 3); clump(g, 16, 24, 3.5, 3); clump(g, 11.5, 22, 4, 3);
    clump(g, 6, 30, 3.5, 3); clump(g, 17, 30, 3.5, 3); clump(g, 11.5, 29, 4.5, 3.5);
    clump(g, 8.5, 33, 3.5, 2.5); clump(g, 14.5, 33, 3.5, 2.5); clump(g, 11.5, 34, 4, 2);
    roundBase(g);
    PD.outline(g, C.outline);
    frost_caps(g);
    return g;
}

function leaf(g, cx, cy, rx, ry) {
    PD.blob(g, cx, cy + 1, rx, ry, 2.5, C.dark);
    PD.blob(g, cx, cy, rx, ry, 2.5, C.mid);
    PD.blob(g, cx - 0.5, cy - 0.5, Math.max(1, rx - 1), Math.max(0.8, ry - 0.7), 2.5, C.light);
    PD.set(g, Math.round(cx - rx + 1), Math.round(cy - ry + 1), C.hi);
}

function bushB() {
    const g = PD.newGrid(W, H);
    PD.blob(g, 11.5, 20, 9.5, 15, 3, C.dark);
    PD.blob(g, 6, 28, 4.5, 7, 3, C.dark);
    PD.blob(g, 17.5, 28, 4.5, 7, 3, C.dark);
    leaf(g, 8, 7, 3, 2); leaf(g, 15, 6, 3, 2); leaf(g, 11.5, 10, 3.5, 2);
    leaf(g, 5, 11, 2.5, 2); leaf(g, 18.5, 11, 2.5, 2);
    leaf(g, 7.5, 15, 3, 2); leaf(g, 12, 14, 3, 2); leaf(g, 16.5, 16, 3, 2);
    leaf(g, 4.5, 18, 2.5, 2); leaf(g, 19.5, 19, 2.5, 2); leaf(g, 10, 19, 3, 2);
    leaf(g, 14, 21, 3, 2); leaf(g, 6.5, 23, 3, 2);
    leaf(g, 11, 24, 3.5, 2); leaf(g, 17.5, 25, 2.5, 2); leaf(g, 8, 27, 3, 2);
    leaf(g, 13, 28, 3, 2); leaf(g, 19, 29, 2.5, 2); leaf(g, 5, 30, 2.5, 2);
    leaf(g, 10, 31, 3, 2); leaf(g, 15.5, 32, 3, 2);
    leaf(g, 7, 34, 3, 2); leaf(g, 12, 34.5, 3.5, 2); leaf(g, 17.5, 34.5, 3, 2);
    roundBase(g);
    PD.outline(g, C.outline);
    frost_caps(g);
    return g;
}

function bushC() {
    const g = PD.newGrid(W, H);
    PD.blob(g, 11.5, 21, 9.5, 14.5, 3, C.dark);
    PD.blob(g, 6, 28, 4.5, 7, 3, C.dark);
    PD.blob(g, 17.5, 28, 4.5, 7, 3, C.dark);
    clump(g, 8, 8, 3.5, 3); clump(g, 15, 7, 3.5, 3); clump(g, 11.5, 11, 4, 3.5);
    clump(g, 5, 14, 3, 2.5); clump(g, 18, 14, 3, 2.5);
    clump(g, 8, 17, 3.5, 3); clump(g, 15, 17, 3.5, 3); clump(g, 11.5, 16, 4, 3);
    clump(g, 7, 24, 3.5, 3); clump(g, 16, 24, 3.5, 3); clump(g, 11.5, 22, 4, 3);
    clump(g, 6, 30, 3.5, 3); clump(g, 17, 30, 3.5, 3); clump(g, 11.5, 29, 4.5, 3.5);
    clump(g, 8.5, 33, 3.5, 2.5); clump(g, 14.5, 33, 3.5, 2.5); clump(g, 11.5, 34, 4, 2);
    leaf(g, 9, 5.5, 2.5, 1.8); leaf(g, 14, 5, 2.5, 1.8); leaf(g, 11.5, 8.5, 3, 2);
    leaf(g, 3.5, 12, 2.5, 1.8); leaf(g, 20, 12.5, 2.5, 1.8);
    leaf(g, 6, 19.5, 2.5, 1.8); leaf(g, 17, 20, 2.5, 1.8); leaf(g, 11.5, 19.5, 3, 2);
    leaf(g, 3, 24, 2.5, 1.8); leaf(g, 20.5, 25, 2.5, 1.8);
    leaf(g, 9, 26.5, 2.5, 1.8); leaf(g, 14, 27, 2.5, 1.8);
    leaf(g, 4.5, 31, 2.5, 1.8); leaf(g, 19, 32, 2.5, 1.8);
    leaf(g, 9.5, 35, 3, 1.8); leaf(g, 14, 35, 3, 1.8);
    roundBase(g);
    PD.outline(g, C.outline);
    frost_caps(g);
    return g;
}

function bushD() {
    const g = PD.newGrid(W, H);
    PD.blob(g, 11.5, 21, 9.5, 14.5, 3, C.dark);
    PD.blob(g, 6, 28, 4.5, 7, 3, C.dark);
    PD.blob(g, 17.5, 28, 4.5, 7, 3, C.dark);
    clump(g, 11.5, 7.5, 4.5, 3.2);
    clump(g, 6.5, 10.5, 3, 2.6); clump(g, 16.5, 10.5, 3, 2.6);
    clump(g, 11.5, 11, 4, 3.5);
    clump(g, 5, 14, 3, 2.5); clump(g, 18, 14, 3, 2.5);
    clump(g, 8, 17, 3.5, 3); clump(g, 15, 17, 3.5, 3); clump(g, 11.5, 16, 4, 3);
    clump(g, 4, 22.5, 3, 2.5); clump(g, 19.5, 22.5, 3, 2.5);
    clump(g, 6.5, 24.5, 3.5, 3); clump(g, 16.5, 24.5, 3.5, 3); clump(g, 11.5, 22, 4, 3);
    clump(g, 5.5, 30, 3.5, 3); clump(g, 17.5, 30, 3.5, 3); clump(g, 11.5, 29, 4.5, 3.5);
    clump(g, 8.5, 33, 3.5, 2.5); clump(g, 14.5, 33, 3.5, 2.5); clump(g, 11.5, 34, 4, 2);
    leaf(g, 3, 18, 2.2, 1.6); leaf(g, 20.5, 18.5, 2.2, 1.6);
    leaf(g, 4, 25.5, 2.2, 1.6); leaf(g, 19.5, 26, 2.2, 1.6);
    roundBase(g);
    PD.outline(g, C.outline);
    frost_caps(g);
    return g;
}

const BUSHES = [
    ['bush-a', 'bush A — touffes (big round clumps, under-shadow + highlight)', bushA],
    ['bush-b', 'bush B — feuilles (distinct leaves, back-to-front)', bushB],
    ['bush-c', 'bush C — mixte (A clumps + B leaves detail)', bushC],
    ['bush-d', 'bush D — dôme (tall single-peak clump dome + edge leaves)', bushD],
];

const GAME_HEADERS = {
    'bush-a': 'bush-a.px — 24x36 bush variant A « touffes » (big round clumps), circular base.\n' +
        '# Picked per bush cell by bush_sprite_index(map.seed, x, y) — src/core/engine.mjs. Drawn with a renderer lift (cell_sprite, 1/4 cell) so the base sits a quarter cell above the bottom edge; M7 palette.',
    'bush-b': 'bush-b.px — 24x36 bush variant B « feuilles » (distinct small leaves), circular base.\n' +
        '# Picked per bush cell by bush_sprite_index(map.seed, x, y) — src/core/engine.mjs. Drawn with a renderer lift (cell_sprite, 1/4 cell) so the base sits a quarter cell above the bottom edge; M7 palette.',
    'bush-c': 'bush-c.px — 24x36 bush variant C « mixte » (A clumps + B leaves detail), circular base.\n' +
        '# Picked per bush cell by bush_sprite_index(map.seed, x, y) — src/core/engine.mjs. Drawn with a renderer lift (cell_sprite, 1/4 cell) so the base sits a quarter cell above the bottom edge; M7 palette.',
    'bush-d': 'bush-d.px — 24x36 bush variant D « dôme » (tall single-peak clump dome + edge leaves), circular base.\n' +
        '# Picked per bush cell by bush_sprite_index(map.seed, x, y) — src/core/engine.mjs. Drawn with a renderer lift (cell_sprite, 1/4 cell) so the base sits a quarter cell above the bottom edge; M7 palette.',
};

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const rootDir = path.join(__dirname, '..');
    const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
    const PX = PNG_NODE.loadPx(rootDir);

    let failures = 0;
    const emit = !!process.env.BUSH_EMIT;
    for (const b of BUSHES) {
        const name = b[0], label = b[1], fn = b[2];
        const g = fn();
        console.log('=== ' + name + ' — ' + label);
        console.log(PD.ascii(g, CHARS));
        const problems = PD.checkSeal(g, name, C.outline);
        if (problems.length > 0) {
            failures += problems.length;
            for (const p of problems) { console.log('SEAL BREACH: ' + p); }
        } else {
            console.log('seal: OK');
        }
        if (emit && GAME_HEADERS[name]) {
            fs.writeFileSync(path.join(rootDir, 'sprites-pixel', name + '.px'),
                PX.serialize_px(GAME_HEADERS[name], g.px));
            console.log('emitted ' + name + '.px to sprites-pixel/');
        }
        console.log('');
    }
    if (failures > 0) {
        throw new Error(failures + ' seal breach(es) — fix before showing');
    }
    console.log('done');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
