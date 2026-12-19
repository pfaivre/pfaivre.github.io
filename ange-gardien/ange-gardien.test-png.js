// PNG pack test cases (direct .px -> PNG pipeline, tools/png_lib.js), run in
// the scope of ange-gardien.test.js. Receives the usual (E, test, assert*,
// hand_map, solve_map) plus SPRITES_SRC and read_src.

(function() {
    const Gio = imports.gi.Gio;
    const GLib = imports.gi.GLib;

    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();
    const PNG = new Function(read_src('tools/png_lib.js') + '\n;return PX_PNG_LIB;')();

    /* ---------- minimal PNG decoder (all 5 filter types) ---------- */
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

    // PNG bytes (array of ints) -> { w, h, rgba: [r,g,b,a] per pixel, row-major }
    function decode_png(bytes) {
        const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
        for (let i = 0; i < 8; i++) {
            assertEqual(bytes[i], SIG[i], 'PNG signature byte ' + i);
        }
        let pos = 8, w = 0, h = 0, idat = [], sawIend = false;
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
                assertEqual(data[9], 6, 'color type 6 (RGBA)');
                assertEqual(data[10], 0, 'compression 0');
                assertEqual(data[11], 0, 'filter 0');
                assertEqual(data[12], 0, 'interlace 0');
            } else if (type === 'IDAT') {
                idat = idat.concat(data);
            } else if (type === 'IEND') {
                sawIend = true;
            }
            pos += 12 + len;
        }
        assertTrue(sawIend, 'IEND present');
        assertTrue(w > 0 && h > 0, 'IHDR seen');
        const raw = inflate(idat);
        const stride = w * 4;
        assertEqual(raw.length, h * (stride + 1), 'inflated scanline bytes');
        const rgba = [];
        let prev = new Array(stride).fill(0);
        for (let y = 0; y < h; y++) {
            const off = y * (stride + 1);
            const ft = raw[off];
            const filt = raw.slice(off + 1, off + 1 + stride);
            const row = new Array(stride);
            for (let i = 0; i < stride; i++) {
                const a = i >= 4 ? row[i - 4] : 0;
                const b = prev[i];
                const c = i >= 4 ? prev[i - 4] : 0;
                let v = filt[i];
                if (ft === 1) { v += a; } else if (ft === 2) { v += b; }
                else if (ft === 3) { v += Math.floor((a + b) / 2); }
                else if (ft === 4) { v += paeth(a, b, c); }
                else { assertEqual(ft, 0, 'filter type ' + ft); }
                row[i] = v & 0xFF;
            }
            for (let x = 0; x < w; x++) {
                rgba.push([row[x * 4], row[x * 4 + 1], row[x * 4 + 2], row[x * 4 + 3]]);
            }
            prev = row;
        }
        return { w: w, h: h, rgba: rgba };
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

    test('png encoder: synthetic .px round-trips pixel-exact (chunks, CRC, filters)', function() {
        const text = '# test\npalette:\n  . = none\n  a = #ff0000\n  b = #00ff00\nrows:\n.aa.\nabba\n.bb.\n';
        const px = PX.parse_px('synthetic', text);
        const bytes = PNG.px_to_png_bytes(px);
        const dec = decode_png(bytes);
        assertEqual(dec.w, 4, 'width');
        assertEqual(dec.h, 3, 'height');
        assertDeepEqual(dec.rgba, expected_rgba(px), 'RGBA pixels round-trip');
    });

    test('png pack: every packed sprite decodes pixel-exact to its .px source', function() {
        const re = /"([^"]+)": "data:image\/png;base64,([^"]+)"/g;
        let m, count = 0;
        while ((m = re.exec(SPRITES_SRC)) !== null) {
            const key = m[1];
            const decoded = GLib.base64_decode(m[2]);
            const bytes = Array.from(typeof decoded.toArray === 'function' ? decoded.toArray() : decoded);
            const dec = decode_png(bytes);
            const px = PX.parse_px(key + '.px', read_src('sprites-pixel/' + key + '.px'));
            assertEqual(dec.w, px.w, key + ' width');
            assertEqual(dec.h, px.h, key + ' height');
            assertDeepEqual(dec.rgba, expected_rgba(px), key + ' pixels match the .px source');
            count++;
        }
        assertTrue(count >= 189, 'all sprites checked (' + count + ')');
    });
})();
