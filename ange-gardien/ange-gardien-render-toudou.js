
var TOUDOU_SHADOW_RX = 10;
var TOUDOU_SHADOW_RY = 4;
var TOUDOU_SHADOW_SHRINK = 0.4;
var TOUDOU_SHADOW_FADE = 0.5;
var TOUDOU_LIFT = 7;


var HALO_BOB_MS = 320;
var HALO_BOB_PX = 2;

function hop_pose(t01, peakPx, dirName, reduced) {
    return { hop: Math.round(Math.sin(Math.PI * t01) * peakPx),
        frame: anim_frame_phase('toudou_hop', dirName, t01, reduced) || 'toudou-air' };
}

function toudou_shadow_metrics(liftPx, peakPx, scale) {
    var shK = Math.min(1, liftPx / peakPx);
    var shScale = 1 - TOUDOU_SHADOW_SHRINK * shK;
    return { rx: Math.max(1, Math.round(TOUDOU_SHADOW_RX * scale * shScale)),
        ry: Math.max(1, Math.round(TOUDOU_SHADOW_RY * scale * shScale)),
        alpha: 1 - TOUDOU_SHADOW_FADE * shK };
}

function angle_for_dir(dir) { return dir * 90 - 90; }


Renderer.prototype.toudou_anim = function(name, then) {
    this.toudou.anim = name;
    this.toudou.animT = 0;
    this.toudou.animThen = then || null;
};

Renderer.prototype.toudou_dir_name = function() {
    var dir = ((Math.round(this.toudou.angle / 90) + 1) % 4 + 4) % 4;
    return DIR_NAMES[dir];
};

Renderer.prototype.toudou_rest_px = function(cellPx) {
    return { x: cellPx.x, y: cellPx.y - TOUDOU_LIFT };
};

Renderer.prototype.last_drawn_px = function(fallback) {
    var x = this.toudou.lastX, y = this.toudou.lastY;
    if (x === null || x === undefined) { return this.toudou_rest_px(fallback); }
    return { x: x, y: y };
};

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

Renderer.prototype.check_toudou_landing = function() {
    var td = this.toudou;
    if (!this.run || this.run.state !== 'won' || this.reduced ||
        this.screen_name !== 'game') { return; }
    var t01 = Math.max(0, Math.min(1, this.acc / SIM_STEP_MS));
    if (t01 >= 1 && !td.landed && td.anim === 'toudou_win') {
        td.landed = true;
        this.toudou_anim('toudou_land', 'toudou_win');
        this.burst(td.tx, td.ty + this.cell * 0.4 - TOUDOU_LIFT, ['#e8e0c8', '#d9dfe8', '#ffffff'], 5, 0.1);
    }
};

Renderer.prototype.draw_toudou = function(ctx, in_game) {
    var td = this.toudou;
    if (in_game && this.run && !this.toudouHidden) {
        var t01 = this.reduced ? 1 : Math.max(0, Math.min(1, this.acc / SIM_STEP_MS));
        var e = ease_in_out(t01);
        var px = td.fx + (td.tx - td.fx) * e;
        var py = td.fy + (td.ty - td.fy) * e;
        var hopPeak = this.cell * 0.38;
        var dirName = this.toudou_dir_name();
        var hopping = (this.run.state === 'running' || this.run.state === 'won') && !this.reduced && t01 < 1;
        var pose = hopping ? hop_pose(t01, hopPeak, dirName, this.reduced) : null;
        var hop = pose ? pose.hop : 0;
        var winPulse = (td.anim === 'toudou_win' && !this.reduced) ? Math.round(Math.abs(Math.sin(this.elapsed / 160)) * this.cell * 0.14) : 0;
        py -= hop + winPulse + TOUDOU_LIFT;
        var plAlpha = 1, plGone = false;
        if (this.plunge) {
            var ppos = plunge_pos(this.plunge, this.reduced);
            plGone = ppos.gone;
            if (!plGone) { px = ppos.x; py = ppos.y; plAlpha = ppos.alpha; }
        }
        if (!plGone) {
        var frame;
        if (this.plunge) {
            frame = anim_frame_phase('toudou_hop', dirName, 0.5, this.reduced) || 'toudou-air';
        } else if (td.poof) {
            px = td.poof.x; py = td.poof.y;
            frame = anim_frame('toudou_poof', null, td.poof.t, this.reduced);
        } else if (td.anim !== 'toudou_idle') {
            frame = anim_frame(td.anim, dirName, td.animT, this.reduced);
        } else if (hopping) {
            frame = pose.frame;
        } else {
            frame = anim_frame('toudou_idle', null, td.animT, this.reduced);
        }
        if (!td.poof) { td.lastX = px; td.lastY = py; }
        var tf = this.frames && this.frames[frame];
        var ts2 = tf ? tf.w : this.cell * 1.28;
        if (!td.poof && !this.plunge && tf) {
            var sh = toudou_shadow_metrics(hop + winPulse, hopPeak, 1);
            this.ground_shadow(ctx, Math.round(px), Math.round(py + hop + winPulse + ts2 / 2),
                sh.rx, sh.ry, sh.alpha);
        }
        var plClip = this.plunge && this.plunge.south && !plGone;
        if (plClip) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, RENDER_W, DECK_TOP_Y);
            ctx.clip();
        }
        ctx.save();
        ctx.globalAlpha = plAlpha;
        ctx.translate(Math.round(px), Math.round(py));
        this.sprite(frame, -ts2 / 2, -ts2 / 2, ts2, ts2);
        ctx.restore();
        if (!td.poof) {
            ctx.save();
            ctx.globalAlpha = plAlpha;
            var haloBob = this.reduced ? 0 : Math.round(Math.sin(this.elapsed / HALO_BOB_MS) * HALO_BOB_PX);
            var hf = this.frames && this.frames['halo'];
            var hy = hf ? Math.round(py - ts2 / 2 - hf.h - 1 + haloBob)
                : Math.round(py - ts2 * 0.62 + haloBob) - this.cell * 0.13;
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
        if (plClip) { ctx.restore(); }
        }
    }
};


var INTRO_GROUND_Y = 214;
var INTRO_CENTER_X = RENDER_W / 2;
var INTRO_STEP_MS = 340;
var INTRO_STEP_PX = 20;
var INTRO_HOP_PX = 6;
var INTRO_MIN_X = 72;
var INTRO_MAX_X = RENDER_W - 72;
var INTRO_PAUSE_MS = 1300;
var INTRO_PAUSE_RAND_MS = 1500;
var INTRO_BURST_STEPS = 2;
var INTRO_BURST_RAND = 3;
var INTRO_TURN_CHANCE = 0.25;

function intro_step_target(x, dir, minX, maxX) {
    if (minX === undefined) { minX = INTRO_MIN_X; }
    if (maxX === undefined) { maxX = INTRO_MAX_X; }
    var to = x + dir * INTRO_STEP_PX;
    if (to > maxX) {
        to = maxX;
        if (to <= x) { dir = -dir; to = x - INTRO_STEP_PX; }
    } else if (to < minX) {
        to = minX;
        if (to >= x) { dir = -dir; to = x + INTRO_STEP_PX; }
    }
    to = Math.max(minX, Math.min(maxX, to));
    return { x: to, dir: dir };
}

Renderer.prototype.update_intro_stroll = function(dt, rng) {
    if (this.reduced) { return; }
    rng = rng || Math.random;
    var minX = INTRO_MIN_X, maxX = INTRO_MAX_X;
    if (this.introVisX0 !== undefined && this.introVisX1 !== undefined) {
        var margin = 48;
        minX = Math.max(INTRO_MIN_X, this.introVisX0 + margin);
        maxX = Math.min(INTRO_MAX_X, this.introVisX1 - margin);
        if (maxX <= minX) { minX = maxX = INTRO_CENTER_X; }
    }
    var st = this.introToudou;
    if (!st) {
        st = this.introToudou = { x: INTRO_CENTER_X, dir: 1, mode: 'pause',
            phaseT: 0, phaseDur: INTRO_PAUSE_MS, stepsLeft: 0,
            stepFrom: INTRO_CENTER_X, stepTo: INTRO_CENTER_X, hop: 0, frame: null };
    }
    if (st.x < minX) { st.x = minX; st.stepFrom = minX; st.stepTo = minX; }
    if (st.x > maxX) { st.x = maxX; st.stepFrom = maxX; st.stepTo = maxX; }
    st.phaseT += dt;
    while (st.phaseT >= st.phaseDur) {
        st.phaseT -= st.phaseDur;
        if (st.mode === 'walk') {
            st.x = st.stepTo;
            st.hop = 0;
            st.stepsLeft--;
            if (st.stepsLeft <= 0) {
                st.mode = 'pause';
                st.phaseDur = INTRO_PAUSE_MS + rng() * INTRO_PAUSE_RAND_MS;
            } else {
                var nx = intro_step_target(st.x, st.dir, minX, maxX);
                st.dir = nx.dir;
                st.stepFrom = st.x; st.stepTo = nx.x;
                st.phaseDur = INTRO_STEP_MS;
            }
        } else {
            st.mode = 'walk';
            st.stepsLeft = INTRO_BURST_STEPS + rand_int(rng, INTRO_BURST_RAND);
            if (rng() < INTRO_TURN_CHANCE) { st.dir = -st.dir; }
            var nx2 = intro_step_target(st.x, st.dir, minX, maxX);
            st.dir = nx2.dir;
            st.stepFrom = st.x; st.stepTo = nx2.x;
            st.phaseDur = INTRO_STEP_MS;
        }
    }
    if (st.mode === 'walk') {
        var t01 = st.phaseT / st.phaseDur;
        var e = ease_in_out(t01);
        st.x = st.stepFrom + (st.stepTo - st.stepFrom) * e;
        var pose = hop_pose(t01, INTRO_HOP_PX, st.dir < 0 ? 'left' : 'right', false);
        st.hop = pose.hop;
        st.frame = pose.frame;
    } else {
        st.hop = 0;
        st.frame = null;
    }
};

Renderer.prototype.draw_intro_toudou = function(ctx) {
    var st = this.introToudou;
    var reduced = this.reduced;
    var standing = reduced || !st;
    var x = standing ? INTRO_CENTER_X : st.x;
    var hop = standing ? 0 : st.hop;
    var frame;
    if (standing) {
        frame = anim_frame('toudou_idle', null, 0, reduced);
    } else if (st.mode === 'pause') {
        frame = anim_frame('toudou_idle', null, this.elapsed, reduced);
    } else {
        frame = st.frame;
    }
    var tf = this.frames && this.frames[frame];
    var fw = tf ? tf.w * 2 : 48, fh = tf ? tf.h * 2 : 48;
    var dx = Math.round(x - fw / 2);
    var dy = Math.round(INTRO_GROUND_Y - hop - fh);
    if (tf) {
        var sh = toudou_shadow_metrics(hop, INTRO_HOP_PX, 2);
        this.ground_shadow(ctx, Math.round(x), INTRO_GROUND_Y - 2, sh.rx, sh.ry, sh.alpha);
    }
    this.sprite(frame, dx, dy, fw, fh);
    var haloBob = reduced ? 0 : Math.round(Math.sin(this.elapsed / HALO_BOB_MS) * HALO_BOB_PX);
    var hf = this.frames && this.frames['halo'];
    var hw = hf ? hf.w * 2 : 32, hh = hf ? hf.h * 2 : 12;
    this.sprite('halo', Math.round(x - hw / 2), dy - hh - 2 + haloBob, hw, hh);
};
