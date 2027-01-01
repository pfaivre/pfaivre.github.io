function modalFlowFixture(options) {
    const opts = options || {};
    const calls = [];
    let modal = opts.modal === undefined ? null : opts.modal;
    let focus = opts.focus === undefined ? 'old-focus' : opts.focus;
    const dims = { w: 320, h: 240, s: 2 };
    const frameValue = { x: 5, y: 7 };
    const renderer = {
        text_line_height: scale => {
            calls.push(['line_height', scale]);
            return 17;
        }
    };
    const AGLayout = {
        modal: (w, h, scale, content, wrap, lineHeight) => {
            calls.push(['layout', w, h, scale, content.title, content.stars, content.text,
                content.extra, content.buttons.map(button => button.label), lineHeight]);
            const lines = wrap(content.text, 100);
            const maxScroll = Math.max(0, 400 - h);
            return {
                x: 1, y: 2, w: 300, h: 200,
                titleY0: 10, titleLineH: 20, lines,
                textX: 21, contentTop: 30, contentViewportH: 100,
                contentH: 100 + maxScroll, maxScroll,
                buttons: content.buttons.map((button, index) => (
                    { x: 10 + index * 50, y: 150, w: 40, h: 20 }
                ))
            };
        },
        to_canvas: (point, frame) => {
            calls.push(['to_canvas', point, frame]);
            return { x: point.x + frame.x, y: point.y + frame.y };
        }
    };
    const api = E.createModalFlow({
        AGLayout,
        AGGestures: E.AGGestures,
        audio: { sfx: kind => { calls.push(['sfx', kind]); } },
        get_modal: () => modal,
        set_modal: value => {
            modal = value;
            calls.push(['modal', value ? 'open' : null]);
        },
        set_focus_action: value => { focus = value; calls.push(['focus', value]); },
        get_renderer: () => renderer,
        fw: () => { calls.push(['fw']); return dims.w; },
        fh: () => { calls.push(['fh']); return dims.h; },
        ui_s: () => { calls.push(['ui_s']); return dims.s; },
        ts: value => { calls.push(['ts', value]); return value * 2; },
        frame: () => { calls.push(['frame']); return frameValue; },
        wrap_text: (text, maxW) => {
            calls.push(['wrap', text, maxW]);
            return [{ text: 'wrapped', y: 40 }];
        }
    });
    return {
        api, calls,
        getModal: () => modal,
        getFocus: () => focus,
        setModal: value => { modal = value; },
        setDims: (w, h, s) => { dims.w = w; dims.h = h; dims.s = s; }
    };
}

function modalFlowCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

test('modal flow: open preserves title normalization, layout, widgets, and initial focus', () => {
    const f = modalFlowFixture({});
    const modal = {
        title: 'Title', stars: 2, text: 'Body', extra: [{ text: 'Extra' }],
        buttons: [{ label: 'OK', accent: true }, { label: 'Cancel' }]
    };
    f.api.open_modal(modal);
    assertEqual(f.getModal(), modal);
    assertDeepEqual(modal.titleLines, ['Title']);
    assertEqual(modal.x, 1);
    assertEqual(modal.y, 2);
    assertEqual(modal.w, 300);
    assertEqual(modal.h, 200);
    assertEqual(modal.titleY0, 10);
    assertEqual(modal.titleLineH, 20);
    assertDeepEqual(modal.lines, [{ text: 'wrapped', y: 40 }]);
    assertDeepEqual(modal.widgets, [
        { action: 'modal_0', x: 10, y: 150, w: 40, h: 20, label: 'OK', accent: true },
        { action: 'modal_1', x: 60, y: 150, w: 40, h: 20, label: 'Cancel', accent: false }
    ]);
    assertEqual(f.getFocus(), 'modal_0');
    assertDeepEqual(f.calls.slice(0, 7), [
        ['fw'], ['fh'], ['ui_s'], ['ts', 1], ['line_height', 2],
        ['layout', 320, 240, 2, ['Title'], 2, 'Body', [{ text: 'Extra' }], ['OK', 'Cancel'], 17],
        ['wrap', 'Body', 100]
    ]);
    assertDeepEqual(f.calls.slice(7), [['modal', 'open'], ['focus', 'modal_0']]);
});

test('modal flow: array titles retain identity and empty buttons clear focus', () => {
    const f = modalFlowFixture({ focus: 'modal_1' });
    const title = ['First', 'Second'];
    const modal = { title, text: 'Body', buttons: [] };
    f.api.open_modal(modal);
    assertEqual(modal.titleLines, title);
    assertDeepEqual(modal.widgets, []);
    assertEqual(f.getFocus(), null);
    const layout = modalFlowCalls(f.calls, 'layout')[0];
    assertEqual(layout[4], title);
    assertEqual(layout[9], 17);
});

test('modal flow: scroll targets clamp to the modal maxScroll and animate', () => {
    const f = modalFlowFixture({});
    const modal = { title: 'Notes', buttons: [{ label: 'Fermer' }] };
    f.api.open_modal(modal);
    assertEqual(modal.layoutKey, '320x240x2');
    assertEqual(modal.maxScroll, 160);
    assertEqual(modal.scrollOffset, 0);
    assertEqual(modal.textX, 21);
    assertEqual(modal.contentTop, 30);
    assertEqual(modal.contentViewportH, 100);
    // Wheel-style scrolls set an animated TARGET, clamped to [0, maxScroll];
    // the offset itself advances on the per-frame update.
    assertEqual(f.api.scroll_modal_by(40), 40);
    assertEqual(modal.scrollOffset, 0, 'the offset does not jump on the wheel');
    assertEqual(f.api.scroll_modal_by(1000), 160, 'target clamped at maxScroll');
    assertEqual(f.api.scroll_modal_to(-5), 0, 'target clamped at 0');
    assertEqual(f.api.scroll_modal_to(60), 60);
    f.api.update_scroll(16, false);
    assertTrue(modal.scrollOffset > 0 && modal.scrollOffset < 60,
        'the offset lerps toward the target: ' + modal.scrollOffset);
    for (let i = 0; i < 100; i++) { f.api.update_scroll(16, false); }
    assertEqual(modal.scrollOffset, 60, 'the offset converges on the target');
    // Reduced motion jumps straight to the target.
    f.api.scroll_modal_to(100);
    f.api.update_scroll(16, true);
    assertEqual(modal.scrollOffset, 100);
    const idle = modalFlowFixture({});
    assertEqual(idle.api.scroll_modal_by(10), 0, 'no modal: no-op');
    assertEqual(idle.api.scroll_modal_to(10), 0);
    idle.api.update_scroll(16, false);
});

test('modal flow: ensure re-layouts on resize and clamps the scroll offset', () => {
    const f = modalFlowFixture({});
    const modal = { title: 'Notes', buttons: [{ label: 'Fermer' }] };
    f.api.open_modal(modal);
    f.api.scroll_modal_to(60);
    for (let i = 0; i < 100; i++) { f.api.update_scroll(16, false); }
    assertEqual(modal.scrollOffset, 60);
    // Unchanged dimensions: ensure only reads the dims — no wrap, no layout.
    f.calls.length = 0;
    f.api.ensure_modal_layout();
    assertDeepEqual(f.calls, [['fw'], ['fh'], ['ui_s']]);
    assertEqual(modal.scrollOffset, 60);
    // A resized frame re-runs the layout around the modal's own spec.
    f.setDims(500, 300, 2);
    f.calls.length = 0;
    f.api.ensure_modal_layout();
    assertDeepEqual(f.calls.slice(0, 3), [['fw'], ['fh'], ['ui_s']]);
    assertEqual(modalFlowCalls(f.calls, 'layout').length, 1);
    assertEqual(modalFlowCalls(f.calls, 'layout')[0][1], 500);
    assertEqual(modal.layoutKey, '500x300x2');
    assertEqual(modal.maxScroll, 100);
    assertEqual(modal.scrollOffset, 60, 'still inside the new range');
    // A shrink that eliminates the overflow clamps the offset to 0.
    f.setDims(500, 500, 2);
    f.api.ensure_modal_layout();
    assertEqual(modal.maxScroll, 0);
    assertEqual(modal.scrollOffset, 0);
    // Guide modals and modals not opened through open_modal are skipped.
    f.setModal({ guide: true, titleLines: ['Guide'] });
    f.calls.length = 0;
    f.api.ensure_modal_layout();
    assertDeepEqual(f.calls, []);
    f.setModal({ buttons: [] });
    f.api.ensure_modal_layout();
    assertDeepEqual(f.calls, []);
    f.setModal(null);
    f.api.ensure_modal_layout();
    assertDeepEqual(f.calls, []);
});

test('modal flow: a resize during an active drag drops the gesture and clamps the offset', () => {
    const f = modalFlowFixture({});
    const modal = { title: 'Notes', buttons: [{ label: 'Fermer' }] };
    f.api.open_modal(modal);
    assertEqual(modal.maxScroll, 160);
    // Drag past the bottom edge: rubber-band overscroll.
    f.api.modal_drag_begin(100, 100, 0);
    f.api.modal_drag_move(-200, 10);
    assertTrue(modal.scrollOffset > modal.maxScroll, 'overscrolled: ' + modal.scrollOffset);
    // Resize so the content now fits (maxScroll 0) while the drag is held.
    f.setDims(500, 500, 2);
    f.api.ensure_modal_layout();
    assertEqual(modal.maxScroll, 0, 'the new geometry fits');
    assertEqual(modal.scrollOffset, 0, 'the stale offset is clamped away');
    // The drag is dropped: further moves do nothing and the release
    // starts no fling; later frames keep the offset put.
    f.api.modal_drag_move(-300, 20);
    assertEqual(modal.scrollOffset, 0, 'the dropped drag no longer moves the offset');
    assertEqual(f.api.modal_drag_end(30, true), false, 'no drag left to end');
    for (let i = 0; i < 10; i++) { f.api.update_scroll(16, false); }
    assertEqual(modal.scrollOffset, 0, 'the offset stays put on later frames');
});

test('modal flow: a resize during snap-back clamps the offset and stops the motion', () => {
    const f = modalFlowFixture({});
    const modal = { title: 'Notes', buttons: [{ label: 'Fermer' }] };
    f.api.open_modal(modal);
    f.api.modal_drag_begin(100, 100, 0);
    f.api.modal_drag_move(-200, 10);
    assertTrue(modal.scrollOffset > modal.maxScroll, 'overscrolled: ' + modal.scrollOffset);
    f.api.modal_drag_end(20, false); // no fling: snap-back owns the position
    const beforeSnap = modal.scrollOffset;
    f.api.update_scroll(16, false);
    assertTrue(modal.scrollOffset !== beforeSnap, 'the snap-back was in flight');
    // Resize mid-snap: the motion is dropped and the offset clamps.
    f.setDims(500, 500, 2);
    f.api.ensure_modal_layout();
    assertEqual(modal.maxScroll, 0);
    assertEqual(modal.scrollOffset, 0);
    for (let i = 0; i < 10; i++) { f.api.update_scroll(16, false); }
    assertEqual(modal.scrollOffset, 0, 'no motion survives the resize');
});

test('modal flow: drag adapters drop a stranded drag when the modal closed mid-gesture', () => {
    const f = modalFlowFixture({});
    const modal = { title: 'Notes', buttons: [{ label: 'Fermer' }] };
    f.api.open_modal(modal);
    f.api.modal_drag_begin(100, 100, 0);
    f.api.modal_drag_move(-200, 10);
    assertTrue(modal.scrollOffset > modal.maxScroll, 'overscrolled mid-drag');
    // Escape closes the modal while the pointer is still down.
    f.setModal(null);
    assertEqual(f.api.modal_drag_end(20, true), false, 'no modal: no fling start');
    // The gesture must not stay in 'dragging' mode: with the modal back,
    // the per-frame update clamps the offset instead of freezing it
    // overscrolled (a stranded drag would keep it out of range forever).
    f.setModal(modal);
    f.api.update_scroll(16, false);
    assertTrue(modal.scrollOffset >= 0 && modal.scrollOffset <= modal.maxScroll,
        'offset back inside the range: ' + modal.scrollOffset);
    // Same guarantee through the cancel adapter.
    f.api.modal_drag_begin(100, 100, 0);
    f.api.modal_drag_move(-200, 10);
    f.setModal(null);
    f.api.modal_drag_cancel();
    f.setModal(modal);
    f.api.update_scroll(16, false);
    assertTrue(modal.scrollOffset >= 0 && modal.scrollOffset <= modal.maxScroll,
        'cancel also drops the stranded drag: ' + modal.scrollOffset);
});

test('modal flow: drags rubber-band past the edges and fling on release', () => {
    const f = modalFlowFixture({});
    const modal = { title: 'Notes', buttons: [{ label: 'Fermer' }] };
    f.api.open_modal(modal);
    // Drag down past the top edge: rubber-band resistance, not a hard clamp.
    f.api.modal_drag_begin(100, 100, 0);
    f.api.modal_drag_move(160, 10);
    assertTrue(modal.scrollOffset < 0, 'overscroll above the top: ' + modal.scrollOffset);
    assertTrue(modal.scrollOffset > -60, 'resistance reduces the travel');
    // Release with velocity: a fling starts (mode reported by the gesture).
    f.api.modal_drag_move(200, 20);
    f.api.modal_drag_move(240, 30);
    const wasDragging = f.api.modal_drag_end(40, true);
    assertEqual(wasDragging, true);
    // The fling keeps moving the offset on subsequent frames.
    const before = modal.scrollOffset;
    f.api.update_scroll(16, false);
    assertTrue(modal.scrollOffset !== before, 'the fling advances the offset');
    // Eventually it springs back into [0, maxScroll].
    for (let i = 0; i < 400; i++) { f.api.update_scroll(16, false); }
    assertTrue(modal.scrollOffset >= 0 && modal.scrollOffset <= modal.maxScroll,
        'rests inside the range: ' + modal.scrollOffset);
    // Cancel clamps an active overscroll immediately.
    f.api.modal_drag_begin(100, 100, 0);
    f.api.modal_drag_move(-100, 10);
    assertTrue(modal.scrollOffset > modal.maxScroll, 'overscroll below the bottom');
    f.api.modal_drag_cancel();
    assertEqual(modal.scrollOffset, modal.maxScroll, 'cancel clamps to maxScroll');
});

test('modal flow: activation captures iris origin before clearing and invoking callbacks', () => {
    const f = modalFlowFixture({});
    let callbackState;
    const modal = {
        buttons: [{
            label: 'Next', wantsOrigin: true,
            fn: origin => { callbackState = { origin, modal: f.getModal(), focus: f.getFocus() }; }
        }],
        widgets: [{ x: 10, y: 20, w: 8, h: 6 }]
    };
    f.setModal(modal);
    f.api.activate_modal_button(0);
    assertDeepEqual(callbackState, { origin: { x: 19, y: 30 }, modal: null, focus: 'old-focus' });
    assertDeepEqual(f.calls, [
        ['sfx', 'click'], ['frame'],
        ['to_canvas', { x: 14, y: 23 }, { x: 5, y: 7 }],
        ['modal', null]
    ]);
});

test('modal flow: keepOpen, missing widgets, and invalid buttons preserve activation policy', () => {
    const f = modalFlowFixture({});
    const origins = [];
    const modal = {
        buttons: [
            { label: 'Guide', keepOpen: true, fn: origin => { origins.push(origin); } },
            { label: 'Missing', wantsOrigin: true, fn: origin => { origins.push(origin); } }
        ],
        widgets: [({ x: 0, y: 0, w: 10, h: 10 })]
    };
    f.setModal(modal);
    f.api.activate_modal_button(0);
    assertEqual(f.getModal(), modal);
    assertDeepEqual(origins, [null]);
    assertDeepEqual(f.calls, [['sfx', 'click']]);
    f.calls.length = 0;
    f.api.activate_modal_button(1);
    assertEqual(f.getModal(), null);
    assertDeepEqual(origins, [null, null]);
    assertDeepEqual(f.calls, [['sfx', 'click'], ['modal', null]]);
    const invalid = modalFlowFixture({ modal: { buttons: [] } });
    invalid.api.activate_modal_button(4);
    assertEqual(invalid.getModal(), null);
    assertDeepEqual(invalid.calls, [['sfx', 'click'], ['modal', null]]);
    const idle = modalFlowFixture({});
    idle.api.activate_modal_button(0);
    assertDeepEqual(idle.calls, []);
});

test('modal flow: app, loaders, offline shell, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    const menu = read_src('src/ui/menu-actions.mjs');
    assertTrue(app.includes("import { createModalFlow } from './modal-flow.mjs';"));
    assertTrue(app.includes('var AGModalFlow = createModalFlow({'));
    assertTrue(app.includes('get_modal: function() { return modal; }'));
    assertTrue(app.includes('set_modal: function(value) { modal = value; }'));
    assertTrue(app.includes('set_focus_action: function(value) { focus_action = value; }'));
    assertTrue(app.includes('AGModalFlow: AGModalFlow'));
    assertTrue(menu.includes('AGModalFlow.activate_modal_button('));
    assertTrue(menu.includes('AGModalFlow.open_modal({'));
    ['open_modal', 'activate_modal_button'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const guide = index.indexOf('src="src/ui/guide-flow.mjs"');
    const modal = index.indexOf('src="src/ui/modal-flow.mjs"');
    const actions = index.indexOf('src="src/ui/game-actions.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(guide >= 0 && modal > guide && actions > modal && entry > actions);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/modal-flow.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/guide-flow.mjs'") < sw.indexOf("'./src/ui/modal-flow.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/modal-flow.mjs'") < sw.indexOf("'./src/ui/game-actions.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/modal-flow.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/modal-flow.mjs`'));
});
