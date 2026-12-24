
// Top level is pure drawing code (no Node-only references): unit tests
// evaluate it through new Function. All file access, preview-sheet writing
// and *_EMIT reads live in main() at the bottom.

const A_PAL = { o: '#5b4636', h: '#fff3c4', a: '#ffd166', A: '#f0b429', d: '#d99a1f' };
const A_ROWS = [
    '........................',
    '...........oo...........',
    '..........ohao..........',
    '.........ohaaAo.........',
    '........ohaaaAAo........',
    '.......ohaaaaAAAo.......',
    '......ohaaaaaAAAAo......',
    '.....ohaaaaaaAAAAAo.....',
    '....ohaaaaaaaAAAAAAo....',
    '....oaaaaaaaaAAAAAAo....',
    '....oaaaaaaaaAAAAAdo....',
    '....oaaaaaaaaAAAAAdo....',
    '....oooooaaAAddooooo....',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oaaAAddo........',
    '........oooooooo........',
    '........................',
];

function toGrid(rows, pal) {
    const w = rows[0].length;
    rows.forEach((r, i) => {
        if (r.length !== w) { throw new Error('row ' + i + ' has ' + r.length + ' chars, expected ' + w); }
    });
    return rows.map((row) => Array.from(row).map((ch) => pal[ch] || null));
}
function rot90cw(g) {
    const h = g.length, w = g[0].length;
    const out = [];
    for (let y = 0; y < w; y++) {
        const row = [];
        for (let x = 0; x < h; x++) { row.push(g[h - 1 - x][y]); }
        out.push(row);
    }
    return out;
}

const A = toGrid(A_ROWS, A_PAL);

const M = 16, GAP = 12;
const SHEET_W = M + 4 * 96 + 3 * 8 + M;
const SHEET_H = M + 192 + GAP + 96 + GAP + 48 + M;

function main() {
    const fs = require('node:fs');
    const path = require('node:path');
    const dir = __dirname;
    const rootDir = path.join(dir, '..');
    const PNG_NODE = require(path.join(rootDir, 'tools', 'png_node.js'));
    const PNG = PNG_NODE.loadPng(rootDir);
    const SH = PNG_NODE.loadLib(path.join(dir, 'gen_shared.js'), 'GEN_SHARED');

    function renderVariant(name, grid) {
        const sheet = SH.grassBg(SHEET_W, SHEET_H);
        SH.blit(sheet, grid, M, M, 8);
        const rots = [grid, rot90cw(grid), rot90cw(rot90cw(grid)), rot90cw(rot90cw(rot90cw(grid)))];
        for (let i = 0; i < 4; i++) {
            SH.blit(sheet, rots[i], M + i * (96 + 8), M + 192 + GAP, 4);
        }
        const y3 = M + 192 + GAP + 96 + GAP;
        SH.blit(sheet, grid, M, y3, 1);
        SH.blit(sheet, grid, M + 24 + GAP, y3, 2);
        SH.encodeSheet(sheet, path.join(dir, '.sheet', 'arrow-var-' + name + '.png'), PNG, PNG_NODE.sheetWriter);
    }

    renderVariant('A', A);

    if (process.env.ARROW_EMIT) {
        const out = [
            '# arrow.px — 24x24 up arrow, variant A « refined golden » (graphics-lab gen_arrow.js, 2026-12-19).',
            '# Light from the upper-left; the renderer rotates the sprite per direction',
            '# (arrow_angle_for) and centers it in the 32x32 cell. Hover-above-ground',
            '# animation planned as a later engine/render tweak (owner note 2026-12-19).',
            'palette:',
            '  . = none',
        ];
        for (const ch of Object.keys(A_PAL)) { out.push('  ' + ch + ' = ' + A_PAL[ch]); }
        out.push('rows:');
        for (const row of A_ROWS) { out.push(row); }
        const outPath = path.join(rootDir, 'sprites-pixel', 'arrow.px');
        fs.writeFileSync(outPath, out.join('\n') + '\n');
        console.log('emitted variant A arrow to ' + outPath);
    }
    console.log('done — preview sheet in graphics-lab/.sheet/arrow-var-A.png');
}

if (typeof module !== 'undefined' && require.main === module) { main(); }
