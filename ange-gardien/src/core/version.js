// Build version — single source of truth. The service worker derives its
// cache name from it (importScripts at the top of sw.js) and the title
// screen shows it as a small "beta build <version>" line under the title.
// Bump this for a release or when offline clients must invalidate their cached
// shell; locally tested incremental slices can keep the same version. The sw
// cache name and title text follow automatically (tests/test-sw.js pins the derivation).
var AG_VERSION = 'v55';
