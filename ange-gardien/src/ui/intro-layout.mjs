import { AGLayout } from './layout.mjs';

// Title-screen (intro) layout: ui scale, title position, the canonical Jouer
// button band, sprite fit, word wrap and the full intro_screen geometry.
// Split out of layout.mjs to keep both modules under the repo's 1k-line
// rule; reuses the AGLayout primitives (ux, rect, portrait) so the geometry
// helpers stay canonical and shared.

const AGIntroLayout = (function() {
    const ux = AGLayout.ux;
    const rect = AGLayout.rect;
    const portrait = AGLayout.portrait;

    // Title-screen ui scale: like guide_scale, never let a touch scale make
    // the title UI taller than a short viewport can host (phone landscape
    // with browser chrome) — the Jouer button and the texts shrink together
    // instead of colliding with Toudou or the title. Floored to a whole
    // number of UI pixels (uniform pixel scaling, phase 3).
    function intro_scale(h, scale) { return Math.min(scale, Math.max(1, Math.floor(h / 240))); }

    // Title text top on the title screen: near the top edge, except in
    // portrait where it drops below the sky strip (skyBottomY, viewport px)
    // so the title never sits in front of the sky.
    function intro_title_y(scale, isPortrait, skyBottomY) {
        var y = ux(scale, 20);
        if (isPortrait) { y = Math.max(y, Math.round(skyBottomY) + ux(scale, 10)); }
        return y;
    }

    // Canonical Jouer button geometry on the title screen, shared by
    // intro_button (placement) and intro_screen (the emblem scale cap
    // reserves this band) so the two can never drift apart. All values in
    // frame px. bottomSlot is the bottom-aligned button top
    // (footerTop - gap - bh) when it clears Toudou's ground line — the
    // button then sits below him — or null when the slot would cross his
    // band and the button must fit in the free band above his halo instead.
    // hi is the lowest button top allowed in that upper band (clear of the
    // halo and of the footer).
    function intro_button_band(scale, groundY, toudouTopY, footerTop) {
        var gap = ux(scale, 10), bh = ux(scale, 40);
        var rawMaxY = footerTop - gap - bh;
        var bottomSlot = rawMaxY >= Math.round(groundY) + gap ? rawMaxY : null;
        var hi = Math.min(Math.round(toudouTopY) - gap - bh, rawMaxY);
        return { gap: gap, bh: bh, bw: ux(scale, 160),
            rawMaxY: rawMaxY, bottomSlot: bottomSlot, hi: hi };
    }

    // Jouer button placement on the title screen. Hard invariants, in
    // priority order: (1) on-screen and clear of the footer text; (2) never
    // cover Toudou — his forbidden band runs from his halo top down to the
    // ground line; (3) clear of the title block, grazed only when 1 and 2
    // cannot all hold (a grazed title beats a covered character). groundY /
    // toudouTopY are viewport px (renderer.intro_ui_metrics); titleBottom /
    // footerTop are the raw block edges — the gaps are applied here, inside.
    function intro_button(w, h, scale, groundY, toudouTopY, titleBottom, footerTop) {
        var band = intro_button_band(scale, groundY, toudouTopY, footerTop);
        var y;
        if (band.bottomSlot !== null) {
            y = band.bottomSlot; // bottom-aligned just above the footer, below Toudou
        } else {
            // Above his halo instead: center in the free band when it fits.
            var lo = titleBottom + ux(scale, 8);
            if (band.hi >= lo) { y = Math.round((lo + band.hi) / 2); }
            else { y = Math.max(0, band.hi); } // graze the title, never Toudou
        }
        y = Math.max(0, Math.min(y, h - band.bh));
        return rect(Math.round((w - band.bw) / 2), y, band.bw, band.bh);
    }

    // Greedy word wrap over the injected width measure — the same algorithm
    // ui.js wrap_text() uses, kept here so the title layout needs no wrap
    // callback (and tests need no wrap mirror).
    function wrap_lines(text, maxW, scale, measure) {
        var words = String(text).split(/\s+/);
        var lines = [], cur = '';
        for (var i = 0; i < words.length; i++) {
            var t = cur ? cur + ' ' + words[i] : words[i];
            if (!cur || measure.width(t, scale) <= maxW) { cur = t; }
            else { lines.push(cur); cur = words[i]; }
        }
        if (cur) { lines.push(cur); }
        return lines;
    }

    // Largest integer draw scale <= desired at which a nativeW-px-wide sprite
    // fits maxW (min 1) — the sprite equivalent of the renderer's
    // fit_text_scale (text width is linear in the scale, so the same
    // formula falls out: floor(maxW / nativeW)).
    function fit_sprite_scale(nativeW, maxW, desired) {
        if (nativeW * desired <= maxW) { return desired; }
        return Math.max(1, Math.floor(maxW / nativeW));
    }

    // Full title-screen geometry over the cover-scaled meadow: viewport-
    // anchored title emblem and disclaimer plus the Jouer button placed from
    // the renderer's scene landmarks (metrics = renderer.intro_ui_metrics()).
    // All text measurement goes through the injected `measure` callbacks
    // (the AGLayout.shop precedent), so the real wiring is unit-testable in
    // Node and ui.js keeps only the cache plumbing. `texts` carries the
    // display strings; the effective (height-capped) ui scale is returned as
    // `scale` so callers draw with the same scale the geometry used.
    // In portrait the title drops below the sky strip and the disclaimer
    // wraps onto several lines at a readable size; in landscape the
    // disclaimer fits on one line, wrapping only when even the fitted scale
    // overflows (the full-screen title has no clip rect to hide a bleed).
    function intro_screen(w, h, scale, metrics, texts, measure) {
        var s = intro_scale(h, scale);
        var isPortrait = portrait(w, h);
        var maxTextW = w - ux(s, 24);
        var gap = ux(s, 10);

        // Footer geometry first: it depends only on the scene metrics, and
        // the emblem scale cap below reads footerTop (the Jouer button's
        // bottom-slot check) — computing it here keeps one canonical order.
        var footerScale, footerLines;
        if (isPortrait) {
            // Never shrink the disclaimer below a readable pixel size (scale
            // 1 glyphs are 5x8): wrap it onto several lines instead.
            footerScale = Math.max(Math.max(1, Math.round(s)), 2);
            footerLines = wrap_lines(texts.footer, maxTextW, footerScale, measure);
        } else {
            footerScale = measure.fit(texts.footer, maxTextW,
                Math.max(1, Math.round(s)));
            footerLines = [texts.footer];
            if (measure.width(texts.footer, footerScale) > maxTextW) {
                // fit bottoms out at scale 1: wrap instead of bleeding off
                // both viewport edges.
                footerLines = wrap_lines(texts.footer, maxTextW, footerScale, measure);
            }
        }
        var footerLineH = measure.lineHeight(footerScale);
        var footerH = footerLines.length * footerLineH;
        var footerTop = h - ux(s, 14) - footerH;
        // The disclaimer never covers Toudou either: when the bottom-anchored
        // slot would cross his band (halo top .. ground line — short/wide
        // viewports where he stands near the bottom edge), it moves up just
        // above his halo, under the button, which stacks above it.
        if (footerTop < metrics.groundY && footerTop + footerH > metrics.toudouTopY) {
            footerTop = Math.max(0, Math.round(metrics.toudouTopY) - gap - footerH);
        }

        // Optional build-version line under the title (small font). Its scale
        // is independent of the title's, so it is known before the emblem cap
        // and reserved in the band (the whole title block must stay clear of
        // Toudou, not just the emblem). versionY itself needs titleBottom and
        // is placed after the cap.
        var versionScale = 0, versionH = 0;
        if (texts.version) {
            versionScale = measure.fit(texts.version, maxTextW,
                Math.max(1, Math.round(s)));
            versionH = ux(s, 4) + measure.lineHeight(versionScale);
        }

        // The title is the emblem sprite (sprites-pixel/title.px), not text:
        // measure.titleSprite carries its native size from the packed atlas
        // data. Its integer draw scale is fitted three ways — the desired
        // scale, the text column width, and the free band above Toudou's
        // worst-case halo top. The emblem is much taller than the old text
        // title, so without the band cap it would cover him on short frames;
        // and when the Jouer button cannot take its bottom slot (below
        // Toudou) it must sit in that same band, so the cap reserves the
        // button's slot too — whenever a non-grazing button slot exists at
        // emblem scale >= 1, the layout takes it (with the version line
        // reserved, the cap guarantees hi >= lo, so the button then never
        // covers the emblem or the version). The band keeps the same
        // ux(s, 10) clearance the button uses from the halo.
        //
        // No-fit policy: when even scale 1 cannot fit the full stack, the
        // frame is too short for it (degenerate windows, short landscape
        // with browser chrome). The version line — decorative build info —
        // is dropped and the emblem re-fitted without its reservation, so
        // the button never covers it. The button may still graze the emblem
        // itself on such frames (the SPEC's last-resort fallback), but never
        // Toudou or the footer; the scale floors at 1 either way.
        var emblem = measure.titleSprite;
        if (!emblem) { throw new Error('intro screen: measure.titleSprite is required'); }
        var desired = Math.max(1, Math.round(2 * s));
        var titleY = intro_title_y(s, isPortrait, metrics.skyBottomY);
        var band = intro_button_band(s, metrics.groundY, metrics.toudouTopY, footerTop);
        var bottomSlot = band.bottomSlot !== null;
        // Lowest emblem bottom allowed: clear of the halo by the button's
        // gap, minus the version line height, and — when the button shares
        // the upper band — minus the button's slot from the shared band.
        function bandBottomFor(vH) {
            return bottomSlot
                ? metrics.toudouTopY - band.gap - vH
                : band.hi - ux(s, 8) - vH;
        }
        var versionDropped = false;
        var bandFit = Math.floor((bandBottomFor(versionH) - titleY) / emblem.h);
        if (bandFit < 1) {
            versionDropped = true;
            versionH = 0;
            bandFit = Math.floor((bandBottomFor(0) - titleY) / emblem.h);
        }
        bandFit = Math.max(1, bandFit);
        var titleScale = Math.min(desired,
            fit_sprite_scale(emblem.w, maxTextW, desired), bandFit);
        var titleW = emblem.w * titleScale, titleH = emblem.h * titleScale;
        var titleBottom = titleY + titleH;

        // The version line sits under the emblem; it extends the title block
        // downward, and the Jouer button takes the block bottom as its lower
        // bound, so it never covers the version line either. Dropped entirely
        // on no-fit frames (see the no-fit policy above).
        var version = null;
        var blockBottom = titleBottom;
        if (texts.version && !versionDropped) {
            var versionY = titleBottom + ux(s, 4);
            version = { cx: Math.round(w / 2), y: versionY,
                scale: versionScale, text: texts.version };
            blockBottom = versionY + measure.lineHeight(versionScale);
        }
        return {
            scale: s,
            maxTextW: maxTextW,
            title: { cx: Math.round(w / 2), y: titleY, scale: titleScale,
                w: titleW, h: titleH },
            version: version,
            footer: { cx: Math.round(w / 2), y: footerTop, scale: footerScale,
                lines: footerLines, lineH: footerLineH },
            button: intro_button(w, h, s, metrics.groundY, metrics.toudouTopY,
                blockBottom, footerTop)
        };
    }

    // Title-screen layout in frame space. The meadow art is full-bleed
    // (canvas space) while the title block lives in the safe frame, so the
    // metrics the layout avoids (Toudou, the ground line, the sky) are
    // shifted into frame space HERE — one place, pinned by tests, instead of
    // a hand-rolled shift in the UI layer.
    function intro_screen_frame(F, scale, metrics, texts, measure) {
        var m = {
            groundY: metrics.groundY - F.y,
            toudouTopY: metrics.toudouTopY - F.y,
            skyBottomY: metrics.skyBottomY - F.y
        };
        return intro_screen(F.w, F.h, scale, m, texts, measure);
    }

    return {
        intro_scale: intro_scale, intro_title_y: intro_title_y,
        intro_button_band: intro_button_band, intro_button: intro_button,
        fit_sprite_scale: fit_sprite_scale, intro_screen: intro_screen,
        intro_screen_frame: intro_screen_frame
    };
})();

export { AGIntroLayout };
export default AGIntroLayout;
