// gen_mine2.gjs — mine sprite source of truth (graphics lab).
// 24x24 thick disc, grey with a slight beige/brown tint, viewed from the
// game's oblique angle like the walls: circular top face + the cylinder's
// south side wall as a skirt below the top face's bottom arc. In the CENTER
// of the top face, a red light indicator: DARK RED when idle, BRIGHT when
// armed — two frames (mine.px / mine-armed.px); the renderer picks the armed
// frame for armed cells and adds the red pulse overlay.
// The kept design is variant « lisse » (smooth top face, bezel + indicator)
// of the round-2 drafts, lightened per owner feedback; the unkept variants
// (bolts ring, groove ring) have been removed.
//
// Run:  gjs ange-gardien/graphics-lab/gen_mine2.gjs
//         (prints ascii previews + runs the seal check on both frames)
// Emit: MINE2_EMIT=1 gjs ange-gardien/graphics-lab/gen_mine2.gjs
//       (writes sprites-pixel/mine.px + mine-armed.px, then re-run
//       tools/px_pack.js). The emitted headers keep the historical variant
//       name so the files stay byte-identical to the adopted draft.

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
const PD = loadLib(GLib.build_filenamev([dir, 'pxdraw.js']), 'PXDRAW');

const W = 24, H = 24;

// Device family: grey with a slight beige/brown tint (distinct from the
// lighter, mossier wall stone). Lightened per owner feedback (« lighter
// colors »); the indicator bezel stays dark so the red lens pops against the
// lighter disc.
const P = {
    outline: '#4f4638', deep: '#6f6552', dark: '#8b816c',
    mid: '#a89d85', light: '#c2b69b', hi: '#dcd1b6',
    bezel: '#4a4136',
};
const LENS = {
    idle:  { base: '#7a2e26', shade: '#5e211b', glint: '#9c4a3c' },
    armed: { base: '#ff5a4e', shade: '#d84b3b', glint: '#ffc4bb' },
};

const CHARS = {
    [P.outline]: 'o', [P.deep]: 'e', [P.dark]: 'd', [P.mid]: 'm', [P.light]: 'l', [P.hi]: 'h',
    [P.bezel]: 'k',
    [LENS.idle.base]: 'r', [LENS.idle.shade]: 'R', [LENS.idle.glint]: 'g',
    [LENS.armed.base]: 'B', [LENS.armed.shade]: 'b', [LENS.armed.glint]: 'w',
};

// Thick disc (cylinder) in the game's oblique projection. Top face: true-shape
// circle with a bevel rim (light from the top-left). Skirt: the south side
// wall, hanging below the top face's bottom arc, h rows deep — dark, with a
// deep overhang-shadow row just under the top face and a deep ground-contact
// row at the bottom; the west extreme catches the light, the east extreme
// curves away.
function disc(g, cx, cy, r, h) {
    for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
            const dx = x - cx, dy = y - cy;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d > r) { continue; }
            const s = dx + dy;
            let c = P.mid;
            if (d > r - 1.1) { c = s < 0 ? P.light : P.dark; }
            else if (s < -r * 1.15) { c = P.hi; }
            else if (s < -r * 0.75) { c = P.light; }
            else if (s > r * 0.85) { c = P.dark; }
            g.px[y][x] = c;
        }
    }
    for (let x = 0; x < g.w; x++) {
        let yb = -1;
        for (let y = g.h - 1; y >= 0; y--) { if (g.px[y][x] !== null) { yb = y; break; } }
        if (yb < 0) { continue; }
        const edge = (x - cx) / r;
        for (let k = 1; k <= h; k++) {
            const y = yb + k;
            if (y >= g.h) { break; }
            let c = P.dark;
            if (k === 1 || k === h) { c = P.deep; }
            if (edge < -0.72) { c = k === h ? P.deep : P.mid; }
            if (edge > 0.72) { c = P.deep; }
            g.px[y][x] = c;
        }
    }
}

// Red light indicator in the center of the top face: dark bezel ring + lens.
// Idle: dark red lens. Armed: bright red lens with a light glint.
function indicator(g, cx, cy, state) {
    const L = LENS[state];
    const rLens = 2.2, rBezel = 3.3;
    for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
            const dx = x - cx, dy = y - cy;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d > rBezel) { continue; }
            if (d > rLens) { g.px[y][x] = P.bezel; continue; }
            g.px[y][x] = (dx + dy) > 1.2 ? L.shade : L.base;
        }
    }
    PD.set(g, Math.round(cx - 1.2), Math.round(cy - 1.2), L.glint);
}

const CX = 11.5, CY = 9.5, R = 8, TH = 4;

// The kept mine frame (smooth top face + indicator), idle or armed.
function makeMine(state) {
    const g = PD.newGrid(W, H);
    disc(g, CX, CY, R, TH);
    indicator(g, CX, CY, state);
    PD.outline(g, P.outline);
    return g;
}

/* ---------------- driver -------------------------------------------------- */

let failures = 0;
const frames = [
    ['idle', 'idle (dark red indicator)', makeMine('idle')],
    ['armed', 'armed (bright red indicator)', makeMine('armed')]
];
for (const f of frames) {
    print('=== mine-' + f[0] + ' — ' + f[1]);
    print(PD.ascii(f[2], CHARS));
    const problems = PD.checkSeal(f[2], 'mine-' + f[0], P.outline);
    if (problems.length > 0) {
        failures += problems.length;
        for (const p of problems) { print('SEAL BREACH: ' + p); }
    } else {
        print('seal: OK');
    }
    print('');
}

if (GLib.getenv('MINE2_EMIT')) {
    // headers kept byte-identical to the adopted draft (historical variant
    // name retained in the comments)
    const HEADERS = {
        idle: 'mine.px — 24x24. Round-2 thick disc, oblique view (top face + side skirt), grey with beige/brown tint,\n' +
            '# red light indicator in the center of the top face: dark red (idle).\n' +
            '# Variant lisse (smooth top face). The renderer must pick mine-armed.px for armed cells (ange-gardien-render.js). Regenerate with graphics-lab/gen_mine2.gjs (MINE2_EMIT=mine2-a).',
        armed: 'mine-armed.px — 24x24. Round-2 thick disc, oblique view (top face + side skirt), grey with beige/brown tint,\n' +
            '# red light indicator in the center of the top face: BRIGHT (armed).\n' +
            '# Variant lisse (smooth top face). The renderer must pick mine-armed.px for armed cells (ange-gardien-render.js). Regenerate with graphics-lab/gen_mine2.gjs (MINE2_EMIT=mine2-a).'
    };
    for (const f of frames) {
        const file = f[0] === 'armed' ? 'mine-armed' : 'mine';
        GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', file + '.px']),
            PX.serialize_px(HEADERS[f[0]], f[2].px));
        print('emitted ' + file + ' to sprites-pixel/' + file + '.px');
    }
}
if (failures > 0) {
    throw new Error(failures + ' seal breach(es) — fix before showing');
}
print('done');
