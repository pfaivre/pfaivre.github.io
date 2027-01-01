/**
 * Sudoku — logical technique constants.
 *
 * Leaf module: no imports, so these bindings are always initialized before
 * any module that reads them at evaluation time (the difficulty tiers in
 * the engine read them when its module body runs). Both the solver and the
 * engine import from here; the engine re-exports them for consumers.
 *
 * Techniques in order of increasing complexity, following the Sudoku
 * Explainer (SE) approach:
 *   1. Naked single       — a cell has exactly one candidate
 *   2. Hidden single      — a digit fits in only one cell of a unit
 *   3. Locked candidates  — pointing / claiming (box-line intersection)
 *   4. Naked pair         — two cells in a unit share the same 2 candidates
 *   5. Hidden pair        — two digits in a unit are confined to the same 2 cells
 *   6. X-Wing             — rectangle pattern across two rows and two columns
 *   99. Backtracking      — logical techniques insufficient (very hard)
 */

export var TECHNIQUE_NONE = 0;
export var TECHNIQUE_NAKED_SINGLE = 1;
export var TECHNIQUE_HIDDEN_SINGLE = 2;
export var TECHNIQUE_LOCKED_CANDIDATES = 3;
export var TECHNIQUE_NAKED_PAIR = 4;
export var TECHNIQUE_HIDDEN_PAIR = 5;
export var TECHNIQUE_X_WING = 6;
export var TECHNIQUE_BACKTRACKING = 99;
