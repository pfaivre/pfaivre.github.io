
var PD = (typeof PXDRAW !== 'undefined') ? PXDRAW : (function() {
    if (typeof require !== 'function' || typeof __dirname === 'undefined') {
        throw new Error('pxdraw.js must be loaded before gen_mine2.js');
    }
    const fs = require('node:fs');
    const path = require('node:path');
    return new Function(fs.readFileSync(path.join(__dirname, 'pxdraw.js'), 'utf8') + '\n;return PXDRAW;')();
})();

const W = 24, H = 24;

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

function makeMine(state) {
    const g = PD.newGrid(W, H);
    disc(g, CX, CY, R, TH);
    indicator(g, CX, CY, state);
    PD.outline(g, P.outline);
    return g;
}


function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const rootDir = path.join(__dirname, '..');
    const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
    const PX = PNG_NODE.loadPx(rootDir);

    let failures = 0;
    const frames = [
        ['idle', 'idle (dark red indicator)', makeMine('idle')],
        ['armed', 'armed (bright red indicator)', makeMine('armed')]
    ];
    for (const f of frames) {
        console.log('=== mine-' + f[0] + ' — ' + f[1]);
        console.log(PD.ascii(f[2], CHARS));
        const problems = PD.checkSeal(f[2], 'mine-' + f[0], P.outline);
        if (problems.length > 0) {
            failures += problems.length;
            for (const p of problems) { console.log('SEAL BREACH: ' + p); }
        } else {
            console.log('seal: OK');
        }
        console.log('');
    }

    if (process.env.MINE2_EMIT) {
        const HEADERS = {
            idle: 'mine.px — 24x24. Round-2 thick disc, oblique view (top face + side skirt), grey with beige/brown tint,\n' +
                '# red light indicator in the center of the top face: dark red (idle).\n' +
                '# Variant lisse (smooth top face). The renderer must pick mine-armed.px for armed cells (src/render/renderer.mjs). Regenerate with graphics-lab/gen_mine2.js (MINE2_EMIT=mine2-a).',
            armed: 'mine-armed.px — 24x24. Round-2 thick disc, oblique view (top face + side skirt), grey with beige/brown tint,\n' +
                '# red light indicator in the center of the top face: BRIGHT (armed).\n' +
                '# Variant lisse (smooth top face). The renderer must pick mine-armed.px for armed cells (src/render/renderer.mjs). Regenerate with graphics-lab/gen_mine2.js (MINE2_EMIT=mine2-a).'
        };
        for (const f of frames) {
            const file = f[0] === 'armed' ? 'mine-armed' : 'mine';
            fs.writeFileSync(path.join(rootDir, 'sprites-pixel', file + '.px'),
                PX.serialize_px(HEADERS[f[0]], f[2].px));
            console.log('emitted ' + file + ' to sprites-pixel/' + file + '.px');
        }
    }
    if (failures > 0) {
        throw new Error(failures + ' seal breach(es) — fix before showing');
    }
    console.log('done');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
