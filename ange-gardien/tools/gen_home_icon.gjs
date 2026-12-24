const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..');
const REPO = path.join(ROOT, '..');

function readText(file) {
    return fs.readFileSync(file, 'utf8');
}

const PX = new Function(readText(ROOT + '/tools/px_lib.js') + '\n;return PX_LIB;')();
const PNG = new Function('PX_ZLIB_DEFLATE',
    readText(ROOT + '/tools/png_lib.js') + '\n;return PX_PNG_LIB;')(
    function(bytes) { return Array.from(zlib.deflateSync(Buffer.from(bytes), { level: 9 })); });

const halo = PX.parse_px('halo', readText(ROOT + '/sprites-pixel/halo.px'));
const toudou = PX.parse_px('toudou-idle', readText(ROOT + '/sprites-pixel/toudou-idle.px'));

const W = 32, H = 32;
const TOUDOU_X = (W - toudou.w) / 2, TOUDOU_Y = H - toudou.h;
const HALO_X = TOUDOU_X + (toudou.w - halo.w) / 2, HALO_Y = TOUDOU_Y - halo.h - 1;

const G_BASE = '#5cb544', G_DARK = '#4a9c38', G_LIGHT = '#74cc58', G_HI = '#93e06b';
const grid = [];
for (let y = 0; y < H; y++) { grid.push(new Array(W).fill(G_BASE)); }
const TUFT = [[1, 0, G_HI], [0, 1, G_DARK], [1, 1, G_LIGHT], [2, 1, G_DARK]];
const TUFTS = [
    [1, 0], [4, 3], [25, 0], [28, 3],
    [0, 10], [1, 17], [0, 24],
    [28, 12], [29, 19], [28, 26],
];
for (const t of TUFTS) {
    for (const p of TUFT) { grid[t[1] + p[1]][t[0] + p[0]] = p[2]; }
}

function blit(px, ox, oy) {
    const colors = PX.px_colors(px);
    for (let y = 0; y < px.h; y++) {
        for (let x = 0; x < px.w; x++) {
            if (colors[y][x] !== null) { grid[oy + y][ox + x] = colors[y][x]; }
        }
    }
}
blit(halo, HALO_X, HALO_Y);
blit(toudou, TOUDOU_X, TOUDOU_Y);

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

const bytes = PNG.px_to_png_bytes({ w: W, h: H, palette: palette, rows: rows });
const outPath = REPO + '/images/ange-gardien.png';
fs.writeFileSync(outPath, Buffer.from(bytes));
console.log('wrote ' + outPath + ' (' + bytes.length + ' bytes, ' + W + 'x' + H + ')');
