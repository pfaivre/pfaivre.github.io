// Unit tests for the Ataxx guided tour, run with Node's built-in test runner:
//   node --test ataxx/*.test.js
//
// The browser loads the split files as ES modules; under Node there is no
// shared scope across files, so the tests read the .mjs sources directly,
// strip the module syntax with mjsToClassic, concatenate them in dependency
// order (the same order as the import statements) and evaluate them in one
// shared function scope — what the browser's module graph provides.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Stub globalThis.localStorage before loading modules: Node 26 has an
// experimental localStorage global whose getter emits a warning when accessed
// without --localstorage-file. Setting a plain object here replaces the getter.
globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
};

// Strip ES module syntax to make a source loadable via new Function().
function mjsToClassic(src) {
    src = src.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^import\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
    src = src.replace(/^export\s+default\s+.*?;?\s*$/gm, '');
    src = src.replace(/^export\s+(const|let|var|function|class)\s/gm, '$1 ');
    return src;
}

// Dependency order, same as the import statements (and index.html).
const SOURCE_FILES = [
    '../storage.mjs',
    '../fx.mjs',
    'ataxx-engine.mjs',
    'ataxx-ai.mjs',
    'ataxx-anim.mjs',
    'ataxx-trace.mjs',
    'ataxx-ai-turn.mjs',
    'ataxx-tour.mjs',
    'ataxx-ui.mjs',
];

function load_app() {
    const src = SOURCE_FILES.map(function(f) {
        return mjsToClassic(fs.readFileSync(path.join(__dirname, f), 'utf8'));
    }).join('\n');
    // Every top-level declaration becomes part of the export, through a
    // getter so reassigned bindings (state, game_score_hist, ...) read live.
    // One name per top-level declaration statement, so the scrape sees them
    // all; a scraped name that is not actually defined throws at load.
    const names = [];
    const decl_re = /^(?:async\s+)?function\s*\*?\s+([A-Za-z_$][\w$]*)|^(?:var|let|const)\s+([A-Za-z_$][\w$]*)/gm;
    let m;
    while ((m = decl_re.exec(src))) {
        const n = m[1] || m[2];
        if (names.indexOf(n) === -1) {
            names.push(n);
        }
    }
    const check_stmt = names.map(function(n) {
        return 'if (typeof ' + n + ' === "undefined") { throw new Error("ataxx test loader: scraped top-level declaration \\"' + n + '\\" is not defined (matched inside a comment?)"); }';
    }).join('\n');
    const export_stmt = check_stmt + '\nreturn {' + names.map(function(n) {
        return 'get ' + n + '() { return ' + n + '; }';
    }).join(',') + '};';
    return new Function(src + '\n' + export_stmt)();
}

const A = load_app();

A.settings.log_moves = false;

test('tour: every scripted action produces its expected position and restores the real game', async () => {
    assert.deepEqual(A.ATAXX_TOUR_STEPS.map(step => step.id), [
        'objectif', 'clone', 'saut', 'capture', 'obstacles', 'passe', 'gagne'
    ]);
    for (let i = 0; i < A.ATAXX_TOUR_STEPS.length; i++) {
        const step = A.ATAXX_TOUR_STEPS[i];
        A.settings.mode = 'ai';
        A.settings.difficulty = 'normal';
        A.settings.pattern = 'none';
        A.settings.log_moves = false;
        A.new_game();
        const real = A.getState();
        const realBoard = real.board.slice();
        try {
            assert.equal(A.ataxx_tour_begin(), true, step.id + ' starts');
            A.ataxx_tour_install_step(i);
            assert.notEqual(A.getState(), real, step.id + ' uses a fake state');
            assert.equal(A.getState().board.length, 49);
            assert.equal(A.is_human_turn(), false, step.id + ' locks normal input');
            if (step.action) {
                await step.action();
            }
            assert.ok(step.verify(), step.id + ' produces its expected position');
        } finally {
            A.ataxx_tour_restore();
        }
        assert.equal(A.getState(), real, step.id + ' restores the same real state object');
        assert.deepEqual(A.getState().board, realBoard, step.id + ' preserves the real board');
        assert.equal(A.settings.mode, 'ai');
        assert.equal(A.is_human_turn(), true, step.id + ' unlocks the real game');
    }
});

test('tour: demo moves never overwrite the real save and restoration preserves settings and score history', async () => {
    const store = new Map();
    const previousStorage = globalThis.localStorage;
    let realHist = null;
    globalThis.localStorage = {
        getItem: key => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: key => { store.delete(key); }
    };
    try {
        A.settings.mode = 'ai';
        A.settings.difficulty = 'hard';
        A.settings.pattern = 'quincunx';
        A.settings.log_moves = false;
        A.new_game();
        const real = A.getState();
        const realBoard = real.board.slice();
        const saved = store.get('ataxx-game');
        realHist = A.game_score_hist;
        realHist.length = 0;
        realHist.push({ ply: 0, score: 123 });
        A.settings.log_moves = true;

        assert.equal(A.ataxx_tour_begin(), true);
        A.ataxx_tour_install_step(3);
        await A.ATAXX_TOUR_STEPS[3].action();
        assert.equal(store.get('ataxx-game'), saved, 'the demo move is not persisted');
        const demoMoveCount = A.getState().move_count;
        A.on_undo();
        assert.equal(A.getState().move_count, demoMoveCount, 'undo is locked during the tour');

        A.ataxx_tour_restore();
        assert.equal(A.getState(), real);
        assert.deepEqual(A.getState().board, realBoard);
        assert.equal(store.get('ataxx-game'), saved, 'the real save is unchanged');
        assert.equal(A.settings.mode, 'ai');
        assert.equal(A.settings.difficulty, 'hard');
        assert.equal(A.settings.pattern, 'quincunx');
        assert.equal(A.settings.log_moves, true);
        assert.equal(A.game_score_hist, realHist);
        assert.deepEqual(A.game_score_hist, [{ ply: 0, score: 123 }]);
        assert.equal(A.is_human_turn(), true);
    } finally {
        A.ataxx_tour_restore();
        if (realHist) {
            realHist.length = 0;
        }
        A.settings.mode = 'ai';
        A.settings.difficulty = 'normal';
        A.settings.pattern = 'none';
        A.settings.log_moves = false;
        if (previousStorage === undefined) {
            delete globalThis.localStorage;
        } else {
            globalThis.localStorage = previousStorage;
        }
    }
});

test('tour: completion keeps text stable and previous replays the step', async () => {
    A.settings.mode = 'ai';
    A.settings.pattern = 'none';
    A.settings.log_moves = false;
    A.new_game();
    const real = A.getState();
    const previousDocument = globalThis.document;
    try {
        assert.equal(A.ataxx_tour_begin(), true);
        A.ataxx_tour_install_step(1);
        await A.on_ataxx_tour_next();
        assert.ok(A.ATAXX_TOUR_STEPS[1].verify());

        const elements = {};
        [
            'ataxx-tour-panel', 'ataxx-tour-progress', 'ataxx-tour-title', 'ataxx-tour-text',
            'btn-ataxx-tour-previous', 'btn-ataxx-tour-exit', 'btn-ataxx-tour-next'
        ].forEach(id => {
            elements[id] = {
                attributes: {},
                textContent: '',
                disabled: false,
                setAttribute(name, value) { this.attributes[name] = String(value); }
            };
        });
        globalThis.document = { getElementById: id => elements[id] || null };
        A.ataxx_tour_render_panel();
        assert.equal(elements['ataxx-tour-text'].textContent, A.ATAXX_TOUR_STEPS[1].text);
        assert.match(elements['ataxx-tour-progress'].textContent, /Action terminée/);
        assert.equal(elements['btn-ataxx-tour-next'].textContent, 'Continuer');
        assert.equal(elements['btn-ataxx-tour-previous'].disabled, false);

        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        A.on_ataxx_tour_previous();
        assert.deepEqual(A.getState().board, A.ATAXX_TOUR_STEPS[1].setup().board);
        assert.equal(A.getState().move_count, 0);
        A.on_ataxx_tour_previous();
        assert.deepEqual(A.getState().board, A.ATAXX_TOUR_STEPS[0].setup().board);
        assert.equal(A.getState().move_count, 0);
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
        A.ataxx_tour_restore();
    }
    assert.equal(A.getState(), real);
});

test('tour: HTML controls and offline shell are wired', () => {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    assert.match(html, /<button id="btn-ataxx-tour-exit"[^>]*>Fermer<\/button>/);
    assert.match(html, /<button id="btn-ataxx-tour"[^>]*>Guide<\/button>/);
    const tourScript = html.indexOf('<script type="module" src="ataxx-tour.mjs"></script>');
    const uiScript = html.indexOf('<script type="module" src="ataxx-ui.mjs"></script>');
    assert.ok(tourScript >= 0 && tourScript < uiScript, 'the tour loads before the UI boot');
    assert.ok(sw.includes("'./ataxx-tour.mjs'"), 'the tour belongs to the offline shell');
    assert.match(sw, /var CACHE = 'ataxx-v\d+';/);
});

test('tour: boot offers an unseen guide before starting the restored game', () => {
    const ui = fs.readFileSync(path.join(__dirname, 'ataxx-ui.mjs'), 'utf8');
    assert.match(ui, /if \(!ataxx_tour_maybe_open\(\)\) \{\s*after_move\(null\);\s*\}/);
    assert.doesNotMatch(ui, /if \(!ataxx_restored_game\)\s*\{\s*ataxx_tour_maybe_open\(\);/);
});
