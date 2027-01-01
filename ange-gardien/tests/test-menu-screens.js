// Real small-font width on the generated per-glyph metrics (E.FONT_METRICS,
// src/render/text.mjs): sum of the advances plus the last glyph's ink width.
function real_small_width(text, scale) {
    const g = E.FONT_METRICS['font'];
    const s = String(text);
    let w = 0;
    for (let i = 0; i < s.length; i++) {
        let idx = E.FONT_INDEX[s.charAt(i)];
        if (idx === undefined) { idx = E.FONT_FALLBACK_INDEX; }
        w += (i < s.length - 1 ? g.advance[idx] : g.ink_w[idx]) * scale;
    }
    return w;
}

function menuRecorder(realText) {
    const calls = [];
    const ctx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        fillRect: (...args) => { calls.push(['fillRect', ctx.fillStyle, ...args]); },
        strokeRect: (...args) => { calls.push(['strokeRect', ctx.strokeStyle, ctx.lineWidth, ...args]); }
    };
    // Real small-font metrics (real_small_width above) when realText is set,
    // the recorder fake otherwise.
    const smallWidth = real_small_width;
    const target = {
        calls,
        ctx,
        dpr: 3,
        renderScale: 1.5,
        uiLayout: { scale: 2 },
        text_width: (text, scale) => {
            calls.push(['text_width', text, scale]);
            return realText ? smallWidth(text, scale) : text.length * 5 + scale;
        },
        text_line_height: (scale, big) => {
            calls.push(['text_line_height', scale, big]);
            return realText ? 8 * scale + 1 : (big ? 14 : 8) * scale + (big ? 2 : 1);
        },
        // Mirrors Renderer.fit_text_scale on the active text_width:
        // largest integer scale <= desired that fits maxW (min 1).
        fit_text_scale: (text, maxW, desired, big) => {
            calls.push(['fit_text_scale', text, maxW, desired, big]);
            const w = realText ? smallWidth(text, desired) : text.length * 5 + desired;
            return w <= maxW ? desired : Math.max(1, Math.floor(desired * maxW / w));
        },
        clip_scroll: layout => {
            calls.push(['clip_scroll', layout]);
            return 'clip';
        }
    };
    return new Proxy(target, {
        get: (object, property) => {
            if (property in object) { return object[property]; }
            return (...args) => { calls.push([property, ...args]); };
        }
    });
}

// Mirrors AGWidgetFlow.wrap_text (greedy words, chunking words wider than
// the line) on the fixture renderer's metrics.
function fixtureWrap(renderer, scale) {
    return (text, maxW, s) => {
        const activeScale = s || scale;
        const fits = t => renderer.text_width(t, activeScale, false) <= maxW;
        const lines = [];
        let cur = '';
        String(text).split(/\s+/).forEach(word => {
            if (!fits(word)) {
                if (cur) { lines.push(cur); cur = ''; }
                let chunk = '';
                for (const ch of word) {
                    if (chunk && !fits(chunk + ch)) { lines.push(chunk); chunk = ''; }
                    chunk += ch;
                }
                cur = chunk;
                return;
            }
            const candidate = cur ? cur + ' ' + word : word;
            if (!cur || fits(candidate)) { cur = candidate; }
            else { lines.push(cur); cur = word; }
        });
        if (cur) { lines.push(cur); }
        return lines;
    };
}

function menuFixture(options) {
    const widgets = options.widgets || [];
    const lookupWidgets = options.lookupWidgets || widgets;
    const scale = options.scale === undefined ? 1 : options.scale;
    const scrollOffset = options.scrollOffset === undefined ? 0 : options.scrollOffset;
    const clampedOffset = options.clampedOffset === undefined ? scrollOffset : options.clampedOffset;
    const renderer = menuRecorder(!!options.realText || !!options.levelHeader);
    const width = options.width === undefined ? 320 : options.width;
    const height = options.height === undefined ? 568 : options.height;
    let layout = options.layout;
    if (options.levelHeader) {
        // The levels layout takes a small measure object (text scale, width
        // function, vegetable count) — wide tier 0 gates on measured fit.
        layout = Object.assign(E.AGLayout.levels(width, height, scale, 18, {
            scale: Math.max(1, Math.round(scale)),
            width: (t, s, big) => renderer.text_width(t, s, big),
            vegetables: E.VEGETABLES.length
        }), options.layout || {});
    }
    const screens = E.createMenuScreens({
        VEGETABLES: options.vegetables || E.VEGETABLES,
        wrap_text: fixtureWrap(renderer, scale),
        option_level: E.option_level,
        get_save: () => options.save,
        get_widgets: () => widgets,
        widget_by_action: action => lookupWidgets.find(widget => widget.action === action) || null,
        current_layout: () => layout,
        fw: () => width,
        ux: value => Math.round(value * scale),
        ts: value => Math.max(1, Math.round(value * scale)),
        scroll_offset: () => scrollOffset,
        clamp_current_scroll: () => clampedOffset,
        theme_for_tier: E.theme_for_tier,
        RENDER_QUALITY_CYCLE: E.RENDER_QUALITY_CYCLE
    });
    return { screens, renderer, calls: renderer.calls, layout };
}

function menuCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

function menuSave(overrides) {
    return Object.assign({
        vegetables: [],
        unlocked_level: 1,
        stars: {},
        best: {},
        jackpotager: false,
        coin_wallet: 0,
        total_score: 0,
        options: {},
        settings: { sound: true, music: true, timer_disabled: false, render_quality: 'native' }
    }, overrides);
}

test('menu screens: intro draws the title emblem, optional version, play button, and footer', () => {
    const layout = {
        title: { cx: 160, y: 40, scale: 2, w: 240, h: 96 },
        version: { cx: 160, y: 70, text: 'beta build v56', scale: 1 },
        footer: { cx: 160, y: 300, lineH: 12, scale: 1, lines: ['Line one', 'Line two'] }
    };
    const f = menuFixture({
        save: menuSave({}),
        widgets: [{ action: 'jouer', x: 130, y: 200, w: 60, h: 24 }],
        layout
    });
    f.screens.draw_intro(f.renderer);
    // The emblem sprite, centered on the layout's cx at its fitted draw rect.
    assertDeepEqual(menuCalls(f.calls, 'sprite'),
        [['sprite', 'title', 40, 40, 240, 96]]);
    const texts = menuCalls(f.calls, 'draw_text_sh');
    assertDeepEqual(texts.map(call => call[3]), ['beta build v56', 'Line one', 'Line two']);
    assertEqual(texts[2][2], 312);
    assertEqual(menuCalls(f.calls, 'draw_button').length, 1);
    assertEqual(menuCalls(f.calls, 'draw_button')[0][1].action, 'jouer');

    const withoutOptionals = menuFixture({
        save: menuSave({}),
        widgets: [],
        layout: {
            title: layout.title,
            version: null,
            footer: { cx: 160, y: 300, lineH: 12, scale: 1, lines: [] }
        }
    });
    withoutOptionals.screens.draw_intro(withoutOptionals.renderer);
    assertDeepEqual(menuCalls(withoutOptionals.calls, 'sprite'),
        [['sprite', 'title', 40, 40, 240, 96]]);
    assertDeepEqual(menuCalls(withoutOptionals.calls, 'draw_text_sh'), []);
    assertEqual(menuCalls(withoutOptionals.calls, 'draw_button').length, 0);
});

test('menu screens: narrow levels preserve vegetables, level states, and scroll fading', () => {
    const widgets = [
        { action: 'level_1', x: 10, y: 110, w: 40, h: 60, data: { n: 1 }, focused: true, hover: true },
        { action: 'level_2', x: 60, y: 110, w: 40, h: 60, data: { n: 2 } },
        { action: 'level_3', x: 110, y: 110, w: 40, h: 60, data: { n: 3 } },
        { action: 'level_4', x: 160, y: 300, w: 40, h: 60, data: { n: 4 } },
        { action: 'settings', x: 10, y: 220, w: 60, h: 20 },
        { action: 'shop', x: 80, y: 220, w: 60, h: 20 }
    ];
    const save = menuSave({
        vegetables: [E.VEGETABLES[0].id],
        unlocked_level: 2,
        stars: { 1: 2, 2: 1, 3: 3 },
        best: { 1: 120, 2: 0, 3: 999 },
        total_score: 12340,
        coin_wallet: 42
    });
    const f = menuFixture({
        save,
        widgets,
        levelHeader: true,
        layout: { viewportTop: 100, viewportH: 100, maxScroll: 500 },
        scrollOffset: 7
    });
    f.screens.draw_levels(f.renderer);
    const titleTexts = menuCalls(f.calls, 'draw_text_sh').map(call => call[3]);
    assertTrue(titleTexts.includes('Niveaux'));
    assertTrue(titleTexts.includes('Jackpotager : 1/' + E.VEGETABLES.length));
    const headerLeftTexts = menuCalls(f.calls, 'draw_text_left_sh').map(call => call[3]);
    const allTexts = headerLeftTexts.concat(menuCalls(f.calls, 'draw_text_sh').map(call => call[3]));
    assertTrue(!allTexts.some(text => text.indexOf('Score :') === 0 || text.indexOf('Pièces :') === 0),
        'no score or wallet readout on the level-select header');
    assertTrue(!menuCalls(f.calls, 'sprite').some(call => call[1] === 'coin-1'), 'no wallet coin drawn');
    const glows = menuCalls(f.calls, 'sprite_glow');
    assertEqual(glows.length, 1);
    assertEqual(glows[0][1], E.VEGETABLES[0].sprite);
    assertEqual(glows[0][6], 2);
    assertEqual(menuCalls(f.calls, 'sprite_flat').length, E.VEGETABLES.length - 1);
    const levelButtons = menuCalls(f.calls, 'draw_button').filter(call => call[1].wood_seed !== undefined);
    assertEqual(levelButtons.length, 3);
    assertEqual(levelButtons[0][1].disabled, false);
    assertEqual(levelButtons[2][1].disabled, true);
    assertDeepEqual(menuCalls(f.calls, 'draw_stars').map(call => call[3]), [2, 1, 0]);
    const woodTexts = menuCalls(f.calls, 'draw_wood_text').map(call => call[3]);
    assertTrue(woodTexts.includes('120'));
    assertTrue(!woodTexts.includes('999'));
    const fade = menuCalls(f.calls, 'draw_scroll_fade');
    assertEqual(fade.length, 1);
    assertDeepEqual(fade[0].slice(1), [0, 100, 320, 100, 7, 500]);
    const clip = f.calls.findIndex(call => call[0] === 'clip_scroll');
    const restore = f.calls.findIndex(call => call[0] === 'restore_scroll_clip');
    const fadeIndex = f.calls.findIndex(call => call[0] === 'draw_scroll_fade');
    assertTrue(clip >= 0 && restore > clip && fadeIndex > restore);
    const actions = menuCalls(f.calls, 'draw_button').map(call => call[1].action);
    assertTrue(actions.includes('settings') && actions.includes('shop'));
});

test('menu screens: wide levels preserve jackpot text and the completion star', () => {
    const f = menuFixture({
        save: menuSave({ jackpotager: true, total_score: 9876, coin_wallet: 54 }),
        widgets: [
            { action: 'level_1', x: 10, y: 110, w: 40, h: 60, data: { n: 1 } }
        ],
        levelHeader: true, width: 844, height: 390, scale: 2,
        layout: { viewportTop: 100, viewportH: 100, maxScroll: 0 }
    });
    f.screens.draw_levels(f.renderer);
    const texts = menuCalls(f.calls, 'draw_text_left_sh').map(call => call[3]);
    assertTrue(texts.includes('Niveaux'));
    assertTrue(texts.includes('Jackpotager : 0/' + E.VEGETABLES.length + ' légumes'));
    assertTrue(!texts.some(text => text.indexOf('Score :') === 0 || text.indexOf('Pièces :') === 0),
        'no score or wallet readout on the level-select header');
    assertTrue(menuCalls(f.calls, 'sprite').some(call => call[1] === 'ui-star'));
    assertTrue(!menuCalls(f.calls, 'sprite').some(call => call[1] === 'coin-1'), 'no wallet coin drawn');
    assertEqual(menuCalls(f.calls, 'sprite_flat').length, E.VEGETABLES.length);
});

test('menu screens: compact level headers draw no score or wallet readouts', () => {
    const configs = [
        { narrow: false, tier: 1, width: 320, height: 150, scale: 1 },
        { narrow: false, tier: 2, width: 320, height: 100, scale: 1 },
        { narrow: true, tier: 1, width: 240, height: 320, scale: 2 },
        { narrow: true, tier: 2, width: 200, height: 220, scale: 2 }
    ];
    configs.forEach(config => {
        const f = menuFixture({
            save: menuSave({ total_score: 321, coin_wallet: 65 }),
            widgets: [], levelHeader: true,
            width: config.width, height: config.height, scale: config.scale
        });
        const at = 'tier ' + config.tier + ', narrow ' + config.narrow;
        assertEqual(f.layout.tier, config.tier, at);
        assertEqual(f.layout.narrow, config.narrow, at);
        f.screens.draw_levels(f.renderer);
        const texts = menuCalls(f.calls, 'draw_text_left_sh').map(call => call[3])
            .concat(menuCalls(f.calls, 'draw_text_sh').map(call => call[3]));
        assertTrue(!texts.some(text => text.indexOf('Score :') === 0 || text.indexOf('Pièces :') === 0),
            'no score or wallet readout: ' + at);
        assertEqual(menuCalls(f.calls, 'sprite').filter(call => call[1] === 'coin-1').length, 0,
            'no wallet coin: ' + at);
    });
});

test('menu screens: level buttons carry their environment theme (v59 seasonal details)', () => {
    const widgets = [
        { action: 'level_1', x: 10, y: 110, w: 40, h: 60, data: { n: 1 } },
        { action: 'level_6', x: 60, y: 110, w: 40, h: 60, data: { n: 6 } },
        { action: 'level_7', x: 110, y: 110, w: 40, h: 60, data: { n: 7 } },
        { action: 'level_12', x: 160, y: 110, w: 40, h: 60, data: { n: 12 } },
        { action: 'level_13', x: 210, y: 110, w: 40, h: 60, data: { n: 13 } },
        { action: 'level_18', x: 260, y: 110, w: 40, h: 60, data: { n: 18 } }
    ];
    const save = menuSave({ unlocked_level: 18 });
    const f = menuFixture({
        save,
        widgets,
        levelHeader: true, width: 844, height: 390, scale: 2,
        layout: { viewportTop: 100, viewportH: 200, maxScroll: 0 }
    });
    f.screens.draw_levels(f.renderer);
    const levelButtons = menuCalls(f.calls, 'draw_button').filter(call => call[1].wood_seed !== undefined);
    assertEqual(levelButtons.length, 6);
    // Meadow: levels 1-6
    assertEqual(levelButtons[0][1].theme, 'meadow', 'level 1 is meadow');
    assertEqual(levelButtons[1][1].theme, 'meadow', 'level 6 is meadow');
    // Autumn: levels 7-12
    assertEqual(levelButtons[2][1].theme, 'autumn', 'level 7 is autumn');
    assertEqual(levelButtons[3][1].theme, 'autumn', 'level 12 is autumn');
    // Winter: levels 13-18
    assertEqual(levelButtons[4][1].theme, 'winter', 'level 13 is winter');
    assertEqual(levelButtons[5][1].theme, 'winter', 'level 18 is winter');
});

function shopRow(item, y, index) {
    return {
        item,
        y,
        h: 60,
        iconX: 20,
        iconY: 5,
        iconSize: 24,
        nameY: 6,
        textX: 50,
        textW: 100,
        descY: 25,
        lineH: 8,
        lines: ['Description ' + index]
    };
}

test('menu screens: shop preserves wallet, visible rows, pips, and buy actions', () => {
    const first = E.BUYABLES[0];
    const hidden = E.BUYABLES[1];
    const last = E.BUYABLES[2];
    const options = {};
    options[first.id] = 2;
    options[last.id] = 1;
    const widgets = [
        { action: 'buy_' + first.id },
        { action: 'buy_' + last.id },
        { action: 'back' }
    ];
    const f = menuFixture({
        save: menuSave({ coin_wallet: 42, options }),
        widgets,
        layout: {
            narrow: true,
            header: { tier: 0, titleY: 12, titleBig: false, walletY: 32, walletTextY: 36 },
            viewportTop: 100,
            viewportH: 120,
            maxScroll: 300,
            statusRows: [{ y: 80, text: 'Status message' }],
            cardX: 5,
            cardW: 200,
            rows: [shopRow(first, 110, 0), shopRow(hidden, 300, 1), shopRow(last, 150, 2)]
        },
        scrollOffset: 9,
        clampedOffset: 4
    });
    f.screens.draw_shop(f.renderer);
    assertTrue(menuCalls(f.calls, 'draw_text_left_sh').some(call => call[3] === 'Pièces : 42'));
    assertTrue(menuCalls(f.calls, 'draw_text_sh').some(call => call[3] === 'Status message'));
    assertTrue(menuCalls(f.calls, 'sprite').some(call => call[1] === 'coin-1'));
    const faces = menuCalls(f.calls, 'draw_wood_face');
    assertDeepEqual(faces.map(call => call[6]), [100, 102]);
    assertDeepEqual(faces.map(call => call[2]), [106, 146]);
    const woodTexts = menuCalls(f.calls, 'draw_wood_text_left').map(call => call[3]);
    const firstPips = '●'.repeat(E.option_level(2)) + '○'.repeat(first.max - E.option_level(2));
    const lastPips = '●'.repeat(E.option_level(1)) + '○'.repeat(last.max - E.option_level(1));
    assertTrue(woodTexts.includes(firstPips) && woodTexts.includes(lastPips));
    assertTrue(woodTexts.includes('Description 0') && woodTexts.includes('Description 2'));
    assertTrue(!woodTexts.includes('Description 1'));
    const actions = menuCalls(f.calls, 'draw_button').map(call => call[1].action);
    assertTrue(actions.includes('buy_' + first.id) && actions.includes('buy_' + last.id));
    assertTrue(!actions.includes('buy_' + hidden.id));
    assertTrue(actions.includes('back'));
    assertDeepEqual(menuCalls(f.calls, 'draw_scroll_fade')[0].slice(1), [0, 100, 320, 120, 9, 300]);
});

test('menu screens: settings preserves toggles, focus rings, links, and panel scrolling', () => {
    const widgets = [
        { action: 'toggle_sound', focused: true },
        { action: 'toggle_music', focused: false },
        { action: 'toggle_timer', focused: false },
        { action: 'rules', link: true, label: 'Guide', x: 20, y: 220, w: 200, h: 24 },
        { action: 'notes', link: true, label: 'Notes de version', x: 20, y: 252, w: 200, h: 24 },
        { action: 'reset', danger: true, label: 'Réinitialiser', x: 20, y: 284, w: 200, h: 36 },
        { action: 'back', label: 'Retour', x: 100, y: 300, w: 120, h: 36 }
    ];
    const f = menuFixture({
        save: menuSave({ settings: { sound: true, music: false, timer_disabled: true } }),
        widgets,
        layout: {
            viewportTop: 100,
            viewportH: 100,
            maxScroll: 50,
            panel: { x: 20, y: 100, w: 200, h: 112 },
            rows: [
                { action: 'toggle_sound', setting: 'sound', rect: { x: 20, y: 120, w: 200, h: 40 }, label: 'Sound label' },
                { action: 'toggle_music', setting: 'music', rect: { x: 20, y: 160, w: 200, h: 40 }, label: 'Music label' },
                { action: 'toggle_timer', setting: 'timer_disabled', rect: { x: 20, y: 200, w: 200, h: 40 }, label: 'Timer label' }
            ]
        },
        scrollOffset: 8,
        clampedOffset: 3
    });
    f.screens.draw_settings(f.renderer);
    assertTrue(menuCalls(f.calls, 'draw_text_sh').some(call => call[3] === 'Réglages'));
    assertEqual(menuCalls(f.calls, 'draw_panel')[0][2], 97);
    const checkboxes = menuCalls(f.calls, 'draw_checkbox');
    assertDeepEqual(checkboxes.map(call => call[3]), [true, false, true]);
    // Centered in the 40-tall rows: boxY = (row.y - 3) + round((40 - 14) / 2).
    assertDeepEqual(checkboxes.map(call => call[2]), [120 - 3 + 13, 160 - 3 + 13, 200 - 3 + 13]);
    assertDeepEqual(checkboxes.map(call => call[1]), [40, 40, 40], 'checkbox at panel.x + ux(20)');
    const labels = menuCalls(f.calls, 'draw_text_left').map(call => call[3]);
    assertTrue(labels.includes('Sound label') && labels.includes('Music label') && labels.includes('Timer label'));
    // Row labels use the small font, centered on their checkbox.
    const rowLabels = menuCalls(f.calls, 'draw_text_left')
        .filter(call => ['Sound label', 'Music label', 'Timer label'].includes(call[3]));
    assertEqual(rowLabels.length, 3);
    rowLabels.forEach(call => {
        assertEqual(call[6], false, 'row labels use the small font');
        assertEqual(call[4], '#3a2f26', 'row label color');
    });
    assertDeepEqual(rowLabels.map(call => call[2]), [133, 173, 213],
        'row labels centered on their checkboxes');
    const rings = menuCalls(f.calls, 'strokeRect');
    assertEqual(rings.length, 2);
    assertEqual(rings[0][1], '#ffd166');
    assertEqual(rings[1][1], '#ffffff');
    // Links draw as plain small-font labels aligned with the checkboxes —
    // same color and scale as the row labels — always underlined so they
    // read as links, not through the removed draw_link.
    assertEqual(menuCalls(f.calls, 'draw_link').length, 0, 'draw_link is gone');
    const linkLabels = menuCalls(f.calls, 'draw_text_left')
        .filter(call => call[3] === 'Guide' || call[3] === 'Notes de version');
    assertEqual(linkLabels.length, 2);
    linkLabels.forEach(call => {
        assertEqual(call[1], 20 + 20, 'link label aligned with the checkboxes');
        assertEqual(call[4], '#3a2f26', 'link label keeps the row label color');
        assertEqual(call[5], 1, 'link label scale matches the rows');
        assertEqual(call[6], false, 'link label uses the small font');
    });
    assertDeepEqual(linkLabels.map(call => call[2]), [228, 260],
        'link labels centered in their rects');
    // Every link carries its underline (label color, label width, 1px).
    const underlines = menuCalls(f.calls, 'fillRect')
        .filter(call => call[1] === '#3a2f26');
    assertEqual(underlines.length, 2, 'both links are underlined');
    assertDeepEqual(underlines.map(call => call[2]), [40, 40], 'underlines start at the label x');
    assertDeepEqual(underlines.map(call => call[3]), [238, 270],
        'underlines sit below the labels');
    assertDeepEqual(underlines.map(call => call[4]), [26, 81], 'underlines span the label width');
    const buttons = menuCalls(f.calls, 'draw_button');
    assertDeepEqual(buttons.map(call => call[1].action), ['reset', 'back']);
    assertEqual(buttons[0][1].danger, true, 'the reset button carries the danger style');
    assertDeepEqual(menuCalls(f.calls, 'draw_scroll_fade')[0].slice(1), [0, 100, 320, 100, 8, 50]);
});

test('menu screens: render choice draws its value on a second line and keeps focus', () => {
    const f = menuFixture({
        save: menuSave({ settings: { render_quality: 'auto' } }),
        widgets: [{ action: 'cycle_render_quality', focused: true }],
        layout: {
            viewportTop: 100, viewportH: 100, maxScroll: 0,
            panel: { x: 20, y: 100, w: 200, h: 60 },
            rows: [{ action: 'cycle_render_quality', setting: 'render_quality', kind: 'choice',
                label: 'Rendu', rect: { x: 20, y: 120, w: 200, h: 40 } }]
        }
    });
    f.screens.draw_settings(f.renderer);
    const labels = menuCalls(f.calls, 'draw_text_left')
        .filter(call => call[3] === 'Rendu' || call[3] === 'Automatique');
    assertEqual(labels.length, 2, 'label and current value are both drawn');
    assertDeepEqual(labels.map(call => call[3]), ['Rendu', 'Automatique']);
    assertDeepEqual(labels.map(call => call[2]), [131, 140], 'two lines are centered in the row');
    assertDeepEqual(labels.map(call => call[4]), ['#3a2f26', '#8a5a1a']);
    assertEqual(menuCalls(f.calls, 'draw_checkbox').length, 0, 'choice row is not a boolean checkbox');
    assertEqual(menuCalls(f.calls, 'strokeRect').length, 2, 'choice row keeps its double focus ring');
});

test('menu screens: settings checkboxes follow setting keys instead of action-name fallbacks', () => {
    const f = menuFixture({
        save: menuSave({ settings: { sound: false, music: true, timer_disabled: true } }),
        widgets: [],
        layout: {
            viewportTop: 100, viewportH: 100, maxScroll: 0,
            panel: { x: 20, y: 100, w: 200, h: 140 },
            rows: [
                { action: 'toggle_timer', setting: 'sound', rect: { x: 20, y: 120, w: 200, h: 40 }, label: 'First' },
                { action: 'toggle_sound', setting: 'music', rect: { x: 20, y: 160, w: 200, h: 40 }, label: 'Second' },
                { action: 'future_toggle', rect: { x: 20, y: 200, w: 200, h: 40 }, label: 'Third' }
            ]
        }
    });
    f.screens.draw_settings(f.renderer);
    assertDeepEqual(menuCalls(f.calls, 'draw_checkbox').map(call => call[3]), [false, true, false]);
});

test('menu screens: settings labels fit inside the panel on narrow touch screens', () => {
    // 280x320@2 — a narrow foldable-class frame — with the REAL small-font
    // metrics (cw 6, gw 5): the panel shrinks, and the labels must shrink
    // with it (largest integer scale that fits, min 1) instead of spilling
    // past the panel edge or the reset button's face.
    const scale = 2;
    const layout = E.AGLayout.settings(280, 320, scale);
    const save = { settings: { sound: true, music: false } };
    const widgets = E.AGWidgets.build_structural(
        { screen: 'settings', save: save, run: null }, layout, 0);
    const f = menuFixture({
        realText: true, scale: scale, width: 280,
        save: save, layout: layout, widgets: widgets, lookupWidgets: widgets
    });
    f.screens.draw_settings(f.renderer);
    const panel = layout.panel;
    const smallWidth = real_small_width;
    // Sanity: without fitting, the link label WOULD overflow this panel.
    assertTrue(smallWidth('Notes de version', scale) > panel.w - 40 - 24,
        'the raw link label overflows without fitting');
    // Every drawn row/link label ends inside the panel.
    const labels = menuCalls(f.calls, 'draw_text_left');
    assertTrue(labels.length >= 4, 'row and link labels drawn: ' + labels.length);
    labels.forEach(call => {
        const x = call[1], text = call[3], s = call[5];
        assertTrue(x + smallWidth(text, s) <= panel.x + panel.w,
            'label fits the panel: ' + text + ' at scale ' + s);
    });
    // The reset button label fits inside its face (the widget carries the
    // fitted scale when the raw label overflows). The face maxW mirrors
    // draw_fitted_button (src/ui/menu-screens.mjs): w.w - ux(16).
    const reset = menuCalls(f.calls, 'draw_button')
        .map(call => call[1]).find(w => w.action === 'reset');
    assertTrue(reset, 'reset button drawn');
    const resetScale = reset.scale || scale;
    const faceMaxW = reset.w - 16 * scale;
    assertTrue(smallWidth(reset.label, resetScale) <= faceMaxW,
        'reset label fits its face at scale ' + resetScale);
    assertTrue(smallWidth(reset.label, scale) > faceMaxW,
        'the raw reset label overflows without fitting');
});

test('menu screens: settings labels wrap instead of clipping on tiny touch frames', () => {
    // v60 thermos finding: at 200x220@2 the « Minuteur désactivé » label
    // ended 16px past the canvas edge, and at 240x320@2 it escaped the
    // panel by 8px — fit_text_scale floors at scale 1 with no wrap, and
    // the standard label offset leaves less than one word of room.
    [[200, 220, 2], [240, 320, 2]].forEach(([w, h, scale]) => {
        const at = w + 'x' + h + '@' + scale;
        const layout = E.AGLayout.settings(w, h, scale);
        const save = { settings: { sound: true, music: false, timer_disabled: true,
            render_quality: 'auto' } };
        const widgets = E.AGWidgets.build_structural(
            { screen: 'settings', save: save, run: null }, layout, 0);
        const f = menuFixture({
            realText: true, scale: scale, width: w, height: h,
            save: save, layout: layout, widgets: widgets, lookupWidgets: widgets
        });
        f.screens.draw_settings(f.renderer);
        const panel = layout.panel;
        const labels = menuCalls(f.calls, 'draw_text_left');
        assertTrue(labels.length >= 3, 'row labels drawn at ' + at);
        labels.forEach(call => {
            const x = call[1], text = call[3], s = call[5];
            const width = real_small_width(text, s);
            assertTrue(x >= 0 && x + width <= w,
                'label inside the canvas at ' + at + ': ' + text + ' (' + x + '+' + width + ' > ' + w + ')');
            assertTrue(x + width <= panel.x + panel.w,
                'label inside the panel at ' + at + ': ' + text);
        });
        const choice = labels.find(call => call[3] === 'Automatique');
        assertTrue(choice, 'longest render value is drawn at ' + at);
        assertTrue(choice[1] + real_small_width(choice[3], choice[5]) <= panel.x + panel.w - 4 * scale,
            'render value preserves its right inset at ' + at);
        // The timer label specifically must be drawn (wrapped or not).
        const drawn = labels.map(call => call[3]).join(' ');
        assertTrue(/Minuteur/.test(drawn) && /désactivé|activé/.test(drawn),
            'the timer label is drawn at ' + at + ': ' + drawn);
    });
});

test('menu screens: app and loaders delegate to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    const frame = read_src('src/ui/frame-flow.mjs');
    assertTrue(app.includes("import { createMenuScreens } from './menu-screens.mjs';"));
    assertTrue(app.includes('var AGMenuScreens = createMenuScreens({'));
    assertTrue(app.includes('get_save: function() { return save; }'));
    assertTrue(app.includes('get_widgets: AGWidgetFlow.get_widgets'));
    assertTrue(app.includes('renderer.ui_draw = AGFrameFlow.draw_ui'));
    assertTrue(frame.includes("if (screen === 'intro') { AGMenuScreens.draw_intro(r); }"));
    assertTrue(frame.includes("else if (screen === 'levels') { AGMenuScreens.draw_levels(r); }"));
    assertTrue(frame.includes("else if (screen === 'shop') { AGMenuScreens.draw_shop(r); }"));
    assertTrue(frame.includes("else if (screen === 'settings') { AGMenuScreens.draw_settings(r); }"));
    ['draw_intro', 'draw_current_scroll_fade', 'draw_levels', 'draw_shop', 'draw_settings'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const menu = index.indexOf('src="src/ui/menu-screens.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(menu >= 0 && entry > menu);
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/menu-screens.mjs'") < sw.indexOf("'./src/ui/app.mjs'"));
    assertTrue(sw.includes("'./src/ui/menu-screens.mjs'"));
});
