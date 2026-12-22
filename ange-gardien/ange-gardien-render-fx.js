/* ange-gardien-render-fx.js — renderer module: juice (floating texts, shake,
   katana/coin FX, world FX anims) and apply_events, the engine-events ->
   animation bridge. Board-affecting events call mark_board_dirty() instead of
   redraw_board() directly: draw() flushes at most ONE board rebuild per frame
   (ange-gardien-render.js), so a multi-event step costs a single rebuild.
   The particle system (burst / dust_puff / leaf_burst / splash / smoke_burst
   + the per-shape update/draw lifecycles) lives in its own module,
   ange-gardien-render-particles.js (thermos review 2026-12-21).
   Loaded after ange-gardien-render.js and ange-gardien-render-particles.js,
   in the same shared global scope. Not loaded by the gjs tests. */

/* ---------- juice ---------- */

// M12 slice 4 revision (owner request 2026-12-21): floating texts are 1x
// by default (was 2x).
Renderer.prototype.float_text = function(px, py, text, color, scale) {
    this.texts.push({ x: px, y: py, text: text, color: color || '#fff', scale: scale || 1, life: 0, max: 1000 });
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

/* ---------- M12 slice 3: bush hit — shake + ejected leaves ----------
   (owner request 2026-12-21) When Toudou bounces on a bush, the BUSH shakes
   and ejects leaves that flutter slowly down to the tile ground, rest
   there, then fade out. The shake is entity-clocked like the arrow one-shots
   (procedural offset, not ANIMS frames): while it plays, redraw_board draws
   the bush ITSELF at its row-major position with the current integer shake
   offset (bx.dx) and records the overflow strip with the same offset —
   thermos review 2026-12-21: the old per-frame pass in draw() composited the
   full sprite AFTER Toudou and every overflow strip, breaking the row-major
   occlusion invariant (a bush above Toudou covered him). Expiry re-marks the
   board dirty so the bush is baked back at rest — same hand-back as the
   toggle throw. Reduced motion: no shake, fewer leaves, no sway. */

var BUSH_SHAKE_MS = 350;

// Decaying horizontal shake offset (pure, unit-tested): ±3 px oscillation
// (~190 ms period) damping linearly to 0 over BUSH_SHAKE_MS.
function bush_shake_dx(tMs) {
    if (tMs >= BUSH_SHAKE_MS) { return 0; }
    return Math.round(3 * Math.sin(tMs / 30) * (1 - tMs / BUSH_SHAKE_MS));
}

// Start a shake on the bush cell (one per cell: re-hitting replaces).
// spriteName from BUSH_SPRITES[bush_sprite_index(map.seed, gx, gy)] — passed
// in so this module stays testable without the engine globals. Marks the
// board dirty IMMEDIATELY: the baked bush must show the shake from the very
// next flush (owner report 2026-12-21). `dx` is the current INTEGER shake
// offset — the bake (render-board.js) draws the bush at this offset and
// update_fx_anims re-marks the board dirty whenever it changes.
Renderer.prototype.bush_fx = function(gx, gy, spriteName) {
    this.bushFx = this.bushFx.filter(function(f) { return !(f.gx === gx && f.gy === gy); });
    this.bushFx.push({ gx: gx, gy: gy, sprite: spriteName, t: 0, dx: 0 });
    this.mark_board_dirty();
};

// The active shake on a grid cell, or null.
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
    // M12 slice 3: bush shakes age out and hand the cell back to the bake.
    // The shake is drawn BY the bake (row-major, render-board.js) at the
    // entry's integer offset — re-mark the board dirty whenever that offset
    // changes so the next flush redraws the bush at its current position
    // (thermos review 2026-12-21)
    for (var b = this.bushFx.length - 1; b >= 0; b--) {
        var bfx = this.bushFx[b];
        bfx.t += dt;
        if (bfx.t >= BUSH_SHAKE_MS) {
            this.bushFx.splice(b, 1);
            this.mark_board_dirty(); // the bush is baked back at rest
        } else {
            var ndx = bush_shake_dx(bfx.t);
            if (ndx !== bfx.dx) { bfx.dx = ndx; this.mark_board_dirty(); }
        }
    }
    // M12 slice 4: the plunge into the water ages after draw (splash at
    // impact, deferred poof reappear at the end)
    this.update_plunge(dt);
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
                this.float_text(cp.x, cp.y - this.cell * 0.6, 'Miam !', '#e07b1f');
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
                // the consumed katana (and any cut bushes) leave the bake,
                // even when the cut list is empty
                this.mark_board_dirty();
                // thermos review 2026-12-22: no "Coupé !" float or shake on an
                // EMPTY cut — the narrowed one-cell rule makes this common
                // (a katana landed on with no bush directly ahead). The audio
                // gates its cut sound on cut.length the same way (audio.js).
                if (ev.katana.cut.length > 0) { this.katana_fx(ev.x, ev.y); }
                // M11b: the slash arc frame anim plays at each cut cell,
                // replacing the green particle bursts
                for (var ki = 0; ki < ev.katana.cut.length; ki++) {
                    var kcut = ev.katana.cut[ki];
                    var kc = this.cell_px(kcut.x, kcut.y);
                    // Thermos review 2026-12-21: a CUT bush is GONE — cancel
                    // any shake still playing on its cell, otherwise the
                    // suppressed bake / shaking sprite ghosts a bush on a
                    // now-cleared cell (EMPTY, or CUT_GRASS for a bush that
                    // grew on cut grass) until the shake expires
                    this.bushFx = this.bushFx.filter(function(f) {
                        return !(f.gx === kcut.x && f.gy === kcut.y);
                    });
                    this.play_fx('fx_slash', kc.x, kc.y);
                    // M12 slice 3 revision (owner request 2026-12-21): a CUT
                    // bush ejects leaves too (same leaf_burst as the bounce;
                    // no shake — the bush is gone). Engine invariant:
                    // ev.katana.cut contains ONLY bush cells.
                    this.leaf_burst(kc.x, kc.y, kc.y + this.cell / 2);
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
                // M12: wall dust — a small puff at every flipping wall cell
                // (owner decision 2026-12-21: walls only). The engine has
                // already written the flip through to map.cells, so the wall
                // cells NOW (raised or lowered) are exactly the flipped set.
                // Guarded on this.map: the gjs render tests drive apply_events
                // without a map loaded.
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
            // (re)launch resets the engine's mine arming: resync the blink markers
            this.armedMines = {};
            this.toggleFlipped = false; // walls back to their pristine raised/lowered mix
            // drop the previous attempt's world FX (batch-boundary rule above)
            this.fxAnims = this.fxAnims.slice(fxMark);
            this.arrowFx = this.arrowFx.slice(arrowMark);
            // Thermos review 2026-12-21: the plunge, its deferred poof and the
            // bush shakes are ATTEMPT-scoped. The engine is already back in
            // 'placing' while a plunge plays out, so the player can relaunch
            // mid-jump — the old sequence must not survive into the new run
            // (it used to override the new Toudou position and inject a stale
            // poof at its expiry)
            this.plunge = null;
            this.pendingPoof = false;
            this.bushFx = [];
            this.toudouHidden = false;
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
            // thermos review 2026-12-21: bush shakes belong to the failed
            // attempt too — the engine restored the map's pristine cells, so
            // a lingering shake would suppress a restored bush's bake
            this.bushFx = [];
            this.mark_board_dirty();
            // M11: ALL poof effects (cloud, burst, text) play where Toudou was
            // last DRAWN — on a mid-glide STOP the engine's ev.x/ev.y is the
            // interpolation TARGET, not his visual position (thermos review
            // 2026-12-21). Falls back to the event cell when nothing was drawn.
            // M12 slice 4: while a plunge into the water is playing, the
            // reappear visuals are DEFERRED until it ends (update_plunge).
            var pp = this.cell_px(ev.x, ev.y);
            if (this.plunge) {
                this.pendingPoof = true;
            } else {
                var p0 = this.last_drawn_px(pp);
                this.poof_visual(p0.x, p0.y);
            }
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
            // M12 slice 3 (owner request 2026-12-21): the hit BUSH shakes and
            // ejects leaves that flutter slowly down to the tile ground, rest,
            // then fade out (replaces the old generic 4-particle burst at
            // Toudou's cell). Reduced motion: no shake, fewer leaves.
            if (ev.bush) {
                var shp = this.cell_px(ev.bush.x, ev.bush.y);
                if (!this.reduced) {
                    this.bush_fx(ev.bush.x, ev.bush.y,
                        BUSH_SPRITES[bush_sprite_index(this.map.seed, ev.bush.x, ev.bush.y)]);
                }
                this.leaf_burst(shp.x, shp.y, shp.y + this.cell / 2);
            }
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
            this.float_text(mp.x, mp.y - this.cell * 0.5, 'BOUM !', '#d84b3b');
            this.toudou_anim('toudou_dizzy');
            this.shake(450, 10);
        } else if (ev.kind === 'off_grid') {
            // M12 slice 4 (owner request 2026-12-21, revised same day):
            // EVERY edge jumps — water edges plunge with a splash at
            // impact, the south edge jumps down behind the HUD deck
            // (clipped at the deck top in draw()). The poof event of the
            // same batch defers its reappear visuals until the jump ends.
            this.start_plunge(ev.dir, ev.x, ev.y);
        } else if (ev.kind === 'wall' || ev.kind === 'loop') {
            this.toudou_anim('toudou_dizzy'); this.shake(300, 6);
        } else if (ev.kind === 'lost') {
            // Game over at 0 s. The normal path pairs this event with the failure
            // event (wall/mine/...) that already played its FX; a voluntary STOP
            // forfeit (engine stop_run at 0 s) emits it ALONE, with the cell
            // Toudou was on — give it the dizzy + poof burst then.
            // Thermos review 2026-12-21: a zero-clock off_grid batch is
            // [off_grid, lost] — NO poof event, so nothing would ever reappear
            // him once the plunge ends. Mark the plunge final: he stays sunk
            // (draw() skips Toudou) instead of resuming normal drawing from
            // the stale interpolation pair.
            if (this.plunge) { this.plunge.final = true; }
            if (ev.forfeit) {
                // same mid-glide rule as the poof event: the burst plays where
                // Toudou was last drawn, not at the engine's target cell
                var fp = this.cell_px(ev.x, ev.y);
                var f0 = this.last_drawn_px(fp);
                this.smoke_burst(f0.x, f0.y);
                this.toudou_anim('toudou_dizzy');
                this.shake(300, 6);
            }
        }
    }
};


/* ---------- M12 slice 4: plunge over the edge (owner request 2026-12-21,
   revised same day) — when Toudou walks over ANY edge he visibly jumps:
   over a WATER edge (top/left/right) he plunges into the water (hop arc,
   splash at impact, sink with a delayed fade); over the SOUTH edge he jumps
   down over the cliff and disappears BEHIND the HUD deck (draw() clips him
   at the deck top — no water there, so no splash). The poof event of the
   same engine batch DEFERS its reappear visuals (pendingPoof) until the
   sequence ends, then he poofs back at the start cell as usual. The plunge
   is entity-clocked (like the bush shake): started by the off_grid event,
   aged by update_plunge from update_fx_anims (after draw). */

var PLUNGE_HOP_MS = 200, PLUNGE_SINK_MS = 150, PLUNGE_BEAT_MS = 140;

// Plunge kinematics (pure, unit-tested). Phase 1 (hop): LINEAR glide from
// (x0,y0) to the impact point (ix,iy) — constant horizontal speed, no
// slow takeoff (owner report: the ease-in "slowed down") — plus a hop arc
// that rises then falls. Phase 2 (sink, water edges only): holds at the
// impact point, sinks 14 px; the fade is DELAYED (full alpha for the first
// 35% of the sink — the splash covers the impact — owner report: "fades
// too early"), then fades out. South edge: gone right after the hop (he is
// clipped behind the deck, no sink, no fade). Reduced motion: straight to
// the impact point, no arc.
function plunge_pos(pl, reduced) {
    var t = pl.t;
    if (t < PLUNGE_HOP_MS) {
        var u = reduced ? 1 : t / PLUNGE_HOP_MS;
        var arc = reduced ? 0 : Math.sin(Math.PI * u) * 10;
        return { x: pl.x0 + (pl.ix - pl.x0) * u,
            y: pl.y0 + (pl.iy - pl.y0) * u - arc, alpha: 1, gone: false };
    }
    if (pl.south) {
        return { x: pl.ix, y: pl.iy, alpha: 0, gone: true }; // behind the deck
    }
    if (t < PLUNGE_HOP_MS + PLUNGE_SINK_MS) {
        var s = (t - PLUNGE_HOP_MS) / PLUNGE_SINK_MS;
        var fade = s < 0.35 ? 1 : 1 - (s - 0.35) / 0.65; // delayed fade
        return { x: pl.ix, y: pl.iy + s * 14, alpha: fade, gone: false };
    }
    return { x: pl.ix, y: pl.iy, alpha: 0, gone: true };
}

// Start the jump over an edge. x0/y0 = his LAST DRAWN position (mid-glide
// rule, like the poof). Water edges: impact 36 px beyond the edge cell
// center — the geometric maximum without screen-border clipping (Toudou
// sprites are 24x24: at impact the sprite exactly touches the screen
// border; revised 2026-12-21, owner: "a bit further still"). South edge:
// target well past the deck top so he ends fully clipped behind the deck.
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
    // Thermos review 2026-12-21: under reduced motion plunge_pos jumps
    // straight to the impact point at t=0 — fire the splash WITH the impact
    // instead of PLUNGE_HOP_MS later (impact and feedback were visibly
    // desynchronized: Toudou at the impact point with no droplets for 200 ms)
    if (this.reduced && !south) {
        this.splash(this.plunge.ix, this.plunge.iy);
        this.plunge.splashed = true;
    }
    return true;
};

// Age the plunge (called from update_fx_anims, AFTER draw): fire the splash
// once when the hop phase ends; when the whole sequence is over, clear it
// and apply the deferred poof reappear at the start cell. A FINAL plunge
// (zero-clock [off_grid, lost] batch — no poof event will ever come) leaves
// Toudou hidden: he sank and the game is over.
Renderer.prototype.update_plunge = function(dt) {
    var pl = this.plunge;
    if (!pl) { return; }
    var wasAir = pl.t < PLUNGE_HOP_MS;
    pl.t += dt;
    if (wasAir && pl.t >= PLUNGE_HOP_MS && !pl.splashed) {
        pl.splashed = true;
        if (!pl.south) { this.splash(pl.ix, pl.iy); } // no water at the south edge
    }
    if (pl.t >= PLUNGE_HOP_MS + PLUNGE_SINK_MS + PLUNGE_BEAT_MS) {
        this.plunge = null;
        if (pl.final) {
            this.toudouHidden = true; // game over mid-plunge: he stays sunk
        } else if (this.pendingPoof) {
            this.pendingPoof = false;
            // thermos review 2026-12-22: the reappear rises with him — the
            // start cell center raised by TOUDOU_LIFT like any rest draw
            // (the raw cell center sat one lift below his drawn sprite)
            var sp = this.toudou_rest_px(this.cell_px(this.run.x, this.run.y));
            this.poof_visual(sp.x, sp.y);
        }
    }
};

// The poof reappear visuals (burst + text + reposition + cloud), factored
// out of the poof event handler so a plunge in progress can defer them
// until it ends — the engine has already reset the run either way.
Renderer.prototype.poof_visual = function(px, py) {
    this.smoke_burst(px, py);
    this.float_text(px, py - this.cell * 0.6, 'Poof !', '#8a8a99');
    this.toudouHidden = false; // the reappear ends any hidden state
    var sp = this.cell_px(this.run.x, this.run.y);
    this.toudou.fx = this.toudou.tx = sp.x;
    this.toudou.fy = this.toudou.ty = sp.y;
    this.toudou.angle = this.toudou.targetAngle = angle_for_dir(this.run.dir);
    this.toudou_anim('toudou_idle');
    this.toudou.landed = false;
    this.toudou.poof = { x: px, y: py, t: 0 };
};
