
const renderSrc = ['src/core/levels.mjs', 'src/core/engine.mjs', 'src/ui/layout.mjs', 'src/ui/gestures.mjs',
    'src/ui/guide.mjs',
    'src/render/animations.mjs', 'src/render/grass.mjs', 'src/core/autotile.mjs',
    'src/render/themes.mjs',
    'src/render/clip-state.mjs', 'src/render/renderer.mjs', 'src/render/camera.mjs', 'src/render/sprites.mjs',
    'src/generated/font-metrics-data.mjs',
    'src/render/text.mjs', 'src/render/particles.mjs', 'src/render/effects.mjs',
    'src/render/toudou.mjs', 'src/render/butterfly.mjs', 'src/render/background.mjs',
    'src/render/seasonal-button-cache.mjs', 'src/render/ui.mjs', 'src/ui/frame.mjs']
    .map(f => mjsToClassic(read_src(f))).join('\n');
const R = new Function(renderSrc + '\n;return { Renderer: Renderer, track_clip_context: track_clip_context, anim_duration: anim_duration, ANIMS: ANIMS,'
    + ' make_rng: make_rng, bake_wood_texture: bake_wood_texture, WOOD_TEXTURE_PALETTE: WOOD_TEXTURE_PALETTE, bake_pond_water: bake_pond_water,'
    + ' UI_CORNER_R: UI_CORNER_R, fill_soft_rect: fill_soft_rect, fill_soft_ring: fill_soft_ring,'
    + ' gen_glitter_column: gen_glitter_column, gen_ambient_glints: gen_ambient_glints,'
    + ' menu_view_geometry: menu_view_geometry,'
    + ' water_glint_level: water_glint_level, W_GLINT_STEPS: W_GLINT_STEPS,'
    + ' bush_shake_dx: bush_shake_dx, BUSH_SHAKE_MS: BUSH_SHAKE_MS,'
    + ' plunge_pos: plunge_pos, PLUNGE_HOP_MS: PLUNGE_HOP_MS,'
    + ' PLUNGE_SINK_MS: PLUNGE_SINK_MS, PLUNGE_BEAT_MS: PLUNGE_BEAT_MS,'
    + ' W_BASE: W_BASE, RENDER_W: RENDER_W, RENDER_H: RENDER_H, MENU_BG_BLEED: MENU_BG_BLEED,'
    + ' MENU_SWAY_FRAC: MENU_SWAY_FRAC,'
    + ' BUSH_SPRITES: BUSH_SPRITES, bush_sprite_index: bush_sprite_index,'
    + ' DIR_NAMES: DIR_NAMES, CELL_WALL: CELL_WALL, CELL_WALL_DOWN: CELL_WALL_DOWN,'
    + ' FONT_GH: FONT_GH, FONT_GW: FONT_GW, FONT_INDEX: FONT_INDEX,'
    + ' TEXT_SHADOW_SMALL: TEXT_SHADOW_SMALL, TEXT_SHADOW_BIG: TEXT_SHADOW_BIG,'
    + ' text_shadow_style: text_shadow_style };')();

function fake_canvas() {
    return { width: 0, height: 0, getContext: function() { return {}; } };
}

test('render: text shadow style is unified per font', () => {
    assertDeepEqual(R.TEXT_SHADOW_SMALL, { color: '#000000', blur: 1, opacity: 0.5, offset: 1 },
        'small font shadow: black, blur 1, opacity 0.5, offset 1');
    assertDeepEqual(R.TEXT_SHADOW_BIG, { color: '#000000', blur: 2, opacity: 0.5, offset: 2 },
        'big font shadow: black, blur 2, opacity 0.5, offset 2');
    assertEqual(R.text_shadow_style(false), R.TEXT_SHADOW_SMALL, 'small font style');
    assertEqual(R.text_shadow_style(true), R.TEXT_SHADOW_BIG, 'big font style');
    assertEqual(R.text_shadow_style(undefined), R.TEXT_SHADOW_SMALL, 'undefined -> small');
});

test('render: FONT_INDEX gives O(1) charset lookup with ? fallback', () => {
    assertEqual(R.FONT_INDEX['A'], 0, 'A is first');
    assertEqual(R.FONT_INDEX['?'] !== undefined, true, '? has an index');
    assertEqual(R.FONT_INDEX['\u0001'], undefined, 'unknown char -> undefined (caller falls back)');
});

test('render: text_line_height uses the unified shadow offset per font (flat, unscaled)', () => {
    const r = new R.Renderer(fake_canvas());
    // small font: gh=8, shadow offset=1 (flat: the shadow style does not
    // scale with the glyphs — deliberate look)
    assertEqual(r.text_line_height(1, false), 8 * 1 + 1, 'small scale 1');
    assertEqual(r.text_line_height(2, false), 8 * 2 + 1, 'small scale 2');
    assertEqual(r.text_line_height(3, false), 8 * 3 + 1, 'small scale 3');
    // big font: gh=14, shadow offset=2
    assertEqual(r.text_line_height(1, true), 14 * 1 + 2, 'big scale 1');
    assertEqual(r.text_line_height(2, true), 14 * 2 + 2, 'big scale 2');
});

test('render: text shadow offset and blur stay flat per font at scale 2', () => {
    // Regression pin: the shadow style is flat (small 1px offset + 1px blur,
    // big 2px + 2px) and does NOT scale with the glyphs — at scale 2 the
    // shadow sits one caller px from the text, finer than the glyph grid.
    const offscreen = [];
    const origCreateElement = document.createElement;
    document.createElement = function(tag) {
        const calls = [];
        const offCtx = {
            filter: 'none', globalAlpha: 1, imageSmoothingEnabled: true,
            drawImage: function() {
                calls.push({ args: Array.prototype.slice.call(arguments), filter: this.filter });
            }
        };
        offscreen.push({ calls: calls, ctx: offCtx });
        return { width: 0, height: 0, getContext: function() { return offCtx; } };
    };
    try {
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() {
            return { filter: 'none', globalAlpha: 1, imageSmoothingEnabled: true,
                drawImage: function() {} };
        } });
        r.font_tint = function() { return { width: 96, height: 48 }; };
        // Small font at scale 2: shadow pass then main pass, one glyph each.
        r.draw_text_left_sh(0, 0, 'A', '#fff', 2, false);
        const small = offscreen[0].calls;
        assertEqual(small.length, 2, 'small: shadow glyph + main glyph');
        assertEqual(small[0].filter, 'blur(1px)', 'small: flat 1px blur at scale 2');
        assertEqual(small[1].filter, 'none', 'small: main pass unfiltered');
        // Shadow glyph dx (arg 5) sits pad+off, main glyph dx sits pad:
        // the difference is the flat offset, not offset * scale.
        assertEqual(small[0].args[5] - small[1].args[5], 1, 'small: flat 1px offset at scale 2');
        // Big font at scale 2: flat 2px offset + 2px blur.
        r.draw_text_left_sh(0, 0, 'A', '#fff', 2, true);
        const big = offscreen[1].calls;
        assertEqual(big.length, 2, 'big: shadow glyph + main glyph');
        assertEqual(big[0].filter, 'blur(2px)', 'big: flat 2px blur at scale 2');
        assertEqual(big[0].args[5] - big[1].args[5], 2, 'big: flat 2px offset at scale 2');
    } finally {
        document.createElement = origCreateElement;
    }
});

test('render: draw_text_sh blits a single pre-rendered canvas (no per-glyph drawImage, no ctx.filter)', () => {
    const mainCalls = [];
    const mainCtx = {
        filter: 'none', globalAlpha: 1, imageSmoothingEnabled: true,
        drawImage: function() { mainCalls.push(['drawImage'].concat(Array.prototype.slice.call(arguments))); },
    };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
    // Stub font_tint so text_canvas can render without a real atlas.
    const fakeSheet = { width: 96, height: 48 };
    r.font_tint = function() { return fakeSheet; };
    // Stub document.createElement for the offscreen canvas.
    const offscreenContexts = [];
    const origCreateElement = document.createElement;
    document.createElement = function(tag) {
        const offCalls = [];
        const offCtx = {
            filter: 'none', globalAlpha: 1, imageSmoothingEnabled: true,
            drawImage: function() { offCalls.push(['drawImage'].concat(Array.prototype.slice.call(arguments))); },
        };
        offscreenContexts.push({ calls: offCalls, ctx: offCtx });
        return { width: 0, height: 0, getContext: function() { return offCtx; } };
    };
    try {
        r.draw_text_sh(100, 50, 'AB', '#fff', 1, false);
        // Main context: exactly ONE drawImage (the cached canvas blit), no filter set.
        assertEqual(mainCalls.length, 1, 'one drawImage on main ctx');
        assertEqual(mainCalls[0][0], 'drawImage', 'it is a drawImage');
        assertEqual(mainCtx.filter, 'none', 'no filter leaked onto main ctx');
        // Offscreen: shadow glyphs (2) + main glyphs (2) = 4 drawImage calls,
        // with the blur filter set once for the shadow pass.
        assertEqual(offscreenContexts.length, 1, 'one offscreen canvas created');
        const off = offscreenContexts[0];
        assertEqual(off.calls.length, 4, 'shadow(2) + main(2) glyph draws offscreen');
        // Second call with same params: cache hit, no new offscreen canvas.
        r.draw_text_sh(100, 50, 'AB', '#fff', 1, false);
        assertEqual(offscreenContexts.length, 1, 'cache hit: no second offscreen canvas');
        assertEqual(mainCalls.length, 2, 'second blit on main ctx');
        // Different text -> cache miss -> new offscreen canvas.
        r.draw_text_sh(100, 50, 'CD', '#fff', 1, false);
        assertEqual(offscreenContexts.length, 2, 'different text: new offscreen canvas');
    } finally {
        document.createElement = origCreateElement;
    }
});

test('render: draw_text_left (no shadow) also caches and blits once', () => {
    const mainCalls = [];
    const mainCtx = {
        filter: 'none', globalAlpha: 1, imageSmoothingEnabled: true,
        drawImage: function() { mainCalls.push(['drawImage'].concat(Array.prototype.slice.call(arguments))); },
    };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
    r.font_tint = function() { return { width: 96, height: 48 }; };
    const offscreenContexts = [];
    const origCreateElement = document.createElement;
    document.createElement = function(tag) {
        const offCalls = [];
        const offCtx = {
            filter: 'none', globalAlpha: 1, imageSmoothingEnabled: true,
            drawImage: function() { offCalls.push(['drawImage'].concat(Array.prototype.slice.call(arguments))); },
        };
        offscreenContexts.push({ calls: offCalls, ctx: offCtx });
        return { width: 0, height: 0, getContext: function() { return offCtx; } };
    };
    try {
        r.draw_text_left(10, 20, 'Hi', '#fff', 2, false);
        assertEqual(mainCalls.length, 1, 'one blit on main ctx');
        assertEqual(offscreenContexts.length, 1, 'one offscreen canvas');
        // No shadow -> only main glyphs (2), no filter set offscreen.
        assertEqual(offscreenContexts[0].calls.length, 2, 'two glyph draws, no shadow pass');
        assertEqual(offscreenContexts[0].ctx.filter, 'none', 'filter never touched offscreen');
        // Cache hit on repeat.
        r.draw_text_left(10, 20, 'Hi', '#fff', 2, false);
        assertEqual(offscreenContexts.length, 1, 'cache hit');
        assertEqual(mainCalls.length, 2, 'second blit');
    } finally {
        document.createElement = origCreateElement;
    }
});

function wood_raster(seed, w, h) {
    w = w || 76; h = h || 56;
    const calls = [], pixels = new Array(w * h).fill('');
    const c = { fillStyle: '', fillRect: function(x, y, ww, hh) {
        const col = this.fillStyle;
        calls.push([x, y, ww, hh, col]);
        for (let yy = y; yy < y + hh; yy++) {
            for (let xx = x; xx < x + ww; xx++) {
                if (xx >= 0 && xx < w && yy >= 0 && yy < h) { pixels[yy * w + xx] = col; }
            }
        }
    }, clearRect: function(x, y, ww, hh) {
        calls.push([x, y, ww, hh, 'clear']);
        for (let yy = y; yy < y + hh; yy++) {
            for (let xx = x; xx < x + ww; xx++) {
                if (xx >= 0 && xx < w && yy >= 0 && yy < h) { pixels[yy * w + xx] = ''; }
            }
        }
    } };
    R.bake_wood_texture(c, R.make_rng(seed), w, h);
    return { calls: calls, pixels: pixels, w: w, h: h };
}

// Recording fake ctx for silhouette assertions: every fill/clear/stroke is
// recorded, and coverage() computes per-style per-pixel paint counts so
// tests can assert the actual painted result (corners untouched, translucent
// overlays painted exactly once) instead of only call coordinates.
function raster_ctx(w, h) {
    const calls = [];
    const c = { fillStyle: '', strokeStyle: '', lineWidth: 1,
        fillRect: function(x, y, ww, hh) { calls.push(['fill', x, y, ww, hh, this.fillStyle]); },
        clearRect: function(x, y, ww, hh) { calls.push(['clear', x, y, ww, hh]); },
        strokeRect: function(x, y, ww, hh) { calls.push(['stroke', x, y, ww, hh, this.lineWidth]); },
        drawImage: function() {} };
    return { ctx: c, calls: calls, w: w, h: h };
}
function coverage(rc, style) {
    const cov = new Array(rc.w * rc.h).fill(0);
    rc.calls.forEach(call => {
        if (call[0] !== 'fill' || (style !== null && call[5] !== style)) { return; }
        for (let yy = Math.max(0, call[2]); yy < Math.min(rc.h, call[2] + call[4]); yy++) {
            for (let xx = Math.max(0, call[1]); xx < Math.min(rc.w, call[1] + call[3]); xx++) {
                cov[yy * rc.w + xx]++;
            }
        }
    });
    return cov;
}

test('render: procedural menu wood is deterministic, seeded and framed', () => {
    const a = wood_raster(1), a2 = wood_raster(1), b = wood_raster(2);
    assertDeepEqual(a.calls, a2.calls, 'same seed -> identical bake calls');
    assertTrue(JSON.stringify(a.calls) !== JSON.stringify(b.calls), 'different seed -> different grain');
    function at(r, x, y) { return r.pixels[y * r.w + x]; }
    // Softened corners (UI_CORNER_R = 1): the four corner texels stay
    // unpainted, and each outer edge runs right up to the notch.
    assertEqual(at(a, 0, 0), '', 'corner texel unpainted (softened corner)');
    assertEqual(at(a, 75, 0), '', 'top-right corner texel unpainted');
    assertEqual(at(a, 0, 55), '', 'bottom-left corner texel unpainted');
    assertEqual(at(a, 75, 55), '', 'far corner texel unpainted');
    assertEqual(at(a, 1, 0), R.WOOD_TEXTURE_PALETTE.outer, 'top edge starts one texel in');
    assertEqual(at(a, 0, 1), R.WOOD_TEXTURE_PALETTE.outer, 'left edge starts one texel in');
    assertEqual(at(a, 74, 55), R.WOOD_TEXTURE_PALETTE.outer, 'bottom edge runs up to the notch');
    assertEqual(at(a, 75, 54), R.WOOD_TEXTURE_PALETTE.outer, 'right edge runs up to the notch');
    assertEqual(at(a, 1, 1), R.WOOD_TEXTURE_PALETTE.frame, 'inner frame corner');
    assertEqual(at(a, 74, 54), R.WOOD_TEXTURE_PALETTE.frame, 'far inner frame corner');
    assertEqual(at(a, 3, 2), R.WOOD_TEXTURE_PALETTE.hi, 'top-lit inner bevel');
    const colors = {};
    for (let y = 2; y < 54; y++) {
        for (let x = 2; x < 74; x++) { colors[at(a, x, y)] = true; }
    }
    assertTrue(Object.keys(colors).length >= 4, 'grain uses several dedicated wood tones');
});

test('render: procedural wood stays inside wide boutique cards', () => {
    const calls = [];
    const c = { fillStyle: '', fillRect: function(x, y, w, h) { calls.push([x, y, w, h]); },
        clearRect: function(x, y, w, h) { calls.push([x, y, w, h]); } };
    R.bake_wood_texture(c, R.make_rng(100), 496, 46);
    assertDeepEqual(calls[0], [2, 2, 492, 42], 'card face starts inside the frame');
    assertTrue(calls.length > 100, 'wide card receives grain and speckle');
    assertTrue(calls.every(function(call) {
        return call[0] >= 0 && call[1] >= 0 && call[0] + call[2] <= 496 && call[1] + call[3] <= 46;
    }), 'every mark stays inside the 496x46 card');
});

test('render: wood bake corners stay transparent on tiny textures', () => {
    // Sizes reachable through the wood path (a >= 16x12 frame-px button at
    // scale >= 2 bakes <= 8x6 virtual texels): grain/speckle/knot ranges go
    // negative there and can paint the corners before the notch — the final
    // clearRect must win on every seed.
    [[5, 4], [6, 6], [8, 6], [3, 3], [4, 5], [7, 7]].forEach(dim => {
        for (let seed = 1; seed <= 6; seed++) {
            const r = wood_raster(seed, dim[0], dim[1]);
            const at = (x, y) => r.pixels[y * r.w + x];
            assertEqual(at(0, 0), '', dim + ' seed ' + seed + ': TL corner transparent');
            assertEqual(at(r.w - 1, 0), '', dim + ' seed ' + seed + ': TR corner transparent');
            assertEqual(at(0, r.h - 1), '', dim + ' seed ' + seed + ': BL corner transparent');
            assertEqual(at(r.w - 1, r.h - 1), '', dim + ' seed ' + seed + ': BR corner transparent');
        }
    });
    // Fallback sizes (w or h <= 2 * UI_CORNER_R) never clear — square corners.
    [[2, 2], [1, 5], [5, 2]].forEach(dim => {
        const r = wood_raster(1, dim[0], dim[1]);
        assertTrue(r.calls.every(call => call[4] !== 'clear'),
            dim + ': fallback bake never clears corners');
    });
});

test('render: wood buttons blit their seeded procedural canvas without a sprite atlas', () => {
    const draws = [], seeds = [], fills = [];
    const texture = { width: 76, height: 56 };
    const ctx = {
        drawImage: function() { draws.push(Array.prototype.slice.call(arguments)); },
        fillRect: function() { fills.push(Array.prototype.slice.call(arguments)); },
        strokeRect: function() {}
    };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r.atlas = null;
    r.frames = {};
    r.wood_texture = function(w, h, seed) { seeds.push([w, h, seed]); return texture; };
    r.draw_button({ x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 7 });
    assertDeepEqual(seeds, [[76, 56, 7]], 'level seed reaches the texture cache');
    assertEqual(draws.length, 1, 'one cached-canvas blit');
    // Scale 1 (544x384 fallback frame): the virtual grid is the frame grid,
    // so the dest rect is the button rect with an explicit dest size.
    assertDeepEqual(draws[0], [texture, 24, 140, 76, 56], 'texture blitted at the button origin');
    assertEqual(fills.length, 0, 'no sprite fallback or cream face');
});

test('render: draw_button danger tints the face red with a cream label', () => {
    const fills = [], texts = [];
    const ctx = { fillStyle: '',
        fillRect: function() { fills.push([ctx.fillStyle].concat(Array.prototype.slice.call(arguments))); },
        strokeRect: function() {} };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r.atlas = null; r.frames = {};
    r.draw_text_left = function(x, y, text, color) { texts.push([text, color]); };
    r.draw_button({ x: 10, y: 20, w: 120, h: 36, label: 'Réinitialiser', danger: true });
    assertEqual(fills[0][0], '#5b4636', 'brown border first');
    // The softened border is three disjoint rects, so the face is fills[3].
    assertEqual(fills[3][0], '#b03e3e', 'danger face is red-tinted');
    assertDeepEqual(texts[0], ['Réinitialiser', '#fff6e2'], 'cream label on the red face');
    // Hover brightens the red.
    fills.length = 0;
    r.draw_button({ x: 10, y: 20, w: 120, h: 36, label: 'Réinitialiser', danger: true, hover: true });
    assertEqual(fills[3][0], '#bf4646', 'hover brightens the danger face');
    // A plain button keeps the cream face and dark label.
    fills.length = 0; texts.length = 0;
    r.draw_button({ x: 10, y: 20, w: 120, h: 36, label: 'Retour' });
    assertEqual(fills[3][0], '#f2ead8', 'plain face unchanged');
    assertDeepEqual(texts[0], ['Retour', '#3a2f26'], 'plain label unchanged');
});

test('render: UI chrome knocks UI_CORNER_R virtual pixels out of every corner', () => {
    assertEqual(R.UI_CORNER_R, 1, 'shipping radius is one virtual pixel');
    const fills = [];
    const ctx = { fillStyle: '',
        fillRect: function() { fills.push([ctx.fillStyle].concat(Array.prototype.slice.call(arguments))); },
        strokeRect: function() {} };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r.atlas = null; r.frames = {};
    const rects = (from, n) => fills.slice(from, from + n).map(f => f.slice(1));
    const styles = (from, n) => fills.slice(from, from + n).map(f => f[0]);
    function covers(f, px, py) { return f[1] <= px && px < f[1] + f[3] && f[2] <= py && py < f[2] + f[4]; }

    // Flat button, scale 1: the border is three disjoint rects (middle
    // column + two side bands) whose union leaves the corners unpainted.
    r.draw_button({ x: 10, y: 20, w: 120, h: 36 });
    assertDeepEqual(rects(0, 3), [[11, 20, 118, 36], [10, 21, 1, 34], [129, 21, 1, 34]],
        'border skips the corner pixels');
    assertDeepEqual(styles(0, 3), ['#5b4636', '#5b4636', '#5b4636'], 'all three border rects');
    assertEqual(fills.length, 5, 'border 3 + face + highlight, no staircase steps at radius 1');
    [[10, 20], [129, 20], [10, 55], [129, 55]].forEach(c => {
        assertTrue(fills.slice(0, 3).every(f => !covers(f, c[0], c[1])),
            'corner ' + c + ' left unpainted by the border');
    });
    // Disabled buttons are see-through: the face renders at FULL opacity
    // into the shared scratch canvas (border/face/highlight still skip the
    // corners there) and composites ONCE on the main context at reduced
    // alpha — drawing each overlapping layer at reduced alpha would
    // double-composite them (interior ≈ 0.58 instead of 0.35).
    fills.length = 0;
    const scratchFills = [], mainBlits = [];
    const origDocChrome = globalThis.document;
    globalThis.document = { createElement: function() {
        return { width: 0, height: 0, getContext: function() {
            return { fillStyle: '', imageSmoothingEnabled: true, globalAlpha: 1,
                fillRect: function() { scratchFills.push([this.fillStyle].concat(Array.prototype.slice.call(arguments))); },
                clearRect: function() {}, drawImage: function() {} };
        } };
    } };
    ctx.globalAlpha = 1;
    ctx.drawImage = function() {
        mainBlits.push({ alpha: ctx.globalAlpha, args: Array.prototype.slice.call(arguments) });
    };
    try {
        r.draw_button({ x: 10, y: 20, w: 120, h: 36, disabled: true });
    } finally {
        globalThis.document = origDocChrome;
    }
    const sRects = scratchFills.map(f => f.slice(1));
    const sStyles = scratchFills.map(f => f[0]);
    // Scratch origin is (0, 0): same geometry as the enabled face, shifted.
    assertDeepEqual(sRects.slice(0, 3), [[1, 0, 118, 36], [0, 1, 1, 34], [119, 1, 1, 34]],
        'disabled face border skips the corners on the scratch too');
    assertDeepEqual(sStyles.slice(0, 3), ['#5b4636', '#5b4636', '#5b4636'],
        'disabled border keeps its color on the scratch');
    assertEqual(scratchFills.length, 5, 'scratch: border 3 + face + highlight');
    assertEqual(fills.length, 0, 'no face fills leak onto the main context');
    assertEqual(mainBlits.length, 1, 'exactly one composite blit on the main context');
    assertEqual(mainBlits[0].alpha, 0.35, 'composite at DISABLED_BUTTON_ALPHA (0.35)');
    assertDeepEqual(mainBlits[0].args.slice(5), [10, 20, 120, 36],
        'composite blits the scratch 1:1 at the button position');
    assertEqual(ctx.globalAlpha, 1, 'globalAlpha restored after the composite');
    // The selected ring is disjoint bands + corner strips (8 rects at
    // scale 1) that also leave the corners unpainted.
    fills.length = 0;
    r.draw_button({ x: 10, y: 20, w: 120, h: 36, selected: true });
    assertDeepEqual(rects(5, 8), [
        [11, 20, 118, 2], [11, 54, 118, 2], [10, 22, 2, 32], [128, 22, 2, 32],
        [10, 21, 1, 1], [129, 21, 1, 1], [10, 54, 1, 1], [129, 54, 1, 1]
    ], 'selected ring: four bands + four corner strips');
    assertDeepEqual(styles(5, 8), ['#f2c14e', '#f2c14e', '#f2c14e', '#f2c14e',
        '#f2c14e', '#f2c14e', '#f2c14e', '#f2c14e'], 'ring color on all bands');

    // Scale 2: the radius is upx(UI_CORNER_R) = 2 frame px, on the virtual grid.
    fills.length = 0;
    r.uiLayout = { scale: 2 };
    r.draw_button({ x: 10, y: 20, w: 120, h: 36 });
    assertDeepEqual(rects(0, 3), [[12, 20, 116, 36], [10, 22, 2, 32], [128, 22, 2, 32]],
        'radius scales with the UI scale');
    assertEqual(fills.length, 5, 'scale 2: still no staircase steps at the shipping radius');
    r.uiLayout = null;

    // Panel: softened border, face and highlight unchanged.
    fills.length = 0;
    r.draw_panel(10, 20, 120, 36);
    assertDeepEqual(rects(0, 3), [[11, 20, 118, 36], [10, 21, 1, 34], [129, 21, 1, 34]],
        'panel border skips the corners');
    assertDeepEqual(fills[3], ['#f2ead8', 12, 22, 116, 32], 'panel face unchanged');

    // Checkbox: the radius scales with the box like its border does.
    fills.length = 0;
    r.draw_checkbox(10, 20, true, 14);
    assertDeepEqual(rects(0, 3), [[11, 20, 12, 14], [10, 21, 1, 12], [23, 21, 1, 12]],
        'checkbox border skips the corners');
    assertDeepEqual(fills[3], ['#ffffff', 12, 22, 10, 10], 'checkbox inner unchanged');
    assertDeepEqual(fills[4], ['#2e9e4f', 14, 24, 6, 6], 'checkbox dot unchanged');
    // Nonstandard sizes stay integer, positive and disjoint (no fractional
    // or overlapping marks at any size).
    [7, 21].forEach(size => {
        const rc2 = raster_ctx(size + 2, size + 2);
        const r2 = new R.Renderer({ width: 0, height: 0, getContext: function() { return rc2.ctx; } });
        r2.draw_checkbox(0, 0, true, size);
        const border = rc2.calls.filter(c => c[0] === 'fill' && c[5] === '#5b4636');
        assertTrue(border.length > 0, 'size ' + size + ': border drawn');
        border.forEach(call => {
            assertTrue([call[1], call[2], call[3], call[4]].every(Number.isInteger),
                'size ' + size + ': integer geometry ' + JSON.stringify(call));
            assertTrue(call[3] > 0 && call[4] > 0,
                'size ' + size + ': positive dims ' + JSON.stringify(call));
        });
        const cov = coverage(rc2, '#5b4636');
        assertTrue(cov.every(v => v <= 1), 'size ' + size + ': border never double-paints');
        assertEqual(cov[0], 0, 'size ' + size + ': TL corner untouched');
        assertEqual(cov[(size - 1) * (size + 2) + (size - 1)], 0, 'size ' + size + ': BR corner untouched');
    });

    // Guide preview frame (null scene draws the frame fill only).
    fills.length = 0;
    r.draw_guide_preview({ x: 100, y: 100, w: 128, h: 96 }, null);
    assertDeepEqual(rects(0, 3), [[99, 98, 130, 100], [98, 99, 1, 98], [229, 99, 1, 98]],
        'guide preview frame skips the corners');

    // Wood hover wash follows the same silhouette as the baked notch.
    const wash = [];
    const ctx2 = { fillStyle: '',
        fillRect: function() { wash.push([ctx2.fillStyle].concat(Array.prototype.slice.call(arguments))); },
        drawImage: function() {}, strokeRect: function() {} };
    const r2 = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx2; } });
    r2.wood_texture = function() { return { width: 76, height: 56 }; };
    r2.draw_wood_face(24, 140, 76, 56, true, 7);
    assertDeepEqual(wash.map(f => f.slice(1)), [[25, 140, 74, 56], [24, 141, 1, 54], [99, 141, 1, 54]],
        'wood hover wash skips the corners');
    assertDeepEqual(wash.map(f => f[0]), ['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.10)', 'rgba(255,255,255,0.10)'],
        'wash keeps its translucent color on all three rects');

    // Direct helper legs: plain square notches at any radius, and the ring
    // leaves the SAME corner mask as the fill (no staircase anywhere, so
    // fills, rings, overlays and the wood bake stay consistent).
    const rc = raster_ctx(40, 40);
    R.fill_soft_rect(rc.ctx, 0, 0, 20, 20, 1);
    assertDeepEqual(rc.calls.map(c => c.slice(1, 5)), [[1, 0, 18, 20], [0, 1, 1, 18], [19, 1, 1, 18]],
        'radius 1: three disjoint bands');
    rc.calls.length = 0;
    R.fill_soft_rect(rc.ctx, 0, 0, 20, 20, 2);
    assertDeepEqual(rc.calls.map(c => c.slice(1, 5)), [[2, 0, 16, 20], [0, 2, 2, 16], [18, 2, 2, 16]],
        'radius 2: square 2x2 notch, three bands, no steps');
    rc.calls.length = 0;
    R.fill_soft_rect(rc.ctx, 0, 0, 3, 3, 2);
    assertDeepEqual(rc.calls.map(c => c.slice(1, 5)), [[0, 0, 3, 3]], 'tiny rect falls back to a plain fill');
    // Mask consistency at radius 2: fill covers everything except the corner
    // squares; the ring covers its t-frame except the same corner squares.
    rc.calls.length = 0;
    R.fill_soft_rect(rc.ctx, 0, 0, 20, 20, 2);
    const fillCov = coverage(rc, null);
    rc.calls.length = 0;
    R.fill_soft_ring(rc.ctx, 0, 0, 20, 20, 2, 2);
    const ringCov = coverage(rc, null);
    for (let y = 0; y < 20; y++) {
        for (let x = 0; x < 20; x++) {
            const inCorner = (x < 2 || x >= 18) && (y < 2 || y >= 18);
            const inRing = x < 2 || x >= 18 || y < 2 || y >= 18;
            assertEqual(fillCov[y * 40 + x], inCorner ? 0 : 1, 'fill mask at ' + x + ',' + y);
            assertEqual(ringCov[y * 40 + x], (inRing && !inCorner) ? 1 : 0, 'ring mask at ' + x + ',' + y);
        }
    }
    rc.calls.length = 0;
    R.fill_soft_ring(rc.ctx, 0, 0, 20, 20, 2, 1);
    assertDeepEqual(rc.calls.map(c => c.slice(1, 5)), [
        [1, 0, 18, 2], [1, 18, 18, 2], [0, 2, 2, 16], [18, 2, 2, 16],
        [0, 1, 1, 1], [19, 1, 1, 1], [0, 18, 1, 1], [19, 18, 1, 1]
    ], 'ring: four disjoint bands + four corner strips');
    rc.calls.length = 0;
    R.fill_soft_ring(rc.ctx, 0, 0, 1, 20, 2, 1);
    assertDeepEqual(rc.calls.map(c => c.slice(1, 5)), [[0, 0, 1, 20]], 'degenerate ring falls back to a solid fill');

    // The guide frame's final strokeRect is centered on the box edge with
    // lineWidth = border; its outer reach (border / 2) cannot enter the
    // outer corner squares while r * 2 <= border (half-open ranges). This
    // is a secondary guard for the guide path: the shipping-radius assertion
    // above fails first if UI_CORNER_R is bumped, so an unsupported radius
    // never reaches this check silently.
    [1, 2, 3].forEach(scale => {
        const rr = Math.max(1, Math.round(R.UI_CORNER_R * scale));
        const border = Math.max(1, Math.round(2 * scale));
        assertTrue(rr * 2 <= border, 'scale ' + scale + ': guide stroke cannot repaint the corners');
    });
});

test('render: seasonal button details — winter snow cap, autumn leaves, meadow none (v59)', () => {
    function buttonFills(theme, seed) {
        const fills = [];
        const ctx = { fillStyle: '',
            fillRect: function() { fills.push([ctx.fillStyle].concat(Array.prototype.slice.call(arguments))); },
            drawImage: function() {}, strokeRect: function() {},
            save: function() {}, restore: function() {},
            translate: function() {}, rotate: function() {} };
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
        r.atlas = null; r.frames = {};
        r.uiLayout = { scale: 1 };
        r.wood_texture = function() { return { width: 76, height: 56 }; };
        r.draw_button({ x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: seed || 7, theme: theme });
        return fills;
    }

    // Meadow: no seasonal details — only the wood blit (drawImage, not fillRect).
    const meadowFills = buttonFills('meadow', 1);
    assertEqual(meadowFills.length, 0, 'meadow button has no seasonal fillRect calls');

    // Winter: snow cap with overhang, wavy bottom, self-shadow, cast shadow.
    const winterFills = buttonFills('winter', 13);
    const winterColors = winterFills.map(f => f[0]);
    assertTrue(winterColors.includes('#e4f0f8'), 'winter has snow body color');
    assertTrue(winterColors.includes('#ffffff'), 'winter has snow top highlight');
    assertTrue(winterColors.includes('#dcebf5'), 'winter has self-shadow light tone');
    assertTrue(winterColors.includes('#c2d8e6'), 'winter has self-shadow mid tone');
    assertTrue(winterColors.includes('#a8c4d8'), 'winter has self-shadow deep tone');
    // Cast shadow: transparent black (not grey-blue), follows snow curve.
    assertTrue(winterColors.includes('rgba(0,0,0,0.40)'), 'winter has cast shadow (dark, transparent black)');
    assertTrue(winterColors.includes('rgba(0,0,0,0.25)'), 'winter has cast shadow mid tone');
    assertTrue(winterColors.includes('rgba(0,0,0,0.12)'), 'winter has cast shadow fade');
    assertTrue(winterColors.includes('rgba(0,0,0,0.05)'), 'winter has cast shadow outer fade');
    // Snow overhangs above the button top (y=140): some fills start above 140.
    const aboveButton = winterFills.filter(f => f[2] < 140);
    assertTrue(aboveButton.length > 0, 'snow cap overhangs above the button top');
    // Snow is drawn column-by-column: many more fills than the old flat strip.
    assertTrue(winterFills.length > 20, 'winter snow has per-column wavy detail');

    // Autumn: three pointy-oval leaves rotated over 360°, with seam + stem.
    // Each leaf draws ~47 individual pixel rects (nearest-neighbor rotation).
    const autumnFills = buttonFills('autumn', 7);
    const autumnColors = autumnFills.map(f => f[0]);
    assertTrue(autumnColors.includes('#c25e22'), 'autumn has dark orange leaf body');
    assertTrue(autumnColors.includes('#d97e2e'), 'autumn has mid orange leaf body');
    assertTrue(autumnColors.includes('#eba24a'), 'autumn has light orange leaf body');
    assertTrue(autumnColors.includes('#8f3f1c'), 'autumn has dark seam/stem color');
    // Each leaf draws ~47 pixel rects (40 body + 6 seam + 1 stem, minus
    // out-of-bounds after rotation); 3 leaves = ~141 rects total.
    assertTrue(autumnFills.length > 100, 'autumn draws per-pixel rotated leaves (' + autumnFills.length + ' rects)');

    // No theme (undefined): no seasonal details.
    const noThemeFills = buttonFills(undefined, 1);
    assertEqual(noThemeFills.length, 0, 'button without theme has no seasonal details');
});

test('render: seasonal details stay on the virtual pixel grid at every UI scale (v59 fix)', () => {
    function seasonalFills(theme, seed, scale, wV, hV) {
        const fills = [];
        const ctx = { fillStyle: '',
            fillRect: function() { fills.push([ctx.fillStyle].concat(Array.prototype.slice.call(arguments))); },
            drawImage: function() {}, strokeRect: function() {},
            save: function() {}, restore: function() {},
            translate: function() {}, rotate: function() {} };
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
        r.atlas = null; r.frames = {};
        r.uiLayout = { scale: scale };
        r.wood_texture = function() { return { width: 76, height: 56 }; };
        // On-grid origin and size (whole virtual pixels at this scale).
        r.draw_button({ x: 24 * scale, y: 140 * scale, w: wV * scale, h: hV * scale,
            wood: true, wood_seed: seed, theme: theme });
        return fills;
    }
    [2, 3].forEach(scale => {
        ['winter', 'autumn'].forEach(theme => {
            const fills = seasonalFills(theme, 13, scale, 76, 56);
            assertTrue(fills.length > 0, theme + ' scale ' + scale + ': details drawn');
            fills.forEach(f => {
                // f = [style, x, y, w, h] — every coordinate and size must be
                // a whole multiple of the scale (one virtual pixel), otherwise
                // the detail sits half a virtual pixel off the grid.
                assertEqual(f[1] % scale, 0, theme + ' scale ' + scale + ': x on grid (' + f[1] + ')');
                assertEqual(f[2] % scale, 0, theme + ' scale ' + scale + ': y on grid (' + f[2] + ')');
                assertEqual(f[3] % scale, 0, theme + ' scale ' + scale + ': w on grid (' + f[3] + ')');
                assertEqual(f[4] % scale, 0, theme + ' scale ' + scale + ': h on grid (' + f[4] + ')');
            });
        });
    });
    // Small-button guard: a button narrower than margin*2 + leaf size gets
    // NO leaves rather than leaves spilling into neighboring UI.
    const tinyAutumn = seasonalFills('autumn', 7, 1, 16, 12);
    assertEqual(tinyAutumn.length, 0, 'minimum-size 16x12 autumn button intentionally gets no leaves');
    // Winter side overhang stays bounded on tiny buttons (1 vpX each side).
    const tinyWinter = seasonalFills('winter', 13, 1, 4, 12);
    tinyWinter.forEach(f => {
        assertTrue(f[1] >= 24 - 1, 'tiny winter: no ink left of the overhang (' + f[1] + ')');
    });
});

test('render: disabled wood button composites via offscreen canvas at reduced alpha (v59)', () => {
    const mainCalls = [];
    const offscreenCanvases = [];
    const mainCtx = {
        fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: true,
        fillRect: function() { mainCalls.push(['fillRect', this.fillStyle]); },
        drawImage: function() {
            mainCalls.push(['drawImage', this.globalAlpha].concat(Array.prototype.slice.call(arguments, 1)));
        },
        strokeRect: function() {}, save: function() {}, restore: function() {},
        translate: function() {}, rotate: function() {}
    };

    const origCreateElement = document.createElement;
    document.createElement = function(tag) {
        if (tag !== 'canvas') { return origCreateElement.call(document, tag); }
        const offCalls = [];
        const offCtx = {
            fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: true,
            fillRect: function() { offCalls.push(['fillRect', this.fillStyle]); },
            clearRect: function() { offCalls.push(['clearRect'].concat(Array.prototype.slice.call(arguments))); },
            drawImage: function() { offCalls.push(['drawImage'].concat(Array.prototype.slice.call(arguments))); },
            strokeRect: function() {}, save: function() {}, restore: function() {},
            translate: function() {}, rotate: function() {}
        };
        const canvas = { width: 0, height: 0, getContext: function() { return offCtx; } };
        offscreenCanvases.push({ canvas, ctx: offCtx, calls: offCalls });
        return canvas;
    };

    try {
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
        r.atlas = null; r.frames = {};
        r.uiLayout = { scale: 1 };
        r.wood_texture = function() { return { width: 76, height: 56 }; };

        // Disabled wood button with winter theme.
        r.draw_button({ x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter', disabled: true });

        // One offscreen canvas created.
        assertEqual(offscreenCanvases.length, 1, 'one offscreen canvas created for disabled wood button');

        // Unknown CTM uses the legacy disabled scratch contract exactly:
        // padX=1, padTop=6, padBottom=12 at scale 1.
        const off = offscreenCanvases[0];
        assertEqual(off.canvas.width, 78, 'legacy offscreen width includes side padding');
        assertEqual(off.canvas.height, 74, 'legacy offscreen height retains independent top/bottom padding');

        // Offscreen context received draw calls (wood face + seasonal details).
        assertTrue(off.calls.length > 0, 'offscreen context received draw calls');

        // Main context received exactly one drawImage (the composite).
        const drawImages = mainCalls.filter(c => c[0] === 'drawImage');
        assertEqual(drawImages.length, 1, 'exactly one drawImage composite on main context');

        // The composite was done at reduced alpha (0.35), with the legacy
        // source and destination geometry rather than the tight cache bounds.
        assertEqual(drawImages[0][1], 0.35, 'composite drawImage at 0.35 globalAlpha');
        assertDeepEqual(drawImages[0].slice(2), [0, 0, 78, 74, 23, 134, 78, 74],
            'legacy disabled scratch source and destination stay base-compatible');

        // globalAlpha restored to 1 after the composite.
        assertEqual(mainCtx.globalAlpha, 1, 'globalAlpha restored after disabled wood button');

        // this.ctx restored (subsequent draws go to main context, not offscreen).
        mainCalls.length = 0;
        r.draw_button({ x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 1 });
        const drawImagesAfter = mainCalls.filter(c => c[0] === 'drawImage');
        assertTrue(drawImagesAfter.length > 0, 'subsequent button draws to main context (this.ctx restored)');
        assertEqual(offscreenCanvases.length, 1, 'no new offscreen canvas for enabled button');
    } finally {
        document.createElement = origCreateElement;
    }
});

function seasonal_face_harness() {
    const mainCalls = [], canvases = [];
    const mainCtx = { fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: false,
        fillRect: function() { mainCalls.push({ type: 'fillRect', style: this.fillStyle, args: Array.prototype.slice.call(arguments) }); },
        drawImage: function() { mainCalls.push({ type: 'drawImage', alpha: this.globalAlpha, args: Array.prototype.slice.call(arguments) }); },
        strokeRect: function() { mainCalls.push({ type: 'strokeRect', args: Array.prototype.slice.call(arguments) }); },
        getTransform: function() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
        save: function() {}, restore: function() {}, translate: function() {}, rotate: function() {} };
    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        const calls = [];
        const ctx = { fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: true,
            fillRect: function() { calls.push({ type: 'fillRect', style: this.fillStyle, args: Array.prototype.slice.call(arguments) }); },
            clearRect: function() { calls.push({ type: 'clearRect', args: Array.prototype.slice.call(arguments) }); },
            drawImage: function() { calls.push({ type: 'drawImage', args: Array.prototype.slice.call(arguments) }); },
            strokeRect: function() {}, save: function() {}, restore: function() {},
            translate: function() {}, rotate: function() {} };
        const canvas = { width: 0, height: 0, getContext: function() { return ctx; } };
        canvases.push({ canvas, ctx, calls });
        return canvas;
    } };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
    r.atlas = null; r.frames = {};
    r.uiLayout = { scale: 1 };
    r.wood_texture = function(w, h) { return { width: w, height: h }; };
    return { r, mainCtx, mainCalls, canvases,
        restore: function() { globalThis.document = origDocument; } };
}

test('render: seasonal button faces are cached and shared without caching dynamic state', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    const draws = () => h.mainCalls.filter(c => c.type === 'drawImage');
    try {
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 1, 'first seasonal face bakes one canvas');
        const face = h.canvases[0].canvas;
        const bakeCalls = h.canvases[0].calls.length;
        assertTrue(bakeCalls > 20, 'first bake contains the seasonal raster work');
        assertEqual(draws().length, 1, 'first presentation is one face blit');
        assertDeepEqual(draws()[0].args.slice(5), [23, 137, 78, 59],
            'canonical wood-plus-ink bounds preserve the overhang');
        assertEqual(h.mainCalls.filter(c => c.type === 'fillRect').length, 0,
            'seasonal fills do not leak onto the main context');

        h.r.draw_button(base);
        assertEqual(h.canvases.length, 1, 'same face is a cache hit');
        assertEqual(h.canvases[0].calls.length, bakeCalls, 'cache hit does not rebake');
        assertEqual(draws()[1].args[0], face, 'cache hit presents the same canvas');

        h.r.draw_button(Object.assign({}, base, { disabled: true }));
        assertEqual(h.canvases.length, 1, 'disabled face shares the enabled artwork');
        assertEqual(draws()[2].args[0], face, 'disabled presentation uses the cached face');
        assertEqual(draws()[2].alpha, 0.35, 'disabled alpha is applied only at presentation');
        assertEqual(h.mainCtx.globalAlpha, 1, 'disabled alpha is restored');
        assertEqual(h.canvases[0].calls.length, bakeCalls, 'disabled cache hit does not rebake');

        const labels = [];
        h.r.draw_text_left = function(x, y, text) { labels.push(text); };
        h.r.draw_button(Object.assign({}, base, { x: 100, y: 200, pressed: true, focused: true, label: '13' }));
        h.r.draw_button(Object.assign({}, base, { x: 100, y: 200, pressed: true, focused: true, label: '14' }));
        assertEqual(h.canvases.length, 1, 'position, pressed, focus and label stay out of the key');
        assertDeepEqual(labels, ['13', '14'], 'labels are redrawn dynamically');
        assertEqual(h.mainCalls.filter(c => c.type === 'strokeRect').length, 4,
            'focus rings are redrawn dynamically');
        assertDeepEqual(draws()[3].args.slice(5), [99, 198, 78, 59],
            'pressed offset is applied at presentation, not baked into the face');
        assertEqual(draws()[4].args[0], face, 'dynamic state still uses the same face');
    } finally {
        h.restore();
    }
});

test('render: seasonal button face cache keys cover artwork inputs and scale', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    try {
        h.r.draw_button(base);
        h.r.draw_button(Object.assign({}, base, { theme: 'autumn' }));
        h.r.draw_button(Object.assign({}, base, { wood_seed: 14 }));
        h.r.draw_button(Object.assign({}, base, { w: 77 }));
        assertEqual(h.canvases.length, 4, 'theme, seed and dimensions are distinct cache keys');
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 4, 'returning to an earlier key is a hit');

        h.r.uiLayout = { scale: 2 };
        const scaled = Object.assign({}, base, { x: 48, y: 280, w: 152, h: 112 });
        h.r.draw_button(scaled);
        assertEqual(h.canvases.length, 5, 'a scale change invalidates the old artwork');
        h.r.draw_button(scaled);
        assertEqual(h.canvases.length, 5, 'the new scale reuses its own cache entry');

        for (let seed = 100; seed < 140; seed++) {
            h.r.draw_button(Object.assign({}, scaled, { wood_seed: seed }));
        }
        assertTrue(Object.keys(h.r._seasonalButtonCache.face.entries).length <= 32,
            'the face cache remains bounded');
    } finally {
        h.restore();
    }
});

test('render: hovered seasonal buttons keep the direct wood-wash and detail order', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter', hover: true };
    try {
        h.r.draw_button(base);
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 0, 'hover bypasses the face cache');
        const calls = h.mainCalls;
        const wash = calls.findIndex(c => c.type === 'fillRect' && c.style === 'rgba(255,255,255,0.10)');
        const snow = calls.findIndex(c => c.type === 'fillRect' && c.style === '#e4f0f8');
        assertTrue(wash >= 0 && snow > wash, 'hover wash is painted before seasonal details');
        assertTrue(calls.filter(c => c.type === 'fillRect').length > 100,
            'hover retains the direct seasonal raster path');
    } finally {
        h.restore();
    }
});

function seasonal_transform_harness() {
    const mainCalls = [], canvases = [], stack = [];
    let transform = { a: 2.625, b: 0, c: 0, d: 2.625, e: 0.25, f: 0.5 };
    const mainCtx = { fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: false,
        fillRect: function() { mainCalls.push({ type: 'fillRect', style: this.fillStyle, args: Array.prototype.slice.call(arguments) }); },
        drawImage: function() { mainCalls.push({ type: 'drawImage', alpha: this.globalAlpha,
            args: Array.prototype.slice.call(arguments), transform: Object.assign({}, transform) }); },
        strokeRect: function() { mainCalls.push({ type: 'strokeRect', args: Array.prototype.slice.call(arguments) }); },
        getTransform: function() { return transform; },
        setTransform: function(a, b, c, d, e, f) {
            transform = { a: a, b: b, c: c, d: d, e: e, f: f };
            mainCalls.push({ type: 'setTransform', args: [a, b, c, d, e, f] });
        },
        save: function() { stack.push(transform); },
        restore: function() { if (stack.length) { transform = stack.pop(); } },
        translate: function() {}, rotate: function() {} };
    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        const calls = [];
        const ctx = { fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: true,
            fillRect: function() { calls.push({ type: 'fillRect', style: this.fillStyle, args: Array.prototype.slice.call(arguments) }); },
            clearRect: function() { calls.push({ type: 'clearRect', args: Array.prototype.slice.call(arguments) }); },
            drawImage: function() { calls.push({ type: 'drawImage', args: Array.prototype.slice.call(arguments) }); },
            strokeRect: function() {}, save: function() {}, restore: function() {},
            translate: function() {}, rotate: function() {} };
        const canvas = { width: 0, height: 0, getContext: function() { return ctx; } };
        canvases.push({ canvas, ctx, calls });
        return canvas;
    } };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
    r.atlas = null; r.frames = {};
    r.uiLayout = { scale: 1 };
    r.wood_texture = function(w, h) { return { width: w, height: h }; };
    return { r, mainCtx, mainCalls, canvases,
        setTransform: function(m) { transform = m; },
        restore: function() { globalThis.document = origDocument; } };
}

function seasonal_cache_snapshot(r) {
    const owner = r._seasonalButtonCache;
    const face = owner ? owner.face : undefined;
    const entries = face && face.entries ? face.entries : {};
    return {
        owner: owner, ownerFields: owner ? Object.assign({}, owner) : null,
        ownerKeys: owner ? Object.keys(owner).sort() : null,
        face: face, faceFields: face ? Object.assign({}, face) : null,
        faceKeys: face ? Object.keys(face).sort() : null,
        scale: face ? face.scale : undefined,
        entries: Object.keys(entries).sort().map(key => {
            const entry = entries[key];
            return { key: key, entry: entry, canvas: entry && entry.canvas,
                fields: Object.assign({}, entry) };
        })
    };
}

function seasonal_fields_equal(a, b) {
    const ak = Object.keys(a || {}), bk = Object.keys(b || {});
    return ak.length === bk.length && ak.every(key =>
        Object.prototype.hasOwnProperty.call(b, key) && a[key] === b[key]);
}

function assert_seasonal_cache_unchanged(before, r, message) {
    const after = seasonal_cache_snapshot(r);
    assertEqual(after.owner, before.owner, message + ': owner identity');
    assertDeepEqual(after.ownerKeys, before.ownerKeys, message + ': owner shape');
    assertTrue(seasonal_fields_equal(after.ownerFields, before.ownerFields), message + ': owner fields');
    assertEqual(after.face, before.face, message + ': face generation identity');
    assertDeepEqual(after.faceKeys, before.faceKeys, message + ': face generation shape');
    assertTrue(seasonal_fields_equal(after.faceFields, before.faceFields), message + ': face generation fields');
    assertEqual(after.scale, before.scale, message + ': generation scale');
    assertEqual(after.entries.length, before.entries.length, message + ': entry count');
    for (let i = 0; i < before.entries.length; i++) {
        const a = before.entries[i], b = after.entries[i];
        assertEqual(b.key, a.key, message + ': entry key ' + i);
        assertEqual(b.entry, a.entry, message + ': entry identity ' + i);
        assertEqual(b.canvas, a.canvas, message + ': canvas identity ' + i);
        assertTrue(seasonal_fields_equal(b.fields, a.fields), message + ': entry fields ' + i);
    }
}

function assert_direct_draw_calls(h, callBefore, message, expectedFills) {
    const calls = h.mainCalls.slice(callBefore);
    const blits = calls.filter(c => c.type === 'drawImage');
    assertEqual(blits.length, 1, message + ': exactly one direct wood blit');
    assertEqual(blits[0].args.length, 5, message + ': direct wood uses source plus four arguments');
    if (expectedFills !== undefined) {
        const fills = calls.filter(c => c.type === 'fillRect').length;
        assertEqual(fills, expectedFills, message + ': exact direct seasonal fill count');
    }
}

function assert_direct_seasonal_frames(h, base, count, message, expectedFills) {
    for (let i = 0; i < count; i++) {
        const before = seasonal_cache_snapshot(h.r);
        const canvasBefore = h.canvases.length, callBefore = h.mainCalls.length;
        h.r.draw_button(base);
        const frame = message + ' frame ' + (i + 1);
        assert_seasonal_cache_unchanged(before, h.r, frame);
        assertEqual(h.canvases.length, canvasBefore, frame + ': no seasonal canvas allocation');
        assert_direct_draw_calls(h, callBefore, frame, expectedFills);
    }
}

test('render: non-integer seasonal scales degrade to wood while other transforms retain details', () => {
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    const cases = [
        ['fractional', { a: 2.625, b: 0, c: 0, d: 2.625, e: 0.25, f: 0.5 }, 0],
        ['non-uniform', { a: 2.625, b: 0, c: 0, d: 1.5, e: 0.25, f: 0.5 }, 0],
        ['x-integer-y-fractional', { a: 2, b: 0, c: 0, d: 1.5, e: 20, f: -10 }, 0],
        ['x-fractional-y-integer', { a: 2.625, b: 0, c: 0, d: 2, e: 20, f: -10 }, 0],
        ['low-DPR', { a: 0.75, b: 0, c: 0, d: 0.75, e: 0.1, f: 0.9 }, 0],
        ['fractional-translation', { a: 1, b: 0, c: 0, d: 1, e: 0.25, f: 0.5 }, 704],
        ['integer-scale', { a: 2, b: 0, c: 0, d: 2, e: 0.25, f: 0.5 }, 704],
        ['integer-scale-integer-translation', { a: 2, b: 0, c: 0, d: 2, e: 20, f: -10 }, 704],
        ['rotated', { a: 0.7, b: 0.7, c: -0.7, d: 0.7, e: 100.25, f: 50.5 }, 704]
    ];
    for (const item of cases) {
        const h = seasonal_transform_harness();
        try {
            h.setTransform(item[1]);
            assert_direct_seasonal_frames(h, base, 3, item[0], item[2]);
            assertEqual(h.r._seasonalButtonCache, undefined, item[0] + ': cold owner stays undefined');
        } finally { h.restore(); }
    }
});

test('render: explicit presentation reduction covers integer CTMs but preserves rotated fallbacks', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    try {
        h.r.reducedPresentation = true;
        h.setTransform({ a: 2, b: 0, c: 0, d: 2, e: 20, f: -10 });
        assert_direct_seasonal_frames(h, base, 3, 'forced integer scale', 0);
        h.setTransform({ a: 1, b: 0, c: 0, d: 1, e: 0.25, f: 0.5 });
        assert_direct_seasonal_frames(h, base, 3, 'forced fractional translation', 0);
        h.setTransform({ a: 0.7, b: 0.7, c: -0.7, d: 0.7, e: 100.25, f: 50.5 });
        assert_direct_seasonal_frames(h, base, 3, 'forced policy rotated fallback', 704);
        assertEqual(h.r._seasonalButtonCache, undefined, 'direct policy routes publish no seasonal owner');
    } finally { h.restore(); }
});

test('render: tiny fractional autumn buttons allow zero detail fills with direct wood and unchanged state', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 16, h: 12, wood: true, wood_seed: 7, theme: 'autumn' };
    try {
        h.setTransform({ a: 2.625, b: 0, c: 0, d: 2.625, e: 0.25, f: 0.5 });
        assert_direct_seasonal_frames(h, base, 3, 'tiny autumn', 0);
        assertEqual(h.r._seasonalButtonCache, undefined, 'tiny autumn leaves the cold owner undefined');
        assertEqual(h.mainCalls.filter(c => c.type === 'fillRect').length, 0,
            '16x12 autumn intentionally emits no leaf fills');
    } finally { h.restore(); }
});

test('render: enabled fractional seasonal draws preserve a primed stale face without writes', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    try {
        h.setTransform({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 1, 'identity primes one face');
        h.setTransform({ a: 2.625, b: 0, c: 0, d: 2.625, e: 0.25, f: 0.5 });
        assert_direct_seasonal_frames(h, base, 3, 'primed fractional fallback', 0);
        assertEqual(Object.keys(h.r._seasonalButtonCache.face.entries).length, 1,
            'the stale face entry is retained but never presented');
        h.setTransform({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 1, 'returning to integer scale reuses the seasonal face');
        assertEqual(h.mainCalls.filter(c => c.type === 'drawImage').pop().args.length, 9,
            'the restored integer route presents the cached full face');
    } finally { h.restore(); }
});

test('render: degraded fractional buttons keep labels, focus, hover and pressed state dynamic', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    const labels = [];
    h.r.draw_text_left = function(x, y, text) { labels.push(text); };
    try {
        h.setTransform({ a: 2.625, b: 0, c: 0, d: 2.625, e: 0.25, f: 0.5 });
        h.r.draw_button(Object.assign({}, base, { label: '13', focused: true, pressed: true }));
        h.r.draw_button(Object.assign({}, base, { label: '14', focused: true, pressed: true, hover: true }));
        assertDeepEqual(labels, ['13', '14'], 'labels are still drawn for every degraded frame');
        assertEqual(h.mainCalls.filter(c => c.type === 'strokeRect').length, 4,
            'focus rings remain dynamic on both degraded frames');
        const fills = h.mainCalls.filter(c => c.type === 'fillRect');
        assertTrue(fills.some(c => c.style === 'rgba(255,255,255,0.10)'),
            'the hover wash is retained without seasonal details');
        assertEqual(fills.filter(c => c.style === '#e4f0f8').length, 0,
            'snow is omitted from the degraded direct path');
        assertEqual(h.r._seasonalButtonCache, undefined, 'dynamic degraded draws allocate no seasonal owner');
        assertEqual(h.canvases.length, 0, 'dynamic degraded draws allocate no face canvas');
    } finally { h.restore(); }
});

test('render: successful cold integer-translation presentation creates one lazy face generation', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    try {
        h.setTransform({ a: 1, b: 0, c: 0, d: 1, e: 20, f: -10 });
        assertEqual(h.r._seasonalButtonCache, undefined, 'cold owner begins undefined');
        h.r.draw_button(base);
        const owner = h.r._seasonalButtonCache, face = owner.face;
        assertDeepEqual(Object.keys(owner), ['face'], 'the owner has a face-only shape');
        assertDeepEqual(Object.keys(face).sort(), ['entries', 'scale'], 'the generation has no auxiliary history');
        assertEqual(Object.keys(face.entries).length, 1, 'cold success publishes exactly one entry');
        assertEqual(h.canvases.length, 1, 'cold success allocates exactly one seasonal canvas');
        const key = Object.keys(face.entries)[0], entry = face.entries[key];
        const before = seasonal_cache_snapshot(h.r), callBefore = h.mainCalls.length;
        h.r.draw_button(base);
        assert_seasonal_cache_unchanged(before, h.r, 'integer-translation cache hit');
        assertEqual(h.canvases.length, 1, 'the integer-translation hit does not rebake');
        assertEqual(face.entries[key], entry, 'the hit retains the same entry');
        const blits = h.mainCalls.slice(callBefore).filter(c => c.type === 'drawImage');
        assertEqual(blits.length, 1, 'the hit presents one face blit');
        assertEqual(blits[0].args.length, 9, 'the face blit retains its full source/destination shape');
        assertEqual(blits[0].args[0], entry.canvas, 'the hit presents the published canvas');
    } finally { h.restore(); }
});

test('render: cold re-entrant face presentation cannot publish a stale generation', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    const originalDraw = h.mainCtx.drawImage;
    let reentered = false;
    h.mainCtx.drawImage = function() {
        if (!reentered) {
            reentered = true;
            h.r.draw_button(Object.assign({}, base, { wood_seed: 14 }));
        }
        return originalDraw.apply(this, arguments);
    };
    try {
        h.r.draw_button(base);
        assertTrue(reentered, 'the presentation really re-entered the renderer');
        const owner = h.r._seasonalButtonCache;
        assertDeepEqual(Object.keys(owner), ['face'], 're-entrancy still creates a face-only owner');
        assertDeepEqual(Object.keys(owner.face.entries), ['76,56,winter,14'],
            'the outer stale preparation cannot overwrite the current generation');
        assertEqual(h.canvases.length, 2, 'both real presentations staged their own bake');
    } finally {
        h.mainCtx.drawImage = originalDraw;
        h.restore();
    }
});

test('render: disabled rotated seasonal buttons retain legacy scratch geometry', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13,
        theme: 'winter', disabled: true };
    try {
        h.setTransform({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 1, 'identity primes the shared face cache');
        const before = seasonal_cache_snapshot(h.r);
        h.setTransform({ a: 0.7, b: 0.7, c: -0.7, d: 0.7, e: 100.25, f: 50.5 });
        h.r.draw_button(base);
        assert_seasonal_cache_unchanged(before, h.r, 'disabled rotation');
        assertEqual(h.canvases.length, 2, 'rotation allocates only the legacy shared scratch');
        const scratch = h.canvases[1].canvas;
        assertEqual(h.r._scratch, scratch, 'the fallback uses the renderer-owned scratch');
        assertDeepEqual([scratch.width, scratch.height], [78, 74],
            'legacy padX=1, padTop=6 and padBottom=12 survive rotation fallback');
        const draw = h.mainCalls.filter(c => c.type === 'drawImage').pop();
        assertDeepEqual(draw.args.slice(1), [0, 0, 78, 74, 23, 134, 78, 74],
            'legacy source and destination are preserved under rotation');
        assertEqual(draw.alpha, 0.35, 'disabled alpha is still composited once');
        assertEqual(h.mainCtx.globalAlpha, 1, 'disabled alpha is restored');
        assertEqual(h.r.ctx, h.mainCtx, 'the main context is restored');
    } finally { h.restore(); }
});

test('render: disabled supported integer axis-aligned CTMs keep the shared face cache', () => {
    const transforms = [
        { a: 2, b: 0, c: 0, d: 2, e: 20, f: -10 },
        { a: 2, b: 0, c: 0, d: 1, e: 0.25, f: 0.5 }
    ];
    for (const m of transforms) {
        const h = seasonal_transform_harness();
        const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13,
            theme: 'winter', disabled: true };
        try {
            h.setTransform(m);
            h.r.draw_button(base);
            h.r.draw_button(base);
            assertEqual(h.canvases.length, 1, 'supported disabled draws share one face bake');
            assertDeepEqual([h.canvases[0].canvas.width, h.canvases[0].canvas.height], [78, 59],
                'the supported cache retains canonical tight artwork bounds');
            assertDeepEqual(Object.keys(h.r._seasonalButtonCache), ['face'],
                'disabled caching publishes no auxiliary route');
            assertEqual(Object.keys(h.r._seasonalButtonCache.face.entries).length, 1,
                'disabled behavior publishes one shared face entry');
        } finally { h.restore(); }
    }
});

test('render: disabled non-integer seasonal scales preserve legacy wood geometry without seasonal cache', () => {
    const transforms = [
        { a: 2.625, b: 0, c: 0, d: 2.625, e: 0.25, f: 0.5 },
        { a: 3.75, b: 0, c: 0, d: 1.5, e: -20.75, f: 30.25 },
        { a: 2, b: 0, c: 0, d: 1.5, e: 20, f: -10 },
        { a: 2.625, b: 0, c: 0, d: 2, e: 20, f: -10 }
    ];
    for (const m of transforms) {
        const h = seasonal_transform_harness();
        const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13,
            theme: 'winter', disabled: true };
        try {
            h.setTransform(m);
            h.r.draw_button(base);
            assertEqual(h.r._seasonalButtonCache, undefined, 'degraded disabled draw publishes no seasonal owner');
            assertEqual(h.canvases.length, 1, 'only the shared disabled scratch is allocated');
            const scratch = h.canvases[0].canvas;
            assertDeepEqual([scratch.width, scratch.height], [78, 74],
                'original winter padding is retained when only seasonal ink is omitted');
            assertEqual(h.canvases[0].calls.filter(c => c.type === 'fillRect').length, 0,
                'the degraded scratch contains no seasonal raster fills');
            const draw = h.mainCalls.filter(c => c.type === 'drawImage').pop();
            assertDeepEqual(draw.args.slice(1), [0, 0, 78, 74, 23, 134, 78, 74],
                'the wood-only scratch preserves legacy source and destination geometry');
            assertEqual(draw.alpha, 0.35, 'disabled alpha is still composited once');
            const before = seasonal_cache_snapshot(h.r);
            h.r.draw_button(base);
            assertEqual(h.canvases.length, 1, 'the shared scratch is reused on the next frame');
            assert_seasonal_cache_unchanged(before, h.r, 'degraded disabled repeat');
            assertEqual(h.mainCtx.globalAlpha, 1, 'disabled alpha is restored');
            assertEqual(h.r.ctx, h.mainCtx, 'the main context is restored');
        } finally { h.restore(); }
    }
});

test('render: explicit reduction preserves disabled geometry and unsupported fallback ink', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13,
        theme: 'winter', disabled: true };
    try {
        h.r.reducedPresentation = true;
        h.setTransform({ a: 2, b: 0, c: 0, d: 2, e: 20, f: -10 });
        h.r.draw_button(base);
        assertEqual(h.r._seasonalButtonCache, undefined, 'forced disabled reduction publishes no owner');
        assertEqual(h.canvases.length, 1, 'forced disabled reduction allocates only scratch');
        const scratch = h.canvases[0].canvas;
        assertDeepEqual([scratch.width, scratch.height], [78, 74],
            'forced reduction retains legacy disabled padding');
        assertEqual(h.canvases[0].calls.filter(c => c.type === 'fillRect').length, 0,
            'forced disabled scratch omits seasonal ink');
        let draw = h.mainCalls.filter(c => c.type === 'drawImage').pop();
        assertDeepEqual(draw.args.slice(1), [0, 0, 78, 74, 23, 134, 78, 74],
            'forced disabled source and destination stay unchanged');
        assertEqual(draw.alpha, 0.35, 'forced disabled alpha is retained');
        const fillCount = h.canvases[0].calls.filter(c => c.type === 'fillRect').length;
        h.setTransform({ a: 0.7, b: 0.7, c: -0.7, d: 0.7, e: 100.25, f: 50.5 });
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 1, 'rotated fallback reuses the same scratch');
        assertTrue(h.canvases[0].calls.filter(c => c.type === 'fillRect').length > fillCount,
            'rotated fallback retains its legacy seasonal ink');
        draw = h.mainCalls.filter(c => c.type === 'drawImage').pop();
        assertDeepEqual(draw.args.slice(1), [0, 0, 78, 74, 23, 134, 78, 74],
            'rotated fallback geometry remains unchanged under the policy flag');
        assertEqual(draw.alpha, 0.35, 'rotated fallback alpha remains unchanged');
        assertEqual(h.mainCtx.globalAlpha, 1, 'disabled alpha is restored');
    } finally { h.restore(); }
});

test('render: disabled fractional degradation preserves a primed seasonal face', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13,
        theme: 'winter', disabled: true };
    try {
        h.setTransform({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        h.r.draw_button(base);
        const owner = h.r._seasonalButtonCache;
        const key = Object.keys(owner.face.entries)[0], entry = owner.face.entries[key];
        const before = seasonal_cache_snapshot(h.r);
        h.setTransform({ a: 2.625, b: 0, c: 0, d: 2.625, e: 0.25, f: 0.5 });
        h.r.draw_button(base);
        assert_seasonal_cache_unchanged(before, h.r, 'primed disabled fractional fallback');
        assertEqual(h.canvases.length, 2, 'the fallback adds only the shared scratch');
        const degradedDraw = h.mainCalls.filter(c => c.type === 'drawImage').pop();
        assertEqual(degradedDraw.args[0], h.r._scratch,
            'the stale seasonal face is not presented at fractional scale');
        assertEqual(degradedDraw.alpha, 0.35, 'disabled alpha is retained on the scratch');
        h.setTransform({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 2, 'returning to integer scale reuses the primed face');
        assertEqual(h.mainCalls.filter(c => c.type === 'drawImage').pop().args[0], entry.canvas,
            'the original seasonal face is restored at integer scale');
    } finally { h.restore(); }
});

test('render: seasonal cache rejects unsupported context state without allocation', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    try {
        h.setTransform({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        h.mainCtx.globalCompositeOperation = 'multiply';
        assert_direct_seasonal_frames(h, base, 2, 'non-default compositing');
        h.mainCtx.globalCompositeOperation = 'source-over';
        h.mainCtx.filter = 'blur(1px)';
        assert_direct_seasonal_frames(h, base, 2, 'non-default filter');
        h.mainCtx.filter = 'none';
        h.mainCtx.imageSmoothingEnabled = true;
        assert_direct_seasonal_frames(h, base, 2, 'enabled smoothing mismatch');
        assertEqual(h.r._seasonalButtonCache, undefined, 'unsupported state never creates an owner');
    } finally { h.restore(); }
});

test('render: unknown CTM keeps enabled seasonal buttons direct', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    try {
        h.mainCtx.getTransform = undefined;
        assert_direct_seasonal_frames(h, base, 3, 'unknown CTM', 704);
        assertEqual(h.r._seasonalButtonCache, undefined, 'unknown CTM leaves the cold owner undefined');
    } finally { h.restore(); }
});

test('render: unknown CTM keeps disabled seasonal buttons on detailed legacy scratch', () => {
    const h = seasonal_transform_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13,
        theme: 'winter', disabled: true };
    try {
        h.mainCtx.getTransform = undefined;
        h.r.draw_button(base);
        assertEqual(h.r._seasonalButtonCache, undefined, 'unknown disabled CTM publishes no seasonal owner');
        assertEqual(h.canvases.length, 1, 'unknown disabled CTM allocates only the legacy scratch');
        const scratch = h.canvases[0].canvas;
        assertDeepEqual([scratch.width, scratch.height], [78, 74],
            'unknown disabled CTM retains winter padding');
        assertEqual(h.canvases[0].calls.filter(c => c.type === 'fillRect').length, 704,
            'unknown disabled CTM retains all seasonal detail fills');
        const draw = h.mainCalls.filter(c => c.type === 'drawImage').pop();
        assertDeepEqual(draw.args.slice(1), [0, 0, 78, 74, 23, 134, 78, 74],
            'unknown disabled CTM retains legacy blit geometry');
        assertEqual(draw.alpha, 0.35, 'unknown disabled CTM retains disabled alpha');
        assertEqual(h.mainCtx.globalAlpha, 1, 'unknown disabled CTM restores alpha');
    } finally { h.restore(); }
});

test('render: omitted seasonal seeds keep the direct fallback', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, theme: 'winter' };
    try {
        assert_direct_seasonal_frames(h, base, 3, 'omitted seed');
        assertEqual(h.r._seasonalButtonCache, undefined, 'omitted seeds leave the cold owner undefined');
    } finally { h.restore(); }
});

test('render: oversized legacy artwork preserves the previous cache generation', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    try {
        h.r.draw_button(base);
        const before = seasonal_cache_snapshot(h.r);
        const oversized = Object.assign({}, base, { w: 5000, h: 56, wood_seed: 14 });
        assert_direct_seasonal_frames(h, oversized, 1, 'primed oversized fallback');
        assert_seasonal_cache_unchanged(before, h.r, 'oversized legacy artwork');
    } finally { h.restore(); }
});

function fail_seasonal_canvas(h, mode) {
    const original = globalThis.document.createElement;
    globalThis.document.createElement = function() {
        if (mode === 'create') { throw new Error('forced canvas allocation failure'); }
        return { width: 0, height: 0, getContext: function() {
            if (mode === 'context') { throw new Error('forced context failure'); }
            return { fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: true,
                fillRect: function() { throw new Error('forced bake failure'); },
                drawImage: function() {} };
        } };
    };
    return function() { globalThis.document.createElement = original; };
}

test('render: cold seasonal allocation failures preserve the undefined owner', () => {
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    for (const mode of ['create', 'context', 'bake']) {
        const h = seasonal_face_harness();
        let restoreFailure = function() {};
        try {
            const before = seasonal_cache_snapshot(h.r), callBefore = h.mainCalls.length;
            restoreFailure = fail_seasonal_canvas(h, mode);
            let thrown = false;
            try { h.r.draw_button(base); } catch (e) { thrown = true; }
            restoreFailure(); restoreFailure = function() {};
            assertTrue(!thrown, mode + ': the direct fallback succeeds');
            assert_seasonal_cache_unchanged(before, h.r, 'cold allocation ' + mode);
            assertEqual(before.owner, undefined, mode + ': the complete cold snapshot starts undefined');
            assert_direct_draw_calls(h, callBefore, 'cold allocation ' + mode);
        } finally {
            restoreFailure();
            h.restore();
        }
    }
});

test('render: cold oversized and overflow fallbacks preserve the undefined owner', () => {
    const sizes = [[5000, 56], [400, 400]];
    for (const size of sizes) {
        const h = seasonal_face_harness();
        const base = { x: 24, y: 140, w: size[0], h: size[1], wood: true, wood_seed: 13, theme: 'winter' };
        try {
            const before = seasonal_cache_snapshot(h.r);
            assert_direct_seasonal_frames(h, base, 2, 'cold size ' + size.join('x'));
            assert_seasonal_cache_unchanged(before, h.r, 'cold size ' + size.join('x'));
            assertEqual(h.canvases.length, 0, 'rejected dimensions allocate no seasonal canvas');
            assertEqual(h.r._seasonalButtonCache, undefined, 'rejected dimensions publish no owner');
        } finally { h.restore(); }
    }
});

test('render: legacy seasonal cache publication is failure atomic', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    let restoreFailure = function() {};
    try {
        h.r.draw_button(base);
        for (const mode of ['create', 'context', 'bake']) {
            const before = seasonal_cache_snapshot(h.r);
            restoreFailure = fail_seasonal_canvas(h, mode);
            h.r.draw_button(Object.assign({}, base, { wood_seed: 20 + before.entries.length }));
            restoreFailure(); restoreFailure = function() {};
            assert_seasonal_cache_unchanged(before, h.r, 'primed allocation ' + mode);
        }
        h.r.uiLayout = { scale: 2 };
        const beforeScale = seasonal_cache_snapshot(h.r);
        restoreFailure = fail_seasonal_canvas(h, 'create');
        h.r.draw_button(Object.assign({}, base, { x: 48, y: 280, w: 152, h: 112, wood_seed: 30 }));
        restoreFailure(); restoreFailure = function() {};
        assert_seasonal_cache_unchanged(beforeScale, h.r, 'failed scale-change bake');
    } finally {
        restoreFailure();
        h.restore();
    }
});

test('render: cold full-face presentation failure preserves the undefined owner', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    const originalDraw = h.mainCtx.drawImage;
    try {
        const before = seasonal_cache_snapshot(h.r);
        h.mainCtx.drawImage = function() { throw new Error('forced cold face presentation failure'); };
        let thrown = false;
        try { h.r.draw_button(base); } catch (e) { thrown = true; }
        assertTrue(thrown, 'the cold presentation error reaches the caller');
        assertEqual(h.canvases.length, 1, 'the cold staged face bake really happened');
        assert_seasonal_cache_unchanged(before, h.r, 'cold presentation failure');
        assertEqual(h.r._seasonalButtonCache, undefined, 'cold presentation failure installs no owner');
    } finally {
        h.mainCtx.drawImage = originalDraw;
        h.restore();
    }
});

test('render: cold direct draw failures preserve the complete owner snapshot', () => {
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    for (const preparedFallback of [false, true]) {
        const h = preparedFallback ? seasonal_face_harness() : seasonal_transform_harness();
        const originalDraw = h.mainCtx.drawImage;
        let restoreFailure = function() {};
        try {
            const before = seasonal_cache_snapshot(h.r);
            if (preparedFallback) { restoreFailure = fail_seasonal_canvas(h, 'create'); }
            h.mainCtx.drawImage = function() { throw new Error('forced cold direct draw failure'); };
            let thrown = false;
            try { h.r.draw_button(base); } catch (e) { thrown = true; }
            assertTrue(thrown, 'preparedFallback=' + preparedFallback + ': direct error reaches caller');
            assert_seasonal_cache_unchanged(before, h.r,
                'cold direct failure preparedFallback=' + preparedFallback);
            assertEqual(h.r._seasonalButtonCache, undefined,
                'preparedFallback=' + preparedFallback + ': owner remains undefined');
        } finally {
            restoreFailure();
            h.mainCtx.drawImage = originalDraw;
            h.restore();
        }
    }
});

test('render: full-face presentation failure does not publish its staged bake', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    const originalDraw = h.mainCtx.drawImage;
    try {
        h.r.draw_button(base);
        const before = seasonal_cache_snapshot(h.r), canvasBefore = h.canvases.length;
        h.mainCtx.drawImage = function() { throw new Error('forced face presentation failure'); };
        let thrown = false;
        try { h.r.draw_button(Object.assign({}, base, { wood_seed: 14 })); }
        catch (e) { thrown = true; }
        assertTrue(thrown, 'the presentation error reaches the caller');
        assertEqual(h.canvases.length, canvasBefore + 1, 'the staged face bake really happened');
        assert_seasonal_cache_unchanged(before, h.r, 'primed presentation failure');
    } finally {
        h.mainCtx.drawImage = originalDraw;
        h.restore();
    }
});

function enable_fake_clips(h) {
    h.mainCtx.beginPath = function() {};
    h.mainCtx.rect = function() {};
    h.mainCtx.clip = function() {};
    R.track_clip_context(h.mainCtx);
}

test('render: raw and unknown outer clips fail closed and restore safely', () => {
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    const h = seasonal_face_harness();
    enable_fake_clips(h);
    try {
        h.mainCtx.save();
        h.mainCtx.beginPath();
        h.mainCtx.rect(0.5, 140.5, 300, 20.25);
        h.mainCtx.clip(); // raw clip: deliberately no canonical rectangle registration
        h.r.draw_button(base);
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 0, 'a raw clip bypasses the full-face cache');
        assertTrue(h.mainCalls.filter(c => c.type === 'fillRect').length > 100,
            'raw clip uses direct seasonal rasterization');

        const inner = h.r.clip_rect(0, 0, 300, 300);
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 0, 'a known inner clip does not hide an unknown outer clip');
        h.r.restore_scroll_clip(inner);
        h.mainCtx.restore();
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 1, 'restoring the raw clip restores safe caching');
    } finally { h.restore(); }
});

test('render: an unregistered destination context fails closed', () => {
    const h = seasonal_face_harness();
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    try {
        h.r.ctx = Object.assign({}, h.mainCtx); // no WeakMap registration for this object
        h.r.draw_button(base);
        h.r.draw_button(base);
        assertEqual(h.canvases.length, 0, 'an unregistered context never proves clip-free');
        assertTrue(h.mainCalls.filter(c => c.type === 'fillRect').length > 100,
            'unregistered context retains the direct renderer');
    } finally { h.restore(); }
});

test('render: active clips bypass unsafe legacy faces and permit contained faces', () => {
    const base = { x: 24, y: 140, w: 76, h: 56, wood: true, wood_seed: 13, theme: 'winter' };
    const intersecting = seasonal_face_harness();
    enable_fake_clips(intersecting);
    try {
        const clipped = intersecting.r.clip_rect(0, 100, 300, 40);
        intersecting.r.draw_button(base);
        intersecting.r.draw_button(base);
        assertEqual(intersecting.canvases.length, 0, 'a clip through the face keeps the direct renderer');
        assertTrue(intersecting.mainCalls.filter(c => c.type === 'fillRect').length > 100,
            'the clipped fallback really rasterizes seasonal details');
        intersecting.r.restore_scroll_clip(clipped);
        intersecting.r.draw_button(base);
        assertEqual(intersecting.canvases.length, 1, 'removing the clip re-enables the face cache');
    } finally { intersecting.restore(); }

    const contained = seasonal_face_harness();
    enable_fake_clips(contained);
    try {
        const clipped = contained.r.clip_rect(0, 0, 300, 300);
        contained.r.draw_button(base);
        assertEqual(contained.canvases.length, 1, 'a fully contained face retains caching');
        contained.r.restore_scroll_clip(clipped);
    } finally { contained.restore(); }
});

test('render: softened corners hold on the raster — corners untouched, overlays painted once', () => {
    function buttonRaster(scale, opts) {
        const rc = raster_ctx(160, 80);
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return rc.ctx; } });
        r.atlas = null; r.frames = {};
        if (scale > 1) { r.uiLayout = { scale: scale }; }
        r.draw_button(Object.assign({ x: 10, y: 20, w: 120, h: 36 }, opts || {}));
        return rc;
    }
    const X = 10, Y = 20, W = 120, H = 36;
    const inCorner = (xx, yy, rr) =>
        (xx < X + rr || xx >= X + W - rr) && (yy < Y + rr || yy >= Y + H - rr);

    // Corners untouched at scales 1/2/3 (total coverage 0 in each corner
    // square), edge just inside the notch painted.
    [1, 2, 3].forEach(scale => {
        const rc = buttonRaster(scale);
        const cov = coverage(rc, null);
        const rr = Math.max(1, Math.round(R.UI_CORNER_R * scale));
        [[X, Y], [X + W - rr, Y], [X, Y + H - rr], [X + W - rr, Y + H - rr]].forEach(c => {
            for (let dy = 0; dy < rr; dy++) {
                for (let dx = 0; dx < rr; dx++) {
                    assertEqual(cov[(c[1] + dy) * rc.w + c[0] + dx], 0,
                        'scale ' + scale + ' corner ' + (c[0] + dx) + ',' + (c[1] + dy) + ' untouched');
                }
            }
        });
        assertTrue(cov[Y * rc.w + X + rr] > 0, 'scale ' + scale + ': edge inside the notch painted');
    });

    // Disabled buttons composite via the shared scratch: the face renders
    // at FULL opacity there (border still skips corners) and blits ONCE on
    // the main context at 0.35 — drawing each overlapping layer at reduced
    // alpha would double-composite them.
    [1, 2].forEach(scale => {
        const mainRc = raster_ctx(160, 80);
        const scratchRc = raster_ctx(160, 80);
        mainRc.ctx.globalAlpha = 1;
        const blits = [];
        mainRc.ctx.drawImage = function() {
            blits.push({ alpha: mainRc.ctx.globalAlpha, args: Array.prototype.slice.call(arguments) });
        };
        const origDoc = globalThis.document;
        globalThis.document = { createElement: function() {
            return { width: 0, height: 0, getContext: function() { return scratchRc.ctx; } };
        } };
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainRc.ctx; } });
        r.atlas = null; r.frames = {};
        if (scale > 1) { r.uiLayout = { scale: scale }; }
        try {
            r.draw_button({ x: 10, y: 20, w: 120, h: 36, disabled: true });
        } finally {
            globalThis.document = origDoc;
        }
        // Scratch origin is (0, 0): same corner mask as the enabled face.
        const cov = coverage(scratchRc, '#5b4636');
        const rr = Math.max(1, Math.round(R.UI_CORNER_R * scale));
        for (let yy = 0; yy < H; yy++) {
            for (let xx = 0; xx < W; xx++) {
                const inCornerS = (xx < rr || xx >= W - rr) && (yy < rr || yy >= H - rr);
                assertEqual(cov[yy * scratchRc.w + xx], inCornerS ? 0 : 1,
                    'scale ' + scale + ' disabled border coverage on scratch at ' + xx + ',' + yy);
            }
        }
        assertEqual(coverage(mainRc, '#5b4636').every(v => v === 0), true,
            'scale ' + scale + ': no border fills on the main context');
        assertEqual(blits.length, 1, 'scale ' + scale + ': exactly one composite blit');
        assertEqual(blits[0].alpha, 0.35, 'scale ' + scale + ': composite at 0.35');
        assertDeepEqual(blits[0].args.slice(5), [X, Y, W, H],
            'scale ' + scale + ': composite blits the scratch 1:1 at the button position');
        assertEqual(mainRc.ctx.globalAlpha, 1, 'scale ' + scale + ': globalAlpha restored');
    });

    // The selected ring paints its texels exactly once (disjoint bands).
    [1, 2].forEach(scale => {
        const rc = buttonRaster(scale, { selected: true });
        const cov = coverage(rc, '#f2c14e');
        const rr = Math.max(1, Math.round(R.UI_CORNER_R * scale));
        const t = Math.max(1, Math.round(2 * scale));
        for (let yy = Y; yy < Y + H; yy++) {
            for (let xx = X; xx < X + W; xx++) {
                const inRing = xx < X + t || xx >= X + W - t || yy < Y + t || yy >= Y + H - t;
                assertEqual(cov[yy * rc.w + xx], (inRing && !inCorner(xx, yy, rr)) ? 1 : 0,
                    'scale ' + scale + ' ring coverage at ' + xx + ',' + yy);
            }
        }
    });

    // Pressed: the whole silhouette shifts by dy = upx(1) = 2 at scale 2.
    {
        const rc = buttonRaster(2, { pressed: true });
        const cov = coverage(rc, null);
        assertEqual(cov[Y * rc.w + X], 0, 'pressed: old corner position untouched');
        assertEqual(cov[(Y + 2) * rc.w + X], 0, 'pressed: new corner untouched');
        assertTrue(cov[(Y + 2) * rc.w + X + 2] > 0, 'pressed: edge inside the notch painted');
    }

    // Wood overlays follow the SNAPPED face rect on off-grid input.
    {
        const rc = raster_ctx(160, 80);
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return rc.ctx; } });
        r.atlas = null; r.frames = {};
        r.uiLayout = { scale: 2 };
        r.wood_texture = function() { return { width: 76, height: 56 }; };
        // Disabled wood buttons composite via the scratch (full-opacity
        // face + seasonal details, one blit at reduced alpha — no dark
        // veil). The hover wash still follows the snapped rect.
        const origDoc = globalThis.document;
        globalThis.document = { createElement: function() {
            return { width: 0, height: 0, getContext: function() {
                return { fillStyle: '', imageSmoothingEnabled: true, globalAlpha: 1,
                    fillRect: function() {}, clearRect: function() {}, drawImage: function() {} };
            } };
        } };
        rc.ctx.globalAlpha = 1;
        try {
            r.draw_button({ x: 17, y: 20, w: 76, h: 56, wood: true, wood_seed: 7, disabled: true });
        } finally {
            globalThis.document = origDoc;
        }
        // The hover wash follows the same snapped rect.
        rc.calls.length = 0;
        r.draw_wood_face(17, 20, 76, 56, true, 7);
        const wash = coverage(rc, 'rgba(255,255,255,0.10)');
        assertEqual(wash[20 * rc.w + 18], 0, 'wash corner untouched');
        assertEqual(wash[20 * rc.w + 20], 1, 'wash edge painted once');
        assertEqual(wash[30 * rc.w + 40], 1, 'wash middle painted once');
        assertTrue(wash.every(v => v <= 1), 'wash never double-paints');
    }

    // Tiny selected buttons: ring fills keep positive dimensions.
    [[5, 20], [1, 20]].forEach(dim => {
        const rc = buttonRaster(1, { x: 20, y: 20, w: dim[0], h: dim[1], selected: true });
        rc.calls.forEach(call => {
            if (call[0] === 'fill' && call[5] === '#f2c14e') {
                assertTrue(call[3] > 0 && call[4] > 0,
                    'ring fill positive dims at ' + dim + ': ' + JSON.stringify(call));
            }
        });
    });

    // Guide preview with a real scene: the frame fill skips the corners and
    // the final strokeRect is emitted centered on the box edge.
    {
        const rc = raster_ctx(200, 200);
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return rc.ctx; } });
        r.atlas = null; r.frames = {};
        r._guide_grass_field = function() { return null; }; // no document bake in Node
        const scene = { w: 2, h: 2, worldW: 64, worldH: 64, items: [], ground: [] };
        r.draw_guide_preview({ x: 20, y: 20, w: 64, h: 64 }, scene);
        const strokes = rc.calls.filter(c => c[0] === 'stroke');
        assertEqual(strokes.length, 1, 'one final strokeRect');
        assertDeepEqual(strokes[0].slice(1, 5), [20, 20, 64, 64], 'stroke centered on the box edge');
        assertEqual(strokes[0][5], Math.max(1, r.upx(2)), 'stroke lineWidth = border');
        const frameFills = rc.calls.filter(c => c[0] === 'fill' && c[5] === '#5b4636').slice(0, 3);
        assertDeepEqual(frameFills.map(c => c.slice(1, 5)), [
            [19, 18, 66, 68], [18, 19, 1, 66], [85, 19, 1, 66]
        ], 'guide frame fill skips the corners');
    }
});

test('render: danger face keeps WCAG AA contrast with its label in both states', () => {
    // WCAG relative luminance and contrast ratio, computed from the same
    // hex values draw_button uses (pinned above).
    function luminance(hex) {
        const c = [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16) / 255)
            .map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
    function contrast(a, b) {
        const hi = Math.max(luminance(a), luminance(b));
        const lo = Math.min(luminance(a), luminance(b));
        return (hi + 0.05) / (lo + 0.05);
    }
    const label = '#fff6e2';
    assertTrue(contrast(label, '#b03e3e') >= 4.5,
        'normal danger face contrast: ' + contrast(label, '#b03e3e').toFixed(2));
    assertTrue(contrast(label, '#bf4646') >= 4.5,
        'hover danger face contrast: ' + contrast(label, '#bf4646').toFixed(2));
    assertTrue(luminance('#bf4646') > luminance('#b03e3e'), 'hover still brightens the face');
});

test('render: wood bakes at virtual resolution and upscales by the integer UI scale', () => {
    // Uniform pixel scaling: at UI scale 2 a 76x56 frame-px button bakes a
    // 38x28-texel texture and blits it back at 76x56 — grain and speckles
    // are 2x2 frame px, the same chunk size as the text on the plank.
    const bakes = [], draws = [];
    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        const cv = { width: 0, height: 0, getContext: function() {
            return { imageSmoothingEnabled: true, fillStyle: '',
                fillRect: function() { bakes.push(Array.prototype.slice.call(arguments)); },
                clearRect: function() { bakes.push(Array.prototype.slice.call(arguments)); } };
        } };
        return cv;
    } };
    try {
        const ctx = { drawImage: function() { draws.push(Array.prototype.slice.call(arguments)); },
            fillRect: function() {}, strokeRect: function() {} };
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
        r.uiLayout = { scale: 2 };
        r.draw_wood_face(24, 140, 76, 56, false, 7);
        const cv = draws[0][0];
        assertEqual(cv.width, 38, 'baked at virtual width (76 / 2)');
        assertEqual(cv.height, 28, 'baked at virtual height (56 / 2)');
        assertDeepEqual(draws[0].slice(1), [24, 140, 76, 56], 'blit upscales to the frame-px rect');
        assertTrue(bakes.length > 20, 'the virtual-res bake still draws grain');
        // Every bake mark stays inside the 38x28 virtual canvas.
        assertTrue(bakes.every(function(call) {
            return call[0] >= 0 && call[1] >= 0 && call[0] + call[2] <= 38 && call[1] + call[3] <= 28;
        }), 'every mark stays inside the virtual canvas');
        // Off-grid input snaps to the virtual grid (deviation <= half a pixel).
        r.draw_wood_face(25, 141, 77, 57, false, 7);
        assertDeepEqual(draws[1].slice(1), [26, 142, 78, 58], 'dest snapped to the scale-2 grid');
    } finally {
        globalThis.document = origDocument;
    }
});

test('render: button icon + label center as a group on both axes (boutique buy buttons)', () => {
    const draws = [], translates = [];
    const ctx = {
        fillStyle: '', strokeStyle: '', lineWidth: 1, filter: 'none', globalAlpha: 1,
        fillRect: function() {}, strokeRect: function() {},
        save: function() {}, restore: function() {},
        translate: function(x, y) { translates.push([x, y]); },
        rotate: function() {},
        drawImage: function() { draws.push(Array.prototype.slice.call(arguments)); }
    };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r.atlas = { fake: true };
    r.frames = { 'coin-1': { x: 442, y: 0, w: 16, h: 16 } };
    r.font_tint = function() { return { fakeFont: true }; };
    // text_canvas needs a document; provide a fake one whose offscreen
    // context accepts drawImage (glyph rendering) without recording.
    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        return { width: 0, height: 0, getContext: function() {
            return { imageSmoothingEnabled: true, filter: 'none', globalAlpha: 1, fillStyle: '',
                drawImage: function() {}, fillRect: function() {}, clearRect: function() {} };
        } };
    } };
    const GH = R.FONT_GH, GW = R.FONT_GW;
    try {
        r.draw_button({ x: 440, y: 105, w: 72, h: 32, label: '15', icon: 'coin-1' });
        assertDeepEqual(translates, [[469, 121]], 'icon centered on the button center (476, 121)');
        // draws[0] = icon (9-arg), draws[1] = text canvas blit (3-arg: canvas, dx, dy).
        // The whole label is one blit now; its top-left is the text origin.
        const textBlit = draws[1];
        assertEqual(textBlit.length, 3, 'text is a single 3-arg canvas blit');
        const textX = textBlit[1], textTop = textBlit[2];
        const textCy = textTop + GH / 2;
        assertTrue(textTop > 121 - 8, 'label NOT top-aligned with the 16px icon (the old bug: price rode high)');
        assertTrue(Math.abs(textCy - 121) <= 0.5, 'label vertically centered on the button');
        // Group centering: icon left edge (469 - 8) to text right edge (textX + textWidth).
        const textW = r.text_width('15', 1, false);
        const groupCx = (469 - 8 + textX + textW) / 2;
        assertTrue(Math.abs(groupCx - 476) <= 0.5, 'icon+label group horizontally centered');

        translates.length = 0; draws.length = 0;
        const blitAlphas = [];
        const origDrawImage = ctx.drawImage;
        ctx.drawImage = function() {
            blitAlphas.push(ctx.globalAlpha);
            return origDrawImage.apply(this, arguments);
        };
        r.draw_button({ x: 440, y: 105, w: 72, h: 32, label: 'Possédé', disabled: true });
        ctx.drawImage = origDrawImage;
        // draws[0] = face composite (9-arg) at 0.35, draws[1] = label blit
        // (3-arg) at DISABLED_LABEL_ALPHA — same centered line as with icon.
        assertEqual(draws[0].length, 9, 'disabled face composites as one 9-arg blit');
        assertEqual(blitAlphas[0], 0.35, 'face composite at DISABLED_BUTTON_ALPHA (0.35)');
        assertEqual(draws[1].length, 3, 'label is a single 3-arg canvas blit');
        assertEqual(blitAlphas[1], 0.45, 'disabled label at DISABLED_LABEL_ALPHA (0.45)');
        assertEqual(draws[1][2], textTop, 'icon and no-icon labels share the same centered line');
        assertEqual(ctx.globalAlpha, 1, 'globalAlpha restored after the disabled button');
    } finally {
        globalThis.document = origDocument;
    }
});

test('render: a multi-event batch marks the board dirty — ONE rebuild per flush', () => {
    const r = new R.Renderer(fake_canvas());
    let rebuilds = 0;
    r.redraw_board = function() { rebuilds++; };
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    r.apply_events([{ kind: 'move', x: 1, y: 1, carrot: true, coin: 2, coin_value: 25,
        vegetable: 'radis', aimant_coins: [{ x: 2, y: 1, tier: 1, value: 10 }],
        katana: { cut: [{ x: 3, y: 1 }] }, mines_armed: [{ x: 4, y: 1 }],
        arrow_consumed: 0, toggle: { x: 1, y: 1, flipped: 6 } }]);
    assertEqual(rebuilds, 0, 'no rebuild during the event batch');
    assertTrue(r.boardDirty === true, 'board marked dirty');
    r.flush_board();
    assertEqual(rebuilds, 1, 'exactly ONE rebuild for the whole batch');
    assertTrue(r.boardDirty === false, 'dirty flag cleared');
    r.flush_board();
    assertEqual(rebuilds, 1, 'a clean flush rebuilds nothing');
    r.apply_events([{ kind: 'launch' }]);
    assertEqual(rebuilds, 1, 'launch does not rebuild either');
    assertTrue(r.boardDirty === true);
    r.flush_board();
    assertEqual(rebuilds, 2);
    r.sync();
    assertEqual(rebuilds, 3, 'sync rebuilds immediately');
    assertTrue(r.boardDirty === false);
});

test('render: a bounce collapses the interpolation pair — no stale-glide replay (bush teleport fix)', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 3, state: 'running', x: 2, y: 3, mine_state: {} };
    const from = r.cell_px(1, 3), to = r.cell_px(2, 3);
    r.toudou.fx = from.x; r.toudou.fy = from.y;
    r.toudou.tx = to.x;   r.toudou.ty = to.y;
    r.apply_events([{ kind: 'bounce', x: 2, y: 3, dir: 3 }]);
    const cur = r.cell_px(2, 3);
    assertEqual(r.toudou.fx, cur.x, 'fx collapsed to the current cell');
    assertEqual(r.toudou.tx, cur.x, 'tx collapsed to the current cell');
    assertEqual(r.toudou.fy, cur.y, 'fy collapsed to the current cell');
    assertEqual(r.toudou.ty, cur.y, 'ty collapsed to the current cell');
    assertEqual(r.toudou.targetAngle, 180, 'targetAngle follows the reversed dir (3 -> 180 deg)');
});

test('render: sprite_glow is a no-op without shadowBlur (never draws the ghost duplicate)', () => {
    const r = new R.Renderer(fake_canvas());
    r.frames = { veg: { x: 0, y: 0, w: 8, h: 8 } };
    r.atlas = {};
    let drew = false;
    r.ctx.drawImage = function() { drew = true; };
    r.sprite_glow('veg', 0, 0, 8, 8);
    assertEqual(drew, false, 'no glow drawn when shadowBlur is unsupported');
});

test('render: sprite_glow bakes at virtual resolution and upscales by an integer factor (uniform pixel scaling)', () => {
    // The chunky-halo model: the bake rasterizes at VIRTUAL-pixel resolution
    // (blur in virtual px, NOT scaled by the CTM) and the blit upscales by k
    // (backing px per virtual px), an integer on integer-dpr displays — the
    // halo is made of the same chunky pixels as the sprite. The cache key
    // carries no scale: board (u=1) and menu (u=uiLayout.scale) calls with
    // the same virtual size share one entry.
    const mainCalls = [];
    // Board at zoom 2, baseScale 1: m.a = 2, u = 1 -> k = 2.
    const m = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 };
    const mainCtx = { shadowBlur: 0, shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
        imageSmoothingEnabled: true, globalAlpha: 1,
        save: function() {}, restore: function() {},
        getTransform: function() { return m; },
        drawImage: function() { mainCalls.push(Array.prototype.slice.call(arguments)); } };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
    r.frames = { carrot: { x: 0, y: 0, w: 16, h: 16 } };
    r.atlas = { fakeAtlas: true };

    const bakes = [];
    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        const bake = { canvas: null, ctx: null, calls: [] };
        const ctx = { imageSmoothingEnabled: true, globalAlpha: 1, shadowBlur: 0,
            shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
            drawImage: function() { bake.calls.push(Array.prototype.slice.call(arguments)); } };
        const cv = { width: 0, height: 0, getContext: function() { return ctx; } };
        bake.canvas = cv; bake.ctx = ctx;
        bakes.push(bake);
        return cv;
    } };
    try {
        r.sprite_glow('carrot', 10, 20, 24, 24);
        assertEqual(bakes.length, 2, 'one extraction + one bake');
        const blur = 7;                       // GLOW_SHADOW_BLUR_BASE, VIRTUAL px
        const pad = blur * 2 + 2;
        const k = 2;                          // m.a * u
        const x = bakes[0], b = bakes[1];
        // _glowSource: the frame is extracted standalone, WITHOUT shadow, so
        // WebKit casts the silhouette shadow instead of the atlas sub-rect.
        assertEqual(x.canvas.width, 16, 'extraction at native frame width');
        assertEqual(x.canvas.height, 16, 'extraction at native frame height');
        assertEqual(x.ctx.shadowBlur, 0, 'extraction sets no shadow');
        assertDeepEqual(x.calls[0].slice(1), [0, 0, 16, 16, 0, 0, 16, 16],
            'extraction copies the frame 1:1 out of the atlas');
        assertEqual(b.calls[0][0], x.canvas,
            'bake draws from the extracted canvas, not the atlas sub-rect');
        assertEqual(b.canvas.width, 24 + pad * 2, 'baked canvas at VIRTUAL size (dw / u)');
        assertEqual(b.canvas.height, 24 + pad * 2, 'baked canvas at VIRTUAL size (dh / u)');
        assertEqual(b.ctx.shadowBlur, blur, 'bake blur in virtual px (not scaled by k)');
        assertEqual(b.ctx.imageSmoothingEnabled, false, 'bake keeps the pixel-art sampling');
        assertDeepEqual(b.calls[0].slice(1), [0, 0, 16, 16, pad, pad, 24, 24],
            'bake draws the sprite at virtual size inside the padding');

        assertEqual(mainCalls.length, 1, 'one blit on the main ctx');
        const blit = mainCalls[0];
        assertEqual(blit.length, 5, 'blit with an explicit dest size');
        const devX = m.a * blit[1] + m.e, devW = m.a * blit[3];
        assertEqual(devX, Math.round(m.a * 10 + m.e) - pad * k,
            'device dest x = snapped sprite pos - pad*k (whole backing px)');
        assertEqual(devW, b.canvas.width * k,
            'device dest width = baked width * k (integer upscale, not 1:1)');
        assertEqual(devX + pad * k, Math.round(m.a * 10 + m.e),
            'baked sprite lands exactly on the caller x (padding cancels)');

        r.sprite_glow('carrot', 10, 20, 24, 24);
        assertEqual(bakes.length, 2, 'same virtual size reuses extraction and bake caches');
        // Menu-style call: u = 2 (UI scale), dw = 48 frame px -> same 24
        // virtual px -> THE SAME cache entry (scale-independent key).
        r.sprite_glow('carrot', 10, 20, 48, 48, 2);
        assertEqual(bakes.length, 2, 'menu call with the same virtual size shares the bake');
        assertEqual(mainCalls.length, 3, 'every call blits exactly once');
        const menuBlit = mainCalls[2];
        assertEqual(m.a * menuBlit[3], b.canvas.width * (m.a * 2),
            'menu blit upscales by k = m.a * u');
    } finally {
        globalThis.document = origDocument;
    }
});

test('render: sprite_glow cache stores the baked canvas directly, keyed by sprite + virtual size', () => {
    // Thermos review: the cache value shape changed (entries used to wrap
    // { canvas, pad }) and debug/glow.html broke silently — no test pinned
    // the shape. Pin the contract the debug page consumes: the entry IS the
    // canvas, the key carries only (sprite, virtual size), and the padding
    // is derivable from the canvas dims — pad = (W - bw) / 2 = GLOW_PAD.
    const mainCtx = { shadowBlur: 0, shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
        imageSmoothingEnabled: true, globalAlpha: 1,
        save: function() {}, restore: function() {},
        getTransform: function() { return { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }; },
        drawImage: function() {} };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
    r.frames = { carrot: { x: 0, y: 0, w: 16, h: 16 } };
    r.atlas = { fakeAtlas: true };
    let bakes = 0;
    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        bakes++;
        const ctx = { imageSmoothingEnabled: true, globalAlpha: 1, shadowBlur: 0,
            shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
            drawImage: function() {} };
        return { width: 0, height: 0, getContext: function() { return ctx; } };
    } };
    try {
        r.sprite_glow('carrot', 10, 20, 24, 24);
        const keys = Object.keys(r._glowCache);
        assertDeepEqual(keys, ['carrot|24x24'], 'the key carries only sprite + virtual size');
        const entry = r._glowCache[keys[0]];
        assertTrue(!!entry && typeof entry.getContext === 'function',
            'the cache entry is the baked canvas itself (no wrapper object)');
        const GLOW_PAD = 7 * 2 + 2;   // GLOW_BLUR * 2 + 2 (sprites.mjs constants)
        assertEqual(entry.width, 24 + GLOW_PAD * 2, 'canvas = virtual width + GLOW_PAD per side');
        assertEqual(entry.height, 24 + GLOW_PAD * 2, 'canvas = virtual height + GLOW_PAD per side');
        assertEqual((entry.width - 24) / 2, GLOW_PAD,
            'pad derivable from the canvas dims — the way debug/glow.html reads it');
        const bakesBefore = bakes;
        r.sprite_glow('carrot', 0, 0, 24, 24);
        assertEqual(bakes, bakesBefore, 'same virtual size -> cache hit, no rebake');
    } finally {
        globalThis.document = origDocument;
    }
});

test('render: sprite_glow snaps the blit to the backing-pixel grid under a translated CTM (iOS fractional-translation bug)', () => {
    // Regression (kept under the virtual-pixel model): sprite_glow computed
    // the blit position from the scale alone, ignoring the CTM translation
    // components (camera, safe-area frame, world offset). With a fractional
    // translation the blit landed on a half-pixel boundary and nearest-
    // neighbor sampling turned the halo into a square. The fix reads the
    // full CTM via getTransform() and snaps the device-space dest rect to
    // whole backing px, same strategy as _snap_rect_to_backing (sprite()).
    const mainCalls = [];
    // iPhone board: baseScale 1 * zoom 2, camera at a fractional offset.
    const m = { a: 2, b: 0, c: 0, d: 2, e: 0.5, f: 1.25 };
    const mainCtx = { shadowBlur: 0, shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
        imageSmoothingEnabled: false, globalAlpha: 1,
        save: function() {}, restore: function() {},
        getTransform: function() { return m; },
        drawImage: function() { mainCalls.push(Array.prototype.slice.call(arguments)); } };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
    r.frames = { carrot: { x: 0, y: 0, w: 16, h: 16 } };
    r.atlas = { fakeAtlas: true };

    const bakes = [];
    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        const bake = { canvas: null, ctx: null, calls: [] };
        const ctx = { imageSmoothingEnabled: true, globalAlpha: 1, shadowBlur: 0,
            shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
            drawImage: function() { bake.calls.push(Array.prototype.slice.call(arguments)); } };
        const cv = { width: 0, height: 0, getContext: function() { return ctx; } };
        bake.canvas = cv; bake.ctx = ctx;
        bakes.push(bake);
        return cv;
    } };
    try {
        r.sprite_glow('carrot', 10.3, 20.7, 24, 24);
        assertEqual(bakes.length, 2, 'one extraction + one bake');
        const b = bakes[1];
        const blur = 7;                       // virtual px
        const pad = blur * 2 + 2;
        const k = m.a;                        // u = 1 (board)
        assertEqual(b.canvas.width, 24 + pad * 2, 'baked width at virtual size (dw / u)');
        assertEqual(b.ctx.shadowBlur, blur, 'bake blur in virtual px');

        assertEqual(mainCalls.length, 1, 'one blit on the main ctx');
        const blit = mainCalls[0];
        // Device-space dest rect must be integer-aligned for a crisp upscale.
        const devX = m.a * blit[1] + m.e;
        const devY = m.d * blit[2] + m.f;
        const devW = m.a * blit[3];
        const devH = m.d * blit[4];
        assertEqual(devX, Math.round(devX), 'device dest x is a whole backing px');
        assertEqual(devY, Math.round(devY), 'device dest y is a whole backing px');
        assertEqual(devW, b.canvas.width * k, 'device dest width = baked width * k');
        assertEqual(devH, b.canvas.height * k, 'device dest height = baked height * k');
        // The sprite inside the glow canvas (at pad,pad, upscaled by k) must
        // land on the same device px that sprite() snaps to.
        const spriteDevX = devX + pad * k;
        const spriteDevY = devY + pad * k;
        assertEqual(spriteDevX, Math.round(m.a * 10.3 + m.e),
            'glow sprite lands on the same device x as sprite()');
        assertEqual(spriteDevY, Math.round(m.d * 20.7 + m.f),
            'glow sprite lands on the same device y as sprite()');
    } finally {
        globalThis.document = origDocument;
    }
});

test('render: sprite_glow falls back to scale-only blit without getTransform', () => {
    // Without getTransform (older browsers, DOM-less test envs) the fallback
    // derives k from the caller-passed scale: board calls pass the BOARD zoom,
    // UI calls the global scale S. e = k / u is the backing px per caller
    // unit; dest size = baked * u. Fractional coordinates keep the assertions
    // sensitive to k (integer ones are k-invariant).
    const mainCalls = [];
    const mainCtx = { shadowBlur: 0, shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
        imageSmoothingEnabled: false, globalAlpha: 1,
        save: function() {}, restore: function() {},
        drawImage: function() { mainCalls.push(Array.prototype.slice.call(arguments)); } };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return mainCtx; } });
    r.frames = { carrot: { x: 0, y: 0, w: 16, h: 16 } };
    r.atlas = { fakeAtlas: true };
    r.zoom = 2;                       // UI scale 2
    r.boardZoom = 2;                  // board at board zoom 2, baseScale 1 -> k = 2

    const origDocument = globalThis.document;
    globalThis.document = { createElement: function() {
        const ctx = { imageSmoothingEnabled: true, globalAlpha: 1, shadowBlur: 0,
            shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
            drawImage: function() {} };
        return { width: 0, height: 0, getContext: function() { return ctx; } };
    } };
    try {
        r.sprite_glow('carrot', 10.3, 20.7, 24, 24, 1, r.boardZoom);
        assertEqual(mainCalls.length, 1, 'one blit');
        const blit = mainCalls[0];
        const blur = 7, pad = blur * 2 + 2, k = 2, e = k;   // u = 1
        assertEqual(blit[1], (Math.round(10.3 * e) - pad * k) / e, 'fallback blit x');
        assertEqual(blit[2], (Math.round(20.7 * e) - pad * k) / e, 'fallback blit y');
        assertEqual(blit[3], (24 + pad * 2) * 1, 'fallback dest width = baked * u');
        // Menu-style call (u = 2, UI scale): same 24-virtual-px bake, e = k / u = 1.
        r.sprite_glow('carrot', 10, 20, 48, 48, 2, r.zoom);
        const menuBlit = mainCalls[1];
        assertEqual(menuBlit[3], (24 + pad * 2) * 2, 'menu fallback dest width = baked * u');
        assertEqual(menuBlit[1], Math.round(10 * 1) - pad * k, 'menu fallback blit x (e = 1)');
        // Board call with the board zoom BELOW the UI scale (small screens):
        // the fallback follows the passed board zoom, not the global scale.
        r.boardZoom = 0.5;
        r.sprite_glow('carrot', 10.3, 20.7, 24, 24, 1, r.boardZoom);
        const smallBlit = mainCalls[2];
        const k2 = 0.5, e2 = k2;
        assertEqual(smallBlit[1], (Math.round(10.3 * e2) - pad * k2) / e2,
            'board fallback follows the passed boardZoom below the UI scale (x)');
        assertEqual(smallBlit[2], (Math.round(20.7 * e2) - pad * k2) / e2,
            'board fallback follows the passed boardZoom below the UI scale (y)');
        // No scale passed: the fallback defaults to the global UI scale.
        r.sprite_glow('carrot', 10.3, 20.7, 24, 24);
        const defaultBlit = mainCalls[3];
        assertEqual(defaultBlit[1], (Math.round(10.3 * 2) - pad * 2) / 2,
            'missing scale falls back to the UI scale (x)');
    } finally {
        globalThis.document = origDocument;
    }
});

test('render: sprite_glow direct path sets the live shadowBlur in backing px (reference)', () => {
    // Live shadows ignore the CTM: shadowBlur is already in backing-store px,
    // so the direct path multiplies the virtual-px blur by k (backing px per
    // virtual px) — the cached path reproduces the same extent by upscaling
    // its virtual-res bake by k.
    const ctx = { shadowBlur: 0, shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
        globalAlpha: 1, save: function() {}, restore: function() {},
        drawImage: function() {} };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r.frames = { carrot: { x: 0, y: 0, w: 16, h: 16 } };
    r.atlas = { fakeAtlas: true };
    r._sprite_glow_direct('carrot', 0, 0, 24, 24, 2);
    assertEqual(ctx.shadowBlur, Math.round(7 * 2), 'direct path blur for effScale 2');
    r._sprite_glow_direct('carrot', 0, 0, 24, 24, 0.3);
    assertEqual(ctx.shadowBlur, 3, 'blur clamped to GLOW_SHADOW_BLUR_MIN at small scales');
});

test('render: presentation policy resolver pins native compatibility and opt-in reduction', () => {
    const cases = [
        ['native integer', 'native', 3, 'native', 3, 3, false],
        ['native fractional', 'native', 2.625, 'native', 2.625, 1, false],
        ['native low DPR', 'native', 0.75, 'native', 0.75, 1, false],
        ['auto integer', 'auto', 3, 'auto', 3, 3, false],
        ['auto fractional', 'auto', 2.625, 'auto', 2.625, 2.625, true],
        ['auto low DPR keeps native', 'auto', 0.75, 'auto', 0.75, 1, false],
        ['performance integer', 'performance', 3, 'performance', 3, 3, true],
        ['performance fractional', 'performance', 2.625, 'performance', 2.625, 2.625, true],
        ['performance low DPR does not enlarge backing', 'performance', 0.75, 'performance', 0.75, 1, true],
        ['missing setting stays native', undefined, 2, 'native', 2, 2, false],
        ['invalid setting stays native', 'invalid', 2.625, 'native', 2.625, 1, false]
    ];
    for (const c of cases) {
        assertDeepEqual(E.resolve_render_policy(c[1], c[2]), {
            quality: c[3], dpr: c[4], renderScale: c[5], reducedPresentation: c[6]
        }, c[0]);
    }
    for (const dpr of [undefined, null, NaN, Infinity, 0, -2]) {
        assertDeepEqual(E.resolve_render_policy('native', dpr), {
            quality: 'native', dpr: 1, renderScale: 1, reducedPresentation: false
        }, 'invalid DPR falls back to 1: ' + String(dpr));
    }
});

test('render: resize preserves native scaling and applies opt-in presentation policies', () => {
    // Native keeps baseScale = dpr/renderScale (in-canvas) and renderScale
    // (CSS upscale) whole, avoiding the desktop sprite edge-column bug.
    function makeWithDpr(dpr, quality) {
        const origWindow = globalThis.window;
        globalThis.window = { devicePixelRatio: dpr, innerWidth: 800, innerHeight: 600 };
        try {
            const cv = { width: 0, height: 0,
                getContext: function() { return { imageSmoothingEnabled: true }; },
                getBoundingClientRect: function() {
                    return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
                } };
            const r = new R.Renderer(cv, quality);
            return { r: r, cv: cv };
        } finally {
            globalThis.window = origWindow;
        }
    }
    let t = makeWithDpr(2);
    assertEqual(t.r.renderScale, 2, 'dpr 2 -> renderScale 2 (baseScale = 1)');
    assertEqual(t.r.dpr / t.r.renderScale, 1, 'baseScale is a whole number');
    assertEqual(t.cv.width, 800, 'backing store = CSS px (CSS upscales by the integer dpr)');
    t = makeWithDpr(3);
    assertEqual(t.r.renderScale, 3, 'dpr 3 -> renderScale 3 (iPhone behavior unchanged)');
    assertEqual(t.cv.width, 800, 'backing = CSS px');
    t = makeWithDpr(1);
    assertEqual(t.r.renderScale, 1, 'dpr 1 -> renderScale 1');
    assertEqual(t.cv.width, 800, 'backing = CSS px = device px');
    t = makeWithDpr(1.5);
    assertEqual(t.r.renderScale, 1, 'fractional dpr -> renderScale 1 (no CSS resampling)');
    assertEqual(t.cv.width, 1200, 'backing store = device px (800 * 1.5)');
    t = makeWithDpr(2.625);
    assertEqual(t.r.renderScale, 1, 'DPR 2.625 keeps the native fractional path');
    assertEqual(t.cv.width, 2100, 'DPR 2.625 backing width = 800 * 2.625');
    assertEqual(t.cv.height, 1575, 'DPR 2.625 backing height = 600 * 2.625');
    assertEqual(t.r.dpr / t.r.renderScale, 2.625, 'native fractional baseScale');
    t = makeWithDpr(0.75);
    assertEqual(t.r.renderScale, 1, 'DPR below 1 keeps the current path');
    assertEqual(t.cv.width, 600, 'DPR 0.75 backing width = 800 * 0.75');
    assertEqual(t.cv.height, 450, 'DPR 0.75 backing height = 600 * 0.75');
    t = makeWithDpr(2.625, 'auto');
    assertEqual(t.r.renderScale, 2.625, 'opt-in automatic fractional renderScale');
    assertEqual(t.r.dpr / t.r.renderScale, 1, 'reduced fractional baseScale is identity');
    assertEqual(t.cv.width, 800, 'reduced fractional backing width = CSS px');
    assertEqual(t.cv.height, 600, 'reduced fractional backing height = CSS px');
    assertEqual(t.r.reducedPresentation, true, 'automatic fractional reduction is explicit');
    t = makeWithDpr(3, 'performance');
    assertEqual(t.r.renderScale, 3, 'performance keeps the integer backing chain');
    assertEqual(t.cv.width, 800, 'performance integer backing remains CSS px');
    assertEqual(t.r.reducedPresentation, true, 'performance forces reduction at integer DPR');
    t = makeWithDpr(0.75, 'auto');
    assertEqual(t.r.renderScale, 1, 'automatic low DPR keeps native scaling');
    assertEqual(t.r.reducedPresentation, false, 'automatic low DPR does not force reduction');
    t = makeWithDpr(0.75, 'performance');
    assertEqual(t.r.renderScale, 1, 'performance low DPR does not enlarge the backing store');
    assertEqual(t.cv.width, 600, 'performance low DPR retains native backing width');
    assertEqual(t.r.reducedPresentation, true, 'performance low DPR still forces reduction');
});

test('render: policy switches reapply resize even when geometry or backing size is unchanged', () => {
    function withDpr(dpr, run) {
        const origWindow = globalThis.window;
        globalThis.window = { devicePixelRatio: dpr, innerWidth: 800, innerHeight: 600 };
        const cv = { width: 0, height: 0,
            getContext: function() { return { imageSmoothingEnabled: true }; },
            getBoundingClientRect: function() {
                return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
            } };
        try {
            run(new R.Renderer(cv), cv);
        } finally {
            globalThis.window = origWindow;
        }
    }
    withDpr(2.625, (r, cv) => {
        assertEqual(cv.width, 2100, 'native fractional starts at device resolution');
        r.renderQuality = 'auto';
        assertEqual(r.resize(), true, 'native to automatic applies a new backing store');
        assertEqual(cv.width, 800, 'automatic fractional switches to CSS resolution');
        assertEqual(r.reducedPresentation, true, 'automatic reduction is applied');
        r.renderQuality = 'native';
        assertEqual(r.resize(), true, 'automatic to native restores device resolution');
        assertEqual(cv.width, 2100, 'native fractional backing is restored');
        assertEqual(r.reducedPresentation, false, 'native clears forced reduction');
        assertEqual(r.resize(), false, 'an unchanged policy and geometry is a no-op');
    });
    withDpr(2, (r, cv) => {
        const width = cv.width;
        r.renderQuality = 'performance';
        assertEqual(r.resize(), true, 'integer policy change applies despite equal backing size');
        assertEqual(cv.width, width, 'integer performance keeps the same backing width');
        assertEqual(r.reducedPresentation, true, 'integer performance applies its reduction flag');
        r.renderQuality = 'native';
        assertEqual(r.resize(), true, 'integer native restores the full presentation flag');
        assertEqual(r.reducedPresentation, false, 'integer native clears forced reduction');
    });
});

test('render: sprite snaps its dest rect to the backing-pixel grid', () => {
    // CTM with a fractional scale AND a fractional translation — the case
    // that used to duplicate one edge column (and bleed the adjacent atlas
    // frame, which has no gutter).
    const calls = [];
    const m = { a: 1.5, b: 0, c: 0, d: 1.5, e: 0.5, f: 0.25 };
    const ctx = { imageSmoothingEnabled: false,
        getTransform: function() { return m; },
        drawImage: function() { calls.push(Array.prototype.slice.call(arguments)); },
        fillRect: function() {} };
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
    r.frames = { carrot: { x: 0, y: 0, w: 16, h: 16 } };
    r.atlas = { fakeAtlas: true };
    r.sprite('carrot', 10.3, 20.7, 24, 24);
    assertEqual(calls.length, 1, 'one drawImage');
    const c = calls[0];
    function close(a, b, msg) { assertTrue(Math.abs(a - b) < 1e-9, msg + ': ' + a + ' vs ' + b); }
    close(m.a * c[5] + m.e, 16, 'dest x on backing px 16 (round(1.5*10.3+0.5))');
    close(m.d * c[6] + m.f, 31, 'dest y on backing px 31 (round(1.5*20.7+0.25))');
    close(m.a * c[7], 36, 'dest w on backing px 36 (round(1.5*24))');
    close(m.d * c[8], 36, 'dest h on backing px 36');
    assertDeepEqual(c.slice(1, 5), [0, 0, 16, 16], 'source rect untouched');
});

test('render: sprite keeps legacy rounding without getTransform, under rotation, or at identity', () => {
    function drawWith(ctx) {
        const calls = [];
        ctx.drawImage = function() { calls.push(Array.prototype.slice.call(arguments)); };
        const r = new R.Renderer({ width: 0, height: 0, getContext: function() { return ctx; } });
        r.frames = { carrot: { x: 0, y: 0, w: 16, h: 16 } };
        r.atlas = { fakeAtlas: true };
        r.sprite('carrot', 10.3, 20.7, 24.4, 24);
        return calls[0];
    }
    let c = drawWith({ imageSmoothingEnabled: false, fillRect: function() {} });
    assertDeepEqual(c.slice(5), [10, 21, 24, 24], 'no getTransform -> legacy caller-unit rounding');
    c = drawWith({ imageSmoothingEnabled: false, fillRect: function() {},
        getTransform: function() { return { a: 0.7, b: 0.7, c: -0.7, d: 0.7, e: 0, f: 0 }; } });
    assertDeepEqual(c.slice(5), [10, 21, 24, 24], 'rotated CTM -> snapping skipped (sprite_rot owns rotation)');
    c = drawWith({ imageSmoothingEnabled: false, fillRect: function() {},
        getTransform: function() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; } });
    assertDeepEqual(c.slice(5), [10, 21, 24, 24], 'identity CTM -> snap equals legacy rounding');
});

test('render: frame() tracks the resize streak — only real geometry changes count as a drag', () => {
    const ctx = { imageSmoothingEnabled: true, globalAlpha: 1,
        save: function() {}, restore: function() {}, scale: function() {}, translate: function() {},
        clearRect: function() {}, drawImage: function() {}, fillRect: function() {} };
    const rect = { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
    const cv = { getContext: function() { return ctx; },
        getBoundingClientRect: function() { return rect; } };
    const r = new R.Renderer(cv);
    r.screen_name = 'levels';
    r.draw = function() {};             // this test owns the streak, not drawing
    assertEqual(r.resize_streak, 0, 'no requests yet');
    // One-off resize: a real change -> streak 1 (full density kept).
    rect.width = 900; rect.right = 900;
    r.request_resize();
    r.frame(16);
    assertEqual(r.resize_streak, 1, 'one real change -> streak 1 (one-off resize keeps full density)');
    // Duplicate notification at the unchanged viewport: a no-op request that
    // neither extends nor resets the streak (thermos review: no-op requests
    // used to reach streak 2 and flip the meadow density -> rebake storm).
    r.request_resize();
    r.frame(32);
    assertEqual(r.resize_streak, 1, 'no-op request leaves the streak untouched');
    // Real drag: geometry changes on consecutive frames.
    rect.width = 950; rect.right = 950;
    r.request_resize();
    r.frame(48);
    assertEqual(r.resize_streak, 2, 'consecutive real changes -> streak 2 (active drag)');
    rect.width = 1000; rect.right = 1000;
    r.request_resize();
    r.frame(64);
    assertEqual(r.resize_streak, 3, 'the drag continues');
    // Mid-drag duplicate: the streak holds (no density flip, no rebake).
    r.request_resize();
    r.frame(80);
    assertEqual(r.resize_streak, 3, 'mid-drag duplicate keeps the streak');
    // Quiet frame: settle.
    r.frame(96);
    assertEqual(r.resize_streak, 0, 'the first quiet frame resets the streak (settle)');
    // The original bug scenario: duplicate notifications at a viewport that
    // never changes must never look like a drag.
    const r2 = new R.Renderer(cv);
    r2.screen_name = 'levels';
    r2.draw = function() {};
    r2.request_resize();
    r2.frame(16);
    r2.request_resize();
    r2.frame(32);
    assertEqual(r2.resize_streak, 0, 'no-op requests at an unchanged viewport never reach the drag threshold');
});

test('render: a pending resize is applied at the top of frame(), before the draw (no blue flash)', () => {
    // Assigning canvas.width/height clears the bitmap; if a composited frame
    // landed between that reset and the next draw, the canvas CSS background
    // (the solid blue) would show for one frame. The reset must therefore
    // happen inside the SAME frame() call as the repaint, and before it.
    const log = [];
    let w = 0, h = 0;
    const rect = { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
    const ctx = { imageSmoothingEnabled: true, globalAlpha: 1,
        save: function() {}, restore: function() {}, scale: function() {}, translate: function() {},
        clearRect: function() { log.push('clear'); },
        drawImage: function() { log.push('draw'); },
        fillRect: function() { log.push('fill'); } };
    const cv = { getContext: function() { return ctx; },
        getBoundingClientRect: function() { return rect; } };
    Object.defineProperty(cv, 'width', { get: function() { return w; },
        set: function(v) { w = v; log.push('width=' + v); } });
    Object.defineProperty(cv, 'height', { get: function() { return h; },
        set: function(v) { h = v; log.push('height=' + v); } });
    const r = new R.Renderer(cv);
    r.screen_name = 'levels';            // menu path: clearRect + draw_menu_screen
    // give the menu draw something to blit (complete per-kind cache entry)
    r.bgCache.menu = { key: null, canvas: { width: 544, height: 384 }, worldW: 544, bleed: 0,
        clouds: [], glints: [] };
    r.build_menu_bg = function() {};     // this test owns resize ordering, not bg baking
    log.length = 0;

    // No pending resize: frame() must not touch the backing store.
    r.frame(16);
    assertTrue(log.every(function(e) { return e.indexOf('width=') !== 0 && e.indexOf('height=') !== 0; }),
        'no backing-store reset without a pending resize: ' + JSON.stringify(log));

    // Pending resize with a changed box: reset AND repaint in the same call.
    log.length = 0;
    rect.width = 1024; rect.height = 768; rect.right = 1024; rect.bottom = 768;
    r.request_resize();
    r.request_resize();                  // coalesced: still a single resize
    r.frame(32);
    const wi = log.findIndex(function(e) { return e.indexOf('width=') === 0; });
    const hi = log.findIndex(function(e) { return e.indexOf('height=') === 0; });
    const ci = log.findIndex(function(e) { return e === 'clear'; });
    const di = log.findIndex(function(e) { return e === 'draw'; });
    assertTrue(wi >= 0 && hi >= 0, 'the pending resize reset the backing store: ' + JSON.stringify(log));
    assertEqual(w, 1024, 'backing width follows the new box');
    assertEqual(h, 768, 'backing height follows the new box');
    assertTrue(ci > wi && ci > hi, 'the repaint starts after the reset, in the same call: ' + JSON.stringify(log));
    assertTrue(di > ci, 'content is drawn after the clear, in the same call');
    assertEqual(log.filter(function(e) { return e.indexOf('width=') === 0; }).length, 1,
        'coalesced requests reset the backing store exactly once');
});

test('render: M11 one-shots expire after their ANIMS-derived duration, even with a large dt', () => {
    const r = new R.Renderer(fake_canvas());
    assertEqual(R.anim_duration('toudou_turn'), 125, 'turn duration derived from ANIMS');
    r.toudou_anim('toudou_turn');
    assertEqual(r.toudou.animT, 0, 'a fresh one-shot starts at t=0 (not pre-aged)');
    r.update_toudou_anim(100);
    assertEqual(r.toudou.anim, 'toudou_turn', 'turn still alive at 100ms');
    r.update_toudou_anim(100);
    assertEqual(r.toudou.anim, 'toudou_idle', 'turn expired back to idle at 200ms');
    r.toudou_anim('toudou_eat', 'toudou_win');
    r.update_toudou_anim(500);
    assertEqual(r.toudou.anim, 'toudou_win', 'eat expired into its animThen');
    assertEqual(r.toudou.animThen, null, 'animThen consumed');
    const poofMs = R.anim_duration('toudou_poof');
    r.toudou.poof = { x: 10, y: 10, t: 0 };
    r.update_toudou_anim(poofMs - 1);
    assertTrue(!!r.toudou.poof, 'poof visual still alive just before its duration');
    r.update_toudou_anim(2);
    assertEqual(r.toudou.poof, null, 'poof visual cleared after its ANIMS duration (' + poofMs + 'ms)');
    // dizzy/win are NOT one-shots (ANIMS loop === true): they loop until an
    // event resets them
    r.toudou_anim('toudou_dizzy');
    r.update_toudou_anim(10000);
    assertEqual(r.toudou.anim, 'toudou_dizzy', 'dizzy loops past any duration');
});

test('render: a directional one-shot expires on its DIR list duration (anim_duration dir-aware)', () => {
    const r = new R.Renderer(fake_canvas());
    // synthetic anim: base list 2 frames @ 10 fps (200 ms), up list 3 frames
    // (300 ms) — the expiry must follow the list actually playing
    R.ANIMS.toudou_testdir = { frames: ['toudou-idle', 'toudou-idle-f2'], fps: 10, loop: false,
        dirs: { up: ['toudou-idle', 'toudou-idle-f2', 'toudou-win'] } };
    try {
        r.toudou_anim('toudou_testdir');
        r.update_toudou_anim(250, 'up');
        assertEqual(r.toudou.anim, 'toudou_testdir', 'facing up: still alive past the base 200 ms');
        r.update_toudou_anim(100, 'up');
        assertEqual(r.toudou.anim, 'toudou_idle', 'facing up: expired at the up list 300 ms');
        r.toudou_anim('toudou_testdir');
        r.update_toudou_anim(250, 'down');
        assertEqual(r.toudou.anim, 'toudou_idle', 'facing down: expired at the base 200 ms');
    } finally {
        delete R.ANIMS.toudou_testdir;
    }
});

test('render: M11b world FX anims — play_fx one-shots expire on their ANIMS duration and draw centered', () => {
    const r = new R.Renderer(fake_canvas());
    R.ANIMS.fx_test = { frames: ['toudou-idle', 'toudou-idle-f2'], fps: 10, loop: false };
    try {
        r.play_fx('fx_test', 100, 50);
        r.play_fx('nope', 0, 0); // unknown anim: no-op, never a crash
        r.play_fx('coin_spin_1', 0, 0);
        assertEqual(r.fxAnims.length, 1, 'one FX started, unknown/looping anims ignored');
        assertEqual(r.fxAnims[0].t, 0, 'a fresh FX starts at t=0');
        assertEqual(r.fxAnims[0].layer, 'over', 'default layer is over (ANIMS metadata)');
        const drawn = [];
        r.sprite = function(name, dx, dy, dw, dh) { drawn.push([name, dx, dy, dw, dh]); };
        r.frames = { 'toudou-idle': { x: 0, y: 0, w: 24, h: 24 }, 'toudou-idle-f2': { x: 0, y: 0, w: 24, h: 24 } };
        r.draw_fx_anims();
        assertDeepEqual(drawn, [['toudou-idle', 88, 38, 24, 24]], 'f1 drawn centered at (100,50)');
        r.update_fx_anims(150);
        drawn.length = 0;
        r.draw_fx_anims();
        assertDeepEqual(drawn, [['toudou-idle-f2', 88, 38, 24, 24]], 't=150 -> f2 (10 fps)');
        r.update_fx_anims(100);
        assertEqual(r.fxAnims.length, 0, 'FX expired at its 200 ms duration');
        drawn.length = 0;
        r.draw_fx_anims();
        assertEqual(drawn.length, 0, 'nothing drawn once expired');
        const r2 = new R.Renderer(fake_canvas());
        assertEqual(r2.fxAnims.length, 0, 'a fresh renderer starts with no FX');
    } finally {
        delete R.ANIMS.fx_test;
    }
});

test('render: M11b carrot pop mirrors on carrot_flipped cells (play_fx flip + draw path)', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; }; // deterministic
    r.resync_pickups = function() {};
    r.carrot_flip_at = function() { return true; };
    r.apply_events([{ kind: 'move', x: 2, y: 1, dir: 1, carrot: true }]);
    const pop = r.fxAnims.filter(function(f) { return f.name === 'fx_carrot_pop'; })[0];
    assertTrue(!!pop, 'pop FX started');
    assertEqual(pop.flip, true, 'pop carries the cell flip');
    const calls = [];
    r.ctx = {
        save: function() { calls.push('save'); },
        translate: function(x, y) { calls.push('translate:' + x + ',' + y); },
        scale: function(x, y) { calls.push('scale:' + x + ',' + y); },
        restore: function() { calls.push('restore'); }
    };
    const drawn = [];
    r.sprite = function(name, dx, dy, dw, dh) { drawn.push([name, dx, dy, dw, dh]); };
    r.frames = { 'carrot': { x: 0, y: 0, w: 24, h: 24 } };
    r.draw_fx_anims(true);
    assertDeepEqual(calls, ['save', 'translate:64,32', 'scale:-1,1', 'restore'],
        'mirror transform around the cell center (2*32, 1*32)');
    assertDeepEqual(drawn[0], ['carrot', -12, -12, 24, 24], 'pop sprite drawn in local mirrored space');
});

test('render: M11b slice 3 wiring — slash arc at each cut cell, boom anim on mine explosion', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; }; // deterministic
    r.resync_pickups = function() {};
    r.apply_events([{ kind: 'move', x: 1, y: 1, dir: 1, katana: { cut: [{ x: 2, y: 1 }, { x: 3, y: 1 }] } }]);
    const slashes = r.fxAnims.filter(function(f) { return f.name === 'fx_slash'; });
    assertEqual(slashes.length, 2, 'one slash anim per cut cell');
    assertDeepEqual([slashes[0].x, slashes[0].y], [64, 32], 'slash at cut cell (2*32, 1*32)');
    assertDeepEqual([slashes[1].x, slashes[1].y], [96, 32], 'slash at cut cell (3*32, 1*32)');
    assertTrue(r.texts.some(function(t) { return t.text === 'Coupé !'; }), 'Coupé ! text kept');
    assertTrue(r.shakeT > 0, 'shake kept');
    r.fxAnims = [];
    r.apply_events([{ kind: 'mine_boom', mine: { x: 3, y: 2 } }]);
    assertEqual(r.fxAnims.length, 1, 'boom FX started');
    assertEqual(r.fxAnims[0].name, 'fx_boom', 'explosion anim');
    assertDeepEqual([r.fxAnims[0].x, r.fxAnims[0].y], [96, 64], 'boom at the mine cell (3*32, 2*32)');
    assertEqual(r.toudou.anim, 'toudou_dizzy', 'dizzy on boom');
    assertTrue(r.texts.some(function(t) { return t.text === 'BOUM !'; }), 'BOUM ! text kept');
});

test('render: M11b slice 4 wiring — toggle throw owns its cell, arrow shrink is entity-clocked', () => {
    const r = new R.Renderer(fake_canvas());
    const events = [];
    r.on_event = (kind, ev) => { events.push([kind, ev]); };
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; }; // deterministic
    r.resync_pickups = function() {};
    r.apply_events([{ kind: 'move', x: 1, y: 1, dir: 1, toggle: { x: 1, y: 1, flipped: 2 } }]);
    assertEqual(events.length, 1);
    assertEqual(events[0][0], 'move');
    assertEqual(events[0][1].toggle.flipped, 2, 'the audio payload keeps the toggle data');
    assertEqual(r.toggleFlipped, true, 'toggle state flipped');
    const throwFx = r.fxAnims.filter(function(f) { return f.name === 'fx_toggle_throw'; })[0];
    assertTrue(!!throwFx, 'throw anim started');
    assertEqual(throwFx.flip, false, 'newState=true -> play unflipped (ends at the thrown look)');
    assertEqual(throwFx.layer, 'under', 'throw is a ground FX (ANIMS layer metadata)');
    assertDeepEqual(throwFx.cell, { x: 1, y: 1 }, 'throw carries its grid cell (baked-sprite suppression)');
    assertTrue(r.texts.some(function(t) { return t.text === 'Murs basculés !'; }), 'text kept');
    assertEqual(r.shakeT, 0, 'no screen shake when the switch is toggled');
    r.fxAnims = [];
    r.apply_events([{ kind: 'move', x: 2, y: 2, dir: 1, arrow_consumed: 1 }]);
    assertEqual(r.fxAnims.length, 0, 'no play_fx FX for the arrow shrink');
    const shrink = r.arrow_fx_at(2, 2, 'fx_arrow_shrink');
    assertTrue(!!shrink, 'shrink anim started (arrowFx entity clock)');
    assertEqual(shrink.dir, 1, 'dir kept for the draw-time rotation');
});

test('render: M11b FX z-order — ground FX draw under Toudou, energy bursts over (ANIMS layer)', () => {
    const r = new R.Renderer(fake_canvas());
    R.ANIMS.fx_under_test = { frames: ['toudou-idle'], fps: 10, loop: false, layer: 'under' };
    R.ANIMS.fx_over_test = { frames: ['toudou-idle'], fps: 10, loop: false };
    try {
        r.play_fx('fx_under_test', 10, 10);
        r.play_fx('fx_over_test', 20, 20);
        const drawn = [];
        r.sprite = function(name, dx, dy) { drawn.push([name, dx, dy]); };
        r.frames = { 'toudou-idle': { x: 0, y: 0, w: 24, h: 24 } };
        r.draw_fx_anims(true);
        assertEqual(drawn.length, 1, 'under pass draws only the ground FX');
        assertEqual(drawn[0][1], 10 - 12, 'ground FX at its position (x=10)');
        drawn.length = 0;
        r.draw_fx_anims(false);
        assertEqual(drawn.length, 1, 'over pass draws only the burst');
        assertEqual(drawn[0][1], 20 - 12, 'burst at its position (x=20)');
    } finally {
        delete R.ANIMS.fx_under_test;
        delete R.ANIMS.fx_over_test;
    }
});

test('render: win event spawns the confetti particle stream, shake and win anim (no sprite FX)', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; }; // deterministic
    r.apply_events([{ kind: 'won', x: 3, y: 1 }]);
    assertEqual(r.particles.length, 92, 'win spawns the confetti particle stream');
    assertTrue(r.shakeT > 0, 'shake kept');
    assertEqual(r.toudou.anim, 'toudou_win', 'win anim started');
    assertEqual(r.fxAnims.length, 0, 'no sprite FX anim on win');
});

test('render: M11 event wiring — move anim priority, final-carrot eat chains into win, poof effects all at the last drawn position', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; }; // deterministic
    r.resync_pickups = function() {};
    r.apply_events([{ kind: 'move', x: 1, y: 1, dir: 1, turn: 2, carrot: true }]);
    assertEqual(r.toudou.anim, 'toudou_eat', 'pickup overrides the turn tick');
    assertEqual(r.fxAnims.length, 2, 'carrot pickup starts pop + sparkle FX');
    assertEqual(r.fxAnims[0].name, 'fx_carrot_pop', 'pop FX first');
    assertEqual(r.fxAnims[1].name, 'fx_sparkle', 'sparkle FX second');
    assertEqual(r.fxAnims[0].flip, false, 'no flip without the engine global');
    r.toudou_anim('toudou_idle');
    r.apply_events([{ kind: 'move', x: 2, y: 1, dir: 1, turn: 2 }]);
    assertEqual(r.toudou.anim, 'toudou_turn', 'arrow turn alone -> turn tick');
    r.toudou_anim('toudou_idle');
    r.apply_events([{ kind: 'move', x: 3, y: 1, dir: 1, carrot: true }, { kind: 'won', x: 3, y: 1 }]);
    assertEqual(r.toudou.anim, 'toudou_eat', 'final carrot keeps the eat one-shot');
    assertEqual(r.toudou.animThen, 'toudou_win', 'eat chains into win');
    const calls = { burst: [], text: [] };
    r.burst = function(x, y) { calls.burst.push([x, y]); };
    r.smoke_burst = function(x, y) { calls.burst.push([x, y]); };
    r.float_text = function(x, y) { calls.text.push([x, y]); };
    r.toudou.lastX = 80; r.toudou.lastY = 36;
    r.run.state = 'placing'; r.run.x = 0; r.run.y = 0; r.run.dir = 1;
    r.apply_events([{ kind: 'poof', reason: 'stop', x: 5, y: 5 }]);
    assertEqual(r.toudou.poof.x, 80, 'poof cloud at the last drawn x');
    assertEqual(r.toudou.poof.y, 36, 'poof cloud at the last drawn y');
    assertDeepEqual(calls.burst, [[80, 36]], 'burst at the last drawn position too');
    assertEqual(calls.text.length, 1, 'one float text');
    assertEqual(calls.text[0][0], 80, 'float text at the last drawn x');
    assertEqual(calls.text[0][1], 36 - r.cell * 0.6, 'float text above the last drawn y');
    r.toudou.lastX = null; r.toudou.lastY = null; r.toudou.poof = null;
    calls.burst = []; calls.text = [];
    r.apply_events([{ kind: 'poof', reason: 'stop', x: 5, y: 5 }]);
    assertEqual(r.toudou.poof.x, 160, 'poof falls back to the event cell x (5*32)');
    assertEqual(r.toudou.poof.y, 160 - 7, 'poof fallback y raised by the literal lift');
    assertDeepEqual(calls.burst, [[160, 160 - 7]], 'burst on the lifted fallback too');
    assertEqual(calls.text.length, 1, 'one float text on the fallback path');
    assertEqual(calls.text[0][0], 160, 'float text falls back to the event cell x');
    assertEqual(calls.text[0][1], 160 - 7 - r.cell * 0.6, 'float text above the lifted fallback y');
});

test('render: M11b FX created between frames are drawn at t=0, not pre-aged (thermos review 2026-12-21)', () => {
    const r = new R.Renderer({ width: 0, height: 0, getContext: function() {
        return { clearRect: function() {}, save: function() {}, restore: function() {} };
    } });
    r.screen_name = 'game';
    r.map = {};
    r.build_bg = function() {};       // this test owns FX timing, not backgrounds
    R.ANIMS.fx_test = { frames: ['toudou-idle', 'toudou-idle-f2'], fps: 10, loop: false };
    try {
        r.frames = { 'toudou-idle': { x: 0, y: 0, w: 24, h: 24 },
            'toudou-idle-f2': { x: 0, y: 0, w: 24, h: 24 } };
        const drawn = [];
        r.sprite = function(name) {
            if (name.indexOf('toudou-idle') === 0) { drawn.push(name); }
        };
        r.play_fx('fx_test', 100, 50);
        r.frame(0);
        drawn.length = 0;
        r.frame(100);                  // dt = 100 — must still draw the FIRST frame
        assertDeepEqual(drawn, ['toudou-idle'],
            'first draw at t=0 shows f1 (old code pre-aged it to f2)');
        r.frame(200);
        assertDeepEqual(drawn, ['toudou-idle', 'toudou-idle-f2'], 'second draw at t=100 shows f2');
        r.frame(300);
        assertEqual(r.fxAnims.length, 0, 'FX expired on its 200 ms duration');
        assertEqual(drawn.length, 2, 'no draw after expiry');
    } finally {
        delete R.ANIMS.fx_test;
    }
});

test('render: M11b toggle throw suppresses the baked toggle until expiry (thermos review 2026-12-21)', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 1, y: 1, mine_state: {} };
    r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; };
    r.resync_pickups = function() {};
    r.apply_events([{ kind: 'move', x: 1, y: 1, dir: 1, toggle: { x: 1, y: 1, flipped: 2 } }]);
    assertTrue(r.fx_active_at('fx_toggle_throw', 1, 1), 'throw FX owns its cell (board suppresses the bake)');
    assertTrue(!r.fx_active_at('fx_toggle_throw', 2, 2), 'other cells unaffected');
    r.boardDirty = false;
    r.update_fx_anims(1000);
    assertTrue(!r.fx_active_at('fx_toggle_throw', 1, 1), 'throw expired');
    assertTrue(r.boardDirty === true, 'expiry re-marks the board dirty');
});

test('render: M12 wall dust puffs at the flipping wall cells only (owner decision 2026-12-21)', () => {
    function dust_renderer(cells, reduced) {
        const r = new R.Renderer(fake_canvas());
        r.reduced = !!reduced;
        r.run = { dir: 1, state: 'running', x: 1, y: 0, mine_state: {} };
        r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; };
        r.map = { w: 3, h: 1, cells: [cells] };
        r.apply_events([{ kind: 'move', x: 1, y: 0, dir: 1,
            toggle: { x: 1, y: 0, flipped: 2 } }]);
        return r;
    }
    assertEqual(dust_renderer([1, 0, 7]).particles.length, 32,
        'one 16-mote puff per flipping wall cell (2 walls)');
    assertEqual(dust_renderer([0, 0, 0]).particles.length, 0,
        'no wall cells -> no dust');
    assertEqual(dust_renderer([1, 0, 7], true).particles.length, 6,
        'reduced motion caps the puff at 3 motes per wall cell');
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 1, y: 0, mine_state: {} };
    r.apply_events([{ kind: 'move', x: 1, y: 0, dir: 1, toggle: { x: 1, y: 0, flipped: 2 } }]);
    assertEqual(r.particles.length, 0, 'no map -> guarded, no dust');
    const g = dust_renderer([1, 0, 0]);
    assertEqual(g.particles.length, 16, 'one wall -> one 16-mote puff');
    for (const p of g.particles) {
        assertTrue(Math.max(Math.abs(p.x), Math.abs(p.y)) === 16 &&
            (p.y > -16 || Math.abs(p.x) === 16),
            'mote spawns on the left, right or down side, never the top (got ' +
            p.x + ',' + p.y + ')');
        assertTrue(p.vx * p.x + p.vy * p.y > 0,
            'mote initial velocity points outwards across the ground plane');
        const sp = Math.hypot(p.vx, p.vy);
        assertTrue(sp >= 0.015 && sp <= 0.035,
            'mote initial speed stays in the ground plane (got ' + sp.toFixed(4) + ')');
        assertTrue(p.grav < 0, 'negative gravity curls the mote screen-upwards late');
    }
    // Trajectory (top-down): outwards across the ground first, then every mote
    // curls screen-upwards (altitude in this projection) late in its life.
    // Equal time windows: the initial-velocity terms cancel, so the late
    // window always shows more screen-up displacement for any negative grav.
    const traj = g.particles.map(p => ({ p: p, y0: p.y, vy0: p.vy }));
    for (let f = 0; f < 6; f++) { g.update_particles(16); }
    const earlyDy = traj.map(t => t.p.y - t.y0);
    const midY = traj.map(t => t.p.y);
    for (let f = 0; f < 6; f++) { g.update_particles(16); }
    traj.forEach((t, i) => {
        const lateDy = t.p.y - midY[i];
        assertTrue(t.p.vy < t.vy0 && lateDy < earlyDy[i],
            'mote curls screen-upwards late (early dy ' + earlyDy[i].toFixed(3) +
            ' px vs late ' + lateDy.toFixed(3) + ' px)');
    });
});

test('render: M11b poof/launch drop pre-batch world FX but keep same-batch FX (thermos review 2026-12-21)', () => {
    const r = new R.Renderer(fake_canvas());
    r.run = { dir: 1, state: 'running', x: 0, y: 0, mine_state: {} };
    r.cell_px = function(x, y) { return { x: x * 32, y: y * 32 }; };
    r.resync_pickups = function() {};
    r.play_fx('fx_sparkle', 10, 10);
    r.arrow_fx(3, 3, 'fx_arrow_shrink', 1);
    assertEqual(r.fxAnims.length, 1);
    assertEqual(r.arrowFx.length, 1);
    r.apply_events([{ kind: 'poof', reason: 'stop', x: 0, y: 0 }]);
    assertEqual(r.fxAnims.length, 0, 'poof drops pre-batch play_fx FX');
    assertEqual(r.arrowFx.length, 0, 'poof drops pre-batch arrow FX');
    r.apply_events([{ kind: 'mine_boom', mine: { x: 3, y: 2 } },
        { kind: 'poof', reason: 'mine', x: 3, y: 2 }]);
    const booms = r.fxAnims.filter(function(f) { return f.name === 'fx_boom'; });
    assertEqual(booms.length, 1, 'same-batch mine_boom FX kept across the poof');
    r.apply_events([{ kind: 'launch' }]);
    assertEqual(r.fxAnims.length, 0, 'launch drops pre-batch FX');
});

test('render: M11b arrow pop replaces the placed arrow draw; one FX per cell (thermos review 2026-12-21)', () => {
    const r = new R.Renderer(fake_canvas());
    assertEqual(r.arrow_sprite_at(2, 1), 'arrow', 'no FX -> base arrow');
    r.arrow_fx(2, 1, 'fx_arrow_pop', 1);
    assertEqual(r.arrow_sprite_at(2, 1), 'arrow-small', 'pop t=0 -> arrow-small (replaces the base draw)');
    assertEqual(r.arrowFx.length, 1, 'one arrow FX');
    r.arrow_fx(2, 1, 'fx_arrow_shrink', 1);
    assertEqual(r.arrowFx.length, 1, 'same-cell FX replaced, not stacked');
    assertEqual(r.arrow_fx_at(2, 1).anim, 'fx_arrow_shrink');
    r.arrowFx = [];
    r.arrow_fx(2, 1, 'fx_arrow_pop', 1);
    r.update_fx_anims(100);
    assertEqual(r.arrow_sprite_at(2, 1), 'arrow', 'pop t=100 -> second frame (arrow)');
    r.update_fx_anims(100);
    assertEqual(r.arrowFx.length, 0, 'pop expired on its ANIMS duration');
    assertEqual(r.arrow_sprite_at(2, 1), 'arrow', 'back to the base arrow');
    r.arrow_fx(2, 1, 'coin_spin_1', 1);
    assertEqual(r.arrowFx.length, 0, 'looping anim rejected');
    r.arrow_fx(2, 1, 'nope', 1);
    assertEqual(r.arrowFx.length, 0, 'unknown anim rejected');
});


test('render: float texts default to 1x (owner request 2026-12-21)', () => {
    const r = new R.Renderer(fake_canvas());
    r.float_text(10, 20, 'Poof !', '#8a8a99');
    assertEqual(r.texts[0].scale, 1, 'default scale is 1x (was 2x)');
    r.float_text(10, 20, 'Big !', '#fff', 3);
    assertEqual(r.texts[1].scale, 3, 'an explicit scale is still honored');
});


function camera_canvas(w, h) {
    return { width: 0, height: 0, getContext: function() { return {}; },
        getBoundingClientRect: function() { return { left: 0, top: 0, width: w, height: h }; } };
}

test('render: camera bounds pan when the world overflows and center when it fits', () => {
    const r = new R.Renderer(camera_canvas(500, 300));
    assertEqual(r.zoom, 1, 'small viewport zooms 1x');
    assertEqual(r.boardZoom, 1, 'board zoom defaults to the UI scale');
    const b = r.camera_bounds();
    assertEqual(b.minX, 0, 'x pan starts at 0');
    assertEqual(b.maxX, 44, 'x pan reaches RENDER_W - viewW (544 - 500)');
    assertEqual(b.minY, 0, 'y pan starts at 0');
    assertEqual(b.maxY, 132, 'y pan reaches RENDER_H - visible world height (384 - 252)');

    const big = new R.Renderer(camera_canvas(390, 844));
    const bb = big.camera_bounds();
    assertTrue(bb.maxX > bb.minX, 'portrait still pans horizontally at the default zoom');
    assertEqual(bb.minY, bb.maxY, 'world shorter than the viewport is centered vertically');
    assertEqual(bb.minY, (R.RENDER_H - big.visible_world_h()) / 2, 'centered on the world middle');
});

test('render: keyboard cursor reveal leads the cursor by two tiles and owns the camera', () => {
    // 500x300 viewport at zoom 1: visible world 500x252, bounds x [0,44],
    // y [0,132]. Cells live at world [32 + cx*32, 32 + cy*32]
    // (BOARD_OX/OY = 32); the reveal leads the cursor by up to 2 tiles
    // (64 world px) per axis, clamped by the world bounds.
    const r = new R.Renderer(camera_canvas(500, 300));
    r.camera.x = r.camera.targetX = 0;
    r.camera.y = r.camera.targetY = 0;
    // Cell (0,0) sits inside the left/top lead margin, but the world bound
    // clamps the pan back to the current target: camera and follow mode
    // stay untouched.
    r.camera.mode = 'follow';
    r.reveal_cell(0, 0);
    assertEqual(r.camera.mode, 'follow', 'a clamped no-op leaves the camera mode alone');
    assertEqual(r.camera.targetX, 0, 'edge cell: x target unmoved');
    assertEqual(r.camera.targetY, 0, 'edge cell: y target unmoved');
    // The far corner cell (14,9) spans world x [480,512], y [320,352] —
    // inside the lead margin, so the camera pans, saturated at the bounds.
    r.reveal_cell(14, 9);
    assertEqual(r.camera.mode, 'manual', 'a marginal cell yields follow mode');
    assertEqual(r.camera.targetX, 44, 'x pans to the bound with the 2-tile lead');
    assertEqual(r.camera.targetY, 132, 'y pans to the bound with the 2-tile lead');
    // Re-revealing the same cell is a no-op.
    r.reveal_cell(14, 9);
    assertEqual(r.camera.targetX, 44, 'same cell: x target unmoved');
    assertEqual(r.camera.targetY, 132, 'same cell: y target unmoved');
    // Mid-view lead without clamping: a 900x700 viewport zoomed to 2 shows
    // 450x326 world px (bounds x [0,94], y [0,58]). Cell (11,5) spans world
    // x [384,416]: its right edge enters the 64 px lead margin of the
    // 450 px view, so x pans to 30 — the cell rests exactly 2 tiles from
    // the right edge — while y stays put (far from the vertical margins).
    const big = new R.Renderer(camera_canvas(900, 700));
    big.boardZoom = 2;
    big.camera.x = big.camera.targetX = 0;
    big.camera.y = big.camera.targetY = 0;
    big.reveal_cell(11, 5);
    assertEqual(big.camera.targetX, 30, 'x pans to keep a 2-tile lead ahead of the cursor');
    assertEqual(big.camera.targetY, 0, 'y unmoved: the cell is outside the vertical margin');
    // Cell (10,5) spans world x [352,384]: its right edge stops 66 px short
    // of the view edge, just outside the 64 px margin — no pan.
    const edge = new R.Renderer(camera_canvas(900, 700));
    edge.boardZoom = 2;
    edge.camera.x = edge.camera.targetX = 0;
    edge.camera.y = edge.camera.targetY = 0;
    edge.reveal_cell(10, 5);
    assertEqual(edge.camera.targetX, 0, 'outside the lead margin: no pan');
    assertEqual(edge.camera.targetY, 0, 'outside the lead margin: no pan either');
    // Reduced motion snaps the camera position instantly.
    const r2 = new R.Renderer(camera_canvas(500, 300));
    r2.reduced = true;
    r2.camera.x = r2.camera.targetX = 0;
    r2.camera.y = r2.camera.targetY = 0;
    r2.reveal_cell(14, 9);
    assertEqual(r2.camera.x, 44, 'reduced motion snaps x instantly');
    assertEqual(r2.camera.y, 132, 'reduced motion snaps y instantly');
});

test('render: board zoom detents, max level, anchor, snap and animation', () => {
    // Default is the UI scale S; the range is [min_board_zoom(), S + 1].
    const r = new R.Renderer(camera_canvas(390, 844));
    assertEqual(r.boardZoom, r.zoom, 'default board zoom == UI scale');
    assertEqual(r.min_board_zoom(), 390 / 544, 'zoom-out bound: whole grid above the HUD');
    assertEqual(r.max_board_zoom(), r.zoom + 1, 'max zoom is one integer level above default');
    assertDeepEqual(r.board_zoom_detents(), [390 / 544, 1, 2],
        'detents: the bound plus every integer level up to max');
    const canonical = new R.Renderer(camera_canvas(544, 384));
    assertEqual(canonical.min_board_zoom(), 336 / 384,
        'canonical viewport can zoom out past the HUD strip (worldH 336)');
    assertDeepEqual(canonical.board_zoom_detents(), [336 / 384, 1, 2]);
    const desktop = new R.Renderer(camera_canvas(1200, 768));
    assertEqual(desktop.min_board_zoom(), 672 / 384, 'desktop bound derives from worldH');
    assertEqual(desktop.max_board_zoom(), 3, 'desktop max is S + 1');
    assertDeepEqual(desktop.board_zoom_detents(), [672 / 384, 2, 3]);
    assertEqual(desktop.boardZoom, 2, 'desktop default stays S');

    // Clamps: never below the bound, never above max (S + 1).
    r.set_board_zoom(0.1);
    assertEqual(r.boardZoom, r.min_board_zoom(), 'zoom-out clamps at the whole-grid bound');
    r.set_board_zoom(99);
    assertEqual(r.boardZoom, r.max_board_zoom(), 'zoom-in clamps at max (S + 1)');

    // Anchor preservation on a partial zoom-out (the clamp must not bind):
    // back at the default zoom, camera mid-pan on x, collapsed center on y,
    // anchor at viewport center. Two invariants (see screen_to_world in
    // camera.mjs): apply_board_zoom keeps the RAW-camera world point under
    // the anchor exactly fixed, and the drawn position (screen_to_world,
    // which rounds the camera like the draw does) stays within the
    // integer-grid quantization bound of 1 world px.
    r.reset_board_zoom();
    const b0 = r.camera_bounds();
    r.camera.x = r.camera.targetX = (b0.minX + b0.maxX) / 2;
    r.camera.y = r.camera.targetY = b0.minY;
    const L = r.uiLayout;
    const ax = L.worldX + L.worldW / 2, ay = L.worldY + L.worldH / 2;
    const rawWorld = (sx, sy) => ({
        x: (sx - L.worldX) / r.boardZoom + r.camera.x,
        y: (sy - L.worldY) / r.boardZoom + r.camera.y
    });
    const before = rawWorld(ax, ay);
    r.set_board_zoom(0.85, ax, ay);
    const after = rawWorld(ax, ay);
    assertTrue(Math.abs(after.x - before.x) < 1e-9 && Math.abs(after.y - before.y) < 1e-9,
        'set_board_zoom keeps the raw anchor world point fixed: ' + JSON.stringify(after));
    const seen = r.screen_to_world(ax, ay);
    assertTrue(Math.abs(seen.x - before.x) <= 1 + 1e-9 && Math.abs(seen.y - before.y) <= 1 + 1e-9,
        'the drawn anchor stays within the quantization bound: ' + JSON.stringify(seen));
    const b1 = r.camera_bounds();
    assertTrue(r.camera.x >= b1.minX - 1e-9 && r.camera.x <= b1.maxX + 1e-9 &&
        r.camera.y >= b1.minY - 1e-9 && r.camera.y <= b1.maxY + 1e-9,
        'camera stays inside the bounds after zooming');

    // Zoomed all the way out, the whole grid fits: both axes stop panning.
    r.set_board_zoom(r.min_board_zoom());
    const b2 = r.camera_bounds();
    assertEqual(b2.minX, b2.maxX, 'at the bound, x no longer pans');
    assertEqual(b2.minY, b2.maxY, 'at the bound, the whole grid fits vertically');

    // Detent steps (reduced motion: instant). From the default S = 1 the
    // detents are [min, 1, 2]: out -> min, in -> 1, in -> 2 (max), in -> no-op.
    r.reduced = true;
    r.reset_board_zoom();
    assertEqual(r.boardZoom, r.zoom, 'reset restores the default zoom');
    r.step_board_zoom_detent(-1);
    assertEqual(r.boardZoom, r.min_board_zoom(), 'one step out reaches the bound detent');
    r.step_board_zoom_detent(1);
    assertEqual(r.boardZoom, 1, 'one step in returns to the integer level');
    r.step_board_zoom_detent(1);
    assertEqual(r.boardZoom, 2, 'one more step in reaches max (S + 1)');
    r.step_board_zoom_detent(1);
    assertEqual(r.boardZoom, 2, 'stepping past max is a no-op');
    r.step_board_zoom_detent(-1);
    r.step_board_zoom_detent(-1);
    assertEqual(r.boardZoom, r.min_board_zoom(), 'stepping past min is a no-op');

    // Snap to the nearest detent (reduced motion: instant).
    r.set_board_zoom(0.9);
    r.snap_board_zoom();
    assertEqual(r.boardZoom, 1, 'snap from 0.9 lands on 1 (nearer than the bound)');
    r.set_board_zoom(0.8);
    r.snap_board_zoom();
    assertEqual(r.boardZoom, r.min_board_zoom(), 'snap from 0.8 lands on the bound detent');
    r.set_board_zoom(1.6);
    r.snap_board_zoom();
    assertEqual(r.boardZoom, 2, 'snap from 1.6 lands on 2');

    // Animated step: intermediate frames stay between from and to, the anchor
    // holds throughout, and the final value is exactly the detent. The camera
    // starts mid-pan so no clamp binds during the animation.
    r.reduced = false;
    r.reset_board_zoom();
    const bA = r.camera_bounds();
    r.camera.x = r.camera.targetX = (bA.minX + bA.maxX) / 2;
    r.camera.y = r.camera.targetY = bA.minY;
    const anchorBefore = rawWorld(ax, ay);
    r.step_board_zoom_detent(-1);
    assertTrue(!!r.zoomAnim, 'a step starts an animation');
    r.update_zoom_anim(90);
    const mid = r.boardZoom;
    assertTrue(mid < 1 && mid > r.min_board_zoom(), 'mid-animation zoom is between the detents: ' + mid);
    const anchorMid = rawWorld(ax, ay);
    assertTrue(Math.abs(anchorMid.x - anchorBefore.x) < 1e-9 &&
        Math.abs(anchorMid.y - anchorBefore.y) < 1e-9, 'the raw anchor holds mid-animation');
    r.update_zoom_anim(90);
    assertEqual(r.boardZoom, r.min_board_zoom(), 'the animation lands exactly on the detent');
    assertEqual(r.zoomAnim, null, 'the animation completes');
    const anchorAfter = rawWorld(ax, ay);
    assertTrue(Math.abs(anchorAfter.x - anchorBefore.x) < 1e-9 &&
        Math.abs(anchorAfter.y - anchorBefore.y) < 1e-9, 'the raw anchor holds at the end');
    // A pinch (set_board_zoom) cancels a running animation.
    r.step_board_zoom_detent(1);
    assertTrue(!!r.zoomAnim, 'animation running');
    r.set_board_zoom(1.3);
    assertEqual(r.zoomAnim, null, 'direct zoom cancels the animation');
    assertEqual(r.boardZoom, 1.3);

    // Resize: a renderer at the default follows S; a user zoom is kept while
    // it fits the new range and re-clamped when the range moves past it.
    const rect = { left: 0, top: 0, width: 500, height: 300 };
    const c = { width: 0, height: 0, getContext: function() { return {}; },
        getBoundingClientRect: function() { return rect; } };
    const g = new R.Renderer(c);
    assertEqual(g.boardZoom, 1, 'small window default');
    rect.width = 1200; rect.height = 768;
    g.resize();
    assertEqual(g.zoom, 2, 'UI scale follows the frame');
    assertEqual(g.boardZoom, 2, 'default board zoom follows S across resizes');
    rect.width = 500; rect.height = 300;
    g.resize();
    g.set_board_zoom(0.8);
    assertEqual(g.boardZoom, 0.8, 'user zoom applies inside the range');
    rect.width = 450; rect.height = 350;
    g.resize();
    assertEqual(g.boardZoom, 0.8, 'user zoom survives a resize inside the new range');
    rect.width = 1200; rect.height = 768;
    g.resize();
    assertEqual(g.boardZoom, g.min_board_zoom(), 'user zoom re-clamps when the range moves past it');
});

test('render: zoom animation lifecycle — resize, reduced motion, follow mode, pan ownership', () => {
    // Resize during a running step: a renderer at the default zoom follows
    // the new S and the stale animation is cancelled (the review repro:
    // without this the old animation dragged the zoom to the new minimum).
    const rect = { left: 0, top: 0, width: 500, height: 300 };
    const c = { width: 0, height: 0, getContext: function() { return {}; },
        getBoundingClientRect: function() { return rect; } };
    const g = new R.Renderer(c);
    g.reduced = false;
    assertEqual(g.zoom, 1, 'small window S=1');
    g.step_board_zoom_detent(-1);
    assertTrue(!!g.zoomAnim, 'a step is running');
    rect.width = 1200; rect.height = 768;
    g.resize();
    assertEqual(g.zoom, 2, 'UI scale follows the frame');
    assertEqual(g.boardZoom, 2, 'the default-zoom renderer follows the new S');
    assertEqual(g.zoomAnim, null, 'the stale animation is cancelled');
    g.update_zoom_anim(200);
    assertEqual(g.boardZoom, 2, 'no stale animation frame moves the zoom afterwards');
    // A user-zoomed renderer completes its step at the target, re-clamped
    // into the new range (the target is a detent, so the zoom still rests
    // on a detent).
    rect.width = 500; rect.height = 300;
    g.resize();
    g.set_board_zoom(0.8);
    g.step_board_zoom_detent(1);
    assertTrue(!!g.zoomAnim, 'user step running');
    rect.width = 450; rect.height = 350;
    g.resize();
    assertEqual(g.zoomAnim, null, 'resize cancels the animation');
    assertEqual(g.boardZoom, 1, 'the step completes at its target detent');
    // Reduced motion flipping mid-animation finishes instantly.
    const r = new R.Renderer(camera_canvas(390, 844));
    r.reduced = false;
    r.reset_board_zoom();
    r.step_board_zoom_detent(-1);
    assertTrue(!!r.zoomAnim, 'animation running');
    r.reduced = true;
    r.update_zoom_anim(16);
    assertEqual(r.zoomAnim, null, 'reduced motion ends the animation');
    assertEqual(r.boardZoom, r.min_board_zoom(), 'it lands exactly on the target detent');
    // User zoom yields follow mode, so update_camera cannot overwrite the
    // anchor-preserving camera target on the next frame.
    const f = new R.Renderer(camera_canvas(390, 844));
    f.camera.mode = 'follow';
    f.set_board_zoom(0.85);
    assertEqual(f.camera.mode, 'manual', 'apply_board_zoom yields follow mode');
    // A new pan cancels a running zoom step: the newer gesture wins.
    const p = new R.Renderer(camera_canvas(390, 844));
    p.reduced = false;
    p.step_board_zoom_detent(-1);
    assertTrue(!!p.zoomAnim, 'animation running');
    p.start_pan(0, 0, 10, 10, 100);
    assertEqual(p.zoomAnim, null, 'start_pan cancels the zoom animation');
});

test('render: snap ties resolve to the lower detent despite float noise', () => {
    const r = new R.Renderer(camera_canvas(320, 844));
    const lo = r.min_board_zoom();
    assertEqual(lo, 320 / 544, 'the bound derives from the world width');
    // The exact mathematical midpoint between the bound detent and 1: float
    // noise makes the upper distance microscopically smaller, and a strict
    // comparison would wrongly pick the higher detent.
    const mid = (lo + 1) / 2;
    r.reduced = true;
    r.set_board_zoom(mid);
    r.snap_board_zoom();
    assertEqual(r.boardZoom, lo, 'the tie snaps to the LOWER detent');
});

test('render: screen_to_world inverts the draw transform at a fractional camera', () => {
    const r = new R.Renderer(camera_canvas(390, 844));
    r.set_board_zoom(r.min_board_zoom());
    // Fractional camera, as the pan/follow lerp routinely produces: the draw
    // rounds it, so screen_to_world must round too — the round-trip through
    // the DRAW formula is then exact (the review repro drifted by half a
    // world px before the rounding policy was unified).
    r.camera.x = r.camera.targetX = 20.3;
    r.camera.y = r.camera.targetY = 50.7;
    const L = r.uiLayout;
    const wx = 100, wy = 200;
    const sx = L.worldX + (wx - Math.round(r.camera.x)) * r.boardZoom;
    const sy = L.worldY + (wy - Math.round(r.camera.y)) * r.boardZoom;
    const back = r.screen_to_world(sx, sy);
    assertTrue(Math.abs(back.x - wx) < 1e-9 && Math.abs(back.y - wy) < 1e-9,
        'draw-formula round-trip is exact at a fractional camera: ' + JSON.stringify(back));
});

test('render: floating text projection is pixel-identical at the default zoom', () => {
    const r = new R.Renderer(camera_canvas(1200, 768));
    assertEqual(r.zoom, 2, 'desktop S=2');
    assertEqual(r.boardZoom, 2, 'default board zoom');
    r.camera.x = r.camera.targetX = 0;
    r.camera.y = r.camera.targetY = 0;
    const L = r.uiLayout;
    const t = { x: 48, y: 29, text: '+10', scale: 1, color: '#fff', life: 0, max: 60 };
    const pos = r.float_text_frame_pos(t, 29, 1);
    // The old world-CTM path: center-round in WORLD units, then scale.
    const wWorld = r.text_width(t.text, 1);
    const oldLeftWorld = Math.round(t.x - wWorld / 2);
    assertEqual(pos.x, L.worldX + (oldLeftWorld - Math.round(r.camera.x)) * r.zoom,
        'main-text x matches the old world-space draw exactly');
    assertEqual(pos.y, L.worldY + (29 - Math.round(r.camera.y)) * r.zoom,
        'main-text y matches exactly');
    assertEqual(pos.x - L.worldX, 80,
        'the review case: the old path gave 80, scale-then-round gave 79');
    assertEqual(pos.ss, 2, 'integer glyph scale at the default zoom');
    assertEqual(pos.off, 2, 'shadow offset = old world offset times S');
    // At a fractional board zoom the glyph scale stays a positive integer.
    const phone = new R.Renderer(camera_canvas(390, 844));
    phone.set_board_zoom(phone.min_board_zoom());
    assertTrue(phone.boardZoom < 1, 'fractional zoom below 1');
    const pos2 = phone.float_text_frame_pos(t, 29, 1);
    assertEqual(pos2.ss, 1, 'integer scale derived from the fractional zoom, never below 1');
    assertEqual(pos2.off, 1, 'shadow offset at least 1');
});

test('render: input mapping round-trips at a fractional board zoom', () => {
    const r = new R.Renderer(camera_canvas(390, 844));
    r.set_board_zoom(r.min_board_zoom()); // the user zoomed all the way out
    assertTrue(r.boardZoom < 1, 'zoomed-out board renders below 1');
    // Pin the camera to integer world px so the draw transform and
    // screen_to_world agree exactly (both round the camera; the separate
    // fractional-camera test above covers the rounded round-trip).
    const b = r.camera_bounds();
    r.camera.x = r.camera.targetX = Math.round(b.minX);
    r.camera.y = r.camera.targetY = Math.round(b.minY);
    const L = r.uiLayout;
    const wx = 100, wy = 200;
    const sx = L.worldX + (wx - Math.round(r.camera.x)) * r.boardZoom;
    const sy = L.worldY + (wy - Math.round(r.camera.y)) * r.boardZoom;
    const back = r.screen_to_world(sx, sy);
    assertTrue(Math.abs(back.x - wx) < 1e-9 && Math.abs(back.y - wy) < 1e-9,
        'screen_to_world inverts the draw transform: ' + JSON.stringify(back));
    r.map = { w: 15, h: 10, start: { x: 0, y: 0, dir: 1 } };
    const cell = r.cell_px(3, 4);
    const csx = L.worldX + (cell.x - Math.round(r.camera.x)) * r.boardZoom;
    const csy = L.worldY + (cell.y - Math.round(r.camera.y)) * r.boardZoom;
    assertDeepEqual(r.pick(csx, csy), { x: 3, y: 4 },
        'pick maps a tapped cell center to that cell through the fractional zoom');
});

test('render: cancel_pan releases an owned drag and restores clamping', () => {
    const r = new R.Renderer(camera_canvas(500, 300));
    const b = r.camera_bounds();
    r.start_pan(0, 0, 20, 0, 0);
    r.move_pan(20, 0, 10);
    assertEqual(r.pan_mode(), 'dragging');
    assertEqual(r.camera.x, -7, 'owned drag keeps rubber-band overscroll');
    r.clamp_camera();
    assertEqual(r.camera.x, -7, 'ordinary clamp calls cannot steal the active drag');
    r.cancel_pan();
    assertEqual(r.pan_mode(), 'idle');
    assertEqual(r.camera.x, b.minX, 'cancellation clamps x');
    assertEqual(r.camera.targetX, b.minX, 'cancellation clamps target x');
});

test('render: cancel_pan releases snap-back and clamps both axes', () => {
    const r = new R.Renderer(camera_canvas(500, 300));
    const b = r.camera_bounds();
    r.start_pan(0, 0, 20, 20, 0);
    r.move_pan(20, 20, 10);
    r.end_pan(20, false);
    assertEqual(r.pan_mode(), 'snapping');
    r.cancel_pan();
    assertEqual(r.pan_mode(), 'idle');
    assertEqual(r.camera.x, b.minX, 'snap cancellation clamps x');
    assertEqual(r.camera.y, b.minY, 'snap cancellation clamps y');
    assertEqual(r.camera.targetX, b.minX, 'snap cancellation clamps target x');
    assertEqual(r.camera.targetY, b.minY, 'snap cancellation clamps target y');
});

test('render: set_map clears old pan fling before resetting the camera', () => {
    const r = new R.Renderer(camera_canvas(500, 300));
    r.camera.x = r.camera.targetX = 20;
    r.camera.y = r.camera.targetY = 20;
    r.start_pan(0, 0, 0, 0, 0);
    r.move_pan(-10, 0, 10);
    r.end_pan(20, true);
    assertEqual(r.pan_mode(), 'flinging');
    r.resync_pickups = function() {};
    r.build_decor = function() {};
    r.build_bg = function() {};
    r.build_grass_field = function() {};
    r.redraw_board = function() {};
    r.cell_px = function() { return { x: 100, y: 80 }; };
    r.set_map({ start: { x: 0, y: 0, dir: 1 } }, {});
    assertEqual(r.pan_mode(), 'idle', 'new map owns no previous gesture');
    const x = r.camera.x;
    const y = r.camera.y;
    r.update_camera(16.667);
    assertEqual(r.camera.x, x, 'old horizontal velocity does not move the new map');
    assertEqual(r.camera.y, y, 'old vertical velocity does not move the new map');
});

test('render: fling over-scrolls past the bound and springs back via update_camera', () => {
    const r = new R.Renderer(camera_canvas(300, 200));
    const b = r.camera_bounds();
    r.camera.x = r.camera.targetX = 200; // in bounds, near maxX
    r.camera.y = r.camera.targetY = 100;
    r.start_pan(200, 100, 200, 100, 0);
    r.move_pan(160, 100, 30); // finger left 40px in 30ms, lift in bounds
    r.end_pan(40, true);
    assertEqual(r.pan_mode(), 'flinging');
    let sawOverscroll = false;
    let frames = 0;
    while (r.pan_mode() !== 'idle' && frames < 300) {
        r.update_camera(16.667);
        if (r.camera.x > b.maxX) { sawOverscroll = true; }
        frames++;
    }
    assertTrue(sawOverscroll, 'fling visibly over-scrolls past the bound');
    assertEqual(r.pan_mode(), 'idle', 'spring-back completes');
    assertEqual(r.camera.x, b.maxX, 'camera rests exactly on the bound');
});

test('render: cancel during an over-scrolled fling clamps back to the bounds', () => {
    const r = new R.Renderer(camera_canvas(300, 200));
    const b = r.camera_bounds();
    r.camera.x = r.camera.targetX = 200;
    r.camera.y = r.camera.targetY = 100;
    r.start_pan(200, 100, 200, 100, 0);
    r.move_pan(160, 100, 30);
    r.end_pan(40, true);
    r.update_camera(16.667); // one fling frame: now over-scrolled
    assertTrue(r.camera.x > b.maxX, 'fling is past the bound');
    r.cancel_pan(); // grabbing mid-bounce clamps, like grabbing mid-snap-back
    assertEqual(r.pan_mode(), 'idle');
    assertEqual(r.camera.x, b.maxX, 'cancellation clamps the over-scroll');
});

// Shared harness for draw_scroll_fade tests: a fake 2D context that records
// fillRect calls with the globalAlpha in effect, driven through the real
// Renderer.prototype.draw_scroll_fade.
// Viewport is (x=0, y=10, w=300, h=120) → fadeH = min(20, 40) = 20.
function fade_harness() {
    const fills = [];
    const ctx = {
        globalAlpha: 1,
        createLinearGradient: function() { return { addColorStop: function() {} }; },
        fillRect: function(x, y, w, h) {
            fills.push({ x: x, y: y, w: w, h: h, alpha: ctx.globalAlpha });
        }
    };
    const fake = { ctx: ctx, upx: function(n) { return n; } };
    const draw = R.Renderer.prototype.draw_scroll_fade;
    return {
        ctx: ctx,
        fills: fills,
        fillsAt: function(offset, maxScroll) {
            fills.length = 0;
            draw.call(fake, 0, 10, 300, 120, offset, maxScroll);
            return fills.slice();
        },
        drawRaw: function(target, h, offset, maxScroll) {
            fills.length = 0;
            draw.call(target || fake, 0, 10, 300, h, offset, maxScroll);
            return fills.slice();
        },
        top: function(alpha) { return { x: 0, y: 10, w: 300, h: 20, alpha: alpha }; },
        bottom: function(alpha) { return { x: 0, y: 110, w: 300, h: 20, alpha: alpha }; }
    };
}

test('render: scroll edge fades ramp progressively with the scroll position', () => {
    const h = fade_harness();
    assertDeepEqual(h.fillsAt(0, 92), [h.bottom(1)], 'at the top: only the bottom fade, full strength');
    assertDeepEqual(h.fillsAt(5, 92), [h.top(0.25), h.bottom(1)], 'top fade ramps in progressively');
    assertDeepEqual(h.fillsAt(10, 92), [h.top(0.5), h.bottom(1)], 'halfway up the ramp');
    assertDeepEqual(h.fillsAt(20, 92), [h.top(1), h.bottom(1)], 'one fade height scrolled: full strength');
    assertDeepEqual(h.fillsAt(82, 92), [h.top(1), h.bottom(0.5)], 'approaching the end: bottom fade fades out');
    assertDeepEqual(h.fillsAt(92, 92), [h.top(1)], 'at the end: only the top fade remains');
    assertDeepEqual(h.fillsAt(0, 0), [], 'no overflow: no fades at all');
    assertEqual(h.ctx.globalAlpha, 1, 'globalAlpha restored after drawing');
});

test('render: scroll edge fades clamp over-scrolled offsets to the end states', () => {
    const h = fade_harness();
    assertDeepEqual(h.fillsAt(-5, 92), [h.bottom(1)], 'rubber-banded past the top: no top fade');
    assertDeepEqual(h.fillsAt(100, 92), [h.top(1)], 'rubber-banded past the end: no bottom fade');
    assertEqual(h.drawRaw(null, 0, 50, 92).length, 0, 'zero-height viewport draws nothing');
    assertEqual(h.drawRaw({ ctx: {}, upx: function(n) { return n; } }, 120, 50, 92).length, 0,
        'context without gradients is skipped safely');
});

test('render: scroll edge fades reach full strength on short lists (maxScroll < fadeH)', () => {
    // Regression: when the overflow is smaller than one fade height, the ramp
    // distance must cap at maxScroll so the edge fades still reach full
    // strength — otherwise slightly-overflowing lists get washed-out fades.
    const h = fade_harness();
    // maxScroll=10 < fadeH=20 → rampH=10: full strength at both edges.
    assertDeepEqual(h.fillsAt(0, 10), [h.bottom(1)], 'short list at top: bottom fade at full strength');
    assertDeepEqual(h.fillsAt(10, 10), [h.top(1)], 'short list at end: top fade at full strength');
    assertDeepEqual(h.fillsAt(5, 10), [h.top(0.5), h.bottom(0.5)],
        'short list midpoint: both fades cross-fade at half strength');
});

test('render: guide preview uses board grass, shadows, and scene items without highlights', () => {
    const calls = [];
    const ctx = {
        fillStyle: '', imageSmoothingEnabled: true, lineWidth: 1,
        fillRect: function() { calls.push(['fillRect', this.fillStyle].concat(Array.prototype.slice.call(arguments))); },
        drawImage: function() { calls.push(['drawImage'].concat(Array.prototype.slice.call(arguments))); },
        strokeRect: function() { calls.push(['strokeRect', this.strokeStyle].concat(Array.prototype.slice.call(arguments))); },
        save: function() {}, restore: function() {}, beginPath: function() {}, rect: function() {}, clip: function() {},
        translate: function() {}, scale: function() {}
    };
    const r = new R.Renderer({ width: 544, height: 384, getContext: function() { return ctx; } });
    r.uiLayout = { scale: 1 };
    r.board = { unused: true };
    r.grassField = { width: 192, height: 96, grass: true };
    r.map = { seed: 1 }; // island context: the board-grass path needs a map (SPEC 3.4)
    r.atlas = { atlas: true };
    r.frames = {
        'toudou-air-right': { x: 0, y: 0, w: 24, h: 24 },
        arrow: { x: 0, y: 0, w: 32, h: 32 },
        carrot: { x: 0, y: 0, w: 16, h: 16 }
    };
    r.sprite = function(name, dx, dy, dw, dh) {
        calls.push(['sprite', name, Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh)]);
    };
    r.sprite_rot = function(name, cx, cy, rot, dw, dh) {
        calls.push(['rotate', name, Math.round(cx), Math.round(cy), rot, Math.round(dw), Math.round(dh)]);
    };
    r.ground_shadow = function(c, cx, cy, rx, ry) {
        calls.push(['groundShadow', cx, cy, rx, ry]);
    };
    r.shadow_band = function(name, flip) {
        calls.push(['band', name, flip]);
        return null;
    };
    r.draw_guide_preview({ x: 0, y: 0, w: 192, h: 96 }, {
        w: 6, h: 3,
        ground: [{ sprite: 'tile-cut-blob00', x: 2, y: 1 }],
        items: [
            { sprite: 'toudou-air-right', x: 1, y: 1 },
            { sprite: 'arrow', x: 2, y: 1, dir: 1 },
            { sprite: 'carrot', x: 4, y: 1 }
        ]
    });
    const sprites = calls.filter(function(call) {
        return call[0] === 'sprite' && call[1].indexOf('tile-grass-') !== 0;
    });
    assertDeepEqual(sprites.map(function(call) { return call[1]; }),
        ['toudou-air-right', 'tile-cut-blob00', 'carrot']);
    assertDeepEqual(sprites[0].slice(2), [36, 29, 24, 24], 'Toudou uses the board anchor and lift');
    const ground = sprites.filter(function(call) { return call[1] === 'tile-cut-blob00'; })[0];
    assertDeepEqual(ground.slice(2), [64, 32, 32, 32], 'ground tile fills its cell');
    const arrow = calls.filter(function(call) { return call[0] === 'rotate'; })[0];
    assertDeepEqual(arrow.slice(1), ['arrow', 80, 48, 90, 32, 32]);
    assertDeepEqual(calls.filter(function(call) { return call[0] === 'groundShadow'; }), [
        ['groundShadow', 48, 60, 10, 4], ['groundShadow', 80, 58, 8, 4]
    ], 'Toudou and the arrow receive board-style ground shadows');
    assertDeepEqual(calls.filter(function(call) { return call[0] === 'band'; }), [['band', 'carrot', false]],
        'solid objects request their board shadow band');
    assertTrue(calls.some(function(call) { return call[0] === 'drawImage' && call[1] === r.grassField; }),
        'the procedural grass field is blitted into the preview');
    assertTrue(!calls.some(function(call) { return call[0] === 'drawImage' && call[1] === r.board; }),
        'the full board is never cropped into the preview');
    assertTrue(calls.some(function(call) { return call[0] === 'fillRect' && call[1] === 'rgba(10,40,5,0.08)'; }),
        'the board cell shading is preserved');
    assertEqual(calls.filter(function(call) {
        return call[1] === '#ffd166' || call[1] === 'rgba(255,209,102,0.22)';
    }).length, 0, 'no orange highlight squares are drawn');
});

test('render: guide preview mirrors the thrown toggle and its shadow', () => {
    const calls = [], scales = [];
    const ctx = {
        fillStyle: '', imageSmoothingEnabled: true, lineWidth: 1,
        fillRect: function() {}, strokeRect: function() {}, save: function() {}, restore: function() {},
        beginPath: function() {}, rect: function() {}, clip: function() {},
        translate: function() {},
        scale: function(x, y) { scales.push([x, y]); },
        drawImage: function() { calls.push(['drawImage'].concat(Array.prototype.slice.call(arguments))); }
    };
    const r = new R.Renderer({ width: 544, height: 384, getContext: function() { return ctx; } });
    r.uiLayout = { scale: 1 };
    r.grassField = { width: 192, height: 96 };
    r.map = { seed: 1 }; // island context (SPEC 3.4)
    r.atlas = { atlas: true };
    r.frames = { toggle: { x: 3, y: 4, w: 24, h: 24 } };
    r.sprite = function() {};
    r.shadow_band = function(name, flip) {
        calls.push(['band', name, flip]);
        return null;
    };
    r.draw_guide_preview({ x: 0, y: 0, w: 192, h: 96 }, {
        w: 6, h: 3, ground: [], items: [{ sprite: 'toggle', x: 0, y: 1, flip: true }]
    });
    assertTrue(scales.some(function(scale) { return scale[0] === -1 && scale[1] === 1; }),
        'the thrown toggle is mirrored');
    assertTrue(calls.some(function(call) { return call[0] === 'drawImage' && call[1] === r.atlas; }),
        'the mirrored toggle is drawn from the atlas');
    assertDeepEqual(calls.filter(function(call) { return call[0] === 'band'; }), [['band', 'toggle', true]],
        'the thrown toggle requests its mirrored shadow band');
});

test('render: guide cut grass patch uses coherent board autotile edges', () => {
    const sprites = [];
    const ctx = {
        fillStyle: '', imageSmoothingEnabled: true, lineWidth: 1,
        fillRect: function() {}, strokeRect: function() {}, save: function() {}, restore: function() {},
        beginPath: function() {}, rect: function() {}, clip: function() {},
        translate: function() {}, scale: function() {}, drawImage: function() {}
    };
    const r = new R.Renderer({ width: 544, height: 384, getContext: function() { return ctx; } });
    r.uiLayout = { scale: 1 };
    r.grassField = { width: 192, height: 96 };
    r.map = { seed: 1 }; // island context (SPEC 3.4)
    r.sprite = function(name) { sprites.push(name); };
    r.draw_guide_preview({ x: 0, y: 0, w: 192, h: 96 }, {
        w: 6, h: 3, items: [], ground: [
            { sprite: 'tile-cut-blob00', x: 2, y: 1 }, { sprite: 'tile-cut-blob00', x: 3, y: 1 },
            { sprite: 'tile-cut-blob00', x: 2, y: 2 }, { sprite: 'tile-cut-blob00', x: 3, y: 2 }
        ]
    });
    assertDeepEqual(sprites.filter(function(name) { return name.indexOf('tile-cut-') === 0; }),
        ['tile-cut-blob10', 'tile-cut-blob26', 'tile-cut-blob04', 'tile-cut-blob34'],
        'each patch cell uses the mask derived from its neighbors');
});

test('render: guide preview draws the stamped scene dims 1:1 into a matching box', () => {
    // Every scene carries its stamped contract (guide.mjs scene(): w/h cells
    // + worldW/worldH px) — draw_guide_preview consumes w/h directly (no
    // fallback dims), so the reserved box and the drawn scene never desync.
    const worldW = E.GUIDE_SCENE_COLS * E.CELL, worldH = E.GUIDE_SCENE_ROWS * E.CELL;
    const scales = [];
    const ctx = {
        fillStyle: '', imageSmoothingEnabled: true, lineWidth: 1,
        fillRect: function() {}, strokeRect: function() {}, save: function() {}, restore: function() {},
        beginPath: function() {}, rect: function() {}, clip: function() {},
        translate: function() {},
        scale: function(x, y) { scales.push([x, y]); },
        drawImage: function() {}
    };
    const r = new R.Renderer({ width: 544, height: 384, getContext: function() { return ctx; } });
    r.uiLayout = { scale: 1 };
    r.grassField = { width: worldW, height: worldH };
    r.map = { seed: 1 }; // island context (SPEC 3.4)
    r.sprite = function() {};
    r.draw_guide_preview({ x: 0, y: 0, w: worldW, h: worldH },
        { w: E.GUIDE_SCENE_COLS, h: E.GUIDE_SCENE_ROWS, worldW: worldW, worldH: worldH, items: [] });
    assertDeepEqual(scales, [[1, 1]],
        'a stamped scene maps its canonical world size 1:1 into a matching box');
});

test('render: guide grass fallback is baked once without a map', () => {
    const originalDocument = globalThis.document;
    let created = 0;
    globalThis.document = { createElement: function(tag) {
        assertEqual(tag, 'canvas');
        created++;
        return { width: 0, height: 0, getContext: function() {
            return { imageSmoothingEnabled: true, fillRect: function() {} };
        } };
    } };
    try {
        const r = new R.Renderer(fake_canvas());
        const first = r._guide_grass_field(6, 3);
        const second = r._guide_grass_field(6, 3);
        assertEqual(first.width, 192, 'fallback grass field width');
        assertEqual(first.height, 96, 'fallback grass field height');
        assertEqual(first, second, 'fallback grass field is cached');
        assertEqual(created, 1, 'only one fallback canvas is baked');
    } finally {
        globalThis.document = originalDocument;
    }
});

test('render: guide_open pauses run simulation without stopping drawing', () => {
    const r = new R.Renderer(fake_canvas());
    const loop = E.AGRunLoop.create({ state: 'running' });
    let draws = 0;
    r.screen_name = 'game';
    r.run = loop.run;
    r.guide_open = true;
    r.update_toudou_anim = function() {};
    r.check_toudou_landing = function() {};
    r.update_camera = function() {};
    r.draw = function() { draws++; };
    r.update_fx_anims = function() {};
    function frame(ts) {
        r.frame(ts, function(dt) {
            E.AGRunLoop.advance_steps(loop, dt, !r.simulation_paused(), function() {});
            r.move_progress = E.AGRunLoop.progress(loop);
        });
    }
    frame(0);
    frame(500);
    assertEqual(loop.acc, 0, 'no simulation time accumulates behind the guide');
    assertEqual(r.move_progress, 0, 'interpolation resets behind the guide');
    assertEqual(draws, 2, 'the guide and board still render');
});

test('render: frame clamps the simulation callback delta to 100 ms', () => {
    const r = new R.Renderer(fake_canvas());
    const deltas = [];
    r.update_toudou_anim = function() {};
    r.check_toudou_landing = function() {};
    r.update_camera = function() {};
    r.draw = function() {};
    r.update_fx_anims = function() {};
    r.frame(0, function(dt) { deltas.push(dt); });
    r.frame(500, function(dt) { deltas.push(dt); });
    assertDeepEqual(deltas, [0, 100], 'first delta is zero and long frames clamp to 100 ms');
});

test('render: frame warns once per run when a live run is presented without a simulation callback', () => {
    const r = new R.Renderer(fake_canvas());
    r.screen_name = 'game';
    r.run = { state: 'running' };
    r.update_toudou_anim = function() {};
    r.check_toudou_landing = function() {};
    r.update_camera = function() {};
    r.draw = function() {};
    r.update_fx_anims = function() {};
    const warnings = [];
    const original_warn = console.warn;
    console.warn = function(msg) { warnings.push(msg); };
    try {
        r.frame(0);
        r.frame(16);
        assertEqual(warnings.length, 1, 'one warning per run, not one per frame');
        r.frame(33, function() {});
        assertEqual(warnings.length, 1, 'no warning when the callback drives the simulation');
        r.run = { state: 'running' };
        r.frame(50);
        assertEqual(warnings.length, 2, 'a new run re-arms the warning');
        r.guide_open = true;
        r.frame(66);
        assertEqual(warnings.length, 2, 'no warning while a guide pauses the simulation');
    } finally {
        console.warn = original_warn;
    }
});

test('render: draw_menu_screen blits the viewport-sized menuBg at the integer scale — bleed absorbs the sway', () => {
    const calls = [];
    const ctx = {
        save() {}, restore() {},
        scale(x, y) { calls.push(['scale', x, y]); },
        translate(x, y) { calls.push(['translate', x, y]); },
        drawImage() { calls.push(['drawImage'].concat(Array.prototype.slice.call(arguments))); }
    };
    // Viewport-sized menuBg (phase 2 model): 1280x720 at zoom 2 -> visible
    // world 640x360, bleed max(32, ceil(0.05*640)) = 32 world px.
    const BLEED = 32;
    const menuBg = { width: 640 + 2 * BLEED, height: 360 };
    const fake = { dpr: 1, renderScale: 1, viewW: 1280, viewH: 720, zoom: 2,
        bgCache: { menu: { key: null, canvas: menuBg, worldW: 640, bleed: BLEED,
            clouds: [], glints: [] } },
        build_menu_bg() {},
        draw_water_glints() {}, draw_sky() {} };
    const draw = R.Renderer.prototype.draw_menu_screen;

    // no sway: one blit at -bleed under translate(0) + scale(S)
    draw.call(fake, ctx, 16);
    let blits = calls.filter(c => c[0] === 'drawImage');
    assertEqual(blits.length, 1, 'no sway -> single blit of the viewport-sized bg');
    assertEqual(blits[0][1], menuBg, 'the menuBg is the source');
    assertDeepEqual(blits[0].slice(2), [-BLEED, 0], 'blit at -bleed (bg pixel 0 = world -bleed)');
    let translates = calls.filter(c => c[0] === 'translate');
    assertDeepEqual(translates[0].slice(1), [0, 0], 'no sway -> zero translate');
    const scales = calls.filter(c => c[0] === 'scale');
    assertDeepEqual(scales[scales.length - 1].slice(1), [2, 2], 'integer scale S blit');

    // sway +30 CSS px at S=2 -> swayWorld 15 -> translate 30 CSS px (on-grid)
    calls.length = 0;
    draw.call(fake, ctx, 16, 30);
    blits = calls.filter(c => c[0] === 'drawImage');
    assertEqual(blits.length, 1, 'sway -> still a single blit (bleed absorbs, no edge-fill)');
    translates = calls.filter(c => c[0] === 'translate');
    assertDeepEqual(translates[0].slice(1), [30, 0], 'sway in whole world px (15 * S)');

    // sway +31 CSS px -> round(15.5) = 16 world px -> 32 CSS px (grid snap)
    calls.length = 0;
    draw.call(fake, ctx, 16, 31);
    translates = calls.filter(c => c[0] === 'translate');
    assertDeepEqual(translates[0].slice(1), [32, 0], 'fractional sway snaps to the world grid');

    // The bleed covers the maximum clamped sway at any viewport:
    // bleed >= MENU_SWAY_FRAC * vw world px (the canonical shared value —
    // transition.mjs PARALLAX_FRAC is cross-pinned to it below).
    for (const [w, h, S] of [[544, 384, 1], [1280, 720, 2], [800, 600, 1], [400, 300, 2], [1920, 1080, 3]]) {
        const g = R.menu_view_geometry(w, h, S);
        assertTrue(g.bleed >= R.MENU_SWAY_FRAC * g.vw,
            'bleed covers max sway at ' + w + 'x' + h + ' S=' + S +
            ' (bleed=' + g.bleed + ' >= frac*vw=' + (R.MENU_SWAY_FRAC * g.vw).toFixed(1) + ')');
        assertTrue(g.bakeW === g.vw + 2 * g.bleed && g.bakeH === g.vh && g.bakeX0 === -g.bleed,
            'bake dims at ' + w + 'x' + h + ' S=' + S);
    }

    // No menu canvas -> early return (the self-guarded builder guarantees a
    // canvas in production; the old fallback to the shared canonical bg went
    // away with the per-kind caches).
    calls.length = 0;
    const fakeNoCanvas = { dpr: 1, renderScale: 1, viewW: 1280, viewH: 720, zoom: 2,
        bgCache: { menu: { key: null, canvas: null, worldW: 0, bleed: 0,
            clouds: [], glints: [] } },
        build_menu_bg() {},
        draw_water_glints() {}, draw_sky() {} };
    draw.call(fakeNoCanvas, ctx, 16, 30);
    blits = calls.filter(c => c[0] === 'drawImage');
    assertEqual(blits.length, 0, 'no menu canvas -> no blit (early return)');
});

// ---- Regression tests for thermos review findings ----

test('render: transition_active is a no-op default when the transition module is absent', () => {
    // test-render.js loads renderer.mjs WITHOUT src/render/transition.js, so the
    // no-op default on Renderer.prototype is what call sites invoke — no
    // `renderer.transition_active &&` guard needed anywhere.
    const r = new R.Renderer(fake_canvas());
    assertEqual(r.transition_active(), false, 'no-op default returns false');
    assertEqual(typeof r.transition_active, 'function', 'always defined');
});

test('render: simulation_paused is the canonical run-gate policy', () => {
    const r = new R.Renderer(fake_canvas());
    assertEqual(r.simulation_paused(), false, 'no guide, no transition -> running');
    r.guide_open = true;
    assertEqual(r.simulation_paused(), true, 'guide open -> paused');
    r.guide_open = false;
    // Simulate an active transition (the transition module would set this).
    r.transition = { active: true };
    // Without the transition module loaded, transition_active() is the no-op
    // and simulation_paused() only sees guide_open. With the module loaded,
    // transition_active() reads this.transition.active. Both paths are covered
    // by the transition module's own tests; here we pin the no-op behavior.
    assertEqual(r.simulation_paused(), false, 'no-op transition_active -> not paused by transition field alone');
});

test('render: capture() default fill in transition.mjs matches W_BASE (cross-file pin)', () => {
    // transition.mjs loads standalone in Node (imports stripped), so its
    // default capture fill is a literal — same pattern as PARALLAX_FRAC.
    // begin_transition passes the old screen's theme water base explicitly
    // (pinned functionally in test-transition.js); this pin catches drift
    // between the default literal and the canonical W_BASE.
    const src = read_src('src/render/transition.mjs');
    const m = src.match(/CAPTURE_FILL_DEFAULT = '(#[0-9a-f]{6})';/);
    assertTrue(!!m, 'CAPTURE_FILL_DEFAULT literal found');
    assertEqual(m[1], R.W_BASE, 'capture default fill == W_BASE (meadow CSS background)');
    assertTrue(src.indexOf('this.theme.water.base') !== -1,
        'begin_transition passes the theme water base as the capture fill');
});

test('render: transition.mjs PARALLAX_FRAC literal matches MENU_SWAY_FRAC (cross-file pin)', () => {
    // Same standalone-loading constraint as W_BASE above: transition.mjs keeps
    // the sway fraction as a literal, and this pin catches drift between it and
    // the canonical MENU_SWAY_FRAC that sizes the menu background bleed — so the
    // bleed always covers the maximum sway (no exposed edge) at any viewport.
    const src = read_src('src/render/transition.mjs');
    const m = src.match(/PARALLAX_FRAC = ([0-9.]+);/);
    assertTrue(!!m, 'PARALLAX_FRAC literal found in transition.mjs');
    assertEqual(parseFloat(m[1]), R.MENU_SWAY_FRAC,
        'PARALLAX_FRAC == MENU_SWAY_FRAC (menu bleed covers the max sway)');
});

test('render: start-direction hint marks the first-step cell during placement only', () => {
    const r = new R.Renderer(camera_canvas(544, 384));
    r.map = { w: 15, h: 10, start: { x: 3, y: 4, dir: 1 } };
    r.run = { state: 'placing', x: 3, y: 4, dir: 1,
        arrows: Array.from({ length: 10 }, () => new Array(15).fill(-1)) };
    assertDeepEqual(r.start_hint_cell(), { x: 4, y: 4, dir: 1 },
        'right-facing start hints the cell to the right');
    r.run.dir = 0;
    assertDeepEqual(r.start_hint_cell(), { x: 3, y: 3, dir: 0 }, 'up-facing start hints the cell above');
    r.run.dir = 2;
    assertDeepEqual(r.start_hint_cell(), { x: 3, y: 5, dir: 2 }, 'down-facing start hints the cell below');
    r.run.dir = 3;
    assertDeepEqual(r.start_hint_cell(), { x: 2, y: 4, dir: 3 }, 'left-facing start hints the cell to the left');
    // No hint once the run has started: the hop frames show the direction.
    r.run.state = 'running';
    assertEqual(r.start_hint_cell(), null, 'no hint once the run starts');
    r.run.state = 'placing';
    // Off-grid first step: no cell to draw in.
    r.run.x = 0; r.run.dir = 3;
    assertEqual(r.start_hint_cell(), null, 'no hint when the first step leaves the grid');
    r.run.x = 3; r.run.dir = 1;
    // A placed arrow in the first-step cell takes over its direction language.
    r.run.arrows[4][4] = 2;
    assertEqual(r.start_hint_cell(), null, 'no hint where the player placed an arrow');
    r.run.arrows[4][4] = -1;
    assertDeepEqual(r.start_hint_cell(), { x: 4, y: 4, dir: 1 },
        'the hint returns when the arrow is removed');
    // Defensive: no run, no map, or an invalid direction never hint.
    r.run = null;
    assertEqual(r.start_hint_cell(), null, 'no hint without a run');
    r.run = { state: 'placing', x: 3, y: 4, dir: 9, arrows: Array.from({ length: 10 }, () => new Array(15).fill(-1)) };
    assertEqual(r.start_hint_cell(), null, 'no hint for an invalid direction');
    r.run.dir = 1.5;
    assertEqual(r.start_hint_cell(), null, 'no hint for a fractional direction');
    r.run.dir = NaN;
    assertEqual(r.start_hint_cell(), null, 'no hint for a NaN direction');
    // Restore a valid direction so the no-map guard is tested on its own
    // (with dir still invalid, the direction guard would mask a missing
    // map guard).
    r.run.dir = 1;
    r.map = null;
    assertEqual(r.start_hint_cell(), null, 'no hint without a map');
});
