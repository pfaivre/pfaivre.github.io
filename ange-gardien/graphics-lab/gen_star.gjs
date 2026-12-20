// gen_star.gjs — star sprites source of truth (graphics lab).
//
// Two star families, both 16x16, both kept from the draft rounds (the
// unkept proposals — uistar-b « ronde », uistar-c « sparkle », star-b
// « mini-star », star-c « twinkle » — have been removed):
// 1. The UI RATING pair `ui-star` (filled) / `ui-star-off` (empty) — level
//    buttons (16px), win modal (32px, integer 2x), Jackpotager achievement.
//    They live on CREAM panels (#f2ead8, #5b4636 borders — draw_button /
//    draw_panel), so the design targets light backgrounds. The silhouette is
//    a regular 5-point star rasterized at SS× supersampling with ONLY the
//    convex tips rounded (concave notches stay sharp) — this is the final
//    « v9 » geometry of the round-tip iteration (STAR_ROUND/STAR_R/STAR_r
//    are now fixed constants below). Filled = flat gold with a subtle rim
//    bevel + glint in the top point, dark brown outline; empty = same
//    silhouette, dark ring + light slot fill (#e9dfc8).
// 2. The burst PARTICLE `star` — symmetric 4-point sparkle, 2px arms, white
//    core, orange tips; drawn at arbitrary sizes over gameplay, no dark
//    outline (particles float).
//
// Run:  gjs ange-gardien/graphics-lab/gen_star.gjs
//         (prints ascii previews + runs the seal check on the filled star)
// Emit: UISTAR_EMIT=1 gjs ange-gardien/graphics-lab/gen_star.gjs
//         (writes sprites-pixel/ui-star.px + ui-star-off.px)
//       STAR_EMIT=1 gjs ange-gardien/graphics-lab/gen_star.gjs
//         (writes sprites-pixel/star.px)
//       then re-run tools/px_pack.js
//       The emitted headers keep the historical variant names so the files
//       stay byte-identical to the adopted drafts.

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

const W = 16, H = 16;

// Rating-star palette: gold family + the UI's dark brown (#5b4636, same as
// the button/panel borders) + a light slot fill for empty stars (slightly
// darker than the cream panels #f2ead8).
const GOLD = { base: '#ffd166', light: '#ffe6a3', shade: '#e8a812' };
const GLINT = '#fff3c4'; // shared by rating stars and particles
const UI_OUTLINE = '#5b4636';
const SLOT = '#e9dfc8';
// Particle palette (no dark outline): current star.px colors kept.
const P_YELLOW = '#ffd94d', P_ORANGE = '#f7941e';

const CHARS = {
    [GOLD.base]: 'f', [GOLD.light]: 'l', [GOLD.shade]: 's', [GLINT]: 'w',
    [UI_OUTLINE]: 'o', [SLOT]: ',',
    [P_YELLOW]: 'y', [P_ORANGE]: 'e',
};

// Regular 5-point star mask, rasterized at SS× supersampling over a padded
// grid, with ONLY the convex tips rounded: at each outer vertex the sharp
// corner is replaced by an arc of radius roundPx tangent to both edges
// (concave notches stay sharp — a morphological opening would fillet them
// and stub the legs). A point is cut from a tip cap when it is inside the
// polygon, on the tip side of the arc center, and farther than roundPx from
// it. Downsampled by coverage >= 50%. A rounded tip retracts by
// roundPx·(1/sin(18°) − 1), so the polygon radius is compensated to keep the
// final size. Symmetric around cols 7/8; rows 0 and 15 stay empty so the
// wrapped outline fits.
const SS = 6;   // supersampling factor
const MARGIN = 4; // final-unit padding (the compensated polygon extends past
                  // the sprite bounds before rounding)
function roundedStarMask(R, r, rho) {
    const G = (W + 2 * MARGIN) * SS;
    const verts = [];
    for (let k = 0; k < 10; k++) {
        const rad = (k % 2 === 0) ? R : r;
        const a = -Math.PI / 2 + k * Math.PI / 5;
        verts.push([8 + rad * Math.cos(a), 8 + rad * Math.sin(a)]); // center (8,8)
    }
    // arc center at each outer (convex) vertex: along the inward bisector at
    // distance rho/sin(half-angle) from the vertex
    const caps = [];
    for (let k = 0; k < 10; k += 2) {
        const V = verts[k], P = verts[(k + 9) % 10], N = verts[(k + 1) % 10];
        let ax = P[0] - V[0], ay = P[1] - V[1];
        let bx = N[0] - V[0], by = N[1] - V[1];
        const na = Math.hypot(ax, ay), nb = Math.hypot(bx, by);
        ax /= na; ay /= na; bx /= nb; by /= nb;
        let bx2 = ax + bx, by2 = ay + by; // bisector (inward)
        const nb2 = Math.hypot(bx2, by2); bx2 /= nb2; by2 /= nb2;
        const cosA = bx2 * ax + by2 * ay; // cos(half-angle)
        const d = rho / Math.sin(Math.acos(cosA));
        caps.push({ V: V, C: [V[0] + bx2 * d, V[1] + by2 * d] });
    }
    const m = [];
    for (let sy = 0; sy < G; sy++) {
        m.push([]);
        for (let sx = 0; sx < G; sx++) {
            const px = (sx + 0.5) / SS - MARGIN, py = (sy + 0.5) / SS - MARGIN;
            // point-in-polygon
            let inside = false;
            for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
                const xi = verts[i][0], yi = verts[i][1];
                const xj = verts[j][0], yj = verts[j][1];
                if (((yi > py) !== (yj > py)) &&
                    (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
                    inside = !inside;
                }
            }
            if (inside) {
                for (const c of caps) {
                    const dx = px - c.C[0], dy = py - c.C[1];
                    const vx = c.V[0] - c.C[0], vy = c.V[1] - c.C[1];
                    if (dx * dx + dy * dy > rho * rho && dx * vx + dy * vy > 0) {
                        inside = false; // in the tip cap, beyond the arc
                        break;
                    }
                }
            }
            m[sy].push(inside);
        }
    }
    // downsample the central 16x16: inside if >= 50% of the SS×SS block covered
    const mask = [];
    for (let y = 0; y < H; y++) {
        mask.push([]);
        for (let x = 0; x < W; x++) {
            let n = 0;
            for (let dy = 0; dy < SS; dy++) {
                for (let dx = 0; dx < SS; dx++) {
                    if (m[(y + MARGIN) * SS + dy][(x + MARGIN) * SS + dx]) { n++; }
                }
            }
            mask[y].push(n * 2 >= SS * SS);
        }
    }
    return mask;
}

// First fully-surrounded mask pixel scanning from the top — lands in the top
// point, used for the glint.
function topGlint(mask) {
    for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
            if (mask[y][x] && mask[y][x - 1] && mask[y][x + 1] &&
                mask[y - 1][x] && mask[y + 1][x]) {
                return [x, y];
            }
        }
    }
    return null;
}

// Half-angle at an outer vertex of a star with outer radius R and inner
// radius r (bisector = radial direction, by symmetry).
function tipHalfAngle(R, r) {
    const ix = r * Math.cos(Math.PI / 5), iy = r * Math.sin(Math.PI / 5);
    const ex = ix - R, ey = iy; // edge vector from the outer vertex (R, 0)
    const n = Math.hypot(ex, ey);
    const cosA = -ex / n; // dot of inward bisector (-1,0) with the edge
    return Math.acos(Math.max(-1, Math.min(1, cosA)));
}

// Damped fixed-point solve: find the polygon outer radius whose rounded tip
// lands at R_final (inner vertices are not rounded, so r_poly = r_final).
function solveOuterRadius(R_final, r_poly, rho) {
    let R = R_final + 2 * rho;
    for (let i = 0; i < 60; i++) {
        const alpha = tipHalfAngle(R, r_poly);
        const target = R_final + rho * (1 / Math.sin(alpha) - 1);
        R = 0.5 * R + 0.5 * target;
    }
    return R;
}

// Final « v9 » geometry (was env-tunable during the round-tip iteration):
// tip rounding radius, final outer/inner radii (ratio 0.5). Polygon radii are
// solved so the ROUNDED star lands at the intended final geometry.
const ROUND_PX = 0.85;
const STAR_R = 6.6;   // final outer radius
const STAR_r = 3.3;   // final inner radius
const R_POLY = solveOuterRadius(STAR_R, STAR_r, ROUND_PX);
const MASK = roundedStarMask(R_POLY, STAR_r, ROUND_PX);

// Filled star from the mask: FLAT gold with a subtle rim bevel (top-left
// facing edges light, bottom-right facing edges shade, interior base) — even
// coloring keeps the star symmetric-looking, unlike a strong diagonal band
// split. Then a wrapped outline. Glint is added by the caller AFTER this
// (interior pixels only, or the seal check will flag it).
function filledStar(g, mask, outline) {
    for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
            if (!mask[y][x]) { continue; }
            const up = y > 0 && mask[y - 1][x], down = y < g.h - 1 && mask[y + 1][x];
            const left = x > 0 && mask[y][x - 1], right = x < g.w - 1 && mask[y][x + 1];
            g.px[y][x] = (!up || !left) ? GOLD.light
                : (!down || !right) ? GOLD.shade
                : GOLD.base;
        }
    }
    PD.outline(g, outline);
}

// Empty star from the mask: 1px ring (mask pixels without all 4 neighbors
// inside the mask) in ringColor; interior gets innerColor or stays
// transparent.
function emptyStar(g, mask, ringColor, innerColor) {
    for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
            if (!mask[y][x]) { continue; }
            const surrounded = x > 0 && x < g.w - 1 && y > 0 && y < g.h - 1 &&
                mask[y][x - 1] && mask[y][x + 1] && mask[y - 1][x] && mask[y + 1][x];
            if (!surrounded) { g.px[y][x] = ringColor; }
            else if (innerColor) { g.px[y][x] = innerColor; }
        }
    }
}

/* ---------------- the kept sprites ---------------------------------------- */

// UI rating star pair (filled / empty) from the rounded regular-star mask.
function uiStar(filled) {
    const g = PD.newGrid(W, H);
    if (filled) {
        filledStar(g, MASK, UI_OUTLINE);
        const gp = topGlint(MASK);
        if (gp) { PD.set(g, gp[0], gp[1], GLINT); } // glint in the top point
    } else {
        emptyStar(g, MASK, UI_OUTLINE, SLOT);
    }
    return g;
}

// Burst particle: symmetric 4-point sparkle, 2px arms, white core, orange tips.
function starParticle() {
    const g = PD.newGrid(W, H);
    for (let y = 2; y <= 13; y++) { PD.set(g, 7, y, P_YELLOW); PD.set(g, 8, y, P_YELLOW); }
    for (let x = 2; x <= 13; x++) { PD.set(g, x, 7, P_YELLOW); PD.set(g, x, 8, P_YELLOW); }
    for (const p of [[7, 1], [8, 1], [7, 14], [8, 14], [1, 7], [1, 8], [14, 7], [14, 8]]) {
        PD.set(g, p[0], p[1], P_ORANGE);
    }
    for (let y = 7; y <= 8; y++) { for (let x = 7; x <= 8; x++) { PD.set(g, x, y, GLINT); } }
    return g;
}

/* ---------------- driver -------------------------------------------------- */

let failures = 0;
for (const f of [[true, 'filled'], [false, 'empty']]) {
    const g = uiStar(f[0]);
    print('=== ui-star-' + f[1]);
    print(PD.ascii(g, CHARS));
    // Only the filled sprite gets the seal check: an empty star's ring
    // intentionally touches its transparent (or slot-filled) interior.
    if (f[0]) {
        const problems = PD.checkSeal(g, 'ui-star-filled', UI_OUTLINE);
        if (problems.length > 0) {
            failures += problems.length;
            for (const p of problems) { print('SEAL BREACH: ' + p); }
        } else {
            print('seal: OK');
        }
    }
    print('');
}
const particle = starParticle();
print('=== star (particle)');
print(PD.ascii(particle, CHARS));
print('');

// Emit — headers kept byte-identical to the adopted drafts (historical
// variant names retained in the comments).
if (GLib.getenv('UISTAR_EMIT')) {
    const pair = [
        ['ui-star', uiStar(true),
         'ui-star.px — 16x16. UI rating star, FILLED gold (level buttons, win modal, Jackpotager).\n' +
         '# Round-2 redraw « uistar-a » — regenerate with graphics-lab/gen_star.gjs (UISTAR_EMIT=uistar-a).'],
        ['ui-star-off', uiStar(false),
         'ui-star-off.px — 16x16. UI rating star, EMPTY (unearned ratings).\n' +
         '# Round-2 redraw « uistar-a » — regenerate with graphics-lab/gen_star.gjs (UISTAR_EMIT=uistar-a).']
    ];
    for (const [sprite, g, header] of pair) {
        GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', sprite + '.px']),
            PX.serialize_px(header, g.px));
        print('emitted ' + sprite + ' to sprites-pixel/' + sprite + '.px');
    }
}
if (GLib.getenv('STAR_EMIT')) {
    const header = 'star.px — 16x16. Burst particle « sparkle (symmetric 4-point, 2px arms, white core, orange tips) ».\n' +
        '# Round-2 redraw — regenerate with graphics-lab/gen_star.gjs (STAR_EMIT=star-a).';
    GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', 'star.px']),
        PX.serialize_px(header, particle.px));
    print('emitted star to sprites-pixel/star.px');
}

if (failures > 0) {
    throw new Error(failures + ' seal breach(es) — fix before showing');
}
print('done');
