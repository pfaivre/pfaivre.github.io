// Start-direction hint (SPEC §2.1): the white chevron band that marks the
// first-step cell during placement. Covers the art/geometry contract, the
// pure layout/alpha helpers, a mock rasterization of the point-into-notch
// interlock through sprite_rot semantics, the draw path at unit level
// (through the real sprite_rot and a recording 2D context), and full-draw
// integration pinning the Renderer.draw call site.

const H = new Function('read_src', 'mjsToClassic', read_src('tests/test-fake-dom.js')
    + '\n;return { recording_canvas: recording_canvas, load_render_scope: load_render_scope };')(read_src, mjsToClassic);
const recording_canvas = H.recording_canvas;
const R = H.load_render_scope(read_src, mjsToClassic);

const FRAMES = E.SPRITES;
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

// A game renderer mid-placement: Toudou at (3,4) facing `dir`, real sprite
// frames so sprite_rot blits the real atlas rect, empty arrow grid.
function hint_renderer(dir) {
    const map = hand_map(15, 10, function() { return E.CELL_EMPTY; },
        { start: { x: 3, y: 4, dir: dir } });
    const r = new R.Renderer(recording_canvas());
    r.frames = FRAMES;
    r.atlas = { fakeAtlas: true };
    r.screen_name = 'game';
    r.set_map(map, R.new_run(map));
    return r;
}

// The first-step cell for a start at (3,4) facing `dir`.
function first_step(dir) {
    return { x: 3 + DX[dir], y: 4 + DY[dir], dir: dir };
}

// Parse sprites-pixel/start-chevron.px into a rows x cols opaque mask.
function start_chevron_art() {
    const lines = read_src('sprites-pixel/start-chevron.px').split('\n');
    const rows = lines.slice(lines.indexOf('rows:') + 1)
        .map(l => l.trim()).filter(l => l.length > 0);
    return rows.map(r => [...r].map(ch => ch === 'a'));
}

// drawImage log entries that blit the start-chevron atlas frame, parsed
// into { dst, eff, alpha } (dst = local dest rect, eff = rect through the
// recording CTM, alpha = globalAlpha at blit time).
function chevron_blits(r) {
    const f = FRAMES['start-chevron'];
    return r.canvas.calls.filter(c => c[0] === 'drawImage'
        && c[2] === f.x && c[3] === f.y && c[4] === f.w && c[5] === f.h)
        .map(c => {
            const ga = c.indexOf('ga');
            const eff = c.indexOf('eff');
            return { dst: c.slice(6, 10),
                eff: eff >= 0 ? c.slice(eff + 1, eff + 5) : null,
                alpha: c[ga + 1] };
        });
}

function assertRectClose(actual, expected, msg) {
    assertEqual(actual.length, expected.length, msg + ': rect length');
    for (let i = 0; i < expected.length; i++) {
        assertTrue(Math.abs(actual[i] - expected[i]) < 1e-9,
            msg + ': [' + i + '] expected ' + expected[i] + ', got ' + actual[i]);
    }
}

test('start-hint: start-chevron art matches the START_HINT geometry contract', () => {
    const art = start_chevron_art();
    assertEqual(art.length, R.START_HINT_DEPTH, 'frame depth == START_HINT_DEPTH');
    assertEqual(art[0].length, 16, 'frame width 16 (perpendicular to the direction)');
    // Point rows 0-2: centered ink runs of widths 2, 6, 12 (half-widths
    // 1, 3, 6). Notch rows 3-5: the matching empty middle profiles, ink on
    // both sides — so a point row and a notch row are complementary.
    const widths = [2, 6, 12];
    for (let r = 0; r < 3; r++) {
        const inks = art[r].map((v, c) => v ? c : -1).filter(c => c >= 0);
        assertEqual(inks.length, widths[r], 'point row ' + r + ': ink width');
        assertEqual(inks[0], (16 - widths[r]) / 2, 'point row ' + r + ': centered');
        assertEqual(inks[inks.length - 1] - inks[0] + 1, widths[r], 'point row ' + r + ': contiguous');
    }
    for (let r = 3; r < 6; r++) {
        const mid = widths[r - 3];
        const holes = art[r].map((v, c) => v ? -1 : c).filter(c => c >= 0);
        assertEqual(holes.length, mid, 'notch row ' + r + ': empty middle width');
        assertEqual(holes[0], (16 - mid) / 2, 'notch row ' + r + ': centered');
        assertEqual(holes[holes.length - 1] - holes[0] + 1, mid, 'notch row ' + r + ': contiguous');
    }
    // Spacing = frame depth - point depth: each point row pairs with the
    // next segment's notch row (proven by the rasterization test below).
    assertEqual(R.START_HINT_SPACING, R.START_HINT_DEPTH - 3,
        'spacing == depth - point depth (3 point rows)');
});

test('start-hint: start_hint_segments lays out integer world centers along the pointed direction', () => {
    const r = new R.Renderer(recording_canvas());
    for (let dir = 0; dir < 4; dir++) {
        const hint = first_step(dir);
        const cp = r.cell_px(hint.x, hint.y);
        const segs = R.start_hint_segments(hint, cp, r.cell);
        assertEqual(segs.length, R.START_HINT_CHEVRONS, 'dir ' + dir + ': segment count');
        const edgeX = cp.x - DX[dir] * r.cell / 2;
        const edgeY = cp.y - DY[dir] * r.cell / 2;
        for (let i = 0; i < segs.length; i++) {
            const step = R.START_HINT_INSET + R.START_HINT_DEPTH / 2 + i * R.START_HINT_SPACING;
            assertEqual(segs[i].x, edgeX + DX[dir] * step,
                'dir ' + dir + ' seg ' + i + ': x on the direction axis');
            assertEqual(segs[i].y, edgeY + DY[dir] * step,
                'dir ' + dir + ' seg ' + i + ': y on the direction axis');
            assertTrue(Number.isInteger(segs[i].x) && Number.isInteger(segs[i].y),
                'dir ' + dir + ' seg ' + i + ': integer world center');
            assertEqual(segs[i].rot, dir * 90, 'dir ' + dir + ' seg ' + i + ': right-angle rotation');
        }
    }
    assertEqual(R.START_HINT_INSET + R.START_HINT_DEPTH / 2, 1,
        'first segment center sits 1px past the shared edge');
});

test('start-hint: chevron segments interlock point-into-notch — no gaps, no shared pixels', () => {
    // Mock rasterization through sprite_rot semantics (text.mjs): integer
    // center, right-angle rotation about the center, frame drawn centered.
    // A world unit square is painted by art pixel (r, c) iff its center,
    // inverse-rotated about the blit center, lands in that pixel's local
    // rect (column c: x in [c-8, c-7]; row r: y in [r-3, r-2]).
    const art = start_chevron_art();
    const COLS = art[0].length, ROWS = art.length;
    function raster(cx, cy, rot, out) {
        const th = rot * Math.PI / 180;
        const cos = Math.round(Math.cos(th)), sin = Math.round(Math.sin(th));
        for (let X = cx - 12; X <= cx + 12; X++) {
            for (let Y = cy - 12; Y <= cy + 12; Y++) {
                const wx = X + 0.5 - cx, wy = Y + 0.5 - cy;
                const lx = wx * cos + wy * sin;
                const ly = -wx * sin + wy * cos;
                const c = Math.floor(lx + COLS / 2), r = Math.floor(ly + ROWS / 2);
                if (c < 0 || c >= COLS || r < 0 || r >= ROWS) { continue; }
                if (!art[r][c]) { continue; }
                const key = X + ',' + Y;
                out.set(key, (out.get(key) || 0) + 1);
            }
        }
    }
    const r = new R.Renderer(recording_canvas());
    for (let dir = 0; dir < 4; dir++) {
        const hint = first_step(dir);
        const cp = r.cell_px(hint.x, hint.y);
        const segs = R.start_hint_segments(hint, cp, r.cell);
        const coverage = new Map();
        for (const s of segs) { raster(Math.round(s.x), Math.round(s.y), s.rot, coverage); }
        let worst = 0;
        for (const v of coverage.values()) { if (v > worst) { worst = v; } }
        assertEqual(worst, 1, 'dir ' + dir + ': no pixel composited twice');
        // To (along, perp) unit indices relative to the shared-edge
        // midpoint: along = px past the edge along the pointed direction,
        // perp = px across it (the perp axis is dir rotated +90°).
        const edgeX = cp.x - DX[dir] * r.cell / 2;
        const edgeY = cp.y - DY[dir] * r.cell / 2;
        const cells = new Map();
        for (const key of coverage.keys()) {
            const parts = key.split(',');
            const wx = +parts[0] + 0.5 - edgeX, wy = +parts[1] + 0.5 - edgeY;
            const a = Math.round(wx * DX[dir] + wy * DY[dir] - 0.5);
            const p = Math.round(-wx * DY[dir] + wy * DX[dir] - 0.5);
            const k = a + ',' + p;
            cells.set(k, (cells.get(k) || 0) + coverage.get(key));
        }
        const rowInk = a => {
            let n = 0;
            for (let p = -8; p <= 7; p++) { n += cells.get(a + ',' + p) || 0; }
            return n;
        };
        // Solid interlock: between the first and last segment centers
        // (along units 1..9), every perpendicular pixel is painted by
        // exactly one segment — point row and notch row are complementary.
        for (let a = 1; a <= 9; a++) {
            for (let p = -8; p <= 7; p++) {
                assertEqual(cells.get(a + ',' + p) || 0, 1,
                    'dir ' + dir + ' along ' + a + ' perp ' + p + ': exactly one segment paints it');
            }
        }
        // Continuous band: every along unit from the trailing notch
        // (a = -2, on Toudou's side) to the point tip (a = 12) has ink.
        for (let a = -2; a <= 12; a++) {
            assertTrue(rowInk(a) > 0, 'dir ' + dir + ' along ' + a + ': band is continuous');
        }
        // The point faces along the pointed direction: the tip tapers
        // (12, 6, 2 px wide) toward higher along; the trailing notch opens
        // toward Toudou (14, 10, 4 px of side ink).
        assertEqual(rowInk(10), 12, 'dir ' + dir + ': point base row');
        assertEqual(rowInk(11), 6, 'dir ' + dir + ': point middle row');
        assertEqual(rowInk(12), 2, 'dir ' + dir + ': point tip row');
        assertEqual(rowInk(0), 14, 'dir ' + dir + ': trailing notch row nearest the cell');
        assertEqual(rowInk(-1), 10, 'dir ' + dir + ': trailing notch middle row');
        assertEqual(rowInk(-2), 4, 'dir ' + dir + ': trailing notch row nearest Toudou');
    }
});

test('start-hint: the opacity wave travels along the pointed direction and rests under reduced motion', () => {
    // Peak of segment i at elapsed = (PI/2 + i*PHASE) * WAVE_MS / (2*PI):
    // seg 0 near 250ms, seg 3 near 775ms — the peak moves away from Toudou.
    const at = t => [0, 1, 2, 3].map(i => R.start_hint_alpha(i, t, false));
    const a250 = at(250), a775 = at(775);
    assertTrue(a250[0] > a250[3], 'at 250ms the peak is at the Toudou end');
    assertTrue(a775[3] > a775[0], 'at 775ms the peak has traveled to the far end');
    for (const t of [0, 123, 250, 500, 775, 999]) {
        for (let i = 0; i < R.START_HINT_CHEVRONS; i++) {
            const a = R.start_hint_alpha(i, t, false);
            assertTrue(a >= R.START_HINT_ALPHA_MIN - 1e-9 && a <= R.START_HINT_ALPHA_MAX + 1e-9,
                't=' + t + ' seg ' + i + ': alpha within [MIN, MAX]');
        }
    }
    for (let i = 0; i < R.START_HINT_CHEVRONS; i++) {
        assertEqual(R.start_hint_alpha(i, 437, true), R.START_HINT_ALPHA_MAX,
            'reduced motion rests at the cap (seg ' + i + ')');
    }
});

test('start-hint: draw_start_hint blits four chevrons through sprite_rot and restores ctx state', () => {
    for (let dir = 0; dir < 4; dir++) {
        const r = hint_renderer(dir);
        r.elapsed = 250;
        r.reduced = false;
        r.canvas.calls.length = 0;
        r.draw_start_hint(r.ctx);
        const blits = chevron_blits(r);
        assertEqual(blits.length, R.START_HINT_CHEVRONS, 'dir ' + dir + ': four chevron blits');
        const hint = first_step(dir);
        const segs = R.start_hint_segments(hint, r.cell_px(hint.x, hint.y), r.cell);
        for (let i = 0; i < blits.length; i++) {
            // sprite_rot draws the frame centered at the segment center.
            assertDeepEqual(blits[i].dst, [-8, -3, 16, 6],
                'dir ' + dir + ' seg ' + i + ': centered dest rect');
            assertEqual(blits[i].alpha, R.start_hint_alpha(i, 250, false),
                'dir ' + dir + ' seg ' + i + ': wave alpha');
            // Effective rect through the recording CTM (translate + rotate):
            // the 16x6 frame lands 6x16 along the direction for dir 1/3 and
            // 16x6 across it for dir 0/2, centered on the segment center.
            const along = (dir === 1 || dir === 3);
            const ew = along ? 6 : 16, eh = along ? 16 : 6;
            assertRectClose(blits[i].eff, [segs[i].x - ew / 2, segs[i].y - eh / 2, ew, eh],
                'dir ' + dir + ' seg ' + i + ': eff rect centered on the segment center');
        }
        assertEqual(r.ctx.globalAlpha, 1, 'dir ' + dir + ': globalAlpha restored');
    }
    // No hint -> no blits, no ctx calls at all.
    const r = hint_renderer(1);
    r.run.state = 'running';
    r.canvas.calls.length = 0;
    r.draw_start_hint(r.ctx);
    assertEqual(r.canvas.calls.length, 0, 'no ctx calls at all without a hint');
    // Reduced motion rests at the cap.
    const r2 = hint_renderer(1);
    r2.reduced = true;
    r2.canvas.calls.length = 0;
    r2.draw_start_hint(r2.ctx);
    const reduced = chevron_blits(r2);
    assertEqual(reduced.length, R.START_HINT_CHEVRONS, 'reduced motion still blits the band');
    for (const b of reduced) {
        assertEqual(b.alpha, R.START_HINT_ALPHA_MAX, 'reduced motion rests at the cap');
    }
    // The layout is world-space: a fractional board zoom (applied by the
    // outer draw CTM — a named SPEC §7.1 exception) changes no blit.
    const r3 = hint_renderer(1);
    r3.canvas.calls.length = 0;
    r3.draw_start_hint(r3.ctx);
    const base = chevron_blits(r3).map(b => b.dst.concat([b.alpha]));
    r3.boardZoom = 1.5;
    r3.canvas.calls.length = 0;
    r3.draw_start_hint(r3.ctx);
    assertDeepEqual(chevron_blits(r3).map(b => b.dst.concat([b.alpha])), base,
        'fractional board zoom leaves the world-space blits untouched');
});

test('start-hint: the full draw shows the band during placement only (Renderer.draw call site)', () => {
    for (let dir = 0; dir < 4; dir++) {
        const r = hint_renderer(dir);
        r.elapsed = 250;
        r.canvas.calls.length = 0;
        r.draw(16);
        const blits = chevron_blits(r);
        assertEqual(blits.length, R.START_HINT_CHEVRONS,
            'dir ' + dir + ': the full draw blits the four chevrons');
        for (let i = 0; i < blits.length; i++) {
            assertEqual(blits[i].alpha, R.start_hint_alpha(i, 250, false),
                'dir ' + dir + ' seg ' + i + ': wave alpha through the full draw');
        }
        // A placed arrow in the first-step cell takes over: no band.
        const step = first_step(dir);
        r.run.arrows[step.y][step.x] = dir;
        r.canvas.calls.length = 0;
        r.draw(16);
        assertEqual(chevron_blits(r).length, 0,
            'dir ' + dir + ': no band where the player placed an arrow');
        // Once the run starts, the hop frames show the direction.
        r.run.arrows[step.y][step.x] = -1;
        r.run.state = 'running';
        r.canvas.calls.length = 0;
        r.draw(16);
        assertEqual(chevron_blits(r).length, 0, 'dir ' + dir + ': no band once the run starts');
    }
});
