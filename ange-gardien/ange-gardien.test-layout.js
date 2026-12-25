
const L = new Function(read_src('ange-gardien-layout.js') + '\n;return AGLayout;')();

function layout_text_width(text, scale) {
    const s = String(text).toUpperCase();
    return (s.length - 1) * 6 * scale + 5 * scale;
}

// Height of one small-font text line including the unified shadow offset:
// mirrors Renderer.text_line_height (FONT_GH = 8, TEXT_SHADOW_SMALL.offset = 1,
// ange-gardien-render-text.js).
function text_line_h(textScale) {
    return 8 * textScale + 1;
}

function layout_wrap(scale) {
    return function(text, maxW) {
        const words = String(text).toUpperCase().split(/\s+/);
        const lines = [];
        let cur = '';
        words.forEach(function(word) {
            const candidate = cur ? cur + ' ' + word : word;
            if (!cur || layout_text_width(candidate, scale) <= maxW) { cur = candidate; }
            else { lines.push(cur); cur = word; }
        });
        if (cur) { lines.push(cur); }
        return lines;
    };
}

function layout_overlap(a, b) {
    const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return x * y;
}

test('layout: game HUD controls stay in bounds and never overlap', function() {
    const viewports = [
        [320, 568, 1.5], [390, 844, 1.5], [400, 300, 1], [480, 320, 1.5],
        [667, 375, 1.5], [844, 390, 1.5], [1920, 1080, 2]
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
    });
});

test('layout: HUD switches to two rows only when the single row does not fit', function() {
    assertEqual(L.game(480, 320, 1.5).mode, 'stacked');
    assertEqual(L.game(667, 375, 1.5).mode, 'stacked');
    assertEqual(L.game(844, 390, 1.5).mode, 'single');
    assertEqual(L.game(400, 300, 1).mode, 'stacked');
});

test('layout: guide scale is capped by viewport height', function() {
    assertEqual(L.guide_scale(240, 1.5), 1);
    assertEqual(L.guide_scale(320, 1.5), 4 / 3);
    assertEqual(L.guide_scale(480, 1.5), 1.5);
    assertEqual(L.guide_scale(120, 2), 1);
});

test('layout: guide pages keep text, scene, page counter, and buttons legible', function() {
    const viewports = [[320, 120, 1.5], [320, 140, 1.5], [320, 160, 1.5],
        [320, 240, 1.5], [280, 320, 1.5], [320, 568, 1.5], [390, 844, 1.5],
        [400, 300, 1], [844, 390, 1.5], [1920, 1080, 2]];
    const groups = ['general', 'cut_grass', 'katana', 'mine', 'toggle'];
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
                        pageLabel: '1 / 8', preview: preview, buttons: [{}, {}]
                    }, layout_wrap(textScale), text_line_h(textScale));
                    assertTrue(layout.x >= 0 && layout.x + layout.w <= w, 'guide panel fits horizontally');
                    assertTrue(layout.y >= 0 && layout.y + layout.h <= h, 'guide panel fits vertically');
                    assertTrue(layout.subtitleY - layout.titleY >= titleLineH,
                        'title stays above the subtitle: ' + page.id);
                    assertEqual(layout.buttons.length, 2, 'previous and next buttons are present');
                    layout.lines.forEach(function(line) {
                        assertTrue(layout.textX + layout_text_width(line.text, textScale) <= layout.textX + layout.textW,
                            'guide text wraps inside the panel: ' + page.id);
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
                        assertTrue(layout.preview !== null, 'scene has a viewport: ' + page.id);
                        if (layout.sideBySide) {
                            assertTrue(layout.preview.x + layout.preview.w <= layout.textX,
                                'scene stays beside the text: ' + page.id);
                            assertTrue(layout.preview.y >= layout.subtitleY + subtitleLineH,
                                'scene stays below the subtitle: ' + page.id);
                        } else {
                            assertTrue(layout.preview.y + layout.preview.h <= first.y,
                                'scene stays above the text: ' + page.id);
                        }
                        assertTrue(Math.abs(layout.preview.w - 2 * layout.preview.h) <= 1,
                            'scene keeps its 2:1 aspect ratio');
                    } else {
                        assertEqual(layout.preview, null, 'text-only pages have no scene');
                    }
                });
            });
        });
    });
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
        [320, 568, 1.5], [390, 844, 1.5], [844, 390, 1.5], [1920, 1080, 2]];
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
                assertTrue(ln.y + ln.h <= buttonsTop, 'content line stays above the buttons: ' + at);
                if (li > 0) {
                    assertTrue(ln.y >= geo.lines[li - 1].y + geo.lines[li - 1].h,
                        'content lines never overlap each other: ' + at);
                }
            });
            if (geo.lines.length) {
                assertTrue(geo.titleY0 + spec.title.length * geo.titleLineH <= geo.lines[0].y,
                    'title stays above the content: ' + at);
            }
        });
    });
});

test('layout: focus reveal scrolls offscreen widgets in both directions', function() {
    const layout = L.levels(390, 844, 1.5, 18);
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

test('layout: settings scroll height includes the panel offset', function() {
    const layout = L.settings(844, 390, 1.5);
    assertEqual(layout.contentH, layout.panel.y + layout.panel.h - layout.viewportTop);
    assertEqual(layout.maxScroll, Math.max(0, layout.contentH - layout.viewportH));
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

test('layout: intro — Jouer button bottom-aligned just above the footer when it clears Toudou', function() {
    // 1280x720 desktop, ui scale 1: ground line at 503px, footer block top at
    // 697px (hand-computed from the cover transform and the intro metrics)
    const desk = L.intro(1280, 720, 1, 503.5, 338.8, 50, 697);
    assertDeepEqual(desk.button, { x: 560, y: 647, w: 160, h: 40 },
        'desktop: button bottom sits 10px above the footer text');
    // 390x844 portrait, ui scale 1.5: two-line footer block top at 789px
    const port = L.intro(390, 844, 1.5, 470.4, 316.5, 129, 789);
    assertDeepEqual(port.button, { x: 75, y: 714, w: 240, h: 60 },
        'portrait: button just above the wrapped footer block');
});

test('layout: intro — short landscape moves the button above Toudou, clear of title and footer', function() {
    // 844x390 phone landscape, ui scale 1.5: bottom-aligning would cover
    // Toudou (button top 277 < ground line 328), so it moves up into the
    // title..halo band
    const g = L.intro(844, 390, 1.5, 327.9, 219.3, 74, 352);
    const b = g.button;
    assertEqual(b.w, 240, 'button width scales with the ui scale');
    assertEqual(b.h, 60, 'button height scales with the ui scale');
    assertEqual(b.x, Math.round((844 - 240) / 2), 'horizontally centered');
    assertEqual(b.y, 115, 'centered in the title..halo band (pin)');
    assertTrue(b.y >= 74 + 12, 'clear of the title');
    assertTrue(b.y + b.h <= 352 - 15, 'clear of the footer');
    assertTrue(b.y + b.h <= Math.round(219.3) - 15, 'clear of Toudou halo');
    assertTrue(b.y < 327.9, 'fallback used: button above the ground line');
});

test('layout: intro — button stays on-screen, centered, and clear of Toudou/footer/title across viewports', function() {
    // [w, h, uiScale, groundY, toudouTopY, titleBottom, footerTop] — scene
    // landmarks hand-computed from compute_intro_transform + intro text
    // metrics (portrait cases use the below-sky title and wrapped footer)
    const cases = [
        [1280, 720, 1, 503.5, 338.8, 50, 697],
        [1920, 1080, 2, 755.3, 508.2, 98, 1035],
        [2560, 1080, 2, 891.8, 562.4, 98, 1035],
        [3440, 1440, 3, 1187, 744.4, 146, 1373],
        [390, 844, 1.5, 470.4, 316.5, 129, 789],
        [320, 568, 1.5, 316.5, 213, 92, 496],
        [844, 390, 1.5, 327.9, 219.3, 74, 352],
        [568, 320, 1.5, 223.4, 150.3, 74, 290],
        [480, 320, 1.5, 188.8, 127.1, 74, 290]
    ];
    for (const c of cases) {
        const w = c[0], h = c[1], s = c[2], groundY = c[3], toudouTopY = c[4];
        const titleBottom = c[5], footerTop = c[6];
        const tag = w + 'x' + h;
        const gap = Math.round(10 * s);
        const b = L.intro(w, h, s, groundY, toudouTopY, titleBottom, footerTop).button;
        assertEqual(b.x, Math.round((w - b.w) / 2), 'centered ' + tag);
        assertTrue(b.x >= 0 && b.x + b.w <= w, 'horizontally in bounds ' + tag);
        assertTrue(b.y >= 0 && b.y + b.h <= h, 'vertically in bounds ' + tag);
        assertTrue(b.y + b.h <= footerTop - gap + 1e-9, 'clear of the footer ' + tag);
        assertTrue(b.y >= groundY - 1e-9 || b.y + b.h <= toudouTopY + 1e-9,
            'clear of Toudou (below his feet or above his halo) ' + tag);
        assertTrue(b.y >= titleBottom - 1e-9, 'clear of the title ' + tag);
        // when the bottom-aligned slot clears the ground line, it is used
        const maxY = footerTop - gap - b.h;
        if (maxY >= Math.round(groundY) + gap) {
            assertEqual(b.y, maxY, 'bottom-aligned just above the footer ' + tag);
        }
    }
});

test('layout: intro_title_y — portrait drops the title below the sky strip', function() {
    assertEqual(L.intro_title_y(1, false, 75), 20, 'landscape: near the top edge whatever the sky');
    assertEqual(L.intro_title_y(1.5, true, 70.3), 85, 'portrait: below the sky bottom + gap');
    assertEqual(L.intro_title_y(1.5, true, 10), 30, 'portrait: never above the default top margin');
    assertEqual(L.intro_title_y(2, true, 100), 120, 'portrait: scales with the ui scale');
});
