import { make_rng } from '../core/engine.mjs';
import { clip_allows, clip_allows_local, read_axis_aligned_matrix } from './clip-state.mjs';

// Seasonal level-button artwork and its raster cache. This module owns the
// artwork geometry, cache keys, bounded publication, clip safety and the
// presentation metadata; ui.mjs owns the generic button chrome and labels.

var SNOW_SEED_XOR = 0x5EED;
var SNOW_BODY = '#e4f0f8';
var SNOW_HIGHLIGHT = '#ffffff';
var SNOW_SHADOW_TONES = ['#dcebf5', '#c2d8e6', '#a8c4d8'];
var SNOW_CAST_SHADOW_TONES = ['rgba(0,0,0,0.40)', 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0.05)'];
var SNOW_OVERHANG_VPX = 3;
var SNOW_SIDE_OVERHANG_VPX = 1;
var SNOW_CAP_BASE_VPX = 6;
var SNOW_WAVE_AMP_VPX = 2;
var SNOW_MIN_COL_H_VPX = 3;
var SNOW_CORNER_RADIUS_VPX = 3;
var SNOW_DRIP_W_VPX = 2;
var SNOW_DRIP_H_VPX = 3;
// Lowest seasonal ink below the button top: the deepest column bottom sits
// at cap 6 + wave 2 + overhang 3 - overhang 3 = 8 vpX, plus 4 cast-shadow
// rows (or a 3-vpX drip) -> 12 vpX. Used to bound seasonal detail composites.
var SNOW_PAD_BOTTOM_VPX = 12;

var LEAF_SEED_XOR = 0xA07;
var LEAF_BODY_COLORS = ['#c25e22', '#d97e2e', '#eba24a'];
var LEAF_DARK_COLORS = ['#8f3f1c', '#a05a1e', '#c97e2e'];
var LEAF_SIZE_VPX = 8;
var LEAF_MARGIN_VPX = 8;
var LEAF_COUNT = 3;
var LEAF_OVAL_ROWS = [2, 4, 6, 8, 8, 6, 4, 2];
var LEAF_OVAL_OFFSETS = [3, 2, 1, 0, 0, 1, 2, 3];
var LEAF_CENTER = 3.5;

// Winter: snow cap overhanging the button top, 1 virtual px wider than the
// button on each side (covers the side borders). Rounded top corners
// (staircase), wavy bottom edge, 3-tone self-shadow, and a cast shadow on
// the wood that follows the snow's contour. ALL geometry is computed in
// VIRTUAL pixels and scaled by u1 at draw time, so every edge lands on the
// uniform pixel grid at any UI scale (SPEC §7.1) — rounding random offsets
// in frame px would put columns, drips and leaves half a virtual pixel off
// the grid at S > 1. fw/fh arrive snapped to the grid (snap_rect).
// Single pass: each column is computed and drawn in one iteration.
function draw_winter_snow_cap(c, fx, fy, fw, fh, u1, seed) {
    var rng = make_rng((seed || 0) ^ SNOW_SEED_XOR);
    var fwV = Math.round(fw / u1);
    var innerW = fwV + 2 * SNOW_SIDE_OVERHANG_VPX; // virtual px
    var snowX = fx - SNOW_SIDE_OVERHANG_VPX * u1;
    var snowTop = fy - SNOW_OVERHANG_VPX * u1;

    for (var col = 0; col < innerW; col++) {
        var colX = snowX + col * u1;
        var t = col / innerW;
        var wave = Math.sin(t * Math.PI * 3 + seed) * 0.5
                 + Math.sin(t * Math.PI * 7 + seed * 2.3) * 0.3;
        var colHV = SNOW_CAP_BASE_VPX + Math.round(wave * SNOW_WAVE_AMP_VPX);
        if (colHV < SNOW_MIN_COL_H_VPX) { colHV = SNOW_MIN_COL_H_VPX; }
        var edgeDist = Math.min(col, innerW - 1 - col);
        var topOffsetV = edgeDist < SNOW_CORNER_RADIUS_VPX ? SNOW_CORNER_RADIUS_VPX - edgeDist : 0;
        var colTop = snowTop + topOffsetV * u1;
        var colBottom = snowTop + (colHV + SNOW_OVERHANG_VPX) * u1;
        var colHeight = colBottom - colTop;
        if (colHeight <= 0) { continue; }

        // Cast shadow on the wood, following the snow's bottom curve.
        for (var s = 0; s < SNOW_CAST_SHADOW_TONES.length; s++) {
            c.fillStyle = SNOW_CAST_SHADOW_TONES[s];
            c.fillRect(colX, colBottom + s * u1, u1, u1);
        }
        // Snow body.
        c.fillStyle = SNOW_BODY;
        c.fillRect(colX, colTop, u1, colHeight);
        // Self-shadow: 3-tone gradient at the bottom for volume.
        for (var sh = 0; sh < SNOW_SHADOW_TONES.length; sh++) {
            c.fillStyle = SNOW_SHADOW_TONES[sh];
            c.fillRect(colX, colBottom - (SNOW_SHADOW_TONES.length - sh) * u1, u1, u1);
        }
        // Bright highlight on the top row.
        c.fillStyle = SNOW_HIGHLIGHT;
        c.fillRect(colX, colTop, u1, u1);
    }

    // Snow drips at seed-random positions along the bottom edge. Tiny
    // buttons (narrower than a drip) skip the drips rather than drawing
    // them at negative offsets.
    var dripRangeV = innerW - SNOW_DRIP_W_VPX;
    if (dripRangeV > 0) {
        c.fillStyle = SNOW_SHADOW_TONES[0];
        var dripY = fy + (SNOW_CAP_BASE_VPX + SNOW_WAVE_AMP_VPX) * u1;
        var drip1X = snowX + Math.floor(rng() * dripRangeV) * u1;
        var drip2X = snowX + Math.floor(rng() * dripRangeV) * u1;
        c.fillRect(drip1X, dripY, SNOW_DRIP_W_VPX * u1, SNOW_DRIP_H_VPX * u1);
        c.fillRect(drip2X, dripY, SNOW_DRIP_W_VPX * u1, SNOW_DRIP_H_VPX * u1);
    }
}

// Build the base leaf shape (pointing up) as a list of [x, y, isDark]
// in an 8x8 virtual-pixel grid. Pointy oval body + center seam + stem.
function build_leaf_base_pixels() {
    var pixels = [];
    for (var row = 0; row < LEAF_SIZE_VPX; row++) {
        for (var k = 0; k < LEAF_OVAL_ROWS[row]; k++) {
            pixels.push([LEAF_OVAL_OFFSETS[row] + k, row, false]);
        }
    }
    for (var sy = 1; sy <= 6; sy++) { pixels.push([3, sy, true]); }
    pixels.push([3, 7, true]);
    return pixels;
}

// Autumn: three pointy-oval leaves, each rotated over 360° at a seed-random
// angle. Rotation is mathematical nearest-neighbor on pixel coordinates,
// preserving the exact pixel grid — no canvas transforms, no anti-aliasing.
// Positions are picked in VIRTUAL pixels (scaled by u1 at draw time) so
// leaves stay on the uniform pixel grid at any UI scale (SPEC §7.1), and
// buttons too small for the margin + leaf size get no leaves instead of
// leaves spilling outside the button into neighboring UI.
function draw_autumn_leaves(c, fx, fy, fw, fh, u1, seed) {
    var rng = make_rng((seed || 0) ^ LEAF_SEED_XOR);
    var fwV = Math.round(fw / u1), fhV = Math.round(fh / u1);
    var rangeX = fwV - 2 * LEAF_MARGIN_VPX - LEAF_SIZE_VPX;
    var rangeY = fhV - 2 * LEAF_MARGIN_VPX - LEAF_SIZE_VPX;
    if (rangeX <= 0 || rangeY <= 0) { return; }
    var basePixels = build_leaf_base_pixels();

    for (var i = 0; i < LEAF_COUNT; i++) {
        var lx = fx + (LEAF_MARGIN_VPX + Math.floor(rng() * rangeX)) * u1;
        var ly = fy + (LEAF_MARGIN_VPX + Math.floor(rng() * rangeY)) * u1;
        var rad = rng() * 360 * Math.PI / 180;
        var cosA = Math.cos(rad), sinA = Math.sin(rad);
        var body = LEAF_BODY_COLORS[i % LEAF_BODY_COLORS.length];
        var dark = LEAF_DARK_COLORS[i % LEAF_DARK_COLORS.length];
        for (var p = 0; p < basePixels.length; p++) {
            var dx = basePixels[p][0] - LEAF_CENTER;
            var dy = basePixels[p][1] - LEAF_CENTER;
            var rx = Math.round(LEAF_CENTER + dx * cosA - dy * sinA);
            var ry = Math.round(LEAF_CENTER + dx * sinA + dy * cosA);
            if (rx < 0 || rx >= LEAF_SIZE_VPX || ry < 0 || ry >= LEAF_SIZE_VPX) { continue; }
            c.fillStyle = basePixels[p][2] ? dark : body;
            c.fillRect(lx + rx * u1, ly + ry * u1, u1, u1);
        }
    }
}

// Dispatcher: meadow gets nothing, winter gets snow, autumn gets leaves.
// u1 is the frame px per virtual px (Renderer.upx(1)); fw/fh are frame px
// snapped to the virtual grid.
export function draw_seasonal_button_details(c, fx, fy, fw, fh, theme, u1, seed) {
    if (theme === 'winter') {
        draw_winter_snow_cap(c, fx, fy, fw, fh, u1, seed);
    } else if (theme === 'autumn') {
        draw_autumn_leaves(c, fx, fy, fw, fh, u1, seed);
    }
}

var FACE_CACHE_MAX = 32;
var DEVICE_FACE_CACHE_MAX = 16;
var DEVICE_POSITION_CACHE_MAX = 64;
var CACHE_MAX_DIMENSION = 2048;
var CACHE_MAX_PIXELS = 131072;
var DEVICE_MARGIN = 2;
// A cached composite is presented through the destination clip once, while
// direct rendering clips every primitive. Keep the complete presented bitmap
// away from clip edges; intersecting or unknown clips use the direct path.
var CLIP_SAFETY_PX = 4;

function seasonal_canvas(w, h) {
    w = Math.ceil(w); h = Math.ceil(h);
    if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0 ||
            w > CACHE_MAX_DIMENSION || h > CACHE_MAX_DIMENSION ||
            w * h > CACHE_MAX_PIXELS) { return null; }
    try {
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        if (typeof cv.getContext !== 'function') { return null; }
        var c = cv.getContext('2d');
        if (!c || typeof c.fillRect !== 'function') { return null; }
        return { canvas: cv, ctx: c };
    } catch (e) {
        return null;
    }
}

// Every caller receives an explicit supported flag. Enabled unknown and
// rotated transforms take the direct path; disabled unsupported transforms
// retain the legacy alpha-composite scratch fallback below.
function transform_info(ctx) {
    var m = read_axis_aligned_matrix(ctx);
    return { supported: m !== null, matrix: m };
}

function simple_transform(m) {
    return !!m && m.a === 1 && m.d === 1 && m.b === 0 && m.c === 0 &&
        m.e === Math.round(m.e) && m.f === Math.round(m.f);
}

// read_axis_aligned_matrix has already established finite positive
// axis-aligned scale/translation. Enabled device bakes are approved only for
// the uniform production transform family; disabled face/scratch behavior is
// deliberately independent of this predicate.
function device_transform_supported(m, disabled) {
    return !disabled && m.a === m.d;
}

function state_supported(ctx, disabled) {
    if (!ctx) { return false; }
    if (ctx.globalCompositeOperation !== undefined && ctx.globalCompositeOperation !== 'source-over') { return false; }
    if (ctx.filter !== undefined && ctx.filter !== 'none') { return false; }
    if (ctx.shadowBlur || ctx.shadowOffsetX || ctx.shadowOffsetY) { return false; }
    if (!disabled && ctx.imageSmoothingEnabled !== undefined && ctx.imageSmoothingEnabled !== false) { return false; }
    return true;
}

function cache_state(r) {
    if (!r._seasonalButtonCache) {
        r._seasonalButtonCache = { face: null, device: null };
    }
    return r._seasonalButtonCache;
}

// One descriptor owns every artwork input. Position and dynamic button state
// stay outside the artwork key; generation scale is held by the cache itself.
function describe(b, g) {
    return { x: g.x, y: g.y, w: g.w, h: g.h, scale: g.scale,
        unit: Math.max(1, Math.round(g.scale)), theme: b.theme, seed: b.wood_seed,
        disabled: !!b.disabled, hover: !!(b.hover && !b.disabled) };
}

function union_rect(a, b) {
    var left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
    var right = Math.max(a.x + a.w, b.x + b.w);
    var bottom = Math.max(a.y + a.h, b.y + b.h);
    return { x: left, y: top, w: right - left, h: bottom - top };
}

// Canonical local geometry is derived once and shared by allocation,
// presentation metadata, and clip containment. Winter ink spans
// fy - 3*u through fy + 12*u; autumn ink stays inside the wood rectangle.
function artwork_geometry(d) {
    var wood = { x: d.x, y: d.y, w: d.w, h: d.h };
    var ink = d.theme === 'winter' ? {
        x: d.x - d.unit, y: d.y - SNOW_OVERHANG_VPX * d.unit,
        w: d.w + 2 * d.unit,
        h: (SNOW_OVERHANG_VPX + SNOW_PAD_BOTTOM_VPX) * d.unit
    } : wood;
    var face = union_rect(wood, ink);
    return { wood: wood, ink: ink, face: face, details: ink,
        faceOrigin: { x: d.x - face.x, y: d.y - face.y },
        detailOrigin: { x: d.x - ink.x, y: d.y - ink.y } };
}

// The disabled scratch fallback retains the legacy scratch contract,
// including extra transparent top padding and independent upx rounding. Tight
// canonical cache bounds are identical at identity but can resample differently
// under rotation. This geometry is never published into the shared face cache.
function legacy_disabled_geometry(r, d) {
    var winter = d.theme === 'winter';
    var padX = winter ? r.upx(1) : 0;
    var padTop = winter ? r.upx(SNOW_OVERHANG_VPX * 2) : 0;
    var padBottom = winter ? r.upx(SNOW_PAD_BOTTOM_VPX) : 0;
    return { face: { x: d.x - padX, y: d.y - padTop,
        w: d.w + 2 * padX, h: d.h + padTop + padBottom },
        faceOrigin: { x: padX, y: padTop } };
}

function artwork_key(d) {
    return [d.w, d.h, d.theme, d.seed].join(',');
}

function device_key(d, m, g) {
    return artwork_key(d) + ',' + [m.a, m.d, g.phaseX, g.phaseY].join(',');
}

function position_key(d) {
    // Position history intentionally survives a pending artwork-generation
    // change, so its independent generation rule includes scale here only.
    return d.scale + ',' + artwork_key(d);
}

function publish(entries, key, entry, max) {
    var keys = Object.keys(entries);
    if (!entries[key] && keys.length >= max) { delete entries[keys[0]]; }
    entries[key] = entry;
}

function bake_face(r, d, g) {
    var w = Math.ceil(g.face.w), h = Math.ceil(g.face.h);
    var baked = seasonal_canvas(w, h);
    if (!baked || typeof baked.ctx.drawImage !== 'function') { return null; }
    var c = baked.ctx, savedCtx = r.ctx;
    try {
        c.imageSmoothingEnabled = false;
        r.ctx = c;
        r.draw_wood_face(g.faceOrigin.x, g.faceOrigin.y, d.w, d.h, false, d.seed);
        draw_seasonal_button_details(c, g.faceOrigin.x, g.faceOrigin.y,
            d.w, d.h, d.theme, d.unit, d.seed);
    } catch (e) {
        return null;
    } finally {
        r.ctx = savedCtx;
    }
    return { canvas: baked.canvas, originX: g.faceOrigin.x, originY: g.faceOrigin.y,
        width: w, height: h };
}

function prepare_face(r, d, g) {
    var state = cache_state(r), cache = state.face, key = artwork_key(d);
    if (cache && cache.scale === d.scale && cache.entries[key]) {
        return { cache: cache, key: key, entry: cache.entries[key], staged: false };
    }
    var entry = bake_face(r, d, g);
    return entry ? { cache: cache, key: key, entry: entry, staged: true } : null;
}

function commit_face(r, d, prepared) {
    var state = cache_state(r);
    // Do not publish into a generation replaced re-entrantly during drawing.
    if (prepared.cache !== state.face) { return; }
    var cache = state.face;
    if (!cache || cache.scale !== d.scale) {
        cache = state.face = { scale: d.scale, entries: {} };
    }
    publish(cache.entries, prepared.key, prepared.entry, FACE_CACHE_MAX);
}

function present_face(r, d, prepared, withAlpha, alpha) {
    var ctx = r.ctx, entry = prepared.entry;
    var savedSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    try {
        if (d.disabled) {
            withAlpha(ctx, alpha, function() {
                ctx.drawImage(entry.canvas, 0, 0, entry.width, entry.height,
                    d.x - entry.originX, d.y - entry.originY, entry.width, entry.height);
            });
        } else {
            ctx.drawImage(entry.canvas, 0, 0, entry.width, entry.height,
                d.x - entry.originX, d.y - entry.originY, entry.width, entry.height);
        }
    } finally {
        ctx.imageSmoothingEnabled = savedSmoothing;
    }
    // Publication is after every fallible canvas operation.
    if (prepared.staged) { commit_face(r, d, prepared); }
}

function device_geometry(d, m, g) {
    var rect = g.details;
    if (!m || !isFinite(d.w) || !isFinite(d.h) || !isFinite(d.unit) ||
            d.w <= 0 || d.h <= 0 || d.unit <= 0 ||
            !isFinite(rect.x) || !isFinite(rect.y) || !isFinite(rect.w) || !isFinite(rect.h)) {
        return null;
    }
    var deviceX = m.a * rect.x + m.e, deviceY = m.d * rect.y + m.f;
    if (!isFinite(deviceX) || !isFinite(deviceY)) { return null; }
    var baseX = Math.floor(deviceX), baseY = Math.floor(deviceY);
    var phaseX = deviceX - baseX, phaseY = deviceY - baseY;
    var localW = Math.ceil(rect.w), localH = Math.ceil(rect.h);
    var cw = Math.max(1, Math.ceil(m.a * localW + phaseX + DEVICE_MARGIN * 2));
    var ch = Math.max(1, Math.ceil(m.d * localH + phaseY + DEVICE_MARGIN * 2));
    // Validate before reading or changing position history or cache entries.
    if (!isFinite(cw) || !isFinite(ch) || cw <= 0 || ch <= 0 ||
            cw > CACHE_MAX_DIMENSION || ch > CACHE_MAX_DIMENSION ||
            cw * ch > CACHE_MAX_PIXELS) { return null; }
    var left = baseX - DEVICE_MARGIN, top = baseY - DEVICE_MARGIN;
    return { baseX: baseX, baseY: baseY, phaseX: phaseX, phaseY: phaseY,
        cw: cw, ch: ch, originX: g.detailOrigin.x, originY: g.detailOrigin.y,
        bounds: { left: left, top: top, right: left + cw, bottom: top + ch } };
}

function bake_device(d, m, g) {
    var baked = seasonal_canvas(g.cw, g.ch);
    if (!baked || typeof baked.ctx.setTransform !== 'function') { return null; }
    var c = baked.ctx;
    try {
        c.imageSmoothingEnabled = false;
        c.setTransform(m.a, 0, 0, m.d, DEVICE_MARGIN + g.phaseX, DEVICE_MARGIN + g.phaseY);
        draw_seasonal_button_details(c, g.originX, g.originY,
            d.w, d.h, d.theme, d.unit, d.seed);
    } catch (e) {
        return null;
    }
    return { canvas: baked.canvas, margin: DEVICE_MARGIN };
}

function prepare_device(r, d, m, g) {
    var state = cache_state(r), cache = state.device;
    var pKey = position_key(d);
    var previous = cache && cache.positions ? cache.positions[pKey] : null;
    var current = { x: d.x, y: d.y, a: m.a, d: m.d, e: m.e, f: m.f };
    var stable = !!previous && previous.x === d.x && previous.y === d.y &&
        previous.a === m.a && previous.d === m.d && previous.e === m.e && previous.f === m.f;
    var artworkCurrent = !!cache && cache.scale === d.scale;
    var key = device_key(d, m, g);
    var hit = artworkCurrent ? cache.entries[key] : null;
    if (stable && hit) {
        return { cache: cache, key: key, pKey: pKey, current: current, geometry: g,
            entry: hit, staged: false, moving: false };
    }
    if (!stable) {
        // No history write yet: the direct draw must succeed first.
        return { cache: cache, key: key, pKey: pKey, current: current, geometry: g,
            entry: null, staged: false, moving: true };
    }
    // Stable miss: stage the bake without changing artwork or positions.
    var entry = bake_device(d, m, g);
    return entry ? { cache: cache, key: key, pKey: pKey, current: current, geometry: g,
        entry: entry, staged: true, moving: false } : null;
}

function commit_device(r, d, prepared) {
    var state = cache_state(r);
    if (prepared.cache !== state.device) { return; }
    var cache = state.device;
    var positions = cache && cache.positions ? cache.positions : {};
    if (!cache || cache.scale !== d.scale) {
        cache = state.device = { scale: d.scale, entries: {}, positions: positions };
    }
    if (!cache.positions) { cache.positions = {}; }
    publish(cache.entries, prepared.key, prepared.entry, DEVICE_FACE_CACHE_MAX);
}

function record_position(cache, key, value) {
    if (!cache.positions) { cache.positions = {}; }
    if (!cache.positions[key] && Object.keys(cache.positions).length >= DEVICE_POSITION_CACHE_MAX) {
        delete cache.positions[Object.keys(cache.positions)[0]];
    }
    cache.positions[key] = value;
}

function commit_position(r, prepared) {
    var state = cache_state(r);
    if (prepared.cache !== state.device) { return; }
    var cache = state.device;
    if (!cache) { cache = state.device = { scale: null, entries: {}, positions: {} }; }
    record_position(cache, prepared.pKey, prepared.current);
}

function present_device(r, d, prepared) {
    var g = prepared.geometry, entry = prepared.entry;
    if (entry) {
        // Direct wood is part of the fallible transaction and precedes commit.
        r.draw_wood_face(d.x, d.y, d.w, d.h, false, d.seed);
        var ctx = r.ctx;
        ctx.save();
        try {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(entry.canvas, g.baseX - entry.margin, g.baseY - entry.margin);
        } finally {
            ctx.restore();
        }
        if (prepared.staged) { commit_device(r, d, prepared); }
        return;
    }
    draw_direct(r, d);
    // A moving position becomes settled only after its direct draw succeeds.
    if (prepared.moving) { commit_position(r, prepared); }
}

function draw_disabled_scratch(r, d, withAlpha, alpha) {
    var g = legacy_disabled_geometry(r, d), ctx = r.ctx;
    var w = Math.ceil(g.face.w), h = Math.ceil(g.face.h);
    var offCtx = r.scratch_ctx(w, h), scratchCv = r._scratch;
    var savedCtx = r.ctx;
    try {
        r.ctx = offCtx;
        r.draw_wood_face(g.faceOrigin.x, g.faceOrigin.y, d.w, d.h, false, d.seed);
        if (d.theme && d.theme !== 'meadow') {
            draw_seasonal_button_details(offCtx, g.faceOrigin.x, g.faceOrigin.y,
                d.w, d.h, d.theme, d.unit, d.seed);
        }
    } finally {
        r.ctx = savedCtx;
    }
    var savedSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    try {
        withAlpha(ctx, alpha, function() {
            ctx.drawImage(scratchCv, 0, 0, w, h,
                d.x - g.faceOrigin.x, d.y - g.faceOrigin.y, w, h);
        });
    } finally {
        ctx.imageSmoothingEnabled = savedSmoothing;
    }
}

function draw_direct(r, d) {
    r.draw_wood_face(d.x, d.y, d.w, d.h, d.hover, d.seed);
    if (d.theme && d.theme !== 'meadow') {
        draw_seasonal_button_details(r.ctx, d.x, d.y, d.w, d.h, d.theme, d.unit, d.seed);
    }
}

export function create_seasonal_button_cache(deps) {
    deps = deps || {};
    var withAlpha = deps.with_alpha || function(ctx, alpha, fn) {
        var saved = ctx.globalAlpha;
        ctx.globalAlpha = saved * alpha;
        try { fn(); } finally { ctx.globalAlpha = saved; }
    };
    var disabledAlpha = deps.disabled_alpha === undefined ? 0.35 : deps.disabled_alpha;

    function draw_wood(r, b, geometry) {
        var d = describe(b, geometry), ctx = r.ctx, g = artwork_geometry(d);
        var seasonal = d.theme === 'winter' || d.theme === 'autumn';
        var eligible = seasonal && !d.hover && d.seed !== undefined &&
            state_supported(ctx, d.disabled) && typeof ctx.drawImage === 'function' &&
            (d.disabled || ctx.globalAlpha === undefined || ctx.globalAlpha === 1);
        if (eligible) {
            var info = transform_info(ctx);
            if (info.supported && (d.disabled || simple_transform(info.matrix))) {
                if (clip_allows_local(ctx, g.face, info.matrix, CLIP_SAFETY_PX)) {
                    var face = prepare_face(r, d, g);
                    if (face) {
                        present_face(r, d, face, withAlpha, disabledAlpha);
                        return;
                    }
                }
            } else if (info.supported && device_transform_supported(info.matrix, d.disabled) &&
                    typeof ctx.setTransform === 'function' &&
                    typeof ctx.save === 'function' && typeof ctx.restore === 'function') {
                var deviceGeometry = device_geometry(d, info.matrix, g);
                if (deviceGeometry && clip_allows(ctx, deviceGeometry.bounds, CLIP_SAFETY_PX)) {
                    var device = prepare_device(r, d, info.matrix, deviceGeometry);
                    if (device) {
                        present_device(r, d, device);
                        return;
                    }
                }
            }
        }
        if (d.disabled) {
            draw_disabled_scratch(r, d, withAlpha, disabledAlpha);
        } else {
            draw_direct(r, d);
        }
    }

    return { draw_wood: draw_wood };
}
