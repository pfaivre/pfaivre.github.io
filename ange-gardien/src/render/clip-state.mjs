// Canvas clip-state ownership for cached drawing. Renderer-owned contexts are
// registered before drawing starts; raw clips are conserved as UNKNOWN, while
// the canonical rectangular helper records geometry and its CTM. A context
// that was not registered at a trusted creation/reset boundary fails closed.

var contexts = new WeakMap();
var NO_CLIPS = [];

export function read_axis_aligned_matrix(ctx) {
    if (!ctx || typeof ctx.getTransform !== 'function') { return null; }
    var m;
    try { m = ctx.getTransform(); } catch (e) { return null; }
    if (!m || m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0) ||
            !isFinite(m.a) || !isFinite(m.b) || !isFinite(m.c) ||
            !isFinite(m.d) || !isFinite(m.e) || !isFinite(m.f)) { return null; }
    return { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
}

function wrap_context(state) {
    var ctx = state.ctx;
    if (typeof ctx.save === 'function' && !state.wrappedSave) {
        var save = ctx.save;
        try {
            ctx.save = function() {
                var result = save.apply(this, arguments);
                // Clip lists are copy-on-write, so saving is only a stack push.
                state.saves.push(state.current);
                return result;
            };
            state.wrappedSave = true;
        } catch (e) {
            state.complete = false; state.trusted = false;
        }
    }
    if (typeof ctx.restore === 'function' && !state.wrappedRestore) {
        var restore = ctx.restore;
        try {
            ctx.restore = function() {
                var result = restore.apply(this, arguments);
                if (state.saves.length) { state.current = state.saves.pop(); }
                state.pending = null;
                return result;
            };
            state.wrappedRestore = true;
        } catch (e) {
            state.complete = false; state.trusted = false;
        }
    }
    if (typeof ctx.clip === 'function' && !state.wrappedClip) {
        var clip = ctx.clip;
        try {
            ctx.clip = function() {
                var result;
                try {
                    result = clip.apply(this, arguments);
                } catch (e) {
                    state.pending = null;
                    throw e;
                }
                var descriptor = state.pending || { unknown: true };
                state.pending = null;
                state.current = state.current.concat([descriptor]);
                return result;
            };
            state.wrappedClip = true;
        } catch (e) {
            state.complete = false; state.trusted = false;
        }
    }
}

// Register a newly owned, clip-free context. Existing registrations are never
// upgraded implicitly; only an actual canvas reset may establish that boundary.
export function track_clip_context(ctx, trusted) {
    if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function')) { return null; }
    var state = contexts.get(ctx);
    if (!state) {
        state = { ctx: ctx, current: NO_CLIPS, saves: [], pending: null,
            trusted: trusted !== false, complete: true,
            wrappedSave: false, wrappedRestore: false, wrappedClip: false };
        contexts.set(ctx, state);
    }
    if (trusted === false) { state.trusted = false; }
    wrap_context(state);
    return state;
}

function ensure_context(ctx) {
    var state = contexts.get(ctx);
    if (!state) { state = track_clip_context(ctx, false); }
    else { wrap_context(state); }
    return state;
}

// Canvas width/height assignment resets the actual clip and state stack. The
// renderer calls this immediately after its backing-store reset.
export function reset_clip_context(ctx) {
    var state = contexts.get(ctx);
    if (!state) { return; }
    state.current = NO_CLIPS;
    state.saves = [];
    state.pending = null;
    state.trusted = state.complete;
}

// Canonical rectangular clip. Raw ctx.clip callers go through the wrapper above
// and therefore record an unknown descriptor instead of borrowing this geometry.
export function clip_rect_context(ctx, rect) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function' ||
            typeof ctx.beginPath !== 'function' || typeof ctx.rect !== 'function' ||
            typeof ctx.clip !== 'function') { return false; }
    var state = ensure_context(ctx);
    ctx.save();
    try {
        ctx.beginPath();
        ctx.rect(rect[0], rect[1], rect[2], rect[3]);
        var m = read_axis_aligned_matrix(ctx);
        state.pending = m ? { rect: { x: rect[0], y: rect[1], w: rect[2], h: rect[3] },
            transform: m } : { unknown: true };
        ctx.clip();
    } catch (e) {
        state.pending = null;
        ctx.restore();
        throw e;
    }
    return true;
}

export function transform_rect(rect, m) {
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

// Bounds are in device pixels. No active clips is a proof only for a trusted,
// fully wrapped context; an unregistered context or any unknown clip fails closed.
export function clip_allows(ctx, bounds, margin) {
    var state = contexts.get(ctx);
    if (!state || !state.trusted || !state.complete || !bounds ||
            !isFinite(bounds.left) || !isFinite(bounds.right) ||
            !isFinite(bounds.top) || !isFinite(bounds.bottom)) { return false; }
    var pad = margin === undefined ? 0 : margin;
    for (var i = 0; i < state.current.length; i++) {
        var clip = state.current[i];
        if (clip.unknown) { return false; }
        var c = transform_rect(clip.rect, clip.transform);
        if (!c || bounds.left < c.left + pad || bounds.right > c.right - pad ||
                bounds.top < c.top + pad || bounds.bottom > c.bottom - pad) {
            return false;
        }
    }
    return true;
}

// Local-space variant for full-face artwork. A trusted clip-free context does
// not need a CTM; once any clip is active, both artwork and clip must have a
// supported axis-aligned transform before containment can be proven.
export function clip_allows_local(ctx, rect, m, margin) {
    var state = contexts.get(ctx);
    if (!state || !state.trusted || !state.complete) { return false; }
    if (!state.current.length) { return true; }
    return clip_allows(ctx, transform_rect(rect, m), margin);
}
