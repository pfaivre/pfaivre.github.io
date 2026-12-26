// Node-only helpers shared by the graphics-lab generators and the tools.
// NOT safe to evaluate through new Function without require: reference this
// module only from Node-only code paths (inside main(), or inside the
// short-circuit else-branches of the generator lib-loading idiom), never at
// a test-evaluated top level:
//
//     const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
//     const PX = PNG_NODE.loadPx(rootDir);
//     const PNG = PNG_NODE.loadPng(rootDir);
//     const deps = PNG_NODE.loadIconDeps(rootDir);   // app-icon generators

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// Evaluates a classic-script lib source and returns its named global
// (tools/px_lib.js -> PX_LIB, graphics-lab/pxdraw.js -> PXDRAW,
// graphics-lab/gen_shared.js -> GEN_SHARED).
function loadLib(file, name) {
    return new Function(fs.readFileSync(file, 'utf8') + '\n;return ' + name + ';')();
}

// Strip ES module syntax to make a .mjs source loadable via new Function().
function mjsToClassic(src) {
    src = src.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^import\s+['"][^'"]+['"];?\s*$/gm, '');
    src = src.replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
    src = src.replace(/^export\s+default\s+.*?;?\s*$/gm, '');
    src = src.replace(/^export\s+(const|let|var|function|class)\s/gm, '$1 ');
    return src;
}

// Evaluates a .mjs module source and returns its named export.
function loadModule(file, name) {
    return new Function(mjsToClassic(fs.readFileSync(file, 'utf8')) + '\n;return ' + name + ';')();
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

// The injected deps shared by the app-icon generators (tools/gen_pwa_icons.js,
// tools/gen_home_icon.js) and pinned by tests/test-icons.js: the px/png libs,
// the game's own grass baker and rng, and the carrot sprite source. The
// contract is documented in tools/icon_grid.js (AGIconGrid.build_source).
function loadIconDeps(rootDir) {
    // Concatenate in dependency order: levels -> engine -> grass.
    const coreSrc = ['src/core/levels.mjs', 'src/core/engine.mjs', 'src/render/grass.mjs']
        .map(f => mjsToClassic(fs.readFileSync(path.join(rootDir, f), 'utf8')))
        .join('\n');
    const scope = new Function(coreSrc + '\n;return { bake_grass_field: bake_grass_field, make_rng: make_rng };')();
    return {
        PX: loadPx(rootDir),
        PNG: loadPng(rootDir),
        bake_grass_field: scope.bake_grass_field,
        make_rng: scope.make_rng,
        carrotSrc: fs.readFileSync(path.join(rootDir, 'sprites-pixel', 'carrot.px'), 'utf8')
    };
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
    loadLib: loadLib,
    loadModule: loadModule,
    mjsToClassic: mjsToClassic,
    loadIconDeps: loadIconDeps,
    sheetWriter: sheetWriter
};
