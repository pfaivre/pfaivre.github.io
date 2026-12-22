/* ange-gardien-render-toudou.js — Toudou's dedicated render module (thermos
   review 2026-12-22 decomposition: render.js crossed the 1k-line mark).
   Extracted VERBATIM from ange-gardien-render.js: the M12 slice 7/7b ground
   shadow knobs + TOUDOU_LIFT, angle_for_dir (his facing), the M11 ANIMS
   animator state machine (toudou_anim / toudou_dir_name / toudou_rest_px /
   last_drawn_px / update_toudou_anim / check_toudou_landing) and the
   per-frame drawing (draw_toudou: glide interpolation, hop arc, win pulse,
   ground shadow blob, sprite, halo, plunge override). Loaded AFTER
   ange-gardien-render.js in the same shared global scope (it extends
   Renderer.prototype at load), then any sibling order. Pure presentation,
   like render.js. Not loaded by the gjs tests directly — they get it through
   their render source lists. */

// M12 slice 7: Toudou's ground shadow — tuning knobs. Subtle, like the §9.4
// cast shadows: a soft contact blob under his feet (the shared ground_shadow
// tone family) that stays on the ground while he hops and shrinks + fades
// with height.
var TOUDOU_SHADOW_RX = 10;      // px half-width at rest (cell 32, sprite 24)
var TOUDOU_SHADOW_RY = 4;       // px half-height at rest (squashed vertically)
var TOUDOU_SHADOW_SHRINK = 0.4; // fraction of the radii lost at full hop height
var TOUDOU_SHADOW_FADE = 0.5;   // fraction of the alpha lost at full hop height
// M12 slice 7b (owner request 2026-12-22): static lift raising Toudou AND his
// shadow (the halo follows him) so the pair reads centered in the tile —
// same pattern as COIN_LIFT for the coins: his feet + the shadow rim used to
// hug the tile's bottom edge, which read as sitting low. Static positioning,
// not motion: applies under reduced motion too, and to every anim frame.
// Slice 7c/7d/7e (owner requests 2026-12-22): raised further 3 -> 5 -> 6 -> 7 px
// ("a bit more", "one pixel more", "one pixel more"); a x6 headless probe
// compared 3/4/5/6 side by side (probe-lifts.png).
var TOUDOU_LIFT = 7;            // px raised above the cell center

function angle_for_dir(dir) { return dir * 90 - 90; } // 0 up, 1 right, 2 down, 3 left (Toudou sprite faces right)

/* ---------- M11 Toudou animator (ANIMS-driven, SPEC §9.3) ----------
   ange-gardien-anims.js holds the frame data AND the timing (anim_duration =
   frames / fps); this is the state machine. td.anim = the current state as a
   FULL ANIMS key ('toudou_idle' neutral, 'toudou_blink'/'toudou_anticipate'/
   'toudou_turn'/'toudou_eat'/'toudou_land' timed one-shots, 'toudou_dizzy'/
   'toudou_win' looping until an event resets them) — ONE namespace, no
   prefix reconstruction at the call sites). One-
   shot expiry is DERIVED from the ANIMS loop flag: no second registry to
   drift out of sync with the data. The running hop cycle is DERIVED in draw
   (quarters of the arc via anim_frame_phase), not a stored state. td.poof =
   the poof cloud visual where Toudou was last drawn. td.lastX/lastY = the
   last actually-drawn center (poof position on a mid-glide STOP). */

// Enter a Toudou anim state (a full ANIMS key), resetting its clock. `then` =
// the state to fall back to when a one-shot expires (default: 'toudou_idle').
Renderer.prototype.toudou_anim = function(name, then) {
    this.toudou.anim = name;
    this.toudou.animT = 0;
    this.toudou.animThen = then || null;
};

// Toudou's current facing as a DIR_NAMES entry — shared by draw (frame list
// choice) and frame (the dir list a directional one-shot expires on).
Renderer.prototype.toudou_dir_name = function() {
    var dir = ((Math.round(this.toudou.angle / 90) + 1) % 4 + 4) % 4; // 0 up, 1 right, 2 down, 3 left
    return DIR_NAMES[dir];
};

// The center Toudou is DRAWN at while resting on a cell: the cell center
// raised by the static TOUDOU_LIFT (M12 slice 7b) — the ONE canonical
// cell -> drawn-center conversion, shared by every derived position that
// starts from a grid cell instead of a recorded draw (poof fallback,
// deferred reappear, plunge takeoff fallback). Thermos review 2026-12-22:
// those paths used the raw cell center, so the cloud / smoke / text sat one
// lift below his drawn sprite.
Renderer.prototype.toudou_rest_px = function(cellPx) {
    return { x: cellPx.x, y: cellPx.y - TOUDOU_LIFT };
};

// Where Toudou was last DRAWN — on a mid-glide STOP the engine's event cell
// is the interpolation TARGET, not his visual position. Falls back to the
// given cell position, raised by TOUDOU_LIFT like any rest draw, when
// nothing was drawn.
Renderer.prototype.last_drawn_px = function(fallback) {
    var x = this.toudou.lastX, y = this.toudou.lastY;
    if (x === null || x === undefined) { return this.toudou_rest_px(fallback); }
    return { x: x, y: y };
};

// Advance the animator clocks (once per frame, BEFORE engine events so a
// one-shot started by this frame's events is drawn at t=0, not pre-aged by a
// full dt): one-shots (ANIMS loop === false)
// expire back to animThen/'toudou_idle' after their ANIMS-derived duration
// (dirName = the facing whose frame list is playing, so a directional
// one-shot expires on ITS list's length), the poof visual clears after the
// poof anim's duration, and the blink timer only runs in the neutral idle
// state (M7 behavior, unchanged).
Renderer.prototype.update_toudou_anim = function(dt, dirName) {
    var td = this.toudou;
    td.animT += dt;
    if (td.poof) {
        td.poof.t += dt;
        if (td.poof.t >= anim_duration('toudou_poof')) { td.poof = null; }
    }
    var def = ANIMS[td.anim];
    if (def && !def.loop) {
        var dur = anim_duration(td.anim, dirName);
        if (dur > 0 && td.animT >= dur) {
            td.anim = td.animThen || 'toudou_idle';
            td.animThen = null;
            td.animT = 0;
        }
    }
    if (td.anim === 'toudou_idle') {
        td.blinkAt -= dt;
        if (td.blinkAt <= 0) {
            this.toudou_anim('toudou_blink');
            td.blinkAt = 2200 + Math.random() * 2200;
        }
    }
};

// M11: the winning glide has landed — one squash frame + a dust puff before
// the win celebration loop resumes (skipped under reduced motion). Called
// from frame() AFTER stepping: at t01 >= 1 Toudou rests on his target cell
// (td.tx/ty are already screen coords), so the burst needs no draw-time math.
Renderer.prototype.check_toudou_landing = function() {
    var td = this.toudou;
    if (!this.run || this.run.state !== 'won' || this.reduced ||
        this.screen_name !== 'game') { return; }
    var t01 = Math.max(0, Math.min(1, this.acc / SIM_STEP_MS));
    if (t01 >= 1 && !td.landed && td.anim === 'toudou_win') {
        td.landed = true;
        this.toudou_anim('toudou_land', 'toudou_win');
        // the dust puff stays at his drawn feet (slice 7b: raised by TOUDOU_LIFT)
        this.burst(td.tx, td.ty + this.cell * 0.4 - TOUDOU_LIFT, ['#e8e0c8', '#d9dfe8', '#ffffff'], 5, 0.1);
    }
};

Renderer.prototype.draw_toudou = function(ctx, in_game) {
    var td = this.toudou;
    // Toudou (M11: ANIMS-driven animator — frame data in ange-gardien-anims.js),
    // hidden after a FINAL plunge (zero-clock [off_grid, lost] — he sank and
    // no poof will reappear him)
    if (in_game && this.run && !this.toudouHidden) {
        var t01 = this.reduced ? 1 : Math.max(0, Math.min(1, this.acc / SIM_STEP_MS));
        var e = ease_in_out(t01);
        var px = td.fx + (td.tx - td.fx) * e;
        var py = td.fy + (td.ty - td.fy) * e;
        // M7: hop arc and win pulse quantized to whole framebuffer pixels
        var hopPeak = this.cell * 0.38; // the arc's peak height — also the ground shadow's shrink reference (slice 7)
        var hop = ((this.run.state === 'running' || this.run.state === 'won') && !this.reduced && t01 < 1)
            ? Math.round(Math.sin(Math.PI * t01) * hopPeak) : 0;
        var winPulse = (td.anim === 'toudou_win' && !this.reduced) ? Math.round(Math.abs(Math.sin(this.elapsed / 160)) * this.cell * 0.14) : 0;
        py -= hop + winPulse + TOUDOU_LIFT; // slice 7b: static lift — the shadow formula below carries it too
        // M12 slice 4: plunge override — while the plunge into the water
        // plays, Toudou is drawn from the plunge clock (hop arc to the
        // impact point, then sinking with a fade); once sunk he is not
        // drawn until the deferred poof reappear.
        var plAlpha = 1, plGone = false;
        if (this.plunge) {
            var ppos = plunge_pos(this.plunge, this.reduced);
            plGone = ppos.gone;
            if (!plGone) { px = ppos.x; py = ppos.y; plAlpha = ppos.alpha; }
        }
        if (!plGone) {
        var dirName = this.toudou_dir_name();
        var frame;
        if (this.plunge) {
            // mid-air hop pose for the jump into the water
            frame = anim_frame_phase('toudou_hop', dirName, 0.5, this.reduced) || 'toudou-air';
        } else if (td.poof) {
            // poof visual: the cloud frames play where Toudou was last drawn
            // — the engine has already moved him back to the start cell
            px = td.poof.x; py = td.poof.y;
            frame = anim_frame('toudou_poof', null, td.poof.t, this.reduced);
        } else if (td.anim !== 'toudou_idle') {
            // every non-neutral state (one-shots + dizzy/win loops) in ONE
            // call: anim_frames falls back to the base list for front-only
            // anims and for 'down', so passing dirName unconditionally is safe
            frame = anim_frame(td.anim, dirName, td.animT, this.reduced);
        } else if ((this.run.state === 'running' || this.run.state === 'won') && !this.reduced && t01 < 1) {
            // hop cycle: the 4 frames map to the quarters of the procedural arc
            frame = anim_frame_phase('toudou_hop', dirName, t01, this.reduced) || 'toudou-air';
        } else {
            frame = anim_frame('toudou_idle', null, td.animT, this.reduced);
        }
        // record the last actually-drawn center (poof cloud position on a
        // mid-glide STOP); skipped while the cloud shows
        if (!td.poof) { td.lastX = px; td.lastY = py; }
        // pixel sprite at native size, centered on the cell. Camera-locked
        // anims (idle/win/dizzy + the M11 front-only one-shots) always face
        // the camera; blink/hop pick their dir-specific frame list. No runtime
        // rotation; no sub-pixel squash (M11 landed as frames).
        var tf = this.frames && this.frames[frame];
        var ts2 = tf ? tf.w : this.cell * 1.28;
        // M12 slice 7 (owner request 2026-12-22): Toudou's ground shadow — the
        // shared ground_shadow blob painted on the GROUND point (the glide
        // position without the hop / win-pulse lift, carrying the slice-7b
        // static TOUDOU_LIFT like his sprite does), centered at his drawn
        // feet, so it stays on the ground while he hops and shrinks + fades
        // with height (shK = lift / hop peak). Skipped during the poof (he is
        // a cloud) and the plunge (he leaves the ground, over water). Drawn
        // under him and before the overflow-strip re-blit, so a tall sprite
        // one row below occludes it like it occludes him. No board clip
        // needed: the blob (rx <= TOUDOU_SHADOW_RX < cell/2, bottom rim one
        // TOUDOU_LIFT above the cell's bottom edge, where the gradient is
        // fully transparent) never inks outside the board. That invariant
        // assumes a REAL decoded frame (ts2 = tf.w): with no frame the
        // cell*1.28 placeholder size would push the blob past the board
        // edge, so the blob is skipped entirely when tf is missing
        // (thermos review 2026-12-22).
        if (!td.poof && !this.plunge && tf) {
            var shK = Math.min(1, (hop + winPulse) / hopPeak);
            var shScale = 1 - TOUDOU_SHADOW_SHRINK * shK;
            this.ground_shadow(ctx, Math.round(px), Math.round(py + hop + winPulse + ts2 / 2),
                Math.max(1, Math.round(TOUDOU_SHADOW_RX * shScale)),
                Math.max(1, Math.round(TOUDOU_SHADOW_RY * shScale)),
                1 - TOUDOU_SHADOW_FADE * shK);
        }
        // M12 slice 4 (south edge): clip at the deck top so the jump
        // disappears BEHIND the HUD deck
        var plClip = this.plunge && this.plunge.south && !plGone;
        if (plClip) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, RENDER_W, DECK_TOP_Y);
            ctx.clip();
        }
        ctx.save();
        ctx.globalAlpha = plAlpha; // M12 slice 4: sink fade during the plunge
        ctx.translate(Math.round(px), Math.round(py));
        this.sprite(frame, -ts2 / 2, -ts2 / 2, ts2, ts2);
        ctx.restore();
        // halo floats above the head (screen space, no rotation), native size
        // — hidden during the poof visual (Toudou is a cloud)
        if (!td.poof) {
            ctx.save();
            ctx.globalAlpha = plAlpha;
            var haloBob = this.reduced ? 0 : Math.round(Math.sin(this.elapsed / 320) * 2);
            var hf = this.frames && this.frames['halo'];
            var hy = hf ? Math.round(py - ts2 / 2 - hf.h - 1 + haloBob)
                : Math.round(py - ts2 * 0.62 + haloBob) - this.cell * 0.13;
            // M12 slice 4: never clip the halo at the screen top (the jump
            // impact point sits exactly at the border)
            if (hy >= 0) {
                if (hf) {
                    this.sprite('halo', Math.round(px) - hf.w / 2, hy, hf.w, hf.h);
                } else {
                    this.sprite('halo', Math.round(px) - this.cell * 0.34, hy,
                        this.cell * 0.68, this.cell * 0.26);
                }
            }
            ctx.restore();
        }
        if (plClip) { ctx.restore(); } // /south deck clip (M12 slice 4)
        } // /!plGone (M12 slice 4: sunk — not drawn until the deferred poof)
    }
};
