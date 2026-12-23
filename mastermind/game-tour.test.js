const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);

function readSource(name) {
    const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, name]));
    if (!ok) {
        throw new Error('cannot read ' + name + ' next to ' + scriptPath);
    }
    return byteArray.toString(bytes);
}

function make_storage() {
    const data = new Map();
    return {
        getItem: key => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => { data.set(key, String(value)); },
        removeItem: key => { data.delete(key); }
    };
}

function load_tour(storage) {
    return new Function('localStorage',
        readSource('../storage.js') + '\n' + readSource('../fx.js') + '\n' +
        readSource('mastermind.js') + '\n' + readSource('game-tour.js') + '\n' +
        readSource('game.js') + '\n;return {' +
        'CODE_LENGTH, LETTERS, MAX_ROWS, MASTERMIND_TOUR_STEPS, MASTERMIND_TOUR_STORAGE_KEY,' +
        'mastermind_tour_begin, mastermind_tour_install_step, mastermind_tour_restore,' +
        'mastermind_tour_render_panel, on_mastermind_tour_next, on_mastermind_tour_previous,' +
        'new_game, place_color, submit_guess, place_color_animated, submit_current_animated,' +
        'get secret_code() { return secret_code; },' +
        'get guess_rows() { return guess_rows; },' +
        'get current_guess() { return current_guess; },' +
        'get game_phase() { return game_phase; },' +
        'get game_save_suspended() { return game_save_suspended; },' +
        'get mastermind_tour_active() { return mastermind_tour_active; },' +
        'get mastermind_tour_action_complete() { return mastermind_tour_action_complete; },' +
        'get mastermind_tour_completed() { return mastermind_tour_completed; },' +
        'get mastermind_tour_step_index() { return mastermind_tour_step_index; },' +
        'set render_game(fn) { render_game = fn; }' +
        '};')(storage);
}

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        passed++;
        print('ok   - ' + name);
    } catch (e) {
        failed++;
        print('FAIL - ' + name + ': ' + e.message);
    }
}

function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
        throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) +
            ', got ' + JSON.stringify(actual));
    }
}

function assertTrue(cond, msg) {
    if (!cond) {
        throw new Error(msg || 'assertion failed');
    }
}

function assertDeepEqual(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) {
        throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ', got ' + a);
    }
}

const storage = make_storage();
const M = load_tour(storage);
M.render_game = function() {};

function snapshot() {
    return {
        secret: M.secret_code,
        rows: M.guess_rows,
        current: M.current_guess,
        phase: M.game_phase
    };
}

function reset_real() {
    M.new_game([5, 4, 3, 2]);
    for (const i of [0, 1, 2, 3]) {
        M.place_color(i);
    }
    M.submit_guess();
    M.place_color(5);
    M.place_color(4);
}

test('tour: every step uses an isolated real model and restores the existing game', () => {
    assertDeepEqual(M.MASTERMIND_TOUR_STEPS.map(step => step.id), [
        'objectif', 'placement', 'correction', 'validation', 'indices', 'doublons', 'gagne'
    ]);
    for (let i = 0; i < M.MASTERMIND_TOUR_STEPS.length; i++) {
        const step = M.MASTERMIND_TOUR_STEPS[i];
        reset_real();
        const real = snapshot();
        const realSecret = M.secret_code;
        const realRows = M.guess_rows;
        const realCurrent = M.current_guess;
        const saved = storage.getItem('mastermind-game');
        try {
            assertTrue(M.mastermind_tour_begin(), step.id + ' starts');
            assertTrue(M.mastermind_tour_active, step.id + ' is active');
            assertTrue(M.game_save_suspended, step.id + ' suspends persistence');
            M.mastermind_tour_install_step(i);
            assertTrue(M.secret_code !== realSecret, step.id + ' replaces the secret');
            assertTrue(M.guess_rows !== realRows, step.id + ' replaces the rows');
            assertTrue(M.current_guess !== realCurrent, step.id + ' replaces the current guess');
            assertEqual(storage.getItem('mastermind-game'), saved, step.id + ' install preserves the save');
            const beforeLockedInput = JSON.stringify(snapshot());
            M.place_color_animated(0, null);
            M.submit_current_animated();
            assertEqual(JSON.stringify(snapshot()), beforeLockedInput, step.id + ' locks animated inputs');
            if (step.action) {
                step.action();
            }
            assertTrue(step.verify(), step.id + ' produces its expected position');
            assertEqual(storage.getItem('mastermind-game'), saved, step.id + ' action preserves the save');
        } finally {
            M.mastermind_tour_restore();
        }
        assertTrue(!M.mastermind_tour_active, step.id + ' restores input');
        assertTrue(!M.game_save_suspended, step.id + ' restores persistence');
        assertTrue(M.secret_code === realSecret, step.id + ' restores the secret object');
        assertTrue(M.guess_rows === realRows, step.id + ' restores the rows object');
        assertTrue(M.current_guess === realCurrent, step.id + ' restores the current object');
        assertDeepEqual(snapshot(), real, step.id + ' restores the real position');
        assertEqual(storage.getItem('mastermind-game'), saved, step.id + ' restore preserves the save');
    }
});

test('tour: next traverses every step and the final action completes the demo', () => {
    reset_real();
    const real = snapshot();
    try {
        assertTrue(M.mastermind_tour_begin());
        M.mastermind_tour_install_step(0);
        M.on_mastermind_tour_next();
        for (let i = 1; i < M.MASTERMIND_TOUR_STEPS.length; i++) {
            const step = M.MASTERMIND_TOUR_STEPS[i];
            assertEqual(M.mastermind_tour_step_index, i, step.id + ' is installed');
            if (!step.action) {
                assertTrue(step.verify(), step.id + ' verifies its explanation position');
                M.on_mastermind_tour_next();
                continue;
            }
            M.on_mastermind_tour_next();
            assertTrue(step.verify(), step.id + ' verifies through next');
            if (i < M.MASTERMIND_TOUR_STEPS.length - 1) {
                assertTrue(M.mastermind_tour_action_complete, step.id + ' waits for continuation');
                M.on_mastermind_tour_next();
            } else {
                assertTrue(M.mastermind_tour_completed, 'final action completes the tour');
            }
        }
    } finally {
        M.mastermind_tour_restore();
    }
    assertDeepEqual(snapshot(), real);
});

test('tour: text stays stable and previous replays the current step', () => {
    reset_real();
    const real = snapshot();
    const previousDocument = globalThis.document;
    try {
        assertTrue(M.mastermind_tour_begin());
        M.mastermind_tour_install_step(1);
        M.on_mastermind_tour_next();
        assertTrue(M.mastermind_tour_action_complete);
        const elements = {};
        [
            'mastermind-tour-panel', 'mastermind-tour-progress', 'mastermind-tour-title',
            'mastermind-tour-text', 'btn-mastermind-tour-previous', 'btn-mastermind-tour-next'
        ].forEach(id => {
            elements[id] = {
                textContent: '',
                disabled: false,
                setAttribute(name, value) { this[name] = String(value); }
            };
        });
        globalThis.document = { getElementById: id => elements[id] || null };
        M.mastermind_tour_render_panel();
        assertEqual(elements['mastermind-tour-text'].textContent, M.MASTERMIND_TOUR_STEPS[1].text);
        assertTrue(elements['mastermind-tour-progress'].textContent.indexOf('Action terminée') >= 0);
        assertEqual(elements['btn-mastermind-tour-next'].textContent, 'Continuer');
        assertEqual(elements['btn-mastermind-tour-previous'].disabled, false);
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        M.on_mastermind_tour_previous();
        assertEqual(M.mastermind_tour_step_index, 1);
        assertDeepEqual(M.current_guess, []);
        assertTrue(!M.mastermind_tour_action_complete);
        M.on_mastermind_tour_previous();
        assertEqual(M.mastermind_tour_step_index, 0);
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        M.mastermind_tour_restore();
    }
    assertDeepEqual(snapshot(), real);
});

test('tour: game HTML and offline shell are wired', () => {
    const html = readSource('game.html');
    const sw = readSource('sw.js');
    assertTrue(html.indexOf('<button id="btn-mastermind-tour-exit" class="control-button subtle" type="button">Fermer</button>') >= 0);
    assertTrue(html.indexOf('<button id="btn-mastermind-tour"') >= 0);
    const tourScript = html.indexOf('<script src="game-tour.js"></script>');
    const gameScript = html.indexOf('<script src="game.js"></script>');
    assertTrue(tourScript >= 0 && tourScript < gameScript, 'tour loads before the game boot');
    assertTrue(sw.indexOf("'./game-tour.js'") >= 0, 'tour belongs to the offline shell');
    assertTrue(sw.indexOf("var CACHE = 'mastermind-v9';") >= 0, 'offline cache is bumped');
});

print('');
print(passed + ' passed, ' + failed + ' failed');
imports.system.exit(failed > 0 ? 1 : 0);
