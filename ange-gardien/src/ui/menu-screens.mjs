export function createMenuScreens({
    VEGETABLES, option_level, get_save, get_widgets, widget_by_action, wrap_text,
    current_layout, fw, ux, ts, scroll_offset, clamp_current_scroll,
    theme_for_tier, RENDER_QUALITY_CYCLE
}) {
    function draw_intro(r) {
        var layout = current_layout();
        // Title emblem sprite (sprites-pixel/title.px) — the layout carries
        // its fitted draw rect; the sprite name is the packed atlas key.
        var t = layout.title;
        r.sprite('title', Math.round(t.cx - t.w / 2), t.y, t.w, t.h);
        if (layout.version) {
            r.draw_text_sh(layout.version.cx, layout.version.y, layout.version.text,
                '#eaf6ff', layout.version.scale);
        }
        var w = widget_by_action('jouer');
        if (w) { r.draw_button(w); }
        for (var i = 0; i < layout.footer.lines.length; i++) {
            r.draw_text_sh(layout.footer.cx, layout.footer.y + i * layout.footer.lineH,
                layout.footer.lines[i], '#eaf6ff', layout.footer.scale);
        }
    }

    function draw_current_scroll_fade(r, layout) {
        var offset = scroll_offset();
        r.draw_scroll_fade(0, layout.viewportTop, fw(), layout.viewportH,
            offset, layout.maxScroll);
    }

    function draw_levels(r) {
        var W = fw();
        var cx = Math.round(W / 2);
        var layout = current_layout();
        var save = get_save();
        var widgets = get_widgets();

        var tier = layout.tier || 0;
        var header = layout.header;
        var title = header.title;
        if (title.centered) {
            r.draw_text_sh(title.x, title.y, title.text, '#ffffff', title.scale, title.big);
        } else {
            r.draw_text_left_sh(title.x, title.y, title.text, '#ffffff', title.scale, title.big);
        }
        var jackpot = header.jackpot;
        if (jackpot) {
            var jtxt = 'Jackpotager : ' + save.vegetables.length + '/' + VEGETABLES.length +
                (jackpot.centered ? '' : ' légumes');
            var jw = r.text_width(jtxt, jackpot.scale, false);
            var vegTotal = jackpot.vegY === null ? 0 :
                VEGETABLES.length * jackpot.vegSize + (VEGETABLES.length - 1) * jackpot.vegGap;
            var blockW = Math.max(jw, vegTotal);
            var blockX = jackpot.centered ? Math.round((W - blockW) / 2) : W - jackpot.marginX - blockW;
            if (jackpot.centered) {
                r.draw_text_sh(cx, jackpot.y, jtxt, '#ffffff', jackpot.scale, false);
            } else {
                r.draw_text_left_sh(blockX, jackpot.y, jtxt, '#ffffff', jackpot.scale, false);
            }
            if (save.jackpotager && jackpot.starY !== null) {
                r.sprite('ui-star', blockX + jw + jackpot.starGap, jackpot.starY,
                    jackpot.starSize, jackpot.starSize);
            }
            if (jackpot.vegY !== null) {
                var vx0 = jackpot.centered ? Math.round((W - vegTotal) / 2) :
                    blockX + Math.round((blockW - vegTotal) / 2);
                for (var vi = 0; vi < VEGETABLES.length; vi++) {
                    var v = VEGETABLES[vi];
                    var ix = vx0 + vi * (jackpot.vegSize + jackpot.vegGap);
                    var collected = save.vegetables.indexOf(v.id) >= 0;
                    if (collected) {
                        r.sprite_glow(v.sprite, ix, jackpot.vegY, jackpot.vegSize, jackpot.vegSize, r.uiLayout.scale, r.zoom);
                        r.sprite(v.sprite, ix, jackpot.vegY, jackpot.vegSize, jackpot.vegSize);
                    } else {
                        r.sprite_flat(v.sprite, 'rgba(0,0,0,0.35)', ix, jackpot.vegY, jackpot.vegSize, jackpot.vegSize);
                    }
                }
            }
        }

        var clipped = r.clip_scroll(layout);
        for (var i = 0; i < widgets.length; i++) {
            var w = widgets[i];
            if (w.action.indexOf('level_') !== 0) { continue; }
            if (w.y + w.h < layout.viewportTop || w.y > layout.viewportTop + layout.viewportH) { continue; }
            var n = w.data.n;
            var locked = n > save.unlocked_level;
            var stars = save.stars[n] || 0;
            var best = save.best[n];
            // Seasonal button details (v59): each level's button carries
            // additive decorations keyed by its environment theme — snow
            // caps for winter levels (13-18), leaf accents for autumn
            // (7-12), nothing for meadow (1-6). Non-integer axis-aligned
            // CTM scale degrades to wood only for usability; locked buttons
            // retain their disabled composite and the number and stars below
            // remain dynamic. theme_for_tier takes the 0-based level index and
            // maps it through THEME_BAND_SIZE.
            var levelTheme = theme_for_tier(n - 1).id;
            r.draw_button({ x: w.x, y: w.y, w: w.w, h: w.h, disabled: locked, focused: w.focused, pressed: w.pressed, hover: w.hover, wood: true, wood_seed: n, theme: levelTheme });
            // Compact tiers (short frames) drop the best-score line and use
            // cell-height-proportional offsets so the number and stars stay
            // inside the smaller cell; tier 0 keeps the historical layout.
            var numY = w.y + (tier === 0 ? ux(6) : Math.max(ux(2), Math.round(w.h * 0.08)));
            var starsY = w.y + (tier === 0 ? ux(23) : Math.round(w.h * 0.6));
            var starsSize = tier === 0 ? ux(16) : Math.max(ux(8), Math.round(w.h * 0.25));
            if (locked) {
                // Disabled stars and level number are translucent too, so
                // the water background shows through the whole button.
                var savedAlpha = r.ctx.globalAlpha;
                try {
                    r.ctx.globalAlpha = 0.45;
                    r.draw_wood_text(w.x + w.w / 2, numY, String(n), '#9a94a0', 1, true);
                    if (tier < 2) { r.draw_stars(w.x + w.w / 2, starsY, 0, starsSize, 0.5); }
                } finally {
                    r.ctx.globalAlpha = savedAlpha;
                }
            } else {
                r.draw_wood_text(w.x + w.w / 2, numY, String(n), '#fff6e2', 1, true);
                // Empty stars are partly transparent on all buttons.
                if (tier < 2) { r.draw_stars(w.x + w.w / 2, starsY, stars, starsSize, 0.4); }
                if (best && tier === 0) {
                    r.draw_wood_text(w.x + w.w / 2, w.y + ux(43), String(best), '#f2ead8', 1);
                }
            }
        }
        r.restore_scroll_clip(clipped);
        draw_current_scroll_fade(r, layout);

        ['settings', 'shop'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
    }

    function draw_shop(r) {
        var W = fw();
        var cx = Math.round(W / 2);
        var layout = current_layout();
        var offset = clamp_current_scroll();
        var save = get_save();

        // Header geometry comes from the layout: the header tiers compact it
        // on short frames, and tier 0 reproduces the historical narrow/wide
        // split (small title on narrow, big title on wide).
        var hd = layout.header;
        r.draw_text_sh(cx, hd.titleY, 'Boutique', '#ffffff', hd.titleBig ? ts(2) : ts(1), true);
        var wtxt = 'Pièces : ' + save.coin_wallet;
        var tw = r.text_width(wtxt, ts(1));
        var x0 = Math.round(cx - (ux(16) + ux(4) + tw) / 2);
        r.sprite('coin-1', x0, hd.walletY, ux(16), ux(16));
        r.draw_text_left_sh(x0 + ux(20), hd.walletTextY, wtxt, '#ffd166', ts(1));
        layout.statusRows.forEach(function(line) {
            r.draw_text_sh(cx, line.y, line.text, '#eaf6ff', ts(1));
        });

        var clipped = r.clip_scroll(layout);
        layout.rows.forEach(function(row, rowIndex) {
            var b = row.item;
            var ry = row.y - offset;
            if (ry + row.h < layout.viewportTop || ry > layout.viewportTop + layout.viewportH) { return; }
            var lvl = option_level(save.options[b.id]);
            r.draw_wood_face(layout.cardX, ry, layout.cardW, row.h - ux(4), false, 100 + rowIndex);
            r.sprite(b.icon, row.iconX, ry + row.iconY, row.iconSize, row.iconSize);
            var nameY = ry + row.nameY;
            r.draw_wood_text_left(row.textX, nameY, b.name, '#fff6e2', 1);
            var pips = '●'.repeat(lvl) + '○'.repeat(b.max - lvl);
            var pipsW = r.text_width(pips, ts(1));
            r.draw_wood_text_left(row.textX + row.textW - pipsW, nameY, pips, '#ffd166', 1);
            row.lines.forEach(function(line, li) {
                r.draw_wood_text_left(row.textX, ry + row.descY + li * row.lineH, line, '#f2ead8', 1);
            });
            var w = widget_by_action('buy_' + b.id);
            if (w) { r.draw_button(w); }
        });
        r.restore_scroll_clip(clipped);
        draw_current_scroll_fade(r, layout);

        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_settings(r) {
        var cx = Math.round(fw() / 2);
        var layout = current_layout();
        var offset = clamp_current_scroll();
        var save = get_save();
        var ctx = r.ctx;
        r.draw_text_sh(cx, ux(32), 'Réglages', '#ffffff', ts(2), true);

        // Double focus ring shared by the toggle rows and the links.
        function focus_ring(x, y, w, h) {
            ctx.strokeStyle = '#ffd166';
            ctx.lineWidth = Math.max(1, ux(2));
            ctx.strokeRect(x + ux(4), y + ux(4), w - ux(8), h - ux(8));
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.strokeRect(x + ux(2), y + ux(2), w - ux(4), h - ux(4));
        }

        var clipped = r.clip_scroll(layout);
        var panel = layout.panel;
        r.draw_panel(panel.x, panel.y - offset, panel.w, panel.h);
        // Labels fit inside the panel on narrow screens: the scale drops to
        // the largest integer that fits (min 1, so glyphs stay on the pixel
        // grid) instead of spilling past the panel edge. Buttons fit their
        // label inside the face the same way — cream on cream past a danger
        // face would erase the edge glyphs.
        function draw_fitted_button(w) {
            var scale = r.fit_text_scale(w.label, w.w - ux(16), ts(1), w.big);
            if (scale === ts(1)) { r.draw_button(w); return; }
            var copy = {};
            for (var k in w) { copy[k] = w[k]; }
            copy.scale = scale;
            r.draw_button(copy);
        }
        layout.rows.forEach(function(row) {
            var w = widget_by_action(row.action);
            var ry = row.rect.y - offset;
            if (row.kind === 'choice') {
                var value = save.settings[row.setting];
                var valueLabel = RENDER_QUALITY_CYCLE[0].label;
                for (var ci = 0; ci < RENDER_QUALITY_CYCLE.length; ci++) {
                    if (RENDER_QUALITY_CYCLE[ci].value === value) {
                        valueLabel = RENDER_QUALITY_CYCLE[ci].label;
                        break;
                    }
                }
                var choiceAvail = Math.max(1, panel.w - ux(24));
                var labelScale = r.fit_text_scale(row.label, choiceAvail, ts(1), false);
                var valueScale = r.fit_text_scale(valueLabel, choiceAvail, ts(1), false);
                var labelH = r.text_line_height(labelScale, false);
                var valueH = r.text_line_height(valueScale, false);
                var choiceY = ry + Math.round((row.rect.h - labelH - valueH) / 2);
                r.draw_text_left(panel.x + ux(20), choiceY, row.label,
                    '#3a2f26', labelScale, false);
                r.draw_text_left(panel.x + ux(20), choiceY + labelH, valueLabel,
                    '#8a5a1a', valueScale, false);
                if (w && w.focused) { focus_ring(row.rect.x, ry, row.rect.w, row.rect.h); }
                return;
            }
            var on = !!save.settings[row.setting];
            // Checkbox and label centered in the row, even margins.
            var boxSize = ux(14);
            var boxY = ry + Math.round((row.rect.h - boxSize) / 2);
            r.draw_checkbox(panel.x + ux(20), boxY, on, boxSize);
            // Fit and wrap the row label into the row (v60 thermos finding:
            // « Minuteur désactivé » clipped off-canvas at 200x220@2 and
            // escaped the panel at 240x320@2 — fit_text_scale floors at
            // scale 1 with no wrap, and the standard offset can leave less
            // than one word of room on tiny panels). wrap_text chunks any
            // word still wider than the line, so glyphs are never clipped;
            // two lines always fit the row height.
            var labelX = ux(44), padR = ux(12);
            var avail = panel.w - labelX - padR;
            var rowScale = r.fit_text_scale(row.label, avail, ts(1), false);
            if (r.text_width(row.label, rowScale, false) > avail) {
                // Tiny panel: pull the label closer to the checkbox and
                // shrink the right pad before wrapping.
                labelX = ux(36); padR = ux(4);
                avail = panel.w - labelX - padR;
                rowScale = r.fit_text_scale(row.label, avail, ts(1), false);
            }
            var lines = wrap_text(row.label, avail, rowScale);
            var lineH = r.text_line_height(rowScale, false);
            var labelY = ry + Math.round((row.rect.h - lines.length * lineH) / 2);
            for (var li = 0; li < lines.length; li++) {
                r.draw_text_left(panel.x + labelX, labelY + li * lineH,
                    lines[li], '#3a2f26', rowScale, false);
            }
            if (w && w.focused) { focus_ring(row.rect.x, ry, row.rect.w, row.rect.h); }
        });
        // Links read as plain small-font labels left-aligned with the
        // checkboxes — always underlined so they read as links, with the
        // rows' focus ring. Buttons draw as buttons.
        ['rules', 'notes', 'reset'].forEach(function(a) {
            var w = widget_by_action(a);
            if (!w) { return; }
            if (!w.link) { draw_fitted_button(w); return; }
            var linkScale = r.fit_text_scale(w.label, panel.w - ux(20) - ux(12), ts(1), false);
            var linkLabelH = r.text_line_height(linkScale, false);
            var ly = w.y + Math.round((w.h - linkLabelH) / 2);
            var lx = panel.x + ux(20);
            r.draw_text_left(lx, ly, w.label, '#3a2f26', linkScale, false);
            ctx.fillStyle = '#3a2f26';
            ctx.fillRect(lx, ly + linkLabelH + ux(1),
                r.text_width(w.label, linkScale, false), Math.max(1, ux(1)));
            if (w.focused) { focus_ring(w.x, w.y, w.w, w.h); }
        });
        r.restore_scroll_clip(clipped);
        draw_current_scroll_fade(r, layout);

        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    return {
        draw_intro: draw_intro,
        draw_levels: draw_levels,
        draw_shop: draw_shop,
        draw_settings: draw_settings
    };
}
