
var GEN_SHARED = (typeof GEN_SHARED !== 'undefined') ? GEN_SHARED : (function() {
    if (typeof imports === 'undefined') {
        throw new Error('gen_shared.js must be loaded before gen_coin_spin.gjs');
    }
    const GLib = imports.gi.GLib;
    const byteArray = imports.byteArray;
    const dir = GLib.path_get_dirname(imports.system.programInvocationName);
    const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'gen_shared.js']));
    if (!ok) { throw new Error('cannot read gen_shared.js'); }
    return new Function(byteArray.toString(bytes) + '\n;return GEN_SHARED;')();
})();

const rowsToGrid = GEN_SHARED.rowsToGrid;
const mirrorX = GEN_SHARED.mirrorX;
const checkSeal = GEN_SHARED.checkSeal;
const ascii = GEN_SHARED.ascii;

const W = 16, H = 16;

const COMMON = { o: '#7a5a18', r: '#f0b429', w: '#ffffff' };
const TIERS = {
    1: { c: '#2e9e4f', C: '#7ed491' },
    2: { c: '#3b7dd8', C: '#9cc3f5' },
    3: { c: '#d84b3b', C: '#f5a09a' }
};

const F2_ROWS = [
    '................',
    '........o.......',
    '......ooroo.....',
    '.....orrrro.....',
    '....orccccro....',
    '...orccwCccro...',
    '...orcwCCccro...',
    '...orcCCCccro...',
    '..orccCCCCccro..',
    '...orcCCCccro...',
    '...orcwCCccro...',
    '...orccwCccro...',
    '....orccccro....',
    '.....orrrro.....',
    '......ooroo.....',
    '........o.......'
];

const F3_ROWS = [
    '................',
    '.......oo.......',
    '.......oo.......',
    '......orco......',
    '......owco......',
    '......owco......',
    '......orco......',
    '......orco......',
    '......orco......',
    '......orco......',
    '......owco......',
    '......owco......',
    '......orco......',
    '......orco......',
    '.......oo.......',
    '.......oo.......'
];

function spinFrames(tier, f1Grid) {
    const palette = Object.assign({}, COMMON, TIERS[tier]);
    const f2 = rowsToGrid(F2_ROWS, palette);
    const f3 = rowsToGrid(F3_ROWS, palette);
    return { f1: f1Grid, f2: f2, f3: f3, f4: mirrorX(f2), palette: palette };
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

    const emit = !!GLib.getenv('COIN_SPIN_EMIT');
    let failures = 0;

    const ZOOM = 6, M = 12, GAP = 8;
    const CELL = W * ZOOM;
    const SHEET_W = M + 4 * CELL + 3 * GAP + M;
    const STRIP_Y0 = M + 3 * CELL + 2 * GAP + GAP;
    const SHEET_H = STRIP_Y0 + 3 * (H + 4) + M;
    const sheet = GEN_SHARED.grassBg(SHEET_W, SHEET_H);

    for (const tier of [1, 2, 3]) {
        const [okCoin, coinBytes] = GLib.file_get_contents(
            GLib.build_filenamev([rootDir, 'sprites-pixel', 'coin-' + tier + '.px']));
        if (!okCoin) { throw new Error('cannot read coin-' + tier + '.px'); }
        const f1px = PX.parse_px('coin-' + tier, byteArray.toString(coinBytes));
        const frames = spinFrames(tier, PX.px_colors(f1px));
        const names = ['f1', 'f2', 'f3', 'f4'];
        const grids = [frames.f1, frames.f2, frames.f3, frames.f4];
        for (let i = 0; i < 4; i++) {
            const label = 'coin-' + tier + ' ' + names[i];
            print('=== ' + label);
            print(ascii(grids[i], frames.palette));
            if (i > 0) {
                const problems = checkSeal(grids[i], label, COMMON.o);
                if (problems.length > 0) {
                    failures += problems.length;
                    for (const p of problems) { print('SEAL BREACH: ' + p); }
                } else {
                    print('seal: OK');
                }
            }
            print('');
            GEN_SHARED.blit(sheet, grids[i], M + i * (CELL + GAP), M + (tier - 1) * (CELL + GAP), ZOOM);
        }
        for (let i = 0; i < 4; i++) {
            GEN_SHARED.blit(sheet, grids[i], M + i * (W + 4), STRIP_Y0 + (tier - 1) * (H + 4), 1);
        }
        if (emit) {
            for (let i = 1; i < 4; i++) {
                const name = 'coin-' + tier + '-f' + (i + 1);
                const header = name + '.px — 16x16. M11b coin spin frame ' + (i + 1) + '/4'
                    + ' (graphics lab, gen_coin_spin.gjs, COIN_SPIN_EMIT=1).\n'
                    + '# Cycle: f1 full face (coin-' + tier + '.px) -> f2 3/4 view -> f3 edge-on -> f4 mirror of f2.\n'
                    + '# Tier palette matches coin-' + tier + '.px; geometry shared across tiers.';
                GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', name + '.px']),
                    PX.serialize_px(header, grids[i]));
                print('emitted ' + name + '.px — re-run tools/px_pack.js');
            }
        }
    }
    GEN_SHARED.encodeSheet(sheet, GLib.build_filenamev([dir, '.sheet', 'coin-spin.png']), GLib, PNG);
    if (failures > 0) {
        throw new Error(failures + ' seal breach(es) — fix before showing');
    }
    print('done');
}

if (typeof imports !== 'undefined' && imports.system.programInvocationName.endsWith('gen_coin_spin.gjs')) { main(); }
