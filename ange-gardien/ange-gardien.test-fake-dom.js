// Shared headless harness for the render case files, run by
// ange-gardien.test.js (gjs) — do not run standalone. Load it into a case
// file through the injected read_src:
//   const H = new Function('read_src', read_src('ange-gardien.test-fake-dom.js')
//       + '\n;return { recording_ctx: recording_ctx, recording_canvas: recording_canvas,'
//       + ' fake_document: fake_document, load_render_scope: load_render_scope };')(read_src);
//
// fake DOM: document.createElement('canvas') -> a canvas whose 2d context
// RECORDS every call (method + args + fillStyle), so the baked offscreen
// layers (bg, grass field, board) can be inspected headless. Injected into
// the render scope — the real build_bg / build_grass_field / redraw_board
// create their canvases through it.
//
// The context is TRANSFORM-AWARE: it maintains an affine matrix stack and
// appends the effective (transform-applied) destination
// rect to every drawImage log entry as 'eff', x, y, w, h after the raw
// arguments — raw argument indices are unchanged, so older assertions keep
// their meaning. Find the marker with call.indexOf('eff').

function recording_ctx(log) {
    // affine matrix [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f
    var m = [1, 0, 0, 1, 0, 0];
    var stack = [];
    var filterVal = 'none'; // ctx.filter — every assignment is recorded
    // save/restore stack the matrix AND the alpha/fillStyle/filter state
    // (faithful to real canvas — a ground_shadow blob must not leak its
    // gradient fillStyle or faded globalAlpha into the calls that follow it)
    function save_state() { stack.push({ m: m.slice(), ga: this.globalAlpha, fs: this.fillStyle, filter: filterVal }); }
    function restore_state() {
        if (!stack.length) { return; }
        var s = stack.pop();
        m = s.m; this.globalAlpha = s.ga; this.fillStyle = s.fs; filterVal = s.filter;
    }
    function multiply(m1, m2) {
        return [m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
            m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
            m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5]];
    }
    function eff_rect(x, y, w, h) {
        var xs = [], ys = [], i;
        var pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
        for (i = 0; i < 4; i++) {
            xs.push(m[0] * pts[i][0] + m[2] * pts[i][1] + m[4]);
            ys.push(m[1] * pts[i][0] + m[3] * pts[i][1] + m[5]);
        }
        var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
        var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
        return [x0, y0, x1 - x0, y1 - y0];
    }
    return { fillStyle: '', imageSmoothingEnabled: true, globalAlpha: 1,
        // ctx.filter: every assignment is recorded as a ['filter', value]
        // entry (text_shadow_pass blurs the shadow pass through it);
        // save/restore carry it like the real canvas (restored silently)
        get filter() { return filterVal; },
        set filter(v) { filterVal = v; log.push(['filter', v]); },
        fillRect: function(x, y, w, h) { log.push(['fillRect', x, y, w, h, this.fillStyle]); },
        clearRect: function(x, y, w, h) { log.push(['clearRect', x, y, w, h]); },
        drawImage: function() {
            var args = Array.prototype.slice.call(arguments);
            var entry = ['drawImage'].concat(args);
            var r = args.length >= 9 ? eff_rect(args[5], args[6], args[7], args[8])
                : (args.length >= 5 ? eff_rect(args[1], args[2], args[3], args[4]) : null);
            if (r) { entry.push('eff', r[0], r[1], r[2], r[3]); }
            log.push(entry);
        },
        save: function() { save_state.call(this); },
        restore: function() { restore_state.call(this); },
        translate: function(x, y) { m = multiply(m, [1, 0, 0, 1, x, y]); },
        scale: function(x, y) { m = multiply(m, [x, 0, 0, y, 0, 0]); },
        rotate: function(a) {
            var c = Math.cos(a), s = Math.sin(a);
            m = multiply(m, [c, s, -s, c, 0, 0]);
        },
        setTransform: function(a, b, c, d, e, f) {
            m = [a, b, c, d, e, f];
            log.push(['setTransform', a, b, c, d, e, f]);
        },
        beginPath: function() {},
        // M12 slice 7: arc/fill/gradients are recorded too (additive — raw
        // argument indices unchanged, older assertions keep their meaning).
        // arc appends the effective (transform-applied) center + radii as
        // 'eff', ex, ey, erx, ery, like drawImage's effective dest rect — the
        // ground_shadow blob (translate + squash scale + arc) is pinned
        // through its effective geometry.
        arc: function(x, y, r, a0, a1) {
            var ex = m[0] * x + m[2] * y + m[4], ey = m[1] * x + m[3] * y + m[5];
            var erx = r * Math.sqrt(m[0] * m[0] + m[1] * m[1]);
            var ery = r * Math.sqrt(m[2] * m[2] + m[3] * m[3]);
            log.push(['arc', x, y, r, a0, a1, 'eff', ex, ey, erx, ery]);
        },
        fill: function() {
            var fs = this.fillStyle;
            log.push(['fill', fs && fs.__grad ? fs.__grad : fs, this.globalAlpha]);
        },
        clip: function() {}, rect: function() {}, strokeRect: function() {},
        createRadialGradient: function(x0, y0, r0, x1, y1, r1) {
            log.push(['createRadialGradient', x0, y0, r0, x1, y1, r1]);
            return { __grad: 'radial', addColorStop: function() {} };
        } };
}
function recording_canvas() {
    const log = [];
    let ctx = null; // one context per canvas, like the real thing (transform state persists)
    return { width: 0, height: 0, calls: log,
        getContext: function() {
            if (!ctx) { ctx = recording_ctx(log); }
            return ctx;
        } };
}
const fake_document = { createElement: function(tag) {
    if (tag !== 'canvas') { throw new Error('unexpected element ' + tag); }
    return recording_canvas();
} };

// the real engine + render sources loaded into one Function scope with the
// fake document injected — same private scope as ange-gardien.test-render.js
function load_render_scope(read_src) {
    const renderSrc = ['ange-gardien-engine.js', 'ange-gardien-autotile.js', 'ange-gardien-anims.js', 'ange-gardien-render.js', 'ange-gardien-render-toudou.js', 'ange-gardien-render-butterfly.js', 'ange-gardien-render-particles.js', 'ange-gardien-render-text.js', 'ange-gardien-render-fx.js', 'ange-gardien-render-grass.js', 'ange-gardien-render-bg.js', 'ange-gardien-render-board.js']
        .map(read_src).join('\n');
    return new Function('document', renderSrc + '\n;return { Renderer: Renderer, anim_duration: anim_duration, ANIMS: ANIMS,'
        + ' anim_frame: anim_frame, anim_frame_phase: anim_frame_phase,'
        + ' make_rng: make_rng, bake_pond_water: bake_pond_water,'
        + ' bake_grass_field: bake_grass_field, bake_meadow_field: bake_meadow_field,'
        + ' meadow_blade: meadow_blade, emit_tone_row: emit_tone_row,'
        + ' bake_sky_strip: bake_sky_strip,'
        + ' MEADOW_BANDS: MEADOW_BANDS, MEADOW_SEED: MEADOW_SEED,'
        + ' MEADOW_LADDER: MEADOW_LADDER,'
        + ' MEADOW_HILL_A: MEADOW_HILL_A,'
        + ' MEADOW_HILL_B: MEADOW_HILL_B, MEADOW_HAZE: MEADOW_HAZE,'
        + ' GRASS_LADDER: GRASS_LADDER,'
        + ' GRASS_BASE: GRASS_BASE, GRASS_SHADE: GRASS_SHADE, GRASS_DEEP: GRASS_DEEP,'
        + ' GRASS_SUN: GRASS_SUN, GRASS_HI: GRASS_HI,'
        + ' gen_glitter_column: gen_glitter_column, gen_ambient_glints: gen_ambient_glints,'
        + ' water_glint_level: water_glint_level, W_GLINT_STEPS: W_GLINT_STEPS,'
        + ' bush_shake_dx: bush_shake_dx, BUSH_SHAKE_MS: BUSH_SHAKE_MS,'
        + ' plunge_pos: plunge_pos, PLUNGE_HOP_MS: PLUNGE_HOP_MS,'
        + ' PLUNGE_SINK_MS: PLUNGE_SINK_MS, PLUNGE_BEAT_MS: PLUNGE_BEAT_MS,'
        + ' W_BASE: W_BASE, RENDER_W: RENDER_W, RENDER_H: RENDER_H, SKY_H: SKY_H,'
        + ' CELL: CELL, BOARD_OX: BOARD_OX, BOARD_OY: BOARD_OY,'
        + ' SIM_STEP_MS: SIM_STEP_MS, COIN_LIFT: COIN_LIFT,'
        + ' TOUDOU_SHADOW_RX: TOUDOU_SHADOW_RX, TOUDOU_SHADOW_RY: TOUDOU_SHADOW_RY,'
        + ' TOUDOU_SHADOW_SHRINK: TOUDOU_SHADOW_SHRINK, TOUDOU_SHADOW_FADE: TOUDOU_SHADOW_FADE,'
        + ' TOUDOU_LIFT: TOUDOU_LIFT,'
        + ' hop_pose: hop_pose, toudou_shadow_metrics: toudou_shadow_metrics,'
        + ' HALO_BOB_MS: HALO_BOB_MS, HALO_BOB_PX: HALO_BOB_PX,'
        + ' intro_step_target: intro_step_target,'
        + ' INTRO_GROUND_Y: INTRO_GROUND_Y, INTRO_CENTER_X: INTRO_CENTER_X,'
        + ' INTRO_STEP_MS: INTRO_STEP_MS,'
        + ' INTRO_STEP_PX: INTRO_STEP_PX, INTRO_HOP_PX: INTRO_HOP_PX,'
        + ' INTRO_MIN_X: INTRO_MIN_X, INTRO_MAX_X: INTRO_MAX_X,'
        + ' INTRO_PAUSE_MS: INTRO_PAUSE_MS, INTRO_PAUSE_RAND_MS: INTRO_PAUSE_RAND_MS,'
        + ' INTRO_BURST_STEPS: INTRO_BURST_STEPS, INTRO_BURST_RAND: INTRO_BURST_RAND,'
        + ' INTRO_TURN_CHANCE: INTRO_TURN_CHANCE,'
        + ' butterfly_target: butterfly_target, butterfly_leg_pos: butterfly_leg_pos,'
        + ' butterfly_roam_bounds: butterfly_roam_bounds,'
        + ' butterfly_landing_bounds: butterfly_landing_bounds,'
        + ' BUTTERFLY_LEFT: BUTTERFLY_LEFT, BUTTERFLY_RIGHT: BUTTERFLY_RIGHT,'
        + ' BUTTERFLY_TOP: BUTTERFLY_TOP, BUTTERFLY_BOTTOM: BUTTERFLY_BOTTOM,'
        + ' BUTTERFLY_SPEED: BUTTERFLY_SPEED,'
        + ' BUTTERFLY_MIN_LEG: BUTTERFLY_MIN_LEG, BUTTERFLY_MAX_LEG: BUTTERFLY_MAX_LEG,'
        + ' BUTTERFLY_LEG_MIN_MS: BUTTERFLY_LEG_MIN_MS,'
        + ' BUTTERFLY_WOBBLE_PX: BUTTERFLY_WOBBLE_PX,'
        + ' BUTTERFLY_WOBBLE_LAMBDA: BUTTERFLY_WOBBLE_LAMBDA,'
        + ' BUTTERFLY_REST_CHANCE: BUTTERFLY_REST_CHANCE,'
        + ' BUTTERFLY_REST_MS: BUTTERFLY_REST_MS,'
        + ' BUTTERFLY_REST_RAND_MS: BUTTERFLY_REST_RAND_MS,'
        + ' BUTTERFLY_HOME_X: BUTTERFLY_HOME_X, BUTTERFLY_HOME_Y: BUTTERFLY_HOME_Y,'
        + ' BUTTERFLY_LAND_INSET: BUTTERFLY_LAND_INSET,'
        + ' BUTTERFLY_LAND_LEFT: BUTTERFLY_LAND_LEFT,'
        + ' BUTTERFLY_LAND_RIGHT: BUTTERFLY_LAND_RIGHT,'
        + ' BUTTERFLY_LAND_TOP: BUTTERFLY_LAND_TOP,'
        + ' BUTTERFLY_LAND_BOTTOM: BUTTERFLY_LAND_BOTTOM,'
        + ' fresh_grid: fresh_grid, new_run: new_run,'
        + ' CELL_EMPTY: CELL_EMPTY, CELL_WALL: CELL_WALL, CELL_WALL_DOWN: CELL_WALL_DOWN,'
        + ' CELL_BUSH: CELL_BUSH, CELL_BUSH_CUT: CELL_BUSH_CUT, CELL_START: CELL_START, CELL_MINE: CELL_MINE,'
        + ' CELL_TOGGLE: CELL_TOGGLE, CELL_CARROT: CELL_CARROT, CELL_CARROT_CUT: CELL_CARROT_CUT,'
        + ' CELL_CUT_GRASS: CELL_CUT_GRASS,'
        + ' is_bush_cell: is_bush_cell, is_cut_cell: is_cut_cell, is_carrot_cell: is_carrot_cell,'
        + ' SHADOW_LEN: SHADOW_LEN, SHADOW_COLOR: SHADOW_COLOR,'
        + ' autotile_sprite_name: autotile_sprite_name, autotile_cell_mask: autotile_cell_mask,'
        + ' BUSH_SPRITES: BUSH_SPRITES, bush_sprite_index: bush_sprite_index,'
        + ' DIR_NAMES: DIR_NAMES };')(fake_document);
}
