// Build version — single source of truth. The service worker derives its
// cache name from it (importScripts at the top of sw.js) and the title
// screen shows it as a small "beta build <version>" line under the title.
// Bump this when the cached application shell changes; the sw cache name and
// the title text follow automatically (tests/test-sw.js pins the derivation).
var AG_VERSION = 'v44';
