// Unit tests for the shiftwork clocks storage handling, clock-card semantics
// and modal focus flow, run with gjs:
//   gjs shiftwork-clocks/shiftwork_clocks.test.js   (from the repo root)
//   gjs shiftwork_clocks.test.js                    (from the shiftwork-clocks/ directory)
//
// shiftwork_clocks.js touches document/localStorage at load time, so each test
// loads the source into a fresh Function scope with stubbed globals — no real
// globals are touched.

const GLib = imports.gi.GLib;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'shiftwork_clocks.js']));
if (!ok) {
    throw new Error('cannot read shiftwork_clocks.js next to ' + scriptPath);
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

function sync_siblings(el) {
    el.children.forEach((c, i) => { c.nextSibling = el.children[i + 1] || null; });
}

function make_element(tag, doc) {
    const el = {
        tagName: tag,
        id: '',
        children: [],
        options: [],
        dataset: {},
        style: {},
        disabled: false,
        parentElement: null,
        nextSibling: null,
        classList: {
            _set: new Set(),
            add(...cs) { cs.forEach(c => this._set.add(c)); },
            remove(...cs) { cs.forEach(c => this._set.delete(c)); },
            contains(c) { return this._set.has(c); },
        },
        append(...kids) {
            kids.forEach(k => {
                k.parentElement = el;
                el.children.push(k);
                el.options.push(k);
                doc._register(k);
            });
            sync_siblings(el);
        },
        appendChild(k) { el.append(k); return k; },
        insertBefore(k, ref) {
            k.parentElement = el;
            // real DOM moves an existing child instead of duplicating it
            const existing = el.children.indexOf(k);
            if (existing !== -1) { el.children.splice(existing, 1); }
            const i = el.children.indexOf(ref);
            if (i === -1) { el.children.push(k); } else { el.children.splice(i, 0, k); }
            doc._register(k);
            sync_siblings(el);
            return k;
        },
        remove() {
            if (el.parentElement) {
                const i = el.parentElement.children.indexOf(el);
                if (i !== -1) { el.parentElement.children.splice(i, 1); }
                sync_siblings(el.parentElement);
                el.parentElement = null;
            }
            doc._unregister(el);
        },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
        querySelectorAll(sel) {
            const cls = sel.replace(/^\./, '');
            const out = [];
            (function walk(e) {
                // app code appends raw strings (h_3.append("3")) — skip them
                (e.children || []).forEach(c => {
                    if (c.classList && c.classList.contains(cls)) { out.push(c); }
                    if (c.children) { walk(c); }
                });
            })(el);
            return out;
        },
        addEventListener() {},
        setAttribute(k, v) { this[k] = v; },
        getAttribute(k) { return this[k]; },
        focus() { doc.activeElement = el; },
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
        contains() { return true; },
        activeElement: null,
        body: null,
    };
    doc.body = make_element('body', doc);
    doc.activeElement = doc.body;
    // The static elements index.html provides
    const main = make_element('main', doc);
    main.id = 'main-content';
    doc.body.append(main);
    const add_button_section = make_element('div', doc);
    add_button_section.id = 'add_clock_button';
    add_button_section.classList.add('section');
    const add_button = make_element('button', doc);
    add_button.classList.add('add_button');
    add_button_section.append(add_button);
    main.append(add_button_section);
    ['new-clock-timezone', 'new-clock-name', 'new-clock-day-start', 'new-clock-day-end',
     'btn-add-new-clock', 'btn-cancel-new-clock', 'clock-actions',
     'btn-remove-clock', 'clock-echo'].forEach(id => {
        const el = make_element('div', doc);
        el.id = id;
        doc.body.append(el);
    });
    const modal = make_element('div', doc);
    modal.id = 'new-clock-modal';
    modal.classList.add('modal-overlay', 'hidden');
    const card = make_element('div', doc);
    card.classList.add('modal');
    modal.append(card);
    doc.body.append(modal);
    doc.getElementById('clock-actions').classList.add('hidden');
    return doc;
}

function load_app(storage_initial) {
    const localStorage = make_localStorage(storage_initial);
    const document = make_document();
    const window = { Intl: Intl, matchMedia: () => ({ matches: false }) };
    const setInterval = () => 0;
    const factory = new Function('localStorage', 'document', 'window', 'setInterval',
        src + '\n;return {' +
        'DEFAULT_CLOCKS, clock_id, default_clocks, load_clocks, save_clocks,' +
        'initialize_page, add_clock, remove_clock, reset_clocks,' +
        'move_clock_section, show_clock_actions, hide_clock_actions,' +
        'open_new_clock_modal, close_new_clock_modal, announce_clock,' +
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

test('first run: defaults are saved under the "shiftwork-clocks" key', () => {
    const { app, localStorage } = load_app({});
    assertEqual(app.clocks.length, 7);
    assertTrue(localStorage.getItem('shiftwork-clocks') !== null, 'key written');
    const stored = JSON.parse(localStorage.getItem('shiftwork-clocks'));
    assertDeepEqual(stored.map(c => c.label), app.default_clocks().map(c => c.label));
});

test('corrupt JSON in storage falls back to defaults instead of throwing', () => {
    const { app } = load_app({ 'shiftwork-clocks': 'not json{' });
    assertDeepEqual(app.clocks.map(c => c.label),
        app.default_clocks().map(c => c.label), 'fell back to defaults');
});

test('non-array JSON in storage falls back to defaults', () => {
    const { app } = load_app({ 'shiftwork-clocks': '{"a":1}' });
    assertEqual(app.clocks.length, 7);
});

test('malformed entries are dropped, valid ones kept', () => {
    const stored = [
        { id: 'a', label: 'A', timezone: 'UTC', dayStart: 9, dayEnd: 17 },
        { id: 'b', label: 'B' },  // missing timezone
        null,
        'garbage',
        { id: 'c', label: 'C', timezone: 'Europe/Paris', dayStart: 8, dayEnd: 16 },
    ];
    const { app } = load_app({ 'shiftwork-clocks': JSON.stringify(stored) });
    assertDeepEqual(app.clocks.map(c => c.id), ['a', 'c']);
});

test('clock_id sanitizes labels into element ids', () => {
    const { app } = load_app({});
    assertEqual(app.clock_id('New-York'), 'New_York');
    // ids are ASCII-only by design: each non-ASCII/non-alnum run becomes one _
    assertEqual(app.clock_id('São Paulo!'), 'S_o_Paulo_');
});

test('label is rendered via textContent, never innerHTML (stored-XSS fix)', () => {
    const { app, document } = load_app({});
    const payload = '<img src=x onerror=alert(1)>';
    app.add_clock(payload, 'UTC', 9, 17);
    const section = document.getElementById(app.clock_id(payload)).parentElement;
    const titleEl = section.querySelector('.title');
    assertEqual(titleEl.textContent, payload);
    assertEqual(titleEl.innerHTML, undefined, 'innerHTML must not be set from user input');
});

test('clock card semantics: listitem section, button clock face, labelled close button', () => {
    const { app, document } = load_app({});
    const section = document.getElementById(app.clock_id('Toronto')).parentElement;
    assertEqual(section.getAttribute('role'), 'listitem');
    const clockEl = section.querySelector('.shiftwork_clock');
    assertEqual(clockEl.getAttribute('role'), 'button');
    assertEqual(clockEl.tabIndex, 0);
    assertEqual(clockEl.getAttribute('aria-label'), 'Toronto clock');
    assertEqual(clockEl.dataset.label, 'Toronto');
    const closeBtn = section.querySelector('.close_button');
    assertEqual(closeBtn.getAttribute('aria-label'), 'Remove the Toronto clock');
    assertEqual(closeBtn.textContent, '×');
});

test('add_clock persists; a duplicate label is rejected', () => {
    const { app, localStorage } = load_app({});
    app.add_clock('Test', 'UTC', 9, 17);
    assertEqual(JSON.parse(localStorage.getItem('shiftwork-clocks')).length, 8);
    app.add_clock('Test', 'Europe/Paris', 8, 16);  // same id -> rejected
    assertEqual(app.clocks.length, 8);
    assertEqual(JSON.parse(localStorage.getItem('shiftwork-clocks')).length, 8);
});

test('remove_clock persists and announces in the live region', () => {
    const { app, localStorage, document } = load_app({});
    const id = app.clock_id('Test');
    app.add_clock('Test', 'UTC', 9, 17);
    app.remove_clock(id);
    assertEqual(JSON.parse(localStorage.getItem('shiftwork-clocks')).length, 7);
    assertEqual(document.getElementById('clock-echo').textContent, 'Clock removed: Test');
});

test('reset_clocks clears the key and restores defaults', () => {
    const { app, localStorage } = load_app({});
    app.add_clock('Test', 'UTC', 9, 17);
    app.reset_clocks();
    assertEqual(app.clocks.length, 7);
    assertEqual(JSON.parse(localStorage.getItem('shiftwork-clocks')).length, 7);
});

test('move_clock_section reorders, persists, announces and keeps focus', () => {
    const { app, localStorage, document } = load_app({});
    const sections = () => document.querySelectorAll('#main-content > .section')
        .filter(s => s.querySelector('.shiftwork_clock'));
    const before = sections().map(s => s.querySelector('.shiftwork_clock').dataset.label).join(',');
    const sec = sections()[1];
    const focusEl = sec.querySelector('.shiftwork_clock');
    focusEl.focus();
    app.move_clock_section(sec, 1);  // ArrowRight
    const after = sections().map(s => s.querySelector('.shiftwork_clock').dataset.label).join(',');
    assertEqual(before, 'Toronto,New-York,London,Paris,Nicosia,Singapore,Manila');
    assertEqual(after, 'Toronto,London,New-York,Paris,Nicosia,Singapore,Manila');
    const stored = JSON.parse(localStorage.getItem('shiftwork-clocks'));
    assertEqual(stored[2].label, 'New-York', 'order persisted');
    assertEqual(document.activeElement, focusEl, 'focus kept on the moved clock');
    assertEqual(document.getElementById('clock-echo').textContent,
        'New-York moved to position 3 of 7');
});

test('action panel: shows the tapped clock, focuses the button, hides and restores focus', () => {
    const { app, document } = load_app({});
    const sections = document.querySelectorAll('#main-content > .section')
        .filter(s => s.querySelector('.shiftwork_clock'));
    const addBtn = document._all.find(e => e.classList.contains('add_button'));
    addBtn.focus();
    app.show_clock_actions(sections[0]);
    const panel = document.getElementById('clock-actions');
    const btn = document.getElementById('btn-remove-clock');
    assertTrue(!panel.classList.contains('hidden'), 'panel visible');
    assertEqual(btn.textContent, 'Remove the Toronto clock');
    assertEqual(btn.getAttribute('aria-label'), 'Remove the Toronto clock');
    assertEqual(document.activeElement, btn, 'focus moved into the panel');
    app.hide_clock_actions();
    assertTrue(panel.classList.contains('hidden'), 'panel hidden again');
    assertEqual(document.activeElement, addBtn, 'focus restored');
});

test('modal: open moves focus into the dialog, close restores it', () => {
    const { app, document } = load_app({});
    const addBtn = document._all.find(e => e.classList.contains('add_button'));
    addBtn.focus();
    app.open_new_clock_modal();
    const overlay = document.getElementById('new-clock-modal');
    assertTrue(!overlay.classList.contains('hidden'), 'modal visible');
    assertEqual(document.activeElement, overlay.querySelector('.modal'), 'focus on the dialog card');
    app.close_new_clock_modal();
    assertTrue(overlay.classList.contains('hidden'), 'modal hidden again');
    assertEqual(document.activeElement, addBtn, 'focus restored to the opener');
});

print('');
print(passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
    imports.system.exit(1);
}
