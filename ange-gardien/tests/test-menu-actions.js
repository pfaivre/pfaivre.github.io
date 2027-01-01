function menuActionsSave() {
    return {
        settings: { sound: true, music: false, render_quality: 'native' },
        vegetable_levels: { '1': 'radis' }, vegetables: [],
        unlocked_level: 3, coin_wallet: 100, total_score: 0
    };
}

function menuActionsFixture(options) {
    const opts = options || {};
    const calls = [];
    let save = opts.save || menuActionsSave();
    let modal = opts.modal === undefined ? null : opts.modal;
    let run = opts.run === undefined ? null : opts.run;
    let selected = { type: 'arrow', dir: 1 };
    let hash = opts.hash || '';
    let modalConfig = null;
    const audio = {
        click: () => { calls.push(['click']); },
        set_sound: value => { calls.push(['set_sound', value]); },
        set_music: value => { calls.push(['set_music', value]); },
        buy: () => { calls.push(['buy']); },
        remove: () => { calls.push(['remove']); }
    };
    const AGModalFlow = {
        activate_modal_button: index => { calls.push(['activate_modal', index]); },
        open_modal: config => { calls.push(['open_modal', config.title]); modalConfig = config; }
    };
    const AGNavigation = {
        show_screen: (name, origin) => { calls.push(['show_screen', name, origin]); }
    };
    const AGGuideFlow = {
        open_guide: (group, manual) => { calls.push(['open_guide', group, manual]); }
    };
    const AGGameActions = {
        do_stop: () => { calls.push(['do_stop']); },
        do_launch: () => { calls.push(['do_launch']); }
    };
    const AGAttemptFlow = {
        start_level: (tier, origin) => { calls.push(['start_level', tier, origin]); }
    };
    const AGWidgetFlow = {
        widget_center: action => { calls.push(['widget_center', action]); return { x: 1, y: 2 }; }
    };
    const api = E.createMenuActions({
        LEVELS: new Array(18), VEGETABLES: new Array(8), SAVE_KEY: 'save-key',
        RELEASE_NOTES: opts.releaseNotes || [{ version: 'v99', notes: ['Note un.', 'Note deux.'] }],
        RELEASE_NOTES_CAP: opts.releaseNotesCap === undefined ? 8 : opts.releaseNotesCap,
        validate_save: value => {
            calls.push(['validate', value]);
            return opts.validated === undefined ? save : opts.validated;
        },
        fresh_save: seed => {
            calls.push(['fresh_save', seed]);
            return opts.freshSave || menuActionsSave();
        },
        load_json: key => { calls.push(['load_json', key]); return opts.stored || null; },
        save_json: (key, value) => { calls.push(['save_json', key, value.total_score]); },
        remove_raw: key => { calls.push(['remove_raw', key]); },
        roll_vegetable_levels: seed => {
            calls.push(['roll', seed]);
            return { '1': 'radis', '2': 'tomate', '3': 'mais', '4': 'poireau',
                '5': 'chou-fleur', '6': 'aubergine', '7': 'poivron-jaune', '8': 'poivron-rouge' };
        },
        buy_option: (currentSave, id) => {
            calls.push(['buy_option', id]);
            return opts.buyResult || { ok: true, buyable: { name: 'Flèche +' }, price: 50 };
        },
        get_save: () => save,
        set_save: value => { save = value; calls.push(['set_save']); },
        get_modal: () => modal,
        get_run: () => run,
        set_selected: value => { selected = value; calls.push(['set_selected', value]); },
        get_hash: () => hash,
        random: () => opts.random === undefined ? 0.5 : opts.random,
        AGModalFlow, AGNavigation, AGGuideFlow, AGGameActions, AGAttemptFlow, AGWidgetFlow,
        audio,
        announce: message => { calls.push(['announce', message]); },
        refresh_hover: () => { calls.push(['refresh_hover']); },
        RENDER_QUALITY_CYCLE: E.RENDER_QUALITY_CYCLE,
        apply_render_quality: value => { calls.push(['apply_render_quality', value]); }
    });
    return {
        api, calls,
        getSave: () => save,
        getSelected: () => selected,
        getModalConfig: () => modalConfig,
        setModal: value => { modal = value; },
        setRun: value => { run = value; },
        setHash: value => { hash = value; }
    };
}

function menuActionCalls(calls, name) {
    return calls.filter(call => call[0] === name);
}

test('menu actions: seeds, hash parsing, save loading, rolling, and audio initialization agree', () => {
    const f = menuActionsFixture({ hash: '#s=123' });
    assertEqual(f.api.rand_seed(), 1073741823);
    assertEqual(f.api.seed_from_hash(), 123);
    f.setHash('#other');
    assertEqual(f.api.seed_from_hash(), 1073741823);
    f.api.load_save();
    assertDeepEqual(f.calls.slice(-4), [
        ['roll', 1073741823], ['save_json', 'save-key', 0],
        ['set_sound', true], ['set_music', false]
    ]);
    assertEqual(menuActionCalls(f.calls, 'roll').length, 1);
    assertEqual(menuActionCalls(f.calls, 'save_json').length, 1);
    const complete = menuActionsFixture({
        save: Object.assign(menuActionsSave(), {
            vegetable_levels: { '1': 'radis', '2': 'tomate', '3': 'mais', '4': 'poireau',
                '5': 'chou-fleur', '6': 'aubergine', '7': 'poivron-jaune', '8': 'poivron-rouge' }
        })
    });
    complete.api.load_save();
    assertEqual(menuActionCalls(complete.calls, 'roll').length, 0);
    assertEqual(menuActionCalls(complete.calls, 'save_json').length, 0);
    const fresh = menuActionsFixture({ validated: null });
    fresh.api.load_save();
    assertEqual(menuActionCalls(fresh.calls, 'fresh_save').length, 1);
    assertEqual(menuActionCalls(fresh.calls, 'set_save').length, 1);
});

test('menu actions: sound and music toggles preserve persistence, announcements, and click policy', () => {
    const f = menuActionsFixture({});
    f.api.toggle_sound();
    assertEqual(f.getSave().settings.sound, false);
    assertDeepEqual(f.calls, [
        ['set_sound', false], ['save_json', 'save-key', 0], ['announce', 'Son coupé.']
    ]);
    f.calls.length = 0;
    f.api.toggle_sound();
    assertDeepEqual(f.calls, [
        ['set_sound', true], ['save_json', 'save-key', 0],
        ['announce', 'Son activé.'], ['click']
    ]);
    f.calls.length = 0;
    f.api.activate('toggle_music');
    assertEqual(f.getSave().settings.music, true);
    assertDeepEqual(f.calls, [
        ['set_music', true], ['save_json', 'save-key', 0], ['announce', 'Musique activée.']
    ]);
});

test('menu actions: timer accessibility toggle persists and announces both states', () => {
    const save = E.fresh_save(7);
    const f = menuActionsFixture({ save });
    f.api.activate('toggle_timer');
    assertEqual(save.settings.timer_disabled, true);
    f.api.activate('toggle_timer');
    assertEqual(save.settings.timer_disabled, false);
    assertDeepEqual(f.calls, [
        ['save_json', 'save-key', 0],
        ['announce', 'Minuteur désactivé.'],
        ['save_json', 'save-key', 0],
        ['announce', 'Minuteur activé.']
    ]);
});

test('menu actions: render quality cycles, applies, persists, and announces each mode', () => {
    const f = menuActionsFixture({});
    f.api.activate('cycle_render_quality');
    assertEqual(f.getSave().settings.render_quality, 'auto');
    assertDeepEqual(f.calls, [
        ['apply_render_quality', 'auto'], ['save_json', 'save-key', 0],
        ['announce', 'Rendu : Automatique.']
    ]);
    f.calls.length = 0;
    f.api.activate('cycle_render_quality');
    assertEqual(f.getSave().settings.render_quality, 'performance');
    assertDeepEqual(f.calls, [
        ['apply_render_quality', 'performance'], ['save_json', 'save-key', 0],
        ['announce', 'Rendu : Performance.']
    ]);
    f.calls.length = 0;
    f.api.activate('cycle_render_quality');
    assertEqual(f.getSave().settings.render_quality, 'native');
    assertDeepEqual(f.calls, [
        ['apply_render_quality', 'native'], ['save_json', 'save-key', 0],
        ['announce', 'Rendu : Natif.']
    ]);
    f.getSave().settings.render_quality = 'invalid';
    f.calls.length = 0;
    f.api.activate('cycle_render_quality');
    assertEqual(f.getSave().settings.render_quality, 'native', 'invalid current value restarts the cycle');
});

test('menu actions: reset restores and applies the automatic render quality', () => {
    const save = menuActionsSave();
    save.settings.render_quality = 'performance';
    const freshSave = menuActionsSave();
    freshSave.settings.render_quality = 'auto';
    const f = menuActionsFixture({ save: save, freshSave: freshSave });
    f.api.do_reset_save();
    assertEqual(f.getSave().settings.render_quality, 'auto');
    assertTrue(f.calls.some(call => call[0] === 'apply_render_quality' && call[1] === 'auto'),
        'reset applies the restored default to the renderer');
});

test('menu actions: modal, navigation, reset, and launch dispatch preserve callback order', () => {
    const modal = menuActionsFixture({ modal: { title: 'Modal' } });
    modal.api.activate('modal_1');
    assertDeepEqual(modal.calls, [['activate_modal', 1]]);
    const f = menuActionsFixture({});
    ['jouer', 'rules', 'settings', 'shop', 'back'].forEach(action => {
        f.calls.length = 0;
        f.api.activate(action);
        assertEqual(f.calls[0][0], 'click');
        assertEqual(f.calls.length, 2);
    });
    f.calls.length = 0;
    f.api.activate('reset');
    assertDeepEqual(f.calls, [['click'], ['open_modal', 'Réinitialiser ?']]);
    f.getModalConfig().buttons[0].fn();
    assertEqual(f.calls.some(call => call[0] === 'remove_raw'), true);
    assertEqual(f.calls.some(call => call[0] === 'fresh_save'), true);
    assertDeepEqual(f.calls[f.calls.length - 1], ['show_screen', 'intro', undefined]);
    f.setRun({ state: 'running' });
    f.calls.length = 0;
    f.api.activate('launch_stop');
    assertDeepEqual(f.calls, [['do_stop']]);
    f.setRun({ state: 'placing' });
    f.calls.length = 0;
    f.api.activate('launch_stop');
    assertDeepEqual(f.calls, [['do_launch']]);
    f.setRun(null);
    f.calls.length = 0;
    f.api.activate('launch_stop');
    assertDeepEqual(f.calls, [['do_launch']]);
});

test('menu actions: notes opens the release notes modal, capped and newest first', () => {
    const f = menuActionsFixture({
        releaseNotes: [
            { version: 'v3', notes: ['Troisième note.'] },
            { version: 'v2', notes: ['Deuxième note un.', 'Deuxième note deux.'] },
            { version: 'v1', notes: ['Première note.'] }
        ],
        releaseNotesCap: 2
    });
    f.api.activate('notes');
    assertDeepEqual(f.calls.slice(0, 2), [['click'], ['open_modal', 'Notes de version']]);
    const config = f.getModalConfig();
    assertDeepEqual(config.buttons.map(b => b.label), ['Fermer'], 'a single close button');
    // Cap 2: v3 + v2 only, newest first; headers in the subtitle brown,
    // note lines in the body color.
    assertDeepEqual(config.extra.map(ln => ln.text),
        ['v3', 'Troisième note.', 'v2', 'Deuxième note un.', 'Deuxième note deux.']);
    assertEqual(config.extra[0].color, '#8a5a1a', 'version header color');
    assertEqual(config.extra[1].color, '#3a2f26', 'note body color');
    // The default fixture notes open too (cap 5 default).
    const g = menuActionsFixture({});
    g.api.activate('notes');
    assertDeepEqual(g.getModalConfig().extra.map(ln => ln.text), ['v99', 'Note un.', 'Note deux.']);
});

test('menu actions: level locks, widget origins, and tool selection preserve activation policy', () => {
    const f = menuActionsFixture({});
    f.api.activate('levels');
    assertDeepEqual(f.calls, [
        ['click'], ['widget_center', 'levels'], ['show_screen', 'levels', { x: 1, y: 2 }]
    ]);
    f.calls.length = 0;
    f.api.activate('level_2');
    assertDeepEqual(f.calls, [
        ['click'], ['widget_center', 'level_2'], ['start_level', 1, { x: 1, y: 2 }]
    ]);
    f.calls.length = 0;
    f.api.activate('level_4');
    assertDeepEqual(f.calls, []);
    f.calls.length = 0;
    f.api.activate('tool_2');
    assertDeepEqual(f.getSelected(), { type: 'arrow', dir: 2 });
    assertDeepEqual(f.calls, [
        ['set_selected', { type: 'arrow', dir: 2 }], ['refresh_hover'], ['click']
    ]);
    f.calls.length = 0;
    f.api.activate('tool_4');
    assertDeepEqual(f.getSelected(), { type: 'katana' });
    assertDeepEqual(f.calls, [
        ['set_selected', { type: 'katana' }], ['refresh_hover'], ['click']
    ]);
    f.calls.length = 0;
    f.api.activate('unknown');
    assertDeepEqual(f.calls, []);
});

test('menu actions: purchases and reset preserve success, funds, maximum, and fresh-save paths', () => {
    const success = menuActionsFixture({});
    success.api.activate('buy_fleche_plus');
    assertDeepEqual(success.calls, [
        ['buy_option', 'fleche_plus'], ['buy'], ['save_json', 'save-key', 0],
        ['announce', 'Flèche + acheté pour 50 pièces — il s\'applique dès la prochaine partie !']
    ]);
    const funds = menuActionsFixture({ buyResult: { ok: false, reason: 'funds', price: 500 } });
    funds.api.buy_item('katana_plus');
    assertDeepEqual(funds.calls, [
        ['buy_option', 'katana_plus'], ['remove'],
        ['announce', 'Pas assez de pièces : il en faut 500, vous en avez 100.']
    ]);
    const maximum = menuActionsFixture({ buyResult: { ok: false, reason: 'max' } });
    maximum.api.buy_item('katana_infini');
    assertDeepEqual(maximum.calls, [
        ['buy_option', 'katana_infini'], ['remove'], ['announce', 'Option déjà au maximum.']
    ]);
    const reset = menuActionsFixture({});
    const previous = reset.getSave();
    reset.api.do_reset_save();
    assertTrue(reset.getSave() !== previous);
    assertDeepEqual(reset.calls.slice(0, 2), [['remove_raw', 'save-key'], ['fresh_save', 1073741823]]);
    assertDeepEqual(reset.calls[reset.calls.length - 1], ['show_screen', 'intro', undefined]);
});

test('menu actions: app composition, late-bound consumers, loaders, and documentation delegate', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { createMenuActions } from './menu-actions.mjs';"));
    assertTrue(app.includes('var AGMenuActions = createMenuActions({'));
    assertTrue(app.includes('activate: function(action) { AGMenuActions.activate(action); }'));
    assertTrue(app.includes('persist: function() { AGMenuActions.persist(); }'));
    assertTrue(app.includes('seed_from_hash: function() { return AGMenuActions.seed_from_hash(); }'));
    assertTrue(app.includes('toggle_sound: AGMenuActions.toggle_sound'));
    assertTrue(app.includes('rand_seed: AGMenuActions.rand_seed'));
    assertTrue(app.includes('AGMenuActions.load_save()'));
    ['rand_seed', 'seed_from_hash', 'load_save', 'persist', 'toggle_sound',
        'activate', 'do_reset_save', 'buy_item'].forEach(name => {
        assertTrue(!app.includes('function ' + name + '('), name + ' moved out of app.mjs');
    });
    const index = read_src('index.html');
    const frame = index.indexOf('src="src/ui/frame-flow.mjs"');
    const menu = index.indexOf('src="src/ui/menu-actions.mjs"');
    const entry = index.indexOf('src="src/ui/app.mjs"');
    assertTrue(frame >= 0 && menu > frame && entry > menu);
    assertTrue(read_src('tests/test-ui.html').includes('src="../src/ui/menu-actions.mjs"'));
    const sw = read_src('sw.mjs');
    assertTrue(sw.indexOf("'./src/ui/frame-flow.mjs'") < sw.indexOf("'./src/ui/menu-actions.mjs'"));
    assertTrue(sw.indexOf("'./src/ui/menu-actions.mjs'") < sw.indexOf("'./src/ui/app.mjs'"));
    assertTrue(read_src('tests/test-font.js').includes("'src/ui/menu-actions.mjs'"));
    assertTrue(read_src('AGENTS.md').includes('`src/ui/menu-actions.mjs`'));
});
