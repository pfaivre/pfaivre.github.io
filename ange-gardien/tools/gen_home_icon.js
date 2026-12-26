// Home icon generator (Node) — the card image of the game on the site home
// page (icons/ange-gardien.png). Top level is pure drawing code (no
// Node-only references); all file access lives in main() at the bottom.
//
// Same source grid as the PWA icons (tools/icon_grid.js): a centered 28x28
// zoom into one board cell of the game's grass field with the carrot sprite
// centered. Emitted at 448x448 — 16x the grid, and 448 = lcm(28, 64) — so
// the browser's pixelated downscale is an exact integer ratio at BOTH display
// sizes of the home-page card (32px desktop -> 14:1, 64px phones -> 7:1; see
// the .icon rules in index.css). No CSS change is needed.

var ICON = (typeof AGIconGrid !== 'undefined') ? AGIconGrid : (function() {
    if (typeof require !== 'function' || typeof __dirname === 'undefined') {
        throw new Error('tools/icon_grid.js must be loaded before gen_home_icon.js');
    }
    const fs = require('node:fs');
    const path = require('node:path');
    return new Function(fs.readFileSync(path.join(__dirname, 'icon_grid.js'), 'utf8') +
        '\n;return AGIconGrid;')();
})();

// The emitted size: an integer multiple of the 28x28 icon grid (clean
// generator upscale) and of both card display sizes, 32 and 64 (clean
// browser downscale). 448 = 16 x 28 = 14 x 32 = 7 x 64.
var HOME_SIZE = 448;

// Pure: { bytes, grid, mask, scale } from the injected deps (contract
// documented in AGIconGrid.build_source; constructed in Node by
// PNG_NODE.loadIconDeps). No file access here.
function build_home_icon(deps) {
    if (HOME_SIZE % ICON.W !== 0 || HOME_SIZE % ICON.H !== 0) {
        throw new Error('HOME_SIZE ' + HOME_SIZE + ' must be a multiple of the ' +
            ICON.W + 'x' + ICON.H + ' icon grid');
    }
    const scale = HOME_SIZE / ICON.W;
    const built = ICON.build_source(deps);
    const rgba = ICON.scale_rgba(ICON.grid_to_rgba(built.grid),
        ICON.W, ICON.H, HOME_SIZE, HOME_SIZE);
    return {
        bytes: deps.PNG.encode_png(HOME_SIZE, HOME_SIZE, rgba, { color_type: 'auto' }).bytes,
        grid: built.grid, mask: built.mask, scale: scale
    };
}

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const ROOT = path.join(__dirname, '..');
    const PNG_NODE = require(path.join(ROOT, 'tools', 'png_node.js'));
    const built = build_home_icon(PNG_NODE.loadIconDeps(ROOT));
    console.log(ICON.ascii(built.grid));
    const ICONS_DIR = ROOT + '/icons';
    fs.mkdirSync(ICONS_DIR, { recursive: true });
    const outPath = ICONS_DIR + '/ange-gardien.png';
    fs.writeFileSync(outPath, Buffer.from(built.bytes));
    console.log('wrote ' + outPath + ' (' + built.bytes.length + ' bytes, ' +
        HOME_SIZE + 'x' + HOME_SIZE + ' = ' + built.scale + 'x the ' +
        ICON.W + 'x' + ICON.H + ' icon grid)');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
