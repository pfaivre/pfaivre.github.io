// Font tests: lowercase glyphs, mixed-case rendering, and the display-string
// charset audit (backlog items 6 and 7). The font sheet is sprites-pixel/font.px,
// packed into the atlas by tools/px_pack.js; metrics live in
// ange-gardien-render-text.js (FONT_CHARSET, FONT_GH = 8 with the descender row).

const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();

function FontRenderer() {}
const T = new Function('Renderer',
    read_src('ange-gardien-render-text.js') +
    '\n;return { FONT_CHARSET: FONT_CHARSET, FONT_COLS: FONT_COLS, FONT_CELL_W: FONT_CELL_W,' +
    ' FONT_CELL_H: FONT_CELL_H, FONT_GW: FONT_GW, FONT_GH: FONT_GH, Renderer: Renderer };')(FontRenderer);
const CS = T.FONT_CHARSET;
const FONT_PX = PX.parse_px('font.px', read_src('sprites-pixel/font.px'));

// glyph rows for a charset index: FONT_GH strings of FONT_GW chars, '#' = ink
function glyph_rows(index) {
    const cx = (index % T.FONT_COLS) * T.FONT_CELL_W;
    const cy = Math.floor(index / T.FONT_COLS) * T.FONT_CELL_H;
    const rows = [];
    for (let y = 0; y < T.FONT_GH; y++) {
        let row = '';
        for (let x = 0; x < T.FONT_GW; x++) {
            row += FONT_PX.palette[FONT_PX.rows[cy + y][cx + x]] !== null ? '#' : '.';
        }
        rows.push(row);
    }
    return rows;
}
function glyph(ch) {
    const idx = CS.indexOf(ch);
    assertTrue(idx >= 0, 'glyph ' + JSON.stringify(ch) + ' is in FONT_CHARSET');
    return glyph_rows(idx);
}
function ink(row) { return row.indexOf('#') >= 0; }

function fake_text_renderer() {
    const r = new T.Renderer();
    const calls = [];
    r.ctx = { drawImage: function() { calls.push(Array.prototype.slice.call(arguments)); } };
    r.font_tint = function() { return { fake: true }; };
    return { r: r, calls: calls };
}
function expected_sx_sy(ch) {
    const idx = CS.indexOf(ch);
    return [(idx % T.FONT_COLS) * T.FONT_CELL_W, Math.floor(idx / T.FONT_COLS) * T.FONT_CELL_H];
}

test('font: charset has unique characters and matches the sheet grid', () => {
    assertEqual(new Set([...CS]).size, CS.length, 'no duplicate characters in FONT_CHARSET');
    assertEqual(T.FONT_GH, 8, 'glyph height includes the descender row');
    assertEqual(FONT_PX.w, T.FONT_COLS * T.FONT_CELL_W, 'sheet width = cols x cell width');
    assertEqual(FONT_PX.h, Math.ceil(CS.length / T.FONT_COLS) * T.FONT_CELL_H,
        'sheet height = enough cell rows for the whole charset');
});

test('font: every charset glyph has ink except the space', () => {
    for (let i = 0; i < CS.length; i++) {
        const rows = glyph_rows(i);
        const hasInk = rows.some(ink);
        if (CS[i] === ' ') {
            assertTrue(!hasInk, 'space glyph is empty');
        } else {
            assertTrue(hasInk, 'glyph ' + JSON.stringify(CS[i]) + ' (index ' + i + ') has ink');
        }
    }
});

test('font: lowercase glyphs are distinct from uppercase and share the baseline', () => {
    const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (let i = 0; i < upper.length; i++) {
        const lo = upper[i].toLowerCase();
        assertTrue(CS.indexOf(lo) >= 0, 'lowercase ' + lo + ' is in the charset');
        assertDeepEqual(glyph(lo) === glyph(upper[i]), false,
            'lowercase ' + lo + ' differs from uppercase ' + upper[i]);
    }
    // x-height letters occupy rows 2-6; caps occupy rows 0-6 (baseline row 6)
    const o = glyph('o'), O = glyph('O');
    assertTrue(!ink(o[0]) && !ink(o[1]) && ink(o[6]), 'lowercase o sits at x-height on the baseline');
    assertTrue(ink(O[0]) && ink(O[6]), 'uppercase O spans the full cap height');
    // ascenders reach the cap top
    assertTrue(ink(glyph('b')[0]) && ink(glyph('l')[0]), 'b and l have ascenders');
});

test('font: descenders use row 7 only where expected', () => {
    for (const ch of ['g', 'j', 'p', 'q', 'y']) {
        assertTrue(ink(glyph(ch)[7]), JSON.stringify(ch) + ' has a descender on row 7');
    }
    for (const ch of ['a', 'c', 'e', 'o', 's', 'u', 'v', 'w', 'x', 'z', 'n', 'r', 'm']) {
        assertTrue(!ink(glyph(ch)[7]), JSON.stringify(ch) + ' has no descender');
    }
    // caps never use the descender row
    for (const ch of ['A', 'E', 'Q', 'Ç', 'É']) {
        assertTrue(!ink(glyph(ch)[7]), JSON.stringify(ch) + ' cap has no descender row ink');
    }
});

test('font: accented glyphs keep the base letter body and add the accent', () => {
    const acute = ['..#..', '.#...'], grave = ['.#...', '..#..'], circ = ['..#..', '.#.#.'];
    assertDeepEqual(glyph('é').slice(0, 2), acute, 'é has the acute accent');
    assertDeepEqual(glyph('é').slice(2, 7), glyph('e').slice(2, 7), 'é keeps the e body');
    assertDeepEqual(glyph('è').slice(0, 2), grave, 'è has the grave accent');
    assertDeepEqual(glyph('è').slice(2, 7), glyph('e').slice(2, 7), 'è keeps the e body');
    assertDeepEqual(glyph('ê').slice(0, 2), circ, 'ê has the circumflex');
    assertDeepEqual(glyph('à').slice(2, 7), glyph('a').slice(2, 7), 'à keeps the a body');
    assertDeepEqual(glyph('ô').slice(2, 7), glyph('o').slice(2, 7), 'ô keeps the o body');
    assertDeepEqual(glyph('ù').slice(2, 7), glyph('u').slice(2, 7), 'ù keeps the u body');
    assertDeepEqual(glyph('î').slice(2, 7), glyph('i').slice(2, 7), 'î keeps the i stem (no dot)');
    assertDeepEqual(glyph('ï').slice(2, 7), glyph('i').slice(2, 7), 'ï keeps the i stem (no dot)');
    assertEqual(glyph('ç')[6][2], '#', 'ç has the cedilla on the baseline row');
    // uppercase accents compress the cap like the existing É/È/À
    assertDeepEqual(glyph('Â').slice(2, 7), glyph('À').slice(2, 7), 'Â and À share the compressed A');
    assertDeepEqual(glyph('Ê').slice(2, 7), glyph('É').slice(2, 7), 'Ê and É share the compressed E');
});

test('font: punctuation added for display strings (em dash, equals, semicolon)', () => {
    assertDeepEqual(glyph('—'), glyph('-'), 'em dash renders like the hyphen at this width');
    assertTrue(ink(glyph('=')[2]) && ink(glyph('=')[4]) && !ink(glyph('=')[3]),
        'equals has two separated bars');
    assertTrue(ink(glyph(';')[1]) && ink(glyph(';')[6]), 'semicolon has dot and comma tail');
});

test('font: draw_text renders mixed case as written, no forced uppercasing', () => {
    const f = fake_text_renderer();
    f.r.draw_text(100, 50, 'aA', '#fff', 1);
    assertEqual(f.calls.length, 2, 'two glyphs drawn');
    const a = expected_sx_sy('a'), A = expected_sx_sy('A');
    assertDeepEqual([f.calls[0][1], f.calls[0][2]], a, 'lowercase a uses its own sheet cell');
    assertDeepEqual([f.calls[1][1], f.calls[1][2]], A, 'uppercase A uses its own sheet cell');
    assertTrue(a[1] !== A[1], 'lowercase and uppercase cells are on different sheet rows');

    const f2 = fake_text_renderer();
    f2.r.draw_text_left(0, 0, 'éèê', '#fff', 1);
    assertEqual(f2.calls.length, 3, 'three accented glyphs drawn');
    for (let i = 0; i < 3; i++) {
        const want = expected_sx_sy('éèê'[i]);
        assertDeepEqual([f2.calls[i][1], f2.calls[i][2]], want,
            'accented glyph ' + 'éèê'[i] + ' uses its own sheet cell, not the ? fallback');
    }
});

test('font: unknown characters still fall back to the ? glyph', () => {
    const f = fake_text_renderer();
    f.r.draw_text(0, 0, 'œ', '#fff', 1); // oe ligature is not in the charset
    const q = expected_sx_sy('?');
    assertDeepEqual([f.calls[0][1], f.calls[0][2]], q, 'unknown char maps to the ? cell');
});

test('font: text_width is monospace and case-independent', () => {
    const f = fake_text_renderer();
    assertEqual(f.r.text_width('aA', 1), f.r.text_width('AA', 1), 'same width for mixed/upper');
    assertEqual(f.r.text_width('aA', 1), (2 - 1) * T.FONT_CELL_W + T.FONT_GW, 'width formula at scale 1');
    assertEqual(f.r.text_width('éèê', 2), (3 - 1) * T.FONT_CELL_W * 2 + T.FONT_GW * 2,
        'width formula at scale 2 with accents');
});

test('font: every display string literal is covered by the charset (audit)', () => {
    // Static audit: any string literal that reaches the canvas must only use
    // characters present in FONT_CHARSET, otherwise it renders as '?'.
    // Non-display literals are skipped: colors (#rrggbb), action/save ids and
    // reason codes (contains _), the layout cache separator '|', empty strings.
    const files = ['ange-gardien-ui.js', 'ange-gardien-layout.js',
        'ange-gardien-engine.js', 'ange-gardien-gen.js'];
    const inCS = new Set([...CS]);
    const problems = [];
    for (const file of files) {
        let src = read_src(file);
        src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        const re = /'((?:[^'\\\n]|\\.)*)'/g;
        let m;
        while ((m = re.exec(src))) {
            const lit = m[1].replace(/\\'/g, "'");
            if (lit === '' || lit === '|' || lit[0] === '#' || lit.indexOf('_') >= 0) { continue; }
            const missing = [...new Set([...lit].filter(ch => !inCS.has(ch)))];
            if (missing.length) {
                problems.push(file + ': ' + JSON.stringify(lit.slice(0, 50)) +
                    ' missing ' + JSON.stringify(missing));
            }
        }
    }
    assertDeepEqual(problems, [], 'all display string literals are covered by FONT_CHARSET');
});
