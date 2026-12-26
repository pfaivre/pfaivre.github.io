// Build version — single source of truth for ES module consumers.
// The service worker loads src/core/version.js via importScripts (which
// cannot parse ES module syntax), so that file mirrors this value.
// tests/test-sw.js pins both files to the same version string.
// Bump this for a release or when offline clients must invalidate their
// cached shell; locally tested incremental slices can keep the same version.
export const AG_VERSION = 'v55';
export default AG_VERSION;
