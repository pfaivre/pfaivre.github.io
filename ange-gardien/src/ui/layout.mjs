
const AGLayout = (function() {
    function ux(scale, n) { return Math.round(n * scale); }
    function rect(x, y, w, h) { return { x: x, y: y, w: w, h: h }; }
    function narrow(w, h, scale) { return w < 560 * scale && h > w; }
    // Uniform pixel scaling (phase 3): the height cap floors to a whole
    // number of UI pixels — guide/intro scales stay integer like the global
    // scale S itself (a fractional cap would reintroduce a second pixel grid).
    function guide_scale(h, scale) { return Math.min(scale, Math.max(1, Math.floor(h / 240))); }
    function clamp_offset(layout, offset) {
        return Math.max(0, Math.min(layout.maxScroll || 0, offset));
    }
    function rubber_band(raw, maxScroll, factor) {
        if (maxScroll <= 0) { return 0; }
        if (raw < 0) { return raw * factor; }
        if (raw > maxScroll) { return maxScroll + (raw - maxScroll) * factor; }
        return raw;
    }
    // Incremental rubber-band resistance for inertial motion: a step that
    // crosses an edge, or pushes further out while already past it, is damped
    // by the factor; steps back toward the content are unresisted. Unlike
    // applying rubber_band() to the absolute position, this stays continuous
    // when the motion starts from an already over-scrolled position (no
    // double-damping jump). A locked axis (max <= min) never moves.
    // Returns { value, resisted } so callers never infer edge contact from
    // float comparison.
    function resist_step(current, step, min, max, factor) {
        if (max <= min) { return { value: current, resisted: step !== 0 }; }
        var next = current + step;
        if (step > 0) {
            if (current >= max) { return { value: current + step * factor, resisted: true }; }
            if (next > max) { return { value: max + (next - max) * factor, resisted: true }; }
        } else if (step < 0) {
            if (current <= min) { return { value: current + step * factor, resisted: true }; }
            if (next < min) { return { value: min + (next - min) * factor, resisted: true }; }
        }
        return { value: next, resisted: false };
    }
    function scroll_metrics(layout, top, viewportH, contentH) {
        layout.viewportTop = top;
        layout.viewportH = Math.max(0, viewportH);
        layout.contentH = Math.max(0, contentH);
        layout.maxScroll = Math.max(0, layout.contentH - layout.viewportH);
        return layout;
    }
    function reveal(layout, offset, r) {
        var bottom = layout.viewportTop + layout.viewportH;
        if (r.y < layout.viewportTop) {
            offset -= layout.viewportTop - r.y;
        } else if (r.y + r.h > bottom) {
            offset += r.y + r.h - bottom;
        }
        return clamp_offset(layout, offset);
    }

    function game(w, h, scale) {
        var margin = ux(scale, 8), gap = ux(scale, 12), actionGap = ux(scale, 8);
        var singleTool = ux(scale, 36), singleGap = ux(scale, 4);
        var singleToolsW = 5 * singleTool + 4 * singleGap;
        var singleTimerW = ux(scale, 88), singleLaunchW = ux(scale, 88);
        var singleLevelsW = ux(scale, 72);
        var required = 2 * margin + singleToolsW + 2 * gap + singleTimerW +
            singleLaunchW + actionGap + singleLevelsW;
        var stacked = narrow(w, h, scale) || required > w;
        var tools = [], i;

        if (!stacked) {
            var singleBarH = Math.min(ux(scale, 48), Math.round(h * 0.22));
            // Height fit (short frames): the tool row overflows the frame
            // exactly when the tool is taller than the bar. Grow the bar to
            // the timer-label floor (ux(scale, 26) keeps the label inside
            // its bar at any scale), then shrink the tool size in whole
            // virtual pixels.
            if (singleBarH < singleTool) {
                singleBarH = Math.min(h, Math.max(singleBarH, ux(scale, 26) + ux(scale, 4)));
                singleTool = Math.max(scale, Math.floor((singleBarH - ux(scale, 4)) / scale) * scale);
                singleToolsW = 5 * singleTool + 4 * singleGap;
                required = 2 * margin + singleToolsW + 2 * gap + singleTimerW +
                    singleLaunchW + actionGap + singleLevelsW;
            }
            var singleBotY = h - singleBarH;
            var singleY = singleBotY + Math.round((singleBarH - singleTool) / 2);
            var extra = Math.max(0, w - required);
            for (i = 0; i < 5; i++) {
                tools.push(rect(margin + i * (singleTool + singleGap), singleY, singleTool, singleTool));
            }
            var singleToolsEnd = margin + singleToolsW;
            var extraBeforeTimer = Math.floor(extra / 2);
            var extraBeforeLaunch = extra - extraBeforeTimer;
            var singleTimerX = singleToolsEnd + gap + extraBeforeTimer;
            var singleLaunchX = singleTimerX + singleTimerW + gap + extraBeforeLaunch;
            var singleLevelsX = singleLaunchX + singleLaunchW + actionGap;
            var singleTimerBarH = Math.min(ux(scale, 18), singleTool);
            return {
                mode: 'single', barH: singleBarH, botY: singleBotY, toolSize: singleTool,
                tools: tools,
                timer: rect(singleTimerX, singleY, singleTimerW, singleTool),
                timerBar: rect(singleTimerX, singleBotY + Math.round((singleBarH - singleTimerBarH) / 2),
                    singleTimerW, singleTimerBarH),
                launch: rect(singleLaunchX, singleY, singleLaunchW, singleTool),
                levels: rect(singleLevelsX, singleY, singleLevelsW, singleTool),
                wild: { x: margin, y: Math.max(0, singleBotY - ux(scale, 24)) }
            };
        }

        var toolSize = ux(scale, 32), toolGap = ux(scale, 4);
        // Fit the five-tool row inside the frame at any width (the unified
        // integer scale can overflow small phones): shrink the tool size to
        // a whole number of virtual pixels.
        var toolsMaxW = Math.max(scale, w - 2 * margin);
        var fitTool = Math.floor((toolsMaxW - 4 * toolGap) / 5 / scale) * scale;
        if (fitTool >= scale && fitTool < toolSize) { toolSize = fitTool; }
        var topPad = ux(scale, 4), rowGap = ux(scale, 8), bottomPad = ux(scale, 8);
        var desiredBarH = topPad + 2 * toolSize + rowGap + bottomPad;
        var maxBarH = Math.round(h * (narrow(w, h, scale) ? 0.28 : 0.42));
        var barH = Math.max(2 * toolSize + ux(scale, 4), Math.min(desiredBarH, maxBarH));
        // Height fit (short frames): the clamped bar lets the action row
        // hang below the frame exactly when topPad + 2*toolSize + rowGap
        // exceeds barH. Only then shrink the tool size in whole virtual
        // pixels (compacting the pads first) until both rows fit on-canvas.
        // The tool size floors at ux(scale, 26) — the timer label still fits
        // its bar — and never exceeds the width fit; past the floor the bar
        // takes the height it needs, capped by the frame itself.
        if (topPad + 2 * toolSize + rowGap > barH) {
            var minTool = Math.min(Math.max(scale, ux(scale, 26)), toolSize);
            var fitH = Math.floor((maxBarH - topPad - rowGap - bottomPad) / 2 / scale) * scale;
            if (fitH < toolSize) { toolSize = Math.max(minTool, fitH); }
            if (topPad + 2 * toolSize + rowGap + bottomPad > maxBarH) {
                topPad = ux(scale, 2); rowGap = ux(scale, 4); bottomPad = ux(scale, 4);
                fitH = Math.floor((maxBarH - topPad - rowGap - bottomPad) / 2 / scale) * scale;
                if (fitH < toolSize) { toolSize = Math.max(minTool, fitH); }
            }
            desiredBarH = topPad + 2 * toolSize + rowGap + bottomPad;
            barH = Math.min(h, desiredBarH);
            if (topPad + 2 * toolSize + rowGap > barH) {
                // Absolute last resort: never exceed the frame itself.
                fitH = Math.floor((h - topPad - rowGap - bottomPad) / 2 / scale) * scale;
                toolSize = Math.max(scale, Math.min(toolSize, fitH));
                desiredBarH = topPad + 2 * toolSize + rowGap + bottomPad;
                barH = Math.min(h, desiredBarH);
            }
        }
        var botY = h - barH;
        var toolsW = 5 * toolSize + 4 * toolGap;
        var toolsX = Math.round((w - toolsW) / 2);
        var toolsY = botY + topPad;
        for (i = 0; i < 5; i++) {
            tools.push(rect(toolsX + i * (toolSize + toolGap), toolsY, toolSize, toolSize));
        }
        var actionY = toolsY + toolSize + rowGap;
        var actionGapStacked = ux(scale, 6);
        var available = Math.max(1, w - 2 * margin - 2 * actionGapStacked);
        var timerW = Math.round(available * 72 / 208);
        var launchW = Math.round(available * 72 / 208);
        var levelsW = Math.max(1, available - timerW - launchW);
        var timerX = margin;
        var launchX = timerX + timerW + actionGapStacked;
        var levelsX = launchX + launchW + actionGapStacked;
        var timerPad = ux(scale, 4);
        var timerBarH = Math.max(1, Math.min(ux(scale, 18), toolSize - 2 * timerPad));
        return {
            mode: 'stacked', barH: barH, botY: botY, toolSize: toolSize,
            tools: tools,
            timer: rect(timerX, actionY, timerW, toolSize),
            timerBar: rect(timerX + timerPad,
                actionY + Math.round((toolSize - timerBarH) / 2),
                Math.max(1, timerW - 2 * timerPad), timerBarH),
            launch: rect(launchX, actionY, launchW, toolSize),
            levels: rect(levelsX, actionY, levelsW, toolSize),
            wild: { x: margin, y: margin }
        };
    }

    function levels(w, h, scale, count) {
        var isNarrow = narrow(w, h, scale);
        var cols = isNarrow ? 2 : (w < ux(scale, 500) ? 3 : 6);
        var cellW = ux(scale, 76);
        var gapX = ux(scale, 12);
        // The unified integer scale can make the fixed cell size overflow
        // narrow frames (small phones at scale 2): shrink the cell width to
        // a whole number of virtual pixels, dropping a column when even the
        // minimum cell cannot fit — the grid always stays inside the frame.
        var marginX = ux(scale, 8);
        var maxGridW = Math.max(scale, w - 2 * marginX);
        while (cols > 1 && cols * cellW + (cols - 1) * gapX > maxGridW) {
            var fitW = Math.floor((maxGridW - (cols - 1) * gapX) / cols / scale) * scale;
            if (fitW >= scale && fitW < cellW) { cellW = fitW; }
            else { cols -= 1; cellW = ux(scale, 76); }
        }
        if (cols === 1 && cellW > maxGridW) {
            cellW = Math.max(scale, Math.floor(maxGridW / scale) * scale);
        }
        var gridW = cols * cellW + (cols - 1) * gapX;
        var gx0 = Math.round((w - gridW) / 2);
        // Height tiers (short frames): the forced touch scale can leave less
        // than one full cell row in the scroll viewport, which no scroll
        // position can reveal. Pick the first tier whose chrome still leaves
        // one full row visible; the drawing side (draw_levels) reads `tier`
        // to compact the header and cell content to match. Tier 0 is the
        // historical layout, byte-identical wherever it already fit.
        var bottomGap = ux(scale, 8);
        var tiers = [
            { tier: 0, headerH: isNarrow ? ux(scale, 68) : ux(scale, 60),
                navH: isNarrow ? ux(scale, 44) : ux(scale, 50),
                cellH: ux(scale, 56), gapY: ux(scale, 12), navBtnH: ux(scale, 32) },
            { tier: 1, headerH: isNarrow ? ux(scale, 32) : ux(scale, 26),
                navH: ux(scale, 36),
                cellH: ux(scale, 40), gapY: ux(scale, 8), navBtnH: ux(scale, 24) },
            { tier: 2, headerH: ux(scale, 24), navH: ux(scale, 28),
                cellH: ux(scale, 28), gapY: ux(scale, 4), navBtnH: ux(scale, 20) }
        ];
        var ti = 0;
        while (ti < tiers.length - 1 &&
            h - tiers[ti].headerH - tiers[ti].navH - bottomGap < tiers[ti].cellH) { ti++; }
        var T = tiers[ti];
        var headerH = T.headerH, navH = T.navH, cellH = T.cellH, gapY = T.gapY;
        var viewportH = h - headerH - navH - bottomGap;
        if (viewportH < cellH) {
            // Even the minimal tier cannot show one full row: shrink the
            // cell to the remaining height (whole virtual pixels) so a
            // scroll can still reveal a complete cell when the frame allows.
            var fitCell = Math.floor(Math.max(0, viewportH) / scale) * scale;
            cellH = Math.max(ux(scale, 12), Math.min(cellH, fitCell));
        }
        var rows = Math.ceil(count / cols);
        var contentH = rows * cellH + Math.max(0, rows - 1) * gapY;
        var cells = [], n;
        for (n = 0; n < count; n++) {
            var col = n % cols, row = Math.floor(n / cols);
            cells.push(rect(gx0 + col * (cellW + gapX), headerH + row * (cellH + gapY), cellW, cellH));
        }
        var settings, shop;
        if (isNarrow) {
            var nbW = Math.round((w - ux(scale, 24)) / 2);
            var navY = h - navH + ux(scale, 4);
            settings = rect(ux(scale, 8), navY, nbW, T.navBtnH);
            shop = rect(ux(scale, 8) + nbW + ux(scale, 8), navY, nbW, T.navBtnH);
        } else {
            var settingsW = ux(scale, 100), shopW = ux(scale, 104), navGap = ux(scale, 8);
            var nx = Math.round((w - settingsW - shopW - navGap) / 2);
            var wideY = h - navH;
            settings = rect(nx, wideY, settingsW, T.navBtnH);
            shop = rect(nx + settingsW + navGap, wideY, shopW, T.navBtnH);
        }
        return scroll_metrics({
            narrow: isNarrow, cols: cols, cells: cells, settings: settings, shop: shop,
            tier: T.tier
        }, headerH, h - headerH - navH - bottomGap, contentH);
    }

    function shop(w, h, scale, items, status, wrap, minLineH) {
        var isNarrow = narrow(w, h, scale);
        var compact = isNarrow || w < ux(scale, 560);
        var cardX = ux(scale, 8), cardW = w - 2 * cardX;
        var buttonW = ux(scale, 72), buttonH = ux(scale, 32);
        // minLineH is the real height of one text line (glyphs + shadow
        // offset); stacked lines must never overlap, whatever the font metrics.
        var lineH = Math.max(ux(scale, 10), minLineH || 0);
        var statusY = isNarrow ? ux(scale, 92) : ux(scale, 64);
        var statusLines = status ? wrap(status, Math.max(1, w - ux(scale, 32))) : [];
        var baseHeaderH = isNarrow ? ux(scale, 104) : ux(scale, 80);
        var headerH = baseHeaderH + Math.max(0, statusLines.length - 1) * lineH;
        var textX = cardX + ux(scale, 42);
        var textW = Math.max(1, cardW - ux(scale, 42) - (compact ? ux(scale, 16) : buttonW + ux(scale, 16)));
        var rows = [], y = headerH;
        items.forEach(function(item) {
            var lines = wrap(item.desc, textW);
            var nameY = ux(scale, 6), descY = Math.max(ux(scale, 17), nameY + (minLineH || 0));
            var textH = descY + Math.max(1, lines.length) * lineH;
            var rowH = compact ? Math.max(ux(scale, 72), textH + buttonH + ux(scale, 12))
                : Math.max(ux(scale, 56), textH + ux(scale, 8));
            var buttonY = compact ? rowH - buttonH - ux(scale, 6) : Math.round((rowH - buttonH) / 2);
            rows.push({
                item: item, y: y, h: rowH, lines: lines,
                textX: textX, textW: textW, nameY: nameY, descY: descY, lineH: lineH,
                iconX: cardX + ux(scale, 10), iconY: ux(scale, 8), iconSize: ux(scale, 24),
                buttonX: cardX + cardW - buttonW - ux(scale, 8), buttonY: buttonY,
                buttonW: buttonW, buttonH: buttonH
            });
            y += rowH;
        });
        var back = isNarrow
            ? rect(Math.round((w - ux(scale, 88)) / 2), ux(scale, 56), ux(scale, 88), ux(scale, 28))
            : rect(w - ux(scale, 96) - ux(scale, 8), ux(scale, 8), ux(scale, 88), ux(scale, 28));
        var statusRows = statusLines.map(function(text, i) {
            return { text: text, y: statusY + i * lineH };
        });
        return scroll_metrics({
            narrow: isNarrow, compact: compact, cardX: cardX, cardW: cardW,
            rows: rows, back: back, statusRows: statusRows
        }, headerH, h - headerH - ux(scale, 8), y - headerH);
    }

    function settings(w, h, scale) {
        // Responsive margins: the panel is capped at 360 virtual px and never
        // closer than 16 virtual px to the frame edges, so narrow screens get
        // a narrower panel instead of clipped content. ONE panel holds all
        // the content, stacked vertically: the two toggle rows, the Guide and
        // Notes de version links (full panel width), then the red-tinted
        // reset button as the LAST content element. Retour stays fixed at the
        // bottom, outside the scroll region.
        var margin = ux(scale, 16);
        var pw = Math.min(ux(scale, 360), w - 2 * margin);
        var px = Math.round((w - pw) / 2);
        var titleH = ux(scale, 56);
        var padY = ux(scale, 12), rowH = ux(scale, 24), gap = ux(scale, 6);
        // The four list items (toggles and links) sit tighter together than
        // the reset button, which keeps a larger gap as a separate action.
        // Rows hug their content (14px checkbox / label) so the checkboxes
        // read as one compact list instead of floating in tall rows.
        var itemGap = ux(scale, 2);
        var linkH = ux(scale, 24), resetH = ux(scale, 36);
        var panelY = titleH + ux(scale, 8);
        var y = panelY + padY;
        var soundY = y; y += rowH + itemGap;
        var musicY = y; y += rowH + itemGap;
        var rulesY = y; y += linkH + itemGap;
        var notesY = y; y += linkH + gap;
        var resetY = y;
        // The panel hugs its stacked content: the height derives from the
        // final cursor position, so it cannot drift from the row placement.
        var panel = rect(px, panelY, pw, resetY + resetH + padY - panelY);
        var rows = [
            { action: 'toggle_sound', label: 'Son', rect: rect(px, soundY, pw, rowH) },
            { action: 'toggle_music', label: 'Musique', rect: rect(px, musicY, pw, rowH) }
        ];
        var back = rect(Math.round((w - ux(scale, 120)) / 2), h - ux(scale, 60), ux(scale, 120), ux(scale, 36));
        return scroll_metrics({
            panel: panel, rows: rows,
            rules: rect(px, rulesY, pw, linkH),
            notes: rect(px, notesY, pw, linkH),
            // The reset button keeps side margins inside the panel instead
            // of touching its borders.
            reset: rect(px + ux(scale, 20), resetY, pw - 2 * ux(scale, 20), resetH),
            back: back
        }, titleH, back.y - ux(scale, 8) - titleH,
            panel.y + panel.h + ux(scale, 12) - titleH);
    }

    function guide(W, H, scale, spec, wrap, minLineH) {
        scale = guide_scale(H, scale);
        var lineH = Math.max(ux(scale, 11), minLineH || 0);
        // Uniform pixel scaling (phase 3): the preview scene snaps to whole
        // multiples of the UI pixel scale — box = worldW*m*scale x
        // worldH*m*scale for an integer m >= 1 — so scene pixels are whole UI
        // pixels like everything else (m = 1 shows the scene exactly like
        // in-game). When even m = 1 does not fit, the preview is omitted
        // rather than drawn off-grid. The scene's world-pixel size arrives
        // via spec.preview: guide-flow derives it from the page's scene and
        // the canonical CELL (guide.mjs owns the scene dims, renderer.mjs the
        // cell size), so this module carries no scene-size literals. A
        // malformed spec (no positive world size) degrades to no preview.
        var previewSpec = spec.preview && spec.preview.worldW > 0 && spec.preview.worldH > 0
            ? spec.preview : null;
        var sceneW = previewSpec ? previewSpec.worldW * scale : 0;
        var sceneH = previewSpec ? previewSpec.worldH * scale : 0;
        if (previewSpec && W >= 320 && H < 180) {
            var shortMargin = ux(scale, 4);
            var shortW = Math.min(ux(scale, 460), Math.max(1, W - 2 * shortMargin));
            var shortX = Math.round((W - shortW) / 2);
            var shortMaxH = Math.max(1, H - 2 * shortMargin);
            var shortPad = ux(scale, 4);
            var shortGap = ux(scale, 2);
            var shortTitleH = Math.max(ux(scale, 16), spec.titleLineH || 0);
            var shortSubtitleH = Math.max(lineH, spec.subtitleLineH || 0, ux(scale, 10));
            var shortTextH = Math.max(1, minLineH || lineH);
            var shortPageH = shortTextH;
            var shortButtonH = ux(scale, 20);
            var shortInnerW = Math.max(1, shortW - 2 * shortPad);
            var shortFixed = 2 * shortPad + shortTitleH + shortSubtitleH + shortPageH +
                shortButtonH + shortGap * 4;
            var shortAvailable = Math.max(0, shortMaxH - shortFixed);
            // Whole-scene multiples only: m >= 1 whenever one scene fits the
            // content band (the old 48*scale cap sat below one scene height,
            // forcing m = 0 always). When even m = 1 does not fit, the preview
            // is omitted AND its column is not reserved — the text takes the
            // full width instead of squeezing beside a blank column.
            var shortColW = Math.min(ux(scale, 140), Math.floor(shortInnerW * 0.42));
            var shortM = Math.min(Math.floor(shortColW / sceneW),
                Math.floor(shortAvailable / sceneH));
            if (shortM < 1) { shortM = 0; }
            var shortPreviewColW = shortM > 0 ? shortColW : 0;
            var shortColumnGap = shortM > 0 ? ux(scale, 8) : 0;
            var shortTextW = Math.max(1, shortInnerW - shortPreviewColW - shortColumnGap);
            var shortWrapped = wrap(spec.text || '', shortTextW);
            if (!shortWrapped.length) { shortWrapped = ['']; }
            var shortLines = shortWrapped.map(function(text) {
                return { text: text, h: shortTextH };
            });
            var shortTextHeight = shortLines.length * shortTextH;
            var shortPreviewH = sceneH * shortM;
            var shortContentH = Math.max(shortPreviewH, shortTextHeight);
            if (shortContentH <= shortAvailable) {
                var shortTotal = shortFixed + shortContentH;
                var shortY = Math.max(Math.round(shortMargin / 2),
                    Math.round((H - shortTotal) / 2));
                var shortCursor = shortY + shortPad;
                var shortTitleY = shortCursor;
                shortCursor += shortTitleH + shortGap;
                var shortSubtitleY = shortCursor;
                shortCursor += shortSubtitleH + shortGap;
                var shortContentY = shortCursor;
                var shortPreviewW = sceneW * shortM;
                var shortPreview = shortM > 0 ? rect(
                    shortX + shortPad + Math.floor((shortPreviewColW - shortPreviewW) / 2),
                    shortContentY + Math.floor((shortContentH - shortPreviewH) / 2),
                    shortPreviewW, shortPreviewH) : null;
                var shortTextX = shortX + shortPad + shortPreviewColW + shortColumnGap;
                var shortLineY = shortContentY;
                shortLines.forEach(function(line) {
                    line.y = shortLineY;
                    shortLineY += line.h;
                });
                var shortPageY = shortContentY + shortContentH + shortGap;
                var shortButtonsY = shortPageY + shortPageH + shortGap;
                var shortButtons = [];
                var shortCount = (spec.buttons || []).length;
                if (shortCount) {
                    var shortButtonGap = ux(scale, 10);
                    var shortButtonW = Math.max(1, Math.min(ux(scale, 150),
                        Math.floor((shortW - 2 * shortPad - shortButtonGap * (shortCount - 1)) / shortCount)));
                    var shortButtonsW = shortCount * shortButtonW +
                        (shortCount - 1) * shortButtonGap;
                    var shortButtonsX = shortX + Math.round((shortW - shortButtonsW) / 2);
                    for (var shortI = 0; shortI < shortCount; shortI++) {
                        shortButtons.push(rect(shortButtonsX + shortI * (shortButtonW + shortButtonGap),
                            shortButtonsY, shortButtonW, shortButtonH));
                    }
                }
                return {
                    x: shortX, y: shortY, w: shortW, h: shortTotal,
                    titleY: shortTitleY, subtitleY: shortSubtitleY,
                    preview: shortPreview, textX: shortTextX, textW: shortTextW,
                    headerW: shortInnerW, lines: shortLines, pageY: shortPageY,
                    buttons: shortButtons, lineH: shortTextH, sideBySide: true,
                    titleH: shortTitleH, subtitleH: shortSubtitleH
                };
            }
        }
        var margin = ux(scale, 10);
        var w = Math.min(ux(scale, 460), Math.max(1, W - 2 * margin));
        var x = Math.round((W - w) / 2);
        var maxH = Math.max(1, H - 2 * margin);
        var chosen = null;
        for (var si = 0; si < 3 && !chosen; si++) {
            var compact = si === 1, minimal = si === 2;
            var pad = ux(scale, minimal ? 4 : (compact ? 8 : 14));
            var gap = ux(scale, minimal ? 2 : (compact ? 4 : 8));
            var titleH = Math.max(ux(scale, minimal ? 16 : (compact ? 24 : 30)),
                spec.titleLineH || 0);
            var subtitleH = Math.max(lineH, spec.subtitleLineH || 0,
                ux(scale, minimal ? 10 : (compact ? 14 : 18)));
            var pageH = lineH;
            var buttonH = ux(scale, minimal ? 20 : (compact ? 26 : 32));
            // Scene-coherent preview cap: whole multiples only, at most one
            // scene (two would need twice the scene height). The old
            // compact/minimal caps (80/48) sat below one scene height,
            // forcing m = 0 in those tiers even when a whole scene fit —
            // previews vanished on screens that could show them.
            var maxPreview = ux(scale, 150);
            var textW = Math.max(1, w - 2 * pad);
            var wrapped = wrap(spec.text || '', textW);
            if (!wrapped.length) { wrapped = ['']; }
            var lines = wrapped.map(function(text) { return { text: text, h: lineH }; });
            var textH = lines.length * lineH;
            var gapCount = previewSpec ? 5 : 4;
            var fixed = 2 * pad + titleH + subtitleH + pageH + buttonH + gap * gapCount;
            var available = Math.max(0, maxH - fixed);
            var previewM = 0, previewH = 0;
            if (previewSpec) {
                var availH = Math.max(0, Math.min(maxPreview, available - textH));
                previewM = Math.min(Math.floor(textW / sceneW), Math.floor(availH / sceneH));
                if (previewM < 1) { previewM = 0; }
                previewH = sceneH * previewM;
            }
            var total = fixed + textH + previewH;
            var fits = total <= maxH && (!previewSpec || previewM >= 1);
            if (fits || si === 2) {
                chosen = { pad: pad, gap: gap, titleH: titleH, subtitleH: subtitleH,
                    pageH: pageH, buttonH: buttonH, textW: textW, lines: lines,
                    textH: textH, fixed: fixed, previewM: previewM, previewH: previewH,
                    total: total, previewRequested: !!previewSpec };
            }
        }
        // Glyph-safe degradation for the forced last tier: line boxes keep
        // their natural heights (never squeezed below the glyph metrics —
        // minLineH); when the text still overflows, lines are truncated from
        // the end. No preview reduction loop is needed: previewM >= 1 implies
        // total <= maxH by construction (the preview budget is carved out of
        // the same available height), so a chosen preview never overflows.
        var excess = chosen.total - maxH;
        while (excess > 0 && chosen.lines.length) {
            var dropped = chosen.lines.pop();
            chosen.textH -= dropped.h;
            excess -= dropped.h;
        }
        chosen.total = chosen.fixed + chosen.textH + chosen.previewH;
        var hasPreview = chosen.previewRequested && chosen.previewM > 0;
        var fixed = chosen.fixed - (chosen.previewRequested && !hasPreview ? chosen.gap : 0);
        var h = Math.min(maxH, fixed + chosen.textH + chosen.previewH);
        var y = Math.max(Math.round(margin / 2), Math.round((H - h) / 2));
        var cursor = y + chosen.pad;
        var titleY = cursor;
        cursor += chosen.titleH + chosen.gap;
        var subtitleY = cursor;
        cursor += chosen.subtitleH + chosen.gap;
        var preview = null;
        if (hasPreview) {
            var pw = sceneW * chosen.previewM, ph = sceneH * chosen.previewM;
            preview = rect(x + Math.round((w - pw) / 2), cursor, pw, ph);
            cursor += ph + chosen.gap;
        }
        chosen.lines.forEach(function(line) {
            line.y = cursor;
            cursor += line.h;
        });
        var pageY = cursor + chosen.gap;
        cursor = pageY + chosen.pageH + chosen.gap;
        var buttons = [];
        var count = (spec.buttons || []).length;
        if (count) {
            var buttonGap = ux(scale, 10);
            var bw = Math.max(1, Math.min(ux(scale, 150),
                Math.floor((w - 2 * chosen.pad - buttonGap * (count - 1)) / count)));
            var totalB = count * bw + (count - 1) * buttonGap;
            var bx = x + Math.round((w - totalB) / 2);
            for (var bi = 0; bi < count; bi++) {
                buttons.push(rect(bx + bi * (bw + buttonGap), cursor, bw, chosen.buttonH));
            }
        }
        return {
            x: x, y: y, w: w, h: h, titleY: titleY, subtitleY: subtitleY,
            preview: preview, textX: x + chosen.pad, textW: chosen.textW,
            lines: chosen.lines, pageY: pageY, buttons: buttons, lineH: lineH
        };
    }

    // Modal geometry: title lines, content lines and buttons fitted into the
    // viewport. Three metric sets are tried in order — standard, compact,
    // then tight for short screens. Content line boxes keep their natural
    // heights, which never go below the real glyph metrics: when even the
    // tight tier overflows, gaps drop to zero and EVERY line is kept — the
    // content scrolls inside the region between the header and the button
    // row (scroll metrics below) instead of being truncated. Text is never
    // squeezed into unreadable overlap, and the buttons always stay inside
    // the modal and reachable.
    // minLineH is the real height of one text line (glyphs + shadow offset).
    function modal(W, H, scale, spec, wrap, minLineH) {
        var minTextH = minLineH || 0;
        var titleLines = spec.title || [];
        var buttonCount = (spec.buttons || []).length;
        function metrics(tier) {
            if (tier === 2) {
                return {
                    titleLineH: ux(scale, 14), padTop: ux(scale, 4), padBot: ux(scale, 2),
                    gap: ux(scale, 1), textH: Math.max(ux(scale, 9), minTextH),
                    starsH: ux(scale, 20), starsSize: ux(scale, 16),
                    footerH: ux(scale, 36), buttonH: ux(scale, 20), buttonOff: ux(scale, 28),
                    margin: ux(scale, 8)
                };
            }
            return tier === 1 ? {
                titleLineH: ux(scale, 20), padTop: ux(scale, 6), padBot: ux(scale, 4),
                gap: ux(scale, 1), textH: Math.max(ux(scale, 11), minTextH),
                starsH: ux(scale, 30), starsSize: ux(scale, 26),
                footerH: ux(scale, 50), buttonH: ux(scale, 28), buttonOff: ux(scale, 40),
                margin: ux(scale, 16)
            } : {
                titleLineH: ux(scale, 22), padTop: ux(scale, 10), padBot: ux(scale, 6),
                gap: ux(scale, 2), textH: Math.max(ux(scale, 11), minTextH),
                starsH: ux(scale, 36), starsSize: ux(scale, 32),
                footerH: ux(scale, 60), buttonH: ux(scale, 32), buttonOff: ux(scale, 46),
                margin: ux(scale, 40)
            };
        }
        var chosen = null, si, M, mw, headerH, lines, total, modalH, maxH;
        // A line may carry gapBefore (virtual px): extra breathing room above
        // it — the release-notes modal uses it to separate version headers
        // from the previous version's notes.
        function lineGapBefore(ln) { return ux(scale, ln.gapBefore || 0); }
        function recompute(gap) {
            total = headerH + ux(scale, 2) + M.footerH;
            lines.forEach(function(ln) { total += lineGapBefore(ln) + ln.h + gap; });
            modalH = Math.min(total, maxH);
        }
        function build(tier) {
            M = metrics(tier);
            mw = Math.min(ux(scale, 380), W - ux(scale, 24));
            headerH = M.padTop + titleLines.length * M.titleLineH + M.padBot;
            lines = [];
            if (spec.stars) {
                lines.push({ stars: spec.stars, h: M.starsH, size: M.starsSize });
            }
            if (spec.text) {
                wrap(spec.text, Math.max(1, mw - ux(scale, 24))).forEach(function(ln) {
                    lines.push({ text: ln, color: '#3a2f26', scale: 1, h: M.textH });
                });
            }
            if (spec.extra) {
                // Extra lines wrap like the body text (same width), keeping
                // their own color and scale on every wrapped segment — the
                // release-notes modal relies on this for long note lines.
                // gapBefore applies to the first wrapped segment only.
                spec.extra.forEach(function(ln) {
                    var lnScale = ln.scale || 1;
                    // Measure at the scale the segment will be DRAWN at
                    // (mirrors ts: Math.max(1, Math.round(n * uiScale))) —
                    // a scaled line wrapped at scale 1 would overflow.
                    var absScale = Math.max(1, Math.round(lnScale * scale));
                    wrap(ln.text, Math.max(1, mw - ux(scale, 24)), absScale).forEach(function(segment, segIndex) {
                        lines.push({ text: segment, color: ln.color, scale: lnScale,
                            h: Math.round(M.textH * lnScale),
                            gapBefore: segIndex === 0 ? ln.gapBefore : 0 });
                    });
                });
            }
            maxH = H - M.margin;
            recompute(M.gap);
        }
        // Content fits when every line ends above the button row.
        function contentFits(gap) {
            var bottom = headerH, n = lines.length;
            lines.forEach(function(ln, i) {
                bottom += lineGapBefore(ln) + ln.h + (i < n - 1 ? gap : 0);
            });
            return bottom <= modalH - M.buttonOff;
        }
        for (si = 0; si < 3 && !chosen; si++) {
            build(si);
            if (contentFits(M.gap) && modalH >= headerH) {
                chosen = { M: M, mw: mw, headerH: headerH, lines: lines,
                    modalH: modalH, gap: M.gap };
            }
        }
        if (!chosen) {
            // No tier fits: degrade to the tight tier with zero gaps and keep
            // EVERY line — overflowing content scrolls inside the modal
            // (scroll metrics below) instead of being truncated away.
            build(2);
            recompute(0);
            chosen = { M: M, mw: mw, headerH: headerH, lines: lines,
                modalH: modalH, gap: 0 };
        }
        M = chosen.M;
        modalH = chosen.modalH;
        var x = Math.round((W - chosen.mw) / 2);
        var y = Math.max(Math.round(M.margin / 2), Math.round((H - modalH) / 2));
        var buttons = [], i;
        if (buttonCount) {
            // Buttons always stay inside the modal, even when the frame is
            // too short for the tier's nominal button metrics.
            var buttonH = Math.min(M.buttonH, modalH);
            var buttonOff = Math.max(buttonH, Math.min(M.buttonOff, modalH));
            var bw = Math.min(ux(scale, 150),
                Math.round((chosen.mw - ux(scale, 24)) / buttonCount) - ux(scale, 8));
            var gapB = ux(scale, 12);
            var totalB = buttonCount * bw + gapB * (buttonCount - 1);
            var x0 = Math.round((W - totalB) / 2);
            for (i = 0; i < buttonCount; i++) {
                buttons.push({ x: x0 + i * (bw + gapB), y: y + modalH - buttonOff,
                    w: bw, h: buttonH });
            }
        }
        var ly = y + chosen.headerH;
        var contentTop = ly;
        var contentBottom = ly;
        lines.forEach(function(ln) {
            ly += lineGapBefore(ln);
            ln.y = ly;
            ly += ln.h + chosen.gap;
            contentBottom = ln.y + ln.h;
        });
        // Scroll metrics: the content region runs from below the header down
        // to the button row (or the modal bottom when there are no buttons).
        // Content taller than the region scrolls; content that fits yields
        // maxScroll 0 and draws exactly as before. textX left-aligns the
        // content lines, matching the wrap width (12 virtual px insets).
        var buttonsTop = buttons.length ? buttons[0].y : y + modalH - ux(scale, 6);
        var contentViewportH = Math.max(0, buttonsTop - contentTop);
        var contentH = Math.max(0, contentBottom - contentTop);
        return {
            x: x, y: y, w: chosen.mw, h: modalH, headerH: chosen.headerH,
            titleY0: y + M.padTop, titleLineH: M.titleLineH,
            lines: lines, buttons: buttons,
            textX: x + ux(scale, 12),
            contentTop: contentTop,
            contentViewportH: contentViewportH,
            contentH: contentH,
            // A zero-height region (ultra-short frame: the button row sits
            // above the header) can neither scroll nor hit-test — report
            // maxScroll 0 so wheel, drag and keys stay inert instead of
            // scrolling an invisible offset.
            maxScroll: contentViewportH > 0 ? Math.max(0, contentH - contentViewportH) : 0
        };
    }

    // Hit test for a scrollable modal's content region, in frame coords:
    // the rectangle between the header and the button row, only while the
    // content actually overflows. Shared by the wheel and pointer paths so
    // the region policy lives in exactly one place.
    function modal_content_hit(m, fx, fy) {
        return !!(m && m.maxScroll > 0 &&
            fx >= m.x && fx < m.x + m.w &&
            fy >= m.contentTop && fy < m.contentTop + m.contentViewportH);
    }

    // Canonical orientation predicate: portrait means taller than wide.
    // (narrow() is a different notion — small AND portrait — used by the
    // list screens; the title screen only cares about orientation.)
    function portrait(w, h) { return h > w; }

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

    // The bottom-aligned Jouer slot (footerTop - gap - buttonH) when it
    // clears Toudou's ground line — the button then sits below him. null
    // when the slot would cross his band: the button must fit in the free
    // band above his halo instead. Shared by intro_button (its branch
    // condition) and intro_screen (the emblem scale reserves that band only
    // when the slot is unavailable), so the two can never disagree.
    function intro_bottom_slot(footerTop, groundY, scale) {
        var maxY = footerTop - ux(scale, 10) - ux(scale, 40);
        return maxY >= Math.round(groundY) + ux(scale, 10) ? maxY : null;
    }

    // Jouer button placement on the title screen. Hard invariants, in
    // priority order: (1) on-screen and clear of the footer text; (2) never
    // cover Toudou — his forbidden band runs from his halo top down to the
    // ground line; (3) clear of the title block, grazed only when 1 and 2
    // cannot all hold (a grazed title beats a covered character). groundY /
    // toudouTopY are viewport px (renderer.intro_ui_metrics); titleBottom /
    // footerTop are the raw block edges — the gaps are applied here, inside.
    function intro_button(w, h, scale, groundY, toudouTopY, titleBottom, footerTop) {
        var bw = ux(scale, 160), bh = ux(scale, 40);
        var gap = ux(scale, 10);
        var slotY = intro_bottom_slot(footerTop, groundY, scale);
        var y;
        if (slotY !== null) {
            y = slotY; // bottom-aligned just above the footer, below Toudou
        } else {
            // Above his halo instead: center in the free band when it fits.
            var maxY = footerTop - gap - bh;
            var lo = titleBottom + ux(scale, 8);
            var hi = Math.min(Math.round(toudouTopY) - gap - bh, maxY);
            if (hi >= lo) { y = Math.round((lo + hi) / 2); }
            else { y = Math.max(0, Math.min(lo, hi)); } // graze the title, never Toudou
        }
        y = Math.max(0, Math.min(y, h - bh));
        return rect(Math.round((w - bw) / 2), y, bw, bh);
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
        // button's height and gaps too — whenever a non-grazing button slot
        // exists at emblem scale >= 1, the layout takes it. The band keeps
        // the same ux(s, 10) clearance the button uses from the halo; the
        // scale floors at 1 (a viewport too short for even that is degenerate
        // for every element, and the button's graze fallback applies there).
        var emblem = measure.titleSprite;
        if (!emblem) { throw new Error('intro screen: measure.titleSprite is required'); }
        var desired = Math.max(1, Math.round(2 * s));
        var titleY = intro_title_y(s, isPortrait, metrics.skyBottomY);
        var bh = ux(s, 40);
        var bottomSlot = intro_bottom_slot(footerTop, metrics.groundY, s) !== null;
        var bandBottom;
        if (bottomSlot) {
            bandBottom = metrics.toudouTopY - gap - versionH;
        } else {
            var rawMaxY = footerTop - gap - bh;
            bandBottom = Math.min(metrics.toudouTopY - gap - bh, rawMaxY)
                - ux(s, 8) - versionH;
        }
        var bandFit = Math.max(1, Math.floor((bandBottom - titleY) / emblem.h));
        var titleScale = Math.min(desired,
            fit_sprite_scale(emblem.w, maxTextW, desired), bandFit);
        var titleW = emblem.w * titleScale, titleH = emblem.h * titleScale;
        var titleBottom = titleY + titleH;

        // The version line sits under the emblem; it extends the title block
        // downward, and the Jouer button takes the block bottom as its lower
        // bound, so it never covers the version line either.
        var version = null;
        var blockBottom = titleBottom;
        if (texts.version) {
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

    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

    // env() insets are VIEWPORT-relative, but the canvas may not start at the
    // viewport origin (the DOM header on large screens): subtract the canvas's
    // own offset so the insets can be applied canvas-relative. Without this,
    // a visible header double-counts the top inset (iPad standalone). Pure;
    // the renderer feeds it the getBoundingClientRect rect + viewport size.
    // Unknown viewport (Node tests) means "the canvas fills the viewport".
    function canvas_insets(insets, rect, viewportW, viewportH) {
        insets = insets || {};
        rect = rect || {};
        // No rect info at all (null/{}): no offset info either -> identity.
        var hasRect = typeof rect.width === 'number' || typeof rect.height === 'number' ||
            typeof rect.left === 'number' || typeof rect.top === 'number';
        if (!hasRect) {
            return { top: insets.top || 0, right: insets.right || 0,
                bottom: insets.bottom || 0, left: insets.left || 0 };
        }
        var left = Math.max(0, rect.left || 0);
        var top = Math.max(0, rect.top || 0);
        var right = typeof rect.right === 'number' ? rect.right : left + (rect.width || 0);
        var bottom = typeof rect.bottom === 'number' ? rect.bottom : top + (rect.height || 0);
        var vw = viewportW > 0 ? viewportW : right;
        var vh = viewportH > 0 ? viewportH : bottom;
        return {
            top: Math.max(0, (insets.top || 0) - top),
            left: Math.max(0, (insets.left || 0) - left),
            bottom: Math.max(0, (insets.bottom || 0) - Math.max(0, vh - bottom)),
            right: Math.max(0, (insets.right || 0) - Math.max(0, vw - right))
        };
    }

    // Product policy (SPEC §8): the BOTTOM safe-area inset is RECLAIMED — the
    // UI frame runs to the canvas bottom edge, so the HUD bar, menu content
    // and modals use the space the home indicator used to reserve. The top
    // and side insets are kept as read (status bar, notch, rounded corners).
    // Pure; Renderer.resize applies it AFTER read_insets so every insets
    // source — including test stubs — goes through the same policy. With the
    // bottom inset zeroed, inset_frame always yields a frame that reaches the
    // canvas bottom, so chrome_rects never emits a bottom strip.
    function reclaim_bottom(insets) {
        insets = insets || {};
        return { top: insets.top || 0, right: insets.right || 0,
            bottom: 0, left: insets.left || 0 };
    }

    // Canvas space <-> UI-frame space. Widgets, layouts and scroll viewports
    // live in frame space; pointer coords, the game world and the iris anchors
    // live in canvas space. One canonical pair instead of hand-rolled +/-origin
    // arithmetic at every call site.
    function to_frame(p, F) { return { x: p.x - F.x, y: p.y - F.y }; }
    function to_canvas(p, F) { return { x: p.x + F.x, y: p.y + F.y }; }

    function point_in_rect(p, r) {
        return p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
    }

    // Widget hit-test policy, pure and frame-space: disabled widgets are
    // skipped; widgets the caller flags as scrollable must also lie inside the
    // scroll viewport (given as {y, h} — the gate is vertical, as in the UI).
    // Returns the first hit widget or null. The caller wraps it with the
    // screen policy (which widgets are scrollable) and the action mapping.
    function pick_widget(list, fp, viewport, is_scrollable) {
        for (var i = 0; i < list.length; i++) {
            var w = list[i];
            if (w.disabled) { continue; }
            if (viewport && is_scrollable && is_scrollable(w) &&
                    (fp.y < viewport.y || fp.y >= viewport.y + viewport.h)) { continue; }
            if (point_in_rect(fp, w)) { return w; }
        }
        return null;
    }

    // The safe frame inside a w x h canvas once the insets are removed.
    // Pure (no DOM): the renderer derives ui_frame from it and tests pin it.
    // Insets are clamped so the frame always keeps at least 1px per axis.
    function inset_frame(w, h, insets) {
        insets = insets || {};
        var l = clamp(insets.left || 0, 0, Math.max(0, w - 1));
        var r = clamp(insets.right || 0, 0, Math.max(0, w - 1 - l));
        var t = clamp(insets.top || 0, 0, Math.max(0, h - 1));
        var b = clamp(insets.bottom || 0, 0, Math.max(0, h - 1 - t));
        return { x: l, y: t, w: Math.max(1, w - l - r), h: Math.max(1, h - t - b) };
    }

    // Full-bleed game chrome, in UI-frame coordinates (the UI draw runs
    // translated by the frame origin): the HUD bar paints from botY across the
    // whole canvas width, and the safe-area strips outside the frame (top and
    // sides — the bottom inset is reclaimed, so the frame reaches the canvas
    // bottom and there is no bottom strip) get the same translucent fill, so
    // the canvas covers the entire screen while every control stays inside
    // the frame. With zero insets this is exactly the single legacy bar rect.
    // Every rect is clamped to the canvas (translated by the frame origin) so
    // even a degenerate frame — insets >= canvas — cannot paint off-canvas or
    // with negative sizes. Pure so the geometry is pinned by tests.
    function chrome_rects(canvasW, canvasH, frame, botY, barH) {
        var F = frame || { x: 0, y: 0, w: canvasW, h: canvasH };
        var rects = [];
        function emit(x, y, w, h, role) {
            // Clamp in canvas space, then convert back to frame space so the
            // caller can fillRect directly under the frame translate.
            var cx = clamp(F.x + x, 0, canvasW);
            var cy = clamp(F.y + y, 0, canvasH);
            var cw = clamp(F.x + x + w, 0, canvasW) - cx;
            var ch = clamp(F.y + y + h, 0, canvasH) - cy;
            if (cw <= 0 || ch <= 0) { return; }
            rects.push({ x: cx - F.x, y: cy - F.y, w: cw, h: ch, role: role });
        }
        // 0 - F.x rather than -F.x: keeps +0 (not -0) when the inset is zero,
        // so rects compare and serialize cleanly.
        var ox = 0 - F.x, oy = 0 - F.y;
        emit(ox, botY, canvasW, barH, 'bar');
        if (F.y > 0) { emit(ox, oy, canvasW, F.y, 'top'); }
        if (F.x > 0) { emit(ox, 0, F.x, botY, 'left'); }
        if (F.x + F.w < canvasW) { emit(F.w, 0, canvasW - F.x - F.w, botY, 'right'); }
        return rects;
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
        narrow: narrow, portrait: portrait, guide_scale: guide_scale,
        game: game, levels: levels, shop: shop,
        settings: settings, guide: guide, modal: modal,
        modal_content_hit: modal_content_hit,
        intro_screen: intro_screen, intro_button: intro_button,
        intro_title_y: intro_title_y, intro_scale: intro_scale,
        intro_screen_frame: intro_screen_frame, fit_sprite_scale: fit_sprite_scale,
        intro_bottom_slot: intro_bottom_slot,
        clamp_offset: clamp_offset, reveal: reveal,
        rubber_band: rubber_band, resist_step: resist_step,
        clamp: clamp, canvas_insets: canvas_insets, reclaim_bottom: reclaim_bottom,
        to_frame: to_frame, to_canvas: to_canvas,
        point_in_rect: point_in_rect, pick_widget: pick_widget,
        inset_frame: inset_frame, chrome_rects: chrome_rects
    };
})();

export { AGLayout };
export default AGLayout;
