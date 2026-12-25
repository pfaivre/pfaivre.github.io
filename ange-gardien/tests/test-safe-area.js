
// Safe-area insets and the full-bleed UI frame (iOS Home-Screen app: the
// canvas paints edge to edge, the interactive UI stays inside the safe
// frame). Covers AGLayout.read_safe_insets / AGLayout.inset_frame and the
// Renderer side: ui_frame derivation, frame-based zoom and UI scale, the
// world region, and the screen<->world mapping.

const L = new Function(read_src('ange-gardien-layout.js') + '\n;return AGLayout;')();

const renderSrc = ['ange-gardien-engine.js', 'ange-gardien-autotile.js', 'ange-gardien-anims.js', 'ange-gardien-layout.js', 'ange-gardien-gestures.js', 'ange-gardien-render.js', 'ange-gardien-render-toudou.js', 'ange-gardien-render-butterfly.js', 'ange-gardien-render-particles.js', 'ange-gardien-render-fx.js', 'ange-gardien-render-grass.js', 'ange-gardien-render-bg.js', 'ange-gardien-render-text.js', 'ange-gardien-render-ui.js']
    .map(read_src).join('\n');
const R = new Function(renderSrc + '\n;return { Renderer: Renderer, RENDER_W: RENDER_W, RENDER_H: RENDER_H };')();

function sized_canvas(w, h) {
    return { width: 0, height: 0,
        getContext: function() { return {}; },
        getBoundingClientRect: function() { return { left: 0, top: 0, width: w, height: h }; } };
}

// A renderer whose canvas is w x h CSS px and whose safe-area insets are
// `insets` (stubbed after construction: the constructor resizes once with
// the Node default of zero insets).
function make_renderer(w, h, insets) {
    const r = new R.Renderer(sized_canvas(w, h));
    r.read_insets = function() { return insets; };
    r.resize();
    return r;
}

function fake_doc(paddings) {
    const probe = { style: {}, setAttribute: function() {} };
    const doc = {
        appended: [], removed: [],
        createElement: function() { return probe; },
        body: {
            appendChild: function(el) { doc.appended.push(el); },
            removeChild: function(el) { doc.removed.push(el); }
        },
        defaultView: { getComputedStyle: function() { return paddings; } }
    };
    return doc;
}

test('safe-area: inset_frame with zero insets is the whole canvas', () => {
    assertDeepEqual(L.inset_frame(390, 844, { top: 0, right: 0, bottom: 0, left: 0 }),
        { x: 0, y: 0, w: 390, h: 844 }, 'zero insets');
    assertDeepEqual(L.inset_frame(390, 844), { x: 0, y: 0, w: 390, h: 844 }, 'no insets argument');
});

test('safe-area: inset_frame removes the insets on each side', () => {
    // iPhone 430x932 pt: status bar 59 top, home indicator 34 bottom.
    assertDeepEqual(L.inset_frame(430, 932, { top: 59, right: 0, bottom: 34, left: 0 }),
        { x: 0, y: 59, w: 430, h: 839 }, 'portrait phone');
    // Landscape: the notch eats the left/right edges instead.
    assertDeepEqual(L.inset_frame(932, 430, { top: 0, right: 47, bottom: 21, left: 47 }),
        { x: 47, y: 0, w: 838, h: 409 }, 'landscape phone');
});

test('safe-area: inset_frame never lets the insets eat the canvas', () => {
    const f = L.inset_frame(100, 100, { top: 80, right: 80, bottom: 80, left: 80 });
    assertTrue(f.w >= 1 && f.h >= 1, 'frame keeps at least 1px per axis');
    assertTrue(f.x >= 0 && f.y >= 0 && f.x + f.w <= 100 && f.y + f.h <= 100,
        'frame stays inside the canvas: ' + JSON.stringify(f));
    const g = L.inset_frame(0, 0, { top: 10, right: 10, bottom: 10, left: 10 });
    assertTrue(g.w >= 1 && g.h >= 1, 'degenerate canvas still yields a usable frame');
    const n = L.inset_frame(200, 100, { top: -5, right: NaN, bottom: undefined, left: null });
    assertDeepEqual(n, { x: 0, y: 0, w: 200, h: 100 }, 'negative/NaN/missing insets count as zero');
});

test('safe-area: read_safe_insets parses the probe paddings and removes the probe', () => {
    const doc = fake_doc({ paddingTop: '59px', paddingRight: '0px',
        paddingBottom: '34px', paddingLeft: '0px' });
    const insets = L.read_safe_insets(doc);
    assertDeepEqual(insets, { top: 59, right: 0, bottom: 34, left: 0 }, 'parsed CSS px');
    assertEqual(doc.appended.length, 1, 'one probe appended');
    assertEqual(doc.removed.length, 1, 'probe removed again (no DOM leak per resize)');
    assertEqual(doc.appended[0], doc.removed[0], 'same probe node');
});

test('safe-area: read_safe_insets is zeros without a DOM or on bad values', () => {
    const zero = { top: 0, right: 0, bottom: 0, left: 0 };
    assertDeepEqual(L.read_safe_insets(null), zero, 'no document (Node)');
    assertDeepEqual(L.read_safe_insets({}), zero, 'no createElement');
    assertDeepEqual(L.read_safe_insets({ createElement: function() { return {}; }, body: {} }), zero,
        'no defaultView.getComputedStyle');
    const doc = fake_doc({ paddingTop: '', paddingRight: 'auto',
        paddingBottom: undefined, paddingLeft: 'abc' });
    assertDeepEqual(L.read_safe_insets(doc), zero, 'unparseable paddings count as zero');
});

test('safe-area: the canvas stays full-bleed, only the UI frame is inset', () => {
    const r = make_renderer(430, 932, { top: 59, right: 0, bottom: 34, left: 0 });
    assertEqual(r.viewW, 430, 'canvas width untouched');
    assertEqual(r.viewH, 932, 'canvas height untouched (no more CSS padding)');
    assertDeepEqual(r.ui_frame, { x: 0, y: 59, w: 430, h: 839 }, 'UI frame inside the insets');
    assertDeepEqual(r.insets, { top: 59, right: 0, bottom: 34, left: 0 }, 'insets recorded');
});

test('safe-area: zoom and UI scale come from the frame, not the canvas', () => {
    const full = make_renderer(1200, 900, { top: 0, right: 0, bottom: 0, left: 0 });
    const inset = make_renderer(1200, 900, { top: 50, right: 100, bottom: 50, left: 100 });
    assertDeepEqual(inset.ui_frame, { x: 100, y: 50, w: 1000, h: 800 }, 'frame 1000x800');
    // Canvas-based sizing would give zoom 2 / scale 2 at 1200x900; the frame
    // (1000x800) must give zoom 1 / scale 1 — this is what keeps the board
    // and the HUD the same size as when the stylesheet padded the canvas.
    assertEqual(full.zoom, 2, 'zero insets: zoom from the full canvas');
    assertEqual(inset.zoom, 1, 'insets: zoom from the frame');
    assertEqual(full.uiLayout.scale, 2, 'zero insets: UI scale from the full canvas');
    assertEqual(inset.uiLayout.scale, 1, 'insets: UI scale from the frame');
    const same = make_renderer(1000, 800, { top: 0, right: 0, bottom: 0, left: 0 });
    assertEqual(same.zoom, inset.zoom, 'same frame -> same zoom');
    assertEqual(same.uiLayout.scale, inset.uiLayout.scale, 'same frame -> same UI scale');
});

test('safe-area: zero insets reproduce the legacy (inset-canvas) layout exactly', () => {
    const r = make_renderer(544, 384, { top: 0, right: 0, bottom: 0, left: 0 });
    r.screen_name = 'game';
    r.compute_ui_layout();
    assertDeepEqual(r.ui_frame, { x: 0, y: 0, w: 544, h: 384 }, 'frame == canvas');
    assertEqual(r.uiLayout.worldX, 0, 'world x origin');
    assertEqual(r.uiLayout.worldY, 0, 'world y origin (legacy topBarH = 0)');
    assertEqual(r.uiLayout.worldW, 544, 'world width == canvas width');
    assertEqual(r.uiLayout.worldH, 384 - r.hudLayout.barH, 'world height == canvas minus HUD bar');
    assertEqual(r.uiLayout.topBarH, 0, 'top bar height');
    assertEqual(r.uiLayout.bottomBarH, r.hudLayout.barH, 'bottom bar height');
});

test('safe-area: the game world and the HUD live inside the safe frame', () => {
    const r = make_renderer(430, 932, { top: 59, right: 0, bottom: 34, left: 0 });
    r.screen_name = 'game';
    r.compute_ui_layout();
    const F = r.ui_frame, L2 = r.uiLayout, hud = r.hudLayout;
    assertTrue(!!hud, 'HUD layout built on the game screen');
    assertEqual(L2.worldX, F.x, 'world starts at the frame left edge');
    assertEqual(L2.worldY, F.y, 'world starts below the status bar');
    assertEqual(L2.worldW, F.w, 'world spans the frame width');
    assertEqual(L2.worldH, F.h - hud.barH, 'world stops above the HUD bar');
    assertEqual(hud.botY + hud.barH, F.h, 'HUD bar sits at the frame bottom (above the home indicator)');
    assertTrue(L2.worldY + L2.worldH <= F.y + F.h, 'world never enters the bottom inset');
    for (let i = 0; i < hud.tools.length; i++) {
        const t = hud.tools[i];
        assertTrue(t.x >= 0 && t.x + t.w <= F.w && t.y >= 0 && t.y + t.h <= F.h,
            'tool ' + i + ' inside the frame: ' + JSON.stringify(t));
    }
    for (const k of ['timer', 'launch', 'levels']) {
        const b = hud[k];
        assertTrue(b.x >= 0 && b.x + b.w <= F.w && b.y >= 0 && b.y + b.h <= F.h,
            k + ' button inside the frame: ' + JSON.stringify(b));
    }
});

test('safe-area: screen<->world mapping honours the frame origin', () => {
    const r = make_renderer(932, 430, { top: 0, right: 47, bottom: 21, left: 47 });
    r.screen_name = 'game';
    r.compute_ui_layout();
    const L2 = r.uiLayout;
    assertEqual(L2.worldX, 47, 'landscape left inset');
    assertEqual(r.visible_world_w(), L2.worldW / r.zoom, 'visible width from the frame');
    assertEqual(r.visible_world_h(), L2.worldH / r.zoom, 'visible height from the frame');
    // Round trip: a world point maps to its screen point and back.
    const wx = 123.5, wy = 45.25;
    const sx = L2.worldX + (wx - r.camera.x) * r.zoom;
    const sy = L2.worldY + (wy - r.camera.y) * r.zoom;
    const back = r.screen_to_world(sx, sy);
    assertTrue(Math.abs(back.x - wx) < 1e-9 && Math.abs(back.y - wy) < 1e-9,
        'screen_to_world inverts the world->screen mapping: ' + JSON.stringify(back));
    // A point in the left inset strip must not map into the world region.
    const strip = r.screen_to_world(L2.worldX - 1, L2.worldY + 10);
    assertTrue(strip.x < r.camera.x, 'touches in the side strip fall outside the world');
});

test('safe-area: resize recomputes when only the insets change', () => {
    const r = make_renderer(430, 932, { top: 59, right: 0, bottom: 34, left: 0 });
    const before = JSON.stringify(r.ui_frame);
    // Same canvas box, different insets (orientation swap, or the installed
    // app growing to the full screen after launch): the early return in
    // resize() must NOT skip this.
    r.read_insets = function() { return { top: 0, right: 47, bottom: 21, left: 47 }; };
    r.resize();
    assertTrue(JSON.stringify(r.ui_frame) !== before, 'frame updated: ' + JSON.stringify(r.ui_frame));
    assertDeepEqual(r.ui_frame, { x: 47, y: 0, w: 336, h: 911 }, 'new frame from the new insets');
    assertEqual(r.viewW, 430, 'canvas box unchanged');
    assertEqual(r.viewH, 932, 'canvas box unchanged');
});

// --- cross-screen: every interactive rect stays inside the safe frame ------

function sa_text_width(text, scale) {
    const s = String(text).toUpperCase();
    return (s.length - 1) * 6 * scale + 5 * scale;
}
function sa_line_h(textScale) { return 8 * textScale + 1; }
function sa_wrap(scale) {
    return function(text, maxW) {
        const words = String(text).toUpperCase().split(/\s+/);
        const lines = [];
        let cur = '';
        words.forEach(function(word) {
            const candidate = cur ? cur + ' ' + word : word;
            if (!cur || sa_text_width(candidate, scale) <= maxW) { cur = candidate; }
            else { lines.push(cur); cur = word; }
        });
        if (cur) { lines.push(cur); }
        return lines;
    };
}
function sa_intro_measure() {
    const width = function(text, scale, big) {
        const s = String(text);
        return big ? (s.length - 1) * 10 * scale + 8 * scale
                   : (s.length - 1) * 6 * scale + 5 * scale;
    };
    return {
        width: width,
        lineHeight: function(scale, big) { return big ? 14 * scale + 2 : 8 * scale + 1; },
        fit: function(text, maxW, desired, big) {
            const w = width(text, desired, big);
            if (w <= maxW) { return desired; }
            return Math.max(1, Math.floor(desired * maxW / w));
        }
    };
}

test('safe-area: every screen keeps its controls inside the safe frame', () => {
    // iPhone 430x932 pt, status bar 59 top, home indicator 34 bottom. All
    // layouts below are computed in FRAME space (what ui.js passes to
    // AGLayout), so "inside the frame" means 0..fw / 0..fh here.
    const F = L.inset_frame(430, 932, { top: 59, right: 0, bottom: 34, left: 0 });
    const fw = F.w, fh = F.h;
    const scale = 1.5, textScale = 2;
    const wrap = sa_wrap(textScale), lineH = sa_line_h(textScale);
    function inside(r, what) {
        assertTrue(!!r, what + ' exists');
        assertTrue(r.x >= 0 && r.x + r.w <= fw && r.y >= 0 && r.y + r.h <= fh,
            what + ' inside the safe frame: ' + JSON.stringify(r) + ' in ' + fw + 'x' + fh);
    }
    function inside_x(r, what) {
        assertTrue(r.x >= 0 && r.x + r.w <= fw, what + ' inside the frame horizontally: ' + JSON.stringify(r));
    }
    function viewport_inside(layout, what) {
        assertTrue(layout.viewportTop >= 0 && layout.viewportTop + layout.viewportH <= fh,
            what + ' scroll viewport inside the frame vertically');
    }

    // Level select: fixed buttons fully inside, grid inside its scroll viewport.
    const lv = L.levels(fw, fh, scale, 18);
    inside(lv.settings, 'levels: settings button');
    inside(lv.shop, 'levels: shop button');
    viewport_inside(lv, 'levels');
    lv.cells.forEach(function(c, i) { inside_x(c, 'levels: cell ' + i); });

    // Shop: back button fixed, buy buttons inside the scroll viewport.
    const shop = L.shop(fw, fh, scale, E.BUYABLES, '', wrap, lineH);
    inside(shop.back, 'shop: back button');
    viewport_inside(shop, 'shop');
    shop.rows.forEach(function(row, i) {
        inside_x({ x: row.buttonX, y: 0, w: row.buttonW, h: row.buttonH }, 'shop: buy button ' + i);
    });

    // Settings: back fixed, rows/rules/reset inside the scroll viewport.
    const st = L.settings(fw, fh, scale);
    inside(st.back, 'settings: back button');
    viewport_inside(st, 'settings');
    st.rows.forEach(function(row, i) { inside_x(row.rect, 'settings: row ' + i); });
    inside_x(st.rules, 'settings: guide button');
    inside_x(st.reset, 'settings: reset button');

    // Win/fail modal: no scrolling, every button fully inside.
    const geo = L.modal(fw, fh, scale, {
        title: ['Niveau 3', 'réussi !'], stars: 2,
        text: 'Pièces +5 — temps +10 — niveau +20',
        buttons: [{ label: 'Suivant' }, { label: 'Niveaux' }]
    }, wrap, lineH);
    assertTrue(geo.x >= 0 && geo.x + geo.w <= fw && geo.y >= 0 && geo.y + geo.h <= fh,
        'modal panel inside the frame');
    geo.buttons.forEach(function(b, i) { inside(b, 'modal: button ' + i); });

    // Paged guide: buttons fully inside the frame.
    const page = E.AGGuide.pages('general')[0];
    const g = L.guide(fw, fh, scale, {
        title: E.AGGuide.TITLE, subtitle: page.title, text: page.text,
        titleLineH: 14 * 3 + 2, subtitleLineH: 14 * textScale + 2,
        pageLabel: '1 / 8', preview: true, buttons: [{}, {}]
    }, wrap, lineH);
    assertTrue(g.x >= 0 && g.x + g.w <= fw && g.y >= 0 && g.y + g.h <= fh,
        'guide panel inside the frame');
    g.buttons.forEach(function(b, i) { inside(b, 'guide: button ' + i); });

    // Title screen: the Jouer button and the version line stay clear of the
    // home indicator (frame space metrics, as ui.js shifts them).
    const intro = L.intro_screen(fw, fh, scale, {
        groundY: Math.round(fh * 0.78), toudouTopY: Math.round(fh * 0.55),
        skyBottomY: Math.round(fh * 0.3)
    }, { title: 'Ange gardien',
        footer: 'Hommage non officiel au jeu Ange gardien de Prizee',
        version: 'beta build v37' }, sa_intro_measure());
    inside(intro.button, 'intro: Jouer button');
    assertTrue(intro.footer.y + intro.footer.lines.length * intro.footer.lineH <= fh,
        'intro: disclaimer above the home indicator');

    // Game HUD: every control fully inside (never under the home indicator).
    const hud = L.game(fw, fh, scale);
    hud.tools.forEach(function(t, i) { inside(t, 'hud: tool ' + i); });
    inside(hud.timer, 'hud: timer');
    inside(hud.launch, 'hud: launch button');
    inside(hud.levels, 'hud: levels button');
    assertEqual(hud.botY + hud.barH, fh, 'hud: bar bottom == frame bottom');
});

test('safe-area: chrome rects with zero insets are exactly the legacy bar', () => {
    // 544x384 canvas, HUD bar 100 tall at botY 284: one rect, identical to
    // the pre-full-bleed fillRect(0, botY, viewW, barH).
    const rects = L.chrome_rects(544, 384, { x: 0, y: 0, w: 544, h: 384 }, 284, 100);
    assertEqual(rects.length, 1, 'only the bar, no strips');
    assertDeepEqual({ x: rects[0].x, y: rects[0].y, w: rects[0].w, h: rects[0].h },
        { x: 0, y: 284, w: 544, h: 100 }, 'legacy bar rect');
});

test('safe-area: chrome rects cover the strips and stay inside the canvas', () => {
    // Portrait phone: status bar 59 top, home indicator 34 bottom.
    const cw = 430, chh = 932;
    const F = L.inset_frame(cw, chh, { top: 59, right: 0, bottom: 34, left: 0 });
    const hud = L.game(F.w, F.h, 1.5);
    const rects = L.chrome_rects(cw, chh, F, hud.botY, hud.barH);
    const roles = rects.map((r) => r.role).sort();
    assertDeepEqual(roles, ['bar', 'top'], 'portrait: bar + top strip only');
    const bar = rects.find((r) => r.role === 'bar');
    assertEqual(bar.h, hud.barH + 34, 'bar extends over the home-indicator strip');
    assertEqual(bar.y + bar.h, F.h + 34, 'bar reaches the canvas bottom in frame coords');
    const top = rects.find((r) => r.role === 'top');
    assertDeepEqual({ x: top.x, y: top.y, w: top.w, h: top.h },
        { x: 0, y: -59, w: cw, h: 59 }, 'top strip above the frame');
    // Every rect, once translated by the frame origin, lies inside the canvas.
    rects.forEach((r) => {
        assertTrue(r.x + F.x >= 0 && r.y + F.y >= 0 &&
            r.x + F.x + r.w <= cw && r.y + F.y + r.h <= chh,
            r.role + ' rect inside the canvas: ' + JSON.stringify(r));
    });

    // Landscape: the notch eats the sides, the home indicator the bottom.
    const lw = 932, lh = 430;
    const LF = L.inset_frame(lw, lh, { top: 0, right: 47, bottom: 21, left: 47 });
    const lhud = L.game(LF.w, LF.h, 1.5);
    const lrects = L.chrome_rects(lw, lh, LF, lhud.botY, lhud.barH);
    assertDeepEqual(lrects.map((r) => r.role).sort(), ['bar', 'left', 'right'], 'landscape strips');
    const left = lrects.find((r) => r.role === 'left');
    const right = lrects.find((r) => r.role === 'right');
    assertEqual(left.w, 47, 'left strip width');
    assertEqual(right.w, 47, 'right strip width');
    assertEqual(lrects.find((r) => r.role === 'bar').h, lhud.barH + 21, 'bar over the bottom inset');
    lrects.forEach((r) => {
        assertTrue(r.x + LF.x >= 0 && r.y + LF.y >= 0 &&
            r.x + LF.x + r.w <= lw && r.y + LF.y + r.h <= lh,
            r.role + ' rect inside the canvas: ' + JSON.stringify(r));
    });
    // The strips plus the world region tile the canvas with no gap: the top
    // strip ends where the world begins, and the bar starts where the world
    // ends (world height == botY in frame coords).
    assertEqual(lhud.botY, LF.h - lhud.barH, 'world region ends at the bar top');
});
