// Tests for the font debug page logic (debug/font.html + debug/font-debug.mjs).
// The factory is evaluated bare — mjsToClassic + new Function, the same way the
// browser page imports it — against the real font data from E, so the page's
// measurable logic is pinned without a browser.

const FD = new Function(
    mjsToClassic(read_src('debug/font-debug.mjs')) +
    '\n;return createFontDebug;')()({
    FONT_CHARSET: E.FONT_CHARSET,
    FONT_INDEX: E.FONT_INDEX,
    FONT_FALLBACK_INDEX: E.FONT_FALLBACK_INDEX,
    FONT_METRICS: E.FONT_METRICS,
    font_metrics: E.font_metrics
});

test('debug-font: proportional_width matches the real Renderer.text_width', () => {
    const r = Object.create(E.Renderer.prototype);
    const samples = ['il', 'Il livre illegal !', 'Notes de version', '123', 'éèê — 8/8', 'Œuvre', ''];
    for (const big of [false, true]) {
        for (const scale of [1, 2, 3]) {
            for (const s of samples) {
                assertEqual(FD.proportional_width(s, scale, big), r.text_width(s, scale, big),
                    'width match for ' + JSON.stringify(s) + ' scale ' + scale + ' big ' + big);
            }
        }
    }
});

test('debug-font: proportional width keeps digits tabular and tightens narrow letters', () => {
    const cw = E.FONT_CELL_W, gw = E.FONT_GW, bcw = E.FONT_BIG_CELL_W, bgw = E.FONT_BIG_GW;
    // Digits keep the full cell (advance = cell width, last glyph = full box),
    // so an all-digit string measures (n-1) cells + one glyph box.
    assertEqual(FD.proportional_width('123', 2, false), ((3 - 1) * cw + gw) * 2,
        'digits keep the tabular cell (small font)');
    assertEqual(FD.proportional_width('123', 2, true), ((3 - 1) * bcw + bgw) * 2,
        'digits keep the tabular cell (big font)');
    assertEqual(FD.proportional_width('', 2, false), 0, 'empty string measures 0');
    // Narrow letters tighten against the cell grid.
    assertTrue(FD.proportional_width('il', 1, false) < 2 * cw,
        'proportional narrows narrow letters');
});

test('debug-font: unsupported_chars lists out-of-charset characters once each', () => {
    assertDeepEqual(FD.unsupported_chars('œuf Œuf'), ['œ', 'Œ']);
    assertDeepEqual(FD.unsupported_chars('Noël 123 — l\'île'), []);
    assertDeepEqual(FD.unsupported_chars(''), []);
});

test('debug-font: metrics_rows exposes the emitted metrics per glyph', () => {
    const rows = FD.metrics_rows(false);
    assertEqual(rows.length, E.FONT_CHARSET.length, 'one row per charset glyph');
    const i = E.FONT_INDEX['i'], m = E.FONT_INDEX['m'];
    const d = E.FONT_INDEX['0'], sp = E.FONT_INDEX[' '];
    assertEqual(rows[i].advance, E.FONT_METRICS['font'].advance[i], 'advance from the emitted data');
    assertEqual(rows[i].ink_w, E.FONT_METRICS['font'].ink_w[i], 'ink width from the emitted data');
    assertTrue(rows[i].advance < rows[m].advance, 'i advances less than m');
    assertEqual(rows[d].advance, E.FONT_CELL_W, 'digits keep the tabular cell');
    assertEqual(rows[sp].ink_w, 0, 'space has no ink');
    assertEqual(rows[i].cellX, (i % E.FONT_COLS) * E.FONT_CELL_W, 'cell x from the sheet grid');
    assertEqual(rows[i].cellY, Math.floor(i / E.FONT_COLS) * E.FONT_CELL_H, 'cell y from the sheet grid');
    const bigRows = FD.metrics_rows(true);
    assertEqual(bigRows.length, E.FONT_CHARSET.length, 'big font rows too');
    assertEqual(bigRows[E.FONT_INDEX['i']].advance, E.FONT_METRICS['font-big'].advance[E.FONT_INDEX['i']]);
    assertEqual(bigRows[E.FONT_INDEX['0']].advance, E.FONT_BIG_CELL_W,
        'big digits keep the tabular cell');
});

test('debug-font: sample_lines builds one line per font with the measured width', () => {
    const lines = FD.sample_lines('il', 2, {});
    assertEqual(lines.length, 2, 'both fonts always displayed');
    assertDeepEqual(lines.map(l => l.big), [false, true], 'small font first, then big');
    for (const line of lines) {
        assertEqual(line.width, FD.proportional_width('il', 2, line.big), 'width measured');
        assertEqual(line.scale, 2);
        assertEqual(line.text, 'il');
        assertEqual(line.shadow, false, 'no shadow by default');
    }
    const shadowed = FD.sample_lines('il', 1, { shadow: true });
    assertEqual(shadowed.length, 2, 'both fonts with shadow too');
    assertTrue(shadowed.every(l => l.shadow), 'shadow flag propagates');
});

test('debug-font: glyph_index falls back to ? for unknown characters', () => {
    assertEqual(FD.glyph_index('a'), E.FONT_INDEX['a']);
    assertEqual(FD.glyph_index('œ'), E.FONT_FALLBACK_INDEX);
    assertEqual(FD.glyph_index(' '), E.FONT_INDEX[' ']);
});

test('debug-font: the page wires the factory to the real modules and the try-it box', () => {
    const html = read_src('debug/font.html');
    assertTrue(html.includes("import { createFontDebug } from './font-debug.mjs';"),
        'page imports the factory');
    assertTrue(html.includes("from '../src/generated/font-metrics-data.mjs'"),
        'page imports the generated metrics');
    assertTrue(html.includes("from '../src/render/text.mjs'"), 'page imports the real text module');
    assertTrue(html.includes('id="sample-text"'), 'try-it text box present');
    assertTrue(html.includes('id="lines"'), 'render area present');
    // The Renderer constructor calls resize(), which needs these prototype
    // extensions — without them the page fails at boot (found by smoke test).
    assertTrue(html.includes("import '../src/ui/frame.mjs';"), 'page imports frame.mjs (read_insets)');
    assertTrue(html.includes("import '../src/render/camera.mjs';"), 'page imports camera.mjs (clamp_camera)');
    // The #result readout follows the shared debug-page contract so automated
    // drivers can wait for RESULT and fail on JSERROR/CBERROR (same lifecycle
    // as the other debug pages).
    assertTrue(html.includes('id="result">pending<'), 'result readout starts pending');
    assertTrue(html.includes('window.onerror'), 'window error handler present');
    assertTrue(html.includes("'JSERROR '"), 'JSERROR prefix on window/boot errors');
    assertTrue(html.includes("'CBERROR '"), 'CBERROR prefix on load-callback errors');
    assertTrue(html.includes("'RESULT charset='"), 'RESULT line on success');
    assertTrue(html.includes('all_ok'), 'page reports a self-check on its RESULT line');
    assertTrue(html.includes('w_prop_small='),
        'current widths reported for automated drivers');
    assertTrue(html.includes("' zoom='"),
        'zoom reported for automated drivers');
    assertTrue(html.includes('unsupported='),
        'out-of-charset count reported for automated drivers');
    assertTrue(html.indexOf('ERREUR') === -1, 'old ERREUR readout format removed');
    // The try-it box observes the current system only: both fonts always
    // displayed, sliders for scale/zoom, no legacy comparison left anywhere.
    assertTrue(html.includes('type="range"'), 'scale/zoom are sliders');
    assertTrue(html.includes('ne change ni le rendu ni les mesures'),
        'scale vs display-zoom difference explained');
    assertTrue(html.includes('id="sheet-view"'), 'fontset sheet view present');
    assertTrue(html.includes('id="anatomy-char"'), 'anatomy glyph picker present');
    assertTrue(html.includes("addEventListener('click'"),
        'planche cells are clickable to select a glyph');
    assertTrue(html.includes('class="details-row"'),
        'inspector tables sit side to side when space allows');
    assertTrue(html.includes('prefers-color-scheme: dark'),
        'canvas colors adapt to the color scheme');
    assertTrue(html.includes('function glyph_source'),
        'light theme draws glyphs from a dark-tinted sheet');
    assertTrue(html.includes('#ece8dc'),
        'light theme uses light canvas backgrounds');
    assertTrue(html.includes("'ink_w '"),
        'anatomy canvas measures ink_w like avance');
    assertTrue(html.includes("'ink_x '"),
        'anatomy canvas measures ink_x too');
    assertTrue(html.includes('setLineDash([4, 3])'),
        'cell outline is dashed in the anatomy canvas');
    assertTrue(html.includes('.sw-cell { border: 1px dashed'),
        'legend shows the cell as a dashed outline');
    assertTrue(html.includes('.sw-box { border: 1px solid'),
        'legend shows the glyph box as a solid outline');
    assertTrue(html.indexOf('opt-small') === -1 && html.indexOf('opt-big') === -1,
        'font visibility checkboxes removed');
    assertTrue(html.indexOf('opt-legacy') === -1, 'legacy mode checkbox removed');
    assertTrue(html.indexOf('draw_legacy') === -1, 'legacy draw path removed');
    assertTrue(html.indexOf('avance legacy') === -1, 'inspector legacy column removed');
    // The try-it canvases keep their true zoomed size: no max-width clamp
    // squashing them horizontally, the excess scrolls into view instead.
    assertTrue(html.includes('#lines { overflow-x: auto; }'),
        'try-it overflow scrolls horizontally');
    assertTrue(html.indexOf('max-width: 100%') === -1,
        'no max-width clamp squashing the try-it canvases');
    const hub = read_src('debug/index.html');
    assertTrue(hub.includes('href="font.html"'), 'debug hub links the font page');
});
