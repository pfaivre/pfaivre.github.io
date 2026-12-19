// gen_carrot.gjs — carrot redesign proposals (graphics lab).
// 24x24 like sprites-pixel/carrot.px; the renderer centers it in the 32px cell
// (cell_sprite). The old carrot was thin and spindly next to the bold M7 veg
// family (tomato, radish, peppers) — these proposals give it the family
// treatment: chunky silhouette, mid body + dark unlit edge + light highlight
// streak, bold leaves. Mid orange #f7941e is kept so the collect particle
// burst (ange-gardien-render.js) still matches.
// Proposals:
//   carrot-a — « trapue »: bold vertical carrot, tip down, 5-leaf tuft.
//   carrot-b — « diagonale »: lying at 45°, tip bottom-left, tuft top-right.
//   carrot-c — « botte »: two fanned carrots joined at the top, shared tuft.
//   carrot-d — « couchée »: lying flat, tip to the right, tuft on the left.
//
// Bodies and leaves are drawn by projecting each pixel onto the shape axis
// (t along, d across) with a width profile — one shading model for all
// variants. Light comes from the top-left (veg-family convention).
// Construction order per variant: the tuft (three fat blades that diverge
// without touching, stamped without separation so the final outline wraps
// each blade individually) is drawn first, then the body over the leaf bases
// (direct green/orange contact at the junction, like the veg family), then a
// single PD.outline wraps the outer silhouette. Only the bunch's front body
// gets a separation line (against the back body).
//
// Run:  gjs ange-gardien/graphics-lab/gen_carrot.gjs
// Emit: CARROT_EMIT=carrot-a gjs ange-gardien/graphics-lab/gen_carrot.gjs
//       (writes the picked variant to sprites-pixel/carrot.px, then re-run
//       tools/px_pack.js)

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

// Stamp fill cells onto the grid. If sepColor is given, cells of the stamp
// that touch already-opaque pixels get a 1px sepColor separation line painted
// into that older art first, so overlapping shapes stay readable. The outer
// silhouette is wrapped later by a single PD.outline pass.
function stampCells(g, cells, sepColor) {
    if (sepColor) {
        const inMask = new Set(cells.map(c => c[0] + ',' + c[1]));
        const sep = [];
        for (const c of cells) {
            const x = c[0], y = c[1];
            const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
            for (const n of nb) {
                if (n[0] < 0 || n[0] >= g.w || n[1] < 0 || n[1] >= g.h) { continue; }
                if (inMask.has(n[0] + ',' + n[1])) { continue; }
                if (g.px[n[1]][n[0]] !== null) { sep.push(n); }
            }
        }
        for (const p of sep) { g.px[p[1]][p[0]] = sepColor; }
    }
    for (const c of cells) { g.px[c[1]][c[0]] = c[2]; }
}

/* ---------------- carrot-a — « trapue » : bold vertical ------------------- */
function carrotA() {
    const g = PD.newGrid(W, H);
    // Tuft: three medium blades fanned -45/0/+45 degrees around the body axis,
    // bases spread along the shoulder cap so the blades never touch above the
    // body (picked from the tuft experiments: t4-three-medium). Stamped
    // without separation — the final PD.outline wraps each blade individually.
    stampCells(g, leafCells(10.2, 9.3, -135, 6.5, 1.2), null);
    stampCells(g, leafCells(13.8, 9.3, -45, 6.5, 1.2), null);
    stampCells(g, leafCells(12, 8.9, -90, 6.0, 1.2), null);
    stampCells(g, bodyCells(12, 8.8, 12, 22, 6.0, [0.30, 0.52, 0.74]), null);
    PD.outline(g, C.outline);
    return g;
}

/* ---------------- carrot-b — « diagonale » : lying at 45° ------------------ */
function carrotB() {
    const g = PD.newGrid(W, H);
    // tuft fans around -u = (0.59, -0.807), i.e. angle -54°; same three-blade
    // fan as carrot-a, rotated into the body frame (bases spread along the cap)
    stampCells(g, leafCells(13.75, 6.34, -99, 5.0, 1.2), null);
    stampCells(g, leafCells(16.65, 8.46, -9, 4.5, 1.2), null);
    stampCells(g, leafCells(15.2, 7.4, -54, 6.0, 1.2), null);
    // shoulder (15.5,7) -> tip (6,20): axis u = (-0.59, 0.807)
    stampCells(g, bodyCells(15.5, 7, 6, 20, 5.6, [0.30, 0.52, 0.74]), null);
    PD.outline(g, C.outline);
    return g;
}

/* ---------------- carrot-c — « botte » : two fanned carrots ---------------- */
function carrotC() {
    const g = PD.newGrid(W, H);
    // shared tuft first (sprouts from behind both shoulders) — carrot-a's fan
    stampCells(g, leafCells(10.2, 9.9, -135, 5.5, 1.2), null);
    stampCells(g, leafCells(13.8, 9.9, -45, 5.5, 1.2), null);
    stampCells(g, leafCells(12, 9.5, -90, 5.5, 1.2), null);
    // back carrot (left), then front carrot (right) — the front body gets a
    // separation line against the back body (and the tuft) so both read apart.
    stampCells(g, bodyCells(10.5, 9, 6, 21.5, 4.3, [0.32, 0.60]), null);
    stampCells(g, bodyCells(13.5, 9, 18, 21.5, 4.5, [0.32, 0.60]), C.outline);
    PD.outline(g, C.outline);
    return g;
}

/* ---------------- carrot-d — « couchée » : lying flat, tip right ----------- */
function carrotD() {
    const g = PD.newGrid(W, H);
    // tuft fans around -u = (-0.989, -0.146), i.e. angle ~-172°; carrot-a's
    // three-blade fan rotated into the body frame
    stampCells(g, leafCells(9.23, 12.85, 143, 5.0, 1.2), null);
    stampCells(g, leafCells(9.75, 9.29, -127, 5.0, 1.2), null);
    stampCells(g, leafCells(9.5, 11.1, -172, 5.5, 1.2), null);
    // shoulder (9,11) -> tip (21,13): nearly horizontal, slight natural tilt
    stampCells(g, bodyCells(9, 11, 21, 13, 5.4, [0.30, 0.52, 0.74]), null);
    PD.outline(g, C.outline);
    return g;
}

const CARROTS = [
    ['carrot-a', 'carrot A — trapue (bold vertical, veg-family treatment)', carrotA],
    ['carrot-b', 'carrot B — diagonale (lying 45°, tip bottom-left)', carrotB],
    ['carrot-c', 'carrot C — botte (two fanned carrots, shared tuft)', carrotC],
    ['carrot-d', 'carrot D — couchée (lying flat, tip right)', carrotD],
];

let failures = 0;
// CARROT_EMIT=<name> adopts that variant into sprites-pixel/carrot.px (the
// game sprite name stays 'carrot'; the renderer needs no change). Drafts keep
// their own headers; only the picked variant is emitted.
const emit = GLib.getenv('CARROT_EMIT');
for (const c of CARROTS) {
    const name = c[0], label = c[1], fn = c[2];
    const g = fn();
    print('=== ' + name + ' — ' + label);
    print(PD.ascii(g, CHARS));
    const problems = PD.checkSeal(g, name, C.outline);
    if (problems.length > 0) {
        failures += problems.length;
        for (const p of problems) { print('SEAL BREACH: ' + p); }
    } else {
        print('seal: OK');
    }
    const header = name + '.px — GRAPHICS LAB DRAFT (not packed into the game). 24x24, centered in the 32px cell.\n' +
        '# ' + label + '. Regenerate with gen_carrot.gjs.';
    GLib.file_set_contents(GLib.build_filenamev([dir, name + '.px']), PX.serialize_px(header, g.px));
    if (emit === name) {
        const gameHeader = 'carrot.px — 24x24 carrot, redrawn in the graphics lab (gen_carrot.gjs, ' + name + ').\n' +
            '# Drawn centered in the 32px cell (cell_sprite). Mid orange #f7941e kept so the collect-particle burst still matches.';
        GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', 'carrot.px']),
            PX.serialize_px(gameHeader, g.px));
        print('emitted carrot.px to sprites-pixel/ (' + name + ') — re-run tools/px_pack.js');
    }
    print('');
}
if (failures > 0) {
    throw new Error(failures + ' seal breach(es) — fix before showing');
}
print('wrote ' + CARROTS.length + ' carrot draft .px files to ' + dir);
