/* ange-gardien-render-board.js — renderer module: redraw_board, the baked
   board layer (terrain autotiling, walls/bushes/carrots/mines/toggle/start,
   ground shadows, tall-sprite overflow strips). Rebuilt on set_map/sync and
   once per frame when mark_board_dirty was set by apply_events
   (ange-gardien-render-fx.js) — the flush happens in draw()
   (ange-gardien-render.js).
   Loaded after ange-gardien-render.js, in the same shared global scope.
   Loaded by the gjs tests (ange-gardien.test-render-fx.js drives the real
   redraw_board headless through a fake document — M12 slice 5 wiring test). */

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
            var topDy = dh > self.cell ? self.cell / 2 - dh - dy : -dh / 2 - dy;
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
        if (dh > self.cell) {
            c.drawImage(self.atlas, f.x, f.y, f.w, f.h, -dw / 2, self.cell / 2 - dh - dy, dw, dh);
        } else {
            c.drawImage(self.atlas, f.x, f.y, f.w, f.h, -dw / 2, -dh / 2 - dy, dw, dh);
        }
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
    for (var y = 0; y < m.h; y++) {
        for (var x = 0; x < m.w; x++) {
            var t = m.cells[y][x];
            var kind = autotile_kind(t);
            if (kind !== 'grass') {
                // cut/wall cells draw the grass layer UNDER their variant first, so
                // the 2px chamfered outer corners show grass (rounded bounds)
                cell_sprite(autotile_sprite_name('grass',
                    autotile_cell_mask(m.w, m.h, m.cells, x, y, 'grass')), x, y, 0);
                darken_cell(x, y);
            }
            cell_sprite(autotile_sprite_name(kind,
                autotile_cell_mask(m.w, m.h, m.cells, x, y)), x, y, 0);
            if (kind === 'grass') { darken_cell(x, y); }
            if (t === CELL_WALL_DOWN) { cell_sprite('wall-down', x, y); }
            else if (t === CELL_TOGGLE) {
                // M11b: while the throw FX plays on
                // this cell the baked sprite is SUPPRESSED — the FX frames
                // (old -> mid -> new) own the cell, so the old and new states
                // never composite through each other's transparent pixels.
                // The FX expiry re-marks the board dirty and the new state is
                // baked back (see play_fx's `cell` option, render-fx.js).
                if (!self.fx_active_at('fx_toggle_throw', x, y)) {
                    cell_sprite('toggle', x, y, 0, 0, self.toggleFlipped);
                }
            }
            else if (t === CELL_BUSH) {
                // M12 slice 3: a shaking bush is drawn HERE, in the row-major
                // bake, at its current integer shake offset. Drawing it
                // per-frame in draw() AFTER Toudou and every overflow strip
                // broke the row-major occlusion invariant (a bush above Toudou
                // covered him; vertically adjacent bushes reversed their
                // order). The bake keeps the canonical z-order and records the overflow strip with the
                // same offset, re-blitted after the entities like every other
                // tall sprite. update_fx_anims re-marks the board dirty
                // whenever the offset changes, so the bake stays current.
                var bfx = self.bush_fx_at(x, y);
                cell_sprite(bfx ? bfx.sprite : BUSH_SPRITES[bush_sprite_index(m.seed, x, y)],
                    x, y, 0, self.cell / 4, false, bfx ? bfx.dx : 0);
            }
            else if (t === CELL_MINE) { cell_sprite(self.armedMines[x + ',' + y] ? 'mine-armed' : 'mine', x, y); }
            else if (t === CELL_START) { cell_sprite('start', x, y); }
            else if (is_carrot_cell(t) && this.carrots[x + ',' + y]) { cell_sprite('carrot', x, y, 0, 0, carrot_flipped(m.seed, x, y)); }
            else if (t === CELL_VEGETABLE && this.vegetables[x + ',' + y]) {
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

