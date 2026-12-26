// Sprite packer — Node port of the original GJS tool. Runs with plain Node
// (no GJS required), from any working directory:
//
//     node tools/px_pack.js            (from ange-gardien/)
//     node ange-gardien/tools/px_pack.js   (from the repository root)
//
// Phase 1 regenerates the M8 autotile .px variants from their primitives;
// phase 2 packs every top-level sprites-pixel/*.px into ONE atlas PNG and
// writes src/generated/sprites-pixel-data.mjs (+ the gitignored sprites-atlas.png dev
// artifact). The packing algorithm, frame metadata (t/b/bot) and output
// format are unchanged from the GJS version.
//
// The logic is also loadable in unit tests without running the CLI:
//     const PX_PACK = new Function('require', src + '\n;return PX_PACK;')(require);
//     const built = PX_PACK.build(PX_PACK.makeIo(rootDir));
// File access goes through the io object so tests can run the whole build
// in Node exactly like the CLI does.

const fs = require('node:fs');
const path = require('node:path');

// Libs load lazily from <root>/tools so this file can also be evaluated
// through new Function in the unit tests (no __dirname at module scope).
// png_lib receives the Node zlib deflate via tools/png_node.js, like the
// test shim does.
function loadLibs(root) {
    const PNG_NODE = require(path.join(root, 'tools', 'png_node.js'));
    return { PX: PNG_NODE.loadPx(root), PNG: PNG_NODE.loadPng(root) };
}

const WALL_DOWN_GRASS_TONE = '#5cb544';
const MAX_ATLAS_W = 4096;
const MAX_ATLAS_H = 4096;

// File access, rooted at the ange-gardien/ directory. readText/listNames are
// relative to that root; writeFile creates parent directories as needed;
// rename/remove support atomic tmp+rename writes (see writeAtomic).
function makeIo(root) {
    return {
        root: root,
        readText: function(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); },
        listNames: function(relDir) {
            return fs.readdirSync(path.join(root, relDir), { withFileTypes: true })
                .filter(function(d) { return d.isFile(); })
                .map(function(d) { return d.name; });
        },
        writeFile: function(rel, data) {
            const target = path.join(root, rel);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, data);
        },
        rename: function(relFrom, relTo) {
            fs.renameSync(path.join(root, relFrom), path.join(root, relTo));
        },
        remove: function(rel) {
            fs.unlinkSync(path.join(root, rel));
        }
    };
}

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

// Phase 1: regenerate the autotile variants in memory. Returns a map of
// file name -> .px text (47 variants x grass/cut/wall + the wall-down slab).
function generateAutotiles(io, PX) {
    const parse_px = PX.parse_px;
    const px_colors = PX.px_colors;
    const serialize_px = PX.serialize_px;
    const PNG_NODE = require(path.join(io.root, 'tools', 'png_node.js'));
    const atSrc = ['src/core/levels.mjs', 'src/core/engine.mjs', 'src/core/autotile.mjs']
        .map(f => PNG_NODE.mjsToClassic(io.readText(f))).join('\n');
    const AT = new Function(atSrc +
        '\n;return { AUTOTILE_VARIANTS: AUTOTILE_VARIANTS };')();
    const variants = AT.AUTOTILE_VARIANTS;
    if (variants.length !== 47) { throw new Error('expected 47 autotile variants, got ' + variants.length); }
    const kinds = ['grass', 'cut', 'wall'];
    const primNames = ['fill', 'n', 'e', 's', 'w', 'onw', 'one', 'ose', 'osw', 'inw', 'ine', 'ise', 'isw'];
    const generated = {};
    for (const kind of kinds) {
        const prims = {};
        for (const pn of primNames) {
            const rel = 'sprites-pixel/autotile/' + kind + '-' + pn + '.px';
            const px = parse_px(kind + '-' + pn + '.px', io.readText(rel));
            if (px.w !== 32 || px.h !== 32) { throw new Error('primitive ' + rel + ' must be 32x32'); }
            prims[pn] = px_colors(px);
        }
        if (kind === 'wall') {
            for (const fn of ['front', 'frontw', 'fronte']) {
                const rel = 'sprites-pixel/autotile/wall-' + fn + '.px';
                const fpx = parse_px('wall-' + fn + '.px', io.readText(rel));
                if (fpx.w !== 32 || fpx.h !== 8) { throw new Error(rel + ' must be 32x8'); }
                prims[fn] = px_colors(fpx);
            }
        }
        for (let i = 0; i < variants.length; i++) {
            const mask = variants[i];
            const nn = (i < 10 ? '0' + i : '' + i);
            const name = 'tile-' + kind + '-blob' + nn + '.px';
            generated[name] = serialize_px(name, compose_variant(kind, prims, mask));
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
            generated['wall-down.px'] = serialize_px('wall-down.px', down);
        }
    }
    return generated;
}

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

// Full build, in memory: phase 1 outputs overlay the on-disk top-level .px
// sources (freshly generated variants win), then everything is packed.
// Returns { js, pngBytes, generated, info } — no files are written here.
function build(io) {
    const libs = loadLibs(io.root);
    const PX = libs.PX, PNG = libs.PNG;
    const parse_px = PX.parse_px;
    const px_to_rgba = PNG.px_to_rgba;
    const encode_png = PNG.encode_png;
    const generated = generateAutotiles(io, PX);
    const sources = {};
    for (const name of io.listNames('sprites-pixel')) {
        if (name.endsWith('.px')) { sources[name] = io.readText('sprites-pixel/' + name); }
    }
    for (const name of Object.keys(generated)) { sources[name] = generated[name]; }
    const names = Object.keys(sources).sort();
    if (names.length === 0) { throw new Error('no .px files found in sprites-pixel/'); }

    const keys = [];
    const sprites = {};
    for (const name of names) {
        const px = parse_px(name, sources[name]);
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
    // Deterministic shelf choice, independent of zlib/deflate output sizes:
    // among the layouts that fit the budget, keep the smallest uncompressed
    // RGBA footprint (w * h); ties break toward the smaller shelf width.
    // The PNG bytes themselves can still differ across Node/zlib versions
    // (deflate output, and the indexed-vs-RGBA 'auto' choice) — see the note
    // in tests/test-png.js — but frame positions no longer do.
    let best = null;
    for (const shelfW of candidates) {
        const layout = shelf_pack(keys, sprites, shelfW);
        if (layout.w > MAX_ATLAS_W || layout.h > MAX_ATLAS_H) { continue; }
        const area = layout.w * layout.h;
        if (!best || area < best.area || (area === best.area && shelfW < best.shelfW)) {
            best = { shelfW: shelfW, layout: layout, area: area };
        }
    }
    if (!best) {
        throw new Error('no atlas layout fits the ' + MAX_ATLAS_W + 'x' + MAX_ATLAS_H + ' budget');
    }
    const layout = best.layout;
    // FORCED RGBA (colorType 6), not 'auto'/indexed. HISTORY: the atlas used
    // to be palette + tRNS and this was suspected of causing the iOS square
    // glow (WebKit + shadows). The v44 on-device report disproved that as the
    // root cause: the real trigger is drawing an atlas SUB-RECT with
    // imageSmoothingEnabled=false (fixed in the renderer via _glowSource,
    // which draws standalone canvases). This RGBA forcing is now only
    // defense-in-depth, NOT the fix. It costs ~14 KB of PNG; once the
    // renderer fix is confirmed on iOS, switching back to 'auto' restores the
    // smaller indexed atlas with no effect on the glow (extraction works from
    // either encoding — proven on device).
    const enc = encode_png(layout.w, layout.h, layout.pixels, { color_type: 'rgba' });
    const b64 = Buffer.from(enc.bytes).toString('base64');

    const frameParts = keys.map(function(key) {
        const f = layout.frames[key];
        const s = sprites[key];
        return '    ' + JSON.stringify(key) + ': { x: ' + f.x + ', y: ' + f.y + ', w: ' + f.w + ', h: ' + f.h +
            ', t: ' + s.t + ', b: ' + s.b + ', bot: ' + JSON.stringify(s.bot) + ' }';
    });
    const js = '/* GENERATED by tools/px_pack.js — do not edit by hand. */\n' +
        'export const SPRITES_ATLAS = ' + JSON.stringify('data:image/png;base64,' + b64) + ';\n' +
        'export const SPRITES = {\n' + frameParts.join(',\n') + '\n};\n';
    return {
        js: js,
        pngBytes: enc.bytes,
        generated: generated,
        info: {
            sprites: keys.length, w: layout.w, h: layout.h, shelfW: best.shelfW,
            colorType: enc.color_type, colors: enc.colors || 0,
            pngBytes: enc.bytes.length, jsBytes: Buffer.byteLength(js)
        }
    };
}

// Atomic write through the io object only: write rel + '.tmp', then rename
// over rel. On failure the tmp file is removed and a clear error is raised
// so a crashed run never leaves a half-written output behind (re-run to
// retry). Every file access goes through io so tests can run the whole
// build in memory.
function writeAtomic(io, rel, data) {
    const tmp = rel + '.tmp';
    try {
        io.writeFile(tmp, data);
        io.rename(tmp, rel);
    } catch (e) {
        try { io.remove(tmp); } catch (e2) { /* tmp may not exist */ }
        throw new Error('px_pack: atomic write of ' + rel + ' failed: ' + e.message +
            ' (tmp file cleaned up — fix the cause and re-run)');
    }
}

function main(io) {
    const built = build(io);
    for (const name of Object.keys(built.generated)) {
        writeAtomic(io, 'sprites-pixel/' + name, built.generated[name]);
    }
    writeAtomic(io, 'src/generated/sprites-pixel-data.mjs', built.js);
    writeAtomic(io, 'sprites-atlas.png', Buffer.from(built.pngBytes));
    const i = built.info;
    console.log('px_pack: ' + Object.keys(built.generated).length + ' autotile .px files regenerated (47 x grass/cut/wall + wall-down slab)');
    console.log('px_pack: ' + i.sprites + ' sprites -> ONE atlas ' + i.w + 'x' + i.h +
        ' (shelfW=' + i.shelfW + ', colorType=' + i.colorType +
        (i.colorType === 3 ? ', palette=' + i.colors : '') + ', png=' + i.pngBytes + 'B)' +
        ' -> src/generated/sprites-pixel-data.mjs (' + i.jsBytes + ' bytes)' +
        ' + sprites-atlas.png (' + i.pngBytes + ' bytes, dev artifact, gitignored)');
}

var PX_PACK = { makeIo: makeIo, loadLibs: loadLibs, build: build, generateAutotiles: generateAutotiles, writeAtomic: writeAtomic, main: main };

// CLI entry point — only when run directly (`node tools/px_pack.js`), never
// when loaded through new Function in the unit tests.
if (typeof module !== 'undefined' && require.main === module) {
    main(makeIo(path.join(__dirname, '..')));
}
