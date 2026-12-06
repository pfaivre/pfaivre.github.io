/**
 * Rummikub service worker: makes the app installable and fully usable
 * offline. Registered from index.html with scope /rummikub/.
 *
 * Strategy: navigations (HTML pages) go network-first so deploys are picked
 * up immediately, falling back to the cache when offline; every other
 * same-origin GET (CSS, JS, images, the manifest) is cache-first and the
 * response is stored for next time. The cache is versioned: bump CACHE when
 * the app shell changes and old caches are dropped on activate.
 */

var CACHE = 'rummikub-v1';

var APP_SHELL = [
    './',
    './index.html',
    './rummikub.css',
    './rummikub-rules.js',
    './rummikub-engine.js',
    './rummikub-hint.js',
    './rummikub-anim.js',
    './rummikub-input.js',
    './rummikub-modal.js',
    './rummikub-auto.js',
    './rummikub-ui.js',
    './manifest.webmanifest',
    '../index.css',
    '../components.css',
    '../images/rummikub.svg',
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
                    if (key !== CACHE) {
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
    if (e.request.mode === 'navigate') {
        e.respondWith(
            fetch(e.request).then(function(resp) {
                var copy = resp.clone();
                caches.open(CACHE).then(function(cache) { cache.put(e.request, copy); });
                return resp;
            }).catch(function() {
                return caches.match(e.request).then(function(hit) {
                    return hit || caches.match('./index.html');
                });
            })
        );
        return;
    }
    e.respondWith(
        caches.match(e.request).then(function(hit) {
            if (hit) {
                return hit;
            }
            return fetch(e.request).then(function(resp) {
                if (resp.ok) {
                    var copy = resp.clone();
                    caches.open(CACHE).then(function(cache) { cache.put(e.request, copy); });
                }
                return resp;
            });
        })
    );
});
