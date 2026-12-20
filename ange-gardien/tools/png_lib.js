// png_lib.js — direct .px -> PNG encoder (no SVG, no inkscape, no temp files).
// gjs-only: deflate comes from Gio.ZlibCompressor. Load it like px_lib.js:
//   new Function(src + '\n;return PX_PNG_LIB;')()
// from tools/px_pack.js (pack pipeline) and from the gjs test suite
// (ange-gardien.test-png.js) — `imports` is a gjs global, visible inside the
// Function scope. Nothing here touches the DOM or the network.
//
// Output (M10, SPEC §8.2): two encodings, decided per image by encoded size —
//   - 8-bit indexed color (color type 3, PLTE + tRNS) when the image has at
//     most 256 unique RGBA colors and the indexed encoding is strictly smaller;
//   - 8-bit RGBA (color type 6) otherwise (automatic fallback).
// Scanlines try all five PNG filters (None/Sub/Up/Average/Paeth) per row and
// keep the one with the smallest sum of absolute signed bytes (the libpng
// heuristic). Transparent pixels encode as (0,0,0,0).

var PX_PNG_LIB = (function() {
    const Gio = imports.gi.Gio;

    /* ---------- CRC32 (PNG chunk checksums) ---------- */
    const CRC_TABLE = (function() {
        const t = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) { c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); }
            t[n] = c >>> 0;
        }
        return t;
    })();

    function crc32(bytes) {
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) {
            c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        }
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    /* ---------- chunk assembly ---------- */
    function u32be(v) {
        return [(v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF];
    }

    // one PNG chunk: length(4 BE) + type(4) + data + crc32(type+data)(4 BE)
    function chunk(type, data) {
        const typeBytes = Array.from(type).map((ch) => ch.charCodeAt(0));
        const body = typeBytes.concat(data);
        return u32be(data.length).concat(typeBytes, data, u32be(crc32(body)));
    }

    /* ---------- deflate (zlib stream) via Gio ---------- */
    function zlib_deflate(bytes) {
        const comp = new Gio.ZlibCompressor({ format: Gio.ZlibCompressorFormat.ZLIB, level: 9 });
        const mem = Gio.MemoryOutputStream.new_resizable();
        const conv = new Gio.ConverterOutputStream({ base_stream: mem, converter: comp });
        conv.write_all(new Uint8Array(bytes), null);
        conv.close(null);
        return Array.from(mem.steal_as_bytes().toArray());
    }

    /* ---------- scanline filters (bpp = bytes per pixel) ---------- */

    function filter_none(raw) { return raw.slice(); }
    function filter_sub(raw, bpp) {
        const out = raw.slice();
        for (let i = bpp; i < out.length; i++) { out[i] = (out[i] - raw[i - bpp]) & 0xFF; }
        return out;
    }
    function filter_up(raw, prev) {
        const out = raw.slice();
        for (let i = 0; i < out.length; i++) { out[i] = (out[i] - prev[i]) & 0xFF; }
        return out;
    }
    function filter_avg(raw, prev, bpp) {
        const out = raw.slice();
        for (let i = 0; i < out.length; i++) {
            const a = i >= bpp ? raw[i - bpp] : 0;
            out[i] = (out[i] - Math.floor((a + prev[i]) / 2)) & 0xFF;
        }
        return out;
    }
    function paeth(a, b, c) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
    }
    function filter_paeth(raw, prev, bpp) {
        const out = raw.slice();
        for (let i = 0; i < out.length; i++) {
            const a = i >= bpp ? raw[i - bpp] : 0;
            const c = i >= bpp ? prev[i - bpp] : 0;
            out[i] = (out[i] - paeth(a, prev[i], c)) & 0xFF;
        }
        return out;
    }

    // libpng heuristic: smallest sum of absolute signed byte values
    function abs_sum(bytes) {
        let s = 0;
        for (let i = 0; i < bytes.length; i++) {
            const v = bytes[i];
            s += v < 128 ? v : 256 - v;
        }
        return s;
    }

    // rows (array of unfiltered byte arrays) -> flat scanlines with per-row
    // best filter byte, trying all five PNG filter types.
    function filter_rows(rows, bpp) {
        const scan = [];
        let prev = new Array(rows[0].length).fill(0);
        for (let y = 0; y < rows.length; y++) {
            const raw = rows[y];
            const cands = [
                [0, filter_none(raw)],
                [1, filter_sub(raw, bpp)],
                [2, filter_up(raw, prev)],
                [3, filter_avg(raw, prev, bpp)],
                [4, filter_paeth(raw, prev, bpp)]
            ];
            let best = cands[0];
            for (const c of cands) {
                if (abs_sum(c[1]) < abs_sum(best[1])) { best = c; }
            }
            scan.push(best[0]);
            for (const b of best[1]) { scan.push(b); }
            prev = raw;
        }
        return scan;
    }

    /* ---------- encoders ---------- */
    // pixels: flat [r,g,b,a, ...] row-major, length w*h*4.

    function assemble(w, h, colorType, extraChunks, scan) {
        const ihdr = u32be(w).concat(u32be(h), [8, colorType, 0, 0, 0]); // 8-bit, no interlace
        // concat flattens only one level: append each extra chunk individually
        let out = [137, 80, 78, 71, 13, 10, 26, 10].concat(chunk('IHDR', ihdr));
        for (const ch of extraChunks) { out = out.concat(ch); }
        return out
            .concat(chunk('IDAT', zlib_deflate(scan)))
            .concat(chunk('IEND', []));
    }

    function encode_rgba(w, h, pixels) {
        const rows = [];
        for (let y = 0; y < h; y++) {
            rows.push(pixels.slice(y * w * 4, (y + 1) * w * 4));
        }
        return assemble(w, h, 6, [], filter_rows(rows, 4));
    }

    // Indexed color: palette in first-appearance order (deterministic).
    // build_indexed returns null when the image has more than 256 unique RGBA
    // colors — the ONLY legitimate reason indexed encoding is impossible; any
    // other error propagates to the caller (no silent fallback).
    function build_indexed(w, h, pixels) {
        const index = {};   // "r,g,b,a" -> palette slot
        const palette = []; // [r,g,b,a] per slot
        const rows = [];
        for (let y = 0; y < h; y++) {
            const row = new Array(w);
            for (let x = 0; x < w; x++) {
                const o = (y * w + x) * 4;
                const key = pixels[o] + ',' + pixels[o + 1] + ',' + pixels[o + 2] + ',' + pixels[o + 3];
                let slot = index[key];
                if (slot === undefined) {
                    if (palette.length >= 256) {
                        return null; // palette overflow: indexed impossible
                    }
                    slot = palette.length;
                    index[key] = slot;
                    palette.push([pixels[o], pixels[o + 1], pixels[o + 2], pixels[o + 3]]);
                }
                row[x] = slot;
            }
            rows.push(row);
        }
        return { rows: rows, palette: palette };
    }

    // Encode a built indexed image (PLTE + tRNS + filtered scanlines).
    function encode_indexed_from(w, h, built) {
        const rows = built.rows, palette = built.palette;
        const plte = [];
        for (const c of palette) { plte.push(c[0], c[1], c[2]); }
        // tRNS: alpha per slot, truncated after the last non-opaque slot;
        // omitted entirely when every color is opaque.
        let lastAlpha = -1;
        for (let i = 0; i < palette.length; i++) {
            if (palette[i][3] !== 255) { lastAlpha = i; }
        }
        const extra = [chunk('PLTE', plte)];
        if (lastAlpha >= 0) {
            const trns = [];
            for (let i = 0; i <= lastAlpha; i++) { trns.push(palette[i][3]); }
            extra.push(chunk('tRNS', trns));
        }
        return { bytes: assemble(w, h, 3, extra, filter_rows(rows, 1)), colors: palette.length };
    }

    /* ---------- public encoder ---------- */
    // Forced indexed mode: palette overflow is a caller error and throws.
    function encode_indexed(w, h, pixels) {
        const built = build_indexed(w, h, pixels);
        if (!built) { throw new Error('indexed PNG: more than 256 unique colors'); }
        return encode_indexed_from(w, h, built);
    }

    // encode_png(w, h, pixels, opts) -> { bytes, color_type, colors }
    // opts.color_type: 'auto' (default) | 'rgba' | 'indexed' — anything else
    // throws. 'auto' keeps the strictly smaller encoding (indexed must WIN;
    // a tie keeps RGBA) and falls back to RGBA ONLY on palette overflow.
    function encode_png(w, h, pixels, opts) {
        const mode = (opts && opts.color_type) || 'auto';
        if (mode !== 'auto' && mode !== 'rgba' && mode !== 'indexed') {
            throw new Error('encode_png: unknown color_type ' + JSON.stringify(mode));
        }
        if (pixels.length !== w * h * 4) {
            throw new Error('encode_png: pixels.length ' + pixels.length + ' != w*h*4 (' + (w * h * 4) + ')');
        }
        if (mode === 'rgba') {
            return { bytes: encode_rgba(w, h, pixels), color_type: 6, colors: 0 };
        }
        if (mode === 'indexed') {
            const r = encode_indexed(w, h, pixels);
            return { bytes: r.bytes, color_type: 3, colors: r.colors };
        }
        // auto: no try/catch — only palette overflow (build_indexed -> null)
        // may fall back; any encoder bug propagates loudly.
        const built = build_indexed(w, h, pixels);
        const rgba = encode_rgba(w, h, pixels);
        if (built) {
            const idx = encode_indexed_from(w, h, built);
            if (idx.bytes.length < rgba.length) {
                return { bytes: idx.bytes, color_type: 3, colors: idx.colors };
            }
        }
        return { bytes: rgba, color_type: 6, colors: 0 };
    }

    /* ---------- px -> PNG ---------- */
    // px: parsed .px ({ w, h, palette, rows }) — same shape px_to_svg takes.
    // px_to_rgba flattens it to [r,g,b,a, ...] row-major (null -> 0,0,0,0).
    function px_to_rgba(px) {
        const w = px.w, h = px.h;
        const pixels = new Array(w * h * 4);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const c = px.palette[px.rows[y][x]];
                const o = (y * w + x) * 4;
                if (c === null || c === undefined) {
                    pixels[o] = 0; pixels[o + 1] = 0; pixels[o + 2] = 0; pixels[o + 3] = 0;
                } else {
                    pixels[o] = parseInt(c.slice(1, 3), 16);
                    pixels[o + 1] = parseInt(c.slice(3, 5), 16);
                    pixels[o + 2] = parseInt(c.slice(5, 7), 16);
                    pixels[o + 3] = 255;
                }
            }
        }
        return pixels;
    }

    // Returns the PNG file bytes as a plain array of ints (0..255).
    function px_to_png_bytes(px, opts) {
        return encode_png(px.w, px.h, px_to_rgba(px), opts).bytes;
    }

    return {
        crc32: crc32,
        encode_png: encode_png,
        px_to_rgba: px_to_rgba,
        px_to_png_bytes: px_to_png_bytes
    };
})();
