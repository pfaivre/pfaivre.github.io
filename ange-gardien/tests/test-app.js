// Composition smoke test: boots the REAL src/ui/app.mjs in Node against a
// fake browser, then drives the game through the hash-gated window.__AG
// harness exactly like tests/test-ui.html does in a real browser. Where the
// unit suite tests each factory in isolation, this file proves the wiring
// between them: module imports, factory adapters, boot, input dispatch, and
// the frame loop all compose without exceptions.
//
// The fake browser is deliberately minimal: a Proxy-based 2D context that
// no-ops every method (and counts calls), fake DOM elements, a Map-backed
// localStorage, and an Image whose data: URI src is parsed for the real PNG
// dimensions. All runtime code is native ES modules loaded via import().
// Everything installed on globalThis is removed again in an after() hook.

const node_path = require('node:path');
const { pathToFileURL } = require('node:url');
const { after } = require('node:test');

// ---------------------------------------------------------------- fake DOM

const draw_counts = {};
const warnings = [];

function count_call(name) {
    draw_counts[name] = (draw_counts[name] || 0) + 1;
}

// A 2D context that survives any draw call: known state lives in a backing
// store, value-returning methods get faithful-enough stubs, and every other
// method is a recorded no-op.
function universal_ctx(canvas) {
    const store = { canvas: canvas, fillStyle: '#000000', strokeStyle: '#000000',
        globalAlpha: 1, imageSmoothingEnabled: true, filter: 'none',
        font: '10px sans-serif', textAlign: 'left', textBaseline: 'alphabetic',
        lineWidth: 1, globalCompositeOperation: 'source-over',
        shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 };
    const gradient = function() {
        return { addColorStop: function() {} };
    };
    return new Proxy(store, {
        get: function(target, prop) {
            if (prop in target) { return target[prop]; }
            if (prop === 'measureText') {
                return function(s) { count_call('measureText'); return { width: String(s).length * 8 }; };
            }
            if (prop === 'getImageData') {
                return function(x, y, w, h) {
                    count_call('getImageData');
                    const width = Math.max(0, Math.round(w)), height = Math.max(0, Math.round(h));
                    return { width: width, height: height, data: new Uint8ClampedArray(width * height * 4) };
                };
            }
            if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
                return function() { count_call(prop); return gradient(); };
            }
            if (prop === 'createPattern') {
                return function() { count_call(prop); return { setTransform: function() {} }; };
            }
            if (prop === 'isPointInPath' || prop === 'isPointInStroke') {
                return function() { return false; };
            }
            return function() { count_call(String(prop)); };
        },
        set: function(target, prop, value) {
            target[prop] = value;
            return true;
        }
    });
}

function fake_canvas(width, height) {
    const canvas = { width: width, height: height, style: {},
        getContext: function() {
            if (!canvas._ctx) { canvas._ctx = universal_ctx(canvas); }
            return canvas._ctx;
        },
        getBoundingClientRect: function() {
            return { left: 0, top: 0, width: width, height: height,
                right: width, bottom: height };
        },
        addEventListener: function() {}, removeEventListener: function() {},
        setAttribute: function() {}, toDataURL: function() { return 'data:,'; },
        setPointerCapture: function() {}, releasePointerCapture: function() {},
        hasPointerCapture: function() { return false; }
    };
    return canvas;
}

function fake_element() {
    return { style: {}, textContent: '', setAttribute: function() {},
        appendChild: function() {}, removeChild: function() {},
        addEventListener: function() {}, removeEventListener: function() {},
        setPointerCapture: function() {}, releasePointerCapture: function() {},
        hasPointerCapture: function() { return false; } };
}

const main_canvas = fake_canvas(544, 384);
const elements = {
    'board-canvas': main_canvas,
    'game-status': fake_element(),
    'board-mirror': fake_element()
};

const fake_window = {
    innerWidth: 544, innerHeight: 384, devicePixelRatio: 1,
    addEventListener: function() {}, removeEventListener: function() {},
    getComputedStyle: function() {
        return { paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px' };
    }
};

const fake_document = {
    readyState: 'complete',
    getElementById: function(id) { return elements[id] || null; },
    createElement: function(tag) { return tag === 'canvas' ? fake_canvas(1, 1) : fake_element(); },
    querySelectorAll: function() { return []; },
    addEventListener: function() {}, removeEventListener: function() {},
    body: { appendChild: function() {}, removeChild: function() {} },
    defaultView: fake_window
};

function fake_match_media(query) {
    return { matches: false, media: query,
        addEventListener: function() {}, removeEventListener: function() {},
        addListener: function() {}, removeListener: function() {} };
}

const storage_map = new Map();
const fake_local_storage = {
    getItem: function(k) { return storage_map.has(k) ? storage_map.get(k) : null; },
    setItem: function(k, v) { storage_map.set(k, String(v)); },
    removeItem: function(k) { storage_map.delete(k); },
    clear: function() { storage_map.clear(); },
    key: function(i) { return Array.from(storage_map.keys())[i] || null; },
    get length() { return storage_map.size; }
};

// The atlas is an embedded data: URI; parse the PNG IHDR for real dimensions
// so source-rect math sees the same numbers as a browser.
function FakeImage() {
    this.width = 0;
    this.height = 0;
    this.onload = null;
    this.onerror = null;
}
Object.defineProperty(FakeImage.prototype, 'src', {
    get: function() { return this._src; },
    set: function(v) {
        this._src = v;
        const m = /^data:image\/png;base64,/.exec(v);
        if (m) {
            const buf = Buffer.from(v.slice(m[0].length), 'base64');
            this.width = buf.readUInt32BE(16);
            this.height = buf.readUInt32BE(20);
        }
        if (this.onload) { this.onload(); }
    }
});

// ------------------------------------------------------- global install/run

const installed = [];
const pre_keys = new Set(Object.getOwnPropertyNames(globalThis));
const original_console_warn = console.warn;

function install(key, value) {
    // Descriptor-based save/restore: reading globalThis[key] directly would
    // invoke getters (Node 26's built-in localStorage warns on access).
    installed.push([key, Object.getOwnPropertyDescriptor(globalThis, key)]);
    Object.defineProperty(globalThis, key,
        { value: value, writable: true, configurable: true, enumerable: true });
}

function uninstall_all() {
    console.warn = original_console_warn;
    for (const key of Object.getOwnPropertyNames(globalThis)) {
        if (!pre_keys.has(key) && !installed.some(function(e) { return e[0] === key; })) {
            delete globalThis[key];
        }
    }
    while (installed.length) {
        const entry = installed.pop();
        if (entry[1]) { Object.defineProperty(globalThis, entry[0], entry[1]); }
        else { delete globalThis[entry[0]]; }
    }
}

const raf_queue = [];
let boot_promise = null;
let clock = 0;

function boot_app() {
    if (!boot_promise) {
        boot_promise = (async function() {
            install('window', fake_window);
            install('document', fake_document);
            install('location', { hash: '#debug&s=5' });
            install('matchMedia', fake_match_media);
            install('requestAnimationFrame', function(cb) { raf_queue.push(cb); return raf_queue.length; });
            install('cancelAnimationFrame', function() {});
            install('Image', FakeImage);
            install('localStorage', fake_local_storage);
            console.warn = function(msg) { warnings.push(String(msg)); };

            await import(pathToFileURL(node_path.join(base_dir, 'src/ui/app.mjs')).href);
            const A = fake_window.__AG;
            // The rAF loop never runs under the fake scheduler; step the
            // first frames by hand so the title screen is drawn and its
            // widgets are built before any test inspects them.
            pump(A, 2);
            return A;
        })();
    }
    return boot_promise;
}

function pump(A, frames) {
    for (let i = 0; i < frames; i++) { clock += 16.7; A.frame(clock); }
}

function pump_until_idle(A, max) {
    for (let i = 0; i < max && A.transitioning(); i++) { clock += 16.7; A.frame(clock); }
}

after(uninstall_all);

// ------------------------------------------------------------------- tests

test('app: boots to the title screen against a fake browser', async function() {
    const A = await boot_app();
    assertTrue(!!A, 'window.__AG debug harness installed (hash #debug)');
    const st = A.state();
    assertEqual(st.screen, 'intro', 'boots to the title screen');
    assertTrue(!!st.save, 'a save exists (fresh or loaded)');
    const actions = A.widgets().map(function(w) { return w.action; });
    assertTrue(actions.indexOf('jouer') >= 0,
        'title screen shows the jouer widget: ' + actions.join(','));
});

test('app: frames advance the title screen and draw without exceptions', async function() {
    const A = await boot_app();
    pump(A, 12);
    const st = A.state();
    assertEqual(st.screen, 'intro', 'still on the title screen');
    assertTrue((draw_counts.drawImage || 0) > 0,
        'the draw path executed (' + (draw_counts.drawImage || 0) + ' drawImage calls)');
    assertEqual(warnings.length, 0, 'no console warnings: ' + warnings.join(' | '));
});

test('app: settings flow — links, release notes modal, reset cancel, and back', async function() {
    // Runs before the full-flow test and leaves the app back on the title
    // screen, so that test still starts from a clean intro state.
    const A = await boot_app();
    A.key('Tab');
    A.key('Enter');
    pump_until_idle(A, 90);
    assertEqual(A.state().screen, 'levels', 'Enter on the title opens level select');

    assertTrue(A.tap_action('settings'), 'settings nav widget activated');
    pump_until_idle(A, 90);
    assertEqual(A.state().screen, 'settings', 'settings screen open');
    const actions = A.widgets().map(function(w) { return w.action; });
    ['toggle_sound', 'toggle_music', 'cycle_render_quality', 'rules', 'notes', 'reset', 'back'].forEach(function(a) {
        assertTrue(actions.indexOf(a) >= 0, 'settings widget present: ' + a + ' in ' + actions.join(','));
    });

    assertEqual(A.state().save.settings.render_quality, 'auto',
        'a fresh save defaults to automatic rendering');
    assertTrue(A.tap_action('cycle_render_quality'), 'render quality cycles to performance');
    pump(A, 1);
    assertEqual(A.state().save.settings.render_quality, 'performance');
    assertEqual(A.state().status, 'Rendu : Performance.');
    assertTrue(A.tap_action('cycle_render_quality'), 'render quality cycles to native');
    pump(A, 1);
    assertEqual(A.state().save.settings.render_quality, 'native');
    assertEqual(A.state().status, 'Rendu : Natif.');
    assertTrue(A.tap_action('cycle_render_quality'), 'render quality returns to automatic');
    pump(A, 1);
    assertEqual(A.state().save.settings.render_quality, 'auto');
    assertEqual(A.state().status, 'Rendu : Automatique.');

    // The Notes de version link opens the release notes modal (single Fermer).
    assertTrue(A.tap_action('notes'), 'notes link activated');
    pump(A, 1);
    assertEqual(A.state().modal_title, 'Notes de version', 'release notes modal open');
    assertTrue(A.tap_action('modal_0'), 'Fermer activated');
    pump(A, 1);
    assertTrue(A.state().modal_hidden, 'release notes modal dismissed');

    // The Guide link opens the manual guide; page through to the end.
    assertTrue(A.tap_action('rules'), 'Guide link activated');
    pump(A, 1);
    assertTrue(!A.state().modal_hidden, 'guide modal open');
    let pages = 0;
    while (!A.state().modal_hidden && pages < 20) {
        pump(A, 1);
        A.tap_action('modal_1');
        pages++;
    }
    assertTrue(A.state().modal_hidden, 'guide dismissed after ' + pages + ' page taps');
    assertEqual(A.state().screen, 'settings', 'still on settings after the guide');

    // Reset asks for confirmation; Annuler keeps the save and the screen.
    assertTrue(A.tap_action('reset'), 'reset button activated');
    pump(A, 1);
    assertEqual(A.state().modal_title, 'Réinitialiser ?', 'reset confirmation open');
    A.tap_action('modal_1'); // Annuler
    pump(A, 1);
    assertTrue(A.state().modal_hidden, 'reset cancelled');
    assertEqual(A.state().screen, 'settings', 'still on settings after cancel');

    // Back to level select, then Escape to the title (clean state for the
    // full-flow test that follows).
    assertTrue(A.tap_action('back'), 'back activated');
    pump_until_idle(A, 90);
    assertEqual(A.state().screen, 'levels', 'back returns to level select');
    A.key('Escape');
    pump_until_idle(A, 90);
    assertEqual(A.state().screen, 'intro', 'Escape returns to the title');
    assertEqual(warnings.length, 0, 'no console warnings: ' + warnings.join(' | '));
});

test('app: full flow — level select, guide, solution placement, launch, win', async function() {
    const A = await boot_app();
    // Title -> level select via keyboard, like tests/test-ui.html does.
    A.key('Tab');
    A.key('Enter');
    pump_until_idle(A, 90);
    assertEqual(A.state().screen, 'levels', 'Enter on the title opens level select');

    const tapped = A.tap_action('level_1');
    assertTrue(tapped, 'level_1 widget activated');
    pump_until_idle(A, 90);
    assertEqual(A.state().screen, 'game', 'level 1 starts the game screen');

    // A fresh save has unseen help: dismiss the guide pages.
    let pages = 0;
    while (!A.state().modal_hidden && pages < 20) {
        pump(A, 1);
        A.tap_action('modal_1');
        pages++;
    }
    assertTrue(A.state().modal_hidden, 'guide dismissed after ' + pages + ' page taps');

    // Keyboard cursor reveal wiring (v61): at a zoomed board the arrow keys
    // pan the camera to lead the cursor cell by up to two tiles. Exercised
    // here against the real composition (real renderer, real camera module),
    // not a fixture — a missing reveal_cell or a broken adapter would throw
    // here. Geometry: 544x384 canvas at DPR 1 -> S=1, world viewport 544x336,
    // so '+' steps the board zoom from 1 to the 2 detent (vis 272x168) and
    // walking the cursor to the far corner (14,9) drives the camera into
    // its lead margin and pans it to the world bounds.
    pump_until_idle(A, 90);
    A.key('+');
    pump(A, 30);                                   // let the zoom animation finish
    assertEqual(A.state().board_zoom, 2, 'keyboard + zooms the board one detent');
    const pick_before = A.pick_fb(272, 192);
    assertTrue(pick_before && pick_before.type === 'cell', 'center pick hits a cell before the walk');
    for (let i = 0; i < 14; i++) { A.key('ArrowRight'); pump(A, 4); }
    for (let j = 0; j < 9; j++) { A.key('ArrowDown'); pump(A, 4); }
    pump(A, 40);                                   // let the camera glide to the reveal target
    const pick_after = A.pick_fb(272, 192);
    assertTrue(pick_after && pick_after.type === 'cell', 'center pick hits a cell after the walk');
    assertTrue(pick_after.x > pick_before.x || pick_after.y > pick_before.y,
        'the camera panned after the cursor walked to the far corner: ' +
        JSON.stringify(pick_before) + ' -> ' + JSON.stringify(pick_after));

    // Place the generated solution through the real input actions, launch,
    // and let the frame loop advance the simulation to its conclusion.
    const map = A.state().map;
    assertTrue(!!map && !!map.solution, 'a generated map with a solution exists');
    map.solution.arrows.forEach(function(a) { A.place_at(a.x, a.y, a.dir); });
    map.solution.katanas.forEach(function(k) { A.katana_at(k.x, k.y); });
    A.launch_run();
    let guard = 0;
    while (A.state().state === 'running' && guard++ < 4000) { clock += 16.7; A.frame(clock); }
    const st = A.state();
    assertEqual(st.state, 'won',
        'the placed solution wins the run (state=' + st.state + ', reason=' + st.reason + ')');
    assertEqual(warnings.length, 0, 'no console warnings during the flow: ' + warnings.join(' | '));
});

test('app: run events that change the mirror refresh it, including bush bounces', function() {
    // Composition wiring pin (v60 thermos finding): renderer.on_event in
    // src/ui/app.mjs must refresh the screen-reader mirror for every event
    // kind that mutates what the mirror describes. A bush bounce turns
    // Toudou (engine st.dir); without 'bounce' in the handler the mirror
    // keeps a stale facing — permanently in untimed mode, where the
    // per-second timer refresh no-ops (null second).
    const app = read_src('src/ui/app.mjs');
    const handler = app.slice(app.indexOf('renderer.on_event'));
    assertTrue(handler.includes("kind === 'bounce'"), 'bounce refreshes the mirror');
    assertTrue(handler.includes('AGAccessibility.update_mirror'), 'the handler calls update_mirror');
});
