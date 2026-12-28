# Sprite pixel ownership

Paths and commands below are relative to `ange-gardien/`. Generated files are fixed-point
outputs: change their owning generator or inputs, regenerate, and run `npm run verify`.
Do not edit generated outputs directly.

| Files | Regeneration owner | Command |
| --- | --- | --- |
| `autotile/grass-*.px` (13 primitives) | `graphics-lab/gen_grass.js` | `GRASS_EMIT=1 node graphics-lab/gen_grass.js` |
| `autotile/cut-*.px` (13 primitives) | `graphics-lab/gen_cut.js`, `lisiere` style | `CUT_EMIT=lisiere node graphics-lab/gen_cut.js` |
| `autotile/wall-*.px` (16 primitives) | `graphics-lab/gen_wall.js`, `mossy` style | `WALL_EMIT=mossy node graphics-lab/gen_wall.js` |
| `tile-grass-blob*.px`, `tile-cut-blob*.px`, `tile-wall-blob*.px` (47 of each), and `wall-down.px` | `tools/px_pack.js`, `src/core/autotile.js`, and the primitive files above | `node tools/px_pack.js` |
| `title.px` (title-screen emblem) | `graphics-lab/gen_title.js`, from the committed `font-big.px` (the carrot is drawn in the generator) | `TITLE_EMIT=1 node graphics-lab/gen_title.js` then `node tools/px_pack.js` |
| `ui-star.px`, `ui-star-off.px` (UI rating stars, 24x24 « uistar-b »), `star.px` (burst particle) | `graphics-lab/gen_star.js` (the star shape is drawn in the generator) | `UISTAR_EMIT=uistar-b node graphics-lab/gen_star.js` (rating pair) or `STAR_EMIT=star-a node graphics-lab/gen_star.js` (particle), then `node tools/px_pack.js` |
| Other top-level `*.px` files | Their individual `graphics-lab/gen_*.js` owner, or the hand-authored source when no generator exists | See the owning generator; pack with `node tools/px_pack.js` |

`npm run generate:primitives` runs the three primitive commands. `npm run generate:pixels`
runs those commands and then `tools/px_pack.js`; `npm run generate` also regenerates icons.

The `autotile/` directory contains **primitive inputs**, not outputs from `px_pack`.
`gen_grass.js` and `gen_wall.js` intentionally read committed primitives as fixed-point
inputs, and `px_pack.js` reads all three primitive sets to compose variants. Running
`node tools/px_pack.js` alone reuses the committed primitives; it does not regenerate them.

The packer writes only the 142 computed top-level files (141 tile variants plus
`wall-down.px`), `src/generated/sprites-pixel-data.js`, and the gitignored
`sprites-atlas.png` development artifact. It reads the other top-level `.px` sources
without taking ownership of them. `wall-down.px` is the computed lone-wall slab with the
grass-tone blend and rounded transparent corners defined in `tools/px_pack.js`.

The `.px` text format has no generated-file marker field, so this README is the ownership
marker for these files.
