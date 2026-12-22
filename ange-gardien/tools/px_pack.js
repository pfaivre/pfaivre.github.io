// px_pack.js — sprite pack pipeline for Ange gardien (gjs), M7 pixel-art
// overhaul, plus the M8 autotile variant generator (SPEC §9.2) and the M10
// sprite-pipeline efficiency rework (SPEC §8.2).
//
//   .px text files  ->  ONE atlas PNG (tools/png_lib.js: indexed color
//   (ASCII maps)        PLTE+tRNS when it wins on encoded size, else RGBA;
//                       all five scanline filters; zlib via Gio) — no SVG
//                       intermediate, no inkscape, no temp files, no session
//                       bus needed
//                   ->  sprites-pixel-data.js     (var SPRITES_ATLAS = the atlas
//                                             PNG data-URI + var SPRITES = the
//                                             frames table name ->
//                                             {x,y,w,h,t,b,bot} — the single
//                                             sprite map loaded by every page,
//                                             no SVG fallback. t/b = the opaque
//                                             row range, bot = per-column
//                                             lowest opaque row (M12 slice 6b/6d:
//                                             the map-shadow projection anchors
//                                             on the art's visual bottom, per
//                                             column — padded frames and curved
//                                             lower borders would otherwise
//                                             detach their shadow).
//                                             ONE Image decode at boot instead
//                                             of one per sprite; the data-URI
//                                             keeps the canvas untainted under
//                                             file:// for the §12 readback
//                                             smokes)
//                   ->  sprites-atlas.png           (the raw atlas PNG — M10 dev
//                                             artifact for inspection/external
//                                             tooling, GITIGNORED; the game
//                                             never loads it, only the data-URI)
//
// Phases (run in order, each announced):
//   1/2  generate_autotile_variants() — compose the 47x3 tile-<kind>-blobNN
//        variants from the authored sprites-pixel/autotile/ primitives and
//        write them as ordinary sprites-pixel/*.px (deterministic).
//   2/2  pack — every sprites-pixel/*.px is shelf-packed into one atlas
//        (several candidate shelf widths are encoded and the smallest encoded
//        atlas wins, deterministically) -> the two generated pack files,
//        written ATOMICALLY (tmp + rename) only after every sprite succeeded
//        (a failure leaves the pack untouched, never stale).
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
// M10 dev artifact: the raw atlas PNG next to the pack, for inspection and
// external tooling only — the game loads the data-URI, never this file.
// Gitignored (see the root .gitignore), regenerated on every pack run.
const atlasOutPath = GLib.build_filenamev([dir, '..', 'sprites-atlas.png']);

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
const px_to_rgba = PNG.px_to_rgba;
const encode_png = PNG.encode_png;

// M12 slice 5: the canonical grass base tone for the wall-down slab blend (see
// generate_autotile_variants). Must equal GRASS_BASE in
// ange-gardien-render-grass.js — guarded by the gjs suite.
const WALL_DOWN_GRASS_TONE = '#5cb544';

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
   set, corner unset) or an outer corner. Corner rule: for WALLS and CUT an
   outer corner applies only when BOTH adjacent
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
            // rows 0..31) with every color blended 50% with the canonical
            // grass base tone. The grass fill primitive is transparent (the
            // field is the procedural bake_grass_field layer,
            // ange-gardien-render-grass.js), so the blend tone is this constant.
            // Must equal GRASS_BASE in ange-gardien-render-grass.js (guarded by
            // the gjs suite, ange-gardien.test-autotile.js).
            const gc = WALL_DOWN_GRASS_TONE;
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
            // The flush slab also rounds its BOTTOM corners — the raised wall
            // gets this from its front-face end caps (frontw/fronte + the last
            // front rows), but the slab has no front face. Mirror the north
            // chamfer silhouette: bottom row 2px notch,
            // row above 1px notch (same shape as the raised front bottom).
            for (const x of [0, 1, 30, 31]) { down[31][x] = null; }
            for (const x of [0, 31]) { down[30][x] = null; }
            const header = 'wall-down.px — GENERATED by tools/px_pack.js (A17 lowered slab): lone-wall top face ' +
                '(tile-wall-blob00 rows 0..31) blended 50% with the canonical grass base tone ' + gc +
                ' (M12 slice 5: constant WALL_DOWN_GRASS_TONE, the grass fill primitive is transparent); ' +
                'north chamfer + bottom corner radius stay transparent (the grass layer under shows through). Do not edit by hand.';
            GLib.file_set_contents(GLib.build_filenamev([pxDir, 'wall-down.px']), serialize_px(header, down));
            count++;
        }
    }
    print('px_pack: generated ' + count + ' autotile .px files (47 x grass/cut/wall + wall-down slab)');
}

/* ---------- M10 pack-time atlas (SPEC §8.2) ----------
   Shelf-pack every sprite into ONE atlas image: names sorted, sprites placed
   left-to-right, wrapping to a new shelf row when the next sprite would
   overflow the shelf width. Several candidate shelf widths are encoded and
   the smallest encoded atlas wins (deterministic: fixed candidate order,
   strict improvement). The atlas background stays transparent (0,0,0,0).

   Dimension budget: every candidate layout must fit
   MAX_ATLAS_W x MAX_ATLAS_H so the atlas decodes and draws on 4096-class
   GPU-backed canvases; the single-row layout is only a candidate when it
   fits. Packing fails loudly when no layout fits the budget. */
const MAX_ATLAS_W = 4096;
const MAX_ATLAS_H = 4096;

// sprites[key] = { w, h, rgba } — rgba is a Uint8Array converted ONCE in the
// parse loop (not per candidate), rows copied with .set() below.
function shelf_pack(keys, sprites, shelfW) {
    const frames = {};
    let x = 0, y = 0, rowH = 0, atlasW = 0;
    for (const key of keys) {
        const s = sprites[key];
        if (x + s.w > shelfW) { x = 0; y += rowH; rowH = 0; }
        frames[key] = { x: x, y: y, w: s.w, h: s.h };
        x += s.w;
        rowH = Math.max(rowH, s.h);
        atlasW = Math.max(atlasW, x);
    }
    const atlasH = Math.max(1, y + rowH);
    const pixels = new Uint8Array(atlasW * atlasH * 4); // zero-filled = transparent
    for (const key of keys) {
        const f = frames[key];
        const src = sprites[key].rgba;
        for (let sy = 0; sy < f.h; sy++) {
            // one row copy per scanline instead of per-pixel channel writes
            pixels.set(src.subarray(sy * f.w * 4, (sy + 1) * f.w * 4),
                ((f.y + sy) * atlasW + f.x) * 4);
        }
    }
    return { frames: frames, w: atlasW, h: atlasH, pixels: pixels };
}

function main() {
    print('px_pack: phase 1/2 — generating M8 autotile variants');
    generate_autotile_variants();

    print('px_pack: phase 2/2 — packing sprites (.px -> ONE atlas PNG -> sprites-pixel-data.js + sprites-atlas.png)');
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

    // parse every sprite first: a failure here leaves the pack untouched.
    // RGBA is converted ONCE per sprite here (not per shelf candidate).
    const keys = [];
    const sprites = {};
    for (const name of names) {
        const path = GLib.build_filenamev([pxDir, name]);
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok) { throw new Error('cannot read ' + path); }
        const px = parse_px(name, byteArray.toString(bytes));
        const key = name.replace(/\.px$/, '');
        keys.push(key);
        // M12 slice 6b: the opaque row range — first/last row with at least
        // one non-transparent pixel. Emitted as t/b in the frames table so
        // the map-shadow projection (render-board.js shadow_band) anchors on
        // the art's VISUAL bottom and spans the art's rows only: padded
        // frames (toggle.px keeps 4 transparent rows under the art, mine.px
        // 1) would otherwise float their shadow below the object and sample
        // empty rows. Fully transparent sprite (grass-fill.px) -> full frame.
        let t = -1, b = -1;
        for (let y = 0; y < px.h; y++) {
            for (let x = 0; x < px.w; x++) {
                if (px.palette[px.rows[y][x]] !== null) {
                    if (t < 0) { t = y; }
                    b = y;
                    break;
                }
            }
        }
        // M12 slice 6d: per-column lowest opaque row — the art's lower
        // border PER COLUMN. In this oblique view the bottom curve encodes
        // ground depth (each border pixel sits at its own depth), and the
        // map-shadow projection anchors each column on its own border
        // (render-board.js shadow_band). Emitted as the bot string: one char
        // per column, charCode = 48 + row ('/' = 47 = no art in the column).
        let bot = '';
        for (let x = 0; x < px.w; x++) {
            let bx = -1;
            for (let y = px.h - 1; y >= 0; y--) {
                if (px.palette[px.rows[y][x]] !== null) { bx = y; break; }
            }
            bot += String.fromCharCode(48 + bx);
        }
        sprites[key] = { w: px.w, h: px.h, rgba: new Uint8Array(px_to_rgba(px)),
            t: t < 0 ? 0 : t, b: b < 0 ? px.h - 1 : b, bot: bot };
    }

    // Candidate shelf widths: fixed powers of two within the dimension budget
    // that fit the widest sprite, plus the single-row layout ONLY when it fits
    // the budget. Layouts over budget are skipped; smallest encoded atlas wins.
    let maxW = 0, maxH = 0, sumW = 0;
    for (const key of keys) {
        maxW = Math.max(maxW, sprites[key].w);
        maxH = Math.max(maxH, sprites[key].h);
        sumW += sprites[key].w;
    }
    if (maxW > MAX_ATLAS_W || maxH > MAX_ATLAS_H) {
        throw new Error('a sprite exceeds the atlas budget ' + MAX_ATLAS_W + 'x' + MAX_ATLAS_H +
            ' (widest/tallest is ' + maxW + 'x' + maxH + ')');
    }
    const candidates = [256, 512, 1024, 2048, 4096].filter(function(w) {
        return w >= maxW && w <= MAX_ATLAS_W;
    });
    if (sumW <= MAX_ATLAS_W) { candidates.push(sumW); }
    if (candidates.length === 0) {
        throw new Error('no shelf width fits the atlas budget ' + MAX_ATLAS_W + 'x' + MAX_ATLAS_H);
    }
    let best = null;
    for (const shelfW of candidates) {
        const layout = shelf_pack(keys, sprites, shelfW);
        if (layout.w > MAX_ATLAS_W || layout.h > MAX_ATLAS_H) { continue; } // over budget
        const enc = encode_png(layout.w, layout.h, layout.pixels, { color_type: 'auto' });
        if (!best || enc.bytes.length < best.enc.bytes.length) {
            best = { shelfW: shelfW, layout: layout, enc: enc };
        }
    }
    if (!best) {
        throw new Error('no atlas layout fits the ' + MAX_ATLAS_W + 'x' + MAX_ATLAS_H + ' budget');
    }
    const layout = best.layout;
    const b64 = GLib.base64_encode(new Uint8Array(best.enc.bytes));

    const frameParts = keys.map(function(key) {
        const f = layout.frames[key];
        const s = sprites[key];
        return '    ' + JSON.stringify(key) + ': { x: ' + f.x + ', y: ' + f.y + ', w: ' + f.w + ', h: ' + f.h +
            ', t: ' + s.t + ', b: ' + s.b + ', bot: ' + JSON.stringify(s.bot) + ' }';
    });
    const out = '/* GENERATED by tools/px_pack.js — do not edit by hand.\n' +
        '   Regenerate with: gjs ange-gardien/tools/px_pack.js\n' +
        '   ' + keys.length + ' pixel sprites from sprites-pixel/*.px, shelf-packed into ONE atlas\n' +
        '   PNG (M10, SPEC §8.2): SPRITES_ATLAS is the atlas data-URI, SPRITES the frames\n' +
        '   table name -> {x, y, w, h, t, b, bot} in the atlas (t/b = the opaque row range,\n' +
        '   bot = per-column lowest opaque row as a char string, charCode = 48 + row;\n' +
        '   M12 slice 6b/6d — the map-shadow projection anchors on the art\'s visual\n' +
        '   bottom, per column). Encoded directly from the .px maps by\n' +
        '   tools/png_lib.js (8-bit indexed color PLTE+tRNS when it wins on encoded size,\n' +
        '   else RGBA; all five scanline filters) — no SVG step, no per-sprite data-URIs.\n' +
        '   M7+: this is THE sprite map — the old SVG pack (sprites-data.js from\n' +
        '   tools/pack_sprites.js) was dropped; no fallback remains. The data-URI keeps\n' +
        '   the canvas untainted under file:// (needed by the §12 pixel readback smokes). */\n' +
        'var SPRITES_ATLAS = ' + JSON.stringify('data:image/png;base64,' + b64) + ';\n' +
        'var SPRITES = {\n' + frameParts.join(',\n') + '\n};\n';
    // Pack write: tmp files first, then renames — dev artifact first, production
    // pack LAST. Each file is replaced atomically on its own (tmp+rename);
    // multi-file atomicity is NOT claimed. On failure the tmp files are
    // cleaned up and the error below says what may be out of sync.
    const tmpPaths = [outPath + '.tmp', atlasOutPath + '.tmp'];
    try {
        GLib.file_set_contents(outPath + '.tmp', out);
        // binary-safe write for the raw PNG (dev artifact): create tmp,
        // write_all the bytes (same Uint8Array pattern as png_lib's deflate)
        const pngTmp = Gio.File.new_for_path(atlasOutPath + '.tmp')
            .create(Gio.FileCreateFlags.REPLACE, null);
        pngTmp.write_all(new Uint8Array(best.enc.bytes), null);
        pngTmp.close(null);
        Gio.File.new_for_path(atlasOutPath + '.tmp')
            .move(Gio.File.new_for_path(atlasOutPath), Gio.FileCopyFlags.OVERWRITE, null, null);
        Gio.File.new_for_path(outPath + '.tmp')
            .move(Gio.File.new_for_path(outPath), Gio.FileCopyFlags.OVERWRITE, null, null);
    } catch (e) {
        for (const t of tmpPaths) {
            try { Gio.File.new_for_path(t).delete(null); } catch (e2) { /* already gone */ }
        }
        throw e;
    }
    // real UTF-8 byte counts (string .length undercounts non-ASCII headers)
    const outBytes = new TextEncoder().encode(out).length;
    print('px_pack: ' + keys.length + ' sprites -> ONE atlas ' + layout.w + 'x' + layout.h +
        ' (shelfW=' + best.shelfW + ', colorType=' + best.enc.color_type +
        (best.enc.color_type === 3 ? ', palette=' + best.enc.colors : '') + ', png=' + best.enc.bytes.length + 'B)' +
        ' -> sprites-pixel-data.js (' + outBytes + ' bytes)' +
        ' + sprites-atlas.png (' + best.enc.bytes.length + ' bytes, dev artifact, gitignored)');
}

try {
    main();
} catch (e) {
    print('px_pack: ERROR: ' + e.message);
    print('px_pack: tmp files cleaned up. sprites-pixel-data.js is replaced atomically per file,');
    print('px_pack: so it keeps its previous content unless its own rename succeeded; the gitignored');
    print('px_pack: sprites-atlas.png dev artifact may be out of sync — fix the cause and re-run.');
    throw e;
}
