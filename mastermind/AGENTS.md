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
node --test mastermind/sw.test.js
node --test mastermind/mastermind-modal.test.js
```

Mastermind-only changes require only these suites, not the full repository suite;
each app is independent. Run the repository-wide tests only when changing shared
root libraries or other cross-app files.

Each file also works from inside `mastermind/` (`node --test mastermind.test.js`, etc.).

The suites use Node's built-in `node:test` with `node:assert/strict` (CommonJS).
Tests use `require('node:fs')`/`node:path` and `new Function(...)` to reproduce
the browser module graph without touching Node globals: the `mjsToClassic`
helper strips `import`/`export` syntax from the `.mjs` sources before they are
concatenated. Rendering is stubbed; `localStorage` is replaced with an in-memory
stub.

- `mastermind.test.js` — 33 tests: scoring, parsing, filtering, ranking, input
  editing, persistence, contrast, mobile layout, modal keyboard guards.
- `game.test.js` — 24 tests: placement/removal, submission, feedback, win/loss,
  row mapping, persistence, save validation, keyboard controls and modal guards.
- `game-tour.test.js` — 8 tests: tour state isolation/restoration, navigation,
  sequential palette-flight demo actions, interruption guards and focus restoration,
  pulsing spotlight accessibility, HTML/module/service-worker wiring, and modal
  Escape guards.
- `sw.test.js` — 2 tests: network-response cache-write lifetime and cache-error
  fallback.
- `mastermind-modal.test.js` — 13 tests: version/cache sync, release-note
  filtering/rendering, seen-version persistence, modal lifecycle, page wiring,
  and header mode-link placement.

## Architecture

ES modules, no bundler, framework, or runtime dependencies. Each page loads a
single module entry point; imports pull in the rest:

```text
index.html (solver):  mastermind.mjs → ../storage.mjs, mastermind-modal.mjs
                      → solver boot when #guesses exists

game.html (game):     game.mjs → ../fx.mjs, mastermind.mjs, game-model.mjs,
                      game-tour.mjs, mastermind-modal.mjs
                      → game boot when #board exists
                      game-model.mjs → ../storage.mjs, mastermind.mjs
                      game-tour.mjs → ../storage.mjs, mastermind.mjs,
                      game-model.mjs, mastermind-modal.mjs

Shared release graph: mastermind-modal.mjs → mastermind-release-notes.mjs
                      → mastermind-version.mjs → ../storage.mjs
```

`mastermind.mjs` is dual-purpose: it supplies `CODE_LENGTH`, `LETTERS`, colors,
`score_fast()`, and other helpers to the game, while its solver UI only boots when
`#guesses` exists. `game.mjs` similarly boots only when `#board` exists. Every boot
block is guarded by `typeof document !== 'undefined' &&
!globalThis.__MASTERMIND_NO_BOOT__` (plus the page-element check), so the modules
stay importable headless by the tests.

`game-model.mjs` owns the shared `game_state` object, game rules, and persistence.
Both `game.mjs` and `game-tour.mjs` import the model, while only `game.mjs` imports
the tour, keeping the module graph acyclic. The UI registers its renderer with
`set_game_renderer()`; model actions and tour state transitions call
`request_render()` instead of importing the UI. The game also registers a placement
callback so the tour can await one palette-to-board flight per peg without importing
the UI itself.

`mastermind-modal.mjs` owns the release-notes dialog and header news state. The
solver, game, and tour import its boot/keyboard guards, but it never imports those
UI modules, preserving the acyclic graph.

| File | Responsibility |
| --- | --- |
| `index.html` | Solver page: keypad/results containers, header mode/release-notes links and dialog, shared CSS/JS loading, service-worker registration. |
| `game.html` | Regular-game board, palette, controls, guided-tour panel, header mode/release-notes links and dialog, script loading, service-worker registration. |
| `mastermind.mjs` | Shared constants and scoring plus solver parsing, candidate generation/filtering, minimax ranking, input model, persistence, keypad, rendering, animations. Imports `../storage.mjs` and `mastermind-modal.mjs`. |
| `mastermind-version.mjs` | Version comparison and `mastermind-version-seen` persistence. Imports `../storage.mjs`; DOM-free. |
| `mastermind-release-notes.mjs` | Newest-first release notes, `MASTERMIND_VERSION` derived from the newest entry, and unseen-note filtering. Imports `mastermind-version.mjs`; DOM-free. |
| `mastermind-modal.mjs` | Release-notes rendering, header news state, seen-version bookkeeping, focus trap/restoration, Escape/backdrop handling, and scroll locking. Imports the version and release-notes modules. |
| `game-model.mjs` | Shared game state, win/loss logic, save validation/restoration, persistence, and pure row helpers. Imports `../storage.mjs` and `mastermind.mjs`. |
| `game.mjs` | Board/palette rendering, keyboard controls, and animations. Imports `../fx.mjs`, `mastermind.mjs`, `game-model.mjs`, `game-tour.mjs`, and `mastermind-modal.mjs`; registers the UI renderer with the model. |
| `game-tour.mjs` | Seven guided-tour steps, spotlight rendering, demo actions, temporary game-state replacement/restoration, seen-state persistence. Imports `../storage.mjs`, `mastermind.mjs`, `game-model.mjs`, and `mastermind-modal.mjs`. |
| `mastermind.css` | Solver layout, guesses/solutions, keypad, mobile grid, dark/contrast behavior, focus, reduced-motion. |
| `game.css` | Guided-tour styling, physical board/peg presentation, feedback grid, palette, responsive controls, dark mode, forced-colors. |
| `mastermind-modal.css` | Shared header mode/news links, release-notes dialog, badges, scroll lock, responsive header, dark mode, and forced-colors styling for both pages. |
| `sw.js` | Installable/offline service worker with versioned app shell (`mastermind-v12`) and network-first fetching. |
| `manifest.webmanifest` | PWA name, French metadata, standalone display, `game.html` start URL, icon declarations. |
| `icons/` | `mastermind.svg` (vector artwork), `icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`. |

Model/render separation: solver state lives in module-scope vars, while regular-game
state lives in `game_state` inside `game-model.mjs`. Model functions are separated
from DOM build/render functions. This allows Node tests to strip the module syntax
(`mjsToClassic`), concatenate sources inside `new Function`, export internals, and
stub rendering. DOM construction uses `createElement()` and `textContent`;
`innerHTML` is used only to clear containers.

## Development conventions

- **Naming/style**: English `snake_case` JS identifiers, `UPPER_SNAKE_CASE`
  constants, kebab-case HTML IDs/CSS classes, semicolons, predominantly single
  quotes. JS/CSS use four-space indentation; HTML uses two spaces. Tests use modern
  `const`/`let` and arrows.
- **Language**: UI text and accessibility labels are French; technical comments and
  identifiers are primarily English.
- **CSS order**: `../index.css` → `../components.css` → app CSS →
  `mastermind-modal.css`, allowing app and shared modal rules to override the
  shared components.
- **Persistence**: storage is optional and app-validated. Keys are
  `mastermind-solver`, `mastermind-game`, `mastermind-game-guided-tour-seen`, and
  `mastermind-version-seen`. Solver history saves completed lines only; games save
  on new game/submission, won games remain restorable, lost games are deleted. The
  tour suspends persistence and restores the real game afterward. The version key
  records the newest release notes seen on this device and is shared by both pages.
- **Accessibility**: pegs always carry letters, controls have ARIA labels and
  keyboard shortcuts, live regions announce changes, focus is relocated when
  controls become disabled, touch targets are generally 44px, layouts account for
  mobile safe areas.
- **Motion/contrast**: animations check reduced-motion and API support; decorative
  hover requires a fine pointer. Both stylesheets include dark-mode and
  forced-colors/high-contrast rules.

## Service worker

`sw.js` declares `var CACHE = 'mastermind-v12'`. `APP_SHELL` contains both HTML
pages, all three stylesheets, all seven runtime modules, the manifest, shared root
assets (`../index.css`, `../components.css`, `../fx.mjs`, `../storage.mjs`), and
all icons. Tests and `sw.js` itself are not in `APP_SHELL`.

Behavior: install uses `cache.addAll(APP_SHELL)` + `skipWaiting()`; activate deletes
only older `mastermind-` caches + `clients.claim()`; every same-origin GET is
network-first with cache fallback; offline navigations fall back to `./index.html`.

When shell membership changes, update `APP_SHELL` and the shell wiring assertions
in `game-tour.test.js`. `CACHE` changes follow the release workflow below.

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

## Release workflow

Mastermind releases follow the same per-version branch workflow as Rummikub,
Sudoku, and Ataxx (see [ataxx/AGENTS.md](../ataxx/AGENTS.md) for the full
description). `MASTERMIND_VERSION` is derived from the newest `RELEASE_NOTES`
entry in `mastermind-release-notes.mjs` and must match the `mastermind-vN` cache
name in `sw.js`; a test polices that pair.

The initial release-notes import seeds the `v12` entry against the existing
`mastermind-v12` cache. After that bootstrap, feature PRs targeting a version
branch leave `CACHE` and `RELEASE_NOTES` untouched. A pull request that changes
`APP_SHELL` and targets `main` directly must carry the coordinated `CACHE` and
`RELEASE_NOTES` changes in the same PR.

1. Each release increments the version exactly once (e.g. `mastermind-v12` →
   `mastermind-v13`). For a new version, the `CACHE` bump and a prepended
   `RELEASE_NOTES` entry happen together in the version-branch-to-`main` pull
   request (or in any PR that targets `main` and changes `APP_SHELL`). Feature PRs
   describe their user-facing changes in the PR body, and the release PR compiles
   the notes from the merged feature PRs. The initial `v12` import is the
   bootstrap exception: its entry already matches the existing cache, so the
   `v12` release PR completes that entry without another version increment.
2. Each version is prepared on a fresh branch created on top of `main` and named
   after the version (e.g. `mastermind-staging-v13`). Branches are cheap: create
   a new one for each version so every release's history stays self-contained.
3. Each feature developed for the version lives on its own branch and merges into
   the version branch through a pull request.
4. Every feature pull request must be reviewed by a review agent (e.g. the
   thermos skill) before merging. Address its findings or record explicitly why
   they are waived.
5. Once all features for the version have merged into the version branch, open a
   pull request from the version branch to `main` — it carries any required
   `CACHE` bump, the compiled release notes, and any pending doc updates — and
   test the app on a real device. The repository owner is responsible for sign-off:
   the release PR description carries the
   tickbox below, and checking it means the app has been tested on a real device
   and signed off. Merge only once it is checked.

   ```markdown
   - [ ] Tested on a real device and signed off by the repository owner
   ```

Hotfixes are out of scope for now: bugs are corrected in regular versions.
No git tags: this repository delivers several apps and the deployed version is
stated only in the code.
