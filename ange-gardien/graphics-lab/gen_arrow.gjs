// gen_arrow.gjs — arrow sprite source of truth (graphics lab, 2026-12-19).
// 24x24 up-pointing (the renderer rotates the sprite per direction:
// arrow_angle_for(dir) = dir * 90). Variant A « refined golden » was picked
// from the original 4 drafts (B wooden signpost / C carved / D flat bold,
// since removed); this script regenerates the emitted sprites-pixel/arrow.px
// pixel-exact and renders a preview sheet on a grass background (with the
// board's every-other-cell darkening): up at 8x, the 4 rotations at 4x, true
// size 1x and 2x. Encoded directly with tools/png_lib.js (no SVG/inkscape).
//
// Run:  gjs ange-gardien/graphics-lab/gen_arrow.gjs
// Out:  graphics-lab/.sheet/arrow-var-A.png
//
// Emit: ARROW_EMIT=1 gjs ange-gardien/graphics-lab/gen_arrow.gjs
//       (writes sprites-pixel/arrow.px, then re-run tools/px_pack.js)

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

/* ---------- the kept arrow art: 24x24 up arrow, « refined golden » ---------- */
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

/* ---------- the kept art as a color grid ---------- */
const A = toGrid(A_ROWS, A_PAL);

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
print('done — preview sheet in graphics-lab/.sheet/arrow-var-A.png');
