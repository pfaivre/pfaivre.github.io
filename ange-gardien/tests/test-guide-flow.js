function guideFlowFixture(options) {
    const opts = options || {};
    const calls = [];
    const pages = opts.pages || [
        { id: 'first', group: 'general', title: 'First page', text: 'First text',
            scene: { w: E.GUIDE_SCENE_COLS, h: E.GUIDE_SCENE_ROWS,
                worldW: E.GUIDE_SCENE_COLS * E.CELL, worldH: E.GUIDE_SCENE_ROWS * E.CELL,
                items: [] } },
        { id: 'second', group: 'toggle', title: 'Second page', text: 'Second text', scene: null }
    ];
    const save = opts.save || { seen: {} };
    const map = opts.map || { tier: 0 };
    let modal = opts.modal === undefined ? null : opts.modal;
    let focus = opts.focus === undefined ? 'modal_0' : opts.focus;
    let hover = opts.hover === undefined ? 'old-hover' : opts.hover;
    let pressed = opts.pressed === undefined ? 'old-pressed' : opts.pressed;
    let blocked = !!opts.blocked;
    let width = opts.width === undefined ? 320 : opts.width;
    let height = opts.height === undefined ? 240 : opts.height;
    let scale = opts.scale === undefined ? 1.5 : opts.scale;
    let due = (opts.due || []).slice();
    const renderer = {
        hover_cell: { x: 2, y: 3 },
        guide_open: false,
        cancel_pan: () => { calls.push(['cancel_pan']); },
        text_line_height: (value, big) => {
            calls.push(['line_height', value, !!big]);
            return value * 10 + (big ? 1 : 0);
        }
    };
    const scroll = {
        cancel: () => { calls.push(['scroll_cancel']); }
    };
    const AGGuide = {
        TITLE: 'Guide title',
        pages: group => {
            calls.push(['pages', group]);
            return group === 'missing' ? [] : pages;
        },
        seen: (target, id) => {
            calls.push(['seen', id]);
            return !!target.seen[id];
        },
        due: (currentMap, target) => {
            calls.push(['due', currentMap, target]);
            return due.slice();
        },
        mark_seen: (target, id) => {
            calls.push(['mark_seen', id]);
            if (target.seen[id]) { return false; }
            target.seen[id] = true;
            return true;
        },
        mark_viewed: (target, groups) => {
            calls.push(['mark_viewed', Object.assign({}, groups)]);
            let changed = false;
            Object.keys(groups).forEach(id => {
                if (groups[id] && !target.seen[id]) {
                    target.seen[id] = true;
                    changed = true;
                }
            });
            return changed;
        }
    };
    const AGLayout = {
        guide: (w, h, guideScale, content, wrap, lineHeight) => {
            const lines = wrap(content.text, 200, 2);
            calls.push(['layout', w, h, guideScale, content.title, content.subtitle,
                content.titleLineH, content.subtitleLineH, content.pageLabel,
                content.preview, lineHeight, lines]);
            return {
                x: 1, y: 2, w: 300, h: 220,
                titleY: 10, subtitleY: 20,
                preview: content.preview ? { x: 20, y: 30, w: 120, h: 60 } : null,
                textX: 30, lines: lines.map((text, index) => ({ text, y: 50 + index * 10 })),
                pageY: 180, headerW: opts.headerW, textW: 240,
                buttons: content.buttons.map((button, index) => (
                    { x: 10 + index * 100, y: 190, w: 90, h: 24 }
                ))
            };
        }
    };
    const api = E.createGuideFlow({
        AGGuide,
        AGLayout,
        scroll_gesture: scroll,
        input_blocked: () => { calls.push(['blocked']); return blocked; },
        get_save: () => save,
        get_map: () => map,
        get_modal: () => modal,
        set_modal: value => {
            modal = value;
            calls.push(['modal', value ? value.group || 'generic' : null]);
        },
        get_focus_action: () => focus,
        set_focus_action: value => { focus = value; calls.push(['focus', value]); },
        set_hover_action: value => { hover = value; calls.push(['hover', value]); },
        set_pressed_action: value => { pressed = value; calls.push(['pressed', value]); },
        get_renderer: () => renderer,
        fw: () => width,
        fh: () => height,
        guide_scale: () => { calls.push(['scale']); return scale; },
        wrap_text: (text, maxW, textScale) => {
            calls.push(['wrap', text, maxW, textScale]);
            return [text];
        },
        announce: message => { calls.push(['announce', message]); },
        announce_level: () => { calls.push(['announce_level']); },
        persist: () => { calls.push(['persist']); }
    });
    return {
        api, calls, save, map, pages, renderer,
        getModal: () => modal,
        getFocus: () => focus,
        getHover: () => hover,
        getPressed: () => pressed,
        setBlocked: value => { blocked = value; },
        setWidth: value => { width = value; },
        setScale: value => { scale = value; },
        setDue: value => { due = value.slice(); },
        setFocus: value => { focus = value; },
        setModal: value => { modal = value; }
    };
}

function guideFlowCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

test('guide flow: manual open preserves layout, geometry, announcements, and focus', () => {
    const f = guideFlowFixture({});
    f.api.open_guide('all', true);
    const modal = f.getModal();
    assertEqual(modal.guide, true);
    assertEqual(modal.group, 'all');
    assertEqual(modal.manual, true);
    assertEqual(modal.pageIndex, 0);
    assertDeepEqual(modal.titleLines, ['Guide title', 'First page']);
    assertEqual(modal.pageLabel, '1 / 2');
    assertEqual(modal.layoutKey, '320|240|1.5|0');
    assertEqual(modal.textScale, 2);
    assertEqual(modal.titleScale, 3);
    assertEqual(modal.subtitleScale, 2);
    assertEqual(modal.headerW, 240);
    assertDeepEqual(modal.viewedGroups, { general: true });
    assertDeepEqual(modal.buttons.map(button => button.label), ['Fermer', 'Suivant']);
    assertDeepEqual(modal.widgets.map(widget => widget.action), ['modal_0', 'modal_1']);
    assertDeepEqual(modal.widgets.map(widget => widget.scale), [2, 2]);
    assertEqual(modal.scene, f.pages[0].scene);
    assertEqual(f.renderer.guide_open, true);
    assertEqual(f.renderer.hover_cell, null);
    assertEqual(f.getFocus(), 'modal_1');
    assertDeepEqual(f.calls.slice(0, 4), [
        ['pages', 'all'], ['scroll_cancel'], ['cancel_pan'], ['modal', 'all']
    ]);
    assertDeepEqual(guideFlowCalls(f.calls, 'announce'), [
        ['announce', 'First page. First text']
    ]);
    const layout = guideFlowCalls(f.calls, 'layout')[0];
    assertDeepEqual(layout.slice(1), [320, 240, 1.5, 'Guide title', 'First page', 31, 21,
        '1 / 2', { worldW: E.GUIDE_SCENE_COLS * E.CELL, worldH: E.GUIDE_SCENE_ROWS * E.CELL },
        20, ['First text']]);
    const count = guideFlowCalls(f.calls, 'layout').length;
    f.api.ensure_guide_layout();
    assertEqual(guideFlowCalls(f.calls, 'layout').length, count);
    f.setFocus('modal_0');
    f.setWidth(400);
    f.api.ensure_guide_layout();
    assertEqual(guideFlowCalls(f.calls, 'layout').length, count + 1);
    assertEqual(f.getFocus(), 'modal_0');
    assertEqual(f.getModal().layoutKey, '400|240|1.5|0');
});

test('guide flow: the layout spec carries the stamped scene world size', () => {
    // Thermos review: guide-flow used to re-derive worldW/worldH from the
    // scene dims x CELL (with canonical fallbacks) — a second copy of the
    // geometry contract, and a renderer import in the UI layer. guide.mjs
    // scene() stamps w/h + worldW/worldH once; the flow passes the stamped
    // size straight through to AGLayout.guide.
    const real = E.AGGuide.pages('all')[0].scene;   // a real stamped scene
    const f = guideFlowFixture({ pages: [
        { id: 'real', group: 'general', title: 'Real', text: 'Text', scene: real },
        { id: 'wide', group: 'general', title: 'Wide', text: 'Text',
            scene: { w: 5, h: 2, worldW: 5 * E.CELL, worldH: 2 * E.CELL, items: [] } },
        { id: 'plain', group: 'general', title: 'Plain', text: 'Text', scene: null }
    ] });
    f.api.open_guide('all', true);
    // Captured layout call: ['layout', w, h, scale, title, subtitle, titleLineH,
    // subtitleLineH, pageLabel, spec.preview, lineHeight, lines] — preview at 9.
    const first = guideFlowCalls(f.calls, 'layout')[0];
    assertDeepEqual(first[9], { worldW: real.worldW, worldH: real.worldH },
        'a real guide scene flows through with its stamped world size');
    f.api.set_guide_page(1);
    let layouts = guideFlowCalls(f.calls, 'layout');
    assertDeepEqual(layouts[layouts.length - 1][9], { worldW: 5 * E.CELL, worldH: 2 * E.CELL },
        'a custom-dims scene passes its own stamped size, not a hardcoded 4x3');
    f.api.set_guide_page(2);
    layouts = guideFlowCalls(f.calls, 'layout');
    assertEqual(layouts[layouts.length - 1][9], null, 'a page without a scene passes no preview');
});

test('guide flow: page controls clamp, navigate, and close with viewed-group persistence', () => {
    const f = guideFlowFixture({});
    f.api.open_guide('all', true);
    f.api.set_guide_page(1);
    assertEqual(f.getModal().pageIndex, 1);
    assertDeepEqual(f.getModal().buttons.map(button => button.label), ['Précédent', 'Compris']);
    assertDeepEqual(f.getModal().viewedGroups, { general: true, toggle: true });
    assertEqual(f.getModal().preview, null);
    assertEqual(f.getModal().scene, null);
    const announcements = guideFlowCalls(f.calls, 'announce').length;
    const layouts = guideFlowCalls(f.calls, 'layout').length;
    f.api.set_guide_page(99);
    assertEqual(guideFlowCalls(f.calls, 'announce').length, announcements);
    assertEqual(guideFlowCalls(f.calls, 'layout').length, layouts);
    f.api.set_guide_page(-10);
    assertEqual(f.getModal().pageIndex, 0);
    f.getModal().buttons[1].fn();
    assertEqual(f.getModal().pageIndex, 1);
    f.getModal().buttons[0].fn();
    assertEqual(f.getModal().pageIndex, 0);
    f.getModal().buttons[0].fn();
    assertEqual(f.getModal(), null);
    assertEqual(f.renderer.guide_open, false);
    assertEqual(f.getFocus(), null);
    assertEqual(f.getHover(), null);
    assertEqual(f.getPressed(), null);
    assertDeepEqual(f.save.seen, { general: true, toggle: true });
    assertEqual(guideFlowCalls(f.calls, 'persist').length, 1);
    assertEqual(guideFlowCalls(f.calls, 'announce_level').length, 0);
    f.api.open_guide('all', true);
    f.getModal().buttons[1].fn();
    f.getModal().buttons[1].fn();
    assertEqual(f.getModal(), null);
    assertEqual(guideFlowCalls(f.calls, 'persist').length, 1, 'unchanged viewed groups do not persist again');
});

test('guide flow: automatic queues wait for transitions and chain after dismissal', () => {
    const f = guideFlowFixture({ blocked: true, due: ['general', 'toggle'] });
    f.api.queue_guides();
    assertEqual(f.getModal(), null);
    assertEqual(guideFlowCalls(f.calls, 'blocked').length, 1);
    f.setBlocked(false);
    f.api.open_next_guide();
    assertEqual(f.getModal().group, 'general');
    assertEqual(f.getModal().manual, false);
    f.api.close_guide();
    assertEqual(f.getModal().group, 'toggle');
    assertEqual(f.getModal().manual, false);
    assertEqual(guideFlowCalls(f.calls, 'announce_level').length, 0);
    f.api.close_guide();
    assertEqual(f.getModal(), null);
    assertDeepEqual(f.save.seen, { general: true, toggle: true });
    assertEqual(guideFlowCalls(f.calls, 'persist').length, 2);
    assertEqual(guideFlowCalls(f.calls, 'announce_level').length, 1);
    f.setDue(['general', 'toggle']);
    f.api.queue_guides();
    assertEqual(f.getModal(), null);
    assertEqual(guideFlowCalls(f.calls, 'pages').length, 2,
        'already-seen queued guides are discarded without opening');
});

test('guide flow: clearing, missing pages, and generic modals are safe no-ops', () => {
    const f = guideFlowFixture({ blocked: true, due: ['general'] });
    f.api.queue_guides();
    f.api.clear_guides();
    f.setBlocked(false);
    const calls = f.calls.length;
    f.api.open_next_guide();
    assertEqual(f.calls.length, calls);
    f.api.open_guide('missing', true);
    assertDeepEqual(f.calls.slice(calls), [['pages', 'missing']]);
    const generic = { guide: false, pageIndex: 0, pages: [] };
    f.setModal(generic);
    const before = f.calls.length;
    assertEqual(f.api.guide_page(), null);
    f.api.ensure_guide_layout();
    f.api.set_guide_page(1);
    f.api.close_guide();
    assertEqual(f.calls.length, before);
    assertEqual(f.getModal(), generic);
});

test('guide flow: app, loaders, offline shell, and font audit delegate to the module', () => {
    const app = read_src('src/ui/app.mjs');
    const frame = read_src('src/ui/frame-flow.mjs');
    const menu = read_src('src/ui/menu-actions.mjs');
    assertTrue(app.includes("import { createGuideFlow } from './guide-flow.mjs';"));
    assertTrue(app.includes('var AGGuideFlow = createGuideFlow({'));
    assertTrue(app.includes('guide_page: AGGuideFlow.guide_page'));
    assertTrue(app.includes('close_guide: AGGuideFlow.close_guide'));
    assertTrue(app.includes('set_guide_page: AGGuideFlow.set_guide_page'));
    assertTrue(app.includes('AGGuideFlow: AGGuideFlow'));
    assertTrue(menu.includes('AGGuideFlow.open_guide(\'all\', true)'));
    assertTrue(app.includes('queue_guides: AGGuideFlow.queue_guides'));
    assertTrue(frame.includes('AGGuideFlow.open_next_guide()'));
    assertTrue(frame.includes('AGGuideFlow.ensure_guide_layout()'));
    assertTrue(!app.includes('var guide_queue'));
    ['guide_page', 'layout_guide', 'ensure_guide_layout', 'announce_guide_page',
        'open_guide', 'open_next_guide', 'queue_guides', 'set_guide_page',
        'guide_previous', 'guide_next', 'close_guide'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const game = index.indexOf('src="src/ui/game-screen.mjs"');
    const flow = index.indexOf('src="src/ui/guide-flow.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(game >= 0 && flow > game && entry > flow);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/guide-flow.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/game-screen.mjs'") < sw.indexOf("'./src/ui/guide-flow.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/guide-flow.mjs'") < sw.indexOf("'./src/ui/app.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/guide-flow.mjs'"));
});
