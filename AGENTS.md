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

## Project guidance

Read the guidance inside a project before changing it:

- Ange Gardien: [app guide](ange-gardien/AGENTS.md) and
  [product specification](ange-gardien/SPEC.md).
- Other top-level directories are independent projects; inspect their own files and
  tests for conventions.

## Shared root files

Several apps reference files outside their own directory:

| Path | Purpose |
| --- | --- |
| `index.css` | Shared base/layout styles and the home page |
| `components.css`, `components.js` | Shared page styling and behaviors |
| `clocks.css` | Styles shared by the clock apps |
| `storage.js` | Shared localStorage helpers for game apps |
| `fx.js` | Shared decorative animation helpers |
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
