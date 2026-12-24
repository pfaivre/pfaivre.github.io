
var PD = (typeof PXDRAW !== 'undefined') ? PXDRAW : (function() {
    if (typeof require !== 'function' || typeof __dirname === 'undefined') {
        throw new Error('pxdraw.js must be loaded before gen_star.js');
    }
    const fs = require('node:fs');
    const path = require('node:path');
    return new Function(fs.readFileSync(path.join(__dirname, 'pxdraw.js'), 'utf8') + '\n;return PXDRAW;')();
})();

const W = 16, H = 16;

const GOLD = { base: '#ffd166', light: '#ffe6a3', shade: '#e8a812' };
const GLINT = '#fff3c4';
const UI_OUTLINE = '#5b4636';
const SLOT = '#e9dfc8';
const P_YELLOW = '#ffd94d', P_ORANGE = '#f7941e';

const CHARS = {
    [GOLD.base]: 'f', [GOLD.light]: 'l', [GOLD.shade]: 's', [GLINT]: 'w',
    [UI_OUTLINE]: 'o', [SLOT]: ',',
    [P_YELLOW]: 'y', [P_ORANGE]: 'e',
};

const SS = 6;
const MARGIN = 4;
function roundedStarMask(R, r, rho) {
    const G = (W + 2 * MARGIN) * SS;
    const verts = [];
    for (let k = 0; k < 10; k++) {
        const rad = (k % 2 === 0) ? R : r;
        const a = -Math.PI / 2 + k * Math.PI / 5;
        verts.push([8 + rad * Math.cos(a), 8 + rad * Math.sin(a)]);
    }
    const caps = [];
    for (let k = 0; k < 10; k += 2) {
        const V = verts[k], P = verts[(k + 9) % 10], N = verts[(k + 1) % 10];
        let ax = P[0] - V[0], ay = P[1] - V[1];
        let bx = N[0] - V[0], by = N[1] - V[1];
        const na = Math.hypot(ax, ay), nb = Math.hypot(bx, by);
        ax /= na; ay /= na; bx /= nb; by /= nb;
        let bx2 = ax + bx, by2 = ay + by;
        const nb2 = Math.hypot(bx2, by2); bx2 /= nb2; by2 /= nb2;
        const cosA = bx2 * ax + by2 * ay;
        const d = rho / Math.sin(Math.acos(cosA));
        caps.push({ V: V, C: [V[0] + bx2 * d, V[1] + by2 * d] });
    }
    const m = [];
    for (let sy = 0; sy < G; sy++) {
        m.push([]);
        for (let sx = 0; sx < G; sx++) {
            const px = (sx + 0.5) / SS - MARGIN, py = (sy + 0.5) / SS - MARGIN;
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
                        inside = false;
                        break;
                    }
                }
            }
            m[sy].push(inside);
        }
    }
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

function tipHalfAngle(R, r) {
    const ix = r * Math.cos(Math.PI / 5), iy = r * Math.sin(Math.PI / 5);
    const ex = ix - R, ey = iy;
    const n = Math.hypot(ex, ey);
    const cosA = -ex / n;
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

const ROUND_PX = 0.85;
const STAR_R = 6.6;
const STAR_r = 3.3;
const R_POLY = solveOuterRadius(STAR_R, STAR_r, ROUND_PX);
const MASK = roundedStarMask(R_POLY, STAR_r, ROUND_PX);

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


function uiStar(filled) {
    const g = PD.newGrid(W, H);
    if (filled) {
        filledStar(g, MASK, UI_OUTLINE);
        const gp = topGlint(MASK);
        if (gp) { PD.set(g, gp[0], gp[1], GLINT); }
    } else {
        emptyStar(g, MASK, UI_OUTLINE, SLOT);
    }
    return g;
}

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


function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const rootDir = path.join(__dirname, '..');
    const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
    const PX = PNG_NODE.loadPx(rootDir);

    let failures = 0;
    for (const f of [[true, 'filled'], [false, 'empty']]) {
        const g = uiStar(f[0]);
        console.log('=== ui-star-' + f[1]);
        console.log(PD.ascii(g, CHARS));
        if (f[0]) {
            const problems = PD.checkSeal(g, 'ui-star-filled', UI_OUTLINE);
            if (problems.length > 0) {
                failures += problems.length;
                for (const p of problems) { console.log('SEAL BREACH: ' + p); }
            } else {
                console.log('seal: OK');
            }
        }
        console.log('');
    }
    const particle = starParticle();
    console.log('=== star (particle)');
    console.log(PD.ascii(particle, CHARS));
    console.log('');

    if (process.env.UISTAR_EMIT) {
        const pair = [
            ['ui-star', uiStar(true),
             'ui-star.px — 16x16. UI rating star, FILLED gold (level buttons, win modal, Jackpotager).\n' +
             '# Round-2 redraw « uistar-a » — regenerate with graphics-lab/gen_star.js (UISTAR_EMIT=uistar-a).'],
            ['ui-star-off', uiStar(false),
             'ui-star-off.px — 16x16. UI rating star, EMPTY (unearned ratings).\n' +
             '# Round-2 redraw « uistar-a » — regenerate with graphics-lab/gen_star.js (UISTAR_EMIT=uistar-a).']
        ];
        for (const [sprite, g, header] of pair) {
            fs.writeFileSync(path.join(rootDir, 'sprites-pixel', sprite + '.px'),
                PX.serialize_px(header, g.px));
            console.log('emitted ' + sprite + ' to sprites-pixel/' + sprite + '.px');
        }
    }
    if (process.env.STAR_EMIT) {
        const header = 'star.px — 16x16. Burst particle « sparkle (symmetric 4-point, 2px arms, white core, orange tips) ».\n' +
            '# Round-2 redraw — regenerate with graphics-lab/gen_star.js (STAR_EMIT=star-a).';
        fs.writeFileSync(path.join(rootDir, 'sprites-pixel', 'star.px'),
            PX.serialize_px(header, particle.px));
        console.log('emitted star to sprites-pixel/star.px');
    }

    if (failures > 0) {
        throw new Error(failures + ' seal breach(es) — fix before showing');
    }
    console.log('done');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
