
const W = 24, H = 24;

const C = {
    outline: '#4a3524',
    white:   '#ffffff',
    shade:   '#d9dfe8',
    pink:    '#ffb3c1',
    blush:   '#ff8fa3',
    dark:    '#33261c',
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
        for (const x of [2, 15]) {
            rect(g, x, 5, x + 2, 5, C.white);
            set(g, x + 2, 5, C.pink);
        }
    } else if (mode === 'askew') {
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

const D_HEAD_ROWS = [
    [7, 4, 19], [8, 3, 20],
    [9, 2, 21], [10, 2, 21], [11, 2, 21], [12, 2, 21],
    [13, 2, 21], [14, 2, 21], [15, 2, 21],
    [16, 3, 20],
];

function dSkeleton(g, earMode, backView, bodyMode) {
    dEars(g, earMode);
    for (const r of D_HEAD_ROWS) { rect(g, r[1], r[0], r[2], r[0], C.white); }
    if (bodyMode === 'stretch') {
        blob(g, 11.5, 19.9, 4.5, 2.4, 3.0, C.white);
    } else if (bodyMode === 'land') {
        blob(g, 11.5, 19.2, 8.0, 1.3, 3.0, C.white);
    } else if (bodyMode === 'squash') {
        blob(g, 11.5, 19.6, 6.8, 1.8, 3.0, C.white);
    } else if (bodyMode === 'puff') {
        blob(g, 11.5, 19.7, 6.0, 2.2, 3.0, C.white);
    } else {
        blob(g, 11.5, 19.7, 5.5, 2.2, 3.0, C.white);
    }
    if (backView) {
        blob(g, 11.5, bodyMode === 'land' ? 20.0 : 21.0, 2.0, 1.3, 3.0, C.shade);
    } else if (bodyMode === 'land') {
        rect(g, 7, 19, 7, 20, C.shade);
        rect(g, 16, 19, 16, 20, C.shade);
    } else if (bodyMode === 'squash') {
        rect(g, 8, 19, 8, 21, C.shade);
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
    rect(g, 7 + dx, 12, 8 + dx, 12, C.dark);
    rect(g, 15 + dx, 12, 16 + dx, 12, C.dark);
    dFaceLower(g, dx, near);
}

function dFaceDizzy(g, mode) {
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
        for (const p of [[6, 11], [8, 11], [7, 12], [6, 13], [8, 13],
                         [17, 11], [15, 11], [16, 12], [17, 13], [15, 13]]) {
            set(g, p[0], p[1], C.dark);
        }
    }
    rect(g, 4, 14, 5, 14, C.blush);
    rect(g, 18, 14, 19, 14, C.blush);
    rect(g, 11, 14, 12, 14, C.blush);
    set(g, 10, 15, C.dark); set(g, 12, 15, C.dark);
    set(g, 11, 16, C.dark); set(g, 13, 16, C.dark);
}

function dFaceHappyEyes(g) {
    set(g, 7, 11, C.dark); set(g, 6, 12, C.dark); set(g, 8, 12, C.dark);
    set(g, 16, 11, C.dark); set(g, 15, 12, C.dark); set(g, 17, 12, C.dark);
}

function dFaceWin(g) {
    dFaceHappyEyes(g);
    rect(g, 4, 14, 5, 14, C.blush);
    rect(g, 18, 14, 19, 14, C.blush);
    rect(g, 11, 14, 12, 14, C.blush);
    rect(g, 10, 15, 13, 15, C.dark);
    rect(g, 11, 16, 12, 16, C.dark);
}


function dFaceFocus(g, dx, near) {
    rect(g, 7 + dx, 12, 8 + dx, 13, C.dark);
    rect(g, 15 + dx, 12, 16 + dx, 13, C.dark);
    dFaceLower(g, dx, near);
}

function dFaceLook(g, dx, near) {
    rect(g, 8 + dx, 11, 9 + dx, 13, C.dark);
    rect(g, 16 + dx, 11, 17 + dx, 13, C.dark);
    set(g, 8 + dx, 11, C.white);
    set(g, 16 + dx, 11, C.white);
    dFaceLower(g, dx, near);
}

function dFaceEat(g, open) {
    if (open) {
        dFaceOpen(g, 0, false);
        rect(g, 10, 15, 13, 16, C.dark);
    } else {
        dFaceHappyEyes(g);
        dFaceLower(g, 0, false);
    }
}

function dFacePoof(g) {
    dFaceOpen(g, 0, false);
    set(g, 10, 15, C.white); set(g, 13, 15, C.white);
    rect(g, 11, 15, 12, 16, C.dark);
}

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

const ALL_FRAMES = D_FRAMES.concat(M11_FRAMES);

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

if (typeof imports !== 'undefined' && imports.system.programInvocationName.endsWith('gen_toudou.gjs')) { main(); }
