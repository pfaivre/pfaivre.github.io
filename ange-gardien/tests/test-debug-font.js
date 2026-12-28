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

test('debug-font: legacy_width reproduces the monospaced formula', () => {
    const cw = E.FONT_CELL_W, gw = E.FONT_GW, bcw = E.FONT_BIG_CELL_W, bgw = E.FONT_BIG_GW;
    assertEqual(FD.legacy_width('abc', 1, false), (3 - 1) * cw + gw);
    assertEqual(FD.legacy_width('abc', 2, false), ((3 - 1) * cw + gw) * 2);
    assertEqual(FD.legacy_width('abc', 1, true), (3 - 1) * bcw + bgw);
    assertEqual(FD.legacy_width('', 1, false), 0);
    assertEqual(FD.legacy_width('', 2, true), 0);
    // Digits are tabular in both modes: identical widths.
    assertEqual(FD.legacy_width('123', 2, false), FD.proportional_width('123', 2, false));
    assertEqual(FD.legacy_width('123', 2, true), FD.proportional_width('123', 2, true));
    // Narrow letters tighten only in proportional mode.
    assertTrue(FD.proportional_width('il', 1, false) < FD.legacy_width('il', 1, false),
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
    assertEqual(rows[d].advance, rows[d].legacyAdvance, 'digits keep the tabular cell');
    assertEqual(rows[sp].ink_w, 0, 'space has no ink');
    assertEqual(rows[i].cellX, (i % E.FONT_COLS) * E.FONT_CELL_W, 'cell x from the sheet grid');
    assertEqual(rows[i].cellY, Math.floor(i / E.FONT_COLS) * E.FONT_CELL_H, 'cell y from the sheet grid');
    const bigRows = FD.metrics_rows(true);
    assertEqual(bigRows.length, E.FONT_CHARSET.length, 'big font rows too');
    assertEqual(bigRows[E.FONT_INDEX['i']].advance, E.FONT_METRICS['font-big'].advance[E.FONT_INDEX['i']]);
});

test('debug-font: sample_lines builds the font × mode matrix with both widths', () => {
    const lines = FD.sample_lines('il', 2, {});
    assertEqual(lines.length, 4, 'two fonts × two modes by default');
    for (const line of lines) {
        assertEqual(line.width, line.mode === 'legacy' ? line.legacyWidth : line.proportionalWidth,
            'line width follows its mode');
        assertEqual(line.legacyWidth, FD.legacy_width('il', 2, line.big), 'legacy width measured');
        assertEqual(line.proportionalWidth, FD.proportional_width('il', 2, line.big),
            'proportional width measured');
        assertEqual(line.scale, 2);
        assertEqual(line.text, 'il');
    }
    const filtered = FD.sample_lines('il', 1, { fonts: [false], modes: ['proportional'], shadow: true });
    assertEqual(filtered.length, 1, 'filters apply');
    assertEqual(filtered[0].big, false);
    assertEqual(filtered[0].mode, 'proportional');
    assertEqual(filtered[0].shadow, true);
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
    const hub = read_src('debug/index.html');
    assertTrue(hub.includes('href="font.html"'), 'debug hub links the font page');
});
