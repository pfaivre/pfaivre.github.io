/**
 * Rummikub service worker: makes the app installable and fully usable
 * offline. Registered from index.html with scope /rummikub/.
 *
 * Strategy: every same-origin GET goes network-first, so deploys are picked
 * up immediately (each response is also stored in the cache); when offline,
 * the cache is the fallback, and navigations fall back to the app shell.
 * Cache-first assets were the cause of stale installs: an installed app kept
 * serving the old components.css (without .sr-only, so sr-only divs like
 * kbd-help became visible). The cache is versioned: bump CACHE when APP_SHELL
 * changes and old caches are dropped on activate.
 */

var CACHE = 'rummikub-v13';

var APP_SHELL = [
    './',
    './index.html',
    './rummikub.css',
    './rummikub-version.mjs',
    './rummikub-release-notes.mjs',
    './rummikub-rules.mjs',
    './rummikub-engine.mjs',
    './rummikub-remeld.mjs',
    './rummikub-hint.mjs',
    './rummikub-ai.mjs',
    './rummikub-anim.mjs',
    './rummikub-input.mjs',
    './rummikub-modal.mjs',
    './rummikub-board-tour.mjs',
    './rummikub-auto.mjs',
    './rummikub-dump.mjs',
    './rummikub-ui.mjs',
    './manifest.webmanifest',
    '../index.css',
    '../components.css',
    '../storage.mjs',
    './icons/rummikub.svg',
    './icons/icon-180.png',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png'
];

self.addEventListener('install', function(e) {
    e.waitUntil(
        caches.open(CACHE)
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
                    // apps (ataxx, mastermind): drop only this app's own
                    // previous cache versions, never another app's cache
                    if (key !== CACHE && key.indexOf('rummikub-') === 0) {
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
