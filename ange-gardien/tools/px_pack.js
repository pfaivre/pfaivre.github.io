
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const pxDir = GLib.build_filenamev([dir, '..', 'sprites-pixel']);
const outPath = GLib.build_filenamev([dir, '..', 'sprites-pixel-data.js']);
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

const WALL_DOWN_GRASS_TONE = '#5cb544';

function compose_variant(kind, prims, mask) {
    const out = prims.fill.map(function(r) { return r.slice(); });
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
                    out[y][x] = p[y][x];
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
    }
    if (kind === 'wall') {
        const extra = [];
        for (let y = 0; y < 8; y++) {
            extra.push((mask & 16) ? out[24 + y].slice() : prims.front[y].slice());
        }
        const full = out.concat(extra);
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
            const header = name + '.px';
            GLib.file_set_contents(GLib.build_filenamev([pxDir, name + '.px']), serialize_px(header, colors));
            count++;
        }
        if (kind === 'wall') {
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
            for (const x of [0, 1, 30, 31]) { down[31][x] = null; }
            for (const x of [0, 31]) { down[30][x] = null; }
            const header = 'wall-down.px';
            GLib.file_set_contents(GLib.build_filenamev([pxDir, 'wall-down.px']), serialize_px(header, down));
            count++;
        }
    }
    print('px_pack: generated ' + count + ' autotile .px files (47 x grass/cut/wall + wall-down slab)');
}

const MAX_ATLAS_W = 4096;
const MAX_ATLAS_H = 4096;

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
    const pixels = new Uint8Array(atlasW * atlasH * 4);
    for (const key of keys) {
        const f = frames[key];
        const src = sprites[key].rgba;
        for (let sy = 0; sy < f.h; sy++) {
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

    const keys = [];
    const sprites = {};
    for (const name of names) {
        const path = GLib.build_filenamev([pxDir, name]);
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok) { throw new Error('cannot read ' + path); }
        const px = parse_px(name, byteArray.toString(bytes));
        const key = name.replace(/\.px$/, '');
        keys.push(key);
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
        if (layout.w > MAX_ATLAS_W || layout.h > MAX_ATLAS_H) { continue; }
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
    const out = '/* GENERATED by tools/px_pack.js — do not edit by hand. */\n' +
        'var SPRITES_ATLAS = ' + JSON.stringify('data:image/png;base64,' + b64) + ';\n' +
        'var SPRITES = {\n' + frameParts.join(',\n') + '\n};\n';
    const tmpPaths = [outPath + '.tmp', atlasOutPath + '.tmp'];
    try {
        GLib.file_set_contents(outPath + '.tmp', out);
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
