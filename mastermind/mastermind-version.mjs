import { save_raw, load_raw } from '../storage.mjs';

export function version_number(version) {
    var match = /^v(\d+)$/.exec(version || '');
    return match ? parseInt(match[1], 10) : 0;
}

export function is_newer_version(current, seen) {
    return version_number(current) > version_number(seen);
}

export var MASTERMIND_VERSION_KEY = 'mastermind-version-seen';

export function load_last_version_seen() {
    return load_raw(MASTERMIND_VERSION_KEY) || '';
}

export function save_last_version_seen(version) {
    save_raw(MASTERMIND_VERSION_KEY, version);
}
