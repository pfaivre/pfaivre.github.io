
// Module service worker (registered with { type: 'module' } in index.html).
// Requires Chrome 91+, Firefox 114+, Safari 16.4+.
// The build version is imported from the single source of truth.
import { AG_VERSION } from './src/core/version.mjs';

const CACHE = 'ange-gardien-' + AG_VERSION;

const APP_SHELL = [
    './',
    './index.html',
    './ange-gardien.css',
    './manifest.webmanifest',
    './src/core/version.mjs',
    './src/core/levels.mjs',
    './src/core/release-notes.mjs',
    './src/core/storage.mjs',
    './src/generated/sprites-pixel-data.mjs',
    './src/generated/font-metrics-data.mjs',
    './src/render/animations.mjs',
    './src/core/engine.mjs',
    './src/core/run-loop.mjs',
    './src/core/autotile.mjs',
    './src/core/map-generator.mjs',
    './src/ui/guide.mjs',
    './src/core/save.mjs',
    './src/ui/layout.mjs',
    './src/ui/intro-layout.mjs',
    './src/ui/gestures.mjs',
    './src/render/themes.mjs',
    './src/render/clip-state.mjs',
    './src/render/renderer.mjs',
    './src/render/camera.mjs',
    './src/render/sprites.mjs',
    './src/ui/frame.mjs',
    './src/render/toudou.mjs',
    './src/render/butterfly.mjs',
    './src/render/particles.mjs',
    './src/render/text.mjs',
    './src/render/seasonal-button-cache.mjs',
    './src/render/ui.mjs',
    './src/render/grass.mjs',
    './src/render/background.mjs',
    './src/render/board.mjs',
    './src/render/effects.mjs',
    './src/render/transition.mjs',
    './src/audio/score-data.mjs',
    './src/audio/score.mjs',
    './src/audio/engine.mjs',
    './src/ui/input.mjs',
    './src/ui/keyboard.mjs',
    './src/ui/pointer.mjs',
    './src/ui/widgets.mjs',
    './src/ui/widget-flow.mjs',
    './src/ui/accessibility.mjs',
    './src/ui/menu-screens.mjs',
    './src/ui/overlay-screens.mjs',
    './src/ui/game-screen.mjs',
    './src/ui/guide-flow.mjs',
    './src/ui/modal-flow.mjs',
    './src/ui/navigation.mjs',
    './src/ui/attempt-flow.mjs',
    './src/ui/game-actions.mjs',
    './src/ui/frame-flow.mjs',
    './src/ui/menu-actions.mjs',
    './src/ui/debug-flow.mjs',
    './src/ui/app.mjs',
    '../index.css',
    '../components.css',
    '../favicon.png',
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
