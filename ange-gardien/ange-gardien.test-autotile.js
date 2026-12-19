// M8 autotile test cases (SPEC §9.2), run in the scope of ange-gardien.test.js.
// Receives the usual (E, test, assert*, hand_map, solve_map) plus SPRITES_SRC
// (sprites-pixel-data.js source), META_SRC (sprites-pixel-meta.js source) and
// read_src (repo-file reader) so sprite presence can be checked against the
// packed data.

(function() {
    const A = {
        variants: E.AUTOTILE_VARIANTS, mask: E.autotile_mask, index: E.autotile_index,
        name: E.autotile_sprite_name, flipV: E.autotile_flip_v, flipH: E.autotile_flip_h,
        kind: E.autotile_kind, cellMask: E.autotile_cell_mask
    };
    const KINDS = ['grass', 'cut', 'wall'];

    function pad2(i) { return i < 10 ? '0' + i : '' + i; }

    // the ONE .px parser/serializer lives in tools/px_lib.js (shared with
    // tools/px_svg.js) — loaded here through read_src, no duplicated parsing
    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();
    // repo path -> { w, h, colors: '#rrggbb'|null grid }
    function px_of(path) {
        const px = PX.parse_px(path, read_src(path));
        return { w: px.w, h: px.h, colors: PX.px_colors(px) };
    }

    test('autotile: 47 canonical variants, sorted, unique, canonical', function() {
        assertEqual(A.variants.length, 47, 'variant count');
        for (let i = 1; i < A.variants.length; i++) {
            assertTrue(A.variants[i] > A.variants[i - 1], 'sorted+unique at ' + i);
        }
        for (const v of A.variants) {
            assertEqual(A.mask(v), v, 'variant ' + v + ' is canonical');
        }
    });

    test('autotile: all 256 masks map to a canonical variant, deterministically', function() {
        for (let m = 0; m < 256; m++) {
            const i = A.index(m);
            assertTrue(i >= 0 && i < 47, 'index range for mask ' + m);
            assertEqual(A.variants[i], A.mask(m), 'index points at the canonical mask of ' + m);
            assertEqual(A.index(m), A.index(A.mask(m)), 'idempotent for ' + m);
            assertEqual(A.index(m), A.index(m), 'deterministic for ' + m);
        }
    });

    test('autotile: N<->S and E<->W symmetry of the index', function() {
        // flipping a mask must yield the index of the flipped variant
        for (let m = 0; m < 256; m++) {
            const i = A.index(m);
            assertEqual(A.index(A.flipV(m)), A.index(A.flipV(A.variants[i])), 'flipV ' + m);
            assertEqual(A.index(A.flipH(m)), A.index(A.flipH(A.variants[i])), 'flipH ' + m);
        }
        // flips are involutions and preserve the bit count
        for (let m = 0; m < 256; m++) {
            assertEqual(A.flipV(A.flipV(m)), m, 'flipV involution ' + m);
            assertEqual(A.flipH(A.flipH(m)), m, 'flipH involution ' + m);
            const pc = function(x) { let n = 0; while (x) { n += x & 1; x >>= 1; } return n; };
            assertEqual(pc(A.flipV(m)), pc(m), 'flipV popcount ' + m);
            assertEqual(pc(A.flipH(m)), pc(m), 'flipH popcount ' + m);
        }
    });

    test('autotile: corner bits need both adjacent cardinals', function() {
        // NE alone (no N, no E) is canonicalized away
        assertEqual(A.mask(2), 0, 'NE without N/E');
        assertEqual(A.mask(1 | 4 | 2), 1 | 4 | 2, 'NE with N+E kept');
        assertEqual(A.mask(1 | 2), 1, 'NE with N only dropped');
        // mask 0 and 255 are the two extremes
        assertEqual(A.index(0), 0, 'mask 0 -> variant 00');
        assertEqual(A.index(255), 46, 'mask 255 -> variant 46');
        assertEqual(A.name('grass', 0), 'tile-grass-blob00');
        assertEqual(A.name('grass', 255), 'tile-grass-blob46');
        assertEqual(A.name('wall', 255), 'tile-wall-blob46');
    });

    test('autotile: kind mapping (wall / cut / grass)', function() {
        assertEqual(A.kind(E.CELL_WALL), 'wall');
        assertEqual(A.kind(E.CELL_CUT_GRASS), 'cut');
        const grassCells = [E.CELL_EMPTY, E.CELL_WALL_DOWN, E.CELL_BUSH, E.CELL_CARROT,
            E.CELL_START, E.CELL_MINE, E.CELL_TOGGLE, E.CELL_VEGETABLE];
        for (const c of grassCells) { assertEqual(A.kind(c), 'grass', 'cell ' + c); }
    });

    test('autotile: cell_mask on hand grids (out-of-board rules)', function() {
        // 3x3 all grass: every cell sees only grass (out-of-board = same) -> 255
        const g = E.fresh_grid(3, 3, E.CELL_EMPTY);
        assertEqual(A.cellMask(3, 3, g, 1, 1), 255, 'interior grass');
        assertEqual(A.cellMask(3, 3, g, 0, 0), 255, 'corner grass (out-of-board = same)');
        // 3x3 all cut: out-of-board = different -> corner sees E|SE|S only
        const c = E.fresh_grid(3, 3, E.CELL_CUT_GRASS);
        assertEqual(A.cellMask(3, 3, c, 0, 0), 4 | 8 | 16, 'corner cut');
        assertEqual(A.cellMask(3, 3, c, 1, 1), 255, 'interior cut');
        // one wall in a grass field: the grass cell to its west has no E bit
        const w = E.fresh_grid(3, 3, E.CELL_EMPTY);
        w[0][1] = E.CELL_WALL;
        assertEqual(A.cellMask(3, 3, w, 0, 0), 255 & ~4, 'grass west of wall loses E');
        assertEqual(A.cellMask(3, 3, w, 1, 0), 0, 'lone wall mask 0');
        // a raised wall next to a raised wall merges (E bit set)
        w[0][2] = E.CELL_WALL;
        assertEqual(A.cellMask(3, 3, w, 1, 0), 4, 'wall pair: W wall only -> E set, others grass');
        // toggle flip (wall -> wall_down) changes the neighbours' masks at once
        w[0][1] = E.CELL_WALL_DOWN;
        assertEqual(A.cellMask(3, 3, w, 0, 0), 255, 'lowered wall is grass again');
        assertEqual(A.cellMask(3, 3, w, 2, 0), 0, 'lone wall again once its W neighbour lowered');
        // review 2026-12-19: cut zones carry no border — for grass a cut neighbour
        // counts as the same field (mask bit set), for the cut cell itself only
        // cut neighbours count
        const gc = E.fresh_grid(3, 3, E.CELL_EMPTY);
        gc[0][1] = E.CELL_CUT_GRASS;
        assertEqual(A.cellMask(3, 3, gc, 0, 0), 255, 'grass next to cut: cut counts as same field');
        assertEqual(A.cellMask(3, 3, gc, 1, 0), 0, 'lone cut cell in a field: mask 0');
        gc[0][1] = E.CELL_WALL; gc[1][0] = E.CELL_CUT_GRASS;
        // E neighbour is a wall (different), S neighbour is cut (same for grass)
        assertEqual(A.cellMask(3, 3, gc, 0, 0), 255 & ~4, 'wall clears E bit, cut keeps S bit');
    });

    test('autotile: every one of the 47x3 variants has a packed sprite + .px + meta size', function() {
        const SPRITES = new Function(SPRITES_SRC + '\n;return SPRITES;')();
        const META = new Function(META_SRC + '\n;return SPRITES_META;')();
        for (const kind of KINDS) {
            for (let i = 0; i < 47; i++) {
                const n = 'tile-' + kind + '-blob' + pad2(i);
                assertTrue(!!SPRITES[n], 'SPRITES has ' + n);
                assertTrue(String(SPRITES[n]).indexOf('data:image/png;base64,') === 0, n + ' is a PNG data URI');
                assertTrue(!!META[n], 'META has ' + n);
                assertEqual(META[n].w, 32, n + ' width');
                assertEqual(META[n].h, kind === 'wall' ? 40 : 32, n + ' height');
                let px = null;
                try { px = read_src('sprites-pixel/' + n + '.px'); } catch (e) { /* missing */ }
                assertTrue(px !== null, 'sprites-pixel/' + n + '.px exists');
            }
        }
    });

    test('autotile: fill variant (blob46) is pixel-identical to the authored fill primitive', function() {
        const baseGrass = px_of('sprites-pixel/autotile/grass-fill.px');
        const vGrass = px_of('sprites-pixel/tile-grass-blob46.px');
        assertDeepEqual(vGrass.colors, baseGrass.colors, 'tile-grass-blob46 == autotile/grass-fill');
        const baseCut = px_of('sprites-pixel/autotile/cut-fill.px');
        const vCut = px_of('sprites-pixel/tile-cut-blob46.px');
        assertDeepEqual(vCut.colors, baseCut.colors, 'tile-cut-blob46 == autotile/cut-fill');
    });

    test('autotile: review 2026-12-19 — lone cut (blob00) is composed from the authored cut primitives (recessed, chamfered)', function() {
        const cutFill = px_of('sprites-pixel/autotile/cut-fill.px');
        const cutN = px_of('sprites-pixel/autotile/cut-n.px');
        const cutS = px_of('sprites-pixel/autotile/cut-s.px');
        const cutE = px_of('sprites-pixel/autotile/cut-e.px');
        const cutW = px_of('sprites-pixel/autotile/cut-w.px');
        const cutONW = px_of('sprites-pixel/autotile/cut-onw.px');
        const cutONE = px_of('sprites-pixel/autotile/cut-one.px');
        const cutOSW = px_of('sprites-pixel/autotile/cut-osw.px');
        const cutOSE = px_of('sprites-pixel/autotile/cut-ose.px');
        // mask 255 (all neighbours cut): no edges, no corners -> plain fill
        assertDeepEqual(px_of('sprites-pixel/tile-cut-blob46.px').colors, cutFill.colors, 'blob46 == cut fill');
        // lone cut (mask 0): 4 outer corners with a 2px chamfer = 12 transparent px
        const lone = px_of('sprites-pixel/tile-cut-blob00.px');
        const transparent = lone.colors.reduce(function(n, row) {
            return n + row.filter(function(c) { return c === null; }).length;
        }, 0);
        assertEqual(transparent, 12, 'lone cut chamfer transparent px');
        // N edge: grass stems overhang the rim (rows 0..1) then a DEEP shadow
        // (rows 2..4) — light from the TOP, hole lowered; pixels straight from cut-n
        assertEqual(lone.colors[0][10], cutN.colors[0][10], 'cut N rim row 0 = cut-n row 0');
        assertEqual(lone.colors[2][10], cutN.colors[2][10], 'cut N shadow row 2 = cut-n row 2');
        assertEqual(lone.colors[3][10], cutN.colors[3][10], 'cut N shadow row 3 = cut-n row 3');
        assertEqual(lone.colors[4][10], cutN.colors[4][10], 'cut N shadow row 4 = cut-n row 4');
        assertTrue(cutN.colors[0][10] !== null && cutN.colors[2][10] !== cutN.colors[0][10],
            'cut-n art: opaque stem, shadow darker than stem');
        // S edge: 1px lit lip from cut-s; E/W edges: no treatment (top light)
        assertEqual(lone.colors[31][10], cutS.colors[31][10], 'cut S lit lip = cut-s row 31');
        assertTrue(cutS.colors[31][10] !== null && cutS.colors[31][10] !== cutFill.colors[31][10],
            'cut-s art: lit lip differs from the fill');
        assertEqual(lone.colors[10][0], cutFill.colors[10][0], 'cut W = plain fill (no side shadow)');
        assertEqual(lone.colors[10][31], cutFill.colors[10][31], 'cut E = plain fill (no side lip)');
        assertTrue(cutE.colors[10][31] === null && cutW.colors[10][0] === null,
            'cut-e / cut-w primitives are fully transparent (no side treatment)');
        // chamfer pixels are at the 4 outer corners, straight from the oXX primitives
        assertTrue(lone.colors[0][0] === null && lone.colors[0][1] === null && lone.colors[1][0] === null, 'NW chamfer');
        assertTrue(lone.colors[0][31] === null && lone.colors[0][30] === null && lone.colors[1][31] === null, 'NE chamfer');
        assertTrue(lone.colors[31][0] === null && lone.colors[31][1] === null && lone.colors[30][0] === null, 'SW chamfer');
        assertTrue(lone.colors[31][31] === null && lone.colors[31][30] === null && lone.colors[30][31] === null, 'SE chamfer');
        assertEqual(lone.colors[0][0], cutONW.colors[0][0], 'NW chamfer px = cut-onw');
        assertEqual(lone.colors[0][31], cutONE.colors[0][31], 'NE chamfer px = cut-one');
        assertEqual(lone.colors[31][0], cutOSW.colors[31][0], 'SW chamfer px = cut-osw');
        assertEqual(lone.colors[31][31], cutOSE.colors[31][31], 'SE chamfer px = cut-ose');
        // top corners carry stems next to the chamfer (from the oXX primitives)
        assertEqual(lone.colors[0][2], cutONW.colors[0][2], 'NW corner stem = cut-onw');
        assertTrue(cutONW.colors[0][2] !== null, 'cut-onw paints a stem next to the chamfer');
        assertEqual(lone.colors[0][29], cutONE.colors[0][29], 'NE corner stem = cut-one');
        assertTrue(cutONE.colors[0][29] !== null, 'cut-one paints a stem next to the chamfer');
    });

    test('autotile: wall outer corners chamfered (transparent), junction sides plain fill', function() {
        const wallFill = px_of('sprites-pixel/autotile/wall-fill.px');
        const wallW = px_of('sprites-pixel/autotile/wall-w.px');
        const lone = px_of('sprites-pixel/tile-wall-blob00.px');
        const transparent = lone.colors.reduce(function(n, row) {
            return n + row.filter(function(c) { return c === null; }).length;
        }, 0);
        assertEqual(transparent, 12, 'lone wall chamfer transparent px (top face only)');
        // E neighbour wall (mask 4): no e edge -> col 31 is plain fill, not outline
        const g = px_of('sprites-pixel/tile-wall-blob' + pad2(A.index(4)) + '.px');
        assertEqual(g.colors[10][31], wallFill.colors[10][31], 'no E outline vs wall neighbour (seamless fill)');
        assertEqual(g.colors[10][0], wallW.colors[10][0], 'W outline vs grass kept (straight from wall-w)');
        assertTrue(wallW.colors[10][0] !== null && wallW.colors[10][0] !== wallFill.colors[10][0],
            'wall-w art: the outline differs from the fill');
    });

    test('wall-down: same pixel pattern as the raised lone-wall top, colors blended 50% with the grass fill', function() {
        const lone = px_of('sprites-pixel/tile-wall-blob00.px'); // composed lone-wall variant (32x40)
        const down = px_of('sprites-pixel/wall-down.px');
        assertEqual(down.w, 32, 'width');
        assertEqual(down.h, 32, 'height (flush — no front face, no overflow)');
        // the blend target is the authored grass fill, not a hardcoded hex
        const gfill = px_of('sprites-pixel/autotile/grass-fill.px');
        const gc = gfill.colors[10][10];
        assertTrue(gc !== null, 'grass fill opaque at 10,10');
        const GRASS = [1, 3, 5].map(function(i) { return parseInt(gc.substr(i, 2), 16); });
        const blend = function(c) {
            const a = [1, 3, 5].map(function(i) { return parseInt(c.substr(i, 2), 16); });
            return '#' + a.map(function(v, i) {
                return Math.round((v + GRASS[i]) / 2).toString(16).padStart(2, '0');
            }).join('');
        };
        let transparent = 0;
        for (let y = 0; y < 32; y++) {
            for (let x = 0; x < 32; x++) {
                const lc = lone.colors[y][x]; // top face of the raised lone wall
                if (lc === null) {
                    // chamfer px: stays transparent in the slab (grass under shows through)
                    assertTrue(down.colors[y][x] === null, 'chamfer transparent at ' + x + ',' + y);
                    transparent++;
                } else {
                    assertTrue(down.colors[y][x] !== null, 'opaque at ' + x + ',' + y);
                    assertEqual(down.colors[y][x], blend(lc),
                        'blend at ' + x + ',' + y + ': ' + down.colors[y][x] + ' vs ' + blend(lc));
                }
            }
        }
        assertEqual(transparent, 12, 'same 12 chamfer px as the lone-wall variant');
    });

    test('toudou: camera-locked anims + distinct direction sprites, no baked halo, no eat frames', function() {
        const SPRITES = new Function(SPRITES_SRC + '\n;return SPRITES;')();
        const META = new Function(META_SRC + '\n;return SPRITES_META;')();
        const LOCKED = ['idle', 'win', 'dizzy'];   // always facing the camera: base sprite only
        const DIRS = ['blink', 'air'];              // directional: base (front/down) + up/right/left
        const hmirror = function(g) { return g.map(function(row) { return row.slice().reverse(); }); };
        // gold = exactly the halo.px palette: the floating halo is the only gold
        // allowed in a toudou sprite (derived from the authored halo, not hex)
        const halo = px_of('sprites-pixel/halo.px');
        const golds = {};
        halo.colors.forEach(function(row) { row.forEach(function(c) { if (c !== null) { golds[c] = true; } }); });
        assertTrue(Object.keys(golds).length >= 2, 'halo.px carries the gold palette');
        // face colors = the non-body, non-outline colors in the face band of the
        // base sprite (layout-agnostic, palette-agnostic)
        function face_colors(base) {
            const freq = {};
            base.colors.forEach(function(row) {
                row.forEach(function(c) { if (c !== null) { freq[c] = (freq[c] || 0) + 1; } });
            });
            const ranked = Object.keys(freq).sort(function(a, b) { return freq[b] - freq[a]; });
            const body = ranked[0], outline = ranked[1];
            const face = {};
            for (let y = 9; y <= 15; y++) {
                for (let x = 2; x <= 21; x++) {
                    const c = base.colors[y][x];
                    if (c !== null && c !== body && c !== outline) { face[c] = true; }
                }
            }
            return face;
        }
        function has_face(g, face) {
            for (let y = 0; y < g.h; y++) {
                for (let x = 0; x < g.w; x++) {
                    if (g.colors[y][x] !== null && (g.colors[y][x] in face)) { return true; }
                }
            }
            return false;
        }
        // eat has no special frames anymore
        assertTrue(!SPRITES['toudou-eat'], 'no toudou-eat sprite');
        for (const anim of LOCKED.concat(DIRS)) {
            const base = px_of('sprites-pixel/toudou-' + anim + '.px');
            assertEqual(base.w, 24, anim + ' width');
            assertEqual(base.h, 24, anim + ' height');
            assertTrue(!!SPRITES['toudou-' + anim], 'SPRITES toudou-' + anim);
            // no baked gold halo ring in the top rows (only the floating halo.px)
            for (let y = 0; y < 4; y++) {
                for (let x = 0; x < 24; x++) {
                    assertTrue(!(base.colors[y][x] in golds),
                        anim + ' no baked halo px at ' + x + ',' + y);
                }
            }
        }
        for (const anim of LOCKED) {
            for (const d of ['up', 'down', 'left', 'right']) {
                assertTrue(!SPRITES['toudou-' + anim + '-' + d], 'camera-locked ' + anim + ' has no -' + d);
            }
        }
        for (const anim of DIRS) {
            assertTrue(!SPRITES['toudou-' + anim + '-down'], anim + ': down = base front view, no -down file');
            const base = px_of('sprites-pixel/toudou-' + anim + '.px');
            for (const d of ['up', 'right', 'left']) {
                const name = 'toudou-' + anim + '-' + d;
                assertTrue(!!SPRITES[name], 'SPRITES ' + name);
                assertEqual(META[name].w, 24, name + ' w');
                assertEqual(META[name].h, 24, name + ' h');
            }
            const up = px_of('sprites-pixel/toudou-' + anim + '-up.px');
            const right = px_of('sprites-pixel/toudou-' + anim + '-right.px');
            const left = px_of('sprites-pixel/toudou-' + anim + '-left.px');
            // up = back view: none of the base sprite's face colors anywhere
            const face = face_colors(base);
            // blink draws its closed eyes in the outline color, so the face band
            // can hold a single face color (the cheek) — at least one is required
            assertTrue(Object.keys(face).length >= 1, anim + ' base has face colors in the face band');
            assertTrue(has_face(base, face), anim + ' base itself shows its face');
            assertTrue(!has_face(up, face), anim + '-up has no face px anywhere');
            // left = mirror of right; right differs from base (face shifted)
            assertDeepEqual(left.colors, hmirror(right.colors), anim + '-left == hmirror(-right)');
            assertTrue(JSON.stringify(right.colors) !== JSON.stringify(base.colors), anim + '-right is distinct from base');
        }
    });

    test('autotile: asKind override (grass layer under cut/wall cells)', function() {
        const w = E.fresh_grid(3, 3, E.CELL_EMPTY);
        w[0][1] = E.CELL_WALL; w[0][2] = E.CELL_WALL;
        // same cell as wall: only the E neighbour (also a wall) counts -> mask 4
        assertEqual(A.cellMask(3, 3, w, 1, 0), 4, 'as wall');
        // same cell seen as grass (the layer drawn under the wall): the E wall is
        // different for grass -> E bit cleared, everything else grass/out -> same
        assertEqual(A.cellMask(3, 3, w, 1, 0, 'grass'), 255 & ~4, 'as grass');
    });

    test('autotile: wall variants are 40px, front face only when S is not a wall', function() {
        // blob46 = mask 255 (S set): rows 32..39 continue the top face (rows 24..31)
        const full = px_of('sprites-pixel/tile-wall-blob46.px');
        assertEqual(full.h, 40, 'blob46 height');
        for (let y = 0; y < 8; y++) {
            assertDeepEqual(full.colors[32 + y], full.colors[24 + y], 'merged front row ' + y);
        }
        // blob00 = mask 0 (S unset): rows 32..39 are the authored front strip
        const lone = px_of('sprites-pixel/tile-wall-blob00.px');
        const front = px_of('sprites-pixel/autotile/wall-front.px');
        assertEqual(front.w, 32, 'front width');
        assertEqual(front.h, 8, 'front height');
        for (let y = 0; y < 8; y++) {
            assertDeepEqual(lone.colors[32 + y], front.colors[y], 'lone wall front row ' + y);
        }
    });

    test('autotile: real generated maps only use packed variants (and do use wall/cut)', function() {
        const SPRITES = new Function(SPRITES_SRC + '\n;return SPRITES;')();
        let sawWall = 0, sawCut = 0, checked = 0;
        for (let tier = 0; tier <= 10; tier++) {
            for (let seed = 1; seed <= 4; seed++) {
                const map = E.generate_map(tier, seed, null);
                for (let y = 0; y < map.h; y++) {
                    for (let x = 0; x < map.w; x++) {
                        const k = A.kind(map.cells[y][x]);
                        if (k === 'wall') { sawWall++; }
                        if (k === 'cut') { sawCut++; }
                        const n = A.name(k, A.cellMask(map.w, map.h, map.cells, x, y));
                        assertTrue(!!SPRITES[n], 'map t' + tier + ' s' + seed + ' cell ' + x + ',' + y + ' -> ' + n);
                        checked++;
                    }
                }
            }
        }
        assertTrue(sawWall > 0, 'scan saw raised walls');
        assertTrue(sawCut > 0, 'scan saw cut grass');
        assertTrue(checked > 500, 'checked enough cells, got ' + checked);
    });
})();
