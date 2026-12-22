// gen_butterfly.gjs — M12 slice 13 roaming butterfly frames (graphics lab,
// SPEC §9.3; owner request 2026-12-22): a small minimalist butterfly that
// roams the game screen. ONE two-frame flap cycle is shared by both
// behavioral states at different speeds (ANIMS ambient_butterfly_fly at
// 14 fps — fast flutter; ambient_butterfly_rest at 1 fps — slow
// open/close), so the whole family is TWO 9x7 frames:
//
//   f1 (butterfly.px)    wings OPEN — full span, the flying pose
//   f2 (butterfly-f2.px) wings FOLDED — raised, narrow span
//
// Top-down view: a 3px body column in the center, two wing blobs per side.
// Both frames are authored as ASCII rows below — the generator is the
// authoring source of truth for the whole family. Outline-less sprite
// (every silhouette edge pixel touches transparency by design), like the
// ambient family — NO seal check; the hygiene checks below pin the
// invariants that matter instead: ONE 4-connected component (no detached
// wing tips) and exact horizontal symmetry (the in-game draw never flips
// the sprite, so the art must read the same both ways).
//
// Run:  gjs ange-gardien/graphics-lab/gen_butterfly.gjs
// Out:  graphics-lab/.sheet/butterfly.png (both frames, 8x zoom + true size)
//
// Emit: BUTTERFLY_EMIT=1 gjs ange-gardien/graphics-lab/gen_butterfly.gjs
//       (writes the .px files, then re-run tools/px_pack.js)
//
// The drawing code below is PURE (no imports, no I/O at load), same module
// pattern as gen_ambient.gjs; main() only runs on direct execution. Shared
// helpers come from gen_shared.js (loaded below on direct execution; the
// gjs test suite concatenates it before this file).

// Dual-mode load of the shared helpers (same pattern as gen_ambient.gjs).
var GEN_SHARED = (typeof GEN_SHARED !== 'undefined') ? GEN_SHARED : (function() {
    if (typeof imports === 'undefined') {
        throw new Error('gen_shared.js must be loaded before gen_butterfly.gjs');
    }
    const GLib = imports.gi.GLib;
    const byteArray = imports.byteArray;
    const dir = GLib.path_get_dirname(imports.system.programInvocationName);
    const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'gen_shared.js']));
    if (!ok) { throw new Error('cannot read gen_shared.js'); }
    return new Function(byteArray.toString(bytes) + '\n;return GEN_SHARED;')();
})();

const ascii = GEN_SHARED.ascii;

// Palette: lavender wings (the confetti tone — distinct from the in-level
// golds/pinks/blues so the butterfly never camouflages) + the dark brown
// body shared with the text shadows.
const BUTTERFLY_WING = '#c3a6ff';
const BUTTERFLY_BODY = '#5b4636';
const BUTTERFLY_PALETTE = { W: BUTTERFLY_WING, B: BUTTERFLY_BODY };

// f1 — wings OPEN (full span). Upper wings rows 0-2, lower wings rows 4-6,
// body column x=4 rows 2-4.
const BUTTERFLY_OPEN_ROWS = [
    'WW.....WW',
    'WWW...WWW',
    '.WWWBWWW.',
    '....B....',
    '.WWWBWWW.',
    'WWW...WWW',
    'WW.....WW'
];

// f2 — wings FOLDED (raised: from above they narrow toward the body).
const BUTTERFLY_FOLDED_ROWS = [
    '.........',
    '..W...W..',
    '..WWBWW..',
    '....B....',
    '..WWBWW..',
    '..W...W..',
    '.........'
];

// Silhouette hygiene (run against the frames while tuning, and again by
// the gjs correspondence test — the pixel correspondence alone cannot
// catch a silhouette regression when generator and committed data agree):
// 1. ONE 4-connected component — no detached wing tips or floating pixels.
// 2. Exact horizontal symmetry — the in-game draw never flips the sprite.
function butterflyProblems(grid, name) {
    const problems = [];
    const h = grid.length, w = grid[0].length;
    // symmetry
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (grid[y][x] !== grid[y][w - 1 - x]) {
                problems.push(name + ': asymmetric at (' + x + ',' + y + ')');
            }
        }
    }
    // single 4-connected component (flood fill from the first opaque pixel)
    let start = null, count = 0;
    for (let y = 0; y < h && !start; y++) {
        for (let x = 0; x < w; x++) {
            if (grid[y][x] !== null) { start = [x, y]; count++; break; }
        }
    }
    // count all opaque pixels
    let total = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) { if (grid[y][x] !== null) { total++; } }
    }
    if (start) {
        const seen = {};
        const stack = [start];
        seen[start[0] + ',' + start[1]] = true;
        while (stack.length) {
            const p = stack.pop();
            const nb = [[p[0] - 1, p[1]], [p[0] + 1, p[1]], [p[0], p[1] - 1], [p[0], p[1] + 1]];
            for (const n of nb) {
                if (n[0] < 0 || n[0] >= w || n[1] < 0 || n[1] >= h) { continue; }
                const k = n[0] + ',' + n[1];
                if (seen[k] || grid[n[1]][n[0]] === null) { continue; }
                seen[k] = true;
                count++;
                stack.push(n);
            }
        }
        if (count !== total) {
            problems.push(name + ': detached pixels (' + count + ' of ' + total + ' connected)');
        }
    } else {
        problems.push(name + ': empty frame');
    }
    return problems;
}

/* ---------- the frame manifest (same contract as gen_ambient.gjs) ----------
   ONE list drives the contact sheet, the emission and the gjs correspondence
   test. Entry fields: name / grid / row / chars / desc / long / seal.
   Outline-less -> seal: null everywhere. */
function butterflyManifest() {
    const open = GEN_SHARED.rowsToGrid(BUTTERFLY_OPEN_ROWS, BUTTERFLY_PALETTE);
    const folded = GEN_SHARED.rowsToGrid(BUTTERFLY_FOLDED_ROWS, BUTTERFLY_PALETTE);
    const ROW = 'butterfly flap 2 frames (f1 wings open / f2 wings folded) — one cycle shared by the fly (14 fps) and rest (1 fps) anims';
    return [
        { name: 'butterfly', grid: open, row: ROW,
          desc: 'frame 1/2 (wings open, full span — the flying pose)',
          long: 'Authored in gen_butterfly.gjs (BUTTERFLY_OPEN_ROWS). Top-down 9x7: 3px body column, two wing blobs per side.\n# Outline-less sprite — no seal check; hygiene: one 4-connected component + exact horizontal symmetry (butterflyProblems).\n# ANIMS: ambient_butterfly_fly (14 fps) and ambient_butterfly_rest (1 fps) share the [butterfly, butterfly-f2] cycle.',
          seal: null },
        { name: 'butterfly-f2', grid: folded, row: ROW,
          desc: 'frame 2/2 (wings folded, raised — narrow span)',
          long: 'Authored in gen_butterfly.gjs (BUTTERFLY_FOLDED_ROWS). Same body, wings narrowed toward it.\n# Outline-less sprite — no seal check; hygiene: one 4-connected component + exact horizontal symmetry (butterflyProblems).',
          seal: null }
    ];
}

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
    const PNG = loadLib(GLib.build_filenamev([rootDir, 'tools', 'png_lib.js']), 'PX_PNG_LIB');

    const emit = !!GLib.getenv('BUTTERFLY_EMIT');
    const manifest = butterflyManifest();

    // ASCII char map (shared: both frames carry the same two colors)
    for (const e of manifest) {
        if (!e.chars) { e.chars = GEN_SHARED.autoPalette(e.grid); }
    }

    /* ---------- print ---------- */
    print('=== ' + manifest[0].row);
    for (const e of manifest) {
        print(ascii(e.grid, e.chars));
        print('');
    }

    /* ---------- silhouette hygiene (fail BEFORE writing anything —
       thermos review 2026-12-21 discipline, same as gen_ambient.gjs) ---------- */
    let failures = 0;
    for (const e of manifest) {
        const problems = butterflyProblems(e.grid, e.name);
        if (problems.length > 0) {
            failures += problems.length;
            for (const p of problems) { print('BUTTERFLY BREACH: ' + p); }
        } else {
            print(e.name + ' silhouette: OK');
        }
    }
    if (failures > 0) {
        throw new Error(failures + ' butterfly silhouette breach(es) — fix the rows before showing');
    }

    /* ---------- contact sheet (zoomed row + true-size strip) ---------- */
    const ZOOM = 8, M = 12, GAP = 8;
    const fw = manifest[0].grid[0].length, fh = manifest[0].grid.length;
    const CELL = fw * ZOOM;
    const SHEET_W = M + manifest.length * CELL + (manifest.length - 1) * GAP + M;
    const ops = [];
    let x = M;
    for (const e of manifest) {
        ops.push({ grid: e.grid, x: x, y: M, scale: ZOOM });
        x += CELL + GAP;
    }
    let tx = M;
    const ty = M + fh * ZOOM + GAP;
    for (const e of manifest) {
        ops.push({ grid: e.grid, x: tx, y: ty, scale: 1 });
        tx += fw + 4;
    }
    const SHEET_H = ty + fh + M;
    const sheet = GEN_SHARED.grassBg(SHEET_W, SHEET_H);
    for (const op of ops) { GEN_SHARED.blit(sheet, op.grid, op.x, op.y, op.scale); }
    GEN_SHARED.encodeSheet(sheet, GLib.build_filenamev([dir, '.sheet', 'butterfly.png']), GLib, PNG);

    /* ---------- emit (manifest-driven; dimensions derived from the grid) ---------- */
    if (emit) {
        for (const e of manifest) {
            const dim = e.grid[0].length + 'x' + e.grid.length;
            const header = e.name + '.px — ' + dim + '. M12 slice 13 roaming butterfly ' + e.desc
                + ' (graphics lab, gen_butterfly.gjs, BUTTERFLY_EMIT=1).'
                + (e.long ? '\n# ' + e.long : '');
            GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', e.name + '.px']),
                PX.serialize_px(header, e.grid));
            print('emitted ' + e.name + '.px — re-run tools/px_pack.js');
        }
    }
    print('done');
}

// Direct execution only (same guard pattern as gen_ambient.gjs).
if (imports.system.programInvocationName.endsWith('gen_butterfly.gjs')) { main(); }
