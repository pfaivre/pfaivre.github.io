import { Renderer } from '../render/renderer.mjs';
import { AGLayout } from './layout.mjs';

// Ange Gardien — viewport frame wiring.
// Focused module (AGENTS.md): owns the Renderer-side half of the full-bleed
// canvas work — the safe-area probe, the UI-frame derivation inputs, the UI
// layout metrics and the UI draw transform — so src/render/renderer.js stays
// focused on the frame loop/board and src/ui/app.mjs on screens.
// Pure geometry lives in AGLayout (src/ui/layout.js); this file holds
// the DOM probe and the Renderer prototype extensions.
// Classic script, shared globals. Load AFTER src/render/renderer.js (it
// extends Renderer.prototype) and BEFORE any Renderer is constructed;
// src/render/transition.js and src/ui/app.mjs call draw_ui_framed.

const AGFrame = (function() {
    // env(safe-area-inset-*), CSS px, read through a hidden probe. The game
    // canvas is full-bleed: the insets the stylesheet used to apply as padding
    // on #main-content are read here instead and handed to the renderer,
    // which keeps the interactive UI inside the safe frame while the menu and
    // title artwork paints edge to edge (under the status bar and the home
    // indicator). Zeros when there is no DOM (Node tests) or no env() support.
    // The probe is appended and removed on every call: it is a forced style
    // recalc, so callers coalesce resize events (see schedule_resize in
    // src/ui/app.mjs) instead of probing several times per change.
    function read_safe_insets(doc) {
        var zero = { top: 0, right: 0, bottom: 0, left: 0 };
        if (!doc || !doc.createElement || !doc.body || !doc.defaultView ||
                typeof doc.defaultView.getComputedStyle !== 'function') { return zero; }
        var probe = doc.createElement('div');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;' +
            'visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) ' +
            'env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
        doc.body.appendChild(probe);
        var out = zero;
        try {
            var cs = doc.defaultView.getComputedStyle(probe);
            out = {
                top: parseFloat(cs.paddingTop) || 0,
                right: parseFloat(cs.paddingRight) || 0,
                bottom: parseFloat(cs.paddingBottom) || 0,
                left: parseFloat(cs.paddingLeft) || 0
            };
        } finally {
            doc.body.removeChild(probe);
        }
        return out;
    }

    return { read_safe_insets: read_safe_insets };
})();

// Safe-area insets in CSS px, CANVAS-relative: env() is viewport-relative, so
// AGLayout.canvas_insets subtracts the canvas's own viewport offset (the DOM
// header on large screens) before the insets shrink the UI frame. `rect` is
// the canvas getBoundingClientRect. Stubbable in tests:
// renderer.read_insets = function() { return {...}; } (raw = already relative).
// Renderer.resize applies AGLayout.reclaim_bottom on top of this (the bottom
// inset is reclaimed, SPEC §8), so stubs still go through that policy.
Renderer.prototype.read_insets = function(rect) {
    var env = AGFrame.read_safe_insets(
        typeof document !== 'undefined' ? document : null);
    var vpW = (typeof window !== 'undefined' && window.innerWidth) || 0;
    var vpH = (typeof window !== 'undefined' && window.innerHeight) || 0;
    return AGLayout.canvas_insets(env, rect, vpW, vpH);
};

// UI layout metrics in FRAME space. The world starts below the top inset and
// ends above the HUD bar, both measured inside the frame; the HUD bar sits at
// the frame bottom — which is the canvas bottom (bottom inset reclaimed,
// SPEC §8) — and Renderer.draw_chrome (src/render/ui.js) extends its
// paint to the canvas left/right edges. uiLayout is always fully populated
// after this runs — test fakes must provide worldX/worldY/worldW/worldH too.
Renderer.prototype.compute_ui_layout = function() {
    var F = this.ui_frame;
    var W = F.w;
    var H = F.h;
    var scale = this.compute_ui_scale(W, H);
    this.hudLayout = this.screen_name === 'game' ? AGLayout.game(W, H, scale) : null;
    var barH = this.hudLayout ? this.hudLayout.barH : 0;

    this.uiLayout = {
        scale: scale,
        narrow: AGLayout.narrow(W, H, scale),
        worldX: F.x,
        worldY: F.y,
        worldW: W,
        worldH: Math.max(1, H - barH)
    };
};

// Single choke point for the UI draw transform. Every ui_draw call path goes
// through here — Renderer.draw (intro/menu/game), the transition's
// capture_content and draw_scroll_frame — so the frame translate can never be
// missed on one path. The callers keep their own baseScale/slide transforms;
// this adds only the frame origin around ui_draw. Reads this.ctx at call time
// (the transition swaps it to an offscreen context for the capture) — the
// load-bearing invariant documented in src/render/transition.js.
Renderer.prototype.draw_ui_framed = function(dt) {
    var ctx = this.ctx;
    var F = this.ui_frame;
    var framed = !!(ctx && ctx.save && ctx.restore && ctx.translate && F &&
        (F.x !== 0 || F.y !== 0));
    if (framed) {
        ctx.save();
        ctx.translate(F.x, F.y);
    }
    try {
        if (this.ui_draw) { this.ui_draw(this, dt); }
    } finally {
        if (framed) { ctx.restore(); }
    }
};

export { AGFrame };
