// gen_home_icon.gjs — regenerate images/ange-gardien.png (home-page icon).
// Composites sprites-pixel/halo.px above sprites-pixel/toudou-idle.px on a
// 32x32 canvas (the exact .icon display size in index.css, so the icon
// scales 1:1 at 32px and 2:2 at the 64px breakpoint), over the game's pond
// water (SPEC §9.1 palette: #3f8fd2 base + #5aa8e0/#6cbce8 wave dashes),
// encodes with tools/png_lib.js. Run: gjs ange-gardien/tools/gen_home_icon.gjs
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

// Water-blue background: the game's pond palette (SPEC §9.1) — deep-blue base
// + a few lighter wave dashes, hand-placed in the margins around Toudou and
// the halo (toudou box x4..27/y8..31, halo x8..23/y1..6) so the dashes stay
// visible around the sprites.
const W_BASE = '#3f8fd2', W_MID = '#5aa8e0', W_HI = '#6cbce8';
const grid = [];
for (let y = 0; y < H; y++) { grid.push(new Array(W).fill(W_BASE)); }
const DASHES = [ // [x, y, length, color]
    [2, 0, 5, W_MID], [25, 0, 5, W_HI],
    [0, 4, 3, W_HI], [29, 4, 3, W_MID],
    [1, 11, 3, W_MID], [28, 13, 3, W_HI],
    [0, 20, 3, W_HI], [29, 22, 3, W_MID],
    [1, 28, 3, W_MID], [28, 29, 3, W_HI],
];
for (const d of DASHES) {
    for (let i = 0; i < d[2]; i++) { grid[d[1]][d[0] + i] = d[3]; }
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
