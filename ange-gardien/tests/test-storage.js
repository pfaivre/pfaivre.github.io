// Storage module tests: src/core/storage.mjs re-exports the shared root
// storage.mjs. These tests verify the exported functions behave correctly.

(function() {
    const ModuleStorage = {
        storage_available: E.storage_available,
        save_raw: E.save_raw,
        remove_raw: E.remove_raw,
        load_raw: E.load_raw,
        save_json: E.save_json,
        load_json: E.load_json,
    };

    function makeFakeLocalStorage(initial) {
        const data = Object.assign({}, initial);
        return {
            getItem: function(k) { return k in data ? data[k] : null; },
            setItem: function(k, v) { data[k] = String(v); },
            removeItem: function(k) { delete data[k]; },
            _data: data,
        };
    }

    test('storage: exports the expected function set', function() {
        const expected = ['load_json', 'load_raw', 'remove_raw', 'save_json', 'save_raw', 'storage_available'];
        assertDeepEqual(Object.keys(ModuleStorage).sort(), expected, 'same exported function names');
        for (const name of expected) {
            assertEqual(typeof ModuleStorage[name], 'function', name + ' is a function');
        }
    });

    test('storage: save_json/load_json round-trip', function() {
        const fake = makeFakeLocalStorage();
        globalThis.localStorage = fake;
        try {
            ModuleStorage.save_json('key1', { a: 1, b: 'hello' });
            assertDeepEqual(fake._data, { key1: '{"a":1,"b":"hello"}' }, 'save_json writes JSON');
            const loaded = ModuleStorage.load_json('key1');
            assertDeepEqual(loaded, { a: 1, b: 'hello' }, 'load_json returns parsed value');
        } finally {
            delete globalThis.localStorage;
        }
    });

    test('storage: load_json returns null for missing/corrupt data', function() {
        const fake = makeFakeLocalStorage({ corrupt: 'not json{{' });
        try {
            globalThis.localStorage = fake;
            assertEqual(ModuleStorage.load_json('nonexistent'), null, 'missing key returns null');
            assertEqual(ModuleStorage.load_json('corrupt'), null, 'corrupt JSON returns null');
        } finally {
            delete globalThis.localStorage;
        }
    });

    test('storage: remove_raw and load_raw work correctly', function() {
        const fake = makeFakeLocalStorage({ k: 'value' });
        try {
            globalThis.localStorage = fake;
            assertEqual(ModuleStorage.load_raw('k'), 'value', 'load_raw returns stored value');
            ModuleStorage.remove_raw('k');
            assertEqual(ModuleStorage.load_raw('k'), null, 'remove_raw deletes the key');
        } finally {
            delete globalThis.localStorage;
        }
    });

    test('storage: storage_available returns false when localStorage is undefined', function() {
        const saved = globalThis.localStorage;
        delete globalThis.localStorage;
        try {
            assertEqual(ModuleStorage.storage_available(), false,
                'storage_available() is false without localStorage');
        } finally {
            if (saved !== undefined) { globalThis.localStorage = saved; }
        }
    });

    test('storage: operations no-op gracefully when localStorage is undefined', function() {
        const saved = globalThis.localStorage;
        delete globalThis.localStorage;
        try {
            // None of these should throw
            ModuleStorage.save_raw('k', 'v');
            ModuleStorage.save_json('k', { a: 1 });
            ModuleStorage.remove_raw('k');
            assertEqual(ModuleStorage.load_raw('k'), null, 'load_raw returns null');
            assertEqual(ModuleStorage.load_json('k'), null, 'load_json returns null');
        } finally {
            if (saved !== undefined) { globalThis.localStorage = saved; }
        }
    });
})();
