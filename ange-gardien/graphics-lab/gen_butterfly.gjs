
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

const BUTTERFLY_OPEN_ROWS = [
    'WW.....WW',
    'WWW...WWW',
    '.WWWBWWW.',
    '....B....',
    '.WWWBWWW.',
    'WWW...WWW',
    'WW.....WW'
];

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
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (grid[y][x] !== grid[y][w - 1 - x]) {
                problems.push(name + ': asymmetric at (' + x + ',' + y + ')');
            }
        }
    }
    let start = null, count = 0;
    for (let y = 0; y < h && !start; y++) {
        for (let x = 0; x < w; x++) {
            if (grid[y][x] !== null) { start = [x, y]; count++; break; }
        }
    }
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

    for (const e of manifest) {
        if (!e.chars) { e.chars = GEN_SHARED.autoPalette(e.grid); }
    }

    print('=== ' + manifest[0].row);
    for (const e of manifest) {
        print(ascii(e.grid, e.chars));
        print('');
    }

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

if (typeof imports !== 'undefined' && imports.system.programInvocationName.endsWith('gen_butterfly.gjs')) { main(); }
