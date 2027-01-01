import { Renderer, RENDER_W, RENDER_H, CELL, ease_in_out } from './renderer.mjs';

// Visible world size: the world viewport divided by the BOARD zoom (not the
// UI scale — they differ while the user is zoomed out, see below).
Renderer.prototype.visible_world_w = function() {
    return this.uiLayout.worldW / this.boardZoom;
};

Renderer.prototype.visible_world_h = function() {
    return this.uiLayout.worldH / this.boardZoom;
};

Renderer.prototype.camera_bounds = function() {
    var visW = this.visible_world_w();
    var visH = this.visible_world_h();
    var minX, maxX, minY, maxY;
    if (visW >= RENDER_W) {
        minX = maxX = (RENDER_W - visW) / 2;
    } else {
        minX = 0; maxX = RENDER_W - visW;
    }
    if (visH >= RENDER_H) {
        minY = maxY = (RENDER_H - visH) / 2;
    } else {
        minY = 0; maxY = RENDER_H - visH;
    }
    return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
};

Renderer.prototype.pan_mode = function() {
    return this.pan_gesture.mode();
};

Renderer.prototype.is_panning = function() {
    return this.pan_gesture.is_dragging();
};

Renderer.prototype.start_pan = function(pointer_start_x, pointer_start_y, current_x, current_y, time) {
    this.camera.mode = 'manual';
    // A new drag owns the camera: cancel any running zoom step so the older
    // animation cannot override the newer gesture on its next frame.
    this.zoomAnim = null;
    this.pan_gesture.start(this.camera, pointer_start_x, pointer_start_y, current_x, current_y, time);
};

Renderer.prototype.move_pan = function(current_x, current_y, time) {
    this.pan_gesture.move(this.camera, this.camera_bounds(), this.boardZoom, current_x, current_y, time);
};

Renderer.prototype.end_pan = function(time, allow_fling) {
    var mode = this.pan_gesture.end(this.camera, this.camera_bounds(), time, allow_fling, this.reduced);
    if (mode === 'idle') { this.clamp_camera(); }
};

Renderer.prototype.cancel_pan = function() {
    this.pan_gesture.cancel();
    this.clamp_camera();
};

// Keyboard cursor reveal (SPEC §4.2): arrow keys move the grid cursor, and
// at board zooms above the whole-grid minimum the cursor can otherwise
// leave the visible world with no keyboard way to pan after it. The camera
// LEADS the cursor by up to REVEAL_LEAD_PX (two tiles) per axis: it starts
// panning when the cursor enters that margin at the view edge instead of
// waiting for the edge itself, keeping lookahead in the direction of
// travel. The margin shrinks on viewports too narrow to hold it on both
// sides, and the world bounds still clamp the pan. The key press owns the
// camera like start_pan: running pan/zoom motion is cancelled and follow
// mode yields. Reduced motion snaps instead of gliding. A cursor already
// outside every margin leaves the camera untouched.
var REVEAL_LEAD_PX = 2 * CELL;
Renderer.prototype.reveal_cell = function(cx, cy) {
    var visW = this.visible_world_w(), visH = this.visible_world_h();
    var b = this.camera_bounds();
    var mx = Math.min(REVEAL_LEAD_PX, Math.max(0, (visW - CELL) / 2));
    var my = Math.min(REVEAL_LEAD_PX, Math.max(0, (visH - CELL) / 2));
    var x0 = this.ox + cx * CELL, y0 = this.oy + cy * CELL;
    var tx = this.camera.targetX, ty = this.camera.targetY;
    if (x0 < tx + mx) { tx = x0 - mx; }
    else if (x0 + CELL > tx + visW - mx) { tx = x0 + CELL - visW + mx; }
    if (y0 < ty + my) { ty = y0 - my; }
    else if (y0 + CELL > ty + visH - my) { ty = y0 + CELL - visH + my; }
    tx = Math.max(b.minX, Math.min(b.maxX, tx));
    ty = Math.max(b.minY, Math.min(b.maxY, ty));
    if (tx === this.camera.targetX && ty === this.camera.targetY) { return; }
    this.zoomAnim = null;
    this.pan_gesture.cancel();
    this.camera.mode = 'manual';
    this.camera.targetX = tx;
    this.camera.targetY = ty;
    if (this.reduced) { this.camera.x = tx; this.camera.y = ty; }
};

Renderer.prototype.clamp_camera = function() {
    // Dragging, snapping and flinging own the camera position — a fling may
    // legitimately over-scroll past the bounds before springing back.
    if (this.pan_gesture.owns_position()) { return; }
    var b = this.camera_bounds();
    this.camera.x = Math.max(b.minX, Math.min(b.maxX, this.camera.x));
    this.camera.y = Math.max(b.minY, Math.min(b.maxY, this.camera.y));
    this.camera.targetX = Math.max(b.minX, Math.min(b.maxX, this.camera.targetX));
    this.camera.targetY = Math.max(b.minY, Math.min(b.maxY, this.camera.targetY));
};

Renderer.prototype.update_camera = function(dt) {
    var pan = this.pan_gesture.update(this.camera, this.camera_bounds(), this.boardZoom, dt,
        this.reduced, this.screen_name === 'game' && this.camera.mode === 'manual');
    if (pan === 'cancelled') { this.clamp_camera(); }
    if (this.camera.mode === 'follow' && this.run) {
        var td = this.toudou;
        var t01 = this.reduced ? 1 : Math.max(0, Math.min(1, this.move_progress));
        var e = ease_in_out(t01);
        var px = td.fx + (td.tx - td.fx) * e;
        var py = td.fy + (td.ty - td.fy) * e;
        this.camera.targetX = px - this.visible_world_w() / 2;
        this.camera.targetY = py - this.visible_world_h() / 2;
    }
    var k = Math.min(1, dt / 120);
    this.camera.x += (this.camera.targetX - this.camera.x) * k;
    this.camera.y += (this.camera.targetY - this.camera.y) * k;
    this.pan_gesture.finish_snap(this.camera);
    this.clamp_camera();
};

// Inverts the DRAW transform: the world draw translates by the camera
// rounded to whole world px (renderer.mjs draw), so the conversion rounds
// too — picking then hits exactly the cell the user sees under the finger,
// at any camera position. apply_board_zoom deliberately keeps its anchor
// math in RAW camera space (the logical anchor stays exact; the drawn
// anchor wobbles by at most half a board-zoom px, the integer-grid
// quantization bound).
Renderer.prototype.screen_to_world = function(sx, sy) {
    var L = this.uiLayout;
    return {
        x: (sx - L.worldX) / this.boardZoom + Math.round(this.camera.x),
        y: (sy - L.worldY) / this.boardZoom + Math.round(this.camera.y)
    };
};

// --- Board zoom (SPEC §4.6) -----------------------------------------------
// The world scale (boardZoom) DEFAULTS to the UI scale S (Renderer.zoom) —
// the legible zoomed-in view, exactly as before. The player zooms on demand
// (mouse wheel, touch pinch, +/- keys) within [min_board_zoom(), max_board_zoom()]:
// the lower bound is the scale at which the whole 544x384 world fits the world
// viewport ABOVE the HUD bar (nothing hides behind the HUD); the upper bound is
// one integer level ABOVE the default (S + 1). Resting zoom snaps to DETENTS —
// every integer level in range plus both bounds — so the whole-grid view stays
// reachable on phones while integer levels stay pixel-crisp. The pinch is
// continuous during the gesture and snaps to the nearest detent on release;
// wheel notches and key presses step one detent each. Steps and snaps animate
// (~180ms, anchor-preserving); reduced motion applies them instantly. Screen
// switches and level entries reset the zoom to S (navigation.show_screen);
// poofs and map rerolls keep it. While between detents the scale is fractional:
// sprites snap to the backing grid (sprites.mjs) and board floating text rides
// the integer UI grid (renderer.mjs draw).

var BOARD_ZOOM_ANIM_MS = 180;

Renderer.prototype.min_board_zoom = function() {
    var L = this.uiLayout;
    return Math.min(this.zoom, L.worldW / RENDER_W, L.worldH / RENDER_H);
};

Renderer.prototype.max_board_zoom = function() {
    return this.zoom + 1;
};

// Snap targets, ascending: the lower bound, then every integer level up to
// and including the upper bound (S + 1, always an integer). The bounds are
// detents too, so the whole-grid view remains a resting state on phones.
Renderer.prototype.board_zoom_detents = function() {
    var lo = this.min_board_zoom();
    var hi = this.max_board_zoom();
    var out = [lo];
    for (var k = Math.floor(lo) + 1; k <= hi; k++) { out.push(k); }
    return out;
};

// Re-clamp the current zoom into [min_board_zoom(), max_board_zoom()] —
// called from resize so every frame/layout change re-validates the range.
Renderer.prototype.clamp_board_zoom = function() {
    var lo = this.min_board_zoom();
    var hi = this.max_board_zoom();
    if (this.boardZoom < lo) { this.boardZoom = lo; }
    if (this.boardZoom > hi) { this.boardZoom = hi; }
};

Renderer.prototype.reset_board_zoom = function() {
    this.zoomAnim = null;
    this.boardZoom = this.zoom;
    this.clamp_camera();
};

// Apply a board zoom immediately, keeping the world point under the anchor
// fixed on screen. `ax`/`ay` are CANVAS px (the screen_to_world convention)
// and default to the world viewport center. Any active pan motion is
// cancelled and follow mode yields: the zoom owns the camera now, like
// start_pan. The result is clamped into [min_board_zoom(), max_board_zoom()];
// at the bounds the camera still clamps, so the anchor yields at the edges
// like any camera move. The anchor math stays in RAW camera space so the
// logical anchor is exact (see screen_to_world for the rounding policy).
Renderer.prototype.apply_board_zoom = function(z, ax, ay) {
    var L = this.uiLayout;
    z = Math.max(this.min_board_zoom(), Math.min(this.max_board_zoom(), z));
    if (z === this.boardZoom) { return; }
    if (ax === undefined) { ax = L.worldX + L.worldW / 2; }
    if (ay === undefined) { ay = L.worldY + L.worldH / 2; }
    var old = this.boardZoom;
    var wx = (ax - L.worldX) / old + this.camera.x;
    var wy = (ay - L.worldY) / old + this.camera.y;
    this.pan_gesture.cancel();
    this.camera.mode = 'manual';
    this.boardZoom = z;
    this.camera.x = this.camera.targetX = wx - (ax - L.worldX) / z;
    this.camera.y = this.camera.targetY = wy - (ay - L.worldY) / z;
    this.clamp_camera();
};

// User-driven instant zoom (the pinch): cancels any running step/snap
// animation — the fingers own the zoom now.
Renderer.prototype.set_board_zoom = function(z, ax, ay) {
    this.zoomAnim = null;
    this.apply_board_zoom(z, ax, ay);
};

// Animated zoom toward a target (detent step or snap). Reduced motion
// applies it instantly. A new call re-targets from the CURRENT zoom, so
// rapid inputs chain smoothly.
Renderer.prototype.animate_board_zoom = function(to, ax, ay) {
    to = Math.max(this.min_board_zoom(), Math.min(this.max_board_zoom(), to));
    if (to === this.boardZoom && !this.zoomAnim) { return; }
    if (this.reduced) {
        this.zoomAnim = null;
        this.apply_board_zoom(to, ax, ay);
        return;
    }
    this.zoomAnim = { from: this.boardZoom, to: to, t: 0,
        dur: BOARD_ZOOM_ANIM_MS, ax: ax, ay: ay };
};

// Per-frame zoom animation advance — called from Renderer.frame before
// update_camera. Each frame re-anchors through apply_board_zoom, so the
// world point under the anchor stays fixed for the whole animation.
Renderer.prototype.update_zoom_anim = function(dt) {
    var a = this.zoomAnim;
    if (!a) { return; }
    if (this.reduced) {
        // The OS reduced-motion setting flipped mid-animation: finish
        // instantly instead of running the fractional travel out.
        this.zoomAnim = null;
        this.apply_board_zoom(a.to, a.ax, a.ay);
        return;
    }
    a.t += dt;
    var k = a.dur <= 0 ? 1 : Math.min(1, a.t / a.dur);
    if (k >= 1) {
        this.zoomAnim = null;
        this.apply_board_zoom(a.to, a.ax, a.ay);
        return;
    }
    this.apply_board_zoom(a.from + (a.to - a.from) * ease_in_out(k), a.ax, a.ay);
};

// One detent step (wheel notch, key press): dir > 0 zooms in, dir < 0 out.
// Steps from the animation target when one is running, so rapid inputs each
// advance a level instead of coalescing. Already at the extreme: no-op.
Renderer.prototype.step_board_zoom_detent = function(dir, ax, ay) {
    var d = this.board_zoom_detents();
    var base = this.zoomAnim ? this.zoomAnim.to : this.boardZoom;
    var target = null, i;
    if (dir > 0) {
        for (i = 0; i < d.length; i++) {
            if (d[i] > base + 1e-9) { target = d[i]; break; }
        }
    } else {
        for (i = d.length - 1; i >= 0; i--) {
            if (d[i] < base - 1e-9) { target = d[i]; break; }
        }
    }
    if (target === null) { return; }
    this.animate_board_zoom(target, ax, ay);
};

// Snap to the nearest detent (pinch release). Ties resolve to the lower
// detent — the epsilon keeps float noise from flipping a mathematical tie
// to the higher detent. Anchored at the viewport center unless told
// otherwise.
Renderer.prototype.snap_board_zoom = function(ax, ay) {
    var d = this.board_zoom_detents();
    var cur = this.zoomAnim ? this.zoomAnim.to : this.boardZoom;
    var best = d[0], bestDist = Math.abs(cur - d[0]);
    for (var i = 1; i < d.length; i++) {
        var dist = Math.abs(cur - d[i]);
        if (dist < bestDist - 1e-9) { best = d[i]; bestDist = dist; }
    }
    this.animate_board_zoom(best, ax, ay);
};
