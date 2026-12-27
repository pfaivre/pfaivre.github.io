# Agent guide — Mastermind

This guide applies to the Mastermind app in this directory. See the
[repository guide](../AGENTS.md) for cross-project conventions and shared root files.

Mastermind is a French-language static PWA with two modes:

- **Solver** (`index.html`): enter guesses as four colors `A–F` followed by
  well-placed/misplaced counts (e.g. `ABCD12`). It filters the 1,296 possible codes
  and displays up to 24 candidates ranked by minimax worst-case score.
- **Game** (`game.html`): guess a random four-peg secret in 12 rows, with
  black/white feedback, persistent games, and a seven-step guided tour.

The manifest makes the installed app open `game.html` in standalone mode.

## Run locally

There is no build step and there are no package dependencies. From the repository
root, serve the site with any static HTTP server:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open:

- <http://127.0.0.1:8000/mastermind/> — solver
- <http://127.0.0.1:8000/mastermind/game.html> — regular game

Serve the repository root, not just this directory — the pages and service worker
reference `../` shared assets.

## Test

Node 26 or newer is required. No `npm install` is needed.

```bash
# From the repository root
node --test mastermind/mastermind.test.js
node --test mastermind/game.test.js
node --test mastermind/game-tour.test.js
```

Each file also works from inside `mastermind/` (`node --test mastermind.test.js`, etc.).

The suites use Node's built-in `node:test` with `node:assert/strict` (CommonJS).
Tests use `require('node:fs')`/`node:path` and `new Function(...)` to reproduce
the browser module graph without touching Node globals: the `mjsToClassic`
helper strips `import`/`export` syntax from the `.mjs` sources before they are
concatenated. Rendering is stubbed; `localStorage` is replaced with an in-memory
stub.

- `mastermind.test.js` — 27 tests: scoring, parsing, filtering, ranking, input
  editing, persistence.
- `game.test.js` — 21 tests: placement/removal, submission, feedback, win/loss,
  row mapping, persistence.
- `game-tour.test.js` — 4 tests: tour state isolation/restoration, navigation,
  demo actions, HTML/service-worker wiring checks.

## Architecture

ES modules, no bundler, framework, or runtime dependencies. Each page loads a
single module entry point; imports pull in the rest:

```text
index.html (solver):  mastermind.mjs → ../storage.mjs
                      → solver boot when #guesses exists

game.html (game):     game.mjs → ../storage.mjs, ../fx.mjs, mastermind.mjs,
                      game-tour.mjs → game boot when #board exists
```

`mastermind.mjs` is dual-purpose: it supplies `CODE_LENGTH`, `LETTERS`, colors,
`score_fast()`, and other helpers to the game, while its solver UI only boots when
`#guesses` exists. `game.mjs` similarly boots only when `#board` exists. Every boot
block is guarded by `typeof document !== 'undefined' &&
!globalThis.__MASTERMIND_NO_BOOT__` (plus the page-element check), so the modules
stay importable headless by the tests.

`game.mjs` and `game-tour.mjs` form a circular import: the game reads
`mastermind_tour_active` and calls `mastermind_tour_maybe_open()` from the tour,
while the tour reads the game state (`secret_code`, `guess_rows`, `current_guess`,
`game_phase`, `game_save_suspended`) through live bindings and replaces it through
the `set_secret_code()` / `set_guess_rows()` / `set_current_guess()` /
`set_game_phase()` / `set_game_save_suspended()` setters exported by `game.mjs`
(ES module imports are read-only, so direct assignment is impossible). Because
`game.html` loads only `game.mjs`, the tour module is fully evaluated before the
game boot block runs, and nothing in `game-tour.mjs` calls into `game.mjs` at
evaluation time — the cycle is safe.

| File | Responsibility |
| --- | --- |
| `index.html` | Solver page: keypad/results containers, shared CSS/JS loading, service-worker registration. |
| `game.html` | Regular-game board, palette, controls, guided-tour panel, script loading, service-worker registration. |
| `mastermind.mjs` | Shared constants and scoring plus solver parsing, candidate generation/filtering, minimax ranking, input model, persistence, keypad, rendering, animations. Imports `../storage.mjs`. |
| `game.mjs` | Regular-game model, win/loss logic, save validation/restoration, board/palette rendering, keyboard controls, animations. Imports `../storage.mjs`, `../fx.mjs`, `mastermind.mjs`, `game-tour.mjs`; exports the state setters the tour uses. |
| `game-tour.mjs` | Seven guided-tour steps, spotlight rendering, demo actions, temporary game-state replacement/restoration, seen-state persistence. Imports `../storage.mjs`, `mastermind.mjs`, `game.mjs`. |
| `mastermind.css` | Solver layout, guesses/solutions, keypad, mobile fixed keypad, dark/contrast behavior, focus, reduced-motion. |
| `game.css` | Guided-tour styling, physical board/peg presentation, feedback grid, palette, responsive controls, dark mode, forced-colors. |
| `sw.js` | Installable/offline service worker with versioned app shell (`mastermind-v11`) and network-first fetching. |
| `manifest.webmanifest` | PWA name, French metadata, standalone display, `game.html` start URL, icon declarations. |
| `icons/` | `mastermind.svg` (vector artwork), `icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`. |

Model/render separation: game and solver state live in module-scope vars; pure-ish
model functions are separated from DOM build/render functions. This allows Node
tests to strip the module syntax (`mjsToClassic`), concatenate sources inside
`new Function`, export internals, and stub rendering. DOM construction uses
`createElement()` and `textContent`; `innerHTML` is used only to clear containers.

## Development conventions

- **Naming/style**: English `snake_case` JS identifiers, `UPPER_SNAKE_CASE`
  constants, kebab-case HTML IDs/CSS classes, semicolons, predominantly single
  quotes. JS/CSS use four-space indentation; HTML uses two spaces. Tests use modern
  `const`/`let` and arrows.
- **Language**: UI text and accessibility labels are French; technical comments and
  identifiers are primarily English.
- **CSS order**: `../index.css` → `../components.css` → app CSS, allowing app rules
  to override shared components.
- **Persistence**: storage is optional and app-validated. Keys are
  `mastermind-solver`, `mastermind-game`, and `mastermind-game-guided-tour-seen`.
  Solver history saves completed lines only; games save on new game/submission, won
  games remain restorable, lost games are deleted. The tour suspends persistence
  and restores the real game afterward.
- **Accessibility**: pegs always carry letters, controls have ARIA labels and
  keyboard shortcuts, live regions announce changes, focus is relocated when
  controls become disabled, touch targets are generally 44px, layouts account for
  mobile safe areas.
- **Motion/contrast**: animations check reduced-motion and API support; decorative
  hover requires a fine pointer. Both stylesheets include dark-mode and
  forced-colors/high-contrast rules.

## Service worker

`sw.js` declares `var CACHE = 'mastermind-v11'`. `APP_SHELL` contains both HTML
pages, both stylesheets, all three runtime modules, the manifest, shared root
assets (`../index.css`, `../components.css`, `../fx.mjs`, `../storage.mjs`), and
all icons. Tests and `sw.js` itself are not in `APP_SHELL`.

Behavior: install uses `cache.addAll(APP_SHELL)` + `skipWaiting()`; activate deletes
only older `mastermind-` caches + `clients.claim()`; every same-origin GET is
network-first with cache fallback; offline navigations fall back to `./index.html`.

When shell membership changes, update `APP_SHELL`, bump `CACHE`, and update the
hard-coded cache assertion in `game-tour.test.js`.

## Shared root files

| Root file | Usage |
| --- | --- |
| `index.css` | Loaded by both pages and cached; theme variables, base layout, header. |
| `components.css` | Loaded by both pages and cached; buttons/sections, `.hidden`, `.sr-only`, skip links. |
| `storage.mjs` | Imported by both pages' module graphs, cached, concatenated into tests; guarded raw/JSON localStorage helpers. |
| `fx.mjs` | Imported only by `game.mjs`, cached; hover-lean and jelly-landing animation helpers. |

(The legacy root `storage.js` / `fx.js` still exist for the not-yet-converted
sibling apps; this app no longer references them.)
| `index.html` | Both app headers link back to it; root home page links to `mastermind/game.html`. |

`components.js`, `clocks.css`, and root `favicon.png` are not referenced.
