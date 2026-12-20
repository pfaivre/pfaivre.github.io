// gen_toggle2.gjs — toggle/switch sprite source of truth (graphics lab).
// 24x24 wall-mounted-light-switch form: a flat plate with a VERTICAL fold —
// the WEST half lies flush to the ground (mid tone, thin dark south strip
// with a ground-contact row); the EAST half is raised (sticking outward) as
// a continuous staircase — shifted up on screen, lighter (tilted toward the
// top-left light), with a taller south strip and a transparent gap
// underneath (grass shows through under the lifted end). The crease column
// bridges the level change and reaches the ground (the fold axis is on the
// ground). Device palette (grey, beige/brown tint), light from the top-left.
// The kept design is variant « vertical fold, east end raised » of the
// round-2 drafts (larger, sharp corners per owner feedback); the unkept
// variants (horizontal fold, standing plate) have been removed. The game
// sprite is a single frame — stepping on the cell flips the walls (A17) and
// the renderer flips the sprite horizontally when activated.
//
// Run:  gjs ange-gardien/graphics-lab/gen_toggle2.gjs
//         (prints an ascii preview + runs the seal check)
// Emit: TOGGLE2_EMIT=1 gjs ange-gardien/graphics-lab/gen_toggle2.gjs
//       (writes sprites-pixel/toggle.px, then re-run tools/px_pack.js).
//       The emitted header keeps the historical variant name so the file
//       stays byte-identical to the adopted draft.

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

// Device family: grey with a slight beige/brown tint (same family as the
// round-2 mine disc, distinct from the lighter, mossier wall stone). Lightened
// in round-2 review to match the mine (« lighter colors »).
const P = {
    outline: '#4f4638', deep: '#6f6552', dark: '#8b816c',
    mid: '#a89d85', light: '#c2b69b', hi: '#dcd1b6',
};

const CHARS = {
    [P.outline]: 'o', [P.deep]: 'e', [P.dark]: 'd', [P.mid]: 'm', [P.light]: 'l', [P.hi]: 'h',
};

// The kept switch: flat plate, vertical fold, east end raised / west end
// flush. Larger plate, sharp corners (no chamfer). The east half is raised as
// a CONTINUOUS staircase: each column keeps the same height but is shifted up
// by lift(x), growing from 0 at the crease to 3 at the east edge — a tilted
// plane bending up from the flush half (rotation around the north-south fold
// axis keeps the north-south extent, so columns keep their height). Lighter
// (tilted toward the top-left light), narrower (foreshortened). The south
// strip follows the same staircase; the grass gap underneath grows toward the
// raised east edge.
function toggle() {
    const g = PD.newGrid(W, H);
    // west half — flush to the ground
    for (let y = 7; y <= 16; y++) {
        for (let x = 3; x <= 11; x++) {
            PD.set(g, x, y, y === 7 ? P.light : P.mid);
        }
    }
    for (let x = 3; x <= 11; x++) {
        PD.set(g, x, 17, P.dark);   // south strip (thickness, vertical face)
        PD.set(g, x, 18, P.deep);   // ground-contact row
    }
    // crease — the vertical fold line, down to the ground
    for (let y = 7; y <= 17; y++) { PD.set(g, 12, y, P.dark); }
    PD.set(g, 12, 18, P.deep);
    // east half — raised, sticking outward (continuous staircase)
    for (let x = 13; x <= 20; x++) {
        const lift = Math.round((x - 12) * 3 / 8);
        for (let y = 7 - lift; y <= 16 - lift; y++) {
            PD.set(g, x, y, y === 7 - lift ? P.hi : P.light);
        }
        PD.set(g, x, 17 - lift, P.dark);  // south strip, following the bend
        PD.set(g, x, 18 - lift, P.deep);  // underside lip / ground contact
    }
    // below each east column's strip, down to row 18, stays transparent:
    // grass shows through the gap under the lifted end (grows toward east).
    PD.outline(g, P.outline);
    return g;
}

/* ---------------- driver -------------------------------------------------- */

const g = toggle();
print('=== toggle — flat plate, vertical fold, east end raised / west end flush');
print(PD.ascii(g, CHARS));
const problems = PD.checkSeal(g, 'toggle', P.outline);
if (problems.length > 0) {
    for (const p of problems) { print('SEAL BREACH: ' + p); }
    throw new Error(problems.length + ' seal breach(es) — fix before showing');
}
print('seal: OK');

if (GLib.getenv('TOGGLE2_EMIT')) {
    // header kept byte-identical to the adopted draft (historical variant
    // name retained in the comment)
    const header = 'toggle.px — 24x24. Round-2 switch: flat plate with a vertical fold — west half flush to the ground, east half raised (sticking outward, grass gap underneath).\n' +
        '# Stepping on the cell flips every wall raised <-> lowered (A17); single frame, no state variants. Device palette (grey, beige/brown tint). Regenerate with graphics-lab/gen_toggle2.gjs (TOGGLE2_EMIT=toggle2-b).';
    GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', 'toggle.px']),
        PX.serialize_px(header, g.px));
    print('emitted toggle to sprites-pixel/toggle.px');
}
print('done');
