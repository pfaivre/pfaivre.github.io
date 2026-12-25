// Shared pure drawing code for the app-icon generators (tools/gen_pwa_icons.js
// and tools/gen_home_icon.js). Classic script: defines the AGIconGrid global.
//
// The icon is a centered 28x28 zoom into ONE BOARD CELL: the game's own grass
// field (baked through ange-gardien-render-grass.js at the cell's native
// 32x32) with the carrot sprite centered like the board's cell_sprite()
// centers it, then cropped to the middle 28x28 window. The crop is a plain
// zoom — no source pixel is resampled — so the carrot fills more of the icon
// while every pixel stays native. The grass guarantee is algorithmic (the
// same baker, re-synced whenever the game's grass changes), NOT a pixel-exact
// copy of any rendered cell: the icon bakes its own 32x32 region with its own
// fixed seed. The top level is pure (no Node-only references): the grass
// baker, the rng and the carrot sprite are injected by the callers.

var AGIconGrid = (function() {

    var CELL = 32;               // the board cell the grass is baked at
    var W = 28, H = 28;          // the icon source grid: centered crop of the cell
    var CROP_X = (CELL - W) / 2, CROP_Y = (CELL - H) / 2;
    if (CROP_X !== Math.floor(CROP_X) || CROP_Y !== Math.floor(CROP_Y)) {
        throw new Error('icon grid must keep the crop centered (same parity as the cell)');
    }
    var SEED = 0x6a55;             // fixed seed (same family as the guide grass)
    var MASKABLE_SIZE = 512;
    var SAFE_FRACTION = 0.8;       // maskable safe zone: centered circle of
                                   // diameter 0.8 * size

    // Minimal 2D-canvas stand-in over a colors grid (rows of hex strings):
    // just fillStyle + fillRect, which is all bake_grass_field uses. Throws
    // on anything outside that contract (fractional coords, non-#rrggbb
    // fillStyle) so a future baker change fails loudly at generation/test
    // time instead of diverging silently from the board's real canvas.
    function software_canvas(grid) {
        var canvas = { fillStyle: '#000000' };
        canvas.fillRect = function(x, y, w, h) {
            if (x !== Math.floor(x) || y !== Math.floor(y) ||
                w !== Math.floor(w) || h !== Math.floor(h)) {
                throw new Error('software_canvas: fractional fillRect ' + [x, y, w, h].join(','));
            }
            if (!/^#[0-9a-fA-F]{6}$/.test(canvas.fillStyle)) {
                throw new Error('software_canvas: unsupported fillStyle ' + canvas.fillStyle);
            }
            if (!(w > 0) || !(h > 0)) { return; }
            for (var yy = y; yy < y + h; yy++) {
                if (yy < 0 || yy >= grid.length) { continue; }
                var row = grid[yy];
                for (var xx = x; xx < x + w; xx++) {
                    if (xx < 0 || xx >= row.length) { continue; }
                    row[xx] = canvas.fillStyle;
                }
            }
        };
        return canvas;
    }

    // Pure: blit a sprite ({ w, h, colors } as produced by PX.px_colors) onto
    // the grid at (ox, oy); returns a mask grid (true where a sprite pixel
    // landed) so callers can tell sprite pixels from background pixels
    // without relying on color disjointness.
    function blit(grid, sprite, ox, oy) {
        var mask = [];
        for (var y = 0; y < grid.length; y++) { mask.push(new Array(grid[y].length).fill(false)); }
        for (var sy = 0; sy < sprite.h; sy++) {
            for (var sx = 0; sx < sprite.w; sx++) {
                var c = sprite.colors[sy][sx];
                if (c === null || c === undefined) { continue; }
                var gx = ox + sx, gy = oy + sy;
                if (gy < 0 || gy >= grid.length || gx < 0 || gx >= grid[gy].length) { continue; }
                grid[gy][gx] = c;
                mask[gy][gx] = true;
            }
        }
        return mask;
    }

    // Pure: the icon grid — the game's grass field baked over the full board
    // cell, the carrot blitted at the cell center, then the centered W x H
    // crop window taken out of it. The centering matches the board's
    // cell_sprite() (cell center minus half the sprite, unrounded there):
    // exact for even-sized sprites — tests/test-icons.js pins that carrot.px
    // stays even-sized. Returns { grid, mask, carrotX, carrotY } where mask
    // marks the carrot pixels and carrotX/carrotY are the blit offset inside
    // the cropped grid.
    function build_grid(bake_grass_field, rng, carrot) {
        var cell = [];
        for (var y = 0; y < CELL; y++) { cell.push(new Array(CELL).fill(null)); }
        bake_grass_field(software_canvas(cell), rng, 0, 0, CELL, CELL);
        var ox = Math.round(CELL / 2 - carrot.w / 2), oy = Math.round(CELL / 2 - carrot.h / 2);
        var cellMask = blit(cell, carrot, ox, oy);
        var grid = [], mask = [];
        for (var cy = 0; cy < H; cy++) {
            grid.push(cell[CROP_Y + cy].slice(CROP_X, CROP_X + W));
            mask.push(cellMask[CROP_Y + cy].slice(CROP_X, CROP_X + W));
        }
        return { grid: grid, mask: mask,
            carrotX: ox - CROP_X, carrotY: oy - CROP_Y };
    }

    // Pure: the shared icon source — parse the carrot sprite and build the
    // grid. deps contract (constructed in Node by PNG_NODE.loadIconDeps in
    // tools/png_node.js, injected by tests): { PX, bake_grass_field,
    // make_rng, carrotSrc }; callers additionally use deps.PNG to encode.
    // Returns build_grid's { grid, mask, carrotX, carrotY }.
    function build_source(deps) {
        var carrotPx = deps.PX.parse_px('carrot', deps.carrotSrc);
        var carrot = { w: carrotPx.w, h: carrotPx.h, colors: deps.PX.px_colors(carrotPx) };
        return build_grid(deps.bake_grass_field, deps.make_rng(SEED), carrot);
    }

    // Pure: inclusive bounding box of the masked pixels
    // ({ minX, maxX, minY, maxY }), or null when the mask is empty.
    function bbox_of(mask) {
        var minX = Infinity, maxX = -1, minY = Infinity, maxY = -1;
        for (var y = 0; y < mask.length; y++) {
            for (var x = 0; x < mask[y].length; x++) {
                if (!mask[y][x]) { continue; }
                if (x < minX) { minX = x; } if (x > maxX) { maxX = x; }
                if (y < minY) { minY = y; } if (y > maxY) { maxY = y; }
            }
        }
        if (maxX < 0) { return null; }
        return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
    }

    // Pure: maskable safe-zone check for a full-bleed size x size upscale of
    // the (square) mask grid. Every corner of every masked (carrot) pixel
    // block must stay inside the centered safe circle. Returns
    // { ok, maxDist, radius }.
    function inside_safe_zone(mask, size) {
        var h = mask.length, w = mask[0].length;
        var scale = size / w;
        var cx = size / 2, cy = size / 2, radius = SAFE_FRACTION * size / 2;
        var maxDist = 0;
        for (var y = 0; y < h; y++) {
            for (var x = 0; x < w; x++) {
                if (!mask[y][x]) { continue; }
                var corners = [[x * scale, y * scale], [(x + 1) * scale, y * scale],
                    [x * scale, (y + 1) * scale], [(x + 1) * scale, (y + 1) * scale]];
                for (var i = 0; i < corners.length; i++) {
                    var dx = corners[i][0] - cx, dy = corners[i][1] - cy;
                    var d = Math.sqrt(dx * dx + dy * dy);
                    if (d > maxDist) { maxDist = d; }
                }
            }
        }
        return { ok: maxDist <= radius, maxDist: maxDist, radius: radius };
    }

    function hexToRgba(hex) {
        return [
            parseInt(hex.slice(1, 3), 16),
            parseInt(hex.slice(3, 5), 16),
            parseInt(hex.slice(5, 7), 16),
            255
        ];
    }

    // Pure: colors grid -> flat RGBA byte array (opaque).
    function grid_to_rgba(grid) {
        var h = grid.length, w = grid[0].length;
        var out = new Array(w * h * 4);
        for (var y = 0; y < h; y++) {
            for (var x = 0; x < w; x++) {
                var c = hexToRgba(grid[y][x]);
                var o = (y * w + x) * 4;
                out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = c[3];
            }
        }
        return out;
    }

    // Pure: full-bleed nearest-neighbor rescale of a flat RGBA source into
    // dstW x dstH — no interpolation, no letterbox (the grass always covers
    // the whole canvas). dstW/dstH need not be integer multiples of the
    // source: blocks then vary by +/-1px, still perfectly sharp.
    function scale_rgba(src, srcW, srcH, dstW, dstH) {
        var dst = new Array(dstW * dstH * 4);
        for (var dy = 0; dy < dstH; dy++) {
            var sy = Math.min(srcH - 1, Math.floor(dy * srcH / dstH));
            for (var dx = 0; dx < dstW; dx++) {
                var sx = Math.min(srcW - 1, Math.floor(dx * srcW / dstW));
                var so = (sy * srcW + sx) * 4;
                var dof = (dy * dstW + dx) * 4;
                dst[dof] = src[so]; dst[dof + 1] = src[so + 1];
                dst[dof + 2] = src[so + 2]; dst[dof + 3] = src[so + 3];
            }
        }
        return dst;
    }

    // Console preview: one char per distinct color plus a legend, like the
    // graphics-lab generators' ASCII previews.
    function ascii(grid) {
        var CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
        var seen = {}, legend = [], next = 0, lines = [];
        for (var y = 0; y < grid.length; y++) {
            var line = '';
            for (var x = 0; x < grid[y].length; x++) {
                var c = String(grid[y][x]);
                if (!(c in seen)) {
                    seen[c] = CHARS[next++];
                    legend.push(seen[c] + '=' + c);
                }
                line += seen[c];
            }
            lines.push(line);
        }
        return lines.join('\n') + '\n' + legend.join(' ');
    }

    return {
        CELL: CELL, W: W, H: H, CROP_X: CROP_X, CROP_Y: CROP_Y,
        SEED: SEED,
        MASKABLE_SIZE: MASKABLE_SIZE, SAFE_FRACTION: SAFE_FRACTION,
        software_canvas: software_canvas,
        blit: blit,
        build_grid: build_grid,
        build_source: build_source,
        bbox_of: bbox_of,
        inside_safe_zone: inside_safe_zone,
        grid_to_rgba: grid_to_rgba,
        scale_rgba: scale_rgba,
        ascii: ascii
    };
})();
