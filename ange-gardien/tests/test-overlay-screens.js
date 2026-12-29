function overlayRecorder() {
    const calls = [];
    const target = {
        fit_text_scale: (text, width, scale, big) => {
            calls.push(['fit_text_scale', text, width, scale, big]);
            return scale + 0.25;
        }
    };
    const renderer = new Proxy(target, {
        get: (object, property) => {
            if (property in object) { return object[property]; }
            return (...args) => { calls.push([property, ...args]); };
        }
    });
    return { renderer, calls };
}

function overlayFixture(options) {
    const record = overlayRecorder();
    const scale = options.scale === undefined ? 1 : options.scale;
    const screens = E.createOverlayScreens({
        guide_title: options.guideTitle || 'Guide title',
        get_modal: () => options.modal,
        guide_page: () => options.page,
        get_focus_action: () => options.focusAction || null,
        get_hover_action: () => options.hoverAction || null,
        fw: () => options.width === undefined ? 320 : options.width,
        ts: value => Math.max(1, Math.round(value * scale))
    });
    return { screens, renderer: record.renderer, calls: record.calls };
}

function overlayCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

test('overlay screens: guide preserves fitting, preview, page text, and widget state', () => {
    const modal = {
        guide: true,
        x: 20,
        y: 30,
        w: 200,
        h: 180,
        headerW: 180,
        titleScale: 1,
        subtitleScale: 2,
        titleY: 50,
        subtitleY: 70,
        preview: { x: 40, y: 80, w: 100, h: 50 },
        scene: { items: [] },
        textX: 40,
        textScale: 1,
        lines: [{ y: 140, text: 'First line' }],
        pageY: 180,
        pageLabel: '1 / 2',
        widgets: [
            { action: 'prev', x: 30, y: 190, w: 60, h: 20, label: 'Previous', accent: false, scale: 1 },
            { action: 'next', x: 110, y: 190, w: 60, h: 20, label: 'Next', accent: true, scale: 1 }
        ]
    };
    const f = overlayFixture({
        modal,
        page: { title: 'Mechanics' },
        focusAction: 'next',
        hoverAction: 'prev'
    });
    f.screens.draw_modal(f.renderer);
    assertEqual(f.calls[0][0], 'dim');
    assertEqual(f.calls[0][1], 0.55);
    assertEqual(f.calls[1][0], 'draw_panel');
    assertDeepEqual(overlayCalls(f.calls, 'fit_text_scale').map(call => call[1]), ['Guide title', 'Mechanics']);
    // Guide title and subtitle draw without shadow (v59: shadow removed).
    // Filter by content rather than positional index for robustness.
    const texts = overlayCalls(f.calls, 'draw_text');
    const titleCall = texts.find(c => c[3] === 'Guide title');
    const subtitleCall = texts.find(c => c[3] === 'Mechanics');
    const pageLabelCall = texts.find(c => c[3] === '1 / 2');
    assertTrue(!!titleCall, 'guide title drawn');
    assertTrue(!!subtitleCall, 'guide subtitle drawn');
    assertTrue(!!pageLabelCall, 'page label drawn');
    assertEqual(titleCall[5], 1.25);
    assertEqual(subtitleCall[5], 2.25);
    const previews = overlayCalls(f.calls, 'draw_guide_preview');
    assertEqual(previews.length, 1);
    assertTrue(previews[0][1] === modal.preview && previews[0][2] === modal.scene);
    assertEqual(overlayCalls(f.calls, 'draw_text_left')[0][3], 'First line');
    const buttons = overlayCalls(f.calls, 'draw_button');
    assertEqual(buttons.length, 2);
    assertEqual(buttons[0][1].focused, false);
    assertEqual(buttons[0][1].hover, true);
    assertEqual(buttons[1][1].focused, true);
    assertEqual(buttons[1][1].hover, false);
    assertEqual(buttons[1][1].scale, 1);
});

test('overlay screens: regular modals preserve titles, lines, stars, and widget state', () => {
    const f = overlayFixture({
        width: 400,
        scale: 2,
        modal: {
            guide: false,
            x: 50,
            y: 20,
            w: 300,
            h: 220,
            titleLines: ['Level complete', 'Score'],
            titleY0: 40,
            titleLineH: 20,
            textX: 70,
            contentTop: 90,
            contentViewportH: 100,
            maxScroll: 0,
            scrollOffset: 0,
            lines: [
                { y: 100, stars: 3, size: 16 },
                { y: 130, text: 'Bonus', color: '#123456', scale: 2 }
            ],
            widgets: [
                { action: 'next', x: 170, y: 180, w: 60, h: 24, label: 'Next', accent: true }
            ]
        },
        focusAction: 'next'
    });
    f.screens.draw_modal(f.renderer);
    // Regular modal titles draw without shadow (v59: shadow removed).
    const titles = overlayCalls(f.calls, 'draw_text');
    assertDeepEqual(titles.map(call => call[3]), ['Level complete', 'Score']);
    assertDeepEqual(titles.map(call => call[2]), [40, 60]);
    assertDeepEqual(titles.map(call => call[5]), [2, 2]);
    // Content that fits draws unclipped at offset 0, left-aligned at textX.
    assertEqual(overlayCalls(f.calls, 'clip_rect').length, 0);
    assertEqual(overlayCalls(f.calls, 'draw_scroll_fade').length, 0);
    const stars = overlayCalls(f.calls, 'draw_stars')[0];
    assertEqual(stars[3], 3);
    assertEqual(stars[5], 0.4, 'modal empty stars are translucent (v59 fix)');
    assertDeepEqual(stars.slice(1, 3), [200, 100]);
    const text = overlayCalls(f.calls, 'draw_text_left')[0];
    assertDeepEqual(text.slice(1, 3), [70, 130]);
    assertEqual(text[3], 'Bonus');
    assertEqual(text[4], '#123456');
    assertEqual(text[5], 4);
    const button = overlayCalls(f.calls, 'draw_button')[0][1];
    assertEqual(button.focused, true);
    assertEqual(button.hover, false);
    assertEqual(overlayCalls(f.calls, 'fit_text_scale').length, 0);
    assertEqual(overlayCalls(f.calls, 'draw_guide_preview').length, 0);
});

test('overlay screens: overflowing modal content scrolls inside a clipped region', () => {
    const f = overlayFixture({
        width: 400,
        scale: 1,
        modal: {
            guide: false,
            x: 50,
            y: 20,
            w: 300,
            h: 220,
            titleLines: ['Notes de version'],
            titleY0: 40,
            titleLineH: 20,
            textX: 70,
            contentTop: 90,
            contentViewportH: 100,
            contentH: 250,
            maxScroll: 150,
            scrollOffset: 30,
            lines: [
                { y: 100, text: 'v45', color: '#8a5a1a', scale: 1 },
                { y: 320, text: 'last line', color: '#3a2f26', scale: 1 }
            ],
            widgets: [
                { action: 'modal_0', x: 170, y: 200, w: 60, h: 24, label: 'Fermer', accent: false }
            ]
        }
    });
    f.screens.draw_modal(f.renderer);
    // The content region is clipped to the modal, lines scroll up by the
    // offset, the fade hints at the hidden ends, and the clip is restored
    // BEFORE the buttons draw (they stay fixed).
    assertDeepEqual(overlayCalls(f.calls, 'clip_rect')[0].slice(1), [50, 90, 300, 100]);
    const texts = overlayCalls(f.calls, 'draw_text_left');
    assertDeepEqual(texts.map(call => call[2]), [70, 290]);
    assertDeepEqual(texts.map(call => call[3]), ['v45', 'last line']);
    assertDeepEqual(overlayCalls(f.calls, 'draw_scroll_fade')[0].slice(1), [50, 90, 300, 100, 30, 150]);
    const names = f.calls.map(call => call[0]);
    assertTrue(names.indexOf('restore_scroll_clip') < names.indexOf('draw_button'),
        'the clip is restored before the buttons draw');
    assertTrue(names.indexOf('draw_scroll_fade') < names.indexOf('draw_button'),
        'the fade draws before the buttons');
});

test('overlay screens: a missing guide page draws nothing', () => {
    const f = overlayFixture({ modal: { guide: true }, page: null });
    f.screens.draw_modal(f.renderer);
    assertDeepEqual(f.calls, []);
});

test('overlay screens: app and loaders delegate to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    const frame = read_src('src/ui/frame-flow.mjs');
    assertTrue(app.includes("import { createOverlayScreens } from './overlay-screens.mjs';"));
    assertTrue(app.includes('var AGOverlayScreens = createOverlayScreens({'));
    assertTrue(app.includes('guide_title: AGGuide.TITLE'));
    assertTrue(app.includes('get_modal: function() { return modal; }'));
    assertTrue(app.includes('get_focus_action: function() { return focus_action; }'));
    assertTrue(app.includes('get_hover_action: function() { return hover_action; }'));
    assertTrue(frame.includes('if (get_modal()) { AGOverlayScreens.draw_modal(r); }'));
    ['draw_guide', 'draw_modal'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const menu = index.indexOf('src="src/ui/menu-screens.mjs"');
    const overlay = index.indexOf('src="src/ui/overlay-screens.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(menu >= 0 && overlay > menu && entry > overlay);
    const harness = read_src('tests/test-ui.html');
    assertTrue(harness.includes('src="../src/ui/overlay-screens.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.includes("'./src/ui/overlay-screens.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/menu-screens.mjs'") < sw.indexOf("'./src/ui/overlay-screens.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/overlay-screens.mjs'") < sw.indexOf("'./src/ui/app.mjs'"));
});
