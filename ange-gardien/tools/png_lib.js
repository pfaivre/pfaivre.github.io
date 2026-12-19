// png_lib.js — direct .px -> PNG encoder (no SVG, no inkscape, no temp files).
// gjs-only: deflate comes from Gio.ZlibCompressor. Load it like px_lib.js:
//   new Function(src + '\n;return PX_PNG_LIB;')()
// from tools/px_pack.js (pack pipeline) and from the gjs test suite
// (ange-gardien.test-png.js) — `imports` is a gjs global, visible inside the
// Function scope. Nothing here touches the DOM or the network.
//
// Output: 8-bit RGBA (color type 6), non-interlaced, one IDAT. Scanlines use
// the per-row filter (None/Sub/Up) with the smallest sum of absolute signed
// bytes — the libpng heuristic, restricted to the three filters that matter
// for pixel art. Transparent palette entries encode as (0,0,0,0).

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

    /* ---------- scanline filters (bpp = 4, RGBA8) ---------- */
    const BPP = 4;

    function filter_none(raw) { return raw.slice(); }
    function filter_sub(raw) {
        const out = raw.slice();
        for (let i = BPP; i < out.length; i++) { out[i] = (out[i] - raw[i - BPP]) & 0xFF; }
        return out;
    }
    function filter_up(raw, prev) {
        const out = raw.slice();
        for (let i = 0; i < out.length; i++) { out[i] = (out[i] - prev[i]) & 0xFF; }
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

    /* ---------- px -> PNG ---------- */
    // px: parsed .px ({ w, h, palette, rows }) — same shape px_to_svg takes.
    // Returns the PNG file bytes as a plain array of ints (0..255).
    function px_to_png_bytes(px) {
        const w = px.w, h = px.h;
        // RGBA rows
        const rows = [];
        for (let y = 0; y < h; y++) {
            const raw = new Array(w * BPP);
            for (let x = 0; x < w; x++) {
                const c = px.palette[px.rows[y][x]];
                const o = x * BPP;
                if (c === null || c === undefined) {
                    raw[o] = 0; raw[o + 1] = 0; raw[o + 2] = 0; raw[o + 3] = 0;
                } else {
                    raw[o] = parseInt(c.slice(1, 3), 16);
                    raw[o + 1] = parseInt(c.slice(3, 5), 16);
                    raw[o + 2] = parseInt(c.slice(5, 7), 16);
                    raw[o + 3] = 255;
                }
            }
            rows.push(raw);
        }
        // filtered scanlines (filter byte + filtered data), per-row best filter
        const scan = [];
        let prev = new Array(w * BPP).fill(0);
        for (let y = 0; y < h; y++) {
            const raw = rows[y];
            const cands = [
                [0, filter_none(raw)],
                [1, filter_sub(raw)],
                [2, filter_up(raw, prev)]
            ];
            let best = cands[0];
            for (const c of cands) {
                if (abs_sum(c[1]) < abs_sum(best[1])) { best = c; }
            }
            scan.push(best[0]);
            for (const b of best[1]) { scan.push(b); }
            prev = raw;
        }
        const ihdr = u32be(w).concat(u32be(h), [8, 6, 0, 0, 0]); // 8-bit RGBA, no interlace
        const idat = zlib_deflate(scan);
        return [137, 80, 78, 71, 13, 10, 26, 10]
            .concat(chunk('IHDR', ihdr))
            .concat(chunk('IDAT', idat))
            .concat(chunk('IEND', []));
    }

    return {
        crc32: crc32,
        px_to_png_bytes: px_to_png_bytes
    };
})();
