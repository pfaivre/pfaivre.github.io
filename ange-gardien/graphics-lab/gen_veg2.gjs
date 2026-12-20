// gen_veg2.gjs — Jackpotager vegetable sprites source of truth (graphics lab).
// Fresh designs driven by each vegetable's SIGNATURE features (not derived
// from the old sprites). The kept
// designs are the owner picks from the draft rounds (one per vegetable; the
// unkept second proposals — top-down views, daikon, drooping poireau, wrapped
// mais, long aubergine — have been removed):
//   tomate      — glossy round, SPHERICAL shading (curved shadow bands) +
//                 star calyx (tomateGlossy)
//   radis       — round PINK bulb + white root tip + tuft (radisRound)
//   poireau     — extra-long THIN diagonal shaft at exact 45°, spread fan,
//                 root hairs (poireauDiag)
//   chou-fleur  — floret dome with leaves wrapping the WHOLE base (chouWrap)
//   mais        — peeled OVOID cob tilted 45°, kernels + silk, husk folded
//                 down (maisPeeled)
//   poivron     — blocky bell, 3 bottom lobes, vertical highlight lines,
//                 yellow and red (poivronBell)
//   aubergine   — teardrop body tilted 45° with oversized calyx hat
//                 (aubergineHat)
// Same game conventions: 24x24, #3f2d20 outline, light from top-left, M7
// palette colors. Helpers are self-contained copies (lab tools stay standalone).
//
// Run:  gjs ange-gardien/graphics-lab/gen_veg2.gjs
//         (prints ascii previews + runs the seal check on each kept sprite)
// Emit: VEG2_EMIT=1 gjs ange-gardien/graphics-lab/gen_veg2.gjs
//       (writes the eight sprites-pixel/veg-*.px — sprite name is "veg-"+id;
//       then re-run tools/px_pack.js). The emitted headers keep the
//       historical draft names so the files stay byte-identical.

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
const OUT = '#3f2d20';
const GRN = { mid: '#58b368', hi: '#8fd07a', lo: '#3f7d46' };
const GRN_DEEP = { mid: '#3f7d46', dark: '#2e5c34', light: '#58b368' }; // for blobCells/bodyCells
const GRN_DARK = { mid: '#3f7d46', hi: '#58b368', lo: '#2e5c34' };  // for leafCells

const LX = -Math.SQRT1_2, LY = -Math.SQRT1_2; // toward the light (top-left)

/* ---------- helpers ---------- */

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

// Tapered body along an axis; colors = {mid, dark, light}.
function bodyCells(x0, y0, x1, y1, wTop, colors, opts) {
    opts = opts || {};
    const profile = opts.profile || [
        [0.00, 0.55], [0.07, 0.90], [0.16, 1.00], [0.40, 0.78],
        [0.65, 0.50], [0.85, 0.26], [1.00, 0.00],
    ];
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const px = -uy, py = ux;
    const lit = Math.sign(px * LX + py * LY) || 1;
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
            const w = wTop * profileAt(profile, t);
            if (w < 0.5 || Math.abs(d) > w) { continue; }
            const s = d * lit;
            let col = colors.mid;
            if (t > 0.90 || s < -w * 0.72) { col = colors.dark; }
            else if (s > w * 0.45 && s < w * 0.75 && t > 0.05 && t < 0.45) { col = colors.light; }
            cells.push([x, y, col]);
        }
    }
    return cells;
}

// Shaded ellipse; colors = {mid, dark, light}. opts: {lit, dark} thresholds,
// opts.sphere = z-component of the light: with it, the shading uses the
// sphere normal (nx, ny, sqrt(1-nx²-ny²)) so the iso-lit bands CURVE around
// the highlight like on a real ball, instead of running straight.
function blobCells(cx, cy, rx, ry, colors, opts) {
    opts = opts || {};
    const litT = opts.lit != null ? opts.lit : 0.45;
    const darkT = opts.dark != null ? opts.dark : -0.55;
    const sphere = opts.sphere || 0;
    const lnorm = sphere ? Math.hypot(LX, LY, sphere) : 1;
    const cells = [];
    const xa = Math.max(0, Math.floor(cx - rx - 1)), xb = Math.min(W - 1, Math.ceil(cx + rx + 1));
    const ya = Math.max(0, Math.floor(cy - ry - 1)), yb = Math.min(H - 1, Math.ceil(cy + ry + 1));
    for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
            const nx = (x - cx) / rx, ny = (y - cy) / ry;
            const r2 = nx * nx + ny * ny;
            if (r2 > 1) { continue; }
            let lit = nx * LX + ny * LY;
            if (sphere) { lit = (lit + Math.sqrt(Math.max(0, 1 - r2)) * sphere) / lnorm; }
            let col = colors.mid;
            if (lit > litT) { col = colors.light; }
            else if (lit < darkT) { col = colors.dark; }
            cells.push([x, y, col]);
        }
    }
    return cells;
}

// Rotated shaded ellipse: rx along angleDeg, ry perpendicular. Same shading
// model as blobCells (2D light). Used for tilted caps (aubergine hat).
function rotBlobCells(cx, cy, rx, ry, angleDeg, colors, opts) {
    opts = opts || {};
    const litT = opts.lit != null ? opts.lit : 0.45;
    const darkT = opts.dark != null ? opts.dark : -0.55;
    const a = angleDeg * Math.PI / 180;
    const ca = Math.cos(a), sa = Math.sin(a);
    const cells = [];
    const R = Math.max(rx, ry) + 1;
    const xa = Math.max(0, Math.floor(cx - R)), xb = Math.min(W - 1, Math.ceil(cx + R));
    const ya = Math.max(0, Math.floor(cy - R)), yb = Math.min(H - 1, Math.ceil(cy + R));
    for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
            const dx = x - cx, dy = y - cy;
            const u = dx * ca + dy * sa;   // along the angle
            const v = -dx * sa + dy * ca;  // perpendicular
            const nx = u / rx, ny = v / ry;
            if (nx * nx + ny * ny > 1) { continue; }
            // normal back in world space, then dot with the light
            const wnx = nx * ca - ny * sa, wny = nx * sa + ny * ca;
            const lit = wnx * LX + wny * LY;
            let col = colors.mid;
            if (lit > litT) { col = colors.light; }
            else if (lit < darkT) { col = colors.dark; }
            cells.push([x, y, col]);
        }
    }
    return cells;
}

// Superellipse (n=2 ellipse, n>=3 rounded rectangle); same radial shading,
// with the same optional sphere z-term as blobCells (curved shadow bands).
function superCells(cx, cy, rx, ry, n, colors, opts) {
    opts = opts || {};
    const litT = opts.lit != null ? opts.lit : 0.45;
    const darkT = opts.dark != null ? opts.dark : -0.55;
    const sphere = opts.sphere || 0;
    const lnorm = sphere ? Math.hypot(LX, LY, sphere) : 1;
    const cells = [];
    const xa = Math.max(0, Math.floor(cx - rx - 1)), xb = Math.min(W - 1, Math.ceil(cx + rx + 1));
    const ya = Math.max(0, Math.floor(cy - ry - 1)), yb = Math.min(H - 1, Math.ceil(cy + ry + 1));
    for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
            const nx = Math.abs((x - cx) / rx), ny = Math.abs((y - cy) / ry);
            if (Math.pow(nx, n) + Math.pow(ny, n) > 1) { continue; }
            const ex = (x - cx) / rx, ey = (y - cy) / ry;
            let lit = ex * LX + ey * LY;
            if (sphere) {
                const r2 = ex * ex + ey * ey;
                lit = (lit + Math.sqrt(Math.max(0, 1 - r2)) * sphere) / lnorm;
            }
            let col = colors.mid;
            if (lit > litT) { col = colors.light; }
            else if (lit < darkT) { col = colors.dark; }
            cells.push([x, y, col]);
        }
    }
    return cells;
}

// Leaf blade from (bx,by) along angleDeg (-90 = up); colors = {mid, hi, lo}.
function leafCells(bx, by, angleDeg, len, wMax, colors) {
    colors = colors || GRN;
    const a = angleDeg * Math.PI / 180;
    const ux = Math.cos(a), uy = Math.sin(a);
    const px = -uy, py = ux;
    const lit = Math.sign(px * LX + py * LY) || 1;
    const profile = [[0.00, 0.45], [0.30, 1.00], [0.65, 0.65], [1.00, 0.00]];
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
            const w = wMax * profileAt(profile, t);
            if (w < 0.5 || Math.abs(d) > w) { continue; }
            const s = d * lit;
            let col = colors.mid;
            if (t < 0.12 || s < -w * 0.8) { col = colors.lo; }
            else if (s > w * 0.2) { col = colors.hi; }
            cells.push([x, y, col]);
        }
    }
    return cells;
}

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

// Carve (erase) cells — for notches and lobe separations.
function carveCells(g, cells) {
    for (const c of cells) { g.px[c[1]][c[0]] = null; }
}
function carveBlob(g, cx, cy, r) {
    const cells = [];
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(H - 1, Math.ceil(cy + r)); y++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
            if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) { cells.push([x, y]); }
        }
    }
    carveCells(g, cells);
}

// Kernel overlay for corn cobs: offset grid of dark dots, skipping the
// highlight streak so the gloss stays clean.
function kernelize(cells, dark, light) {
    return cells.map(function(c) {
        const x = c[0], y = c[1];
        if (c[2] === light) { return c; }
        const k = (y % 2 === 0 && x % 3 === 0) || (y % 2 === 1 && x % 3 === 2);
        return [x, y, k ? dark : c[2]];
    });
}

/* ---------- palettes ---------- */

const TOM = { mid: '#e0402e', dark: '#a82c20', light: '#ff6b57' };
const TOM_SPEC = '#ffe8e0';
const RAD_PINK = { mid: '#ef6a9a', dark: '#c94a78', light: '#ffb3d1' }; // owner pick: pink, not red
const PINK_SPEC = '#ffeef5';
const RAD_WHT = { mid: '#f5f0f5', dark: '#c9d2de', light: '#ffffff' };
const POIREAU = { mid: '#f5f0f5', dark: '#b8c2d0', light: '#ffffff' };
const CHOU = { mid: '#f5eeda', dark: '#e0d4b8', light: '#fffaf2' };
const MAIS = { mid: '#ffd94d', dark: '#e8a92e', light: '#fff3a8' };
const MAIZ_SILK = { mid: '#c98a2e', hi: '#e8b04a', lo: '#a06a20' };
const POIV_J = { mid: '#ffd94d', dark: '#e0a92e', light: '#fff3c4' };
const POIV_R = { mid: '#e0402e', dark: '#a82c20', light: '#ff6b57' };
const AUB = { mid: '#7b4b94', dark: '#5d3a73', light: '#9b6bb8' };
const AUB_SPEC = '#c9a8e0';

/* ---------- tomate ---------- */

// 1 « glossy round »: big circle with SPHERICAL shading (opts.sphere curves
// the shadow bands around the highlight — owner pick: the tomato is round,
// so the shadow lines must curve too), specular dot, star calyx + stem.
function tomateGlossy() {
    const g = PD.newGrid(W, H);
    stampCells(g, blobCells(12, 13.5, 8.5, 8.0, TOM, { sphere: 0.75, lit: 0.35, dark: -0.35 }), null);
    // specular: 2x2 pinkish-white dot on the upper left
    PD.set(g, 8, 9, TOM_SPEC); PD.set(g, 9, 9, TOM_SPEC);
    PD.set(g, 8, 10, TOM_SPEC); PD.set(g, 9, 10, TOM_SPEC);
    // calyx star (drawn over the fruit top): 4 side sepals + front sepal + stem
    stampCells(g, leafCells(12, 6.5, -160, 4.5, 1.3), null);
    stampCells(g, leafCells(12, 6.5, -20, 4.5, 1.3), null);
    stampCells(g, leafCells(12, 6.5, -115, 3.8, 1.2), null);
    stampCells(g, leafCells(12, 6.5, -65, 3.8, 1.2), null);
    stampCells(g, leafCells(12, 7.5, -90, 3.0, 1.3), null); // front sepal over the red
    stampCells(g, leafCells(12, 5.5, -90, 3.5, 1.5, GRN_DARK), null); // stem
    PD.outline(g, OUT);
    return g;
}

/* ---------- radis ---------- */

// 1 « round bulb »: perfectly round PINK bulb (owner pick: pink, not red),
// small white root tip below, bold 3-blade tuft.
function radisRound() {
    const g = PD.newGrid(W, H);
    stampCells(g, leafCells(12, 6.0, -90, 5.5, 1.3), null);
    stampCells(g, leafCells(10.2, 6.5, -135, 5.0, 1.3), null);
    stampCells(g, leafCells(13.8, 6.5, -45, 5.0, 1.3), null);
    stampCells(g, blobCells(12, 12.0, 6.8, 6.3, RAD_PINK, { sphere: 0.75, lit: 0.48, dark: -0.40 }), null);
    PD.set(g, 8, 8, PINK_SPEC); PD.set(g, 9, 8, PINK_SPEC); // gloss
    // white root tip: small cone under the bulb
    stampCells(g, bodyCells(12, 17.0, 12, 21.0, 2.8, RAD_WHT, {
        profile: [[0, 1.0], [0.4, 0.8], [1, 0.0]],
    }), null);
    PD.outline(g, OUT);
    return g;
}

/* ---------- poireau ---------- */

const SHAFT_THIN = [[0, 0.9], [0.15, 1.0], [0.85, 0.9], [1, 0.6]];

// 1 « diagonal long »: extra-long THIN shaft (owner pick: thinner body)
// corner to corner, leaf fan SPREAD WIDE at the top-right, root hairs.
function poireauDiag() {
    const g = PD.newGrid(W, H);
    // exact 45° axis (owner pick), thinner again (wTop 2.0), spread fan
    stampCells(g, leafCells(17.0, 8.0, -45, 7.0, 1.4), null);
    stampCells(g, leafCells(16.3, 8.8, -90, 6.0, 1.3), null);
    stampCells(g, leafCells(17.7, 8.8, 0, 5.0, 1.3), null);
    stampCells(g, leafCells(15.5, 8.8, -130, 5.0, 1.2), null);
    stampCells(g, leafCells(17.8, 9.0, 35, 5.0, 1.2), null);
    stampCells(g, bodyCells(5.0, 20.0, 17.0, 8.0, 2.0, POIREAU, { profile: SHAFT_THIN }), null);
    // root hairs
    PD.set(g, 4, 22, POIREAU.dark); PD.set(g, 5, 22, POIREAU.dark);
    PD.set(g, 6, 22, POIREAU.dark); PD.set(g, 3, 20, POIREAU.dark);
    PD.outline(g, OUT);
    return g;
}

/* ---------- chou-fleur ---------- */

// Floret dome: dark cream base + mid/light floret blobs (gaps = crevices).
function chouHead(g, cx, cy, r) {
    stampCells(g, blobCells(cx, cy + 1, r, r * 0.85,
        { mid: CHOU.dark, dark: CHOU.dark, light: CHOU.dark }), null);
    const florets = [
        [cx - r * 0.45, cy - r * 0.30, r * 0.42],
        [cx + r * 0.45, cy - r * 0.30, r * 0.42],
        [cx, cy - r * 0.55, r * 0.45],
        [cx - r * 0.55, cy + r * 0.25, r * 0.38],
        [cx + r * 0.55, cy + r * 0.25, r * 0.38],
        [cx, cy + r * 0.05, r * 0.48],
        [cx - r * 0.20, cy + r * 0.45, r * 0.34],
        [cx + r * 0.25, cy + r * 0.45, r * 0.34],
    ];
    for (const f of florets) {
        stampCells(g, blobCells(f[0], f[1], f[2], f[2] * 0.9, CHOU, { lit: 0.30, dark: -0.65 }), null);
    }
}

// 1 « leaves wrapping up »: floret dome with big leaves cupping it from the
// base and curling UP the sides — owner pick: leaves wrap the WHOLE base, so
// front-center leaves curl up in front of the head too.
function chouWrap() {
    const g = PD.newGrid(W, H);
    chouHead(g, 12, 10.0, 6.8);
    // side wrap leaves: bases at the bottom sides, tips curling up alongside
    stampCells(g, leafCells(6.0, 17.5, -115, 8.5, 1.8), null);
    stampCells(g, leafCells(18.0, 17.5, -65, 8.5, 1.8), null);
    stampCells(g, leafCells(8.5, 19.0, -100, 6.5, 1.5), null);
    stampCells(g, leafCells(15.5, 19.0, -80, 6.5, 1.5), null);
    // front wrap leaves: curl up in front of the head bottom (whole base)
    stampCells(g, leafCells(10.0, 20.0, -75, 5.5, 1.5), null);
    stampCells(g, leafCells(14.0, 20.0, -105, 5.5, 1.5), null);
    stampCells(g, leafCells(12.0, 20.5, -90, 4.5, 1.4), null);
    PD.outline(g, OUT);
    return g;
}

/* ---------- maïs ---------- */

const OVOID = [[0, 0.25], [0.20, 0.80], [0.50, 1.00], [0.80, 0.80], [1, 0.25]];

// 1 « peeled, tilted 45° » (owner pick): OVOID cob tilted on the side,
// kernels + silk at the top-right end, husk folded down at the bottom-left.
function maisPeeled() {
    const g = PD.newGrid(W, H);
    const ax0 = 7.5, ay0 = 17.5, ax1 = 16.0, ay1 = 7.5; // axis: husk end → silk end
    const ang = Math.atan2(ay1 - ay0, ax1 - ax0) * 180 / Math.PI; // ≈ -49.6°
    stampCells(g, kernelize(bodyCells(ax0, ay0, ax1, ay1, 5.0, MAIS, { profile: OVOID }), MAIS.dark, MAIS.light), null);
    // silk strands at the top-right end, along the axis
    stampCells(g, leafCells(ax1, ay1, ang, 3.0, 0.8, MAIZ_SILK), null);
    stampCells(g, leafCells(ax1 - 0.8, ay1 + 0.8, ang - 25, 2.5, 0.7, MAIZ_SILK), null);
    stampCells(g, leafCells(ax1 + 0.8, ay1 - 0.8, ang + 25, 2.5, 0.7, MAIZ_SILK), null);
    // husk folded down at the bottom-left end (axis + 180°, splayed)
    const back = ang + 180;
    stampCells(g, leafCells(ax0, ay0, back - 25, 5.0, 1.6), null);
    stampCells(g, leafCells(ax0, ay0, back + 25, 5.0, 1.6), null);
    stampCells(g, leafCells(ax0 + 1.0, ay0 - 1.0, back - 55, 4.5, 1.4), null);
    stampCells(g, leafCells(ax0 - 1.0, ay0 + 1.0, back + 55, 4.5, 1.4), null);
    PD.outline(g, OUT);
    return g;
}

/* ---------- poivron (shared shape, two colors) ---------- */

// 1 « blocky bell »: superellipse body (blocky, not round) + 3 bottom lobes
// carved as notches + thick stem + VERTICAL HIGHLIGHT LINES down the lobe
// bumps (owner pick). The blocky silhouette with bottom lobes is the
// bell-pepper signature.
function poivronBell(g, col) {
    stampCells(g, superCells(12, 13.0, 7.5, 7.0, 3.5, col, { sphere: 0.75, lit: 0.62, dark: -0.40 }), null);
    // carve two notches at the bottom → three lobes
    carveBlob(g, 9.0, 20.5, 1.7);
    carveBlob(g, 15.0, 20.5, 1.7);
    // vertical highlight lines down the three lobe bumps (lobe centers)
    for (const lx of [7, 12, 17]) {
        for (let y = 8; y <= 18; y++) {
            const cur = g.px[y][lx];
            if (cur !== null && cur !== col.light) { g.px[y][lx] = col.light; }
        }
    }
    // thick stem + small sepals
    stampCells(g, leafCells(12, 6.5, -150, 2.8, 1.2), null);
    stampCells(g, leafCells(12, 6.5, -30, 2.8, 1.2), null);
    stampCells(g, bodyCells(12, 3.5, 12, 7.0, 1.6, GRN_DEEP, {
        profile: [[0, 0.8], [1, 1.0]],
    }), null);
}

function poivronJBell() { const g = PD.newGrid(W, H); poivronBell(g, POIV_J); PD.outline(g, OUT); return g; }
function poivronRBell() { const g = PD.newGrid(W, H); poivronBell(g, POIV_R); PD.outline(g, OUT); return g; }

/* ---------- aubergine ---------- */

const AUB_PROF = [[0, 0.35], [0.15, 0.60], [0.45, 0.90], [0.75, 1.00], [1, 0.75]];

// « big calyx hat, tilted 45° » (owner pick): teardrop body tilted on the
// side (calyx end top-right), gloss speculars along the lit side, and the
// oversized calyx hat tilted with the body — cap ellipse perpendicular to
// the axis, sepals draping down the sides, stem along -axis.
function aubergineHat() {
    const g = PD.newGrid(W, H);
    // exact 45° axis (owner pick): calyx end top-right (17.5,5.5) → bottom
    // (6.5,16.5); ang = 135° exactly
    const cx0 = 17.5, cy0 = 5.5, cx1 = 6.5, cy1 = 16.5;
    const ang = Math.atan2(cy1 - cy0, cx1 - cx0) * 180 / Math.PI; // ≈ 124.7°
    const rad = ang * Math.PI / 180;
    const ux = Math.cos(rad), uy = Math.sin(rad);
    const px = -uy, py = ux;
    const litSign = Math.sign(px * LX + py * LY) || 1;
    stampCells(g, bodyCells(cx0, cy0, cx1, cy1, 6.0, AUB, { profile: AUB_PROF }), null);
    // gloss speculars along the lit side of the axis
    for (const t of [2.5, 4.5, 6.5]) {
        PD.set(g, Math.round(cx0 + t * ux + 2.2 * litSign * px),
              Math.round(cy0 + t * uy + 2.2 * litSign * py), AUB_SPEC);
    }
    // hat: cap perpendicular to the axis + sepals draping down the sides
    stampCells(g, rotBlobCells(cx0, cy0, 5.5, 2.8, ang + 90, GRN_DEEP, { lit: 0.30, dark: -0.60 }), null);
    stampCells(g, leafCells(cx0, cy0, ang - 65, 5.5, 1.4, GRN_DARK), null);
    stampCells(g, leafCells(cx0, cy0, ang - 35, 4.5, 1.3, GRN_DARK), null);
    stampCells(g, leafCells(cx0, cy0, ang + 35, 4.5, 1.3, GRN_DARK), null);
    stampCells(g, leafCells(cx0, cy0, ang + 65, 5.5, 1.4, GRN_DARK), null);
    stampCells(g, leafCells(cx0, cy0, ang + 180, 3.5, 1.6, GRN_DARK), null); // stem
    PD.outline(g, OUT);
    return g;
}

/* ---------- registry + main ---------- */

// The eight kept sprites (one per vegetable; poivron comes in two colors).
// [draft name (kept in the emitted header), label, draw fn, game sprite name]
const VEGGIES = [
    ['tomate-glossy', 'tomate — glossy round, CURVED shadow bands + star calyx', tomateGlossy, 'veg-tomate'],
    ['radis-round', 'radis — round PINK bulb + white tip + tuft', radisRound, 'veg-radis'],
    ['poireau-diag', 'poireau — extra-long THIN diagonal 45° + spread fan + roots', poireauDiag, 'veg-poireau'],
    ['chou-wrap', 'chou-fleur — leaves wrapping the WHOLE base', chouWrap, 'veg-chou-fleur'],
    ['mais-peeled', 'mais — peeled OVOID cob tilted 45° (kernels + silk, husk down)', maisPeeled, 'veg-mais'],
    ['poivron-j-bell', 'poivron jaune — blocky bell, 3 lobes + vertical highlight lines', poivronJBell, 'veg-poivron-jaune'],
    ['poivron-r-bell', 'poivron rouge — blocky bell, 3 lobes + vertical highlight lines', poivronRBell, 'veg-poivron-rouge'],
    ['aubergine-hat', 'aubergine — oversized calyx hat TILTED 45°', aubergineHat, 'veg-aubergine'],
];

function asciiOf(g) {
    const map = {};
    let n = 0;
    const CS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    return g.px.map(function(row) {
        return row.map(function(c) {
            if (c === null) { return '.'; }
            if (!map[c]) { map[c] = CS[n++]; }
            return map[c];
        }).join('');
    }).join('\n');
}

let failures = 0;
for (const v of VEGGIES) {
    const name = v[0], label = v[1], fn = v[2];
    const g = fn();
    print('=== ' + name + ' — ' + label);
    print(asciiOf(g));
    const problems = PD.checkSeal(g, name, OUT);
    if (problems.length > 0) {
        failures += problems.length;
        for (const p of problems) { print('SEAL BREACH: ' + p); }
    } else {
        print('seal: OK');
    }
    print('');
}

// VEG2_EMIT=1 writes the eight kept sprites. The header construction is
// unchanged, so the emitted files stay byte-identical to the adopted drafts
// (the historical draft names are retained in the comments).
if (GLib.getenv('VEG2_EMIT')) {
    for (const v of VEGGIES) {
        const name = v[0], fn = v[2], gameName = v[3];
        const gameHeader = gameName + '.px — 24x24, redrawn in the graphics lab (gen_veg2.gjs, ' + name + ').\n' +
            '# Jackpotager vegetable (A18); sprite name is "veg-"+id (ange-gardien-gen.js).';
        GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', gameName + '.px']),
            PX.serialize_px(gameHeader, fn().px));
        print('emitted ' + gameName + '.px to sprites-pixel/ (' + name + ') — re-run tools/px_pack.js');
    }
}
if (failures > 0) {
    throw new Error(failures + ' seal breach(es) — fix before showing');
}
print('done');
