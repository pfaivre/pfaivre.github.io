# Agent guide — Rummikub

This guide applies to the Rummikub app in this directory. See the
[repository guide](../AGENTS.md) for cross-project conventions and shared root files.
Read [SPEC.md](SPEC.md) for the product specification.

Rummikub is a French-language, installable/offline-capable PWA with two modes:
solo training against the draw pile, or against 1–3 named AI opponents
(« IA » + a random first name from a 100-name pool) with easy/normal/hard
difficulty. It implements runs and sets, optional jokers, the 30-point initial
meld, draw/undo-last-move, turn validation, hints, animated auto-play,
history, local saves, played-tile highlighting, a bug-report dialog, and a
nine-step interactive guided tour.

Winning normally means emptying the rack; AI games ending with an empty pool use
fewest remaining tiles, with ties possible.

## Run locally

There is no build step and there are no package dependencies. From the repository
root, serve the site with any static HTTP server:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/rummikub/>. Serve the repository root, not just
this directory — the app depends on `../index.css`, `../components.css`, and
`../storage.mjs`. Use HTTP rather than `file://` for service-worker and normal PWA
behavior.

## Test

Node 26 or newer is required. No `npm install` is needed.

```bash
# From the repository root
node --test rummikub/rummikub.test.js

# Or from rummikub/
node --test rummikub.test.js
```

The suite uses Node's built-in `node:test` with `node:assert/strict` (CommonJS).
The runtime files are ES modules (`.mjs`), so `rummikub.test.js` loads them
itself: it reads the module list from `index.html` (the single source of truth
for which files load, and in which order), strips the ES module syntax with the
`mjsToClassic` helper, and evaluates them in one shared function scope via
`new Function` — reproducing the shared scope the browser's modules provide
through imports. Every top-level declaration is exported for the tests, so a new
function is testable without touching any list.

The suite covers rules, turns, solver/AI, persistence, dumps, guided tour,
transaction identity, script order, offline-shell membership, and small DOM stubs.
Regression fixtures preserve real game positions (e.g. turn 73's missed multi-meld
move, turn 64's table-only turn-skip bug).

## Architecture

Browser runtime is a set of ES modules (`.mjs`) — no bundler. `index.html` loads
them with ordered `<script type="module" src="...">` tags:

```text
../storage.mjs
→ rummikub-version.mjs → rummikub-release-notes.mjs
→ rummikub-rules.mjs → rummikub-engine.mjs → rummikub-remeld.mjs
→ rummikub-hint.mjs → rummikub-ai.mjs → rummikub-anim.mjs
→ rummikub-input.mjs → rummikub-modal.mjs → rummikub-board-tour.mjs
→ rummikub-auto.mjs → rummikub-dump.mjs → rummikub-ui.mjs (boot/render, loaded last)
→ register sw.js on window load
```

Main separation: `rules → engine → re-meld/hint solver → AI/auto-play`, with
`UI/input/animation/tour` on top. `sw.js` separately duplicates the runtime file
list in `APP_SHELL`.

**Shared state across modules.** ES module imports are read-only live bindings,
so the app keeps its former shared-global-scope design with two rules:

- Cross-file **reads** use direct named imports — the live binding always holds
  the current value, even after the home module reassigns it.
- Cross-file **writes** go through an exported setter from the home module
  (e.g. `set_state`, `set_hint`, `set_selected`), because assigning to an
  imported binding throws in strict mode. Mutating an imported object's
  properties (`settings.mode = …`, `state.over = …`) or calling its methods is
  allowed and needs no setter.

Shared mutable state lives in the lowest module that uses it:
`rummikub-engine.mjs` owns `state`, `selected`, `game_counter`,
`defer_normalize`, `save_suspended`; `rummikub-rules.mjs` owns `settings`,
`hint_mode`, `next_tile_id`, `AI_NAMES`; `rummikub-ui.mjs` owns the render-state
variables (`hint`, `auto_playing`, `ai_view`, `tile_elements`, `tile_by_id`,
`meld_elements`, `last_history_length`, `status_override`,
`pending_announcement`, `last_echo`). `rummikub-engine.mjs` must not import the
UI or dump modules (that would cycle and boot the UI before the engine
initializes); instead `rummikub-dump.mjs` registers its `log_state_dump` into
the engine through `set_state_dump_logger` at load time.

Within `state`, the engine also tracks `move_stack` (per-move position
snapshots for the undo-last-move button, pushed by input handlers — and by
the auto-play loop in auto.mjs — before each mutation, cleared on
validate/draw/undo/AI-round-end via `reset_turn_baseline()`) and `last_played`
(ids of tiles played from a rack, for the gold-dot highlighting: reset by
the human's `validate_turn`/`draw_tile` and — in AI mode — by
`begin_ai_round` (auto.mjs) when the opponents' round starts, so the round
shows only the opponents' activity; appended by each `ai_play_turn` so every
opponent's moves of the round stay highlighted, left untouched when an AI
draws), plus `moved_pending` (ids of table tiles
relocated out of their group during the current pending turn, for the
grey-dot highlighting: recorded by the engine's move functions before each
detach, cleared on validate/draw/undo, restored by the undo snapshots and by
`backup_position`/`restore_position` so hint simulation stays neutral, not
persisted) and `last_moved` (the committed grey-dot window, same lifecycle
as `last_played`; `ai_play_turn` captures it into the turn summary inside
`run_as` and appends it after). **Every state constructor must
initialize these fields** (`new_game`, `restore_saved_payload`, `load_dump` in
dump.mjs, `board_tour_install_step` in board-tour.mjs): `render()` and the
input handlers read them unguarded (`state.move_stack.length`), so omitting
them crashes the app. The UI derives the highlight id sets once per render
(`compute_play_highlight_ids` in ui.mjs), not per tile; a tile marked as
played is never also marked moved (one dot per tile, played wins), and the
committed windows hide while the human has pending moves (`move_stack`
non-empty) so only their own marks show — the AI round never pushes move
snapshots, so its dots stay visible.

Boot code (event wiring, initial deal) is guarded with
`if (typeof document !== 'undefined' && !globalThis.__RUMMIKUB_NO_BOOT__)` so the
modules stay headless-safe for Node.

| File | Responsibility |
| --- | --- |
| `index.html` | Complete French UI: table, rack, controls, history, new-game dialog, release-notes dialog, bug-report dialog, guided-tour panel. Loads shared CSS and the ES modules in dependency order, registers SW. |
| `rummikub-version.mjs` | Version-comparison helpers (`version_number`, `is_newer_version`) and last-version-seen persistence (`RUMMIKUB_VERSION_KEY`, `load_last_version_seen`, `save_last_version_seen`). Imports `../storage.mjs`; DOM-free. |
| `rummikub-release-notes.mjs` | Release notes data (`RELEASE_NOTES`, newest first, no cap), the current version derived from the newest entry (`RUMMIKUB_VERSION`), and the pure `filter_release_notes(notes, seen_version)`. Imports `rummikub-version.mjs`; DOM-free. |
| `rummikub-rules.mjs` | Rules documentation, constants (`AI_NAMES`: pool of 100 French first names — 50 male then 50 female — 8 letters max, single words — new_game draws distinct random ones and prefixes them with "IA "), default settings, tile/pool creation, shuffling, scoring, run/set/table validation. Pure and DOM-free. No imports. |
| `rummikub-engine.mjs` | Game state, new games, tile movement, meld creation/splitting, turn validation, draw/undo/undo-last-move, game endings, history, snapshots, validated localStorage persistence. Owns the shared `state`/`selected` and their setters. Tracks `move_stack` (per-move undo), `moved_pending` (pending relocations, recorded by the move functions) and `last_played`/`last_moved` (highlight windows). No DOM or move search. |
| `rummikub-remeld.mjs` | Budgeted stage-4 multi-meld reorganization: frees donor meld tiles and backtracks through valid repartitioning. |
| `rummikub-hint.mjs` | Four-stage move search, initial-meld reachability checks, candidate simulation/safety checks, hint-plan execution. |
| `rummikub-ai.mjs` | `AI_LEVELS` search profiles and complete AI-turn behavior: playing, validating, drawing, winning. |
| `rummikub-anim.mjs` | FLIP tile movement, dealing/win animations, shake/turn feedback, reduced-motion detection, optional haptics. |
| `rummikub-input.mjs` | Tile selection, click behavior, draw/undo-last-move/new-meld handlers, pointer dragging, drop targeting, drag cleanup. Pushes `move_stack` snapshots before each pending tile mutation. |
| `rummikub-modal.mjs` | Shared modal lifecycle (open/close, focus trap and restoration, Escape and backdrop handling — Escape is captured before the tour's listener so a modal always owns it; open/close also toggle `body.modal-open` to lock the page scroll while any overlay is open) plus the new-game dialog, release-notes rendering, bug-report dialog (game-state dump + clipboard copy), AI-option visibility, new-game initialization. |
| `rummikub-board-tour.mjs` | Nine scripted tour steps (`objectif` through `gagne`), highlights, simulated actions, fake-game save/restore, first-run seen persistence. |
| `rummikub-auto.mjs` | Sequences AI opponents and implements animated auto-play; leaves auto-played moves pending for validation or undo. `begin_ai_round` clears both highlight windows when the opponents' round starts. Uses `game_id` checks to abandon stale async loops. |
| `rummikub-dump.mjs` | Compact `rummikub/1` and JSON state dump/load support, browser console debugging APIs, optional `?dumplog` per-turn logging. Registers the engine's save-commit log hook. |
| `rummikub-ui.mjs` | Shared UI state (+ setters), tile/meld rendering, element reuse, status and screen-reader announcements, validate/hint handlers, event binding, release-notes header link state, application boot. Loaded last. |
| `rummikub.css` | All app-specific layout, tiles, board, history, tour, modal, release-notes, responsive, dark-mode, animation, high-contrast styling. |
| `rummikub.test.js` | `node:test` cases, with the inline `mjsToClassic` module loader. |
| `sw.js` | Offline application shell (`rummikub-v14`) and network-first caching. |
| `manifest.webmanifest` | PWA name, French locale, standalone display, start URL/scope, theme colors, PNG icons. |
| `SPEC.md` | Product specification: rules, controls, AI, persistence, accessibility. |
| `icons/` | `rummikub.svg`, `icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`. |

Browser files must remain **headless-safe**: DOM/window work is guarded with
checks such as `typeof document !== 'undefined'` so the Node test loader can
evaluate every module.

## Development conventions

- **ES module style**: explicit `import`/`export` on every top-level declaration —
  no implicit globals. Modules are strict mode by default. Otherwise keep the
  existing ES5-style `var`, function declarations, four-space indentation,
  single quotes, semicolons, `snake_case` functions/variables,
  `UPPER_SNAKE_CASE` constants. Tests use modern `const`/`let`, arrows, async
  functions.
- **Async functions** are exported with a trailing `export { … };` block rather
  than inline `export async function`, because the test loader's `mjsToClassic`
  helper strips `export` before `var`/`function` but not `export async function`.
- **Language**: identifiers and most comments are English; user-facing text and
  accessibility announcements are French.
- **Script order**: preserve the load order in `index.html` and existing names
  when adding or splitting files. `index.html` and `sw.js` `APP_SHELL` must
  stay in sync.
- **Tile object identity**: solver simulation, undo, saved-game restoration, and
  `turn_start` baselines explicitly rely on shared live objects and container
  identity. Preserve in-place backup/restore — do not replace tile objects
  wholesale. Rendering caches DOM elements by tile ID for FLIP animation; replacing
  a tile object must refresh the cached association. Related invariant:
  `has_pending_changes()` compares tile ids **in order**, so any re-sorting
  (`normalize_meld`) must be idempotent and never reorder same-token tiles, and
  dump tile references (`start-*`, `played`, `moved`, `moved-pending`) carry
  `#n` occurrence suffixes (canonical traversal: rack line first, then table
  melds in order) so duplicate tokens round-trip exactly even when the live
  and start layouts differ; suffix-less legacy refs resolve best-effort from
  the front of the rack-first queue.
- **Async safety**: AI/auto-play work uses `game_id`/`game_counter` to prevent an
  old game from mutating a newer one.
- **Persistence**: keys are `rummikub-game` (validated game/settings payload,
  including `last_played`/`last_moved` tile ids for highlighting), `rummikub-guided-tour-seen`
  (tour completion flag), `rummikub-version-seen` (last app version whose
  release notes were seen), `rummikub-dumps` (optional 50-entry debug ring
  buffer). Saves occur on new games and committed turns, not every pending tile
  move. Unvalidated rearrangements are intentionally lost on reload (the
  `move_stack` is not persisted); won games are retained, lost/drawn games clear
  the save. The game payload carries an `ai_round_pending` flag: set when an AI
  round starts and cleared by the round's final save, so a reload mid-round
  restores the pre-round position and boot re-runs the round from it.
- **CSS layering**: shared base → shared components → app overrides. Preserve
  existing accessibility and responsive media queries.
- **Accessibility**: keyboard operation, ARIA live regions, dialog focus
  management, reduced-motion support, dark mode, forced-colors support, large
  touch targets.

## Service worker

`sw.js` uses `var CACHE = 'rummikub-v14'`. `APP_SHELL` has 26 entries: app
HTML/CSS/manifest/icons, all 14 app runtime modules, and the three shared runtime
dependencies (`../index.css`, `../components.css`, `../storage.mjs`). Test-only
`rummikub.test.js` is excluded.

Behavior: same-origin GETs are network-first; successful responses are cached;
offline requests fall back to cache; offline navigations fall back to
`./index.html`; non-GET and cross-origin requests are ignored. Install uses
`cache.addAll(APP_SHELL)` + `skipWaiting()`; activation deletes only older
`rummikub-` caches + `clients.claim()`.

Adding a runtime module requires coordinated changes to `index.html` (script tag)
and `sw.js` (`APP_SHELL` + `CACHE` bump).

## Shared root files

| Root file | Usage |
| --- | --- |
| `index.css` | Shared variables, base page/layout, header styling; loaded before component/app CSS, cached by SW. |
| `components.css` | Shared `.hidden`, `.sr-only`, buttons, sections, dialogs; loaded before `rummikub.css`. |
| `storage.mjs` | Guarded raw/JSON localStorage helpers for game persistence, tour state, dump logging. Imported as `../storage.mjs`. |
| `index.html` | Target of the header back link only. |

Root `components.js`, `fx.js`, `clocks.css`, and `favicon.png` are not referenced.

## Release workflow

Rummikub releases follow the same per-version branch workflow as Sudoku and Ataxx
(see [ataxx/AGENTS.md](../ataxx/AGENTS.md) for the full description): the version
is the service-worker cache name in `sw.js` (`rummikub-v14` → `rummikub-v15` → …).
`RUMMIKUB_VERSION` is derived from the newest `RELEASE_NOTES` entry in
`rummikub-release-notes.mjs`, so a release prepends its compiled notes entry and
bumps `CACHE` in `sw.js` — that pair is the version bump and the two cannot
drift apart (a test polices the cache-name sync, since a classic-script service
worker cannot import the module).

Cache-versioning policy: a pull request that changes `APP_SHELL` and targets
`main` directly must carry the coordinated bump (`CACHE` + a prepended
`RELEASE_NOTES` entry) in the same PR — the release-notes feature PR did exactly
that for v13. Feature PRs that target a version branch leave `CACHE` untouched;
the version-branch-to-`main` release PR carries the bump.

1. Each release increments the version exactly once (e.g. `rummikub-v14` →
   `rummikub-v15`). The `CACHE` bump in `sw.js` and the prepended `RELEASE_NOTES`
   entry happen together, in the version-branch-to-`main` pull request (or in
   any PR that targets `main` and changes `APP_SHELL`). Feature PRs describe
   their user-facing changes in the PR body, and the release PR compiles the
   notes from the merged feature PRs.
2. Each version is prepared on a fresh branch created on top of `main` and named
   after the version (e.g. `staging-v14`). Branches are cheap: create a new one
   for each version so every release's history stays self-contained.
3. Each feature developed for the version lives on its own branch and merges into
   the version branch through a pull request.
4. Every feature pull request must be reviewed by a review agent (e.g. the
   thermos skill) before merging. Address its findings or record explicitly why
   they are waived.
5. Once all features for the version have merged into the version branch, open a
   pull request from the version branch to `main` — it carries the `CACHE` bump
   and the compiled release notes (prepended to `RELEASE_NOTES`, which derives
   `RUMMIKUB_VERSION`), plus any pending doc updates — and test the app on a
   real device. The repository owner is
   responsible for sign-off: the release PR description carries the tickbox
   below, and checking it means the app has been tested on a real device and
   signed off. Merge only once it is checked.

   ```markdown
   - [ ] Tested on a real device and signed off by the repository owner
   ```

Hotfixes are out of scope for now: bugs are corrected in regular versions.
No git tags: this repository delivers several apps and the deployed version is
stated only in the code.

## Known limitations

- **Solver budget**: `MAX_DP_TILES = 20` makes initial-meld reachability a
  lower-bound estimate; very large racks can occasionally cause a valid hint to
  be denied (`rummikub-hint.mjs`).
- **Multi-meld search**: budgeted; budget exhaustion returns `null`, which callers
  treat as "no move found" (`rummikub-remeld.mjs`).
- **Hard AI cost**: roughly 0.5 seconds per move in the worst case
  (`rummikub-ai.mjs`).

## Debug APIs

`rummikub-dump.mjs` provides console APIs for capturing positions where search may
miss a move:

```js
rummikub_dump()          // compact rummikub/1 format
rummikub_dump('json')    // JSON format
rummikub_load(text)      // load a dump
rummikub_dumplog(true)   // enable per-turn logging
rummikub_dumps()         // list saved dumps
```

Adding `?dumplog` to the URL enables automatic committed-turn and AI-decision
logging.
