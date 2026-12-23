
var GEN_SHARED = (typeof GEN_SHARED !== 'undefined') ? GEN_SHARED : (function() {
    if (typeof imports === 'undefined') {
        throw new Error('gen_shared.js must be loaded before gen_fx.gjs');
    }
    const GLib = imports.gi.GLib;
    const byteArray = imports.byteArray;
    const dir = GLib.path_get_dirname(imports.system.programInvocationName);
    const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'gen_shared.js']));
    if (!ok) { throw new Error('cannot read gen_shared.js'); }
    return new Function(byteArray.toString(bytes) + '\n;return GEN_SHARED;')();
})();

const rowsToGrid = GEN_SHARED.rowsToGrid;
const repalette = GEN_SHARED.repalette;
const mirrorGrid = GEN_SHARED.mirrorX;
const checkSeal = GEN_SHARED.checkSeal;
const outlineWrap = GEN_SHARED.outlineWrap;
const ascii = GEN_SHARED.ascii;

const STAR_PAL = { a: '#f7941e', b: '#ffd94d', c: '#fff3c4' };
const GOLD = { a: '#e8a812', b: '#ffd166', c: '#fff3c4' };
const STAR_TO_GOLD = { '#f7941e': '#e8a812', '#ffd94d': '#ffd166', '#fff3c4': '#fff3c4' };
const CARROT_OUTLINE = '#3f2d20';

const SMALL_ROWS = [
    '................',
    '................',
    '................',
    '................',
    '.......aa.......',
    '.......bb.......',
    '.......bb.......',
    '....abbccbba....',
    '....abbccbba....',
    '.......bb.......',
    '.......bb.......',
    '.......aa.......',
    '................',
    '................',
    '................',
    '................'
];
const X_ROWS = [
    '................',
    '.a............a.',
    '..b..........b..',
    '...b........b...',
    '....b......b....',
    '.....b....b.....',
    '......b..b......',
    '.......cc.......',
    '.......cc.......',
    '......b..b......',
    '.....b....b.....',
    '....b......b....',
    '...b........b...',
    '..b..........b..',
    '.a............a.',
    '................'
];
const FADE_ROWS = [
    '................',
    '................',
    '.......bb.......',
    '................',
    '...b........b...',
    '................',
    '......c..c......',
    '.......cc.......',
    '.......cc.......',
    '......c..c......',
    '................',
    '...b........b...',
    '................',
    '.......bb.......',
    '................',
    '................'
];

// Pixel circle around (7.5, 7.5) — symmetric by construction (the distance
// test is invariant under x -> 15-x). Stamped only on null cells so the ring
// stays behind the star; dotted = every third pixel (dissipating ring).
function stampRing(grid, r, color, dotted) {
    for (let y = 0; y < grid.length; y++) {
        for (let x = 0; x < grid[0].length; x++) {
            if (grid[y][x] !== null) { continue; }
            const dx = x - 7.5, dy = y - 7.5;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (Math.abs(d - r) < 0.5 && (!dotted || (x + y) % 3 === 0)) {
                grid[y][x] = color;
            }
        }
    }
}

function sparkleFrames() {
    return {
        f1: rowsToGrid(SMALL_ROWS, STAR_PAL),
        f3: rowsToGrid(X_ROWS, STAR_PAL),
        f4: rowsToGrid(FADE_ROWS, STAR_PAL)
    };
}

// veg-burst family: same phases in gold + expanding ring; f2 re-palettes the
// committed star.px grid (passed in) so the geometry is never duplicated.
// Ring radii stay <= 6: at r7 the pixel circle degrades to a rounded square
// on a 16px grid.
function vegBurstFrames(starGrid) {
    const f1 = rowsToGrid(SMALL_ROWS, GOLD);
    stampRing(f1, 4, GOLD.a, false);
    const f2 = repalette(starGrid, STAR_TO_GOLD);
    stampRing(f2, 5, GOLD.a, false);
    const f3 = rowsToGrid(X_ROWS, GOLD);
    stampRing(f3, 6, GOLD.a, false);
    const f4 = rowsToGrid(FADE_ROWS, GOLD);
    stampRing(f4, 6, GOLD.a, true);
    return { f1: f1, f2: f2, f3: f3, f4: f4 };
}

function shiftUp(grid, n) {
    const h = grid.length, w = grid[0].length;
    const out = [];
    for (let y = 0; y < h; y++) {
        out.push(y + n < h ? grid[y + n].slice() : new Array(w).fill(null));
    }
    return out;
}

function stampSpecks(grid, specks, color) {
    for (const s of specks) {
        if (grid[s[1]] && grid[s[1]][s[0]] === null) { grid[s[1]][s[0]] = color; }
    }
}

function carrotPopFrames(carrotGrid) {
    const f2 = shiftUp(carrotGrid, 3);
    stampSpecks(f2, [[8, 17], [10, 18], [13, 17], [15, 18], [11, 19], [9, 19]], CARROT_OUTLINE);
    const f3 = shiftUp(carrotGrid, 5);
    stampSpecks(f3, [[7, 15], [9, 16], [11, 15], [13, 16], [15, 15], [8, 17], [12, 17], [14, 18], [10, 18], [11, 19]], CARROT_OUTLINE);
    return { f2: f2, f3: f3 };
}


const SLASH = { w: '#ffffff', b: '#dfe6ee', s: '#aebfd0' };
function slashFrames() {
    function crescent(band, leadingHalfOnly, dotted) {
        const g = [];
        for (let y = 0; y < 24; y++) {
            const row = [];
            for (let x = 0; x < 24; x++) {
                const dO = Math.hypot(x - 11.5, y - 11.5);
                const dI = Math.hypot(x - 8.5, y - 14.5);
                let c = null;
                if (dO <= 9 && dO >= 9 - band && dI > 7.5) {
                    if (leadingHalfOnly && (x - y) < 0) { c = null; }
                    else if (dotted && (x + y) % 2 === 0) { c = null; }
                    else { c = dotted ? SLASH.s : (dO >= 8 ? SLASH.b : SLASH.w); }
                }
                row.push(c);
            }
            g.push(row);
        }
        return g;
    }
    return { f1: crescent(2, true, false), f2: crescent(2.5, false, false), f3: crescent(2.5, false, true) };
}

// Explosion: f1 small bright flash, f2 big spiky fireball (radial bands with
// 8 narrow spikes via |cos(4*angle)|), f3 dissipating smoke (deterministic
// hash dots, grays + occasional ember). Mine-burst palette.
const BOOM = { core: '#fff3c4', yellow: '#ffd166', orange: '#f7941e', red: '#ff5a4e',
    smoke1: '#a89d85', smoke2: '#8b816c' };
const BOOM_CHARS = { c: BOOM.core, y: BOOM.yellow, o: BOOM.orange, r: BOOM.red, s: BOOM.smoke1, S: BOOM.smoke2 };
function boomFrames() {
    function fireball(rBase, rSpike, coreR, yellowR) {
        const g = [];
        for (let y = 0; y < 24; y++) {
            const row = [];
            for (let x = 0; x < 24; x++) {
                const dx = x - 11.5, dy = y - 11.5;
                const d = Math.hypot(dx, dy);
                const spike = Math.pow(Math.abs(Math.cos(4 * Math.atan2(dy, dx))), 6);
                const rEdge = rBase + rSpike * spike;
                let c = null;
                if (d <= rEdge) {
                    if (d <= coreR) { c = BOOM.core; }
                    else if (d <= yellowR) { c = BOOM.yellow; }
                    else if (d <= rEdge - 1.2) { c = BOOM.orange; }
                    else { c = BOOM.red; }
                }
                row.push(c);
            }
            g.push(row);
        }
        return g;
    }
    function smoke() {
        const g = [];
        for (let y = 0; y < 24; y++) {
            const row = [];
            for (let x = 0; x < 24; x++) {
                const d = Math.hypot(x - 11.5, y - 11.5);
                let c = null;
                if (d >= 1.5 && d <= 9.5 && ((x * 7 + y * 13) % 5) < 2) {
                    c = ((x + y) % 7 === 0) ? BOOM.red : (d > 6.5 ? BOOM.smoke2 : BOOM.smoke1);
                }
                row.push(c);
            }
            g.push(row);
        }
        return g;
    }
    return { f1: fireball(1.5, 3.5, 0.8, 1.8), f2: fireball(5.5, 4, 2.5, 4), f3: smoke() };
}


const TOGGLE_OUTLINE = '#4f4638';
const TOGGLE_CHARS = { a: '#4f4638', b: '#dcd1b6', c: '#c2b69b', d: '#8b816c', e: '#a89d85', f: '#6f6552' };
function toggleThrowFrames(toggleGrid) {
    const f2 = toggleGrid.map(function(row) { return row.slice(); });
    for (const y of [3, 4, 5]) { f2[y] = new Array(24).fill(null); }
    outlineWrap(f2, TOGGLE_OUTLINE);
    return { f2: f2, f3: mirrorGrid(toggleGrid) };
}


const ARROW_PAL = { o: '#5b4636', h: '#fff3c4', a: '#ffd166', A: '#f0b429', d: '#d99a1f' };
const ARROW_OUTLINE = '#5b4636';
const ARROW_SMALL_ROWS = [
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '...........oo...........',
    '..........ohao..........',
    '.........ohaaAo.........',
    '........ohaaaAAo........',
    '........oaaaAAAo........',
    '.......oaaaaAAAAo.......',
    '.......oooaaAdooo.......',
    '.........oaaAdo.........',
    '.........oaaAdo.........',
    '.........oaaAdo.........',
    '.........oaaAdo.........',
    '.........oooooo.........',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................'
];
function arrowSmallFrame() {
    return rowsToGrid(ARROW_SMALL_ROWS, ARROW_PAL);
}

// Two frames of scattered confetti pieces in the win-burst party palette;
// f2 tumbles every piece (orientation swapped + 1px drift). Deterministic
// coarse-grid scatter, outline-less floating FX. 24x24.
const CONFETTI_COLORS = ['#ffd166', '#ff9fb8', '#9cc3f5', '#7ed491', '#c3a6ff'];
const CONFETTI_CHARS = { a: '#ffd166', b: '#ff9fb8', c: '#9cc3f5', d: '#7ed491', e: '#c3a6ff' };
function confettiFrames() {
    function blank() {
        return Array.from({ length: 24 }, function() { return new Array(24).fill(null); });
    }
    function stamp(g, x, y, w, h, color) {
        for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) {
                if (y + dy < 24 && x + dx < 24) { g[y + dy][x + dx] = color; }
            }
        }
    }
    function build(tumble) {
        const g = blank();
        for (let gy = 0; gy < 6; gy++) {
            for (let gx = 0; gx < 6; gx++) {
                const h = (gx * 7 + gy * 13 + 3) % 7;
                if (h === 0) { continue; }
                const x = 1 + gx * 4 + (h % 2);
                const y = 1 + gy * 4 + ((h >> 1) % 2);
                const color = CONFETTI_COLORS[(gx + gy * 2 + h) % CONFETTI_COLORS.length];
                const horiz = ((gx + gy) % 2 === 0) !== tumble;
                const drift = tumble ? 1 : 0;
                if (horiz) { stamp(g, x + drift, y, 3, 2, color); }
                else { stamp(g, x, y + drift, 2, 3, color); }
            }
        }
        return g;
    }
    return { f1: build(false), f2: build(true) };
}

function fxManifest(starGrid, carrotGrid, toggleGrid, arrowGrid) {
    const sparkle = sparkleFrames();
    const veg = vegBurstFrames(starGrid);
    const pop = carrotPopFrames(carrotGrid);
    const slash = slashFrames();
    const boom = boomFrames();
    const tthrow = toggleThrowFrames(toggleGrid);
    const arrowSmall = arrowSmallFrame();
    const confetti = confettiFrames();
    const ROW_SPARKLE = 'sparkle (f1 small / f2 = star.px / f3 X / f4 fade)';
    const ROW_VEG = 'veg-burst (gold + ring r4/r5/r6/r6-dotted)';
    const ROW_CARROT = 'carrot-pop (f1 = carrot.px / f2 / f3)';
    const ROW_SLASH = 'slash (f1 leading half / f2 full crescent / f3 fading)';
    const ROW_BOOM = 'boom (f1 flash / f2 fireball / f3 smoke)';
    const ROW_TOGGLE = 'toggle-throw (f1 = toggle.px / f2 mid / f3 thrown)';
    const ROW_ARROW = 'arrow-small vs arrow.px (pop-in / shrink share it)';
    const ROW_CONFETTI = 'confetti (f1 / f2 tumbled)';
    return [
        { name: 'sparkle', grid: sparkle.f1, row: ROW_SPARKLE, chars: STAR_PAL,
          desc: 'sparkle burst frame 1/4 (small star)',
          long: 'Cycle: f1 small -> f2 full (aliases the existing star.px) -> f3 X-twinkle -> f4 dissipating dots.\n# Outline-less floating particle (same convention as star.px) — no seal check.',
          seal: null },
        { name: 'star', grid: starGrid, row: ROW_SPARKLE, chars: STAR_PAL, emit: false, alias: true },
        { name: 'sparkle-f3', grid: sparkle.f3, row: ROW_SPARKLE, chars: STAR_PAL,
          desc: 'sparkle burst frame 3/4 (X-twinkle)', seal: null },
        { name: 'sparkle-f4', grid: sparkle.f4, row: ROW_SPARKLE, chars: STAR_PAL,
          desc: 'sparkle burst frame 4/4 (dissipating dots)', seal: null },
        { name: 'veg-burst', grid: veg.f1, row: ROW_VEG, chars: GOLD,
          desc: 'vegetable golden burst frame 1/4 (small + ring r4)',
          long: 'Same 4 phases as the sparkle family in a gold palette + an expanding ring (r4/r5/r6, last dotted).\n# Outline-less floating particle — no seal check.',
          seal: null },
        { name: 'veg-burst-f2', grid: veg.f2, row: ROW_VEG, chars: GOLD,
          desc: 'vegetable golden burst frame 2/4 (full + ring r5)', seal: null },
        { name: 'veg-burst-f3', grid: veg.f3, row: ROW_VEG, chars: GOLD,
          desc: 'vegetable golden burst frame 3/4 (X + ring r6)', seal: null },
        { name: 'veg-burst-f4', grid: veg.f4, row: ROW_VEG, chars: GOLD,
          desc: 'vegetable golden burst frame 4/4 (fade + dotted ring r6)', seal: null },
        { name: 'carrot', grid: carrotGrid, row: ROW_CARROT, emit: false, alias: true },
        { name: 'carrot-pop-f2', grid: pop.f2, row: ROW_CARROT,
          desc: 'carrot pickup pop frame 2/3 (shifted up 3px + soil specks)',
          long: 'Derived from carrot.px (rigid shift up + soil specks at the base); f1 aliases carrot.px in ANIMS.\n# Seal-checked (outline #3f2d20).',
          seal: CARROT_OUTLINE },
        { name: 'carrot-pop-f3', grid: pop.f3, row: ROW_CARROT,
          desc: 'carrot pickup pop frame 3/3 (shifted up 5px + soil specks)',
          seal: CARROT_OUTLINE },
        { name: 'slash', grid: slash.f1, row: ROW_SLASH, chars: SLASH,
          desc: 'katana slash arc frame 1/3 (leading half)',
          long: 'Cycle: f1 leading half -> f2 full crescent -> f3 fading (dotted, dim steel).\n# Crescent bulges top-right (the swing leading edge), horns bottom-left; katana steel palette.\n# Outline-less floating FX — no seal check.',
          seal: null },
        { name: 'slash-f2', grid: slash.f2, row: ROW_SLASH, chars: SLASH,
          desc: 'katana slash arc frame 2/3 (full crescent)', seal: null },
        { name: 'slash-f3', grid: slash.f3, row: ROW_SLASH, chars: SLASH,
          desc: 'katana slash arc frame 3/3 (fading)', seal: null },
        { name: 'boom', grid: boom.f1, row: ROW_BOOM, chars: BOOM_CHARS,
          desc: 'mine explosion frame 1/3 (flash)',
          long: 'Cycle: f1 flash -> f2 spiky fireball -> f3 dissipating smoke. Mine-burst palette.\n# Outline-less floating FX — no seal check.',
          seal: null },
        { name: 'boom-f2', grid: boom.f2, row: ROW_BOOM, chars: BOOM_CHARS,
          desc: 'mine explosion frame 2/3 (fireball)', seal: null },
        { name: 'boom-f3', grid: boom.f3, row: ROW_BOOM, chars: BOOM_CHARS,
          desc: 'mine explosion frame 3/3 (smoke)', seal: null },
        { name: 'toggle', grid: toggleGrid, row: ROW_TOGGLE, chars: TOGGLE_CHARS, emit: false, alias: true },
        { name: 'toggle-throw-f2', grid: tthrow.f2, row: ROW_TOGGLE, chars: TOGGLE_CHARS,
          desc: 'toggle throw frame 2/3 (mid-throw, raised half sunk)',
          long: 'Derived from toggle.px (top diagonal rows nulled + silhouette re-wrapped); f1 aliases toggle.px, f3 is its exact mirror.\n# Seal-checked (outline #4f4638).',
          seal: TOGGLE_OUTLINE },
        { name: 'toggle-throw-f3', grid: tthrow.f3, row: ROW_TOGGLE, chars: TOGGLE_CHARS,
          desc: 'toggle throw frame 3/3 (thrown = mirror of toggle.px)',
          seal: TOGGLE_OUTLINE },
        { name: 'arrow-small', grid: arrowSmall, row: ROW_ARROW, chars: ARROW_PAL,
          desc: 'half-size golden arrow (pop-in frame 1 / shrink frame 2)',
          long: 'Shared by fx_arrow_pop [arrow-small, arrow] and fx_arrow_shrink [arrow, arrow-small]; rotates per direction like arrow.px.\n# Seal-checked (outline #5b4636).',
          seal: ARROW_OUTLINE },
        { name: 'arrow', grid: arrowGrid, row: ROW_ARROW, chars: ARROW_PAL, emit: false, alias: true },
        { name: 'confetti', grid: confetti.f1, row: ROW_CONFETTI, chars: CONFETTI_CHARS,
          desc: 'win confetti frame 1/2 (scatter)',
          long: 'Cycle: f1 scatter -> f2 tumbled (every piece orientation-swapped + 1px drift). Win-burst party palette.\n# Outline-less floating FX — no seal check.',
          seal: null },
        { name: 'confetti-f2', grid: confetti.f2, row: ROW_CONFETTI, chars: CONFETTI_CHARS,
          desc: 'win confetti frame 2/2 (tumbled)', seal: null }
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

    const emit = !!GLib.getenv('FX_EMIT');
    const starGrid = readPx('star');
    const carrotGrid = readPx('carrot');
    const toggleGrid = readPx('toggle');
    const arrowGrid = readPx('arrow');
    const manifest = fxManifest(starGrid, carrotGrid, toggleGrid, arrowGrid);

    const rows = [];
    for (const e of manifest) {
        let row = rows.find(function(r) { return r.label === e.row; });
        if (!row) { row = { label: e.row, entries: [] }; rows.push(row); }
        row.entries.push(e);
    }
    for (const row of rows) {
        const derived = GEN_SHARED.autoPalette(row.entries[0].grid);
        for (const e of row.entries) {
            if (!e.chars) { e.chars = derived; }
        }
    }

    let failures = 0;
    for (const row of rows) {
        print('=== ' + row.label);
        for (const e of row.entries) {
            print(ascii(e.grid, e.chars));
            print('');
        }
    }
    for (const e of manifest) {
        if (e.emit === false || !e.seal) { continue; }
        const problems = checkSeal(e.grid, e.name, e.seal);
        if (problems.length > 0) {
            failures += problems.length;
            for (const p of problems) { print('SEAL BREACH: ' + p); }
        } else {
            print(e.name + ' seal: OK');
        }
    }

    const ZOOM = 6, M = 12, GAP = 8, CELL = 24 * ZOOM;
    const SHEET_W = M + 4 * CELL + 3 * GAP + M;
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
    GEN_SHARED.encodeSheet(sheet, GLib.build_filenamev([dir, '.sheet', 'fx.png']), GLib, PNG);

    if (emit) {
        for (const e of manifest) {
            if (e.emit === false) { continue; }
            const dim = e.grid[0].length + 'x' + e.grid.length;
            const header = e.name + '.px — ' + dim + '. M11b FX ' + e.desc
                + ' (graphics lab, gen_fx.gjs, FX_EMIT=1).'
                + (e.long ? '\n# ' + e.long : '');
            GLib.file_set_contents(GLib.build_filenamev([rootDir, 'sprites-pixel', e.name + '.px']),
                PX.serialize_px(header, e.grid));
            print('emitted ' + e.name + '.px — re-run tools/px_pack.js');
        }
    }
    if (failures > 0) {
        throw new Error(failures + ' seal breach(es) — fix before showing');
    }
    print('done');
}

if (typeof imports !== 'undefined' && imports.system.programInvocationName.endsWith('gen_fx.gjs')) { main(); }
