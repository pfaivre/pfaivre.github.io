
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
const PNG = loadLib(GLib.build_filenamev([rootDir, 'tools', 'png_lib.js']), 'PX_PNG_LIB');

const W = 24, H = 24;
const COL = {
    o: '#5b4636',
    w: '#ffffff',
    b: '#dfe6ee',
    s: '#aebfd0',
    g: '#f0b429',
    G: '#ffd166',
    d: '#d99a1f',
    r: '#d84b3b',
    R: '#a83a2e',
    l: '#e86a5a'
};

function quadPoint(a, c, b, t) {
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
             y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}
function nearestOnCurve(p, a, c, b, samples) {
    let best = { d: Infinity, t: 0, side: 0 };
    let prev = quadPoint(a, c, b, 0);
    for (let i = 1; i <= samples; i++) {
        const t = i / samples;
        const q = quadPoint(a, c, b, t);
        const dx = p.x - q.x, dy = p.y - q.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < best.d) {
            const tx = q.x - prev.x, ty = q.y - prev.y;
            best = { d: d, t: t, side: Math.sign(tx * dy - ty * dx) };
        }
        prev = q;
    }
    return best;
}
function segProject(p, a, b) {
    const vx = b.x - a.x, vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = a.x + t * vx, cy = a.y + t * vy;
    const dx = p.x - cx, dy = p.y - cy;
    return { d: Math.sqrt(dx * dx + dy * dy), t: t,
             along: t * Math.sqrt(len2),
             across: Math.sign(vx * dy - vy * dx) * Math.sqrt(dx * dx + dy * dy) };
}

function drawKatana(cfg) {
    const g = [];
    for (let y = 0; y < H; y++) { g.push(new Array(W).fill(null)); }
    const mid = { x: (cfg.G.x + cfg.T.x) / 2, y: (cfg.G.y + cfg.T.y) / 2 };
    const chord = { x: cfg.T.x - cfg.G.x, y: cfg.T.y - cfg.G.y };
    const clen = Math.sqrt(chord.x * chord.x + chord.y * chord.y);
    const n = { x: -chord.y / clen, y: chord.x / clen };
    const C = { x: mid.x + n.x * cfg.bow, y: mid.y + n.y * cfg.bow };

    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const p = { x: x + 0.5, y: y + 0.5 };
            const pr = segProject(p, cfg.P, cfg.G);
            if (pr.d > cfg.hwHandle) { continue; }
            let c = COL.r;
            if (pr.along < 1.4) { c = COL.R; }
            else if (((pr.along + (pr.across > 0 ? 1.5 : 0)) % 3) < 1.5) { c = COL.R; }
            if (pr.across < -cfg.hwHandle * 0.4 && c === COL.r) { c = COL.l; }
            g[y][x] = c;
        }
    }
    const uB = { x: chord.x / clen, y: chord.y / clen };
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const p = { x: x + 0.5, y: y + 0.5 };
            if ((p.x - cfg.G.x) * uB.x + (p.y - cfg.G.y) * uB.y < 0.2) { continue; }
            const nr = nearestOnCurve(p, cfg.G, C, cfg.T, 96);
            let hw = cfg.hw;
            if (nr.t > cfg.taperStart) {
                hw *= 1 - (1 - cfg.taperTo) * (nr.t - cfg.taperStart) / (1 - cfg.taperStart);
            }
            if (nr.d > hw) { continue; }
            const edgeSide = nr.side > 0;
            const outer = nr.d > hw - 0.75;
            const c = outer ? (edgeSide ? COL.w : COL.s) : COL.b;
            g[y][x] = c;
        }
    }
    const u = uB;
    const nG = { x: -u.y, y: u.x };
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const p = { x: x + 0.5, y: y + 0.5 };
            const dx = p.x - cfg.G.x, dy = p.y - cfg.G.y;
            const au = (dx * u.x + dy * u.y) / cfg.gRu;
            const an = (dx * nG.x + dy * nG.y) / cfg.gRn;
            if (au * au + an * an > 1) { continue; }
            const sideN = dx * nG.x + dy * nG.y;
            g[y][x] = sideN < -cfg.gRn * 0.75 ? COL.G
                : (sideN > cfg.gRn * 0.75 ? COL.d : COL.g);
        }
    }
    if (cfg.glint) {
        const gp = quadPoint(cfg.G, C, cfg.T, 0.82);
        const gx = Math.round(gp.x - 1.6), gy = Math.round(gp.y - 1.6);
        if (gx >= 0 && gy >= 0 && gx < W && gy < H && g[gy][gx] === null) { g[gy][gx] = COL.w; }
    }
    const out = g.map((row) => row.slice());
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (g[y][x] !== null) { continue; }
            let near = false;
            for (let dy = -1; dy <= 1 && !near; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const yy = y + dy, xx = x + dx;
                    if (yy >= 0 && yy < H && xx >= 0 && xx < W && g[yy][xx] !== null) { near = true; break; }
                }
            }
            if (near) { out[y][x] = COL.o; }
        }
    }
    return out;
}

const KATANA = drawKatana({
    P: { x: 5.5, y: 18.5 }, G: { x: 10.5, y: 13.5 }, T: { x: 20.5, y: 3.5 },
    bow: 2.2, hw: 1.5, taperStart: 0.6, taperTo: 0.15,
    gRu: 1.1, gRn: 3.0, hwHandle: 1.1, glint: true
});

function blit(dst, src, ox, oy, scale) {
    for (let y = 0; y < src.length; y++) {
        for (let x = 0; x < src[0].length; x++) {
            const c = src[y][x];
            if (c === null) { continue; }
            for (let dy = 0; dy < scale; dy++) {
                for (let dx = 0; dx < scale; dx++) {
                    dst[oy + y * scale + dy][ox + x * scale + dx] = c;
                }
            }
        }
    }
}
function newGrid(w, h, fill) {
    const g = [];
    for (let y = 0; y < h; y++) { g.push(new Array(w).fill(fill)); }
    return g;
}
function grassBg(w, h) {
    const g = newGrid(w, h, null);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const cell = (Math.floor(x / 32) + Math.floor(y / 32)) % 2;
            g[y][x] = cell === 0 ? '#5cb544' : '#55aa3f';
        }
    }
    return g;
}
function encodeSheet(grid, path) {
    const h = grid.length, w = grid[0].length;
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    const CHARSET = ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const pal = { '.': null };
    const rows = [];
    for (let y = 0; y < h; y++) {
        const row = [];
        for (let x = 0; x < w; x++) {
            const c = grid[y][x];
            const key = c === null ? '.' : c;
            if (!(key in pal)) {
                const ch = CHARSET[Object.keys(pal).length - 1];
                if (!ch) { throw new Error('palette overflow'); }
                pal[key] = ch;
            }
            row.push(pal[key]);
        }
        rows.push(row);
    }
    const palette = {};
    for (const k of Object.keys(pal)) { palette[pal[k]] = k === '.' ? null : k; }
    const bytes = PNG.px_to_png_bytes({ w: w, h: h, palette: palette, rows: rows });
    GLib.file_set_contents(path, new Uint8Array(bytes));
    print('wrote ' + path + ' (' + w + 'x' + h + ')');
}

const M = 12, GAP = 10;
const SHEET_W = M + 24 * 8 + M;
const SHEET_H = M + 24 * 8 + GAP + 24 * 2 + GAP + 24 + M;
const sheet = grassBg(SHEET_W, SHEET_H);
blit(sheet, KATANA, M, M, 8);
blit(sheet, KATANA, M, M + 24 * 8 + GAP, 2);
blit(sheet, KATANA, M, M + 24 * 8 + GAP + 24 * 2 + GAP, 1);
encodeSheet(sheet, GLib.build_filenamev([dir, '.sheet', 'katana.png']));

const emit = GLib.getenv('KATANA_EMIT');
if (emit) {
    const grid = KATANA;
    const keyOf = {};
    for (const k of Object.keys(COL)) { keyOf[COL[k]] = k; }
    const paletteLines = [];
    const rows = [];
    const used = {};
    for (let y = 0; y < H; y++) {
        let row = '';
        for (let x = 0; x < W; x++) {
            const c = grid[y][x];
            if (c === null) { row += '.'; continue; }
            const ch = keyOf[c];
            if (!ch) { throw new Error('color not in COL: ' + c); }
            if (!used[ch]) { used[ch] = true; paletteLines.push('  ' + ch + ' = ' + c); }
            row += ch;
        }
        rows.push(row);
    }
    const out = [
        '# katana.px — 24x24 diagonal katana, variant B (graphics-lab gen_katana.gjs, 2026-12-20).',
        '# Hovers above the ground like the arrows (baked ground shadow + per-frame',
        '# bob in the renderer); single un-rotated sprite, centered in the 32x32 cell.',
        'palette:',
        '  . = none',
        paletteLines.join('\n'),
        'rows:',
        rows.join('\n')
    ];
    const path = GLib.build_filenamev([rootDir, 'sprites-pixel', 'katana.px']);
    GLib.file_set_contents(path, out.join('\n') + '\n');
    print('emitted katana to ' + path);
}
print('done — preview sheet in graphics-lab/.sheet/katana.png');
