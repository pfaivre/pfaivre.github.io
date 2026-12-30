function gameActionsFixture(options) {
    const opts = options || {};
    const calls = [];
    const map = opts.map || hand_map(5, 3, (x, y) => {
        if (x === 0 && y === 1) { return E.CELL_START; }
        if (x === 2 && y === 1) { return E.CELL_WALL; }
        return E.CELL_EMPTY;
    }, {
        start: { x: 0, y: 1, dir: 1 },
        budget: opts.budget || [1, 1, 1, 1],
        katana_stock: opts.katanaStock === undefined ? 1 : opts.katanaStock,
        carrots_total: 99
    });
    let run = opts.run === undefined ? E.new_run(map, opts.options) : opts.run;
    let selected = opts.selected || { type: 'arrow', dir: 1 };
    const renderer = {
        camera: { mode: 'manual' },
        sync: () => { calls.push(['sync']); },
        arrow_fx: (...args) => { calls.push(['arrow_fx', ...args]); },
        cancel_pan: () => { calls.push(['cancel_pan']); },
        apply_events: events => {
            calls.push(['events', events.map(event => Object.assign({}, event))]);
        }
    };
    const audio = {
        place: () => { calls.push(['audio_place']); },
        remove: () => { calls.push(['audio_remove']); },
        launch_run: () => { calls.push(['audio_launch']); }
    };
    const api = E.createGameActions({
        get_run: () => run,
        get_selected: () => selected,
        get_renderer: () => renderer,
        placement_decision: (currentRun, x, y, currentSelected) => {
            calls.push(['decision', x, y, currentSelected.type, currentSelected.dir]);
            return E.placement_decision(currentRun, x, y, currentSelected);
        },
        occupied_at: (currentRun, x, y) => {
            calls.push(['occupied', x, y]);
            return E.occupied_at(currentRun, x, y);
        },
        place_arrow: (currentRun, x, y, dir) => {
            calls.push(['place_arrow', x, y, dir]);
            return opts.placeArrowFalse ? false : E.place_arrow(currentRun, x, y, dir);
        },
        remove_arrow: (currentRun, x, y) => {
            calls.push(['remove_arrow', x, y]);
            return E.remove_arrow(currentRun, x, y);
        },
        place_katana: (currentRun, x, y) => {
            calls.push(['place_katana', x, y]);
            return E.place_katana(currentRun, x, y);
        },
        remove_katana: (currentRun, x, y) => {
            calls.push(['remove_katana', x, y]);
            return E.remove_katana(currentRun, x, y);
        },
        launch_run: currentRun => {
            calls.push(['launch_run']);
            return opts.launchFalse ? false : E.launch_run(currentRun);
        },
        stop_run: currentRun => {
            calls.push(['stop_run']);
            return E.stop_run(currentRun);
        },
        audio,
        announce: message => { calls.push(['announce', message]); },
        update_mirror: () => { calls.push(['mirror']); },
        coord_label: (x, y) => {
            calls.push(['coord', x, y]);
            return String.fromCharCode(65 + x) + (y + 1);
        },
        DIR_LABEL: ['haut', 'droite', 'bas', 'gauche'],
        on_state_change: () => { calls.push(['state_change', run && run.state]); }
    });
    return {
        api, calls, map, renderer,
        getRun: () => run,
        setRun: value => { run = value; },
        setSelected: value => { selected = value; }
    };
}

test('game actions: arrow placement and removal preserve stocks, effects, and announcements', () => {
    const f = gameActionsFixture({});
    f.api.try_place(1, 1);
    assertEqual(f.getRun().arrows[1][1], 1);
    assertEqual(f.getRun().stock[1], 0);
    assertDeepEqual(f.calls, [
        ['decision', 1, 1, 'arrow', 1], ['occupied', 1, 1], ['place_arrow', 1, 1, 1],
        ['sync'], ['mirror'], ['arrow_fx', 1, 1, 'fx_arrow_pop', 1], ['audio_place'],
        ['coord', 1, 1], ['announce', 'Flèche droite posée en B2.']
    ]);
    f.calls.length = 0;
    f.api.try_place(1, 1);
    assertEqual(f.getRun().arrows[1][1], -1);
    assertEqual(f.getRun().stock[1], 1);
    assertDeepEqual(f.calls, [
        ['decision', 1, 1, 'arrow', 1], ['occupied', 1, 1], ['remove_arrow', 1, 1],
        ['sync'], ['mirror'], ['arrow_fx', 1, 1, 'fx_arrow_shrink', 1], ['audio_remove'],
        ['coord', 1, 1], ['announce', 'Flèche retirée en B2.']
    ]);
});

test('game actions: successful placements and removals refresh the accessibility mirror', () => {
    const f = gameActionsFixture({ mirror: true });
    f.api.try_place(1, 1);
    assertEqual(f.calls.filter(call => call[0] === 'mirror').length, 1);
    f.api.try_place(1, 1);
    assertEqual(f.calls.filter(call => call[0] === 'mirror').length, 2);
    f.setSelected({ type: 'katana' });
    f.api.try_place(1, 1);
    assertEqual(f.calls.filter(call => call[0] === 'mirror').length, 3);
    f.api.try_place(1, 1);
    assertEqual(f.calls.filter(call => call[0] === 'mirror').length, 4);
});

test('game actions: katana and arrow swaps preserve refunds and directional effects', () => {
    const f = gameActionsFixture({ selected: { type: 'katana' } });
    f.api.try_place(1, 1);
    assertEqual(f.getRun().katanas[1][1], true);
    assertEqual(f.getRun().katana_stock, 0);
    assertDeepEqual(f.calls, [
        ['decision', 1, 1, 'katana', undefined], ['occupied', 1, 1], ['place_katana', 1, 1],
        ['sync'], ['mirror'], ['audio_place'], ['coord', 1, 1],
        ['announce', 'Katana posé en B2 — Toudou coupera le buisson devant lui en marchant dessus.']
    ]);
    f.setSelected({ type: 'arrow', dir: 0 });
    f.calls.length = 0;
    f.api.try_place(1, 1);
    assertEqual(f.getRun().arrows[1][1], 0);
    assertEqual(f.getRun().katanas[1][1], false);
    assertEqual(f.getRun().katana_stock, 1);
    assertDeepEqual(f.calls, [
        ['decision', 1, 1, 'arrow', 0], ['occupied', 1, 1], ['place_arrow', 1, 1, 0],
        ['sync'], ['mirror'], ['arrow_fx', 1, 1, 'fx_arrow_pop', 0], ['audio_place'], ['coord', 1, 1],
        ['announce', 'Flèche haut posée en B2 — le katana est retiré (remboursé).']
    ]);
    f.setSelected({ type: 'katana' });
    f.calls.length = 0;
    f.api.try_place(1, 1);
    assertEqual(f.getRun().arrows[1][1], -1);
    assertEqual(f.getRun().katanas[1][1], true);
    assertEqual(f.getRun().stock[0], 1);
    assertDeepEqual(f.calls, [
        ['decision', 1, 1, 'katana', undefined], ['occupied', 1, 1], ['place_katana', 1, 1],
        ['sync'], ['mirror'], ['arrow_fx', 1, 1, 'fx_arrow_shrink', 0], ['audio_place'], ['coord', 1, 1],
        ['announce', 'Katana posé en B2 — la flèche est retirée (remboursée).']
    ]);
    f.calls.length = 0;
    f.api.try_place(1, 1);
    assertEqual(f.getRun().katanas[1][1], false);
    assertEqual(f.getRun().katana_stock, 1);
    assertDeepEqual(f.calls, [
        ['decision', 1, 1, 'katana', undefined], ['occupied', 1, 1], ['remove_katana', 1, 1],
        ['sync'], ['mirror'], ['audio_remove'], ['coord', 1, 1], ['announce', 'Katana retiré en B2.']
    ]);
});

test('game actions: rejected and failed mutations leave no renderer or audio effects', () => {
    const cell = gameActionsFixture({});
    cell.api.try_place(2, 1);
    assertDeepEqual(cell.calls, [
        ['decision', 2, 1, 'arrow', 1], ['occupied', 2, 1],
        ['announce', 'On ne peut pas poser de flèche ici.']
    ]);
    const katanaCell = gameActionsFixture({ selected: { type: 'katana' } });
    katanaCell.api.try_place(2, 1);
    assertDeepEqual(katanaCell.calls, [
        ['decision', 2, 1, 'katana', undefined], ['occupied', 2, 1],
        ['announce', 'On ne peut poser le katana que sur une case libre (pas un mur, un buisson, une mine, une herbe tondue ou le départ).']
    ]);
    const stock = gameActionsFixture({ budget: [0, 0, 0, 0], katanaStock: 0,
        selected: { type: 'arrow', dir: 0 } });
    stock.api.try_place(1, 1);
    assertDeepEqual(stock.calls, [
        ['decision', 1, 1, 'arrow', 0], ['occupied', 1, 1],
        ['announce', 'Plus de flèches haut disponibles.']
    ]);
    stock.setSelected({ type: 'katana' });
    stock.calls.length = 0;
    stock.api.try_place(1, 1);
    assertDeepEqual(stock.calls, [
        ['decision', 1, 1, 'katana', undefined], ['occupied', 1, 1],
        ['announce', 'Plus de katana.']
    ]);
    const failed = gameActionsFixture({ placeArrowFalse: true });
    failed.api.try_place(1, 1);
    assertDeepEqual(failed.calls, [
        ['decision', 1, 1, 'arrow', 1], ['occupied', 1, 1], ['place_arrow', 1, 1, 1]
    ]);
    const running = gameActionsFixture({});
    running.api.do_launch();
    running.calls.length = 0;
    running.api.try_place(1, 1);
    assertDeepEqual(running.calls, [['decision', 1, 1, 'arrow', 1], ['occupied', 1, 1]]);
});

test('game actions: launch preserves guards, camera follow, events, audio, and announcement', () => {
    const f = gameActionsFixture({});
    f.api.do_launch();
    assertEqual(f.getRun().state, 'running');
    assertEqual(f.renderer.camera.mode, 'follow');
    assertDeepEqual(f.calls, [
        ['launch_run'], ['cancel_pan'], ['events', [{ kind: 'launch' }]],
        ['audio_launch'], ['announce', 'Toudou est parti !']
    ]);
    f.calls.length = 0;
    f.api.do_launch();
    assertDeepEqual(f.calls, []);
    f.setRun(null);
    f.api.do_launch();
    assertDeepEqual(f.calls, []);
    const failed = gameActionsFixture({ launchFalse: true });
    failed.api.do_launch();
    assertDeepEqual(failed.calls, [['launch_run']]);
    assertEqual(failed.getRun().state, 'placing');
    assertEqual(failed.renderer.camera.mode, 'manual');
});

test('game actions: stop preserves poof and forfeit events before state notification', () => {
    const f = gameActionsFixture({});
    f.api.do_launch();
    f.calls.length = 0;
    f.api.do_stop();
    assertEqual(f.getRun().state, 'placing');
    assertDeepEqual(f.calls, [
        ['stop_run'],
        ['events', [{ kind: 'poof', reason: 'stop', x: 0, y: 1 }]],
        ['state_change', 'placing']
    ]);
    f.calls.length = 0;
    f.api.do_stop();
    assertDeepEqual(f.calls, [['stop_run']]);
    f.setRun(null);
    f.calls.length = 0;
    f.api.do_stop();
    assertDeepEqual(f.calls, [['stop_run']]);
    const forfeit = gameActionsFixture({});
    forfeit.api.do_launch();
    forfeit.getRun().time_left = 0;
    forfeit.calls.length = 0;
    forfeit.api.do_stop();
    assertEqual(forfeit.getRun().state, 'lost');
    assertDeepEqual(forfeit.calls, [
        ['stop_run'],
        ['events', [{ kind: 'lost', reason: 'temps', x: 0, y: 1, forfeit: true }]],
        ['state_change', 'lost']
    ]);
});

test('game actions: app, harnesses, loaders, offline shell, and font audit delegate', () => {
    const app = read_src('src/ui/app.mjs');
    const debug = read_src('src/ui/debug-flow.mjs');
    assertTrue(app.includes("import { createGameActions } from './game-actions.mjs';"));
    assertTrue(app.includes('var AGGameActions = createGameActions({'));
    assertTrue(app.includes('get_run: function() { return run; }'));
    assertTrue(app.includes('get_selected: function() { return selected; }'));
    assertTrue(app.includes('get_renderer: function() { return renderer; }'));
    assertTrue(app.includes('on_state_change: AGAttemptFlow.on_state_change'));
    assertTrue(app.includes('try_place: AGGameActions.try_place'));
    assertTrue(app.includes('do_stop: AGGameActions.do_stop'));
    assertTrue(app.includes('do_launch: AGGameActions.do_launch'));
    assertTrue(debug.includes('launch_run: AGGameActions.do_launch'));
    assertTrue(debug.includes('AGGameActions.try_place(x, y)'));
    ['try_place', 'do_launch', 'do_stop'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const flow = index.indexOf('src="src/ui/guide-flow.mjs"');
    const actions = index.indexOf('src="src/ui/game-actions.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(flow >= 0 && actions > flow && entry > actions);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/game-actions.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/guide-flow.mjs'") < sw.indexOf("'./src/ui/game-actions.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/game-actions.mjs'") < sw.indexOf("'./src/ui/app.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/game-actions.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/game-actions.mjs`'));
});
