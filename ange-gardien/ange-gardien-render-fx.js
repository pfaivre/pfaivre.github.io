/* ange-gardien-render-fx.js — renderer module: juice (particles, floating
   texts, shake, katana/coin FX) and apply_events, the engine-events ->
   animation bridge. Board-affecting events call mark_board_dirty() instead of
   redraw_board() directly: draw() flushes at most ONE board rebuild per frame
   (ange-gardien-render.js), so a multi-event step costs a single rebuild.
   Loaded after ange-gardien-render.js, in the same shared global scope.
   Not loaded by the gjs tests. */

/* ---------- juice ---------- */

Renderer.prototype.burst = function(px, py, colors, n, speed, shape) {
    if (this.reduced) { n = Math.min(n, 4); }
    for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2;
        var v = (0.4 + Math.random() * 0.6) * speed;
        this.particles.push({
            x: px, y: py,
            vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.35,
            life: 0, max: 500 + Math.random() * 450,
            size: 4 + Math.random() * 7,
            color: colors[(Math.random() * colors.length) | 0],
            shape: shape || (Math.random() < 0.3 ? 'star' : 'circle'),
            grav: 0.00045
        });
    }
};

Renderer.prototype.float_text = function(px, py, text, color, scale) {
    this.texts.push({ x: px, y: py, text: text, color: color || '#fff', scale: scale || 2, life: 0, max: 1000 });
};

Renderer.prototype.shake = function(ms, mag) {
    if (this.reduced) { return; }
    this.shakeT = ms;
    this.shakeMag = mag;
};

/* ---------- world FX anims (M11b): data-driven one-shot effects ----------
   play_fx(animName, px, py) starts an ANIMS one-shot at a framebuffer
   position; update_fx_anims ages the list (called from frame(), AFTER draw —
   thermos review 2026-12-21: aging before draw pre-aged UI-created FX by a
   full dt before their first frame) and draw_fx_anims renders each entry's
   current frame centered on its position (called from draw(), in two passes
   around the Toudou block). Expiry derives from anim_duration — ONE timing
   source, like the Toudou one-shots. The z-layer comes from the ANIMS entry
   (`layer: 'under'` = ground plane, default 'over'), not from call-site
   options. play_fx REJECTS looping anims: looping entity anims (coin spin)
   and entity-clocked one-shots (arrow pop/shrink, the arrowFx list below)
   are drawn directly in draw() with their own clocks. */

Renderer.prototype.play_fx = function(name, px, py, opts) {
    var def = ANIMS[name];
    if (!def) { return; } // unknown anim: no-op, never a crash
    if (def.loop) { return; } // one-shots only — looping anims are entity-clocked
    opts = opts || {};
    this.fxAnims.push({ name: name, x: px, y: py, t: 0,
        flip: !!opts.flip,
        // grid cell when the FX suppresses a baked board sprite while it
        // plays (toggle throw) — expiry re-marks the board dirty so the
        // sprite is baked back; also the reset-invalidation bookkeeping
        cell: opts.cell || null,
        layer: def.layer || 'over' });
};

// Entity-clocked arrow one-shots (M11b, thermos review 2026-12-21): pop-in
// and shrink REPLACE the placed arrow's draw (same lift/bob/rotation) instead
// of compositing a second sprite over it. One FX per cell: starting a new
// arrow FX on a cell drops the previous one (remove-then-replace within one
// anim would otherwise double-draw).
Renderer.prototype.arrow_fx = function(gx, gy, animName, dir) {
    var def = ANIMS[animName];
    if (!def || def.loop) { return; }
    this.arrowFx = this.arrowFx.filter(function(f) { return !(f.gx === gx && f.gy === gy); });
    this.arrowFx.push({ gx: gx, gy: gy, anim: animName, dir: dir, t: 0 });
};

// The active arrow FX on a grid cell (optionally filtered by anim name).
Renderer.prototype.arrow_fx_at = function(gx, gy, animName) {
    for (var i = 0; i < this.arrowFx.length; i++) {
        var f = this.arrowFx[i];
        if (f.gx === gx && f.gy === gy && (!animName || f.anim === animName)) { return f; }
    }
    return null;
};

// The sprite a PLACED arrow at (gx, gy) draws this frame: the pop anim's
// current frame while a pop is active (replacement, not overlay), else the
// base arrow. Unit-tested headlessly; draw() uses it for every placed arrow.
Renderer.prototype.arrow_sprite_at = function(gx, gy) {
    var pop = this.arrow_fx_at(gx, gy, 'fx_arrow_pop');
    return pop ? anim_frame('fx_arrow_pop', null, pop.t, this.reduced) : 'arrow';
};

// Is a play_fx one-shot with a grid cell active at (gx, gy)? Used by
// redraw_board to suppress the baked toggle sprite while its throw plays.
Renderer.prototype.fx_active_at = function(name, gx, gy) {
    for (var i = 0; i < this.fxAnims.length; i++) {
        var fx = this.fxAnims[i];
        if (fx.name === name && fx.cell && fx.cell.x === gx && fx.cell.y === gy) { return true; }
    }
    return false;
};

Renderer.prototype.update_fx_anims = function(dt) {
    for (var i = this.fxAnims.length - 1; i >= 0; i--) {
        var fx = this.fxAnims[i];
        fx.t += dt;
        if (fx.t >= anim_duration(fx.name)) {
            this.fxAnims.splice(i, 1);
            // an FX that suppressed a baked board sprite hands the cell back:
            // re-bake so the restored sprite reappears (toggle throw)
            if (fx.cell) { this.mark_board_dirty(); }
        }
    }
    for (var j = this.arrowFx.length - 1; j >= 0; j--) {
        var afx = this.arrowFx[j];
        afx.t += dt;
        if (afx.t >= anim_duration(afx.anim)) { this.arrowFx.splice(j, 1); }
    }
};

// draw_fx_anims(under): under=true draws the ground-plane FX (carrot pop,
// toggle throw — they live on the ground like the coins/arrows/katanas, so
// Toudou stands OVER them); under=false draws the energy bursts (sparkle,
// veg burst, slash, boom, confetti) over him. The layer comes from the ANIMS
// entry. draw() calls both passes around the Toudou block.
Renderer.prototype.draw_fx_anims = function(under) {
    for (var i = 0; i < this.fxAnims.length; i++) {
        var fx = this.fxAnims[i];
        if ((fx.layer === 'under') !== !!under) { continue; }
        var frame = anim_frame(fx.name, null, fx.t, this.reduced);
        if (!frame) { continue; }
        var f = this.frames && this.frames[frame];
        var w = f ? f.w : this.cell, h = f ? f.h : this.cell;
        if (fx.flip) {
            // horizontal mirror around the FX center (carrot pop on a
            // carrot_flipped cell, toggle throw) — pixel-exact, same
            // technique as the board's cell_sprite flip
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

// Horizontal orientation of the carrot on a cell (engine global carrot_flipped,
// absent from the gjs test scope — guarded so apply_events stays drivable
// headlessly; tests can stub this method to exercise the flip path).
Renderer.prototype.carrot_flip_at = function(x, y) {
    return (this.map && typeof carrot_flipped === 'function')
        ? carrot_flipped(this.map.seed, x, y) : false;
};

// katana slash FX, called from apply_events when a katana cut lands
// (M11b: the slash arc frame anim plays at each cut cell — see the katana
// branch in apply_events; this keeps the text + shake at Toudou's cell)
Renderer.prototype.katana_fx = function(x, y) {
    var p = this.cell_px(x, y);
    this.float_text(p.x, p.y - this.cell * 0.6, 'Coupé !', '#3f7d46');
    this.shake(140, 3);
};

/* ---------- engine events -> animation ---------- */

Renderer.prototype.remove_coin = function(x, y) {
    for (var i = 0; i < this.coins.length; i++) {
        if (this.coins[i].x === x && this.coins[i].y === y) { this.coins.splice(i, 1); return true; }
    }
    return false;
};

// coin pickup FX (walked-on and A19 aimant coins share it)
Renderer.prototype.coin_fx = function(x, y, value) {
    var p = this.cell_px(x, y);
    // M11b: the sparkle frame anim replaces the particle burst
    this.play_fx('fx_sparkle', p.x, p.y);
    this.float_text(p.x, p.y - this.cell * 0.6, '+' + value, '#b8860b');
};

Renderer.prototype.apply_events = function(evs) {
    // Batch boundary for FX invalidation (thermos review 2026-12-21): a
    // poof/launch reset drops the world FX that PREDATE this batch — they
    // depict entities the engine just restored (a restored carrot next to its
    // old pop, a reset toggle keeping its throw orientation) — but keeps FX
    // emitted earlier in THIS batch (e.g. the mine_boom of a [mine_boom,
    // poof] batch)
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
            // M11: ONE animation decision per move, explicit priority — a
            // pickup (eat) overrides the turn tick when both land on the same
            // cell (thermos review: no incidental last-write-wins)
            var moveAnim = (ev.carrot || ev.vegetable) ? 'toudou_eat' : (ev.turn >= 0 ? 'toudou_turn' : null);
            if (moveAnim) { this.toudou_anim(moveAnim); }
            if (ev.carrot) {
                delete this.carrots[ev.x + ',' + ev.y];
                this.mark_board_dirty();
                var cp = this.cell_px(ev.x, ev.y);
                // M11b: frame-anim pop + sparkle replace the particle burst;
                // the pop mirrors on carrot_flipped cells (layer 'under' comes
                // from the ANIMS entry)
                this.play_fx('fx_carrot_pop', cp.x, cp.y, { flip: this.carrot_flip_at(ev.x, ev.y) });
                this.play_fx('fx_sparkle', cp.x, cp.y);
                this.float_text(cp.x, cp.y - this.cell * 0.6, 'Miam !', '#e07b1f', 3);
            }
            if (ev.coin) {
                this.remove_coin(ev.x, ev.y);
                this.mark_board_dirty(); // the baked ground shadow goes with the coin
                this.coin_fx(ev.x, ev.y, ev.coin_value);
            }
            if (ev.vegetable) {
                // A18: vegetable pickup — the golden burst frame anim replaces
                // the bigger sparkle particle burst
                delete this.vegetables[ev.x + ',' + ev.y];
                this.mark_board_dirty();
                var vp = this.cell_px(ev.x, ev.y);
                this.play_fx('fx_veg_burst', vp.x, vp.y);
                this.float_text(vp.x, vp.y - this.cell * 0.6, 'Légume !', '#8c6f4e');
            }
            if (ev.aimant_coins) {
                // A19 Aimant: magnet-collected coins fly off the board like walked-on ones
                for (var ac = 0; ac < ev.aimant_coins.length; ac++) {
                    this.remove_coin(ev.aimant_coins[ac].x, ev.aimant_coins[ac].y);
                    this.coin_fx(ev.aimant_coins[ac].x, ev.aimant_coins[ac].y,
                        ev.aimant_coins[ac].value);
                }
                this.mark_board_dirty(); // baked ground shadows go with the coins
            }
            if (ev.katana) {
                this.mark_board_dirty(); // cut bushes disappeared from the map
                this.katana_fx(ev.x, ev.y);
                // M11b: the slash arc frame anim plays at each cut cell,
                // replacing the green particle bursts
                for (var ki = 0; ki < ev.katana.cut.length; ki++) {
                    var kc = this.cell_px(ev.katana.cut[ki].x, ev.katana.cut[ki].y);
                    this.play_fx('fx_slash', kc.x, kc.y);
                }
                // (the "Coupé !" float is done by katana_fx above — not twice)
            }
            if (ev.mines_armed) {
                for (var mi = 0; mi < ev.mines_armed.length; mi++) {
                    this.armedMines[ev.mines_armed[mi].x + ',' + ev.mines_armed[mi].y] = true;
                    var ac = this.cell_px(ev.mines_armed[mi].x, ev.mines_armed[mi].y);
                    this.burst(ac.x, ac.y, ['#ff5a4e', '#ffd166'], 6, 0.12, 'star');
                }
                this.mark_board_dirty(); // armed mines switch to the mine-armed frame
            }
            if (ev.arrow_consumed !== undefined) {
                this.mark_board_dirty(); // the arrow disappeared from the board (A14)
                // M11b: consume-shrink anim at the arrow's cell, entity-clocked
                // (arrowFx) so it replaces the arrow's draw at its hovered
                // position instead of compositing at the cell center
                this.arrow_fx(ev.x, ev.y, 'fx_arrow_shrink', ev.arrow_consumed);
            }
            if (ev.toggle) {
                this.toggleFlipped = !this.toggleFlipped; // the switch shows its thrown state
                this.mark_board_dirty(); // all walls flipped raised <-> lowered (A17)
                var tp = this.cell_px(ev.x, ev.y);
                // M11b: the throw anim always starts at the old plate state
                // and ends at the new one (flip = !newState); the particle
                // burst is replaced by the throw anim (wall dust removed —
                // owner will replace it with particles later). The `cell`
                // makes redraw_board SUPPRESS the baked toggle sprite while
                // the throw plays (thermos review 2026-12-21): the FX frames
                // own the cell, so old and new states never composite through
                // each other's transparent pixels. Expiry re-marks the board
                // dirty and the new state is baked back.
                this.play_fx('fx_toggle_throw', tp.x, tp.y,
                    { flip: !this.toggleFlipped, cell: { x: ev.x, y: ev.y } });
                this.float_text(tp.x, tp.y - this.cell * 0.6, 'Murs basculés !', '#8c6f4e');
                this.shake(160, 3);
            }
        } else if (ev.kind === 'launch' || ev.kind === 'auto_launch') {
            // (re)launch resets the engine's mine arming: resync the blink markers
            this.armedMines = {};
            this.toggleFlipped = false; // walls back to their pristine raised/lowered mix
            // drop the previous attempt's world FX (batch-boundary rule above)
            this.fxAnims = this.fxAnims.slice(fxMark);
            this.arrowFx = this.arrowFx.slice(arrowMark);
            if (this.run) {
                for (var mk2 in this.run.mine_state) { this.armedMines[mk2] = true; }
            }
            this.mark_board_dirty(); // mines armed at launch show the mine-armed frame
            // M11: anticipation lean before the first hop; a fresh run also
            // clears any poof visual still playing and re-arms the win landing
            this.toudou_anim('toudou_anticipate');
            this.toudou.poof = null;
            this.toudou.landed = false;
            if (ev.kind === 'auto_launch') {
                var lp = this.cell_px(this.run.x, this.run.y);
                this.burst(lp.x, lp.y, ['#ffd166', '#9cc3f5', '#fff'], 10, 0.18);
                this.deck_flash = this.elapsed + 900; // M9: timer bar flashes at 0 (A15)
            }
        } else if (ev.kind === 'poof') {
            // stop-like restart: the engine has already restored the map's cells
            // (walls un-flipped, katana cuts undone) and the pickups — resync the
            // renderer's pickup lists and mine markers, then mark the board dirty
            // (rebuilt once in draw, with the other events of this frame)
            this.resync_pickups();
            this.armedMines = {};
            this.toggleFlipped = false; // the engine restored the map's pristine cells
            // drop the world FX that predate this batch: they depict entities
            // the engine just restored (thermos review 2026-12-21)
            this.fxAnims = this.fxAnims.slice(fxMark);
            this.arrowFx = this.arrowFx.slice(arrowMark);
            this.mark_board_dirty();
            // M11: ALL poof effects (cloud, burst, text) play where Toudou was
            // last DRAWN — on a mid-glide STOP the engine's ev.x/ev.y is the
            // interpolation TARGET, not his visual position (thermos review
            // 2026-12-21). Falls back to the event cell when nothing was drawn.
            var pp = this.cell_px(ev.x, ev.y);
            var p0 = this.last_drawn_px(pp);
            this.burst(p0.x, p0.y, ['#ffffff', '#eceef5', '#cfd0dd', '#f8f8fc'], 26, 0.15);
            this.float_text(p0.x, p0.y - this.cell * 0.6, 'Poof !', '#8a8a99');
            var sp = this.cell_px(this.run.x, this.run.y);
            this.toudou.fx = this.toudou.tx = sp.x;
            this.toudou.fy = this.toudou.ty = sp.y;
            this.toudou.angle = this.toudou.targetAngle = angle_for_dir(this.run.dir);
            this.toudou_anim('toudou_idle');
            this.toudou.landed = false;
            this.toudou.poof = { x: p0.x, y: p0.y, t: 0 };
        } else if (ev.kind === 'bounce') {
            this.toudou.targetAngle = angle_for_dir(this.run.dir);
            // M11: the demi-tour gets the same turn tick as an arrow turn
            this.toudou_anim('toudou_turn');
            var bp = this.cell_px(this.run.x, this.run.y);
            // The bounce step is NOT a move: collapse the interpolation pair
            // to the current cell. Otherwise draw() replays the PREVIOUS
            // move's fx->tx glide from its start on the fresh acc sweep —
            // Toudou teleports one cell back and re-slides forward instead of
            // bouncing in place (owner report 2026-12-20).
            this.toudou.fx = this.toudou.tx = bp.x;
            this.toudou.fy = this.toudou.ty = bp.y;
            this.burst(bp.x, bp.y, ['#8fd07a', '#6db85e', '#e8e0c8'], 4, 0.15);
        } else if (ev.kind === 'won') {
            // M11: the final carrot's move (same batch) just started the eat
            // one-shot — let it play out, then chain into the win celebration
            // via animThen instead of discarding it (thermos review 2026-12-20)
            if (this.toudou.anim === 'toudou_eat') {
                this.toudou.animThen = 'toudou_win';
            } else {
                this.toudou_anim('toudou_win');
            }
            this.toudou.landed = false; // re-arm the glide-end land one-shot
            var center = this.cell_px(ev.x, ev.y);
            // M11b: the confetti frame anim flashes over Toudou alongside the
            // kept particle burst (the win is the biggest moment)
            this.play_fx('fx_confetti', center.x, center.y);
            this.burst(center.x, center.y - this.cell, ['#ffd166', '#ff9fb8', '#9cc3f5', '#7ed491', '#c3a6ff'], 46, 0.34);
            this.shake(220, 4);
        } else if (ev.kind === 'mine' || ev.kind === 'mine_boom') {
            // explosion on the mine cell — M11b: the boom frame anim replaces
            // the particle burst
            var mp = this.cell_px(ev.mine.x, ev.mine.y);
            this.play_fx('fx_boom', mp.x, mp.y);
            this.float_text(mp.x, mp.y - this.cell * 0.5, 'BOUM !', '#d84b3b', 3);
            this.toudou_anim('toudou_dizzy');
            this.shake(450, 10);
        } else if (ev.kind === 'wall' || ev.kind === 'off_grid' || ev.kind === 'loop') {
            this.toudou_anim('toudou_dizzy'); this.shake(300, 6);
        } else if (ev.kind === 'lost') {
            // Game over at 0 s. The normal path pairs this event with the failure
            // event (wall/mine/...) that already played its FX; a voluntary STOP
            // forfeit (engine stop_run at 0 s) emits it ALONE, with the cell
            // Toudou was on — give it the dizzy + poof burst then.
            if (ev.forfeit) {
                // same mid-glide rule as the poof event: the burst plays where
                // Toudou was last drawn, not at the engine's target cell
                var fp = this.cell_px(ev.x, ev.y);
                var f0 = this.last_drawn_px(fp);
                this.burst(f0.x, f0.y, ['#ffffff', '#eceef5', '#cfd0dd', '#f8f8fc'], 26, 0.15);
                this.toudou_anim('toudou_dizzy');
                this.shake(300, 6);
            }
        }
    }
};

