// Build version — loaded by the service worker via importScripts (which
// cannot parse ES module syntax). The single source of truth for module
// consumers is src/core/version.mjs; this file mirrors it.
// tests/test-sw.js pins both files to the same version string.
// Bump the version in version.mjs for a release or when offline clients must
// invalidate their cached shell; locally tested incremental slices can keep
// the same version. The sw cache name and title text follow automatically.
var AG_VERSION = 'v55';
