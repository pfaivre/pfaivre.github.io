// Unit tests for the digital clocks storage handling and label rendering, run with gjs:
//   gjs digital-clocks/digital_clocks.test.js   (from the repo root)
//   gjs digital_clocks.test.js                  (from the digital-clocks/ directory)
//
// digital_clocks.js touches document/localStorage at load time, so each test
// loads the source into a fresh Function scope with stubbed globals — no real
// globals are touched.

const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'digital_clocks.js']));
if (!ok) {
    throw new Error('cannot read digital_clocks.js next to ' + scriptPath);
}
const src = byteArray.toString(bytes);

/* ---------- stubs ---------- */

function make_localStorage(initial) {
    const data = new Map(Object.entries(initial || {}));
    return {
        getItem: k => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => { data.set(k, String(v)); },
        removeItem: k => { data.delete(k); },
    };
}

function make_element(tag, doc) {
    const el = {
        tagName: tag,
        id: '',
        children: [],
        dataset: {},
        style: {},
        parentElement: null,
        nextSibling: null,
        classList: {
            _set: new Set(),
            add(...cs) { cs.forEach(c => this._set.add(c)); },
            remove(...cs) { cs.forEach(c => this._set.delete(c)); },
            contains(c) { return this._set.has(c); },
        },
        append(...kids) {
            kids.forEach(k => { k.parentElement = el; el.children.push(k); doc._register(k); });
        },
        appendChild(k) { el.append(k); return k; },
        insertBefore(k, ref) {
            k.parentElement = el;
            const i = el.children.indexOf(ref);
            if (i === -1) { el.children.push(k); } else { el.children.splice(i, 0, k); }
            doc._register(k);
            return k;
        },
        remove() {
            if (el.parentElement) {
                const i = el.parentElement.children.indexOf(el);
                if (i !== -1) { el.parentElement.children.splice(i, 1); }
                el.parentElement = null;
            }
            doc._unregister(el);
        },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
        querySelectorAll(sel) {
            const cls = sel.replace(/^\./, '');
            const out = [];
            (function walk(e) {
                e.children.forEach(c => {
                    if (c.classList && c.classList.contains(cls)) { out.push(c); }
                    walk(c);
                });
            })(el);
            return out;
        },
        addEventListener() {},
        setAttribute(k, v) { this[k] = v; },
        setPointerCapture() {},
        animate() {},
        getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; },
        closest() { return null; },
        cloneNode() { return make_element(el.tagName, doc); },
    };
    doc._register(el);
    return el;
}

function make_document() {
    const doc = {
        _all: [],
        _register(el) { if (!doc._all.includes(el)) { doc._all.push(el); } },
        _unregister(el) {
            const i = doc._all.indexOf(el);
            if (i !== -1) { doc._all.splice(i, 1); }
        },
        createElement(tag) { return make_element(tag, doc); },
        getElementById(id) { return doc._all.find(e => e.id === id) || null; },
        querySelectorAll(sel) {
            if (sel === '#main-content > .section') {
                const main = doc.getElementById('main-content');
                return main ? main.children.filter(c => c.classList.contains('section')) : [];
            }
            if (sel.startsWith('.')) {
                const cls = sel.slice(1);
                return doc._all.filter(e => e.classList && e.classList.contains(cls));
            }
            return [];
        },
        elementFromPoint() { return null; },
        addEventListener() {},
        body: null,
    };
    doc.body = make_element('body', doc);
    // The static elements index.html provides
    const main = make_element('div', doc);
    main.id = 'main-content';
    doc.body.append(main);
    const add_button_section = make_element('div', doc);
    add_button_section.id = 'add_clock_button';
    main.append(add_button_section);
    ['new-clock-timezone', 'new-clock-name', 'btn-add-new-clock',
     'btn-cancel-new-clock', 'new-clock-modal', 'clock-actions',
     'btn-remove-clock'].forEach(id => {
        const el = make_element('div', doc);
        el.id = id;
        doc.body.append(el);
    });
    return doc;
}

function load_app(storage_initial) {
    const localStorage = make_localStorage(storage_initial);
    const document = make_document();
    const window = { Intl: Intl, matchMedia: () => ({ matches: false }) };
    const setInterval = () => 0;
    const factory = new Function('localStorage', 'document', 'window', 'setInterval',
        src + '\n;return {' +
        'STORAGE_KEY, MD5, default_clocks, load_clocks, save_clocks,' +
        'initialize_page, add_clock, remove_clock, reset_clocks, toggle_highlight,' +
        'get clocks() { return clocks; }, set clocks(v) { clocks = v; }' +
        '};');
    const app = factory(localStorage, document, window, setInterval);
    return { app, localStorage, document };
}

/* ---------- tiny test harness ---------- */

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
    if (!cond) { throw new Error(msg || 'assertion failed'); }
}

function assertDeepEqual(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) {
        throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ', got ' + a);
    }
}

/* ---------- tests ---------- */

test('storage key is the namespaced "digital-clocks"', () => {
    const { app } = load_app({});
    assertEqual(app.STORAGE_KEY, 'digital-clocks');
});

test('first run: defaults are saved under the namespaced key, old key untouched', () => {
    const { app, localStorage } = load_app({});
    assertEqual(app.clocks.length, 7);
    assertTrue(localStorage.getItem('digital-clocks') !== null, 'new key written');
    assertEqual(localStorage.getItem('clocks'), null, 'old key must not be written');
    const stored = JSON.parse(localStorage.getItem('digital-clocks'));
    assertDeepEqual(stored.map(c => c.label), app.default_clocks().map(c => c.label));
});

test('corrupt JSON in storage falls back to defaults instead of throwing', () => {
    const { app } = load_app({ 'digital-clocks': 'not json{' });
    assertDeepEqual(app.clocks.map(c => c.label),
        app.default_clocks().map(c => c.label), 'fell back to defaults');
});

test('non-array JSON in storage falls back to defaults', () => {
    const { app } = load_app({ 'digital-clocks': '{"a":1}' });
    assertEqual(app.clocks.length, 7);
});

test('malformed entries are dropped, valid ones kept', () => {
    const stored = [
        { id: 'a', label: 'A', timezone: 'UTC' },
        { id: 'b', label: 'B' },  // missing timezone
        null,
        'garbage',
        { id: 'c', label: 'C', timezone: 'Europe/Paris', tags: ['highlight'] },
    ];
    const { app } = load_app({ 'digital-clocks': JSON.stringify(stored) });
    assertDeepEqual(app.clocks.map(c => c.id), ['a', 'c']);
});

test('entries with a malformed tags field are dropped, valid ones kept', () => {
    const stored = [
        { id: 'a', label: 'A', timezone: 'UTC', tags: 'highlight' },       // not an array
        { id: 'b', label: 'B', timezone: 'UTC', tags: [1, 'highlight'] }, // non-string tag
        { id: 'c', label: 'C', timezone: 'UTC', tags: [] },
        { id: 'd', label: 'D', timezone: 'UTC', tags: ['highlight'] },
        { id: 'e', label: 'E', timezone: 'UTC' },                          // no tags: fine
    ];
    const { app } = load_app({ 'digital-clocks': JSON.stringify(stored) });
    assertDeepEqual(app.clocks.map(c => c.id), ['c', 'd', 'e']);
});

test('legacy "clocks" key is migrated to "digital-clocks"', () => {
    const legacy = [{ id: 'x', label: 'X', timezone: 'UTC' }];
    const { app, localStorage } = load_app({ 'clocks': JSON.stringify(legacy) });
    assertEqual(app.clocks.length, 1);
    assertEqual(app.clocks[0].label, 'X');
    assertEqual(localStorage.getItem('clocks'), null, 'old key removed after migration');
    assertDeepEqual(JSON.parse(localStorage.getItem('digital-clocks')), legacy,
        'data written under the new key');
});

test('toggle_highlight flips .highlight on the card and persists the tag', () => {
    const { app, document, localStorage } = load_app({});
    const sections = document.querySelectorAll('.section')
        .filter(s => s.querySelector('.digital_clock') && !s.classList.contains('highlight'));
    const section = sections[0];
    assertTrue(section, 'a non-highlighted clock exists');
    const id = section.querySelector('.digital_clock').id;
    app.toggle_highlight(section);
    assertTrue(section.classList.contains('highlight'), 'highlight class added');
    assertTrue(JSON.parse(localStorage.getItem('digital-clocks'))
        .find(c => c.id === id).tags.includes('highlight'), 'tag persisted');
    app.toggle_highlight(section);
    assertTrue(!section.classList.contains('highlight'), 'highlight class removed');
    assertTrue(!JSON.parse(localStorage.getItem('digital-clocks'))
        .find(c => c.id === id).tags.includes('highlight'), 'tag removed');
});

test('label is rendered via textContent, never innerHTML (stored-XSS fix)', () => {
    const { app, document } = load_app({});
    const payload = '<img src=x onerror=alert(1)>';
    const id = app.MD5(payload);
    app.add_clock(id, payload, 'UTC');
    const clockEl = document.getElementById(id);
    assertTrue(clockEl !== null, 'clock element exists');
    const labelEl = clockEl.querySelector('.label');
    assertEqual(labelEl.textContent, payload);
    assertEqual(labelEl.innerHTML, undefined, 'innerHTML must not be set from user input');
});

test('add/remove persist under the namespaced key only', () => {
    const { app, localStorage } = load_app({});
    const id = app.MD5('Test');
    app.add_clock(id, 'Test', 'UTC');
    assertEqual(JSON.parse(localStorage.getItem('digital-clocks')).length, 8);
    app.remove_clock(id);
    assertEqual(JSON.parse(localStorage.getItem('digital-clocks')).length, 7);
    assertEqual(localStorage.getItem('clocks'), null, 'old key must stay absent');
});

test('reset_clocks clears the namespaced key and restores defaults', () => {
    const { app, localStorage } = load_app({});
    app.reset_clocks();
    assertEqual(localStorage.getItem('digital-clocks') !== null, true, 'defaults re-saved');
    assertEqual(app.clocks.length, 7);
    assertEqual(localStorage.getItem('clocks'), null);
});

print('');
print(passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
    imports.system.exit(1);
}
