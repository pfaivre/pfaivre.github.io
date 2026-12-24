var GEN_SHARED = (function() {

    var CHARSET = ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

    function rowsToGrid(rows, palette) {
        return rows.map(function(row) {
            return Array.from(row).map(function(ch) {
                if (ch === '.') { return null; }
                if (!(ch in palette)) { throw new Error('char ' + ch + ' not in palette'); }
                return palette[ch];
            });
        });
    }

    function repalette(grid, map) {
        return grid.map(function(row) {
            return row.map(function(c) { return c === null ? null : (map[c] || c); });
        });
    }

    function mirrorX(grid) {
        return grid.map(function(row) { return row.slice().reverse(); });
    }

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
        let n = 1;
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

    // Preview-sheet PNG writer. The platform dependency is injected:
    // writeFile(path, bytes) must create the parent directories and write
    // the byte array (Node CLI: PNG_NODE.sheetWriter from tools/png_node.js).
    // Never called from the unit tests.
    function encodeSheet(grid, path, PNG, writeFile) {
        const h = grid.length, w = grid[0].length;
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
        writeFile(path, bytes);
        console.log('wrote ' + path + ' (' + w + 'x' + h + ')');
    }

    return {
        CHARSET: CHARSET,
        rowsToGrid: rowsToGrid, repalette: repalette, mirrorX: mirrorX,
        checkSeal: checkSeal, outlineWrap: outlineWrap,
        ascii: ascii, autoPalette: autoPalette,
        blit: blit, grassBg: grassBg, encodeSheet: encodeSheet
    };
})();
