// Test cases: sw.js lifecycle against a fake CacheStorage (thermos review
// 2026-12-22 — atomic install, app-scoped offline match, awaited cache writes).
// Run by ange-gardien.test.js (gjs) — do not run standalone.

/* ---------- minimal synchronous thenable ----------
   The gjs harness runs test cases synchronously, so the fake CacheStorage and
   fetch speak in sync thenables: every .then() callback runs inline, and a
   "deferred" thenable can be left pending so a test can check that sw.js
   awaits the cache write before responding. States: pending/fulfilled/rejected. */

function SP(state, value) {
    this._state = state;
    this._value = value;
    this._kids = [];
}

SP.prototype._settle = function(state, value) {
    if (this._state !== 'pending') { return; }
    this._state = state;
    this._value = value;
    var kids = this._kids;
    this._kids = [];
    for (var i = 0; i < kids.length; i++) { kids[i](); }
};

SP.prototype.then = function(onF, onR) {
    var parent = this;
    var child = new SP('pending', undefined);
    function run() {
        var cb = parent._state === 'fulfilled' ? onF : onR;
        if (!cb) { child._settle(parent._state, parent._value); return; }
        var r;
        try { r = cb(parent._value); } catch (e) { child._settle('rejected', e); return; }
        if (r && typeof r.then === 'function') {
            r.then(function(v) { child._settle('fulfilled', v); },
                   function(e) { child._settle('rejected', e); });
        } else {
            child._settle('fulfilled', r);
        }
    }
    if (this._state === 'pending') { this._kids.push(run); } else { run(); }
    return child;
};

SP.prototype.catch = function(onR) { return this.then(null, onR); };

function sp_resolved(v) { var p = new SP('pending', undefined); p._settle('fulfilled', v); return p; }
function sp_rejected(e) { var p = new SP('pending', undefined); p._settle('rejected', e); return p; }
function sp_deferred() {
    var p = new SP('pending', undefined);
    p.resolve = function(v) { p._settle('fulfilled', v); };
    p.reject = function(e) { p._settle('rejected', e); };
    return p;
}

// Only Promise.all is needed by sw.js; non-thenable entries count as resolved
// values (activate's keys.map() yields undefined for kept caches).
var SPromise = {
    all: function(list) {
        var out = sp_deferred();
        var vals = new Array(list.length);
        var remaining = list.length;
        if (remaining === 0) { out.resolve(vals); return out; }
        list.forEach(function(p, i) {
            if (!p || typeof p.then !== 'function') {
                vals[i] = p;
                if (--remaining === 0) { out.resolve(vals); }
                return;
            }
            p.then(function(v) {
                vals[i] = v;
                if (--remaining === 0) { out.resolve(vals); }
            }, function(e) { out.reject(e); });
        });
        return out;
    }
};

/* ---------- fake browser environment ---------- */

var SW_ORIGIN = 'https://example.test';
var SW_BASE = SW_ORIGIN + '/ange-gardien/'; // directory URL of sw.js

// Minimal relative-URL resolution for cache keys ('./x', '../x', absolute).
function resolve_url(u) {
    if (/^[a-z]+:\/\//.test(u)) { return u; }
    if (u.indexOf('../') === 0) { return SW_ORIGIN + '/' + u.slice(3); }
    if (u.indexOf('./') === 0) { return SW_BASE + u.slice(2); }
    return SW_BASE + u;
}

function FakeURL(u) { this._u = u; }
Object.defineProperty(FakeURL.prototype, 'origin', {
    get: function() {
        var m = /^([a-z]+:\/\/[^\/]+)/.exec(this._u);
        return m ? m[1] : 'null';
    }
});

function FakeResponse(tag, ok) {
    this.tag = tag;
    this.ok = (ok === undefined) ? true : ok;
    this.type = 'default';
}
FakeResponse.prototype.clone = function() { return new FakeResponse(this.tag, this.ok); };
FakeResponse.error = function() {
    var r = new FakeResponse('error', false);
    r.type = 'error';
    return r;
};

// Builds a fresh fake origin (stores, fetch, self) and loads sw.js into a
// Function scope with every global faked; exports CACHE/APP_SHELL for tests.
// opts: offline, fail_urls (resolved urls whose fetch rejects),
//       put_mode ('immediate' | 'deferred' | 'fail').
function make_sw_env(opts) {
    opts = opts || {};
    var env = {
        stores: new Map(),   // cache name -> Map(resolved url -> FakeResponse)
        calls: [],           // 'skipWaiting', 'claim'
        warnings: [],
        listeners: {},
        deferred_puts: [],
        put_mode: opts.put_mode || 'immediate',
        offline: !!opts.offline,
        fail_urls: opts.fail_urls || []
    };

    function store(name) {
        if (!env.stores.has(name)) { env.stores.set(name, new Map()); }
        return env.stores.get(name);
    }

    function fetch_fn(req) {
        var url = resolve_url(typeof req === 'string' ? req : req.url);
        if (env.offline) { return sp_rejected(new Error('offline: ' + url)); }
        if (env.fail_urls.indexOf(url) !== -1) { return sp_rejected(new Error('fetch failed: ' + url)); }
        return sp_resolved(new FakeResponse('net:' + url));
    }

    function make_cache(name) {
        return {
            // atomic like the real Cache.addAll: any failure rejects and
            // nothing is written
            addAll: function(urls) {
                var fetched = [];
                for (var i = 0; i < urls.length; i++) {
                    var r = fetch_fn(urls[i]);
                    if (r._state === 'rejected') { return sp_rejected(r._value); }
                    if (!r._value.ok) { return sp_rejected(new Error('addAll: HTTP error ' + urls[i])); }
                    fetched.push([urls[i], r._value]);
                }
                var m = store(name);
                fetched.forEach(function(p) { m.set(resolve_url(p[0]), p[1]); });
                return sp_resolved(undefined);
            },
            add: function(u) {
                var r = fetch_fn(u);
                if (r._state === 'rejected') { return sp_rejected(r._value); }
                if (!r._value.ok) { return sp_rejected(new Error('add: HTTP error ' + u)); }
                store(name).set(resolve_url(u), r._value);
                return sp_resolved(undefined);
            },
            put: function(req, resp) {
                var url = resolve_url(typeof req === 'string' ? req : req.url);
                if (env.put_mode === 'fail') { return sp_rejected(new Error('quota exceeded')); }
                store(name).set(url, resp);
                if (env.put_mode === 'deferred') {
                    var d = sp_deferred();
                    env.deferred_puts.push(d);
                    return d;
                }
                return sp_resolved(undefined);
            },
            match: function(req) {
                var url = resolve_url(typeof req === 'string' ? req : req.url);
                return sp_resolved(store(name).get(url)); // undefined on miss
            }
        };
    }

    env.caches = {
        open: function(name) { store(name); return sp_resolved(make_cache(name)); },
        // global CacheStorage.match: searches EVERY cache in creation order
        match: function(req) {
            var url = resolve_url(typeof req === 'string' ? req : req.url);
            var names = Array.from(env.stores.keys());
            for (var i = 0; i < names.length; i++) {
                var hit = env.stores.get(names[i]).get(url);
                if (hit !== undefined) { return sp_resolved(hit); }
            }
            return sp_resolved(undefined);
        },
        keys: function() { return sp_resolved(Array.from(env.stores.keys())); },
        delete: function(name) { env.stores.delete(name); return sp_resolved(true); }
    };

    env.self = {
        location: { origin: SW_ORIGIN },
        addEventListener: function(type, fn) { env.listeners[type] = fn; },
        skipWaiting: function() { env.calls.push('skipWaiting'); return sp_resolved(undefined); },
        clients: { claim: function() { env.calls.push('claim'); return sp_resolved(undefined); } }
    };

    env.console = { warn: function() { env.warnings.push(Array.prototype.join.call(arguments, ' ')); } };

    var src = read_src('sw.js');
    env.api = new Function(
        'self', 'caches', 'fetch', 'Response', 'URL', 'console', 'Promise',
        src + '\n;return { CACHE: CACHE, APP_SHELL: APP_SHELL };'
    )(env.self, env.caches, fetch_fn, FakeResponse, FakeURL, env.console, SPromise);

    env.fetch_event = function(request) {
        return {
            request: request,
            _response: undefined,
            respondWith: function(p) { this._response = p; },
            waitUntil: function(p) { this._waitUntil = p; }
        };
    };
    env.lifecycle_event = function() {
        return { _waitUntil: undefined, waitUntil: function(p) { this._waitUntil = p; } };
    };
    return env;
}

/* ---------- install ---------- */

test('sw install: one failed shell file rejects the install atomically (no skipWaiting, nothing cached)', function() {
    var env = make_sw_env({ fail_urls: [resolve_url('./ange-gardien-ui.js')] });
    var e = env.lifecycle_event();
    env.listeners.install(e);
    assertEqual(e._waitUntil._state, 'rejected', 'install rejects');
    assertTrue(env.calls.indexOf('skipWaiting') === -1, 'skipWaiting not called');
    assertEqual(env.stores.get(env.api.CACHE).size, 0, 'nothing cached');
});

test('sw install: complete shell caches every APP_SHELL entry then skipWaiting', function() {
    var env = make_sw_env();
    var e = env.lifecycle_event();
    env.listeners.install(e);
    assertEqual(e._waitUntil._state, 'fulfilled', 'install fulfills');
    assertTrue(env.calls.indexOf('skipWaiting') !== -1, 'skipWaiting called');
    var m = env.stores.get(env.api.CACHE);
    env.api.APP_SHELL.forEach(function(u) {
        assertTrue(m.has(resolve_url(u)), 'shell entry cached: ' + u);
    });
});

test('sw shell: APP_SHELL carries the extracted ground module (loader sync pin)', function() {
    // M12 slice 12 thermos fix: the grass/meadow bakers moved out of
    // render-bg.js into render-grass.js — every HTML loader and the shell
    // must carry the new file, or installed clients get a broken offline
    // title/board (build_bg calls bake_meadow_field at runtime).
    var env = make_sw_env();
    assertTrue(env.api.APP_SHELL.indexOf('./ange-gardien-render-grass.js') !== -1,
        'render-grass.js is in the app shell');
    assertTrue(env.api.APP_SHELL.indexOf('./ange-gardien-render-bg.js') !== -1,
        'render-bg.js is still in the app shell');
});

/* ---------- fetch: offline fallback is app-scoped ---------- */

test('sw fetch offline: shared file is matched in own cache only, never a sibling cache', function() {
    var env = make_sw_env({ offline: true });
    var url = resolve_url('../index.css');
    // sibling app cache created FIRST, holding a stale copy of the shared file
    env.stores.set('ataxx-v1', new Map([[url, new FakeResponse('ataxx-css')]]));
    env.stores.set(env.api.CACHE, new Map([[url, new FakeResponse('ange-css')]]));
    var e = env.fetch_event({ method: 'GET', url: url, mode: 'no-cors' });
    env.listeners.fetch(e);
    assertEqual(e._response._state, 'fulfilled', 'responded');
    assertEqual(e._response._value.tag, 'ange-css', 'own cache wins over the sibling cache');
});

test('sw fetch offline: navigation falls back to own current shell, not an older cache', function() {
    var env = make_sw_env({ offline: true });
    var shell_url = resolve_url('./index.html');
    // an older cache of this app (pre-update) created FIRST with a stale shell
    env.stores.set('ange-gardien-v0', new Map([[shell_url, new FakeResponse('shell-v0')]]));
    env.stores.set(env.api.CACHE, new Map([[shell_url, new FakeResponse('shell-v1')]]));
    var e = env.fetch_event({ method: 'GET', url: resolve_url('./uncached-page'), mode: 'navigate' });
    env.listeners.fetch(e);
    assertEqual(e._response._state, 'fulfilled', 'responded');
    assertEqual(e._response._value.tag, 'shell-v1', 'current shell served');
});

test('sw fetch offline: uncached non-navigation request gets Response.error()', function() {
    var env = make_sw_env({ offline: true });
    env.stores.set(env.api.CACHE, new Map());
    var e = env.fetch_event({ method: 'GET', url: resolve_url('./missing.js'), mode: 'no-cors' });
    env.listeners.fetch(e);
    assertEqual(e._response._state, 'fulfilled', 'responded');
    assertEqual(e._response._value.type, 'error', 'Response.error()');
});

/* ---------- fetch: online runtime write ---------- */

test('sw fetch online: the response waits for the cache write to settle', function() {
    var env = make_sw_env({ put_mode: 'deferred' });
    env.stores.set(env.api.CACHE, new Map());
    var url = resolve_url('./ange-gardien.css');
    var e = env.fetch_event({ method: 'GET', url: url, mode: 'no-cors' });
    env.listeners.fetch(e);
    assertEqual(env.deferred_puts.length, 1, 'one cache write started');
    assertEqual(e._response._state, 'pending', 'response still pending while the write is in flight');
    env.deferred_puts[0].resolve(undefined);
    assertEqual(e._response._state, 'fulfilled', 'response fulfilled after the write');
    assertEqual(e._response._value.tag, 'net:' + url, 'network response returned');
    assertEqual(env.stores.get(env.api.CACHE).get(url).tag, 'net:' + url, 'write landed in own cache');
});

test('sw fetch online: a failed cache write still returns the network response and logs', function() {
    var env = make_sw_env({ put_mode: 'fail' });
    env.stores.set(env.api.CACHE, new Map());
    var url = resolve_url('./ange-gardien.css');
    var e = env.fetch_event({ method: 'GET', url: url, mode: 'no-cors' });
    env.listeners.fetch(e);
    assertEqual(e._response._state, 'fulfilled', 'responded');
    assertEqual(e._response._value.tag, 'net:' + url, 'network response kept despite the write failure');
    assertEqual(env.warnings.length, 1, 'write failure logged');
    assertEqual(env.stores.get(env.api.CACHE).size, 0, 'failed write stored nothing');
});

/* ---------- activate + passthrough ---------- */

test('sw activate: drops only this app\'s older caches, keeps siblings and current', function() {
    var env = make_sw_env();
    env.stores.set('ange-gardien-v0', new Map());
    env.stores.set('ataxx-v1', new Map());
    env.stores.set(env.api.CACHE, new Map());
    var e = env.lifecycle_event();
    env.listeners.activate(e);
    assertEqual(e._waitUntil._state, 'fulfilled', 'activate fulfills');
    assertTrue(!env.stores.has('ange-gardien-v0'), 'own old cache dropped');
    assertTrue(env.stores.has('ataxx-v1'), 'sibling cache kept');
    assertTrue(env.stores.has(env.api.CACHE), 'current cache kept');
    assertTrue(env.calls.indexOf('claim') !== -1, 'clients.claim called');
});

test('sw fetch: non-GET requests are not intercepted', function() {
    var env = make_sw_env();
    var e = env.fetch_event({ method: 'POST', url: resolve_url('./index.html'), mode: 'navigate' });
    env.listeners.fetch(e);
    assertEqual(e._response, undefined, 'no respondWith for POST');
});

test('sw fetch: cross-origin requests are not intercepted', function() {
    var env = make_sw_env();
    var e = env.fetch_event({ method: 'GET', url: 'https://cdn.other.test/lib.js', mode: 'no-cors' });
    env.listeners.fetch(e);
    assertEqual(e._response, undefined, 'no respondWith cross-origin');
});
