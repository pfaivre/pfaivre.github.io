import { CELL_WALL, is_cut_cell } from './engine.mjs';

export const AUTOTILE_DIRS = [
    { dx: 0, dy: -1, bit: 1 },
    { dx: 1, dy: -1, bit: 2 },
    { dx: 1, dy: 0, bit: 4 },
    { dx: 1, dy: 1, bit: 8 },
    { dx: 0, dy: 1, bit: 16 },
    { dx: -1, dy: 1, bit: 32 },
    { dx: -1, dy: 0, bit: 64 },
    { dx: -1, dy: -1, bit: 128 }
];
const AUTOTILE_CARDINAL_BITS = [1, 4, 16, 64];
const AUTOTILE_CORNERS = [
    { bit: 2, a: 1, b: 4 },
    { bit: 8, a: 4, b: 16 },
    { bit: 32, a: 16, b: 64 },
    { bit: 128, a: 64, b: 1 }
];

// Canonicalize a raw 8-bit mask: keep the cardinal bits, and keep a corner
// bit only when both adjacent cardinal bits are set (otherwise the corner
// area is decided by the cardinal edges alone). Idempotent.
export function autotile_mask(mask) {
    mask &= 0xFF;
    var m = 0;
    for (var i = 0; i < AUTOTILE_CARDINAL_BITS.length; i++) {
        if (mask & AUTOTILE_CARDINAL_BITS[i]) { m |= AUTOTILE_CARDINAL_BITS[i]; }
    }
    for (var k = 0; k < AUTOTILE_CORNERS.length; k++) {
        var c = AUTOTILE_CORNERS[k];
        if ((mask & c.bit) && (mask & c.a) && (mask & c.b)) { m |= c.bit; }
    }
    return m;
}

export const AUTOTILE_VARIANTS = (function() {
    var seen = {}, list = [];
    for (var mask = 0; mask < 256; mask++) {
        var c = autotile_mask(mask);
        if (!seen[c]) { seen[c] = true; list.push(c); }
    }
    list.sort(function(a, b) { return a - b; });
    return list;
})();
const AUTOTILE_INDEX = (function() {
    var t = {};
    for (var i = 0; i < AUTOTILE_VARIANTS.length; i++) { t[AUTOTILE_VARIANTS[i]] = i; }
    return t;
})();

export function autotile_index(mask) {
    return AUTOTILE_INDEX[autotile_mask(mask)];
}

export function autotile_sprite_name(kind, mask) {
    var i = autotile_index(mask);
    return 'tile-' + kind + '-blob' + (i < 10 ? '0' + i : '' + i);
}

export function autotile_flip_v(mask) {
    var m = 0;
    for (var i = 0; i < AUTOTILE_DIRS.length; i++) {
        var d = AUTOTILE_DIRS[i];
        if (mask & d.bit) { m |= flip_v_bit(d.bit); }
    }
    return m;
}
function flip_v_bit(bit) {
    switch (bit) {
        case 1: return 16; case 16: return 1;
        case 2: return 8; case 8: return 2;
        case 32: return 128; case 128: return 32;
        default: return bit;
    }
}
export function autotile_flip_h(mask) {
    var m = 0;
    for (var i = 0; i < AUTOTILE_DIRS.length; i++) {
        var d = AUTOTILE_DIRS[i];
        if (mask & d.bit) { m |= flip_h_bit(d.bit); }
    }
    return m;
}
function flip_h_bit(bit) {
    switch (bit) {
        case 4: return 64; case 64: return 4;
        case 2: return 128; case 128: return 2;
        case 8: return 32; case 32: return 8;
        default: return bit;
    }
}

export function autotile_kind(cell) {
    if (cell === CELL_WALL) { return 'wall'; }
    if (is_cut_cell(cell)) { return 'cut'; }
    return 'grass';
}

export function autotile_cell_mask(w, h, cells, x, y, asKind) {
    var kind = asKind || autotile_kind(cells[y][x]);
    var mask = 0;
    for (var i = 0; i < AUTOTILE_DIRS.length; i++) {
        var d = AUTOTILE_DIRS[i];
        var nx = x + d.dx, ny = y + d.dy;
        var same;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
            same = (kind === 'grass');
        } else {
            var nk = autotile_kind(cells[ny][nx]);
            same = (kind === 'grass') ? (nk === 'grass' || nk === 'cut') : (nk === kind);
        }
        if (same) { mask |= d.bit; }
    }
    return mask;
}
