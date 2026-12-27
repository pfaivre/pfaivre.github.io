# Agent guide — Shiftwork Clocks

This guide applies to the Shiftwork Clocks app in this directory. See the
[repository guide](../AGENTS.md) for cross-project conventions and shared root files.

Shiftwork Clocks is a static world-clock board designed for shift work. Each clock
shows a 24-hour analog dial and digital `HH:MM` display for an IANA time zone, with
configurable day start/end hours rendered as a day/night `conic-gradient`. Overnight
shifts (e.g. `16 → 0`) are supported. State persists in
`localStorage["shiftwork-clocks"]`.

## Run locally

There is no build step and there are no package dependencies. From the repository
root, serve the site with any static HTTP server:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/shiftwork-clocks/>. Serve the repository root, not
just this directory — the page depends on `../index.css`, `../components.css`, and
`../clocks.css`.

## Test

Node 26 or newer is required. No `npm install` is needed.

```bash
# From the repository root
node --test shiftwork-clocks/shiftwork_clocks.test.js

# Or from shiftwork-clocks/
node --test shiftwork_clocks.test.js
```

The suite uses Node's built-in `node:test` with `node:assert/strict`. Each test
evaluates `shiftwork_clocks.mjs` in a fresh `Function` scope with stubbed `document`,
`localStorage`, `window`, and `setInterval` — no real globals are touched. Tests use
the `mjsToClassic` helper to strip ES module syntax and evaluate with `new Function`
+ injected stubs.

The 13 tests cover storage recovery/defaults, malformed records, ID sanitization,
XSS-safe rendering, card semantics, add/remove/reset, persisted reordering,
touch-action focus, and modal focus restoration. They do not cover time-zone
conversion, dial gradients, pointer dragging, or timer cleanup.

## Architecture

Browser runtime is a single ES module (`shiftwork_clocks.mjs`) — no bundler. The
module exports all functions and auto-boots when loaded in a browser (guarded by
`typeof document !== 'undefined'` and `globalThis.__SHIFTWORK_CLOCKS_NO_BOOT__`).
The boot code runs `initialize_page()`, `wire_new_clock_modal()`, and
`wire_clock_drag()`, and wires the add/reset buttons (which previously used inline
`onclick` handlers) via `getElementById` + `addEventListener`.

| File | Responsibility |
| --- | --- |
| `index.html` | Page shell: header, clock list, add/reset controls, touch action panel, new-clock modal, screen-reader live region, single script tag. |
| `shiftwork_clocks.mjs` | Entire browser runtime: persistence, DOM construction, modal/focus management, animations, drag/drop, keyboard interaction, clock rendering (24 dial lines, numerals, hands, digital time), timers. ES module with named exports. |
| `index.css` | App-specific layout: card sizing, responsive breakpoints, remove-button behavior, drag styling, focus rings, reduced motion, forced-colors. |
| `shiftwork_clocks.css` | Analog-widget stylesheet: theme variables, dark mode, 24-hour numerals, dial lines, hands, digital-time positioning. |
| `analog-clock.png` | App icon used as favicon, header logo, and root home-page image. |
| `shiftwork_clocks.test.js` | Node test file with custom DOM/localStorage stubs. |

CSS cascade: `../index.css` → `../components.css` → `../clocks.css` (shared with
`digital-clocks/`) → `index.css` → `shiftwork_clocks.css`. Changes to
`../clocks.css` affect both clock apps.

Stored record shape:

```js
{ id, label, timezone, dayStart, dayEnd }
```

IDs are derived from labels with `label.replace(/[^A-Za-z0-9]+/g, "_")`; duplicate
IDs are rejected. There is no service worker — this app has no offline cache.

## Development conventions

- **Independent static app**: preserve relative paths; do not introduce a framework,
  bundler, or runtime dependency.
- **ES module**: all declarations are explicit — no implicit globals. The module is
  strict mode by default. Predominantly `var`, `snake_case` functions, and
  `UPPER_SNAKE_CASE` constants.
- **Safe rendering**: user-provided labels are inserted with `textContent`, never
  `innerHTML`.
- **Accessibility is intentional**: list/listitem and button roles, labelled icon
  controls, modal focus trapping/restoration, keyboard reordering, live-region
  announcements, skip link, reduced-motion support, forced-colors rules.
- **Touch**: uses Pointer Events rather than HTML5 drag-and-drop; vertical panning
  remains available on touch screens.
- **Time-zone conversion**: currently goes through
  `Date.toLocaleString(..., {timeZone})` followed by `new Date(...)`.
- **Formatting**: four-space indentation in JS/CSS, two-space in HTML.

## Known issues

- **Timer cleanup** (`shiftwork_clocks.mjs:746`): one interval per clock, but
  remove/reset never call `clearInterval`. Old callbacks can survive DOM removal.
- **Invalid shift-hour fallback** (`shiftwork_clocks.mjs:792-795`): storage
  validation does not require valid `dayStart`/`dayEnd`. Values are multiplied
  before `typeof ... !== "undefined"` checks, so missing values become `NaN` while
  the checks still pass — the intended fallback is ineffective.
- **Storage errors**: JSON reads are guarded, but several writes/removals and the
  first-run storage check access localStorage without quota/security-error handling.
