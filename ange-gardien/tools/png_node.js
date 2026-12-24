// Node-only helpers shared by the graphics-lab generators and the tools.
// NOT safe to evaluate through new Function without require: reference this
// module only from Node-only code paths (inside main(), or inside the
// short-circuit else-branches of the generator lib-loading idiom), never at
// a test-evaluated top level:
//
//     const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
//     const PX = PNG_NODE.loadPx(rootDir);
//     const PNG = PNG_NODE.loadPng(rootDir);

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// Evaluates a classic-script lib source and returns its named global
// (tools/px_lib.js -> PX_LIB, graphics-lab/pxdraw.js -> PXDRAW,
// graphics-lab/gen_shared.js -> GEN_SHARED).
function loadLib(file, name) {
    return new Function(fs.readFileSync(file, 'utf8') + '\n;return ' + name + ';')();
}

// tools/px_lib.js -> PX_LIB.
function loadPx(rootDir) {
    return loadLib(path.join(rootDir, 'tools', 'px_lib.js'), 'PX_LIB');
}

// tools/png_lib.js -> PX_PNG_LIB, with the Node zlib level-9 deflate injected
// as PX_ZLIB_DEFLATE — the platform dependency png_lib.js expects (without
// it png_lib falls back to the legacy GJS Gio compressor).
function loadPng(rootDir) {
    return new Function('PX_ZLIB_DEFLATE',
        fs.readFileSync(path.join(rootDir, 'tools', 'png_lib.js'), 'utf8') + '\n;return PX_PNG_LIB;')(
        function(bytes) { return Array.from(zlib.deflateSync(Buffer.from(bytes), { level: 9 })); });
}

// writeFile(file, bytes) for gen_shared.encodeSheet: creates the parent
// directories and writes the byte array. Injected so gen_shared.js itself
// stays free of Node-only references.
function sheetWriter(file, bytes) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(bytes));
}

module.exports = {
    loadLib: loadLib,
    loadPx: loadPx,
    loadPng: loadPng,
    sheetWriter: sheetWriter
};
