// Screen-transition effects (backlog): a dithered fade through the panel cream
// between the title and the level select, a black iris wipe when entering or
// leaving a level, and a parallax menu push between the level select, the
// boutique and the settings. Fades/iris snapshot the old screen's last
// presented frame when the switch is requested; the menu push instead captures
// the old screen's CONTENT as a transparent layer (background excluded) and
// composites its own frame. All keep the switch itself synchronous (callers
// like start_level rely on show_screen returning with the new screen already
// active):
//
//   dither-fade — phase "out" draws the snapshot while an ordered Bayer
//   dither of cream pixels grows to full coverage; phase "in" shrinks it away.
//   iris — phase "out" grows a BLACK circle from the origin point (the pressed
//   button, or Toudou when leaving a level without one) until it covers the
//   old screen; a short HOLD pauses on full black between the two circles;
//   phase "in" opens the new screen as a visible circle growing from Toudou,
//   the black receding outside it. Iris and push progress are ease-in-out
//   (smootherstep, quintic).
//   scroll — a single continuous phase: the live menu background keeps its
//   constant scale and glides to a new resting offset (where it STAYS after
//   the push; the menu bg's baked side bleed absorbs the sway so no edge is
//   exposed), the captured old content slides out one side and the new
//   screen's live content slides in from the other.
//
// The dither uses an 8x8 Bayer matrix at CELL_PX CSS pixels per cell, so the
// fade reads as deliberate pixel-art texture instead of a smooth alpha blend.
// prefers-reduced-motion skips the effect entirely (instant switch); the
// renderer tracks the OS setting live (matchMedia listener in render.js), so
// flipping it mid-transition cancels the overlay on the next frame — without
// committing a menu-push background offset (the sway stays where it was).
//
// Integration: the IIFE at the bottom wraps Renderer.prototype.draw (this file
// loads after ange-gardien-render.js) to advance the timer and paint the
// overlay after the regular frame. ange-gardien-ui.js asks AGTransition.for_pair
// for the style/direction of each screen switch and gates pointer/keyboard input
// while one runs. When this file is not loaded (Node unit tests, focused debug
// pages) Renderer.prototype.draw stays the original and nothing changes.

var AGTransition = (function() {
    var PHASE_MS = 320;        // dither-fade, per phase (out + in = 640 ms)
    var IRIS_OUT_MS = 640;     // iris: the black bloom grows from the button
    var IRIS_HOLD_MS = 200;    // iris: pause on full black between the circles
    var IRIS_IN_MS = 480;      // iris: the level opens from Toudou
    var SCROLL_MS = 360;       // menu push: one continuous phase (in_ms = 0)
    var PARALLAX_FRAC = 0.05;  // background sway amplitude, fraction of width
    // Snapshot resolution scale for iris/dither "out" phases. The full-canvas
    // snapshot blit is the most expensive per-frame operation during transitions
    // (3.7M pixels on a 2560x1440 canvas). Capturing at a lower resolution and
    // letting draw_overlay scale it back up reduces that cost quadratically.
    // The game renders at 544x384 natively with nearest-neighbor upscaling, so
    // at integer-ratio scales the round-trip is visually lossless for the game
    // content (pixel-art aesthetic hides any residual softening).
    // 1.0 = full resolution (default), 0.5 = half (4x fewer pixels).
    var SNAPSHOT_SCALE = 0.5;
    // The menu screens sit on a horizontal shelf — settings sits LEFT of the
    // level select, the boutique RIGHT.
    var SCROLL_ORDER = { settings: 0, levels: 1, shop: 2 };
    // Screen-pair → transition style: the SINGLE source of truth for which
    // switches animate (formerly split between ui.js TRANSITION_STYLES and this
    // module's SCROLL_ORDER/scroll_dir — two tables edited in sync, which is
    // how the shelf-order comment drifted out of date). for_pair() below is the
    // only caller-facing entry point. Nested object (not 'a>b' keys) so every
    // literal stays inside FONT_CHARSET for the font audit.
    var PAIR_STYLES = {
        intro: { levels: 'dither-fade' },
        levels: { intro: 'dither-fade', game: 'iris', shop: 'scroll', settings: 'scroll' },
        game: { game: 'iris', levels: 'iris' },
        shop: { levels: 'scroll' },
        settings: { levels: 'scroll' }
    };
    var DURATIONS = {
        'dither-fade': { out: PHASE_MS, hold: 0, in: PHASE_MS },
        iris: { out: IRIS_OUT_MS, hold: IRIS_HOLD_MS, in: IRIS_IN_MS },
        scroll: { out: SCROLL_MS, hold: 0, in: 0 }
    };

    // Smootherstep ease-in-out (quintic): zero first AND second derivatives
    // at both ends, symmetric, through (0.5, 0.5). Gentler starts and stops
    // than cubic smoothstep — the acceleration itself eases in and out, so
    // motion glides rather than merely decelerating. Applied to the iris
    // radius and the menu-push progress. The dithered fade keeps its linear
    // (quantized) progression.
    //   f(x) = 6x⁵ - 15x⁴ + 10x³ = x³(x(6x - 15) + 10)
    function ease_in_out(x) {
        if (x <= 0) { return 0; }
        if (x >= 1) { return 1; }
        return x * x * x * (x * (6 * x - 15) + 10);
    }

    // Bounds the persistent menu-background offset to one sway amplitude, so
    // offsets can never accumulate into a drift whatever the navigation path.
    function clamp_sway(v, w) {
        var m = PARALLAX_FRAC * w;
        return v < -m ? -m : (v > m ? m : v);
    }
    var BAYER_N = 8;           // 8x8 ordered dither matrix (64 fade steps)
    var STEPS = BAYER_N * BAYER_N;
    var CELL_PX = 4;           // CSS pixels per dither cell (chunkier = more pixel-art)
    var CREAM = '#f2ead8';     // panel cream, shared with draw_panel/buttons
    var IRIS_COLOR = '#000000'; // the iris wipe is black

    // Classic recursive Bayer matrix: M1 = [[0]], and each doubling quadruples
    // the previous values and offsets the quadrants by 0, 2, 3, 1 (TL, TR, BL,
    // BR), giving M2 = [[0,2],[3,1]]. The result is a permutation of
    // 0..n*n-1, which is what makes the dither coverage exact per step.
    function bayer_matrix(n) {
        if (n <= 1) { return [[0]]; }
        var half = bayer_matrix(n / 2);
        var h = n / 2;
        var m = [];
        for (var y = 0; y < n; y++) {
            var row = [];
            for (var x = 0; x < n; x++) {
                var q = (y < h ? (x < h ? 0 : 2) : (x < h ? 3 : 1));
                row.push(half[y % h][x % h] * 4 + q);
            }
            m.push(row);
        }
        return m;
    }

    var BAYER = bayer_matrix(BAYER_N);

    // Resolve a screen pair to its transition policy: { style, dir } for a
    // wired pair, null when the switch is instant. `dir` is the menu-push
    // direction (+1 = the new screen arrives from the right). A scroll pair
    // whose screens are not on the menu shelf is a wiring bug — throw loudly
    // instead of silently defaulting a direction.
    function for_pair(from, to) {
        var row = PAIR_STYLES[from];
        var style = row ? row[to] : null;
        if (!style) { return null; }
        var dir = 1;
        if (style === 'scroll') {
            var a = SCROLL_ORDER[from], b = SCROLL_ORDER[to];
            if (a === undefined || b === undefined) {
                throw new Error('AGTransition: scroll pair off the menu shelf: ' +
                    from + ' to ' + to);
            }
            dir = scroll_dir(from, to);
        }
        return { style: style, dir: dir };
    }

    function create(style, origin) {
        var name = style || 'dither-fade';
        var d = DURATIONS[name];
        // Unknown style names throw: a typo must fail loud, not paint nothing
        // while input stays gated for the fallback duration.
        if (!d) { throw new Error('AGTransition.create: unknown style ' + name); }
        return { active: false, phase: 'idle', t: 0,
            style: name, snapshot: null,
            out_ms: d.out, hold_ms: d.hold || 0, in_ms: d.in,
            // iris origin point (canvas CSS px), typically the pressed
            // button's center; null falls back to Toudou (leaving a level)
            // or the canvas center
            from: origin || null };
    }

    // Duration of the current phase — styles may pace out, hold and in
    // differently.
    function phase_ms(tr) {
        if (tr.phase === 'out') { return tr.out_ms; }
        if (tr.phase === 'hold') { return tr.hold_ms; }
        return tr.in_ms;
    }

    // Push direction on the menu shelf. INTERNAL: for_pair() is the only
    // caller, and only for pairs already validated against SCROLL_ORDER.
    // Shelf order is settings · levels · shop (settings LEFT, boutique RIGHT):
    // moving toward the boutique (higher index) pushes content left, so the
    // new screen arrives from the right (dir +1); moving toward the settings
    // (lower index) pushes right, new screen from the left (dir -1).
    function scroll_dir(from, to) {
        var a = SCROLL_ORDER[from], b = SCROLL_ORDER[to];
        return b > a ? 1 : (b < a ? -1 : 1);
    }

    // Starts the "out" phase. Returns false when the transition must not run
    // (reduced motion): the caller then switches instantly and keeps no state.
    function begin(tr, reduced) {
        if (reduced) {
            tr.active = false; tr.phase = 'idle'; tr.t = 0;
            return false;
        }
        tr.active = true; tr.phase = 'out'; tr.t = 0;
        return true;
    }

    // Advances the timer and returns true while the transition still runs.
    // The remainder carries across the phase boundary, and one large dt (frame
    // hitch) can cross both phases and finish the transition in a single call.
    function update(tr, dt, reduced) {
        if (!tr.active) { return false; }
        if (reduced) {
            tr.active = false; tr.phase = 'idle'; tr.t = 0;
            return false;
        }
        tr.t += dt;
        while (tr.active && tr.t >= phase_ms(tr)) {
            tr.t -= phase_ms(tr);
            // in_ms === 0 marks a single-phase style (the menu push): the
            // out phase IS the whole transition. hold_ms === 0 skips the
            // black pause between the iris circles.
            if (tr.phase === 'out') {
                if (tr.hold_ms > 0) { tr.phase = 'hold'; }
                else if (tr.in_ms > 0) { tr.phase = 'in'; }
                else { tr.active = false; tr.phase = 'idle'; tr.t = 0; }
            } else if (tr.phase === 'hold') {
                if (tr.in_ms > 0) { tr.phase = 'in'; }
                else { tr.active = false; tr.phase = 'idle'; tr.t = 0; }
            } else {
                tr.active = false; tr.phase = 'idle'; tr.t = 0;
            }
        }
        return tr.active;
    }

    // Mask coverage 0..1 for the current phase: rising during "out", falling
    // during "in". Continuous across the boundary (both sides reach 1), so the
    // screen is fully covered for exactly one instant at the switch.
    function coverage(tr) {
        if (!tr.active) { return 0; }
        if (tr.phase === 'hold') { return 1; } // paused on full black
        var c = tr.t / phase_ms(tr);
        if (c < 0) { c = 0; } else if (c > 1) { c = 1; }
        return tr.phase === 'out' ? c : 1 - c;
    }

    // Quantizes a coverage to a dither step in 0..STEPS.
    function step_for(c) {
        var s = Math.round(c * STEPS);
        return s < 0 ? 0 : (s > STEPS ? STEPS : s);
    }

    // Ordered-dither threshold test: cell (row i, col j) is cream at the given
    // step when its Bayer value is below the step. Because the matrix is a
    // permutation of 0..STEPS-1, exactly `step` cells are cream at each step.
    function cell_cream(step, i, j) {
        return BAYER[i][j] < step;
    }

    // --- canvas side (browser only; the pure logic above runs in Node tests) ---

    var tiles = [];

    // One repeatable dither tile per step: a BAYER_N x BAYER_N cell grid at
    // CELL_PX per cell, cream where the Bayer threshold is below the step.
    // Cached — the tiles are static for the lifetime of the page.
    function tile(step) {
        if (tiles[step]) { return tiles[step]; }
        var c = document.createElement('canvas');
        c.width = BAYER_N * CELL_PX;
        c.height = BAYER_N * CELL_PX;
        var cx = c.getContext('2d');
        cx.fillStyle = CREAM;
        for (var i = 0; i < BAYER_N; i++) {
            for (var j = 0; j < BAYER_N; j++) {
                if (cell_cream(step, i, j)) {
                    cx.fillRect(j * CELL_PX, i * CELL_PX, CELL_PX, CELL_PX);
                }
            }
        }
        tiles[step] = c;
        return c;
    }

    // Snapshots the canvas as it currently stands (the old screen's last
    // presented frame) so phase "out" can keep showing it after the switch.
    // The snapshot is filled with the canvas's CSS background color first
    // (#3f8fd2, W_BASE — see #board-canvas in ange-gardien.css): the game
    // screen renders in a fixed 544x384 space and on larger viewports leaves
    // the surrounding canvas unpainted (transparent, showing the CSS background
    // through). Without the opaque fill those holes would be captured as
    // transparent pixels, and the NEW screen would show through them during
    // the transition instead of the old screen's background.
    //
    // The snapshot is captured at SNAPSHOT_SCALE resolution (default 0.5) to
    // reduce the per-frame blit cost during the "out" phase. draw_overlay
    // scales it back to full canvas size — with imageSmoothingEnabled=false
    // on both ends, the nearest-neighbor round-trip is visually lossless for
    // the pixel-art game content at integer-ratio scales.
    function capture(tr, canvas) {
        if (typeof document === 'undefined' || !canvas || !canvas.width) { return; }
        var snap = document.createElement('canvas');
        snap.width = Math.max(1, Math.round(canvas.width * SNAPSHOT_SCALE));
        snap.height = Math.max(1, Math.round(canvas.height * SNAPSHOT_SCALE));
        var cx = snap.getContext('2d');
        cx.imageSmoothingEnabled = false;
        cx.fillStyle = '#3f8fd2'; // W_BASE — matches #board-canvas CSS background
        cx.fillRect(0, 0, snap.width, snap.height);
        cx.drawImage(canvas, 0, 0, canvas.width, canvas.height,
            0, 0, snap.width, snap.height);
        tr.snapshot = snap;
    }

    // Iris geometry, in canvas CSS px. rmax is the distance from the anchor
    // point to the farthest canvas corner — the radius that covers the whole
    // screen. Phase "out": the black circle grows from the anchor (r rises
    // with the coverage). Phase "in": the VISIBLE circle grows from the
    // anchor (r falls as the coverage falls), the black receding outside it.
    // Both phases are fully black at the midpoint, so the wipe is continuous.
    // Pure: unit-tested in Node.
    function iris_circle(tr, cx, cy, w, h) {
        var dx = Math.max(cx, w - cx), dy = Math.max(cy, h - cy);
        var rmax = Math.sqrt(dx * dx + dy * dy);
        var c = ease_in_out(coverage(tr));
        var r = tr.phase === 'out' ? rmax * c : rmax * (1 - c);
        return { cx: cx, cy: cy, rmax: rmax, r: r };
    }

    // Toudou's position on screen, in canvas CSS px, using the same transform
    // as the game draw (camera rounded, zoom, world viewport offset). Null
    // when there is no map (menus): the iris then falls back to the center.
    // Uses the last DRAWN world position (td.lastX/lastY — the interpolated
    // fx->tx glide with hop and TOUDOU_LIFT already applied by draw_toudou)
    // when available, so an Esc-exit iris blooms from where Toudou is visibly
    // standing, not from his from-cell up to one cell (32px x zoom) away.
    // Falls back to fx/fy before the first draw (lastX null).
    function toudou_screen_point(r) {
        if (!r.map || !r.toudou || !r.camera) { return null; }
        var td = r.toudou;
        var wx = (td.lastX !== null && td.lastX !== undefined) ? td.lastX : td.fx;
        var wy = (td.lastY !== null && td.lastY !== undefined) ? td.lastY : td.fy;
        return {
            x: (wx - Math.round(r.camera.x)) * r.zoom,
            y: (wy - Math.round(r.camera.y)) * r.zoom + r.uiLayout.worldY
        };
    }

    // The iris anchors for the current phase, in canvas CSS px: "out" grows
    // the black from the origin point (the pressed button, Toudou when
    // leaving a level without one, else the canvas center); "in" opens the
    // new screen from Toudou when it is the game, else from the center (his
    // old position would be meaningless on a menu).
    function iris_anchors(r, tr) {
        var center = { x: r.viewW / 2, y: r.viewH / 2 };
        var to = (r.screen_name === 'game' ? toudou_screen_point(r) : null) || center;
        return { from: tr.from || center, to: to };
    }

    // Captures the CURRENT screen's content as a transparent layer (device
    // resolution), background excluded. Called at switch time, while the old
    // screen state is still live.
    //
    // INVARIANT (load-bearing): every renderer draw method that ui_draw can
    // reach MUST read the target context from `this.ctx` at call time — none
    // may cache or close over the context. The capture works by swapping
    // r.ctx to an offscreen context for the duration of the ui_draw call;
    // any method that captured ctx earlier would keep drawing to the main
    // canvas and silently corrupt both the capture and the presented frame.
    // If a future draw method needs a cached context, it must take it as a
    // parameter instead. The try/finally guarantees the swap is undone even
    // when ui_draw throws.
    //
    // The layer re-renders content at switch time (ui_draw(r, 0)) rather than
    // blitting the last presented frame: menu content is a pure function of
    // state, so the re-render matches what was on screen, and the background
    // (owned by draw_menu_screen, not ui_draw) stays live under the push.
    // Menu content paints no opaque full-screen fill, so the layer stays
    // transparent where the sky/hills show through.
    function capture_content(r) {
        if (typeof document === 'undefined' || !r.ui_draw ||
                !r.canvas || !r.canvas.width) { return null; }
        var layer = document.createElement('canvas');
        layer.width = r.canvas.width;
        layer.height = r.canvas.height;
        var lctx = layer.getContext('2d');
        lctx.imageSmoothingEnabled = false;
        var saved = r.ctx;
        r.ctx = lctx;
        try {
            var baseScale = r.dpr / r.renderScale;
            lctx.save();
            if (baseScale !== 1 && lctx.scale) { lctx.scale(baseScale, baseScale); }
            r.ui_draw(r, 0);
            lctx.restore();
        } finally {
            r.ctx = saved;
        }
        return layer;
    }

    // Menu push frame: the live menu background keeps its constant scale and
    // glides from its current resting offset to the next one — where it STAYS
    // after the push — while the captured old content slides out and the new
    // screen's content (live ui_draw) slides in from the opposite side.
    // Returns false when the current screen is not a menu (the caller then
    // falls back to the regular frame). `forceP` overrides the progress: the
    // finishing frame renders at exactly 1 so the handoff never pops.
    function draw_scroll_frame(r, tr, dt, forceP) {
        var ctx = r.ctx, cv = r.canvas;
        if (!ctx || !cv || !cv.width) { return false; }
        if (r.screen_name === 'game' || r.screen_name === 'intro') { return false; }
        var baseScale = r.dpr / r.renderScale;
        var W = r.viewW, H = r.viewH;
        var p = forceP !== undefined ? forceP : coverage(tr); // 0..1 progress
        var pe = ease_in_out(p);           // eased progress (gliding ends)
        var dir = tr.dir || 1;
        var oldX = -pe * W * dir;           // old content exit offset (CSS px)
        var newX = (1 - pe) * W * dir;      // new content entry offset
        // The background travels monotonically from its current resting offset
        // to the next one and stays there. bgFrom/bgDelta are recorded at
        // switch time; the fallback keeps manually-built states working.
        // CLAMPED identically to the commit in the draw wrap: without this,
        // the finishing frame paints the unclamped offset and the commit then
        // clamps it — a visible background snap on the next regular frame
        // whenever |bgFrom + bgDelta| exceeds one sway amplitude.
        var bgFrom = tr.bgFrom || 0;
        var bgDelta = tr.bgDelta;
        if (bgDelta === undefined) { bgDelta = -PARALLAX_FRAC * W * dir; }
        var bgX = clamp_sway(bgFrom + bgDelta * pe, W); // background offset (CSS px)
        // Per-frame animation side effects go through the SAME shared path as
        // the regular Renderer.prototype.draw (update_frame_animations covers
        // particles, floating-text life and Toudou angle interpolation) — the
        // scroll frame must not re-implement a subset that drifts out of sync.
        if (r.update_frame_animations) { r.update_frame_animations(dt); }
        else if (r.update_particles) { r.update_particles(dt); }
        ctx.save();
        if (ctx.setTransform) { ctx.setTransform(1, 0, 0, 1, 0, 0); }
        ctx.clearRect(0, 0, cv.width, cv.height);
        // 1. background: live, at its constant cover scale — the sway is a
        // pure translation and the menu bg's baked side bleed absorbs it, so
        // the background never zooms and never shows an edge.
        r.draw_menu_screen(ctx, dt, bgX);
        // 2. old content layer sliding out (device-px blit, rounded = crisp)
        if (tr.content && ctx.drawImage) {
            ctx.drawImage(tr.content, Math.round(oldX * baseScale), 0);
        }
        // 3. new content sliding in (live ui_draw under the slide translate)
        if (r.ui_draw) {
            ctx.save();
            if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
            if (ctx.translate) { ctx.translate(newX, 0); }
            r.ui_draw(r, dt);
            ctx.restore();
        }
        ctx.restore();
        return true;
    }

    // Paints the transition overlay over the whole canvas, on top of everything
    // (HUD included). Called after the regular frame draw; resets to the
    // identity transform first. The style selects the mask shape and color;
    // both styles show the snapshot during phase "out".
    function draw_overlay(r, tr) {
        var ctx = r.ctx;
        var cv = r.canvas;
        if (!ctx || !cv || !cv.width) { return; }
        ctx.save();
        if (ctx.setTransform) { ctx.setTransform(1, 0, 0, 1, 0, 0); }
        if (tr.phase === 'out' && tr.snapshot) {
            // stretch-cover in case the canvas was resized mid-transition
            ctx.drawImage(tr.snapshot, 0, 0, cv.width, cv.height);
        }
        if (tr.style === 'iris') { draw_iris(r, tr, ctx); }
        else if (tr.style === 'dither-fade') { draw_dither(r, tr, ctx, cv); }
        // 'scroll' composites its own frame (draw_scroll_frame) — no overlay
        ctx.restore();
    }

    // Dithered fade: an ordered Bayer pattern of cream pixels grows (out) or
    // shrinks (in) to full coverage. The pattern is drawn under the baseScale
    // transform so one cell is always CELL_PX CSS pixels whatever the device
    // pixel ratio, and stays crisp (imageSmoothingEnabled is false on the
    // main context).
    function draw_dither(r, tr, ctx, cv) {
        var baseScale = r.dpr / r.renderScale;
        var step = step_for(coverage(tr));
        if (step >= STEPS) {
            ctx.fillStyle = CREAM;
            ctx.fillRect(0, 0, cv.width, cv.height);
        } else if (step > 0) {
            if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
            var pat = ctx.createPattern ? ctx.createPattern(tile(step), 'repeat') : null;
            if (pat) {
                ctx.fillStyle = pat;
                // small margin: rounding between CSS and device pixels must
                // never leave an uncovered strip at the right/bottom edge
                ctx.fillRect(-2, -2, r.viewW + 4, r.viewH + 4);
            } else {
                ctx.fillStyle = CREAM;
                ctx.fillRect(0, 0, cv.width, cv.height);
            }
        }
    }

    // Iris wipe, drawn in canvas CSS px under the baseScale transform (so the
    // anchors — button centers and Toudou's screen point — share one space).
    // Phase "out": the black circle grows from the origin point over the
    // snapshot (clip to the inside of the circle). Phase "in": the new screen
    // opens from Toudou — black everywhere EXCEPT the growing visible circle
    // (rect + counter-clockwise arc gives the circle a zero winding number,
    // so the clip excludes it and the fill only covers the outside).
    function draw_iris(r, tr, ctx) {
        var baseScale = r.dpr / r.renderScale;
        if (baseScale !== 1 && ctx.scale) { ctx.scale(baseScale, baseScale); }
        var W = r.viewW, H = r.viewH;
        var anchors = iris_anchors(r, tr);
        var pt = tr.phase === 'out' ? anchors.from : anchors.to;
        var circle = iris_circle(tr, pt.x, pt.y, W, H);
        ctx.fillStyle = IRIS_COLOR;
        if (tr.phase === 'out') {
            if (circle.r <= 0) { return; }             // nothing black yet
            if (circle.r < circle.rmax) {
                ctx.beginPath();
                ctx.arc(circle.cx, circle.cy, circle.r, 0, Math.PI * 2, false);
                ctx.clip();
            }
            // else: r >= rmax covers the screen — plain full fill
            ctx.fillRect(-2, -2, W + 4, H + 4);
        } else {
            if (circle.r >= circle.rmax) { return; }   // open wide: no black
            if (circle.r > 0) {
                ctx.beginPath();
                if (ctx.rect) { ctx.rect(-2, -2, W + 4, H + 4); }
                ctx.arc(circle.cx, circle.cy, circle.r, 0, Math.PI * 2, true);
                ctx.clip();
            }
            // else: r <= 0 — fully black, plain full fill
            ctx.fillRect(-2, -2, W + 4, H + 4);
        }
    }

    return { PHASE_MS: PHASE_MS, IRIS_OUT_MS: IRIS_OUT_MS, IRIS_HOLD_MS: IRIS_HOLD_MS,
        IRIS_IN_MS: IRIS_IN_MS,
        SCROLL_MS: SCROLL_MS, PARALLAX_FRAC: PARALLAX_FRAC, SNAPSHOT_SCALE: SNAPSHOT_SCALE,
        BAYER_N: BAYER_N, STEPS: STEPS, CELL_PX: CELL_PX,
        CREAM: CREAM, IRIS_COLOR: IRIS_COLOR, BAYER: BAYER, bayer_matrix: bayer_matrix,
        for_pair: for_pair,
        create: create, begin: begin, update: update, coverage: coverage,
        phase_ms: phase_ms, scroll_dir: scroll_dir,
        ease_in_out: ease_in_out, clamp_sway: clamp_sway,
        step_for: step_for, cell_cream: cell_cream, iris_circle: iris_circle,
        iris_anchors: iris_anchors, toudou_screen_point: toudou_screen_point,
        tile: tile, capture: capture, capture_content: capture_content,
        draw_scroll_frame: draw_scroll_frame, draw_overlay: draw_overlay };
})();


// Renderer glue. Guarded so the file stays loadable in Node (pure-logic tests)
// and on focused debug pages that load ange-gardien-render.js without the
// transition: there, nothing is wrapped and begin_transition is absent.
(function() {
    if (typeof Renderer === 'undefined') { return; }
    var base_draw = Renderer.prototype.draw;

    // Advance the transition timer, then composite the frame: a finishing
    // menu push renders one last frame at full progress and commits the
    // background's new resting offset; an active push composites its own
    // frame; other styles draw the regular frame plus their overlay.
    Renderer.prototype.draw = function(dt) {
        var tr = this.transition;
        var wasScroll = !!(tr && tr.active && tr.style === 'scroll');
        if (tr && tr.active) { AGTransition.update(tr, dt, this.reduced); }
        if (wasScroll && tr && !tr.active) {
            if (this.reduced) {
                // Reduced-motion cancel mid-push: the OS setting flipped while
                // the push ran (the matchMedia listener in render.js updates
                // this.reduced live, and AGTransition.update cancelled the
                // transition on this frame). begin() refuses to start under
                // reduced motion, so an active scroll that is now inactive
                // with reduced set CAN only be a cancel. Do NOT render a
                // finishing frame or commit the sway — the whole point of
                // reduced motion is that nothing glides. The background stays
                // at its previous resting offset; the regular frame resumes.
                this.transition = null;
                base_draw.call(this, dt);
                return;
            }
            // The push just ended naturally: render one last frame at full
            // progress — content exactly arrived, background exactly at its
            // new resting offset — then commit that offset so the regular
            // frames continue from it with no pop. (draw_scroll_frame clamps
            // the painted offset identically to this commit, so the finishing
            // frame and the committed value always agree.)
            if (AGTransition.draw_scroll_frame(this, tr, dt, 1)) {
                this.menuBgSway = AGTransition.clamp_sway(
                    (tr.bgFrom || 0) + (tr.bgDelta || 0), this.viewW);
                this.transition = null;
                return;
            }
        }
        if (tr && tr.active && tr.style === 'scroll' &&
                AGTransition.draw_scroll_frame(this, tr, dt)) { return; }
        base_draw.call(this, dt);
        if (tr && tr.active) { AGTransition.draw_overlay(this, tr); }
    };

    // Requests a transition before a screen switch. `origin` is the iris
    // origin point in canvas CSS px (the pressed button's center); `dir` is
    // the menu-push direction (+1 forward / -1 back). The switch itself stays
    // synchronous — this only prepares the overlay/layers. Reduced motion
    // switches instantly and keeps no transition state. Re-requesting while
    // one runs replaces it; the fresh capture may then include one frame of
    // the previous overlay (the ui gates pointer and keyboard input while a
    // transition runs, so this only happens through programmatic calls).
    Renderer.prototype.begin_transition = function(style, origin, dir) {
        var tr = AGTransition.create(style, origin);
        tr.dir = dir || 1;
        if (!tr.from && this.screen_name === 'game') {
            // No pressed button (Esc, debug helpers): when leaving a level the
            // iris grows from Toudou — captured now, while the old screen's
            // camera and layout are still intact.
            tr.from = AGTransition.toudou_screen_point(this);
        }
        if (!AGTransition.begin(tr, this.reduced)) {
            this.transition = null;
            return;
        }
        if (style === 'scroll') {
            // Menu push: capture the OLD screen's content as a transparent
            // layer while the old state is still live (no full snapshot), and
            // record the background's travel — from its current resting offset
            // to the next one, one sway amplitude in the push direction.
            tr.content = AGTransition.capture_content(this);
            tr.bgFrom = this.menuBgSway || 0;
            tr.bgDelta = -AGTransition.PARALLAX_FRAC * this.viewW * tr.dir;
        } else {
            AGTransition.capture(tr, this.canvas);
        }
        this.transition = tr;
    };

    Renderer.prototype.transition_active = function() {
        return !!(this.transition && this.transition.active);
    };
})();
