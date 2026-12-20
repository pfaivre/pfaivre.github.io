// px_pack.js — sprite pack pipeline for Ange gardien (gjs), M7 pixel-art
// overhaul, plus the M8 autotile variant generator (SPEC §9.2).
//
//   .px text files  ->  PNG bytes directly (tools/png_lib.js: 8-bit RGBA,
//   (ASCII maps)        per-row None/Sub/Up filter, zlib via Gio) — no SVG
//                       intermediate, no inkscape, no temp files, no session
//                       bus needed
//                   ->  sprites-pixel-data.js     (var SPRITES = PNG data-URIs —
//                                             the single sprite map loaded by
//                                             every page, no SVG fallback —
//                                             a 32x32 palette sprite is a few
//                                             hundred bytes once deflated.
//                                             PNG data-URIs decode through the
//                                             standard Image pipeline and keep
//                                             the canvas untainted under file://)
//                   ->  sprites-pixel-meta.js     (var SPRITES_META = sizes +
//                                             palettes; dev-only, loaded only by
//                                             the debug-sprites.html gallery — do
//                                             not ship it to the game pages)
//
// Phases (run in order, each announced):
//   1/2  generate_autotile_variants() — compose the 47x3 tile-<kind>-blobNN
//        variants from the authored sprites-pixel/autotile/ primitives and
//        write them as ordinary sprites-pixel/*.px (deterministic).
//   2/2  pack — every sprites-pixel/*.px -> PNG data-URI -> the two
//        generated pack files, written ATOMICALLY (tmp + rename) only after
//        every sprite succeeded (a failure leaves the pack untouched, never
//        stale).
//
// Run from the repo root or the ange-gardien/ directory:
//   gjs ange-gardien/tools/px_pack.js
//
// The .px format doc + parser/serializer live in px_lib.js (pure functions,
// shared with the gjs test suite) — loaded below, no side effects. The PNG
// encoder lives in png_lib.js (gjs-only: Gio deflate).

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
const px_colors = PX.px_colors;
const serialize_px = PX.serialize_px;

const pngLibPath = GLib.build_filenamev([dir, 'png_lib.js']);
const [okPng, pngBytes] = GLib.file_get_contents(pngLibPath);
if (!okPng) { throw new Error('cannot read ' + pngLibPath); }
const PNG = new Function(byteArray.toString(pngBytes) + '\n;return PX_PNG_LIB;')();
const px_to_png_bytes = PNG.px_to_png_bytes;

/* ---------- M8 autotile variant generation (SPEC §9.2) ----------
   The 47 blob variants per kind are composed here from the authored
   primitives in sprites-pixel/autotile/<kind>-{fill,n,e,s,w,oXX,iXX}.px
   (32x32 each, transparent where they don't paint; wall also has the 32x8
   front.px middle strip + frontw/fronte.px end caps) and written as ordinary
   sprites-pixel/tile-<kind>-blobNN.px files, so the variant index in
   ange-gardien-autotile.js and the packed sprite names always agree.
   Deterministic: re-running rewrites identical content. Composition from a
   canonical mask: fill, then one edge per unset cardinal, then per corner
   either nothing (corner bit set), an inner corner (both adjacent cardinals
   set, corner unset) or an outer corner. Corner rule (2026-12-19 border
   review): for WALLS and CUT an outer corner applies only when BOTH adjacent
   cardinals are open — with exactly one open the open side's full-length
   edge runs straight through the junction (seamless, no chamfer notch);
   grass keeps the M8 rule (outer unless both cardinals set). Wall
   variants are 32x40: rows 32..39 are the front-face middle strip plus the
   rounded end caps frontw/fronte on open W/E sides when the S neighbour is
   not a wall, else a continuation of the top face (the S neighbour's own
   sprite covers those rows anyway). */
function compose_variant(kind, prims, mask) {
    const out = prims.fill.map(function(r) { return r.slice(); });
    // outer corners define their whole region (chamfer pixels are transparent
    // in the primitive): clear the region first, then paint. Cut uses 8x8
    // regions at the tile corners (its rounded dirt corner sits inside the
    // 5px grass fringes); other kinds keep the M8 4x4 regions.
    const cornerXY = kind === 'cut'
        ? { nw: [0, 0], ne: [24, 0], se: [24, 24], sw: [0, 24] }
        : { nw: [0, 0], ne: [28, 0], se: [28, 28], sw: [0, 28] };
    const cornerSize = kind === 'cut' ? 8 : 4;
    function overlay(name) {
        const p = prims[name];
        const oc = name[0] === 'o' ? cornerXY[name.slice(1)] : null;
        for (let y = 0; y < 32; y++) {
            for (let x = 0; x < 32; x++) {
                if (oc && x >= oc[0] && x < oc[0] + cornerSize && y >= oc[1] && y < oc[1] + cornerSize) {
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
        const aSet = !!(mask & c.a), bSet = !!(mask & c.b);
        if (aSet && bSet) { overlay('i' + c.n); }
        else if (!aSet && !bSet) { overlay('o' + c.n); }
        else if (kind === 'grass') { overlay('o' + c.n); }
        // wall/cut + exactly one cardinal open: no corner overlay — the open
        // side's edge runs straight through (seamless junction).
    }
    if (kind === 'wall') {
        const extra = [];
        for (let y = 0; y < 8; y++) {
            extra.push((mask & 16) ? out[24 + y].slice() : prims.front[y].slice());
        }
        const full = out.concat(extra);
        // rounded front end caps on open W/E sides (only when the front strip
        // is drawn); painted wholly over their 4-column region, nulls erase.
        if (!(mask & 16)) {
            const cap = function(name, x0) {
                const p = prims[name];
                for (let y = 0; y < 8; y++) {
                    for (let x = x0; x < x0 + 4; x++) { full[32 + y][x] = p[y][x]; }
                }
            };
            if (!(mask & 64)) { cap('frontw', 0); }
            if (!(mask & 4)) { cap('fronte', 28); }
        }
        return full;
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
            for (const fn of ['front', 'frontw', 'fronte']) {
                const [okF, bF] = GLib.file_get_contents(GLib.build_filenamev([autoDir, 'wall-' + fn + '.px']));
                if (!okF) { throw new Error('missing primitive wall-' + fn + '.px'); }
                const fpx = parse_px('wall-' + fn + '.px', byteArray.toString(bF));
                if (fpx.w !== 32 || fpx.h !== 8) { throw new Error('wall-' + fn + '.px must be 32x8'); }
                prims[fn] = px_colors(fpx);
            }
        }
        for (let i = 0; i < variants.length; i++) {
            const mask = variants[i];
            const nn = (i < 10 ? '0' + i : '' + i);
            const name = 'tile-' + kind + '-blob' + nn;
            const colors = compose_variant(kind, prims, mask);
            const header = name + '.px — GENERATED by tools/px_pack.js (M8 autotile) from sprites-pixel/autotile/' +
                kind + '-*.px primitives — canonical mask=0x' + mask.toString(16) +
                '; do not edit by hand, edit the primitives';
            GLib.file_set_contents(GLib.build_filenamev([pxDir, name + '.px']), serialize_px(header, colors));
            count++;
        }
        if (kind === 'wall') {
            // wall-down.px (A17 lowered slab): the lone-wall top face (mask 0,
            // rows 0..31) with every color blended 50% with the AUTHORED grass
            // fill color — derived here so it can never go stale after a
            // primitive change (it used to be a manual step). Chamfer pixels
            // stay transparent (the grass layer under shows through).
            const [okG, bG] = GLib.file_get_contents(GLib.build_filenamev([autoDir, 'grass-fill.px']));
            if (!okG) { throw new Error('missing primitive grass-fill.px'); }
            const gcolors = px_colors(parse_px('grass-fill.px', byteArray.toString(bG)));
            const gc = gcolors[10][10];
            if (!gc) { throw new Error('grass-fill.px is transparent at 10,10'); }
            const gr = parseInt(gc.slice(1, 3), 16), gg = parseInt(gc.slice(3, 5), 16), gb = parseInt(gc.slice(5, 7), 16);
            const blend = (c) => {
                if (c === null) { return null; }
                const r = parseInt(c.slice(1, 3), 16), g2 = parseInt(c.slice(3, 5), 16), b2 = parseInt(c.slice(5, 7), 16);
                const h = (v) => ('0' + Math.round(v).toString(16)).slice(-2);
                return '#' + h((r + gr) / 2) + h((g2 + gg) / 2) + h((b2 + gb) / 2);
            };
            const lone = compose_variant(kind, prims, 0);
            const down = [];
            for (let y = 0; y < 32; y++) { down.push(lone[y].map(blend)); }
            const header = 'wall-down.px — GENERATED by tools/px_pack.js (A17 lowered slab): lone-wall top face ' +
                '(tile-wall-blob00 rows 0..31) blended 50% with the authored grass fill ' + gc +
                '; chamfer corners stay transparent (the grass layer under shows through). Do not edit by hand.';
            GLib.file_set_contents(GLib.build_filenamev([pxDir, 'wall-down.px']), serialize_px(header, down));
            count++;
        }
    }
    print('px_pack: generated ' + count + ' autotile .px files (47 x grass/cut/wall + wall-down slab)');
}

function main() {
    print('px_pack: phase 1/2 — generating M8 autotile variants');
    generate_autotile_variants();

    print('px_pack: phase 2/2 — packing sprites (.px -> PNG -> sprites-pixel-data.js / -meta.js)');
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
        const key = name.replace(/\.px$/, '');
        const pngArr = px_to_png_bytes(px);
        const b64 = GLib.base64_encode(new Uint8Array(pngArr));
        pngParts.push('    ' + JSON.stringify(key) + ': ' + JSON.stringify('data:image/png;base64,' + b64));
        const pal = {};
        for (const ch of Object.keys(px.palette)) {
            const c = px.palette[ch];
            pal[ch] = c === null ? null : [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 255];
        }
        metaParts.push('    ' + JSON.stringify(key) + ': { w: ' + px.w + ', h: ' + px.h + ', palette: ' + JSON.stringify(pal) + ' }');
        sizeReport.push(key + ': png=' + pngArr.length + 'B uri=' + (b64.length + 22) + 'B');
    }

    const out = '/* GENERATED by tools/px_pack.js — do not edit by hand.\n' +
        '   Regenerate with: gjs ange-gardien/tools/px_pack.js\n' +
        '   ' + names.length + ' pixel sprites from sprites-pixel/*.px (PNG data-URIs,\n' +
        '   encoded directly from the .px maps by tools/png_lib.js — no SVG step).\n' +
        '   M7+: this is THE sprite map (var SPRITES) — the old SVG pack (sprites-data.js\n' +
        '   from tools/pack_sprites.js) was dropped; no fallback remains. */\n' +
        'var SPRITES = {\n' + pngParts.join(',\n') + '\n};\n';
    const metaOut = '/* GENERATED by tools/px_pack.js — do not edit by hand.\n' +
        '   Regenerate with: gjs ange-gardien/tools/px_pack.js\n' +
        '   ' + names.length + ' pixel sprites: sizes + palettes (var SPRITES_META).\n' +
        '   Dev-only: loaded solely by debug-sprites.html (the sprite gallery) — keep it\n' +
        '   out of the game pages; sprites-pixel-data.js is the production sprite map. */\n' +
        'var SPRITES_META = {\n' + metaParts.join(',\n') + '\n};\n';
    // atomic pack write: both files land only after every sprite was packed
    GLib.file_set_contents(outPath + '.tmp', out);
    GLib.file_set_contents(metaOutPath + '.tmp', metaOut);
    Gio.File.new_for_path(outPath + '.tmp')
        .move(Gio.File.new_for_path(outPath), Gio.FileCopyFlags.OVERWRITE, null, null);
    Gio.File.new_for_path(metaOutPath + '.tmp')
        .move(Gio.File.new_for_path(metaOutPath), Gio.FileCopyFlags.OVERWRITE, null, null);
    print('px_pack: ' + names.length + ' sprites -> ' + names.map(function(n) { return n.replace(/\.px$/, ''); }).join(', ') +
        ' + sprites-pixel-data.js (' + out.length + ' bytes) + sprites-pixel-meta.js (' + metaOut.length + ' bytes)');
    print('  ' + sizeReport.join(' | '));
}

try {
    main();
} catch (e) {
    print('px_pack: ERROR: ' + e.message);
    print('px_pack: sprites-pixel-data.js / sprites-pixel-meta.js were NOT rewritten — if phase 2 had started,');
    print('px_pack: the pack is now STALE vs sprites-pixel/*.px. Fix the cause and re-run');
    throw e;
}
