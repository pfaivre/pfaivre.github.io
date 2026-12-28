import { Renderer, RENDER_W, RENDER_H, COIN_LIFT } from './renderer.mjs';
import { autotile_cell_mask, autotile_kind, autotile_sprite_name } from '../core/autotile.mjs';
import {
    bush_sprite_index, BUSH_SPRITES, is_bush_cell, is_carrot_cell,
    CELL_MINE, CELL_START, CELL_TOGGLE, CELL_VEGETABLE, CELL_WALL_DOWN
} from '../core/engine.mjs';


const SHADOW_LEN = 6;
const SHADOW_COLOR = 'rgba(25, 45, 18, 0.28)';

// The alternating-cell shading aid color: the current theme's (themes.mjs),
// the meadow literal by default. One policy point shared by the board bake
// and the guide preview (ui.mjs) so the two can never drift apart.
Renderer.prototype.cell_shade_color = function() {
    return (this.theme && this.theme.cellShade) || 'rgba(10,40,5,0.08)';
};

Renderer.prototype.shadow_band = function(name, flip) {
    if (!this._shadowBands) { this._shadowBands = {}; }
    // The band color follows the environment theme (themes.mjs); the cache
    // hit check below rebakes when the color changed (set_theme also clears
    // the cache outright).
    var color = (this.theme && this.theme.shadowBand) || SHADOW_COLOR;
    var key = name + (flip ? '|mirror' : '');
    var hit = this._shadowBands[key];
    if (hit && hit.len === SHADOW_LEN && hit.color === color) { return hit; }
    var f = this.frames && this.frames[name];
    if (!f || !this.atlas) { return null; }
    var rTop = f.t === undefined ? 0 : f.t;
    var rBot = f.b === undefined ? f.h - 1 : f.b;
    var spanH = rBot - rTop + 1;
    var bots = [], bMin = -1, x;
    if (typeof f.bot === 'string' && f.bot.length === f.w) {
        for (x = 0; x < f.w; x++) { bots.push(f.bot.charCodeAt(x) - 48); }
    } else {
        for (x = 0; x < f.w; x++) { bots.push(rBot); }
    }
    for (x = 0; x < f.w; x++) {
        if (bots[x] >= 0 && (bMin < 0 || bots[x] < bMin)) { bMin = bots[x]; }
    }
    if (bMin < 0) { return null; }
    if (!this._shadowSils) { this._shadowSils = {}; }
    var sil = this.tinted_frame(name, color, this._shadowSils, 0);
    if (!sil) { return null; }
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
        var sx = flip ? (f.w - 1 - x) : x;
        var bx = bots[sx];
        if (bx < 0) { continue; }
        var Hp = bx - rTop + 1;
        var Lp = Lps[sx];
        c.save();
        c.translate(x, bx - bMin);
        c.scale(1, -Lp / Hp);
        c.drawImage(sil, sx, rTop, 1, Hp, 0, -Hp, 1, Hp);
        c.restore();
    }
    var band = { cv: cv, top: bMin + 1, len: SHADOW_LEN, color: color };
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
    // The alternating-cell shading aid follows the environment theme.
    var cellShade = this.cell_shade_color();
    if (this.grassField) {
        c.drawImage(this.grassField, 0, 0, m.w * this.cell, m.h * this.cell,
            this.ox, this.oy, m.w * this.cell, m.h * this.cell);
    }
    this.overflowTops = [];
    var coinAt = {};
    for (var ci = 0; ci < this.coins.length; ci++) {
        coinAt[this.coins[ci].x + ',' + this.coins[ci].y] = true;
    }
    function ground_shadow(cx, cy, rx, ry) {
        self.ground_shadow(c, cx, cy, rx, ry);
    }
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
        if (rot) { c.rotate(rot * Math.PI / 180); }
        if (flip) { c.scale(-1, 1); }
        c.drawImage(self.atlas, f.x, f.y, f.w, f.h, -dw / 2,
            sprite_top_y(f, p.y, self.cell, dy) - p.y, dw, dh);
        c.restore();
    }
    function darken_cell(x, y) {
        if ((x + y) % 2 === 1) {
            c.fillStyle = cellShade;
            c.fillRect(self.ox + x * self.cell, self.oy + y * self.cell, self.cell, self.cell);
        }
    }
    function cell_object_at(x, y) {
        var t = m.cells[y][x];
        if (t === CELL_WALL_DOWN) {
            return { name: 'wall-down', lift: 0, flip: false, dxOff: 0, castsShadow: false };
        }
        if (t === CELL_TOGGLE) {
            if (self.fx_active_at('fx_toggle_throw', x, y)) { return null; }
            return { name: 'toggle', lift: 0, flip: self.toggleFlipped, dxOff: 0, castsShadow: true };
        }
        if (is_bush_cell(t)) {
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
            return { name: 'carrot', lift: 0, flip: self.carrot_flip_at(x, y), dxOff: 0, castsShadow: true };
        }
        return null;
    }
    var nextRowShadowOps = {};
    for (var y = 0; y < m.h; y++) {
        var rowShadowOps = nextRowShadowOps;
        nextRowShadowOps = {};
        for (var x = 0; x < m.w; x++) {
            var t = m.cells[y][x];
            var kind = autotile_kind(t);
            var obj = cell_object_at(x, y);
            cell_sprite(autotile_sprite_name('grass',
                autotile_cell_mask(m.w, m.h, m.cells, x, y, 'grass')), x, y, 0);
            darken_cell(x, y);
            var wallName = null;
            if (kind === 'wall') {
                wallName = autotile_sprite_name('wall',
                    autotile_cell_mask(m.w, m.h, m.cells, x, y));
            } else if (kind === 'cut') {
                cell_sprite(autotile_sprite_name('cut',
                    autotile_cell_mask(m.w, m.h, m.cells, x, y)), x, y, 0);
            }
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
                if (cf && self.atlas) {
                    var band = self.shadow_band(caster.name, caster.flip);
                    if (band) {
                        var cp = self.cell_px(x, y);
                        var bandTop = sprite_top_y(cf, cp.y, self.cell, caster.lift) + band.top;
                        var bandBot = bandTop + band.cv.height;
                        var cellBottom = cp.y + self.cell / 2;
                        var sdx = Math.round(cp.x + caster.dxOff - cf.w / 2);
                        if (bandTop < cellBottom) {
                            var ownH = Math.min(bandBot, cellBottom) - bandTop;
                            c.drawImage(band.cv, 0, 0, band.cv.width, ownH,
                                sdx, bandTop, band.cv.width, ownH);
                        }
                        if (bandBot > cellBottom && y + 1 < m.h) {
                            (nextRowShadowOps[x] || (nextRowShadowOps[x] = [])).push(
                                { img: band.cv, sy: cellBottom - bandTop,
                                  sh: bandBot - cellBottom, dx: sdx, dy: cellBottom });
                        }
                    }
                }
            }
            if (kind === 'wall') { cell_sprite(wallName, x, y, 0); }
            if (obj) { cell_sprite(obj.name, x, y, 0, obj.lift, obj.flip, obj.dxOff); }
            if (t === CELL_VEGETABLE && this.vegetables[x + ',' + y]) {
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
            if (coinAt[x + ',' + y]) {
                var cpp = self.cell_px(x, y);
                ground_shadow(cpp.x, cpp.y + 10 - COIN_LIFT, 6, 3);
            }
        }
    }
};


export { SHADOW_COLOR, SHADOW_LEN };
