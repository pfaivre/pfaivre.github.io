const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function create_worker(put) {
    const listeners = {};
    const response = { ok: true, clone: () => ({}) };
    const context = {
        URL,
        Response: { error: () => 'error' },
        self: {
            location: { origin: 'https://example.test' },
            addEventListener: (type, listener) => { listeners[type] = listener; }
        },
        caches: {
            open: async () => ({ put }),
            match: async () => null
        },
        fetch: async () => response
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8'), context);
    return { listeners, response };
}

function dispatch_fetch(worker) {
    let response_promise;
    worker.listeners.fetch({
        request: {
            method: 'GET',
            url: 'https://example.test/mastermind/game.mjs',
            mode: 'same-origin'
        },
        respondWith: value => { response_promise = value; }
    });
    return response_promise;
}

test('service worker: a network response waits for its cache write', async () => {
    let release_put;
    let put_started = false;
    const worker = create_worker(() => {
        put_started = true;
        return new Promise(resolve => { release_put = resolve; });
    });
    let settled = false;
    const response_promise = dispatch_fetch(worker);
    response_promise.then(() => { settled = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(put_started);
    assert.ok(!settled);
    release_put();
    assert.strictEqual(await response_promise, worker.response);
});

test('service worker: a cache failure still returns the network response', async () => {
    const worker = create_worker(() => Promise.reject(new Error('cache full')));
    assert.strictEqual(await dispatch_fetch(worker), worker.response);
});
