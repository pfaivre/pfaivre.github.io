// gen_home_icon.gjs — regenerate images/ange-gardien.png (home-page icon).
// Composites sprites-pixel/halo.px above sprites-pixel/toudou-idle.px on a
// 32x32 canvas (the exact .icon display size in index.css, so the icon
// scales 1:1 at 32px and 2:2 at the 64px breakpoint), over the game's meadow
// grass (authored palette from sprites-pixel/autotile/grass-fill.px:
// #5cb544 base + #4a9c38/#74cc58/#93e06b tuft blades), encodes with
// tools/png_lib.js. Run: gjs ange-gardien/tools/gen_home_icon.gjs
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

// 32x32 canvas: halo centered on the toudou's horizontal center, 1px above
// the head (same offset as ange-gardien-render.js), toudou at the bottom.
const W = 32, H = 32;
const TOUDOU_X = (W - toudou.w) / 2, TOUDOU_Y = H - toudou.h;
const HALO_X = TOUDOU_X + (toudou.w - halo.w) / 2, HALO_Y = TOUDOU_Y - halo.h - 1;

// Meadow-grass background: the authored grass-fill palette — green base
// + small hand-placed tufts in the margins around Toudou and the halo
// (toudou box x4..27/y8..31, halo x8..23/y1..6) so the blades stay visible
// around the sprites. Owner decision 2026-12-20: grass instead of water.
const G_BASE = '#5cb544', G_DARK = '#4a9c38', G_LIGHT = '#74cc58', G_HI = '#93e06b';
const grid = [];
for (let y = 0; y < H; y++) { grid.push(new Array(W).fill(G_BASE)); }
// one tuft = 3x2 stamp: light tip over a dark/light/dark blade base
const TUFT = [[1, 0, G_HI], [0, 1, G_DARK], [1, 1, G_LIGHT], [2, 1, G_DARK]];
const TUFTS = [ // [x, y] top-left of each stamp, margins only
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

// colors grid -> {w, h, palette, rows} for px_to_png_bytes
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
const out = Gio.File.new_for_path(REPO + '/images/ange-gardien.png');
const stream = out.replace(null, false, Gio.FileCreateFlags.NONE, null);
stream.write_all(new Uint8Array(bytes), null);
stream.close(null);
print('wrote ' + out.get_path() + ' (' + bytes.length + ' bytes, ' + W + 'x' + H + ')');
