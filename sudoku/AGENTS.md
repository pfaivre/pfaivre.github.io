# Agent guide — Sudoku

This guide applies to the Sudoku app in this directory. See the
[repository guide](../AGENTS.md) for cross-project conventions and shared root files.

Sudoku is a French-language, installable/offline-capable static PWA implementing
classic 9×9 Sudoku with three difficulty levels (easy/medium/hard). Features
include puzzle generation with unique solutions, conflict detection, undo,
hints, persistent games, keyboard/touch controls, and a number pad with
remaining-count tracking.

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
# From the repository root
node --test sudoku/sudoku.test.js

# Or from sudoku/
node --test sudoku.test.js
```

The suite uses Node's built-in `node:test` with `node:assert/strict` (CommonJS).
The test file reads the `.mjs` sources directly, strips the module syntax with
the `mjsToClassic` helper, concatenates them in dependency order, and evaluates
them in one shared function scope via `new Function` — what the browser's module
graph provides. Every top-level declaration is exported through a getter or
setter (reassigned bindings like `grid` or `phase` read live). A `localStorage`
stub is injected for persistence tests.

The 63 tests cover: coordinate helpers (row/col/box/peer indices), placement
validation, solution validation, conflict detection, the backtracking solver
(MRV heuristic), solution counting, puzzle generation (clue counts, uniqueness,
subset property), game lifecycle (new game, place, undo, erase, hint), and
persistence round-trips.

**Test-loader constraints**: declare only one name per top-level
`var`/`let`/`const` statement (the name scraper reads the first name only), and
keep `export` prefixes in the form `mjsToClassic` strips — plain
`export var`/`export function`.

## Architecture

ES modules, no bundler. `index.html` loads the modules in document order:

```text
../storage.mjs → sudoku-engine.mjs → sudoku-ui.mjs (DOM boot on DOMContentLoaded)
```

Dependency direction: storage → pure engine → UI boot. The engine is headless
(pure logic, no DOM); the UI module owns all DOM access and boots on
`DOMContentLoaded`, guarded by `typeof document !== 'undefined' &&
!globalThis.__SUDOKU_NO_BOOT__`.

| File | Responsibility |
| --- | --- |
| `index.html` | Game DOM, PWA metadata, ordered module scripts, SW registration. |
| `sudoku-engine.mjs` | Rules, 81-element numeric board (0–9, 0 = empty), puzzle generation (diagonal-box seeding + backtracking solver + uniqueness-checked digging), conflict detection, undo history, persistence. Owns `puzzle`/`solution`/`grid`/`given`/`history`/`phase`/`selected`/`difficulty`/`save_suspended`/`game_counter` + their setters. Pure and DOM-free. |
| `sudoku-ui.mjs` | DOM rendering (board, number pad, status), click/keyboard input, new-game modal, controls, boot (on `DOMContentLoaded`). Owns `cell_buttons`/`conflict_set`/`pending_announcement`/`number_buttons` + setters. Loaded last. |
| `sudoku.css` | Board grid, cells, number pad, status, modal, accessibility styles, dark mode, reduced motion, forced colors. |
| `sw.js` | Versioned offline cache (`sudoku-v1`) and network-first fetch handler. |
| `manifest.webmanifest` | Standalone PWA metadata and icon declarations. |
| `icons/` | `sudoku.svg`, `icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`. |
| `icons/generate-icons.py` | Python/PIL script that renders the PNG icons from the SVG design. Run `python3 generate-icons.py` from `icons/` to regenerate. Requires `pillow` (`pip install pillow`). |
| `sudoku.test.js` | 63 `node:test` cases with the inline `mjsToClassic` module loader. |

### Engine details

**Board representation**: flat 81-element array, `index = row * 9 + col`.
`EMPTY = 0`, digits 1–9. `given` is a parallel boolean array marking puzzle
clues (non-editable cells).

**Puzzle generation** (`generate_puzzle`):
1. `generate_solution()` — fill the three diagonal 3×3 boxes with shuffled
   digits, then solve the rest with backtracking (MRV heuristic).
2. Dig holes: shuffle all 81 indices, try removing each cell one at a time.
   After each removal, `count_solutions(puz, 2)` verifies the puzzle still has
   a unique solution; if not, the cell is restored. Stop at the target clue
   count for the difficulty (easy=40, medium=32, hard=26).

**Solver** (`solve_in_place`): backtracking with MRV (minimum remaining
values) heuristic — at each step, pick the empty cell with the fewest valid
candidates. `has_no_initial_conflicts()` pre-checks the board for pre-existing
duplicates before searching, preventing infinite search on contradictory input.

**Difficulty levels** (`DIFFICULTIES`):

| Level | Clues | Notes |
| --- | --- | --- |
| Easy | 40 | More given cells, simpler deduction |
| Medium | 32 | Default |
| Hard | 26 | Fewest clues, hardest deduction |

Persistence key: `sudoku-game` (JSON: puzzle, solution, grid, given, history,
phase, difficulty). Saved on every move and new game; won games are retained.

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
  values, Backspace/Delete/0 to erase, Enter/Space to select, ARIA grid roles,
  live regions for announcements, reduced motion, forced-colors rules, dark
  mode.

## Service worker

`sw.js` uses `sudoku-v1` and precaches the game HTML/CSS/manifest, both runtime
modules, all icons, and shared root assets (`../index.css`, `../components.css`,
`../storage.mjs`). The test file is not precached.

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
the service-worker cache name in `sw.js` (`sudoku-v1` → `sudoku-v2` → …).
Feature PRs do not touch `sw.js`'s `CACHE`; the bump happens in the
version-branch-to-`main` release PR.
