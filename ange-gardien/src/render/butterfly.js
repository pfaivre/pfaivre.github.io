
var BUTTERFLY_LEFT = 8;
var BUTTERFLY_RIGHT = RENDER_W - 8;
var BUTTERFLY_TOP = 8;
var BUTTERFLY_BOTTOM = RENDER_H - 32 - 8;

var BUTTERFLY_SPEED = 60;
var BUTTERFLY_MIN_LEG = 40;
var BUTTERFLY_MAX_LEG = 200;
var BUTTERFLY_LEG_MIN_MS = 200;
var BUTTERFLY_WOBBLE_PX = 3;
var BUTTERFLY_WOBBLE_LAMBDA = 48;
var BUTTERFLY_REST_CHANCE = 0.35;
var BUTTERFLY_REST_MS = 3600;
var BUTTERFLY_REST_RAND_MS = 7200;
var BUTTERFLY_HOME_X = RENDER_W - 96;
var BUTTERFLY_HOME_Y = 96;

var BUTTERFLY_LAND_INSET = 6;
var BUTTERFLY_LAND_LEFT = BOARD_OX + BUTTERFLY_LAND_INSET;
var BUTTERFLY_LAND_RIGHT = BOARD_OX + 15 * CELL - BUTTERFLY_LAND_INSET;
var BUTTERFLY_LAND_TOP = BOARD_OY + BUTTERFLY_LAND_INSET;
var BUTTERFLY_LAND_BOTTOM = BOARD_OY + 10 * CELL - BUTTERFLY_LAND_INSET;

function butterfly_roam_bounds() {
    return { left: BUTTERFLY_LEFT, right: BUTTERFLY_RIGHT,
        top: BUTTERFLY_TOP, bottom: BUTTERFLY_BOTTOM };
}

function butterfly_landing_bounds(r) {
    var b = { left: BUTTERFLY_LAND_LEFT, right: BUTTERFLY_LAND_RIGHT,
        top: BUTTERFLY_LAND_TOP, bottom: BUTTERFLY_LAND_BOTTOM };
    if (r.map && r.map.w && r.map.h) {
        b.left = r.ox + BUTTERFLY_LAND_INSET;
        b.right = r.ox + r.map.w * r.cell - BUTTERFLY_LAND_INSET;
        b.top = r.oy + BUTTERFLY_LAND_INSET;
        b.bottom = r.oy + r.map.h * r.cell - BUTTERFLY_LAND_INSET;
    }
    b.left = Math.max(b.left, BUTTERFLY_LEFT);
    b.right = Math.min(b.right, BUTTERFLY_RIGHT);
    b.top = Math.max(b.top, BUTTERFLY_TOP);
    b.bottom = Math.min(b.bottom, BUTTERFLY_BOTTOM);
    return b;
}

function butterfly_target(rng, x, y, bounds) {
    var b = bounds || butterfly_roam_bounds();
    var ang = rng() * Math.PI * 2;
    var dist = BUTTERFLY_MIN_LEG + rng() * (BUTTERFLY_MAX_LEG - BUTTERFLY_MIN_LEG);
    var dx = Math.cos(ang), dy = Math.sin(ang);
    var tx = Math.max(b.left, Math.min(b.right, x + dx * dist));
    var ty = Math.max(b.top, Math.min(b.bottom, y + dy * dist));
    var ddx = tx - x, ddy = ty - y;
    if (ddx * ddx + ddy * ddy < BUTTERFLY_MIN_LEG * BUTTERFLY_MIN_LEG) {
        tx = Math.max(b.left, Math.min(b.right, x - dx * dist));
        ty = Math.max(b.top, Math.min(b.bottom, y - dy * dist));
        ddx = tx - x; ddy = ty - y;
        if (ddx * ddx + ddy * ddy < BUTTERFLY_MIN_LEG * BUTTERFLY_MIN_LEG) {
            var corners = [[b.left, b.top], [b.right, b.top],
                [b.left, b.bottom], [b.right, b.bottom]];
            var best = corners[0], bestD = -1;
            for (var i = 0; i < corners.length; i++) {
                var cx = corners[i][0] - x, cy = corners[i][1] - y;
                var cd = cx * cx + cy * cy;
                if (cd > bestD) { bestD = cd; best = corners[i]; }
            }
            tx = best[0]; ty = best[1];
        }
    }
    return { x: tx, y: ty };
}

function butterfly_leg_pos(st, t01) {
    var dx = st.toX - st.fromX, dy = st.toY - st.fromY;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var x = st.fromX + dx * t01, y = st.fromY + dy * t01;
    if (dist > 0) {
        var cycles = Math.max(1, Math.round(dist / BUTTERFLY_WOBBLE_LAMBDA));
        var w = Math.sin(t01 * Math.PI * 2 * cycles) * BUTTERFLY_WOBBLE_PX;
        x += -dy / dist * w;
        y += dx / dist * w;
    }
    return { x: x, y: y };
}

function butterfly_start_leg(st, rng, landBounds) {
    st.legRests = rng() < BUTTERFLY_REST_CHANCE;
    var t = butterfly_target(rng, st.x, st.y, st.legRests ? landBounds : null);
    var dx = t.x - st.x, dy = t.y - st.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    st.mode = 'fly';
    st.fromX = st.x; st.fromY = st.y;
    st.toX = t.x; st.toY = t.y;
    st.phaseDur = Math.max(BUTTERFLY_LEG_MIN_MS, dist / BUTTERFLY_SPEED * 1000);
}

Renderer.prototype.update_butterfly = function(dt, rng) {
    if (this.reduced) { return; }
    rng = rng || Math.random;
    var lb = butterfly_landing_bounds(this);
    var st = this.butterfly;
    if (!st) {
        st = this.butterfly = { x: lb.left + rng() * (lb.right - lb.left),
            y: lb.top + rng() * (lb.bottom - lb.top),
            mode: 'rest', phaseT: 0,
            phaseDur: BUTTERFLY_REST_MS + rng() * BUTTERFLY_REST_RAND_MS,
            legRests: false, fromX: 0, fromY: 0, toX: 0, toY: 0 };
    }
    st.phaseT += dt;
    while (st.phaseT >= st.phaseDur) {
        st.phaseT -= st.phaseDur;
        if (st.mode === 'fly') {
            st.x = st.toX; st.y = st.toY;
            if (st.legRests) {
                st.mode = 'rest';
                st.phaseDur = BUTTERFLY_REST_MS + rng() * BUTTERFLY_REST_RAND_MS;
            } else {
                butterfly_start_leg(st, rng, lb);
            }
        } else {
            butterfly_start_leg(st, rng, lb);
        }
    }
    if (st.mode === 'fly') {
        var p = butterfly_leg_pos(st, st.phaseT / st.phaseDur);
        st.x = p.x; st.y = p.y;
    }
};

Renderer.prototype.draw_butterfly = function() {
    var st = this.butterfly;
    var standing = this.reduced || !st;
    var x = standing ? BUTTERFLY_HOME_X : st.x;
    var y = standing ? BUTTERFLY_HOME_Y : st.y;
    var anim = (!standing && st.mode === 'fly') ? 'ambient_butterfly_fly' : 'ambient_butterfly_rest';
    var frame = anim_frame(anim, null, standing ? 0 : this.elapsed, this.reduced);
    if (!frame) { return; }
    var f = this.frames && this.frames[frame];
    var w = f ? f.w : 9, h = f ? f.h : 7;
    this.sprite(frame, Math.round(x - w / 2), Math.round(y - h / 2), w, h);
};
