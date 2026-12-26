function modalFlowFixture(options) {
    const opts = options || {};
    const calls = [];
    let modal = opts.modal === undefined ? null : opts.modal;
    let focus = opts.focus === undefined ? 'old-focus' : opts.focus;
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
            return {
                x: 1, y: 2, w: 300, h: 200,
                titleY0: 10, titleLineH: 20, lines,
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
        audio: { click: () => { calls.push(['click']); } },
        get_modal: () => modal,
        set_modal: value => {
            modal = value;
            calls.push(['modal', value ? 'open' : null]);
        },
        set_focus_action: value => { focus = value; calls.push(['focus', value]); },
        get_renderer: () => renderer,
        fw: () => { calls.push(['fw']); return 320; },
        fh: () => { calls.push(['fh']); return 240; },
        ui_s: () => { calls.push(['ui_s']); return 2; },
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
        setModal: value => { modal = value; }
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
        ['click'], ['frame'],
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
    assertDeepEqual(f.calls, [['click']]);
    f.calls.length = 0;
    f.api.activate_modal_button(1);
    assertEqual(f.getModal(), null);
    assertDeepEqual(origins, [null, null]);
    assertDeepEqual(f.calls, [['click'], ['modal', null]]);
    const invalid = modalFlowFixture({ modal: { buttons: [] } });
    invalid.api.activate_modal_button(4);
    assertEqual(invalid.getModal(), null);
    assertDeepEqual(invalid.calls, [['click'], ['modal', null]]);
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
