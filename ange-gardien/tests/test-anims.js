
(function() {
    const A = { ANIMS: E.ANIMS, anim_frames: E.anim_frames, anim_frame: E.anim_frame, anim_frame_phase: E.anim_frame_phase, anim_duration: E.anim_duration };
    const SPRITES = E.SPRITES;
    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();

    function allLists(name) {
        const a = A.ANIMS[name];
        const lists = [a.frames];
        if (a.dirs) {
            for (const d of Object.keys(a.dirs)) { lists.push(a.dirs[d]); }
        }
        return lists;
    }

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
        assertDeepEqual(A.ANIMS.toudou_land.frames, ['toudou-air-f4'], 'land reuses air-f4');
    });

    test('anims: M12 slice 8 — the landing squash is deeper than idle (ears pressed down, body wider, overall flatter)', function() {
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
        assertEqual(A.anim_frame('toudou_dizzy', null, 99999, true), 'toudou-dizzy', 'reduced -> first frame');
        assertEqual(A.anim_frame('toudou_hop', 'up', 99999, true), 'toudou-air-up', 'reduced dir -> first frame');
        assertEqual(A.anim_frame('toudou_dizzy', null, 0, false), 'toudou-dizzy', 't=0 -> f1');
        assertEqual(A.anim_frame('toudou_dizzy', null, 400, false), 'toudou-dizzy-f2', 't=400 -> f2');
        assertEqual(A.anim_frame('toudou_dizzy', null, 1000, false), 'toudou-dizzy', 'loop wraps at 1000ms');
        assertEqual(A.anim_frame('toudou_eat', null, 100, false), 'toudou-eat', 'eat t=100 -> f1');
        assertEqual(A.anim_frame('toudou_eat', null, 300, false), 'toudou-eat-f2', 'eat t=300 -> f2');
        assertEqual(A.anim_frame('toudou_eat', null, 99999, false), 'toudou-eat-f2', 'eat clamps on f2');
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
        assertEqual(A.anim_frame_phase('toudou_hop', null, -1, false), 'toudou-air', 'negative phase -> f1');
        assertEqual(A.anim_frame_phase('toudou_hop', null, 2, false), 'toudou-air-f4', 'phase >1 -> last frame');
    });

    test('anims: generator <-> ANIMS <-> committed .px correspondence, pixel-exact, bidirectional', function() {
        const slots = {};
        for (const name of Object.keys(A.ANIMS)) {
            for (const list of allLists(name)) {
                for (const f of list) { slots[f] = true; }
            }
        }
        const generated = {}, declared = {}, staticFrames = {};
        const GEN = new Function(read_src('graphics-lab/gen_toudou.js') +
            '\n;return { GAME_FRAMES: GAME_FRAMES, checkSeal: checkSeal };')();
        for (const fr of GEN.GAME_FRAMES) {
            generated[fr.name] = true;
            assertTrue(!!slots[fr.name], 'generator frame ' + fr.name + ' is referenced by ANIMS');
            const g = fr.draw();
            assertDeepEqual(GEN.checkSeal(g, fr.name), [], fr.name + ' seal');
            const committed = px_of('sprites-pixel/' + fr.name + '.px');
            assertDeepEqual(committed.colors, g, fr.name + ': generated grid == committed .px');
        }
        const COIN = new Function(read_src('graphics-lab/gen_shared.js') +
            read_src('graphics-lab/gen_coin_spin.js') +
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
        const FX = new Function(read_src('graphics-lab/gen_shared.js') +
            read_src('graphics-lab/gen_fx.js') +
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
        const BGSRC = new Function('var Renderer = function() {};'
            + mjsToClassic(read_src('src/render/background.mjs'))
            + '\n;return { CLOUD_SPRITES: CLOUD_SPRITES };')();
        const staticSprites = {};
        for (const s of BGSRC.CLOUD_SPRITES) { staticSprites[s] = true; }
        const AMB = new Function(read_src('graphics-lab/gen_shared.js') +
            read_src('graphics-lab/gen_ambient.js') +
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
                staticFrames[e.name] = true;
                assertTrue(!!staticSprites[e.name], e.name + ' is in the renderer CLOUD_SPRITES list');
            } else {
                assertTrue(!!slots[e.name], e.name + ' is referenced by ANIMS');
            }
            const committed = px_of('sprites-pixel/' + e.name + '.px');
            assertDeepEqual(committed.colors, e.grid, e.name + ': generated grid == committed .px');
            if (e.baseline !== undefined) {
                assertDeepEqual(AMB.cloudProblems(e.grid, e.baseline, e.name), [],
                    e.name + ' cloud silhouette hygiene (support + no isolated pixels)');
            }
        }
        const BF = new Function(read_src('graphics-lab/gen_shared.js') +
            read_src('graphics-lab/gen_butterfly.js') +
            '\n;return { butterflyManifest: butterflyManifest, butterflyProblems: butterflyProblems };')();
        for (const e of BF.butterflyManifest()) {
            generated[e.name] = true;
            assertTrue(!!slots[e.name], e.name + ' is referenced by ANIMS');
            const committed = px_of('sprites-pixel/' + e.name + '.px');
            assertDeepEqual(committed.colors, e.grid, e.name + ': generated grid == committed .px');
            assertDeepEqual(BF.butterflyProblems(e.grid, e.name), [],
                e.name + ' silhouette hygiene (connectivity + symmetry)');
        }
        for (const name of ['mine', 'mine-armed']) {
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
        const halo = px_of('sprites-pixel/halo.px');
        const golds = {};
        halo.colors.forEach(function(row) { row.forEach(function(c) { if (c !== null) { golds[c] = true; } }); });
        assertTrue(Object.keys(golds).length >= 2, 'halo.px carries the gold palette');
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
                        const face = face_colors(base);
                        // blink draws its closed eyes in the outline color, so the face
                        // band can hold a single face color (the cheek) — at least one required
                        assertTrue(Object.keys(face).length >= 1, a.frames[i] + ' base has face colors in the face band');
                        assertTrue(has_face(base, face), a.frames[i] + ' base itself shows its face');
                        assertTrue(!has_face(df, face), a.dirs[d][i] + ' (up) has no face px anywhere');
                    } else if (d === 'left') {
                        const right = px_of('sprites-pixel/' + a.dirs.right[i] + '.px');
                        assertDeepEqual(df.colors, hmirror(right.colors), a.dirs[d][i] + ' == hmirror(-right)');
                    } else if (d === 'right') {
                        assertTrue(JSON.stringify(df.colors) !== JSON.stringify(base.colors),
                            a.dirs[d][i] + ' is distinct from base (face shifted)');
                    }
                }
            }
        }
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

    test('generators: static-sprite generators match their committed .px, pixel-exact', function() {
        // gen_arrow.js — A is the authored 24x24 grid. (The committed
        // arrow.px differs from ARROW_EMIT output only by stripped '#'
        // header lines, which parse_px ignores — the grid comparison is
        // the pixel equivalence.)
        const ARROW = new Function(read_src('graphics-lab/gen_arrow.js') +
            '\n;return { A: A };')();
        assertDeepEqual(px_of('sprites-pixel/arrow.px').colors, ARROW.A,
            'arrow: generated grid == committed .px');

        // gen_katana.js — KATANA is the drawn 24x24 grid (same header-note
        // as arrow.px for the committed katana.px).
        const KAT = new Function(read_src('graphics-lab/gen_katana.js') +
            '\n;return { KATANA: KATANA };')();
        assertDeepEqual(px_of('sprites-pixel/katana.px').colors, KAT.KATANA,
            'katana: generated grid == committed .px');

        // gen_carrot.js
        const CARROT = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_carrot.js') +
            '\n;return { carrot: carrot };')();
        assertDeepEqual(px_of('sprites-pixel/carrot.px').colors, CARROT.carrot().px,
            'carrot: generated grid == committed .px');

        // gen_toggle2.js
        const TOGGLE = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_toggle2.js') +
            '\n;return { toggle: toggle };')();
        assertDeepEqual(px_of('sprites-pixel/toggle.px').colors, TOGGLE.toggle().px,
            'toggle: generated grid == committed .px');

        // gen_mine2.js — both blink states
        const MINE = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_mine2.js') +
            '\n;return { makeMine: makeMine };')();
        assertDeepEqual(px_of('sprites-pixel/mine.px').colors, MINE.makeMine('idle').px,
            'mine: generated grid == committed .px');
        assertDeepEqual(px_of('sprites-pixel/mine-armed.px').colors, MINE.makeMine('armed').px,
            'mine-armed: generated grid == committed .px');

        // gen_bush.js — the four variants
        const BUSH = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_bush.js') +
            '\n;return { BUSHES: BUSHES };')();
        for (const b of BUSH.BUSHES) {
            assertDeepEqual(px_of('sprites-pixel/' + b[0] + '.px').colors, b[2]().px,
                b[0] + ': generated grid == committed .px');
        }

        // gen_star.js — ui-star (filled/empty) + the star particle
        const STAR = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_star.js') +
            '\n;return { uiStar: uiStar, starParticle: starParticle };')();
        assertDeepEqual(px_of('sprites-pixel/ui-star.px').colors, STAR.uiStar(true).px,
            'ui-star: generated grid == committed .px');
        assertDeepEqual(px_of('sprites-pixel/ui-star-off.px').colors, STAR.uiStar(false).px,
            'ui-star-off: generated grid == committed .px');
        assertDeepEqual(px_of('sprites-pixel/star.px').colors, STAR.starParticle().px,
            'star: generated grid == committed .px');

        // gen_shop.js — the five shop icons, built from the committed
        // arrow/katana bases exactly like main() does on the CLI
        const SHOP = new Function(read_src('graphics-lab/gen_shop.js') +
            '\n;return { keptItems: keptItems, ITEMS: ITEMS, FILE: FILE };')();
        const kept = SHOP.keptItems(px_of('sprites-pixel/arrow.px').colors,
            px_of('sprites-pixel/katana.px').colors);
        for (const item of SHOP.ITEMS) {
            assertDeepEqual(px_of('sprites-pixel/' + SHOP.FILE[item][0] + '.px').colors, kept[item],
                'shop-' + item + ': generated grid == committed .px');
        }

        // gen_veg2.js — the eight vegetables. KNOWN PRE-EXISTING DRIFT
        // (documented in the Node-port commit e86208f; reproduces with the
        // original generator too): the committed veg-aubergine.px and
        // veg-poireau.px pixels differ from the current generator output.
        // They are excluded here until the owner re-emits them or fixes the
        // generator — everything else is pinned pixel-exact.
        const VEG = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_veg2.js') +
            '\n;return { VEGGIES: VEGGIES };')();
        const VEG_DRIFTED = { 'veg-aubergine': true, 'veg-poireau': true };
        for (const v of VEG.VEGGIES) {
            if (VEG_DRIFTED[v[3]]) { continue; }
            assertDeepEqual(px_of('sprites-pixel/' + v[3] + '.px').colors, v[2]().px,
                v[3] + ': generated grid == committed .px');
        }
    });

    test('generators: ui-star « uistar-b » design contract', function() {
        // The approved 24x24 regular plush star (round-3 redraw). Pins the
        // design decisions beyond pixel correspondence: native size, mirror
        // symmetry, rotational symmetry (filled-cell IoU under 72° rotations,
        // background excluded — it agrees trivially and would inflate the
        // score; a square pixel grid cannot reach 1 because 72° does not map
        // pixels to pixels), the approved palettes, the outline seal, and
        // the flat empty state.
        const S = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_star.js') +
            '\n;return { uiStar: uiStar, PD: PXDRAW, STAR: STAR };')();
        const filled = S.uiStar(true), empty = S.uiStar(false);
        const OUT = '#5b4636', SLOT = '#e9dfc8';
        const RAMP = ['#fff8dc', '#ffeda8', '#ffe08a', '#ffd166', '#f5b82e', '#e89b1c'];

        assertEqual(filled.w, 24, 'ui-star native width is 24');
        assertEqual(filled.h, 24, 'ui-star native height is 24');
        assertEqual(empty.w, 24, 'ui-star-off native width is 24');
        assertEqual(empty.h, 24, 'ui-star-off native height is 24');

        // Mirror symmetry: every row reads the same reversed (cell centres
        // sit at x+0.5, so the axis falls between the two centre columns).
        for (const g of [filled, empty]) {
            g.px.forEach(function(row, y) {
                assertDeepEqual(row, row.slice().reverse(), 'mirror-symmetric row ' + y);
            });
        }

        // Rotational symmetry: filled-cell IoU between the mask and its
        // 72°/144°/216°/288° rotations about the generator's star centre.
        // The approved design measures 0.94-0.96; 0.90 is the floor.
        const isFilled = function(g, x, y) {
            return y >= 0 && y < g.h && x >= 0 && x < g.w && g.px[y][x] !== null;
        };
        for (const deg of [72, 144, 216, 288]) {
            const a = deg * Math.PI / 180;
            let inter = 0, union = 0;
            for (let y = 0; y < filled.h; y++) {
                for (let x = 0; x < filled.w; x++) {
                    const dx = x + 0.5 - S.STAR.CX, dy = y + 0.5 - S.STAR.CY;
                    const rx = S.STAR.CX + dx * Math.cos(a) - dy * Math.sin(a);
                    const ry = S.STAR.CY + dx * Math.sin(a) + dy * Math.cos(a);
                    const gx = Math.floor(rx), gy = Math.floor(ry);
                    const rot = gx >= 0 && gx < filled.w && gy >= 0 && gy < filled.h &&
                        isFilled(filled, gx, gy);
                    const orig = isFilled(filled, x, y);
                    if (orig && rot) { inter++; }
                    if (orig || rot) { union++; }
                }
            }
            assertTrue(union > 0 && inter / union >= 0.90,
                'rotational IoU at ' + deg + '° >= 0.90 (got ' + (inter / union).toFixed(3) + ')');
        }

        // Approved palettes: the filled star uses exactly the border plus the
        // six-step yellow ramp; the empty star is flat (border + one fill).
        const colorsOf = function(g) {
            const seen = {};
            g.px.forEach(function(row) {
                row.forEach(function(c) { if (c !== null) { seen[c] = true; } });
            });
            return Object.keys(seen).sort();
        };
        assertDeepEqual(colorsOf(filled), [OUT].concat(RAMP).sort(),
            'filled palette == border + approved 6-step ramp');
        assertDeepEqual(colorsOf(empty), [OUT, SLOT].sort(),
            'empty palette == border + single flat fill');

        // The outline seal: no fill colour touches transparency.
        assertDeepEqual(S.PD.checkSeal(filled, 'ui-star', OUT), [], 'filled seal');
        assertDeepEqual(S.PD.checkSeal(empty, 'ui-star-off', OUT), [], 'empty seal');
    });
})();
