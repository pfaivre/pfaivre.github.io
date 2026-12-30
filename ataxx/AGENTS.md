# Agent guide — Ataxx

This guide applies to the Ataxx app in this directory. See the
[repository guide](../AGENTS.md) for cross-project conventions and shared root files.

Ataxx is a French-language, installable/offline-capable static PWA implementing the
GNOME 2 rules on a 7×7 board: distance-1 clones, distance-2 jumps, adjacent
captures, passes, and most-pieces-wins scoring. Features include human versus
three-level AI or two local players, obstacle layouts (none, column, quincunx,
zigzag), undo, persistent games/settings, move notation, a seven-step interactive
guided tour, keyboard/touch controls, and a live AI-search visualization.

Read [AI-NOTES.md](AI-NOTES.md) for the AI research and design background, and
[devlog.html](devlog.html) for the development narrative. Note that `AI-NOTES.md`
describes a *proposed* design that differs from the current implementation in
places (e.g. difficulty time budgets).

## Run locally

There is no build step and there are no package dependencies. From the repository
root, serve the site with any static HTTP server:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open:

- <http://127.0.0.1:8000/ataxx/> — game
- <http://127.0.0.1:8000/ataxx/devlog.html> — development article

Serve the repository root, not just this directory — the app references `../`
shared assets. ES modules require an HTTP(S) origin: `file://` play is not
supported (module scripts are blocked by CORS there), so always use HTTP —
this is also required for the AI Worker, PWA, and offline behavior.

## Test

Node 26 or newer is required. No `npm install` is needed.

```bash
# From the repository root
node --test ataxx/*.test.js
```

The suites use Node's built-in `node:test` with `node:assert/strict` (CommonJS
test files). Each test file loads the `.mjs` sources via native ESM dynamic
imports — the same module graph the browser loads, circular imports included.
Module namespaces are merged into a single `A` object through getter delegation,
so reassigned bindings (`state`, `game_score_hist`, ...) read live. No source
stripping, no declaration scraping, no style constraints on production code.

- `ataxx.test.js` — 62 tests: rules, captures, passes, undo, obstacles, AI
  legality/tactics, search abortion, make/unmake, hashing, full AI-vs-AI games,
  persistence validation.
- `ataxx-tour.test.js` — 5 tests: tour behavior, restoration, boot, HTML/SW wiring.

## Architecture

ES modules, no bundler. `index.html` loads the modules in document order
(module scripts are deferred by default); the modules import each other in
dependency order:

```text
../storage.mjs → ../fx.mjs → ataxx-engine.mjs → ataxx-ai.mjs
→ ataxx-anim.mjs → ataxx-trace.mjs → ataxx-ai-turn.mjs
→ ataxx-tour.mjs → ataxx-ui.mjs (DOM boot on DOMContentLoaded)

ataxx-ai-turn.mjs → new Worker("ataxx-ai-worker.mjs", { type: 'module' })
                     → import { ai_choose_move } from "./ataxx-ai.mjs"
```

Dependency direction: storage/effects → pure engine → pure AI → animations/tracing/
turn orchestration/tour → UI boot. The modules form a circular import graph (the
UI both uses and is used by anim/trace/ai-turn/tour); every cross-module access
happens at call time, never at module-evaluation time, and `ataxx-ui.mjs` boots
on `DOMContentLoaded` so the whole graph is fully evaluated first. Cross-module
*reads* use imported live bindings; cross-module *reassignments* of another
module's `var` go through that module's exported setter (imports are read-only):
`set_state`/`set_save_suspended` (engine), `set_ai_trace`/`set_ai_trace_on`/
`set_game_score_hist` (trace), `set_ai_pending` (ai-turn), `set_selected`/
`set_ai_thinking`/`set_pending_announcement` (ui). Property mutations on shared
objects (`settings.mode = ...`, `game_score_hist.push(...)`) need no setter.

**Setter pattern rationale**: ES module imports are read-only live bindings —
a fundamental language constraint. Cross-module reassignment requires setter
functions; this is the standard pattern (same category as React `useState`
setters). Alternatives (shared state module, mutable const objects) were
evaluated and rejected: they either require ~243 reference changes across all
modules, create god-object anti-patterns, or don't work for primitive values.
The setter pattern is accepted as a legitimate tradeoff for native ES modules
with no bundler.

| File | Responsibility |
| --- | --- |
| `index.html` | Game DOM, PWA metadata, ordered module scripts, SW registration. |
| `ataxx-engine.mjs` | Rules, 49-element numeric board (`EMPTY`/`RED`/`BLUE`/`BLOCKED`), obstacles, undo, hashing, persistence. Pure `*_on(board, ...)` helpers support AI search; `apply_on`/`unapply_on` provide exact make/unmake. Owns `state`/`settings`/`save_suspended` + their setters. |
| `ataxx-ai.mjs` | Pure evaluation and iterative-deepening negamax search with alpha-beta, quiescence, Zobrist transposition table, move ordering, dominated-jump pruning, phase-weighted evaluation. |
| `ataxx-ai-turn.mjs` | AI-turn orchestration; persistent ES-module Web Worker (no main-thread fallback: a missing/failing worker surfaces an error and unsticks the turn). `game_id` rejects stale replies; main-thread `apply_move` remains the legality authority. |
| `ataxx-ai-worker.mjs` | Worker entry point and message/progress protocol; imports `ataxx-ai.mjs`. |
| `ataxx-anim.mjs` | Hover, movement, capture-flip, and win animations. |
| `ataxx-trace.mjs` | Live search panel, progress log, PV, eval, sparkline. Owns `ai_trace`/`ai_trace_on`/`game_score_hist` + their setters. |
| `ataxx-tour.mjs` | Seven-step guided tour with fake-state save/restore. |
| `ataxx-ui.mjs` | DOM rendering, click/keyboard input, modal, controls, boot (on `DOMContentLoaded`, guarded by `typeof document !== 'undefined' && !globalThis.__ATAXX_NO_BOOT__`). Owns `selected`/`ai_thinking`/`cell_buttons`/`pending_announcement` + setters. Loaded last. |
| `ataxx-version.mjs` | Version comparison helpers and last-version-seen persistence. DOM-free. |
| `ataxx-release-notes.mjs` | Release notes data (newest first) and `ATAXX_VERSION` derived from the newest entry. DOM-free. |
| `ataxx.css` | Board, discs, obstacles, trace, modal, release notes, accessibility styles. |
| `sw.js` | Versioned offline cache (`ataxx-v26`) and network-first fetch handler. |
| `devlog.html` | French AI development article with diagrams/screenshots. Loads shared `components.mjs`, not the game runtime. |
| `AI-NOTES.md` | AI research, strategy sources, and proposed design. |
| `manifest.webmanifest` | Standalone PWA metadata and icon declarations. |
| `icons/` | `ataxx.svg`, `icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`. |
| `images/` | Editorial screenshots for the devlog (`ubuntu-6.10.png`, `agent-ai-rewrite-session.png`, `agent-ai-rewrite-session-end.png`). |

AI difficulty profiles (`ataxx-ai.mjs`, `AI_LEVELS`):

| Level | Depth | Time budget | Notes |
| --- | --- | --- | --- |
| Easy | 2 | 60 ms | Blunder chance, transposition table enabled |
| Normal | 6 | 400 ms | |
| Hard | 14 | 5000 ms | |

Persistence keys: `ataxx-game` (JSON game, settings, counter, undo history, move
log), `ataxx-ai-trace` (raw trace preference), `ataxx-guided-tour-seen` (raw
first-run tour marker).

## Development conventions

- **ES module style**: `var`, function declarations, English `snake_case`,
  `UPPER_SNAKE_CASE` constants, four-space indentation, semicolons, single quotes.
  Modern APIs are used directly without transpilation. Tests use CommonJS with
  `const`/`let` and arrows. Modules are strict mode: no implicit globals, and
  `eval`/`arguments` are forbidden as identifier names.
- **Headless safety**: keep engine and AI headless-safe. DOM access belongs in
  UI/effects code and must remain guarded (`typeof document !== 'undefined'`) so
  tests can load every module. Boot code additionally checks
  `!globalThis.__ATAXX_NO_BOOT__`.
- **Module order**: preserve the dependency order in `index.html`; UI boot stays
  last (and runs on `DOMContentLoaded` because of the circular imports). Add new
  offline runtime files to `sw.js`'s `APP_SHELL` and bump `CACHE`.
- **Storage**: access goes through shared no-throw helpers where possible; saved
  games are strictly validated before restoration.
- **Language**: UI text and documentation are French; identifiers and most comments
  are English.
- **Accessibility**: arrow-key board navigation, Enter/Space selection, focus
  trapping, Escape-to-close, live regions, visible R/B disc letters, reduced
  motion, forced-colors rules.

## Service worker

`sw.js` uses `ataxx-v24` and precaches the game HTML/CSS/manifest, all runtime
modules (including the AI worker), `devlog.html`, `AI-NOTES.md`, all images and
icons, and shared root assets (`../index.css`, `../components.css`,
`../components.mjs`, `../fx.mjs`, `../storage.mjs`). The test files are not
precached.

Behavior: install caches each shell item independently (one failure does not abort);
every controlled same-origin GET is network-first with cache fallback; offline
navigations fall back to `./index.html`; activation deletes only older `ataxx-`
caches. `skipWaiting()` and `clients.claim()` are used. Registration occurs from
`index.html` on load, with failures caught.

## Shared root files

| Root file | Usage |
| --- | --- |
| `index.css` | Loaded by game and devlog; shared base/layout/theme styles. |
| `components.css` | Loaded by game and devlog; shared controls, modal, article styles. |
| `storage.mjs` | Imported by the engine; raw/JSON localStorage helpers. |
| `fx.mjs` | Imported by the animations module; shared hover-lean and jelly-land effects. |
| `components.mjs` | Loaded by devlog only; image lightbox, heading anchors, TOC, code-copy. |
| `index.html` | Game/devlog back-home navigation only. |

Root `clocks.css` and `favicon.png` are not referenced.

## Release workflow

Ataxx releases follow a per-version branch workflow (same process as Ange
Gardien, adapted: the version is the service-worker cache name in `sw.js`,
there is no separate version module and no release-notes file):

1. Each release increments the version exactly once (e.g. `ataxx-v24` →
   `ataxx-v25`). The bump to `CACHE` in `sw.js` happens in the
   version-branch-to-`main` pull request. Feature PRs do not touch `sw.js`'s
   `CACHE`: they describe their user-facing changes in the PR body, and the
   release PR compiles the release notes from the merged feature PRs.
2. Each version is prepared on a fresh branch created on top of `main` and
   named after the version (e.g. `staging-v25`). Branches are cheap: create a
   new one for each version so every release's history stays self-contained.
3. Each feature developed for the version lives on its own branch and merges
   into the version branch through a pull request.
4. Every feature pull request must be reviewed by a review agent (e.g. the
   thermos skill) before merging. Address its findings or record explicitly
   why they are waived.
5. Once all features for the version have merged into the version branch, open
   a pull request from the version branch to `main` — it carries the `CACHE`
   bump and any pending doc updates — and test the app on a real device. The
   repository owner is responsible for sign-off: the release PR description
   carries the tickbox below, and checking it means the app has been tested on
   a real device and signed off. Merge only once it is checked.

   ```markdown
   - [ ] Tested on a real device and signed off by the repository owner
   ```

Hotfixes are out of scope for now: bugs are corrected in regular versions.
No git tags: this repository delivers several apps and the deployed version is
stated only in the code.

## Known issues

- **Devlog incomplete**: `devlog.html` has placeholder sections (lines 77, 105,
  145-156, 448-471) covering the first version, rules/strategy, architecture,
  search, evaluation, difficulty levels, tests, and opening-play weakness.
- **Devlog historical references**: `devlog.html` is a development narrative;
  parts of its prose and diagrams still mention the old `.js` file names and the
  removed `file://` synchronous AI fallback (a past bug story, kept as history).
  Only the functional references (script tag, source links) were updated to `.mjs`.
- **Documentation drift**: `AI-NOTES.md:89-109` describes a proposed design that
  differs from current code (e.g. it proposes no easy-level TT, ~300 ms normal,
  ~2-3 s hard; current code has TT for easy, 400 ms normal, 5000 ms hard), and
  still mentions the removed `file://` fallback.
- **Unused screenshot**: `images/agent-ai-rewrite-session-end.png` is referenced
  only by `sw.js`; no current HTML reference was found.
