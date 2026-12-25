// Shared PNG decoder for the test cases. Classic script, no Node references:
// the zlib inflate, the PNG lib (for crc32) and the assert helpers are
// injected through make_png_decoder(deps). Loaded via new Function by the
// case files that read checked-in PNGs pixel-exact (tests/test-png.js,
// tests/test-icons.js):
//
//     const decode_png = new Function(
//         read_src('tests/png_decode.js') + '\n;return make_png_decoder;')()({
//         PNG: PNG, inflate: inflate,
//         assertEqual: assertEqual, assertTrue: assertTrue });

function make_png_decoder(deps) {
    const PNG = deps.PNG, inflate = deps.inflate;
    const assertEqual = deps.assertEqual, assertTrue = deps.assertTrue;

    function paeth(a, b, c) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
    }

    // decode_png(bytes) -> { w, h, colorType, rgba } with rgba a flat list of
    // [r, g, b, a] per pixel (row-major). Asserts the chunk CRCs, the header
    // fields and the scanline layout on the way.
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

    return decode_png;
}
