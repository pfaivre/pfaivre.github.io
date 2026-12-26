import { Renderer, RENDER_W, RENDER_H, ease_in_out } from './renderer.mjs';

Renderer.prototype.visible_world_w = function() {
    return this.uiLayout.worldW / this.zoom;
};

Renderer.prototype.visible_world_h = function() {
    return this.uiLayout.worldH / this.zoom;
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
    this.pan_gesture.start(this.camera, pointer_start_x, pointer_start_y, current_x, current_y, time);
};

Renderer.prototype.move_pan = function(current_x, current_y, time) {
    this.pan_gesture.move(this.camera, this.camera_bounds(), this.zoom, current_x, current_y, time);
};

Renderer.prototype.end_pan = function(time, allow_fling) {
    var mode = this.pan_gesture.end(this.camera, this.camera_bounds(), time, allow_fling, this.reduced);
    if (mode === 'idle') { this.clamp_camera(); }
};

Renderer.prototype.cancel_pan = function() {
    this.pan_gesture.cancel();
    this.clamp_camera();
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
    var pan = this.pan_gesture.update(this.camera, this.camera_bounds(), this.zoom, dt,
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

Renderer.prototype.screen_to_world = function(sx, sy) {
    var L = this.uiLayout;
    return {
        x: (sx - L.worldX) / this.zoom + this.camera.x,
        y: (sy - L.worldY) / this.zoom + this.camera.y
    };
};
