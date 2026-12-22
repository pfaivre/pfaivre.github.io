/* ange-gardien-render-grass.js — renderer module: the procedural ground
   bakers and their palettes — the M12 slice 5 fbm grass field (in-game
   board) and the M12 slice 12 perspective meadow (title screen). Pure
   functions + constants: the bakers paint into offscreen canvases owned by
   the composition code (build_grass_field / build_bg in
   ange-gardien-render-bg.js). Shared row-run emitter: emit_tone_row.
   Loaded after ange-gardien-render.js, in the same shared global scope,
   before ange-gardien-render-bg.js. Load-time side-effect free (no DOM
   access at load): the gjs tests load this file to unit-test the bakers. */

/* ---------- M12 slice 5 procedural grass field ----------
   The plain field is baked once per map into a board-sized offscreen canvas
   (build_grass_field, called from set_map) and blitted as ONE flat ground
   layer at the top of redraw_board; the autotile grass blobs paint only
   their rims toward walls/cut over it (grass-fill.px is transparent).
   Technique references (SPEC §9.3): Slynyrd Pixelblog « Top Down Tiles »
   parts 1-2, Stardew-style tileset guides, 80.lv « Building procedural 2D
   grass ». Base tones form large dithered patches driven by fBm value noise
   (aperiodic, multi-scale — The Book of Shaders §13, Inigo Quilez « fbm »);
   detail passes (speckle dots, clump shadows, blade dashes, tuft fans)
   follow the same patch noise. Constraints: deterministic per map seed
   (make_rng(seed ^ 0x6a55)); every mark stays inside the baked region;
   blade dashes stay sparse (5px grid) so they don't fight the M7
   checkerboard counting aid; dither probability capped at 0.75 so patch
   centers keep ≥25% base pixels; the per-pixel grain jitters one/two ladder
   steps (6% two + 12% one each way, 64% unchanged) along GRASS_LADDER.
   Only the procedural field uses the compressed ladder — authored sprites
   (.px fringe, decor) keep their original hex values; the grass rims share
   the field's dark tones via gen_grass.gjs TONES (M12 slice 9). Pure apart
   from the 2d-context calls. */

// The nine field greens, compressed toward the base green (new = BASE +
// 0.75 × (old − BASE)): lightened darks, darkened lights, nine distinct
// nuances. M12 slice 9 (owner request 2026-12-22, « lighten a bit the dark
// grass blobs » — the fbm shade patches): the four DARK tones compressed a
// further 0.85 toward BASE (new = BASE + 0.85 × (old − BASE), computed with
// Math.round per channel); the shade patches, clump-shadow dashes, dark
// speckle dots, dark blade dashes and dark grain steps all read from these.
// A x6/x4 headless probe compared k=1.00/0.85/0.70 (probe-grass.png);
// 0.85 picked as « a bit », 0.70 available if the owner wants more.
// NOTE: authored sprites (.px fringe, decor) keep their original hex
// values; the grass rims share the field's dark tones via gen_grass.gjs
// TONES (M12 slice 9). Only the procedural field palette is compressed.
var GRASS_BASE = '#5cb544', GRASS_SHADE = '#51a53c', GRASS_DEEP = '#438935',
    GRASS_SUN = '#6ec653', GRASS_HI = '#85d561';
// Midpoint nuances for the per-pixel noise grain, compressed like the rest.
var GRASS_DEEP2 = '#4a9739', GRASS_SHADE2 = '#56ad41',
    GRASS_BASE2 = '#65bd4c', GRASS_SUN2 = '#79ce5a';
// Dark->light ladder of all nine greens; the per-pixel noise grain jitters
// each pixel one or two steps along it (6% two + 12% one each way, 64% unchanged).
var GRASS_LADDER = [GRASS_DEEP, GRASS_DEEP2, GRASS_SHADE, GRASS_SHADE2, GRASS_BASE,
    GRASS_BASE2, GRASS_SUN, GRASS_SUN2, GRASS_HI];
var GRASS_INDEX = {};
GRASS_LADDER.forEach(function(t, i) { GRASS_INDEX[t] = i; });

// Integer hash -> [0,1): the stateless lattice randomness behind the value
// noise below (same mixing style as make_rng's mulberry32).
function grass_hash2(ix, iy, seed) {
    var h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Value noise: random values on a `cell`-px lattice, smoothstep-interpolated.
// Aperiodic — unlike a sum of sines it has no periodic wave-interference
// banding (The Book of Shaders §11, Inigo Quilez).
function grass_vnoise(x, y, cell, seed) {
    var fx = x / cell, fy = y / cell;
    var ix = Math.floor(fx), iy = Math.floor(fy);
    var tx = fx - ix, ty = fy - iy;
    var sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    var v00 = grass_hash2(ix, iy, seed), v10 = grass_hash2(ix + 1, iy, seed);
    var v01 = grass_hash2(ix, iy + 1, seed), v11 = grass_hash2(ix + 1, iy + 1, seed);
    var a = v00 + (v10 - v00) * sx, b = v01 + (v11 - v01) * sx;
    return a + (b - a) * sy;
}

// fBm: three octaves of value noise (lattice cells 96/48/24 px, gains
// 0.55/0.30/0.15) — organic detail at several scales (Book of Shaders §13).
function grass_fbm(x, y, seed) {
    return 0.55 * grass_vnoise(x, y, 96, seed)
         + 0.30 * grass_vnoise(x, y, 48, seed ^ 0x9e37)
         + 0.15 * grass_vnoise(x, y, 24, seed ^ 0x51ab);
}

// Emit one row of tones as equal-tone runs merged into single fillRects.
// toneAt(x) is called once per pixel x = 0..w-1, IN ORDER (the fixed-seed
// bakes depend on the rng call order) and returns the pixel's tone. Shared
// by the fbm field base and the meadow gradient base (thermos review
// 2026-12-22: the two row-run loops were near-duplicates).
function emit_tone_row(c, x0, y, w, toneAt) {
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

// Baker body: base tones + the four detail passes (fine speckle, clump
// shadows, blade dashes, tuft fans), all driven by sample(px, py) returning
// a patch value v (roughly [-1.2, 1.2]: negative = shade, positive = sun).
// The vertical blade dashes are SPREAD OUT (5px jittered grid, low density —
// accents, not a competing pattern) so they don't fight the M7 checkerboard
// counting aid. Equal-tone row runs are merged into single fillRects.
// Deterministic per rng; every mark stays inside the region.
function bake_grass_field_body(c, rng, x0, y0, w, h, sample) {
    var patchAt = sample;
    // Patch thresholds ±0.55 with the dither probability CAPPED at 0.75, so
    // even the strongest patch centers keep ≥25% base pixels mixed in (no
    // fully saturated blobs). EVERY pixel also gets a tonal jitter along
    // GRASS_LADDER from the stateless hash — a fine true-noise grain over
    // the whole field, coexisting with the speckle-dot pass below. The grain
    // jumps mixed one/two steps (6% two + 12% one each way, 64% unchanged):
    // mean |delta| 1.33 compressed steps keeps the noise amplitude while the
    // blobs stay soft.
    var noiseSeed = (rng() * 4294967296) | 0;
    function toneAt(px, py) {
        var v = patchAt(px, py);
        var q = rng();
        var tone = GRASS_BASE;
        if (v > 0.55) { tone = q < Math.min(0.75, (v - 0.55) * 1.6) ? GRASS_SUN : GRASS_BASE; }
        else if (v < -0.55) { tone = q < Math.min(0.75, (-v - 0.55) * 1.6) ? GRASS_SHADE : GRASS_BASE; }
        var h = grass_hash2(px, py, noiseSeed);
        var i = GRASS_INDEX[tone];
        var last = GRASS_LADDER.length - 1;
        if (h < 0.06) { return GRASS_LADDER[Math.max(0, i - 2)]; }   // 6% two steps darker
        if (h < 0.18) { return GRASS_LADDER[Math.max(0, i - 1)]; }  // 12% one step darker
        if (h > 0.94) { return GRASS_LADDER[Math.min(last, i + 2)]; } // 6% two steps lighter
        if (h > 0.82) { return GRASS_LADDER[Math.min(last, i + 1)]; } // 12% one step lighter
        return tone;                                                  // 64% unchanged
    }
    // base tones, row-major, equal-tone runs merged into one fillRect per run
    for (var y = 0; y < h; y++) {
        emit_tone_row(c, x0, y0 + y, w, function(px) { return toneAt(px, y); });
    }
    var gx, gy;
    // fine speckle: 1px dots on a jittered 2px grid — the finest grain
    for (gy = 0; gy < h; gy += 2) {
        for (gx = 0; gx < w; gx += 2) {
            if (rng() >= 0.10) { continue; }
            var sx = gx + ((rng() * 2) | 0);
            var sy = gy + ((rng() * 2) | 0);
            if (sx > w - 1 || sy > h - 1) { continue; }
            var vS = patchAt(sx, sy);
            c.fillStyle = vS > 0.35 ? GRASS_HI
                : (vS < -0.35 ? GRASS_DEEP : (rng() < 0.5 ? GRASS_SUN : GRASS_SHADE));
            c.fillRect(x0 + sx, y0 + sy, 1, 1);
        }
    }
    // clump shadows: sparse horizontal dark dashes (2-4px) on a jittered 7px
    // grid — small depressions, a different grain direction from the blades
    for (gy = 0; gy < h; gy += 7) {
        for (gx = 0; gx < w; gx += 7) {
            if (rng() >= 0.18) { continue; }
            var cx = gx + ((rng() * 7) | 0);
            var cy = gy + ((rng() * 7) | 0);
            var cw = 2 + ((rng() * 3) | 0);
            if (cx > w - cw || cy > h - 1) { continue; }
            c.fillStyle = patchAt(cx, cy) < -0.35 ? GRASS_DEEP : GRASS_SHADE;
            c.fillRect(x0 + cx, y0 + cy, cw, 1);
        }
    }
    // blade dashes on a 5px jittered grid, low density — bright blades in
    // sun patches, dark ones in shade pockets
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
                c.fillStyle = vB > 0.35 ? GRASS_HI : GRASS_SUN;
                c.fillRect(x0 + bx, y0 + by, 1, 2 + ((rng() * 2) | 0));
            } else if (r < light + dark) {
                c.fillStyle = GRASS_DEEP;
                c.fillRect(x0 + bx, y0 + by, 1, 1 + ((rng() * 2) | 0));
            }
        }
    }
    // tiny baked tuft fans: a 3px center blade flanked by two 2px side
    // blades, sparse on a jittered 11px grid — small lush accents that
    // complement the animated M12 decor tufts
    for (gy = 0; gy < h; gy += 11) {
        for (gx = 0; gx < w; gx += 11) {
            if (rng() >= 0.25) { continue; }
            var tx = gx + 1 + ((rng() * 9) | 0);
            var ty = gy + ((rng() * 11) | 0);
            if (tx > w - 2 || ty > h - 3) { continue; }
            c.fillStyle = patchAt(tx, ty) > 0.35 ? GRASS_HI : GRASS_SUN;
            c.fillRect(x0 + tx, y0 + ty, 1, 3);
            c.fillRect(x0 + tx - 1, y0 + ty + 1, 1, 2);
            c.fillRect(x0 + tx + 1, y0 + ty + 1, 1, 2);
        }
    }
}

// M12 slice 5 baker — fBm value noise: aperiodic, multi-scale organic
// patches. The fBm sum concentrates near 0.5 (bell distribution), so the
// mapping is widened (x3.5) to push enough area past the sun/shade thresholds.
function bake_grass_field(c, rng, x0, y0, w, h) {
    var seed = (rng() * 4294967296) | 0;
    bake_grass_field_body(c, rng, x0, y0, w, h, function(px, py) {
        var v = (grass_fbm(px, py, seed) - 0.5) * 3.5;
        return v < -1.2 ? -1.2 : (v > 1.2 ? 1.2 : v);
    });
}

/* ---------- M12 slice 12: the perspective title meadow ----------
   The title field is a PERSPECTIVE grass meadow — vertical blades that
   grow smaller toward the horizon (Slynyrd Pixelblog #62 « Landscape
   Backgrounds »: atmospheric perspective — the nearest plane is the most
   saturated with the strongest light/shadow contrast, each receding plane
   lighter, less saturated and hue-shifted toward the sky color; grass
   texture = single-pixel-wide short vertical streaks, consistent in
   clustering and scale: thick apparent blades nearest, 1-2 px clusters
   next, no individual blades at the farthest distance). Baked once into
   the menu bg (build_bg's title branch) with a FIXED seed (MEADOW_SEED);
   deterministic per rng, every mark inside the region, integer rects.
   The in-game board keeps the top-down fbm field (bake_grass_field).
   Revision history: SPEC devlog (slice 12 rev 2-5). */

// Atmospheric-perspective tones: the field greens mixed toward the horizon
// sky (#cfefff) with distance (per channel: round(a*(1-t) + b*t)).
var MEADOW_HAZE = '#9bd5ab';   // GRASS_BASE -> sky 0.55 (farthest ground)
var MEADOW_FAR = '#84c985';    // GRASS_BASE -> sky 0.35
var MEADOW_MID = '#71bf66';    // GRASS_BASE -> sky 0.18
var MEADOW_MID2 = '#68bb57';   // GRASS_BASE -> sky 0.10
var MEADOW_SPECK = '#b9e1c4';  // light speckle in the haze band
var MEADOW_HILL_A = '#8fc89e', MEADOW_HILL_B = '#99d5a6'; // hazed hills (0.45)
// The FIXED title-meadow seed (map-independent title, SPEC §7.6) — named
// here next to the meadow config instead of buried at the build_bg call
// site. The gjs tests pin the emitted palette with their own independent
// tone list (no production global maintained solely as a test pin).
var MEADOW_SEED = 0x51ab1e ^ 0x6a55;

// Base gradient ladder, FARTHEST first: the ground tone per depth — the
// field greens mixed toward the horizon sky with distance (atmospheric
// perspective, Slynyrd #62). Rows DITHER between adjacent ladder tones
// (per-pixel, equal-tone runs merged) so the field reads as one continuous
// receding plane instead of striped bands.
var MEADOW_LADDER = [MEADOW_HAZE, MEADOW_FAR, MEADOW_MID, MEADOW_MID2,
    GRASS_BASE, GRASS_SHADE];

// Blade scale zones, FARTHEST first (Slynyrd #62: consistency in clustering
// and scale — thick apparent blades nearest, 1-2 px clusters next, no
// individual blades at the farthest distance). Every zone carries the SAME
// fields (no heterogeneous shapes): frac = share of the meadow height;
// cell = clustering grid px; density = blade chance per cell; hMin/hMax =
// blade height range; tones = body tones; tip = sun-caught tip pixel
// (h >= 3, null = none); dark = ground-gap dash tone between clumps
// (null = none) with darkChance = its per-cell probability; thick/lean =
// near-zone extras (chance of a 2px-wide blade / tip lean, 0 = off).
// Density history (rev 3-4 densification): SPEC devlog, slice 12.
var MEADOW_BANDS = [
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

// One vertical blade: a 1px-wide streak rooted at blade.baseY (2 columns when
// blade.thick — the second shorter, reading as one thick blade), clamped
// inside the region; sun-caught tip pixel for h >= 3; optional 1px sideways
// lean of the top 2 px (near zones only).
// blade = {x, baseY, bh, tone, tip, thick, lean}; region = {x0, y0, w, h}.
function meadow_blade(c, rng, blade, region) {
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
            c.fillRect(cx, top + 2, 1, hh - 2);   // body below the lean
            tx = cx + blade.lean;
            if (tx < x0) { tx = x0; }
            if (tx >= x0 + w) { tx = x0 + w - 1; }
            c.fillRect(tx, top, 1, 2);            // the leaning tip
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
function bake_meadow_field(c, rng, x0, y0, w, h) {
    var i, x, y;
    var last = MEADOW_LADDER.length - 1;
    // 1. per-row dithered base gradient (equal-tone runs merged per row)
    for (y = 0; y < h; y++) {
        var pos = h > 1 ? (y / (h - 1)) * last : 0;
        var i0 = Math.min(last - 1, Math.floor(pos));
        var f = pos - i0;
        emit_tone_row(c, x0, y0 + y, w, function(px) {
            return MEADOW_LADDER[rng() < f ? i0 + 1 : i0];
        });
    }
    // 2. integer zone boundaries, farthest first
    var bounds = [y0], acc = 0;
    for (i = 0; i < MEADOW_BANDS.length; i++) {
        acc += MEADOW_BANDS[i].frac;
        bounds.push(y0 + Math.round(acc * h));
    }
    bounds[MEADOW_BANDS.length] = y0 + h;
    // 3. blades per zone — the region descriptor is shared by every blade
    var region = { x0: x0, y0: y0, w: w, h: h };
    for (i = 0; i < MEADOW_BANDS.length; i++) {
        var b = MEADOW_BANDS[i];
        var top = bounds[i], bot = bounds[i + 1];
        // dark ground-gap dashes first (near bands), blades overlay them
        if (b.dark) {
            for (y = top; y < bot; y += b.cell) {
                for (x = 0; x < w; x += b.cell) {
                    if (rng() >= b.darkChance) { continue; }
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
                if (rng() >= b.density) { continue; }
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
