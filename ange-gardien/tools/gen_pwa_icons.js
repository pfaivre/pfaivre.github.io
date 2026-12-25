// PWA icon generator (Node). Top level is pure drawing code (no Node-only
// references); all file access lives in main() at the bottom.
//
// The icon is a centered 28x28 zoom into one board cell: the game's own grass
// field with the carrot sprite centered (shared with tools/gen_home_icon.js
// through tools/icon_grid.js). Every source pixel stays native; only the
// final PNGs are rescaled, nearest-neighbor — 28 divides neither 192 nor 512,
// so those upscales are non-integer and pixel blocks vary by +/-1px (still
// perfectly sharp, like the game's own scaled framebuffer).

var ICON = (typeof AGIconGrid !== 'undefined') ? AGIconGrid : (function() {
    if (typeof require !== 'function' || typeof __dirname === 'undefined') {
        throw new Error('tools/icon_grid.js must be loaded before gen_pwa_icons.js');
    }
    const fs = require('node:fs');
    const path = require('node:path');
    return new Function(fs.readFileSync(path.join(__dirname, 'icon_grid.js'), 'utf8') +
        '\n;return AGIconGrid;')();
})();

// Pure: every icon as { name: { size, bytes, color_type, colors } } plus the
// source grid and carrot mask, from the injected deps (contract documented in
// AGIconGrid.build_source; constructed in Node by PNG_NODE.loadIconDeps).
// No file access here.
function build_icons(deps) {
    const built = ICON.build_source(deps);
    const baseRgba = ICON.grid_to_rgba(built.grid);
    const out = { grid: built.grid, mask: built.mask,
        carrotX: built.carrotX, carrotY: built.carrotY, icons: {} };
    function addIcon(name, size) {
        // Full bleed at every size: the grass covers the whole canvas. The
        // maskable icon uses the same full-bleed scale as icon-512 — the
        // grass is decorative bleed and the centered carrot stays inside the
        // 0.8 safe circle (checked by ICON.inside_safe_zone and pinned by
        // tests/test-icons.js).
        const rgba = ICON.scale_rgba(baseRgba, ICON.W, ICON.H, size, size);
        const result = deps.PNG.encode_png(size, size, rgba, { color_type: 'auto' });
        out.icons[name] = { size: size, bytes: result.bytes,
            color_type: result.color_type, colors: result.colors };
    }
    addIcon('icon-180.png', 180);
    addIcon('icon-192.png', 192);
    addIcon('icon-512.png', 512);
    addIcon('icon-maskable-512.png', ICON.MASKABLE_SIZE);
    return out;
}

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const ROOT = path.join(__dirname, '..');
    const PNG_NODE = require(path.join(ROOT, 'tools', 'png_node.js'));
    const built = build_icons(PNG_NODE.loadIconDeps(ROOT));
    console.log(ICON.ascii(built.grid));
    const safe = ICON.inside_safe_zone(built.mask, ICON.MASKABLE_SIZE);
    console.log('maskable safe zone: carrot max radius ' + safe.maxDist.toFixed(1) +
        ' <= ' + safe.radius.toFixed(1) + (safe.ok ? ' (OK)' : ' (OUTSIDE!)'));
    const ICONS_DIR = ROOT + '/icons';
    fs.mkdirSync(ICONS_DIR, { recursive: true });
    for (const name of Object.keys(built.icons)) {
        const icon = built.icons[name];
        const outPath = ICONS_DIR + '/' + name;
        fs.writeFileSync(outPath, Buffer.from(icon.bytes));
        console.log('wrote ' + outPath + ' (' + icon.bytes.length + ' bytes, ' +
            icon.size + 'x' + icon.size + ', color_type=' + icon.color_type +
            (icon.colors ? ', ' + icon.colors + ' colors' : '') + ')');
    }
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
