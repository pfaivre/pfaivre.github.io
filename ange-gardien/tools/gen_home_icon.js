// Home icon generator (Node). Top level is pure drawing code (no Node-only
// references); all file access lives in main() at the bottom.

const W = 32, H = 32;

const G_BASE = '#5cb544', G_DARK = '#4a9c38', G_LIGHT = '#74cc58', G_HI = '#93e06b';
const TUFT = [[1, 0, G_HI], [0, 1, G_DARK], [1, 1, G_LIGHT], [2, 1, G_DARK]];
const TUFTS = [
    [1, 0], [4, 3], [25, 0], [28, 3],
    [0, 10], [1, 17], [0, 24],
    [28, 12], [29, 19], [28, 26],
];

// Pure: the 32x32 icon grid from the halo/toudou sprites, each as
// { w, h, colors } (colors as parsed by PX.px_colors).
function buildGrid(halo, toudou) {
    const toudouX = (W - toudou.w) / 2, toudouY = H - toudou.h;
    const haloX = toudouX + (toudou.w - halo.w) / 2, haloY = toudouY - halo.h - 1;
    const grid = [];
    for (let y = 0; y < H; y++) { grid.push(new Array(W).fill(G_BASE)); }
    for (const t of TUFTS) {
        for (const p of TUFT) { grid[t[1] + p[1]][t[0] + p[0]] = p[2]; }
    }
    function blit(sprite, ox, oy) {
        for (let y = 0; y < sprite.h; y++) {
            for (let x = 0; x < sprite.w; x++) {
                if (sprite.colors[y][x] !== null) { grid[oy + y][ox + x] = sprite.colors[y][x]; }
            }
        }
    }
    blit(halo, haloX, haloY);
    blit(toudou, toudouX, toudouY);
    return grid;
}

// Pure: grid -> { palette, rows } for PNG.px_to_png_bytes.
function gridToPaletteRows(grid) {
    const CHARSET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const palette = { '.': null };
    const charOf = { 'null': '.' };
    const rows = [];
    for (let y = 0; y < H; y++) {
        const row = [];
        for (let x = 0; x < W; x++) {
            const key = String(grid[y][x]);
            if (!(key in charOf)) {
                const ch = CHARSET[Object.keys(charOf).length - 1];
                if (!ch) { throw new Error('palette overflow'); }
                charOf[key] = ch;
                palette[ch] = grid[y][x];
            }
            row.push(charOf[key]);
        }
        rows.push(row);
    }
    return { palette: palette, rows: rows };
}

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const ROOT = path.join(__dirname, '..');
    const REPO = path.join(ROOT, '..');
    const PNG_NODE = require(path.join(ROOT, 'tools', 'png_node.js'));
    const PX = PNG_NODE.loadPx(ROOT);
    const PNG = PNG_NODE.loadPng(ROOT);

    function readText(file) {
        return fs.readFileSync(file, 'utf8');
    }
    const haloPx = PX.parse_px('halo', readText(ROOT + '/sprites-pixel/halo.px'));
    const toudouPx = PX.parse_px('toudou-idle', readText(ROOT + '/sprites-pixel/toudou-idle.px'));
    const grid = buildGrid(
        { w: haloPx.w, h: haloPx.h, colors: PX.px_colors(haloPx) },
        { w: toudouPx.w, h: toudouPx.h, colors: PX.px_colors(toudouPx) });
    const pr = gridToPaletteRows(grid);

    const bytes = PNG.px_to_png_bytes({ w: W, h: H, palette: pr.palette, rows: pr.rows });
    const outPath = REPO + '/images/ange-gardien.png';
    fs.writeFileSync(outPath, Buffer.from(bytes));
    console.log('wrote ' + outPath + ' (' + bytes.length + ' bytes, ' + W + 'x' + H + ')');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
