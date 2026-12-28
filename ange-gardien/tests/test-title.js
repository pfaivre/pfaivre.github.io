// Title emblem tests: the generator <-> committed sprite correspondence
// (pixel-exact), the font contract pin against src/render/text.mjs, the
// proportional-spacing pins, and the composition invariants (giant carrot
// above the gold lettering, sparkles flanking it).
// The emblem is sprites-pixel/title.px, built by graphics-lab/gen_title.js
// from the committed font-big.px source (the carrot is drawn in the
// generator itself).

(function() {
    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();

    function px_of(path) {
        const px = PX.parse_px(path, read_src(path));
        return { w: px.w, h: px.h, colors: PX.px_colors(px) };
    }

    // The generator, evaluated as a classic script with gen_shared.js loaded
    // first (the same loading main() uses in Node — the short-circuit idiom
    // never touches require here, and the entry guard does not fire).
    const GEN = new Function(read_src('graphics-lab/gen_shared.js') +
        read_src('graphics-lab/gen_title.js') +
        '\n;return { buildTitle: buildTitle, checkComponents: checkComponents,' +
        ' sparkleGrid: sparkleGrid,' +
        ' glyphMask: glyphMask, inkBounds: inkBounds,' +
        ' FONT_CHARSET: FONT_CHARSET, BIG_COLS: BIG_COLS, BIG_CW: BIG_CW,' +
        ' BIG_CH: BIG_CH, BIG_GW: BIG_GW, BIG_GH: BIG_GH,' +
        ' TITLE_TEXT: TITLE_TEXT, TEXT_SCALE: TEXT_SCALE,' +
        ' TRACKING: TRACKING, WORD_SPACE: WORD_SPACE,' +
        ' TILT: TILT, CARROT_DX: CARROT_DX,' +
        ' OUTLINE: OUTLINE, GOLD_LIGHT: GOLD_LIGHT, GOLD_BASE: GOLD_BASE,' +
        ' GOLD_SHADE: GOLD_SHADE, SPARK_CORE: SPARK_CORE,' +
        ' SPARK_TIP: SPARK_TIP, SPARK_GOLD: SPARK_GOLD,' +
        ' C_MID: C_MID, C_DARK: C_DARK, C_LIGHT: C_LIGHT,' +
        ' C_LEAF: C_LEAF, C_LEAF_HI: C_LEAF_HI, C_LEAF_LO: C_LEAF_LO };')();

    // The real font contract, from the runtime module itself.
    function FontRenderer() {}
    const T = new Function('Renderer',
        mjsToClassic(read_src('src/generated/font-metrics-data.mjs')) +
        mjsToClassic(read_src('src/render/text.mjs')) +
        '\n;return { FONT_CHARSET: FONT_CHARSET, FONT_BIG_COLS: FONT_BIG_COLS,' +
        ' FONT_BIG_CELL_W: FONT_BIG_CELL_W, FONT_BIG_CELL_H: FONT_BIG_CELL_H,' +
        ' FONT_BIG_GW: FONT_BIG_GW, FONT_BIG_GH: FONT_BIG_GH };')(FontRenderer);

    const FONT_BIG = px_of('sprites-pixel/font-big.px').colors;

    function build() {
        return GEN.buildTitle(FONT_BIG);
    }

    test('title: generator <-> committed title.px correspondence, pixel-exact', function() {
        const built = build();
        const committed = px_of('sprites-pixel/title.px');
        assertEqual(committed.w, built.w, 'committed width == generated width');
        assertEqual(committed.h, built.h, 'committed height == generated height');
        assertDeepEqual(committed.colors, built.grid, 'generated grid == committed .px');
        // Component-wise seals (carrot against its outline, lettering against
        // its own) — never a color-exempt check on the composed grid, whose
        // sparkle/carrot orange collision would exempt carrot pixels.
        assertDeepEqual(GEN.checkComponents(FONT_BIG), [], 'component seals');
        // The packed atlas carries the same native size the layout reads.
        assertEqual(E.SPRITES['title'].w, built.w, 'atlas frame width');
        assertEqual(E.SPRITES['title'].h, built.h, 'atlas frame height');
    });

    test('title: the generator font contract matches src/render/text.mjs', function() {
        assertEqual(GEN.FONT_CHARSET, T.FONT_CHARSET, 'charset identical');
        assertEqual(GEN.BIG_COLS, T.FONT_BIG_COLS, 'sheet columns');
        assertEqual(GEN.BIG_CW, T.FONT_BIG_CELL_W, 'cell width');
        assertEqual(GEN.BIG_CH, T.FONT_BIG_CELL_H, 'cell height');
        assertEqual(GEN.BIG_GW, T.FONT_BIG_GW, 'glyph width');
        assertEqual(GEN.BIG_GH, T.FONT_BIG_GH, 'glyph height');
    });

    test('title: the emblem lettering matches the accessible game name', function() {
        assertEqual(GEN.TITLE_TEXT, 'Ange gardien', 'generator title text');
        // The DOM <h1> is the screen-reader name of the game; the emblem
        // bakes the same string into pixels, so the two must never drift.
        const html = read_src('index.html');
        const m = html.match(/<h1>([^<]+)<\/h1>/);
        assertTrue(!!m, 'index.html has an <h1>');
        assertEqual(m[1], GEN.TITLE_TEXT, '<h1> matches the emblem lettering');
        // Every lettering character must exist in the big-font charset.
        for (const ch of GEN.TITLE_TEXT) {
            assertTrue(GEN.FONT_CHARSET.indexOf(ch) >= 0,
                'lettering char ' + JSON.stringify(ch) + ' in FONT_CHARSET');
        }
    });

    test('title: proportional spacing — glyphs trimmed to ink, tight tracking, small word space', function() {
        // Ink trimming actually differentiates glyphs (a monospaced cell
        // would give every letter the same advance).
        const bA = GEN.inkBounds(GEN.glyphMask(FONT_BIG, 'A'));
        const bI = GEN.inkBounds(GEN.glyphMask(FONT_BIG, 'i'));
        assertTrue(!!bA && !!bI, 'A and i have ink');
        assertTrue((bI.x1 - bI.x0) < (bA.x1 - bA.x0),
            'i trims narrower than A (proportional, not monospaced)');
        assertEqual(GEN.inkBounds(GEN.glyphMask(FONT_BIG, ' ')), null, 'space has no ink');
        assertEqual(GEN.TRACKING, 1, 'tracking between letters');
        assertEqual(GEN.WORD_SPACE, 5, 'word space advance');
        assertTrue(GEN.WORD_SPACE < GEN.BIG_CW, 'word space smaller than a full cell');
        // The composed block is tighter than the monospaced layout would be.
        const built = build();
        const monoW = (GEN.TITLE_TEXT.length - 1) * GEN.BIG_CW + GEN.BIG_GW + 2;
        assertTrue(built.parts.text.w < monoW,
            'proportional block (' + built.parts.text.w + ') narrower than monospaced (' + monoW + ')');
    });

    test('title: sparkles — the outline-less glow component is pinned by pattern', function() {
        // The sparkles intentionally carry no outline (like the in-game star
        // particle), so they are validated by pattern rather than by seal.
        const g = GEN.sparkleGrid();
        const T = GEN.SPARK_TIP, G = GEN.SPARK_GOLD, W = GEN.SPARK_CORE;
        const expected = [
            [null, null, T, null, null],
            [null, null, G, null, null],
            [T, G, W, G, T],
            [null, null, G, null, null],
            [null, null, T, null, null]
        ];
        assertDeepEqual(g, expected, '5x5 four-point sparkle pattern');
    });

    test('title: composition — giant carrot behind the lettering, half overflowing above', function() {
        const built = build();
        const grid = built.grid, parts = built.parts;
        const H = grid.length, W = grid[0].length;
        assertEqual(W, built.w, 'grid width == reported width');
        assertEqual(H, built.h, 'grid height == reported height');

        // Design tokens (art direction settled with the user): native glyph
        // scale, clockwise tilt levelling the carrot's lower edge, leftward
        // shift so the leaves reach the « A ».
        assertEqual(GEN.TEXT_SCALE, 1, 'native glyph bake scale');
        assertEqual(GEN.TILT, 10, 'clockwise tilt in degrees');
        assertEqual(GEN.CARROT_DX, -12, 'leftward shift in px');

        // The carrot lies BEHIND the text: its rect starts at the top and
        // overlaps the text block vertically; about half of its height
        // overflows above the text block's top edge.
        assertEqual(parts.carrot.y, 0, 'carrot top at the emblem top');
        assertEqual(parts.text.y, parts.overflow, 'text top at the overflow line');
        assertEqual(parts.overflow, Math.round(parts.carrot.h / 2),
            'about half of the carrot overflows above the text');
        assertTrue(parts.carrot.y + parts.carrot.h > parts.text.y,
            'carrot bottom reaches behind the text block');
        assertTrue(parts.carrot.x < parts.text.x + Math.round(parts.text.w / 2),
            'carrot shifted left of the text center (leaves toward the A)');
        // Both rects fully inside the emblem.
        assertTrue(parts.carrot.x >= 0 && parts.carrot.x + parts.carrot.w <= W &&
            parts.carrot.y + parts.carrot.h <= H, 'carrot rect inside the emblem');
        assertTrue(parts.text.x >= 0 && parts.text.x + parts.text.w <= W &&
            parts.text.y + parts.text.h <= H, 'text rect inside the emblem');

        // Color containment: carrot oranges/greens (the sparkle tip shares
        // the carrot mid orange) only inside the carrot rect or a sparkle
        // box; lettering golds only inside the text rect.
        const CARROT_COLORS = [GEN.C_MID, GEN.C_DARK, GEN.C_LIGHT,
            GEN.C_LEAF, GEN.C_LEAF_HI, GEN.C_LEAF_LO];
        const GOLDS = [GEN.GOLD_LIGHT, GEN.GOLD_BASE, GEN.GOLD_SHADE];
        function inRect(x, y, r) {
            return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
        }
        function inSparkle(x, y) {
            return parts.sparkles.some(s => inRect(x, y, { x: s.x, y: s.y, w: 5, h: 5 }));
        }
        let peekThrough = 0, textOverCarrot = 0;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const c = grid[y][x];
                if (CARROT_COLORS.indexOf(c) >= 0) {
                    assertTrue(inRect(x, y, parts.carrot) || inSparkle(x, y),
                        'carrot color inside carrot/sparkle rects at ' + x + ',' + y);
                    if (inRect(x, y, parts.text)) { peekThrough++; }
                }
                if (GOLDS.indexOf(c) >= 0) {
                    assertTrue(inRect(x, y, parts.text),
                        'lettering gold inside the text rect at ' + x + ',' + y);
                    if (inRect(x, y, parts.carrot)) { textOverCarrot++; }
                }
            }
        }
        // Z-order proof: the carrot peeks through the lettering's gaps
        // (carrot pixels inside the text rect) and the lettering occludes
        // the carrot (gold pixels inside the carrot rect).
        assertTrue(peekThrough > 0, 'carrot visible through the lettering gaps');
        assertTrue(textOverCarrot > 0, 'lettering drawn over the carrot');

        // The gradient bands follow the glyph rows: light on top, shade at
        // the bottom (descenders included). Glyph row 0 starts one px below
        // the text block top (the outline row).
        const glyphRow0 = parts.text.y + 1;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const c = grid[y][x];
                const row = y - glyphRow0;
                if (c === GEN.GOLD_LIGHT) {
                    assertTrue(row >= 0 && row <= 3, 'light gold only in glyph rows 0-3 at ' + x + ',' + y);
                } else if (c === GEN.GOLD_SHADE) {
                    assertTrue(row >= 10 && row <= 13, 'shade gold only in glyph rows 10-13 at ' + x + ',' + y);
                }
            }
        }

        // Sparkle cores sit at the center of each flanking sparkle.
        for (const s of parts.sparkles) {
            assertEqual(grid[s.y + 2][s.x + 2], GEN.SPARK_CORE, 'sparkle core at ' + s.x + ',' + s.y);
        }

        // The lettering outline color is present in the text block.
        let outlineSeen = false;
        for (let y = parts.text.y; y < H && !outlineSeen; y++) {
            for (let x = 0; x < W; x++) {
                if (grid[y][x] === GEN.OUTLINE) { outlineSeen = true; break; }
            }
        }
        assertTrue(outlineSeen, 'outline color present in the text block');
    });
})();
