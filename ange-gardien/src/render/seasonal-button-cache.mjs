import { make_rng } from '../core/engine.mjs';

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

// Unlike the old null/false/matrix union, every caller receives an explicit
// supported flag. Unknown and rotated transforms always take the direct path.
function transform_info(ctx) {
    if (!ctx || typeof ctx.getTransform !== 'function') {
        return { supported: false, matrix: null };
    }
    var m;
    try { m = ctx.getTransform(); } catch (e) {
        return { supported: false, matrix: null };
    }
    if (!m || m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0) ||
            !isFinite(m.a) || !isFinite(m.b) || !isFinite(m.c) ||
            !isFinite(m.d) || !isFinite(m.e) || !isFinite(m.f)) {
        return { supported: false, matrix: null };
    }
    return { supported: true, matrix: {
        a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f
    } };
}

function simple_transform(m) {
    return !!m && m.a === 1 && m.d === 1 && m.b === 0 && m.c === 0 &&
        m.e === Math.round(m.e) && m.f === Math.round(m.f);
}

function state_supported(ctx, disabled) {
    if (!ctx) { return false; }
    if (ctx.globalCompositeOperation !== undefined && ctx.globalCompositeOperation !== 'source-over') { return false; }
    if (ctx.filter !== undefined && ctx.filter !== 'none') { return false; }
    if (ctx.shadowBlur || ctx.shadowOffsetX || ctx.shadowOffsetY) { return false; }
    // Enabled direct artwork uses the main context's smoothing setting. The
    // disabled reference path already forces nearest-neighbor presentation.
    if (!disabled && ctx.imageSmoothingEnabled !== undefined && ctx.imageSmoothingEnabled !== false) { return false; }
    return true;
}

function cache_state(r) {
    if (!r._seasonalButtonCache) {
        r._seasonalButtonCache = { face: null, device: null, clips: [] };
    }
    if (!r._seasonalButtonCache.clips) { r._seasonalButtonCache.clips = []; }
    return r._seasonalButtonCache;
}

function device_rect(rect, m) {
    if (!rect || !m || m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0) ||
            !isFinite(m.a) || !isFinite(m.d) || !isFinite(m.e) || !isFinite(m.f) ||
            !isFinite(rect.x) || !isFinite(rect.y) || !isFinite(rect.w) || !isFinite(rect.h)) {
        return null;
    }
    var x0 = m.a * rect.x + m.e, x1 = m.a * (rect.x + rect.w) + m.e;
    var y0 = m.d * rect.y + m.f, y1 = m.d * (rect.y + rect.h) + m.f;
    var out = { left: Math.min(x0, x1), right: Math.max(x0, x1),
        top: Math.min(y0, y1), bottom: Math.max(y0, y1) };
    return isFinite(out.left) && isFinite(out.right) && isFinite(out.top) && isFinite(out.bottom) ? out : null;
}

function clips_allow_device(r, ctx, bounds) {
    if (!bounds || !isFinite(bounds.left) || !isFinite(bounds.right) ||
            !isFinite(bounds.top) || !isFinite(bounds.bottom)) { return false; }
    var clips = cache_state(r).clips;
    for (var i = 0; i < clips.length; i++) {
        var clip = clips[i];
        if (clip.ctx !== ctx) { continue; }
        // A clip recorded without a supported axis-aligned CTM cannot be
        // proven to contain the bitmap, so caching is unsafe.
        var c = device_rect(clip.rect, clip.transform);
        if (!c || bounds.left < c.left + CLIP_SAFETY_PX ||
                bounds.right > c.right - CLIP_SAFETY_PX ||
                bounds.top < c.top + CLIP_SAFETY_PX ||
                bounds.bottom > c.bottom - CLIP_SAFETY_PX) {
            return false;
        }
    }
    return true;
}

function clips_allow_local(r, ctx, rect, m) {
    var clips = cache_state(r).clips;
    var active = false;
    for (var i = 0; i < clips.length; i++) {
        if (clips[i].ctx === ctx) { active = true; break; }
    }
    if (!active) { return true; }
    return clips_allow_device(r, ctx, device_rect(rect, m));
}

function push_clip(r, ctx, rect) {
    var info = transform_info(ctx);
    cache_state(r).clips.push({ ctx: ctx, rect: {
        x: rect[0], y: rect[1], w: rect[2], h: rect[3]
    }, transform: info.supported ? info.matrix : null });
}

function pop_clip(r, ctx) {
    var clips = cache_state(r).clips;
    for (var i = clips.length - 1; i >= 0; i--) {
        if (clips[i].ctx === ctx) { clips.splice(i, 1); return; }
    }
}

function face_metrics(r, fw, fh, theme, u1) {
    var winter = theme === 'winter';
    var padX = winter ? u1 : 0;
    var padTop = winter ? r.upx(SNOW_OVERHANG_VPX * 2) : 0;
    var padBottom = winter ? r.upx(SNOW_PAD_BOTTOM_VPX) : 0;
    return { padX: padX, padTop: padTop, padBottom: padBottom,
        w: Math.ceil(fw + 2 * padX), h: Math.ceil(fh + padTop + padBottom) };
}

function face_key(fw, fh, theme, u1, seed) {
    // Scale is represented by the cache generation, not repeated in every key.
    return [fw, fh, theme, u1, seed].join(',');
}

function publish(entries, key, entry, max) {
    var keys = Object.keys(entries);
    if (!entries[key] && keys.length >= max) {
        delete entries[keys[0]];
    }
    entries[key] = entry;
}

// Bake first, publish second. In particular, capacity eviction and scale
// invalidation happen only after allocation and rasterization both succeed.
function bake_face(r, fw, fh, theme, u1, seed, metrics) {
    var baked = seasonal_canvas(metrics.w, metrics.h);
    if (!baked || typeof baked.ctx.drawImage !== 'function') { return null; }
    var c = baked.ctx;
    var savedCtx = r.ctx;
    try {
        c.imageSmoothingEnabled = false;
        r.ctx = c;
        r.draw_wood_face(metrics.padX, metrics.padTop, fw, fh, false, seed);
        draw_seasonal_button_details(c, metrics.padX, metrics.padTop, fw, fh, theme, u1, seed);
    } catch (e) {
        return null;
    } finally {
        r.ctx = savedCtx;
    }
    return { canvas: baked.canvas, padX: metrics.padX, padTop: metrics.padTop };
}

function get_face(r, fw, fh, theme, scale, u1, seed, metrics) {
    var state = cache_state(r);
    var cache = state.face;
    var key = face_key(fw, fh, theme, u1, seed);
    if (cache && cache.scale === scale && cache.entries[key]) {
        return cache.entries[key];
    }
    var entry = bake_face(r, fw, fh, theme, u1, seed, metrics);
    if (!entry) { return null; }
    if (!cache || cache.scale !== scale) {
        cache = state.face = { scale: scale, entries: {} };
    }
    publish(cache.entries, key, entry, FACE_CACHE_MAX);
    return entry;
}

function device_geometry(fw, fh, theme, u1, seed, fx, fy, m) {
    if (!m || !isFinite(fw) || !isFinite(fh) || !isFinite(u1) ||
            fw <= 0 || fh <= 0 || u1 <= 0) { return null; }
    var winter = theme === 'winter';
    // Winter ink spans fy - 3*u1 through fy + 12*u1; autumn leaves stay
    // inside the button. Crop the details layer to those actual bounds
    // instead of allocating a full-button transparent canvas.
    var padX = winter ? u1 : 0;
    var padTop = winter ? SNOW_OVERHANG_VPX * u1 : 0;
    var localX = fx - padX, localY = fy - padTop;
    var deviceX = m.a * localX + m.e, deviceY = m.d * localY + m.f;
    if (!isFinite(deviceX) || !isFinite(deviceY)) { return null; }
    var baseX = Math.floor(deviceX), baseY = Math.floor(deviceY);
    var phaseX = deviceX - baseX, phaseY = deviceY - baseY;
    var w = Math.ceil(fw + 2 * padX);
    var h = winter ? Math.ceil((SNOW_OVERHANG_VPX + SNOW_PAD_BOTTOM_VPX) * u1) : Math.ceil(fh);
    var cw = Math.max(1, Math.ceil(m.a * w + phaseX + DEVICE_MARGIN * 2));
    var ch = Math.max(1, Math.ceil(m.d * h + phaseY + DEVICE_MARGIN * 2));
    // Validate before touching position history or evaporating old entries.
    if (!isFinite(cw) || !isFinite(ch) || cw <= 0 || ch <= 0 ||
            cw > CACHE_MAX_DIMENSION || ch > CACHE_MAX_DIMENSION ||
            cw * ch > CACHE_MAX_PIXELS) { return null; }
    return { winter: winter, padX: padX, padTop: padTop,
        deviceX: deviceX, deviceY: deviceY, baseX: baseX, baseY: baseY,
        phaseX: phaseX, phaseY: phaseY, w: w, h: h, cw: cw, ch: ch,
        bounds: { left: baseX - DEVICE_MARGIN, top: baseY - DEVICE_MARGIN,
            right: baseX - DEVICE_MARGIN + cw, bottom: baseY - DEVICE_MARGIN + ch } };
}

function device_key(fw, fh, theme, u1, seed, m, g) {
    // The integer position is presented separately; only its fractional phase
    // affects rasterization. Scale is the device cache generation.
    return [fw, fh, theme, u1, seed, m.a, m.d, g.phaseX, g.phaseY].join(',');
}

function position_key(fw, fh, theme, scale, u1, seed) {
    // Position history survives an artwork-scale change until a replacement
    // bake succeeds, so unlike artwork keys it explicitly includes scale.
    return [fw, fh, theme, scale, u1, seed].join(',');
}

function record_position(cache, key, value) {
    if (!cache.positions) { cache.positions = {}; }
    if (!cache.positions[key] && Object.keys(cache.positions).length >= DEVICE_POSITION_CACHE_MAX) {
        var oldest = Object.keys(cache.positions)[0];
        delete cache.positions[oldest];
    }
    cache.positions[key] = value;
}

function bake_device(fw, fh, theme, u1, seed, m, g) {
    var baked = seasonal_canvas(g.cw, g.ch);
    if (!baked || typeof baked.ctx.setTransform !== 'function') { return null; }
    var c = baked.ctx;
    try {
        c.imageSmoothingEnabled = false;
        c.setTransform(m.a, 0, 0, m.d, DEVICE_MARGIN + g.phaseX, DEVICE_MARGIN + g.phaseY);
        draw_seasonal_button_details(c, g.padX, g.padTop, fw, fh, theme, u1, seed);
    } catch (e) {
        return null;
    }
    return { canvas: baked.canvas, margin: DEVICE_MARGIN };
}

function get_device(r, fw, fh, theme, scale, u1, seed, fx, fy, m, g) {
    var state = cache_state(r);
    var cache = state.device;
    if (!cache) { cache = state.device = { scale: null, entries: {}, positions: {} }; }
    if (!cache.entries) { cache.entries = {}; }
    if (!cache.positions) { cache.positions = {}; }
    var pKey = position_key(fw, fh, theme, scale, u1, seed);
    var previous = cache.positions[pKey];
    var current = { x: fx, y: fy, a: m.a, d: m.d, e: m.e, f: m.f };
    var stable = !!previous && previous.x === fx && previous.y === fy &&
        previous.a === m.a && previous.d === m.d && previous.e === m.e && previous.f === m.f;
    var artworkCurrent = cache.scale === scale;
    var key = device_key(fw, fh, theme, u1, seed, m, g);
    var hit = artworkCurrent ? cache.entries[key] : null;
    if (stable && hit) {
        return { canvas: hit.canvas, margin: hit.margin,
            x: g.baseX - hit.margin, y: g.baseY - hit.margin };
    }
    if (!stable) {
        // A moving button keeps the direct vector path. This is the only
        // position-history write that does not follow a bake; invalid and
        // oversized geometries returned before reaching this branch.
        record_position(cache, pKey, current);
        return null;
    }
    // Stable miss: stage the complete bake before changing artwork or
    // position tables. A failed allocation/bake leaves both untouched.
    var baked = bake_device(fw, fh, theme, u1, seed, m, g);
    if (!baked) { return null; }
    if (!artworkCurrent) {
        cache.scale = scale;
        cache.entries = {};
    }
    publish(cache.entries, key, baked, DEVICE_FACE_CACHE_MAX);
    record_position(cache, pKey, current);
    return { canvas: baked.canvas, margin: baked.margin,
        x: g.baseX - baked.margin, y: g.baseY - baked.margin };
}

function present_face(r, face, fx, fy, disabled, withAlpha, alpha) {
    var ctx = r.ctx;
    var faceW = face.canvas.width, faceH = face.canvas.height;
    var savedSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    try {
        if (disabled) {
            withAlpha(ctx, alpha, function() {
                ctx.drawImage(face.canvas, 0, 0, faceW, faceH,
                    fx - face.padX, fy - face.padTop, faceW, faceH);
            });
        } else {
            ctx.drawImage(face.canvas, 0, 0, faceW, faceH,
                fx - face.padX, fy - face.padTop, faceW, faceH);
        }
    } finally {
        ctx.imageSmoothingEnabled = savedSmoothing;
    }
}

function present_device(r, face) {
    var ctx = r.ctx;
    ctx.save();
    try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(face.canvas, face.x, face.y);
    } finally {
        ctx.restore();
    }
}

function draw_disabled_scratch(r, b, fx, fy, fw, fh, u1, metrics, withAlpha, alpha) {
    var ctx = r.ctx;
    var offCtx = r.scratch_ctx(metrics.w, metrics.h);
    var scratchCv = r._scratch;
    var savedCtx = r.ctx;
    try {
        r.ctx = offCtx;
        r.draw_wood_face(metrics.padX, metrics.padTop, fw, fh, false, b.wood_seed);
        if (b.theme && b.theme !== 'meadow') {
            draw_seasonal_button_details(offCtx, metrics.padX, metrics.padTop, fw, fh,
                b.theme, u1, b.wood_seed);
        }
    } finally {
        r.ctx = savedCtx;
    }
    var savedSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    try {
        withAlpha(ctx, alpha, function() {
            ctx.drawImage(scratchCv, 0, 0, metrics.w, metrics.h,
                fx - metrics.padX, fy - metrics.padTop, metrics.w, metrics.h);
        });
    } finally {
        ctx.imageSmoothingEnabled = savedSmoothing;
    }
}

function draw_direct(r, b, fx, fy, fw, fh, u1, hover) {
    r.draw_wood_face(fx, fy, fw, fh, hover, b.wood_seed);
    if (b.theme && b.theme !== 'meadow') {
        draw_seasonal_button_details(r.ctx, fx, fy, fw, fh, b.theme, u1, b.wood_seed);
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

    function draw_wood(r, b, fx, fy, fw, fh, u1, scale) {
        var ctx = r.ctx;
        var hover = b.hover && !b.disabled;
        var seasonal = b.theme === 'winter' || b.theme === 'autumn';
        var eligible = seasonal && !hover && b.wood_seed !== undefined &&
            state_supported(ctx, b.disabled) && typeof ctx.drawImage === 'function' &&
            (b.disabled || ctx.globalAlpha === undefined || ctx.globalAlpha === 1);
        if (eligible) {
            var metrics = face_metrics(r, fw, fh, b.theme, u1);
            var info = transform_info(ctx);
            if (b.disabled || simple_transform(info.matrix)) {
                // The full-face route includes wood and seasonal ink, so the
                // entire presented face must be contained by every active clip.
                var faceRect = { x: fx - metrics.padX, y: fy - metrics.padTop,
                    w: metrics.w, h: metrics.h };
                if (clips_allow_local(r, ctx, faceRect, info.matrix)) {
                    var face = get_face(r, fw, fh, b.theme, scale, u1, b.wood_seed, metrics);
                    if (face) {
                        present_face(r, face, fx, fy, b.disabled, withAlpha, disabledAlpha);
                        return;
                    }
                }
            } else if (info.supported && typeof ctx.setTransform === 'function' &&
                    typeof ctx.save === 'function' && typeof ctx.restore === 'function') {
                // The device route caches details only; wood remains direct.
                // Consequently only the details bitmap needs clip containment.
                var g = device_geometry(fw, fh, b.theme, u1, b.wood_seed, fx, fy, info.matrix);
                if (g && clips_allow_device(r, ctx, g.bounds)) {
                    var device = get_device(r, fw, fh, b.theme, scale, u1, b.wood_seed,
                        fx, fy, info.matrix, g);
                    if (device) {
                        r.draw_wood_face(fx, fy, fw, fh, false, b.wood_seed);
                        present_device(r, device);
                        return;
                    }
                }
            }
        }
        var fallbackMetrics = face_metrics(r, fw, fh, b.theme, u1);
        if (b.disabled) {
            draw_disabled_scratch(r, b, fx, fy, fw, fh, u1, fallbackMetrics, withAlpha, disabledAlpha);
        } else {
            draw_direct(r, b, fx, fy, fw, fh, u1, hover);
        }
    }

    return { draw_wood: draw_wood, push_clip: push_clip, pop_clip: pop_clip };
}
