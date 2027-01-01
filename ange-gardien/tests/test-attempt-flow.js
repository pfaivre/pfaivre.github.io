function attemptFixture(options) {
    const opts = options || {};
    const calls = [];
    let save = opts.save || E.fresh_save(1);
    let tier = opts.tier || 0;
    let map = null;
    let run = null;
    let screen = opts.screen || 'game';
    let modal = opts.modal === undefined ? null : opts.modal;
    let focus = 'old-focus';
    let hover = 'old-hover';
    let pressed = 'old-pressed';
    let lastTs = opts.lastTs === undefined ? 1000 : opts.lastTs;
    const runLoop = {};
    const renderer = {
        guide_open: true,
        set_map: (currentMap, currentRun) => {
            calls.push(['renderer_map', currentMap.tier, currentRun.state]);
        }
    };
    const LOST_LABEL = {
        mur: 'Toudou a heurté un mur !', mine: 'Toudou a fait exploser une mine !',
        sortie: 'Toudou est sorti du plateau !', boucle: 'Toudou tourne en rond !',
        stop: 'Course arrêtée !', temps: 'Temps écoulé !'
    };
    function defaultMap(currentTier) {
        return hand_map(3, 1, x => x === 0 ? E.CELL_START :
            (x === 1 ? E.CELL_CARROT : E.CELL_EMPTY), {
            tier: currentTier, start: { x: 0, y: 0, dir: 1 },
            budget: [0, 0, 0, 0], carrots_total: 1, time: 60
        });
    }
    const api = E.createAttemptFlow({
        LEVELS: E.LEVELS,
        VEGETABLES: E.VEGETABLES,
        LOST_LABEL,
        AGRunLoop: { reset: (loop, currentRun) => { calls.push(['reset', currentRun.state]); } },
        run_loop: runLoop,
        generate_map: (currentTier, seed, vegId) => {
            calls.push(['generate', currentTier, seed, vegId]);
            const currentMap = opts.mapFactory ? opts.mapFactory(currentTier) : defaultMap(currentTier);
            if (opts.vegetable) {
                currentMap.vegetable = { id: opts.vegetable, x: 1, y: 0 };
            }
            return currentMap;
        },
        new_run: (currentMap, saveOptions, saveSettings) => {
            calls.push(['new_run']);
            return E.new_run(currentMap, saveOptions, saveSettings);
        },
        score_run: (currentMap, currentRun) => {
            calls.push(['score']);
            return E.score_run(currentMap, currentRun);
        },
        stars_for: (currentMap, currentRun) => {
            calls.push(['stars']);
            return E.stars_for(currentMap, currentRun);
        },
        apply_win_rewards: (currentSave, level, total, stars, coins, vegId) => {
            calls.push(['rewards', level, total, stars, coins, vegId]);
            return E.apply_win_rewards(currentSave, level, total, stars, coins, vegId);
        },
        get_save: () => save,
        get_tier: () => tier,
        set_tier: value => { tier = value; calls.push(['tier', value]); },
        get_map: () => map,
        set_map: value => { map = value; calls.push(['set_map', value.tier]); },
        get_run: () => run,
        set_run: value => { run = value; calls.push(['set_run', value && value.state]); },
        get_renderer: () => renderer,
        get_screen: () => screen,
        get_modal: () => modal,
        set_modal: value => { modal = value; calls.push(['set_modal', value ? 'open' : null]); },
        get_last_ts: () => lastTs,
        set_focus_action: value => { focus = value; calls.push(['focus', value]); },
        set_hover_action: value => { hover = value; calls.push(['hover', value]); },
        set_pressed_action: value => { pressed = value; calls.push(['pressed', value]); },
        clear_guides: () => { calls.push(['clear_guides']); },
        queue_guides: () => { calls.push(['queue_guides']); },
        update_mirror: () => { calls.push(['mirror', run && run.state]); },
        announce_level: () => { calls.push(['announce_level', tier]); },
        announce: message => { calls.push(['announce', message]); },
        persist: () => { calls.push(['persist', save.total_score]); },
        veg_label: id => E.VEGETABLE_BY_ID[id].label,
        seed_from_hash: () => { calls.push(['seed']); return opts.seed === undefined ? 42 : opts.seed; },
        open_modal: config => {
            calls.push(['open_modal', config.title, config.buttons.map(button => button.label)]);
            modal = config;
            modal.titleLines = Array.isArray(config.title) ? config.title : [config.title];
            modal.widgets = config.buttons.map((button, index) => ({ action: 'modal_' + index }));
            focus = 'modal_0';
        },
        show_screen: (name, origin) => {
            calls.push(['show_screen', name, origin]);
            screen = name;
        }
    });
    return {
        api, calls, renderer,
        getSave: () => save,
        getTier: () => tier,
        getMap: () => map,
        getRun: () => run,
        getModal: () => modal,
        getFocus: () => focus,
        getHover: () => hover,
        getPressed: () => pressed,
        setRun: value => { run = value; },
        setScreen: value => { screen = value; },
        setModal: value => { modal = value; },
        setLastTs: value => { lastTs = value; }
    };
}

function attemptWin(f) {
    const run = f.getRun();
    assertTrue(E.launch_run(run));
    E.step_run(run);
    assertEqual(run.state, 'won');
}

test('attempt flow: new attempt preserves vegetable choice, reset order, and transient cleanup', () => {
    const save = E.fresh_save(1);
    save.vegetable_levels = { '1': 'radis' };
    save.vegetables = [];
    const f = attemptFixture({ save, modal: { title: 'old' } });
    f.api.new_attempt(123);
    assertEqual(f.getMap().tier, 0);
    assertEqual(f.getRun().state, 'placing');
    assertEqual(f.getModal(), null);
    assertEqual(f.renderer.guide_open, false);
    assertEqual(f.getFocus(), null);
    assertEqual(f.getHover(), null);
    assertEqual(f.getPressed(), null);
    assertDeepEqual(f.calls, [
        ['generate', 0, 123, 'radis'], ['set_map', 0], ['new_run'], ['set_run', 'placing'],
        ['reset', 'placing'], ['renderer_map', 0, 'placing'], ['set_modal', null],
        ['focus', null], ['hover', null], ['pressed', null], ['clear_guides'],
        ['mirror', 'placing'], ['announce_level', 0], ['queue_guides']
    ]);
    save.vegetables = ['radis'];
    f.calls.length = 0;
    f.api.new_attempt(124);
    assertDeepEqual(f.calls[0], ['generate', 0, 124, null]);
});

test('attempt flow: start level sets tier, navigates, and uses the injected seed', () => {
    const origin = { x: 3, y: 4 };
    const save = E.fresh_save(1);
    save.vegetable_levels = {};
    save.settings.timer_disabled = true;
    const f = attemptFixture({ seed: 99, save });
    f.api.start_level(2, origin);
    assertEqual(f.getTier(), 2);
    assertEqual(f.getMap().tier, 2);
    assertEqual(f.getRun().timer_disabled, true, 'settings reach new_run');
    assertDeepEqual(f.calls.slice(0, 4), [
        ['tier', 2], ['show_screen', 'game', origin], ['seed'], ['generate', 2, 99, null]
    ]);
});

test('attempt flow: unchanged, retry, and lost states preserve announcements and modal callbacks', () => {
    const idle = attemptFixture({});
    idle.api.new_attempt(1);
    idle.calls.length = 0;
    idle.api.on_state_change();
    assertDeepEqual(idle.calls, []);
    const retry = attemptFixture({});
    retry.api.new_attempt(1);
    retry.getRun().state = 'running';
    retry.api.on_state_change();
    retry.calls.length = 0;
    retry.getRun().state = 'placing';
    retry.getRun().reason = 'stop';
    retry.api.on_state_change();
    assertDeepEqual(retry.calls, [
        ['announce', 'Course arrêtée ! Toudou revient au départ — vous pouvez retenter.'],
        ['mirror', 'placing']
    ]);
    const lost = attemptFixture({});
    lost.api.new_attempt(1);
    lost.calls.length = 0;
    lost.getRun().state = 'lost';
    lost.getRun().reason = 'mur';
    lost.api.on_state_change();
    assertEqual(lost.getModal().title, 'Toudou a heurté un mur !');
    assertDeepEqual(lost.getModal().buttons.map(button => button.label), ['Niveau 1', 'Niveaux']);
    assertDeepEqual(lost.calls.slice(-2), [
        ['announce', 'Toudou a heurté un mur !'], ['mirror', 'lost']
    ]);
    lost.getModal().buttons[1].fn({ x: 7 });
    assertDeepEqual(lost.calls[lost.calls.length - 1], ['show_screen', 'levels', { x: 7 }]);
    lost.getModal().buttons[0].fn({ x: 8 });
    assertEqual(lost.getTier(), 0);
    assertEqual(lost.getRun().state, 'placing');
});

test('attempt flow: wins persist rewards before delayed modal delivery and next-level callbacks', () => {
    const save = E.fresh_save(1);
    save.vegetable_levels = { '1': 'radis' };
    save.vegetables = [];
    const f = attemptFixture({ save, vegetable: 'radis', lastTs: 1000 });
    f.api.new_attempt(1);
    attemptWin(f);
    f.getRun().vegetable_taken = true;
    f.calls.length = 0;
    f.api.on_state_change();
    assertEqual(save.unlocked_level, 2);
    assertDeepEqual(save.vegetables, ['radis']);
    assertEqual(f.calls.some(call => call[0] === 'open_modal'), false);
    assertDeepEqual(f.calls.slice(0, 4), [
        ['score'], ['stars'],
        ['rewards', 1, f.getSave().best[1], f.getSave().stars[1], 0, 'radis'],
        ['persist', f.getSave().total_score]
    ]);
    assertEqual(f.calls.some(call => call[0] === 'announce' && call[1].includes('Légume récolté : Radis ! (1/8)')), true);
    f.api.open_pending_win(3799);
    assertEqual(f.calls.some(call => call[0] === 'open_modal'), false);
    f.api.open_pending_win(3800);
    const open = f.calls.filter(call => call[0] === 'open_modal');
    assertEqual(open.length, 1);
    assertDeepEqual(open[0][1], ['Niveau 1', 'réussi !']);
    assertDeepEqual(f.getModal().buttons.map(button => button.label), ['Suivant', 'Niveaux']);
    f.getModal().buttons[0].fn({ x: 2 });
    assertEqual(f.getTier(), 1);
    assertEqual(f.getRun().state, 'placing');
});

test('attempt flow: suppressed pending wins are discarded and final level uses completion modal', () => {
    const suppressed = attemptFixture({ lastTs: 1000 });
    suppressed.api.new_attempt(1);
    attemptWin(suppressed);
    suppressed.api.on_state_change();
    suppressed.calls.length = 0;
    suppressed.setScreen('levels');
    suppressed.api.open_pending_win(3800);
    suppressed.setScreen('game');
    suppressed.api.open_pending_win(3800);
    assertEqual(suppressed.calls.some(call => call[0] === 'open_modal'), false);
    const busy = attemptFixture({ lastTs: 1000 });
    busy.api.new_attempt(1);
    attemptWin(busy);
    busy.api.on_state_change();
    busy.setModal({ title: 'Busy' });
    busy.calls.length = 0;
    busy.api.open_pending_win(3800);
    assertEqual(busy.calls.some(call => call[0] === 'open_modal'), false);
    const lastVeg = E.VEGETABLES[7].id;
    const save = E.fresh_save(1);
    save.vegetables = E.VEGETABLES.slice(0, 7).map(vegetable => vegetable.id);
    save.vegetable_levels = { '18': lastVeg };
    const last = attemptFixture({ save, tier: E.LEVELS.length - 1,
        vegetable: lastVeg, lastTs: 1000 });
    last.api.new_attempt(1);
    attemptWin(last);
    last.getRun().vegetable_taken = true;
    last.calls.length = 0;
    last.api.on_state_change();
    assertEqual(save.jackpotager, true);
    assertEqual(last.calls.some(call => call[0] === 'announce' && call[1].includes('Jackpotager accompli')), true);
    last.api.open_pending_win(3800);
    const open = last.calls.filter(call => call[0] === 'open_modal');
    assertEqual(open.length, 1);
    assertDeepEqual(open[0][1], ['Partie', 'terminée !']);
    assertDeepEqual(last.getModal().buttons.map(button => button.label), ['Niveaux', 'Niveaux']);
    last.getModal().buttons[0].fn({ x: 1 });
    assertDeepEqual(last.calls[last.calls.length - 1], ['show_screen', 'levels', { x: 1 }]);
});

test('attempt flow: app, game actions, frame loop, loaders, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    const frame = read_src('src/ui/frame-flow.mjs');
    const menu = read_src('src/ui/menu-actions.mjs');
    const debug = read_src('src/ui/debug-flow.mjs');
    assertTrue(app.includes("import { createAttemptFlow } from './attempt-flow.mjs';"));
    assertTrue(app.includes('var AGAttemptFlow = createAttemptFlow({'));
    assertTrue(app.includes('on_state_change: AGAttemptFlow.on_state_change'));
    assertTrue(app.includes('new_attempt: AGAttemptFlow.new_attempt'));
    assertTrue(app.includes('AGAttemptFlow: AGAttemptFlow'));
    assertTrue(menu.includes('AGAttemptFlow.start_level('));
    assertTrue(app.includes('get_last_ts: function() { return AGFrameFlow.get_last_ts(); }'));
    assertTrue(frame.includes('AGAttemptFlow.on_state_change()'));
    assertTrue(frame.includes('AGAttemptFlow.open_pending_win(ts)'));
    assertTrue(debug.includes('start_level: AGAttemptFlow.start_level'));
    ['start_level', 'new_attempt', 'on_state_change', 'open_win_modal'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    ['var prev_state', 'var win_pending', 'var WIN_MODAL_DELAY_MS'].forEach(fragment => {
        assertTrue(!app.includes(fragment), fragment + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const navigation = index.indexOf('src="src/ui/navigation.mjs"');
    const attempt = index.indexOf('src="src/ui/attempt-flow.mjs"');
    const actions = index.indexOf('src="src/ui/game-actions.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(navigation >= 0 && attempt > navigation && actions > attempt && entry > actions);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/attempt-flow.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/navigation.mjs'") < sw.indexOf("'./src/ui/attempt-flow.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/attempt-flow.mjs'") < sw.indexOf("'./src/ui/game-actions.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/attempt-flow.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/attempt-flow.mjs`'));
});
