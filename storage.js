/* storage.js — shared localStorage skeleton for the game apps (ataxx,
   mastermind, rummikub). Each app keeps its own validator and its own key;
   this owns the optional-storage guard, the try/catch around every access,
   and the "restore or return false/null" shape, so storage being missing,
   blocked, full, or holding corrupt data never throws — the app just plays
   on without persistence.

   Raw helpers save/load plain text (the solver keeps its tries as text);
   the JSON helpers are built on them. Loaded before each app's engine
   script, so all run in one shared global scope like every page script. */

// Probe storage without throwing: in some contexts (all cookies/site-data
// blocked, sandboxed opaque-origin iframe) even reading `localStorage`
// throws a SecurityError, so the probe itself must be guarded.
function storage_available() {
    try {
        return typeof localStorage !== 'undefined' && !!localStorage;
    } catch (e) {
        return false;
    }
}

// Set a raw string under key. No-ops when storage is missing; swallows
// quota/security errors so play continues without persistence.
function save_raw(key, text) {
    if (!storage_available()) {
        return;
    }
    try {
        localStorage.setItem(key, text);
    } catch (e) {
        // storage full or blocked: play on without persistence
    }
}

// Remove a key (e.g. to drop a save after a lost game). No-ops when
// storage is missing; swallows errors.
function remove_raw(key) {
    if (!storage_available()) {
        return;
    }
    try {
        localStorage.removeItem(key);
    } catch (e) {
        // ignore
    }
}

// Read a raw string under key; returns the string, or null when absent,
// unreadable, or storage is missing.
function load_raw(key) {
    if (!storage_available()) {
        return null;
    }
    var raw = null;
    try {
        raw = localStorage.getItem(key);
    } catch (e) {
        return null;
    }
    return raw; // null when absent
}

// Save a JSON-serializable value under key.
function save_json(key, value) {
    save_raw(key, JSON.stringify(value));
}

// Load and JSON.parse the value under key; returns the parsed value, or
// null when absent, unparseable, or storage is missing. The caller validates.
function load_json(key) {
    var raw = load_raw(key);
    if (!raw) {
        return null;
    }
    try {
        return JSON.parse(raw);
    } catch (e) {
        return null;
    }
}
