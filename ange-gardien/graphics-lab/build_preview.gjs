// build_preview.gjs — renders the graphics-lab draft .px files (and the current
// M7 toudou-* sprites for comparison) into preview.html: a gallery of inline
// SVGs scaled x8 on a grass background. Also writes a native-size .svg next to
// each draft .px (handy for inkscape rasterization).
//
// Run:  gjs ange-gardien/graphics-lab/build_preview.gjs
// Open: ange-gardien/graphics-lab/preview.html in a browser.

const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const byteArray = imports.byteArray;

const scriptPath = imports.system.programInvocationName;
const dir = GLib.path_get_dirname(scriptPath);
const rootDir = GLib.path_get_dirname(dir);
const [okLib, libBytes] = GLib.file_get_contents(GLib.build_filenamev([rootDir, 'tools', 'px_lib.js']));
if (!okLib) { throw new Error('cannot read px_lib.js'); }
const PX = new Function(byteArray.toString(libBytes) + '\n;return PX_LIB;')();

const SCALE = 8;

function loadPx(path) {
    const [ok, bytes] = GLib.file_get_contents(path);
    if (!ok) { throw new Error('cannot read ' + path); }
    return PX.parse_px(GLib.path_get_basename(path), byteArray.toString(bytes));
}

function scaledSvg(px) {
    return PX.px_to_svg(px)
        .replace('width="' + px.w + '" height="' + px.h + '"',
            'width="' + (px.w * SCALE) + '" height="' + (px.h * SCALE) + '"');
}

// lab drafts
const folder = Gio.File.new_for_path(dir);
const enumerator = folder.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
const labNames = [];
let info;
while ((info = enumerator.next_file(null)) !== null) {
    const n = info.get_name();
    if (n.endsWith('.px')) { labNames.push(n); }
}
enumerator.close(null);
labNames.sort();

// Group the D frame set in animation order (idle, blink [+dirs], air [+dirs],
// dizzy, win) instead of alphabetical, so the gallery reads like a frame strip.
const D_ORDER = ['idle', 'blink', 'blink-up', 'blink-right', 'blink-left',
    'air', 'air-up', 'air-right', 'air-left', 'dizzy', 'win'];
labNames.sort((a, b) => {
    const ia = D_ORDER.indexOf(a.replace(/^toudou-d-/, '').replace(/\.px$/, ''));
    const ib = D_ORDER.indexOf(b.replace(/^toudou-d-/, '').replace(/\.px$/, ''));
    if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? -1 : ia) - (ib === -1 ? -1 : ib);
    }
    return a < b ? -1 : a > b ? 1 : 0;
});

// current M7 sprites, for side-by-side comparison
const currentNames = ['toudou-idle', 'toudou-blink', 'toudou-air', 'toudou-dizzy', 'toudou-win',
    'bush-a', 'bush-b', 'bush-c', 'tile-wall-blob00', 'wall-down'];

let html = '<!DOCTYPE html>\n<html lang="fr"><head><meta charset="utf-8">'
    + '<title>Graphics lab — propositions Toudou</title>\n<style>\n'
    + 'body{background:#7ec850;font-family:sans-serif;margin:24px;color:#23401a}\n'
    + 'h1{font-size:20px;margin:0 0 8px} h2{font-size:16px;margin:26px 0 10px}\n'
    + '.note{max-width:760px;font-size:13px;background:#ffffffcc;padding:10px 12px;border-radius:8px;line-height:1.5}\n'
    + '.row{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}\n'
    + 'figure{margin:0;background:#ffffffd9;border:2px solid #4a3524;border-radius:8px;padding:10px;text-align:center}\n'
    + 'figcaption{font-size:12px;margin-top:6px;font-family:monospace}\n'
    + 'svg{image-rendering:pixelated;display:block;margin:0 auto}\n'
    + '</style></head><body>\n'
    + '<h1>Graphics lab — propositions de sprites pour Toudou</h1>\n'
    + '<p class="note">Brouillons 24×24, <b>vue de face</b> (convention du jeu : <code>toudou-&lt;anim&gt;</code> = face caméra ; '
    + 'idle/win/dizzy toujours de face, blink/air ont des variantes -up/-right/-left). Palette alignée sur l’existant M7 ; '
    + 'le halo est un sprite séparé qui flotte au-dessus. Les brouillons remplissent les lignes 1..22 '
    + '(le sprite M7 actuel utilise 1..19) — si l’un est adopté, vérifier l’ancrage vertical dans '
    + '<code>ange-gardien-render.js</code>. Sources : <code>graphics-lab/*.px</code>, régénérer avec '
    + '<code>gjs ange-gardien/graphics-lab/gen_toudou.gjs</code> puis <code>build_preview.gjs</code>.</p>\n';

function section(title, entries) {
    let s = '<h2>' + title + '</h2>\n<div class="row">\n';
    for (const e of entries) {
        s += '<figure>' + e.svg + '<figcaption>' + e.label + '</figcaption></figure>\n';
    }
    return s + '</div>\n';
}

const currentEntries = [];
for (const n of currentNames) {
    const px = loadPx(GLib.build_filenamev([rootDir, 'sprites-pixel', n + '.px']));
    currentEntries.push({ svg: scaledSvg(px), label: n + ' (actuel)' });
}

html += section('Actuel (M7)', currentEntries);

// lab drafts, grouped by subject (toudou-* then bush-* then wall*)
const labToudou = [], labBush = [], labWall = [], labOther = [];
for (const n of labNames) {
    const name = n.replace(/\.px$/, '');
    const px = loadPx(GLib.build_filenamev([dir, n]));
    GLib.file_set_contents(GLib.build_filenamev([dir, name + '.svg']), PX.px_to_svg(px));
    const entry = { svg: scaledSvg(px), label: name + ' (' + px.w + '×' + px.h + ')' };
    if (name.indexOf('toudou-') === 0) { labToudou.push(entry); }
    else if (name.indexOf('bush-') === 0) { labBush.push(entry); }
    else if (name.indexOf('wall') === 0) { labWall.push(entry); }
    else { labOther.push(entry); }
}
if (labToudou.length) { html += section('Propositions Toudou (brouillons du lab)', labToudou); }
if (labBush.length) { html += section('Propositions buissons (brouillons du lab)', labBush); }
if (labWall.length) { html += section('Propositions murs (brouillons du lab)', labWall); }
if (labOther.length) { html += section('Autres brouillons', labOther); }
html += '</body></html>\n';

GLib.file_set_contents(GLib.build_filenamev([dir, 'preview.html']), html);
print('preview.html written: ' + currentEntries.length + ' current + ' + labNames.length + ' drafts');
