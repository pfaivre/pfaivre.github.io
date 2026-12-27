// Title emblem generator — builds sprites-pixel/title.px, the title-screen
// logo that replaces the plain white « Ange gardien » text (backlog item).
//
// The emblem: a giant hand-drawn-style carrot lying flat like the game
// sprite (tip right, tuft left — a large, detailed redraw in the technique
// of graphics-lab/gen_carrot.js, NOT an upscale of the 24x24 sprite), placed
// BEHIND the game name so about half of it overflows above the lettering.
// The name itself is composed from the committed font-big.px glyphs with
// proportional spacing (each glyph trimmed to its ink columns, tight
// tracking, small word space), a vertical gold gradient and a dark outline,
// drawn over the carrot. Two sparkles flank the overflowing half.
//
// Run from ange-gardien/ (preview only, or emit + repack):
//     node graphics-lab/gen_title.js
//     TITLE_EMIT=1 node graphics-lab/gen_title.js && node tools/px_pack.js
//
// The only committed input is font-big.px (fixed-point source). Regenerate
// after it changes; tests/test-title.js pins the emitted sprite pixel-exact
// against this script and pins the font contract below against
// src/render/text.mjs.

var GEN_SHARED = (typeof GEN_SHARED !== 'undefined') ? GEN_SHARED : (function() {
    if (typeof require !== 'function' || typeof __dirname === 'undefined') {
        throw new Error('gen_shared.js must be loaded before gen_title.js');
    }
    const fs = require('node:fs');
    const path = require('node:path');
    return new Function(fs.readFileSync(path.join(__dirname, 'gen_shared.js'), 'utf8') + '\n;return GEN_SHARED;')();
})();

// Big-font sheet contract — mirrors src/render/text.mjs (FONT_CHARSET and
// the FONT_BIG_* metrics). Duplicated here so the generator stays a plain
// classic script; tests/test-title.js fails if the two drift apart.
const FONT_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +!?,.:-\'()/%ÉÈÀÇ★☆●○∞ÂÊÎÔÙÛabcdefghijklmnopqrstuvwxyzàâçéèêëîïôùûü—=;';
const BIG_COLS = 16, BIG_CW = 10, BIG_CH = 16, BIG_GW = 8, BIG_GH = 14;

const TITLE_TEXT = 'Ange gardien'; // must stay in FONT_CHARSET
// Lettering bake scale: integer only (uniform pixel scaling, SPEC §7.1) —
// 1 = native big-font glyphs, 2 = double. Exact 1.5x is not expressible on
// the pixel grid; the layout's integer draw scale then fits the emblem to
// the viewport band as usual.
const TEXT_SCALE = 1;
const TRACKING = 1;   // px between letters at scale 1 (scaled by TEXT_SCALE)
const WORD_SPACE = 5; // px advance for the space char at scale 1
const OUTLINE = '#4a3524';         // lettering outline brown
const GOLD_LIGHT = '#ffe6a3', GOLD_BASE = '#ffd166', GOLD_SHADE = '#e8a812';
const SPARK_TIP = '#f7941e', SPARK_GOLD = '#ffd94d', SPARK_CORE = '#fff3c4';

// Carrot palette — the game carrot's own colors (graphics-lab/gen_carrot.js).
const C_OUT = '#3f2d20', C_MID = '#f7941e', C_DARK = '#d96f0e', C_LIGHT = '#ffb84d';
const C_LEAF = '#58b368', C_LEAF_HI = '#8fd07a', C_LEAF_LO = '#3f7d46';

// Glow colors float without an outline (the sparkles are unoutlined like
// the in-game star particle) — exempt from the seal check, everything else
// is not. Both outline browns are exempt too.
const GLOW_COLORS = [SPARK_TIP, SPARK_GOLD, SPARK_CORE];
const OUTLINE_COLORS = [OUTLINE, C_OUT];

const TEXT_H = BIG_GH;  // 14

// ---------------------------------------------------------------- lettering

function newGrid(w, h) {
    const g = [];
    for (let y = 0; y < h; y++) { g.push(new Array(w).fill(null)); }
    return g;
}

// Ink mask (true = glyph pixel) of one charset character in the big-font
// sheet, BIG_GW x BIG_GH. The sheet is white-on-transparent; only ink
// matters, the gradient recolors it.
function glyphMask(fontBig, ch) {
    const idx = FONT_CHARSET.indexOf(ch);
    if (idx < 0) { throw new Error('char ' + JSON.stringify(ch) + ' not in FONT_CHARSET'); }
    const cx = (idx % BIG_COLS) * BIG_CW;
    const cy = Math.floor(idx / BIG_COLS) * BIG_CH;
    const mask = [];
    for (let y = 0; y < BIG_GH; y++) {
        const row = [];
        for (let x = 0; x < BIG_GW; x++) {
            row.push(fontBig[cy + y][cx + x] !== null);
        }
        mask.push(row);
    }
    return mask;
}

// Ink column range of a glyph mask: { x0, x1 } inclusive, or null when the
// glyph is blank (the space). Proportional spacing trims the side bearings
// the monospaced cell would keep.
function inkBounds(mask) {
    let x0 = -1, x1 = -1;
    for (let x = 0; x < mask[0].length; x++) {
        for (let y = 0; y < mask.length; y++) {
            if (mask[y][x]) { if (x0 < 0) { x0 = x; } x1 = x; break; }
        }
    }
    return x0 < 0 ? null : { x0: x0, x1: x1 };
}

// Vertical gold gradient by glyph row: lit top, base middle, shaded bottom
// (descender rows included). Band edges follow the big font's anatomy
// (cap height 12, x-height rows 4-11, descenders rows 12-13).
function goldAt(y) {
    if (y <= 3) { return GOLD_LIGHT; }
    if (y <= 9) { return GOLD_BASE; }
    return GOLD_SHADE;
}

// The lettering block: TITLE_TEXT composed with proportional spacing —
// each glyph trimmed to its ink columns and advanced by ink width +
// TRACKING, the space advancing WORD_SPACE (both scaled by TEXT_SCALE) —
// gradient-filled, then wrapped in a 1px outline. Built on its own grid so
// the outline hugs the letters only — never the carrot or the sparkles
// blitted around it. Glyphs upscale by the integer TEXT_SCALE
// (nearest-neighbor, on the pixel grid).
// Returns { grid, w, h } with w/h including the outline ring.
function buildTextBlock(fontBig) {
    const S = TEXT_SCALE;
    const parts = [];
    let width = 0;
    for (let i = 0; i < TITLE_TEXT.length; i++) {
        const ch = TITLE_TEXT.charAt(i);
        const mask = glyphMask(fontBig, ch);
        const b = inkBounds(mask);
        if (!b) { parts.push({ space: true }); width += WORD_SPACE * S; continue; }
        parts.push({ mask: mask, b: b, x: width });
        width += (b.x1 - b.x0 + 1) * S + TRACKING * S;
    }
    width -= TRACKING * S; // no tracking after the last letter
    const w = width + 2, h = TEXT_H * S + 2;
    const g = newGrid(w, h);
    for (const p of parts) {
        if (p.space) { continue; }
        for (let y = 0; y < BIG_GH; y++) {
            for (let x = p.b.x0; x <= p.b.x1; x++) {
                if (!p.mask[y][x]) { continue; }
                const col = goldAt(y);
                for (let dy = 0; dy < S; dy++) {
                    for (let dx = 0; dx < S; dx++) {
                        g[1 + y * S + dy][1 + p.x + (x - p.b.x0) * S + dx] = col;
                    }
                }
            }
        }
    }
    GEN_SHARED.outlineWrap(g, OUTLINE);
    return { grid: g, w: w, h: h };
}

// ------------------------------------------------------------- giant carrot

// Profile helpers, same technique as graphics-lab/gen_carrot.js: a
// piecewise-linear half-width profile along the axis, ridge grooves that
// modulate the width and darken a band, and directional shading with the
// game's light direction (from the top-left).
const LX = -Math.SQRT1_2, LY = -Math.SQRT1_2;

function profileAt(pts, t) {
    if (t <= pts[0][0]) { return pts[0][1]; }
    for (let i = 1; i < pts.length; i++) {
        if (t <= pts[i][0]) {
            const a = pts[i - 1], b = pts[i];
            return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
        }
    }
    return pts[pts.length - 1][1];
}

// Body profile along the axis: rounded crown at t=0, long taper, sharp tip
// at t=1. Same shape language as the game carrot, drawn large.
const BODY_PROFILE = [
    [0.00, 0.50], [0.05, 0.82], [0.13, 1.00], [0.32, 0.94],
    [0.55, 0.72], [0.75, 0.45], [0.90, 0.20], [1.00, 0.00],
];
const LEAF_PROFILE = [
    [0.00, 0.40], [0.28, 1.00], [0.62, 0.60], [1.00, 0.00],
];
const RIDGES = [0.20, 0.34, 0.48, 0.62, 0.76, 0.88];

// The giant carrot on its own grid, LYING FLAT like the game sprite
// (crown left, tip right), tilted clockwise by TILT degrees so its lower
// edge reads roughly horizontal, and meant to be placed CARROT_DX px left
// of center behind the lettering. Returns { grid, w, h } trimmed to the
// drawn bounds. Extra detail vs the 24x24 sprite: six groove bands, five
// veined leaf blades, a crown highlight streak.
// TILT is clockwise-positive (screen coords, y down); the body is redrawn
// natively on the tilted axis — no bitmap rotation, so no resampling
// artifacts. Leaf bases and angles rotate with the body around the crown.
const TILT = 10;
const CARROT_DX = -12;
const CAR_W = 72, CAR_H = 46;
const BODY_X0 = 26, BODY_CY = 20, BODY_LEN = 36, BODY_W = 10.5;

// Body along an arbitrary axis from the crown (cx, cy): t projects onto
// the axis, d onto the perpendicular; shading uses the game's top-left
// light through the lit factor, exactly like graphics-lab/gen_carrot.js.
function carrotBody(g, cx, cy, angleDeg, len, wMax) {
    const a = angleDeg * Math.PI / 180;
    const ux = Math.cos(a), uy = Math.sin(a);
    const px = -uy, py = ux;
    const lit = Math.sign(px * LX + py * LY) || 1;
    for (let y = 0; y < CAR_H; y++) {
        for (let x = 0; x < CAR_W; x++) {
            const rx = x - cx, ry = y - cy;
            const t = (rx * ux + ry * uy) / len;
            if (t < 0 || t > 1) { continue; }
            const d = rx * px + ry * py;
            let w = wMax * profileAt(BODY_PROFILE, t);
            for (const tr of RIDGES) {
                w *= 1 - 0.10 * Math.exp(-Math.pow((t - tr) / 0.03, 2));
            }
            if (w < 0.5 || Math.abs(d) > w) { continue; }
            const s = (d * lit) / w;
            let col = C_MID;
            let groove = false;
            for (const tr of RIDGES) {
                if (Math.abs(t - tr) < 0.018 && Math.abs(d) < w * 0.55) { groove = true; }
            }
            if (groove || t > 0.93) {
                col = C_DARK;
            } else if (s < -0.45) {
                col = C_DARK;               // edge away from the light
            } else if (s > 0.55) {
                col = C_LIGHT;              // edge toward the light
            } else if (t > 0.06 && t < 0.34 && s > 0.05 && s < 0.50) {
                col = C_LIGHT;              // crown highlight streak
            }
            g[y][x] = col;
        }
    }
}

// One leaf blade from base (bx, by) along angleDeg (screen coords,
// 180 = left): mid green body, light green lit half with a pale center
// vein, dark green anti-lit edge and base collar — the game leaf shading
// plus the vein. Blades are stamped without separation; the final outline
// wraps each blade individually.
function carrotLeaf(g, bx, by, angleDeg, len, wMax) {
    const a = angleDeg * Math.PI / 180;
    const ux = Math.cos(a), uy = Math.sin(a);
    const px = -uy, py = ux;
    const lit = Math.sign(px * LX + py * LY) || 1;
    for (let y = 0; y < CAR_H; y++) {
        for (let x = 0; x < CAR_W; x++) {
            const rx = x - bx, ry = y - by;
            const t = (rx * ux + ry * uy) / len;
            if (t < 0 || t > 1) { continue; }
            const d = rx * px + ry * py;
            const w = wMax * profileAt(LEAF_PROFILE, t);
            if (w < 0.5 || Math.abs(d) > w) { continue; }
            const s = d * lit;
            let col = C_LEAF;
            if (t < 0.10 || s < -w * 0.8) {
                col = C_LEAF_LO;           // base collar + anti-lit edge
            } else if (Math.abs(d) < 0.7 && t > 0.15) {
                col = C_LEAF_HI;           // pale center vein
            } else if (s > w * 0.2) {
                col = C_LEAF_HI;           // lit half
            }
            g[y][x] = col;
        }
    }
}

function giantCarrot() {
    const g = newGrid(CAR_W, CAR_H);
    // Five blades fanning left from the crown, center longest — the same
    // orientation family as the game carrot's tuft. Bases and angles rotate
    // clockwise with the body around the crown point.
    const a = TILT * Math.PI / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    const blades = [
        [1, 6, 146, 11, 3.0],
        [0, 3, 163, 14, 3.2],
        [-1, 0, 180, 16, 3.4],
        [0, -3, 197, 14, 3.2],
        [1, -6, 214, 11, 3.0]
    ];
    for (const b of blades) {
        const bx = BODY_X0 + b[0] * cos - b[1] * sin;
        const by = BODY_CY + b[0] * sin + b[1] * cos;
        carrotLeaf(g, bx, by, b[2] + TILT, b[3], b[4]);
    }
    carrotBody(g, BODY_X0, BODY_CY, TILT, BODY_LEN, BODY_W);
    // Outline wrap on the carrot's own grid (plain-array variant).
    const add = [];
    for (let y = 0; y < CAR_H; y++) {
        for (let x = 0; x < CAR_W; x++) {
            if (g[y][x] !== null) { continue; }
            if ((x > 0 && g[y][x - 1]) || (x < CAR_W - 1 && g[y][x + 1]) ||
                (y > 0 && g[y - 1][x]) || (y < CAR_H - 1 && g[y + 1][x])) {
                add.push([x, y]);
            }
        }
    }
    for (const p of add) { g[p[1]][p[0]] = C_OUT; }
    // Trim to the drawn bounds so the emblem composition stays tight.
    let x0 = CAR_W, x1 = -1, y0 = CAR_H, y1 = -1;
    for (let y = 0; y < CAR_H; y++) {
        for (let x = 0; x < CAR_W; x++) {
            if (g[y][x] === null) { continue; }
            if (x < x0) { x0 = x; } if (x > x1) { x1 = x; }
            if (y < y0) { y0 = y; } if (y > y1) { y1 = y; }
        }
    }
    const out = [];
    for (let y = y0; y <= y1; y++) { out.push(g[y].slice(x0, x1 + 1)); }
    return { grid: out, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// ---------------------------------------------------------------- sparkles

// 5x5 four-point sparkle, same palette as the in-game star particle
// (gold arms, orange tips, white core):
//   ..o..
//   ..g..
//   ogWgo
//   ..g..
//   ..o..
function sparkleGrid() {
    const g = newGrid(5, 5);
    g[0][2] = SPARK_TIP;
    g[1][2] = SPARK_GOLD;
    g[2][0] = SPARK_TIP; g[2][1] = SPARK_GOLD; g[2][2] = SPARK_CORE;
    g[2][3] = SPARK_GOLD; g[2][4] = SPARK_TIP;
    g[3][2] = SPARK_GOLD;
    g[4][2] = SPARK_TIP;
    return g;
}

// ---------------------------------------------------------------- emblem

// The full emblem. The only input is the committed font-big sheet (color
// grid); the carrot is drawn here. The carrot lies BEHIND the lettering —
// centered on the text then shifted CARROT_DX left so the leaves reach the
// « A » — with about half of its height overflowing above the text block's
// top edge; the text is blitted last so it occludes the carrot where they
// overlap (the carrot still peeks through the lettering's gaps — word
// space, counters — which reads as intentional depth). Two sparkles flank
// the overflowing half. The composition happens on a generous working grid
// and is then trimmed to the content bounds, so shifts never clip.
// Returns { grid, w, h, parts } with parts rebased to the trimmed grid.
function buildTitle(fontBig) {
    const text = buildTextBlock(fontBig);
    const carrot = giantCarrot();
    const spark = sparkleGrid();
    const overflow = Math.round(carrot.h / 2);
    const PAD = 24;
    const W0 = text.w + carrot.w + 2 * PAD;
    const H0 = overflow + Math.max(text.h, carrot.h - overflow) + 4;
    const g = newGrid(W0, H0);
    const textX = Math.round((W0 - text.w) / 2);
    const textY = overflow;
    const carX = textX + Math.round((text.w - carrot.w) / 2) + CARROT_DX;
    const carY = textY - overflow;
    const sparkY = Math.max(0, Math.round(overflow / 2) - 2);
    const sparkL = { x: carX - 5 - 2, y: sparkY };
    const sparkR = { x: carX + carrot.w + 2, y: sparkY };
    // Carrot first (behind), then the sparkles, then the lettering over it.
    GEN_SHARED.blit(g, carrot.grid, carX, carY, 1);
    GEN_SHARED.blit(g, spark, sparkL.x, sparkL.y, 1);
    GEN_SHARED.blit(g, spark, sparkR.x, sparkR.y, 1);
    GEN_SHARED.blit(g, text.grid, textX, textY, 1);
    // Trim to the content bounds and rebase the part rects.
    let x0 = W0, x1 = -1, y0 = H0, y1 = -1;
    for (let y = 0; y < H0; y++) {
        for (let x = 0; x < W0; x++) {
            if (g[y][x] === null) { continue; }
            if (x < x0) { x0 = x; } if (x > x1) { x1 = x; }
            if (y < y0) { y0 = y; } if (y > y1) { y1 = y; }
        }
    }
    const out = [];
    for (let y = y0; y <= y1; y++) { out.push(g[y].slice(x0, x1 + 1)); }
    function rebase(r) { return { x: r.x - x0, y: r.y - y0, w: r.w, h: r.h }; }
    return { grid: out, w: x1 - x0 + 1, h: y1 - y0 + 1, parts: {
        carrot: rebase({ x: carX, y: carY, w: carrot.w, h: carrot.h }),
        text: rebase({ x: textX, y: textY, w: text.w, h: text.h }),
        sparkles: [
            { x: sparkL.x - x0, y: sparkL.y - y0 },
            { x: sparkR.x - x0, y: sparkR.y - y0 }
        ],
        overflow: overflow
    } };
}

// Seal hygiene: no fill pixel may touch transparency directly. The outline
// colors and the documented glow colors (sparkles) are exempt.
function checkSeal(grid, name) {
    const exempt = {};
    for (const c of OUTLINE_COLORS) { exempt[c] = true; }
    for (const c of GLOW_COLORS) { exempt[c] = true; }
    const problems = [];
    const h = grid.length, w = grid[0].length;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = grid[y][x];
            if (c === null || exempt[c]) { continue; }
            const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
            for (const n of nb) {
                if (n[0] < 0 || n[0] >= w || n[1] < 0 || n[1] >= h) { continue; }
                if (grid[n[1]][n[0]] === null) {
                    problems.push(name + ': ' + c + ' at (' + x + ',' + y + ') touches transparency at (' + n[0] + ',' + n[1] + ')');
                }
            }
        }
    }
    return problems;
}

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const rootDir = path.join(__dirname, '..');
    const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
    const PX = PNG_NODE.loadPx(rootDir);

    function readPx(name) {
        return PX.px_colors(PX.parse_px(name,
            fs.readFileSync(path.join(rootDir, 'sprites-pixel', name + '.px'), 'utf8')));
    }

    const built = buildTitle(readPx('font-big'));
    const grid = built.grid;
    console.log('=== title (' + built.w + 'x' + built.h + ')');
    console.log(GEN_SHARED.ascii(grid, GEN_SHARED.autoPalette(grid)));
    const problems = checkSeal(grid, 'title');
    if (problems.length > 0) {
        for (const p of problems) { console.log('SEAL BREACH: ' + p); }
        throw new Error(problems.length + ' seal breach(es) — fix before showing');
    }
    console.log('seal: OK');

    // Zoomed preview on the meadow green (gitignored graphics-lab/.sheet/).
    const PNG = PNG_NODE.loadPng(rootDir);
    const ZOOM = 6, M = 8;
    const sheet = GEN_SHARED.grassBg(built.w * ZOOM + 2 * M, built.h * ZOOM + 2 * M);
    GEN_SHARED.blit(sheet, grid, M, M, ZOOM);
    GEN_SHARED.encodeSheet(sheet, path.join(__dirname, '.sheet', 'title.png'),
        PNG, PNG_NODE.sheetWriter);

    if (process.env.TITLE_EMIT) {
        fs.writeFileSync(path.join(rootDir, 'sprites-pixel', 'title.px'),
            PX.serialize_px('title.px', grid));
        console.log('emitted title.px to sprites-pixel/ — re-run tools/px_pack.js');
    }
    console.log('done');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
