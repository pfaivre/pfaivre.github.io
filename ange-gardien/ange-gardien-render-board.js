/* ange-gardien-render-board.js — renderer module: redraw_board, the baked
   board layer (terrain autotiling, walls/bushes/carrots/mines/toggle/start,
   ground shadows, M12 slice 6 map cast shadows, tall-sprite overflow strips).
   Rebuilt on set_map/sync and
   once per frame when mark_board_dirty was set by apply_events
   (ange-gardien-render-fx.js) — the flush happens in draw()
   (ange-gardien-render.js).
   Loaded after ange-gardien-render.js, in the same shared global scope.
   Loaded by the gjs tests (ange-gardien.test-render-fx.js drives the real
   redraw_board headless through a fake document — M12 slice 5 wiring test). */

// M12 slice 6 (SPEC §9.4): map cast shadows — tuning knobs. Subtle, to
// protect grid readability (the every-other-tile darkening is a counting
// aid; cut grass is already deliberately darker).
var SHADOW_LEN = 6;                            // px the shadow extends south of the contact line
var SHADOW_COLOR = 'rgba(25, 45, 18, 0.28)';   // the ground_shadow blob tone family

// M12 slice 6 (SPEC §9.4): the projected shadow band of a caster sprite —
// per-column, depth-aware projection. In this oblique view the art's lower
// border curve encodes ground depth — each border pixel sits at its own
// depth — so each COLUMN is anchored on its own lowest opaque row bots[x]
// (packed as the bot string by tools/px_pack.js from the .px sources): the
// column's strip starts exactly at the bottom edge of its border pixel (the
// band's top edge follows the lower border curve) and extends south
// proportionally to the column's height, QUANTIZED to whole pixels
// (Lp = max(1, round(SHADOW_LEN * Hp / spanH))) so every destination rect
// stays on the integer pixel grid (§8.4). The strip content is the column's
// silhouette rows [rTop..bots[x]] flipped (border row at the strip top).
// Mirrored bands derive geometry AND pixels from the same source column.
// Returns {cv, top} — cv the band canvas, top the frame-local y of band
// row 0 (bMin + 1, the bottom edge of the highest border pixel) — or null
// when the frame is missing/undecoded or fully transparent. Built lazily and
// cached per sprite name (+ mirror flag) on the renderer; a cache entry
// validates the tuning knobs, so changing SHADOW_LEN/SHADOW_COLOR rebuilds.
// Nearest-neighbor sampling on integer destination rects keeps the edges
// hard and pixel-crisp; no ctx.shadowBlur anywhere (MDN: far too expensive
// per frame).
Renderer.prototype.shadow_band = function(name, flip) {
    if (!this._shadowBands) { this._shadowBands = {}; }
    var key = name + (flip ? '|mirror' : '');
    var hit = this._shadowBands[key];
    if (hit && hit.len === SHADOW_LEN && hit.color === SHADOW_COLOR) { return hit; }
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return null; }
    var rTop = f.t === undefined ? 0 : f.t;
    var rBot = f.b === undefined ? f.h - 1 : f.b;
    var spanH = rBot - rTop + 1; // opaque row count (global)
    // per-column lowest opaque row (the lower border per column); fallback:
    // flat bottom at the global b (old/hand-written packs)
    var bots = [], bMin = -1, x;
    if (typeof f.bot === 'string' && f.bot.length === f.w) {
        for (x = 0; x < f.w; x++) { bots.push(f.bot.charCodeAt(x) - 48); }
    } else {
        for (x = 0; x < f.w; x++) { bots.push(rBot); }
    }
    for (x = 0; x < f.w; x++) {
        if (bots[x] >= 0 && (bMin < 0 || bots[x] < bMin)) { bMin = bots[x]; }
    }
    if (bMin < 0) { return null; } // fully transparent sprite -> no shadow
    // the tinted silhouette via the canonical helper, in a DEDICATED cache
    // with no entry eviction (the shared 32-entry policy would thrash on the
    // 47 wall variants); the helper's cache key already includes the color
    if (!this._shadowSils) { this._shadowSils = {}; }
    var sil = this.tinted_frame(name, SHADOW_COLOR, this._shadowSils, 0);
    if (!sil) { return null; }
    // per-column strip lengths, quantized to whole pixels; the band height is
    // the lowest strip bottom (for integer SHADOW_LEN the column at rBot gets
    // the full length, so this equals (rBot - bMin) + SHADOW_LEN)
    var Lps = [], bandH = 0;
    for (x = 0; x < f.w; x++) {
        if (bots[x] < 0) { Lps.push(0); continue; }
        var lp = Math.max(1, Math.round(SHADOW_LEN * (bots[x] - rTop + 1) / spanH));
        Lps.push(lp);
        if (bots[x] - bMin + lp > bandH) { bandH = bots[x] - bMin + lp; }
    }
    var cv = document.createElement('canvas');
    cv.width = f.w;
    cv.height = bandH;
    var c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    for (x = 0; x < f.w; x++) {
        var sx = flip ? (f.w - 1 - x) : x; // mirror: dest column x reads source column sx
        var bx = bots[sx];                 // geometry from the SAME source column
        if (bx < 0) { continue; } // transparent column
        var Hp = bx - rTop + 1;           // source rows [rTop..bx]
        var Lp = Lps[sx];
        // strip top at band row (bx - bMin) = directly under the column's
        // border pixel; source row bx lands at the strip top, rTop at the
        // strip bottom (vertical flip via the negative y scale)
        c.save();
        c.translate(x, bx - bMin);
        c.scale(1, -Lp / Hp);
        c.drawImage(sil, sx, rTop, 1, Hp, 0, -Hp, 1, Hp);
        c.restore();
    }
    var band = { cv: cv, top: bMin + 1, len: SHADOW_LEN, color: SHADOW_COLOR };
    this._shadowBands[key] = band;
    return band;
};

Renderer.prototype.redraw_board = function() {
    var m = this.map;
    if (!this.board) {
        this.board = document.createElement('canvas');
        this.board.width = RENDER_W;
        this.board.height = RENDER_H;
    }
    var c = this.board.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, RENDER_W, RENDER_H);
    var self = this;
    // M12 slice 5: procedural grass field — ONE flat blit under the whole board before
    // the row-major pass (the ground is the bottom of the z-stack, so this
    // preserves the occlusion order of everything drawn above it). The
    // autotile grass blobs now paint only their rims toward walls/cut over it.
    if (this.grassField) {
        c.drawImage(this.grassField, 0, 0, m.w * this.cell, m.h * this.cell,
            this.ox, this.oy, m.w * this.cell, m.h * this.cell);
    }
    this.overflowTops = [];
    // live coin lookup (this.coins, not map.coins — collected coins are gone)
    var coinAt = {};
    for (var ci = 0; ci < this.coins.length; ci++) {
        coinAt[this.coins[ci].x + ',' + this.coins[ci].y] = true;
    }
    // soft blurred ground shadow (radial gradient, squashed vertically) — baked
    // in this row-major pass so tall sprites one row below (bushes overflow
    // 12 px, walls 8 px) are drawn after and stay in front of it
    function ground_shadow(cx, cy, rx, ry) {
        c.save();
        c.translate(cx, cy);
        c.scale(1, ry / rx);
        var g = c.createRadialGradient(0, 0, 1, 0, 0, rx);
        g.addColorStop(0, 'rgba(25, 45, 18, 0.30)');
        g.addColorStop(0.6, 'rgba(25, 45, 18, 0.13)');
        g.addColorStop(1, 'rgba(25, 45, 18, 0)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(0, 0, rx, 0, Math.PI * 2);
        c.fill();
        c.restore();
    }
    // pixel sprite at native size, centered in the cell; tall sprites (dh > cell)
    // are bottom-anchored so they overflow into the tile above. Missing sprite ->
    // magenta placeholder, never a crash. Optional lift raises the sprite by that
    // many px (bushes: 1/4 cell, so they read as sitting back on the tile,
    // not on the bottom edge). Optional flip mirrors the
    // sprite horizontally around the cell center (carrots: per-cell orientation
    // from carrot_flipped; pixel-exact because the cell center is integer and
    // the sprite width is even). Optional dxOff shifts the sprite horizontally
    // (the M12 bush shake — baked here, row-major, so the canonical occlusion
    // order is preserved).
    // absolute y of a sprite frame's top row when drawn in a cell (tall
    // sprites are bottom-anchored, others centered) — shared by cell_sprite
    // and the shadow projection so both place frames identically
    function sprite_top_y(f, cpY, cell, lift) {
        return f.h > cell ? cpY + cell / 2 - f.h - lift : cpY - f.h / 2 - lift;
    }
    function cell_sprite(name, x, y, rot, lift, flip, dxOff) {
        var p = self.cell_px(x, y);
        var f = self.frames && self.frames[name];
        var dw = f ? f.w : self.cell;
        var dh = f ? f.h : self.cell;
        var dy = lift || 0;
        dxOff = dxOff || 0;
        if (!f || !self.atlas) {
            c.fillStyle = '#c0c';
            c.fillRect(Math.round(p.x - dw / 2) + dxOff, Math.round(p.y - dh / 2), dw, dh);
            return;
        }
        // record the top overflow strip (px rising above this cell's top edge)
        // for unrotated/unflipped sprites — draw() re-blits these strips after
        // the per-frame hovering entities (coins, arrows, katanas, vegetables)
        // and Toudou, so tall sprites one row below (bushes 12 px, walls 8 px)
        // occlude them pixel-precisely instead of via a crude rectangular clip
        if (!rot && !flip) {
            var topDy = sprite_top_y(f, p.y, self.cell, dy) - p.y;
            var over = Math.round(-self.cell / 2 - topDy);
            if (over > 0) {
                self.overflowTops.push({
                    sx: f.x, sy: f.y, sw: f.w, sh: over,
                    dx: Math.round(p.x - dw / 2) + dxOff, dy: Math.round(p.y + topDy)
                });
            }
        }
        c.save();
        c.translate(p.x + dxOff, p.y);
        if (rot) { c.rotate(rot * Math.PI / 180); } // only 90-degree multiples (pixel-exact)
        if (flip) { c.scale(-1, 1); }
        c.drawImage(self.atlas, f.x, f.y, f.w, f.h, -dw / 2,
            sprite_top_y(f, p.y, self.cell, dy) - p.y, dw, dh);
        c.restore();
    }
    // M8: terrain autotiling — every cell draws its tile-<kind>-blobNN variant
    // (kind from the cell value, 8-neighbour mask from the current cells grid,
    // so wall toggles and katana cuts are picked up when the board is rebuilt:
    // apply_events marks it dirty, draw() flushes one redraw_board per frame).
    // Wall variants are 32x40 tall sprites,
    // bottom-anchored like before; clusters merge because a wall only shows
    // its front/side shading where the neighbour is not a wall.
    // One single row-major pass for terrain + objects + items: tall sprites
    // overflow into the cell ABOVE, and lower rows are nearer the viewer, so a
    // wall one tile below a bush correctly draws OVER the bush (bushes above
    // a wall must read behind it).
    // M7: strict every-other-tile darkening (x+y odd) — a counting aid for the
    // player on the plain field; applied to the grass layer only, so adjacent
    // wall / cut cells keep identical brightness (seamless junctions)
    function darken_cell(x, y) {
        if ((x + y) % 2 === 1) {
            c.fillStyle = 'rgba(10,40,5,0.08)';
            c.fillRect(self.ox + x * self.cell, self.oy + y * self.cell, self.cell, self.cell);
        }
    }
    // M12 slice 6 (SPEC §9.4): map cast shadows. Every tall static casts a
    // shadow straight SOUTH (due-top light, zero lateral drift): each column
    // of the caster's silhouette is anchored on its own lowest opaque row, so
    // the band's top edge follows the lower border curve and each column's
    // strip extends south proportionally to its height (shadow_band above).
    // Baked in this same row-major pass: a caster's own-cell portion is
    // painted at its cell's shadow point, the portion past the cell's bottom
    // edge is CARRIED into the pass of the cell below (clipped to the board —
    // no shadow on the water margin or the HUD deck). The shadow point sits
    // AFTER the cell's ground layer (the grass blob, or the OPAQUE cut-soil
    // variant for cut cells) and BEFORE the cell's own sprites,
    // so row-major occlusion stays canonical; a raised-wall variant is drawn
    // over the shadows it receives. Zero drift => a receiving cell's top band
    // gets at most ONE caster's shadow (the cell directly north), so
    // translucent blits never compound and adjacent wall shadows tile
    // seamlessly. Toggle flips, katana cuts, mine arming and bush shakes
    // re-mark the board dirty, so the shadows follow in the same bake.
    //
    // One object selector for the whole bake: sprite presence, FX
    // suppression, flip, lift and shake offset are decided here, for both
    // the sprite and its shadow.
    // Returns null when the cell has no baked object (or the throw FX owns
    // it); castsShadow flags the shadow casters.
    function cell_object_at(x, y) {
        var t = m.cells[y][x];
        if (t === CELL_WALL_DOWN) {
            return { name: 'wall-down', lift: 0, flip: false, dxOff: 0, castsShadow: false };
        }
        if (t === CELL_TOGGLE) {
            // M11b: while the throw FX plays on this cell the baked sprite is
            // SUPPRESSED — the FX frames (old -> mid -> new) own the cell, so
            // the old and new states never composite through each other's
            // transparent pixels. No sprite => no shadow either.
            if (self.fx_active_at('fx_toggle_throw', x, y)) { return null; }
            return { name: 'toggle', lift: 0, flip: self.toggleFlipped, dxOff: 0, castsShadow: true };
        }
        if (t === CELL_BUSH) {
            // M12 slice 3: a shaking bush is drawn HERE, in the row-major
            // bake, at its current integer shake offset — drawing it per-frame
            // in draw() broke the row-major occlusion invariant. The descriptor
            // feeds both the sprite and its shadow (same dx), and
            // update_fx_anims re-marks the board dirty whenever the offset
            // changes, so the bake stays current.
            var bfx = self.bush_fx_at(x, y);
            return { name: bfx ? bfx.sprite : BUSH_SPRITES[bush_sprite_index(m.seed, x, y)],
                lift: self.cell / 4, flip: false, dxOff: bfx ? bfx.dx : 0, castsShadow: true };
        }
        if (t === CELL_MINE) {
            return { name: self.armedMines[x + ',' + y] ? 'mine-armed' : 'mine',
                lift: 0, flip: false, dxOff: 0, castsShadow: true };
        }
        if (t === CELL_START) {
            return { name: 'start', lift: 0, flip: false, dxOff: 0, castsShadow: true };
        }
        if (is_carrot_cell(t) && self.carrots[x + ',' + y]) {
            // a collected carrot is deleted from this.carrots and the board
            // re-bakes, so its shadow disappears with it — the pop FX plays
            // separately, per-frame. The per-cell flip mirrors the band like
            // the sprite (carrot_flip_at, render-fx.js).
            return { name: 'carrot', lift: 0, flip: self.carrot_flip_at(x, y), dxOff: 0, castsShadow: true };
        }
        return null; // plain grass/cut, coins, vegetable, placed items: no baked object
    }
    // shadow portions past a caster's bottom edge, carried into the next
    // row's pass: x -> [ {img, sy, sh, dx, dy} ]
    var nextRowShadowOps = {};
    for (var y = 0; y < m.h; y++) {
        var rowShadowOps = nextRowShadowOps;
        nextRowShadowOps = {};
        for (var x = 0; x < m.w; x++) {
            var t = m.cells[y][x];
            var kind = autotile_kind(t);
            var obj = cell_object_at(x, y);
            // ground layer under every cell: the field itself for grass
            // cells, the underlay showing through the 2px chamfered outer
            // corners for cut/wall cells (rounded bounds)
            cell_sprite(autotile_sprite_name('grass',
                autotile_cell_mask(m.w, m.h, m.cells, x, y, 'grass')), x, y, 0);
            darken_cell(x, y);
            var wallName = null;
            if (kind === 'wall') {
                wallName = autotile_sprite_name('wall',
                    autotile_cell_mask(m.w, m.h, m.cells, x, y));
            } else if (kind === 'cut') {
                // the cut soil is OPAQUE: variant first, shadows after
                cell_sprite(autotile_sprite_name('cut',
                    autotile_cell_mask(m.w, m.h, m.cells, x, y)), x, y, 0);
            }
            // ---- shadow point: received (carried from the north), then own ----
            var received = rowShadowOps[x];
            if (received) {
                for (var oi = 0; oi < received.length; oi++) {
                    var rop = received[oi];
                    c.drawImage(rop.img, 0, rop.sy, rop.img.width, rop.sh,
                        rop.dx, rop.dy, rop.img.width, rop.sh);
                }
            }
            var caster = kind === 'wall' ? { name: wallName, lift: 0, flip: false, dxOff: 0 }
                : (obj && obj.castsShadow ? obj : null);
            if (caster) {
                var cf = self.frames && self.frames[caster.name];
                if (cf && self.atlas) { // no atlas -> no shadows (placeholder world)
                    var band = self.shadow_band(caster.name, caster.flip);
                    if (band) {
                        var cp = self.cell_px(x, y);
                        // frame top exactly where cell_sprite draws it (shared
                        // sprite_top_y); the band's top edge follows the lower
                        // border curve from band.top (frame-local y of band
                        // row 0 = bottom edge of the highest border pixel)
                        var bandTop = sprite_top_y(cf, cp.y, self.cell, caster.lift) + band.top;
                        var bandBot = bandTop + band.cv.height;
                        var cellBottom = cp.y + self.cell / 2;
                        var sdx = Math.round(cp.x + caster.dxOff - cf.w / 2);
                        if (bandTop < cellBottom) {
                            // portion inside the caster's own cell
                            var ownH = Math.min(bandBot, cellBottom) - bandTop;
                            c.drawImage(band.cv, 0, 0, band.cv.width, ownH,
                                sdx, bandTop, band.cv.width, ownH);
                        }
                        if (bandBot > cellBottom && y + 1 < m.h) {
                            // portion past the bottom edge -> the cell below's pass
                            (nextRowShadowOps[x] || (nextRowShadowOps[x] = [])).push(
                                { img: band.cv, sy: cellBottom - bandTop,
                                  sh: bandBot - cellBottom, dx: sdx, dy: cellBottom });
                        }
                    }
                }
            }
            // ---- the cell's own sprites, over the shadows it receives ----
            if (kind === 'wall') { cell_sprite(wallName, x, y, 0); }
            if (obj) { cell_sprite(obj.name, x, y, 0, obj.lift, obj.flip, obj.dxOff); }
            if (t === CELL_VEGETABLE && this.vegetables[x + ',' + y]) {
                // A18: the Jackpotager vegetable — only its ground shadow is
                // baked here (row-major, so tall sprites one row below stay in
                // front of it); the vegetable itself floats per-frame in
                // draw() (bob + shape-fitting glow), occluded by the
                // overflow-strip re-blit like the other hovering entities
                var vsp = self.cell_px(x, y);
                ground_shadow(vsp.x, vsp.y + 10, 9, 4);
            }
            // player objects on top of the cell. Arrow and katana ground
            // shadows are BAKED here (row-major pass) so tall sprites one row
            // below — bushes overflow 12 px, walls 8 px into this cell's
            // bottom band — are drawn after and stay in front of the shadow.
            // The arrows and katanas themselves are drawn per-frame in draw()
            // (bob) and occluded by the overflow-strip re-blit there.
            if (this.run) {
                if (this.run.arrows[y][x] >= 0) {
                    var sp = self.cell_px(x, y);
                    ground_shadow(sp.x, sp.y + 10, 8, 4);
                }
                if (this.run.katanas[y][x]) {
                    var ksp = self.cell_px(x, y);
                    ground_shadow(ksp.x, ksp.y + 10, 8, 4);
                }
            }
            // coin ground shadows, same treatment (smaller — coins are 16 px),
            // at the same COIN_LIFT as the per-frame coin draw (render.js) so
            // the coin+shadow pair stays centered in the tile; the coins
            // themselves are drawn per-frame in draw() with the clip
            if (coinAt[x + ',' + y]) {
                var cpp = self.cell_px(x, y);
                ground_shadow(cpp.x, cpp.y + 10 - COIN_LIFT, 6, 3);
            }
        }
    }
};

