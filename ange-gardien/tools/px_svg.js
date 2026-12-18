// px_svg.js — pixel-art authoring pipeline for the M7 "definitive graphics"
// overhaul.
//
//   .px text files  ->  sprites-pixel/<name>.svg  (one <rect> per horizontal
//   (ASCII maps)        color run, shape-rendering="crispEdges"; for preview,
//                       galleries, HUD icons, human inspection)
//                   ->  sprites-pixel-data.js     (var SPRITES = PNG data-URIs —
//                                             the single sprite map loaded by
//                                             every page, no SVG fallback —
//                                             rasterized from the .svg at native
//                                             size with inkscape at pack time;
//                                             a 32x32 palette sprite is a few
//                                             hundred bytes, not ~30 KB of
//                                             URL-encoded SVG rects.
//                                             PNG data-URIs decode through the
//                                             standard Image pipeline and keep
//                                             the canvas untainted under file://)
//                   ->  sprites-pixel-meta.js     (var SPRITES_META = sizes +
//                                             palettes; dev-only, loaded only by
//                                             the test-pixel.html gallery — do
//                                             not ship it to the game pages)
//
// Run from the repo root or the ange-gardien/ directory:
//   gjs ange-gardien/tools/px_svg.js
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

const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const pxDir = GLib.build_filenamev([dir, '..', 'sprites-pixel']);
const outPath = GLib.build_filenamev([dir, '..', 'sprites-pixel-data.js']);
const metaOutPath = GLib.build_filenamev([dir, '..', 'sprites-pixel-meta.js']);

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

// Rasterize a just-written .svg to a native-size PNG (inkscape, pixel-exact with
// alpha) and return the PNG's base64 body. Spawned with an argv array (no shell
// quoting issues); the temp file lives next to the tool, is unique per run, and is
// deleted even when inkscape fails. Also verifies the exported PNG's IHDR size.
function svg_to_png_b64(svgPath, w, h) {
    const tmpPng = GLib.build_filenamev([dir, '.px_svg_tmp_' + Math.floor(Math.random() * 1e9) + '.png']);
    const argv = ['inkscape', svgPath, '--export-type=png', '--export-filename=' + tmpPng,
        '-w', String(w), '-h', String(h)];
    try {
        const res = GLib.spawn_sync(null, argv, null, GLib.SpawnFlags.SEARCH_PATH, null);
        if (!res[0] || res[3] !== 0) {
            throw new Error('inkscape failed (exit ' + res[3] + '): ' + argv.join(' ') + ' — ' + res[2]);
        }
        const [ok, pngBytes] = GLib.file_get_contents(tmpPng);
        if (!ok) { throw new Error('cannot read back ' + tmpPng); }
        // PNG: 8-byte signature, then IHDR chunk: length(4) type(4) width(4) height(4)
        if (pngBytes.length < 24) { throw new Error('not a PNG: ' + svgPath); }
        const pw = ((pngBytes[16] << 24) | (pngBytes[17] << 16) | (pngBytes[18] << 8) | pngBytes[19]) >>> 0;
        const ph = ((pngBytes[20] << 24) | (pngBytes[21] << 16) | (pngBytes[22] << 8) | pngBytes[23]) >>> 0;
        if (pw !== w || ph !== h) {
            throw new Error('inkscape exported ' + pw + 'x' + ph + ', expected ' + w + 'x' + h + ' for ' + svgPath);
        }
        return GLib.base64_encode(pngBytes);
    } finally {
        try { Gio.File.new_for_path(tmpPng).delete(null); } catch (e) { /* best effort */ }
    }
}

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

const pngParts = [];
const metaParts = [];
const sizeReport = [];
for (const name of names) {
    const path = GLib.build_filenamev([pxDir, name]);
    const [ok, bytes] = GLib.file_get_contents(path);
    if (!ok) { throw new Error('cannot read ' + path); }
    const px = parse_px(name, byteArray.toString(bytes));
    const svg = px_to_svg(px);
    const svgPath = GLib.build_filenamev([pxDir, name.replace(/\.px$/, '.svg')]);
    GLib.file_set_contents(svgPath, svg);
    const key = name.replace(/\.px$/, '');
    const b64 = svg_to_png_b64(svgPath, px.w, px.h);
    pngParts.push('    ' + JSON.stringify(key) + ': ' + JSON.stringify('data:image/png;base64,' + b64));
    const pal = {};
    for (const ch of Object.keys(px.palette)) {
        const c = px.palette[ch];
        pal[ch] = c === null ? null : [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 255];
    }
    metaParts.push('    ' + JSON.stringify(key) + ': { w: ' + px.w + ', h: ' + px.h + ', palette: ' + JSON.stringify(pal) + ' }');
    sizeReport.push(key + ': svg=' + svg.length + 'B png_uri=' + (b64.length + 22) + 'B');
}

let out = '/* GENERATED by tools/px_svg.js — do not edit by hand.\n' +
    '   Regenerate with: gjs ange-gardien/tools/px_svg.js\n' +
    '   ' + names.length + ' pixel sprites from sprites-pixel/*.px (PNG data-URIs).\n' +
    '   M7+: this is THE sprite map (var SPRITES) — the old SVG pack (sprites-data.js\n' +
    '   from tools/pack_sprites.js) was dropped; no fallback remains. */\n' +
    'var SPRITES = {\n' + pngParts.join(',\n') + '\n};\n';
GLib.file_set_contents(outPath, out);
let metaOut = '/* GENERATED by tools/px_svg.js — do not edit by hand.\n' +
    '   Regenerate with: gjs ange-gardien/tools/px_svg.js\n' +
    '   ' + names.length + ' pixel sprites: sizes + palettes (var SPRITES_META).\n' +
    '   Dev-only: loaded solely by test-pixel.html (the sprite gallery) — keep it\n' +
    '   out of the game pages; sprites-pixel-data.js is the production sprite map. */\n' +
    'var SPRITES_META = {\n' + metaParts.join(',\n') + '\n};\n';
GLib.file_set_contents(metaOutPath, metaOut);
print('px_svg: ' + names.length + ' sprites -> ' + names.map(function(n) { return n.replace(/\.px$/, '.svg'); }).join(', ') +
    ' + sprites-pixel-data.js (' + out.length + ' bytes) + sprites-pixel-meta.js (' + metaOut.length + ' bytes)');
print('  ' + sizeReport.join(' | '));
