
// Page-shell guarantees for the game page (ange-gardien.css + index.html):
// full-bleed canvas, no page scroll/rubber-band, no long-press selection or
// iOS callout, and the installed-app root sizing that works around the iOS
// portrait-launch band. These are CSS/HTML contracts, so they are pinned by
// reading the sources rather than by executing them.
//
// The CSS is parsed into rules (order-independent — reformatting or reordering
// rules must not break these pins or make them pin the wrong rule; found in
// review), instead of first-indexOf text matching.

function strip_comments(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Parse CSS into a flat list of { prelude, body, media } rules. `media` is the
// enclosing @media prelude ('' for top-level rules). Brace-matched, so rules
// inside media blocks are found whatever their order.
function parse_rules(css) {
    const rules = [];
    const stack = [];
    let segStart = 0;
    for (let i = 0; i < css.length; i++) {
        const ch = css[i];
        if (ch === '{') {
            const prelude = css.slice(segStart, i).trim();
            stack.push({ prelude: prelude, isMedia: prelude.charAt(0) === '@', bodyStart: i + 1 });
            segStart = i + 1;
        } else if (ch === '}') {
            const frame = stack.pop();
            if (!frame) { continue; }
            if (!frame.isMedia) {
                const parent = stack.length ? stack[stack.length - 1] : null;
                rules.push({ prelude: frame.prelude, body: css.slice(frame.bodyStart, i),
                    media: parent && parent.isMedia ? parent.prelude : '' });
            }
            segStart = i + 1;
        } else if (ch === ';' && stack.length === 0) {
            segStart = i + 1;   // top-level statement without a block
        }
    }
    return rules;
}

const CSS = strip_comments(read_src('ange-gardien.css'));
const HTML = read_src('index.html');
const RULES = parse_rules(CSS);

// All rule bodies whose prelude matches `preludeRe` (and optionally whose
// enclosing media matches `mediaRe`), joined — order-independent.
function bodies(preludeRe, mediaRe) {
    return RULES.filter(function(r) {
        return preludeRe.test(r.prelude) && (!mediaRe || mediaRe.test(r.media));
    }).map(function(r) { return r.body; }).join('\n');
}

test('shell: long-press cannot select the game page or raise the iOS callout', () => {
    const body = bodies(/^body\.game-page\s*,\s*body\.game-page\s*\*$/);
    assertTrue(body.length > 0, 'page-wide no-select rule exists (body.game-page and descendants)');
    assertTrue(/-webkit-user-select:\s*none/.test(body), 'webkit user-select none');
    assertTrue(/(^|;)\s*user-select:\s*none/.test(body), 'standard user-select none');
    assertTrue(/-webkit-touch-callout:\s*none/.test(body), 'no iOS long-press callout menu');
});

test('shell: the canvas keeps touch-action none and is never selectable', () => {
    const body = bodies(/^#board-canvas$/);
    assertTrue(body.length > 0, '#board-canvas rule exists');
    assertTrue(/touch-action:\s*none/.test(body), 'touch-action none (gestures reach the game)');
    assertTrue(/user-select:\s*none/.test(body), 'user-select none on the canvas itself');
    assertTrue(/-webkit-touch-callout:\s*none/.test(body), 'no callout on the canvas');
});

test('shell: small screens lock the page against scroll and rubber-band drag', () => {
    const mediaRe = /max-width:\s*480px/;
    const body = bodies(/./, mediaRe);   // every rule inside the small-screen media block
    assertTrue(body.length > 0, 'small-screen media block exists');
    assertTrue(RULES.some(function(r) { return mediaRe.test(r.media) && /html\.game-page/.test(r.prelude); }),
        'the root element is locked too');
    assertTrue(/overflow:\s*hidden/.test(body), 'no document scroll');
    assertTrue(/overscroll-behavior:\s*none/.test(body), 'no rubber-band overscroll');
    assertTrue(/padding:\s*0/.test(body), 'full-bleed: no safe-area padding in the CSS');
});

test('shell: the installed app sizes the root with vh, never dvh', () => {
    const mediaRe = /display-mode:\s*standalone/;
    const body = bodies(/./, mediaRe);
    assertTrue(body.length > 0, 'standalone media block exists');
    // iOS can report display-mode: fullscreen for a Home-Screen app, so both
    // modes must be matched by the same block.
    assertTrue(RULES.some(function(r) {
        return mediaRe.test(r.media) && /display-mode:\s*fullscreen/.test(r.media);
    }), 'both standalone and fullscreen display modes are matched');
    assertTrue(/height:\s*100vh/.test(body), 'root sized 100vh (iOS portrait-launch band workaround)');
    assertTrue(/--ag-vh:\s*100vh/.test(body), 'app-shell height unit switches to vh');
    assertTrue(!/--ag-vh:\s*100dvh/.test(body), 'the height unit is not dvh inside the standalone block');
    // Browser tabs keep dvh (top-level body.game-page rule, no media).
    const base = bodies(/^body\.game-page$/, /^$/);
    assertTrue(/--ag-vh:\s*100dvh/.test(base), 'browser tabs keep dvh');
});

test('shell: index.html keeps the iOS full-screen setup and the root class', () => {
    assertTrue(/<html[^>]*class="game-page"/.test(HTML), 'html carries the game-page class');
    assertTrue(/name="viewport"[^>]*viewport-fit=cover/.test(HTML), 'viewport-fit=cover');
    assertTrue(/apple-mobile-web-app-capable" content="yes"/.test(HTML), 'home-screen capable');
    assertTrue(/apple-mobile-web-app-status-bar-style" content="black-translucent"/.test(HTML),
        'black-translucent status bar (art under the status bar)');
});
