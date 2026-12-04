/**
 * CommonJS entry point for the unit tests only (`node --test rummikub/`).
 *
 * The browser loads the split files directly with ordered <script> tags (see
 * index.html), so all top-level declarations share one global scope. Under
 * Node there is no such shared scope across files, so this loader evaluates
 * the engine files in a single shared function scope — exactly what the
 * browser does — and re-exports the resulting engine module.
 *
 * The UI file (rummikub-ui.js) is intentionally not loaded here: the tests
 * are headless and the engine is DOM-free.
 */
if (typeof module !== 'undefined' && module.exports) {
    var fs = require('fs');
    var path = require('path');
    var engine_files = ['rummikub-rules.js', 'rummikub-engine.js', 'rummikub-hint.js'];
    var src = engine_files.map(function(f) {
        return fs.readFileSync(path.join(__dirname, f), 'utf8');
    }).join('\n');
    var engine_module = { exports: {} };
    var factory = new Function('module', 'exports', 'require', src);
    factory(engine_module, engine_module.exports, require);
    module.exports = engine_module.exports;
}
