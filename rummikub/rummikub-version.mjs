/* rummikub-version.mjs — version comparison helpers and the last-version-seen
   persistence. The current version itself (RUMMIKUB_VERSION) is derived from
   the newest RELEASE_NOTES entry in rummikub-release-notes.mjs, which imports
   this file; the CACHE name in sw.js must stay in sync with it (a test
   polices that pair, since a classic-script service worker cannot import).
   Depends on ../storage.mjs only; DOM-free. */

import { save_raw, load_raw } from '../storage.mjs';

// Numeric part of the version string, for "is this version newer?" checks.
export function version_number(version) {
    var m = /^v(\d+)$/.exec(version || '');
    return m ? parseInt(m[1], 10) : 0;
}

export function is_newer_version(current, seen) {
    return version_number(current) > version_number(seen);
}

export var RUMMIKUB_VERSION_KEY = 'rummikub-version-seen';

// The last app version the player has seen release notes for. Stored
// separately from the game save so it survives a lost/drawn game wiping
// the game entry. Returns '' when never recorded.
export function load_last_version_seen() {
    return load_raw(RUMMIKUB_VERSION_KEY) || '';
}

export function save_last_version_seen(version) {
    save_raw(RUMMIKUB_VERSION_KEY, version);
}
