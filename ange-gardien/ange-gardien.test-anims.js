// M11 (SPEC §9.3) ANIMS data tests, run in the scope of ange-gardien.test.js.
// Receives the usual (E, test, assert*, hand_map, solve_map) plus SPRITES_SRC
// and read_src. Covers the exit criterion: every ANIMS frame exists in the
// packed data with matching sizes, plus the player semantics (loop wrap,
// one-shot clamp, dir selection, reduced motion).

(function() {
    const A = new Function(read_src('ange-gardien-anims.js') +
        '\n;return { ANIMS: ANIMS, anim_frames: anim_frames, anim_frame: anim_frame, anim_frame_phase: anim_frame_phase, anim_duration: anim_duration };')();
    const SPRITES = new Function(SPRITES_SRC + '\n;return SPRITES;')();
    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();

    // every frame list of an anim (base + each dir list)
    function allLists(name) {
        const a = A.ANIMS[name];
        const lists = [a.frames];
        if (a.dirs) {
            for (const d of Object.keys(a.dirs)) { lists.push(a.dirs[d]); }
        }
        return lists;
    }

    // repo path -> { w, h, colors: '#rrggbb'|null grid }
    function px_of(path) {
        const px = PX.parse_px(path, read_src(path));
        return { w: px.w, h: px.h, colors: PX.px_colors(px) };
    }
    const hmirror = function(g) { return g.map(function(row) { return row.slice().reverse(); }); };

    // split a frame name into { root, dir, suffix }: 'toudou-air-up-f2' ->
    // { root: 'toudou-air', dir: 'up', suffix: '-f2' }. Family roots never
    // contain a dir word, so the lazy match is unambiguous for this set.
    function split_frame(name) {
        const m = name.match(/^(toudou-.+?)(-(?:up|down|left|right))?(-f[0-9]+)?$/);
        return { root: m[1], dir: m[2] ? m[2].slice(1) : null, suffix: m[3] || '' };
    }

    test('anims: every ANIMS frame exists in the packed atlas with matching sizes', function() {
        let checked = 0;
        for (const name of Object.keys(A.ANIMS)) {
            const a = A.ANIMS[name];
            assertTrue(a.frames.length > 0, name + ' has frames');
            assertTrue(a.fps > 0, name + ' fps > 0');
            assertTrue(typeof a.loop === 'boolean', name + ' loop flag');
            for (const frames of allLists(name)) {
                // all frames of one list share their size (no draw-rect jumps)
                let w = 0, h = 0;
                for (const frame of frames) {
                    assertTrue(!!SPRITES[frame], name + ': SPRITES ' + frame);
                    const px = PX.parse_px(frame, read_src('sprites-pixel/' + frame + '.px'));
                    assertEqual(SPRITES[frame].w, px.w, frame + ' atlas w matches .px');
                    assertEqual(SPRITES[frame].h, px.h, frame + ' atlas h matches .px');
                    if (w === 0) { w = px.w; h = px.h; }
                    assertEqual(px.w, w, frame + ' same width as its list');
                    assertEqual(px.h, h, frame + ' same height as its list');
                    checked++;
                }
            }
        }
        // 36 frame slots across the 10 Toudou anims (M11 Toudou portion)
        assertTrue(checked >= 36, 'all anim frames checked (' + checked + ')');
    });

    test('anims: hop cycle is 4 frames per direction; front-only anims have no dirs', function() {
        const hop = A.ANIMS.toudou_hop;
        assertEqual(hop.frames.length, 4, 'hop base cycle length');
        for (const d of ['up', 'right', 'left']) {
            assertEqual(hop.dirs[d].length, 4, 'hop ' + d + ' cycle length');
        }
        for (const name of ['toudou_idle', 'toudou_anticipate', 'toudou_land', 'toudou_turn',
                            'toudou_eat', 'toudou_dizzy', 'toudou_win', 'toudou_poof']) {
            assertTrue(!A.ANIMS[name].dirs, name + ' is front-only (no dirs)');
        }
        // the land one-shot reuses the hop landing squash (no duplicate file)
        assertDeepEqual(A.ANIMS.toudou_land.frames, ['toudou-air-f4'], 'land reuses air-f4');
    });

    test('anims: M12 slice 8 — the landing squash is deeper than idle (ears pressed down, body wider, overall flatter)', function() {
        // semantic pin on the landing pose (owner request 2026-12-22): the
        // correspondence test already pins generator <-> .px pixel-exact; this
        // guards the INTENT — hop f4 (all 4 directions, aliased by
        // toudou_land) and win f3 must read as a harder squash than idle.
        function shape(name) {
            const g = px_of('sprites-pixel/' + name + '.px').colors;
            let top = 99, bot = -1, bodyW = 0;
            for (let y = 0; y < g.length; y++) {
                let x0 = 99, x1 = -1;
                for (let x = 0; x < g[y].length; x++) {
                    if (g[y][x] === null) { continue; }
                    if (y < top) { top = y; }
                    if (y > bot) { bot = y; }
                    if (x < x0) { x0 = x; }
                    if (x > x1) { x1 = x; }
                }
                // body rows only (below the shared head, whose bottom outline
                // is row 17 in every frame): the head dominates the full
                // silhouette width, so the squash must be pinned on the body
                if (y >= 18 && x1 >= 0) { bodyW = Math.max(bodyW, x1 - x0 + 1); }
            }
            return { top: top, bot: bot, bodyW: bodyW };
        }
        const idle = shape('toudou-idle');
        for (const name of ['toudou-air-f4', 'toudou-air-up-f4', 'toudou-air-right-f4',
                            'toudou-air-left-f4', 'toudou-win-f3']) {
            const land = shape(name);
            assertTrue(land.top > idle.top,
                name + ': ears pressed down (top row ' + land.top + ' > idle ' + idle.top + ')');
            assertTrue(land.bodyW > idle.bodyW,
                name + ': body wider (' + land.bodyW + ' > idle ' + idle.bodyW + ')');
        }
        // overall flatter — front views only: the back view's TAIL legitimately
        // hangs to the same bottom row as idle's body outline (back-view
        // identity), so its bottom is pinned to not go BELOW idle's instead
        for (const name of ['toudou-air-f4', 'toudou-air-right-f4',
                            'toudou-air-left-f4', 'toudou-win-f3']) {
            const land = shape(name);
            assertTrue(land.bot < idle.bot,
                name + ': overall flatter (bottom row ' + land.bot + ' < idle ' + idle.bot + ')');
        }
        assertTrue(shape('toudou-air-up-f4').bot <= idle.bot,
            'toudou-air-up-f4: tail bottom not below idle (' + shape('toudou-air-up-f4').bot + ' <= ' + idle.bot + ')');
    });

    test('anims: anim_frame picks by time, loop wrap, one-shot clamp, reduced motion', function() {
        // reduced motion collapses every anim to its first frame
        assertEqual(A.anim_frame('toudou_dizzy', null, 99999, true), 'toudou-dizzy', 'reduced -> first frame');
        assertEqual(A.anim_frame('toudou_hop', 'up', 99999, true), 'toudou-air-up', 'reduced dir -> first frame');
        // looping anims wrap (dizzy: 3 frames at 3 fps)
        assertEqual(A.anim_frame('toudou_dizzy', null, 0, false), 'toudou-dizzy', 't=0 -> f1');
        assertEqual(A.anim_frame('toudou_dizzy', null, 400, false), 'toudou-dizzy-f2', 't=400 -> f2');
        assertEqual(A.anim_frame('toudou_dizzy', null, 1000, false), 'toudou-dizzy', 'loop wraps at 1000ms');
        // one-shots clamp on their last frame (eat: 2 frames at 5 fps)
        assertEqual(A.anim_frame('toudou_eat', null, 100, false), 'toudou-eat', 'eat t=100 -> f1');
        assertEqual(A.anim_frame('toudou_eat', null, 300, false), 'toudou-eat-f2', 'eat t=300 -> f2');
        assertEqual(A.anim_frame('toudou_eat', null, 99999, false), 'toudou-eat-f2', 'eat clamps on f2');
        // dir selection: a listed dir uses its dirs list, down/null the base
        assertEqual(A.anim_frame('toudou_hop', 'right', 0, false), 'toudou-air-right', 'hop right f1');
        assertEqual(A.anim_frame('toudou_hop', 'down', 0, false), 'toudou-air', 'hop down = base');
        assertEqual(A.anim_frame('toudou_hop', null, 0, false), 'toudou-air', 'hop null dir = base');
        // unknown anim / negative time never crash
        assertEqual(A.anim_frame('nope', null, 0, false), null, 'unknown anim -> null');
        assertEqual(A.anim_frame('toudou_win', null, -50, false), 'toudou-win', 'negative t -> first frame');
    });

    test('anims: anim_duration matches frames/fps, dir-aware', function() {
        assertEqual(A.anim_duration('toudou_eat'), 400, 'eat = 2 frames at 5 fps');
        assertEqual(A.anim_duration('toudou_poof'), 500, 'poof = 5 frames at 10 fps (slice 10 interpolated shrink)');
        assertEqual(A.anim_duration('nope'), 0, 'unknown anim -> 0');
        // a dir-specific list drives its own duration (thermos review 2026-12-21)
        assertEqual(A.anim_duration('toudou_hop', 'up'), 4 / 18 * 1000, 'hop up = its 4-frame dir list at 18 fps');
        assertEqual(A.anim_duration('toudou_blink', 'left'), A.anim_duration('toudou_blink'), 'blink left = base length (1 frame)');
    });

    test('anims: M12 slice 10 — poof interpolates a monotonically shrinking cloud', function() {
        const frames = ['toudou-poof', 'toudou-poof-f2', 'toudou-poof-f3',
            'toudou-poof-f4', 'toudou-poof-f5'];
        assertDeepEqual(A.ANIMS.toudou_poof.frames, frames,
            'the two added poses sit between the big and small clouds');
        const areas = frames.slice(1).map(function(name) {
            const g = px_of('sprites-pixel/' + name + '.px').colors;
            let area = 0;
            for (let y = 0; y < g.length; y++) {
                for (let x = 0; x < g[y].length; x++) {
                    if (g[y][x] !== null) { area++; }
                }
            }
            return area;
        });
        for (let i = 1; i < areas.length; i++) {
            assertTrue(areas[i] < areas[i - 1],
                frames[i + 1] + ' has less cloud area than ' + frames[i] +
                ' (' + areas[i] + ' < ' + areas[i - 1] + ')');
        }
    });

    test('anims: anim_frame_phase maps a 0..1 phase onto the frame list (hop arc quarters)', function() {
        assertEqual(A.anim_frame_phase('toudou_hop', null, 0, false), 'toudou-air', 'phase 0 -> f1');
        assertEqual(A.anim_frame_phase('toudou_hop', null, 0.24, false), 'toudou-air', 'phase <0.25 -> f1');
        assertEqual(A.anim_frame_phase('toudou_hop', null, 0.25, false), 'toudou-air-f2', 'phase 0.25 -> f2');
        assertEqual(A.anim_frame_phase('toudou_hop', null, 0.5, false), 'toudou-air-f3', 'phase 0.5 -> f3');
        assertEqual(A.anim_frame_phase('toudou_hop', null, 0.75, false), 'toudou-air-f4', 'phase 0.75 -> f4');
        assertEqual(A.anim_frame_phase('toudou_hop', null, 1, false), 'toudou-air-f4', 'phase 1 clamps on the last frame');
        assertEqual(A.anim_frame_phase('toudou_hop', 'left', 0.5, false), 'toudou-air-left-f3', 'dir list honored');
        assertEqual(A.anim_frame_phase('toudou_hop', null, 0.5, true), 'toudou-air', 'reduced -> first frame');
        assertEqual(A.anim_frame_phase('nope', null, 0.5, false), null, 'unknown anim -> null');
        // out-of-range phases clamp instead of crashing
        assertEqual(A.anim_frame_phase('toudou_hop', null, -1, false), 'toudou-air', 'negative phase -> f1');
        assertEqual(A.anim_frame_phase('toudou_hop', null, 2, false), 'toudou-air-f4', 'phase >1 -> last frame');
    });

    test('anims: generator <-> ANIMS <-> committed .px correspondence, pixel-exact, bidirectional', function() {
        // every ANIMS frame slot (dedup across anims and dir lists)
        const slots = {};
        for (const name of Object.keys(A.ANIMS)) {
            for (const list of allLists(name)) {
                for (const f of list) { slots[f] = true; }
            }
        }
        // generated[f] = produced by a generator loaded here (pixel-compared
        // below); declared[f] = authored elsewhere, referenced by ANIMS
        // (alias/original). Thermos review 2026-12-21: the old prefix
        // whitelist let any unchecked slot (e.g. a boom-typo) pass.
        const generated = {}, declared = {}, staticFrames = {};
        /* ---- Toudou family: gen_toudou.gjs ---- */
        const GEN = new Function(read_src('graphics-lab/gen_toudou.gjs') +
            '\n;return { GAME_FRAMES: GAME_FRAMES, checkSeal: checkSeal };')();
        for (const fr of GEN.GAME_FRAMES) {
            generated[fr.name] = true;
            assertTrue(!!slots[fr.name], 'generator frame ' + fr.name + ' is referenced by ANIMS');
            const g = fr.draw();
            assertDeepEqual(GEN.checkSeal(g, fr.name), [], fr.name + ' seal');
            const committed = px_of('sprites-pixel/' + fr.name + '.px');
            assertDeepEqual(committed.colors, g, fr.name + ': generated grid == committed .px');
        }
        /* ---- Coin family (M11b): gen_coin_spin.gjs authors f2/f3/f4; f1 is
           the M7 authored original (declared, referenced-by-ANIMS only) ---- */
        const COIN = new Function(read_src('graphics-lab/gen_shared.js') +
            read_src('graphics-lab/gen_coin_spin.gjs') +
            '\n;return { spinFrames: spinFrames, checkSeal: GEN_SHARED.checkSeal, COMMON: COMMON };')();
        for (const tier of [1, 2, 3]) {
            declared['coin-' + tier] = true;
            assertTrue(!!slots['coin-' + tier], 'coin-' + tier + ' (f1 original) is referenced by ANIMS');
            const f1 = px_of('sprites-pixel/coin-' + tier + '.px');
            const frames = COIN.spinFrames(tier, f1.colors);
            const grids = [frames.f2, frames.f3, frames.f4];
            const names = ['f2', 'f3', 'f4'];
            for (let i = 0; i < 3; i++) {
                const name = 'coin-' + tier + '-' + names[i];
                generated[name] = true;
                assertTrue(!!slots[name], name + ' is referenced by ANIMS');
                assertDeepEqual(COIN.checkSeal(grids[i], name, COIN.COMMON.o), [], name + ' seal');
                const committed = px_of('sprites-pixel/' + name + '.px');
                assertDeepEqual(committed.colors, grids[i], name + ': generated grid == committed .px');
            }
        }
        /* ---- FX families (M11b): gen_fx.gjs — ONE manifest drives the
           contact sheet, the emission and this test (thermos review
           2026-12-21: no parallel frame registries to drift apart).
           emit !== false -> committed .px verified pixel-exact here;
           emit === false -> declared alias/original (star/carrot/toggle/
           arrow, authored elsewhere, shown on the sheet for context). ---- */
        const FX = new Function(read_src('graphics-lab/gen_shared.js') +
            read_src('graphics-lab/gen_fx.gjs') +
            '\n;return { fxManifest: fxManifest, checkSeal: GEN_SHARED.checkSeal };')();
        const manifest = FX.fxManifest(
            px_of('sprites-pixel/star.px').colors,
            px_of('sprites-pixel/carrot.px').colors,
            px_of('sprites-pixel/toggle.px').colors,
            px_of('sprites-pixel/arrow.px').colors);
        for (const e of manifest) {
            if (e.emit === false) {
                declared[e.name] = true;
                assertTrue(!!slots[e.name], e.name + ' (declared alias/original) is referenced by ANIMS');
                continue;
            }
            generated[e.name] = true;
            assertTrue(!!slots[e.name], e.name + ' is referenced by ANIMS');
            const committed = px_of('sprites-pixel/' + e.name + '.px');
            assertDeepEqual(committed.colors, e.grid, e.name + ': generated grid == committed .px');
            if (e.seal) {
                assertDeepEqual(FX.checkSeal(e.grid, e.name, e.seal), [], e.name + ' seal');
            }
        }
        /* ---- Ambient families (M12): gen_ambient.gjs — tuft/flower/sun
           frames are derived from the committed M7 f1 originals (passed in);
           the CLOUD family is fully procedural (circle union rasterized here,
           owner request 2026-12-21) and STATIC in-game since the same day
           (owner decision: no anim, no drift, one sprite per cloud) — those
           frames are referenced by the renderer's CLOUD_SPRITES list, not by
           ANIMS. All families are outline-less -> no seal check. ---- */
        // render-bg.js only defines prototype methods at load time, so a
        // Renderer shim is enough to read its CLOUD_SPRITES list
        const BGSRC = new Function('var Renderer = function() {};'
            + read_src('ange-gardien-render-bg.js')
            + '\n;return { CLOUD_SPRITES: CLOUD_SPRITES };')();
        const staticSprites = {};
        for (const s of BGSRC.CLOUD_SPRITES) { staticSprites[s] = true; }
        const AMB = new Function(read_src('graphics-lab/gen_shared.js') +
            read_src('graphics-lab/gen_ambient.gjs') +
            '\n;return { ambientManifest: ambientManifest, cloudProblems: cloudProblems };')();
        const ambManifest = AMB.ambientManifest(
            px_of('sprites-pixel/tuft.px').colors,
            px_of('sprites-pixel/flower-1.px').colors,
            px_of('sprites-pixel/flower-2.px').colors,
            px_of('sprites-pixel/sun.px').colors);
        for (const e of ambManifest) {
            if (e.emit === false) {
                declared[e.name] = true;
                assertTrue(!!slots[e.name], e.name + ' (declared original) is referenced by ANIMS');
                continue;
            }
            generated[e.name] = true;
            if (e.static) {
                // static in-game sprite (the four clouds): referenced by the
                // renderer's CLOUD_SPRITES list, not by ANIMS
                staticFrames[e.name] = true;
                assertTrue(!!staticSprites[e.name], e.name + ' is in the renderer CLOUD_SPRITES list');
            } else {
                assertTrue(!!slots[e.name], e.name + ' is referenced by ANIMS');
            }
            const committed = px_of('sprites-pixel/' + e.name + '.px');
            assertDeepEqual(committed.colors, e.grid, e.name + ': generated grid == committed .px');
            // Thermos review 2026-12-21: run the generator's own silhouette
            // hygiene checks here too — the pixel correspondence alone cannot
            // catch a silhouette regression when generator and committed data
            // agree (both wrong together)
            if (e.baseline !== undefined) {
                assertDeepEqual(AMB.cloudProblems(e.grid, e.baseline, e.name), [],
                    e.name + ' cloud silhouette hygiene (support + no isolated pixels)');
            }
        }
        /* ---- Butterfly family (M12 slice 13): gen_butterfly.gjs — BOTH
           frames authored in the generator (ASCII rows); ONE flap cycle
           shared by the ambient_butterfly_fly (14 fps) and
           ambient_butterfly_rest (1 fps) anims. Outline-less -> no seal
           check; the generator's own hygiene (one 4-connected component +
           exact horizontal symmetry) runs here too, like the clouds. ---- */
        const BF = new Function(read_src('graphics-lab/gen_shared.js') +
            read_src('graphics-lab/gen_butterfly.gjs') +
            '\n;return { butterflyManifest: butterflyManifest, butterflyProblems: butterflyProblems };')();
        for (const e of BF.butterflyManifest()) {
            generated[e.name] = true;
            assertTrue(!!slots[e.name], e.name + ' is referenced by ANIMS');
            const committed = px_of('sprites-pixel/' + e.name + '.px');
            assertDeepEqual(committed.colors, e.grid, e.name + ': generated grid == committed .px');
            assertDeepEqual(BF.butterflyProblems(e.grid, e.name), [],
                e.name + ' silhouette hygiene (connectivity + symmetry)');
        }
        /* ---- mine blink aliases (M11b): mine/mine-armed are declared
           originals (gen_mine2.gjs, not loaded here); the blink overlay
           relies on IDENTICAL alpha geometry — assert that invariant ---- */        for (const name of ['mine', 'mine-armed']) {
            declared[name] = true;
            assertTrue(!!slots[name], name + ' (mine_blink alias) is referenced by ANIMS');
        }
        const mineIdle = px_of('sprites-pixel/mine.px');
        const mineArmed = px_of('sprites-pixel/mine-armed.px');
        assertEqual(mineIdle.w, mineArmed.w, 'mine/mine-armed same width');
        assertEqual(mineIdle.h, mineArmed.h, 'mine/mine-armed same height');
        const maskDiff = [];
        for (let y = 0; y < mineIdle.h; y++) {
            for (let x = 0; x < mineIdle.w; x++) {
                if ((mineIdle.colors[y][x] === null) !== (mineArmed.colors[y][x] === null)) {
                    maskDiff.push(x + ',' + y);
                }
            }
        }
        assertDeepEqual(maskDiff, [], 'mine and mine-armed share their alpha mask (seamless blink overlay)');
        /* ---- bidirectional completeness: every ANIMS slot is generated or
           declared, and every generated frame is referenced by ANIMS ---- */
        for (const f of Object.keys(slots)) {
            assertTrue(!!generated[f] || !!declared[f],
                'ANIMS frame ' + f + ' is generator-checked or a declared alias/original');
        }
        for (const f of Object.keys(generated)) {
            assertTrue(!!slots[f] || !!staticFrames[f],
                'generated frame ' + f + ' is referenced by ANIMS or the static sprite list');
        }
    });

    test('anims: Toudou sprite families derived from ANIMS — directional views, front-only families, no baked halo (moved from test-autotile.js)', function() {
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
        // group every ANIMS frame slot by family root; a family is DIRECTIONAL
        // iff at least one anim WITH dirs references it (the land one-shot
        // aliases the directional air family without being directional itself).
        // Scoped to the toudou-* families (the coin spin frames are 16x16 and
        // follow their own generator check above).
        const families = {};
        for (const name of Object.keys(A.ANIMS)) {
            const a = A.ANIMS[name];
            for (const list of allLists(name)) {
                for (const f of list) {
                    if (f.indexOf('toudou-') !== 0) { continue; }
                    const p = split_frame(f);
                    if (!families[p.root]) { families[p.root] = { directional: false, frames: {} }; }
                    families[p.root].frames[f] = true;
                    if (a.dirs) { families[p.root].directional = true; }
                }
            }
        }
        // every family file: 24x24, present in SPRITES, no baked gold up top
        for (const root of Object.keys(families)) {
            for (const f of Object.keys(families[root].frames)) {
                const base = px_of('sprites-pixel/' + f + '.px');
                assertEqual(base.w, 24, f + ' width');
                assertEqual(base.h, 24, f + ' height');
                assertTrue(!!SPRITES[f], 'SPRITES ' + f);
                for (let y = 0; y < 4; y++) {
                    for (let x = 0; x < 24; x++) {
                        assertTrue(!(base.colors[y][x] in golds), f + ' no baked halo px at ' + x + ',' + y);
                    }
                }
            }
        }
        // directional anims: per dir list, compared AGAINST THE BASE LIST BY
        // INDEX (no hardcoded family/suffix tables — thermos review 2026-12-21)
        for (const name of Object.keys(A.ANIMS)) {
            const a = A.ANIMS[name];
            if (!a.dirs) { continue; }
            for (const d of Object.keys(a.dirs)) {
                assertEqual(a.dirs[d].length, a.frames.length, name + ' ' + d + ' list length matches base');
                for (let i = 0; i < a.frames.length; i++) {
                    const bp = split_frame(a.frames[i]);
                    assertTrue(bp.dir === null, a.frames[i] + ' base frame carries no dir infix');
                    assertTrue(!SPRITES[bp.root + '-down' + bp.suffix],
                        'no -down file for ' + bp.root + bp.suffix + ' (down = base front view)');
                    const base = px_of('sprites-pixel/' + a.frames[i] + '.px');
                    const df = px_of('sprites-pixel/' + a.dirs[d][i] + '.px');
                    assertTrue(!!SPRITES[a.dirs[d][i]], 'SPRITES ' + a.dirs[d][i]);
                    if (d === 'up') {
                        // up = back view: none of the base sprite's face colors anywhere
                        const face = face_colors(base);
                        // blink draws its closed eyes in the outline color, so the face
                        // band can hold a single face color (the cheek) — at least one required
                        assertTrue(Object.keys(face).length >= 1, a.frames[i] + ' base has face colors in the face band');
                        assertTrue(has_face(base, face), a.frames[i] + ' base itself shows its face');
                        assertTrue(!has_face(df, face), a.dirs[d][i] + ' (up) has no face px anywhere');
                    } else if (d === 'left') {
                        // left = exact mirror of right, compared by index
                        const right = px_of('sprites-pixel/' + a.dirs.right[i] + '.px');
                        assertDeepEqual(df.colors, hmirror(right.colors), a.dirs[d][i] + ' == hmirror(-right)');
                    } else if (d === 'right') {
                        assertTrue(JSON.stringify(df.colors) !== JSON.stringify(base.colors),
                            a.dirs[d][i] + ' is distinct from base (face shifted)');
                    }
                }
            }
        }
        // front-only families: no dir-variant file exists for any of their frames
        for (const root of Object.keys(families)) {
            if (families[root].directional) { continue; }
            for (const f of Object.keys(families[root].frames)) {
                const p = split_frame(f);
                assertTrue(p.dir === null, f + ' (front-only family) carries no dir infix');
                for (const d of ['up', 'down', 'left', 'right']) {
                    assertTrue(!SPRITES[p.root + '-' + d + p.suffix],
                        'front-only ' + f + ' has no -' + d + ' variant');
                }
            }
        }
    });
})();
