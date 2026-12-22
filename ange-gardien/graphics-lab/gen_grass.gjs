// gen_grass.gjs — grass autotile primitives source of truth (graphics lab).
//
// Grass is AUTOTILED (SPEC §9.2): 47 mask variants composed by
// tools/px_pack.js from primitives in sprites-pixel/autotile/grass-*.px
// (fill, n/e/s/w edges, oXX outer corners, iXX inner corners). Since M12
// slice 5 the fill is fully transparent — the plain field is the procedural
// bake_grass_field layer (render-grass.js) — so these primitives paint ONLY the
// rim toward walls.
//
// Style: a grass-like edge but darker, keeping the transparent parts, with a
// 1px halftone transition with the transparent part. This generator reuses
// the EXISTING primitive
// footprints (null vs painted) so the autotile composition and its tests stay
// structurally identical, and repaints the painted pixels:
//   - outermost row/col (the side facing the wall): solid darkest tone —
//     a clean line against the wall sprite's own outline;
//   - interior painted pixels: darker grass-like texture — column-coherent
//     tone streaks (vertical blades) among the dark end of the field's
//     GRASS_LADDER, with per-pixel grain;
//   - innermost row/col (the transition with the transparent part, where the
//     procedural field shows through): 1px halftone checkerboard — every
//     other pixel painted, so the edge dithers into the field.
// Tones are the dark end of the field's compressed ladder (render-grass.js
// GRASS_LADDER) so the rim blends with the procedural meadow. The generator
// is idempotent: null stays null, the halftone row keeps its parity, bboxes
// don't move — re-running rewrites identical content.
//
// Run:  gjs ange-gardien/graphics-lab/gen_grass.gjs
//         (prints ascii previews of n / onw / inw — writes nothing)
// Emit: GRASS_EMIT=1 gjs ange-gardien/graphics-lab/gen_grass.gjs
//       (writes the grass-* primitives into sprites-pixel/autotile/, then
//        re-run tools/px_pack.js to recompose the 47 tile-grass blobs)
//
// The pure generator core below (hash2, TONES, RULES, bbox, repaint) has no
// imports and no I/O at load, so the gjs test suite loads this file in a
// Function scope and pins the committed primitives against it (fixed-point +
// idempotency correspondence test in ange-gardien.test-autotile.js) — same
// loading pattern as gen_toudou.gjs / gen_coin_spin.gjs.

// deterministic hash -> [0,1)
function hash2(x, y, salt) {
    let h = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// dark end of the field's compressed GRASS_LADDER (render-grass.js), dark->light
// M12 slice 9 (owner request 2026-12-22): follows the field palette's dark end,
// compressed a further 0.85 toward GRASS_BASE — kept in sync by the autotile
// correspondence test (ange-gardien.test-autotile.js)
const TONES = ['#438935', '#4a9739', '#51a53c', '#56ad41'];
const OUTER = TONES[0];      // solid line against the wall
const HALFTONE = TONES[2];   // 1px checkerboard transition tone

// orientation rules per primitive suffix: outer = wall-facing edge (solid
// darkest), inner = transition edge with the transparent part (halftone).
// bbox edges are computed from the current footprint, so the rules stay
// stable across re-runs (the halftone row keeps painted pixels).
const RULES = {
    n:   { outer: (x, y, b) => y === b.minY,             inner: (x, y, b) => y === b.maxY },
    s:   { outer: (x, y, b) => y === b.maxY,             inner: (x, y, b) => y === b.minY },
    w:   { outer: (x, y, b) => x === b.minX,             inner: (x, y, b) => x === b.maxX },
    e:   { outer: (x, y, b) => x === b.maxX,             inner: (x, y, b) => x === b.minX },
    onw: { outer: (x, y, b) => y === b.minY || x === b.minX, inner: (x, y, b) => y === b.maxY || x === b.maxX },
    one: { outer: (x, y, b) => y === b.minY || x === b.maxX, inner: (x, y, b) => y === b.maxY || x === b.minX },
    ose: { outer: (x, y, b) => y === b.maxY || x === b.maxX, inner: (x, y, b) => y === b.minY || x === b.minX },
    osw: { outer: (x, y, b) => y === b.maxY || x === b.minX, inner: (x, y, b) => y === b.minY || x === b.maxX },
    // inner corners: no wall-facing outer edge (the cardinals are field) —
    // texture everywhere, halftone on the edges facing the cell interior
    inw: { outer: () => false, inner: (x, y, b) => y === b.maxY || x === b.maxX },
    ine: { outer: () => false, inner: (x, y, b) => y === b.maxY || x === b.minX },
    ise: { outer: () => false, inner: (x, y, b) => y === b.minY || x === b.minX },
    isw: { outer: () => false, inner: (x, y, b) => y === b.minY || x === b.maxX }
};

const NAMES = ['fill', 'n', 'e', 's', 'w', 'onw', 'one', 'ose', 'osw', 'inw', 'ine', 'ise', 'isw'];

function bbox(colors) {
    let minX = 32, maxX = -1, minY = 32, maxY = -1;
    for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
            if (colors[y][x] !== null) {
                if (x < minX) { minX = x; } if (x > maxX) { maxX = x; }
                if (y < minY) { minY = y; } if (y > maxY) { maxY = y; }
            }
        }
    }
    return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
}

// repaint one primitive footprint with the new style
function repaint(name, colors) {
    if (name === 'fill') { return colors.map(r => r.map(() => null)); } // field layer stays transparent
    const rule = RULES[name];
    const b = bbox(colors);
    const out = colors.map(r => r.slice());
    for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
            if (colors[y][x] === null) { continue; } // keeping the transparent parts
            if (rule.outer(x, y, b)) { out[y][x] = OUTER; continue; }
            if (rule.inner(x, y, b)) {
                // 1px halftone transition with the transparent part
                out[y][x] = ((x + y) % 2 === 0) ? HALFTONE : null;
                continue;
            }
            // grass-like texture: 1px-wide, ~3px-tall vertical blade dashes —
            // the tone is coherent within a (column, 3px segment) cell and
            // varies between segments, with a light per-pixel grain
            const seg = (y / 3) | 0;
            const hb = hash2(x, seg, 11);
            let ti = hb < 0.35 ? 0 : (hb < 0.65 ? 1 : (hb < 0.88 ? 2 : 3));
            const hp = hash2(x, y, 23);
            if (hp < 0.18 && ti > 0) { ti -= 1; }
            else if (hp > 0.90 && ti < TONES.length - 1) { ti += 1; }
            out[y][x] = TONES[ti];
        }
    }
    return out;
}

function ascii(colors) {
    const CH = {};
    TONES.forEach((t, i) => { CH[t] = '0123'[i]; });
    return colors.map(row => row.map(c => c === null ? '.' : (CH[c] || '?')).join('')).join('\n');
}

// ---- driver: direct execution only ----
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
    const autoDir = GLib.build_filenamev([rootDir, 'sprites-pixel', 'autotile']);
    const EMIT = !!GLib.getenv('GRASS_EMIT');
    for (const name of NAMES) {
        const path = GLib.build_filenamev([autoDir, 'grass-' + name + '.px']);
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok) { throw new Error('cannot read ' + path); }
        const px = PX.parse_px('grass-' + name + '.px', byteArray.toString(bytes));
        const colors = PX.px_colors(px);
        const out = repaint(name, colors);
        if (['n', 'onw', 'inw'].indexOf(name) >= 0) {
            print('--- grass-' + name + '.px (0-3 dark->light, + halftone, . transparent)');
            print(ascii(out));
        }
        if (EMIT) {
            const header = 'grass-' + name + '.px — GENERATED by graphics-lab/gen_grass.gjs: ' +
                'grass-like darker edge, transparent parts kept, 1px halftone transition — do not edit by hand, re-run the generator';
            GLib.file_set_contents(path, PX.serialize_px(header, out));
            print('emitted ' + path);
        }
    }
    if (!EMIT) { print('(preview only — GRASS_EMIT=1 to write the primitives, then re-run tools/px_pack.js)'); }
}

// Direct execution only (same guard pattern as gen_toudou.gjs /
// gen_coin_spin.gjs): when the test suite loads this file in a Function
// scope, programInvocationName is the test runner's path, so main() stays
// dormant and only the pure core is evaluated.
if (typeof imports !== 'undefined' && imports.system.programInvocationName.endsWith('gen_grass.gjs')) { main(); }
