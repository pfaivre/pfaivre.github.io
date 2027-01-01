# Repository guide

This repository contains independent static sites served directly from the repository
root. There is no repository-wide build step or package manifest.

## Run locally

From the repository root:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Each site is then available under its top-level directory, for example
<http://127.0.0.1:8000/ange-gardien/>.

## Run all tests

Apps are independent. For app-local changes, run only that app's suites as described
in its guide; do not run the full repository suite. Use the repository-wide command
below only when changing shared root libraries or other cross-app files.

From the repository root, one command runs every app's test suite:

```bash
node --test '**/*.test.js' ange-gardien/tests/test.mjs
```

(1232 tests. Do not use bare `node --test` — its default discovery picks up
ange-gardien's `test-*.js` case files, which are loaded by `test.mjs`
and not meant to run standalone.)

## Project guidance

Read the guidance inside a project before changing it:

- Ange Gardien: [app guide](ange-gardien/AGENTS.md) and
  [product specification](ange-gardien/SPEC.md).
- Ataxx: [app guide](ataxx/AGENTS.md).
- Digital Clocks: [app guide](digital-clocks/AGENTS.md).
- Mastermind: [app guide](mastermind/AGENTS.md).
- Rummikub: [app guide](rummikub/AGENTS.md).
- Shiftwork Clocks: [app guide](shiftwork-clocks/AGENTS.md).
- Sudoku: [app guide](sudoku/AGENTS.md) and
  [product specification](sudoku/SPEC.md).

## Shared root files

Several apps reference files outside their own directory:

| Path | Purpose |
| --- | --- |
| `index.css` | Shared base/layout styles and the home page |
| `components.css`, `components.mjs` | Shared page styling and behaviors |
| `clocks.css` | Styles shared by the clock apps |
| `storage.mjs` | Shared localStorage helpers for game apps |
| `fx.mjs` | Shared decorative animation helpers |
| `favicon.png` | Shared favicon and home-page logo |

App-owned images live inside their app directories. Before changing or moving any shared
or app-owned asset, search HTML, CSS, JavaScript, generators, tests, and service-worker
cache lists for references. Keep affected cache lists and versions in sync, and regenerate
procedurally generated images with their owning app's tools.

## Conventions

- Keep projects independent; do not introduce a repository-wide framework, bundler, or
  runtime dependency.
- Preserve existing relative asset paths so every site works when the repository root is
  served.
- Follow each project's own instructions for tests, generators, and generated files.
- Browser runtime code uses native ES modules (`.mjs` files with `import`/`export`).
  No bundler. Tests use the `mjsToClassic` helper to strip module syntax for
  `new Function` evaluation with injected stubs. The site requires HTTP(S) —
  `file://` is not supported (ES modules are CORS-blocked on `file://`).
