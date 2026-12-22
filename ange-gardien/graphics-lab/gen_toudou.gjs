// gen_toudou.gjs — Toudou frame-set source of truth (graphics lab).
// The kept design is variant D « original+ »: it keeps the M7 quirks the owner
// asked to preserve (rounded-rectangle head, tiny straight ears — the same 2px
// stamp pasted twice and shifted left, pink on the right column of BOTH ears).
// The unkept draft variants (A « raffiné », B « gros yeux », C « lop ») and
// their ear helpers have been removed.
// Frame set: the 11 base frames (M7) + the 26 M11/M12 animation frames (SPEC
// §9.3, Toudou portion): idle breathing f2, anticipation lean, 4-frame hop cycle per
// direction (f2/f3/f4 new; the base air frame is f1), turn tick, eat x2,
// dizzy f2/f3, win f2/f3, poof x5 (two interpolated shrink frames added in
// M12 slice 10). Family rule: the unsuffixed sprite is frame 1, extra frames
// take -f2/-f3/-f4/-f5; single-frame anims stay unsuffixed.
// (37 unique frames emitted here; 38 ANIMS frame slots — the land one-shot
// aliases the hop landing frame toudou-air-f4 instead of duplicating it.)
// Draws 24x24 frames with simple primitives (superellipse blobs, row-stack
// ears, auto-outline), checks each silhouette for holes, prints an ASCII
// preview.
//
// Run:  gjs ange-gardien/graphics-lab/gen_toudou.gjs
// Emit: TOUDOU_EMIT=1 gjs ange-gardien/graphics-lab/gen_toudou.gjs
//       (writes the sprites-pixel/toudou-*.px, then re-run tools/px_pack.js)
// The drawing code below is PURE (no imports, no I/O at load): the gjs test
// suite (ange-gardien.test-anims.js) loads this file through new Function for
// the generator <-> ANIMS <-> .px correspondence test — main() at the bottom
// only runs on direct execution.
//
// Convention (SPEC §9): toudou-<anim> base sprite = FRONT view (facing camera),
// 24x24, white rabbit, pink inner ears; the halo is a separate floating sprite.
// Base frame set: idle/win/dizzy always use the front view; blink/air also need
// -up (back view, face erased), -right (3/4 view, face shifted +2px) and
// -left (exact mirror of -right). M11 one-shots (anticipate/turn/eat/poof) and
// the idle/dizzy/win extra frames are FRONT-only (owner decision 2026-12-21);
// the hop cycle keeps its per-direction frames. Like M7, the ear pair keeps
// the same position in every view (only the face and the ear pose change), so
// the sprites don't jump when Toudou turns.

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
   face shifted +2px) and -left (exact mirror of -right); the M11 one-shots
   have their own frames (eat is a 2-frame anim, not the idle sprite).
   Like M7, the ear pair keeps the same position in every view (only the face
   and the ear pose change), so the sprites don't jump when Toudou turns. */

// mode 'normal': M7 ear stamp at cols 4-5 / 14-15, rows 2-5.
// mode 'back' (hop): flattened — 1 row shorter (rows 3-5), spread 1px outward
// (cols 3-4 / 15-16), same pair midpoint so the left-shift quirk is kept.
// M11 modes (all stay attached to the head — the bottom ear row is always
// row 5, adjacent to the head's top outline row 6):
// 'low'   — 3 rows (3-5), normal cols: relaxed/breathing (idle f2).
// 'up'    — 5 rows (1-5), normal cols: perked up at the hop peak (air f3, win f2).
// 'flop'  — 1 row (5), spread cols: ears pressed flat on landing (air f4, win f3;
//   deepened M12 slice 8, owner request 2026-12-22 — was 2 rows 4-5).
// 'askew' — left ear 'normal', right ear 'low': mid-turn tick (turn).
function dEars(g, mode) {
    if (mode === 'back') {
        for (const x of [3, 15]) {
            rect(g, x, 3, x + 1, 3, C.white);
            set(g, x, 4, C.white); set(g, x + 1, 4, C.pink);
            rect(g, x, 5, x + 1, 5, C.white);
        }
    } else if (mode === 'low') {
        for (const x of [4, 14]) {
            rect(g, x, 3, x + 1, 3, C.white);
            set(g, x, 4, C.white); set(g, x + 1, 4, C.pink);
            rect(g, x, 5, x + 1, 5, C.white);
        }
    } else if (mode === 'up') {
        for (const x of [4, 14]) {
            rect(g, x, 1, x + 1, 1, C.white);
            set(g, x, 2, C.white); set(g, x + 1, 2, C.pink);
            set(g, x, 3, C.white); set(g, x + 1, 3, C.pink);
            set(g, x, 4, C.white); set(g, x + 1, 4, C.pink);
            rect(g, x, 5, x + 1, 5, C.white);
        }
    } else if (mode === 'flop') {
        // M12 slice 8 (owner request 2026-12-22): landing ears pressed FLAT and
        // splayed — a single wide row (row 5, still attached under the head's
        // top outline row 6), 3 cells wide spread 1px further out than the old
        // 2-row flop, pink kept on the right column of BOTH ears (M7 quirk)
        for (const x of [2, 15]) {
            rect(g, x, 5, x + 2, 5, C.white);
            set(g, x + 2, 5, C.pink);
        }
    } else if (mode === 'askew') {
        // left ear normal (rows 2-5), right ear low (rows 3-5)
        rect(g, 4, 2, 5, 2, C.white);
        set(g, 4, 3, C.white); set(g, 5, 3, C.pink);
        set(g, 4, 4, C.white); set(g, 5, 4, C.pink);
        rect(g, 4, 5, 5, 5, C.white);
        rect(g, 14, 3, 15, 3, C.white);
        set(g, 14, 4, C.white); set(g, 15, 4, C.pink);
        rect(g, 14, 5, 15, 5, C.white);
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
// M11 bodyMode (the body must stay attached to the head — top white row is
// always row 18, just under the head's bottom outline row 17):
// 'normal'  — M7 blob (rows 18-21).
// 'puff'    — 1px wider (idle f2 breathing).
// 'stretch' — narrower + 1 row taller, rows 18-22 (hop f2 rise, win f2 jump).
// 'squash'  — wider + flatter (anticipate crouch).
// 'land'    — DEEPER squash, landing frames only (hop f4 / win f3): wider still
//             + one row flatter, legs splayed wider (M12 slice 8, owner 2026-12-22).
function dSkeleton(g, earMode, backView, bodyMode) {
    dEars(g, earMode);
    for (const r of D_HEAD_ROWS) { rect(g, r[1], r[0], r[2], r[0], C.white); }
    if (bodyMode === 'stretch') {
        blob(g, 11.5, 19.9, 4.5, 2.4, 3.0, C.white);
    } else if (bodyMode === 'land') {
        // M12 slice 8 (owner request 2026-12-22): DEEPER landing squash —
        // wider + one row flatter than 'squash' (white rows 18-20, top row
        // still 18 so the body stays attached under the head's outline row 17)
        blob(g, 11.5, 19.2, 8.0, 1.3, 3.0, C.white);
    } else if (bodyMode === 'squash') {
        blob(g, 11.5, 19.6, 6.8, 1.8, 3.0, C.white);
    } else if (bodyMode === 'puff') {
        blob(g, 11.5, 19.7, 6.0, 2.2, 3.0, C.white);
    } else {
        blob(g, 11.5, 19.7, 5.5, 2.2, 3.0, C.white);
    }
    if (backView) {
        // tail bump below the body — tucked 1 row higher for the flatter
        // 'land' body so it keeps peeking through the bottom outline (slice 8)
        blob(g, 11.5, bodyMode === 'land' ? 20.0 : 21.0, 2.0, 1.3, 3.0, C.shade);
    } else if (bodyMode === 'land') {
        rect(g, 7, 19, 7, 20, C.shade);                 // splayed front legs, wider + flatter
        rect(g, 16, 19, 16, 20, C.shade);
    } else if (bodyMode === 'squash') {
        rect(g, 8, 19, 8, 21, C.shade);                // splayed front legs
        rect(g, 15, 19, 15, 21, C.shade);
    } else if (bodyMode === 'stretch') {
        rect(g, 9, 20, 9, 22, C.shade);
        rect(g, 14, 20, 14, 22, C.shade);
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

function dFaceDizzy(g, mode) {
    // Spinning eye patterns in 3x3 boxes (cols 6-8 / 15-17, rows 11-13):
    // 'x' (M7 base), 'plus' and 'ring' (M11 f2/f3 — the X/+ /donut alternation
    // reads as tumbling at 3 fps).
    if (mode === 'plus') {
        for (const p of [[7, 11], [6, 12], [7, 12], [8, 12], [7, 13],
                         [16, 11], [15, 12], [16, 12], [17, 12], [16, 13]]) {
            set(g, p[0], p[1], C.dark);
        }
    } else if (mode === 'ring') {
        for (const p of [[6, 11], [7, 11], [8, 11], [6, 12], [8, 12], [6, 13], [7, 13], [8, 13],
                         [15, 11], [16, 11], [17, 11], [15, 12], [17, 12], [15, 13], [16, 13], [17, 13]]) {
            set(g, p[0], p[1], C.dark);
        }
    } else {
        // X eyes (M7 base frame)
        for (const p of [[6, 11], [8, 11], [7, 12], [6, 13], [8, 13],
                         [17, 11], [15, 11], [16, 12], [17, 13], [15, 13]]) {
            set(g, p[0], p[1], C.dark);
        }
    }
    rect(g, 4, 14, 5, 14, C.blush);
    rect(g, 18, 14, 19, 14, C.blush);
    rect(g, 11, 14, 12, 14, C.blush);
    set(g, 10, 15, C.dark); set(g, 12, 15, C.dark);   // zigzag mouth
    set(g, 11, 16, C.dark); set(g, 13, 16, C.dark);
}

// ^^ happy eyes — shared stamp (win + eat f2), extracted so the two faces
// can't drift apart (thermos review 2026-12-21).
function dFaceHappyEyes(g) {
    set(g, 7, 11, C.dark); set(g, 6, 12, C.dark); set(g, 8, 12, C.dark);
    set(g, 16, 11, C.dark); set(g, 15, 12, C.dark); set(g, 17, 12, C.dark);
}

function dFaceWin(g) {
    dFaceHappyEyes(g);
    rect(g, 4, 14, 5, 14, C.blush);
    rect(g, 18, 14, 19, 14, C.blush);
    rect(g, 11, 14, 12, 14, C.blush);
    rect(g, 10, 15, 13, 15, C.dark);   // open happy mouth (filled trapezoid)
    rect(g, 11, 16, 12, 16, C.dark);
}

/* ---------- M11 faces (SPEC §9.3, Toudou portion) ---------- */

// Determined narrowed eyes (anticipation crouch): 2x2 blocks instead of 2x3.
function dFaceFocus(g, dx, near) {
    rect(g, 7 + dx, 12, 8 + dx, 13, C.dark);
    rect(g, 15 + dx, 12, 16 + dx, 13, C.dark);
    dFaceLower(g, dx, near);
}

// Eyes looking sideways (turn tick): both eye blocks shifted +1 col, shine kept.
function dFaceLook(g, dx, near) {
    rect(g, 8 + dx, 11, 9 + dx, 13, C.dark);
    rect(g, 16 + dx, 11, 17 + dx, 13, C.dark);
    set(g, 8 + dx, 11, C.white);
    set(g, 16 + dx, 11, C.white);
    dFaceLower(g, dx, near);
}

// Eating (M11 eat f1/f2): open = big open mouth over the standard face;
// closed = ^^ happy eyes + the standard small smile.
function dFaceEat(g, open) {
    if (open) {
        dFaceOpen(g, 0, false);
        rect(g, 10, 15, 13, 16, C.dark);   // big open mouth (covers nose+smile)
    } else {
        dFaceHappyEyes(g);
        dFaceLower(g, 0, false);
    }
}

// Poof f1: surprised — standard open eyes, small « o » mouth (nose px erased).
function dFacePoof(g) {
    dFaceOpen(g, 0, false);
    set(g, 10, 15, C.white); set(g, 13, 15, C.white);
    rect(g, 11, 15, 12, 16, C.dark);
}

// Poof f2–f5: the cartoon poof cloud where Toudou stood. `t` interpolates
// the four lobes from the original big cloud (0) to the original small,
// dissipating cloud (1); the two middle frames therefore extend the shrink
// itself instead of appending a separate dissipation tail. The endpoint
// parameters and draw order preserve the original f2/f3 pixels exactly.
function dPoofCloud(t) {
    const g = newGrid();
    const lerp = function(a, b) { return a + (b - a) * t; };
    // Top/central lobe, then the two side lobes and the shaded base. All
    // white lobes are unioned, so their order does not change the endpoints.
    blob(g, 11.5, lerp(9.5, 13.0), lerp(5.0, 4.5), lerp(4.0, 3.0), 3.0, C.white);
    blob(g, lerp(7.5, 6.5), lerp(13.0, 14.5), lerp(4.0, 2.5), lerp(3.5, 2.0), 3.0, C.white);
    blob(g, lerp(16.0, 16.5), lerp(13.0, 14.5), lerp(4.0, 2.5), lerp(3.5, 2.0), 3.0, C.white);
    blob(g, 11.5, 16.0, lerp(5.5, 3.0), lerp(2.5, 1.5), 3.0, C.shade);
    if (t === 1) {
        // The original small cloud keeps its four dissipating dots; the
        // interpolated poses stay a coherent round blob while shrinking.
        set(g, 3, 7, C.shade); set(g, 20, 8, C.shade);
        set(g, 5, 19, C.white); set(g, 18, 19, C.white);
    }
    outline(g, C.outline);
    return g;
}

function mirrorGrid(g) {
    const m = newGrid();
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) { m[y][W - 1 - x] = g[y][x]; }
    }
    return m;
}

// Directional family expander (thermos review 2026-12-21): ONE pose definition
// (ear mode, body mode, face stamp) expands to the front / up / right / left
// frames — up = back view (no face), right = 3/4 view (face shifted +2px, near
// cheek), left = exact mirror of right. Replaces the per-direction one-off
// functions that repeated this wiring for every hop pose.
function dirFamily(earMode, bodyMode, faceFn) {
    const front = function() {
        const g = newGrid(); dSkeleton(g, earMode, false, bodyMode);
        if (faceFn) { faceFn(g, 0, false); }
        return g;
    };
    const up = function() {
        const g = newGrid(); dSkeleton(g, earMode, true, bodyMode);
        return g;
    };
    const right = function() {
        const g = newGrid(); dSkeleton(g, earMode, false, bodyMode);
        if (faceFn) { faceFn(g, 2, true); }
        return g;
    };
    return { front: front, up: up, right: right,
             left: function() { return mirrorGrid(right()); } };
}

// Manifest rows for a directional family: the base name plus its -up/-right/
// -left variants (the dir infix goes BEFORE the -fN frame suffix).
function dirRows(name, label, earMode, bodyMode, faceFn) {
    const fam = dirFamily(earMode, bodyMode, faceFn);
    const m = name.match(/^(.*?)(-f[0-9]+)?$/);
    const root = m[1], suffix = m[2] || '';
    return [
        [name, label, fam.front],
        [root + '-up' + suffix, label + ' -up (back view)', fam.up],
        [root + '-right' + suffix, label + ' -right (3/4 view)', fam.right],
        [root + '-left' + suffix, label + ' -left (mirror of -right)', fam.left]
    ];
}

function dIdle()       { const g = newGrid(); dSkeleton(g, 'normal', false); dFaceOpen(g, 0, false); return g; }
function dDizzy()      { const g = newGrid(); dSkeleton(g, 'normal', false); dFaceDizzy(g, 'x'); return g; }
function dWin()        { const g = newGrid(); dSkeleton(g, 'normal', false); dFaceWin(g); return g; }

/* ---------- M11 animation frames (SPEC §9.3, Toudou portion) ----------
   Hop cycle (per direction): f1 = the base air frame (ears back, body normal),
   f2 = rising stretch (ears back, body stretch), f3 = peak float (ears up,
   body normal), f4 = landing squash (ears flop, body squash, eyes shut).
   Each pose is defined ONCE and expanded per direction by dirRows (below).
   The cycle maps to the quarters of the procedural hop arc (render.js). */
function mIdleF2()     { const g = newGrid(); dSkeleton(g, 'low', false, 'puff'); dFaceOpen(g, 0, false); return g; }
function mAnticipate() { const g = newGrid(); dSkeleton(g, 'back', false, 'squash'); dFaceFocus(g, 0, false); return g; }
function mTurn()       { const g = newGrid(); dSkeleton(g, 'askew', false, 'normal'); dFaceLook(g, 0, false); return g; }
function mEat1()       { const g = newGrid(); dSkeleton(g, 'normal', false, 'normal'); dFaceEat(g, true); return g; }
function mEat2()       { const g = newGrid(); dSkeleton(g, 'normal', false, 'normal'); dFaceEat(g, false); return g; }
function mDizzyF2()    { const g = newGrid(); dSkeleton(g, 'normal', false, 'normal'); dFaceDizzy(g, 'plus'); return g; }
function mDizzyF3()    { const g = newGrid(); dSkeleton(g, 'normal', false, 'normal'); dFaceDizzy(g, 'ring'); return g; }
function mWinF2()      { const g = newGrid(); dSkeleton(g, 'up', false, 'stretch'); dFaceWin(g); return g; }
function mWinF3()      { const g = newGrid(); dSkeleton(g, 'flop', false, 'land'); dFaceWin(g); return g; }
function mPoof1()      { const g = newGrid(); dSkeleton(g, 'normal', false, 'normal'); dFacePoof(g); return g; }
function mPoof2()      { return dPoofCloud(0); }
// M12 slice 10 (owner request 2026-12-22): two interpolated poses between
// the big and small clouds, making the round-blob shrink last longer.
function mPoof3()      { return dPoofCloud(1 / 3); }
function mPoof4()      { return dPoofCloud(2 / 3); }
function mPoof5()      { return dPoofCloud(1); }

const D_FRAMES = [
    ['toudou-d-idle',        'D idle (front)',                       dIdle],
    ...dirRows('toudou-d-blink', 'D blink (eyes closed)', 'normal', 'normal', dFaceBlink),
    ...dirRows('toudou-d-air', 'D air (hop, ears flattened)', 'back', 'normal', dFaceOpen),
    ['toudou-d-dizzy',       'D dizzy (X eyes, zigzag mouth)',        dDizzy],
    ['toudou-d-win',         'D win (^^ eyes, open mouth)',           dWin],
];

const M11_FRAMES = [
    ['toudou-idle-f2',       'M11 idle f2 (breathing: ears low, body puff)',      mIdleF2],
    ['toudou-anticipate',    'M11 anticipate (crouched, determined, front-only)',  mAnticipate],
    ...dirRows('toudou-air-f2', 'M11 hop f2 (rising stretch)', 'back', 'stretch', dFaceOpen),
    ...dirRows('toudou-air-f3', 'M11 hop f3 (peak float, ears up)', 'up', 'normal', dFaceOpen),
    ...dirRows('toudou-air-f4', 'M11 hop f4 (landing squash, eyes shut)', 'flop', 'land', dFaceBlink),
    ['toudou-turn',          'M11 turn tick (askew ears, eyes sideways, front)',  mTurn],
    ['toudou-eat',           'M11 eat f1 (big open mouth, front-only)',           mEat1],
    ['toudou-eat-f2',        'M11 eat f2 (^^ eyes, closed smile)',                mEat2],
    ['toudou-dizzy-f2',      'M11 dizzy f2 (plus eyes)',                          mDizzyF2],
    ['toudou-dizzy-f3',      'M11 dizzy f3 (ring eyes)',                          mDizzyF3],
    ['toudou-win-f2',        'M11 win f2 (jump: ears up, body stretch)',          mWinF2],
    ['toudou-win-f3',        'M11 win f3 (land: ears flop, body squash)',         mWinF3],
    ['toudou-poof',          'M11 poof f1 (surprised, front-only)',               mPoof1],
    ['toudou-poof-f2',       'M11 poof f2 (big poof cloud)',                      mPoof2],
    ['toudou-poof-f3',       'M12 poof f3 (interpolated shrink 1/3)',             mPoof3],
    ['toudou-poof-f4',       'M12 poof f4 (interpolated shrink 2/3)',             mPoof4],
    ['toudou-poof-f5',       'M11 poof f5 (small dissipating cloud + dots)',      mPoof5],
];

const ALL_FRAMES = D_FRAMES.concat(M11_FRAMES); // (draft variants A/B/C removed — D is the kept design)

// Game-name view of the frame table: the emit mapping (draft 'toudou-d-*'
// names strip to their game names) computed ONCE — shared by main() below and
// by the test-suite correspondence check (ange-gardien.test-anims.js).
const GAME_FRAMES = ALL_FRAMES.map(function(v) {
    const isDraft = v[0].indexOf('toudou-d-') === 0;
    return { name: isDraft ? v[0].replace('toudou-d-', 'toudou-') : v[0],
             label: v[1], draw: v[2], draft: isDraft };
});

function main() {
    const GLib = imports.gi.GLib;
    const byteArray = imports.byteArray;
    const scriptPath = imports.system.programInvocationName;
    const dir = GLib.path_get_dirname(scriptPath);
    const rootDir = GLib.path_get_dirname(dir);
    const [okLib, libBytes] = GLib.file_get_contents(GLib.build_filenamev([rootDir, 'tools', 'px_lib.js']));
    if (!okLib) { throw new Error('cannot read px_lib.js'); }
    const PX = new Function(byteArray.toString(libBytes) + '\n;return PX_LIB;')();

    // TOUDOU_EMIT=1 adopts the frame sets into sprites-pixel/ (the base set keeps
    // its toudou-d-* draft names stripped to the game names toudou-<anim>[-<dir>];
    // M11 frames already carry their game names). Then re-run tools/px_pack.js.
    const emit = !!GLib.getenv('TOUDOU_EMIT');
    const D_GAME_HEADER = function(frame) {
        return frame + '.px — 24x24 Toudou, variant D « original+ » (graphics lab, gen_toudou.gjs, TOUDOU_EMIT=1).\n' +
            '# Base frame = FRONT view (facing camera); idle/win/dizzy always use it, blink/air have\n' +
            '# -up (back view) / -right / -left (3/4 views, left = mirror of right) variants (SPEC §9).\n' +
            '# Keeps the M7 quirks: rounded-rectangle head, tiny straight ears shifted left. Halo is a separate sprite.';
    };
    const M11_GAME_HEADER = function(frame) {
        return frame + '.px — 24x24 Toudou, M11 animation frame (graphics lab, gen_toudou.gjs, TOUDOU_EMIT=1).\n' +
            '# Family rule (SPEC §9.3): the unsuffixed sprite is frame 1, extra frames take -f2/-f3/-f4/-f5.\n' +
            '# FRONT view unless the name carries -up (back) / -right / -left (3/4, left = mirror of right).\n' +
            '# Same M7 quirks as the base set: rounded-rectangle head, tiny straight ears shifted left.';
    };

    let failures = 0;
    for (const v of GAME_FRAMES) {
        const g = v.draw();
        print('=== ' + v.name + ' — ' + v.label);
        print(ascii(g));
        const problems = checkSeal(g, v.name);
        if (problems.length > 0) {
            failures += problems.length;
            for (const p of problems) { print('SEAL BREACH: ' + p); }
        } else {
            print('seal: OK');
        }
        if (emit) {
            const header = v.draft ? D_GAME_HEADER(v.name) : M11_GAME_HEADER(v.name);
            GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', v.name + '.px']),
                PX.serialize_px(header, g));
            print('emitted ' + v.name + '.px to sprites-pixel/ — re-run tools/px_pack.js');
        }
        print('');
    }
    if (failures > 0) {
        throw new Error(failures + ' seal breach(es) — fix before showing');
    }
    print('done');
}

// Direct execution only — when the test suite loads this file through
// new Function, programInvocationName is the test runner, not this script.
if (imports.system.programInvocationName.endsWith('gen_toudou.gjs')) { main(); }
