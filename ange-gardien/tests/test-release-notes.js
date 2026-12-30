test('release notes: the newest entry matches the current build version', () => {
    assertEqual(E.RELEASE_NOTES[0].version, E.AG_VERSION);
});

test('release notes: entries are newest first, well-formed, and capped', () => {
    assertTrue(Array.isArray(E.RELEASE_NOTES) && E.RELEASE_NOTES.length > 0, 'notes exist');
    assertEqual(E.RELEASE_NOTES_CAP, 8, 'the modal caps at 8 versions');
    let previous = null;
    E.RELEASE_NOTES.forEach(function(entry) {
        assertTrue(/^v[0-9]+$/.test(entry.version), 'version label shape: ' + entry.version);
        assertTrue(Array.isArray(entry.notes) && entry.notes.length > 0,
            'at least one note for ' + entry.version);
        entry.notes.forEach(function(note) {
            assertTrue(typeof note === 'string' && note.length > 0,
                'non-empty note string for ' + entry.version);
        });
        if (previous !== null) {
            assertTrue(parseInt(entry.version.slice(1), 10) < parseInt(previous.slice(1), 10),
                'newest first: ' + previous + ' then ' + entry.version);
        }
        previous = entry.version;
    });
});

test('release notes: the module is wired into the app, loaders, and offline shell', () => {
    const app = read_src('src/ui/app.mjs');
    assertTrue(app.includes("import { RELEASE_NOTES, RELEASE_NOTES_CAP } from '../core/release-notes.mjs';"),
        'app imports the data module');
    assertTrue(app.includes('RELEASE_NOTES: RELEASE_NOTES,'), 'app injects the notes');
    assertTrue(app.includes('RELEASE_NOTES_CAP: RELEASE_NOTES_CAP,'), 'app injects the cap');
    const index = read_src('index.html');
    assertTrue(index.includes('src="src/core/release-notes.mjs"'), 'index loads the module');
    const ui = read_src('tests/test-ui.html');
    assertTrue(ui.includes('src="../src/core/release-notes.mjs"'), 'test-ui loads the module');
    const sw = read_src('sw.mjs');
    assertTrue(sw.includes("'./src/core/release-notes.mjs'"), 'APP_SHELL caches the module');
    const actions = read_src('src/ui/menu-actions.mjs');
    assertTrue(actions.includes("if (action === 'notes')"), 'the notes action exists');
    assertTrue(actions.includes("title: 'Notes de version'"), 'the modal title');
});
