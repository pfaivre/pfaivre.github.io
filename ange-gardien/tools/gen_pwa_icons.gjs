// gen_pwa_icons.gjs — regenerate ange-gardien/icons/icon-{180,192,512}.png
// and icon-maskable-512.png (PWA / apple-touch-icon sources).
//
// Same 32x32 composite as gen_home_icon.gjs (halo above toudou-idle on the
// meadow-grass background), then nearest-neighbour upscaled to each target
// size so the pixel art stays sharp. The maskable variant shrinks the content
// into the 80% safe zone (a centered circle of diameter 0.8*size) and fills
// the bleed area with the grass base color, per the maskable icon spec.
//
// Run: gjs ange-gardien/tools/gen_pwa_icons.gjs
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;

const ROOT = GLib.path_get_dirname(GLib.path_get_dirname(imports.system.programPath));
const REPO = GLib.path_get_dirname(ROOT);

function readText(path) {
    const [ok, bytes] = GLib.file_get_contents(path);
    if (!ok) { throw new Error('cannot read ' + path); }
    return new TextDecoder().decode(bytes);
}

const PX = new Function(readText(ROOT + '/tools/px_lib.js') + '\n;return PX_LIB;')();
const PNG = new Function(readText(ROOT + '/tools/png_lib.js') + '\n;return PX_PNG_LIB;')();

const halo = PX.parse_px('halo', readText(ROOT + '/sprites-pixel/halo.px'));
const toudou = PX.parse_px('toudou-idle', readText(ROOT + '/sprites-pixel/toudou-idle.px'));

/* ---------- 32x32 base composite (same as gen_home_icon.gjs) ---------- */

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

/* ---------- hex -> RGBA helpers ---------- */

function hexToRgba(hex) {
    return [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
        255
    ];
}

// 32x32 grid of hex strings -> flat RGBA array
const baseRgba = new Array(W * H * 4);
for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
        const c = hexToRgba(grid[y][x]);
        const o = (y * W + x) * 4;
        baseRgba[o] = c[0]; baseRgba[o + 1] = c[1];
        baseRgba[o + 2] = c[2]; baseRgba[o + 3] = c[3];
    }
}

/* ---------- nearest-neighbour scale ---------- */

// Scale srcW x srcH RGBA into dstW x dstH RGBA (nearest-neighbour).
// The source is drawn at round(srcDim * contentScale) centered on the
// destination; the remaining area stays bgColor (full-bleed background).
// Source sampling uses the destination->source ratio for uniform
// nearest-neighbour (each dest pixel maps to exactly one source pixel).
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

/* ---------- emit icons ---------- */

const ICONS_DIR = ROOT + '/icons';
// ensure icons/ exists
try {
    Gio.File.new_for_path(ICONS_DIR).make_directory(null);
} catch (e) {
    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) { throw e; }
}

function writeIcon(name, size, contentScale) {
    const rgba = scaleRgba(baseRgba, W, H, size, size, contentScale, G_BASE);
    const result = PNG.encode_png(size, size, rgba, { color_type: 'auto' });
    const out = Gio.File.new_for_path(ICONS_DIR + '/' + name);
    const stream = out.replace(null, false, Gio.FileCreateFlags.NONE, null);
    stream.write_all(new Uint8Array(result.bytes), null);
    stream.close(null);
    print('wrote ' + out.get_path() + ' (' + result.bytes.length + ' bytes, ' +
          size + 'x' + size + ', color_type=' + result.color_type +
          (result.colors ? ', ' + result.colors + ' colors' : '') + ')');
}

// Standard icons: content fills the full canvas (scale = size/32)
writeIcon('icon-180.png', 180, 180 / 32);
writeIcon('icon-192.png', 192, 192 / 32);
writeIcon('icon-512.png', 512, 512 / 32);

// Maskable: the safe zone is a centered circle of diameter 0.8 * size.
// The full 32x32 source diagonal (32 * sqrt(2)) must fit inside that circle,
// so contentScale = 0.8 * size / (32 * sqrt(2)). The grass background fills
// the remaining bleed area (full-bleed, no transparent edges).
const MASKABLE_SIZE = 512;
const SAFE_DIAMETER = 0.8 * MASKABLE_SIZE; // 409.6
const CONTENT_DIAGONAL = 32 * Math.SQRT2;  // ~45.25
const MASKABLE_SCALE = SAFE_DIAMETER / CONTENT_DIAGONAL; // ~9.05
writeIcon('icon-maskable-512.png', MASKABLE_SIZE, MASKABLE_SCALE);
