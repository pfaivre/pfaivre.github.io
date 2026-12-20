// gen_carrot.gjs — carrot sprite source of truth (graphics lab).
// 24x24 like sprites-pixel/carrot.px; the renderer centers it in the 32px cell
// (cell_sprite) and flips it randomly per cell for variety. The kept design is
// variant D « couchée » (lying flat, tip to the right, tuft on the left) of
// the original four drafts — chunky silhouette, mid body + dark unlit edge +
// light highlight streak, bold leaves; the unkept variants (trapue vertical,
// diagonale 45°, botte two-carrot bunch) have been removed. Mid orange
// #f7941e is kept so the collect particle burst (ange-gardien-render.js)
// still matches.
// Bodies and leaves are drawn by projecting each pixel onto the shape axis
// (t along, d across) with a width profile — one shading model. Light comes
// from the top-left (veg-family convention). Construction order: the tuft
// (three fat blades that diverge without touching, stamped without separation
// so the final outline wraps each blade individually) is drawn first, then
// the body over the leaf bases (direct green/orange contact at the junction,
// like the veg family), then a single PD.outline wraps the outer silhouette.
//
// Run:  gjs ange-gardien/graphics-lab/gen_carrot.gjs
//         (prints an ascii preview + runs the seal check)
// Emit: CARROT_EMIT=1 gjs ange-gardien/graphics-lab/gen_carrot.gjs
//       (writes sprites-pixel/carrot.px, then re-run tools/px_pack.js).
//       The emitted header keeps the historical variant name so the file
//       stays byte-identical to the adopted draft.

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

const C = {
    outline: '#3f2d20',
    mid:     '#f7941e',   // kept: collect-particle burst uses this orange
    dark:    '#d96f0e',
    light:   '#ffb84d',   // new highlight tone (the veg family has one, the old carrot didn't)
    leaf:    '#58b368',
    leafHi:  '#8fd07a',
    leafLo:  '#3f7d46',
};
const CHARS = { [C.outline]: 'o', [C.mid]: 'c', [C.dark]: 'C', [C.light]: 'h',
    [C.leaf]: 'L', [C.leafHi]: 'l', [C.leafLo]: 'g' };

// Light direction (from the top-left), veg-family convention.
const LX = -Math.SQRT1_2, LY = -Math.SQRT1_2;

// Width profiles: [t, fraction of max half-width], t = 0 at the base
// (shoulder / leaf base), 1 at the tip. Linear interpolation between points.
const BODY_PROFILE = [
    [0.00, 0.55], [0.07, 0.90], [0.16, 1.00], [0.40, 0.78],
    [0.65, 0.50], [0.85, 0.26], [1.00, 0.00],
];
const LEAF_PROFILE = [
    [0.00, 0.45], [0.30, 1.00], [0.65, 0.65], [1.00, 0.00],
];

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

// Tapered carrot body along the axis (x0,y0) shoulder -> (x1,y1) tip.
// Returns fill cells [x, y, color] (no outline). Ridges: t positions of the
// groove dashes; each also indents the silhouette slightly (the notch).
function bodyCells(x0, y0, x1, y1, wTop, ridges) {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const px = -uy, py = ux;                       // perpendicular
    const lit = Math.sign(px * LX + py * LY) || 1; // +1: d > 0 is the lit side
    const cells = [];
    const pad = wTop + 2;
    const xa = Math.max(0, Math.floor(Math.min(x0, x1) - pad));
    const xb = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + pad));
    const ya = Math.max(0, Math.floor(Math.min(y0, y1) - pad));
    const yb = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + pad));
    for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
            const rx = x - x0, ry = y - y0;
            const t = (rx * ux + ry * uy) / len;
            if (t < 0 || t > 1) { continue; }
            const d = rx * px + ry * py;
            let w = wTop * profileAt(BODY_PROFILE, t);
            for (const tr of ridges) {
                w *= 1 - 0.16 * Math.exp(-Math.pow((t - tr) / 0.05, 2));
            }
            if (w < 0.5 || Math.abs(d) > w) { continue; }
            const s = d * lit; // > 0: lit side
            let col = C.mid;
            let groove = false;
            for (const tr of ridges) {
                if (Math.abs(t - tr) < 0.028 && Math.abs(d) < w * 0.45) { groove = true; }
            }
            if (groove || t > 0.90) {
                col = C.dark;
            } else if (s < -w * 0.72) {
                col = C.dark;                        // unlit edge band
            } else if (s > w * 0.45 && s < w * 0.75 && t > 0.05 && t < 0.45) {
                col = C.light;                       // highlight streak, shoulder to mid
            }
            cells.push([x, y, col]);
        }
    }
    return cells;
}

// One leaf from base (bx,by) along angleDeg (screen coords, -90 = up).
// Fat blade (wMax ~1.3 -> 3px core at the bulge): mid green body, light green
// lit half, thin dark green under-edge + base collar (bush-leaf shading).
// Blades are stamped WITHOUT separation and positioned so they do not touch
// above the body: the final PD.outline then wraps each blade individually.
function leafCells(bx, by, angleDeg, len, wMax) {
    const a = angleDeg * Math.PI / 180;
    const ux = Math.cos(a), uy = Math.sin(a);
    const px = -uy, py = ux;
    const lit = Math.sign(px * LX + py * LY) || 1;
    const cells = [];
    const pad = wMax + 2;
    const xa = Math.max(0, Math.floor(Math.min(bx, bx + ux * len) - pad));
    const xb = Math.min(W - 1, Math.ceil(Math.max(bx, bx + ux * len) + pad));
    const ya = Math.max(0, Math.floor(Math.min(by, by + uy * len) - pad));
    const yb = Math.min(H - 1, Math.ceil(Math.max(by, by + uy * len) + pad));
    for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
            const rx = x - bx, ry = y - by;
            const t = (rx * ux + ry * uy) / len;
            if (t < 0 || t > 1) { continue; }
            const d = rx * px + ry * py;
            const w = wMax * profileAt(LEAF_PROFILE, t);
            if (w < 0.5 || Math.abs(d) > w) { continue; }
            const s = d * lit;
            let col = C.leaf;
            if (t < 0.12 || s < -w * 0.8) {
                col = C.leafLo;
            } else if (s > w * 0.2) {
                col = C.leafHi;
            }
            cells.push([x, y, col]);
        }
    }
    return cells;
}

// Stamp fill cells onto the grid. The outer silhouette is wrapped later by a
// single PD.outline pass.
function stampCells(g, cells) {
    for (const c of cells) { g.px[c[1]][c[0]] = c[2]; }
}

/* ---------------- the kept carrot — « couchée » : lying flat, tip right ---- */
function carrot() {
    const g = PD.newGrid(W, H);
    // tuft fans around -u = (-0.989, -0.146), i.e. angle ~-172°; three-blade
    // fan rotated into the body frame
    stampCells(g, leafCells(9.23, 12.85, 143, 5.0, 1.2));
    stampCells(g, leafCells(9.75, 9.29, -127, 5.0, 1.2));
    stampCells(g, leafCells(9.5, 11.1, -172, 5.5, 1.2));
    // shoulder (9,11) -> tip (21,13): nearly horizontal, slight natural tilt
    stampCells(g, bodyCells(9, 11, 21, 13, 5.4, [0.30, 0.52, 0.74]));
    PD.outline(g, C.outline);
    return g;
}

/* ---------------- driver -------------------------------------------------- */

let failures = 0;
const g = carrot();
print('=== carrot — couchée (lying flat, tip right, tuft left)');
print(PD.ascii(g, CHARS));
const problems = PD.checkSeal(g, 'carrot', C.outline);
if (problems.length > 0) {
    failures += problems.length;
    for (const p of problems) { print('SEAL BREACH: ' + p); }
} else {
    print('seal: OK');
}

// CARROT_EMIT=1 adopts the kept carrot into sprites-pixel/carrot.px (the game
// sprite name stays 'carrot'; the renderer needs no change). Header kept
// byte-identical to the adopted draft (historical variant name retained).
if (GLib.getenv('CARROT_EMIT')) {
    const gameHeader = 'carrot.px — 24x24 carrot, redrawn in the graphics lab (gen_carrot.gjs, carrot-d).\n' +
        '# Drawn centered in the 32px cell (cell_sprite). Mid orange #f7941e kept so the collect-particle burst still matches.';
    GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', 'carrot.px']),
        PX.serialize_px(gameHeader, g.px));
    print('emitted carrot.px to sprites-pixel/ — re-run tools/px_pack.js');
}
if (failures > 0) {
    throw new Error(failures + ' seal breach(es) — fix before showing');
}
print('done');
