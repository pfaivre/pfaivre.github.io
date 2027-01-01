
const L = E.AGLayout;
const IL = E.AGIntroLayout;

// Mirrors Renderer.text_width (src/render/text.mjs) on the generated
// per-glyph metrics (E.FONT_METRICS): sum of the advances plus the last
// glyph's ink width — proportional spacing, digits keep their tabular cell.
function layout_text_width(text, scale, big) {
    const g = E.FONT_METRICS[big ? 'font-big' : 'font'];
    const s = String(text);
    let w = 0;
    for (let i = 0; i < s.length; i++) {
        let idx = E.FONT_INDEX[s.charAt(i)];
        if (idx === undefined) { idx = E.FONT_FALLBACK_INDEX; }
        w += (i < s.length - 1 ? g.advance[idx] : g.ink_w[idx]) * scale;
    }
    return w;
}

// Height of one small-font text line including the unified shadow offset:
// mirrors Renderer.text_line_height (FONT_GH = 8, TEXT_SHADOW_SMALL.offset = 1,
// src/render/text.mjs).
function text_line_h(textScale) {
    return 8 * textScale + 1;
}

function layout_wrap(scale) {
    return function(text, maxW, textScale) {
        // textScale mirrors wrap_text's third argument: the absolute scale
        // to measure at (defaults to the closure scale).
        const s = textScale || scale;
        const words = String(text).toUpperCase().split(/\s+/);
        const lines = [];
        let cur = '';
        words.forEach(function(word) {
            const candidate = cur ? cur + ' ' + word : word;
            if (!cur || layout_text_width(candidate, s) <= maxW) { cur = candidate; }
            else { lines.push(cur); cur = word; }
        });
        if (cur) { lines.push(cur); }
        return lines;
    };
}

// The levels layout takes a small measure object: the integer text scale,
// the text width function (wide tier 0 gates the title vs the Jackpotager
// block on measured horizontal fit) and the vegetable count.
function level_layout(w, h, scale, count) {
    return L.levels(w, h, scale, count, {
        scale: Math.max(1, Math.round(scale)),
        width: layout_text_width,
        vegetables: E.VEGETABLES.length
    });
}

function layout_overlap(a, b) {
    const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return x * y;
}

test('layout: game HUD controls stay in bounds and never overlap', function() {
    const viewports = [
        [320, 568, 1.5], [390, 844, 1.5], [400, 300, 1], [480, 320, 1.5],
        [667, 375, 1.5], [844, 390, 1.5], [1920, 1080, 2],
        // Short touch-landscape frames at the forced touch scale 2 (regression:
        // the stacked action row used to hang below the frame, and the single
        // row overflowed when the bar clamp went under the tool size).
        [844, 250, 2], [568, 320, 2], [932, 280, 2], [1000, 300, 2], [1200, 250, 2]
    ];
    viewports.forEach(function(vp) {
        const w = vp[0], h = vp[1], layout = L.game(w, h, vp[2]);
        const rects = layout.tools.concat([layout.timer, layout.launch, layout.levels]);
        rects.forEach(function(r, i) {
            assertTrue(r.x >= 0 && r.x + r.w <= w, 'horizontal bounds at ' + w + 'x' + h);
            assertTrue(r.y >= layout.botY && r.y + r.h <= h, 'vertical bounds at ' + w + 'x' + h);
            for (let j = i + 1; j < rects.length; j++) {
                assertEqual(layout_overlap(r, rects[j]), 0, 'overlap at ' + w + 'x' + h);
            }
        });
        // The timer label (drawn at timerBar.y + ux(5), one small-font line)
        // must stay inside its bar whatever the height fitting did.
        const ts1 = Math.max(1, Math.round(vp[2]));
        assertTrue(layout.timerBar.y + Math.round(5 * vp[2]) + text_line_h(ts1)
            <= layout.timerBar.y + layout.timerBar.h,
            'timer label fits its bar at ' + w + 'x' + h);
    });
});

test('layout: HUD switches to two rows only when the single row does not fit', function() {
    assertEqual(L.game(480, 320, 1.5).mode, 'stacked');
    assertEqual(L.game(667, 375, 1.5).mode, 'stacked');
    assertEqual(L.game(844, 390, 1.5).mode, 'single');
    assertEqual(L.game(400, 300, 1).mode, 'stacked');
});

test('layout: guide scale is capped by viewport height (integer cap — uniform pixel scaling)', function() {
    assertEqual(L.guide_scale(240, 1.5), 1);
    assertEqual(L.guide_scale(320, 1.5), 1, 'floored cap: floor(320/240) = 1');
    assertEqual(L.guide_scale(480, 1.5), 1.5, 'floor(480/240) = 2 >= 1.5 -> raw scale kept');
    assertEqual(L.guide_scale(120, 2), 1);
    assertEqual(L.guide_scale(844, 2), 2, 'touch scale 2 kept on tall phones');
    assertEqual(L.guide_scale(390, 2), 1, 'landscape phone: floor(390/240) = 1 caps the touch scale');
});

test('layout: guide pages keep text, scene, page counter, and buttons legible', function() {
    const viewports = [[320, 120, 1.5], [320, 140, 1.5], [320, 160, 1.5],
        [320, 240, 1.5], [280, 320, 1.5], [320, 568, 1.5], [390, 844, 1.5],
        [390, 844, 2], [400, 300, 1], [844, 390, 1.5], [1920, 1080, 2]];
    const groups = ['general', 'cut_grass', 'katana', 'mine', 'toggle'];
    let seenPreview = false;
    viewports.forEach(function(vp) {
        const w = vp[0], h = vp[1], scale = vp[2];
        const guideScale = L.guide_scale(h, scale);
        const textScale = Math.max(1, Math.round(guideScale));
        const titleScale = guideScale <= 1 ? 1 : Math.max(1, Math.floor(guideScale * 2));
        const titleLineH = 14 * titleScale + 2;
        const subtitleLineH = 14 * textScale + 2;
        groups.forEach(function(group) {
            E.AGGuide.pages(group).forEach(function(page) {
                [false, true].forEach(function(preview) {
                    const layout = L.guide(w, h, scale, {
                        title: E.AGGuide.TITLE, subtitle: page.title, text: page.text,
                        titleLineH: titleLineH, subtitleLineH: subtitleLineH,
                        pageLabel: '1 / 8', buttons: [{}, {}],
                        preview: preview ? { worldW: E.GUIDE_SCENE_COLS * E.CELL,
                            worldH: E.GUIDE_SCENE_ROWS * E.CELL } : null
                    }, layout_wrap(textScale), text_line_h(textScale));
                    assertTrue(layout.x >= 0 && layout.x + layout.w <= w, 'guide panel fits horizontally');
                    assertTrue(layout.y >= 0 && layout.y + layout.h <= h, 'guide panel fits vertically');
                    assertTrue(layout.subtitleY - layout.titleY >= titleLineH,
                        'title stays above the subtitle: ' + page.id);
                    assertEqual(layout.buttons.length, 2, 'previous and next buttons are present');
                    layout.lines.forEach(function(line) {
                        assertTrue(layout.textX + layout_text_width(line.text, textScale) <= layout.textX + layout.textW,
                            'guide text wraps inside the panel: ' + page.id);
                        assertTrue(line.h >= text_line_h(textScale),
                            'guide line boxes never shrink below the glyphs: ' + page.id);
                    });
                    const first = layout.lines[0];
                    const last = layout.lines[layout.lines.length - 1];
                    assertTrue(last.y + last.h <= layout.pageY, 'text stays above the page counter');
                    assertTrue(layout.pageY + layout.lineH <= layout.buttons[0].y,
                        'page counter stays above the buttons');
                    layout.buttons.forEach(function(button) {
                        assertTrue(button.y + button.h <= layout.y + layout.h, 'buttons stay inside the panel');
                    });
                    if (preview) {
                        // Integer snapping (phase 3): the scene is omitted
                        // when even one whole multiple of the guide scale
                        // does not fit; when present it is an exact multiple.
                        if (layout.preview) {
                            seenPreview = true;
                            const m = layout.preview.h / (E.GUIDE_SCENE_ROWS * E.CELL * guideScale);
                            assertTrue(m >= 1 && Math.abs(m - Math.round(m)) < 1e-9,
                                'scene snaps to whole multiples of the guide scale: ' + page.id);
                            if (layout.sideBySide) {
                                assertTrue(layout.preview.x + layout.preview.w <= layout.textX,
                                    'scene stays beside the text: ' + page.id);
                                assertTrue(layout.preview.y >= layout.subtitleY + subtitleLineH,
                                    'scene stays below the subtitle: ' + page.id);
                            } else {
                                assertTrue(layout.preview.y + layout.preview.h <= first.y,
                                    'scene stays above the text: ' + page.id);
                            }
                            assertTrue(Math.abs(E.GUIDE_SCENE_ROWS * layout.preview.w -
                                E.GUIDE_SCENE_COLS * layout.preview.h) <= 1e-9,
                                'scene keeps its exact cols:rows aspect ratio');
                        }
                    } else {
                        assertEqual(layout.preview, null, 'text-only pages have no scene');
                    }
                });
            });
        });
    });
    assertTrue(seenPreview, 'at least one viewport keeps a scene preview');
});

test('layout: the 4x3 scene preview fits a touch phone at scale 2', function() {
    // Regression pin: at touch scale 2 the old 6x3 scene (384px wide) exceeded
    // the text column on a 390px phone, so the preview was dropped entirely.
    const w = 390, h = 844, scale = 2;
    const guideScale = L.guide_scale(h, scale);
    const textScale = Math.max(1, Math.round(guideScale));
    const titleScale = guideScale <= 1 ? 1 : Math.max(1, Math.floor(guideScale * 2));
    const page = E.AGGuide.pages('general')[0];
    const layout = L.guide(w, h, scale, {
        title: E.AGGuide.TITLE, subtitle: page.title, text: page.text,
        titleLineH: 14 * titleScale + 2, subtitleLineH: 14 * textScale + 2,
        pageLabel: '1 / 8', buttons: [{}, {}],
        preview: { worldW: E.GUIDE_SCENE_COLS * E.CELL, worldH: E.GUIDE_SCENE_ROWS * E.CELL } },
        layout_wrap(textScale), text_line_h(textScale));
    assertTrue(!!layout.preview, 'the preview is shown on a 390x844 touch phone');
    if (layout.preview) {
        assertEqual(layout.preview.w, E.GUIDE_SCENE_COLS * E.CELL * guideScale, 'one scene multiple wide');
        assertEqual(layout.preview.h, E.GUIDE_SCENE_ROWS * E.CELL * guideScale, 'one scene multiple tall');
    }
});

test('layout: the 4x3 scene preview is kept whenever one whole multiple fits', function() {
    // Regression: the compact/minimal tiers capped the preview below one
    // scene height (80/48 < 96), forcing m = 0 there — previews vanished on
    // screens that could show a whole scene (932x280 touch landscape).
    const w = 932, h = 280, scale = 2;
    const guideScale = L.guide_scale(h, scale);
    const textScale = Math.max(1, Math.round(guideScale));
    const titleScale = guideScale <= 1 ? 1 : Math.max(1, Math.floor(guideScale * 2));
    const page = E.AGGuide.pages('general')[0];
    const spec = {
        title: E.AGGuide.TITLE, subtitle: page.title, text: page.text,
        titleLineH: 14 * titleScale + 2, subtitleLineH: 14 * textScale + 2,
        pageLabel: '1 / 8', buttons: [{}, {}],
        preview: { worldW: E.GUIDE_SCENE_COLS * E.CELL, worldH: E.GUIDE_SCENE_ROWS * E.CELL } };
    const layout = L.guide(w, h, scale, spec, layout_wrap(textScale), text_line_h(textScale));
    assertTrue(!!layout.preview, 'the preview is shown at 932x280 when one scene multiple fits');
    if (layout.preview) {
        assertEqual(layout.preview.w, E.GUIDE_SCENE_COLS * E.CELL * guideScale, 'one scene multiple wide');
        assertEqual(layout.preview.h, E.GUIDE_SCENE_ROWS * E.CELL * guideScale, 'one scene multiple tall');
    }
    // Short-wide frames without room for a scene omit the preview AND its
    // column — the text keeps the full inner width (no blank column).
    const sw = L.guide(740, 160, scale, spec, layout_wrap(textScale), text_line_h(textScale));
    if (sw.sideBySide && !sw.preview) {
        assertEqual(sw.textW, sw.headerW, 'no blank preview column reserved when the scene is omitted');
    }
});

test('layout: shop preserves every description line and wraps status messages', function() {
    const w = 390, h = 844, scale = 1.5, textScale = 2;
    const lineH = text_line_h(textScale);
    const status = 'Pas assez de pièces : il en faut 1000 pièces, vous en avez 0.';
    const layout = L.shop(w, h, scale, E.BUYABLES, status, layout_wrap(textScale), lineH);
    assertTrue(layout.compact, 'portrait uses compact cards');
    assertTrue(layout.statusRows.length > 1, 'long status wraps');
    layout.statusRows.forEach(function(line, i) {
        assertTrue(layout_text_width(line.text, textScale) <= w - Math.round(32 * scale), 'status line fits');
        if (i > 0) {
            assertTrue(line.y - layout.statusRows[i - 1].y >= lineH,
                'status lines never overlap (glyphs + shadow) at ' + w + 'x' + h);
        }
    });
    layout.rows.forEach(function(row) {
        assertTrue(row.lines.length > 0, 'description is present');
        assertTrue(row.lineH >= lineH, 'line height fits the glyphs plus shadow: ' + row.item.id);
        assertTrue(row.descY >= row.nameY + lineH,
            'description starts below the full name line: ' + row.item.id);
        row.lines.forEach(function(line) {
            assertTrue(layout_text_width(line.text, textScale) <= row.textW, 'description line fits');
        });
        assertTrue(row.buttonY >= row.descY + row.lines.length * row.lineH,
            'purchase button starts below the full description: ' + row.item.id);
        assertTrue(row.h >= row.buttonY + row.buttonH, 'purchase button fits inside its card');
    });
    assertTrue(layout.rows[0].lines.length > 2, 'long portrait description is not capped at two lines');
});

test('layout: shop name/pips row never overlaps the description (backlog 8)', function() {
    // The purchased bullets share the item-name row (right-aligned in the UI),
    // so the description must start below a full text line under the name.
    // The assertion uses the REAL text-line height (glyphs + shadow offset),
    // not the layout line height, so a font-metric change cannot silently
    // reintroduce an overlap.
    const viewports = [[320, 568, 1.5], [390, 844, 1.5], [844, 390, 1.5], [1920, 1080, 2], [400, 300, 1]];
    viewports.forEach(function(vp) {
        const textScale = Math.max(1, Math.round(vp[2]));
        const layout = L.shop(vp[0], vp[1], vp[2], E.BUYABLES, '',
            layout_wrap(textScale), text_line_h(textScale));
        layout.rows.forEach(function(row) {
            assertTrue(row.descY >= row.nameY + text_line_h(textScale),
                'description starts below the name/pips row: ' + row.item.id + ' at ' + vp[0] + 'x' + vp[1]);
        });
    });
});

test('layout: shop name and purchase pips never overlap horizontally', function() {
    // Name is left-aligned and pips right-aligned on the same row: their
    // widths must fit the text column together (worst case: every pip filled).
    const viewports = [[320, 568, 1.5], [390, 844, 1.5], [844, 390, 1.5], [1920, 1080, 2], [400, 300, 1]];
    viewports.forEach(function(vp) {
        const textScale = Math.max(1, Math.round(vp[2]));
        const layout = L.shop(vp[0], vp[1], vp[2], E.BUYABLES, '',
            layout_wrap(textScale), text_line_h(textScale));
        layout.rows.forEach(function(row) {
            const nameW = layout_text_width(row.item.name, textScale);
            const pipsW = layout_text_width('●'.repeat(row.item.max), textScale);
            assertTrue(nameW + pipsW <= row.textW,
                'name + pips fit the text column: ' + row.item.id + ' at ' + vp[0] + 'x' + vp[1]);
        });
    });
});

test('layout: shop cards column is capped at 480 virtual px and centered on wide frames', function() {
    // Backlog: the item cards list spanned the full frame width on desktop.
    // The column now stops at 480 virtual px and centers; frames at or
    // below the cap keep the historical full-width column and margins.
    function ux(scale, n) { return Math.round(n * scale); }
    const wide = L.shop(1920, 1080, 2, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertEqual(wide.cardW, ux(2, 480), 'capped at 480 virtual px at scale 2');
    assertEqual(wide.cardX, Math.round((1920 - wide.cardW) / 2), 'centered on the wide frame');
    assertEqual(wide.maxScroll, 0, 'the whole list fits a 1080p desktop without scrolling');
    const desk = L.shop(1280, 720, 1, E.BUYABLES, '', layout_wrap(1), text_line_h(1));
    assertEqual(desk.cardW, 480, 'capped at 480 virtual px at scale 1');
    assertEqual(desk.cardX, Math.round((1280 - 480) / 2), 'centered at scale 1');
    assertEqual(desk.maxScroll, 0, 'the whole list fits a 720p desktop without scrolling');
    // Mid-size frames now hit the cap too (844px wide at scale 1.5).
    const mid = L.shop(844, 390, 1.5, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertEqual(mid.cardW, ux(1.5, 480), 'capped at 480 virtual px at scale 1.5');
    assertEqual(mid.cardX, Math.round((844 - mid.cardW) / 2), 'centered at scale 1.5');
    [[390, 844, 1.5], [320, 568, 2], [480, 320, 1.5]].forEach(function(vp) {
        const textScale = Math.max(1, Math.round(vp[2]));
        const layout = L.shop(vp[0], vp[1], vp[2], E.BUYABLES, '',
            layout_wrap(textScale), text_line_h(textScale));
        assertEqual(layout.cardW, vp[0] - 2 * ux(vp[2], 8),
            'full-width column kept at ' + vp[0] + 'x' + vp[1]);
        assertEqual(layout.cardX, ux(vp[2], 8), 'historical margin at ' + vp[0] + 'x' + vp[1]);
    });
    // Every row derives from the column: icon, text and buy button inside.
    [wide, desk].forEach(function(layout) {
        layout.rows.forEach(function(row) {
            assertTrue(row.iconX >= layout.cardX &&
                row.iconX + row.iconSize <= layout.cardX + layout.cardW,
                'icon inside the card: ' + row.item.id);
            assertTrue(row.buttonX >= layout.cardX &&
                row.buttonX + row.buttonW <= layout.cardX + layout.cardW,
                'buy button inside the card: ' + row.item.id);
            assertTrue(row.textX >= layout.cardX &&
                row.textX + row.textW <= layout.cardX + layout.cardW,
                'text column inside the card: ' + row.item.id);
        });
    });
});

test('layout: shop Retour sits at the bottom, level-select size, outside the scroll region', function() {
    function ux(scale, n) { return Math.round(n * scale); }
    const viewports = [[1920, 1080, 2], [1280, 720, 1], [844, 390, 1.5], [390, 844, 1.5], [320, 568, 2]];
    viewports.forEach(function(vp) {
        const w = vp[0], h = vp[1], scale = vp[2];
        const textScale = Math.max(1, Math.round(scale));
        const layout = L.shop(w, h, scale, E.BUYABLES, '', layout_wrap(textScale), text_line_h(textScale));
        const back = layout.back, at = w + 'x' + h + '@' + scale;
        assertEqual(back.w, ux(scale, 100), 'level-select-sized Retour width: ' + at);
        assertEqual(back.h, ux(scale, 32), 'level-select-sized Retour height: ' + at);
        assertEqual(back.x, Math.round((w - back.w) / 2), 'Retour centered: ' + at);
        assertEqual(back.y, h - ux(scale, 44), 'Retour lowered to 12 virtual px above the bottom: ' + at);
        assertTrue(back.y + back.h <= h, 'Retour inside the frame: ' + at);
        assertTrue(back.y >= layout.viewportTop, 'Retour below the header: ' + at);
        // The scroll viewport ends just above the fixed button, so no row
        // can ever draw under it, at any scroll offset.
        assertEqual(layout.viewportTop + layout.viewportH, back.y - ux(scale, 8),
            'scroll viewport ends above Retour: ' + at);
    });
    // Short frame: the content still scrolls and the last row stops at the
    // viewport bottom, above the button.
    const short = L.shop(844, 390, 1.5, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertTrue(short.maxScroll > 0, 'short frame scrolls');
    const last = short.rows[short.rows.length - 1];
    assertTrue(last.y + last.h - short.maxScroll <= short.viewportTop + short.viewportH,
        'last row stops at the viewport bottom at max scroll');
});

test('layout: settings Retour matches the boutique — bottom, level-select size, outside the scroll region', function() {
    function ux(scale, n) { return Math.round(n * scale); }
    const viewports = [[1920, 1080, 2], [1280, 720, 1], [844, 390, 1.5], [390, 844, 1.5], [320, 568, 2], [320, 240, 1]];
    viewports.forEach(function(vp) {
        const w = vp[0], h = vp[1], scale = vp[2];
        const layout = L.settings(w, h, scale);
        const back = layout.back, at = w + 'x' + h + '@' + scale;
        assertEqual(back.w, ux(scale, 100), 'level-select-sized Retour width: ' + at);
        assertEqual(back.h, ux(scale, 32), 'level-select-sized Retour height: ' + at);
        assertEqual(back.x, Math.round((w - back.w) / 2), 'Retour centered: ' + at);
        assertEqual(back.y, h - ux(scale, 44), 'Retour lowered to 12 virtual px above the bottom: ' + at);
        assertTrue(back.y + back.h <= h, 'Retour inside the frame: ' + at);
        assertTrue(back.y >= layout.viewportTop, 'Retour below the header: ' + at);
        // The scroll viewport ends just above the fixed button, so no
        // content can ever draw under it, at any scroll offset.
        assertEqual(layout.viewportTop + layout.viewportH, back.y - ux(scale, 8),
            'scroll viewport ends above Retour: ' + at);
        // Same geometry as the boutique's Retour on the same frame.
        const shop = L.shop(w, h, scale, E.BUYABLES, '', layout_wrap(Math.max(1, Math.round(scale))),
            text_line_h(Math.max(1, Math.round(scale))));
        assertDeepEqual([back.x, back.y, back.w, back.h],
            [shop.back.x, shop.back.y, shop.back.w, shop.back.h],
            'settings Retour identical to the boutique Retour: ' + at);
    });
});

test('layout: a frame too short to host any content region reports a zero scroll range', function() {
    // SPEC 4.3 modal policy applied to the screens: with the viewport
    // clamped to zero height, no input may scroll an invisible offset and
    // focus reveal cannot strand an invisible focus ring.
    const tinySettings = L.settings(320, 100, 1);
    assertEqual(tinySettings.viewportH, 0, 'settings viewport clamps to zero on an ultra-short frame');
    assertTrue(tinySettings.contentH > 0, 'settings content still exists');
    assertEqual(tinySettings.maxScroll, 0, 'settings reports a zero scroll range');
    const tinyShop = L.shop(844, 150, 2, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertEqual(tinyShop.viewportH, 0, 'shop viewport clamps to zero on an ultra-short frame');
    assertTrue(tinyShop.contentH > 0, 'shop content still exists');
    assertEqual(tinyShop.maxScroll, 0, 'shop reports a zero scroll range');
    // Normal frames are unaffected.
    assertTrue(L.settings(320, 240, 1).maxScroll > 0, 'normal frames still scroll');
});

test('layout: shop header tiers keep one full card row visible on short frames', function() {
    function ux(scale, n) { return Math.round(n * scale); }
    // Short touch landscape without a status message: the hugging header
    // already leaves one full compact base row (144px at scale 2), so the
    // historical tier 0 stays.
    const short = L.shop(844, 390, 2, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertEqual(short.header.tier, 0, 'the hugging header fits one full row on short landscape');
    assertTrue(short.viewportH >= ux(2, 72),
        'one full compact base row visible (' + short.viewportH + 'px)');
    assertEqual(short.viewportTop + short.viewportH, short.back.y - ux(2, 8),
        'viewport still ends above Retour');
    // Ultra-short frames still compact even without a status message.
    const tiny = L.shop(568, 320, 2, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertEqual(tiny.header.tier, 1, 'ultra-short frames still compact the header');
    // The same frame at scale 1.5 fits comfortably on tier 0.
    const mid = L.shop(844, 390, 1.5, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertEqual(mid.header.tier, 0, 'no compaction when tier 0 fits');
    // 932x430-class landscape stays on tier 0 with room to spare.
    const land = L.shop(838, 430, 2, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertEqual(land.header.tier, 0, 'phone landscape stays on tier 0');
    assertTrue(land.viewportH >= ux(2, 72),
        'one full compact base row visible (' + land.viewportH + 'px)');
    // Tier 0 header values: the historical wide split, and the narrow header
    // hugging the wallet (the old top-Retour slot stays reclaimed).
    const desk = L.shop(1280, 720, 1, E.BUYABLES, '', layout_wrap(1), text_line_h(1));
    assertDeepEqual(desk.header, { tier: 0, titleY: 16, titleBig: true, walletY: 42, walletTextY: 46 },
        'wide tier-0 header unchanged');
    const port = L.shop(390, 844, 1.5, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertDeepEqual(port.header, { tier: 0, titleY: ux(1.5, 12), titleBig: false,
        walletY: ux(1.5, 36) - ux(1.5, 4), walletTextY: ux(1.5, 36) }, 'narrow tier-0 header');
    assertEqual(port.viewportTop, ux(1.5, 56), 'narrow header hugs the wallet (coin bottom + gap)');
    // A wrapping status message brings the reserve back and can push a short
    // frame onto the compact tier: the header grows, one full row still fits.
    const status = 'Pas assez de pièces : il en faut 1000 pièces, vous en avez 0. Revenez plus tard.';
    const withStatus = L.shop(844, 390, 2, E.BUYABLES, status, layout_wrap(2), text_line_h(2));
    const lineH = Math.max(ux(2, 10), text_line_h(2));
    assertTrue(withStatus.statusRows.length > 1, 'long status wraps');
    assertEqual(withStatus.header.tier, 1, 'the status reserve compacts short landscape');
    assertEqual(withStatus.viewportTop, ux(2, 54) + (withStatus.statusRows.length - 1) * lineH,
        'with a message the header grows to baseH + the extra lines');
    assertTrue(withStatus.viewportH >= ux(2, 72), 'one full compact row visible with a status line');
});

test('layout: shop header hugs the wallet when no status message is shown', function() {
    function ux(scale, n) { return Math.round(n * scale); }
    // Without a message the list starts one small gap below the coin bottom
    // instead of below a reserved status slot.
    [[1280, 720, 1], [1920, 1080, 2], [390, 844, 1.5], [844, 390, 2], [838, 430, 2]]
        .forEach(function(vp) {
            const textScale = Math.max(1, Math.round(vp[2]));
            const layout = L.shop(vp[0], vp[1], vp[2], E.BUYABLES, '',
                layout_wrap(textScale), text_line_h(textScale));
            const at = vp[0] + 'x' + vp[1] + '@' + vp[2];
            assertEqual(layout.viewportTop,
                layout.header.walletY + ux(vp[2], 16) + ux(vp[2], 8),
                'header hugs the wallet at ' + at);
            assertEqual(layout.rows[0].y, layout.viewportTop,
                'list starts at the header bottom: ' + at);
        });
    // With a message the reserve exists again: baseH + the extra lines.
    const status = 'Pas assez de pièces : il en faut 1000 pièces, vous en avez 0. Revenez plus tard.';
    const withStatus = L.shop(390, 844, 1.5, E.BUYABLES, status, layout_wrap(2), text_line_h(2));
    const lineH = Math.max(ux(1.5, 10), text_line_h(2));
    assertTrue(withStatus.statusRows.length > 1, 'long status wraps on a phone');
    assertEqual(withStatus.viewportTop, ux(1.5, 68) + (withStatus.statusRows.length - 1) * lineH,
        'the status reserve returns while a message is shown');
    const noStatus = L.shop(390, 844, 1.5, E.BUYABLES, '', layout_wrap(2), text_line_h(2));
    assertTrue(withStatus.viewportTop > noStatus.viewportTop,
        'the reserve costs space only while a message is shown');
});

test('layout: shop wallet coin stays vertically centered on the Pièces text', function() {
    // Both draws are top-anchored: the coin box is 16 virtual px tall, the
    // glyph body 8 — so the coin's top must sit 4 virtual px above the
    // text's top for their centers to coincide, in every header tier.
    function ux(scale, n) { return Math.round(n * scale); }
    [[1920, 1080, 2], [1280, 720, 1], [844, 390, 2], [844, 390, 1.5], [390, 844, 1.5], [320, 568, 2]]
        .forEach(function(vp) {
            const textScale = Math.max(1, Math.round(vp[2]));
            const layout = L.shop(vp[0], vp[1], vp[2], E.BUYABLES, '',
                layout_wrap(textScale), text_line_h(textScale));
            assertEqual(layout.header.walletY, layout.header.walletTextY - ux(vp[2], 4),
                'coin centered on the text at ' + vp[0] + 'x' + vp[1] + '@' + vp[2] +
                ' (tier ' + layout.header.tier + ')');
        });
});

test('layout: modal content never overlaps the button row, even on short screens', function() {
    // Regression: the two-line win title used to push the content lines into
    // the buttons at 480x320@1.5 (small landscape touch viewports).
    const specs = [
        { title: ['Niveau 3', 'réussi !'], stars: 2,
          text: 'Pièces +5 — temps +10 — niveau +20',
          extra: [{ text: 'Total : 130 points', color: '#8a5a1a', scale: 1 }],
          buttons: [{ label: 'Suivant' }, { label: 'Niveaux' }] },
        { title: ['Toudou a heurté un mur !'],
          text: 'Le temps est écoulé et la dernière course a échoué : on retourne au niveau 1 (les niveaux restent débloqués).',
          buttons: [{ label: 'Niveau 1' }, { label: 'Niveaux' }] },
        { title: ['Réinitialiser ?'],
          text: 'Tout sera effacé : niveaux, étoiles, records, pièces, légumes.',
          buttons: [{ label: 'Confirmer' }, { label: 'Annuler' }] }
    ];
    const viewports = [[480, 320, 1.5], [568, 320, 1.5], [480, 280, 1.5], [400, 300, 1],
        [320, 568, 1.5], [390, 844, 1.5], [844, 390, 1.5], [1920, 1080, 2],
        // Short touch-landscape frames at the forced touch scale 2 (regression:
        // line boxes were squeezed below the real glyph height there, so the
        // score text overlapped itself and the buttons).
        [844, 250, 2], [568, 320, 2], [932, 280, 2]];
    viewports.forEach(function(vp) {
        const w = vp[0], h = vp[1], scale = vp[2];
        const textScale = Math.max(1, Math.round(scale));
        specs.forEach(function(spec, si) {
            const geo = L.modal(w, h, scale, spec, layout_wrap(textScale), text_line_h(textScale));
            const at = 'spec ' + si + ' at ' + w + 'x' + h;
            assertTrue(geo.x >= 0 && geo.x + geo.w <= w, 'modal fits horizontally: ' + at);
            assertTrue(geo.y >= 0 && geo.y + geo.h <= h, 'modal fits the viewport: ' + at);
            const buttonsTop = geo.buttons.length
                ? Math.min.apply(null, geo.buttons.map(function(b) { return b.y; }))
                : geo.y + geo.h;
            geo.buttons.forEach(function(b) {
                assertTrue(b.y >= geo.y && b.y + b.h <= geo.y + geo.h, 'button inside the modal: ' + at);
            });
            geo.lines.forEach(function(ln, li) {
                // Only fitting content (maxScroll 0) must end above the
                // button row; overflowing content intentionally keeps every
                // line and scrolls inside the clipped region instead.
                if (geo.maxScroll === 0) {
                    assertTrue(ln.y + ln.h <= buttonsTop, 'content line stays above the buttons: ' + at);
                }
                if (li > 0) {
                    assertTrue(ln.y >= geo.lines[li - 1].y + geo.lines[li - 1].h,
                        'content lines never overlap each other: ' + at);
                }
                if (ln.text !== undefined) {
                    // Line boxes must never shrink below the real glyph
                    // height (glyphs + shadow), whatever the fitting did.
                    const glyphH = text_line_h(Math.max(1, Math.round((ln.scale || 1) * scale)));
                    assertTrue(ln.h >= glyphH, 'line box fits the glyphs: ' + at);
                }
            });
            if (geo.maxScroll > 0) {
                assertEqual(geo.maxScroll, geo.contentH - geo.contentViewportH,
                    'overflow exposes a consistent scroll range: ' + at);
            }
            if (geo.lines.length) {
                assertTrue(geo.titleY0 + spec.title.length * geo.titleLineH <= geo.lines[0].y,
                    'title stays above the content: ' + at);
            }
            // No silent truncation where the content fits at glyph height:
            // an unconstrained tall frame keeps every line.
            const tall = L.modal(w, 4000, scale, spec, layout_wrap(textScale), text_line_h(textScale));
            assertEqual(geo.lines.length, tall.lines.length, 'all content lines kept: ' + at);
        });
    });
});

test('layout: focus reveal scrolls offscreen widgets in both directions', function() {
    const layout = level_layout(390, 844, 1.5, 18);
    const first = layout.cells[0], last = layout.cells[layout.cells.length - 1];
    const bottom = layout.viewportTop + layout.viewportH;
    assertTrue(last.y + last.h > bottom, 'last level starts offscreen');
    const lastOffset = L.reveal(layout, 0, last);
    assertTrue(last.y - lastOffset >= layout.viewportTop && last.y - lastOffset + last.h <= bottom,
        'last level is fully visible');
    const firstScrolled = { x: first.x, y: first.y - lastOffset, w: first.w, h: first.h };
    const firstOffset = L.reveal(layout, lastOffset, firstScrolled);
    assertEqual(firstOffset, 0, 'first level reveals the top of the list');
    assertTrue(first.y - firstOffset >= layout.viewportTop, 'first level is visible again');
});

test('layout: level select keeps one full cell row visible on short touch frames', function() {
    // Regression: at the forced touch scale 2 the fixed chrome left a 14px
    // scroll viewport at 844x250 — no scroll position could reveal a
    // complete level cell. Height tiers compact the chrome and the cells
    // until one full row fits (draw_levels reads layout.tier for cell content).
    const viewports = [[844, 250, 2], [568, 320, 2], [932, 280, 2], [480, 320, 2],
        [844, 200, 2], [844, 150, 2], [390, 844, 2], [844, 390, 2], [1920, 1080, 2]];
    viewports.forEach(function(vp) {
        const w = vp[0], h = vp[1], scale = vp[2];
        const layout = level_layout(w, h, scale, 18);
        const at = w + 'x' + h + '@' + scale;
        assertTrue(layout.viewportH >= layout.cells[0].h,
            'one full cell row visible in the scroll viewport: ' + at);
        if (layout.tier === 0 && layout.narrow) {
            assertTrue(layout.viewportTop >= 54 * scale,
                'full narrow header hugs the title + jackpot block: ' + at);
        } else if (layout.tier === 1) {
            assertTrue(layout.viewportTop >= (layout.narrow ? 33 : 20) * scale,
                'compact header hugs its content: ' + at);
        } else if (layout.tier === 2) {
            assertTrue(layout.viewportTop >= 16 * scale,
                'minimal header hugs the title: ' + at);
        }
        layout.cells.forEach(function(c) {
            assertTrue(c.x >= 0 && c.x + c.w <= w, 'cells inside the frame horizontally: ' + at);
        });
        assertTrue(layout.settings.y + layout.settings.h <= h &&
            layout.shop.y + layout.shop.h <= h, 'nav buttons on-canvas: ' + at);
    });
    // Normal frames keep the historical (tier 0) layout.
    assertEqual(level_layout(390, 844, 1.5, 18).tier, 0, 'portrait phone keeps the full layout');
    assertEqual(level_layout(844, 390, 2, 18).tier, 0, 'phone landscape keeps the full layout');
    assertEqual(level_layout(1920, 1080, 2, 18).tier, 0, 'desktop keeps the full layout');
    const fractional = level_layout(844, 390, 1.5, 18);
    assertEqual(fractional.header.title.scale, 3, 'wide big title keeps the independent ts(2) rounding');
    assertTrue(level_layout(844, 250, 2, 18).tier >= 1, 'short touch frame compacts');
});

test('layout: wide tier 0 keeps the title and the Jackpotager block apart', function() {
    // v60 thermos finding: tier selection used height alone, so short wide
    // frames kept tier 0 and the title overlapped the Jackpotager block
    // (480x320@2 and 568x320@2 overlapped by 228px and 140px; 568x390@2 was
    // latently overlapping on main too). The gate measures both rectangles
    // and compacts to the next tier when they would collide.
    const cases = [
        { w: 480, h: 320, scale: 2, tier: 1 },
        { w: 568, h: 320, scale: 2, tier: 1 },
        { w: 568, h: 390, scale: 2, tier: 1 },
        { w: 667, h: 375, scale: 1.5, tier: 0 },
        { w: 844, h: 390, scale: 2, tier: 0 },
        { w: 1920, h: 1080, scale: 2, tier: 0 }
    ];
    cases.forEach(function(c) {
        const layout = level_layout(c.w, c.h, c.scale, 18);
        const at = c.w + 'x' + c.h + '@' + c.scale;
        assertEqual(layout.tier, c.tier, 'tier at ' + at);
        const header = layout.header;
        if (layout.tier !== 0 || layout.narrow || !header.jackpot) { return; }
        // When tier 0 keeps the side-by-side block, the measured rectangles
        // (same math as the draw in menu-screens.mjs) must not overlap.
        const title = header.title;
        const titleRight = title.x + layout_text_width(title.text, title.scale, title.big);
        const j = header.jackpot;
        const jtxt = 'Jackpotager : 0/' + E.VEGETABLES.length + ' légumes';
        const blockW = Math.max(layout_text_width(jtxt, j.scale, false),
            E.VEGETABLES.length * j.vegSize + (E.VEGETABLES.length - 1) * j.vegGap);
        const blockLeft = c.w - j.marginX - blockW;
        assertTrue(titleRight <= blockLeft,
            'title and Jackpotager block do not overlap at ' + at +
            ' (title right ' + titleRight + ', block left ' + blockLeft + ')');
    });
});

test('layout: settings scroll height reaches the reset button at the end', function() {
    const layout = L.settings(844, 390, 1.5);
    // Content runs from the viewport top to the panel bottom (the reset
    // button is the LAST element, inside the panel) plus its bottom margin;
    // maxScroll derives from it.
    assertTrue(layout.contentH + layout.viewportTop >= layout.reset.y + layout.reset.h,
        'the scroll content covers the reset button');
    assertEqual(layout.maxScroll, Math.max(0, layout.contentH - layout.viewportH));
    // Arrangement: ONE panel holds everything, stacked vertically — the
    // toggle rows, then the Guide and Notes de version links, then reset.
    [layout.rules, layout.notes].forEach(function(w) {
        assertTrue(w.y >= layout.panel.y && w.y + w.h <= layout.panel.y + layout.panel.h,
            'content inside the panel vertically');
        assertEqual(w.x, layout.panel.x, 'content aligned with the panel');
        assertEqual(w.w, layout.panel.w, 'links span the full panel width');
    });
    // The reset button keeps side margins inside the panel.
    assertTrue(layout.reset.x > layout.panel.x, 'reset inset from the left border');
    assertTrue(layout.reset.x + layout.reset.w < layout.panel.x + layout.panel.w,
        'reset inset from the right border');
    assertEqual(layout.reset.x - layout.panel.x,
        layout.panel.x + layout.panel.w - (layout.reset.x + layout.reset.w),
        'equal side margins');
    assertTrue(layout.reset.y >= layout.panel.y && layout.reset.y + layout.reset.h <= layout.panel.y + layout.panel.h,
        'reset inside the panel vertically');
    assertEqual(layout.rows.length, 4);
    assertDeepEqual(layout.rows.map(row => row.action),
        ['toggle_sound', 'toggle_music', 'toggle_timer', 'cycle_render_quality']);
    assertDeepEqual(layout.rows.map(row => row.setting),
        ['sound', 'music', 'timer_disabled', 'render_quality']);
    assertEqual(layout.rows[3].kind, 'choice', 'render quality uses a choice row');
    assertTrue(layout.rules.y >= layout.rows[3].rect.y + layout.rows[3].rect.h,
        'links below the toggle and render-choice rows');
    assertTrue(layout.notes.y >= layout.rules.y + layout.rules.h, 'notes below the guide link');
    assertTrue(layout.reset.y >= layout.notes.y + layout.notes.h, 'reset below the links');
});

test('layout: settings panel respects responsive margins', function() {
    // Wide frame: the panel caps at 360 virtual px, centered.
    const wide = L.settings(844, 390, 1.5);
    assertEqual(wide.panel.w, Math.round(360 * 1.5), 'panel capped at 360 virtual px');
    assertEqual(wide.panel.x, Math.round((844 - wide.panel.w) / 2), 'centered on wide frames');
    // Narrow frame: the panel shrinks to the frame minus two 16px margins.
    const narrow = L.settings(320, 240, 1);
    assertEqual(narrow.panel.w, 320 - 32, 'narrow frame shrinks the panel');
    assertEqual(narrow.panel.x, 16, '16px margin kept on narrow frames');
    // Rows, links and reset follow the panel on every frame, and the panel
    // hugs its stacked content (no dead space): pad 12 + four 24px rows and
    // two 24px links with 2px gaps + gap 6 + reset 36 + pad 12.
    [wide, narrow].forEach(function(layout) {
        const s = layout === wide ? 1.5 : 1;
        layout.rows.forEach(function(row) {
            assertEqual(row.rect.w, layout.panel.w, 'rows span the panel');
            assertEqual(row.rect.h, Math.round(24 * s), 'rows hug their content');
            assertTrue(row.rect.x >= layout.panel.x && row.rect.x + row.rect.w <= layout.panel.x + layout.panel.w,
                'rows inside the panel horizontally');
        });
        assertEqual(layout.panel.h, Math.round((12 + 24 + 2 + 24 + 2 + 24 + 2 + 24 + 2 + 24 + 2 + 24 + 6 + 36 + 12) * s),
            'panel hugs its stacked content');
        [layout.rules, layout.notes].forEach(function(w) {
            assertEqual(w.w, layout.panel.w, 'links span the panel');
            assertEqual(w.h, Math.round(24 * s), 'links match the row height');
        });
        assertEqual(layout.reset.w, layout.panel.w - 2 * Math.round(20 * s),
            'reset keeps 20 virtual px side margins');
        // The six list items sit tighter together than the reset button.
        const itemGap = layout.rules.y - (layout.rows[3].rect.y + layout.rows[3].rect.h);
        assertEqual(itemGap, Math.round(2 * s), 'list items keep a 2 virtual px gap');
        assertEqual(layout.notes.y - (layout.rules.y + layout.rules.h), itemGap,
            'the two links share the item gap');
        assertEqual(layout.reset.y - (layout.notes.y + layout.notes.h), Math.round(6 * s),
            'reset keeps a larger 6 virtual px gap');
    });
});

test('layout: modal extra lines wrap like the body text, keeping color and scale', function() {
    // The release-notes modal passes long note lines as extra entries; they
    // must wrap at the body width instead of overflowing the panel.
    const scale = 1;
    const geo = L.modal(400, 600, scale, {
        title: ['Notes de version'],
        extra: [
            { text: 'v45', color: '#8a5a1a', scale: 1 },
            { text: 'UN MESSAGE BEAUCOUP TROP LONG POUR TENIR SUR UNE SEULE LIGNE DANS LE PANNEAU',
                color: '#3a2f26', scale: 1 }
        ],
        buttons: [{ label: 'Fermer' }]
    }, layout_wrap(1), text_line_h(1));
    const texts = geo.lines.map(function(ln) { return ln.text; });
    // The test wrap helper uppercases; compare case-insensitively.
    assertEqual(texts[0].toLowerCase(), 'v45', 'the version header stays on one line');
    assertTrue(texts.length > 2, 'the long note wraps onto several lines: ' + texts.length);
    assertEqual(geo.lines[1].color, '#3a2f26', 'wrapped segments keep the note color');
    assertEqual(geo.lines[0].color, '#8a5a1a', 'the header keeps its own color');
    texts.slice(1).forEach(function(t) {
        assertTrue(layout_text_width(t, 1) <= geo.w - 24,
            'every wrapped segment fits the body width: ' + t);
    });
});

test('layout: overflowing modal content scrolls instead of truncating', function() {
    // A release-notes-sized modal on a small frame: no tier fits, so the
    // content must be KEPT whole and exposed through scroll metrics.
    const extra = [];
    for (let v = 0; v < 12; v++) {
        extra.push({ text: 'v' + (45 - v), color: '#8a5a1a', scale: 1, gapBefore: 10 });
        extra.push({ text: 'Note de version numéro ' + v + ' avec assez de mots pour wrapped',
            color: '#3a2f26', scale: 1 });
    }
    const spec = { title: ['Notes de version'], extra: extra, buttons: [{ label: 'Fermer' }] };
    const geo = L.modal(320, 240, 1, spec, layout_wrap(1), text_line_h(1));
    const tall = L.modal(320, 4000, 1, spec, layout_wrap(1), text_line_h(1));
    assertEqual(geo.lines.length, tall.lines.length, 'no line is truncated away');
    assertTrue(geo.maxScroll > 0, 'the content overflows: maxScroll ' + geo.maxScroll);
    assertEqual(geo.contentTop, geo.y + geo.headerH, 'the content region starts below the header');
    const buttonsTop = geo.buttons[0].y;
    assertEqual(geo.contentViewportH, buttonsTop - geo.contentTop,
        'the content region ends at the button row');
    const last = geo.lines[geo.lines.length - 1];
    assertEqual(geo.contentH, last.y + last.h - geo.contentTop, 'contentH spans every line');
    assertEqual(geo.maxScroll, geo.contentH - geo.contentViewportH);
    assertTrue(last.y + last.h > buttonsTop, 'the overflow really extends past the button row');
    assertEqual(geo.textX, geo.x + 12, 'textX left-aligns content at the wrap inset');
    // The modal itself still fits the frame and keeps its buttons inside.
    assertTrue(geo.y >= 0 && geo.y + geo.h <= 240, 'the modal fits the viewport');
    assertTrue(geo.buttons[0].y + geo.buttons[0].h <= geo.y + geo.h, 'button inside the modal');
    // Fitting content keeps maxScroll 0 and draws exactly as before.
    const fit = L.modal(400, 600, 1, {
        title: ['Réinitialiser ?'], text: 'Tout sera effacé.',
        buttons: [{ label: 'Confirmer' }, { label: 'Annuler' }]
    }, layout_wrap(1), text_line_h(1));
    assertEqual(fit.maxScroll, 0, 'fitting content does not scroll');
    assertTrue(fit.contentH <= fit.contentViewportH);
});

test('layout: modal gapBefore adds a paragraph margin above a line', function() {
    const geo = L.modal(400, 600, 1, {
        title: ['Notes de version'],
        extra: [
            { text: 'v45', color: '#8a5a1a', scale: 1 },
            { text: 'Premiere note.', color: '#3a2f26', scale: 1 },
            { text: 'v44', color: '#8a5a1a', scale: 1, gapBefore: 10 }
        ],
        buttons: [{ label: 'Fermer' }]
    }, layout_wrap(1), text_line_h(1));
    assertEqual(geo.lines.length, 3);
    const gap01 = geo.lines[1].y - (geo.lines[0].y + geo.lines[0].h);
    const gap12 = geo.lines[2].y - (geo.lines[1].y + geo.lines[1].h);
    assertEqual(gap12 - gap01, 10, 'gapBefore adds exactly 10 virtual px above the version tag');
    // A wrapped source line carries gapBefore on its FIRST segment only.
    const wrapped = L.modal(320, 600, 1, {
        title: ['Notes'],
        extra: [
            { text: 'UN MESSAGE BEAUCOUP TROP LONG POUR TENIR SUR UNE SEULE LIGNE DANS LE PANNEAU',
                color: '#3a2f26', scale: 1, gapBefore: 10 }
        ],
        buttons: [{ label: 'Fermer' }]
    }, layout_wrap(1), text_line_h(1));
    assertTrue(wrapped.lines.length > 1, 'the long line wraps');
    assertEqual(wrapped.lines[0].gapBefore, 10, 'first segment keeps gapBefore');
    assertTrue(wrapped.lines.slice(1).every(function(ln) { return !ln.gapBefore; }),
        'later segments carry no gapBefore');
});

test('layout: modal content hit test shares one region policy', function() {
    const m = { x: 10, y: 20, w: 300, h: 200, contentTop: 60, contentViewportH: 100, maxScroll: 50 };
    assertTrue(L.modal_content_hit(m, 20, 70), 'inside the content region');
    assertTrue(L.modal_content_hit(m, 309, 159), 'bottom-right corner is inside');
    assertTrue(!L.modal_content_hit(m, 5, 70), 'left of the modal');
    assertTrue(!L.modal_content_hit(m, 310, 70), 'right of the modal');
    assertTrue(!L.modal_content_hit(m, 20, 50), 'above the region (header)');
    assertTrue(!L.modal_content_hit(m, 20, 160), 'below the region (button row)');
    assertTrue(!L.modal_content_hit(Object.assign({}, m, { maxScroll: 0 }), 20, 70),
        'fitting content never hit-tests');
    assertTrue(!L.modal_content_hit(null, 20, 70), 'no modal');
    assertTrue(!L.modal_content_hit({}, 20, 70), 'modal without scroll metrics');
});

test('layout: an ultra-short frame gives the modal no scrollable region', function() {
    // 320x100@2: the button row sits ABOVE the header, so the content
    // region has zero height while content lines still exist. maxScroll
    // must be 0 — wheel, drag and keys hit-test an empty region and would
    // otherwise scroll an invisible offset.
    const geo = L.modal(320, 100, 2, {
        title: ['Notes de version'],
        extra: [{ text: 'Note.', color: '#3a2f26', scale: 1 }],
        buttons: [{ label: 'Fermer' }]
    }, layout_wrap(2), text_line_h(2));
    assertEqual(geo.contentViewportH, 0, 'no room between header and buttons');
    assertTrue(geo.contentH > 0, 'content lines still exist');
    assertEqual(geo.maxScroll, 0, 'no invisible scroll range');
});

test('layout: scaled extra lines wrap at their drawn scale', function() {
    // A scale-2 extra line must be MEASURED at scale 2 (ts mirrors
    // Math.max(1, Math.round(n * uiScale))): wrapped at scale 1, the
    // segments would overflow the panel when drawn twice as wide.
    const geo = L.modal(400, 600, 1, {
        title: ['Notes'],
        extra: [{ text: 'UN MESSAGE BEAUCOUP TROP LONG POUR TENIR SUR UNE SEULE LIGNE',
            color: '#3a2f26', scale: 2 }],
        buttons: [{ label: 'Fermer' }]
    }, layout_wrap(1), text_line_h(1));
    const segments = geo.lines.filter(function(ln) { return ln.text !== undefined; })
        .map(function(ln) { return ln.text; });
    assertTrue(segments.length > 1, 'the long line wraps: ' + segments.length);
    segments.forEach(function(t) {
        assertTrue(layout_text_width(t, 2) <= geo.w - 24,
            'every segment fits at the drawn scale 2: ' + t);
    });
});

test('layout: rubber band resists overscroll and stays exact in bounds', function() {
    const factor = 0.35, maxScroll = 200;
    assertEqual(L.rubber_band(0, maxScroll, factor), 0, 'top edge is exact');
    assertEqual(L.rubber_band(100, maxScroll, factor), 100, 'in-bounds offset is untouched');
    assertEqual(L.rubber_band(200, maxScroll, factor), 200, 'bottom edge is exact');
    assertEqual(L.rubber_band(-100, maxScroll, factor), -35, 'overscroll above the top is resisted');
    assertEqual(L.rubber_band(300, maxScroll, factor), 235, 'overscroll below the bottom is resisted');
    assertTrue(L.rubber_band(-100, maxScroll, factor) > -100, 'resistance reduces travel above the top');
    assertTrue(L.rubber_band(300, maxScroll, factor) < 300, 'resistance reduces travel below the bottom');
    assertEqual(L.rubber_band(50, 0, factor), 0, 'non-scrollable content does not move');
    assertEqual(L.rubber_band(-50, 0, factor), 0, 'non-scrollable content does not overscroll');
});

// Text measurement stub for AGIntroLayout.intro_screen, mirroring the renderer's
// font metrics via layout_text_width above (generated per-glyph advances —
// src/render/text.mjs; line heights: small glyph 8 + shadow 1, big glyph 14 +
// shadow 2). titleSprite mirrors the widget-flow wiring: the emblem's native
// size from the packed atlas data.
function intro_measure_stub() {
    const width = function(text, scale, big) {
        return layout_text_width(text, scale, big);
    };
    return {
        width: width,
        lineHeight: function(scale, big) { return big ? 14 * scale + 2 : 8 * scale + 1; },
        fit: function(text, maxW, desired, big) {
            const w = width(text, desired, big);
            if (w <= maxW) { return desired; }
            return Math.max(1, Math.floor(desired * maxW / w));
        },
        titleSprite: { w: E.SPRITES['title'].w, h: E.SPRITES['title'].h }
    };
}

const INTRO_TEXTS = { footer: 'Hommage non officiel au jeu Ange gardien de Prizee' };

test('layout: intro_button — bottom-aligned just above the footer when it clears Toudou', function() {
    // 1280x720 desktop, ui scale 1: ground line at 503px, footer block top at
    // 697px (scene landmarks from the cover transform)
    const desk = IL.intro_button(1280, 720, 1, 503.5, 338.8, 50, 697);
    assertDeepEqual(desk, { x: 560, y: 647, w: 160, h: 40 },
        'desktop: button bottom sits 10px above the footer text');
    // 390x844 portrait, ui scale 1.5: two-line footer block top at 789px
    const port = IL.intro_button(390, 844, 1.5, 470.4, 316.5, 129, 789);
    assertDeepEqual(port, { x: 75, y: 714, w: 240, h: 60 },
        'portrait: button just above the wrapped footer block');
});

test('layout: intro_button — short landscape centers the button in the title..halo band', function() {
    // 844x390 phone landscape, ui scale 1.5: bottom-aligning would cover
    // Toudou (button top 277 < ground line 332), so it moves up into the
    // title..halo band
    const b = IL.intro_button(844, 390, 1.5, 332, 223.4, 74, 352);
    assertEqual(b.w, 240, 'button width scales with the ui scale');
    assertEqual(b.h, 60, 'button height scales with the ui scale');
    assertEqual(b.x, Math.round((844 - 240) / 2), 'horizontally centered');
    assertEqual(b.y, 117, 'centered in the title..halo band (pin)');
    assertTrue(b.y >= 74 + 12, 'clear of the title');
    assertTrue(b.y + b.h <= 352 - 15, 'clear of the footer');
    assertTrue(b.y + b.h <= Math.round(223.4) - 15, 'clear of Toudou halo');
});

test('layout: intro_button — never covers Toudou, even when the free band cannot fit the button', function() {
    // 844x250 phone landscape + browser chrome at the RAW touch scale 1.5:
    // the title..halo band is too short for the 60px button, so the policy
    // grazes the title rather than covering the character (regression: the
    // old fallback parked the button over Toudou's sprite).
    const b = IL.intro_button(844, 250, 1.5, 250, 141.4, 74, 212);
    assertTrue(b.y + b.h <= Math.round(141.4), 'button bottom above the halo top');
    assertTrue(b.y >= 0 && b.y + b.h <= 250, 'on screen');
    assertTrue(b.y + b.h <= 212 - 15, 'clear of the footer');
    // title bottom below the footer top: the old give-up branch put the
    // button at maxY, straight over Toudou's band
    const g = IL.intro_button(500, 300, 1, 280, 100, 250, 260);
    assertTrue(g.y + g.h <= 100 || g.y >= 280, 'give-up case still clear of Toudou');
    assertTrue(g.y >= 0 && g.y + g.h <= 300, 'give-up case on screen');
});

test('layout: intro_button — on-screen, centered, clear of Toudou/footer across viewports', function() {
    // [w, h, uiScale, groundY, toudouTopY, titleBottom, footerTop] — scene
    // landmarks from the cover transform + intro text metrics
    const cases = [
        [1280, 720, 1, 503.5, 338.8, 50, 697],
        [1920, 1080, 2, 755.3, 508.2, 98, 1035],
        [2560, 1080, 2, 1007.1, 677.6, 98, 1035],
        [3440, 1440, 3, 1353.2, 910.6, 146, 1373],
        [2560, 800, 2, 800, 470.6, 98, 755],
        [390, 844, 1.5, 470.4, 316.5, 129, 789],
        [320, 568, 1.5, 316.5, 213, 92, 496],
        [844, 390, 1.5, 332, 223.4, 74, 352],
        [568, 320, 1.5, 223.4, 150.3, 74, 292],
        [480, 320, 1.5, 188.8, 127.1, 74, 292],
        [844, 250, 1.5, 250, 141.4, 74, 212],
        [932, 280, 1.5, 280, 160.1, 74, 255]
    ];
    for (const c of cases) {
        const w = c[0], h = c[1], s = c[2], groundY = c[3], toudouTopY = c[4];
        const titleBottom = c[5], footerTop = c[6];
        const tag = w + 'x' + h + '@' + s;
        const gap = Math.round(10 * s);
        const b = IL.intro_button(w, h, s, groundY, toudouTopY, titleBottom, footerTop);
        assertEqual(b.x, Math.round((w - b.w) / 2), 'centered ' + tag);
        assertTrue(b.x >= 0 && b.x + b.w <= w, 'horizontally in bounds ' + tag);
        assertTrue(b.y >= 0 && b.y + b.h <= h, 'vertically in bounds ' + tag);
        assertTrue(b.y + b.h <= footerTop - gap + 1e-9, 'clear of the footer ' + tag);
        assertTrue(b.y >= groundY - 1e-9 || b.y + b.h <= toudouTopY + 1e-9,
            'clear of Toudou (below his feet or above his halo) ' + tag);
        // when the bottom-aligned slot clears the ground line, it is used
        const maxY = footerTop - gap - b.h;
        if (maxY >= Math.round(groundY) + gap) {
            assertEqual(b.y, maxY, 'bottom-aligned just above the footer ' + tag);
        }
    }
});

test('layout: intro_scale — the height cap shrinks short viewports only (integer cap)', function() {
    assertEqual(IL.intro_scale(250, 1.5), 1, 'short phone landscape: floored cap floor(250/240) = 1');
    assertEqual(IL.intro_scale(390, 1.5), 1, 'phone landscape: floor(390/240) = 1 caps below the raw scale');
    assertEqual(IL.intro_scale(480, 1.5), 1.5, 'floor(480/240) = 2 >= 1.5 -> raw scale kept');
    assertEqual(IL.intro_scale(844, 1.5), 1.5, 'portrait phone: untouched');
    assertEqual(IL.intro_scale(200, 3), 1, 'never below 1');
    assertEqual(IL.intro_scale(720, 1), 1, 'desktop scale 1 untouched');
    assertEqual(IL.intro_scale(1440, 3), 3, 'large desktop untouched');
});

test('layout: portrait — one canonical orientation predicate', function() {
    assertEqual(L.portrait(390, 844), true, 'portrait phone');
    assertEqual(L.portrait(844, 390), false, 'landscape phone');
    assertEqual(L.portrait(500, 500), false, 'square is not portrait');
});

test('layout: intro_screen — portrait drops the title below the sky and wraps the footer', function() {
    const m = { groundY: 470.4, toudouTopY: 316.5, skyBottomY: 70.3 };
    const L2 = IL.intro_screen(390, 844, 1.5, m, INTRO_TEXTS, intro_measure_stub());
    assertEqual(L2.scale, 1.5, 'effective scale');
    assertTrue(L2.title.y >= Math.round(70.3), 'title below the sky strip');
    assertTrue(L2.footer.scale >= 2, 'footer at a readable size');
    assertTrue(L2.footer.lines.length >= 2, 'footer wrapped onto several lines');
    const maxTextW = 390 - Math.round(24 * 1.5);
    for (const ln of L2.footer.lines) {
        assertTrue(intro_measure_stub().width(ln, L2.footer.scale) <= maxTextW,
            'every footer line fits: ' + ln);
    }
});

test('layout: intro_screen — landscape wraps the footer instead of bleeding off-screen', function() {
    // 280x200 tiny window: the disclaimer cannot fit on one line even at
    // scale 1 (299px wide), so it wraps — the full-screen title has no clip
    // rect to hide a bleed.
    const m = { groundY: 111.5, toudouTopY: 75, skyBottomY: 16.7 };
    const L2 = IL.intro_screen(280, 200, 1, m, INTRO_TEXTS, intro_measure_stub());
    assertTrue(L2.footer.lines.length >= 2, 'footer wrapped');
    const maxTextW = 280 - 24;
    for (const ln of L2.footer.lines) {
        assertTrue(intro_measure_stub().width(ln, L2.footer.scale) <= maxTextW,
            'every footer line fits: ' + ln);
    }
    // wide landscape: one fitted line, no wrap
    const m2 = { groundY: 503.5, toudouTopY: 338.8, skyBottomY: 75.3 };
    const L3 = IL.intro_screen(1280, 720, 1, m2, INTRO_TEXTS, intro_measure_stub());
    assertDeepEqual(L3.footer.lines, [INTRO_TEXTS.footer], 'wide landscape: single line');
});

test('layout: intro_screen — the build version sits under the title, small font', function() {
    const m = { groundY: 503.5, toudouTopY: 338.8, skyBottomY: 75.3 };
    const meas = intro_measure_stub();
    const texts = { footer: INTRO_TEXTS.footer,
        version: 'beta build v27' };
    const L2 = IL.intro_screen(1280, 720, 1, m, texts, meas);
    assertTrue(!!L2.version, 'version geometry present');
    assertEqual(L2.version.text, 'beta build v27', 'text carried through');
    assertEqual(L2.version.cx, 640, 'centered');
    const titleBottom = L2.title.y + L2.title.h;
    assertEqual(L2.version.y, titleBottom + 4, 'directly under the emblem (ux(1,4) gap)');
    assertEqual(L2.version.scale, 1, 'small font at ui scale 1');
    // without a version text: no geometry, and the desktop button (bottom-
    // aligned branch) is exactly where it was before
    const L3 = IL.intro_screen(1280, 720, 1, m, INTRO_TEXTS, meas);
    assertEqual(L3.version, null, 'no version text -> no geometry');
    assertDeepEqual(L2.button, L3.button, 'bottom-aligned button unaffected');
    // short landscape (button moves into the title..halo band): the version
    // line is reserved in the band cap, so the emblem may drop a scale to
    // keep the whole block clear of Toudou — the button then still gets a
    // non-grazing slot under the extended block.
    const mShort = { groundY: 332, toudouTopY: 223.4, skyBottomY: 16.7 };
    const withV = IL.intro_screen(844, 390, 1.5, mShort, texts, intro_measure_stub());
    const withoutV = IL.intro_screen(844, 390, 1.5, mShort, INTRO_TEXTS, intro_measure_stub());
    assertTrue(!!withV.version, 'version present on short screens too');
    const versionBottom = withV.version.y + 9; // small-font line height at scale 1
    assertTrue(withV.button.y >= versionBottom + 8,
        'button clear of the extended title block (8px gap)');
    assertTrue(withV.button.y + withV.button.h <= mShort.toudouTopY + 1e-6,
        'button still clear of the halo');
    assertTrue(withoutV.button.y + withoutV.button.h <= mShort.toudouTopY + 1e-6,
        'without the version line the button also clears the halo');
});

test('layout: fit_sprite_scale — the sprite equivalent of fit_text_scale', function() {
    // Fits at the desired scale -> desired; otherwise the largest integer
    // that fits, floored at 1 (never 0, never fractional).
    assertEqual(IL.fit_sprite_scale(120, 480, 4), 4, 'desired fits -> desired');
    assertEqual(IL.fit_sprite_scale(120, 479, 4), 3, 'one px short -> drops a scale');
    assertEqual(IL.fit_sprite_scale(120, 240, 4), 2, 'exact multiple');
    assertEqual(IL.fit_sprite_scale(120, 100, 4), 1, 'floor at 1 even when nothing fits');
    assertEqual(IL.fit_sprite_scale(120, 0, 4), 1, 'degenerate width still floors at 1');
    assertEqual(IL.fit_sprite_scale(120, 1000, 2), 2, 'never above desired');
});

test('layout: intro_button_band — one canonical geometry shared by the button branch and the emblem cap', function() {
    // Slot available: footerTop - gap - buttonH clears the ground line.
    var desk = IL.intro_button_band(1, 503.5, 338.8, 697);
    assertEqual(desk.bottomSlot, 647, 'desktop: slot above the footer');
    assertEqual(desk.bh, 40, 'button height at scale 1');
    assertEqual(desk.gap, 10, 'gap at scale 1');
    // Slot unavailable: it would cross Toudou's band -> null, and hi caps
    // the upper band clear of the halo and the footer.
    var short = IL.intro_button_band(1.5, 332, 223.4, 352);
    assertEqual(short.bottomSlot, null, 'short landscape: no bottom slot');
    assertEqual(short.hi, Math.min(Math.round(223.4) - 15 - 60, 352 - 15 - 60),
        'hi = min(halo top - gap - bh, footerTop - gap - bh)');
    // Boundary: maxY == round(groundY) + gap is available (scale 1: gap 10,
    // buttonH 40, so footerTop = 504 + 10 + 50 = 564 gives maxY 514).
    assertEqual(IL.intro_button_band(1, 503.5, 338.8, 564).bottomSlot, 514,
        'boundary: maxY == groundY + gap is available');
    assertEqual(IL.intro_button_band(1, 503.5, 338.8, 563).bottomSlot, null,
        'one px lower: unavailable');
});

test('layout: intro_title_y — portrait drops the title below the sky strip', function() {
    assertEqual(IL.intro_title_y(1, false, 75), 20, 'landscape: near the top edge whatever the sky');
    assertEqual(IL.intro_title_y(1.5, true, 70.3), 85, 'portrait: below the sky bottom + gap');
    assertEqual(IL.intro_title_y(1.5, true, 10), 30, 'portrait: never above the default top margin');
    assertEqual(IL.intro_title_y(2, true, 100), 120, 'portrait: scales with the ui scale');
});
