// gen_bush.gjs — bush redesign proposals (graphics lab).
// 24x36 like sprites-pixel/bush.px, drawn with a half-cell lift in the renderer
// rows overflow into the cell above), M7 bush palette kept for cohesion with
// the grass. Proposals:
//   bush-a — « touffes »: mound of big round clumps, each with under-shadow
//            and highlight, dark base mound filling the gaps.
//   bush-b — « feuilles »: bush built from distinct leaves, each with its own
//            under-shadow and highlight.
//   bush-c — « mixte »: A's big clumps for structure + B's small leaves as
//            detail on top and on the silhouette edges (the game's 3rd variant).
//   bush-orig — « original+ » (lab only): the EXACT M7 silhouette with clean
//            diagonal band shading instead of the noise dither.
//
// Run:  gjs ange-gardien/graphics-lab/gen_bush.gjs
// Then: gjs ange-gardien/graphics-lab/build_preview.gjs   (preview.html gallery)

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

const W = 24, H = 36;

// M7 bush palette (sprites-pixel/bush.px) — kept so proposals stay cohesive
// with the grass tiles and the rest of the M7 art.
const C = {
    outline: '#2e4a26',
    dark:    '#3f7d46',
    mid:     '#58b368',
    light:   '#6cc47a',
    hi:      '#a5e3ae',
};
const CHARS = { [C.outline]: 'o', [C.dark]: 'D', [C.mid]: 'b', [C.light]: 'B', [C.hi]: 'l' };

// One shaded lobe helper was replaced by clump()/leaf() — see bush-a/bush-b.

// One round clump: dark under-shadow, mid body, light top-left, 1px highlight.
function clump(g, cx, cy, rx, ry) {
    PD.blob(g, cx, cy + 1, rx, ry, 2.8, C.dark);
    PD.blob(g, cx, cy, rx, ry, 2.8, C.mid);
    PD.blob(g, cx - 0.5, cy - 0.5, rx * 0.6, ry * 0.6, 2.8, C.light);
    PD.set(g, Math.round(cx - rx * 0.4), Math.round(cy - ry * 0.5), C.hi);
}

// Circular base (review 2026-12-19): cut the bottom silhouette along a circle
// arc — center (11.5, 20), R 15.5 — so the base reads as a round ball sitting
// on the tile instead of a flat wide mound. Bottom-row widths become
// 8/14/16/20/22/24 px (rows 35..30), a smooth arc; nothing above row 30 is
// touched. Only cuts, never adds. Then a 1px dark under-rim along the new
// bottom edge (the underside sits in shadow), before the auto-outline.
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

/* ---------------- bush-a — « touffes » : chunky round clumps ----------------
   A mound of big round leaf-clumps (back-to-front, top first), each with its
   own under-shadow and highlight; dark base mound fills the gaps between
   clumps so no transparent holes get outlined. */
function bushA() {
    const g = PD.newGrid(W, H);
    // dark base mound (fills gaps between clumps)
    PD.blob(g, 11.5, 21, 9.5, 14.5, 3, C.dark);
    PD.blob(g, 6, 28, 4.5, 7, 3, C.dark);
    PD.blob(g, 17.5, 28, 4.5, 7, 3, C.dark);
    // crown clumps
    clump(g, 8, 8, 3.5, 3); clump(g, 15, 7, 3.5, 3); clump(g, 11.5, 11, 4, 3.5);
    // upper row
    clump(g, 5, 14, 3, 2.5); clump(g, 18, 14, 3, 2.5);
    clump(g, 8, 17, 3.5, 3); clump(g, 15, 17, 3.5, 3); clump(g, 11.5, 16, 4, 3);
    // middle row
    clump(g, 4.5, 22, 3, 2.5); clump(g, 19, 22, 3, 2.5);
    clump(g, 7, 24, 3.5, 3); clump(g, 16, 24, 3.5, 3); clump(g, 11.5, 22, 4, 3);
    // front row (bottom, reaches the ground row 35)
    clump(g, 6, 30, 3.5, 3); clump(g, 17, 30, 3.5, 3); clump(g, 11.5, 29, 4.5, 3.5);
    clump(g, 8.5, 33, 3.5, 2.5); clump(g, 14.5, 33, 3.5, 2.5); clump(g, 11.5, 34, 4, 2);
    roundBase(g);
    PD.outline(g, C.outline);
    return g;
}

/* ---------------- bush-b — « feuilles » : distinct leaves -------------------
   Each leaf: dark under-edge, mid body, light top, 1px highlight. Drawn
   back-to-front (top leaves first, bottom/front leaves last) so the under-edge
   of each leaf reads as a separation line against the leaf below. */
function leaf(g, cx, cy, rx, ry) {
    PD.blob(g, cx, cy + 1, rx, ry, 2.5, C.dark);
    PD.blob(g, cx, cy, rx, ry, 2.5, C.mid);
    PD.blob(g, cx - 0.5, cy - 0.5, Math.max(1, rx - 1), Math.max(0.8, ry - 0.7), 2.5, C.light);
    PD.set(g, Math.round(cx - rx + 1), Math.round(cy - ry + 1), C.hi);
}

function bushB() {
    const g = PD.newGrid(W, H);
    // dark base silhouette first: gaps between leaves show dark foliage
    // instead of transparent holes (which the auto-outline would speckle).
    PD.blob(g, 11.5, 20, 9.5, 15, 3, C.dark);
    PD.blob(g, 6, 28, 4.5, 7, 3, C.dark);
    PD.blob(g, 17.5, 28, 4.5, 7, 3, C.dark);
    // back rows (top of the bush)
    leaf(g, 8, 7, 3, 2); leaf(g, 15, 6, 3, 2); leaf(g, 11.5, 10, 3.5, 2);
    leaf(g, 5, 11, 2.5, 2); leaf(g, 18.5, 11, 2.5, 2);
    // middle rows
    leaf(g, 7.5, 15, 3, 2); leaf(g, 12, 14, 3, 2); leaf(g, 16.5, 16, 3, 2);
    leaf(g, 4.5, 18, 2.5, 2); leaf(g, 19.5, 19, 2.5, 2); leaf(g, 10, 19, 3, 2);
    leaf(g, 14, 21, 3, 2); leaf(g, 6.5, 23, 3, 2);
    // front rows (bottom of the bush)
    leaf(g, 11, 24, 3.5, 2); leaf(g, 17.5, 25, 2.5, 2); leaf(g, 8, 27, 3, 2);
    leaf(g, 13, 28, 3, 2); leaf(g, 19, 29, 2.5, 2); leaf(g, 5, 30, 2.5, 2);
    leaf(g, 10, 31, 3, 2); leaf(g, 15.5, 32, 3, 2);
    leaf(g, 7, 34, 3, 2); leaf(g, 12, 34.5, 3.5, 2); leaf(g, 17.5, 34.5, 3, 2);
    roundBase(g);
    PD.outline(g, C.outline);
    return g;
}

/* ---------------- bush-c — « mixte » : A's clumps + B's leaves ---------------
   Big round clumps give the chunky structure (like bush-a), small leaves are
   scattered on top of the clumps and along the silhouette edges for fine
   detail (like bush-b). Draw order: dark base, clumps, then leaves on top. */
function bushC() {
    const g = PD.newGrid(W, H);
    // dark base mound (fills gaps)
    PD.blob(g, 11.5, 21, 9.5, 14.5, 3, C.dark);
    PD.blob(g, 6, 28, 4.5, 7, 3, C.dark);
    PD.blob(g, 17.5, 28, 4.5, 7, 3, C.dark);
    // clumps (structure) — A's layout minus the edge clumps (leaves define
    // the side edges here)
    clump(g, 8, 8, 3.5, 3); clump(g, 15, 7, 3.5, 3); clump(g, 11.5, 11, 4, 3.5);
    clump(g, 5, 14, 3, 2.5); clump(g, 18, 14, 3, 2.5);
    clump(g, 8, 17, 3.5, 3); clump(g, 15, 17, 3.5, 3); clump(g, 11.5, 16, 4, 3);
    clump(g, 7, 24, 3.5, 3); clump(g, 16, 24, 3.5, 3); clump(g, 11.5, 22, 4, 3);
    clump(g, 6, 30, 3.5, 3); clump(g, 17, 30, 3.5, 3); clump(g, 11.5, 29, 4.5, 3.5);
    clump(g, 8.5, 33, 3.5, 2.5); clump(g, 14.5, 33, 3.5, 2.5); clump(g, 11.5, 34, 4, 2);
    // leaves (detail) — on the crown, on clump junctions, along the edges
    leaf(g, 9, 5.5, 2.5, 1.8); leaf(g, 14, 5, 2.5, 1.8); leaf(g, 11.5, 8.5, 3, 2);
    leaf(g, 3.5, 12, 2.5, 1.8); leaf(g, 20, 12.5, 2.5, 1.8);
    leaf(g, 6, 19.5, 2.5, 1.8); leaf(g, 17, 20, 2.5, 1.8); leaf(g, 11.5, 19.5, 3, 2);
    leaf(g, 3, 24, 2.5, 1.8); leaf(g, 20.5, 25, 2.5, 1.8);
    leaf(g, 9, 26.5, 2.5, 1.8); leaf(g, 14, 27, 2.5, 1.8);
    leaf(g, 4.5, 31, 2.5, 1.8); leaf(g, 19, 32, 2.5, 1.8);
    leaf(g, 9.5, 35, 3, 1.8); leaf(g, 14, 35, 3, 1.8);
    roundBase(g);
    PD.outline(g, C.outline);
    return g;
}

/* ---------------- bush-orig — « original+ » (lab only) : M7 shape, clean shading
   The fill mask of sprites-pixel/bush.px (everything except its outline) is
   the silhouette — pixel-identical shape. Shading by diagonal distance from
   the bottom-right edge (light from the top-left): d(x,y) = how many diagonal
   steps down-right stay inside the mask. Bands: dark rim, mid body, light,
   highlight — concentric bands that follow the silhouette, so every protrusion
   is lit on its top-left and shadowed on its bottom-right.
   The auto-outline then reproduces the M7 outline position exactly. */
function bushOrig() {
    const g = PD.newGrid(W, H);
    let bytes = null;
    try {
        bytes = GLib.file_get_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', 'bush.px']))[1];
    } catch (e) { return null; } // M7 bush.px was deleted when the variants were adopted
    const orig = PX.parse_px('bush.px', byteArray.toString(bytes));
    if (orig.w !== W || orig.h !== H) { throw new Error('bush.px is ' + orig.w + 'x' + orig.h + ', expected ' + W + 'x' + H); }
    const mask = [];
    for (let y = 0; y < H; y++) {
        mask.push([]);
        for (let x = 0; x < W; x++) {
            const c = orig.palette[orig.rows[y][x]];
            mask[y].push(c !== null && c !== C.outline);
        }
    }
    const inside = (x, y) => (x >= 0 && x < W && y >= 0 && y < H && mask[y][x]);
    // d(x,y): diagonal distance to the bottom-right edge (DP from bottom-right)
    const d = [];
    for (let y = 0; y < H; y++) { d.push(new Array(W).fill(0)); }
    for (let y = H - 1; y >= 0; y--) {
        for (let x = W - 1; x >= 0; x--) {
            if (!inside(x, y)) { continue; }
            d[y][x] = 1 + (inside(x + 1, y + 1) ? d[y + 1][x + 1] : 0);
        }
    }
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (!inside(x, y)) { continue; }
            const v = d[y][x];
            g.px[y][x] = v <= 2 ? C.dark : v <= 7 ? C.mid : v <= 17 ? C.light : C.hi;
        }
    }
    PD.outline(g, C.outline);
    return g;
}

const BUSHES = [
    ['bush-a', 'bush A — touffes (big round clumps, under-shadow + highlight)', bushA],
    ['bush-b', 'bush B — feuilles (distinct leaves, back-to-front)', bushB],
    ['bush-c', 'bush C — mixte (A clumps + B leaves detail)', bushC],
    ['bush-orig', 'bush orig — original+ (M7 silhouette, band shading; lab only)', bushOrig],
];

let failures = 0;
// BUSH_EMIT=1 adopts bush-a/b/c into sprites-pixel/ with game headers (the
// lab drafts keep their own headers; bush-orig is lab-only and never emitted).
const emit = !!GLib.getenv('BUSH_EMIT');
const GAME_HEADERS = {
    'bush-a': 'bush-a.px — 24x36 bush variant A « touffes » (big round clumps), circular base.\n' +
        '# Picked per bush cell by bush_sprite_index(map.seed, x, y) — ange-gardien-engine.js. Drawn with a renderer lift (cell_sprite, 1/4 cell) so the base sits a quarter cell above the bottom edge; M7 palette.',
    'bush-b': 'bush-b.px — 24x36 bush variant B « feuilles » (distinct small leaves), circular base.\n' +
        '# Picked per bush cell by bush_sprite_index(map.seed, x, y) — ange-gardien-engine.js. Drawn with a renderer lift (cell_sprite, 1/4 cell) so the base sits a quarter cell above the bottom edge; M7 palette.',
    'bush-c': 'bush-c.px — 24x36 bush variant C « mixte » (A clumps + B leaves detail), circular base.\n' +
        '# Picked per bush cell by bush_sprite_index(map.seed, x, y) — ange-gardien-engine.js. Drawn with a renderer lift (cell_sprite, 1/4 cell) so the base sits a quarter cell above the bottom edge; M7 palette.',
};
for (const b of BUSHES) {
    const name = b[0], label = b[1], fn = b[2];
    const g = fn();
    if (g === null) { print('=== ' + name + ' — skipped (source bush.px gone)'); continue; }
    print('=== ' + name + ' — ' + label);
    print(PD.ascii(g, CHARS));
    const problems = PD.checkSeal(g, name, C.outline);
    if (problems.length > 0) {
        failures += problems.length;
        for (const p of problems) { print('SEAL BREACH: ' + p); }
    } else {
        print('seal: OK');
    }
    const header = name + '.px — GRAPHICS LAB DRAFT (not packed into the game). 24x36, circular base, drawn lifted in the renderer.\n' +
        '# ' + label + '. M7 bush palette kept; regenerate with gen_bush.gjs.';
    GLib.file_set_contents(GLib.build_filenamev([dir, name + '.px']), PX.serialize_px(header, g.px));
    if (emit && GAME_HEADERS[name]) {
        GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', name + '.px']),
            PX.serialize_px(GAME_HEADERS[name], g.px));
        print('emitted ' + name + '.px to sprites-pixel/');
    }
    print('');
}
if (failures > 0) {
    throw new Error(failures + ' seal breach(es) — fix before showing');
}
print('wrote ' + BUSHES.length + ' bush draft .px files to ' + dir);
