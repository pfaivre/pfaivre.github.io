// Font tests: lowercase glyphs, mixed-case rendering, and the display-string
// charset audit (backlog items 6 and 7). The font sheet is sprites-pixel/font.px,
// packed into the atlas by tools/px_pack.js; metrics live in
// src/render/text.mjs (FONT_CHARSET, FONT_GH = 8 with the descender row).

const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();

function FontRenderer() {}
const T = new Function('Renderer',
    mjsToClassic(read_src('src/generated/font-metrics-data.mjs')) +
    mjsToClassic(read_src('src/render/text.mjs')) +
    '\n;return { FONT_CHARSET: FONT_CHARSET, FONT_COLS: FONT_COLS, FONT_CELL_W: FONT_CELL_W,' +
    ' FONT_CELL_H: FONT_CELL_H, FONT_GW: FONT_GW, FONT_GH: FONT_GH,' +
    ' FONT_BIG_COLS: FONT_BIG_COLS, FONT_BIG_CELL_W: FONT_BIG_CELL_W, FONT_BIG_CELL_H: FONT_BIG_CELL_H,' +
    ' FONT_BIG_GW: FONT_BIG_GW, FONT_BIG_GH: FONT_BIG_GH, FONT_METRICS: FONT_METRICS, Renderer: Renderer };')(FontRenderer);
const CS = T.FONT_CHARSET;
const FONT_PX = PX.parse_px('font.px', read_src('sprites-pixel/font.px'));
const FONT_BIG_PX = PX.parse_px('font-big.px', read_src('sprites-pixel/font-big.px'));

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
// same for the dedicated large-text font
function big_glyph_rows(index) {
    const cx = (index % T.FONT_BIG_COLS) * T.FONT_BIG_CELL_W;
    const cy = Math.floor(index / T.FONT_BIG_COLS) * T.FONT_BIG_CELL_H;
    const rows = [];
    for (let y = 0; y < T.FONT_BIG_GH; y++) {
        let row = '';
        for (let x = 0; x < T.FONT_BIG_GW; x++) {
            row += FONT_BIG_PX.palette[FONT_BIG_PX.rows[cy + y][cx + x]] !== null ? '#' : '.';
        }
        rows.push(row);
    }
    return rows;
}
function big_glyph(ch) {
    const idx = CS.indexOf(ch);
    assertTrue(idx >= 0, 'big glyph ' + JSON.stringify(ch) + ' is in FONT_CHARSET');
    return big_glyph_rows(idx);
}
function glyph(ch) {
    const idx = CS.indexOf(ch);
    assertTrue(idx >= 0, 'glyph ' + JSON.stringify(ch) + ' is in FONT_CHARSET');
    return glyph_rows(idx);
}
function ink(row) { return row.indexOf('#') >= 0; }

// text_canvas renders glyphs into an offscreen canvas via the global
// `document`. Install a fake document once for this file; the "current"
// calls array is swapped per fake_text_renderer() so each test captures
// its own glyph draws.
let _currentTextCalls = null;
if (typeof globalThis.document === 'undefined') {
    globalThis.document = { createElement: function() {
        return { width: 0, height: 0, getContext: function() {
            return { imageSmoothingEnabled: true, filter: 'none', globalAlpha: 1,
                drawImage: function() {
                    if (_currentTextCalls) { _currentTextCalls.push(Array.prototype.slice.call(arguments)); }
                } };
        } };
    } };
}
function fake_text_renderer() {
    const r = new T.Renderer();
    const calls = [];
    _currentTextCalls = calls;
    r.ctx = { drawImage: function() {} };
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
    // caps never use the descender row (except the cedilla of Ç)
    for (const ch of ['A', 'E', 'Q', 'É']) {
        assertTrue(!ink(glyph(ch)[7]), JSON.stringify(ch) + ' cap has no descender row ink');
    }
    assertTrue(ink(glyph('Ç')[7]) && ink(glyph('ç')[7]),
        'Ç and ç hang their cedilla on the descender row');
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
    assertDeepEqual(glyph('À').slice(0, 2), grave, 'À has the grave accent, like È');
    assertDeepEqual(glyph('À').slice(0, 2), glyph('È').slice(0, 2), 'À and È share the grave shape');
    // cedillas hang below the baseline and keep the full letter body
    assertDeepEqual(glyph('ç').slice(2, 7), glyph('c').slice(2, 7), 'ç keeps the full c body');
    assertEqual(glyph('ç')[7][2], '#', 'ç has the cedilla below the baseline (row 7)');
    assertDeepEqual(glyph('Ç').slice(0, 7), glyph('C').slice(0, 7), 'Ç keeps the full C body');
    assertEqual(glyph('Ç')[7][2], '#', 'Ç has the cedilla below the baseline (row 7)');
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

test('font: text_width is proportional — narrow glyphs tighten, digits stay tabular', () => {
    const f = fake_text_renderer();
    const g = T.FONT_METRICS['font'];
    const idx = (ch) => T.FONT_CHARSET.indexOf(ch);
    // Width = sum of the per-glyph advances + the last glyph's ink width.
    assertEqual(f.r.text_width('il', 1), g.advance[idx('i')] + g.ink_w[idx('l')], 'width formula at scale 1');
    assertEqual(f.r.text_width('il', 2), (g.advance[idx('i')] + g.ink_w[idx('l')]) * 2, 'width formula at scale 2');
    // Narrow glyphs tighten below the monospaced cell; letter case now matters.
    assertTrue(g.advance[idx('i')] < T.FONT_CELL_W, 'i advances less than the cell');
    assertTrue(f.r.text_width('il', 1) < f.r.text_width('mm', 1), 'narrow string narrower than wide string');
    assertTrue(f.r.text_width('i', 1) < f.r.text_width('I', 1), 'lowercase i narrower than uppercase I');
    // Digits keep the legacy tabular cell: all-digit strings measure exactly
    // as the monospaced build did (score readouts must not jitter).
    assertEqual(f.r.text_width('123', 1), (3 - 1) * T.FONT_CELL_W + T.FONT_GW, 'digits keep the monospaced width');
    // Full-width glyphs are unchanged from the monospaced build.
    assertEqual(f.r.text_width('aA', 1), (2 - 1) * T.FONT_CELL_W + T.FONT_GW, 'full-width glyphs unchanged');
    assertEqual(f.r.text_width('éèê', 2), (3 - 1) * T.FONT_CELL_W * 2 + T.FONT_GW * 2,
        'full-width accented glyphs unchanged');
    assertEqual(f.r.text_width('', 1), 0, 'empty string measures 0');
});

test('font: every display string literal is covered by the charset (audit)', () => {
    // Static audit over EVERY runtime script (both quote styles): any string
    // literal that can reach the canvas must only use FONT_CHARSET characters,
    // otherwise it renders as '?'. The only pattern-based skip is hex colors;
    // every other non-display literal (sprite/action/event ids, cache
    // separators, audio note names) is allowlisted explicitly per file below,
    // so a new display string can never escape the audit silently.
    // src/generated/sprites-pixel-data.mjs is excluded: generated atlas data, not text.
    const files = ['src/render/animations.mjs', 'src/core/engine.mjs', 'src/core/run-loop.mjs',
        'src/core/version.mjs', 'src/core/storage.mjs',
        'src/core/levels.mjs', 'src/core/release-notes.mjs',
        'src/core/autotile.mjs', 'src/core/map-generator.mjs', 'src/ui/guide.mjs', 'src/core/save.mjs',
        'src/ui/layout.mjs', 'src/ui/intro-layout.mjs', 'src/ui/gestures.mjs', 'src/render/themes.mjs',
        'src/render/clip-state.mjs', 'src/render/renderer.mjs',
        'src/render/camera.mjs', 'src/render/sprites.mjs', 'src/ui/frame.mjs',
        'src/render/toudou.mjs', 'src/render/butterfly.mjs',
        'src/render/particles.mjs', 'src/render/text.mjs',
        'src/render/seasonal-button-cache.mjs', 'src/render/ui.mjs', 'src/render/grass.mjs',
        'src/render/background.mjs', 'src/render/board.mjs',
        'src/render/effects.mjs', 'src/render/transition.mjs', 'src/audio/score-data.mjs', 'src/audio/score.mjs', 'src/audio/engine.mjs', 'src/ui/input.mjs', 'src/ui/keyboard.mjs', 'src/ui/pointer.mjs', 'src/ui/widgets.mjs', 'src/ui/widget-flow.mjs', 'src/ui/accessibility.mjs',
        'src/ui/menu-screens.mjs', 'src/ui/overlay-screens.mjs', 'src/ui/game-screen.mjs',
        'src/ui/guide-flow.mjs', 'src/ui/modal-flow.mjs', 'src/ui/navigation.mjs',
        'src/ui/attempt-flow.mjs', 'src/ui/game-actions.mjs',
        'src/ui/frame-flow.mjs', 'src/ui/menu-actions.mjs', 'src/ui/debug-flow.mjs', 'src/ui/app.mjs',
        'sw.mjs'];
    // Non-display literals, per file. Add a literal here only when it provably
    // never reaches the canvas; display strings must stay in FONT_CHARSET.
    const ALLOWED = {
        'src/core/engine.mjs': ['fleche_plus', 'katana_plus', 'katana_infini', 'off_grid', 'mine_boom', 'auto_launch'],
        'src/ui/guide.mjs': ['cut_grass'],
        'src/core/save.mjs': ['cut_grass'],
        'src/ui/layout.mjs': ['toggle_sound', 'toggle_music', 'toggle_timer', 'cycle_render_quality',
            'sound', 'music', 'timer_disabled', 'render_quality'],
        'src/render/renderer.mjs': ['toudou_idle', 'ambient_tuft', 'ambient_flower_1', 'ambient_flower_2', 'ambient_sun', 'mine_blink', 'coin_spin_', 'fx_arrow_shrink'],
        'src/render/sprites.mjs': ['|'],
        'src/render/text.mjs': ['|', '|sh'],
        'src/render/toudou.mjs': ['toudou_hop', 'toudou_poof', 'toudou_idle', 'toudou_blink', 'toudou_win', 'toudou_land'],
        'src/render/butterfly.mjs': ['ambient_butterfly_fly', 'ambient_butterfly_rest'],
        'src/render/board.mjs': ['|mirror', 'fx_toggle_throw'],
        'src/render/effects.mjs': ['fx_arrow_pop', 'fx_sparkle', 'toudou_eat', 'toudou_turn', 'fx_carrot_pop', 'fx_veg_burst', 'fx_slash', 'fx_arrow_shrink', 'fx_toggle_throw', 'auto_launch', 'toudou_anticipate', 'toudou_win', 'mine_boom', 'fx_boom', 'toudou_dizzy', 'off_grid', 'toudou_idle'],
        'src/audio/score-data.mjs': ['C#', 'D#', 'F#', 'G#', 'A#'],
        'src/audio/engine.mjs': ['auto_launch', 'mine_arm', 'mine_boom', 'off_grid'],
        'src/ui/pointer.mjs': ['fx_arrow_shrink'],
        'src/ui/keyboard.mjs': ['+', '=', '-', '_'], // key names, never displayed
        'src/ui/widgets.mjs': ['level_', 'tool_', 'launch_stop', 'buy_', '|'],
        'src/ui/widget-flow.mjs': ['|'],
        'src/ui/menu-screens.mjs': ['level_', 'buy_', 'toggle_sound', 'toggle_music', 'toggle_timer'],
        'src/ui/game-screen.mjs': ['tool_', 'launch_stop'],
        'src/ui/guide-flow.mjs': ['modal_', 'modal_1', '|'],
        'src/ui/modal-flow.mjs': ['modal_', 'modal_0'],
        'src/ui/game-actions.mjs': ['fx_arrow_shrink', 'fx_arrow_pop'],
        'src/ui/frame-flow.mjs': ['auto_launch'],
        'src/ui/menu-actions.mjs': ['modal_0', 'modal_1', 'launch_stop', 'toggle_sound', 'toggle_music',
            'toggle_timer', 'cycle_render_quality', 'level_', 'tool_', 'buy_'],
        'src/ui/app.mjs': ['auto_launch']
    };
    const inCS = new Set([...CS]);
    const problems = [];
    for (const file of files) {
        let src = read_src(file);
        src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        // Strip module syntax: import specifiers and export lists are not display strings.
        src = src.replace(/^import\s+.*$/gm, '')
            .replace(/^export\s*\{.*$/gm, '')
            .replace(/^export\s+default\s+.*$/gm, '');
        const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g;
        let m;
        while ((m = re.exec(src))) {
            const lit = (m[1] !== undefined ? m[1] : m[2])
                .replace(/\\'/g, "'").replace(/\\"/g, '"');
            if (lit === '' || /^#[0-9a-fA-F]{3,8}$/.test(lit)) { continue; }
            if ((ALLOWED[file] || []).indexOf(lit) >= 0) { continue; }
            const missing = [...new Set([...lit].filter(ch => !inCS.has(ch)))];
            if (missing.length) {
                problems.push(file + ': ' + JSON.stringify(lit.slice(0, 50)) +
                    ' missing ' + JSON.stringify(missing));
            }
        }
    }
    assertDeepEqual(problems, [], 'all display string literals are covered by FONT_CHARSET');
});

// ---- dedicated large-text font (backlog 7) ----

test('font-big: sheet grid matches the big metrics and the shared charset', () => {
    assertEqual(T.FONT_BIG_GW, 8, 'big glyph width');
    assertEqual(T.FONT_BIG_GH, 14, 'big glyph height (cap 12 + 2 descender rows)');
    assertEqual(FONT_BIG_PX.w, T.FONT_BIG_COLS * T.FONT_BIG_CELL_W, 'big sheet width');
    assertEqual(FONT_BIG_PX.h, Math.ceil(CS.length / T.FONT_BIG_COLS) * T.FONT_BIG_CELL_H,
        'big sheet height covers the whole charset');
});

test('font-big: every charset glyph has ink except the space', () => {
    for (let i = 0; i < CS.length; i++) {
        const hasInk = big_glyph_rows(i).some(ink);
        if (CS[i] === ' ') {
            assertTrue(!hasInk, 'big space glyph is empty');
        } else {
            assertTrue(hasInk, 'big glyph ' + JSON.stringify(CS[i]) + ' (index ' + i + ') has ink');
        }
    }
});

test('font-big: cap height, x-height and descender rows are pinned', () => {
    const A = big_glyph('A'), a = big_glyph('a'), g = big_glyph('g'), o = big_glyph('o');
    assertTrue(ink(A[0]) && ink(A[11]), 'big caps span rows 0-11 (baseline 11)');
    assertTrue(!ink(A[12]) && !ink(A[13]), 'big caps have no descender ink');
    assertTrue(!ink(a[0]) && !ink(a[3]) && ink(a[4]) && ink(a[11]), 'big x-height is rows 4-11');
    assertTrue(!ink(o[12]) && !ink(o[13]), 'big o has no descender');
    assertTrue(ink(g[12]) && ink(g[13]), 'big g descends on rows 12-13');
    for (const ch of ['p', 'q', 'y', 'j']) {
        assertTrue(ink(big_glyph(ch)[13]), 'big ' + ch + ' has a descender');
    }
});

test('font-big: accented glyphs keep the base letter body', () => {
    assertDeepEqual(big_glyph('é').slice(4, 12), big_glyph('e').slice(4, 12), 'big é keeps the e body');
    assertDeepEqual(big_glyph('à').slice(4, 12), big_glyph('a').slice(4, 12), 'big à keeps the a body');
    assertDeepEqual(big_glyph('ù').slice(4, 12), big_glyph('u').slice(4, 12), 'big ù keeps the u body');
    assertDeepEqual(big_glyph('û').slice(4, 12), big_glyph('u').slice(4, 12), 'big û keeps the u body');
    assertDeepEqual(big_glyph('ü').slice(4, 12), big_glyph('u').slice(4, 12), 'big ü keeps the u body');
    assertDeepEqual(big_glyph('É').slice(2, 12), big_glyph('È').slice(2, 12), 'big É and È share the compressed E');
    assertDeepEqual(big_glyph('À').slice(0, 2), big_glyph('È').slice(0, 2), 'big À and È share the grave accent');
    assertEqual(big_glyph('ç')[12].indexOf('#') >= 0, true, 'big ç has the cedilla below the baseline');
    assertEqual(big_glyph('Ç')[13].indexOf('#') >= 0, true, 'big Ç has the cedilla below the baseline');
});

test('font-big: draw_text with big=true uses the big sheet cells and tint', () => {
    // real font_tint (prototype) + a tinted_frame spy, so the sheet choice is observed.
    // The glyph loop now lives in text_canvas (offscreen); provide a fake document
    // and spy on the offscreen context's drawImage.
    const r = new T.Renderer();
    const tinted = [];
    r.tinted_frame = function(name) { tinted.push(name); return { fake: true }; };
    const offscreenCalls = [];
    const mainCalls = [];
    r.ctx = { drawImage: function() { mainCalls.push(Array.prototype.slice.call(arguments)); } };
    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        return { width: 0, height: 0, getContext: function() {
            return { imageSmoothingEnabled: true, filter: 'none', globalAlpha: 1,
                drawImage: function() { offscreenCalls.push(Array.prototype.slice.call(arguments)); } };
        } };
    } };
    try {
        r.draw_text(100, 50, 'aA', '#fff', 1, true);
        assertDeepEqual(tinted, ['font-big'], 'big text tints the font-big sheet');
        assertEqual(offscreenCalls.length, 2, 'two big glyphs drawn offscreen');
        assertEqual(mainCalls.length, 1, 'one blit on the main ctx');
        const gm = T.FONT_METRICS['font-big'];
        for (let i = 0; i < 2; i++) {
            const ch = 'aA'[i];
            const idx = CS.indexOf(ch);
            const wantSx = (idx % T.FONT_BIG_COLS) * T.FONT_BIG_CELL_W + gm.ink_x[idx];
            const wantSy = Math.floor(idx / T.FONT_BIG_COLS) * T.FONT_BIG_CELL_H;
            assertDeepEqual([offscreenCalls[i][1], offscreenCalls[i][2]], [wantSx, wantSy],
                'big glyph ' + ch + ' uses the big sheet cell (ink-trimmed source)');
            assertDeepEqual([offscreenCalls[i][3], offscreenCalls[i][4]], [gm.ink_w[idx], T.FONT_BIG_GH],
                'big glyph source rect uses the trimmed ink width');
        }
        r.draw_text(0, 0, 'a', '#fff', 1);
        assertEqual(tinted[1], 'font', 'small text still tints the font sheet');
    } finally {
        globalThis.document = origDocument;
    }
});

test('font-big: text_width uses the proportional big metrics', () => {
    const f = fake_text_renderer();
    const g = T.FONT_METRICS['font-big'];
    const idx = (ch) => T.FONT_CHARSET.indexOf(ch);
    assertEqual(f.r.text_width('aA', 1, true), g.advance[idx('a')] + g.ink_w[idx('A')],
        'big width formula at scale 1');
    assertEqual(f.r.text_width('aA', 2, true), (g.advance[idx('a')] + g.ink_w[idx('A')]) * 2,
        'big width formula at scale 2');
    assertTrue(f.r.text_width('aA', 1, true) > f.r.text_width('aA', 1),
        'big text is wider than small text at the same scale');
    assertEqual(f.r.text_width('123', 1, true), (3 - 1) * T.FONT_BIG_CELL_W + T.FONT_BIG_GW,
        'big digits keep the tabular cell');
});

test('font: generated metrics match the generator, the sheets and the spacing policy', () => {
    // The generator, evaluated as a classic script with gen_shared.js loaded
    // first (the same loading main() uses in Node — the short-circuit idiom
    // never touches require here, and the entry guard does not fire).
    const GEN = new Function(read_src('graphics-lab/gen_shared.js') +
        read_src('graphics-lab/gen_font_metrics.js') +
        '\n;return { buildMetrics: buildMetrics, serializeMetrics: serializeMetrics,' +
        ' FONT_CHARSET: FONT_CHARSET, SMALL: SMALL, BIG: BIG };')();
    // Font contract against src/render/text.mjs.
    assertEqual(GEN.FONT_CHARSET, T.FONT_CHARSET, 'generator charset matches text.mjs');
    assertDeepEqual([GEN.SMALL.cols, GEN.SMALL.cw, GEN.SMALL.ch, GEN.SMALL.gw, GEN.SMALL.gh],
        [T.FONT_COLS, T.FONT_CELL_W, T.FONT_CELL_H, T.FONT_GW, T.FONT_GH], 'small sheet contract');
    assertDeepEqual([GEN.BIG.cols, GEN.BIG.cw, GEN.BIG.ch, GEN.BIG.gw, GEN.BIG.gh],
        [T.FONT_BIG_COLS, T.FONT_BIG_CELL_W, T.FONT_BIG_CELL_H, T.FONT_BIG_GW, T.FONT_BIG_GH],
        'big sheet contract');
    // Emitted data == generator output, byte-identical serialization.
    const built = GEN.buildMetrics(FONT_PX, FONT_BIG_PX);
    assertDeepEqual(built, T.FONT_METRICS, 'emitted data == generator output');
    assertEqual(GEN.serializeMetrics(built), read_src('src/generated/font-metrics-data.mjs'),
        'emitted file is byte-identical to a fresh serialization');
    // Policy pins recomputed from the sheet ink bounds, for both fonts.
    const fonts = [
        { g: T.FONT_METRICS['font'], cw: T.FONT_CELL_W, gw: T.FONT_GW, gh: T.FONT_GH, rows_of: glyph_rows },
        { g: T.FONT_METRICS['font-big'], cw: T.FONT_BIG_CELL_W, gw: T.FONT_BIG_GW, gh: T.FONT_BIG_GH,
            rows_of: big_glyph_rows }
    ];
    for (const f of fonts) {
        for (let i = 0; i < CS.length; i++) {
            const ch = CS[i];
            const rows = f.rows_of(i);
            let x0 = -1, x1 = -1;
            for (let x = 0; x < f.gw; x++) {
                for (let y = 0; y < f.gh; y++) {
                    if (rows[y][x] === '#') { if (x0 < 0) { x0 = x; } x1 = x; break; }
                }
            }
            if (ch === ' ' || (ch >= '0' && ch <= '9')) {
                // Legacy monospaced cell: tabular figures, full-box draw.
                assertEqual(f.g.advance[i], f.cw, 'tabular advance for ' + JSON.stringify(ch));
                assertEqual(f.g.ink_x[i], 0, 'legacy source offset for ' + JSON.stringify(ch));
                assertEqual(f.g.ink_w[i], ch === ' ' ? 0 : f.gw, 'legacy source width for ' + JSON.stringify(ch));
            } else {
                assertTrue(x0 >= 0, 'glyph ' + JSON.stringify(ch) + ' has ink');
                assertEqual(f.g.ink_x[i], x0, 'ink offset matches the sheet for ' + JSON.stringify(ch));
                assertEqual(f.g.ink_w[i], x1 - x0 + 1, 'ink width matches the sheet for ' + JSON.stringify(ch));
                assertEqual(f.g.advance[i], (x1 - x0 + 1) + (f.cw - f.gw),
                    'advance = ink + box gap for ' + JSON.stringify(ch));
            }
        }
    }
});
