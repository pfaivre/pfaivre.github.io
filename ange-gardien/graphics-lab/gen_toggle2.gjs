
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

const P = {
    outline: '#4f4638', deep: '#6f6552', dark: '#8b816c',
    mid: '#a89d85', light: '#c2b69b', hi: '#dcd1b6',
};

const CHARS = {
    [P.outline]: 'o', [P.deep]: 'e', [P.dark]: 'd', [P.mid]: 'm', [P.light]: 'l', [P.hi]: 'h',
};

function toggle() {
    const g = PD.newGrid(W, H);
    for (let y = 7; y <= 16; y++) {
        for (let x = 3; x <= 11; x++) {
            PD.set(g, x, y, y === 7 ? P.light : P.mid);
        }
    }
    for (let x = 3; x <= 11; x++) {
        PD.set(g, x, 17, P.dark);
        PD.set(g, x, 18, P.deep);
    }
    for (let y = 7; y <= 17; y++) { PD.set(g, 12, y, P.dark); }
    PD.set(g, 12, 18, P.deep);
    for (let x = 13; x <= 20; x++) {
        const lift = Math.round((x - 12) * 3 / 8);
        for (let y = 7 - lift; y <= 16 - lift; y++) {
            PD.set(g, x, y, y === 7 - lift ? P.hi : P.light);
        }
        PD.set(g, x, 17 - lift, P.dark);
        PD.set(g, x, 18 - lift, P.deep);
    }
    PD.outline(g, P.outline);
    return g;
}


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
    const header = 'toggle.px — 24x24. Round-2 switch: flat plate with a vertical fold — west half flush to the ground, east half raised (sticking outward, grass gap underneath).\n' +
        '# Stepping on the cell flips every wall raised <-> lowered (A17); single frame, no state variants. Device palette (grey, beige/brown tint). Regenerate with graphics-lab/gen_toggle2.gjs (TOGGLE2_EMIT=toggle2-b).';
    GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', 'toggle.px']),
        PX.serialize_px(header, g.px));
    print('emitted toggle to sprites-pixel/toggle.px');
}
print('done');
