/**
 * CommonJS entry point for the unit tests only (`node --test ataxx/*.test.js`).
 *
 * The browser loads the split files with ordered <script> tags, so all
 * top-level declarations share one global scope. Under Node there is no such
 * shared scope across files, so this loader reads the <script src> list from
 * index.html — the single source of truth for which files load, and in which
 * order — evaluates them in one shared function scope (exactly what the
 * browser does), and exports every top-level declaration, so a new function
 * is testable without touching any list.
 *
 * One rule keeps the scrape honest: one name per top-level var/let/const
 * statement. A multi-name statement (`var a = 1, b = 2;`) throws here instead
 * of silently exporting only the first name, and any scraped name that is not
 * actually defined (e.g. matched inside a comment) throws too — so a
 * refactor that breaks the shared scope fails loudly at load, not as a
 * mysterious `undefined` inside a test.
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
    // one name per declaration statement, enforced: a multi-name top-level
    // var/let/const throws here instead of silently exporting only the first
    // name, and a scraped name that is not actually defined throws too
    var names = [];
    var decl_re = /^(var|let|const|(?:async\s+)?function\s*\*?)\s+([A-Za-z_$][\w$]*)([^\n]*)/gm;
    while ((m = decl_re.exec(src))) {
        var kw = m[1];
        if (kw === 'var' || kw === 'let' || kw === 'const') {
            // blank out string literals, then drop the line comment: a comma
            // at nesting depth 0 in what remains means a multi-name statement
            var rest = m[3].replace(/'[^'\n]*'|"([^"\\\n]|\\.)*"/g, "''");
            var sl = rest.indexOf('//');
            if (sl >= 0) {
                rest = rest.slice(0, sl);
            }
            var depth = 0, multi = false;
            for (var ci = 0; ci < rest.length; ci++) {
                var ch = rest[ci];
                if (ch === '(' || ch === '[' || ch === '{') {
                    depth++;
                } else if (ch === ')' || ch === ']' || ch === '}') {
                    depth--;
                } else if (ch === ',' && depth === 0) {
                    multi = true;
                    break;
                }
            }
            if (multi) {
                throw new Error('ataxx.js: multi-name top-level ' + kw + ' at line ' +
                    (src.slice(0, m.index).split('\n').length) + ': "' + m[0].trim() +
                    '" -- declare one name per statement, the loader exports only the first');
            }
        }
        if (names.indexOf(m[2]) === -1) {
            names.push(m[2]);
        }
    }
    var check_stmt = names.map(function(n) {
        return 'if (typeof ' + n + ' === "undefined") { throw new Error("ataxx.js: scraped top-level declaration \\"' + n + '\\" is not defined (matched inside a comment?)"); }';
    }).join('\n');
    var export_stmt = check_stmt + '\nreturn {' + names.map(function(n) {
        return JSON.stringify(n) + ': ' + n;
    }).join(',') + '};';

    var factory = new Function('module', 'exports', 'require', src + '\n' + export_stmt);
    module.exports = factory(module, module.exports, require);
}
