// Unit tests for versioning, release notes, module order and HTML/SW wiring.
// Run with: node --test sudoku/sudoku-meta.test.js   (from the repo root)
// Modules load through sudoku-test-helpers.js (mjsToClassic + new Function).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const helpers = require('./sudoku-test-helpers.js');
const { make_localStorage_stub, load_sudoku_modules, readSource,
    VALID_SOLUTION, SIMPLE_PUZZLE } = helpers;

const localStorage_stub = make_localStorage_stub();
const M = load_sudoku_modules(localStorage_stub);
// Bound helpers keep the original closure-style call signatures in tests.
const reset_engine = () => helpers.reset_engine(M, localStorage_stub);
const load_puzzle = (puz, sol) => helpers.load_puzzle(M, puz, sol);

/* ---------- version and release notes ---------- */

test('version: version_number parses the numeric part of a version string', () => {
    assert.strictEqual(M.version_number('v4'), 4);
    assert.strictEqual(M.version_number('v1'), 1);
    assert.strictEqual(M.version_number('v123'), 123);
    assert.strictEqual(M.version_number(''), 0);
    assert.strictEqual(M.version_number(null), 0);
    assert.strictEqual(M.version_number(undefined), 0);
    assert.strictEqual(M.version_number('abc'), 0);
    assert.strictEqual(M.version_number('4'), 0);
});

test('version: is_newer_version compares version numbers', () => {
    assert.strictEqual(M.is_newer_version('v4', 'v3'), true);
    assert.strictEqual(M.is_newer_version('v3', 'v3'), false);
    assert.strictEqual(M.is_newer_version('v3', 'v4'), false);
    assert.strictEqual(M.is_newer_version('v4', ''), true, 'never-seen counts as older');
});

/* ---------- module evaluation order (browser circular import) ---------- */

// In the browser the engine and the solver form a circular import (the
// solver imports coordinate helpers from the engine), so the ENGINE module
// body evaluates before the SOLVER's. Loading the sources in that order
// reproduces the browser initialization: any evaluation-time read of a
// solver binding from the engine (e.g. DIFFICULTIES capturing TECHNIQUE_*
// constants) would see undefined and silently break difficulty generation —
// every difficulty would generate the same easy fallback puzzle. The main
// loader above concatenates solver-first and cannot catch that class of bug.
test('modules: DIFFICULTIES is initialized in browser evaluation order', () => {
    // Worst case: the engine body runs before the solver's (browser module
    // graph). The leaf modules have no imports, so their bindings are always
    // initialized first and the difficulty ranges can reference the constants.
    const M2 = new Function('localStorage',
        readSource('../storage.mjs') + '\n' +
        readSource('sudoku-version.mjs') + '\n' +
        readSource('sudoku-release-notes.mjs') + '\n' +
        readSource('sudoku-techniques.mjs') + '\n' +
        readSource('sudoku-board.mjs') + '\n' +
        readSource('sudoku-engine.mjs') + '\n' + // engine BEFORE solver: browser order
        readSource('sudoku-logic-solver.mjs') + '\n' +
        'return { DIFFICULTIES, TECHNIQUE_NAKED_SINGLE, TECHNIQUE_HIDDEN_SINGLE,' +
        'TECHNIQUE_LOCKED_CANDIDATES, TECHNIQUE_NAKED_PAIR, TECHNIQUE_HIDDEN_PAIR,' +
        'TECHNIQUE_X_WING, TECHNIQUE_BACKTRACKING };'
    )(make_localStorage_stub());
    // Ranges must be defined (not undefined) and match the solver constants.
    assert.strictEqual(M2.DIFFICULTIES.easy.min_technique, M2.TECHNIQUE_NAKED_SINGLE);
    assert.strictEqual(M2.DIFFICULTIES.easy.max_technique, M2.TECHNIQUE_HIDDEN_SINGLE);
    assert.strictEqual(M2.DIFFICULTIES.medium.min_technique, M2.TECHNIQUE_LOCKED_CANDIDATES);
    assert.strictEqual(M2.DIFFICULTIES.medium.max_technique, M2.TECHNIQUE_HIDDEN_PAIR);
    assert.strictEqual(M2.DIFFICULTIES.hard.min_technique, M2.TECHNIQUE_NAKED_PAIR);
    assert.strictEqual(M2.DIFFICULTIES.hard.max_technique, M2.TECHNIQUE_BACKTRACKING);
});

test('version: SUDOKU_VERSION matches the sw.js CACHE name', () => {
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    const m = /var CACHE = 'sudoku-(v\d+)'/.exec(sw);
    assert.ok(m, 'sw.js declares a sudoku-vN cache');
    assert.strictEqual(M.SUDOKU_VERSION, m[1], 'version module and SW cache stay in sync');
});

test('release notes: RELEASE_NOTES is newest-first and well-formed', () => {
    assert.ok(Array.isArray(M.RELEASE_NOTES));
    assert.ok(M.RELEASE_NOTES.length > 0, 'at least one entry');
    let previous = Infinity;
    for (const entry of M.RELEASE_NOTES) {
        assert.ok(/^v\d+$/.test(entry.version), entry.version + ' is a vN string');
        const num = M.version_number(entry.version);
        assert.ok(num < previous, 'newest first: ' + previous + ' then ' + entry.version);
        previous = num;
        assert.ok(Array.isArray(entry.notes) && entry.notes.length > 0, entry.version + ' has notes');
        for (const note of entry.notes) {
            assert.strictEqual(typeof note, 'string');
            assert.ok(note.length > 0, 'note is non-empty');
            assert.ok(!note.startsWith('- '), 'note has no list marker prefix: ' + note);
        }
    }
});

test('release notes: newest entry matches SUDOKU_VERSION', () => {
    assert.strictEqual(M.RELEASE_NOTES[0].version, M.SUDOKU_VERSION,
        'the newest release-notes entry is the current version');
});

test('release notes: filter_release_notes returns only newer entries', () => {
    const notes = [
        { version: 'v3', notes: ['c'] },
        { version: 'v2', notes: ['b'] },
        { version: 'v1', notes: ['a'] },
    ];
    assert.deepStrictEqual(M.filter_release_notes(notes, '').map(e => e.version), ['v3', 'v2', 'v1']);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v1').map(e => e.version), ['v3', 'v2']);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v2').map(e => e.version), ['v3']);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v3').map(e => e.version), []);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v99').map(e => e.version), []);
});

test('version seen: load returns empty string when never recorded, round-trips saves', () => {
    localStorage_stub.removeItem(M.SUDOKU_VERSION_KEY);
    assert.strictEqual(M.load_last_version_seen(), '');
    M.save_last_version_seen('v4');
    assert.strictEqual(M.load_last_version_seen(), 'v4');
    assert.strictEqual(localStorage_stub.getItem(M.SUDOKU_VERSION_KEY), 'v4');
    localStorage_stub.removeItem(M.SUDOKU_VERSION_KEY);
});

test('controls: redo, check and daily buttons are wired in the HTML', () => {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    assert.match(html, /<button id="btn-redo"[^>]*>Rétablir<\/button>/);
    assert.match(html, /<button id="btn-check"[^>]*>Vérifier<\/button>/);
    assert.match(html, /<button id="btn-daily"[^>]*>Défi du jour<\/button>/);
    // The daily button lives in the new-game modal, not the section head.
    assert.ok(html.indexOf('id="btn-daily"') > html.indexOf('id="new-game-modal"'),
        'the daily button belongs to the new-game modal');
    // Undo and redo form a joined visual group.
    assert.match(html, /<div class="btn-group">[\s\S]*id="btn-undo"[\s\S]*id="btn-redo"[\s\S]*<\/div>/);
    // The teachable-hint explanation line exists under the board.
    assert.match(html, /<div id="hint-line" class="hint-line"><\/div>/);
    assert.ok(!html.includes('opt-validity'), 'the validity checkbox is removed');
});

test('release notes: HTML controls and offline shell are wired', () => {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    assert.match(html, /<button id="btn-release-notes"[^>]*>Nouveautés<\/button>/);
    assert.match(html, /<div id="release-notes-modal" class="modal-overlay hidden">/);
    assert.match(html, /<button id="btn-close-release-notes"[^>]*>Fermer<\/button>/);
    const versionScript = html.indexOf('<script type="module" src="sudoku-version.mjs"></script>');
    const notesScript = html.indexOf('<script type="module" src="sudoku-release-notes.mjs"></script>');
    const uiScript = html.indexOf('<script type="module" src="sudoku-ui.mjs"></script>');
    assert.ok(versionScript >= 0 && versionScript < uiScript, 'the version module loads before the UI boot');
    assert.ok(notesScript >= 0 && notesScript < uiScript, 'the release notes load before the UI boot');
    assert.ok(sw.includes("'./sudoku-version.mjs'"), 'the version module belongs to the offline shell');
    assert.ok(sw.includes("'./sudoku-release-notes.mjs'"), 'the release notes belong to the offline shell');
});
