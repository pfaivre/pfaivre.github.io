# Agent guide — Digital Clocks

This guide applies to the Digital Clocks app in this directory. See the
[repository guide](../AGENTS.md) for cross-project conventions and shared root files.

Digital Clocks is a static world-clock dashboard showing 24-hour `HH:MM` clocks for
multiple IANA time zones. Users can add, remove, reset, reorder, and highlight clocks.
State persists in `localStorage["digital-clocks"]`; legacy `localStorage["clocks"]`
data is migrated on first load.

## Run locally

There is no build step and there are no package dependencies. From the repository
root, serve the site with any static HTTP server:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/digital-clocks/>. Serve the repository root, not
just this directory — the page depends on `../index.css`, `../components.css`, and
`../clocks.css`.

## Test

Node 26 or newer is required. No `npm install` is needed.

```bash
# From the repository root
node --test digital-clocks/digital_clocks.test.js

# Or from digital-clocks/
node --test digital_clocks.test.js
```

The suite uses Node's built-in `node:test` with `node:assert/strict`. Each test
evaluates `digital_clocks.js` in a fresh `Function` scope with stubbed `document`,
`localStorage`, `window`, and `setInterval` — no real globals are touched.

The 11 tests cover namespaced storage, defaults, corrupt/malformed data, legacy key
migration, highlighting, safe label rendering (stored-XSS guard), add/remove, and
reset. They do not cover time-zone conversion, timer cleanup, real layout, pointer
dragging, or keyboard interaction.

## Architecture

Browser runtime is a single ES module (`digital_clocks.mjs`) — no bundler. The module exports all functions and auto-boots when loaded in a browser (guarded by `typeof document !== 'undefined'`). Tests use the `mjsToClassic` helper to strip ES module syntax and evaluate with `new Function` + injected stubs.

| File | Responsibility |
| --- | --- |
| `index.html` | Page shell: header/back link, add/reset buttons, live region, touch action panel, new-clock dialog. Loads CSS in override order and the single script at end of body. |
| `digital_clocks.mjs` | All browser behavior: storage validation/migration, default clocks, DOM rendering, time updates (immediate + every 10s), add/remove/reset, modal focus handling, drag/reorder, highlighting, animations, screen-reader announcements. Starts with a minified third-party MD5 implementation. ES module with named exports. |
| `index.css` | App-specific layout, clock/highlight colors, responsive breakpoints (900px/480px), dark mode, reduced motion, touch dragging, focus, forced-colors. |
| `digital-clock.svg` | Watch-shaped LCD icon. Used as favicon, header logo, and root home-page icon. |
| `digital-clock.png` | Static raster clock icon. Currently unreferenced by any entry point. |
| `digital_clocks.test.js` | Node test file with custom DOM/localStorage stubs. |

CSS cascade is intentional: `../index.css` → `../components.css` → `../clocks.css`
(shared with `shiftwork-clocks/`) → `index.css`. Changes to `../clocks.css` affect
both clock apps.

Stored record shape:

```js
{ id: "MD5-derived string", label: "Display name", timezone: "Area/City", tags: ["highlight"] }
```

New-clock IDs are `MD5(label)`; adding a duplicate ID is ignored. There is no
service worker — this app has no offline cache.

## Development conventions

- **Independent static app**: preserve relative paths; do not introduce a framework,
  bundler, or runtime dependency.
- **ES module**: all declarations are explicit — no implicit globals. The module is strict mode by default.
- **Safe rendering**: clock labels use `textContent`, never `innerHTML`. Preserve
  this — a stored-XSS fix is pinned by a test.
- **Accessibility is deliberate**: semantic list/listitem roles, focusable clock
  cards, dialog focus trapping/restoration, Escape handling, live-region
  announcements, keyboard reordering (ArrowLeft/ArrowRight), labelled icon controls.
- **Motion**: reorder uses 200ms FLIP animations; addition uses 200ms scale/fade.
  Both are skipped for reduced-motion users or browsers without `Element.animate()`.
- **Persistence**: loaded records are filtered for valid `id`, `label`, and
  `timezone` strings; optional `tags` must be an array containing only strings.
- **Formatting**: four-space indentation in JS/CSS, two-space in HTML/SVG. CSS
  variables commonly store comma-separated RGB channels consumed with
  `rgb(var(--...))`.

## Known issues

- **Timer cleanup** (`digital_clocks.mjs`): interval handles are not retained
  and `clearInterval()` is never called. Removing or resetting clocks leaves old
  timers running; their callbacks return early when the clock element no longer
  exists. There is an explicit `// This is a bug ;)` comment at the guard.
