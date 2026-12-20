// gen_shared.js — pure helpers shared by the M11b sprite generators
// (gen_fx.gjs, gen_coin_spin.gjs) and the gjs correspondence test
// (ange-gardien.test-anims.js). Thermos review 2026-12-21: these helpers were
// copied verbatim into both generators; they now live here so the copies can
// never drift apart.
//
// Grid convention: plain [h rows][w cols] arrays of '#rrggbb'|null — unlike
// pxdraw.js's {w, h, px} objects. The M11b generators were authored on plain
// arrays and their output is pinned pixel-exact by the test suite, so the
// shared helpers keep that convention (pxdraw.js stays untouched for the
// generators that use it).
//
// No imports, no I/O at load. Three loading modes:
// - the gjs test suite concatenates this file BEFORE the generator source in
//   one Function scope (see ange-gardien.test-anims.js);
// - direct gjs execution loads it from next to the script (the generators do
//   that themselves when GEN_SHARED is not already defined);
// - anything else must define GEN_SHARED before loading a generator.
var GEN_SHARED = (function() {

    var CHARSET = ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

    // ASCII rows + palette ({char: '#rrggbb'}) -> colors grid.
    function rowsToGrid(rows, palette) {
        return rows.map(function(row) {
            return Array.from(row).map(function(ch) {
                if (ch === '.') { return null; }
                if (!(ch in palette)) { throw new Error('char ' + ch + ' not in palette'); }
                return palette[ch];
            });
        });
    }

    // Re-color a grid through a {from: to} map (null stays null).
    function repalette(grid, map) {
        return grid.map(function(row) {
            return row.map(function(c) { return c === null ? null : (map[c] || c); });
        });
    }

    // Horizontal mirror (exact pixel reverse of every row).
    function mirrorX(grid) {
        return grid.map(function(row) { return row.slice().reverse(); });
    }

    // Any non-outline opaque cell touching transparency = hole in the silhouette.
    function checkSeal(grid, name, outlineColor) {
        const problems = [];
        const h = grid.length, w = grid[0].length;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const c = grid[y][x];
                if (c === null || c === outlineColor) { continue; }
                const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
                for (const n of nb) {
                    if (n[0] < 0 || n[0] >= w || n[1] < 0 || n[1] >= h) { continue; }
                    if (grid[n[1]][n[0]] === null) {
                        problems.push(name + ': ' + c + ' at (' + x + ',' + y + ') touches transparency at (' + n[0] + ',' + n[1] + ')');
                    }
                }
            }
        }
        return problems;
    }

    // Wraps the whole silhouette: every transparent cell 4-adjacent to an
    // opaque one becomes `color` (guarantees no fill color touches
    // transparency after the wrap).
    function outlineWrap(grid, color) {
        const h = grid.length, w = grid[0].length;
        const add = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (grid[y][x] !== null) { continue; }
                if ((x > 0 && grid[y][x - 1]) || (x < w - 1 && grid[y][x + 1]) ||
                    (y > 0 && grid[y - 1][x]) || (y < h - 1 && grid[y + 1][x])) {
                    add.push([x, y]);
                }
            }
        }
        for (const p of add) { grid[p[1]][p[0]] = color; }
    }

    // Console ASCII preview. palette = {char: color}; colors missing from the
    // palette render as '?'. Use autoPalette() when no meaningful char map
    // exists (thermos review: a null palette made whole frames unreadable).
    function ascii(grid, palette) {
        const rev = {};
        for (const k of Object.keys(palette)) { rev[palette[k]] = k; }
        return grid.map(function(row) {
            return row.map(function(c) { return c === null ? '.' : (rev[c] || '?'); }).join('');
        }).join('\n');
    }

    // Builds a {char: color} palette from a grid, chars assigned in order of
    // first appearance (deterministic) — for grids with no authored char map.
    function autoPalette(grid) {
        const pal = {};
        let n = 1; // CHARSET[0] is the space, reserved for null in encodeSheet
        for (const row of grid) {
            for (const c of row) {
                if (c === null) { continue; }
                const known = Object.keys(pal).some(function(k) { return pal[k] === c; });
                if (!known) {
                    if (n >= CHARSET.length) { throw new Error('autoPalette overflow'); }
                    pal[CHARSET[n++]] = c;
                }
            }
        }
        return pal;
    }

    // Blit src onto dst at (ox, oy) with integer `scale`. BOUNDS-CHECKED
    // (thermos review: the old unchecked blit let rows grow past the encoded
    // width and encodeSheet then silently clipped them — layout bugs must
    // fail loudly, not produce a truncated review sheet).
    function blit(dst, src, ox, oy, scale) {
        const h = dst.length, w = dst[0].length;
        for (let y = 0; y < src.length; y++) {
            for (let x = 0; x < src[0].length; x++) {
                const c = src[y][x];
                if (c === null) { continue; }
                for (let dy = 0; dy < scale; dy++) {
                    for (let dx = 0; dx < scale; dx++) {
                        const ty = oy + y * scale + dy, tx = ox + x * scale + dx;
                        if (ty < 0 || ty >= h || tx < 0 || tx >= w) {
                            throw new Error('blit out of bounds at ' + tx + ',' + ty +
                                ' (sheet ' + w + 'x' + h + ')');
                        }
                        dst[ty][tx] = c;
                    }
                }
            }
        }
    }

    // Checkerboard grass background for contact sheets.
    function grassBg(w, h) {
        const g = [];
        for (let y = 0; y < h; y++) {
            const row = [];
            for (let x = 0; x < w; x++) {
                const cell = (Math.floor(x / 32) + Math.floor(y / 32)) % 2;
                row.push(cell === 0 ? '#5cb544' : '#55aa3f');
            }
            g.push(row);
        }
        return g;
    }

    // Encode a colors grid as a PNG at `path`. GLib and PNG are passed in so
    // this module stays import-free at load (the generators pass their own).
    function encodeSheet(grid, path, GLib, PNG) {
        const h = grid.length, w = grid[0].length;
        GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
        const pal = { '.': null };
        const rows = [];
        for (let y = 0; y < h; y++) {
            const row = [];
            for (let x = 0; x < w; x++) {
                const c = grid[y][x];
                const key = c === null ? '.' : c;
                if (!(key in pal)) {
                    const ch = CHARSET[Object.keys(pal).length - 1];
                    if (!ch) { throw new Error('palette overflow'); }
                    pal[key] = ch;
                }
                row.push(pal[key]);
            }
            rows.push(row);
        }
        const palette = {};
        for (const k of Object.keys(pal)) { palette[pal[k]] = k === '.' ? null : k; }
        const bytes = PNG.px_to_png_bytes({ w: w, h: h, palette: palette, rows: rows });
        GLib.file_set_contents(path, new Uint8Array(bytes));
        print('wrote ' + path + ' (' + w + 'x' + h + ')');
    }

    return {
        CHARSET: CHARSET,
        rowsToGrid: rowsToGrid, repalette: repalette, mirrorX: mirrorX,
        checkSeal: checkSeal, outlineWrap: outlineWrap,
        ascii: ascii, autoPalette: autoPalette,
        blit: blit, grassBg: grassBg, encodeSheet: encodeSheet
    };
})();
