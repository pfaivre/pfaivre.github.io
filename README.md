# pfaivre.github.io

A collection of independent static sites and games, published with GitHub Pages at
<https://pfaivre.github.io/>.

## Projects

- [Ange Gardien](ange-gardien/) — a French-language grid-puzzle game.
- [Ataxx](ataxx/) — a strategy board game.
- [Mastermind](mastermind/) — a code-breaking game and solver.
- [Rummikub](rummikub/) — a tile-based game.
- [Sudoku](sudoku/) — a number-placement puzzle game.
- [Digital clocks](digital-clocks/) — world clocks.
- [Shiftwork clocks](shiftwork-clocks/) — clocks for shift work.

## Run locally

The repository has no root build step or package installation. Serve the repository
root with any static HTTP server, for example:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/>. Each project is available under its own directory.

## Structure

- `index.html` and `index.css` — the home page and shared base styles.
- `favicon.png` — the shared favicon and home-page logo.
- `<app>/` — an independent static app, including its own images and icons.
- `ange-gardien/src/` — browser runtime scripts grouped into `core/`, `ui/`,
  `render/`, `audio/`, and `generated/`.
- `components.css`, `components.mjs`, `clocks.css`, `storage.mjs`, and `fx.mjs` —
  shared root assets used by multiple apps.

App-owned icons live with their app: in `icons/` for Ataxx, Mastermind, Rummikub, Sudoku, and
Ange Gardien, and at the app root for the two clock apps.

## Development

Read [AGENTS.md](AGENTS.md) for repository-wide conventions. Project-specific commands,
architecture, and generated-asset instructions live with each app; Ange Gardien's guide
is [ange-gardien/AGENTS.md](ange-gardien/AGENTS.md).

Do not hand-edit procedurally generated images. Use the generator documented by the
owning app, then run its tests to verify the generated output.
