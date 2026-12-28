import { rand_int } from '../core/engine.mjs';



const GRASS_BASE = '#5cb544', GRASS_SHADE = '#51a53c', GRASS_DEEP = '#438935',
    GRASS_SUN = '#6ec653', GRASS_HI = '#85d561';
const GRASS_DEEP2 = '#4a9739', GRASS_SHADE2 = '#56ad41',
    GRASS_BASE2 = '#65bd4c', GRASS_SUN2 = '#79ce5a';
const GRASS_LADDER = [GRASS_DEEP, GRASS_DEEP2, GRASS_SHADE, GRASS_SHADE2, GRASS_BASE,
    GRASS_BASE2, GRASS_SUN, GRASS_SUN2, GRASS_HI];
const GRASS_INDEX = {};
GRASS_LADDER.forEach(function(t, i) { GRASS_INDEX[t] = i; });

export function grass_hash2(ix, iy, seed) {
    var h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function grass_vnoise(x, y, cell, seed) {
    var fx = x / cell, fy = y / cell;
    var ix = Math.floor(fx), iy = Math.floor(fy);
    var tx = fx - ix, ty = fy - iy;
    var sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    var v00 = grass_hash2(ix, iy, seed), v10 = grass_hash2(ix + 1, iy, seed);
    var v01 = grass_hash2(ix, iy + 1, seed), v11 = grass_hash2(ix + 1, iy + 1, seed);
    var a = v00 + (v10 - v00) * sx, b = v01 + (v11 - v01) * sx;
    return a + (b - a) * sy;
}

export function grass_fbm(x, y, seed) {
    return 0.55 * grass_vnoise(x, y, 96, seed)
         + 0.30 * grass_vnoise(x, y, 48, seed ^ 0x9e37)
         + 0.15 * grass_vnoise(x, y, 24, seed ^ 0x51ab);
}

export function emit_tone_row(c, x0, y, w, toneAt) {
    if (w <= 0) { return; }
    var runX = 0, runCol = toneAt(0);
    for (var x = 1; x <= w; x++) {
        var col = x < w ? toneAt(x) : null;
        if (col !== runCol) {
            c.fillStyle = runCol;
            c.fillRect(x0 + runX, y, x - runX, 1);
            runCol = col; runX = x;
        }
    }
}

// The default palette is the meadow: the module constants below. Theme
// palettes (themes.mjs) carry the same shape — every named role plus the
// ladder and its tone->position index.
const DEFAULT_GRASS_PALETTE = { base: GRASS_BASE, shade: GRASS_SHADE,
    deep: GRASS_DEEP, sun: GRASS_SUN, hi: GRASS_HI, deep2: GRASS_DEEP2,
    shade2: GRASS_SHADE2, base2: GRASS_BASE2, sun2: GRASS_SUN2,
    ladder: GRASS_LADDER, index: GRASS_INDEX };

export function bake_grass_field_body(c, rng, x0, y0, w, h, sample, palette) {
    if (!palette) { palette = DEFAULT_GRASS_PALETTE; }
    var patchAt = sample;
    var noiseSeed = (rng() * 4294967296) | 0;
    function toneAt(px, py) {
        var v = patchAt(px, py);
        var q = rng();
        var tone = palette.base;
        if (v > 0.55) { tone = q < Math.min(0.75, (v - 0.55) * 1.6) ? palette.sun : palette.base; }
        else if (v < -0.55) { tone = q < Math.min(0.75, (-v - 0.55) * 1.6) ? palette.shade : palette.base; }
        var h = grass_hash2(px, py, noiseSeed);
        var i = palette.index[tone];
        var last = palette.ladder.length - 1;
        if (h < 0.06) { return palette.ladder[Math.max(0, i - 2)]; }
        if (h < 0.18) { return palette.ladder[Math.max(0, i - 1)]; }
        if (h > 0.94) { return palette.ladder[Math.min(last, i + 2)]; }
        if (h > 0.82) { return palette.ladder[Math.min(last, i + 1)]; }
        return tone;
    }
    for (var y = 0; y < h; y++) {
        emit_tone_row(c, x0, y0 + y, w, function(px) { return toneAt(px, y); });
    }
    var gx, gy;
    for (gy = 0; gy < h; gy += 2) {
        for (gx = 0; gx < w; gx += 2) {
            if (rng() >= 0.10) { continue; }
            var sx = gx + ((rng() * 2) | 0);
            var sy = gy + ((rng() * 2) | 0);
            if (sx > w - 1 || sy > h - 1) { continue; }
            var vS = patchAt(sx, sy);
            c.fillStyle = vS > 0.35 ? palette.hi
                : (vS < -0.35 ? palette.deep : (rng() < 0.5 ? palette.sun : palette.shade));
            c.fillRect(x0 + sx, y0 + sy, 1, 1);
        }
    }
    for (gy = 0; gy < h; gy += 7) {
        for (gx = 0; gx < w; gx += 7) {
            if (rng() >= 0.18) { continue; }
            var cx = gx + ((rng() * 7) | 0);
            var cy = gy + ((rng() * 7) | 0);
            var cw = 2 + ((rng() * 3) | 0);
            if (cx > w - cw || cy > h - 1) { continue; }
            c.fillStyle = patchAt(cx, cy) < -0.35 ? palette.deep : palette.shade;
            c.fillRect(x0 + cx, y0 + cy, cw, 1);
        }
    }
    for (gy = 0; gy < h; gy += 5) {
        for (gx = 0; gx < w; gx += 5) {
            var vB = patchAt(gx, gy);
            var bx = gx + ((rng() * 5) | 0);
            var by = gy + ((rng() * 5) | 0);
            if (bx > w - 1 || by > h - 3) { continue; }
            var light = 0.14 + 0.22 * Math.max(0, vB);
            var dark = 0.05 + 0.16 * Math.max(0, -vB);
            var r = rng();
            if (r < light) {
                c.fillStyle = vB > 0.35 ? palette.hi : palette.sun;
                c.fillRect(x0 + bx, y0 + by, 1, 2 + ((rng() * 2) | 0));
            } else if (r < light + dark) {
                c.fillStyle = palette.deep;
                c.fillRect(x0 + bx, y0 + by, 1, 1 + ((rng() * 2) | 0));
            }
        }
    }
    for (gy = 0; gy < h; gy += 11) {
        for (gx = 0; gx < w; gx += 11) {
            if (rng() >= 0.25) { continue; }
            var tx = gx + 1 + ((rng() * 9) | 0);
            var ty = gy + ((rng() * 11) | 0);
            if (tx > w - 2 || ty > h - 3) { continue; }
            c.fillStyle = patchAt(tx, ty) > 0.35 ? palette.hi : palette.sun;
            c.fillRect(x0 + tx, y0 + ty, 1, 3);
            c.fillRect(x0 + tx - 1, y0 + ty + 1, 1, 2);
            c.fillRect(x0 + tx + 1, y0 + ty + 1, 1, 2);
        }
    }
}

export function bake_grass_field(c, rng, x0, y0, w, h, palette) {
    var seed = (rng() * 4294967296) | 0;
    bake_grass_field_body(c, rng, x0, y0, w, h, function(px, py) {
        var v = (grass_fbm(px, py, seed) - 0.5) * 3.5;
        return v < -1.2 ? -1.2 : (v > 1.2 ? 1.2 : v);
    }, palette);
}


const MEADOW_HAZE = '#9bd5ab';
const MEADOW_FAR = '#84c985';
const MEADOW_MID = '#71bf66';
const MEADOW_MID2 = '#68bb57';
const MEADOW_SPECK = '#b9e1c4';
const MEADOW_HILL_A = '#8fc89e', MEADOW_HILL_B = '#99d5a6';
const MEADOW_SEED = 0x51ab1e ^ 0x6a55;

const MEADOW_LADDER = [MEADOW_HAZE, MEADOW_FAR, MEADOW_MID, MEADOW_MID2,
    GRASS_BASE, GRASS_SHADE];

const MEADOW_BANDS = [
    { frac: 0.09, cell: 2, density: 0.70, hMin: 1, hMax: 1,
      tones: [MEADOW_FAR, MEADOW_SPECK], tip: null, dark: null, darkChance: 0, thick: 0, lean: 0 },
    { frac: 0.14, cell: 3, density: 0.90, hMin: 1, hMax: 3,
      tones: [MEADOW_MID, MEADOW_HAZE, MEADOW_MID2], tip: null, dark: null, darkChance: 0, thick: 0, lean: 0 },
    { frac: 0.18, cell: 3, density: 0.95, hMin: 5, hMax: 7,
      tones: [MEADOW_MID2, GRASS_BASE, GRASS_BASE2], tip: GRASS_SUN2, dark: null, darkChance: 0, thick: 0, lean: 0 },
    { frac: 0.25, cell: 3, density: 0.97, hMin: 7, hMax: 10,
      tones: [GRASS_BASE2, GRASS_SUN, GRASS_BASE], tip: GRASS_HI, dark: GRASS_SHADE,
      darkChance: 0.25, thick: 0.15, lean: 0.20 },
    { frac: 0.34, cell: 4, density: 0.97, hMin: 8, hMax: 14,
      tones: [GRASS_BASE, GRASS_SUN, GRASS_SUN2], tip: GRASS_HI, dark: GRASS_DEEP,
      darkChance: 0.25, thick: 0.30, lean: 0.35 }
];

export function meadow_blade(c, rng, blade, region) {
    var x0 = region.x0, y0 = region.y0, w = region.w, h = region.h;
    var cols = blade.thick ? 2 : 1;
    for (var k = 0; k < cols; k++) {
        var cx = blade.x + k;
        if (cx < x0 || cx >= x0 + w) { continue; }
        var chh = k === 0 ? blade.bh : Math.max(1, blade.bh - 1 - rand_int(rng, 2));
        var top = blade.baseY - chh + 1;
        if (top < y0) { top = y0; }
        var hh = blade.baseY - top + 1;
        if (hh <= 0) { continue; }
        var tx = cx;
        if (blade.lean && k === 0 && hh >= 4) {
            c.fillStyle = blade.tone;
            c.fillRect(cx, top + 2, 1, hh - 2);
            tx = cx + blade.lean;
            if (tx < x0) { tx = x0; }
            if (tx >= x0 + w) { tx = x0 + w - 1; }
            c.fillRect(tx, top, 1, 2);
        } else {
            c.fillStyle = blade.tone;
            c.fillRect(cx, top, 1, hh);
        }
        if (blade.tip && hh >= 3) { c.fillStyle = blade.tip; c.fillRect(tx, top, 1, 1); }
    }
}

// The perspective meadow baker: a per-row dithered base gradient along
// MEADOW_LADDER (continuous atmospheric perspective — no striped bands),
// then blades per depth zone on the zone's jittered clustering grid — dark
// ground-gap dashes first in the near zones so the blades overlay them.
// Blade heights scale with depth (small toward the horizon, tall at the
// bottom); deterministic per rng, every mark inside the region.
// `density` (default 1) is the window-drag mitigation (background.mjs): the
// base dither samples every `step` px and the blade/dash gates scale by
// `density` — at 1 the bake stays byte-identical (golden-pinned).
export function bake_meadow_field(c, rng, x0, y0, w, h, density) {
    if (!density) { density = 1; }
    var step = density >= 1 ? 1 : Math.max(2, Math.round(1 / density));
    var i, x, y;
    var last = MEADOW_LADDER.length - 1;
    for (y = 0; y < h; y++) {
        var pos = h > 1 ? (y / (h - 1)) * last : 0;
        var i0 = Math.min(last - 1, Math.floor(pos));
        var f = pos - i0;
        var sx = -1, scol = MEADOW_LADDER[0];
        emit_tone_row(c, x0, y0 + y, w, function(px) {
            var sp = Math.floor(px / step) * step;
            if (sp !== sx) {
                sx = sp;
                scol = MEADOW_LADDER[rng() < f ? i0 + 1 : i0];
            }
            return scol;
        });
    }
    var bounds = [y0], acc = 0;
    for (i = 0; i < MEADOW_BANDS.length; i++) {
        acc += MEADOW_BANDS[i].frac;
        bounds.push(y0 + Math.round(acc * h));
    }
    bounds[MEADOW_BANDS.length] = y0 + h;
    var region = { x0: x0, y0: y0, w: w, h: h };
    for (i = 0; i < MEADOW_BANDS.length; i++) {
        var b = MEADOW_BANDS[i];
        var top = bounds[i], bot = bounds[i + 1];
        if (b.dark) {
            for (y = top; y < bot; y += b.cell) {
                for (x = 0; x < w; x += b.cell) {
                    if (rng() >= b.darkChance * density) { continue; }
                    var dx = x0 + x + rand_int(rng, b.cell);
                    if (dx >= x0 + w) { dx = x0 + w - 1; }
                    var dy2 = y + rand_int(rng, b.cell);
                    if (dy2 >= y0 + h) { continue; }
                    var dw = 1 + rand_int(rng, 3);
                    if (dx + dw > x0 + w) { dw = x0 + w - dx; }
                    c.fillStyle = b.dark;
                    c.fillRect(dx, dy2, dw, 1);
                }
            }
        }
        for (y = top; y < bot; y += b.cell) {
            for (x = 0; x < w; x += b.cell) {
                if (rng() >= b.density * density) { continue; }
                var bx = x0 + x + rand_int(rng, b.cell);
                var baseY = y + rand_int(rng, b.cell);
                if (baseY >= y0 + h) { continue; }
                var bh = b.hMin + rand_int(rng, b.hMax - b.hMin + 1);
                var tone = b.tones[rand_int(rng, b.tones.length)];
                var thick = b.thick ? rng() < b.thick : false;
                var lean = (b.lean && bh >= 4 && rng() < b.lean) ? (rng() < 0.5 ? -1 : 1) : 0;
                meadow_blade(c, rng, { x: bx, baseY: baseY, bh: bh, tone: tone,
                    tip: b.tip, thick: thick, lean: lean }, region);
            }
        }
    }
}

export {
    GRASS_BASE, GRASS_SHADE, GRASS_DEEP, GRASS_SUN, GRASS_HI,
    GRASS_DEEP2, GRASS_SHADE2, GRASS_BASE2, GRASS_SUN2,
    GRASS_LADDER, GRASS_INDEX, DEFAULT_GRASS_PALETTE,
    MEADOW_HAZE, MEADOW_FAR, MEADOW_MID, MEADOW_MID2, MEADOW_SPECK,
    MEADOW_HILL_A, MEADOW_HILL_B, MEADOW_SEED,
    MEADOW_LADDER, MEADOW_BANDS
};
