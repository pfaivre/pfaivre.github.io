/* rummikub-version.mjs — build version, single source of truth for the UI.
   Must stay in sync with the CACHE name in sw.js ('rummikub-v12' ↔ 'v12').
   Bump both for a release or when offline clients must invalidate their
   cached shell. */

export var RUMMIKUB_VERSION = 'v12';

// Numeric part of the version string, for "is this version newer?" checks.
export function version_number(version) {
    var m = /^v(\d+)$/.exec(version || '');
    return m ? parseInt(m[1], 10) : 0;
}

export function is_newer_version(current, seen) {
    return version_number(current) > version_number(seen);
}
