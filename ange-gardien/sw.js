/**
 * Ange gardien service worker: makes the app installable and fully usable
 * offline. Registered from index.html with scope /ange-gardien/.
 *
 * Strategy: every same-origin GET goes network-first (each response is also
 * stored in the cache), so a deploy is picked up as soon as the browser's
 * HTTP cache revalidates; when offline, the cache is the fallback, and
 * navigations fall back to the app shell.
 * The cache is versioned: bump CACHE when APP_SHELL changes and old caches
 * are dropped on activate.
 *
 * The shell installs atomically (cache.addAll): if any file is missing the
 * install fails and is retried on the next load, rather than activating a
 * half-usable offline app. Offline lookups match inside this app's cache
 * only — CacheStorage is per-origin and shared with the sibling apps.
 *
 * Dev-only pages (debug*.html, test-*.html) and build tools (tools/,
 * graphics-lab/, sprites-pixel/) are deliberately excluded from APP_SHELL —
 * they are not needed to play and would bloat the cache.
 */

var CACHE = 'ange-gardien-v3';

var APP_SHELL = [
    './',
    './index.html',
    './ange-gardien.css',
    './manifest.webmanifest',
    './sprites-pixel-data.js',
    './ange-gardien-anims.js',
    './ange-gardien-engine.js',
    './ange-gardien-autotile.js',
    './ange-gardien-gen.js',
    './ange-gardien-save.js',
    './ange-gardien-render.js',
    './ange-gardien-render-toudou.js',
    './ange-gardien-render-butterfly.js',
    './ange-gardien-render-particles.js',
    './ange-gardien-render-text.js',
    './ange-gardien-render-ui.js',
    './ange-gardien-render-grass.js',
    './ange-gardien-render-bg.js',
    './ange-gardien-render-board.js',
    './ange-gardien-render-fx.js',
    './ange-gardien-audio.js',
    './ange-gardien-ui.js',
    '../index.css',
    '../components.css',
    '../storage.js',
    '../images/favicon.png',
    './icons/icon-180.png',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png'
];

self.addEventListener('install', function(e) {
    e.waitUntil(
        caches.open(CACHE)
            // atomic: one missing file fails the whole install (retried on the
            // next load) instead of activating an incomplete offline shell
            .then(function(cache) { return cache.addAll(APP_SHELL); })
            .then(function() { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function(e) {
    e.waitUntil(
        caches.keys()
            .then(function(keys) {
                return Promise.all(keys.map(function(key) {
                    // CacheStorage is per-origin and shared with the sibling
                    // apps (mastermind, rummikub, ataxx): drop only this app's
                    // own previous cache versions, never another app's cache
                    if (key !== CACHE && key.indexOf('ange-gardien-') === 0) {
                        return caches.delete(key);
                    }
                }));
            })
            .then(function() { return self.clients.claim(); })
    );
});

self.addEventListener('fetch', function(e) {
    if (e.request.method !== 'GET') {
        return;
    }
    if (new URL(e.request.url).origin !== self.location.origin) {
        return;
    }
    // network-first for everything (pages and assets alike): the cache is
    // only the offline fallback, so installed apps never serve stale CSS/JS
    e.respondWith(
        fetch(e.request).then(function(resp) {
            if (resp.ok) {
                var copy = resp.clone();
                // Await the cache write inside the respondWith chain: the
                // worker stays alive until the write settles, and a write
                // failure (quota, Vary: *) is logged but must not discard the
                // valid network response or trigger the offline fallback.
                return caches.open(CACHE).then(function(cache) {
                    return cache.put(e.request, copy);
                }).catch(function(err) {
                    console.warn('sw: could not cache', e.request.url, err);
                }).then(function() { return resp; });
            }
            return resp;
        }).catch(function() {
            // Offline fallback: match inside THIS app's cache only — a global
            // caches.match() searches every origin cache and could serve a
            // sibling app's stale copy of a shared file (../index.css,
            // ../storage.js, ...).
            return caches.open(CACHE).then(function(cache) {
                return cache.match(e.request).then(function(hit) {
                    if (hit) {
                        return hit;
                    }
                    if (e.request.mode === 'navigate') {
                        // navigation fallback: the cached app shell (guaranteed
                        // present by the atomic install; never respondWith(undefined))
                        return cache.match('./index.html').then(function(shell) {
                            return shell || Response.error();
                        });
                    }
                    return Response.error();
                });
            });
        })
    );
});
