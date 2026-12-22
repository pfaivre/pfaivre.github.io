// ange-gardien-autotile.js — M8 8-neighbour blob autotiling (SPEC §9.2).
//
// Pure logic, no DOM: loaded by the game pages (after ange-gardien-engine.js,
// whose CELL_* constants autotile_kind reads at call time) and by the gjs
// test suite, so autotile_index is unit-tested headlessly.
//
// Technique: for each terrain cell, build a bitmask over the 8 neighbours
// (bit set = neighbour of the SAME kind), canonicalize the 256 masks to the
// 47 blob variants (a corner bit only matters when both adjacent cardinals
// are set — otherwise the corner is fully determined by the cardinal edges),
// and draw sprite tile-<kind>-blob<NN> where NN = autotile_index(mask).
//
// Kinds (SPEC §9.2): 'grass' (the plain field: every cell that is not cut
// terrain or a raised wall — lowered walls, plain bushes, mines, toggles,
// pickups and the start pad all sit ON grass), 'cut' (cut terrain:
// CELL_CUT_GRASS and the _CUT variants — a carrot or a bush growing on cut
// grass) and 'wall' (CELL_WALL). Out-of-board neighbours count as same kind
// for grass (no artificial border) and as different for cut and wall (they
// show their edge at the board border).
//
// The 47 variant sprites per kind are composed by tools/px_pack.js from the
// authored primitives in sprites-pixel/autotile/ and written as ordinary
// sprites-pixel/tile-<kind>-blobNN.px files, so the index used here and the
// sprite name used by the renderer always agree.

// bit layout: bit0=N bit1=NE bit2=E bit3=SE bit4=S bit5=SW bit6=W bit7=NW
var AUTOTILE_DIRS = [
    { dx: 0, dy: -1, bit: 1 },   // N
    { dx: 1, dy: -1, bit: 2 },   // NE
    { dx: 1, dy: 0, bit: 4 },    // E
    { dx: 1, dy: 1, bit: 8 },    // SE
    { dx: 0, dy: 1, bit: 16 },   // S
    { dx: -1, dy: 1, bit: 32 },  // SW
    { dx: -1, dy: 0, bit: 64 },  // W
    { dx: -1, dy: -1, bit: 128 } // NW
];
var AUTOTILE_CARDINAL_BITS = [1, 4, 16, 64]; // N E S W
// corner bit -> the two cardinals it depends on
var AUTOTILE_CORNERS = [
    { bit: 2, a: 1, b: 4 },     // NE = N + E
    { bit: 8, a: 4, b: 16 },    // SE = E + S
    { bit: 32, a: 16, b: 64 },  // SW = S + W
    { bit: 128, a: 64, b: 1 }   // NW = W + N
];

// Canonicalize a raw 8-bit mask: keep the cardinal bits, and keep a corner
// bit only when both adjacent cardinal bits are set (otherwise the corner
// area is decided by the cardinal edges alone). Idempotent.
function autotile_mask(mask) {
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

// The 47 canonical masks, sorted ascending — index NN in this array is the
// variant number used in sprite names (tile-<kind>-blobNN).
var AUTOTILE_VARIANTS = (function() {
    var seen = {}, list = [];
    for (var mask = 0; mask < 256; mask++) {
        var c = autotile_mask(mask);
        if (!seen[c]) { seen[c] = true; list.push(c); }
    }
    list.sort(function(a, b) { return a - b; });
    return list;
})();
var AUTOTILE_INDEX = (function() {
    var t = {};
    for (var i = 0; i < AUTOTILE_VARIANTS.length; i++) { t[AUTOTILE_VARIANTS[i]] = i; }
    return t;
})();

// mask (0..255) -> canonical variant index 0..46
function autotile_index(mask) {
    return AUTOTILE_INDEX[autotile_mask(mask)];
}

// sprite name for a kind + raw mask: tile-<kind>-blobNN
function autotile_sprite_name(kind, mask) {
    var i = autotile_index(mask);
    return 'tile-' + kind + '-blob' + (i < 10 ? '0' + i : '' + i);
}

// mirror the mask north<->south (bit remap)
function autotile_flip_v(mask) {
    var m = 0;
    for (var i = 0; i < AUTOTILE_DIRS.length; i++) {
        var d = AUTOTILE_DIRS[i];
        if (mask & d.bit) { m |= flip_v_bit(d.bit); }
    }
    return m;
}
function flip_v_bit(bit) {
    switch (bit) {
        case 1: return 16; case 16: return 1;   // N <-> S
        case 2: return 8; case 8: return 2;     // NE <-> SE
        case 32: return 128; case 128: return 32; // SW <-> NW
        default: return bit;                    // E, W unchanged
    }
}
// mirror the mask east<->west
function autotile_flip_h(mask) {
    var m = 0;
    for (var i = 0; i < AUTOTILE_DIRS.length; i++) {
        var d = AUTOTILE_DIRS[i];
        if (mask & d.bit) { m |= flip_h_bit(d.bit); }
    }
    return m;
}
function flip_h_bit(bit) {
    switch (bit) {
        case 4: return 64; case 64: return 4;   // E <-> W
        case 2: return 128; case 128: return 2; // NE <-> NW
        case 8: return 32; case 32: return 8;   // SE <-> SW
        default: return bit;                    // N, S unchanged
    }
}

// terrain kind of a cell value: 'wall' for a raised wall, 'cut' for cut
// grass (including a carrot or a bush growing on cut grass), 'grass' for
// everything else (lowered walls and all objects sit on the plain field).
// Uses the engine's canonical predicates, read at call time (shared global
// scope).
function autotile_kind(cell) {
    if (cell === CELL_WALL) { return 'wall'; }
    if (is_cut_cell(cell)) { return 'cut'; }
    return 'grass';
}

// 8-neighbour mask of cell (x,y) in a cells grid (cells[y][x]); out-of-board
// neighbours count as same kind for grass, different for cut/wall. Review
// 2026-12-19: cut zones carry no lip border, so for grass a cut neighbour
// counts as the same field (no rim toward cut grass — only toward walls).
// asKind overrides the cell's own kind (the renderer uses it to draw the
// grass layer UNDER a cut/wall cell, so rounded chamfers show grass).
function autotile_cell_mask(w, h, cells, x, y, asKind) {
    var kind = asKind || autotile_kind(cells[y][x]);
    var mask = 0;
    for (var i = 0; i < AUTOTILE_DIRS.length; i++) {
        var d = AUTOTILE_DIRS[i];
        var nx = x + d.dx, ny = y + d.dy;
        var same;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
            same = (kind === 'grass'); // no artificial border for the field
        } else {
            var nk = autotile_kind(cells[ny][nx]);
            same = (kind === 'grass') ? (nk === 'grass' || nk === 'cut') : (nk === kind);
        }
        if (same) { mask |= d.bit; }
    }
    return mask;
}
