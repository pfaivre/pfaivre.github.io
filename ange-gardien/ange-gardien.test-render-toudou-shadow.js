// Test cases: the M12 slice 7 Toudou ground shadow (SPEC §9.5) + the slice 7b
// static lift (TOUDOU_LIFT — the whole pair raised in the tile) — the shared
// ground_shadow blob painted per-frame on the GROUND point under Toudou:
// rest geometry at his drawn feet, painted under his sprite; mid-hop the
// blob stays on the ground while he lifts, shrinking + fading with height;
// reduced motion keeps the full static blob; no blob during the poof (he is
// a cloud), the plunge (over water) or when hidden; mid-glide the blob
// follows the interpolated ground point; the blob never inks outside the
// board; and the shared-helper refactor pin — the baked item shadows still
// bake through Renderer.ground_shadow with their exact geometry. Drives the
// REAL set_map -> draw() pipeline headless through the transform-aware fake
// DOM (ange-gardien.test-fake-dom.js): the recording context evaluates the
// blob's translate/squash transforms, so these tests pin EFFECTIVE geometry,
// not raw pre-transform arguments. Run by ange-gardien.test.js (gjs) — do not
// run standalone.

const H = new Function('read_src', read_src('ange-gardien.test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src);

// the real frames table (the case-file wrapper receives SPRITES_SRC)
const FRAMES = new Function(SPRITES_SRC + '\n;return SPRITES;')();

function assertClose(actual, expected, msg) {
    assertTrue(Math.abs(actual - expected) < 1e-9,
        (msg ? msg + ': ' : '') + 'expected ' + expected + ', got ' + actual);
}

// a renderer on a small empty map with the REAL frames table + a truthy fake
// atlas, driven through the REAL set_map -> draw() pipeline
function shadow_renderer(w, h, startX, startY, opts) {
    opts = opts || {};
    const map = hand_map(w, h, function() { return E.CELL_EMPTY; },
        { start: { x: startX, y: startY, dir: 1 }, coins: opts.coins });
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    r.atlas = { fakeAtlas: true }; // truthy: drawImage only records
    r.screen_name = 'game';
    r.set_map(map, R.new_run(map));
    return r;
}

// the Toudou shadow blob in the MAIN canvas log: the only radial gradient
// painted per-frame on the main context (build_bg's gradients live on the
// offscreen bg canvas) — logged as createRadialGradient -> arc -> fill
function shadow_entries(r) {
    const calls = r.canvas.calls;
    for (let i = 0; i < calls.length; i++) {
        if (calls[i][0] === 'createRadialGradient') {
            return { index: i, grad: calls[i], arc: calls[i + 1], fill: calls[i + 2] };
        }
    }
    return null;
}
// effective (transform-applied) blob geometry from an arc log entry:
// ['arc', x, y, r, a0, a1, 'eff', ex, ey, erx, ery]
function arc_eff(arc) {
    assertEqual(arc[0], 'arc', 'entry shape premise');
    assertEqual(arc[6], 'eff', 'arc carries its effective geometry');
    return { x: arc[7], y: arc[8], rx: arc[9], ry: arc[10] };
}
// effective dest rect of a drawImage log entry (the 'eff' marker)
function effOf(call) {
    const i = call.indexOf('eff');
    return i < 0 ? null : call.slice(i + 1, i + 5);
}
// index of an atlas sprite blit by frame name, at or after fromIdx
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
    const cp = r.cell_px(1, 1); // the start cell center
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
    // painted UNDER Toudou: the blob fill precedes his sprite blit
    const si = sprite_blit_idx(r, frameName, sh.index);
    assertTrue(si > sh.index, 'shadow painted before (under) the Toudou sprite');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[0], Math.round(cp.x - f.w / 2), 'sprite blit centered on the cell');
    assertEqual(se[1], Math.round(cp.y - f.w / 2 - R.TOUDOU_LIFT), 'sprite blit raised by the lift');
});

test('render: M12 slice 7 — mid-hop: he lifts, the shadow STAYS on the ground and shrinks + fades', () => {
    const r = shadow_renderer(4, 3, 1, 1);
    r.run.state = 'running';
    r.acc = R.SIM_STEP_MS / 2; // t01 = 0.5 -> the hop arc at its peak
    r.draw(16);
    const cp = r.cell_px(1, 1);
    const hopPeak = r.cell * 0.38;
    const hop = Math.round(Math.sin(Math.PI * 0.5) * hopPeak);
    assertTrue(hop > 0, 'test premise: mid-step hop lifts him');
    // Toudou himself is lifted by the hop (hop-cycle frame)
    const frameName = R.anim_frame_phase('toudou_hop', r.toudou_dir_name(), 0.5, false) || 'toudou-air';
    const si = sprite_blit_idx(r, frameName, 0);
    assertTrue(si >= 0, 'the hop frame is drawn');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[1], Math.round(cp.y - hop - FRAMES[frameName].w / 2 - R.TOUDOU_LIFT), 'sprite lifted by the hop (plus the static lift)');
    // ...but the shadow stays on the ground point, at the feet line
    const sh = shadow_entries(r);
    assertTrue(!!sh, 'the shadow is still painted mid-hop');
    const eff = arc_eff(sh.arc);
    assertEqual(eff.x, Math.round(cp.x), 'no lateral drift');
    assertEqual(eff.y, Math.round(cp.y + FRAMES[frameName].w / 2 - R.TOUDOU_LIFT), 'shadow stays at the ground feet line');
    // shrunk + faded by shK = lift / hop peak (the tuning knobs)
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
    // the sprite itself is raised by the same lift — the pair pin (thermos
    // review 2026-12-22: reduced motion keeps the static positioning)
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
    r.acc = R.SIM_STEP_MS; // t01 = 1 -> no hop arc, only the win pulse
    r.toudou_anim('toudou_win');
    r.elapsed = 80; // |sin(80/160)| > 0 -> a positive win pulse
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
    r.acc = R.SIM_STEP_MS / 2; // t01 = 0.5 -> e = 0.5 (symmetric ease)
    r.draw(16);
    const sh = shadow_entries(r);
    assertTrue(!!sh, 'the shadow is painted mid-glide');
    const eff = arc_eff(sh.arc);
    assertEqual(eff.x, Math.round((from.x + to.x) / 2), 'shadow x follows the glide midpoint');
    assertEqual(eff.y, Math.round(from.y + 12 - R.TOUDOU_LIFT), 'shadow y stays on the row feet line (raised by the lift)');
});

test('render: M12 slice 7 — no shadow during the poof, the plunge, or when hidden', () => {
    // poof: Toudou is a cloud, no ground contact
    const r = shadow_renderer(4, 3, 1, 1);
    r.toudou.poof = { x: 80, y: 80, t: 0 };
    r.draw(16);
    assertEqual(shadow_entries(r), null, 'poof: no ground shadow (he is a cloud)');
    // plunge: he leaves the ground (jump over the edge, over water)
    const r2 = shadow_renderer(4, 3, 1, 1);
    r2.toudou.lastX = 80; r2.toudou.lastY = 80;
    r2.start_plunge(0, 1, 1);
    r2.draw(0);
    assertEqual(shadow_entries(r2), null, 'plunge takeoff: no ground shadow');
    r2.plunge.t = R.PLUNGE_HOP_MS / 2;
    r2.draw(0);
    assertEqual(shadow_entries(r2), null, 'mid-plunge: still no shadow');
    // hidden after a FINAL plunge (sunk, game over)
    const r3 = shadow_renderer(4, 3, 1, 1);
    r3.toudouHidden = true;
    r3.draw(16);
    assertEqual(shadow_entries(r3), null, 'hidden: no shadow');
});

test('render: M12 slice 7 — the blob never inks outside the board (south-west corner cell)', () => {
    const r = shadow_renderer(3, 2, 0, 1); // start on the south-west corner cell
    r.draw(16);
    const sh = shadow_entries(r);
    const eff = arc_eff(sh.arc);
    const cp = r.cell_px(0, 1);
    assertEqual(eff.x, Math.round(cp.x), 'blob on the corner cell center x');
    assertTrue(eff.x - eff.rx >= r.ox, 'left rim inside the board');
    assertTrue(eff.x + eff.rx <= r.ox + r.map.w * r.cell, 'right rim inside the board');
    assertTrue(eff.y - eff.ry >= r.oy, 'top rim inside the board');
    // south row: with the slice-7b lift the bottom rim lands exactly
    // TOUDOU_LIFT px above the board's bottom edge (the gradient is fully
    // transparent at the rim) — no clip needed. 7 pinned literally
    // (thermos review 2026-12-22) so a retune fails deliberately.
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
    // sprite center raised by exactly L
    const si = sprite_blit_idx(r, frameName, 0);
    assertTrue(si >= 0, 'idle sprite drawn');
    const se = effOf(r.canvas.calls[si]);
    assertEqual(se[1] + f.h / 2, Math.round(cp.y - L), 'sprite center raised by exactly the lift');
    // shadow center raised by the SAME L and still centered at his drawn feet
    const sh = shadow_entries(r);
    const eff = arc_eff(sh.arc);
    assertEqual(eff.y, Math.round(cp.y + f.w / 2 - L), 'shadow raised by the same lift');
    assertEqual(eff.y, se[1] + f.h, 'shadow center still exactly at his drawn feet (sprite bottom edge)');
    // the halo follows him (positioned relative to the drawn py; haloBob = 0 at elapsed 0)
    const hi = sprite_blit_idx(r, 'halo', 0);
    assertTrue(hi >= 0, 'halo drawn');
    const he = effOf(r.canvas.calls[hi]);
    const hf = FRAMES['halo'];
    assertEqual(he[1], Math.round(cp.y - L - f.h / 2 - hf.h - 1), 'halo raised with him');
});

test('render: M12 slice 7 — the shared ground_shadow still bakes the item shadows (coin pin)', () => {
    const r = shadow_renderer(4, 3, 1, 1, { coins: { '2,1': 1 } });
    // the board log carries the baked coin blob through the shared helper
    const arcs = r.board.calls.filter((c) => c[0] === 'arc');
    assertTrue(arcs.length >= 1, 'a baked item shadow arc exists on the board');
    const coinArc = arcs.find((a) => a[9] === 6 && a[10] === 3);
    assertTrue(!!coinArc, 'coin blob keeps its rx 6 / ry 3 geometry through the shared helper');
    const cpp = r.cell_px(2, 1);
    assertEqual(coinArc[7], Math.round(cpp.x), 'coin blob x unchanged');
    assertEqual(coinArc[8], Math.round(cpp.y + 10 - R.COIN_LIFT), 'coin blob y at the shared COIN_LIFT');
});

test('render: M12 slice 7 — no decoded frame: the blob is skipped (the placeholder size would ink outside the board)', () => {
    // load_sprites failure shape: NO atlas -> NO frames ({} + null), so every
    // call site takes its missing-sprite path (render.js load_sprites).
    // Thermos review 2026-12-22: with the cell*1.28 placeholder ts2 the blob
    // bottom rim landed past the board's bottom edge on the south row.
    const r = shadow_renderer(3, 2, 0, 1); // south-west corner cell
    r.frames = {};
    r.atlas = null;
    r.draw(16);
    assertEqual(shadow_entries(r), null,
        'no ground blob without a real frame (the magenta placeholder still draws, the blob does not)');
});

test('render: M12 slice 7f — the per-frame coin sprite is raised by COIN_LIFT too (not just the baked blob)', () => {
    const r = shadow_renderer(4, 3, 1, 1, { coins: { '2,1': 1 } });
    r.reduced = true; // bob = 0 + the spin collapses to its first frame: exact geometry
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
