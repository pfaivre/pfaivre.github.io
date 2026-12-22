
(function() {
    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();
    function px_of(path) {
        const px = PX.parse_px(path, read_src(path));
        return { w: px.w, h: px.h, colors: PX.px_colors(px) };
    }

    test('start: gen_start.gjs correspondence — generated grid == committed start.px, pixel-exact', function() {
        const GEN = new Function(read_src('graphics-lab/pxdraw.js') +
            read_src('graphics-lab/gen_start.gjs') +
            '\n;return { build: build, KEPT: KEPT, P: P, checkSeal: PD.checkSeal };')();
        const g = GEN.build(GEN.KEPT);
        assertDeepEqual(GEN.checkSeal(g, 'start', GEN.P.outline), [], 'start seal');
        const committed = px_of('sprites-pixel/start.px');
        assertEqual(committed.w, g.w, 'start width');
        assertEqual(committed.h, g.h, 'start height');
        assertDeepEqual(committed.colors, g.px, 'start: generated grid == committed .px');
    });
})();
