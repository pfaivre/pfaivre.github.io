// PNG pack test cases (direct .px -> PNG pipeline, tools/png_lib.js), run in
// the scope of ange-gardien.test.js. Receives the usual (E, test, assert*,
// hand_map, solve_map) plus SPRITES_SRC and read_src.
//
// M10 (SPEC §8.2): the pack is ONE atlas PNG (var SPRITES_ATLAS data-URI) plus
// a frames table (var SPRITES name -> {x, y, w, h, t, b, bot} — t/b the opaque
// row range, bot the per-column lowest opaque row, M12 slice 6 §9.4); the
// encoder picks 8-bit
// indexed color (PLTE+tRNS) per image when it wins on encoded size, else RGBA,
// and tries all five scanline filters.

(function() {
    const Gio = imports.gi.Gio;
    const GLib = imports.gi.GLib;

    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();
    const PNG = new Function(read_src('tools/png_lib.js') + '\n;return PX_PNG_LIB;')();

    /* ---------- minimal PNG decoder (color types 3 + 6, all 5 filter types) ---------- */
    function inflate(bytes) {
        const dec = new Gio.ZlibDecompressor({ format: Gio.ZlibCompressorFormat.ZLIB });
        const mem = Gio.MemoryOutputStream.new_resizable();
        const conv = new Gio.ConverterOutputStream({ base_stream: mem, converter: dec });
        conv.write_all(new Uint8Array(bytes), null);
        conv.close(null);
        return Array.from(mem.steal_as_bytes().toArray());
    }

    function paeth(a, b, c) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
    }

    // PNG bytes (array of ints) -> { w, h, colorType, rgba: [r,g,b,a] per pixel, row-major }
    function decode_png(bytes) {
        const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
        for (let i = 0; i < 8; i++) {
            assertEqual(bytes[i], SIG[i], 'PNG signature byte ' + i);
        }
        let pos = 8, w = 0, h = 0, colorType = -1, plte = null, trns = null, idat = [], sawIend = false;
        while (pos < bytes.length) {
            const len = (bytes[pos] << 24 | bytes[pos + 1] << 16 | bytes[pos + 2] << 8 | bytes[pos + 3]) >>> 0;
            const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
            const data = bytes.slice(pos + 8, pos + 8 + len);
            const crc = (bytes[pos + 8 + len] << 24 | bytes[pos + 9 + len] << 16 |
                bytes[pos + 10 + len] << 8 | bytes[pos + 11 + len]) >>> 0;
            const body = Array.from(type).map((ch) => ch.charCodeAt(0)).concat(data);
            assertEqual(crc, PNG.crc32(body), 'CRC of chunk ' + type);
            if (type === 'IHDR') {
                w = (data[0] << 24 | data[1] << 16 | data[2] << 8 | data[3]) >>> 0;
                h = (data[4] << 24 | data[5] << 16 | data[6] << 8 | data[7]) >>> 0;
                assertEqual(data[8], 8, 'bit depth 8');
                colorType = data[9];
                assertTrue(colorType === 6 || colorType === 3, 'color type 6 (RGBA) or 3 (indexed), got ' + colorType);
                assertEqual(data[10], 0, 'compression 0');
                assertEqual(data[11], 0, 'filter 0');
                assertEqual(data[12], 0, 'interlace 0');
            } else if (type === 'PLTE') {
                plte = data;
            } else if (type === 'tRNS') {
                trns = data;
            } else if (type === 'IDAT') {
                idat = idat.concat(data);
            } else if (type === 'IEND') {
                sawIend = true;
            }
            pos += 12 + len;
        }
        assertTrue(sawIend, 'IEND present');
        assertTrue(w > 0 && h > 0, 'IHDR seen');
        const bpp = colorType === 6 ? 4 : 1;
        if (colorType === 3) {
            assertTrue(plte !== null && plte.length % 3 === 0, 'indexed: PLTE present, multiple of 3');
            assertTrue(plte.length / 3 <= 256, 'indexed: at most 256 palette entries');
        }
        const raw = inflate(idat);
        const stride = w * bpp;
        assertEqual(raw.length, h * (stride + 1), 'inflated scanline bytes');
        const rgba = [];
        let prev = new Array(stride).fill(0);
        for (let y = 0; y < h; y++) {
            const off = y * (stride + 1);
            const ft = raw[off];
            const filt = raw.slice(off + 1, off + 1 + stride);
            const row = new Array(stride);
            for (let i = 0; i < stride; i++) {
                const a = i >= bpp ? row[i - bpp] : 0;
                const b = prev[i];
                const c = i >= bpp ? prev[i - bpp] : 0;
                let v = filt[i];
                if (ft === 1) { v += a; } else if (ft === 2) { v += b; }
                else if (ft === 3) { v += Math.floor((a + b) / 2); }
                else if (ft === 4) { v += paeth(a, b, c); }
                else { assertEqual(ft, 0, 'filter type ' + ft); }
                row[i] = v & 0xFF;
            }
            for (let x = 0; x < w; x++) {
                if (colorType === 6) {
                    rgba.push([row[x * 4], row[x * 4 + 1], row[x * 4 + 2], row[x * 4 + 3]]);
                } else {
                    const slot = row[x];
                    assertTrue(slot < plte.length / 3, 'palette slot ' + slot + ' in range');
                    const a = trns && slot < trns.length ? trns[slot] : 255;
                    rgba.push([plte[slot * 3], plte[slot * 3 + 1], plte[slot * 3 + 2], a]);
                }
            }
            prev = row;
        }
        return { w: w, h: h, colorType: colorType, rgba: rgba };
    }

    // parsed .px -> expected RGBA grid (null -> 0,0,0,0 like the encoder)
    function expected_rgba(px) {
        const out = [];
        for (let y = 0; y < px.h; y++) {
            for (let x = 0; x < px.w; x++) {
                const c = px.palette[px.rows[y][x]];
                if (c === null || c === undefined) { out.push([0, 0, 0, 0]); }
                else {
                    out.push([parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16),
                        parseInt(c.slice(5, 7), 16), 255]);
                }
            }
        }
        return out;
    }

    // slice a frame rect out of a decoded atlas -> RGBA grid (row-major)
    function slice_frame(atlas, f) {
        const out = [];
        for (let y = 0; y < f.h; y++) {
            for (let x = 0; x < f.w; x++) {
                out.push(atlas.rgba[(f.y + y) * atlas.w + f.x + x]);
            }
        }
        return out;
    }

    const SYNTH = '# test\npalette:\n  . = none\n  a = #ff0000\n  b = #00ff00\nrows:\n.aa.\nabba\n.bb.\n';

    test('png encoder: synthetic .px round-trips pixel-exact in every color mode', function() {
        const px = PX.parse_px('synthetic', SYNTH);
        for (const mode of ['auto', 'rgba', 'indexed']) {
            const bytes = PNG.px_to_png_bytes(px, { color_type: mode });
            const dec = decode_png(bytes);
            assertEqual(dec.w, 4, mode + ' width');
            assertEqual(dec.h, 3, mode + ' height');
            assertDeepEqual(dec.rgba, expected_rgba(px), mode + ' RGBA pixels round-trip');
            if (mode === 'rgba') { assertEqual(dec.colorType, 6, 'forced rgba stays color type 6'); }
            if (mode === 'indexed') { assertEqual(dec.colorType, 3, 'forced indexed is color type 3'); }
        }
    });

    test('png encoder: auto returns the strictly smaller forced encoding (zlib-agnostic)', function() {
        // Which sample wins depends on the system zlib's exact deflate
        // lengths, so the test asserts the DECISION RULE (auto == the strictly
        // smaller forced encoding, RGBA on a tie) without hardcoding winners.
        const samples = [
            ['tiny synthetic', PX.parse_px('synthetic', SYNTH)],
            ['real tile', PX.parse_px('tile', read_src('sprites-pixel/tile-grass-blob00.px'))]
        ];
        for (const pair of samples) {
            const label = pair[0], px = pair[1];
            const rgba = PNG.px_to_png_bytes(px, { color_type: 'rgba' });
            const idx = PNG.px_to_png_bytes(px, { color_type: 'indexed' });
            const autoBytes = PNG.px_to_png_bytes(px);
            const indexedWins = idx.length < rgba.length;
            assertEqual(autoBytes.length, indexedWins ? idx.length : rgba.length,
                label + ': auto == strictly smaller forced encoding');
            const auto = decode_png(autoBytes);
            assertEqual(auto.colorType, indexedWins ? 3 : 6, label + ': auto color type matches the winner');
            assertDeepEqual(auto.rgba, expected_rgba(px), label + ': auto round-trip pixel-exact');
        }
    });

    test('png encoder: unknown mode and bad pixel buffer are rejected loudly', function() {
        const px = PX.parse_px('synthetic', SYNTH);
        let threw = false;
        try { PNG.px_to_png_bytes(px, { color_type: 'index' }); } catch (e) { threw = true; }
        assertTrue(threw, 'unknown color_type throws');
        threw = false;
        try { PNG.encode_png(4, 3, new Array(4 * 3 * 4 - 1).fill(0)); } catch (e) { threw = true; }
        assertTrue(threw, 'pixels.length != w*h*4 throws');
    });

    test('png encoder: more than 256 unique colors falls back to RGBA', function() {
        // 300 distinct opaque colors on one row
        const px = { w: 300, h: 1, palette: {}, rows: [[]] };
        for (let i = 0; i < 300; i++) {
            const ch = String.fromCharCode(0x400 + i);
            px.palette[ch] = '#' + [i % 256, Math.floor(i / 256), (i * 37) % 256]
                .map((v) => v.toString(16).padStart(2, '0')).join('');
            px.rows[0].push(ch);
        }
        const auto = decode_png(PNG.px_to_png_bytes(px));
        assertEqual(auto.colorType, 6, 'auto falls back to RGBA beyond 256 colors');
        assertDeepEqual(auto.rgba, expected_rgba(px), 'fallback round-trip pixel-exact');
        let threw = false;
        try { PNG.px_to_png_bytes(px, { color_type: 'indexed' }); } catch (e) { threw = true; }
        assertTrue(threw, 'forced indexed throws beyond 256 colors');
    });

    test('png pack: ONE atlas data-URI + frames table; every frame decodes pixel-exact to its .px source', function() {
        const pack = new Function(SPRITES_SRC + '\n;return { atlas: SPRITES_ATLAS, frames: SPRITES };')();
        assertTrue(typeof pack.atlas === 'string' && pack.atlas.indexOf('data:image/png;base64,') === 0,
            'SPRITES_ATLAS is a PNG data URI');
        const decoded = GLib.base64_decode(pack.atlas.slice('data:image/png;base64,'.length));
        const bytes = Array.from(typeof decoded.toArray === 'function' ? decoded.toArray() : decoded);
        const atlas = decode_png(bytes);
        const names = Object.keys(pack.frames);
        assertTrue(names.length >= 189, 'all sprites in the frames table (' + names.length + ')');
        let checked = 0;
        for (const key of names) {
            const f = pack.frames[key];
            assertTrue(f && typeof f.x === 'number' && typeof f.y === 'number' &&
                typeof f.w === 'number' && typeof f.h === 'number' &&
                typeof f.t === 'number' && typeof f.b === 'number' &&
                typeof f.bot === 'string', key + ' frame rect + t/b/bot shape');
            assertTrue(f.x >= 0 && f.y >= 0 && f.x + f.w <= atlas.w && f.y + f.h <= atlas.h,
                key + ' frame inside the atlas');
            const px = PX.parse_px(key + '.px', read_src('sprites-pixel/' + key + '.px'));
            assertEqual(f.w, px.w, key + ' width');
            assertEqual(f.h, px.h, key + ' height');
            // M12 slice 6b: the packed opaque row range (t/b) must match the
            // .px source — the map-shadow projection anchors on the art's
            // visual bottom and spans the art's rows only. Fully transparent
            // sprite -> full frame (the packer's fallback).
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
            assertEqual(f.t, t < 0 ? 0 : t, key + ' opaque top row matches the .px');
            assertEqual(f.b, b < 0 ? px.h - 1 : b, key + ' opaque bottom row matches the .px');
            // M12 slice 6d: the per-column lowest opaque rows (bot string,
            // charCode = 48 + row, '/' = no art) must match the .px source —
            // the map-shadow projection anchors each column on its own border
            assertTrue(typeof f.bot === 'string' && f.bot.length === px.w, key + ' bot string shape');
            for (let x = 0; x < px.w; x++) {
                let bx = -1;
                for (let y = px.h - 1; y >= 0; y--) {
                    if (px.palette[px.rows[y][x]] !== null) { bx = y; break; }
                }
                assertEqual(f.bot.charCodeAt(x) - 48, bx, key + ' column ' + x + ' bottom row matches the .px');
            }
            assertDeepEqual(slice_frame(atlas, f), expected_rgba(px), key + ' pixels match the .px source');
            checked++;
        }
        assertEqual(checked, names.length, 'every frame checked');
    });
})();
