// gen_shop.gjs — boutique icon source of truth (graphics lab, 2026-12-20).
// The five BUYABLES icons, 24x24 like the rest of the reworked art family.
// They reuse the emitted arrow.px / katana.px grids where possible (badges
// compose in the empty bottom-right corner); the hourglass and the magnet are
// drawn from scratch. The kept designs are the owner picks from the draft
// rounds (fleche/katana: bare symmetric white "+"; infini: gold infinity
// shifted 1px left; sablier: wood caps + gold sand + bare "+"; aimant: fully
// rounded U, no coin) — the unkept draft variants (disc-plus badges, white
// infinity, brass/red hourglass, coin magnet) have been removed.
//
// Run:  gjs ange-gardien/graphics-lab/gen_shop.gjs
// Out:  graphics-lab/.sheet/shop.png (rows: fleche, katana, infini, sablier,
//       aimant; 4x zoom, 2x and true size on the boutique panel cream)
//
// Emit: SHOP_EMIT=1 gjs ange-gardien/graphics-lab/gen_shop.gjs
//       (writes the five sprites-pixel/shop-*.px, then re-run
//       tools/px_pack.js). The emitted headers keep the historical variant
//       letters so the files stay byte-identical to the adopted drafts.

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
const PNG = loadLib(GLib.build_filenamev([rootDir, 'tools', 'png_lib.js']), 'PX_PNG_LIB');

function loadPx(name) {
    const [ok, bytes] = GLib.file_get_contents(
        GLib.build_filenamev([rootDir, 'sprites-pixel', name + '.px']));
    if (!ok) { throw new Error('cannot read ' + name); }
    return PX.px_colors(PX.parse_px(name, byteArray.toString(bytes)));
}

const W = 24, H = 24;
const COL = {
    o: '#5b4636', w: '#ffffff', b: '#dfe6ee',
    g: '#f0b429', G: '#ffd166', d: '#d99a1f',
    r: '#d84b3b', R: '#a83a2e', l: '#e86a5a',
    n: '#8a6f4d', N: '#6b4f33', L: '#a5834f'
};

/* ---------- grid helpers ---------- */
function newGrid(w, h) {
    const g = [];
    for (let y = 0; y < h; y++) { g.push(new Array(w).fill(null)); }
    return g;
}
function blit(dst, src, ox, oy) {
    for (let y = 0; y < src.length; y++) {
        for (let x = 0; x < src[0].length; x++) {
            if (src[y][x] !== null) { dst[oy + y][ox + x] = src[y][x]; }
        }
    }
}
// outline ring around the filled pixels of g (8-neighbour), written in place
function outline(g) {
    const h = g.length, w = g[0].length;
    const out = g.map((row) => row.slice());
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (g[y][x] !== null) { continue; }
            let near = false;
            for (let dy = -1; dy <= 1 && !near; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const yy = y + dy, xx = x + dx;
                    if (yy >= 0 && yy < h && xx >= 0 && xx < w && g[yy][xx] !== null) { near = true; break; }
                }
            }
            if (near) { out[y][x] = COL.o; }
        }
    }
    return out;
}

/* ---------- badges (drawn on their own layer, outlined, then composited) ---------- */
// bare outlined white plus, bottom-right corner — 2px arms, 6 long, both
// bars centered exactly on (19,19); the integer center makes the plus
// mirror-symmetric on the pixel grid (review fix: the previous bars were
// offset from each other by 1px, and the owner wants a clear symmetric +)
function badgeBarePlus() {
    const g = newGrid(W, H);
    for (let y = 16; y <= 21; y++) { g[y][18] = COL.w; g[y][19] = COL.w; }
    for (let x = 16; x <= 21; x++) { g[18][x] = COL.w; g[19][x] = COL.w; }
    return outline(g);
}
// gold infinity: Gerono lemniscate stroke (true figure-eight with a center
// pinch), bottom-right corner, shifted 1px left so the outline ring stays
// on-grid (review fix: at cx=18.5 the stroke reached col 23 and the right
// border was clipped). x = cx + a*cos(t), y = cy + b*sin(t)*cos(t)
function badgeInfinity() {
    const g = newGrid(W, H);
    const cx = 17.5, cy = 19.5, a = 4.2, b = 5.2;
    const pts = [];
    for (let i = 0; i < 240; i++) {
        const t = i / 240 * Math.PI * 2;
        pts.push([cx + a * Math.cos(t), cy + b * Math.sin(t) * Math.cos(t)]);
    }
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const px = x + 0.5, py = y + 0.5;
            let best = Infinity;
            for (const [qx, qy] of pts) {
                const d = (px - qx) * (px - qx) + (py - qy) * (py - qy);
                if (d < best) { best = d; }
            }
            if (best > 1.0) { continue; }
            const dx = px - cx, dy = py - cy;
            g[y][x] = (dx + dy < -1.5) ? COL.G : ((dx + dy > 1.5) ? COL.d : COL.g);
        }
    }
    return outline(g);
}

/* ---------- from-scratch icons ---------- */
// hourglass: wood caps rows 2..4 / 19..21 (cols 3..13, kept narrow so the
// plus badge has clean cream separation), pale glass bulbs rows 5..18,
// gold sand inside, bare plus badge composited at the bottom-right.
function hourglass() {
    const g = newGrid(W, H);
    // caps
    for (const y0 of [2, 19]) {
        for (let y = y0; y < y0 + 3; y++) {
            for (let x = 3; x <= 13; x++) {
                g[y][x] = (x <= 4) ? COL.L : ((x >= 12) ? COL.N : COL.n);
            }
        }
    }
    // glass bulbs (row: [x0, x1]) — neck cols 7..8
    const upper = [[5, 4, 12], [6, 5, 11], [7, 6, 10], [8, 7, 9], [9, 7, 9], [10, 7, 8], [11, 7, 8]];
    const lower = [[12, 7, 8], [13, 7, 8], [14, 7, 9], [15, 7, 9], [16, 6, 10], [17, 5, 11], [18, 4, 12]];
    for (const [y, x0, x1] of upper.concat(lower)) {
        for (let x = x0; x <= x1; x++) {
            g[y][x] = (x === x0) ? COL.w : COL.b; // lit left edge
        }
    }
    // sand: residual in the upper bulb, stream, pile in the lower bulb
    for (let x = 7; x <= 9; x++) { g[9][x] = COL.g; }
    for (let x = 7; x <= 8; x++) { g[10][x] = COL.g; g[11][x] = COL.g; }
    g[12][7] = COL.g; g[13][7] = COL.g; g[14][7] = COL.g; // stream
    const pile = [[15, 7, 8], [16, 7, 9], [17, 6, 10], [18, 5, 11]];
    for (const [y, x0, x1] of pile) {
        for (let x = x0; x <= x1; x++) {
            g[y][x] = (y === 15 || x === x0) ? COL.G : COL.g;
        }
    }
    const out = outline(g);
    blit(out, badgeBarePlus(), 0, 0);
    return out;
}

// fully rounded U magnet: straight arms + semicircular bottom, rounded
// cutout bottom, polished pole tips painted only where the body exists (so
// a tip can never stick out of the silhouette — review fix).
function roundedMagnet() {
    const g = newGrid(W, H);
    const inOuter = (x, y) => {
        const px = x + 0.5, py = y + 0.5;
        if (py >= 4 && py <= 14.5 && ((px >= 4 && px <= 9) || (px >= 14 && px <= 19))) { return true; }
        const dx = px - 11.5, dy = py - 14;
        return dx * dx + dy * dy <= 7.5 * 7.5;
    };
    const inCut = (x, y) => {
        const px = x + 0.5, py = y + 0.5;
        if (py >= 4 && py <= 12.5 && px >= 9 && px <= 14) { return true; }
        const dx = px - 11.5, dy = py - 12;
        return dx * dx + dy * dy <= 2.5 * 2.5;
    };
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (!inOuter(x, y) || inCut(x, y)) { continue; }
            const s = (x + 0.5 - 11.5) + (y + 0.5 - 14);
            g[y][x] = s < -5 ? COL.l : (s > 5 ? COL.R : COL.r);
        }
    }
    // polished pole tips (top rows of both arms)
    for (let y = 4; y <= 6; y++) {
        for (let x = 0; x < W; x++) {
            if (g[y][x] === null) { continue; }
            g[y][x] = (y === 6) ? COL.b : COL.w;
        }
    }
    return outline(g);
}

/* ---------- the kept icons ---------- */
const ARROW = loadPx('arrow');
const KATANA = loadPx('katana');
function withBadge(base, badge) {
    const g = base.map((row) => row.slice());
    blit(g, badge, 0, 0);
    return g;
}

const KEPT = {
    fleche: withBadge(ARROW, badgeBarePlus()),
    katana: withBadge(KATANA, badgeBarePlus()),
    infini: withBadge(KATANA, badgeInfinity()),
    sablier: hourglass(),
    aimant: roundedMagnet()
};
const ITEMS = ['fleche', 'katana', 'infini', 'sablier', 'aimant'];
// emitted file name + exact header (kept byte-identical to the adopted drafts)
const FILE = {
    fleche: ['shop-fleche', 'shop-fleche.px — 24x24 boutique icon, variant B (graphics-lab gen_shop.gjs, 2026-12-20). Drawn at 24x24 in draw_shop.'],
    katana: ['shop-katana', 'shop-katana.px — 24x24 boutique icon, variant B (graphics-lab gen_shop.gjs, 2026-12-20). Drawn at 24x24 in draw_shop.'],
    infini: ['shop-katana-infini', 'shop-katana-infini.px — 24x24 boutique icon, variant B (graphics-lab gen_shop.gjs, 2026-12-20). Drawn at 24x24 in draw_shop.'],
    sablier: ['shop-sablier', 'shop-sablier.px — 24x24 boutique icon, variant A (graphics-lab gen_shop.gjs, 2026-12-20). Drawn at 24x24 in draw_shop.'],
    aimant: ['shop-aimant', 'shop-aimant.px — 24x24 boutique icon, variant A (graphics-lab gen_shop.gjs, 2026-12-20). Drawn at 24x24 in draw_shop.']
};

/* ---------- sheet rendering ---------- */
function encodeSheet(grid, path) {
    const h = grid.length, w = grid[0].length;
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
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
function blitScaled(dst, src, ox, oy, scale) {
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

const M = 10, CW = 24 * 4, CH = 24 * 4 + 6 + 24 * 2, RP = CH + 14;
const SHEET_W = M + CW + M;
const SHEET_H = M + ITEMS.length * RP + M;
const sheet = newGrid(SHEET_W, SHEET_H);
for (let y = 0; y < SHEET_H; y++) {
    for (let x = 0; x < SHEET_W; x++) { sheet[y][x] = '#f2ead8'; }
}
ITEMS.forEach((item, ri) => {
    const ox = M, oy = M + ri * RP;
    blitScaled(sheet, KEPT[item], ox, oy, 4);
    blitScaled(sheet, KEPT[item], ox, oy + 24 * 4 + 6, 2);
    blitScaled(sheet, KEPT[item], ox + 24 * 2 + 6, oy + 24 * 4 + 6, 1);
});
encodeSheet(sheet, GLib.build_filenamev([dir, '.sheet', 'shop.png']));

/* ---------- emit ---------- */
// SHOP_EMIT=1 writes the five kept icons to sprites-pixel/shop-*.px
const emit = GLib.getenv('SHOP_EMIT');
if (emit) {
    for (const item of ITEMS) {
        const [file, header] = FILE[item];
        const text = PX.serialize_px(header, KEPT[item]);
        const path = GLib.build_filenamev([rootDir, 'sprites-pixel', file + '.px']);
        GLib.file_set_contents(path, text);
        print('emitted ' + item + ' -> ' + path);
    }
}
print('done — sheet: graphics-lab/.sheet/shop.png (rows ' + ITEMS.join(', ') + ')');
