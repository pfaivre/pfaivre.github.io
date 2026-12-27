// components.mjs — shared behaviors for all pages, loaded as a module.
// Currently: a lightbox for article images. An <a class="img-zoom"
// href="full.png"> wrapping an <img> opens the image full-size in an
// overlay on click (Esc or click closes it); without JS the link still
// works and opens the raw image in a new tab.
//
// Side-effect module: no exports. Guards on `typeof document` so it stays
// loadable headless by the tests.

if (typeof document !== 'undefined') {

    function onReady(fn) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', fn);
        } else {
            fn();
        }
    }

    onReady(function() {
        var overlay = document.createElement('div');
        overlay.className = 'lightbox';
        overlay.setAttribute('hidden', '');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Image affichée en plein écran');
        overlay.tabIndex = -1;
        var full = document.createElement('img');
        overlay.appendChild(full);
        document.body.appendChild(overlay);

        var lastFocus = null;

        function open(src, alt) {
            lastFocus = document.activeElement;
            full.src = src;
            full.alt = alt || '';
            overlay.removeAttribute('hidden');
            document.body.style.overflow = 'hidden'; // lock page scroll
            overlay.focus();
        }

        function close() {
            if (overlay.hasAttribute('hidden')) {
                return;
            }
            overlay.setAttribute('hidden', '');
            full.removeAttribute('src');
            document.body.style.overflow = '';
            if (lastFocus && lastFocus.focus) {
                lastFocus.focus();
            }
        }

        document.addEventListener('click', function(e) {
            var a = e.target && e.target.closest ? e.target.closest('a.img-zoom') : null;
            if (a) {
                e.preventDefault();
                var img = a.querySelector('img');
                open(a.getAttribute('href'), img ? img.alt : '');
                return;
            }
            if (!overlay.hasAttribute('hidden') &&
                (e.target === overlay || e.target === full)) {
                close();
            }
        });

        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') {
                close();
            }
        });

        /* ---------- heading anchor links ----------
           Every h1..h6 gets a "#" link at its right edge (visible on hover /
           focus). Clicking copies the full section URL; the default #hash
           navigation still runs, so the address bar updates as well. */
        function slugify(text) {
            var base = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '') // strip accents
                .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
            if (!base) {
                base = 'section';
            }
            var id = base;
            var n = 2;
            while (usedIds[id]) {
                id = base + '-' + n;
                n++;
            }
            usedIds[id] = true;
            return id;
        }

        function fallbackCopy(text) {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            var ok = false;
            try {
                ok = document.execCommand('copy');
            } catch (err) {
                ok = false;
            }
            document.body.removeChild(ta);
            return ok;
        }

        function copyText(text, cb) {
            if (typeof navigator !== 'undefined' && navigator.clipboard &&
                navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(
                    function() { cb(true); },
                    function() { cb(fallbackCopy(text)); }
                );
            } else {
                cb(fallbackCopy(text));
            }
        }

        var usedIds = {};
        var headings = document.querySelectorAll('h1, h2, h3, h4, h5, h6');
        Array.prototype.forEach.call(headings, function(h) {
            if (!h.id) {
                h.id = slugify(h.textContent);
            }
            var a = document.createElement('a');
            a.className = 'heading-anchor';
            a.href = '#' + h.id;
            a.title = 'Copier le lien vers cette section';
            // link icon (feather "link"), stroke inherits the anchor color
            a.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
                'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>' +
                '<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
            a.setAttribute('aria-label',
                'Copier le lien vers « ' + h.textContent.trim() + ' »');
            a.addEventListener('click', function(e) {
                e.preventDefault(); // copy the link only, don't move the page
                var url = location.href.split('#')[0] + '#' + h.id;
                copyText(url, function(ok) {
                    if (ok) {
                        a.classList.add('copied');
                        a.title = 'Lien copié !';
                        setTimeout(function() {
                            a.classList.remove('copied');
                            a.title = 'Copier le lien vers cette section';
                        }, 1500);
                    }
                });
            });
            h.appendChild(a);
        });

        /* ---------- table of contents ----------
           Every .toc ul (the side nav on desktop, the <details> on mobile)
           gets links to the article's h2/h3 (h3 nested under the previous
           h2). The ids were assigned just above, so the links always match.
           A scroll-spy marks the section currently in view with aria-current. */
        var toc_lists = document.querySelectorAll('.toc ul');
        if (toc_lists.length > 0 && !toc_lists[0].hasChildNodes()) {
            var toc_links = {}; // heading id -> [anchor elements]
            Array.prototype.forEach.call(headings, function(h) {
                if (h.tagName !== 'H2' && h.tagName !== 'H3') {
                    return;
                }
                var is_sub = h.tagName === 'H3';
                Array.prototype.forEach.call(toc_lists, function(list) {
                    var li = document.createElement('li');
                    if (is_sub) {
                        li.className = 'toc-sub';
                    }
                    var a = document.createElement('a');
                    a.href = '#' + h.id;
                    a.textContent = h.textContent.trim();
                    (toc_links[h.id] = toc_links[h.id] || []).push(a);
                    li.appendChild(a);
                    list.appendChild(li);
                });
            });
            // picking a section in the mobile <details> TOC closes it —
            // but only when the click actually hit a link, not the padding
            // between links
            Array.prototype.forEach.call(toc_lists, function(list) {
                list.addEventListener('click', function(e) {
                    var a = e.target && e.target.closest ? e.target.closest('a') : null;
                    if (!a) {
                        return;
                    }
                    var d = list.closest ? list.closest('details') : null;
                    if (d) {
                        d.removeAttribute('open');
                    }
                });
            });
            if ('IntersectionObserver' in window && Object.keys(toc_links).length > 0) {
                var current_id = null;
                var spy = new IntersectionObserver(function(entries) {
                    entries.forEach(function(en) {
                        if (!en.isIntersecting || !toc_links[en.target.id] ||
                            current_id === en.target.id) {
                            return;
                        }
                        if (current_id) {
                            Array.prototype.forEach.call(toc_links[current_id], function(a) {
                                a.removeAttribute('aria-current');
                            });
                        }
                        current_id = en.target.id;
                        Array.prototype.forEach.call(toc_links[current_id], function(a) {
                            a.setAttribute('aria-current', 'true');
                        });
                    });
                }, { rootMargin: '-72px 0px -70% 0px' });
                Array.prototype.forEach.call(headings, function(h) {
                    if (toc_links[h.id]) {
                        spy.observe(h);
                    }
                });
            }
        }

        /* ---------- copy button on code blocks ----------
           Every .article pre gets a copy icon at its top-right corner
           (revealed on hover/focus); clicking copies the block's text.
           The copy reads code.textContent (falling back to pre.textContent),
           so a data-prompt character rendered via CSS ::before (see
           components.css) is never included in the copied text. */
        var pres = document.querySelectorAll('.article pre');
        Array.prototype.forEach.call(pres, function(pre) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'copy-code';
            btn.title = 'Copier le code';
            btn.setAttribute('aria-label', 'Copier le contenu du bloc de code');
            // copy icon (feather "copy"), stroke inherits the button color
            btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
                'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>' +
                '<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 0-2 2v1"/></svg>';
            btn.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                var code = pre.querySelector('code');
                copyText(code ? code.textContent : pre.textContent, function(ok) {
                    if (ok) {
                        btn.classList.add('copied');
                        btn.title = 'Code copié !';
                        setTimeout(function() {
                            btn.classList.remove('copied');
                            btn.title = 'Copier le contenu du bloc de code';
                        }, 1500);
                    }
                });
            });
            pre.appendChild(btn);
        });
    });
}
