// Adapter for the generated classic script (sprites-pixel-data.js).
// The packer (tools/px_pack.js) emits a classic script that defines globals.
// This module re-exports them for ES module consumers. Once the packer is
// updated to emit .mjs directly, this adapter can be retired.
const SPRITES_ATLAS = globalThis.SPRITES_ATLAS;
const SPRITES = globalThis.SPRITES;
export { SPRITES_ATLAS, SPRITES };
