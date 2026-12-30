
// Safe-area insets and the full-bleed UI frame (iOS Home-Screen app: the
// canvas paints edge to edge, the interactive UI stays inside the safe frame
// — top and side insets kept, BOTTOM inset reclaimed per SPEC §8). Covers the
// pure geometry in AGLayout (including reclaim_bottom), the DOM probe and
// Renderer wiring in src/ui/frame.mjs, and the per-screen containment
// claim — with the REAL ui scale curve and the REAL text measurement (no
// mirrored font metrics), across several device configurations.

const renderSrc = ['src/core/levels.mjs', 'src/core/engine.mjs', 'src/ui/layout.mjs', 'src/ui/intro-layout.mjs', 'src/ui/gestures.mjs',
    'src/ui/guide.mjs',
    'src/render/animations.mjs', 'src/render/grass.mjs', 'src/core/autotile.mjs',
    'src/render/themes.mjs',
    'src/render/renderer.mjs', 'src/render/camera.mjs', 'src/render/sprites.mjs',
    'src/generated/font-metrics-data.mjs',
    'src/render/text.mjs', 'src/render/particles.mjs', 'src/render/effects.mjs',
    'src/render/toudou.mjs', 'src/render/butterfly.mjs', 'src/render/background.mjs',
    'src/render/ui.mjs', 'src/ui/frame.mjs']
    .map(f => mjsToClassic(read_src(f))).join('\n');
const R = new Function(renderSrc + '\n;return { Renderer: Renderer, RENDER_W: RENDER_W, RENDER_H: RENDER_H,' +
    ' AGLayout: AGLayout, AGIntroLayout: AGIntroLayout, AGFrame: AGFrame,' +
    ' draw_ui_framed: Renderer.prototype.draw_ui_framed };')();
const L = R.AGLayout;
const IL = R.AGIntroLayout;

function sized_canvas(w, h, left, top) {
    left = left || 0; top = top || 0;
    return { width: 0, height: 0,
        getContext: function() { return {}; },
        getBoundingClientRect: function() {
            return { left: left, top: top, width: w, height: h, right: left + w, bottom: top + h };
        } };
}

// A renderer whose canvas is w x h CSS px at viewport offset (left, top) and
// whose env() insets are `insets`. `touch` emulates a coarse pointer (the
// touch UI-scale curve). read_insets is stubbed AFTER construction (the
// constructor resizes once with the Node default of zero insets); compute_ui_layout
// is then called explicitly so the metrics are deterministic regardless of
// resize()'s early-out.
function make_renderer(w, h, insets, opts) {
    opts = opts || {};
    const r = new R.Renderer(sized_canvas(w, h, opts.left, opts.top));
    if (opts.touch) { r.isTouch = true; }
    r.read_insets = function() { return insets; };
    r.resize();
    r.compute_ui_layout();
    return r;
}

// Real text measurement from a real renderer (no mirrored font metrics).
// titleSprite mirrors the widget-flow wiring: the emblem's native size from
// the packed atlas data (E.SPRITES).
function measure_from(r) {
    return {
        width: function(t, s, big) { return r.text_width(t, s, big); },
        lineHeight: function(s, big) { return r.text_line_height(s, big); },
        fit: function(t, maxW, desired, big) { return r.fit_text_scale(t, maxW, desired, big); },
        titleSprite: { w: E.SPRITES['title'].w, h: E.SPRITES['title'].h }
    };
}

// Word wrap on the real text_width, including long-word splitting.
function wrap_from(r, textScale) {
    return function(text, maxW, scale) {
        const activeScale = scale || textScale;
        const words = String(text).split(/\s+/);
        const lines = [];
        let cur = '';
        function fits(value) { return r.text_width(value, activeScale, false) <= maxW; }
        words.forEach(function(word) {
            if (!fits(word)) {
                if (cur) { lines.push(cur); cur = ''; }
                let chunk = '';
                for (const char of word) {
                    if (chunk && !fits(chunk + char)) { lines.push(chunk); chunk = ''; }
                    chunk += char;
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

function level_text_from(r, scale, score, wallet) {
    const textScale = Math.max(1, Math.round(scale));
    return {
        score: score === undefined ? 0 : score,
        wallet: wallet === undefined ? 0 : wallet,
        scoreLabel: 'Score : ', walletLabel: 'Pièces : ', scale: textScale,
        width: function(text, s, big) { return r.text_width(text, s, big); },
        lineHeight: function(s, big) { return r.text_line_height(s, big); },
        fit: function(text, maxW, desired, big) { return r.fit_text_scale(text, maxW, desired, big); },
        wrap: wrap_from(r, textScale)
    };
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
    assertDeepEqual(L.inset_frame(430, 932, { top: 59, right: 0, bottom: 34, left: 0 }),
        { x: 0, y: 59, w: 430, h: 839 }, 'portrait phone');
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

test('safe-area: canvas_insets makes viewport-relative env() insets canvas-relative', () => {
    // The iPad-standalone bug from review: the DOM header (32px) keeps the
    // canvas from starting at the viewport top, so the raw top inset would be
    // double-counted. rect = the canvas getBoundingClientRect.
    const ipad = L.canvas_insets({ top: 24, right: 0, bottom: 20, left: 0 },
        { left: 0, top: 32, width: 768, height: 992, right: 768, bottom: 1024 }, 768, 1024);
    assertDeepEqual(ipad, { top: 0, right: 0, bottom: 20, left: 0 },
        'header offset eats the top inset (status bar covers the header, not the canvas); bottom unchanged');
    // iPhone: canvas at the viewport origin -> insets pass through unchanged.
    const iphone = L.canvas_insets({ top: 59, right: 0, bottom: 34, left: 0 },
        { left: 0, top: 0, width: 430, height: 932, right: 430, bottom: 932 }, 430, 932);
    assertDeepEqual(iphone, { top: 59, right: 0, bottom: 34, left: 0 }, 'canvas at viewport origin');
    // Canvas inset from the viewport bottom (browser-tab padding): only the
    // part of the bottom inset beyond the gap applies.
    const padded = L.canvas_insets({ top: 0, right: 0, bottom: 34, left: 0 },
        { left: 20, top: 52, width: 390, height: 700, right: 410, bottom: 752 }, 430, 772);
    assertDeepEqual(padded, { top: 0, right: 0, bottom: 14, left: 0 },
        'bottom inset reduced by the 20px gap below the canvas (772-752)');
    // Landscape notches on the sides.
    const land = L.canvas_insets({ top: 0, right: 47, bottom: 21, left: 47 },
        { left: 0, top: 0, width: 932, height: 430, right: 932, bottom: 430 }, 932, 430);
    assertDeepEqual(land, { top: 0, right: 47, bottom: 21, left: 47 }, 'landscape unchanged');
    // Unknown viewport (Node) means the canvas fills it: no subtraction.
    const node = L.canvas_insets({ top: 59, right: 1, bottom: 34, left: 2 },
        { width: 430, height: 932 }, 0, 0);
    assertDeepEqual(node, { top: 59, right: 1, bottom: 34, left: 2 }, 'no viewport -> identity');
    // Never negative, missing rect tolerated.
    assertDeepEqual(L.canvas_insets({ top: 10, right: 10, bottom: 10, left: 10 }, null, 100, 100),
        { top: 10, right: 10, bottom: 10, left: 10 }, 'missing rect -> identity');
    assertDeepEqual(L.canvas_insets({ top: 5 }, { left: 40, top: 40, width: 10, height: 10 }, 100, 100).top,
        0, 'clamped at zero, never negative');
});

test('safe-area: renderer applies canvas-relative insets (iPad header regression)', () => {
    // End-to-end at the renderer level: env() says 24px top, but the canvas
    // starts 32px down (DOM header) -> the top inset must become 0, not 24.
    const realRead = R.AGFrame.read_safe_insets;
    R.AGFrame.read_safe_insets = function() { return { top: 24, right: 0, bottom: 20, left: 0 }; };
    try {
        const r = new R.Renderer(sized_canvas(768, 992, 0, 32));   // iPad standalone geometry
        r.resize();
        assertEqual(r.insets.top, 0, 'top inset reduced by the 32px header offset');
        assertEqual(r.insets.bottom, 0, 'bottom inset reclaimed (SPEC §8)');
        assertEqual(r.ui_frame.y, 0, 'UI frame starts at the canvas top');
        assertEqual(r.ui_frame.y + r.ui_frame.h, 992, 'frame reaches the canvas bottom');
        const r2 = new R.Renderer(sized_canvas(430, 932, 0, 0));    // iPhone: no header
        r2.resize();
        assertEqual(r2.insets.top, 24, 'control: no header offset -> inset passes through');
        assertEqual(r2.insets.bottom, 0, 'control: bottom reclaimed too');
        assertEqual(r2.ui_frame.y, 24, 'control: frame starts below the status bar');
        assertEqual(r2.ui_frame.y + r2.ui_frame.h, 932, 'control: frame reaches the canvas bottom');
    } finally {
        R.AGFrame.read_safe_insets = realRead;
    }
});

test('safe-area: AGFrame.read_safe_insets parses the probe paddings and removes the probe', () => {
    const doc = fake_doc({ paddingTop: '59px', paddingRight: '0px',
        paddingBottom: '34px', paddingLeft: '0px' });
    const insets = R.AGFrame.read_safe_insets(doc);
    assertDeepEqual(insets, { top: 59, right: 0, bottom: 34, left: 0 }, 'parsed CSS px');
    assertEqual(doc.appended.length, 1, 'one probe appended');
    assertEqual(doc.removed.length, 1, 'probe removed again (no DOM leak per resize)');
    assertEqual(doc.appended[0], doc.removed[0], 'same probe node');
});

test('safe-area: AGFrame.read_safe_insets is zeros without a DOM or on bad values', () => {
    const zero = { top: 0, right: 0, bottom: 0, left: 0 };
    assertDeepEqual(R.AGFrame.read_safe_insets(null), zero, 'no document (Node)');
    assertDeepEqual(R.AGFrame.read_safe_insets({}), zero, 'no createElement');
    assertDeepEqual(R.AGFrame.read_safe_insets({ createElement: function() { return {}; }, body: {} }), zero,
        'no defaultView.getComputedStyle');
    const doc = fake_doc({ paddingTop: '', paddingRight: 'auto',
        paddingBottom: undefined, paddingLeft: 'abc' });
    assertDeepEqual(R.AGFrame.read_safe_insets(doc), zero, 'unparseable paddings count as zero');
});

test('safe-area: space converters round-trip and hit-test in frame space', () => {
    const F = { x: 47, y: 59, w: 336, h: 811 };
    const canvasPt = { x: 100, y: 200 };
    const framePt = L.to_frame(canvasPt, F);
    assertDeepEqual(framePt, { x: 53, y: 141 }, 'canvas -> frame');
    assertDeepEqual(L.to_canvas(framePt, F), canvasPt, 'frame -> canvas round-trip');
    assertTrue(L.point_in_rect({ x: 47, y: 59 }, F), 'frame origin is inside');
    assertTrue(!L.point_in_rect({ x: 46, y: 59 }, F), 'one px left of the frame is outside');
    assertTrue(!L.point_in_rect({ x: 47 + 336, y: 59 }, F), 'right edge is exclusive');
    // pick_widget: disabled skipped, scrollable gated by the viewport, first hit wins.
    const list = [
        { action: 'a', x: 0, y: 0, w: 50, h: 50, disabled: true },
        { action: 'b', x: 0, y: 0, w: 50, h: 50 },
        { action: 'c', x: 60, y: 0, w: 50, h: 50 }
    ];
    assertEqual(L.pick_widget(list, { x: 10, y: 10 }, null, null).action, 'b', 'disabled skipped, first hit');
    assertEqual(L.pick_widget(list, { x: 500, y: 500 }, null, null), null, 'no hit -> null');
    const scrollable = function(w) { return w.action === 'c'; };
    const vp = { y: 0, h: 40 };
    assertEqual(L.pick_widget(list, { x: 70, y: 10 }, vp, scrollable).action, 'c',
        'scrollable inside the viewport hits');
    assertEqual(L.pick_widget(list, { x: 70, y: 45 }, vp, scrollable), null,
        'scrollable below the viewport is gated out');
    assertEqual(L.pick_widget(list, { x: 10, y: 45 }, vp, scrollable).action, 'b',
        'non-scrollable widgets ignore the viewport gate');
});

test('safe-area: the canvas stays full-bleed; the frame keeps top/side insets and reclaims the bottom', () => {
    const r = make_renderer(430, 932, { top: 59, right: 0, bottom: 34, left: 0 });
    assertEqual(r.viewW, 430, 'canvas width untouched');
    assertEqual(r.viewH, 932, 'canvas height untouched (no more CSS padding)');
    assertDeepEqual(r.ui_frame, { x: 0, y: 59, w: 430, h: 873 },
        'UI frame below the status bar, down to the canvas bottom (bottom reclaimed)');
    assertDeepEqual(r.insets, { top: 59, right: 0, bottom: 0, left: 0 },
        'insets recorded (bottom reclaimed per SPEC §8)');
});

test('safe-area: the bottom inset is reclaimed (product policy, SPEC §8)', () => {
    // Pure policy.
    assertDeepEqual(L.reclaim_bottom({ top: 59, right: 47, bottom: 34, left: 47 }),
        { top: 59, right: 47, bottom: 0, left: 47 }, 'bottom zeroed, other sides kept');
    assertDeepEqual(L.reclaim_bottom(null), { top: 0, right: 0, bottom: 0, left: 0 },
        'no insets -> zeros');
    assertDeepEqual(L.reclaim_bottom({ top: NaN, bottom: undefined }),
        { top: 0, right: 0, bottom: 0, left: 0 }, 'bad values count as zero');

    // Reclaiming the bottom == ignoring it: same frame either way.
    const withBottom = make_renderer(430, 932, { top: 59, right: 0, bottom: 34, left: 0 });
    const withoutBottom = make_renderer(430, 932, { top: 59, right: 0, bottom: 0, left: 0 });
    assertDeepEqual(withBottom.ui_frame, withoutBottom.ui_frame, 'bottom inset ignored');
    assertDeepEqual(withBottom.ui_frame, { x: 0, y: 59, w: 430, h: 873 }, 'portrait frame');
    assertEqual(withBottom.ui_frame.y + withBottom.ui_frame.h, 932,
        'frame reaches the canvas bottom');

    // The reclaimed space goes to the world and the HUD bar on the game screen.
    withBottom.screen_name = 'game';
    withBottom.compute_ui_layout();
    const F = withBottom.ui_frame, hud = withBottom.hudLayout;
    assertEqual(withBottom.uiLayout.worldH, F.h - hud.barH,
        'world grows into the reclaimed space');
    assertEqual(hud.botY + hud.barH, F.h, 'HUD bar bottom == frame bottom == canvas bottom');
    const rects = L.chrome_rects(withBottom.viewW, withBottom.viewH, F, hud.botY, hud.barH);
    assertDeepEqual(rects.map((x) => x.role).sort(), ['bar', 'top'], 'no bottom strip');
    assertEqual(rects.find((x) => x.role === 'bar').h, hud.barH, 'bar exactly barH tall');

    // Landscape: sides kept, bottom reclaimed -> full canvas height.
    const land = make_renderer(932, 430, { top: 0, right: 47, bottom: 21, left: 47 });
    assertDeepEqual(land.ui_frame, { x: 47, y: 0, w: 838, h: 430 }, 'landscape frame');
});

test('safe-area: zoom and UI scale come from the frame, not the canvas', () => {
    const full = make_renderer(1200, 900, { top: 0, right: 0, bottom: 0, left: 0 });
    const inset = make_renderer(1200, 900, { top: 50, right: 100, bottom: 50, left: 100 });
    assertDeepEqual(inset.ui_frame, { x: 100, y: 50, w: 1000, h: 850 },
        'frame 1000x850 (bottom inset reclaimed)');
    assertEqual(full.zoom, 2, 'zero insets: zoom from the full canvas');
    assertEqual(inset.zoom, 1, 'insets: zoom from the frame');
    assertEqual(full.uiLayout.scale, 2, 'zero insets: UI scale from the full canvas');
    assertEqual(inset.uiLayout.scale, 1, 'insets: UI scale from the frame');
    const same = make_renderer(1000, 850, { top: 0, right: 0, bottom: 0, left: 0 });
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
    assertTrue(!('topBarH' in r.uiLayout) && !('bottomBarH' in r.uiLayout),
        'dead topBarH/bottomBarH fields are gone (removed after review)');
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
    assertEqual(F.y + F.h, 932, 'frame reaches the canvas bottom (bottom reclaimed)');
    assertEqual(hud.botY + hud.barH, F.h,
        'HUD bar sits at the frame bottom == the canvas bottom (bottom reclaimed)');
    assertTrue(L2.worldY + L2.worldH <= F.y + F.h, 'world stops above the HUD bar, inside the frame');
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
    assertEqual(r.ui_frame.h, 430, 'landscape: bottom inset reclaimed, frame keeps the full height');
    assertEqual(r.visible_world_w(), L2.worldW / r.boardZoom, 'visible width from the frame');
    assertEqual(r.visible_world_h(), L2.worldH / r.boardZoom, 'visible height from the frame');
    const wx = 123.5, wy = 45.25;
    const sx = L2.worldX + (wx - r.camera.x) * r.boardZoom;
    const sy = L2.worldY + (wy - r.camera.y) * r.boardZoom;
    const back = r.screen_to_world(sx, sy);
    assertTrue(Math.abs(back.x - wx) < 1e-9 && Math.abs(back.y - wy) < 1e-9,
        'screen_to_world inverts the world->screen mapping: ' + JSON.stringify(back));
    const strip = r.screen_to_world(L2.worldX - 1, L2.worldY + 10);
    assertTrue(strip.x < r.camera.x, 'touches in the side strip fall outside the world');
});

test('safe-area: resize recomputes when only the insets change', () => {
    const r = make_renderer(430, 932, { top: 59, right: 0, bottom: 34, left: 0 });
    const before = JSON.stringify(r.ui_frame);
    r.read_insets = function() { return { top: 0, right: 47, bottom: 21, left: 47 }; };
    r.resize();
    assertTrue(JSON.stringify(r.ui_frame) !== before, 'frame updated: ' + JSON.stringify(r.ui_frame));
    assertDeepEqual(r.ui_frame, { x: 47, y: 0, w: 336, h: 932 },
        'new frame from the new insets (bottom reclaimed)');
    assertEqual(r.viewW, 430, 'canvas box unchanged');
    assertEqual(r.viewH, 932, 'canvas box unchanged');
});

test('safe-area: chrome rects with zero insets are exactly the legacy bar', () => {
    const rects = L.chrome_rects(544, 384, { x: 0, y: 0, w: 544, h: 384 }, 284, 100);
    assertEqual(rects.length, 1, 'only the bar, no strips');
    assertDeepEqual({ x: rects[0].x, y: rects[0].y, w: rects[0].w, h: rects[0].h },
        { x: 0, y: 284, w: 544, h: 100 }, 'legacy bar rect');
});

test('safe-area: chrome rects cover the strips and stay inside the canvas', () => {
    // Through the PRODUCTION path (make_renderer -> resize -> reclaim_bottom),
    // so the bottom inset is already reclaimed: no bottom strip, the bar is
    // exactly barH tall and the frame reaches the canvas bottom.
    const r = make_renderer(430, 932, { top: 59, right: 0, bottom: 34, left: 0 });
    r.screen_name = 'game';
    r.compute_ui_layout();
    const F = r.ui_frame, hud = r.hudLayout;
    const rects = L.chrome_rects(r.viewW, r.viewH, F, hud.botY, hud.barH);
    assertDeepEqual(rects.map((x) => x.role).sort(), ['bar', 'top'], 'portrait: bar + top strip only');
    const bar = rects.find((x) => x.role === 'bar');
    assertEqual(bar.h, hud.barH, 'bar is exactly barH tall (no home-indicator strip anymore)');
    assertEqual(F.y + F.h, r.viewH, 'frame reaches the canvas bottom');
    assertEqual(bar.y + bar.h + F.y, r.viewH, 'bar reaches the canvas bottom');
    const top = rects.find((x) => x.role === 'top');
    assertDeepEqual({ x: top.x, y: top.y, w: top.w, h: top.h },
        { x: 0, y: -59, w: 430, h: 59 }, 'top strip above the frame');
    rects.forEach((x) => {
        assertTrue(x.x + F.x >= 0 && x.y + F.y >= 0 &&
            x.x + F.x + x.w <= r.viewW && x.y + F.y + x.h <= r.viewH,
            x.role + ' rect inside the canvas: ' + JSON.stringify(x));
    });

    const r2 = make_renderer(932, 430, { top: 0, right: 47, bottom: 21, left: 47 });
    r2.screen_name = 'game';
    r2.compute_ui_layout();
    const LF = r2.ui_frame, lhud = r2.hudLayout;
    const lrects = L.chrome_rects(r2.viewW, r2.viewH, LF, lhud.botY, lhud.barH);
    assertDeepEqual(lrects.map((x) => x.role).sort(), ['bar', 'left', 'right'], 'landscape strips');
    assertEqual(lrects.find((x) => x.role === 'left').w, 47, 'left strip width');
    assertEqual(lrects.find((x) => x.role === 'right').w, 47, 'right strip width');
    assertEqual(lrects.find((x) => x.role === 'bar').h, lhud.barH,
        'bar exactly barH tall (bottom reclaimed)');
    assertEqual(LF.y + LF.h, r2.viewH, 'landscape frame reaches the canvas bottom');
    lrects.forEach((x) => {
        assertTrue(x.x + LF.x >= 0 && x.y + LF.y >= 0 &&
            x.x + LF.x + x.w <= r2.viewW && x.y + LF.y + x.h <= r2.viewH,
            x.role + ' rect inside the canvas: ' + JSON.stringify(x));
    });
    assertEqual(lhud.botY, LF.h - lhud.barH, 'world region ends at the bar top');
});

test('safe-area: chrome rects stay sane on a degenerate frame (insets >= canvas)', () => {
    // No real device produces this, but the clamp must hold: no negative
    // sizes, nothing painted outside the canvas.
    const cw = 100, chh = 100;
    const F = L.inset_frame(cw, chh, { top: 80, right: 80, bottom: 80, left: 80 });
    const rects = L.chrome_rects(cw, chh, F, -101, 102);   // botY/barH from AGLayout.game(1,1,...)
    assertTrue(rects.length >= 1, 'at least the bar survives');
    rects.forEach((r) => {
        assertTrue(r.w > 0 && r.h > 0, r.role + ' has positive size: ' + JSON.stringify(r));
        assertTrue(r.x + F.x >= 0 && r.y + F.y >= 0 &&
            r.x + F.x + r.w <= cw && r.y + F.y + r.h <= chh,
            r.role + ' clamped inside the canvas: ' + JSON.stringify(r));
    });
});

test('safe-area: draw_ui_framed wraps ui_draw in the frame translate (the choke point)', () => {
    // The single transform point every ui_draw path goes through — pinned
    // directly, with a logging ctx (the recording ctx does not log translate).
    const calls = [];
    const ctx = {
        save: function() { calls.push(['save']); },
        restore: function() { calls.push(['restore']); },
        translate: function(x, y) { calls.push(['translate', x, y]); }
    };
    const r = { ctx: ctx, ui_frame: { x: 47, y: 59, w: 26, h: 21 },
        ui_draw: function() { calls.push(['ui']); } };
    R.draw_ui_framed.call(r, 0);
    assertDeepEqual(calls, [['save'], ['translate', 47, 59], ['ui'], ['restore']],
        'save -> translate(frame origin) -> ui_draw -> restore');
    // Zero origin: no transform calls at all (zero-inset identity).
    const calls2 = [];
    const r2 = { ctx: {
        save: function() { calls2.push(['save']); },
        restore: function() { calls2.push(['restore']); },
        translate: function(x, y) { calls2.push(['translate', x, y]); }
    }, ui_frame: { x: 0, y: 0, w: 100, h: 100 }, ui_draw: function() { calls2.push(['ui']); } };
    R.draw_ui_framed.call(r2, 0);
    assertDeepEqual(calls2, [['ui']], 'zero origin -> ui_draw only, no save/translate/restore');
    // No ui_draw: no-op, no crash (callers guard, but the choke point is safe).
    R.draw_ui_framed.call({ ctx: ctx, ui_frame: { x: 1, y: 1, w: 1, h: 1 } }, 0);
    assertTrue(true, 'no ui_draw -> no crash');
});

test('safe-area: every screen keeps its controls inside the safe frame (real scale + real metrics)', () => {
    // Several device configurations; the UI scale comes from the renderer's
    // REAL touch curve and all text measurement from the REAL renderer — no
    // mirrored font metrics, no hardcoded scale (found in review).
    const configs = [
        { w: 430, h: 932, insets: { top: 59, right: 0, bottom: 34, left: 0 }, tag: 'iPhone portrait' },
        { w: 320, h: 568, insets: { top: 20, right: 0, bottom: 0, left: 0 }, tag: 'small phone' },
        { w: 932, h: 430, insets: { top: 0, right: 47, bottom: 21, left: 47 }, tag: 'iPhone landscape' },
        { w: 768, h: 1024, insets: { top: 24, right: 0, bottom: 20, left: 0 }, tag: 'iPad portrait' }
    ];
    const INTRO_TEXTS = { footer: 'Hommage non officiel au jeu Ange gardien de Prizee',
        version: 'beta build v42' };
    configs.forEach(function(cfg) {
        const r = make_renderer(cfg.w, cfg.h, cfg.insets, { touch: true });
        const F = r.ui_frame, fw = F.w, fh = F.h;
        const scale = r.uiLayout.scale;                 // the real touch-curve scale
        const measure = measure_from(r);                // the real text measurement
        const textScale = Math.max(1, Math.round(scale));
        const wrap = wrap_from(r, textScale);
        const lineH = r.text_line_height(textScale);
        const tag = cfg.tag + ' (' + cfg.w + 'x' + cfg.h + ', scale ' + scale + ')';
        function inside(rect, what) {
            assertTrue(!!rect, tag + ': ' + what + ' exists');
            assertTrue(rect.x >= 0 && rect.x + rect.w <= fw && rect.y >= 0 && rect.y + rect.h <= fh,
                tag + ': ' + what + ' inside the frame ' + JSON.stringify(rect) + ' in ' + fw + 'x' + fh);
        }
        function inside_x(rect, what) {
            assertTrue(rect.x >= 0 && rect.x + rect.w <= fw,
                tag + ': ' + what + ' inside the frame horizontally ' + JSON.stringify(rect));
        }
        function viewport_inside(layout, what) {
            assertTrue(layout.viewportTop >= 0 && layout.viewportTop + layout.viewportH <= fh,
                tag + ': ' + what + ' scroll viewport inside the frame vertically');
        }

        const lv = L.levels(fw, fh, scale, 18, level_text_from(r, scale));
        inside(lv.settings, 'levels: settings button');
        inside(lv.shop, 'levels: shop button');
        viewport_inside(lv, 'levels');
        lv.cells.forEach(function(c, i) { inside_x(c, 'levels: cell ' + i); });

        const shop = L.shop(fw, fh, scale, E.BUYABLES, '', wrap, lineH);
        inside(shop.back, 'shop: back button');
        viewport_inside(shop, 'shop');
        shop.rows.forEach(function(row, i) {
            inside_x({ x: row.buttonX, y: 0, w: row.buttonW, h: row.buttonH }, 'shop: buy button ' + i);
        });

        const st = L.settings(fw, fh, scale);
        inside(st.back, 'settings: back button');
        viewport_inside(st, 'settings');
        st.rows.forEach(function(row, i) { inside_x(row.rect, 'settings: row ' + i); });
        inside_x(st.rules, 'settings: guide button');
        inside_x(st.reset, 'settings: reset button');

        const geo = L.modal(fw, fh, scale, {
            title: ['Niveau 3', 'réussi !'], stars: 2,
            text: 'Pièces +5 — temps +10 — niveau +20',
            buttons: [{ label: 'Suivant' }, { label: 'Niveaux' }]
        }, wrap, lineH);
        assertTrue(geo.x >= 0 && geo.x + geo.w <= fw && geo.y >= 0 && geo.y + geo.h <= fh,
            tag + ': modal panel inside the frame');
        geo.buttons.forEach(function(b, i) { inside(b, 'modal: button ' + i); });

        const page = E.AGGuide.pages('general')[0];
        const g = L.guide(fw, fh, scale, {
            title: E.AGGuide.TITLE, subtitle: page.title, text: page.text,
            titleLineH: r.text_line_height(Math.max(1, Math.floor(scale * 2)), true),
            subtitleLineH: r.text_line_height(textScale, true),
            pageLabel: '1 / 8', buttons: [{}, {}],
            preview: page.scene ? { worldW: page.scene.w * E.CELL, worldH: page.scene.h * E.CELL } : null
        }, wrap, lineH);
        assertTrue(g.x >= 0 && g.x + g.w <= fw && g.y >= 0 && g.y + g.h <= fh,
            tag + ': guide panel inside the frame');
        g.buttons.forEach(function(b, i) { inside(b, 'guide: button ' + i); });

        // Title screen through AGIntroLayout.intro_screen_frame — the frame shift
        // itself is pinned here, with the renderer's REAL intro metrics.
        const metrics = r.intro_ui_metrics();          // canvas space, real transform
        const intro = IL.intro_screen_frame(F, scale, metrics, INTRO_TEXTS, measure);
        inside(intro.button, 'intro: Jouer button');
        // The emblem stays inside the frame horizontally (centered on cx).
        assertTrue(intro.title.cx - intro.title.w / 2 >= -1e-6 &&
            intro.title.cx + intro.title.w / 2 <= fw + 1e-6,
            tag + ': intro title emblem inside the frame');
        assertTrue(intro.footer.y + intro.footer.lines.length * intro.footer.lineH <= fh,
            tag + ': intro disclaimer inside the frame (bottom reclaimed)');

        r.screen_name = 'game';
        r.compute_ui_layout();
        const hud = r.hudLayout;
        hud.tools.forEach(function(t, i) { inside(t, 'hud: tool ' + i); });
        inside(hud.timer, 'hud: timer');
        inside(hud.launch, 'hud: launch button');
        inside(hud.levels, 'hud: levels button');
        assertEqual(hud.botY + hud.barH, fh, tag + ': hud bar bottom == frame bottom');
    });
});

test('safe-area: level score and wallet stay complete and inside the header with real font metrics', () => {
    const r = Object.create(R.Renderer.prototype);
    const configs = [
        { w: 320, h: 568, scale: 1 }, { w: 390, h: 844, scale: 1.5 },
        { w: 240, h: 320, scale: 2 }, { w: 200, h: 220, scale: 2 },
        { w: 844, h: 390, scale: 2 }, { w: 844, h: 250, scale: 2 },
        { w: 320, h: 150, scale: 1 }, { w: 320, h: 100, scale: 1 },
        { w: 1920, h: 1080, scale: 2 }
    ];
    const values = [0, 1000000, 99999999, 999999999];
    configs.forEach(function(cfg) {
        values.forEach(function(value) {
            const tag = cfg.w + 'x' + cfg.h + '@' + cfg.scale + ', value ' + value;
            const layout = L.levels(cfg.w, cfg.h, cfg.scale, 18,
                level_text_from(r, cfg.scale, value, value));
            const lines = layout.header.score.lines;
            const texts = lines.map(line => line.kind === 'group' ? [line.text, line.walletText] : [line.text]);
            assertTrue(texts.some(parts => parts.includes('Score : ' + value)), tag + ': full score preserved');
            assertTrue(texts.some(parts => parts.includes('Pièces : ' + value)), tag + ': full wallet preserved');
            if (value === 0) { assertEqual(lines.length, 1, tag + ': ordinary values keep one line'); }
            const rects = [];
            lines.forEach(function(line) {
                const h = r.text_line_height(line.scale, false);
                if (line.kind === 'score') {
                    const width = r.text_width(line.text, line.scale, false);
                    rects.push({ x: Math.round(cfg.w / 2 - width / 2), y: line.textY, w: width, h: h });
                    return;
                }
                const walletText = line.kind === 'group' ? line.walletText : line.text;
                const walletW = r.text_width(walletText, line.scale, false);
                const scoreW = line.kind === 'group' ? r.text_width(line.text, line.scale, false) : 0;
                const groupW = scoreW + (line.kind === 'group' ? line.gap : 0) +
                    line.coinSize + line.coinGap + walletW;
                const x = Math.round((cfg.w - groupW) / 2);
                let coinX = x;
                if (line.kind === 'group') {
                    rects.push({ x: x, y: line.textY, w: scoreW, h: h });
                    coinX += scoreW + line.gap;
                }
                rects.push({ x: coinX, y: line.y, w: line.coinSize, h: line.coinSize });
                rects.push({ x: coinX + line.coinSize + line.coinGap, y: line.textY, w: walletW, h: h });
            });
            rects.forEach(function(rect, i) {
                assertTrue(rect.x >= 0 && rect.x + rect.w <= cfg.w,
                    tag + ': horizontal bounds ' + JSON.stringify(rect));
                assertTrue(rect.y >= 0 && rect.y + rect.h <= layout.viewportTop,
                    tag + ': header bounds ' + JSON.stringify(rect) + ', header ' + layout.viewportTop);
                for (let j = i + 1; j < rects.length; j++) {
                    const other = rects[j];
                    const overlapW = Math.max(0, Math.min(rect.x + rect.w, other.x + other.w) - Math.max(rect.x, other.x));
                    const overlapH = Math.max(0, Math.min(rect.y + rect.h, other.y + other.h) - Math.max(rect.y, other.y));
                    assertEqual(overlapW * overlapH, 0, tag + ': score block overlap');
                }
            });
        });
    });
});
