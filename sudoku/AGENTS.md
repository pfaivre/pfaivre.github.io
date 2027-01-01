# Agent guide — Sudoku

This guide applies to the Sudoku app in this directory. See the
[repository guide](../AGENTS.md) for cross-project conventions and shared root files.
Read [SPEC.md](SPEC.md) for the product specification.

Sudoku is a French-language, installable/offline-capable static PWA implementing
classic 9×9 Sudoku with three difficulty levels (easy/medium/hard). Features
include puzzle generation with unique solutions, technique-based difficulty
rating (human-style logical solver), on-demand conflict checking
(« Vérifier » button), toggleable peer and same-value highlights, undo/redo,
teachable hints (the « Indice » button explains the next logical technique,
highlights the involved cells, and points out wrong digits), a daily challenge (same grid on every device, difficulty rotating
daily, played without hints, started from the new-game modal), persistent games, keyboard/touch controls, a number pad, a
release-notes modal with an unseen-news indicator, and an 8-step interactive
guided tour.

## Run locally

There is no build step and there are no package dependencies. From the repository
root, serve the site with any static HTTP server:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/sudoku/>. Serve the repository root, not just
this directory — the app references `../` shared assets. ES modules require an
HTTP(S) origin: `file://` play is not supported.

## Test

Node 26 or newer is required. No `npm install` is needed.

```bash
# From the repository root (all sudoku suites)
node --test sudoku/*.test.js

# Or a single suite, from sudoku/
node --test sudoku-engine.test.js
```

The suites use Node's built-in `node:test` with `node:assert/strict` (CommonJS).
`sudoku-test-helpers.js` reads the `.mjs` sources directly, strips the module
syntax with the `mjsToClassic` helper, concatenates them in dependency order
(leaf modules first — their `var` bindings initialize in order), and evaluates
them in one shared function scope via `new Function` — what the browser's module
graph provides. Every top-level declaration is exposed through a getter or
setter (reassigned bindings like `grid` or `phase` read live). A `localStorage`
stub is injected for persistence tests. Test files bind `reset_engine()` /
`load_puzzle()` closures over their own module instance.

The suites, 144 tests total:

- `sudoku-engine.test.js` (59): coordinate helpers (row/col/box/peer indices),
  placement and solution validation, on-demand conflict detection, game
  lifecycle (new game, place, undo, redo, erase), game options
  (hints/highlights toggles), persistence round-trips, difficulty tiers.
- `sudoku-solver.test.js` (34): the backtracking solver (MRV heuristic),
  solution counting, candidate computation (bitmask), the human-style logical
  solver (naked/hidden singles, locked candidates, naked/hidden pairs, X-Wing),
  technique-based difficulty rating, puzzle generation (tier matching,
  uniqueness, subset property), the daily challenge (seeded determinism,
  difficulty rotation, persistence).
- `sudoku-hints.test.js` (12): teachable hints — finder explanations, walker
  solving generated puzzles with explanations only (via the canonical
  `apply_explanation`), board-provable error detection (never solution
  comparison) and a digit-free fallback, French explanation formatting.
- `sudoku-ui.test.js` (6): command-level UI handler tests, headless — the
  hint/check click handlers run without a DOM (render is a no-op) while engine
  and UI state changes are real. Covers the fallback path, technique target
  selection, no-blame duplicates, and clean/conflict check behavior.
- `sudoku-meta.test.js` (10): version/release-notes helpers (parsing,
  comparison, unseen-entry filter, seen-version persistence, RELEASE_NOTES
  format), module evaluation order (DIFFICULTIES initialized in browser
  order), sw.js CACHE sync, HTML/SW wiring.
- `sudoku-tour.test.js` (23): step definitions, state save/restore, step
  installation, navigation (next/previous), action execution, completion
  detection, first-run detection, persistence suspension during the tour.

**Test-loader constraints**: declare only one name per top-level
`var`/`let`/`const` statement (the name scraper reads the first name only), and
keep `export` prefixes in the form `mjsToClassic` strips — plain
`export var`/`export function`.

## Architecture

ES modules, no bundler. `index.html` loads the modules in document order:

```text
../storage.mjs → sudoku-version.mjs → sudoku-release-notes.mjs
              → sudoku-techniques.mjs → sudoku-board.mjs   (leaf modules)
              → sudoku-logic-solver.mjs → sudoku-engine.mjs
              → sudoku-tour.mjs → sudoku-ui.mjs (DOM boot on DOMContentLoaded)
```

Dependency direction: storage → version → release notes → leaves → solver →
engine → tour → UI boot. The leaf modules (`sudoku-techniques.mjs`,
`sudoku-board.mjs`) have no imports, so their bindings always initialize
before any consumer's module body runs — this is what lets `DIFFICULTIES`
reference the `TECHNIQUE_*` constants directly at evaluation time. The engine
and the solver no longer import each other (the former circular import is
broken by the leaf modules); a regression test still loads the modules in
browser order (engine before solver) to guard evaluation-order regressions.
The tour and UI still form a circular import (the tour imports `render_board`
from the UI; the UI imports tour controls from the tour), safe because all
cross-module access happens at call time, never at module-evaluation time —
same pattern as ataxx, mastermind, and rummikub.
The engine is headless (pure logic, no DOM); the UI module owns all DOM access
and boots on `DOMContentLoaded`, guarded by `typeof document !== 'undefined' &&
!globalThis.__SUDOKU_NO_BOOT__`.

| File | Responsibility |
| --- | --- |
| `index.html` | Game DOM, PWA metadata, ordered module scripts, SW registration. |
| `sudoku-version.mjs` | Version comparison helpers (`version_number`, `is_newer_version`) and last-version-seen persistence (`sudoku-version-seen` key). DOM-free. |
| `sudoku-release-notes.mjs` | Release notes data (`RELEASE_NOTES`, newest first), `SUDOKU_VERSION` derived from the newest entry, and the pure `filter_release_notes()`. DOM-free. |
| `sudoku-techniques.mjs` | Leaf module (no imports): the `TECHNIQUE_*` constants. Always initialized before any consumer's module body runs. |
| `sudoku-board.mjs` | Leaf module (no imports): board constants (`CELL_COUNT`, `EMPTY`) and pure geometry helpers (`row_of`/`col_of`/`box_of`, unit index lists, `peer_indices`, `is_complete`). Breaking the former engine↔solver circular import. |
| `sudoku-logic-solver.mjs` | Human-style logical solver for difficulty rating and hints. Candidate computation (9-bit masks), the canonical non-mutating `find_*` scanners (one per technique: naked/hidden singles, locked candidates, naked/hidden pairs, X-Wing — first applicable instance as an explanation object), `apply_explanation()` (the single canonical way a technique modifies board/candidates), `logical_solve()` (find-apply loop; returns a `contradiction` flag distinguishing a provable impasse from being simply stuck), `rate_difficulty()`. Imports only the leaf modules. Pure and DOM-free. |
| `sudoku-engine.mjs` | Rules, 81-element numeric board (0–9, 0 = empty), puzzle generation (diagonal-box seeding + backtracking solver + uniqueness-checked digging with technique-based rating; optional seeded PRNG for the daily challenge), pure on-demand conflict detection (`find_conflicts`), undo history and redo stack, teachable hints (`explain_hint` + `hint_text`: board-provable error detection only — duplicates, zero-candidate cells, technique-derived impasse, never solution comparison — first applicable technique with French explanation, digit-free fallback), persistence. Owns `puzzle`/`solution`/`grid`/`given`/`history`/`redo_stack`/`phase`/`selected`/`difficulty`/`daily_date`/`hints_enabled`/`highlights_enabled`/`save_suspended` + their setters. `explain_hint` is pure (no side effects): the UI derives the ghost digit and highlights from its result. Re-exports leaf and solver symbols. Pure and DOM-free. |
| `sudoku-tour.mjs` | 8-step interactive guided tour with demo puzzle, highlights, simulated actions, fake-game save/restore, first-run seen persistence. Imports game state and setters from the engine, `render_board` from the UI. |
| `sudoku-ui.mjs` | DOM rendering (board, number pad, status, message line under the board), click/keyboard input, new-game modal (difficulty, options, daily challenge button), release-notes modal (header button, focus trap, seen-version tracking), controls (joined undo/redo group, hint, check — conflicts shown on demand via « Vérifier », cleared when the grid changes; a clean check shows « Aucun conflit visible. » on the message line), guided tour wiring, boot (on `DOMContentLoaded`). Owns `cell_buttons`/`conflict_set`/`pending_announcement`/`number_buttons`/`hint_info` + setters, and `modal_last_focus` (internal to the modal focus restore). The hint ghost derives from `hint_info` (placement techniques ghost their digit in the target cell) — there is no separate engine ghost state. Exports `on_hint_click`/`on_check_click` for headless command tests. Loaded last. |
| `sudoku-test-helpers.js` | Shared test loader: `mjsToClassic`, module concatenation in dependency order, `localStorage` stub, fixtures, `reset_engine`/`load_puzzle`. Not a test file itself. |
| `sudoku.css` | Board grid, cells, number pad, status, modal, release notes, tour panel, accessibility styles, dark mode, reduced motion, forced colors. |
| `sw.js` | Versioned offline cache (`sudoku-v4`) and network-first fetch handler. |
| `manifest.webmanifest` | Standalone PWA metadata and icon declarations. |
| `SPEC.md` | Product specification: rules, generation algorithm, difficulty rating, controls, accessibility. |
| `icons/` | `sudoku.svg`, `icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`. |
| `icons/generate-icons.py` | Python/PIL script that renders the PNG icons from the SVG design. Run `python3 generate-icons.py` from `icons/` to regenerate. Requires `pillow` (`pip install pillow`). The board transform (rotate/zoom/anchor constants) and the digit positions are duplicated in `sudoku.svg` and this script — keep both in sync when changing the design. The maskable PNG is a generator-only variant: the regular composition with the board zoomed out to `MASKABLE_ZOOM` (2.25) while keeping the same top-left corner anchor, so more grid is visible with the background around it. |
| `sudoku.test.js` | 116 `node:test` cases with the inline `mjsToClassic` module loader. |
| `sudoku-tour.test.js` | 22 `node:test` cases for the guided tour (step definitions, state save/restore, navigation, persistence suspension). |

### Engine details

**Board representation**: flat 81-element array, `index = row * 9 + col`.
`EMPTY = 0`, digits 1–9. `given` is a parallel boolean array marking puzzle
clues (non-editable cells).

**Puzzle generation** (`generate_puzzle`):
1. `generate_solution()` — fill the three diagonal 3×3 boxes with shuffled
   digits, then solve the rest with backtracking (MRV heuristic).
2. `dig_and_rate()` — dig holes progressively from the solution (shuffled
   order, uniqueness-checked after each removal with `count_solutions`).
   Every 2 digs, rate the puzzle with `rate_difficulty()`. Stop as soon as
   the rating enters the target tier's technique range.
3. If no match after one solution, try up to 8 different random solutions
   and return the first match (or the closest fallback).

`generate_puzzle(diff, rng)` accepts an optional seeded PRNG (`make_rng`,
mulberry32) threaded through every shuffle, so `new_daily_game(date)` produces
the same grid on every device; `daily_difficulty(date)` rotates the tier
daily (easy → medium → hard).

**Technique-based difficulty rating** (`sudoku-logic-solver.mjs`):
A human-style solver applies logical techniques in order of increasing
complexity, using 9-bit candidate masks. The puzzle's rating is the hardest
technique needed to solve it without guessing. After a placement technique,
candidates are recomputed from scratch (discarding prior eliminations) — a
conservative trade-off that may over-rate difficulty but never under-rates.

| Level | Technique | Description |
| --- | --- | --- |
| 1 | Naked single | Cell has exactly one candidate |
| 2 | Hidden single | Digit fits in only one cell of a unit |
| 3 | Locked candidates | Pointing/claiming (box-line intersection) |
| 4 | Naked pair | Two cells in a unit share the same 2 candidates |
| 5 | Hidden pair | Two digits confined to the same 2 cells in a unit |
| 6 | X-Wing | Rectangle pattern across two rows and two columns |
| 99 | Backtracking | Logical techniques insufficient |

**Difficulty tiers** (`DIFFICULTIES`):

| Level | Technique range | Clue range | Notes |
| --- | --- | --- | --- |
| Easy | 1–2 (singles only) | 32–50 | Solvable with naked/hidden singles |
| Medium | 3–5 (up to pairs) | 24–38 | Requires locked candidates or pairs |
| Hard | 4–99 (pairs+) | 22–32 | Requires X-Wing or backtracking |

Persistence key: `sudoku-game` (JSON: puzzle, solution, grid, given, history,
redo_stack, phase, difficulty, daily_date, options). Saved on every move and
new game; won games are retained.

## Development conventions

- **ES module style**: `var`, function declarations, English `snake_case`,
  `UPPER_SNAKE_CASE` constants, four-space indentation, semicolons, single
  quotes. Tests use CommonJS with `const`/`let` and arrows.
- **Headless safety**: the engine is pure (no DOM). The UI module guards all
  DOM access with `typeof document !== 'undefined'` and boot with
  `!globalThis.__SUDOKU_NO_BOOT__`.
- **Storage**: access goes through shared no-throw helpers in
  `../storage.mjs`; saved games are strictly validated before restoration.
- **Language**: UI text and documentation are French; identifiers and most
  comments are English.
- **Accessibility**: arrow-key board navigation, digit keys 1–9 to place
  values, Backspace/Delete/0 to erase, Enter/Space to toggle selection, ARIA
  grid roles, live regions for announcements, reduced motion, forced-colors
  rules, dark mode.

## Service worker

`sw.js` uses `sudoku-v4` and precaches the game HTML/CSS/manifest, all six
runtime modules, `SPEC.md`, all icons, and shared root assets (`../index.css`,
`../components.css`, `../storage.mjs`). The test files are not precached.

Behavior: install caches each shell item independently (one failure does not
abort); every controlled same-origin GET is network-first with cache fallback;
offline navigations fall back to `./index.html`; activation deletes only older
`sudoku-` caches. `skipWaiting()` and `clients.claim()` are used. Registration
occurs from `index.html` on load, with failures caught.

## Shared root files

| Root file | Usage |
| --- | --- |
| `index.css` | Loaded by the game; shared base/layout/theme styles. |
| `components.css` | Loaded by the game; shared controls, modal, utility styles. |
| `storage.mjs` | Imported by the engine; raw/JSON localStorage helpers. |
| `index.html` | Game back-home navigation only. |

Root `components.mjs`, `clocks.css`, `fx.mjs`, and `favicon.png` are not
referenced.

## Release workflow

Sudoku releases follow the same per-version branch workflow as Ataxx (see
[ataxx/AGENTS.md](../ataxx/AGENTS.md) for the full description): the version is
the newest `RELEASE_NOTES` entry in `sudoku-release-notes.mjs` — `SUDOKU_VERSION`
derives from it — and must match the service-worker cache name in `sw.js`
(`sudoku-v4` → `sudoku-v5` → …); a test polices that pair. Each version is
prepared on a fresh branch created on top of `main` and named after the version
(e.g. `sudoku-staging-v4`), which carries the `CACHE` bump and the matching
newest release-notes entry; feature PRs merge into the version branch, and the
version-branch-to-`main` release PR compiles the final notes.
