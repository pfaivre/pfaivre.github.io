import { Renderer, angle_for_dir, DECK_TOP_Y } from './renderer.mjs';
import { anim_frame, anim_duration, ANIMS } from './animations.mjs';
import { bush_sprite_index, BUSH_SPRITES, carrot_flipped, CELL_WALL, CELL_WALL_DOWN } from '../core/engine.mjs';



Renderer.prototype.float_text = function(px, py, text, color, scale) {
    this.texts.push({ x: px, y: py, text: text, color: color || '#fff', scale: scale || 1, life: 0, max: 1000 });
};

Renderer.prototype.shake = function(ms, mag) {
    if (this.reduced) { return; }
    this.shakeT = ms;
    this.shakeMag = mag;
};


Renderer.prototype.play_fx = function(name, px, py, opts) {
    var def = ANIMS[name];
    if (!def) { return; } // unknown anim: no-op, never a crash
    if (def.loop) { return; }
    opts = opts || {};
    this.fxAnims.push({ name: name, x: px, y: py, t: 0,
        flip: !!opts.flip,
        cell: opts.cell || null,
        layer: def.layer || 'over' });
};

Renderer.prototype.arrow_fx = function(gx, gy, animName, dir) {
    var def = ANIMS[animName];
    if (!def || def.loop) { return; }
    this.arrowFx = this.arrowFx.filter(function(f) { return !(f.gx === gx && f.gy === gy); });
    this.arrowFx.push({ gx: gx, gy: gy, anim: animName, dir: dir, t: 0 });
};

Renderer.prototype.arrow_fx_at = function(gx, gy, animName) {
    for (var i = 0; i < this.arrowFx.length; i++) {
        var f = this.arrowFx[i];
        if (f.gx === gx && f.gy === gy && (!animName || f.anim === animName)) { return f; }
    }
    return null;
};

Renderer.prototype.arrow_sprite_at = function(gx, gy) {
    var pop = this.arrow_fx_at(gx, gy, 'fx_arrow_pop');
    return pop ? anim_frame('fx_arrow_pop', null, pop.t, this.reduced) : 'arrow';
};

Renderer.prototype.fx_active_at = function(name, gx, gy) {
    for (var i = 0; i < this.fxAnims.length; i++) {
        var fx = this.fxAnims[i];
        if (fx.name === name && fx.cell && fx.cell.x === gx && fx.cell.y === gy) { return true; }
    }
    return false;
};


const BUSH_SHAKE_MS = 350;

export function bush_shake_dx(tMs) {
    if (tMs >= BUSH_SHAKE_MS) { return 0; }
    return Math.round(3 * Math.sin(tMs / 30) * (1 - tMs / BUSH_SHAKE_MS));
}

Renderer.prototype.bush_fx = function(gx, gy, spriteName) {
    this.bushFx = this.bushFx.filter(function(f) { return !(f.gx === gx && f.gy === gy); });
    this.bushFx.push({ gx: gx, gy: gy, sprite: spriteName, t: 0, dx: 0 });
    this.mark_board_dirty();
};

Renderer.prototype.bush_fx_at = function(gx, gy) {
    for (var i = 0; i < this.bushFx.length; i++) {
        var f = this.bushFx[i];
        if (f.gx === gx && f.gy === gy) { return f; }
    }
    return null;
};

Renderer.prototype.update_fx_anims = function(dt) {
    for (var i = this.fxAnims.length - 1; i >= 0; i--) {
        var fx = this.fxAnims[i];
        fx.t += dt;
        if (fx.t >= anim_duration(fx.name)) {
            this.fxAnims.splice(i, 1);
            if (fx.cell) { this.mark_board_dirty(); }
        }
    }
    for (var j = this.arrowFx.length - 1; j >= 0; j--) {
        var afx = this.arrowFx[j];
        afx.t += dt;
        if (afx.t >= anim_duration(afx.anim)) { this.arrowFx.splice(j, 1); }
    }
    for (var b = this.bushFx.length - 1; b >= 0; b--) {
        var bfx = this.bushFx[b];
        bfx.t += dt;
        if (bfx.t >= BUSH_SHAKE_MS) {
            this.bushFx.splice(b, 1);
            this.mark_board_dirty();
        } else {
            var ndx = bush_shake_dx(bfx.t);
            if (ndx !== bfx.dx) { bfx.dx = ndx; this.mark_board_dirty(); }
        }
    }
    this.update_plunge(dt);
};

Renderer.prototype.draw_fx_anims = function(under) {
    for (var i = 0; i < this.fxAnims.length; i++) {
        var fx = this.fxAnims[i];
        if ((fx.layer === 'under') !== !!under) { continue; }
        var frame = anim_frame(fx.name, null, fx.t, this.reduced);
        if (!frame) { continue; }
        var f = this.frames && this.frames[frame];
        var w = f ? f.w : this.cell, h = f ? f.h : this.cell;
        if (fx.flip) {
            var ctx = this.ctx;
            ctx.save();
            ctx.translate(Math.round(fx.x), Math.round(fx.y));
            ctx.scale(-1, 1);
            this.sprite(frame, -w / 2, -h / 2, w, h);
            ctx.restore();
        } else {
            this.sprite(frame, fx.x - w / 2, fx.y - h / 2, w, h);
        }
    }
};

Renderer.prototype.carrot_flip_at = function(x, y) {
    return (this.map && typeof carrot_flipped === 'function')
        ? carrot_flipped(this.map.seed, x, y) : false;
};

Renderer.prototype.katana_fx = function(x, y) {
    var p = this.cell_px(x, y);
    this.float_text(p.x, p.y - this.cell * 0.6, 'Coupé !', '#3f7d46');
    this.shake(140, 3);
};


Renderer.prototype.remove_coin = function(x, y) {
    for (var i = 0; i < this.coins.length; i++) {
        if (this.coins[i].x === x && this.coins[i].y === y) { this.coins.splice(i, 1); return true; }
    }
    return false;
};

Renderer.prototype.coin_fx = function(x, y, value) {
    var p = this.cell_px(x, y);
    this.play_fx('fx_sparkle', p.x, p.y);
    this.float_text(p.x, p.y - this.cell * 0.6, '+' + value, '#b8860b');
};

Renderer.prototype.apply_events = function(evs) {
    var fxMark = this.fxAnims.length, arrowMark = this.arrowFx.length;
    for (var i = 0; i < evs.length; i++) {
        var ev = evs[i];
        if (this.on_event) { this.on_event(ev.kind, ev); }
        if (ev.kind === 'move') {
            var from = { x: this.toudou.tx, y: this.toudou.ty };
            var to = this.cell_px(ev.x, ev.y);
            this.toudou.fx = from.x; this.toudou.fy = from.y;
            this.toudou.tx = to.x; this.toudou.ty = to.y;
            this.toudou.targetAngle = angle_for_dir(this.run.dir);
            var moveAnim = (ev.carrot || ev.vegetable) ? 'toudou_eat' : (ev.turn >= 0 ? 'toudou_turn' : null);
            if (moveAnim) { this.toudou_anim(moveAnim); }
            if (ev.carrot) {
                delete this.carrots[ev.x + ',' + ev.y];
                this.mark_board_dirty();
                var cp = this.cell_px(ev.x, ev.y);
                this.play_fx('fx_carrot_pop', cp.x, cp.y, { flip: this.carrot_flip_at(ev.x, ev.y) });
                this.play_fx('fx_sparkle', cp.x, cp.y);
                this.float_text(cp.x, cp.y - this.cell * 0.6, 'Miam !', '#e07b1f');
            }
            if (ev.coin) {
                this.remove_coin(ev.x, ev.y);
                this.mark_board_dirty();
                this.coin_fx(ev.x, ev.y, ev.coin_value);
            }
            if (ev.vegetable) {
                delete this.vegetables[ev.x + ',' + ev.y];
                this.mark_board_dirty();
                var vp = this.cell_px(ev.x, ev.y);
                this.play_fx('fx_veg_burst', vp.x, vp.y);
                this.float_text(vp.x, vp.y - this.cell * 0.6, 'Légume !', '#8c6f4e');
            }
            if (ev.aimant_coins) {
                for (var ac = 0; ac < ev.aimant_coins.length; ac++) {
                    this.remove_coin(ev.aimant_coins[ac].x, ev.aimant_coins[ac].y);
                    this.coin_fx(ev.aimant_coins[ac].x, ev.aimant_coins[ac].y,
                        ev.aimant_coins[ac].value);
                }
                this.mark_board_dirty();
            }
            if (ev.katana) {
                this.mark_board_dirty();
                if (ev.katana.cut.length > 0) { this.katana_fx(ev.x, ev.y); }
                for (var ki = 0; ki < ev.katana.cut.length; ki++) {
                    var kcut = ev.katana.cut[ki];
                    var kc = this.cell_px(kcut.x, kcut.y);
                    this.bushFx = this.bushFx.filter(function(f) {
                        return !(f.gx === kcut.x && f.gy === kcut.y);
                    });
                    this.play_fx('fx_slash', kc.x, kc.y);
                    this.leaf_burst(kc.x, kc.y, kc.y + this.cell / 2);
                }
            }
            if (ev.mines_armed) {
                for (var mi = 0; mi < ev.mines_armed.length; mi++) {
                    this.armedMines[ev.mines_armed[mi].x + ',' + ev.mines_armed[mi].y] = true;
                    var ac = this.cell_px(ev.mines_armed[mi].x, ev.mines_armed[mi].y);
                    this.burst(ac.x, ac.y, ['#ff5a4e', '#ffd166'], 6, 0.12, 'star');
                }
                this.mark_board_dirty();
            }
            if (ev.arrow_consumed !== undefined) {
                this.mark_board_dirty();
                this.arrow_fx(ev.x, ev.y, 'fx_arrow_shrink', ev.arrow_consumed);
            }
            if (ev.toggle) {
                this.toggleFlipped = !this.toggleFlipped;
                this.mark_board_dirty();
                var tp = this.cell_px(ev.x, ev.y);
                this.play_fx('fx_toggle_throw', tp.x, tp.y,
                    { flip: !this.toggleFlipped, cell: { x: ev.x, y: ev.y } });
                if (this.map) {
                    for (var wy = 0; wy < this.map.h; wy++) {
                        for (var wx = 0; wx < this.map.w; wx++) {
                            var wc = this.map.cells[wy][wx];
                            if (wc === CELL_WALL || wc === CELL_WALL_DOWN) {
                                var wp = this.cell_px(wx, wy);
                                this.dust_puff(wp.x, wp.y);
                            }
                        }
                    }
                }
                this.float_text(tp.x, tp.y - this.cell * 0.6, 'Murs basculés !', '#8c6f4e');
            }
        } else if (ev.kind === 'launch' || ev.kind === 'auto_launch') {
            this.armedMines = {};
            this.toggleFlipped = false;
            this.fxAnims = this.fxAnims.slice(fxMark);
            this.arrowFx = this.arrowFx.slice(arrowMark);
            this.plunge = null;
            // Drop leftover particles (splash droplets/ripples, poof smoke)
            // from the previous attempt so they cannot leak into the new run.
            this.particles = [];
            this.pendingPoof = false;
            this.bushFx = [];
            this.toudouHidden = false;
            if (this.run) {
                for (var mk2 in this.run.mine_state) { this.armedMines[mk2] = true; }
            }
            this.mark_board_dirty();
            this.toudou_anim('toudou_anticipate');
            this.toudou.poof = null;
            this.toudou.landed = false;
            if (ev.kind === 'auto_launch') {
                var lp = this.cell_px(this.run.x, this.run.y);
                this.burst(lp.x, lp.y, ['#ffd166', '#9cc3f5', '#fff'], 10, 0.18);
                this.deck_flash = this.elapsed + 900;
            }
        } else if (ev.kind === 'poof') {
            this.resync_pickups();
            this.armedMines = {};
            this.toggleFlipped = false;
            this.fxAnims = this.fxAnims.slice(fxMark);
            this.arrowFx = this.arrowFx.slice(arrowMark);
            this.bushFx = [];
            this.mark_board_dirty();
            var pp = this.cell_px(ev.x, ev.y);
            if (this.plunge) {
                this.pendingPoof = true;
            } else {
                var p0 = this.last_drawn_px(pp);
                this.poof_visual(p0.x, p0.y);
            }
        } else if (ev.kind === 'bounce') {
            this.toudou.targetAngle = angle_for_dir(this.run.dir);
            this.toudou_anim('toudou_turn');
            var bp = this.cell_px(this.run.x, this.run.y);
            this.toudou.fx = this.toudou.tx = bp.x;
            this.toudou.fy = this.toudou.ty = bp.y;
            if (ev.bush) {
                var shp = this.cell_px(ev.bush.x, ev.bush.y);
                if (!this.reduced) {
                    this.bush_fx(ev.bush.x, ev.bush.y,
                        BUSH_SPRITES[bush_sprite_index(this.map.seed, ev.bush.x, ev.bush.y)]);
                }
                this.leaf_burst(shp.x, shp.y, shp.y + this.cell / 2);
            }
        } else if (ev.kind === 'won') {
            if (this.toudou.anim === 'toudou_eat') {
                this.toudou.animThen = 'toudou_win';
            } else {
                this.toudou_anim('toudou_win');
            }
            this.toudou.landed = false;
            var center = this.cell_px(ev.x, ev.y);
            this.play_fx('fx_confetti', center.x, center.y);
            this.confetti_burst(center.x, center.y - this.cell / 2, center.y + this.cell / 2);
            this.shake(220, 4);
        } else if (ev.kind === 'mine' || ev.kind === 'mine_boom') {
            var mp = this.cell_px(ev.mine.x, ev.mine.y);
            this.play_fx('fx_boom', mp.x, mp.y);
            this.float_text(mp.x, mp.y - this.cell * 0.5, 'BOUM !', '#d84b3b');
            this.toudou_anim('toudou_dizzy');
            this.shake(450, 10);
        } else if (ev.kind === 'off_grid') {
            this.start_plunge(ev.dir, ev.x, ev.y);
        } else if (ev.kind === 'wall' || ev.kind === 'loop') {
            this.toudou_anim('toudou_dizzy'); this.shake(300, 6);
        } else if (ev.kind === 'lost') {
            if (this.plunge) { this.plunge.final = true; }
            if (ev.forfeit) {
                var fp = this.cell_px(ev.x, ev.y);
                var f0 = this.last_drawn_px(fp);
                this.smoke_burst(f0.x, f0.y);
                this.toudou_anim('toudou_dizzy');
                this.shake(300, 6);
            }
        }
    }
};



const PLUNGE_HOP_MS = 200, PLUNGE_SINK_MS = 150, PLUNGE_BEAT_MS = 140;

export function plunge_pos(pl, reduced) {
    var t = pl.t;
    if (t < PLUNGE_HOP_MS) {
        var u = reduced ? 1 : t / PLUNGE_HOP_MS;
        var arc = reduced ? 0 : Math.sin(Math.PI * u) * 10;
        return { x: pl.x0 + (pl.ix - pl.x0) * u,
            y: pl.y0 + (pl.iy - pl.y0) * u - arc, alpha: 1, gone: false };
    }
    if (pl.south) {
        return { x: pl.ix, y: pl.iy, alpha: 0, gone: true };
    }
    if (t < PLUNGE_HOP_MS + PLUNGE_SINK_MS) {
        var s = (t - PLUNGE_HOP_MS) / PLUNGE_SINK_MS;
        var fade = s < 0.35 ? 1 : 1 - (s - 0.35) / 0.65;
        return { x: pl.ix, y: pl.iy + s * 14, alpha: fade, gone: false };
    }
    return { x: pl.ix, y: pl.iy, alpha: 0, gone: true };
}

Renderer.prototype.start_plunge = function(dir, gx, gy) {
    var c = this.cell_px(gx, gy);
    var p0 = this.last_drawn_px(c);
    var dxs = [0, 1, 0, -1], dys = [-1, 0, 1, 0];
    var south = dir === 2;
    this.plunge = {
        dir: dir, t: 0, splashed: false, south: south,
        x0: p0.x, y0: p0.y,
        ix: c.x + dxs[dir] * (south ? 0 : 36),
        iy: c.y + dys[dir] * (south ? 64 : 36)
    };
    this.toudou.poof = null;
    if (this.reduced) {
        this.splash(this.plunge.ix, south ? DECK_TOP_Y : this.plunge.iy);
        this.plunge.splashed = true;
    }
    return true;
};

Renderer.prototype.update_plunge = function(dt) {
    var pl = this.plunge;
    if (!pl) { return; }
    var wasAir = pl.t < PLUNGE_HOP_MS;
    pl.t += dt;
    if (wasAir && pl.t >= PLUNGE_HOP_MS && !pl.splashed) {
        pl.splashed = true;
        this.splash(pl.ix, pl.south ? DECK_TOP_Y : pl.iy);
    }
    if (pl.t >= PLUNGE_HOP_MS + PLUNGE_SINK_MS + PLUNGE_BEAT_MS) {
        this.plunge = null;
        if (pl.final) {
            this.toudouHidden = true;
        } else if (this.pendingPoof) {
            this.pendingPoof = false;
            var sp = this.toudou_rest_px(this.cell_px(this.run.x, this.run.y));
            this.poof_visual(sp.x, sp.y);
        }
    }
};

Renderer.prototype.poof_visual = function(px, py) {
    this.smoke_burst(px, py);
    this.float_text(px, py - this.cell * 0.6, 'Poof !', '#8a8a99');
    this.toudouHidden = false;
    var sp = this.cell_px(this.run.x, this.run.y);
    this.toudou.fx = this.toudou.tx = sp.x;
    this.toudou.fy = this.toudou.ty = sp.y;
    this.toudou.angle = this.toudou.targetAngle = angle_for_dir(this.run.dir);
    this.toudou_anim('toudou_idle');
    this.toudou.landed = false;
    this.toudou.poof = { x: px, y: py, t: 0 };
};

export { BUSH_SHAKE_MS, PLUNGE_HOP_MS };
