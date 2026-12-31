// Unit tests for the Mastermind guided tour (game-tour.mjs), run with Node:
//   node --test mastermind/game-tour.test.js   (from the repo root)
//   node --test game-tour.test.js              (from the mastermind/ directory)
//
// The mjsToClassic helper strips ES module syntax so the sources can be
// concatenated and evaluated with new Function, mirroring the browser
// module graph (game.mjs imports game-tour.mjs before its boot block).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Strip ES module syntax to make a source loadable via new Function().
function mjsToClassic(src) {
    src = src.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^import\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
    src = src.replace(/^export\s+default\s+.*?;?\s*$/gm, '');
    src = src.replace(/^export\s+(async\s+)?(const|let|var|function|class)\s/gm, '$1$2 ');
    return src;
}

function readSource(name) {
    return fs.readFileSync(path.join(__dirname, name), 'utf8');
}

function readModule(name) {
    return mjsToClassic(readSource(name));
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
        readModule('../storage.mjs') + '\n' + readModule('../fx.mjs') + '\n' +
        readModule('mastermind-version.mjs') + '\n' + readModule('mastermind-release-notes.mjs') + '\n' + readModule('mastermind-modal.mjs') + '\n' + readModule('mastermind.mjs') + '\n' + readModule('game-model.mjs') + '\n' + readModule('game-tour.mjs') + '\n' +
        readModule('game.mjs') + '\n;return {' +
        'CODE_LENGTH, LETTERS, MAX_ROWS, MASTERMIND_TOUR_STEPS, MASTERMIND_TOUR_STORAGE_KEY,' +
        'mastermind_tour_begin, mastermind_tour_install_step, mastermind_tour_restore,' +
        'mastermind_tour_close, set_mastermind_tour_place_callback,' +
        'mastermind_tour_render_panel, on_mastermind_tour_next, on_mastermind_tour_previous,' +
        'on_mastermind_tour_keydown,' +
        'new_game, place_color, submit_guess, place_color_animated, submit_current_animated,' +
        'get secret_code() { return game_state.secret_code; },' +
        'get guess_rows() { return game_state.guess_rows; },' +
        'get current_guess() { return game_state.current_guess; },' +
        'get game_phase() { return game_state.game_phase; },' +
        'get game_save_suspended() { return game_state.game_save_suspended; },' +
        'get mastermind_tour_active() { return mastermind_tour_active; },' +
        'get mastermind_tour_busy() { return mastermind_tour_busy; },' +
        'get mastermind_tour_action_complete() { return mastermind_tour_action_complete; },' +
        'get mastermind_tour_completed() { return mastermind_tour_completed; },' +
        'get mastermind_tour_step_index() { return mastermind_tour_step_index; },' +
        'set render_game(fn) { set_game_renderer(fn); }' +
        '};')(storage);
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

test('tour: every step uses an isolated real model and restores the existing game', async () => {
    assert.deepStrictEqual(M.MASTERMIND_TOUR_STEPS.map(step => step.id), [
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
            assert.ok(M.mastermind_tour_begin(), step.id + ' starts');
            assert.ok(M.mastermind_tour_active, step.id + ' is active');
            assert.ok(M.game_save_suspended, step.id + ' suspends persistence');
            M.mastermind_tour_install_step(i);
            assert.ok(M.secret_code !== realSecret, step.id + ' replaces the secret');
            assert.ok(M.guess_rows !== realRows, step.id + ' replaces the rows');
            assert.ok(M.current_guess !== realCurrent, step.id + ' replaces the current guess');
            assert.strictEqual(storage.getItem('mastermind-game'), saved, step.id + ' install preserves the save');
            const beforeLockedInput = JSON.stringify(snapshot());
            await M.place_color_animated(0, null);
            M.submit_current_animated();
            assert.strictEqual(JSON.stringify(snapshot()), beforeLockedInput, step.id + ' locks animated inputs');
            if (step.action) {
                await step.action();
            }
            assert.ok(step.verify(), step.id + ' produces its expected position');
            assert.strictEqual(storage.getItem('mastermind-game'), saved, step.id + ' action preserves the save');
        } finally {
            M.mastermind_tour_restore();
        }
        assert.ok(!M.mastermind_tour_active, step.id + ' restores input');
        assert.ok(!M.game_save_suspended, step.id + ' restores persistence');
        assert.ok(M.secret_code === realSecret, step.id + ' restores the secret object');
        assert.ok(M.guess_rows === realRows, step.id + ' restores the rows object');
        assert.ok(M.current_guess === realCurrent, step.id + ' restores the current object');
        assert.deepStrictEqual(snapshot(), real, step.id + ' restores the real position');
        assert.strictEqual(storage.getItem('mastermind-game'), saved, step.id + ' restore preserves the save');
    }
});

test('tour: next traverses every step and the final action completes the demo', async () => {
    reset_real();
    const real = snapshot();
    try {
        assert.ok(M.mastermind_tour_begin());
        M.mastermind_tour_install_step(0);
        await M.on_mastermind_tour_next();
        for (let i = 1; i < M.MASTERMIND_TOUR_STEPS.length; i++) {
            const step = M.MASTERMIND_TOUR_STEPS[i];
            assert.strictEqual(M.mastermind_tour_step_index, i, step.id + ' is installed');
            if (!step.action) {
                assert.ok(step.verify(), step.id + ' verifies its explanation position');
                await M.on_mastermind_tour_next();
                continue;
            }
            await M.on_mastermind_tour_next();
            assert.ok(step.verify(), step.id + ' verifies through next');
            if (i < M.MASTERMIND_TOUR_STEPS.length - 1) {
                assert.ok(M.mastermind_tour_action_complete, step.id + ' waits for continuation');
                await M.on_mastermind_tour_next();
            } else {
                assert.ok(M.mastermind_tour_completed, 'final action completes the tour');
            }
        }
    } finally {
        M.mastermind_tour_restore();
    }
    assert.deepStrictEqual(snapshot(), real);
});

test('tour: text stays stable and previous replays the current step', async () => {
    reset_real();
    const real = snapshot();
    const previousDocument = globalThis.document;
    try {
        assert.ok(M.mastermind_tour_begin());
        M.mastermind_tour_install_step(1);
        await M.on_mastermind_tour_next();
        assert.ok(M.mastermind_tour_action_complete);
        const elements = {};
        [
            'mastermind-tour-panel', 'mastermind-tour-progress', 'mastermind-tour-title',
            'mastermind-tour-text', 'btn-mastermind-tour-previous', 'btn-mastermind-tour-next',
            'btn-mastermind-tour-exit'
        ].forEach(id => {
            elements[id] = {
                textContent: '',
                disabled: false,
                setAttribute(name, value) { this[name] = String(value); }
            };
        });
        globalThis.document = { getElementById: id => elements[id] || null };
        M.mastermind_tour_render_panel();
        assert.strictEqual(elements['mastermind-tour-text'].textContent, M.MASTERMIND_TOUR_STEPS[1].text);
        assert.ok(elements['mastermind-tour-progress'].textContent.indexOf('Action terminée') >= 0);
        assert.strictEqual(elements['btn-mastermind-tour-next'].textContent, 'Continuer');
        assert.strictEqual(elements['btn-mastermind-tour-previous'].disabled, false);
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        M.on_mastermind_tour_previous();
        assert.strictEqual(M.mastermind_tour_step_index, 1);
        assert.deepStrictEqual(M.current_guess, []);
        assert.ok(!M.mastermind_tour_action_complete);
        M.on_mastermind_tour_previous();
        assert.strictEqual(M.mastermind_tour_step_index, 0);
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        M.mastermind_tour_restore();
    }
    assert.deepStrictEqual(snapshot(), real);
});

test('tour: placement awaits each palette animation and blocks interruption', async () => {
    reset_real();
    const real = snapshot();
    const order = [];
    const releases = [];
    const previous = M.set_mastermind_tour_place_callback(index => {
        order.push(index);
        return new Promise(resolve => {
            releases.push(() => {
                assert.ok(M.place_color(index));
                resolve(true);
            });
        });
    });
    try {
        assert.ok(M.mastermind_tour_begin());
        M.mastermind_tour_install_step(1);
        const pending = M.on_mastermind_tour_next();
        assert.ok(M.mastermind_tour_busy);
        assert.deepStrictEqual(order, [0]);
        await M.on_mastermind_tour_next();
        assert.deepStrictEqual(order, [0], 'repeated next does not start another action');
        M.mastermind_tour_close();
        assert.ok(M.mastermind_tour_active, 'close waits for the animation');
        for (let i = 0; i < 4; i++) {
            assert.strictEqual(releases.length, i + 1, 'only one peg is in flight');
            releases[i]();
            await new Promise(resolve => setImmediate(resolve));
        }
        await pending;
        assert.deepStrictEqual(order, [0, 1, 2, 3]);
        assert.deepStrictEqual(M.current_guess, [0, 1, 2, 3]);
        assert.ok(M.mastermind_tour_action_complete);
        assert.ok(!M.mastermind_tour_busy);
    } finally {
        M.mastermind_tour_restore();
        M.set_mastermind_tour_place_callback(previous);
    }
    assert.deepStrictEqual(snapshot(), real);
});

test('tour: animated action restores focus only without a modal', async () => {
    reset_real();
    const real = snapshot();
    const previousDocument = globalThis.document;
    const previous = M.set_mastermind_tour_place_callback(index => {
        assert.ok(M.place_color(index));
        return Promise.resolve(true);
    });
    try {
        globalThis.document = undefined;
        assert.ok(M.mastermind_tour_begin());
        M.mastermind_tour_install_step(1);
        const elements = {};
        const documentStub = {
            body: {},
            activeElement: null,
            getElementById: id => elements[id] || null,
            querySelectorAll: () => []
        };
        [
            'mastermind-tour-panel', 'mastermind-tour-progress', 'mastermind-tour-title',
            'mastermind-tour-text', 'btn-mastermind-tour-previous', 'btn-mastermind-tour-next',
            'btn-mastermind-tour-exit'
        ].forEach(id => {
            elements[id] = {
                textContent: '',
                disabled: false,
                setAttribute(name, value) { this[name] = String(value); },
                focus() { documentStub.activeElement = elements[id]; }
            };
        });
        const next = elements['btn-mastermind-tour-next'];
        let disabled = false;
        Object.defineProperty(next, 'disabled', {
            get() { return disabled; },
            set(value) {
                disabled = value;
                if (value) {
                    documentStub.activeElement = documentStub.body;
                }
            }
        });
        globalThis.document = documentStub;
        documentStub.activeElement = next;
        const pending = M.on_mastermind_tour_next();
        assert.ok(M.mastermind_tour_busy);
        assert.strictEqual(documentStub.activeElement, documentStub.body);
        await pending;
        assert.ok(M.mastermind_tour_action_complete);
        assert.strictEqual(documentStub.activeElement, next);
        M.mastermind_tour_install_step(1);
        documentStub.activeElement = next;
        const modalPending = M.on_mastermind_tour_next();
        const content = {};
        elements['release-notes-modal'] = { classList: { contains: () => false } };
        documentStub.activeElement = content;
        await modalPending;
        assert.strictEqual(documentStub.activeElement, content);
    } finally {
        M.mastermind_tour_restore();
        M.set_mastermind_tour_place_callback(previous);
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
    }
    assert.deepStrictEqual(snapshot(), real);
});

test('tour: spotlight glow pulses while its outline stays solid', () => {
    const css = readSource('game.css');
    const base = css.match(/\.mastermind-tour-spotlight\s*\{([^}]*)\}/);
    const keyframes = css.match(/@keyframes spotlight-pulse\s*\{([\s\S]*?)\n\}/);
    const reduced = css.match(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.mastermind-tour-spotlight\s*\{([^}]*)\}/);
    const dark = css.match(/@media \(prefers-color-scheme: dark\)\s*\{[\s\S]*?\.mastermind-tour-spotlight\s*\{([^}]*)\}/);
    const forced = css.match(/@media \(forced-colors: active\)\s*\{[\s\S]*?\.mastermind-tour-spotlight\s*\{([^}]*)\}/);
    assert.ok(base && base[1].includes('--spotlight: #b8860b;'));
    assert.ok(base[1].includes('outline: 3px solid var(--spotlight);'));
    assert.ok(base[1].includes('filter: drop-shadow(0 0 6px var(--spotlight-glow));'));
    assert.ok(keyframes && keyframes[1].includes('filter: drop-shadow(0 0 14px var(--spotlight-glow));'));
    assert.ok(!keyframes[1].includes('outline'), 'pulse never dims or changes the outline');
    assert.ok(reduced && reduced[1].includes('animation: spotlight-pulse 1.8s ease-in-out infinite;'));
    assert.ok(dark && dark[1].includes('--spotlight: #f5b82e;'));
    assert.ok(dark[1].includes('--spotlight-glow: rgba(245, 184, 46, 0.55);'));
    assert.ok(forced && forced[1].includes('outline-color: CanvasText;'));
    assert.ok(forced[1].includes('filter: none;'));
    assert.ok(forced[1].includes('animation: none;'));
});

test('tour: game HTML and offline shell are wired', () => {
    const html = readSource('game.html');
    const sw = readSource('sw.js');
    assert.ok(html.indexOf('<button id="btn-mastermind-tour-exit" class="control-button subtle" type="button">Fermer</button>') >= 0);
    assert.ok(html.indexOf('<button id="btn-mastermind-tour"') >= 0);
    // game.html loads game.mjs as its single module entry; game.mjs imports
    // game-tour.mjs at the top, so the tour module is fully evaluated before
    // the game boot block at the bottom of game.mjs calls maybe_open()
    const gameScript = html.indexOf('<script type="module" src="game.mjs"></script>');
    assert.ok(gameScript >= 0, 'game boots as an ES module');
    const gameSrc = readSource('game.mjs');
    const tourSrc = readSource('game-tour.mjs');
    const css = readSource('game.css');
    const tourImport = gameSrc.indexOf("from './game-tour.mjs'");
    const bootCall = gameSrc.indexOf('mastermind_tour_maybe_open();');
    assert.ok(tourImport >= 0 && bootCall >= 0 && tourImport < bootCall, 'tour loads before the game boot');
    assert.ok(tourSrc.indexOf("from './game-model.mjs'") >= 0, 'tour uses the extracted model');
    assert.ok(tourSrc.indexOf("from './game.mjs'") === -1, 'tour does not import the UI');
    assert.ok(gameSrc.indexOf('set_mastermind_tour_place_callback(place_color_tour_animated);') >= 0,
        'game registers the tour placement animator');
    assert.ok(gameSrc.indexOf('return place_color_animated(index, palette_buttons[index], true);') >= 0,
        'tour flights start at their palette buttons');
    assert.ok(css.indexOf('#game-section.mastermind-tour-active .palette-peg:disabled') >= 0,
        'tour palette sources stay fully opaque');
    assert.ok(sw.indexOf("'./game-tour.mjs'") >= 0, 'tour belongs to the offline shell');
    assert.ok(sw.indexOf("'./game-model.mjs'") >= 0, 'model belongs to the offline shell');
    assert.ok(/var CACHE = 'mastermind-v\d+';/.test(sw), 'offline cache is versioned');
});

test('tour: Escape yields while the release-notes modal is open', () => {
    const previousDocument = globalThis.document;
    const overlay = { classList: { contains: () => false } };
    globalThis.document = {
        getElementById: id => id === 'release-notes-modal' ? overlay : null
    };
    let prevented = 0;
    let stopped = 0;
    try {
        reset_real();
        assert.ok(M.mastermind_tour_begin());
        M.on_mastermind_tour_keydown({
            key: 'Escape',
            preventDefault: () => { prevented++; },
            stopImmediatePropagation: () => { stopped++; }
        });
        assert.strictEqual(prevented, 0);
        assert.strictEqual(stopped, 0);
        assert.ok(M.mastermind_tour_active);
    } finally {
        M.mastermind_tour_restore();
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
    }
});

