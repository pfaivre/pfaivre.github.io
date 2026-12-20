// gen_toudou.gjs — Toudou frame-set source of truth (graphics lab).
// The kept design is variant D « original+ » (11 frames): it keeps the M7
// quirks the owner asked to preserve (rounded-rectangle head, tiny straight
// ears — the same 2px stamp pasted twice and shifted left, pink on the right
// column of BOTH ears). The unkept draft variants (A « raffiné », B « gros
// yeux », C « lop ») and their ear helpers have been removed.
// Draws 24x24 frames with simple primitives (superellipse blobs, row-stack
// ears, auto-outline), checks each silhouette for holes, prints an ASCII
// preview.
//
// Run:  gjs ange-gardien/graphics-lab/gen_toudou.gjs
// Emit: TOUDOU_EMIT=1 gjs ange-gardien/graphics-lab/gen_toudou.gjs
//       (writes the eleven sprites-pixel/toudou-*.px, then re-run
//       tools/px_pack.js)
//
// Convention (SPEC §9): toudou-<anim> base sprite = FRONT view (facing camera),
// 24x24, white rabbit, pink inner ears; the halo is a separate floating sprite.
// Frame set: base frame = FRONT view, idle/win/dizzy always use it; blink/air
// also need -up (back view, face erased), -right (3/4 view, face shifted +2px)
// and -left (exact mirror of -right); eat renders as idle. Like M7, the ear
// pair keeps the same position in every view (only the face and the ear pose
// change), so the sprites don't jump when Toudou turns.

const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const rootDir = GLib.path_get_dirname(dir);
const [okLib, libBytes] = GLib.file_get_contents(GLib.build_filenamev([rootDir, 'tools', 'px_lib.js']));
if (!okLib) { throw new Error('cannot read px_lib.js'); }
const PX = new Function(byteArray.toString(libBytes) + '\n;return PX_LIB;')();

const W = 24, H = 24;

// Palette aligned with the existing M7 sprites (see sprites-pixel/toudou-*.px).
const C = {
    outline: '#4a3524',
    white:   '#ffffff',
    shade:   '#d9dfe8',
    pink:    '#ffb3c1',  // inner ear
    blush:   '#ff8fa3',  // cheeks / nose
    dark:    '#33261c',  // eyes / mouth
};

function newGrid() { return Array.from({ length: H }, () => new Array(W).fill(null)); }
function set(g, x, y, c) { if (x >= 0 && x < W && y >= 0 && y < H) { g[y][x] = c; } }
function rect(g, x0, y0, x1, y1, c) {
    for (let y = y0; y <= y1; y++) { for (let x = x0; x <= x1; x++) { set(g, x, y, c); } }
}
// Superellipse |dx|^n + |dy|^n <= 1. n=2 is an ellipse (spiky top/bottom rows),
// n>=3 gives flat-ish tops and rounded corners — no 1px spikes when cy is not
// an integer offset that lands a row exactly on dy=±1.
function blob(g, cx, cy, rx, ry, n, c) {
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const dx = Math.abs(x - cx) / rx, dy = Math.abs(y - cy) / ry;
            if (Math.pow(dx, n) + Math.pow(dy, n) <= 1.0) { set(g, x, y, c); }
        }
    }
}
// Wraps the whole silhouette: every transparent cell 4-adjacent to an opaque
// one becomes outline. Guarantees no white-to-transparent breach by construction.
function outline(g, c) {
    const add = [];
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (g[y][x] !== null) { continue; }
            if ((x > 0 && g[y][x - 1]) || (x < W - 1 && g[y][x + 1]) ||
                (y > 0 && g[y - 1][x]) || (y < H - 1 && g[y + 1][x])) {
                add.push([x, y]);
            }
        }
    }
    for (const p of add) { g[p[1]][p[0]] = c; }
}

// Any non-outline opaque cell touching transparency = hole in the silhouette.
function checkSeal(g, name) {
    const problems = [];
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const c = g[y][x];
            if (c === null || c === C.outline) { continue; }
            const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
            for (const n of nb) {
                if (n[0] < 0 || n[0] >= W || n[1] < 0 || n[1] >= H) { continue; }
                if (g[n[1]][n[0]] === null) {
                    problems.push(name + ': ' + c + ' at (' + x + ',' + y + ') touches transparency at (' + n[0] + ',' + n[1] + ')');
                }
            }
        }
    }
    return problems;
}

function ascii(g) {
    const chars = { [C.outline]: 'o', [C.white]: 'w', [C.shade]: 's', [C.pink]: 'p', [C.blush]: 'c', [C.dark]: 'k' };
    return g.map(row => row.map(c => (c === null ? '.' : (chars[c] || '?'))).join('')).join('\n');
}

/* ===================== Variant D — full frame set (11 frames) ================
   « original+ »: keeps the M7 quirks (rounded-rectangle head, tiny straight
   ears — the same 2px stamp pasted twice and shifted left, pink on the right
   column of BOTH ears). Frame set follows the game conventions (SPEC §9,
   ange-gardien-render.js): base frame = FRONT view, idle/win/dizzy always use
   it; blink/air also need -up (back view, face erased), -right (3/4 view,
   face shifted +2px) and -left (exact mirror of -right); eat renders as idle.
   Like M7, the ear pair keeps the same position in every view (only the face
   and the ear pose change), so the sprites don't jump when Toudou turns. */

// mode 'normal': M7 ear stamp at cols 4-5 / 14-15, rows 2-5.
// mode 'back' (hop): flattened — 1 row shorter (rows 3-5), spread 1px outward
// (cols 3-4 / 15-16), same pair midpoint so the left-shift quirk is kept.
function dEars(g, mode) {
    if (mode === 'back') {
        for (const x of [3, 15]) {
            rect(g, x, 3, x + 1, 3, C.white);
            set(g, x, 4, C.white); set(g, x + 1, 4, C.pink);
            rect(g, x, 5, x + 1, 5, C.white);
        }
    } else {
        for (const x of [4, 14]) {
            rect(g, x, 2, x + 1, 2, C.white);
            set(g, x, 3, C.white); set(g, x + 1, 3, C.pink);
            set(g, x, 4, C.white); set(g, x + 1, 4, C.pink);
            rect(g, x, 5, x + 1, 5, C.white);
        }
    }
}

// Rounded-rectangle head — the M7 silhouette (white span per row).
const D_HEAD_ROWS = [
    [7, 4, 19], [8, 3, 20],
    [9, 2, 21], [10, 2, 21], [11, 2, 21], [12, 2, 21],
    [13, 2, 21], [14, 2, 21], [15, 2, 21],
    [16, 3, 20],
];

// Shared skeleton: ears + head + small body, then auto-outline (seals the
// silhouette — M7 had 1px breaches at the head's bottom corners).
// backView=true: fluffy tail instead of the front-leg shading (seen from behind).
function dSkeleton(g, earMode, backView) {
    dEars(g, earMode);
    for (const r of D_HEAD_ROWS) { rect(g, r[1], r[0], r[2], r[0], C.white); }
    blob(g, 11.5, 19.7, 5.5, 2.2, 3.0, C.white);
    if (backView) {
        blob(g, 11.5, 21.0, 2.0, 1.3, 3.0, C.shade);   // tail bump below the body
    } else {
        rect(g, 9, 19, 9, 21, C.shade);
        rect(g, 14, 19, 14, 21, C.shade);
    }
    outline(g, C.outline);
}

// Lower face (blush, nose, smile) shifted by dx; near=true pulls the right
// blush 1px inward (3/4 view: cheek close to the silhouette edge).
function dFaceLower(g, dx, near) {
    const b = near ? 1 : 0;
    rect(g, 4 + dx, 14, 5 + dx, 14, C.blush);
    rect(g, 18 + dx - b, 14, 19 + dx - b, 14, C.blush);
    rect(g, 11 + dx, 14, 12 + dx, 14, C.blush);
    set(g, 10 + dx, 15, C.dark);
    set(g, 13 + dx, 15, C.dark);
    set(g, 11 + dx, 16, C.dark);
    set(g, 12 + dx, 16, C.dark);
}

function dFaceOpen(g, dx, near) {
    rect(g, 7 + dx, 11, 8 + dx, 13, C.dark);
    rect(g, 15 + dx, 11, 16 + dx, 13, C.dark);
    set(g, 7 + dx, 11, C.white);
    set(g, 15 + dx, 11, C.white);
    dFaceLower(g, dx, near);
}

function dFaceBlink(g, dx, near) {
    rect(g, 7 + dx, 12, 8 + dx, 12, C.dark);   // closed eyes: 2x1 lines
    rect(g, 15 + dx, 12, 16 + dx, 12, C.dark);
    dFaceLower(g, dx, near);
}

function dFaceDizzy(g) {
    // X eyes in 3x3 boxes (cols 6-8 / 15-17, rows 11-13)
    for (const p of [[6, 11], [8, 11], [7, 12], [6, 13], [8, 13],
                     [17, 11], [15, 11], [16, 12], [17, 13], [15, 13]]) {
        set(g, p[0], p[1], C.dark);
    }
    rect(g, 4, 14, 5, 14, C.blush);
    rect(g, 18, 14, 19, 14, C.blush);
    rect(g, 11, 14, 12, 14, C.blush);
    set(g, 10, 15, C.dark); set(g, 12, 15, C.dark);   // zigzag mouth
    set(g, 11, 16, C.dark); set(g, 13, 16, C.dark);
}

function dFaceWin(g) {
    // ^^ happy eyes
    set(g, 7, 11, C.dark); set(g, 6, 12, C.dark); set(g, 8, 12, C.dark);
    set(g, 16, 11, C.dark); set(g, 15, 12, C.dark); set(g, 17, 12, C.dark);
    rect(g, 4, 14, 5, 14, C.blush);
    rect(g, 18, 14, 19, 14, C.blush);
    rect(g, 11, 14, 12, 14, C.blush);
    rect(g, 10, 15, 13, 15, C.dark);   // open happy mouth (filled trapezoid)
    rect(g, 11, 16, 12, 16, C.dark);
}

function mirrorGrid(g) {
    const m = newGrid();
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) { m[y][W - 1 - x] = g[y][x]; }
    }
    return m;
}

function dIdle()       { const g = newGrid(); dSkeleton(g, 'normal', false); dFaceOpen(g, 0, false); return g; }
function dBlink()      { const g = newGrid(); dSkeleton(g, 'normal', false); dFaceBlink(g, 0, false); return g; }
function dBlinkUp()    { const g = newGrid(); dSkeleton(g, 'normal', true); return g; }
function dBlinkRight() { const g = newGrid(); dSkeleton(g, 'normal', false); dFaceBlink(g, 2, true); return g; }
function dAir()        { const g = newGrid(); dSkeleton(g, 'back', false); dFaceOpen(g, 0, false); return g; }
function dAirUp()      { const g = newGrid(); dSkeleton(g, 'back', true); return g; }
function dAirRight()   { const g = newGrid(); dSkeleton(g, 'back', false); dFaceOpen(g, 2, true); return g; }
function dDizzy()      { const g = newGrid(); dSkeleton(g, 'normal', false); dFaceDizzy(g); return g; }
function dWin()        { const g = newGrid(); dSkeleton(g, 'normal', false); dFaceWin(g); return g; }

const D_FRAMES = [
    ['toudou-d-idle',        'D idle (front)',                       dIdle],
    ['toudou-d-blink',       'D blink (front, eyes closed)',          dBlink],
    ['toudou-d-blink-up',    'D blink -up (back view, tail)',         dBlinkUp],
    ['toudou-d-blink-right', 'D blink -right (3/4, face +2px)',       dBlinkRight],
    ['toudou-d-blink-left',  'D blink -left (mirror of -right)',      () => mirrorGrid(dBlinkRight())],
    ['toudou-d-air',         'D air (hop, ears flattened)',           dAir],
    ['toudou-d-air-up',      'D air -up (back, ears flattened)',      dAirUp],
    ['toudou-d-air-right',   'D air -right (3/4, ears flattened)',    dAirRight],
    ['toudou-d-air-left',    'D air -left (mirror of -right)',        () => mirrorGrid(dAirRight())],
    ['toudou-d-dizzy',       'D dizzy (X eyes, zigzag mouth)',        dDizzy],
    ['toudou-d-win',         'D win (^^ eyes, open mouth)',           dWin],
];

const ALL_FRAMES = D_FRAMES; // (draft variants A/B/C removed — D is the kept design)

// TOUDOU_EMIT=1 adopts the variant D frame set into sprites-pixel/ (the game
// sprite names are toudou-<anim>[-<dir>]; drafts keep their toudou-d-* names).
// Then re-run tools/px_pack.js.
const emit = !!GLib.getenv('TOUDOU_EMIT');
const D_GAME_HEADER = function(frame) {
    return frame + '.px — 24x24 Toudou, variant D « original+ » (graphics lab, gen_toudou.gjs, TOUDOU_EMIT=1).\n' +
        '# Base frame = FRONT view (facing camera); idle/win/dizzy always use it, blink/air have\n' +
        '# -up (back view) / -right / -left (3/4 views, left = mirror of right) variants (SPEC §9).\n' +
        '# Keeps the M7 quirks: rounded-rectangle head, tiny straight ears shifted left. Halo is a separate sprite.';
};

let failures = 0;
for (const v of ALL_FRAMES) {
    const name = v[0], label = v[1], fn = v[2];
    const g = fn();
    print('=== ' + name + ' — ' + label);
    print(ascii(g));
    const problems = checkSeal(g, name);
    if (problems.length > 0) {
        failures += problems.length;
        for (const p of problems) { print('SEAL BREACH: ' + p); }
    } else {
        print('seal: OK');
    }
    if (emit && name.indexOf('toudou-d-') === 0) {
        const gameName = name.replace('toudou-d-', 'toudou-');
        GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', gameName + '.px']),
            PX.serialize_px(D_GAME_HEADER(gameName), g));
        print('emitted ' + gameName + '.px to sprites-pixel/ — re-run tools/px_pack.js');
    }
    print('');
}
if (failures > 0) {
    throw new Error(failures + ' seal breach(es) — fix before showing');
}
print('done');
