function gameRecorder(options) {
    const calls = [];
    const ctx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        fillRect: (...args) => { calls.push(['fillRect', ctx.fillStyle, ...args]); },
        strokeRect: (...args) => { calls.push(['strokeRect', ctx.strokeStyle, ctx.lineWidth, ...args]); }
    };
    const target = {
        ctx,
        elapsed: options.elapsed === undefined ? 0 : options.elapsed,
        deck_flash: options.deckFlash === undefined ? 0 : options.deckFlash
    };
    const renderer = new Proxy(target, {
        get: (object, property) => {
            if (property in object) { return object[property]; }
            return (...args) => { calls.push([property, ...args]); };
        }
    });
    return { renderer, calls };
}

function gameRun(overrides) {
    return Object.assign({
        katana_stock: 2,
        stock: [1, 2, 3, 4],
        time_total: 60,
        time_left: 30,
        stock_wild: 0
    }, overrides);
}

function gameLayout() {
    return {
        timerBar: { x: 100, y: 20, w: 200, h: 12 },
        wild: { x: 20, y: 40 }
    };
}

function gameFixture(options) {
    const widgets = options.widgets || [];
    const scale = options.scale === undefined ? 1 : options.scale;
    const record = gameRecorder(options);
    const screen = E.createGameScreen({
        current_layout: () => options.layout,
        widget_by_action: action => widgets.find(widget => widget.action === action) || null,
        ux: value => Math.round(value * scale),
        ts: value => Math.max(1, Math.round(value * scale)),
        get_run: () => options.run,
        get_map: () => options.map,
        get_selected: () => options.selected,
        arrow_angle_for: dir => dir * 90
    });
    return { screen, renderer: record.renderer, calls: record.calls };
}

function gameCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

test('game screen: tools preserve icons, badges, overlays, selection, and focus', () => {
    const widgets = Array.from({ length: 5 }, (_, index) => ({
        action: 'tool_' + index,
        x: index * 50,
        y: 50,
        w: 40,
        h: 40
    }));
    widgets[0].hover = true;
    widgets[1].disabled = true;
    widgets[2].focused = true;
    widgets.push({ action: 'launch_stop' }, { action: 'levels' });
    const layout = gameLayout();
    const f = gameFixture({
        layout,
        widgets,
        run: gameRun({ katana_stock: Infinity }),
        map: { time: 60 },
        selected: { type: 'katana' }
    });
    f.screen.draw_game_chrome(f.renderer);
    assertEqual(f.calls[0][0], 'draw_chrome');
    assertTrue(f.calls[0][1] === layout);
    const sprites = gameCalls(f.calls, 'sprite');
    assertEqual(sprites.filter(call => call[1] === 'ui-slot-wood').length, 5);
    assertEqual(sprites.filter(call => call[1] === 'katana').length, 1);
    assertDeepEqual(gameCalls(f.calls, 'sprite_rot').map(call => call[4]), [0, 90, 180, 270]);
    assertDeepEqual(gameCalls(f.calls, 'draw_text_left_sh').map(call => call[3]), ['1', '2', '3', '4', '∞']);
    assertDeepEqual(gameCalls(f.calls, 'fillRect').map(call => call[1]), [
        'rgba(255,255,255,0.10)',
        'rgba(8,14,26,0.55)',
        '#0f3350',
        '#6cc47a'
    ]);
    assertDeepEqual(gameCalls(f.calls, 'strokeRect').map(call => call[1]), ['#ffd166', '#ffffff', '#f2c14e']);
    assertDeepEqual(gameCalls(f.calls, 'draw_button').map(call => call[1].action), ['launch_stop', 'levels']);
});

test('game screen: timer, flash, wild stock, and map-time fallback are preserved', () => {
    const low = gameFixture({
        layout: gameLayout(),
        widgets: [],
        run: gameRun({ time_total: 100, time_left: 5, stock_wild: 2 }),
        map: { time: 60 },
        selected: { type: 'arrow', dir: 0 },
        elapsed: 100,
        deckFlash: 200
    });
    low.screen.draw_game_chrome(low.renderer);
    const lowFills = gameCalls(low.calls, 'fillRect');
    assertDeepEqual(lowFills.map(call => call[1]), ['#0f3350', '#d84b3b']);
    assertEqual(lowFills[1][4], 10);
    assertEqual(gameCalls(low.calls, 'draw_text_sh')[0][3], '5 s');
    assertDeepEqual(gameCalls(low.calls, 'strokeRect').map(call => call[1]), ['#ffd166']);
    assertTrue(gameCalls(low.calls, 'sprite').some(call => call[1] === 'arrow-small'));
    assertDeepEqual(gameCalls(low.calls, 'draw_text_left_sh').map(call => call[3]), ['+2']);

    const fallback = gameFixture({
        layout: gameLayout(),
        widgets: [],
        run: gameRun({ time_total: 0, time_left: 40 }),
        map: { time: 80 },
        selected: { type: 'arrow', dir: 0 }
    });
    fallback.screen.draw_game_chrome(fallback.renderer);
    const fallbackFills = gameCalls(fallback.calls, 'fillRect');
    assertDeepEqual(fallbackFills.map(call => call[1]), ['#0f3350', '#6cc47a']);
    assertEqual(fallbackFills[1][4], 99);
    assertEqual(gameCalls(fallback.calls, 'draw_text_sh')[0][3], '40 s');
    assertEqual(gameCalls(fallback.calls, 'strokeRect').length, 0);
    assertTrue(!gameCalls(fallback.calls, 'sprite').some(call => call[1] === 'arrow-small'));
});

test('game screen: untimed HUD shows infinity and a full finite bar', () => {
    const f = gameFixture({
        layout: gameLayout(),
        widgets: [],
        run: gameRun({ timer_disabled: true, time_left: Infinity }),
        map: { time: 60 }
    });
    f.screen.draw_game_chrome(f.renderer);
    const texts = gameCalls(f.calls, 'draw_text_sh');
    assertTrue(texts.some(call => call[3] === '∞'));
    const bar = gameCalls(f.calls, 'fillRect')
        .find(call => call[1] === '#6cc47a' && call[4] === 198);
    assertTrue(!!bar, 'the green bar fills the inside width');
    f.calls.forEach(call => {
        call.slice(1).forEach(value => {
            if (typeof value === 'number') { assertTrue(Number.isFinite(value)); }
        });
    });
});

test('game screen: missing tools and empty optional stock are skipped', () => {
    const f = gameFixture({
        layout: gameLayout(),
        widgets: [{ action: 'tool_2', x: 100, y: 50, w: 40, h: 40 }],
        run: gameRun({}),
        map: { time: 60 },
        selected: { type: 'arrow', dir: 0 }
    });
    f.screen.draw_game_chrome(f.renderer);
    assertEqual(gameCalls(f.calls, 'sprite').filter(call => call[1] === 'ui-slot-wood').length, 1);
    assertDeepEqual(gameCalls(f.calls, 'sprite_rot').map(call => call[4]), [180]);
    assertTrue(!gameCalls(f.calls, 'sprite').some(call => call[1] === 'katana'));
    assertDeepEqual(gameCalls(f.calls, 'draw_text_left_sh').map(call => call[3]), ['3']);
    assertEqual(gameCalls(f.calls, 'draw_button').length, 0);
    assertEqual(gameCalls(f.calls, 'strokeRect').length, 0);
});

test('game screen: app and loaders delegate to the native module', () => {
    const app = read_src('src/ui/app.mjs');
    const frame = read_src('src/ui/frame-flow.mjs');
    assertTrue(app.includes("import { createGameScreen } from './game-screen.mjs';"));
    assertTrue(app.includes('var AGGameScreen = createGameScreen({'));
    assertTrue(app.includes('get_run: function() { return run; }'));
    assertTrue(app.includes('get_map: function() { return map; }'));
    assertTrue(app.includes('get_selected: function() { return selected; }'));
    assertTrue(app.includes('arrow_angle_for: arrow_angle_for'));
    assertTrue(frame.includes("else if (screen === 'game') { AGGameScreen.draw_game_chrome(r); }"));
    ['draw_game_chrome', 'draw_deck'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const overlay = index.indexOf('src="src/ui/overlay-screens.mjs"');
    const game = index.indexOf('src="src/ui/game-screen.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(overlay >= 0 && game > overlay && entry > game);
    const harness = read_src('tests/test-ui.html');
    assertTrue(harness.includes('src="../src/ui/game-screen.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.includes("'./src/ui/game-screen.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/overlay-screens.mjs'") < sw.indexOf("'./src/ui/game-screen.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/game-screen.mjs'") < sw.indexOf("'./src/ui/app.mjs'"));
});
