// M12 start-screen sprite (graphics lab): gen_start.gjs declares itself the
// source of truth for sprites-pixel/start.px (28x28 tree stump) but had NO
// correspondence test and NO direct-execution guard (thermos review
// 2026-12-22) — both added with this file. Runs in the scope of
// ange-gardien.test.js (E, test, assert*, SPRITES_SRC, read_src), same
// new Function(read_src(...)) loading pattern as the gen_toudou.gjs
// (ange-gardien.test-anims.js) and gen_grass.gjs (here below) correspondence
// tests.

(function() {
    // the ONE .px parser lives in tools/px_lib.js (shared with tools/px_pack.js)
    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();
    // repo path -> { w, h, colors: '#rrggbb'|null grid }
    function px_of(path) {
        const px = PX.parse_px(path, read_src(path));
        return { w: px.w, h: px.h, colors: PX.px_colors(px) };
    }

    test('start: gen_start.gjs correspondence — generated grid == committed start.px, pixel-exact', function() {
        // pxdraw.js concatenated before the generator source in one Function
        // scope (same trick as gen_shared.js before gen_coin_spin.gjs in
        // ange-gardien.test-anims.js); the main() guard keeps the driver
        // dormant, so only the pure core is evaluated.
        const GEN = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_start.gjs') +
            '\n;return { build: build, KEPT: KEPT, P: P, checkSeal: PD.checkSeal };')();
        const g = GEN.build(GEN.KEPT);
        // the generator's own silhouette hygiene check, like the other
        // generator tests run (the gen_toudou / gen_coin_spin seals in
        // ange-gardien.test-anims.js)
        assertDeepEqual(GEN.checkSeal(g, 'start', GEN.P.outline), [], 'start seal');
        const committed = px_of('sprites-pixel/start.px');
        assertEqual(committed.w, g.w, 'start width');
        assertEqual(committed.h, g.h, 'start height');
        assertDeepEqual(committed.colors, g.px, 'start: generated grid == committed .px');
    });
})();
