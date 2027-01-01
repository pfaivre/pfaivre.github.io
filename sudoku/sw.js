/**
 * Sudoku service worker: makes the app installable and fully usable
 * offline. Registered from index.html with scope /sudoku/.
 *
 * Strategy: every same-origin GET goes network-first, so deploys are picked
 * up immediately (each response is also stored in the cache); when offline,
 * the cache is the fallback, and navigations fall back to the app shell.
 * The cache is versioned: bump CACHE when APP_SHELL changes and old caches
 * are dropped on activate.
 */

var CACHE = 'sudoku-v4';

var APP_SHELL = [
    './',
    './index.html',
    './sudoku.css',
    './sudoku-version.mjs',
    './sudoku-release-notes.mjs',
    './sudoku-techniques.mjs',
    './sudoku-board.mjs',
    './sudoku-engine.mjs',
    './sudoku-logic-solver.mjs',
    './sudoku-tour.mjs',
    './sudoku-ui.mjs',
    './manifest.webmanifest',
    './SPEC.md',
    '../index.css',
    '../components.css',
    '../storage.mjs',
    './icons/sudoku.svg',
    './icons/icon-180.png',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png'
];

self.addEventListener('install', function(e) {
    e.waitUntil(
        caches.open(CACHE)
            .then(function(cache) {
                // cache each shell file individually: one missing or failed
                // asset must not abort the whole installation
                return Promise.all(APP_SHELL.map(function(url) {
                    return cache.add(url).catch(function(err) {
                        console.warn('sw: could not cache', url, err);
                    });
                }));
            })
            .then(function() { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function(e) {
    e.waitUntil(
        caches.keys()
            .then(function(keys) {
                return Promise.all(keys.map(function(key) {
                    // CacheStorage is per-origin and shared with the sibling
                    // apps (ataxx, mastermind, rummikub): drop only this app's own
                    // previous cache versions, never another app's cache
                    if (key !== CACHE && key.indexOf('sudoku-') === 0) {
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
                caches.open(CACHE).then(function(cache) { cache.put(e.request, copy); });
            }
            return resp;
        }).catch(function() {
            return caches.match(e.request).then(function(hit) {
                if (hit) {
                    return hit;
                }
                if (e.request.mode === 'navigate') {
                    // the shell entry may have failed to cache at install
                    // (each asset is cached individually): never respondWith(undefined)
                    return caches.match('./index.html').then(function(shell) {
                        return shell || Response.error();
                    });
                }
                return Response.error();
            });
        })
    );
});
