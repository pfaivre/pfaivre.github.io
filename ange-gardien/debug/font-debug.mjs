// Font debug page logic — pure factory, no DOM and no imports: every
// dependency is injected, so tests/test-debug-font.js can evaluate this file
// bare (mjsToClassic + new Function) exactly like the browser page does.
// The page itself is debug/font.html; the rendering boots the real Renderer
// there and calls back into these helpers for everything measurable.
//
// Conventions: widths are in font pixels at the given integer scale, measured
// with the current proportional formula (the game's only rendering mode).

export function createFontDebug(deps) {
    var FONT_CHARSET = deps.FONT_CHARSET;
    var FONT_INDEX = deps.FONT_INDEX;
    var FONT_FALLBACK_INDEX = deps.FONT_FALLBACK_INDEX;
    var FONT_METRICS = deps.FONT_METRICS;
    var font_metrics = deps.font_metrics;

    function glyph_index(ch) {
        var idx = FONT_INDEX[ch];
        return idx === undefined ? FONT_FALLBACK_INDEX : idx;
    }

    // Proportional width: sum of the per-glyph advances plus the
    // last glyph's ink width — mirrors Renderer.text_width (src/render/text.mjs).
    function proportional_width(text, scale, big) {
        var m = font_metrics(big);
        var g = FONT_METRICS[m.sheet];
        var s = String(text);
        var w = 0;
        for (var i = 0; i < s.length; i++) {
            var idx = glyph_index(s.charAt(i));
            w += (i < s.length - 1 ? g.advance[idx] : g.ink_w[idx]) * scale;
        }
        return w;
    }

    // Characters of the text that are not in FONT_CHARSET — they render as
    // the ? fallback glyph, so the page warns about them.
    function unsupported_chars(text) {
        var seen = {}, out = [];
        var s = String(text);
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            if (FONT_INDEX[ch] === undefined && !seen[ch]) {
                seen[ch] = true;
                out.push(ch);
            }
        }
        return out;
    }

    // One row per charset glyph for the inspector table: sheet cell position
    // and emitted metrics.
    function metrics_rows(big) {
        var m = font_metrics(big);
        var g = FONT_METRICS[m.sheet];
        var rows = [];
        for (var i = 0; i < FONT_CHARSET.length; i++) {
            rows.push({
                ch: FONT_CHARSET.charAt(i),
                index: i,
                cellX: (i % m.cols) * m.cw,
                cellY: Math.floor(i / m.cols) * m.ch,
                ink_x: g.ink_x[i],
                ink_w: g.ink_w[i],
                advance: g.advance[i],
                gw: m.gw,
                gh: m.gh
            });
        }
        return rows;
    }

    // The try-it box lines: one per font (both always displayed), at the
    // requested scale, each with its measured width.
    function sample_lines(text, scale, opts) {
        opts = opts || {};
        var lines = [];
        var fonts = [false, true];
        for (var f = 0; f < fonts.length; f++) {
            var big = fonts[f];
            lines.push({
                big: big,
                scale: scale,
                shadow: !!opts.shadow,
                text: String(text),
                width: proportional_width(text, scale, big)
            });
        }
        return lines;
    }

    return {
        glyph_index: glyph_index,
        proportional_width: proportional_width,
        unsupported_chars: unsupported_chars,
        metrics_rows: metrics_rows,
        sample_lines: sample_lines
    };
}
