const fs = require('node:fs');
const path = require('node:path');

function loader_script_sources(html) {
    const sources = [];
    const pattern = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    let match;
    while ((match = pattern.exec(html)) !== null) {
        sources.push(match[1]);
    }
    return sources;
}

function loader_normalize(fromFile, source) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), source));
}

function loader_page_scripts(fromFile) {
    return loader_script_sources(read_src(fromFile)).map(function(source) {
        return loader_normalize(fromFile, source);
    });
}

function loader_app_scripts(scripts) {
    return scripts.filter(function(source) {
        return source.startsWith('src/');
    });
}

function loader_shell() {
    const self = { addEventListener: function() {} };
    // sw.mjs is a module service worker: strip the import and inject AG_VERSION.
    const swSrc = mjsToClassic(read_src('sw.mjs'));
    return new Function('self', 'AG_VERSION',
        swSrc + '\n;return APP_SHELL;'
    )(self, 'test');
}

function loader_shell_path(entry) {
    return entry === './' ? 'index.html' : path.posix.normalize(entry.replace(/^\.\//, ''));
}

const LOADER_INDEX_SCRIPTS = loader_page_scripts('index.html');
const LOADER_RUNTIME = loader_app_scripts(LOADER_INDEX_SCRIPTS);
const LOADER_SHELL = loader_shell();
const LOADER_SHELL_PATHS = LOADER_SHELL.map(loader_shell_path);

test('loaders: index runtime scripts and APP_SHELL match exactly in order', function() {
    assertTrue(LOADER_RUNTIME.length > 0, 'index has runtime scripts');
    assertDeepEqual(loader_app_scripts(LOADER_SHELL_PATHS), LOADER_RUNTIME,
        'APP_SHELL preserves the index runtime order');
    const shell = new Set(LOADER_SHELL_PATHS);
    LOADER_INDEX_SCRIPTS.forEach(function(source) {
        assertTrue(shell.has(source), 'index script is cached: ' + source);
    });
});

test('loaders: APP_SHELL entries are unique and exist on disk', function() {
    assertDeepEqual(LOADER_SHELL, Array.from(new Set(LOADER_SHELL)),
        'APP_SHELL has no duplicate URLs');
    LOADER_SHELL.forEach(function(entry) {
        const file = path.resolve(base_dir, loader_shell_path(entry));
        assertTrue(fs.existsSync(file) && fs.statSync(file).isFile(),
            'shell entry exists: ' + entry);
    });
});

test('loaders: full browser UI loader preserves the app runtime order', function() {
    assertDeepEqual(loader_app_scripts(loader_page_scripts('tests/test-ui.html')),
        LOADER_RUNTIME, 'test-ui.html preserves the index runtime order');
});

test('loaders: UI harness installs hooks before the deferred app entry', function() {
    const html = read_src('tests/test-ui.html');
    const setup = html.indexOf('<script type="module">');
    const app = html.indexOf('<script type="module" src="../src/ui/app.mjs">');
    assertTrue(setup >= 0, 'inline module setup exists');
    assertTrue(app > setup, 'app entry follows inline setup');
});

test('loaders: debug and browser-test scripts are valid ordered subsets', function() {
    const pages = ['debug', 'tests'].flatMap(function(dir) {
        return fs.readdirSync(path.join(base_dir, dir))
            .filter(function(name) { return name.endsWith('.html'); })
            .map(function(name) { return dir + '/' + name; });
    });
    const canonical = LOADER_RUNTIME;
    assertTrue(pages.length > 0, 'debug and browser-test pages discovered');
    pages.forEach(function(page) {
        const scripts = loader_page_scripts(page);
        assertDeepEqual(scripts, Array.from(new Set(scripts)),
            page + ' has no duplicate scripts');
        scripts.forEach(function(source) {
            const file = path.resolve(base_dir, source);
            assertTrue(fs.existsSync(file) && fs.statSync(file).isFile(),
                page + ' script exists: ' + source);
        });
        const runtime = loader_app_scripts(scripts);
        runtime.forEach(function(source) {
            assertTrue(LOADER_RUNTIME.includes(source),
                page + ' uses a known runtime script: ' + source);
        });
        let previous = -1;
        runtime.forEach(function(source) {
            const index = canonical.indexOf(source);
            assertTrue(index > previous, page + ' preserves runtime order: ' + source);
            previous = index;
        });
    });
});

function loader_import_specifiers(file) {
    const src = read_src(file);
    const specs = [];
    const re = /\bimport\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(src)) !== null) { specs.push(m[1]); }
    return specs;
}

function loader_import_closure(entries) {
    const seen = new Set();
    const queue = entries.slice();
    while (queue.length) {
        const file = queue.shift();
        if (seen.has(file)) { continue; }
        seen.add(file);
        loader_import_specifiers(file).forEach(function(spec) {
            if (spec.charAt(0) !== '.') { return; }
            queue.push(path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)));
        });
    }
    return seen;
}

test('loaders: every module reachable from the index module entries is cached in APP_SHELL', function() {
    // The script tags and APP_SHELL are pinned against each other above, but
    // a module imported by app.mjs without its own tag would pass those
    // checks while missing from the offline cache. Walk the import graph
    // from the index module entries and pin the closure against APP_SHELL.
    const entries = LOADER_INDEX_SCRIPTS.filter(function(s) { return s.endsWith('.mjs'); });
    assertTrue(entries.length > 0, 'index has module entry scripts');
    const shell = new Set(LOADER_SHELL_PATHS);
    loader_import_closure(entries).forEach(function(file) {
        assertTrue(shell.has(file), 'import-graph module is cached offline: ' + file);
        assertTrue(fs.existsSync(path.resolve(base_dir, file)),
            'import-graph module exists on disk: ' + file);
    });
});

test('loaders: agent and pixel docs use native module paths and versioned release branches', function() {
    const docs = read_src('AGENTS.md') + '\n' + read_src('sprites-pixel/README.md');
    ['src/core/storage.mjs', 'src/core/version.mjs', 'src/core/autotile.mjs',
        'src/generated/sprites-pixel-data.mjs', '`ange-gardien-staging-v57`'].forEach(function(value) {
        assertTrue(docs.includes(value), 'documentation names ' + value);
    });
    ['src/core/version.js', 'shared root `storage.js`', 'src/core/autotile.js',
        'src/generated/sprites-pixel-data.js', '`staging-v'].forEach(function(value) {
        assertTrue(!docs.includes(value), 'stale documentation path removed: ' + value);
    });
});
