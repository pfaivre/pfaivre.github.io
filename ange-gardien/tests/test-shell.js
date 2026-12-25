
// Page-shell guarantees for the game page (ange-gardien.css + index.html):
// full-bleed canvas, no page scroll/rubber-band, no long-press selection or
// iOS callout, and the installed-app root sizing that works around the iOS
// portrait-launch band. These are CSS/HTML contracts, so they are pinned by
// reading the sources rather than by executing them.

function strip_comments(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Declarations of the first rule whose selector prelude ends right before
// `selectorText` (brace-matched, so rules inside media queries work too).
function rule_block(css, selectorText) {
    const idx = css.indexOf(selectorText);
    if (idx < 0) return null;
    const open = css.indexOf('{', idx);
    if (open < 0) return null;
    let depth = 0;
    for (let i = open; i < css.length; i++) {
        if (css[i] === '{') depth++;
        else if (css[i] === '}') {
            depth--;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    return null;
}

// Query prelude of a media block (the text between `@media` and `{`).
function media_prelude(css, queryText) {
    const idx = css.indexOf(queryText);
    if (idx < 0) return null;
    return css.slice(idx, css.indexOf('{', idx));
}

// Content of a media block, brace-matched (nested rules included).
function media_block(css, queryText) {
    const idx = css.indexOf(queryText);
    if (idx < 0) return null;
    const open = css.indexOf('{', idx);
    let depth = 0;
    for (let i = open; i < css.length; i++) {
        if (css[i] === '{') depth++;
        else if (css[i] === '}') {
            depth--;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    return null;
}

const CSS = strip_comments(read_src('ange-gardien.css'));
const HTML = read_src('index.html');

test('shell: long-press cannot select the game page or raise the iOS callout', () => {
    const m = /body\.game-page\s*,\s*body\.game-page\s*\*\s*\{([^}]*)\}/.exec(CSS);
    assertTrue(!!m, 'page-wide no-select rule exists (body.game-page and descendants)');
    const block = m[1];
    assertTrue(/-webkit-user-select:\s*none/.test(block), 'webkit user-select none');
    assertTrue(/(^|;)\s*user-select:\s*none/.test(block), 'standard user-select none');
    assertTrue(/-webkit-touch-callout:\s*none/.test(block), 'no iOS long-press callout menu');
});

test('shell: the canvas keeps touch-action none and is never selectable', () => {
    const block = rule_block(CSS, '#board-canvas');
    assertTrue(!!block, '#board-canvas rule exists');
    assertTrue(/touch-action:\s*none/.test(block), 'touch-action none (gestures reach the game)');
    assertTrue(/user-select:\s*none/.test(block), 'user-select none on the canvas itself');
    assertTrue(/-webkit-touch-callout:\s*none/.test(block), 'no callout on the canvas');
});

test('shell: small screens lock the page against scroll and rubber-band drag', () => {
    const block = media_block(CSS, '@media screen and (max-width: 480px)');
    assertTrue(!!block, 'small-screen media block exists');
    assertTrue(/html\.game-page/.test(block), 'root element is locked too');
    assertTrue(/overflow:\s*hidden/.test(block), 'no document scroll');
    assertTrue(/overscroll-behavior:\s*none/.test(block), 'no rubber-band overscroll');
    assertTrue(/padding:\s*0/.test(block), 'full-bleed: no safe-area padding in the CSS');
});

test('shell: the installed app sizes the root with vh, never dvh', () => {
    const block = media_block(CSS, '@media (display-mode: standalone)');
    assertTrue(!!block, 'standalone media block exists');
    // iOS can report display-mode: fullscreen for a Home-Screen app, so both
    // modes must be matched by the same block.
    assertTrue(/display-mode:\s*fullscreen/.test(media_prelude(CSS, '@media (display-mode: standalone)') || ''),
        'both standalone and fullscreen display modes are matched');
    assertTrue(/height:\s*100vh/.test(block), 'root sized 100vh (iOS portrait-launch band workaround)');
    assertTrue(/--ag-vh:\s*100vh/.test(block), 'app-shell height unit switches to vh');
    assertTrue(!/100dvh/.test(block), 'no dvh left inside the standalone block');
    assertTrue(/--ag-vh:\s*100dvh/.test(rule_block(CSS, 'body.game-page') || ''),
        'browser tabs keep dvh');
});

test('shell: index.html keeps the iOS full-screen setup and the root class', () => {
    assertTrue(/<html[^>]*class="game-page"/.test(HTML), 'html carries the game-page class');
    assertTrue(/name="viewport"[^>]*viewport-fit=cover/.test(HTML), 'viewport-fit=cover');
    assertTrue(/apple-mobile-web-app-capable" content="yes"/.test(HTML), 'home-screen capable');
    assertTrue(/apple-mobile-web-app-status-bar-style" content="black-translucent"/.test(HTML),
        'black-translucent status bar (art under the status bar)');
});
