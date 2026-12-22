
const H = new Function('read_src', read_src('ange-gardien.test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src);

const FRAMES = new Function(SPRITES_SRC + '\n;return SPRITES;')();

function assertClose(actual, expected, msg) {
    assertTrue(Math.abs(actual - expected) < 1e-9,
        (msg ? msg + ': ' : '') + 'expected ' + expected + ', got ' + actual);
}

function shadow_renderer(w, h, startX, startY, opts) {
    opts = opts || {};
    const map = hand_map(w, h, function() { return E.CELL_EMPTY; },
        { start: { x: startX, y: startY, dir: 1 }, coins: opts.coins });
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    r.atlas = { fakeAtlas: true };
    r.screen_name = 'game';
    r.set_map(map, R.new_run(map));
    return r;
}

function shadow_entries(r) {
    const calls = r.canvas.calls;
    for (let i = 0; i < calls.length; i++) {
        if (calls[i][0] === 'createRadialGradient') {
            return { index: i, grad: calls[i], arc: calls[i + 1], fill: calls[i + 2] };
        }
    }
    return null;
}
function arc_eff(arc) {
    assertEqual(arc[0], 'arc', 'entry shape premise');
    assertEqual(arc[6], 'eff', 'arc carries its effective geometry');
    return { x: arc[7], y: arc[8], rx: arc[9], ry: arc[10] };
}
function effOf(call) {
    const i = call.indexOf('eff');
    return i < 0 ? null : call.slice(i + 1, i + 5);
}
function sprite_blit_idx(r, name, fromIdx) {
    const f = FRAMES[name];
    const calls = r.canvas.calls;
    for (let i = fromIdx || 0; i < calls.length; i++) {
        const c = calls[i];
        if (c[0] === 'drawImage' && c[1] === r.atlas && c[2] === f.x && c[3] === f.y &&
            c[4] === f.w && c[5] === f.h) { return i; }
    }
    return -1;
}

test('render: M12 slice 7 — rest: the blob sits at his drawn feet, painted UNDER the sprite', () => {
    const r = shadow_renderer(4, 3, 1, 1);
    r.draw(16);
    const sh = shadow_entries(r);
    assertTrue(!!sh, 'a ground shadow blob is painted on the main canvas');
    assertEqual(sh.arc[0], 'arc', 'gradient followed by its arc');
    assertEqual(sh.fill[0], 'fill', 'arc followed by its fill');
    const cp = r.cell_px(1, 1);
    const frameName = R.anim_frame('toudou_idle', null, 0, false);
    const f = FRAMES[frameName];
    assertEqual(f.w, 24, 'test premise: the idle frame is 24px wide');
    const eff = arc_eff(sh.arc);
    assertEqual(eff.x, Math.round(cp.x), 'blob centered on the cell center x');
    assertEqual(eff.y, Math.round(cp.y + f.w / 2 - R.TOUDOU_LIFT), 'blob centered at his drawn feet (raised by the slice-7b lift)');
    assertEqual(eff.rx, R.TOUDOU_SHADOW_RX, 'rest half-width = the tuning knob');
    assertEqual(eff.ry, R.TOUDOU_SHADOW_RY, 'rest half-height = the tuning knob');
    assertEqual(sh.fill[1], 'radial', 'blob filled with the radial gradient');
    assertClose(sh.fill[2], 1, 'no fade at rest');
    const si = sprite_blit_idx(r, frameName, sh.index);
    assertTrue(si > sh.index, 'shadow painted before (under) the Toudou sprite');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[0], Math.round(cp.x - f.w / 2), 'sprite blit centered on the cell');
    assertEqual(se[1], Math.round(cp.y - f.w / 2 - R.TOUDOU_LIFT), 'sprite blit raised by the lift');
});

test('render: M12 slice 7 — mid-hop: he lifts, the shadow STAYS on the ground and shrinks + fades', () => {
    const r = shadow_renderer(4, 3, 1, 1);
    r.run.state = 'running';
    r.acc = R.SIM_STEP_MS / 2;
    r.draw(16);
    const cp = r.cell_px(1, 1);
    const hopPeak = r.cell * 0.38;
    const hop = Math.round(Math.sin(Math.PI * 0.5) * hopPeak);
    assertTrue(hop > 0, 'test premise: mid-step hop lifts him');
    const frameName = R.anim_frame_phase('toudou_hop', r.toudou_dir_name(), 0.5, false) || 'toudou-air';
    const si = sprite_blit_idx(r, frameName, 0);
    assertTrue(si >= 0, 'the hop frame is drawn');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[1], Math.round(cp.y - hop - FRAMES[frameName].w / 2 - R.TOUDOU_LIFT), 'sprite lifted by the hop (plus the static lift)');
    const sh = shadow_entries(r);
    assertTrue(!!sh, 'the shadow is still painted mid-hop');
    const eff = arc_eff(sh.arc);
    assertEqual(eff.x, Math.round(cp.x), 'no lateral drift');
    assertEqual(eff.y, Math.round(cp.y + FRAMES[frameName].w / 2 - R.TOUDOU_LIFT), 'shadow stays at the ground feet line');
    const shK = Math.min(1, hop / hopPeak);
    const scale = 1 - R.TOUDOU_SHADOW_SHRINK * shK;
    assertEqual(eff.rx, Math.max(1, Math.round(R.TOUDOU_SHADOW_RX * scale)), 'rx shrunk by the knob ratio');
    assertEqual(eff.ry, Math.max(1, Math.round(R.TOUDOU_SHADOW_RY * scale)), 'ry shrunk by the knob ratio');
    assertTrue(eff.rx < R.TOUDOU_SHADOW_RX, 'visibly smaller at the hop peak');
    assertClose(sh.fill[2], 1 - R.TOUDOU_SHADOW_FADE * shK, 'alpha faded by the knob ratio');
    assertTrue(sh.fill[2] < 1, 'visibly faded at the hop peak');
});

test('render: M12 slice 7 — reduced motion: full-size static blob, no hop shrink', () => {
    const r = shadow_renderer(4, 3, 1, 1);
    r.reduced = true;
    r.run.state = 'running';
    r.acc = R.SIM_STEP_MS / 2;
    r.draw(16);
    const sh = shadow_entries(r);
    assertTrue(!!sh, 'the shadow is painted under reduced motion too');
    const eff = arc_eff(sh.arc);
    const cp = r.cell_px(1, 1);
    assertEqual(eff.rx, R.TOUDOU_SHADOW_RX, 'full rest radii (no hop under reduced motion)');
    assertEqual(eff.ry, R.TOUDOU_SHADOW_RY, 'full rest half-height');
    assertClose(sh.fill[2], 1, 'no fade');
    assertEqual(eff.y, Math.round(cp.y + 12 - R.TOUDOU_LIFT), 'still at the feet line (raised by the lift)');
    const frameName = R.anim_frame('toudou_idle', null, 0, true);
    const si = sprite_blit_idx(r, frameName, 0);
    assertTrue(si >= 0, 'the idle sprite is drawn under reduced motion');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[1], Math.round(cp.y - FRAMES[frameName].w / 2 - 7),
        'sprite raised by the literal lift under reduced motion');
    assertEqual(eff.y, se[1] + FRAMES[frameName].h, 'blob still exactly at his drawn feet');
});

test('render: M12 slice 7 — the win pulse lifts him and shrinks the shadow with him', () => {
    const r = shadow_renderer(4, 3, 1, 1);
    r.run.state = 'won';
    r.acc = R.SIM_STEP_MS;
    r.toudou_anim('toudou_win');
    r.elapsed = 80;
    r.draw(16);
    const cp = r.cell_px(1, 1);
    const winPulse = Math.round(Math.abs(Math.sin(80 / 160)) * r.cell * 0.14);
    assertTrue(winPulse > 0, 'test premise: the pulse lifts him');
    const frameName = R.anim_frame('toudou_win', r.toudou_dir_name(), 0, false);
    const si = sprite_blit_idx(r, frameName, 0);
    assertTrue(si >= 0, 'the win frame is drawn');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[1], Math.round(cp.y - winPulse - FRAMES[frameName].w / 2 - R.TOUDOU_LIFT), 'sprite lifted by the pulse (plus the static lift)');
    const sh = shadow_entries(r);
    const eff = arc_eff(sh.arc);
    assertEqual(eff.y, Math.round(cp.y + FRAMES[frameName].w / 2 - R.TOUDOU_LIFT), 'shadow stays on the ground');
    const shK = Math.min(1, winPulse / (r.cell * 0.38));
    const scale = 1 - R.TOUDOU_SHADOW_SHRINK * shK;
    assertEqual(eff.rx, Math.max(1, Math.round(R.TOUDOU_SHADOW_RX * scale)), 'rx shrunk by the pulse');
    assertTrue(eff.rx < R.TOUDOU_SHADOW_RX, 'smaller than at rest');
    assertClose(sh.fill[2], 1 - R.TOUDOU_SHADOW_FADE * shK, 'faded by the pulse');
});

test('render: M12 slice 7 — mid-glide: the shadow follows the interpolated ground point', () => {
    const r = shadow_renderer(4, 3, 1, 1);
    r.run.state = 'running';
    const from = r.cell_px(1, 1), to = r.cell_px(2, 1);
    r.toudou.fx = from.x; r.toudou.fy = from.y;
    r.toudou.tx = to.x; r.toudou.ty = to.y;
    r.acc = R.SIM_STEP_MS / 2;
    r.draw(16);
    const sh = shadow_entries(r);
    assertTrue(!!sh, 'the shadow is painted mid-glide');
    const eff = arc_eff(sh.arc);
    assertEqual(eff.x, Math.round((from.x + to.x) / 2), 'shadow x follows the glide midpoint');
    assertEqual(eff.y, Math.round(from.y + 12 - R.TOUDOU_LIFT), 'shadow y stays on the row feet line (raised by the lift)');
});

test('render: M12 slice 7 — no shadow during the poof, the plunge, or when hidden', () => {
    const r = shadow_renderer(4, 3, 1, 1);
    r.toudou.poof = { x: 80, y: 80, t: 0 };
    r.draw(16);
    assertEqual(shadow_entries(r), null, 'poof: no ground shadow (he is a cloud)');
    const r2 = shadow_renderer(4, 3, 1, 1);
    r2.toudou.lastX = 80; r2.toudou.lastY = 80;
    r2.start_plunge(0, 1, 1);
    r2.draw(0);
    assertEqual(shadow_entries(r2), null, 'plunge takeoff: no ground shadow');
    r2.plunge.t = R.PLUNGE_HOP_MS / 2;
    r2.draw(0);
    assertEqual(shadow_entries(r2), null, 'mid-plunge: still no shadow');
    const r3 = shadow_renderer(4, 3, 1, 1);
    r3.toudouHidden = true;
    r3.draw(16);
    assertEqual(shadow_entries(r3), null, 'hidden: no shadow');
});

test('render: M12 slice 7 — the blob never inks outside the board (south-west corner cell)', () => {
    const r = shadow_renderer(3, 2, 0, 1);
    r.draw(16);
    const sh = shadow_entries(r);
    const eff = arc_eff(sh.arc);
    const cp = r.cell_px(0, 1);
    assertEqual(eff.x, Math.round(cp.x), 'blob on the corner cell center x');
    assertTrue(eff.x - eff.rx >= r.ox, 'left rim inside the board');
    assertTrue(eff.x + eff.rx <= r.ox + r.map.w * r.cell, 'right rim inside the board');
    assertTrue(eff.y - eff.ry >= r.oy, 'top rim inside the board');
    assertEqual(eff.y + eff.ry, r.oy + r.map.h * r.cell - 7,
        'bottom rim exactly 7 px (the pinned lift) above the board bottom edge (transparent there)');
});

test('render: M12 slice 7b — the whole pair is raised by TOUDOU_LIFT together (sprite, shadow, halo)', () => {
    const r = shadow_renderer(4, 3, 1, 1);
    r.draw(16);
    const cp = r.cell_px(1, 1);
    const L = R.TOUDOU_LIFT;
    assertTrue(L > 0, 'test premise: a positive lift knob');
    assertEqual(L, 7, 'TOUDOU_LIFT pinned to its owner-tuned value (thermos review 2026-12-22: retuning must fail this test deliberately)');
    const frameName = R.anim_frame('toudou_idle', null, 0, false);
    const f = FRAMES[frameName];
    const si = sprite_blit_idx(r, frameName, 0);
    assertTrue(si >= 0, 'idle sprite drawn');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[1] + f.h / 2, Math.round(cp.y - L), 'sprite center raised by exactly the lift');
    const sh = shadow_entries(r);
    const eff = arc_eff(sh.arc);
    assertEqual(eff.y, Math.round(cp.y + f.w / 2 - L), 'shadow raised by the same lift');
    assertEqual(eff.y, se[1] + f.h, 'shadow center still exactly at his drawn feet (sprite bottom edge)');
    const hi = sprite_blit_idx(r, 'halo', 0);
    assertTrue(hi >= 0, 'halo drawn');
    const he = effOf(r.canvas.calls[hi]);
    const hf = FRAMES['halo'];
    assertEqual(he[1], Math.round(cp.y - L - f.h / 2 - hf.h - 1), 'halo raised with him');
});

test('render: M12 slice 7 — the shared ground_shadow still bakes the item shadows (coin pin)', () => {
    const r = shadow_renderer(4, 3, 1, 1, { coins: { '2,1': 1 } });
    const arcs = r.board.calls.filter((c) => c[0] === 'arc');
    assertTrue(arcs.length >= 1, 'a baked item shadow arc exists on the board');
    const coinArc = arcs.find((a) => a[9] === 6 && a[10] === 3);
    assertTrue(!!coinArc, 'coin blob keeps its rx 6 / ry 3 geometry through the shared helper');
    const cpp = r.cell_px(2, 1);
    assertEqual(coinArc[7], Math.round(cpp.x), 'coin blob x unchanged');
    assertEqual(coinArc[8], Math.round(cpp.y + 10 - R.COIN_LIFT), 'coin blob y at the shared COIN_LIFT');
});

test('render: M12 slice 7 — no decoded frame: the blob is skipped (the placeholder size would ink outside the board)', () => {
    const r = shadow_renderer(3, 2, 0, 1);
    r.frames = {};
    r.atlas = null;
    r.draw(16);
    assertEqual(shadow_entries(r), null,
        'no ground blob without a real frame (the magenta placeholder still draws, the blob does not)');
});

test('render: M12 slice 7f — the per-frame coin sprite is raised by COIN_LIFT too (not just the baked blob)', () => {
    const r = shadow_renderer(4, 3, 1, 1, { coins: { '2,1': 1 } });
    r.reduced = true;
    r.draw(16);
    assertEqual(R.COIN_LIFT, 7, 'COIN_LIFT pinned to its owner-tuned value (thermos review 2026-12-22)');
    const cpp = r.cell_px(2, 1);
    const spinFrames = R.ANIMS['coin_spin_1'].frames;
    const f0 = FRAMES[spinFrames[0]];
    const si = sprite_blit_idx(r, spinFrames[0], 0);
    assertTrue(si >= 0, 'the coin sprite is drawn on the main canvas');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[0], Math.round(cpp.x - f0.w / 2), 'coin sprite centered on the cell x');
    assertEqual(se[1], Math.round(cpp.y - f0.h / 2 - 7), 'coin sprite raised by the literal COIN_LIFT');
});
