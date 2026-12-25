
(function() {
    const A = {
        variants: E.AUTOTILE_VARIANTS, mask: E.autotile_mask, index: E.autotile_index,
        name: E.autotile_sprite_name, flipV: E.autotile_flip_v, flipH: E.autotile_flip_h,
        kind: E.autotile_kind, cellMask: E.autotile_cell_mask
    };
    const KINDS = ['grass', 'cut', 'wall'];

    function pad2(i) { return i < 10 ? '0' + i : '' + i; }

    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();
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
        for (let m = 0; m < 256; m++) {
            assertEqual(A.flipV(A.flipV(m)), m, 'flipV involution ' + m);
            assertEqual(A.flipH(A.flipH(m)), m, 'flipH involution ' + m);
            const pc = function(x) { let n = 0; while (x) { n += x & 1; x >>= 1; } return n; };
            assertEqual(pc(A.flipV(m)), pc(m), 'flipV popcount ' + m);
            assertEqual(pc(A.flipH(m)), pc(m), 'flipH popcount ' + m);
        }
    });

    test('autotile: corner bits need both adjacent cardinals', function() {
        assertEqual(A.mask(2), 0, 'NE without N/E');
        assertEqual(A.mask(1 | 4 | 2), 1 | 4 | 2, 'NE with N+E kept');
        assertEqual(A.mask(1 | 2), 1, 'NE with N only dropped');
        assertEqual(A.index(0), 0, 'mask 0 -> variant 00');
        assertEqual(A.index(255), 46, 'mask 255 -> variant 46');
        assertEqual(A.name('grass', 0), 'tile-grass-blob00');
        assertEqual(A.name('grass', 255), 'tile-grass-blob46');
        assertEqual(A.name('wall', 255), 'tile-wall-blob46');
    });

    test('autotile: kind mapping (wall / cut / grass)', function() {
        assertEqual(A.kind(E.CELL_WALL), 'wall');
        assertEqual(A.kind(E.CELL_CUT_GRASS), 'cut');
        assertEqual(A.kind(E.CELL_CARROT_CUT), 'cut', 'a carrot on cut grass is cut terrain');
        assertEqual(A.kind(E.CELL_BUSH_CUT), 'cut', 'a bush on cut grass is cut terrain');
        const grassCells = [E.CELL_EMPTY, E.CELL_WALL_DOWN, E.CELL_BUSH, E.CELL_CARROT,
            E.CELL_START, E.CELL_MINE, E.CELL_TOGGLE, E.CELL_VEGETABLE];
        for (const c of grassCells) { assertEqual(A.kind(c), 'grass', 'cell ' + c); }
    });

    test('autotile: cell_mask on hand grids (out-of-board rules)', function() {
        const g = E.fresh_grid(3, 3, E.CELL_EMPTY);
        assertEqual(A.cellMask(3, 3, g, 1, 1), 255, 'interior grass');
        assertEqual(A.cellMask(3, 3, g, 0, 0), 255, 'corner grass (out-of-board = same)');
        const c = E.fresh_grid(3, 3, E.CELL_CUT_GRASS);
        assertEqual(A.cellMask(3, 3, c, 0, 0), 4 | 8 | 16, 'corner cut');
        assertEqual(A.cellMask(3, 3, c, 1, 1), 255, 'interior cut');
        const w = E.fresh_grid(3, 3, E.CELL_EMPTY);
        w[0][1] = E.CELL_WALL;
        assertEqual(A.cellMask(3, 3, w, 0, 0), 255 & ~4, 'grass west of wall loses E');
        assertEqual(A.cellMask(3, 3, w, 1, 0), 0, 'lone wall mask 0');
        w[0][2] = E.CELL_WALL;
        assertEqual(A.cellMask(3, 3, w, 1, 0), 4, 'wall pair: W wall only -> E set, others grass');
        w[0][1] = E.CELL_WALL_DOWN;
        assertEqual(A.cellMask(3, 3, w, 0, 0), 255, 'lowered wall is grass again');
        assertEqual(A.cellMask(3, 3, w, 2, 0), 0, 'lone wall again once its W neighbour lowered');
        const gc = E.fresh_grid(3, 3, E.CELL_EMPTY);
        gc[0][1] = E.CELL_CUT_GRASS;
        assertEqual(A.cellMask(3, 3, gc, 0, 0), 255, 'grass next to cut: cut counts as same field');
        assertEqual(A.cellMask(3, 3, gc, 1, 0), 0, 'lone cut cell in a field: mask 0');
        gc[0][1] = E.CELL_WALL; gc[1][0] = E.CELL_CUT_GRASS;
        assertEqual(A.cellMask(3, 3, gc, 0, 0), 255 & ~4, 'wall clears E bit, cut keeps S bit');
    });

    test('autotile: every one of the 47x3 variants has a packed sprite + .px + frame size', function() {
        const SPRITES = new Function(SPRITES_SRC + '\n;return SPRITES;')();
        for (const kind of KINDS) {
            for (let i = 0; i < 47; i++) {
                const n = 'tile-' + kind + '-blob' + pad2(i);
                assertTrue(!!SPRITES[n], 'SPRITES has ' + n);
                assertTrue(SPRITES[n] && typeof SPRITES[n].x === 'number' && typeof SPRITES[n].w === 'number',
                    n + ' is a frames-table rect (M10 atlas)');
                assertEqual(SPRITES[n].w, 32, n + ' width');
                assertEqual(SPRITES[n].h, kind === 'wall' ? 40 : 32, n + ' height');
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

    test('autotile: M12 slice 5 grass blobs are rim-only — transparent fill, rims kept toward walls', function() {
        // the field interior comes from bake_grass_field (render-grass.js), not
        // from the tiles: the fill primitive and the full-mask variant must be
        // fully transparent, while a rim variant (blob00, isolated cell) keeps
        // its border pixels; cut/wall fills are untouched
        function opaqueCount(g) {
            let n = 0;
            for (const row of g.colors) { for (const c of row) { if (c !== null) { n++; } } }
            return n;
        }
        assertEqual(opaqueCount(px_of('sprites-pixel/autotile/grass-fill.px')), 0,
            'grass-fill primitive fully transparent');
        assertEqual(opaqueCount(px_of('sprites-pixel/tile-grass-blob46.px')), 0,
            'full-mask grass variant (blob46, mask 0xff) fully transparent');
        const rim = opaqueCount(px_of('sprites-pixel/tile-grass-blob00.px'));
        assertTrue(rim > 100, 'isolated-cell grass variant (blob00, mask 0x0) keeps its rim (' + rim + ' px)');
        for (let i = 0; i < 47; i++) {
            const g = px_of('sprites-pixel/tile-grass-blob' + pad2(i) + '.px');
            for (let y = 4; y <= 27; y++) {
                for (let x = 4; x <= 27; x++) {
                    assertTrue(g.colors[y][x] === null,
                        'blob' + pad2(i) + ' center band transparent at ' + x + ',' + y);
                }
            }
        }
        assertTrue(px_of('sprites-pixel/autotile/cut-fill.px').colors[10][10] !== null,
            'cut fill still opaque (untouched by M12 slice 5)');
        assertTrue(px_of('sprites-pixel/autotile/wall-fill.px').colors[10][10] !== null,
            'wall fill still opaque (untouched by M12 slice 5)');
    });

    test('autotile: gen_grass.js correspondence — committed primitives are the generator fixed point', function() {
        const GEN = new Function(read_src('graphics-lab/gen_grass.js') +
            '\n;return { repaint: repaint, NAMES: NAMES, TONES: TONES };')();
        const BG = new Function(read_src('ange-gardien-render-grass.js')
            + '\n;return { GRASS_LADDER: GRASS_LADDER };')();
        assertDeepEqual(BG.GRASS_LADDER.slice(0, GEN.TONES.length), GEN.TONES,
            'render-grass.js GRASS_LADDER dark end == gen_grass.js TONES, in order');
        for (const name of GEN.NAMES) {
            const committed = px_of('sprites-pixel/autotile/grass-' + name + '.px').colors;
            const once = GEN.repaint(name, committed);
            assertDeepEqual(once, committed,
                'grass-' + name + '.px matches the generator output (fixed point)');
            assertDeepEqual(GEN.repaint(name, once), once,
                'grass-' + name + ' repaint is idempotent (re-run rewrites identical content)');
        }
    });

    test('autotile: gen_cut.js correspondence — generated primitives == committed cut-*.px, pixel-exact', function() {
        const GEN = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_cut.js') +
            '\n;return { buildPrims: buildPrims, STYLE_LISSIERE: STYLE_LISSIERE };')();
        const prims = GEN.buildPrims(GEN.STYLE_LISSIERE);
        for (const pn of Object.keys(prims)) {
            const committed = px_of('sprites-pixel/autotile/cut-' + pn + '.px');
            assertDeepEqual(committed.colors, prims[pn],
                'cut-' + pn + ': generated grid == committed .px');
        }
    });

    test('autotile: gen_wall.js correspondence — generated primitives == committed wall-*.px, pixel-exact', function() {
        const GEN = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_wall.js') +
            '\n;return { buildPrimitives: buildPrimitives, loadFootData: loadFootData, STYLE_MOSSY: STYLE_MOSSY };')();
        // Same input main() reads on the CLI, injected through read_src.
        const data = GEN.loadFootData(PX, function(name) {
            return read_src('sprites-pixel/autotile/' + name);
        });
        const prims = GEN.buildPrimitives(GEN.STYLE_MOSSY, data);
        for (const pn of ['fill', 'front', 'frontw', 'fronte', 'n', 'e', 's', 'w',
                          'onw', 'one', 'ose', 'osw', 'inw', 'ine', 'ise', 'isw']) {
            const committed = px_of('sprites-pixel/autotile/wall-' + pn + '.px');
            assertDeepEqual(committed.colors, prims[pn],
                'wall-' + pn + ': generated grid == committed .px');
        }
    });

    test('autotile: lone cut « lisière » — soil floor, grass fringes on all sides, rounded corners', function() {
        const cutFill = px_of('sprites-pixel/autotile/cut-fill.px');
        const cutN = px_of('sprites-pixel/autotile/cut-n.px');
        const cutS = px_of('sprites-pixel/autotile/cut-s.px');
        const cutW = px_of('sprites-pixel/autotile/cut-w.px');
        const cutE = px_of('sprites-pixel/autotile/cut-e.px');
        const isGrass = function(c) {
            return c === '#5cb544' || c === '#4a9c38' || c === '#74cc58' || c === '#a5e3ae';
        };
        const isSoil = function(c) { return c !== null && !isGrass(c); };
        const rgbSum = function(c) {
            return parseInt(c.slice(1, 3), 16) + parseInt(c.slice(3, 5), 16) + parseInt(c.slice(5, 7), 16);
        };
        assertDeepEqual(px_of('sprites-pixel/tile-cut-blob46.px').colors, cutFill.colors, 'blob46 == cut fill');
        const lone = px_of('sprites-pixel/tile-cut-blob00.px');
        assertEqual(lone.colors[0][10], cutN.colors[0][10], 'cut N rim row 0 = cut-n row 0');
        assertEqual(lone.colors[4][10], cutN.colors[4][10], 'cut N shadow row 4 = cut-n row 4');
        assertTrue(cutN.colors[0][10] !== null, 'cut-n art: row 0 opaque (roots overhang)');
        const rimTones = {};
        for (let x = 0; x < 32; x++) {
            rimTones[cutN.colors[0][x]] = true;
            rimTones[cutN.colors[1][x]] = true;
        }
        assertTrue(Object.keys(rimTones).length >= 3, 'cut-n art: jagged roots (several tones in rows 0..1)');
        assertTrue(rgbSum(cutN.colors[4][10]) < rgbSum(cutN.colors[0][10]),
            'cut-n art: deep shadow darker than roots');
        assertEqual(lone.colors[31][10], cutS.colors[31][10], 'cut S fringe row 31 = cut-s row 31');
        assertTrue(isGrass(lone.colors[31][10]), 'cut S fringe: bottom row is grass');
        assertTrue(isGrass(cutS.colors[31][10]) && cutS.colors[31][10] !== cutFill.colors[31][10],
            'cut-s art: grass fringe differs from the soil fill');
        const sTones = {};
        for (let x = 8; x < 24; x++) { sTones[lone.colors[28][x]] = true; sTones[lone.colors[29][x]] = true; }
        assertTrue(Object.keys(sTones).length >= 3, 'cut S fringe: jagged top edge (several tones in rows 28..29)');
        assertDeepEqual(lone.colors[27].slice(8, 24), cutFill.colors[27].slice(8, 24),
            'cut S rim: no shadow strip (row 27 = plain soil fill)');
        assertEqual(lone.colors[10][0], cutW.colors[10][0], 'cut W fringe col 0 = cut-w col 0');
        assertEqual(lone.colors[10][31], cutE.colors[10][31], 'cut E fringe col 31 = cut-e col 31');
        assertTrue(isGrass(lone.colors[10][0]) && isGrass(lone.colors[10][31]),
            'cut W/E fringes: side columns are grass');
        assertTrue(cutW.colors[10][1] !== null, 'cut-w art: fringe has depth (not a single column)');
        assertTrue(cutE.colors[10][30] !== null, 'cut-e art: fringe has depth (not a single column)');
        const wTones = {};
        for (let y = 8; y < 24; y++) { wTones[lone.colors[y][2]] = true; wTones[lone.colors[y][3]] = true; }
        assertTrue(Object.keys(wTones).length >= 3, 'cut W fringe: jagged reach (several tones in cols 2..3)');
        assertTrue(cutW.colors[10][4] === null && cutE.colors[10][27] === null,
            'cut W/E art: thin shadow line (fringe ends before col 4 / col 27)');
        const isShadow = function(c) { return c === '#4a3524' || c === '#5d4630' || c === '#3d2c1e'; };
        assertTrue(isShadow(lone.colors[5][5]), 'cut corner: (5,5) shadow hugging the dirt arc');
        assertTrue(isGrass(lone.colors[3][3]), 'cut corner: (3,3) grass blades wrap outside the shadow');
        assertTrue(lone.colors[2][2] === null, 'cut corner: (2,2) null — field shows at the outer corner');
        assertTrue(isSoil(lone.colors[7][7]), 'cut corner: (7,7) inside the dirt arc');
        for (let y = 0; y <= 2; y++) {
            for (let x = 0; x <= 2; x++) {
                const c = lone.colors[y][x];
                assertTrue(c === null || isGrass(c), 'cut corner: no brown outside the round at ' + x + ',' + y);
            }
        }
        for (let y = 8; y < 24; y++) {
            for (let x = 8; x < 24; x++) {
                assertTrue(lone.colors[y][x] !== null, 'cut middle opaque at ' + x + ',' + y);
            }
        }
        const inner = px_of('sprites-pixel/tile-cut-blob' + pad2(A.index(65)) + '.px');
        assertTrue(isGrass(inner.colors[0][0]), 'cut inner corner: tuft at (0,0) is grass');
        // Regression guard: the NE/SE/SW inner-corner primitives must not
        // be empty — a coordinate-mirroring bug in gen_cut.js innerBuild made
        // them paint nothing, collapsing 27 cut variants into identical art
        for (const pn of ['ine', 'ise', 'isw']) {
            const prim = px_of('sprites-pixel/autotile/cut-' + pn + '.px');
            let painted = 0;
            for (let y = 0; y < 32; y++) {
                for (let x = 0; x < 32; x++) { if (prim.colors[y][x] !== null) { painted++; } }
            }
            assertTrue(painted > 0, 'cut-' + pn + ' primitive paints its tuft (' + painted + ' px)');
        }
        const innerNE = px_of('sprites-pixel/tile-cut-blob' + pad2(A.index(1 | 4)) + '.px');
        assertTrue(isGrass(innerNE.colors[0][31]), 'cut inner corner NE: tuft at (31,0)');
        const innerSE = px_of('sprites-pixel/tile-cut-blob' + pad2(A.index(4 | 16)) + '.px');
        assertTrue(isGrass(innerSE.colors[31][31]), 'cut inner corner SE: tuft at (31,31)');
        const innerSW = px_of('sprites-pixel/tile-cut-blob' + pad2(A.index(16 | 64)) + '.px');
        assertTrue(isGrass(innerSW.colors[31][0]), 'cut inner corner SW: tuft at (0,31)');
    });

    test('autotile: wall outer corners only at true convex corners, junctions straight (F1 border)', function() {
        const wallFill = px_of('sprites-pixel/autotile/wall-fill.px');
        const wallW = px_of('sprites-pixel/autotile/wall-w.px');
        const wallN = px_of('sprites-pixel/autotile/wall-n.px');
        const lone = px_of('sprites-pixel/tile-wall-blob00.px');
        const countNull = function(rows) {
            return rows.reduce(function(n, row) {
                return n + row.filter(function(c) { return c === null; }).length;
            }, 0);
        };
        assertEqual(countNull(lone.colors.slice(0, 32)), 6, 'lone top face: 2 north chamfers only');
        assertEqual(countNull(lone.colors.slice(32)), 6, 'lone front: 2 cap rim notches');
        const g = px_of('sprites-pixel/tile-wall-blob' + pad2(A.index(4)) + '.px');
        assertEqual(g.colors[10][31], wallFill.colors[10][31], 'no E outline vs wall neighbour (seamless fill)');
        assertEqual(g.colors[10][0], wallW.colors[10][0], 'W outline vs grass kept (straight from wall-w)');
        assertTrue(wallW.colors[10][0] !== null && wallW.colors[10][0] !== wallFill.colors[10][0],
            'wall-w art: the outline differs from the fill');
        assertEqual(g.colors[0][31], wallN.colors[0][31], 'N edge runs straight through the E junction');
        const eHalf = g.colors.slice(0, 32).map(function(r) { return r.slice(16); });
        assertEqual(countNull(eHalf), 0, 'no chamfer notches on the junction (E) side');
    });

    test('wall-down: lone-wall top blended 50% with the canonical grass tone + bottom corner radius', function() {
        const lone = px_of('sprites-pixel/tile-wall-blob00.px');
        const down = px_of('sprites-pixel/wall-down.px');
        assertEqual(down.w, 32, 'width');
        assertEqual(down.h, 32, 'height (flush — no front face, no overflow)');
        const CANONICAL_GRASS_TONE = '#5cb544';
        const packSrc = read_src('tools/px_pack.js');
        const toneMatch = /WALL_DOWN_GRASS_TONE = '(#[0-9a-f]{6})'/.exec(packSrc);
        assertTrue(!!toneMatch, 'WALL_DOWN_GRASS_TONE found in tools/px_pack.js');
        assertEqual(toneMatch[1], CANONICAL_GRASS_TONE,
            'packer blend tone is the canonical grass tone');
        const bgSrc = read_src('ange-gardien-render-grass.js');
        const baseMatch = /GRASS_BASE = '(#[0-9a-f]{6})'/.exec(bgSrc);
        assertTrue(!!baseMatch, 'GRASS_BASE found in ange-gardien-render-grass.js');
        assertEqual(baseMatch[1], CANONICAL_GRASS_TONE,
            'renderer GRASS_BASE matches the packer blend tone');
        const gc = CANONICAL_GRASS_TONE;
        const GRASS = [1, 3, 5].map(function(i) { return parseInt(gc.substr(i, 2), 16); });
        const blend = function(c) {
            const a = [1, 3, 5].map(function(i) { return parseInt(c.substr(i, 2), 16); });
            return '#' + a.map(function(v, i) {
                return Math.round((v + GRASS[i]) / 2).toString(16).padStart(2, '0');
            }).join('');
        };
        const southChamfer = {};
        for (const x of [0, 1, 30, 31]) { southChamfer['31,' + x] = true; }
        for (const x of [0, 31]) { southChamfer['30,' + x] = true; }
        let transparent = 0;
        for (let y = 0; y < 32; y++) {
            for (let x = 0; x < 32; x++) {
                const lc = lone.colors[y][x];
                const key = y + ',' + x;
                if (lc === null || southChamfer[key]) {
                    assertTrue(down.colors[y][x] === null, 'chamfer transparent at ' + key);
                    transparent++;
                } else {
                    assertTrue(down.colors[y][x] !== null, 'opaque at ' + key);
                    assertEqual(down.colors[y][x], blend(lc),
                        'blend at ' + key + ': ' + down.colors[y][x] + ' vs ' + blend(lc));
                }
            }
        }
        assertEqual(transparent, 12, '6 north-chamfer px + 6 bottom-corner radius px');
    });

    test('autotile: cut junctions straight (same border rule as walls)', function() {
        const cutN = px_of('sprites-pixel/autotile/cut-n.px');
        const cutS = px_of('sprites-pixel/autotile/cut-s.px');
        const countNull = function(rows) {
            return rows.reduce(function(n, row) {
                return n + row.filter(function(c) { return c === null; }).length;
            }, 0);
        };
        const g = px_of('sprites-pixel/tile-cut-blob' + pad2(A.index(4)) + '.px');
        assertEqual(g.colors[0][31], cutN.colors[0][31], 'cut N rim straight through the E junction');
        assertEqual(g.colors[31][31], cutS.colors[31][31], 'cut S lip straight through the E junction');
        const eHalf = g.colors.map(function(r) { return r.slice(16); });
        assertEqual(countNull(eHalf), 0, 'no chamfer notches on the junction (E) side');
        const wInner = g.colors.map(function(r) { return r.slice(8, 16); });
        assertEqual(countNull(wInner), 0, 'no notches away from the corner on the W side');
    });

    test('autotile: asKind override (grass layer under cut/wall cells)', function() {
        const w = E.fresh_grid(3, 3, E.CELL_EMPTY);
        w[0][1] = E.CELL_WALL; w[0][2] = E.CELL_WALL;
        assertEqual(A.cellMask(3, 3, w, 1, 0), 4, 'as wall');
        assertEqual(A.cellMask(3, 3, w, 1, 0, 'grass'), 255 & ~4, 'as grass');
    });

    test('autotile: wall variants are 40px, front face only when S is not a wall', function() {
        const full = px_of('sprites-pixel/tile-wall-blob46.px');
        assertEqual(full.h, 40, 'blob46 height');
        for (let y = 0; y < 8; y++) {
            assertDeepEqual(full.colors[32 + y], full.colors[24 + y], 'merged front row ' + y);
        }
        const lone = px_of('sprites-pixel/tile-wall-blob00.px');
        const front = px_of('sprites-pixel/autotile/wall-front.px');
        const frontw = px_of('sprites-pixel/autotile/wall-frontw.px');
        const fronte = px_of('sprites-pixel/autotile/wall-fronte.px');
        assertEqual(front.w, 32, 'front width');
        assertEqual(front.h, 8, 'front height');
        for (let y = 0; y < 8; y++) {
            const row = lone.colors[32 + y];
            assertDeepEqual(row.slice(0, 4), frontw.colors[y].slice(0, 4), 'lone front row ' + y + ' left cap');
            assertDeepEqual(row.slice(4, 28), front.colors[y].slice(4, 28), 'lone front row ' + y + ' middle');
            assertDeepEqual(row.slice(28), fronte.colors[y].slice(28), 'lone front row ' + y + ' right cap');
        }
        const run = px_of('sprites-pixel/tile-wall-blob' + pad2(A.index(68)) + '.px');
        for (let y = 0; y < 8; y++) {
            assertDeepEqual(run.colors[32 + y], front.colors[y], 'run interior front row ' + y + ' = middle');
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
