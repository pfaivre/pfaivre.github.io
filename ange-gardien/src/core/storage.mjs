// localStorage helpers for ange-gardien — re-exports the shared root
// storage.mjs (used by ataxx, mastermind, rummikub). The guards ensure
// storage being missing, blocked, full, or holding corrupt data never
// throws — the app just plays on without persistence.
export {
    storage_available,
    save_raw,
    remove_raw,
    load_raw,
    save_json,
    load_json,
} from '../../../storage.mjs';
