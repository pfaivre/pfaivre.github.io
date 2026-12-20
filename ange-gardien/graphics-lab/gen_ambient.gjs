// gen_ambient.gjs — M12 ambient sprite frames (graphics lab, SPEC §9.3 deferred
// ambient frames — owner decisions 2026-12-21: tufts/flowers 2-frame sway on
// the grass cells ONLY (owner revision 2026-12-21: no island-fringe placement),
// cloud 2-frame billow, sun 2-frame ray shimmer; tuft sway extended to 4
// frames, owner request 2026-12-21). Five families; the tuft/flower/sun
// frames are DERIVED from the committed M7 f1 .px grids (passed in), while
// the CLOUD family is fully PROCEDURAL (owner request 2026-12-21, web
// research) — the generator is its authoring source of truth:
//
// 1. tuft sway (16x16, 4 frames) — f2 = f1 with the upper blade rows sheared
//    1px right (full right lean); f3 = the same rows sheared 1px LEFT (full
//    left lean); f4 = only the tip rows sheared 1px right (progressive
//    entry). Shear ranges derive from the content top. ANIMS plays
//    [f1, f4, f2, f3]: neutral -> tips right -> full right -> full left ->
//    loop, a gust that leans in progressively and whips back through center.
// 2. flower sway (16x16, pink + white petal variants) — f2 = f1 with the
//    head + upper stem rows (3..10) sheared 1px right (the stem bends).
// 3. cloud billow (24x12 / 20x10) — PROCEDURALLY GENERATED (owner request
//    2026-12-21, after web research): the consensus pixel-art technique is a
//    UNION OF OVERLAPPING CIRCLES cut flat at the bottom, with banded shading
//    (white top, shadow bottom) and an ordered-dither boundary row. Both f1
//    and the billow f2 are rasterized here from circle parameters (f2 grows
//    the top bumps by 1px), so the generator is the authoring source of truth
//    for the whole family — no more derived-from-M7 frames for clouds.
// 4. sun shimmer (16x16) — f2 = f1 with the four detached orthogonal ray
//    tips blinked out and four diagonal tips lit instead (body untouched).
//
// All five families are outline-less M7 sprites (every silhouette edge pixel
// touches transparency by design) — NO seal check, like the sparkle family.
//
// Run:  gjs ange-gardien/graphics-lab/gen_ambient.gjs
// Out:  graphics-lab/.sheet/ambient.png (all families, 6x zoom + true size)
//
// Emit: AMBIENT_EMIT=1 gjs ange-gardien/graphics-lab/gen_ambient.gjs
//       (writes the -f2 .px files, then re-run tools/px_pack.js)
//
// The drawing code below is PURE (no imports, no I/O at load), same module
// pattern as gen_fx.gjs; main() only runs on direct execution. Shared helpers
// come from gen_shared.js (loaded below on direct execution; the gjs test
// suite concatenates it before this file).

// Dual-mode load of the shared helpers (same pattern as gen_fx.gjs).
var GEN_SHARED = (typeof GEN_SHARED !== 'undefined') ? GEN_SHARED : (function() {
    if (typeof imports === 'undefined') {
        throw new Error('gen_shared.js must be loaded before gen_ambient.gjs');
    }
    const GLib = imports.gi.GLib;
    const byteArray = imports.byteArray;
    const dir = GLib.path_get_dirname(imports.system.programInvocationName);
    const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'gen_shared.js']));
    if (!ok) { throw new Error('cannot read gen_shared.js'); }
    return new Function(byteArray.toString(bytes) + '\n;return GEN_SHARED;')();
})();

const ascii = GEN_SHARED.ascii;

// Shear rows y0..y1 (inclusive) 1px to the right; other rows untouched.
// Throws when the dropped last column of a sheared row is not empty (content
// would be lost) — layout bugs must fail loudly, not silently crop.
function shearRight(grid, y0, y1) {
    const w = grid[0].length;
    return grid.map(function(row, y) {
        if (y < y0 || y > y1) { return row.slice(); }
        if (row[w - 1] !== null) {
            throw new Error('shearRight would crop content at row ' + y);
        }
        return [null].concat(row.slice(0, w - 1));
    });
}

// Mirror of shearRight: rows y0..y1 shift 1px LEFT (first column dropped,
// must be empty).
function shearLeft(grid, y0, y1) {
    const w = grid[0].length;
    return grid.map(function(row, y) {
        if (y < y0 || y > y1) { return row.slice(); }
        if (row[0] !== null) {
            throw new Error('shearLeft would crop content at row ' + y);
        }
        return row.slice(1).concat([null]);
    });
}

// Set one pixel, requiring it to be empty (a billow/tip only grows into
// transparency — never paints over existing art).
function growPix(grid, x, y, color, what) {
    if (grid[y][x] !== null) {
        throw new Error(what + ': (' + x + ',' + y + ') is not empty');
    }
    grid[y][x] = color;
}

// Blink one pixel out, requiring it to carry the expected color (the shimmer
// only removes known ray tips — never random art).
function blinkPix(grid, x, y, color, what) {
    if (grid[y][x] !== color) {
        throw new Error(what + ': (' + x + ',' + y + ') is not ' + color);
    }
    grid[y][x] = null;
}

// tuft sway (4 frames): f2 full right lean, f3 full left lean, f4 tips-only
// right lean — the progressive entry of the gust cycle [f1, f4, f2, f3] in
// ANIMS. The shear ranges are DERIVED from the grid's content top (upper 60%
// of the blade height for the full lean, upper 40% for the tips) so the sway
// follows the blade geometry when the tuft is re-drawn (e.g. shortened —
// owner request 2026-12-21) instead of relying on hardcoded row numbers.
function tuftSwayFrames(tuftGrid) {
    let top = 0;
    while (top < tuftGrid.length &&
           tuftGrid[top].every(function(c) { return c === null; })) { top++; }
    const h = tuftGrid.length - top; // content rows (base row included)
    const full = top + Math.max(1, Math.round(h * 0.6)) - 1;
    const tips = top + Math.max(1, Math.round(h * 0.4)) - 1;
    return {
        f2: shearRight(tuftGrid, top, full),
        f3: shearLeft(tuftGrid, top, full),
        f4: shearRight(tuftGrid, top, tips)
    };
}

// flower sway: head + upper stem rows 3..10 lean 1px right; the lower stem,
// leaf and roots (rows 11..15) stay — the stem reads as bending.
function flowerSwayFrame(flowerGrid) {
    return shearRight(flowerGrid, 3, 10);
}

/* ---------- procedural clouds (owner request 2026-12-21, web research) ----------
   Technique (consensus across pixel-art tutorials): a cumulus cloud is the
   UNION of overlapping circles cut flat at a baseline. Shading (revisited
   2026-12-21 after a second research pass, owner request): light from the
   UPPER LEFT — pixels low and/or right within ANY containing circle fall
   into shadow (so every bump casts shadow under itself, not just the base),
   with a hue-shifted tone ramp (white -> pale blue -> deeper pale blue) and
   checkerboard dithering at the tone transitions. The base row takes the
   deepest tone. The billow frame re-rasterizes the same circles with the top
   lobes grown 1px. Since the 2026-12-21 decision (clarified same day) the four frames are
   four distinct clouds, each keeping one fixed sprite while drifting (no
   in-game frame anim); the generator remains their authoring source of truth. */
const CLOUD_TONES = {
    lit: '#ffffff',    // upper-left lit faces
    shadow: '#d8ecfa', // under-bump / lower-right shadow (= the M7 shadow)
    deep: '#b9dcf5'    // base row + deep under-bump cores
};

// Shade one opaque pixel. Light from the UPPER LEFT (web research, owner
// request 2026-12-21): a smooth global gradient (vertical + rightward within
// the whole cloud) plus an under-bump boost — pixels low within any
// containing circle get extra shadow, so every lobe darkens under itself.
// One dithered transition band between lit and shadow; the base row takes
// the deepest tone. Kept deliberately calm: at 24x12 a multi-band ramp
// reads as noise, not volume.
function shadeCloudPixel(x, y, circles, baseline, bounds) {
    if (y === baseline) { return CLOUD_TONES.deep; }
    const yn = (y - bounds.top) / (baseline - bounds.top);
    const xn = (x - bounds.left) / (bounds.right - bounds.left);
    let vLocal = 0;
    for (const c of circles) {
        const dx = x - c[0], dy = y - c[1];
        if (dx * dx + dy * dy > c[2] * c[2]) { continue; }
        const v = (dy + 0.35 * dx) / c[2];
        if (v > vLocal) { vLocal = v; }
    }
    const t = 1.1 * yn + 0.35 * xn - 0.5 + 0.3 * Math.max(0, vLocal);
    if (t >= 0.62) {
        return (y === baseline - 1 && (x + y) % 2 === 0) ? CLOUD_TONES.deep : CLOUD_TONES.shadow;
    }
    if (t >= 0.42) { return ((x + y) % 2 === 0) ? CLOUD_TONES.shadow : CLOUD_TONES.lit; }
    return CLOUD_TONES.lit;
}

// Rasterize a cloud: union of [cx, cy, r] circles, flat cut at `baseline`
// (content rows 0..baseline; rows below stay empty). Two passes: the mask
// first (its bounds feed the global light gradient), then the shading.
function rasterCloud(w, h, circles, baseline) {
    const mask = Array.from({ length: h }, function() { return new Array(w).fill(false); });
    let top = h, left = w, right = -1;
    for (let y = 0; y <= baseline; y++) {
        for (let x = 0; x < w; x++) {
            for (const c of circles) {
                const dx = x - c[0], dy = y - c[1];
                if (dx * dx + dy * dy <= c[2] * c[2]) {
                    mask[y][x] = true;
                    if (y < top) { top = y; }
                    if (x < left) { left = x; }
                    if (x > right) { right = x; }
                    break;
                }
            }
        }
    }
    const bounds = { top: top, left: left, right: right };
    const g = Array.from({ length: h }, function() { return new Array(w).fill(null); });
    for (let y = 0; y <= baseline; y++) {
        for (let x = 0; x < w; x++) {
            if (mask[y][x]) { g[y][x] = shadeCloudPixel(x, y, circles, baseline, bounds); }
        }
    }
    return g;
}

// Circle parameters per cloud variant: [body circles..., top bumps...].
// The bumps list is separate so the billow frame can grow ONLY the bumps.
// Body circles sit low (near the baseline) so the flat cut stays wide;
// bumps overlap the body and each other so the silhouette has no 1px holes.
// big cloud 24x12, baseline row 10; small cloud 20x10, baseline row 8.
const CLOUD_BIG = {
    w: 24, h: 12, baseline: 10,
    body: [[12, 9.5, 5], [6.5, 9.5, 3.5], [17.5, 9.5, 3.5]],
    bumps: [[7, 6, 2.5], [12, 4, 2.5], [15, 6, 2.5], [19, 8.5, 2]]
};
const CLOUD_SMALL = {
    w: 20, h: 10, baseline: 8,
    body: [[10, 7.5, 4], [5.5, 7.5, 3], [14.5, 7.5, 3]],
    bumps: [[6, 5.5, 2], [10, 3.5, 2], [13, 5.5, 2], [16, 6.5, 2]]
};

// f1 = body + bumps as authored; f2 (billow) = same body, bumps grown 1px.
function cloudFrames(def) {
    const all = def.body.concat(def.bumps);
    const grown = def.body.concat(def.bumps.map(function(b) {
        return [b[0], b[1], b[2] + 1];
    }));
    return {
        f1: rasterCloud(def.w, def.h, all, def.baseline),
        f2: rasterCloud(def.w, def.h, grown, def.baseline)
    };
}

/* Silhouette hygiene checks for procedural clouds (iterated against these
   while tuning the circle parameters — they fail loudly, like seal breaches):
   1. SUPPORT: every opaque pixel above the baseline must have an opaque pixel
      directly BELOW it — no ledges, brims or floating drips (the old M7
      cloud-1 had a stray floating pixel under its shadow row).
   2. NO ISOLATED PIXELS: an opaque pixel needs an opaque horizontal neighbour
      — no 1px antennas at lobe apexes and no 1px notches. */
function cloudProblems(grid, baseline, name) {
    const problems = [];
    const h = grid.length, w = grid[0].length;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (grid[y][x] === null) { continue; }
            if (y < baseline && (y + 1 >= h || grid[y + 1][x] === null)) {
                problems.push(name + ': unsupported pixel at (' + x + ',' + y + ')');
            }
            const left = x > 0 && grid[y][x - 1] !== null;
            const right = x < w - 1 && grid[y][x + 1] !== null;
            if (!left && !right) {
                problems.push(name + ': isolated pixel at (' + x + ',' + y + ')');
            }
        }
    }
    return problems;
}

// sun shimmer: the four detached orthogonal ray tips — N (8,0), W (0,8),
// E (15,8), S (8,15) — blink out while four diagonal tips — (2,2), (13,2),
// (2,13), (13,13) — light up. Body and attached ray stubs untouched, so the
// two frames share their core and only the far rays twinkle.
function sunShimmerFrame(sunGrid, ray) {
    const g = sunGrid.map(function(row) { return row.slice(); });
    for (const t of [[8, 0], [0, 8], [15, 8], [8, 15]]) {
        blinkPix(g, t[0], t[1], ray, 'sun shimmer tip');
    }
    for (const t of [[2, 2], [13, 2], [2, 13], [13, 13]]) {
        growPix(g, t[0], t[1], ray, 'sun shimmer tip');
    }
    return g;
}

/* ---------- the frame manifest (same contract as gen_fx.gjs) ----------
   ONE list drives the contact sheet, the emission and the gjs correspondence
   test. Entry fields: name / grid / row / chars / desc / long / seal / emit
   (emit: false -> a declared ORIGINAL authored in M7, referenced by ANIMS,
   shown on the sheet for context, NOT emitted or pixel-compared here).
   All families are outline-less -> seal: null everywhere. */
function ambientManifest(tuftGrid, flower1Grid, flower2Grid, sunGrid) {
    const SUN_RAY = '#ffd94d'; // = sun.px palette entry 'h'
    const tuft = tuftSwayFrames(tuftGrid);
    const big = cloudFrames(CLOUD_BIG);
    const small = cloudFrames(CLOUD_SMALL);
    const ROW_TUFT = 'tuft sway 4 frames (f1 = M7 tuft.px / f4 tips right / f2 full right / f3 full left)';
    const ROW_FLOWER = 'flower sway (f1 = M7 flower-*.px / f2 head leans right)';
    const ROW_CLOUD = 'clouds x4, fixed sprite each, drifting (procedural: circle union, flat bottom, upper-left light + dithered shadow)';
    const ROW_SUN = 'sun shimmer (f1 = M7 sun.px / f2 diagonal tips)';
    return [
        { name: 'tuft', grid: tuftGrid, row: ROW_TUFT, emit: false, alias: true },
        { name: 'tuft-f2', grid: tuft.f2, row: ROW_TUFT,
          desc: 'tuft sway frame 2/4 (full right lean, upper blade rows sheared right)',
          long: 'Derived from the committed tuft.px (upper 60% of the blade rows sheared 1px right; bases stay — ranges derive from the content top).\n# Outline-less M7 sprite — no seal check. Cycle in ANIMS: [tuft, tuft-f4, tuft-f2, tuft-f3].',
          seal: null },
        { name: 'tuft-f3', grid: tuft.f3, row: ROW_TUFT,
          desc: 'tuft sway frame 3/4 (full left lean, upper blade rows sheared left)',
          long: 'Derived from the committed tuft.px (upper 60% of the blade rows sheared 1px left; bases stay).\n# Outline-less M7 sprite — no seal check.',
          seal: null },
        { name: 'tuft-f4', grid: tuft.f4, row: ROW_TUFT,
          desc: 'tuft sway frame 4/4 (tips-only right lean, upper blade rows sheared right)',
          long: 'Derived from the committed tuft.px (upper 40% of the blade rows sheared 1px right only — the progressive entry of the gust).\n# Outline-less M7 sprite — no seal check.',
          seal: null },
        { name: 'flower-1', grid: flower1Grid, row: ROW_FLOWER, emit: false, alias: true },
        { name: 'flower-1-f2', grid: flowerSwayFrame(flower1Grid), row: ROW_FLOWER,
          desc: 'pink flower sway frame 2/2 (head + upper stem sheared 1px right)',
          long: 'Derived from the committed flower-1.px (rows 3..10 sheared 1px right; lower stem stays).\n# Outline-less M7 sprite — no seal check. f1 aliases flower-1.px in ANIMS.',
          seal: null },
        { name: 'flower-2', grid: flower2Grid, row: ROW_FLOWER, emit: false, alias: true },
        { name: 'flower-2-f2', grid: flowerSwayFrame(flower2Grid), row: ROW_FLOWER,
          desc: 'white flower sway frame 2/2 (head + upper stem sheared 1px right)',
          long: 'Derived from the committed flower-2.px (rows 3..10 sheared 1px right; lower stem stays).\n# Outline-less M7 sprite — no seal check. f1 aliases flower-2.px in ANIMS.',
          seal: null },
        { name: 'cloud-1', grid: big.f1, row: ROW_CLOUD, baseline: CLOUD_BIG.baseline, static: true,
          desc: 'big cloud, fixed sprite 1/4 (procedural circle union, flat bottom)',
          long: 'PROCEDURAL (owner requests 2026-12-21, web research): union of overlapping circles cut flat at the baseline; shading = upper-left light, shadow under each bump + lower-right, dithered transition, deep base row. Authoring source of truth: gen_ambient.gjs (CLOUD_BIG).\n# In-game each cloud KEEPS this sprite (no frame anim) while drifting (owner decision 2026-12-21, clarified: one cloud per sprite — CLOUD_SPRITES in render-bg.js); referenced by the correspondence test through that list.\n# Outline-less floating sprite — no seal check.',
          seal: null },
        { name: 'cloud-1-f2', grid: big.f2, row: ROW_CLOUD, baseline: CLOUD_BIG.baseline, static: true,
          desc: 'big cloud, fixed sprite 2/4 (top lobes grown 1px — a puffier cloud)',
          long: 'Same circle parameters as cloud-1 with the top lobes grown 1px (re-rasterized, never derived pixel-by-pixel) — kept as its own drifting cloud (fixed sprite) since the 2026-12-21 decision.\n# Outline-less floating sprite — no seal check.',
          seal: null },
        { name: 'cloud-2', grid: small.f1, row: ROW_CLOUD, baseline: CLOUD_SMALL.baseline, static: true,
          desc: 'small cloud, fixed sprite 3/4 (procedural circle union, flat bottom)',
          long: 'PROCEDURAL (owner requests 2026-12-21, web research): union of overlapping circles cut flat at the baseline; shading = upper-left light, shadow under each bump + lower-right, dithered transition, deep base row. Authoring source of truth: gen_ambient.gjs (CLOUD_SMALL).\n# In-game each cloud KEEPS this sprite while drifting (owner decision 2026-12-21, clarified); referenced by the correspondence test through CLOUD_SPRITES.\n# Outline-less floating sprite — no seal check.',
          seal: null },
        { name: 'cloud-2-f2', grid: small.f2, row: ROW_CLOUD, baseline: CLOUD_SMALL.baseline, static: true,
          desc: 'small cloud, fixed sprite 4/4 (top lobes grown 1px — a puffier cloud)',
          long: 'Same circle parameters as cloud-2 with the top lobes grown 1px (re-rasterized, never derived pixel-by-pixel) — kept as its own drifting cloud (fixed sprite) since the 2026-12-21 decision.\n# Outline-less floating sprite — no seal check.',
          seal: null },
        { name: 'sun', grid: sunGrid, row: ROW_SUN, emit: false, alias: true },
        { name: 'sun-f2', grid: sunShimmerFrame(sunGrid, SUN_RAY), row: ROW_SUN,
          desc: 'sun ray shimmer frame 2/2 (orthogonal tips out, diagonal tips lit)',
          long: 'Derived from the committed sun.px (detached N/W/E/S ray tips blinked out; diagonal tips at (2,2)/(13,2)/(2,13)/(13,13) lit; body untouched).\n# Outline-less M7 sprite — no seal check. f1 aliases sun.px in ANIMS.',
          seal: null }
    ];
}

function main() {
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
    const PNG = loadLib(GLib.build_filenamev([rootDir, 'tools', 'png_lib.js']), 'PX_PNG_LIB');

    function readPx(name) {
        const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', name + '.px']));
        if (!ok) { throw new Error('cannot read ' + name + '.px'); }
        return PX.px_colors(PX.parse_px(name, byteArray.toString(bytes)));
    }

    const emit = !!GLib.getenv('AMBIENT_EMIT');
    const manifest = ambientManifest(
        readPx('tuft'), readPx('flower-1'), readPx('flower-2'), readPx('sun'));

    // group the manifest into contact-sheet rows, in manifest order
    const rows = [];
    for (const e of manifest) {
        let row = rows.find(function(r) { return r.label === e.row; });
        if (!row) { row = { label: e.row, entries: [] }; rows.push(row); }
        row.entries.push(e);
    }
    // ASCII char maps: derived PER ENTRY (the two flower variants carry
    // different palettes — a row-shared map would print the second one '?').
    // f1/f2 pairs share their colors, so their chars still match.
    for (const row of rows) {
        for (const e of row.entries) {
            if (!e.chars) { e.chars = GEN_SHARED.autoPalette(e.grid); }
        }
    }

    /* ---------- print (no seal checks: all families are outline-less) ---------- */
    for (const row of rows) {
        print('=== ' + row.label);
        for (const e of row.entries) {
            print(ascii(e.grid, e.chars));
            print('');
        }
    }

    /* ---------- cloud silhouette hygiene (support + no isolated pixels) ---------- */
    let failures = 0;
    for (const e of manifest) {
        if (e.baseline === undefined) { continue; }
        const problems = cloudProblems(e.grid, e.baseline, e.name);
        if (problems.length > 0) {
            failures += problems.length;
            for (const p of problems) { print('CLOUD BREACH: ' + p); }
        } else {
            print(e.name + ' silhouette: OK');
        }
    }
    // Thermos review 2026-12-21: fail BEFORE writing anything — the old code
    // wrote the contact sheet and the .px sources first and threw only at the
    // end, so a bad tuning pass overwrote committed sprite sources and then
    // failed, leaving invalid output behind
    if (failures > 0) {
        throw new Error(failures + ' cloud silhouette breach(es) — fix the circle parameters before showing');
    }

    /* ---------- contact sheet (layout computed up front, blit bounds-checked,
       true-size strip wrapped — same discipline as gen_fx.gjs) ---------- */
    const ZOOM = 6, M = 12, GAP = 8, CELL = 24 * ZOOM; // 144: widest frame (24px)
    const SHEET_W = M + 4 * CELL + 3 * GAP + M; // 624: four zoomed columns
    const ops = [];
    let y = M;
    for (const row of rows) {
        let x = M;
        for (const e of row.entries) {
            ops.push({ grid: e.grid, x: x, y: y, scale: ZOOM });
            x += CELL + GAP;
        }
        y += (row.entries[0].grid.length === 24 ? CELL : 16 * ZOOM) + GAP;
    }
    let tx = M, ty = y;
    for (const row of rows) {
        for (const e of row.entries) {
            const w = e.grid[0].length;
            if (tx + w > SHEET_W - M) { tx = M; ty += 24 + 4; }
            ops.push({ grid: e.grid, x: tx, y: ty, scale: 1 });
            tx += w + 4;
        }
        tx += 8;
    }
    const SHEET_H = ty + 24 + M;
    const sheet = GEN_SHARED.grassBg(SHEET_W, SHEET_H);
    for (const op of ops) { GEN_SHARED.blit(sheet, op.grid, op.x, op.y, op.scale); }
    GEN_SHARED.encodeSheet(sheet, GLib.build_filenamev([dir, '.sheet', 'ambient.png']), GLib, PNG);

    /* ---------- emit (manifest-driven; dimensions derived from the grid) ---------- */
    if (emit) {
        for (const e of manifest) {
            if (e.emit === false) { continue; }
            const dim = e.grid[0].length + 'x' + e.grid.length;
            const header = e.name + '.px — ' + dim + '. M12 ambient ' + e.desc
                + ' (graphics lab, gen_ambient.gjs, AMBIENT_EMIT=1).'
                + (e.long ? '\n# ' + e.long : '');
            GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', e.name + '.px']),
                PX.serialize_px(header, e.grid));
            print('emitted ' + e.name + '.px — re-run tools/px_pack.js');
        }
    }
    print('done');
}

// Direct execution only (same guard pattern as gen_fx.gjs).
if (imports.system.programInvocationName.endsWith('gen_ambient.gjs')) { main(); }
