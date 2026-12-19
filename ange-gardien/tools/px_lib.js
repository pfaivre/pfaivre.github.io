// px_lib.js — pure helpers for the .px text pixel-art format. No gjs imports,
// no side effects, no I/O: load it with
//   new Function(src + '\n;return PX_LIB;')()
// from tools/px_pack.js (pack pipeline) AND from the gjs test suite
// (ange-gardien.test.js passes read_src down to the case files), so there is
// exactly ONE parser / serializer for the format. px_to_svg is kept only for
// the graphics-lab comparison sheets (scratch tooling); the pack itself goes
// .px -> PNG directly via tools/png_lib.js.
//
// .px format:
//   # comment lines start with '#' at column 0, but ONLY before the rows: block —
//   inside rows, every line is pixels, even if it starts with the palette char '#'.
//   A palette entry whose char is '#' must therefore be indented (see font.px).
//   palette:
//     <char> = #rrggbb   (or "none" for transparent)
//   rows:
//     <exactly W chars per line, H lines; every char must be in the palette>
// Grid size is inferred from the rows (all rows must share one length). Rows are
// read as Unicode code points, so astral chars count as one pixel, not two.

var PX_LIB = (function() {

    function parse_px(name, text) {
        const lines = text.split('\n');
        const palette = {};
        let rows = null;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (line.length === 0) { continue; }
            if (rows === null && line[0] === '#') { continue; } // comment (rows may start with '#')
            const t = line.trim();
            if (t === 'palette:') { continue; }
            if (t === 'rows:') { rows = []; continue; }
            if (rows === null) {
                const m = t.match(/^(.)\s*=\s*(#(?:[0-9a-fA-F]{6})|none)$/);
                if (!m) { throw new Error(name + ':' + (i + 1) + ': bad palette line: ' + JSON.stringify(t)); }
                palette[m[1]] = m[2] === 'none' ? null : m[2].toLowerCase();
            } else {
                // code points, not UTF-16 units: an astral char is one pixel
                rows.push(Array.from(line.replace(/\r$/, '')));
            }
        }
        if (!rows || rows.length === 0) { throw new Error(name + ': no rows:'); }
        const w = rows[0].length;
        for (let i = 0; i < rows.length; i++) {
            if (rows[i].length !== w) {
                throw new Error(name + ': row ' + i + ' has ' + rows[i].length + ' chars, expected ' + w);
            }
            for (const ch of rows[i]) {
                if (!(ch in palette)) { throw new Error(name + ': row ' + i + ': char ' + JSON.stringify(ch) + ' not in palette'); }
            }
        }
        return { w: w, h: rows.length, palette: palette, rows: rows };
    }

    // px -> grid of '#rrggbb' | null
    function px_colors(px) {
        return px.rows.map(function(row) { return row.map(function(ch) { return px.palette[ch]; }); });
    }

    // colors grid ('#rrggbb' | null) -> .px text with a deterministic palette
    function serialize_px(header, colors) {
        const CHARSET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        const h = colors.length, w = colors[0].length;
        const pal = { 'null': '.' };
        const rows = [];
        for (let y = 0; y < h; y++) {
            let row = '';
            for (let x = 0; x < w; x++) {
                const key = String(colors[y][x]);
                if (!(key in pal)) {
                    const ch = CHARSET[Object.keys(pal).length - 1];
                    if (!ch) { throw new Error('palette overflow in ' + header); }
                    pal[key] = ch;
                }
                row += pal[key];
            }
            rows.push(row);
        }
        let out = '# ' + header + '\npalette:\n  . = none\n';
        for (const c of Object.keys(pal)) {
            if (c === 'null') { continue; }
            out += '  ' + pal[c] + ' = ' + c + '\n';
        }
        return out + 'rows:\n' + rows.join('\n') + '\n';
    }

    function px_to_svg(px) {
        let out = '<svg xmlns="http://www.w3.org/2000/svg" width="' + px.w + '" height="' + px.h +
            '" viewBox="0 0 ' + px.w + ' ' + px.h + '" shape-rendering="crispEdges">';
        for (let y = 0; y < px.h; y++) {
            const row = px.rows[y];
            let x = 0;
            while (x < px.w) {
                const ch = row[x];
                const color = px.palette[ch];
                if (color === null || color === undefined) { x++; continue; }
                let run = 1;
                while (x + run < px.w && row[x + run] === ch) { run++; }
                out += '<rect x="' + x + '" y="' + y + '" width="' + run + '" height="1" fill="' + color + '"/>';
                x += run;
            }
        }
        out += '</svg>';
        return out;
    }

    return {
        parse_px: parse_px,
        px_colors: px_colors,
        serialize_px: serialize_px,
        px_to_svg: px_to_svg
    };
})();
