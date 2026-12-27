// Storage module equivalence: src/core/storage.mjs must behave identically
// to the shared root storage.js (used by ataxx, mastermind, rummikub).
// The module is a self-contained copy since the shared file cannot be
// converted to ESM without affecting other apps. This test prevents drift.

(function() {
    // Load the classic root storage.js and the module, then compare behavior.
    const classicSrc = read_src('../storage.js');
    const ClassicStorage = new Function(
        classicSrc +
        '\n;return { storage_available: storage_available, save_raw: save_raw,' +
        ' remove_raw: remove_raw, load_raw: load_raw, save_json: save_json, load_json: load_json };')();

    // The module exports are already in E (built from storage.mjs).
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

    test('storage: module and classic share the same function set', function() {
        const classicFns = Object.keys(ClassicStorage).sort();
        const moduleFns = Object.keys(ModuleStorage).sort();
        assertDeepEqual(moduleFns, classicFns, 'same exported function names');
        for (const name of classicFns) {
            assertEqual(typeof ModuleStorage[name], 'function', name + ' is a function');
        }
    });

    test('storage: save_json/load_json round-trip matches classic', function() {
        const fakeClassic = makeFakeLocalStorage();
        const fakeModule = makeFakeLocalStorage();
        globalThis.localStorage = fakeClassic;
        ClassicStorage.save_json('key1', { a: 1, b: 'hello' });
        globalThis.localStorage = fakeModule;
        ModuleStorage.save_json('key1', { a: 1, b: 'hello' });
        try {
            assertDeepEqual(fakeModule._data, fakeClassic._data,
                'save_json writes identical raw data');
            globalThis.localStorage = fakeClassic;
            const classicLoaded = ClassicStorage.load_json('key1');
            globalThis.localStorage = fakeModule;
            const moduleLoaded = ModuleStorage.load_json('key1');
            assertDeepEqual(moduleLoaded, classicLoaded, 'load_json returns identical values');
        } finally {
            delete globalThis.localStorage;
        }
    });

    test('storage: load_json returns null for missing/corrupt data, same as classic', function() {
        const fakeClassic = makeFakeLocalStorage({ corrupt: 'not json{{' });
        const fakeModule = makeFakeLocalStorage({ corrupt: 'not json{{' });
        try {
            globalThis.localStorage = fakeClassic;
            const classicMissing = ClassicStorage.load_json('nonexistent');
            const classicCorrupt = ClassicStorage.load_json('corrupt');
            globalThis.localStorage = fakeModule;
            const moduleMissing = ModuleStorage.load_json('nonexistent');
            const moduleCorrupt = ModuleStorage.load_json('corrupt');
            assertEqual(moduleMissing, classicMissing, 'missing key: both return null');
            assertEqual(moduleCorrupt, classicCorrupt, 'corrupt JSON: both return null');
        } finally {
            delete globalThis.localStorage;
        }
    });

    test('storage: remove_raw and load_raw match classic', function() {
        const fakeClassic = makeFakeLocalStorage({ k: 'value' });
        const fakeModule = makeFakeLocalStorage({ k: 'value' });
        try {
            globalThis.localStorage = fakeClassic;
            const classicRaw = ClassicStorage.load_raw('k');
            ClassicStorage.remove_raw('k');
            const classicAfterRemove = ClassicStorage.load_raw('k');
            globalThis.localStorage = fakeModule;
            const moduleRaw = ModuleStorage.load_raw('k');
            ModuleStorage.remove_raw('k');
            const moduleAfterRemove = ModuleStorage.load_raw('k');
            assertEqual(moduleRaw, classicRaw, 'load_raw returns same value');
            assertEqual(moduleAfterRemove, classicAfterRemove, 'remove_raw has same effect');
        } finally {
            delete globalThis.localStorage;
        }
    });

    test('storage: storage_available returns false when localStorage is undefined', function() {
        const saved = globalThis.localStorage;
        delete globalThis.localStorage;
        try {
            assertEqual(ModuleStorage.storage_available(), false,
                'module: storage_available() is false without localStorage');
            assertEqual(ClassicStorage.storage_available(), false,
                'classic: storage_available() is false without localStorage');
        } finally {
            if (saved !== undefined) { globalThis.localStorage = saved; }
        }
    });
})();
