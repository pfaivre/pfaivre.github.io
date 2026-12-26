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
    return new Function('self', 'AG_VERSION', 'importScripts',
        read_src('sw.js') + '\n;return APP_SHELL;'
    )(self, 'test', function() {});
}

function loader_shell_path(entry) {
    return entry === './' ? 'index.html' : path.posix.normalize(entry.replace(/^\.\//, ''));
}

const LOADER_INDEX_SCRIPTS = loader_page_scripts('index.html');
const LOADER_RUNTIME = loader_app_scripts(LOADER_INDEX_SCRIPTS);
const LOADER_SHELL = loader_shell();
const LOADER_SHELL_PATHS = LOADER_SHELL.map(loader_shell_path);
const LOADER_ORDER_INDEPENDENT = new Set(['src/core/version.js']);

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
    const canonical = LOADER_RUNTIME.filter(function(source) {
        return !LOADER_ORDER_INDEPENDENT.has(source);
    });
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
        runtime.filter(function(source) {
            return !LOADER_ORDER_INDEPENDENT.has(source);
        }).forEach(function(source) {
            const index = canonical.indexOf(source);
            assertTrue(index > previous, page + ' preserves runtime order: ' + source);
            previous = index;
        });
    });
});
