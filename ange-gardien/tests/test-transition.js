
// Pure module (no DOM, no Renderer): the glue IIFE guards on typeof Renderer.
// layout.mjs is prepended because toudou_screen_point/iris_anchors convert
// through AGLayout.to_canvas since the full-bleed frame change.
const T = new Function(
    mjsToClassic(read_src('src/ui/layout.mjs')) +
    mjsToClassic(read_src('src/render/transition.mjs')) +
    '\n;return { AGTransition: AGTransition, AGLayout: AGLayout };')();
const AG = T.AGTransition;

// Module + fake DOM (recording canvases) for the canvas-side helpers.
const H = new Function('read_src', read_src('tests/test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, fake_document: fake_document };')(read_src);
const AGD_SCOPE = new Function('document',
    mjsToClassic(read_src('src/ui/layout.mjs')) +
    mjsToClassic(read_src('src/render/transition.mjs')) +
    '\n;return { AGTransition: AGTransition, AGLayout: AGLayout };')(H.fake_document);
const AGD = AGD_SCOPE.AGTransition;

// The REAL frame-module methods (src/ui/frame.mjs), loaded against a
// dummy Renderer so plain-object fakes can reuse the production
// draw_ui_framed/read_insets instead of mirroring them.
const FRAME = new Function('document', 'Renderer',
    mjsToClassic(read_src('src/ui/layout.mjs')) +
    mjsToClassic(read_src('src/ui/frame.mjs')) +
    '\n;return { AGFrame: AGFrame, AGLayout: AGLayout,' +
    ' draw_ui_framed: Renderer.prototype.draw_ui_framed,' +
    ' read_insets: Renderer.prototype.read_insets,' +
    ' compute_ui_layout: Renderer.prototype.compute_ui_layout };')(H.fake_document, function Renderer() {});

// Install the production draw_ui_framed on a plain-object fake (it only reads
// this.ctx / this.ui_frame / this.ui_draw, so it works on any object).
function with_framed_ui(r) {
    r.draw_ui_framed = FRAME.draw_ui_framed;
    return r;
}

// Module + fake Renderer for the prototype glue (draw wrap, begin_transition).
function FakeRenderer() {
    this.reduced = false;
    this.dpr = 1; this.renderScale = 1;
    this.viewW = 120; this.viewH = 80;
    this.canvas = H.recording_canvas();
    this.canvas.width = 120; this.canvas.height = 80;
    this.ctx = this.canvas.getContext('2d');
    const cv = this.canvas;
    this.ctx.createPattern = function(t, rep) {
        cv.calls.push(['createPattern', t.width, t.height, rep]);
        return { __pattern: true };
    };
    this.frames_drawn = 0;
    this.menuBgSway = 0;   // persistent menu-background offset (CSS px)
    // Renderer fields used by the iris anchors (same numbers as fake_overlay_r:
    // Toudou world 40,30; camera 10,5; board zoom 2; worldY 7 -> screen 60,57).
    this.screen_name = 'game';
    this.map = { start: { x: 2, y: 3 } };
    this.toudou = { fx: 40, fy: 30 };
    this.camera = { x: 10, y: 5 };
    this.zoom = 2;
    this.boardZoom = 2;
    // Full uiLayout contract (worldX/worldY/worldW/worldH) + the UI frame:
    // the production code reads them without defensive guards.
    this.uiLayout = { worldX: 0, worldY: 7, worldW: 120, worldH: 73 };
    this.ui_frame = { x: 0, y: 0, w: 120, h: 80 };
    // Test-controlled resize: sets viewW/viewH (+ frame/dpr) from pending values.
    this._pendingW = 0; this._pendingH = 0;
    this._pendingFrame = null; this._pendingDpr = 0;
}
FakeRenderer.prototype.resize = function() {
    // Mirrors the real resize() contract: returns whether the geometry
    // ACTUALLY changed (the transition wrap and frame()'s drag streak rely
    // on the flag — a no-op resize must report false).
    var changed = false;
    if (this._pendingW && (this._pendingW !== this.viewW || this._pendingH !== this.viewH)) {
        this.viewW = this._pendingW; this.viewH = this._pendingH; changed = true;
    }
    if (this._pendingFrame &&
        (this._pendingFrame.x !== this.ui_frame.x || this._pendingFrame.y !== this.ui_frame.y ||
         this._pendingFrame.w !== this.ui_frame.w || this._pendingFrame.h !== this.ui_frame.h)) {
        this.ui_frame = this._pendingFrame; changed = true;
    }
    if (this._pendingDpr && this._pendingDpr !== this.dpr) {
        this.dpr = this._pendingDpr; changed = true;
    }
    return changed;
};
FakeRenderer.prototype.draw = function(dt) { this.frames_drawn++; };
const G = new Function('document', 'Renderer',
    mjsToClassic(read_src('src/ui/layout.mjs')) +
    mjsToClassic(read_src('src/ui/frame.mjs')) +
    mjsToClassic(read_src('src/render/transition.mjs')) +
    '\n;return { AGTransition: AGTransition, AGLayout: AGLayout, AGFrame: AGFrame };')(H.fake_document, FakeRenderer);

function fake_overlay_r() {
    const cv = H.recording_canvas();
    cv.width = 240; cv.height = 160;
    const ctx = cv.getContext('2d');
    ctx.createPattern = function(t, rep) {
        cv.calls.push(['createPattern', t.width, t.height, rep]);
        return { __pattern: true };
    };
    const origScale = ctx.scale;
    ctx.scale = function(x, y) { cv.calls.push(['scale', x, y]); origScale.call(ctx, x, y); };
    const origArc = ctx.arc;
    ctx.arc = function(x, y, r, a0, a1, ccw) {
        cv.calls.push(['arc_full', x, y, r, a0, a1, ccw]);
        origArc.call(ctx, x, y, r, a0, a1);
    };
    const origTranslate = ctx.translate;
    ctx.translate = function(x, y) { cv.calls.push(['translate', x, y]); origTranslate.call(ctx, x, y); };
    // dpr 2 / renderScale 1 -> baseScale 2; viewW 120 CSS px -> 240 device px.
    // Renderer fields used by the iris anchors (world px -> CSS px transform:
    // camera 10,5; board zoom 2; worldY 7; Toudou at world 40,30 -> screen 60,57).
    // Full uiLayout contract + UI frame, and the production draw_ui_framed
    // installed from the real frame module (see with_framed_ui).
    return with_framed_ui({ ctx: ctx, canvas: cv, dpr: 2, renderScale: 1, viewW: 120, viewH: 80,
        screen_name: 'game',
        map: { start: { x: 2, y: 3 } },
        toudou: { fx: 40, fy: 30 },
        camera: { x: 10, y: 5 },
        zoom: 2,
        boardZoom: 2,
        uiLayout: { worldX: 0, worldY: 7, worldW: 120, worldH: 73 },
        ui_frame: { x: 0, y: 0, w: 120, h: 80 } });
}

test('transition: bayer_matrix matches the canonical 2x2 and 4x4 ordered dither', function() {
    assertDeepEqual(AG.bayer_matrix(1), [[0]], '1x1');
    assertDeepEqual(AG.bayer_matrix(2), [[0, 2], [3, 1]], '2x2');
    assertDeepEqual(AG.bayer_matrix(4), [
        [0, 8, 2, 10],
        [12, 4, 14, 6],
        [3, 11, 1, 9],
        [15, 7, 13, 5]
    ], '4x4');
});

test('transition: the 8x8 Bayer matrix is a permutation of 0..63', function() {
    const flat = [];
    AG.BAYER.forEach(function(row) { row.forEach(function(v) { flat.push(v); }); });
    flat.sort(function(a, b) { return a - b; });
    const expected = [];
    for (let i = 0; i < 64; i++) { expected.push(i); }
    assertDeepEqual(flat, expected, 'each value 0..63 appears exactly once');
    assertEqual(AG.STEPS, 64, 'STEPS = 8x8');
    assertEqual(AG.BAYER_N, 8, 'matrix size');
});

test('transition: create/begin start the out phase, reduced motion skips', function() {
    const tr = AG.create();
    assertEqual(tr.active, false, 'idle initially');
    assertEqual(tr.phase, 'idle', 'phase idle');
    assertEqual(tr.style, 'dither-fade', 'default style');
    assertEqual(AG.create('iris').style, 'iris', 'explicit style kept');
    assertEqual(AG.begin(tr, false), true, 'begin runs');
    assertEqual(tr.active, true, 'active');
    assertEqual(tr.phase, 'out', 'starts in the out phase');
    assertEqual(tr.t, 0, 'timer at 0');
    const tr2 = AG.create();
    assertEqual(AG.begin(tr2, true), false, 'reduced motion refuses');
    assertEqual(tr2.active, false, 'stays inactive');
    assertEqual(AG.coverage(tr2), 0, 'no coverage');
});

test('transition: update walks out -> in -> idle, carrying the remainder', function() {
    const tr = AG.create();
    AG.begin(tr, false);
    const P = AG.PHASE_MS;
    assertEqual(AG.update(tr, P / 2, false), true, 'still running mid-out');
    assertEqual(tr.phase, 'out', 'out phase');
    assertEqual(tr.t, P / 2, 'timer advanced');
    assertEqual(AG.update(tr, P / 2 + 10, false), true, 'crosses into in');
    assertEqual(tr.phase, 'in', 'in phase');
    assertEqual(tr.t, 10, 'remainder carried across the boundary');
    assertEqual(AG.update(tr, P - 10, false), false, 'finishes exactly at two phases');
    assertEqual(tr.active, false, 'inactive');
    assertEqual(tr.phase, 'idle', 'back to idle');
    assertEqual(tr.t, 0, 'timer reset');
    assertEqual(AG.update(tr, 16, false), false, 'update on idle is a no-op');
});

test('transition: one large dt can finish the whole transition', function() {
    const tr = AG.create();
    AG.begin(tr, false);
    assertEqual(AG.update(tr, 10 * AG.PHASE_MS, false), false, 'done in one call');
    assertEqual(tr.active, false, 'inactive');
    assertEqual(tr.phase, 'idle', 'idle');
});

test('transition: coverage rises during out, falls during in, continuous at the boundary', function() {
    const tr = AG.create();
    AG.begin(tr, false);
    const P = AG.PHASE_MS;
    tr.t = 0;
    assertEqual(AG.coverage(tr), 0, 'out starts at 0');
    tr.t = P / 2;
    assertEqual(AG.coverage(tr), 0.5, 'out midpoint');
    tr.t = P - 1;
    assertTrue(AG.coverage(tr) > 0.99, 'out ends near 1');
    tr.phase = 'in'; tr.t = 0;
    assertEqual(AG.coverage(tr), 1, 'in starts at 1 (continuous with out)');
    tr.t = P / 2;
    assertEqual(AG.coverage(tr), 0.5, 'in midpoint');
    tr.t = P;
    assertEqual(AG.coverage(tr), 0, 'in ends at 0');
    tr.active = false;
    assertEqual(AG.coverage(tr), 0, 'idle coverage is 0');
});

test('transition: step_for quantizes coverage into 0..STEPS', function() {
    assertEqual(AG.step_for(0), 0, 'zero');
    assertEqual(AG.step_for(1), AG.STEPS, 'full');
    assertEqual(AG.step_for(0.5), AG.STEPS / 2, 'half');
    assertEqual(AG.step_for(-1), 0, 'clamped low');
    assertEqual(AG.step_for(2), AG.STEPS, 'clamped high');
});

test('transition: exactly `step` cells are cream at every step', function() {
    for (let step = 0; step <= AG.STEPS; step++) {
        let count = 0;
        for (let i = 0; i < AG.BAYER_N; i++) {
            for (let j = 0; j < AG.BAYER_N; j++) {
                if (AG.cell_cream(step, i, j)) { count++; }
            }
        }
        assertEqual(count, step, 'step ' + step + ' creams exactly ' + step + ' cells');
    }
});

test('transition: cell_cream follows the Bayer threshold', function() {
    assertEqual(AG.BAYER[0][0], 0, 'top-left cell has value 0');
    assertEqual(AG.BAYER[4][4], 1, 'cell (4,4) has value 1 in the 8x8');
    assertEqual(AG.cell_cream(1, 0, 0), true, 'step 1 creams the 0 cell');
    assertEqual(AG.cell_cream(1, 4, 4), false, 'step 1 spares the 1 cell');
    assertEqual(AG.cell_cream(2, 4, 4), true, 'step 2 creams the 1 cell');
});

test('transition: reduced motion mid-transition cancels instantly', function() {
    const tr = AG.create();
    AG.begin(tr, false);
    AG.update(tr, 50, false);
    assertEqual(tr.active, true, 'running');
    assertEqual(AG.update(tr, 10, true), false, 'reduced cancels');
    assertEqual(tr.active, false, 'inactive');
    assertEqual(tr.phase, 'idle', 'idle');
    assertEqual(tr.t, 0, 'timer reset');
});

test('transition: capture snapshots at SNAPSHOT_SCALE resolution', function() {
    const tr = AGD.create();
    const cv = H.recording_canvas();
    cv.width = 200; cv.height = 100;
    AGD.capture(tr, cv);
    assertTrue(!!tr.snapshot, 'snapshot taken');
    const scale = AGD.SNAPSHOT_SCALE;
    const expectedW = Math.max(1, Math.round(200 * scale));
    const expectedH = Math.max(1, Math.round(100 * scale));
    assertEqual(tr.snapshot.width, expectedW, 'width scaled by SNAPSHOT_SCALE=' + scale);
    assertEqual(tr.snapshot.height, expectedH, 'height scaled by SNAPSHOT_SCALE=' + scale);
    const calls = tr.snapshot.calls;
    // The snapshot is pre-filled with the canvas CSS background color
    // (#3f8fd2) so unpainted (transparent) areas of the source are captured
    // as opaque — otherwise the new screen would show through them during
    // the transition. Then the source canvas is drawn on top, scaled down.
    assertEqual(calls.length, 2, 'fillRect + drawImage on the snapshot');
    assertEqual(calls[0][0], 'fillRect', 'opaque background fill first');
    assertEqual(calls[0][5], '#3f8fd2', 'fill uses the canvas CSS background color');
    assertDeepEqual(calls[0].slice(1, 5), [0, 0, expectedW, expectedH], 'fill covers the whole snapshot');
    assertEqual(calls[1][0], 'drawImage', 'drawImage second');
    assertEqual(calls[1][1], cv, 'source is the canvas');
    // The drawImage uses the 9-arg form to scale the source into the smaller
    // snapshot. The fake DOM appends 'eff'/'ga' metadata after the args, so
    // we check positions directly rather than total length.
    assertDeepEqual(calls[1].slice(2, 6), [0, 0, 200, 100], 'source rect is the full canvas');
    assertDeepEqual(calls[1].slice(6, 10), [0, 0, expectedW, expectedH], 'dest rect is the scaled snapshot');
    const tr2 = AGD.create();
    AGD.capture(tr2, H.recording_canvas());
    assertEqual(tr2.snapshot, null, 'zero-size canvas skipped');
    // An explicit fill — begin_transition passes the old screen's theme
    // water base — overrides the W_BASE default.
    const tr3 = AGD.create();
    const cv3 = H.recording_canvas();
    cv3.width = 200; cv3.height = 100;
    AGD.capture(tr3, cv3, '#6fa8d8');
    assertEqual(tr3.snapshot.calls[0][5], '#6fa8d8',
        'explicit fill (theme water base) overrides the W_BASE default');
});

test('transition: tile(r, step) creams exactly step cells of CELL_PX and is cached', function() {
    const r = { zoom: 1 };   // the cache lives on the renderer now
    const t1 = AGD.tile(r, 1);
    assertEqual(t1.width, AGD.BAYER_N * AGD.CELL_PX, 'tile width');
    assertEqual(t1.height, AGD.BAYER_N * AGD.CELL_PX, 'tile height');
    const rects1 = t1.calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(rects1.length, 1, 'step 1: one cream cell');
    assertDeepEqual(rects1[0].slice(1, 5), [0, 0, AGD.CELL_PX, AGD.CELL_PX],
        'the Bayer-0 cell sits at the top-left');
    const t2 = AGD.tile(r, 2);
    const rects2 = t2.calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(rects2.length, 2, 'step 2: two cream cells');
    assertDeepEqual(rects2[1].slice(1, 5),
        [4 * AGD.CELL_PX, 4 * AGD.CELL_PX, AGD.CELL_PX, AGD.CELL_PX],
        'the Bayer-1 cell sits at (4,4)');
    assertEqual(AGD.tile(r, 2), t2, 'tiles are cached');
});

test('transition: draw_overlay paints the snapshot then the scaled dither during out', function() {
    const r = fake_overlay_r();
    const tr = AGD.create();
    AGD.begin(tr, false);
    tr.snapshot = H.recording_canvas();
    tr.snapshot.width = 240; tr.snapshot.height = 160;
    tr.t = AGD.PHASE_MS / 2; // coverage 0.5 -> step 32
    AGD.draw_overlay(r, tr);
    const calls = r.canvas.calls;
    assertEqual(calls[0][0], 'setTransform', 'identity transform first');
    assertEqual(calls[1][0], 'drawImage', 'snapshot drawn during out');
    assertEqual(calls[1][1], tr.snapshot, 'the snapshot is the source');
    const scale = calls.filter(function(c) { return c[0] === 'scale'; });
    assertDeepEqual(scale[0].slice(1), [2, 2], 'pattern drawn under baseScale (dpr/renderScale)');
    const pat = calls.filter(function(c) { return c[0] === 'createPattern'; });
    assertEqual(pat.length, 1, 'one pattern created');
    assertEqual(pat[0][1], AGD.BAYER_N * AGD.CELL_PX, 'pattern tile width');
    assertEqual(pat[0][3], 'repeat', 'repeating pattern');
    const fills = calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(fills.length, 1, 'one pattern fill');
    assertEqual(fills[0][5].__pattern, true, 'fill uses the pattern');
    assertDeepEqual(fills[0].slice(1, 5), [-2, -2, r.viewW + 4, r.viewH + 4],
        'fill covers the viewport in CSS px with a rounding margin');
});

test('transition: draw_overlay skips the snapshot during in and goes solid at full coverage', function() {
    const r = fake_overlay_r();
    const tr = AGD.create();
    AGD.begin(tr, false);
    tr.snapshot = H.recording_canvas();
    tr.phase = 'in'; tr.t = 0; // coverage 1 -> solid cream
    AGD.draw_overlay(r, tr);
    const calls = r.canvas.calls;
    assertEqual(calls.filter(function(c) { return c[0] === 'drawImage'; }).length, 0,
        'no snapshot during in');
    const fills = calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(fills.length, 1, 'one solid fill');
    assertEqual(fills[0][5], AGD.CREAM, 'solid cream');
    assertDeepEqual(fills[0].slice(1, 5), [0, 0, 240, 160], 'covers the whole canvas');
});

test('transition: draw_overlay paints no cream at zero coverage', function() {
    const r = fake_overlay_r();
    const tr = AGD.create();
    AGD.begin(tr, false);
    tr.phase = 'in'; tr.t = AGD.PHASE_MS; // coverage 0 -> step 0
    AGD.draw_overlay(r, tr);
    const calls = r.canvas.calls;
    assertEqual(calls.filter(function(c) { return c[0] === 'fillRect'; }).length, 0, 'no fill');
    assertEqual(calls.filter(function(c) { return c[0] === 'createPattern'; }).length, 0, 'no pattern');
});

test('transition: each style carries its own phase durations', function() {
    const d = AG.create('dither-fade');
    assertEqual(d.out_ms, AG.PHASE_MS, 'dither out');
    assertEqual(d.in_ms, AG.PHASE_MS, 'dither in');
    assertEqual(d.hold_ms, 0, 'dither has no hold');
    const i = AG.create('iris');
    assertEqual(i.out_ms, AG.IRIS_OUT_MS, 'iris out');
    assertEqual(i.in_ms, AG.IRIS_IN_MS, 'iris in');
    assertEqual(i.hold_ms, AG.IRIS_HOLD_MS, 'iris holds on black');
    assertTrue(i.out_ms > d.out_ms && i.in_ms > d.in_ms, 'the iris is slower than the dither');
    // the remainder carries across phases of different lengths
    const tr = AG.create('iris');
    AG.begin(tr, false);
    assertEqual(AG.update(tr, tr.out_ms + 10, false), true, 'out done, holding');
    assertEqual(tr.phase, 'hold', 'flipped into the hold after out_ms');
    assertEqual(tr.t, 10, 'remainder carried into the hold');
    assertEqual(AG.update(tr, tr.hold_ms - 10, false), true, 'hold done, opening');
    assertEqual(tr.phase, 'in', 'in phase after the hold');
    assertEqual(AG.update(tr, tr.in_ms, false), false, 'finished after in_ms');
    assertEqual(tr.active, false, 'inactive');
});

test('transition: the iris holds on full black between the two circles', function() {
    const tr = AG.create('iris');
    AG.begin(tr, false);
    AG.update(tr, tr.out_ms, false);
    assertEqual(tr.phase, 'hold', 'hold phase after the bloom');
    assertEqual(AG.coverage(tr), 1, 'full black during the hold');
    assertEqual(AG.phase_ms(tr), tr.hold_ms, 'hold duration');
    AG.update(tr, tr.hold_ms, false);
    assertEqual(tr.phase, 'in', 'in phase after the hold');
    assertEqual(AG.coverage(tr), 1, 'in starts fully black (continuous with the hold)');
    assertEqual(AG.update(tr, tr.in_ms, false), false, 'finished after out+hold+in');
});

test('transition: ease_in_out glides the start and end (smootherstep, quintic)', function() {
    assertEqual(AG.ease_in_out(0), 0, 'starts at 0');
    assertEqual(AG.ease_in_out(1), 1, 'ends at 1');
    assertEqual(AG.ease_in_out(0.5), 0.5, 'symmetric midpoint');
    // Smootherstep: 6x⁵ - 15x⁴ + 10x³. Gentler than cubic smoothstep at the
    // ends (zero 1st AND 2nd derivatives): f(0.25) ≈ 0.104 vs smoothstep 0.156.
    assertEqual(AG.ease_in_out(0.25), 0.103515625, 'slow start (below linear, gentler than smoothstep)');
    assertEqual(AG.ease_in_out(0.75), 0.896484375, 'slow end (above linear, gentler than smoothstep)');
    assertEqual(AG.ease_in_out(-1), 0, 'clamped low');
    assertEqual(AG.ease_in_out(2), 1, 'clamped high');
    let prev = -1;
    for (let i = 0; i <= 20; i++) {
        const v = AG.ease_in_out(i / 20);
        assertTrue(v >= prev, 'monotonic at sample ' + i);
        prev = v;
    }
    assertTrue(Math.abs(AG.ease_in_out(0.3) + AG.ease_in_out(0.7) - 1) < 1e-12, 'symmetric');
    // Gentler than cubic smoothstep near the ends: at x=0.1, smootherstep
    // reaches ~0.009 vs smoothstep's ~0.028 — less than a third of the travel.
    assertTrue(AG.ease_in_out(0.1) < 0.01, 'very gentle at x=0.1 (smootherstep < 0.01)');
    assertTrue(AG.ease_in_out(0.1) < 0.028, 'gentler than smoothstep at x=0.1 (which gives 0.028)');
});

test('transition: clamp_sway bounds the persistent background offset', function() {
    assertEqual(AG.clamp_sway(3, 120), 3, 'within bounds kept');
    assertEqual(AG.clamp_sway(100, 120), 6, 'clamped to +one amplitude (0.05*120)');
    assertEqual(AG.clamp_sway(-100, 120), -6, 'clamped to -one amplitude');
});

test('transition: iris_circle grows the radius from the anchor with coverage', function() {
    const tr = AG.create('iris');
    AG.begin(tr, false);
    // centered anchor on a 240x160 canvas: farthest corner = half-diagonal
    let c = AG.iris_circle(tr, 120, 80, 240, 160);
    assertTrue(Math.abs(c.rmax - Math.sqrt(120 * 120 + 80 * 80)) < 1e-9, 'half-diagonal from center');
    assertEqual(c.r, 0, 'out phase, coverage 0 -> no black yet');
    tr.t = tr.out_ms / 2;
    c = AG.iris_circle(tr, 120, 80, 240, 160);
    assertTrue(Math.abs(c.r - c.rmax / 2) < 1e-9, 'out midpoint -> half radius');
    tr.t = tr.out_ms;
    c = AG.iris_circle(tr, 120, 80, 240, 160);
    assertEqual(c.r, c.rmax, 'out end -> full coverage');
    // off-center anchor: the farthest corner is the opposite one
    const off = AG.iris_circle(tr, 0, 0, 240, 160);
    assertTrue(Math.abs(off.rmax - Math.sqrt(240 * 240 + 160 * 160)) < 1e-9,
        'corner anchor -> opposite corner distance');
    // in phase: the VISIBLE circle grows as the coverage falls
    tr.phase = 'in'; tr.t = 0; // coverage 1
    assertEqual(AG.iris_circle(tr, 120, 80, 240, 160).r, 0, 'in start -> fully black');
    tr.t = tr.in_ms / 2;
    const mid = AG.iris_circle(tr, 120, 80, 240, 160);
    assertTrue(Math.abs(mid.r - mid.rmax / 2) < 1e-9, 'in midpoint -> half radius');
    tr.t = tr.in_ms; // coverage 0
    const open = AG.iris_circle(tr, 120, 80, 240, 160);
    assertEqual(open.r, open.rmax, 'in end -> fully open');
});

test('transition: toudou_screen_point mirrors the game draw transform', function() {
    const r = fake_overlay_r();
    // fx 40, fy 30; camera 10,5; zoom 2; worldY 7
    assertDeepEqual(AGD.toudou_screen_point(r), { x: (40 - 10) * 2, y: (30 - 5) * 2 + 7 },
        'world -> canvas CSS px');
    r.camera.x = 10.6; // the game draw rounds the camera translate
    assertEqual(AGD.toudou_screen_point(r).x, (40 - 11) * 2, 'camera rounded like the draw');
    r.map = null;
    assertEqual(AGD.toudou_screen_point(r), null, 'no map -> null');
});

test('transition: toudou_screen_point honours a non-zero worldX (landscape notches)', function() {
    // Previously untested: every fake had worldX undefined, so the term was
    // always || 0 and dropping it passed the whole suite.
    const r = fake_overlay_r();
    r.uiLayout.worldX = 47;                       // landscape left inset
    assertDeepEqual(AGD.toudou_screen_point(r), { x: (40 - 10) * 2 + 47, y: (30 - 5) * 2 + 7 },
        'world origin x added like the draw translate');
    const a = AGD.iris_anchors(r, AGD.create('iris'));
    assertDeepEqual(a.to, { x: (40 - 10) * 2 + 47, y: (30 - 5) * 2 + 7 },
        'iris anchor follows the same origin');
});

test('transition: iris anchors default to the canvas center and follow Toudou', function() {
    const r = fake_overlay_r();
    const tr = AGD.create('iris');
    let a = AGD.iris_anchors(r, tr);
    assertDeepEqual(a.from, { x: 60, y: 40 }, 'no origin -> canvas center');
    assertDeepEqual(a.to, { x: 60, y: 57 }, 'to -> Toudou screen point');
    const tr2 = AGD.create('iris', { x: 12, y: 34 });
    a = AGD.iris_anchors(r, tr2);
    assertDeepEqual(a.from, { x: 12, y: 34 }, 'origin point (pressed button) kept');
    const r2 = fake_overlay_r();
    r2.map = null;
    assertDeepEqual(AGD.iris_anchors(r2, tr).to, { x: 60, y: 40 }, 'no map -> center fallback');
    const r3 = fake_overlay_r();
    r3.screen_name = 'levels';
    assertDeepEqual(AGD.iris_anchors(r3, tr).to, { x: 60, y: 40 },
        'menu screen -> center, not the old Toudou position');
    assertEqual(AGD.IRIS_COLOR, '#000000', 'the iris is black');
});

test('transition: draw_overlay iris grows a black circle from the origin (out)', function() {
    const r = fake_overlay_r();
    const tr = AGD.create('iris', { x: 12, y: 34 });
    AGD.begin(tr, false);
    tr.snapshot = H.recording_canvas();
    tr.t = tr.out_ms / 2; // coverage 0.5
    AGD.draw_overlay(r, tr);
    const calls = r.canvas.calls;
    assertEqual(calls[1][0], 'drawImage', 'snapshot drawn during out');
    const arc = calls.filter(function(c) { return c[0] === 'arc_full'; });
    assertEqual(arc.length, 1, 'one circle');
    const circle = AGD.iris_circle(tr, 12, 34, r.viewW, r.viewH);
    assertEqual(arc[0][1], 12, 'arc at the origin x');
    assertEqual(arc[0][2], 34, 'arc at the origin y');
    assertEqual(arc[0][3], circle.r, 'arc radius');
    assertEqual(arc[0][6], false, 'clockwise: clip to the INSIDE (black grows from the button)');
    const fills = calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(fills.length, 1, 'one black fill');
    assertEqual(fills[0][5], '#000000', 'black, not cream');
});

test('transition: draw_overlay iris opens the level from Toudou (in)', function() {
    const r = fake_overlay_r();
    const tr = AGD.create('iris', { x: 12, y: 34 });
    AGD.begin(tr, false);
    tr.phase = 'in'; tr.t = tr.in_ms / 2; // coverage 0.5
    AGD.draw_overlay(r, tr);
    const calls = r.canvas.calls;
    assertEqual(calls.filter(function(c) { return c[0] === 'drawImage'; }).length, 0,
        'no snapshot during in');
    const arc = calls.filter(function(c) { return c[0] === 'arc_full'; });
    assertEqual(arc.length, 1, 'one circle');
    const to = AGD.toudou_screen_point(r);
    assertEqual(arc[0][1], to.x, 'arc centered on Toudou x');
    assertEqual(arc[0][2], to.y, 'arc centered on Toudou y');
    assertEqual(arc[0][6], true, 'counter-clockwise: the visible circle is a hole in the black');
    const fills = calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(fills.length, 1, 'one black fill outside the circle');
    assertEqual(fills[0][5], '#000000', 'black');
});

test('transition: draw_overlay iris is solid black when closed, empty when open', function() {
    // out phase at full coverage: plain full black fill, no arc
    const r = fake_overlay_r();
    const tr = AGD.create('iris');
    AGD.begin(tr, false);
    tr.snapshot = H.recording_canvas();
    tr.t = tr.out_ms; // coverage 1 -> r = rmax
    AGD.draw_overlay(r, tr);
    let calls = r.canvas.calls;
    assertEqual(calls.filter(function(c) { return c[0] === 'arc_full'; }).length, 0, 'no arc at full coverage');
    let fills = calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(fills.length, 1, 'solid black fill');
    assertEqual(fills[0][5], '#000000', 'black');
    // out phase at zero coverage: snapshot only, no black
    const r2 = fake_overlay_r();
    const tr2 = AGD.create('iris');
    AGD.begin(tr2, false);
    tr2.snapshot = H.recording_canvas();
    tr2.t = 0;
    AGD.draw_overlay(r2, tr2);
    assertEqual(r2.canvas.calls.filter(function(c) { return c[0] === 'fillRect'; }).length, 0,
        'no black at coverage 0');
    // in phase fully open: nothing painted
    const r3 = fake_overlay_r();
    const tr3 = AGD.create('iris');
    AGD.begin(tr3, false);
    tr3.phase = 'in'; tr3.t = tr3.in_ms; // coverage 0 -> r = rmax
    AGD.draw_overlay(r3, tr3);
    calls = r3.canvas.calls;
    assertEqual(calls.filter(function(c) { return c[0] === 'fillRect'; }).length, 0, 'no black when open');
    assertEqual(calls.filter(function(c) { return c[0] === 'arc_full'; }).length, 0, 'no arc when open');
    // in phase fully closed (coverage 1): solid black, no arc
    const r4 = fake_overlay_r();
    const tr4 = AGD.create('iris');
    AGD.begin(tr4, false);
    tr4.phase = 'in'; tr4.t = 0; // coverage 1 -> r = 0
    AGD.draw_overlay(r4, tr4);
    calls = r4.canvas.calls;
    fills = calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(fills.length, 1, 'solid black when closed');
    assertEqual(calls.filter(function(c) { return c[0] === 'arc_full'; }).length, 0, 'no arc when closed');
});

test('transition: renderer glue wraps draw, begins and ends cleanly', function() {
    const r = new FakeRenderer();
    assertEqual(r.transition_active(), false, 'no transition initially');
    r.begin_transition('dither-fade');
    assertEqual(r.transition_active(), true, 'transition running');
    assertEqual(r.transition.style, 'dither-fade', 'style stored');
    assertTrue(!!r.transition.snapshot, 'snapshot captured');
    let guard = 0;
    while (r.transition_active() && guard++ < 100) { r.draw(16.7); }
    assertEqual(r.transition_active(), false, 'transition finished');
    assertTrue(guard < 100, 'finished within the guard');
    assertEqual(r.frames_drawn, guard, 'every frame drew the base screen');
    assertTrue(guard * 16.7 >= 2 * G.AGTransition.PHASE_MS, 'ran the full two-phase duration');
    const callsBefore = r.canvas.calls.length;
    r.draw(16.7);
    assertEqual(r.canvas.calls.length, callsBefore, 'no overlay painted after the end');
});

test('transition: begin_transition fills the snapshot with the old theme water base', function() {
    // Leaving a winter level (iris): the snapshot's opaque fill must match
    // the winter CSS margin — the OLD theme's water base — not the meadow
    // default. The capture runs before sync_theme_to_screen resets the theme
    // on the switch (navigation.mjs).
    const r = new FakeRenderer();
    r.theme = { water: { base: '#6fa8d8' } };
    r.begin_transition('iris');
    assertTrue(!!r.transition.snapshot, 'snapshot captured');
    assertEqual(r.transition.snapshot.calls[0][0], 'fillRect', 'opaque fill first');
    assertEqual(r.transition.snapshot.calls[0][5], '#6fa8d8',
        'snapshot fill is the old theme water base');
    // A renderer without a theme (plain fakes) keeps the W_BASE default.
    const r2 = new FakeRenderer();
    r2.begin_transition('iris');
    assertEqual(r2.transition.snapshot.calls[0][5], '#3f8fd2',
        'theme-less renderer keeps the W_BASE default');
});

test('transition: renderer glue re-request replaces a running transition', function() {
    const r = new FakeRenderer();
    r.begin_transition('dither-fade');
    r.draw(16.7);
    assertTrue(r.transition.t > 0, 'timer advanced');
    r.begin_transition('dither-fade');
    assertEqual(r.transition_active(), true, 'still running');
    assertEqual(r.transition.t, 0, 'timer restarted');
});

test('transition: for_pair derives menu pushes from SCROLL_ORDER adjacency', function() {
    // Shelf: settings(0) · levels(1) · shop(2). Adjacent pairs are pushes.
    assertDeepEqual(AG.for_pair('levels', 'shop'), { style: 'scroll', dir: 1 },
        'levels->shop: adjacent, shop right of levels -> new from right');
    assertDeepEqual(AG.for_pair('shop', 'levels'), { style: 'scroll', dir: -1 },
        'shop->levels: adjacent, levels left of shop -> new from left');
    assertDeepEqual(AG.for_pair('levels', 'settings'), { style: 'scroll', dir: -1 },
        'levels->settings: adjacent, settings left -> new from LEFT');
    assertDeepEqual(AG.for_pair('settings', 'levels'), { style: 'scroll', dir: 1 },
        'settings->levels: adjacent, levels right -> new from right');
    // Non-adjacent shelf pairs are NOT pushes (no direct shop<->settings).
    assertEqual(AG.for_pair('shop', 'settings'), null, 'shop->settings: not adjacent');
    assertEqual(AG.for_pair('settings', 'shop'), null, 'settings->shop: not adjacent');
    assertEqual(AG.for_pair('levels', 'levels'), null, 'same screen: not a pair');
    // Non-shelf screens are not pushes.
    assertEqual(AG.for_pair('intro', 'shop'), null, 'intro not on shelf');
    assertEqual(AG.for_pair('game', 'shop'), null, 'game not on shelf');
});

test('transition: the scroll style is a single continuous phase', function() {
    const tr = AG.create('scroll');
    assertEqual(tr.out_ms, AG.SCROLL_MS, 'out duration');
    assertEqual(tr.in_ms, 0, 'no in phase');
    AG.begin(tr, false);
    assertEqual(AG.coverage(tr), 0, 'progress starts at 0');
    tr.t = tr.out_ms / 2;
    assertEqual(AG.coverage(tr), 0.5, 'progress rises during the single phase');
    assertEqual(AG.update(tr, tr.out_ms / 2, false), false,
        'finishes at out_ms without entering an in phase');
    assertEqual(tr.active, false, 'inactive');
    assertEqual(tr.phase, 'idle', 'idle');
});

test('transition: capture_content re-renders ui_draw into a layer and restores ctx', function() {
    const r = with_framed_ui({
        ctx: { tag: 'main' },
        canvas: { width: 120, height: 80 },
        dpr: 1, renderScale: 1,
        ui_frame: { x: 0, y: 0, w: 120, h: 80 },
        ui_draw: function(self) { self.ctx.fillRect(1, 2, 3, 4); }
    });
    const layer = AGD.capture_content(r);
    assertTrue(!!layer, 'layer captured');
    assertEqual(layer.width, 120, 'device width');
    assertEqual(layer.height, 80, 'device height');
    assertEqual(r.ctx.tag, 'main', 'ctx restored after the capture');
    const fills = layer.calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(fills.length, 1, 'ui_draw rendered into the layer ctx');
    assertDeepEqual(fills[0].slice(1, 5), [1, 2, 3, 4], 'the draw went to the layer');
    assertEqual(AGD.capture_content({ canvas: { width: 10, height: 10 }, dpr: 1, renderScale: 1 }),
        null, 'no ui_draw -> null, no crash');
});

test('transition: capture_content goes through draw_ui_framed (the choke point)', function() {
    // The frame translate must reach the captured layer too, otherwise the
    // push composite misaligns old vs new content on notched devices. The
    // recording ctx does not log translate, so pin the ROUTING: capture must
    // call draw_ui_framed (which owns the translate), not ui_draw directly.
    let framed = 0, direct = 0;
    const r = {
        ctx: { tag: 'main' },
        canvas: { width: 120, height: 80 },
        dpr: 1, renderScale: 1,
        ui_frame: { x: 47, y: 59, w: 26, h: 21 },   // landscape-notch style origin
        draw_ui_framed: function(dt) { framed++; this.ui_draw(this, dt); },
        ui_draw: function(self) { direct++; self.ctx.fillRect(1, 2, 3, 4); }
    };
    const layer = AGD.capture_content(r);
    assertTrue(!!layer, 'layer captured');
    assertEqual(framed, 1, 'capture routed through draw_ui_framed exactly once');
    assertEqual(direct, 1, 'ui_draw ran exactly once (inside draw_ui_framed)');
    const fills = layer.calls.filter(function(c) { return c[0] === 'fillRect'; });
    assertEqual(fills.length, 1, 'ui_draw rendered into the layer ctx');
});

test('transition: draw_scroll_frame composites constant-scale background + sliding layers', function() {
    const r = fake_overlay_r();       // 120x80 CSS px, baseScale 2
    r.screen_name = 'levels';         // a menu screen
    const calls = r.canvas.calls;
    let menuDrawn = 0, uiDrawn = 0, menuSway = null;
    r.draw_menu_screen = function(ctx, dt, sway) {
        menuDrawn++; menuSway = sway; calls.push(['menu']);
    };
    r.ui_draw = function() { uiDrawn++; calls.push(['ui']); };
    r.update_particles = function() {};
    const tr = AGD.create('scroll');
    tr.dir = 1;
    tr.content = H.recording_canvas();
    tr.content.width = 240; tr.content.height = 160;
    AGD.begin(tr, false);
    tr.t = tr.out_ms / 2;             // p = 0.5, sin(pi*p) = 1
    const handled = AGD.draw_scroll_frame(r, tr, 16);
    assertEqual(handled, true, 'menu screen handled');
    assertEqual(menuDrawn, 1, 'live background drawn');
    assertEqual(uiDrawn, 1, 'new content drawn live');
    assertEqual(calls[0][0], 'setTransform', 'identity transform first');
    assertEqual(calls[1][0], 'clearRect', 'canvas cleared');
    // background glides monotonically from its resting offset:
    // bgX = bgFrom(0) + bgDelta(-6) * ease(0.5)=0.5 -> -3 CSS px at mid-push
    assertEqual(menuSway, -3, 'background mid-travel at mid-push (eased, monotonic)');
    // no zoom: the only scale call is the content baseScale
    const scales = calls.filter(function(c) { return c[0] === 'scale'; });
    assertEqual(scales.length, 1, 'no background zoom — a single content scale');
    assertDeepEqual(scales[0].slice(1), [2, 2], 'content drawn at baseScale');
    // the only translate is the new-content slide (newX = +60 CSS px)
    const translates = calls.filter(function(c) { return c[0] === 'translate'; });
    assertEqual(translates.length, 1, 'only the content slide translate');
    assertDeepEqual(translates[0].slice(1), [60, 0], 'new content slid in from the right');
    const blits = calls.filter(function(c) { return c[0] === 'drawImage'; });
    assertEqual(blits.length, 1, 'old content layer blitted once');
    assertEqual(blits[0][1], tr.content, 'the captured layer is the source');
    assertEqual(blits[0][2], -120, 'exit offset in device px (oldX -60 CSS x baseScale 2)');
    // the finishing frame renders at full progress: content exactly arrived,
    // background exactly at its new resting offset
    calls.length = 0;
    AGD.draw_scroll_frame(r, tr, 16, 1);
    const blits2 = calls.filter(function(c) { return c[0] === 'drawImage'; });
    assertEqual(blits2[0][2], -240, 'old content fully out (oldX -120 CSS x baseScale 2)');
    const translates2 = calls.filter(function(c) { return c[0] === 'translate'; });
    assertDeepEqual(translates2[0].slice(1), [0, 0], 'new content exactly arrived');
    assertEqual(menuSway, -6, 'background at its new resting offset (full travel)');
    // non-menu screen -> not handled (caller falls back to the regular frame)
    const r2 = fake_overlay_r();      // screen_name 'game'
    assertEqual(AGD.draw_scroll_frame(r2, tr, 16), false, 'game screen falls back');
});

test('transition: renderer glue captures the content layer and composites scroll frames', function() {
    const r = new FakeRenderer();
    r.screen_name = 'levels';
    let uiCalls = 0, menuCalls = 0;
    r.ui_draw = function() { uiCalls++; };
    r.draw_menu_screen = function() { menuCalls++; };
    r.update_particles = function() {};
    r.begin_transition('scroll', null, -1);
    assertEqual(r.transition_active(), true, 'running');
    assertEqual(r.transition.dir, -1, 'direction stored');
    assertTrue(!!r.transition.content, 'content layer captured');
    assertEqual(r.transition.snapshot, null, 'no full snapshot for the push');
    assertEqual(r.transition.bgFrom, 0, 'background starts at its resting offset');
    assertEqual(r.transition.bgDelta, 6, 'travels one amplitude (0.05*120) rightward');
    assertEqual(uiCalls, 1, 'old content rendered once at capture time');
    r.draw(16.7);
    assertEqual(r.frames_drawn, 0, 'base draw skipped during the push');
    assertEqual(menuCalls, 1, 'live background drawn in the scroll frame');
    assertEqual(uiCalls, 2, 'new content drawn live each frame');
    let guard = 0;
    while (r.transition_active() && guard++ < 100) { r.draw(16.7); }
    assertEqual(r.transition_active(), false, 'push finished');
    assertEqual(r.frames_drawn, 0, 'even the finishing frame used the scroll frame');
    assertEqual(r.menuBgSway, 6, 'background KEPT its translated position (no snap back)');
    r.draw(16.7);
    assertEqual(r.frames_drawn, 1, 'base draw resumes after the push');
});

test('transition: renderer glue falls back to Toudou when leaving a level without a button', function() {
    const r = new FakeRenderer();
    r.begin_transition('iris');
    assertDeepEqual(r.transition.from, { x: 60, y: 57 }, 'Esc exit: iris grows from Toudou');
    const r2 = new FakeRenderer();
    r2.screen_name = 'levels';
    r2.begin_transition('iris');
    assertEqual(r2.transition.from, null, 'no Toudou on menus -> center fallback');
    const r3 = new FakeRenderer();
    r3.begin_transition('iris', { x: 12, y: 34 });
    assertDeepEqual(r3.transition.from, { x: 12, y: 34 }, 'pressed button wins over Toudou');
});

test('transition: renderer glue switches instantly under reduced motion', function() {
    const r = new FakeRenderer();
    r.reduced = true;
    r.begin_transition('dither-fade');
    assertEqual(r.transition_active(), false, 'no transition');
    assertEqual(r.transition, null, 'no state kept');
    r.draw(16.7);
    assertEqual(r.frames_drawn, 1, 'base screen still drawn');
    assertEqual(r.canvas.calls.length, 0, 'no overlay painted');
});

test('transition: resize wrapper cancels active transition and re-clamps sway', function() {
    // Regression: a resize mid-push left the captured content layer at the old
    // device size and bgDelta recorded under the old viewW — stale bitmap at
    // wrong scale. The resize wrapper (in the transition glue, not renderer.mjs)
    // cancels cleanly and re-clamps the persistent sway against the new width.
    const r = new FakeRenderer();
    r.menuBgSway = 100; // beyond one amplitude (0.05 * 120 = 6)
    r.transition = { active: true, style: 'scroll' };
    // Trigger a resize to a wider viewport via the wrapped resize().
    r._pendingW = 200; r._pendingH = 160;
    r.resize();
    assertEqual(r.viewW, 200, 'resize applied');
    assertEqual(r.transition, null, 'active transition cancelled on resize');
    assertEqual(r.menuBgSway, 10, 'sway re-clamped to new amplitude (0.05 * 200)');
    // No-op resize (same dimensions) leaves everything untouched.
    const r2 = new FakeRenderer();
    r2.menuBgSway = 3;
    r2.transition = { active: true, style: 'scroll' };
    r2.resize(); // _pendingW is 0 -> viewW unchanged -> early return
    assertEqual(r2.transition.active, true, 'no-op resize keeps transition');
    assertEqual(r2.menuBgSway, 3, 'no-op resize keeps sway');
});

test('transition: resize wrapper also reacts to frame-only and dpr-only changes', function() {
    // Previously unexercised: FakeRenderer had no ui_frame, so the frame
    // comparison was '' == '' and the advertised check never ran; dpr/renderScale
    // were not compared at all while the comment claimed "whole geometry".
    const r = new FakeRenderer();
    r.transition = { active: true, style: 'scroll' };
    r._pendingFrame = { x: 47, y: 0, w: 26, h: 80 };   // insets moved, box unchanged
    r.resize();
    assertEqual(r.transition, null, 'frame-only change cancels the transition');

    const r2 = new FakeRenderer();
    r2.transition = { active: true, style: 'scroll' };
    r2._pendingDpr = 2;                                 // monitor DPI switch, box unchanged
    r2.resize();
    assertEqual(r2.dpr, 2, 'dpr applied');
    assertEqual(r2.transition, null, 'dpr-only change cancels the transition (stale device-sized capture)');

    const r3 = new FakeRenderer();
    r3.transition = { active: true, style: 'scroll' };
    r3._pendingFrame = { x: 0, y: 0, w: 120, h: 80 };  // same frame as the constructor
    r3.resize();
    assertEqual(r3.transition.active, true, 'identical frame is still a no-op');
});

// ---- Regression tests for thermos review findings ----

test('transition: for_pair resolves every wired screen pair with style and direction', function() {
    assertDeepEqual(AG.for_pair('intro', 'levels'), { style: 'dither-fade', dir: 1 }, 'intro -> levels');
    assertDeepEqual(AG.for_pair('levels', 'intro'), { style: 'dither-fade', dir: 1 }, 'levels -> intro');
    assertDeepEqual(AG.for_pair('levels', 'game'), { style: 'iris', dir: 1 }, 'levels -> game');
    assertDeepEqual(AG.for_pair('game', 'game'), { style: 'iris', dir: 1 }, 'game -> game (retry)');
    assertDeepEqual(AG.for_pair('game', 'levels'), { style: 'iris', dir: 1 }, 'game -> levels');
    // Menu push directions follow the shelf: settings · levels · shop.
    assertDeepEqual(AG.for_pair('levels', 'shop'), { style: 'scroll', dir: 1 }, 'toward boutique: from right');
    assertDeepEqual(AG.for_pair('shop', 'levels'), { style: 'scroll', dir: -1 }, 'back from boutique: from left');
    assertDeepEqual(AG.for_pair('levels', 'settings'), { style: 'scroll', dir: -1 }, 'toward settings: from left');
    assertDeepEqual(AG.for_pair('settings', 'levels'), { style: 'scroll', dir: 1 }, 'back from settings: from right');
    // Unwired pairs switch instantly.
    assertEqual(AG.for_pair('intro', 'game'), null, 'intro -> game not wired');
    assertEqual(AG.for_pair('shop', 'settings'), null, 'shop -> settings not wired');
    assertEqual(AG.for_pair('settings', 'shop'), null, 'settings -> shop not wired');
    assertEqual(AG.for_pair('intro', 'intro'), null, 'same non-game screen not wired');
});

test('transition: create throws on unknown style (no silent fallback)', function() {
    // for_pair returns null (not a throw) for unwired/off-shelf pairs — the
    // adjacency derivation makes off-shelf scroll pairs impossible by
    // construction. The loud-failure guarantee lives in create().
    assertEqual(AG.for_pair('intro', 'shop'), null, 'intro->shop: not wired, returns null');
    let threw = false;
    try { AG.create('bogus-style'); } catch (e) { threw = true; }
    assertEqual(threw, true, 'unknown style throws (no silent dither-fade fallback)');
});

test('transition: draw_scroll_frame clamps the painted background offset like the commit', function() {
    // Regression: the finishing frame painted bgFrom+bgDelta UNCLAMPED, then
    // the commit clamped menuBgSway — a visible snap whenever the sum exceeded
    // one sway amplitude (e.g. repeated same-direction pushes on the debug page).
    const r = fake_overlay_r();       // 120 CSS px wide -> amplitude 6
    r.screen_name = 'levels';
    let menuSway = null;
    r.draw_menu_screen = function(ctx, dt, sway) { menuSway = sway; };
    r.ui_draw = function() {};
    r.update_frame_animations = function() {};
    const tr = AGD.create('scroll');
    tr.dir = 1;
    tr.content = H.recording_canvas();
    tr.content.width = 240; tr.content.height = 160;
    AGD.begin(tr, false);
    // Simulate accumulated offset: bgFrom already at -6 (one amplitude left),
    // and another leftward push of -6 -> unclamped sum -12, clamped to -6.
    tr.bgFrom = -6;
    tr.bgDelta = -6;
    AGD.draw_scroll_frame(r, tr, 16, 1);  // finishing frame at full progress
    assertEqual(menuSway, -6, 'finishing frame paints the CLAMPED offset (-6, not -12)');
    // The commit must agree with what was painted.
    const committed = AG.clamp_sway(tr.bgFrom + tr.bgDelta, r.viewW);
    assertEqual(committed, menuSway, 'commit matches the painted offset — no snap');
});

test('transition: reduced-motion flip mid-push cancels without committing sway', function() {
    // Regression: the draw wrap treated a reduced-motion cancel as a natural
    // finish and committed menuBgSway — a background jump under reduced motion.
    const r = new FakeRenderer();
    r.screen_name = 'levels';
    r.ui_draw = function() {};
    r.draw_menu_screen = function() {};
    r.update_frame_animations = function() {};
    r.begin_transition('scroll', null, 1);
    assertEqual(r.transition_active(), true, 'push running');
    r.draw(16.7);
    const swayBefore = r.menuBgSway;
    // Flip reduced motion mid-push (the matchMedia listener in renderer.mjs
    // updates renderer.reduced live; here we set it directly).
    r.reduced = true;
    r.draw(16.7);
    assertEqual(r.transition_active(), false, 'cancelled');
    assertEqual(r.menuBgSway, swayBefore, 'sway NOT committed on reduced-motion cancel');
    assertEqual(r.transition, null, 'transition state cleared');
});

test('transition: toudou_screen_point prefers the drawn position over the from-cell', function() {
    // Regression: Esc-exit iris anchored to td.fx/fy (the from-cell), up to one
    // cell from where Toudou is visibly standing mid-glide.
    const r = fake_overlay_r();
    // No lastX/lastY -> falls back to fx/fy (backward compatible).
    assertDeepEqual(AGD.toudou_screen_point(r), { x: (40 - 10) * 2, y: (30 - 5) * 2 + 7 },
        'falls back to fx/fy when lastX/lastY are null');
    // With lastX/lastY set (mid-glide drawn position), those win.
    r.toudou.lastX = 55; r.toudou.lastY = 42;
    assertDeepEqual(AGD.toudou_screen_point(r), { x: (55 - 10) * 2, y: (42 - 5) * 2 + 7 },
        'uses the drawn position when available');
});

test('transition: create throws on unknown style rather than silently falling back', function() {
    let threw = false;
    try { AG.create('typo-style'); } catch (e) { threw = /unknown style/.test(e.message); }
    assertEqual(threw, true, 'unknown style name throws a descriptive error');
    // Known styles still work.
    assertEqual(AG.create('dither-fade').style, 'dither-fade', 'dither-fade ok');
    assertEqual(AG.create('iris').style, 'iris', 'iris ok');
    assertEqual(AG.create('scroll').style, 'scroll', 'scroll ok');
    assertEqual(AG.create().style, 'dither-fade', 'default ok');
});

test('transition: dither tile cache holds one cell size at a time, per renderer', function() {
    // Regression: the cache key carried the cell size, so resizing through
    // several integer scales retained a tile set per historical scale.
    // The cache now clears on a cell-size change (cell_px_for: scale 3 -> 3px,
    // scale 5 -> 5px cells) and keys tiles by step only. Thermos review: the
    // cache is per RENDERER — two renderers at different scales never clear
    // each other's tiles.
    const rA = { zoom: 3 }, rB = { zoom: 5 };
    const a1 = AGD.tile(rA, 1);
    const b1 = AGD.tile(rB, 1);
    assertTrue(a1 !== b1, 'different cell sizes bake different tiles');
    assertEqual(a1.width, AGD.BAYER_N * 3, 'scale 3 tile at 3px cells');
    assertEqual(b1.width, AGD.BAYER_N * 5, 'scale 5 tile at 5px cells');
    assertEqual(AGD.tile(rB, 1), b1, 'cached within the current cell size');
    assertEqual(AGD.tile(rB, 2), AGD.tile(rB, 2), 'second step baked once, then cached');
    // The other renderer's cache is untouched by rB's bakes.
    assertEqual(AGD.tile(rA, 1), a1, 'a second renderer never clears the first one\'s tiles');
    rA.zoom = 5; // resize rA to rB's scale: rA's own cache clears, rB's holds
    const a2 = AGD.tile(rA, 1);
    assertTrue(a2 !== a1, 'a cell-size change rebakes (one size live per renderer)');
    assertEqual(a2.width, AGD.BAYER_N * 5, 'rebake at the new cell size');
    assertTrue(a2 !== b1, 'each renderer owns its own canvas even at the same cell size');
    assertEqual(AGD.tile(rA, 1), a2, 'the rebaked tile is then cached');
    assertEqual(AGD.tile(rB, 1), b1, 'rB keeps its own cache across rA\'s resize');
});
