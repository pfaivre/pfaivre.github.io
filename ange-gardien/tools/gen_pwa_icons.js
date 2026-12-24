// PWA icon generator (Node). Top level is pure drawing code (no Node-only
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

function hexToRgba(hex) {
    return [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
        255
    ];
}

// Pure: grid -> flat RGBA byte array.
function baseRgbaOf(grid) {
    const baseRgba = new Array(W * H * 4);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const c = hexToRgba(grid[y][x]);
            const o = (y * W + x) * 4;
            baseRgba[o] = c[0]; baseRgba[o + 1] = c[1];
            baseRgba[o + 2] = c[2]; baseRgba[o + 3] = c[3];
        }
    }
    return baseRgba;
}

function scaleRgba(src, srcW, srcH, dstW, dstH, contentScale, bgHex) {
    const dst = new Array(dstW * dstH * 4);
    const bg = hexToRgba(bgHex);
    for (let i = 0; i < dstW * dstH; i++) {
        const o = i * 4;
        dst[o] = bg[0]; dst[o + 1] = bg[1]; dst[o + 2] = bg[2]; dst[o + 3] = bg[3];
    }
    const drawW = Math.round(srcW * contentScale);
    const drawH = Math.round(srcH * contentScale);
    const offX = Math.floor((dstW - drawW) / 2);
    const offY = Math.floor((dstH - drawH) / 2);
    for (let dy = 0; dy < drawH; dy++) {
        const sy = Math.min(srcH - 1, Math.floor(dy * srcH / drawH));
        for (let dx = 0; dx < drawW; dx++) {
            const sx = Math.min(srcW - 1, Math.floor(dx * srcW / drawW));
            const so = (sy * srcW + sx) * 4;
            const dof = ((offY + dy) * dstW + (offX + dx)) * 4;
            dst[dof] = src[so]; dst[dof + 1] = src[so + 1];
            dst[dof + 2] = src[so + 2]; dst[dof + 3] = src[so + 3];
        }
    }
    return dst;
}

// Maskable: the safe zone is a centered circle of diameter 0.8 * size.
// The full 32x32 source diagonal (32 * sqrt(2)) must fit inside that circle,
// so contentScale = 0.8 * size / (32 * sqrt(2)). The grass background fills
// the remaining bleed area (full-bleed, no transparent edges).
const MASKABLE_SIZE = 512;
const SAFE_DIAMETER = 0.8 * MASKABLE_SIZE;
const CONTENT_DIAGONAL = 32 * Math.SQRT2;
const MASKABLE_SCALE = SAFE_DIAMETER / CONTENT_DIAGONAL;

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const ROOT = path.join(__dirname, '..');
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
    const baseRgba = baseRgbaOf(grid);

    const ICONS_DIR = ROOT + '/icons';
    fs.mkdirSync(ICONS_DIR, { recursive: true });

    function writeIcon(name, size, contentScale) {
        const rgba = scaleRgba(baseRgba, W, H, size, size, contentScale, G_BASE);
        const result = PNG.encode_png(size, size, rgba, { color_type: 'auto' });
        const outPath = ICONS_DIR + '/' + name;
        fs.writeFileSync(outPath, Buffer.from(result.bytes));
        console.log('wrote ' + outPath + ' (' + result.bytes.length + ' bytes, ' +
              size + 'x' + size + ', color_type=' + result.color_type +
              (result.colors ? ', ' + result.colors + ' colors' : '') + ')');
    }

    writeIcon('icon-180.png', 180, 180 / 32);
    writeIcon('icon-192.png', 192, 192 / 32);
    writeIcon('icon-512.png', 512, 512 / 32);
    writeIcon('icon-maskable-512.png', MASKABLE_SIZE, MASKABLE_SCALE);
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
