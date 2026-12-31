const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function mjsToClassic(src) {
    src = src.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^import\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
    src = src.replace(/^export\s+default\s+.*?;?\s*$/gm, '');
    src = src.replace(/^export\s+(const|let|var|function|class)\s/gm, '$1 ');
    return src;
}

function readModule(name) {
    return mjsToClassic(fs.readFileSync(path.join(__dirname, name), 'utf8'));
}

const sources = readModule('../storage.mjs') + '\n' +
    readModule('mastermind-version.mjs') + '\n' +
    readModule('mastermind-release-notes.mjs') + '\n' +
    readModule('mastermind-modal.mjs');

function make_storage(initial) {
    const data = new Map(Object.entries(initial || {}));
    return {
        data,
        getItem: key => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => { data.set(key, String(value)); },
        removeItem: key => { data.delete(key); }
    };
}

function load_modal(storage) {
    return new Function('localStorage', sources + '\n;return {' +
        'version_number, is_newer_version, MASTERMIND_VERSION_KEY,' +
        'load_last_version_seen, save_last_version_seen,' +
        'RELEASE_NOTES, MASTERMIND_VERSION, filter_release_notes,' +
        'open_modal_overlay, any_modal_open, is_hidden, modal_focusables,' +
        'open_modal, close_modal, on_modal_keydown,' +
        'build_release_notes_content, open_release_notes_modal,' +
        'update_notes_link, close_release_notes_modal, boot_release_notes' +
        '};')(storage);
}

function make_modal_dom() {
    const focused = [];
    const documentListeners = {};
    function makeEl(id, hidden) {
        const classes = new Set(hidden ? ['hidden'] : []);
        const el = {
            id,
            attributes: {},
            children: [],
            listeners: {},
            className: '',
            textContent: '',
            disabled: false,
            parentElement: null,
            classList: {
                add: c => classes.add(c),
                remove: c => classes.delete(c),
                contains: c => classes.has(c),
                toggle: (c, force) => { if (force) { classes.add(c); } else { classes.delete(c); } }
            },
            setAttribute(name, value) { this.attributes[name] = String(value); },
            getAttribute(name) { return this.attributes[name] === undefined ? null : this.attributes[name]; },
            addEventListener(type, listener) { this.listeners[type] = listener; },
            appendChild(child) { this.children.push(child); },
            focus: () => { focused.push(el); },
            querySelector: () => makeEl('card', false),
            querySelectorAll: () => []
        };
        return el;
    }
    const elements = {
        'release-notes-modal': makeEl('release-notes-modal', true),
        'release-notes-content': makeEl('release-notes-content', false),
        'btn-release-notes': makeEl('btn-release-notes', false),
        'btn-close-release-notes': makeEl('btn-close-release-notes', false),
        'main-content': makeEl('main-content', false)
    };
    const body = makeEl('body', false);
    const documentStub = {
        body,
        activeElement: elements['btn-release-notes'],
        getElementById: id => elements[id] || null,
        createElement: tag => makeEl(tag, false),
        contains: () => true,
        addEventListener: (type, listener) => { documentListeners[type] = listener; }
    };
    return { documentStub, elements, focused, makeEl, documentListeners, body };
}

function with_modal_dom(fn, initial) {
    const previousDocument = globalThis.document;
    const dom = make_modal_dom();
    const storage = make_storage(initial);
    const M = load_modal(storage);
    globalThis.document = dom.documentStub;
    try {
        fn(dom, M, storage);
    } finally {
        if (previousDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = previousDocument;
        }
    }
}

test('version helpers parse and compare version strings', () => {
    const M = load_modal(make_storage());
    assert.strictEqual(M.version_number('v12'), 12);
    assert.strictEqual(M.version_number('v123'), 123);
    assert.strictEqual(M.version_number('12'), 0);
    assert.strictEqual(M.version_number('abc'), 0);
    assert.strictEqual(M.version_number(null), 0);
    assert.ok(M.is_newer_version('v13', 'v12'));
    assert.ok(!M.is_newer_version('v12', 'v12'));
    assert.ok(M.is_newer_version('v12', ''));
});

test('current version matches the cache and release notes are newest-first', () => {
    const M = load_modal(make_storage());
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    const match = /var CACHE = 'mastermind-(v\d+)'/.exec(sw);
    assert.ok(match);
    assert.strictEqual(M.MASTERMIND_VERSION, match[1]);
    assert.strictEqual(M.RELEASE_NOTES[0].version, M.MASTERMIND_VERSION);
    let previous = Infinity;
    for (const entry of M.RELEASE_NOTES) {
        assert.match(entry.version, /^v\d+$/);
        const number = M.version_number(entry.version);
        assert.ok(number < previous);
        previous = number;
        assert.ok(Array.isArray(entry.notes) && entry.notes.length > 0);
        for (const note of entry.notes) {
            assert.ok(note.length > 0);
            assert.ok(!note.startsWith('- '));
        }
    }
});

test('version seen persistence uses the dedicated Mastermind key', () => {
    const storage = make_storage();
    const M = load_modal(storage);
    assert.strictEqual(M.MASTERMIND_VERSION_KEY, 'mastermind-version-seen');
    assert.strictEqual(M.load_last_version_seen(), '');
    M.save_last_version_seen('v12');
    assert.strictEqual(M.load_last_version_seen(), 'v12');
    M.save_last_version_seen('v13');
    assert.strictEqual(storage.data.get('mastermind-version-seen'), 'v13');
});

test('release-note filtering returns every newer entry without a cap', () => {
    const M = load_modal(make_storage());
    const notes = [];
    for (let version = 10; version >= 1; version--) {
        notes.push({ version: 'v' + version, notes: ['note ' + version] });
    }
    assert.strictEqual(M.filter_release_notes(notes, '').length, 10);
    assert.deepStrictEqual(M.filter_release_notes(notes, 'v4').map(entry => entry.version),
        ['v10', 'v9', 'v8', 'v7', 'v6', 'v5']);
    assert.strictEqual(M.filter_release_notes(notes, 'v10').length, 0);
    assert.strictEqual(M.filter_release_notes(notes, 'v999').length, 0);
});

test('release-note rendering creates lists and badges only fresh versions', () => {
    with_modal_dom((dom, M) => {
        M.build_release_notes_content([
            { version: 'v13', notes: ['nouveau A', 'nouveau B'] },
            { version: 'v12', notes: ['ancien'] }
        ], ['v13']);
        const content = dom.elements['release-notes-content'];
        assert.strictEqual(content.children.length, 2);
        const fresh = content.children[0];
        const seen = content.children[1];
        assert.strictEqual(fresh.className, 'release-notes-entry');
        assert.strictEqual(fresh.children[0].textContent, 'v13 ');
        assert.strictEqual(fresh.children[0].children[0].className, 'release-notes-new');
        assert.strictEqual(fresh.children[0].children[0].textContent, 'Nouveau');
        assert.strictEqual(fresh.children[1].children.length, 2);
        assert.strictEqual(fresh.children[1].children[0].textContent, 'nouveau A');
        assert.strictEqual(seen.children[0].children.length, 0);
    });
});

test('modal focusables exclude disabled and hidden elements', () => {
    with_modal_dom((dom, M) => {
        const parent = dom.makeEl('parent', true);
        const child = dom.makeEl('child', false);
        child.parentElement = parent;
        assert.ok(M.is_hidden(child));
        assert.ok(!M.is_hidden(dom.makeEl('visible', false)));
        const visible = dom.makeEl('visible', false);
        const disabled = dom.makeEl('disabled', false);
        disabled.disabled = true;
        const hidden = dom.makeEl('hidden', true);
        const overlay = { querySelectorAll: () => [visible, disabled, hidden] };
        assert.deepStrictEqual(M.modal_focusables(overlay), [visible]);
    });
});

test('opening records seen news and closing unlocks scroll, updates the link, and restores focus', () => {
    with_modal_dom((dom, M, storage) => {
        const link = dom.elements['btn-release-notes'];
        M.update_notes_link();
        assert.ok(link.classList.contains('has-news'));
        assert.strictEqual(link.getAttribute('aria-label'), 'Nouveautés, non lues');
        const shown = M.open_release_notes_modal();
        assert.strictEqual(shown.length, M.RELEASE_NOTES.length);
        assert.strictEqual(storage.data.get('mastermind-version-seen'), M.MASTERMIND_VERSION);
        assert.ok(!dom.elements['release-notes-modal'].classList.contains('hidden'));
        assert.ok(dom.body.classList.contains('modal-open'));
        assert.strictEqual(dom.focused[dom.focused.length - 1], dom.elements['release-notes-content']);
        M.close_release_notes_modal();
        assert.ok(dom.elements['release-notes-modal'].classList.contains('hidden'));
        assert.ok(!dom.body.classList.contains('modal-open'));
        assert.ok(!link.classList.contains('has-news'));
        assert.strictEqual(link.getAttribute('aria-label'), 'Nouveautés');
        assert.strictEqual(dom.focused[dom.focused.length - 1], link);
    });
});

test('fallback notes are display-only and never move the seen marker backwards', () => {
    with_modal_dom((dom, M, storage) => {
        const shown = M.open_release_notes_modal();
        assert.strictEqual(shown.length, 1);
        assert.strictEqual(shown[0].version, M.MASTERMIND_VERSION);
        assert.strictEqual(storage.data.get('mastermind-version-seen'), 'v999');
        const content = dom.elements['release-notes-content'];
        assert.strictEqual(content.children.length, 1);
        assert.strictEqual(content.children[0].children[0].children.length, 0);
        M.close_release_notes_modal();
    }, { 'mastermind-version-seen': 'v999' });
});

test('Escape closes the modal and consumes the event', () => {
    with_modal_dom((dom, M) => {
        let prevented = 0;
        let stopped = 0;
        const event = {
            key: 'Escape',
            preventDefault: () => { prevented++; },
            stopImmediatePropagation: () => { stopped++; }
        };
        M.on_modal_keydown(event);
        assert.strictEqual(prevented, 0);
        M.open_release_notes_modal();
        M.on_modal_keydown(event);
        assert.strictEqual(prevented, 1);
        assert.strictEqual(stopped, 1);
        assert.ok(dom.elements['release-notes-modal'].classList.contains('hidden'));
    });
});

test('Tab cycles focus inside the modal', () => {
    with_modal_dom((dom, M) => {
        const content = dom.elements['release-notes-content'];
        const close = dom.elements['btn-close-release-notes'];
        dom.elements['release-notes-modal'].querySelectorAll = () => [content, close];
        M.open_release_notes_modal();
        let prevented = 0;
        dom.documentStub.activeElement = close;
        M.on_modal_keydown({ key: 'Tab', shiftKey: false, preventDefault: () => { prevented++; } });
        assert.strictEqual(prevented, 1);
        assert.strictEqual(dom.focused[dom.focused.length - 1], content);
        dom.documentStub.activeElement = content;
        M.on_modal_keydown({ key: 'Tab', shiftKey: true, preventDefault: () => { prevented++; } });
        assert.strictEqual(dom.focused[dom.focused.length - 1], close);
        M.on_modal_keydown({ key: 'Enter', preventDefault: () => { prevented++; } });
        assert.strictEqual(prevented, 2);
        M.close_release_notes_modal();
    });
});

test('boot wires the header, close button, keyboard handler, and backdrop', () => {
    with_modal_dom((dom, M) => {
        M.boot_release_notes();
        const link = dom.elements['btn-release-notes'];
        const overlay = dom.elements['release-notes-modal'];
        assert.strictEqual(typeof link.listeners.click, 'function');
        assert.strictEqual(typeof dom.elements['btn-close-release-notes'].listeners.click, 'function');
        assert.strictEqual(typeof dom.documentListeners.keydown, 'function');
        assert.strictEqual(typeof overlay.listeners.click, 'function');
        link.listeners.click();
        assert.ok(!overlay.classList.contains('hidden'));
        overlay.listeners.click.call(overlay, { target: overlay });
        assert.ok(overlay.classList.contains('hidden'));
    });
});

test('both pages include the accessible dialog and offline release modules', () => {
    const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    for (const file of ['index.html', 'game.html']) {
        const html = fs.readFileSync(path.join(__dirname, file), 'utf8');
        assert.ok(html.includes('href="mastermind-modal.css"'), file + ' loads modal styles');
        assert.ok(html.includes('id="btn-release-notes"'), file + ' has a header button');
        assert.ok(html.includes('role="dialog" aria-modal="true"'), file + ' has a modal dialog');
        assert.match(html, /id="release-notes-content"[^>]*tabindex="0"/);
    }
    for (const file of ['mastermind-modal.css', 'mastermind-version.mjs',
        'mastermind-release-notes.mjs', 'mastermind-modal.mjs']) {
        assert.ok(sw.includes("'./" + file + "'"), file + ' belongs to the offline shell');
    }
});

test('mode-switch links share the header with release notes', () => {
    const css = fs.readFileSync(path.join(__dirname, 'mastermind-modal.css'), 'utf8');
    assert.ok(css.includes('.header-notes-link + .header-notes-link'));
    assert.match(css, /@media screen and \(max-width: 480px\)\s*\{\s*header h1\s*\{/);
    for (const [file, href] of [['index.html', 'game.html'], ['game.html', 'index.html']]) {
        const html = fs.readFileSync(path.join(__dirname, file), 'utf8');
        const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
        const mode = header.indexOf('class="header-notes-link header-mode-switch"');
        const notes = header.indexOf('id="btn-release-notes"');
        assert.ok(mode >= 0 && notes > mode, file + ' places the mode link before Nouveautés');
        assert.ok(header.includes('href="' + href + '"'), file + ' keeps its mode destination');
        assert.ok(!html.includes('class="mode-switch"'), file + ' removes the old body link');
    }
});
