// Adapter for the shared root storage.js classic script.
// storage.js is shared by multiple apps (ataxx, mastermind, rummikub) and
// must remain a classic script loaded before the module graph. This module
// re-exports its globals for ES module consumers within ange-gardien.
// In the browser, classic scripts execute before deferred module scripts.
// In Node tests, vm.runInThisContext loads classic scripts before import().
const _g = typeof globalThis !== 'undefined' ? globalThis : window;

export const storage_available = _g.storage_available;
export const save_raw = _g.save_raw;
export const remove_raw = _g.remove_raw;
export const load_raw = _g.load_raw;
export const save_json = _g.save_json;
export const load_json = _g.load_json;
