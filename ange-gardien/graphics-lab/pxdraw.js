// pxdraw.js — pure drawing primitives for the graphics lab (no imports, no I/O,
// no side effects). Load with:
//   new Function(src + '\n;return PXDRAW;')()
// Grid: { w, h, px: [h rows][w cols] of '#rrggbb'|null } — px is directly
// usable as the colors argument of PX_LIB.serialize_px(header, grid.px).

var PXDRAW = (function() {

    function newGrid(w, h) {
        const px = [];
        for (let y = 0; y < h; y++) { px.push(new Array(w).fill(null)); }
        return { w: w, h: h, px: px };
    }

    function set(g, x, y, c) {
        if (x >= 0 && x < g.w && y >= 0 && y < g.h) { g.px[y][x] = c; }
    }

    function get(g, x, y) {
        if (x < 0 || x >= g.w || y < 0 || y >= g.h) { return null; }
        return g.px[y][x];
    }

    function rect(g, x0, y0, x1, y1, c) {
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) { set(g, x, y, c); }
        }
    }

    // Superellipse |dx|^n + |dy|^n <= 1. n=2 ellipse, n>=3 rounded rectangle.
    function blob(g, cx, cy, rx, ry, n, c) {
        for (let y = 0; y < g.h; y++) {
            for (let x = 0; x < g.w; x++) {
                const dx = Math.abs(x - cx) / rx, dy = Math.abs(y - cy) / ry;
                if (Math.pow(dx, n) + Math.pow(dy, n) <= 1.0) { set(g, x, y, c); }
            }
        }
    }

    // Every transparent cell 4-adjacent to an opaque one becomes c: wraps the
    // whole silhouette, so no fill color ever touches transparency.
    function outline(g, c) {
        const add = [];
        for (let y = 0; y < g.h; y++) {
            for (let x = 0; x < g.w; x++) {
                if (g.px[y][x] !== null) { continue; }
                if (get(g, x - 1, y) || get(g, x + 1, y) ||
                    get(g, x, y - 1) || get(g, x, y + 1)) {
                    add.push([x, y]);
                }
            }
        }
        for (const p of add) { g.px[p[1]][p[0]] = c; }
    }

    // Any non-outline opaque cell touching transparency = hole in the silhouette.
    function checkSeal(g, name, outlineColor) {
        const problems = [];
        for (let y = 0; y < g.h; y++) {
            for (let x = 0; x < g.w; x++) {
                const c = g.px[y][x];
                if (c === null || c === outlineColor) { continue; }
                const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
                for (const n of nb) {
                    if (n[0] < 0 || n[0] >= g.w || n[1] < 0 || n[1] >= g.h) { continue; }
                    if (g.px[n[1]][n[0]] === null) {
                        problems.push(name + ': ' + c + ' at (' + x + ',' + y + ') touches transparency at (' + n[0] + ',' + n[1] + ')');
                    }
                }
            }
        }
        return problems;
    }

    function ascii(g, charMap) {
        return g.px.map(function(row) {
            return row.map(function(c) { return c === null ? '.' : (charMap[c] || '?'); }).join('');
        }).join('\n');
    }

    function mirrorX(g) {
        const m = newGrid(g.w, g.h);
        for (let y = 0; y < g.h; y++) {
            for (let x = 0; x < g.w; x++) { m.px[y][g.w - 1 - x] = g.px[y][x]; }
        }
        return m;
    }

    return {
        newGrid: newGrid, set: set, get: get, rect: rect, blob: blob,
        outline: outline, checkSeal: checkSeal, ascii: ascii, mirrorX: mirrorX,
    };
})();
