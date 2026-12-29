// Build version — single source of truth. Imported by the app modules
// and the module service worker (sw.mjs). The sw cache name and title
// screen version text derive from this string.
// Bump for a release or when offline clients must invalidate their
// cached shell; locally tested incremental slices can keep the same version.
export const AG_VERSION = 'v59';
export default AG_VERSION;
