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

/* ---------- shared Toudou pose geometry ----------
   Used by the in-game draw (draw_toudou) and the title stroll
   (update_intro_stroll / draw_intro_toudou) so the two cannot drift apart
   (thermos review 2026-12-22). */

// The halo's gentle bob above his head: period (ms) + amplitude (px).
var HALO_BOB_MS = 320;
var HALO_BOB_PX = 2;

// The hop pose at arc position t01 (0..1): the quantized lift in px + the
// hop-cycle frame (the anim's frames map to the quarters of the arc).
// `peakPx` is the arc's peak height (in-game: cell * 0.38; title: INTRO_HOP_PX).
function hop_pose(t01, peakPx, dirName, reduced) {
    return { hop: Math.round(Math.sin(Math.PI * t01) * peakPx),
        frame: anim_frame_phase('toudou_hop', dirName, t01, reduced) || 'toudou-air' };
}

// The ground-shadow metrics for a lift of `liftPx` against an arc peak of
// `peakPx`, at sprite `scale` (1 in-game, 2 on the title): the blob shrinks
// + fades linearly with height (the M12 slice 7 knobs above).
function toudou_shadow_metrics(liftPx, peakPx, scale) {
    var shK = Math.min(1, liftPx / peakPx);
    var shScale = 1 - TOUDOU_SHADOW_SHRINK * shK;
    return { rx: Math.max(1, Math.round(TOUDOU_SHADOW_RX * scale * shScale)),
        ry: Math.max(1, Math.round(TOUDOU_SHADOW_RY * scale * shScale)),
        alpha: 1 - TOUDOU_SHADOW_FADE * shK };
}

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
        var dirName = this.toudou_dir_name();
        var hopping = (this.run.state === 'running' || this.run.state === 'won') && !this.reduced && t01 < 1;
        var pose = hopping ? hop_pose(t01, hopPeak, dirName, this.reduced) : null;
        var hop = pose ? pose.hop : 0;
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
        } else if (hopping) {
            // hop cycle: the 4 frames map to the quarters of the procedural arc
            frame = pose.frame;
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
            var sh = toudou_shadow_metrics(hop + winPulse, hopPeak, 1);
            this.ground_shadow(ctx, Math.round(px), Math.round(py + hop + winPulse + ts2 / 2),
                sh.rx, sh.ry, sh.alpha);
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
            var haloBob = this.reduced ? 0 : Math.round(Math.sin(this.elapsed / HALO_BOB_MS) * HALO_BOB_PX);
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

/* ---------- M12 slice 12: the title-screen stroll ----------
   The title screen trades the open water for the perspective meadow
   (build_bg, render-bg.js) and Toudou STROLLS on it — a few gentle steps,
   a pause, a few more steps, turning around at the meadow edges. The state
   lives on the renderer (this.introToudou) and advances once per frame from
   Renderer.frame (render.js) — the same tick path as the animator, NOT the
   draw path, so drawing stays presentational. Drawn at 2x native with the
   in-game hop frames mapped to each step's arc (hop_pose), the ground
   shadow knobs scaled x2 (toudou_shadow_metrics) and the halo bobbing above
   his head (HALO_BOB_*). Reduced motion: no stroll — he stands at the
   center on the idle first frame (the standing invariant: motion collapses
   to the first frame). */

var INTRO_GROUND_Y = 214;      // the meadow line his feet walk on
var INTRO_CENTER_X = RENDER_W / 2; // where he stands when reduced / before the first update
var INTRO_STEP_MS = 340;       // one gentle step (in-game cell step: 220 ms)
var INTRO_STEP_PX = 20;        // px covered per step
var INTRO_HOP_PX = 6;          // the step's small arc (in-game hop peak: 12 px)
var INTRO_MIN_X = 72;          // stroll range (the framebuffer is 544 wide)
var INTRO_MAX_X = RENDER_W - 72;
var INTRO_PAUSE_MS = 1300;     // pause between bursts: base + up to RAND
var INTRO_PAUSE_RAND_MS = 1500;
var INTRO_BURST_STEPS = 2;     // steps per burst: base + 0..RAND-1 (2..4)
var INTRO_BURST_RAND = 3;
var INTRO_TURN_CHANCE = 0.25;  // direction flip at a burst start, mid-meadow

// Pure: the target x of one step from x in direction dir — clamped at the
// meadow edges; when the clamp leaves no room (already AT the edge), the
// direction flips and the step goes the other way. Returns {x, dir}.
function intro_step_target(x, dir) {
    var to = x + dir * INTRO_STEP_PX;
    if (to > INTRO_MAX_X) {
        to = INTRO_MAX_X;
        if (to <= x) { dir = -dir; to = x - INTRO_STEP_PX; }
    } else if (to < INTRO_MIN_X) {
        to = INTRO_MIN_X;
        if (to >= x) { dir = -dir; to = x + INTRO_STEP_PX; }
    }
    to = Math.max(INTRO_MIN_X, Math.min(INTRO_MAX_X, to)); // defensive
    return { x: to, dir: dir };
}

// Advance the stroll clock (once per frame, from Renderer.frame). `rng` is
// injectable for the gjs tests (defaults to Math.random). Reduced motion:
// no-op — draw_intro_toudou stands him at the center instead.
// ONE phase accumulator (phaseT/phaseDur): the overshoot past a phase
// boundary is CARRIED into the next phase instead of being dropped, so
// step/pause durations stay exact under any frame size; the current phase
// is then settled (x, hop, frame) for the draw.
Renderer.prototype.update_intro_stroll = function(dt, rng) {
    if (this.reduced) { return; }
    rng = rng || Math.random;
    var st = this.introToudou;
    if (!st) {
        st = this.introToudou = { x: INTRO_CENTER_X, dir: 1, mode: 'pause',
            phaseT: 0, phaseDur: INTRO_PAUSE_MS, stepsLeft: 0,
            stepFrom: INTRO_CENTER_X, stepTo: INTRO_CENTER_X, hop: 0, frame: null };
    }
    st.phaseT += dt;
    while (st.phaseT >= st.phaseDur) {
        st.phaseT -= st.phaseDur; // carry the overshoot into the next phase
        if (st.mode === 'walk') {
            // step landed: next step of the burst, or the pause
            st.x = st.stepTo;
            st.hop = 0;
            st.stepsLeft--;
            if (st.stepsLeft <= 0) {
                st.mode = 'pause';
                st.phaseDur = INTRO_PAUSE_MS + rng() * INTRO_PAUSE_RAND_MS;
            } else {
                var nx = intro_step_target(st.x, st.dir);
                st.dir = nx.dir;
                st.stepFrom = st.x; st.stepTo = nx.x;
                st.phaseDur = INTRO_STEP_MS;
            }
        } else { // pause ended: new burst
            st.mode = 'walk';
            st.stepsLeft = INTRO_BURST_STEPS + rand_int(rng, INTRO_BURST_RAND);
            if (rng() < INTRO_TURN_CHANCE) { st.dir = -st.dir; }
            var nx2 = intro_step_target(st.x, st.dir);
            st.dir = nx2.dir;
            st.stepFrom = st.x; st.stepTo = nx2.x;
            st.phaseDur = INTRO_STEP_MS;
        }
    }
    // settle the current phase for the draw
    if (st.mode === 'walk') {
        var t01 = st.phaseT / st.phaseDur;
        var e = ease_in_out(t01);
        st.x = st.stepFrom + (st.stepTo - st.stepFrom) * e;
        var pose = hop_pose(t01, INTRO_HOP_PX, st.dir < 0 ? 'left' : 'right', false);
        st.hop = pose.hop;
        st.frame = pose.frame;
    } else {
        st.hop = 0;
        st.frame = null; // pause: the draw plays the idle anim
    }
};

// Draw the title-screen Toudou (called from draw_intro, ange-gardien-ui.js) —
// presentational only: the stroll state was settled by update_intro_stroll.
// Standing (reduced motion or no state yet): he stands at the center on the
// idle FIRST frame. Paused: the idle anim plays. Walking: the settled hop
// pose (position, lift, frame); the ground shadow stays on the meadow line,
// shrinking + fading with the hop like in draw_toudou (knobs scaled x2 for
// the 2x sprite).
Renderer.prototype.draw_intro_toudou = function(ctx) {
    var st = this.introToudou;
    var reduced = this.reduced;
    var standing = reduced || !st;
    var x = standing ? INTRO_CENTER_X : st.x;
    var hop = standing ? 0 : st.hop;
    var frame;
    if (standing) {
        frame = anim_frame('toudou_idle', null, 0, reduced); // first frame, always
    } else if (st.mode === 'pause') {
        frame = anim_frame('toudou_idle', null, this.elapsed, reduced);
    } else {
        frame = st.frame; // settled by update_intro_stroll (hop_pose)
    }
    var tf = this.frames && this.frames[frame];
    var fw = tf ? tf.w * 2 : 48, fh = tf ? tf.h * 2 : 48; // 2x native, pixel-exact
    var dx = Math.round(x - fw / 2);
    var dy = Math.round(INTRO_GROUND_Y - hop - fh);
    if (tf) {
        var sh = toudou_shadow_metrics(hop, INTRO_HOP_PX, 2);
        this.ground_shadow(ctx, Math.round(x), INTRO_GROUND_Y - 2, sh.rx, sh.ry, sh.alpha);
    }
    this.sprite(frame, dx, dy, fw, fh);
    // halo above the head at 2x, gentle bob — follows the hop like in-game
    var haloBob = reduced ? 0 : Math.round(Math.sin(this.elapsed / HALO_BOB_MS) * HALO_BOB_PX);
    var hf = this.frames && this.frames['halo'];
    var hw = hf ? hf.w * 2 : 32, hh = hf ? hf.h * 2 : 12;
    this.sprite('halo', Math.round(x - hw / 2), dy - hh - 2 + haloBob, hw, hh);
};
