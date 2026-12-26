
(function() {
    const zlib = require('node:zlib');
    const Buffer = require('node:buffer').Buffer;

    const PX = new Function(read_src('tools/px_lib.js') + '\n;return PX_LIB;')();
    const PNG = new Function('PX_ZLIB_DEFLATE',
        read_src('tools/png_lib.js') + '\n;return PX_PNG_LIB;')(function(bytes) {
            return Array.from(zlib.deflateSync(Buffer.from(bytes), { level: 9 }));
        });

    function inflate(bytes) {
        return Array.from(zlib.inflateSync(Buffer.from(bytes)));
    }

    // Shared decoder (tests/png_decode.js) — same code this file used to
    // carry inline, now also used by tests/test-icons.js.
    const decode_png = new Function(
        read_src('tests/png_decode.js') + '\n;return make_png_decoder;')()({
        PNG: PNG, inflate: inflate,
        assertEqual: assertEqual, assertTrue: assertTrue });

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
        const decoded = Buffer.from(pack.atlas.slice('data:image/png;base64,'.length), 'base64');
        const bytes = Array.from(decoded);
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

    test('png pack: tools/px_pack.js builds in Node — same sprite set, EXACT frame positions, pixel-exact frames, generators in sync', () => {
        // Runs the real Node packer end to end (no files written) and checks
        // its output against the sources and the checked-in atlas.
        //
        // Frame positions are deflate-INDEPENDENT since the deterministic
        // shelf choice (smallest uncompressed footprint, not deflate output
        // size), so the whole frames table must match the checked-in
        // src/generated/sprites-pixel-data.mjs EXACTLY on any Node/zlib version.
        //
        // PNG BYTES may still differ across Node/zlib versions: the deflate
        // stream itself, and the indexed-vs-RGBA 'auto' color-type choice
        // (which compares the two deflate lengths), both depend on the zlib
        // bundled with Node. The atlas data-URI is therefore NOT compared
        // byte-for-byte; pixels are compared per sprite against the .px
        // sources instead.
        const PX_PACK = new Function('require', read_src('tools/px_pack.js') + '\n;return PX_PACK;')(require);
        const built = PX_PACK.build(PX_PACK.makeIo(base_dir));
        const builtPack = new Function(mjsToClassic(built.js) + '\n;return { atlas: SPRITES_ATLAS, frames: SPRITES };')();
        const checkedIn = new Function(SPRITES_SRC + '\n;return { atlas: SPRITES_ATLAS, frames: SPRITES };')();
        assertDeepEqual(Object.keys(builtPack.frames).sort(), Object.keys(checkedIn.frames).sort(),
            'Node packer sees the same sprite set as the checked-in atlas');
        assertDeepEqual(builtPack.frames, checkedIn.frames,
            'frame positions (x/y/w/h/t/b/bot) match the checked-in atlas EXACTLY');
        const atlas = decode_png(built.pngBytes);
        const checkedAtlas = decode_png(Array.from(Buffer.from(
            checkedIn.atlas.slice('data:image/png;base64,'.length), 'base64')));
        assertEqual(atlas.w, checkedAtlas.w, 'atlas width matches the checked-in atlas');
        assertEqual(atlas.h, checkedAtlas.h, 'atlas height matches the checked-in atlas');
        for (const key of Object.keys(builtPack.frames)) {
            const f = builtPack.frames[key];
            const px = PX.parse_px(key + '.px', read_src('sprites-pixel/' + key + '.px'));
            assertDeepEqual(slice_frame(atlas, f), expected_rgba(px),
                key + ' pixels match the .px source (Node packer)');
        }
        const generated = Object.keys(built.generated);
        assertEqual(generated.length, 142, 'autotile outputs generated (47 x grass/cut/wall + wall-down)');
        for (const name of generated) {
            assertEqual(built.generated[name], read_src('sprites-pixel/' + name),
                name + ' matches its generator output');
        }
    });
})();
