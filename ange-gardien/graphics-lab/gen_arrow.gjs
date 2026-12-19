// gen_arrow.gjs — arrow rework drafts (graphics lab, 2026-12-19).
// 4 style variants at 24x24, up-pointing (the renderer rotates the sprite per
// direction: arrow_angle_for(dir) = dir * 90). Each variant is rendered to its
// own PNG sheet on a grass background (with the board's every-other-cell
// darkening): row 1 = up at 8x, row 2 = the 4 rotations at 4x, row 3 = true
// size 1x and 2x. Encoded directly with tools/png_lib.js (no SVG/inkscape).
//
// Run:  gjs ange-gardien/graphics-lab/gen_arrow.gjs
// Out:  graphics-lab/.sheet/arrow-var-<A|B|C|D>.png
//
// Variants (all share variant A's silhouette for a fair comparison):
//   A — refined golden (current palette family, cleaner shading)
//   B — wooden signpost (plank tones, grain dashes, two nails)
//   C — carved into the ground (shadowed top/left walls, lit bottom/right)
//   D — flat bold (no outline, offset drop shadow)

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
const PNG = loadLib(GLib.build_filenamev([rootDir, 'tools', 'png_lib.js']), 'PX_PNG_LIB');

/* ---------- variant A: refined golden, 24x24 up arrow ---------- */
const A_PAL = { o: '#5b4636', h: '#fff3c4', a: '#ffd166', A: '#f0b429', d: '#d99a1f' };
const A_ROWS = [
    '........................',
    '...........oo...........',
    '..........ohao..........',
    '.........ohaaAo.........',
    '........ohaaaAAo........',
    '.......ohaaaaAAAo.......',
    '......ohaaaaaAAAAo......',
    '.....ohaaaaaaAAAAAo.....',
    '....ohaaaaaaaAAAAAAo....',
    '....oaaaaaaaaAAAAAAo....',
    '....oaaaaaaaaAAAAAdo....',
    '....oaaaaaaaaAAAAAdo....',
    '....oooooaaAAddooooo....',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oooooooo........',
    '........................',
];

/* ---------- grid helpers (grid = array of rows of '#rrggbb' | null) ---------- */
function toGrid(rows, pal) {
    const w = rows[0].length;
    rows.forEach((r, i) => {
        if (r.length !== w) { throw new Error('row ' + i + ' has ' + r.length + ' chars, expected ' + w); }
    });
    return rows.map((row) => Array.from(row).map((ch) => pal[ch] || null));
}
function rot90cw(g) {
    const h = g.length, w = g[0].length;
    const out = [];
    for (let y = 0; y < w; y++) {
        const row = [];
        for (let x = 0; x < h; x++) { row.push(g[h - 1 - x][y]); }
        out.push(row);
    }
    return out;
}
function blit(dst, src, ox, oy, scale) {
    for (let y = 0; y < src.length; y++) {
        for (let x = 0; x < src[0].length; x++) {
            const c = src[y][x];
            if (c === null) { continue; }
            for (let dy = 0; dy < scale; dy++) {
                for (let dx = 0; dx < scale; dx++) {
                    dst[oy + y * scale + dy][ox + x * scale + dx] = c;
                }
            }
        }
    }
}
function newGrid(w, h, fill) {
    const g = [];
    for (let y = 0; y < h; y++) { g.push(new Array(w).fill(fill)); }
    return g;
}
// grass background with the board's every-other-32px-cell darkening
function grassBg(w, h) {
    const g = newGrid(w, h, null);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const cell = (Math.floor(x / 32) + Math.floor(y / 32)) % 2;
            g[y][x] = cell === 0 ? '#5cb544' : '#55aa3f';
        }
    }
    return g;
}

/* ---------- variant transforms (all from A's grid) ---------- */
const A = toGrid(A_ROWS, A_PAL);

// B — wooden signpost: plank tones + grain dashes + two nails
function variantB() {
    const map = { '#5b4636': '#3d2c1e', '#fff3c4': '#a5834f', '#ffd166': '#8f6b45', '#f0b429': '#8f6b45', '#d99a1f': '#6b4f33' };
    const g = A.map((row) => row.map((c) => (c === null ? null : map[c])));
    const grain = '#6b4f33', nail = '#e8d8b0', wood = '#8f6b45';
    const dashes = [[5, 9, 11], [8, 13, 16], [10, 6, 8], [15, 10, 12], [18, 11, 13], [20, 9, 10]];
    for (const [y, x0, x1] of dashes) {
        for (let x = x0; x <= x1; x++) { if (g[y][x] === wood) { g[y][x] = grain; } }
    }
    for (const [x, y] of [[6, 10], [17, 10]]) { if (g[y][x] !== null) { g[y][x] = nail; } }
    return g;
}

// C — carved into the ground: top/left silhouette walls in shadow, bottom/right
// lit, soil floor darkened next to the shadowed wall, deterministic speckles
function variantC() {
    const h = A.length, w = A[0].length;
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? null : A[y][x];
    const g = newGrid(w, h, null);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = A[y][x];
            if (c === null) { continue; }
            if (c === '#5b4636') { // outline -> groove wall
                const topLeft = at(x, y - 1) === null || at(x - 1, y) === null;
                g[y][x] = topLeft ? '#3d2c1e' : '#a5834f';
            } else if (c === '#fff3c4') { g[y][x] = '#a5834f'; }
            else if (c === '#d99a1f') { g[y][x] = '#6b4f33'; }
            else { g[y][x] = '#7a5a3a'; }
        }
    }
    // ambient occlusion: floor pixels touching a shadow wall darken; speckles
    const out = g.map((row) => row.slice());
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (g[y][x] !== '#7a5a3a') { continue; }
            const nearShadow = at(x, y - 1) === '#3d2c1e' || at(x - 1, y) === '#3d2c1e' ||
                g[y - 1] && g[y - 1][x] === '#3d2c1e' || g[y][x - 1] === '#3d2c1e';
            if (nearShadow || (x * 7 + y * 13) % 11 === 0) { out[y][x] = '#6b4f33'; }
        }
    }
    return out;
}

// D — flat bold: no outline, offset drop shadow in dark green
function variantD() {
    const h = A.length, w = A[0].length;
    const g = newGrid(w, h, null);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = A[y][x];
            if (c === null || c === '#5b4636') { continue; }
            if (y + 2 < h && x + 2 < w && g[y + 2][x + 2] === null) { g[y + 2][x + 2] = '#3f7d46'; }
        }
    }
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = A[y][x];
            if (c !== null && c !== '#5b4636') { g[y][x] = c; }
        }
    }
    return g;
}

/* ---------- sheet rendering ---------- */
const M = 16, GAP = 12;
const SHEET_W = M + 4 * 96 + 3 * 8 + M;           // rotations row is the widest
const SHEET_H = M + 192 + GAP + 96 + GAP + 48 + M;

function encodeSheet(grid, path) {
    const h = grid.length, w = grid[0].length;
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755); // .sheet may not exist
    const CHARSET = ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const pal = { '.': null };
    const rows = [];
    for (let y = 0; y < h; y++) {
        const row = [];
        for (let x = 0; x < w; x++) {
            const c = grid[y][x];
            const key = c === null ? '.' : c;
            if (!(key in pal)) {
                const ch = CHARSET[Object.keys(pal).length - 1];
                if (!ch) { throw new Error('palette overflow'); }
                pal[key] = ch;
            }
            row.push(pal[key]);
        }
        rows.push(row);
    }
    const palette = {};
    for (const k of Object.keys(pal)) { palette[pal[k]] = k === '.' ? null : k; }
    const bytes = PNG.px_to_png_bytes({ w: w, h: h, palette: palette, rows: rows });
    GLib.file_set_contents(path, new Uint8Array(bytes));
    print('wrote ' + path + ' (' + w + 'x' + h + ')');
}

function renderVariant(name, grid) {
    const sheet = grassBg(SHEET_W, SHEET_H);
    blit(sheet, grid, M, M, 8);                                   // up at 8x
    const rots = [grid, rot90cw(grid), rot90cw(rot90cw(grid)), rot90cw(rot90cw(rot90cw(grid)))];
    for (let i = 0; i < 4; i++) {                                 // rotations at 4x
        blit(sheet, rots[i], M + i * (96 + 8), M + 192 + GAP, 4);
    }
    const y3 = M + 192 + GAP + 96 + GAP;
    blit(sheet, grid, M, y3, 1);                                  // true size 1x
    blit(sheet, grid, M + 24 + GAP, y3, 2);                       // and 2x
    encodeSheet(sheet, GLib.build_filenamev([dir, '.sheet', 'arrow-var-' + name + '.png']));
}

renderVariant('A', A);
renderVariant('B', variantB());
renderVariant('C', variantC());
renderVariant('D', variantD());

// ARROW_EMIT=1 adopts variant A as the game arrow sprite (sprites-pixel/arrow.px),
// keeping this script the source of truth for the art (same pattern as
// CUT_EMIT / WALL_EMIT / BUSH_EMIT). Re-pack with: gjs ange-gardien/tools/px_pack.js
if (GLib.getenv('ARROW_EMIT')) {
    const out = [
        '# arrow.px — 24x24 up arrow, variant A « refined golden » (graphics-lab gen_arrow.gjs, 2026-12-19).',
        '# Light from the upper-left; the renderer rotates the sprite per direction',
        '# (arrow_angle_for) and centers it in the 32x32 cell. Hover-above-ground',
        '# animation planned as a later engine/render tweak (owner note 2026-12-19).',
        'palette:',
        '  . = none',
    ];
    for (const ch of Object.keys(A_PAL)) { out.push('  ' + ch + ' = ' + A_PAL[ch]); }
    out.push('rows:');
    for (const row of A_ROWS) { out.push(row); }
    const path = GLib.build_filenamev([rootDir, 'sprites-pixel', 'arrow.px']);
    GLib.file_set_contents(path, out.join('\n') + '\n');
    print('emitted variant A arrow to ' + path);
}
print('done — 4 arrow drafts in graphics-lab/.sheet/arrow-var-*.png');
