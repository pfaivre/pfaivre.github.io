/**
 * CommonJS entry point for the unit tests only (`node --test rummikub/rummikub.test.js`).
 *
 * The browser loads the split files with ordered <script> tags, so all
 * top-level declarations share one global scope. Under Node there is no such
 * shared scope across files, so this loader reads the <script src> list from
 * index.html — the single source of truth for which files load, and in which
 * order — evaluates them in one shared function scope (exactly what the
 * browser does), and exports every top-level declaration, so a new function
 * is testable without touching any list.
 */
if (typeof module !== 'undefined' && module.exports) {
    var fs = require('fs');
    var path = require('path');

    var html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    var files = [];
    var script_re = /<script\s+src="([^"]+)"/g;
    var m;
    while ((m = script_re.exec(html))) {
        if (!/^(https?:)?\/\//.test(m[1])) {
            files.push(m[1]);
        }
    }

    var src = files.map(function(f) {
        return fs.readFileSync(path.join(__dirname, f), 'utf8');
    }).join('\n');

    // every top-level var/let/const/function becomes part of the export;
    // the typeof guard keeps names that only appear in comments harmless
    var names = [];
    var decl_re = /^(?:var|let|const|(?:async\s+)?function)\s+([A-Za-z_$][\w$]*)/gm;
    while ((m = decl_re.exec(src))) {
        if (names.indexOf(m[1]) === -1) {
            names.push(m[1]);
        }
    }
    var export_stmt = 'return {' + names.map(function(n) {
        return JSON.stringify(n) + ': (typeof ' + n + ' !== "undefined" ? ' + n + ' : undefined)';
    }).join(',') + '};';

    var factory = new Function('module', 'exports', 'require', src + '\n' + export_stmt);
    module.exports = factory(module, module.exports, require);
}
