// App-icon tests: the icon is a centered 28x28 zoom into one board cell —
// the game's own grass field (src/render/grass.mjs, baked at the
// native 32x32 cell) with the carrot sprite centered like cell_sprite()
// centers it, cropped without resampling any source pixel — deterministic,
// maskable-safe, and the checked-in PNGs match the generators pixel-exact.
// The home-card image is the same grid emitted at 448x448 (16x, and
// 448 = lcm(28, 64)) so the browser's pixelated downscale is an exact
// integer ratio at the card's 32px and 64px display sizes.

(function() {
    const zlib = require('node:zlib');
    const Buffer = require('node:buffer').Buffer;
    const childProcess = require('node:child_process');
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');

    // The shared deps contract (tools/png_node.js loadIconDeps): the px/png
    // libs, the game's grass baker and rng, and the carrot sprite source.
    const PNG_NODE = require(path.join(base_dir, 'tools', 'png_node.js'));
    const deps = PNG_NODE.loadIconDeps(base_dir);
    const PX = deps.PX, PNG = deps.PNG;

    const decode_png = new Function(
        read_src('tests/png_decode.js') + '\n;return make_png_decoder;')()({
        PNG: PNG,
        inflate: function(bytes) { return Array.from(zlib.inflateSync(Buffer.from(bytes))); },
        assertEqual: assertEqual, assertTrue: assertTrue });

    // The generators, evaluated as classic scripts with tools/icon_grid.js
    // loaded first (the same loading main() uses in Node).
    const PWA = new Function('require',
        read_src('tools/icon_grid.js') + '\n' +
        read_src('tools/gen_pwa_icons.js') +
        '\n;return { ICON: AGIconGrid, build: build_icons };')(require);
    const HOME = new Function('require',
        read_src('tools/icon_grid.js') + '\n' +
        read_src('tools/gen_home_icon.js') +
        '\n;return { ICON: AGIconGrid, build: build_home_icon };')(require);
    const ICON = PWA.ICON;

    // The game grass palette (the baker and rng themselves come in deps).
    const GRASS_LADDER = new Function(mjsToClassic(read_src('src/render/grass.mjs')) +
        '\n;return GRASS_LADDER;')();
    const carrotPx = PX.parse_px('carrot', deps.carrotSrc);
    const carrotColors = PX.px_colors(carrotPx);

    function readPng(file) {
        return Array.from(fs.readFileSync(file));
    }

    test('icon grid: a centered 28x28 zoom into one board cell — game grass everywhere, carrot centered like cell_sprite', function() {
        // The design pins: grass baked at the native 32x32 cell, carrot
        // blitted at the cell center, then the centered 28x28 crop taken out
        // (a plain zoom — no source pixel resampled).
        assertEqual(ICON.CELL, 32, 'grass is baked at the native board cell');
        assertEqual(ICON.W, 28, 'icon grid width (centered crop)');
        assertEqual(ICON.H, 28, 'icon grid height (centered crop)');
        // cell_sprite() centers at cell-center minus half the sprite,
        // unrounded; the icon matches it exactly only for even-sized sprites
        // (odd ones would land on a half-pixel on the board too) — pin that
        // carrot.px stays even-sized so the equivalence cannot silently drift.
        assertEqual(carrotPx.w % 2, 0, 'carrot sprite width even (cell_sprite centering equivalence)');
        assertEqual(carrotPx.h % 2, 0, 'carrot sprite height even (cell_sprite centering equivalence)');
        const built = PWA.build(deps);
        const grid = built.grid, mask = built.mask;
        assertEqual(grid.length, ICON.H, 'grid height');
        assertEqual(grid[0].length, ICON.W, 'grid width');
        // Full bleed: no transparent cell anywhere.
        for (let y = 0; y < ICON.H; y++) {
            for (let x = 0; x < ICON.W; x++) {
                assertTrue(grid[y][x] !== null && grid[y][x] !== undefined,
                    'opaque cell at ' + x + ',' + y);
            }
        }
        // Rebuild the full cell independently — bake at CELL, blit the carrot
        // at the cell center like cell_sprite() — and check the icon grid is
        // exactly its centered crop (grass pattern included). The rebuild
        // shares ICON.software_canvas with the generator, but the
        // correspondence test below pins the real emitted pixels, so a canvas
        // semantics change cannot hide (and software_canvas now throws on
        // anything outside the fillStyle/fillRect contract bake_grass_field
        // uses).
        const cell = [];
        for (let y = 0; y < ICON.CELL; y++) { cell.push(new Array(ICON.CELL).fill(null)); }
        deps.bake_grass_field(ICON.software_canvas(cell), deps.make_rng(ICON.SEED), 0, 0, ICON.CELL, ICON.CELL);
        const ox = Math.round(ICON.CELL / 2 - carrotPx.w / 2), oy = Math.round(ICON.CELL / 2 - carrotPx.h / 2);
        const cellMask = ICON.blit(cell, { w: carrotPx.w, h: carrotPx.h, colors: carrotColors }, ox, oy);
        for (let y = 0; y < ICON.H; y++) {
            for (let x = 0; x < ICON.W; x++) {
                assertEqual(grid[y][x], cell[ICON.CROP_Y + y][ICON.CROP_X + x],
                    'grid is the centered crop at ' + x + ',' + y);
                assertEqual(mask[y][x], cellMask[ICON.CROP_Y + y][ICON.CROP_X + x],
                    'mask is the centered crop at ' + x + ',' + y);
            }
        }
        // The carrot lands at the expected offset inside the cropped grid,
        // pixel-exact against the sprite.
        const bx = built.carrotX, by = built.carrotY;
        assertEqual(bx, ox - ICON.CROP_X, 'carrot blit x in the cropped grid');
        assertEqual(by, oy - ICON.CROP_Y, 'carrot blit y in the cropped grid');
        let spritePixels = 0;
        for (let sy = 0; sy < carrotPx.h; sy++) {
            for (let sx = 0; sx < carrotPx.w; sx++) {
                const c = carrotColors[sy][sx];
                if (c === null || c === undefined) {
                    assertTrue(!mask[by + sy][bx + sx], 'no carrot mask on transparent sprite pixel ' + sx + ',' + sy);
                    continue;
                }
                spritePixels++;
                assertTrue(mask[by + sy][bx + sx], 'carrot mask at sprite pixel ' + sx + ',' + sy);
                assertEqual(grid[by + sy][bx + sx], c, 'carrot color at sprite pixel ' + sx + ',' + sy);
            }
        }
        let masked = 0;
        for (let y = 0; y < ICON.H; y++) {
            for (let x = 0; x < ICON.W; x++) { if (mask[y][x]) { masked++; } }
        }
        assertEqual(masked, spritePixels, 'mask marks exactly the carrot pixels');
        // Every non-carrot cell is a grass-ladder tone (the game palette).
        const ladder = new Set(GRASS_LADDER);
        for (let y = 0; y < ICON.H; y++) {
            for (let x = 0; x < ICON.W; x++) {
                if (mask[y][x]) { continue; }
                assertTrue(ladder.has(grid[y][x]), 'grass tone at ' + x + ',' + y + ': ' + grid[y][x]);
            }
        }
        // The visible carrot sits at the icon center (within 2px) and keeps
        // a margin from every edge.
        const bb = ICON.bbox_of(mask);
        assertTrue(bb !== null, 'carrot bbox present');
        assertTrue(Math.abs((bb.minX + bb.maxX) / 2 - (ICON.W - 1) / 2) <= 2, 'carrot horizontally centered');
        assertTrue(Math.abs((bb.minY + bb.maxY) / 2 - (ICON.H - 1) / 2) <= 2, 'carrot vertically centered');
        assertTrue(bb.minX >= 2 && bb.minY >= 2 && bb.maxX <= ICON.W - 3 && bb.maxY <= ICON.H - 3,
            'carrot keeps a >= 2px margin from every edge: ' + JSON.stringify(bb));
    });

    test('icon grid: deterministic per seed, and the grass is the game baker output', function() {
        const a = PWA.build(deps), b = PWA.build(deps);
        assertDeepEqual(a.grid, b.grid, 'same seed -> identical grid');
        assertDeepEqual(a.mask, b.mask, 'same seed -> identical mask');
        // The background is literally bake_grass_field over the full cell
        // with the icon seed, cropped: re-bake directly and compare every
        // non-carrot cell (the carrot only overwrites its own pixels).
        const fresh = [];
        for (let y = 0; y < ICON.CELL; y++) { fresh.push(new Array(ICON.CELL).fill(null)); }
        deps.bake_grass_field(ICON.software_canvas(fresh), deps.make_rng(ICON.SEED), 0, 0, ICON.CELL, ICON.CELL);
        for (let y = 0; y < ICON.H; y++) {
            for (let x = 0; x < ICON.W; x++) {
                if (a.mask[y][x]) { continue; }
                assertEqual(a.grid[y][x], fresh[ICON.CROP_Y + y][ICON.CROP_X + x], 'game grass at ' + x + ',' + y);
            }
        }
        // A different seed changes the grass (not the carrot).
        const other = ICON.build_grid(deps.bake_grass_field, deps.make_rng(ICON.SEED ^ 0x9e37), {
            w: carrotPx.w, h: carrotPx.h, colors: carrotColors });
        let diff = 0;
        for (let y = 0; y < ICON.H; y++) {
            for (let x = 0; x < ICON.W; x++) {
                if (!a.mask[y][x] && a.grid[y][x] !== other.grid[y][x]) { diff++; }
            }
        }
        assertTrue(diff > 0, 'a different seed changes the grass (' + diff + ' cells)');
        assertDeepEqual(other.mask, a.mask, 'the carrot placement is seed-independent');
    });

    test('icon sizes: full-bleed opaque grass at every size, carrot inside the maskable safe circle', function() {
        const built = PWA.build(deps);
        const safe = ICON.inside_safe_zone(built.mask, ICON.MASKABLE_SIZE);
        assertTrue(safe.ok, 'carrot inside the 0.8 safe circle (max ' + safe.maxDist.toFixed(1) +
            ' <= ' + safe.radius.toFixed(1) + ')');
        const sizes = { 'icon-180.png': 180, 'icon-192.png': 192, 'icon-512.png': 512,
            'icon-maskable-512.png': ICON.MASKABLE_SIZE };
        for (const name of Object.keys(sizes)) {
            assertEqual(built.icons[name].size, sizes[name], name + ' recorded size');
            const dec = decode_png(built.icons[name].bytes);
            assertEqual(dec.w, sizes[name], name + ' width');
            assertEqual(dec.h, sizes[name], name + ' height');
            for (let i = 0; i < dec.rgba.length; i++) {
                assertEqual(dec.rgba[i][3], 255, name + ' fully opaque (full-bleed grass) at pixel ' + i);
            }
        }
    });

    test('checked-in icons and home image match the generators pixel-exact', function() {
        // PNG BYTES are not compared: the deflate stream and the
        // indexed-vs-RGBA 'auto' choice depend on the Node/zlib version.
        // Pixels are compared instead, like the px_pack correspondence test.
        const built = PWA.build(deps);
        for (const name of Object.keys(built.icons)) {
            const checked = decode_png(readPng(path.join(base_dir, 'icons', name)));
            const generated = decode_png(built.icons[name].bytes);
            assertEqual(checked.w, generated.w, name + ' width matches');
            assertEqual(checked.h, generated.h, name + ' height matches');
            assertDeepEqual(checked.rgba, generated.rgba, name + ' pixels match the generator');
        }
        const home = HOME.build(deps);
        assertDeepEqual(home.grid, built.grid, 'home image shares the PWA source grid');
        const checkedHome = decode_png(readPng(path.join(base_dir, 'icons', 'ange-gardien.png')));
        const generatedHome = decode_png(home.bytes);
        assertEqual(checkedHome.w, ICON.W * home.scale, 'home image width (16x the grid = 448)');
        assertEqual(checkedHome.h, ICON.H * home.scale, 'home image height (16x the grid = 448)');
        assertDeepEqual(checkedHome.rgba, generatedHome.rgba, 'home image pixels match the generator');
        // The 16x emission is a pure nearest-neighbor zoom of the shared
        // grid: every emitted pixel equals its block's grid pixel. This pins
        // both block uniformity and content, so the browser's downscale at
        // the card's 32px/64px display sizes stays an exact integer ratio.
        const gridRgba = ICON.grid_to_rgba(home.grid);
        const s = home.scale, size = ICON.W * s;
        let bad = 0;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const o = (Math.floor(y / s) * ICON.W + Math.floor(x / s)) * 4;
                const p = generatedHome.rgba[y * size + x];
                if (p[0] !== gridRgba[o] || p[1] !== gridRgba[o + 1] ||
                    p[2] !== gridRgba[o + 2] || p[3] !== 255) { bad++; }
            }
        }
        assertEqual(bad, 0, 'every home-image pixel equals its ' + s + 'x' + s +
            ' grid block (' + bad + ' mismatches)');
    });

    test('home generator recreates icons/ange-gardien.png from scratch', function() {
        const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ange-home-icon-'));
        const sources = [
            'tools/gen_home_icon.js',
            'tools/icon_grid.js',
            'tools/png_node.js',
            'tools/px_lib.js',
            'tools/png_lib.js',
            'src/render/grass.mjs',
            'src/core/engine.mjs',
            'src/core/levels.mjs',
            'sprites-pixel/carrot.px'
        ];
        try {
            for (const name of sources) {
                const destination = path.join(tempRoot, name);
                fs.mkdirSync(path.dirname(destination), { recursive: true });
                fs.copyFileSync(path.join(base_dir, name), destination);
            }
            const result = childProcess.spawnSync(process.execPath, ['tools/gen_home_icon.js'], {
                cwd: tempRoot,
                encoding: 'utf8'
            });
            assertEqual(result.status, 0, 'generator succeeds without pre-existing icons/: ' +
                (result.error ? result.error.message : result.stderr));
            const iconsDir = path.join(tempRoot, 'icons');
            assertDeepEqual(fs.readdirSync(iconsDir), ['ange-gardien.png'],
                'generator creates the home image at its new path');
            const generated = decode_png(readPng(path.join(iconsDir, 'ange-gardien.png')));
            const checked = decode_png(readPng(path.join(base_dir, 'icons', 'ange-gardien.png')));
            assertEqual(generated.w, checked.w, 'recreated home image width');
            assertEqual(generated.h, checked.h, 'recreated home image height');
            assertDeepEqual(generated.rgba, checked.rgba, 'recreated home image pixels');
        } finally {
            fs.rmSync(tempRoot, { recursive: true, force: true });
        }
    });
})();
