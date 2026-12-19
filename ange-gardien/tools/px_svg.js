// px_svg.js — pixel-art authoring pipeline for the M7 "definitive graphics"
// overhaul, plus the M8 autotile variant generator (SPEC §9.2).
//
//   .px text files  ->  sprites-pixel/<name>.svg  (one <rect> per horizontal
//   (ASCII maps)        color run, shape-rendering="crispEdges"; for preview,
//                       galleries, HUD icons, human inspection)
//                   ->  sprites-pixel-data.js     (var SPRITES = PNG data-URIs —
//                                             the single sprite map loaded by
//                                             every page, no SVG fallback —
//                                             rasterized from the .svg at native
//                                             size with inkscape at pack time;
//                                             a 32x32 palette sprite is a few
//                                             hundred bytes, not ~30 KB of
//                                             URL-encoded SVG rects.
//                                             PNG data-URIs decode through the
//                                             standard Image pipeline and keep
//                                             the canvas untainted under file://)
//                   ->  sprites-pixel-meta.js     (var SPRITES_META = sizes +
//                                             palettes; dev-only, loaded only by
//                                             the test-pixel.html gallery — do
//                                             not ship it to the game pages)
//
// Phases (run in order, each announced):
//   1/2  generate_autotile_variants() — compose the 47x3 tile-<kind>-blobNN
//        variants from the authored sprites-pixel/autotile/ primitives and
//        write them as ordinary sprites-pixel/*.px (deterministic).
//   2/2  pack — every sprites-pixel/*.px -> .svg -> PNG data-URI -> the two
//        generated pack files, written ATOMICALLY (tmp + rename) only after
//        every sprite succeeded. inkscape needs a session bus; without one the
//        run fails loudly and the pack files are left untouched (never stale).
//
// Run from the repo root or the ange-gardien/ directory:
//   dbus-run-session gjs ange-gardien/tools/px_svg.js     (plain gjs works too
//                                                         when a session bus exists)
//
// The .px format doc + parser/serializer/SVG converter live in px_lib.js (pure
// functions, shared with the gjs test suite) — loaded below, no side effects.

const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const pxDir = GLib.build_filenamev([dir, '..', 'sprites-pixel']);
const outPath = GLib.build_filenamev([dir, '..', 'sprites-pixel-data.js']);
const metaOutPath = GLib.build_filenamev([dir, '..', 'sprites-pixel-meta.js']);

const pxLibPath = GLib.build_filenamev([dir, 'px_lib.js']);
const [okLib, libBytes] = GLib.file_get_contents(pxLibPath);
if (!okLib) { throw new Error('cannot read ' + pxLibPath); }
const PX = new Function(byteArray.toString(libBytes) + '\n;return PX_LIB;')();
const parse_px = PX.parse_px;
const px_to_svg = PX.px_to_svg;
const px_colors = PX.px_colors;
const serialize_px = PX.serialize_px;

// Rasterize a just-written .svg to a native-size PNG (inkscape, pixel-exact with
// alpha) and return the PNG's base64 body. Spawned with an argv array (no shell
// quoting issues); the temp file lives next to the tool, is unique per run, and is
// deleted even when inkscape fails. Also verifies the exported PNG's IHDR size.
function svg_to_png_b64(svgPath, w, h) {
    const tmpPng = GLib.build_filenamev([dir, '.px_svg_tmp_' + Math.floor(Math.random() * 1e9) + '.png']);
    const argv = ['inkscape', svgPath, '--export-type=png', '--export-filename=' + tmpPng,
        '-w', String(w), '-h', String(h)];
    try {
        const res = GLib.spawn_sync(null, argv, null, GLib.SpawnFlags.SEARCH_PATH, null);
        if (!res[0] || res[3] !== 0) {
            throw new Error('inkscape failed (exit ' + res[3] + '): ' + argv.join(' ') + ' — ' + res[2]);
        }
        const [ok, pngBytes] = GLib.file_get_contents(tmpPng);
        if (!ok) { throw new Error('cannot read back ' + tmpPng); }
        // PNG: 8-byte signature, then IHDR chunk: length(4) type(4) width(4) height(4)
        if (pngBytes.length < 24) { throw new Error('not a PNG: ' + svgPath); }
        const pw = ((pngBytes[16] << 24) | (pngBytes[17] << 16) | (pngBytes[18] << 8) | pngBytes[19]) >>> 0;
        const ph = ((pngBytes[20] << 24) | (pngBytes[21] << 16) | (pngBytes[22] << 8) | pngBytes[23]) >>> 0;
        if (pw !== w || ph !== h) {
            throw new Error('inkscape exported ' + pw + 'x' + ph + ', expected ' + w + 'x' + h + ' for ' + svgPath);
        }
        return GLib.base64_encode(pngBytes);
    } finally {
        try { Gio.File.new_for_path(tmpPng).delete(null); } catch (e) { /* best effort */ }
    }
}

/* ---------- M8 autotile variant generation (SPEC §9.2) ----------
   The 47 blob variants per kind are composed here from the authored
   primitives in sprites-pixel/autotile/<kind>-{fill,n,e,s,w,oXX,iXX}.px
   (32x32 each, transparent where they don't paint; wall also has the 32x8
   front.px strip) and written as ordinary sprites-pixel/tile-<kind>-blobNN.px
   files, so the variant index in ange-gardien-autotile.js and the packed
   sprite names always agree. Deterministic: re-running rewrites identical
   content. Composition from a canonical mask: fill, then one edge per unset
   cardinal, then per corner either nothing (corner bit set), an inner corner
   (both adjacent cardinals set, corner unset) or an outer corner. Wall
   variants are 32x40: rows 32..39 are the front-face strip when the S
   neighbour is not a wall, else a continuation of the top face (the S
   neighbour's own sprite covers those rows anyway). */
function compose_variant(kind, prims, mask) {
    const out = prims.fill.map(function(r) { return r.slice(); });
    // outer corners define their whole 4x4 square (chamfer pixels are
    // transparent in the primitive): clear the region first, then paint
    const cornerXY = { nw: [0, 0], ne: [28, 0], se: [28, 28], sw: [0, 28] };
    function overlay(name) {
        const p = prims[name];
        const oc = name[0] === 'o' ? cornerXY[name.slice(1)] : null;
        for (let y = 0; y < 32; y++) {
            for (let x = 0; x < 32; x++) {
                if (oc && x >= oc[0] && x < oc[0] + 4 && y >= oc[1] && y < oc[1] + 4) {
                    out[y][x] = p[y][x]; // paint, including null (chamfer)
                } else if (!oc && p[y][x] !== null) {
                    out[y][x] = p[y][x];
                }
            }
        }
    }
    const edgeBit = { n: 1, e: 4, s: 16, w: 64 };
    for (const d of ['n', 'e', 's', 'w']) { if (!(mask & edgeBit[d])) { overlay(d); } }
    const corners = [
        { bit: 128, a: 64, b: 1, n: 'nw' }, { bit: 2, a: 1, b: 4, n: 'ne' },
        { bit: 8, a: 4, b: 16, n: 'se' }, { bit: 32, a: 16, b: 64, n: 'sw' }
    ];
    for (const c of corners) {
        if (mask & c.bit) { continue; }
        if ((mask & c.a) && (mask & c.b)) { overlay('i' + c.n); } else { overlay('o' + c.n); }
    }
    if (kind === 'wall') {
        const extra = [];
        for (let y = 0; y < 8; y++) {
            extra.push((mask & 16) ? out[24 + y].slice() : prims.front[y].slice());
        }
        return out.concat(extra);
    }
    return out;
}
function generate_autotile_variants() {
    const atPath = GLib.build_filenamev([dir, '..', 'ange-gardien-autotile.js']);
    const [okAt, atBytes] = GLib.file_get_contents(atPath);
    if (!okAt) { throw new Error('cannot read ' + atPath); }
    const AT = new Function(byteArray.toString(atBytes) + '\n;return { AUTOTILE_VARIANTS: AUTOTILE_VARIANTS };')();
    const variants = AT.AUTOTILE_VARIANTS;
    if (variants.length !== 47) { throw new Error('expected 47 autotile variants, got ' + variants.length); }
    const autoDir = GLib.build_filenamev([pxDir, 'autotile']);
    const kinds = ['grass', 'cut', 'wall'];
    const primNames = ['fill', 'n', 'e', 's', 'w', 'onw', 'one', 'ose', 'osw', 'inw', 'ine', 'ise', 'isw'];
    let count = 0;
    for (const kind of kinds) {
        const prims = {};
        for (const pn of primNames) {
            const p = GLib.build_filenamev([autoDir, kind + '-' + pn + '.px']);
            const [ok, b] = GLib.file_get_contents(p);
            if (!ok) { throw new Error('missing primitive ' + p + ' — author it first'); }
            const px = parse_px(kind + '-' + pn + '.px', byteArray.toString(b));
            if (px.w !== 32 || px.h !== 32) { throw new Error('primitive ' + kind + '-' + pn + ' must be 32x32'); }
            prims[pn] = px_colors(px);
        }
        if (kind === 'wall') {
            const [okF, bF] = GLib.file_get_contents(GLib.build_filenamev([autoDir, 'wall-front.px']));
            if (!okF) { throw new Error('missing primitive wall-front.px'); }
            const fpx = parse_px('wall-front.px', byteArray.toString(bF));
            if (fpx.w !== 32 || fpx.h !== 8) { throw new Error('wall-front.px must be 32x8'); }
            prims.front = px_colors(fpx);
        }
        for (let i = 0; i < variants.length; i++) {
            const mask = variants[i];
            const nn = (i < 10 ? '0' + i : '' + i);
            const name = 'tile-' + kind + '-blob' + nn;
            const colors = compose_variant(kind, prims, mask);
            const header = name + '.px — GENERATED by tools/px_svg.js (M8 autotile) from sprites-pixel/autotile/' +
                kind + '-*.px primitives — canonical mask=0x' + mask.toString(16) +
                '; do not edit by hand, edit the primitives';
            GLib.file_set_contents(GLib.build_filenamev([pxDir, name + '.px']), serialize_px(header, colors));
            count++;
        }
    }
    print('px_svg: generated ' + count + ' autotile variant .px files (47 x grass/cut/wall)');
}

function main() {
    print('px_svg: phase 1/2 — generating M8 autotile variants');
    generate_autotile_variants();

    print('px_svg: phase 2/2 — packing sprites (.px -> .svg -> PNG -> sprites-pixel-data.js / -meta.js)');
    const folder = Gio.File.new_for_path(pxDir);
    const enumerator = folder.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    const names = [];
    let info;
    while ((info = enumerator.next_file(null)) !== null) {
        const n = info.get_name();
        if (n.endsWith('.px')) { names.push(n); }
    }
    enumerator.close(null);
    names.sort();
    if (names.length === 0) { throw new Error('no .px files found in ' + pxDir); }

    const pngParts = [];
    const metaParts = [];
    const sizeReport = [];
    for (const name of names) {
        const path = GLib.build_filenamev([pxDir, name]);
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok) { throw new Error('cannot read ' + path); }
        const px = parse_px(name, byteArray.toString(bytes));
        const svg = px_to_svg(px);
        const svgPath = GLib.build_filenamev([pxDir, name.replace(/\.px$/, '.svg')]);
        GLib.file_set_contents(svgPath, svg);
        const key = name.replace(/\.px$/, '');
        const b64 = svg_to_png_b64(svgPath, px.w, px.h);
        pngParts.push('    ' + JSON.stringify(key) + ': ' + JSON.stringify('data:image/png;base64,' + b64));
        const pal = {};
        for (const ch of Object.keys(px.palette)) {
            const c = px.palette[ch];
            pal[ch] = c === null ? null : [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 255];
        }
        metaParts.push('    ' + JSON.stringify(key) + ': { w: ' + px.w + ', h: ' + px.h + ', palette: ' + JSON.stringify(pal) + ' }');
        sizeReport.push(key + ': svg=' + svg.length + 'B png_uri=' + (b64.length + 22) + 'B');
    }

    const out = '/* GENERATED by tools/px_svg.js — do not edit by hand.\n' +
        '   Regenerate with: dbus-run-session gjs ange-gardien/tools/px_svg.js\n' +
        '   ' + names.length + ' pixel sprites from sprites-pixel/*.px (PNG data-URIs).\n' +
        '   M7+: this is THE sprite map (var SPRITES) — the old SVG pack (sprites-data.js\n' +
        '   from tools/pack_sprites.js) was dropped; no fallback remains. */\n' +
        'var SPRITES = {\n' + pngParts.join(',\n') + '\n};\n';
    const metaOut = '/* GENERATED by tools/px_svg.js — do not edit by hand.\n' +
        '   Regenerate with: dbus-run-session gjs ange-gardien/tools/px_svg.js\n' +
        '   ' + names.length + ' pixel sprites: sizes + palettes (var SPRITES_META).\n' +
        '   Dev-only: loaded solely by test-pixel.html (the sprite gallery) — keep it\n' +
        '   out of the game pages; sprites-pixel-data.js is the production sprite map. */\n' +
        'var SPRITES_META = {\n' + metaParts.join(',\n') + '\n};\n';
    // atomic pack write: both files land only after every sprite was packed
    GLib.file_set_contents(outPath + '.tmp', out);
    GLib.file_set_contents(metaOutPath + '.tmp', metaOut);
    Gio.File.new_for_path(outPath + '.tmp')
        .move(Gio.File.new_for_path(outPath), Gio.FileCopyFlags.OVERWRITE, null, null);
    Gio.File.new_for_path(metaOutPath + '.tmp')
        .move(Gio.File.new_for_path(metaOutPath), Gio.FileCopyFlags.OVERWRITE, null, null);
    print('px_svg: ' + names.length + ' sprites -> ' + names.map(function(n) { return n.replace(/\.px$/, '.svg'); }).join(', ') +
        ' + sprites-pixel-data.js (' + out.length + ' bytes) + sprites-pixel-meta.js (' + metaOut.length + ' bytes)');
    print('  ' + sizeReport.join(' | '));
}

try {
    main();
} catch (e) {
    print('px_svg: ERROR: ' + e.message);
    print('px_svg: sprites-pixel-data.js / sprites-pixel-meta.js were NOT rewritten — if phase 2 had started,');
    print('px_svg: the pack is now STALE vs sprites-pixel/*.px and *.svg. Fix the cause and re-run');
    print('px_svg: (inkscape needs a session bus: dbus-run-session gjs ange-gardien/tools/px_svg.js).');
    throw e;
}
