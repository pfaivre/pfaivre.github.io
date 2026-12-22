// gen_start.gjs — start.px source of truth (graphics lab, 2026-12-22).
// 28x28 tree stump — Toudou's base, replacing the M7 « nest pad with eggs ».
// Kept from the 2026-12-22 draft round: variant A « souche basse », grown per
// owner feedback (« more like a cylinder, a bit like the mines, slightly
// larger on the base », then « a bit wider and taller » → draft variant A4
// « 28x28, deep body »); the other drafts (B « haute », C « à pousses »,
// A1/A2/A3 size readings) are removed. Future tweaks are parameter changes
// in KEPT below.
// Body: true-circle top face like gen_mine2.gjs's disc — bark ring + cut
// surface with growth rings — over a mine-exact per-column skirt (bottom
// edge = face arc shifted down by the skirt height), plus a base sole: the
// lowest 2 rows of the skirt widened 1px outward on each side. Side-slant
// flare columns are deliberately NOT used: they bulge at mid-height and read
// as acorns next to the mine. 28x28 (not the usual 24x24 medium-object size):
// the renderer centers any frame size in the 32x32 cell (cell_sprite /
// sprite_top_y), so no renderer change was needed. Light from the upper-left.
// Bark tones from ui-slot-wood.px, cut-surface creams carried over from the
// old nest pad; the outline keeps the old start.px tone for continuity.
//
// Run:  gjs ange-gardien/graphics-lab/gen_start.gjs
//         (prints the ascii preview + seal check, writes the preview sheet)
// Out:  graphics-lab/.sheet/start-preview.png (gitignored)
// Emit: START_EMIT=1 gjs ange-gardien/graphics-lab/gen_start.gjs
//       (writes sprites-pixel/start.px, then re-run tools/px_pack.js)
//
// The drawing code below is PURE (no imports, no I/O at load): the gjs test
// suite (ange-gardien.test-start.js) loads this file through new Function —
// pxdraw.js concatenated before it — for the generator <-> start.px
// correspondence test; main() at the bottom only runs on direct execution.

// Dual-mode load of the drawing primitives (same pattern as gen_coin_spin.gjs's
// GEN_SHARED): already defined when the test suite concatenated pxdraw.js
// before this source; loaded from next to this script on direct gjs execution.
// Everything else (px_lib / gen_shared / png_lib, the preview sheet, the emit)
// is I/O and lives inside main() below.
var PD = (typeof PXDRAW !== 'undefined') ? PXDRAW : (function() {
    if (typeof imports === 'undefined') {
        throw new Error('pxdraw.js must be loaded before gen_start.gjs');
    }
    const GLib = imports.gi.GLib;
    const byteArray = imports.byteArray;
    const dir = GLib.path_get_dirname(imports.system.programInvocationName);
    const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'pxdraw.js']));
    if (!ok) { throw new Error('cannot read pxdraw.js'); }
    return new Function(byteArray.toString(bytes) + '\n;return PXDRAW;')();
})();

const P = {
    outline:  '#3f2d20',
    barkDeep: '#4a3520',
    barkDark: '#5f4326',
    barkMid:  '#7a5c3e',
    barkLit:  '#8a6848',
    cutHi:    '#e8dcc0',
    cutMid:   '#cbb98f',
    cutShade: '#a8875f',
    ring:     '#8f6b45',
    leafDark: '#2e4a26',
    leafMid:  '#58b368',
    leafLit:  '#a5e3ae',
};
const CHARS = {};
CHARS[P.outline] = 'o';  CHARS[P.barkDeep] = 'e'; CHARS[P.barkDark] = 'd';
CHARS[P.barkMid] = 'm';  CHARS[P.barkLit] = 'l';  CHARS[P.cutHi] = 'h';
CHARS[P.cutMid] = 'c';   CHARS[P.cutShade] = 's'; CHARS[P.ring] = 'r';
CHARS[P.leafDark] = 'g'; CHARS[P.leafMid] = 'v';  CHARS[P.leafLit] = 'w';

// st = { g: PD grid, face: rows x cols bool mask of top-face pixels } — the
// mask lets the skirt find each column's lowest face pixel.
function makeState(w, h) {
    const face = [];
    for (let y = 0; y < h; y++) { face.push(new Array(w).fill(false)); }
    return { g: PD.newGrid(w, h), face: face };
}

// One clean 1px circle, plotted both row-wise and column-wise (nearest pixel
// to the curve each way — plotting one way only leaves gaps near the
// tangents, and angle-stepped plotting over-fills them), clipped to the
// cut-surface tones.
function ringCircle(g, cx, cy, rr, color) {
    function plot(x, y) {
        const cur = PD.get(g, x, y);
        if (cur === P.cutHi || cur === P.cutMid || cur === P.cutShade || cur === color) {
            PD.set(g, x, y, color);
        }
    }
    const r2 = rr * rr;
    for (let y = Math.floor(cy - rr); y <= Math.ceil(cy + rr); y++) {
        const w = r2 - (y - cy) * (y - cy);
        if (w < 0) { continue; }
        const dx = Math.sqrt(w);
        plot(Math.round(cx - dx), y);
        plot(Math.round(cx + dx), y);
    }
    for (let x = Math.floor(cx - rr); x <= Math.ceil(cx + rr); x++) {
        const w = r2 - (x - cx) * (x - cx);
        if (w < 0) { continue; }
        const dy = Math.sqrt(w);
        plot(x, Math.round(cy - dy));
        plot(x, Math.round(cy + dy));
    }
}

// Top face: true circle (the game's oblique projection keeps top faces
// circular, like gen_mine2's disc). Outer ~1px = the bark ring around the cut
// surface; inside, the cut wood — flat mid tone, lit crescent upper-left,
// shaded inner rim lower-right — with clean concentric growth rings and a
// 2px pith.
function topFace(st, cx, cy, r, rings) {
    const g = st.g;
    for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
            const dx = x - cx, dy = y - cy;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d > r) { continue; }
            const s = dx + dy;
            let c;
            if (d > r - 1.2) {
                c = s < 0 ? P.barkLit : P.barkDark;      // bark ring
            } else if (s < -r * 0.5) {
                c = P.cutHi;
            } else if (d > r - 2.6 && s > r * 0.3) {
                c = P.cutShade;                           // lower-right inner rim
            } else {
                c = P.cutMid;
            }
            PD.set(g, x, y, c);
            st.face[y][x] = true;
        }
    }
    for (const rr of rings) { ringCircle(g, cx, cy, rr, P.ring); }
    PD.set(g, Math.round(cx), Math.round(cy), P.ring);
    PD.set(g, Math.round(cx) - 1, Math.round(cy), P.ring);
}

// Front skirt, mine-exact: per column under the top face, from just under
// that column's lowest face pixel down `skirt` rows — the bottom edge is the
// face arc shifted down by `skirt`, exactly like gen_mine2's disc. flange>0
// then widens the lowest `flange` absolute rows 1px outward on each side
// (the base sole that makes the stump slightly larger at the base). Shading:
// barkDeep overhang row under the face and on the bottom edge, lit west
// extreme, dark east extreme, sparse vertical grooves.
function wall(st, cx, cy, r, skirt, flange) {
    const g = st.g;
    let yMax = -1;
    for (let x = 0; x < g.w; x++) {
        const dx = x - cx;
        if (Math.abs(dx) > r) { continue; }            // skirt stays under the face
        let yb = -1;
        for (let y = g.h - 1; y >= 0; y--) { if (st.face[y][x]) { yb = y; break; } }
        if (yb < 0) { continue; }
        const w = r * r - dx * dx;
        if (w < 0) { continue; }
        const yTop = yb + 1;
        const yBot = Math.min(g.h - 1, Math.round(cy + skirt + Math.sqrt(w)));
        if (yBot < yTop) { continue; }
        for (let y = yTop; y <= yBot; y++) {
            let c = P.barkMid;
            if (x % 5 === 2) { c = P.barkDark; }        // sparse groove
            if (y === yTop) { c = P.barkDeep; }         // overhang shadow
            if (y === yBot) { c = P.barkDeep; }         // bottom edge
            if (dx < -r * 0.72) { c = (y === yBot) ? P.barkDeep : P.barkLit; }
            if (dx > r * 0.72) { c = P.barkDeep; }
            PD.set(g, x, y, c);
        }
        if (yBot > yMax) { yMax = yBot; }
    }
    for (let k = 0; k < flange && yMax - k >= 0; k++) {
        const y = yMax - k;
        let xMin = g.w, xMax = -1;
        for (let x = 0; x < g.w; x++) {
            if (g.px[y][x] !== null && !st.face[y][x]) {
                if (x < xMin) { xMin = x; }
                if (x > xMax) { xMax = x; }
            }
        }
        if (xMax < 0) { continue; }
        if (PD.get(g, xMin - 1, y) === null) { PD.set(g, xMin - 1, y, P.barkDeep); }
        if (PD.get(g, xMax + 1, y) === null) { PD.set(g, xMax + 1, y, P.barkDeep); }
    }
}

// Seedling, 4-connected, stem at sx rising from baseY: 1px stem 5 tall,
// 2x2 leaf blocks flanking the stem top, lit outer-top corner on each leaf.
function sprout(g, sx, baseY) {
    for (let k = 0; k <= 4; k++) { PD.set(g, sx, baseY - k, P.leafDark); }
    const blocks = [[-2, -1, -2], [1, 2, 2]];             // [x0, x1, litCorner]
    for (const b of blocks) {
        for (let dx = b[0]; dx <= b[1]; dx++) {
            for (let dy = -5; dy <= -4; dy++) {
                PD.set(g, sx + dx, baseY + dy, P.leafMid);
            }
        }
        PD.set(g, sx + b[2], baseY - 5, P.leafLit);       // outer-top corner
    }
}

function build(cfg) {
    const w = cfg.gridW || 24, h = cfg.gridH || 24;
    const st = makeState(w, h);
    topFace(st, cfg.cx, cfg.cy, cfg.r, cfg.rings);
    wall(st, cfg.cx, cfg.cy, cfg.r, cfg.skirt, cfg.flange || 0);
    if (cfg.sprouts) {
        for (const s of cfg.sprouts) { sprout(st.g, s[0], s[1]); }
    }
    PD.outline(st.g, P.outline);
    return st.g;
}

// The kept configuration — draft variant A4 « 28x28, deep body » of variant
// A « souche basse » (owner pick 2026-12-22). Future tweaks are parameter
// changes here.
const KEPT = { gridW: 28, gridH: 28, cx: 13.5, cy: 11, r: 10.5, skirt: 5,
               flange: 2, rings: [6.9, 4.0] };

/* ---------------- driver: ascii preview + seal check ----------------------- */
// Direct execution only — every import and every I/O lives inside main(), so
// loading this file in a Function scope (the gjs correspondence test)
// evaluates just the pure core above.
function main() {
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
    const SH = loadLib(GLib.build_filenamev([dir, 'gen_shared.js']), 'GEN_SHARED');
    const PNG = loadLib(GLib.build_filenamev([rootDir, 'tools', 'png_lib.js']), 'PX_PNG_LIB');

    const g = build(KEPT);
    print('=== start.px — ' + g.w + 'x' + g.h + ' tree stump (kept draft variant A4)');
    print(PD.ascii(g, CHARS));
    const problems = PD.checkSeal(g, 'start', P.outline);
    if (problems.length > 0) {
        for (const p of problems) { print('SEAL BREACH: ' + p); }
        throw new Error(problems.length + ' seal breach(es) — fix before showing');
    }
    print('seal: OK');

    /* ---------------- preview sheet -------------------------------------------- */
    // 8x on the board grass, then in-cell at 2x and true size (the renderer
    // centers the 28x28 frame in its 32x32 cell: 2px margins).
    const M = 16, GAP = 12, ZOOM = 8;

    function inCell(colors, w, h, tone) {
        const cell = [];
        for (let y = 0; y < 32; y++) { cell.push(new Array(32).fill(tone)); }
        SH.blit(cell, colors, Math.floor((32 - w) / 2), Math.floor((32 - h) / 2), 1);
        return cell;
    }

    function renderSheet() {
        const colW = g.w * ZOOM;
        const sheetW = M + colW + M;
        const row2Y = M + colW + GAP;
        const row3Y = row2Y + 64 + GAP;
        const sheetH = row3Y + 32 + M;
        const sheet = SH.grassBg(sheetW, sheetH);
        SH.blit(sheet, g.px, M, M, ZOOM);
        SH.blit(sheet, inCell(g.px, g.w, g.h, '#5cb544'), M + Math.floor((colW - 64) / 2), row2Y, 2);
        SH.blit(sheet, inCell(g.px, g.w, g.h, '#55aa3f'), M + Math.floor((colW - 32) / 2), row3Y, 1);
        const path = GLib.build_filenamev([dir, '.sheet', 'start-preview.png']);
        SH.encodeSheet(sheet, path, GLib, PNG);
    }
    renderSheet();

    /* ---------------- emit ----------------------------------------------------- */

    if (GLib.getenv('START_EMIT')) {
        const header = 'start.px — ' + g.w + 'x' + g.h + '. Tree stump « souche basse », kept draft variant A4' +
            ' (graphics-lab gen_start.gjs, 2026-12-22): true-circle cut face with growth rings over a' +
            ' mine-exact cylinder skirt with a base sole. 28x28 — the renderer centers the frame in the' +
            ' 32x32 cell. Regenerate with graphics-lab/gen_start.gjs (START_EMIT=1).';
        const path = GLib.build_filenamev([rootDir, 'sprites-pixel', 'start.px']);
        GLib.file_set_contents(path, PX.serialize_px(header, g.px));
        print('emitted start.px (' + g.w + 'x' + g.h + ') — re-run: gjs ange-gardien/tools/px_pack.js');
    }
    print('done — preview sheet in graphics-lab/.sheet/start-preview.png');
}

// Direct execution only (same guard pattern as gen_toudou.gjs / gen_grass.gjs):
// when the test suite loads this file in a Function scope, programInvocationName
// is the test runner's path, so main() stays dormant and only the pure core is
// evaluated.
if (typeof imports !== 'undefined' && imports.system.programInvocationName.endsWith('gen_start.gjs')) { main(); }
