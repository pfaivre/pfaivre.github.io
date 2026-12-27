import {
    Renderer, RENDER_W, RENDER_H, SKY_H, DECK_TOP_Y,
    ease_in_out, angle_for_dir, arrow_angle_for
} from './renderer.mjs';
import { AGLayout } from '../ui/layout.mjs';
import { anim_frame, anim_frame_phase, anim_duration, ANIMS } from './animations.mjs';
import { DIR_NAMES, rand_int, DX, DY, in_grid } from '../core/engine.mjs';
import { plunge_pos } from './effects.mjs';


const TOUDOU_SHADOW_RX = 10;
const TOUDOU_SHADOW_RY = 4;
const TOUDOU_SHADOW_SHRINK = 0.4;
const TOUDOU_SHADOW_FADE = 0.5;
const TOUDOU_LIFT = 7;


const HALO_BOB_MS = 320;
const HALO_BOB_PX = 2;

export function hop_pose(t01, peakPx, dirName, reduced) {
    return { hop: Math.round(Math.sin(Math.PI * t01) * peakPx),
        frame: anim_frame_phase('toudou_hop', dirName, t01, reduced) || 'toudou-air' };
}

export function toudou_shadow_metrics(liftPx, peakPx, scale) {
    var shK = Math.min(1, liftPx / peakPx);
    var shScale = 1 - TOUDOU_SHADOW_SHRINK * shK;
    return { rx: Math.max(1, Math.round(TOUDOU_SHADOW_RX * scale * shScale)),
        ry: Math.max(1, Math.round(TOUDOU_SHADOW_RY * scale * shScale)),
        alpha: 1 - TOUDOU_SHADOW_FADE * shK };
}



// ---- Start-direction hint (SPEC §2.1) ----
// During placement, a band of white chevrons on the edge of the first-step
// cell nearest Toudou points the way he faces. Static position; an opacity
// wave travels along the band in the pointed direction (at rest under
// reduced motion). Dedicated art (start-chevron.px, 16 wide x 6 deep):
// rows 0-2 are the point (half-widths 1, 3, 6), rows 3-5 the notch with
// the matching empty middle profiles, so segment i's point exactly fills
// segment i+1's notch row for row (point row r pairs with notch row 5-r) —
// the band is continuous, with no gaps and no pixel drawn twice. Segment
// centers sit at INSET + DEPTH/2 + i*SPACING = 1 + 3i px past the shared
// edge (into the first-step cell); seg 0's frame origin therefore rests
// 2px on Toudou's side, where its trailing notch rows put two ink rows
// (centers 0.5px and 1.5px inside his tile). All centers are integer world
// px (the cell is 32), so the right-angle blits stay on the world pixel
// grid — pixel-crisp at integer board zoom (the resting detents). Between
// detents the fractional board zoom resamples the band through the world
// CTM exactly like every other rotated sprite (placed arrows included);
// no backing-grid snapping is claimed. White keeps the band distinct from
// the terrain; opacity never exceeds START_HINT_ALPHA_MAX.
export const START_HINT_CHEVRONS = 4;
export const START_HINT_INSET = -2;   // seg 0 frame origin, relative to the shared edge
export const START_HINT_DEPTH = 6;    // art frame depth along the direction (rows)
export const START_HINT_SPACING = 3;  // center-to-center = depth - point depth (3 rows)
export const START_HINT_WAVE_MS = 1000; // opacity wave period
export const START_HINT_PHASE = 1.1;  // radians of phase offset per segment
export const START_HINT_ALPHA_MIN = 0.1;
export const START_HINT_ALPHA_MAX = 0.95; // opacity cap; reduced motion rests at the cap

// The cell the hint anchors to during placement — the cell Toudou enters
// first, with the direction he faces — or null when no hint should draw:
// no run/map, run already started (the hop frames show the direction
// then), non-integer or out-of-range direction, first step off the grid,
// or a player-placed arrow in that cell (their arrow takes over its
// direction language). Pure: takes the run and map explicitly.
export function start_hint_cell(run, map) {
    if (!run || !map || run.state !== 'placing') { return null; }
    var d = run.dir;
    if (d !== 0 && d !== 1 && d !== 2 && d !== 3) { return null; }
    var x = run.x + DX[d], y = run.y + DY[d];
    if (!in_grid(map.w, map.h, x, y)) { return null; }
    if (run.arrows[y][x] >= 0) { return null; }
    return { x: x, y: y, dir: d };
}

// World-px centers of the chevron segments for a hint cell: the shared-edge
// midpoint, then INSET + DEPTH/2 + i*SPACING px along the pointed
// direction. Pure layout, directly testable; rot is the sprite_rot angle.
export function start_hint_segments(hint, cellPx, cell) {
    var dx = DX[hint.dir], dy = DY[hint.dir];
    var edgeX = cellPx.x - dx * cell / 2;
    var edgeY = cellPx.y - dy * cell / 2;
    var segs = [];
    for (var i = 0; i < START_HINT_CHEVRONS; i++) {
        var step = START_HINT_INSET + START_HINT_DEPTH / 2 + i * START_HINT_SPACING;
        segs.push({ x: edgeX + dx * step, y: edgeY + dy * step,
            rot: arrow_angle_for(hint.dir) });
    }
    return segs;
}

// Opacity of segment i: a sine wave whose peak travels toward higher i —
// along the pointed direction, away from Toudou. Reduced motion rests at
// the cap. Pure: takes the clock explicitly.
export function start_hint_alpha(i, elapsedMs, reduced) {
    if (reduced) { return START_HINT_ALPHA_MAX; }
    var wave = 0.5 + 0.5 * Math.sin(elapsedMs * 2 * Math.PI / START_HINT_WAVE_MS
        - i * START_HINT_PHASE);
    return START_HINT_ALPHA_MIN + (START_HINT_ALPHA_MAX - START_HINT_ALPHA_MIN) * wave;
}

Renderer.prototype.start_hint_cell = function() {
    return start_hint_cell(this.run, this.map);
};

// One ordered call from Renderer.draw, placed with the per-frame entities
// so the overflow-strip re-blit occludes the band like every other board
// object.
Renderer.prototype.draw_start_hint = function(ctx) {
    var hint = this.start_hint_cell();
    if (!hint) { return; }
    var segs = start_hint_segments(hint, this.cell_px(hint.x, hint.y), this.cell);
    ctx.save();
    for (var i = 0; i < segs.length; i++) {
        ctx.globalAlpha = start_hint_alpha(i, this.elapsed, this.reduced);
        this.sprite_rot('start-chevron', segs[i].x, segs[i].y, segs[i].rot);
    }
    ctx.restore();
};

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
    var t01 = Math.max(0, Math.min(1, this.move_progress));
    if (t01 >= 1 && !td.landed && td.anim === 'toudou_win') {
        td.landed = true;
        this.toudou_anim('toudou_land', 'toudou_win');
        this.burst(td.tx, td.ty + this.cell * 0.4 - TOUDOU_LIFT, ['#e8e0c8', '#d9dfe8', '#ffffff'], 5, 0.1);
    }
};

Renderer.prototype.draw_toudou = function(ctx, in_game) {
    var td = this.toudou;
    if (in_game && this.run && !this.toudouHidden) {
        var t01 = this.reduced ? 1 : Math.max(0, Math.min(1, this.move_progress));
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


const INTRO_GROUND_Y = 214;
const INTRO_CENTER_X = RENDER_W / 2;
const INTRO_STEP_MS = 340;
const INTRO_STEP_PX = 20;
const INTRO_HOP_PX = 6;
const INTRO_MIN_X = 72;
const INTRO_MAX_X = RENDER_W - 72;
const INTRO_PAUSE_MS = 1300;
const INTRO_PAUSE_RAND_MS = 1500;
const INTRO_BURST_STEPS = 2;
const INTRO_BURST_RAND = 3;
const INTRO_TURN_CHANCE = 0.25;
// Full-screen title (backlog): the meadow scene COVERS the whole viewport —
// no letterbox band ever appears. Uniform pixel scaling (phase 2): instead
// of a fractional cover scale, the scene bakes at the VISIBLE WORLD SIZE
// (build_intro_bg in background.mjs) and draws at the global integer scale S
// (this.zoom) — one world px = S CSS px like every other element, with
// integer world offsets so the scene stays on the pixel grid. The visible
// world derives from the viewport and S only (dpr-independent).
// Horizontal: Toudou's world x is centered in the viewport (in portrait the
// scene crops on both sides; the drifting clouds wrap across the visible
// world width, so they still cross the visible band). Vertical, by priority:
//   1. the scene always covers the viewport bottom (no letterbox) — the bake
//      extends below the visible range by the upward shift;
//   2. the ground line always stays visible (Toudou never walks off-screen),
//      on ANY aspect ratio;
//   3. subject to 1-2, the shift is the smallest possible, so the sky strip
//      keeps the most room — top-anchored whenever the ground line allows
//      it, which keeps the drifting sky (the point of the full-screen title)
//      visible on ultrawide and short viewports.
// When the shift is forced (very short viewports), the ground line sits at
// the bottom edge: below-grass and sky yield before the ground line does.
// Returns the old transform shape (scale/offsetX/offsetY/scaledW/scaledH —
// offsets are now multiples of S) plus the bake geometry (worldW, bakeW,
// bakeH, bakeX0, oxWorld, oyWorld) shared with build_intro_bg.
Renderer.prototype.compute_intro_transform = function() {
    var S = Math.max(1, Math.round(this.zoom || 1));
    var W = this.viewW, H = this.viewH;
    var vw = Math.max(1, Math.ceil(W / S));
    var vh = Math.max(1, Math.ceil(H / S));
    // Horizontal: center Toudou's world x in the viewport (integer world px).
    var oxWorld = Math.round(vw / 2 - INTRO_CENTER_X);
    // Vertical: top-anchored whenever the ground line fits, else shifted up
    // just enough to keep it exactly at the bottom edge.
    var oyWorld = Math.min(0, Math.floor(H / S) - INTRO_GROUND_Y);
    // The bake starts at world y 0 (the sky strip always sits at the canvas
    // top) and covers the visible range plus the upward shift; horizontally
    // it starts at the visible left edge.
    var bakeH = vh - oyWorld;
    return { scale: S, offsetX: oxWorld * S, offsetY: oyWorld * S,
        scaledW: vw * S, scaledH: bakeH * S,
        worldW: vw, worldH: vh, bakeW: vw, bakeH: bakeH, bakeX0: 0 - oxWorld,
        oxWorld: oxWorld, oyWorld: oyWorld };
};

// Sprite metrics of the intro Toudou and his halo (2x pixel doubling),
// derived from the loaded frames so a sprite redraw can never silently
// desync the layout metric from the drawing (all toudou frames share one
// size; the fallbacks mirror draw_intro_toudou).
Renderer.prototype.intro_toudou_metrics = function() {
    var tf = this.frames && this.frames['toudou-idle'];
    var hf = this.frames && this.frames['halo'];
    return { fh: tf ? tf.h * 2 : 48, hh: hf ? hf.h * 2 : 12 };
};

// Top of Toudou's halo in world coords: sprite + hop arc + halo + gap + bob,
// all above the ground line. Worst case over the stroll animation.
Renderer.prototype.intro_toudou_top_y = function() {
    var m = this.intro_toudou_metrics();
    return INTRO_GROUND_Y - m.fh - INTRO_HOP_PX - m.hh - 2 - HALO_BOB_PX;
};

// Scene landmarks in viewport px, for the title UI layout
// (AGIntroLayout.intro_screen).
Renderer.prototype.intro_ui_metrics = function() {
    var t = this.compute_intro_transform();
    return {
        groundY: t.offsetY + INTRO_GROUND_Y * t.scale,
        toudouTopY: t.offsetY + this.intro_toudou_top_y() * t.scale,
        skyBottomY: t.offsetY + SKY_H * t.scale
    };
};

export function intro_step_target(x, dir, minX, maxX) {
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

export { HALO_BOB_MS, HALO_BOB_PX, INTRO_BURST_RAND, INTRO_BURST_STEPS, INTRO_CENTER_X, INTRO_GROUND_Y, INTRO_HOP_PX, INTRO_MAX_X, INTRO_MIN_X, INTRO_PAUSE_MS, INTRO_PAUSE_RAND_MS, INTRO_STEP_MS, INTRO_STEP_PX, INTRO_TURN_CHANCE, TOUDOU_LIFT, TOUDOU_SHADOW_FADE, TOUDOU_SHADOW_RX, TOUDOU_SHADOW_RY, TOUDOU_SHADOW_SHRINK };
