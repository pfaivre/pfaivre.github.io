# Rummikub — product specification

## 1. Purpose and scope

Rummikub is a French-language, non-commercial web implementation of the classic
tile-laying game. The player empties their rack by laying down melds — runs of
consecutive same-color tiles or sets of same-number tiles — on a shared table,
rearranging existing melds freely.

The game offers two modes: solo training against the draw pile, or play against
1–3 AI opponents with three difficulty levels. It has no accounts, no
real-money payments, no prizes, and no online leaderboards. All artwork is
original. Games are persisted locally.

## 2. Game rules

### 2.1 Tiles and pool

The pool contains 106 tiles: two copies of each tile numbered 1–13 in each of
four colors (noir, rouge, bleu, orange), plus two jokers. Disabling jokers in
the new-game dialog shrinks the pool to 104 tiles.

Each player starts with 14 tiles on their rack. A joker is worth 30 points;
a numbered tile is worth its face value.

### 2.2 Melds

A meld is a group of at least 3 tiles on the table, either:

- a **run**: consecutive numbers of the same color (e.g. bleu 5-6-7);
- a **set**: same number across different colors (e.g. 7 noir, 7 rouge, 7 bleu).

A joker substitutes for any tile in a meld. Runs may not wrap around (13 is
never followed by 1).

### 2.3 Initial meld

The first meld a player lays must:

- be worth at least 30 points in total;
- come entirely from their rack as one or more new groups.

Until the initial meld is down, existing table groups may not be extended or
rearranged.

### 2.4 Turn structure

On their turn, a player may freely rearrange the table (split melds, merge
melds, move tiles between melds) and play tiles from their rack, as long as
every meld on the table is valid when they validate.

- **Valider** commits the turn. At least one rack tile must have been played
  onto the table — rearranging the table alone cannot end a turn. If the
  table is invalid or the initial-meld requirement is not met, the
  validation fails with an explanatory message.
- **Piocher** draws a tile from the pool and ends the turn. Drawing is only
  available when no tiles are pending (moved but not yet validated).

### 2.5 Winning

A player wins by emptying their rack on a validated turn: moving the last
tile does not end the game until **Valider** is pressed. The game also ends
when a draw is attempted from an empty pool (drawing the last tile does not
end it): in AI games the player with the fewest remaining tiles wins, ties
possible; in solo training an empty-pool draw always ends the game as a
loss.

## 3. Game modes

### 3.1 Solo training

The player plays alone against the draw pile. The goal is to empty the rack
before the pool runs out. This mode is designed for learning and practicing
meld recognition and table reorganization.

### 3.2 Against AI

The player faces 1–3 AI opponents who take their turns automatically after
each human turn. Opponents are named « IA » plus a first name drawn at random
from a pool of 100 common French names (8 letters max, balanced 50 male /
50 female), distinct within a
game — e.g. « IA Camille », « IA Théo ». Three difficulty levels are available:

| Level | Behavior |
|-------|----------|
| Facile | Plays a single shallow move per turn; no table reorganization |
| Normal | Plays its best moves in a loop; budgeted table reorganization |
| Difficile | Deeper reorganization search with a larger node budget |

AI turns are animated tile by tile so the player can follow what happened.

## 4. Controls

### 4.1 Pointer and touch

- **Click/tap a rack tile** to select it. Selected tiles are highlighted.
- **Click/tap a table meld** to move the selection into that meld.
- **Click/tap a table tile** to insert the selection before it.
- **Click/tap the rack** to move the selection back to the rack.
- **Drag and drop** tiles between the rack and the table, or between melds.
  On touch, the dragged tiles float above the finger, and the highlighted
  drop target is what lies behind them — not below the finger; hovering a
  tile inside a group highlights the whole group, and the target ring
  pulsates to draw the eye.
- **Nouveau groupe** creates a new meld from the current selection.
- Action buttons: **Valider**, **Piocher**, **Annuler le coup** (undo the last
  action), **Indice**, **Jouer le coup**, **Nouvelle partie**,
  **Guide** (the **Nouveautés** and **Signaler un bug** links live in the
  header bar, §5.8).

### 4.2 Keyboard

- **Tab** moves focus between tiles and buttons.
- **Enter / Space** selects a tile, deselects it, or moves the selection to
  the targeted tile; activates focused buttons.
- **Escape** closes the open modal; when the guided tour is active and no
  modal is open, it closes the tour instead. A modal always owns Escape
  while it is open — the tour never closes underneath a dialog.

### 4.3 Helper features

- **Indice** highlights a playable tile and describes a suggested move. The
  hint search operates in 'best' mode: it finds the move playing the most
  rack tiles (tie-break: most points).
- **Jouer le coup** auto-plays the best move tile by tile with animation.
  The played tiles remain pending for the player to validate or undo.

Both helpers can be disabled in the new-game dialog.

## 5. Game features

### 5.1 Undo

**Annuler le coup** reverts the most recent action (one entry from the
per-action snapshot stack — a click, a drag, or one auto-play plan step, so
a multi-tile action undoes in one click); repeated clicks revert the whole
turn, which also re-enables **Piocher**. Once a turn is validated, it cannot
be undone. A dump or save that captures a pending (unvalidated) position
seeds a single snapshot of the turn-start baseline on load, so **Annuler le
coup** reverts the loaded moves in one step (the per-action history is not
serialized) and **Piocher** is never left disabled with no escape.

### 5.2 Hints

The **Indice** button searches for a valid move using a four-stage search:
extend an existing meld, create a new meld from the rack, add rack tiles to
melds, and reorganize the table. The search is budgeted; very large racks can
occasionally cause a valid hint to be denied.

### 5.3 Auto-play

The **Jouer le coup** button finds the best move (same search as the hint)
and animates it tile by tile. The move is left pending — the player must
still validate the turn.

### 5.4 New game

The **Nouvelle partie** button opens a modal with:

- **Mode**: Solo (training) or Contre l'IA;
- **Adversaires IA** (AI mode only): 1–3 opponents and difficulty
  (Facile/Normal/Difficile);
- **Options**: allow hint, allow auto-play, include jokers.

Confirming starts a fresh game; the current game is discarded without
confirmation.

### 5.5 Status and announcements

- The status bar shows whose turn it is, validation errors, hint messages,
  and win/loss results.
- A screen-reader live region announces tile selections, moves, turn
  validations, and game outcomes.
- A secondary quiet live region echoes the current selection and recent
  tile moves.

### 5.6 Persistence

The current game is saved to `localStorage` when a turn is committed
(validate or draw) and when a new game starts — not on every pending tile
move. Unvalidated rearrangements are intentionally lost on reload. Won games
are retained; lost or drawn games clear the save so a reload starts fresh.

Storage keys:

| Key | Content |
|-----|---------|
| `rummikub-game` | Validated game state and settings payload |
| `rummikub-guided-tour-seen` | Guided-tour completion flag |
| `rummikub-version-seen` | Last app version whose release notes were seen |
| `rummikub-dumps` | Optional 50-entry debug ring buffer |

Invalid or corrupt save data is discarded and a fresh game is started.

### 5.7 Guided tour

A nine-step interactive guided tour introduces the game mechanics. It opens
automatically on first visit (tracked via `rummikub-guided-tour-seen`) and
can be reopened anytime via the **Guide** button.

The tour temporarily replaces the game state with a fake demo game, walks
through the goal, runs and sets, the initial-meld rule, validation,
drawing, table reorganization, jokers, and winning, then restores the
player's real game. Persistence is suspended during the tour so demo moves
are never saved.

Tour steps: objectif → suite → brelan → premiere-pose → validation →
pioche → reorganisation → joker → gagne. The elements of the current step
carry a pulsing gold spotlight (glow + pulse).

### 5.8 Release notes

The app remembers the last version whose release notes the player has seen
(storage key `rummikub-version-seen`, separate from the game save so it
survives game resets). The running version is `RUMMIKUB_VERSION`, derived
from the newest entry of `RELEASE_NOTES` in `rummikub-release-notes.mjs`
and kept in sync with the service-worker cache name in `sw.js`: a release
prepends a notes entry and bumps the cache name together. A **Nouveautés** link sits at the top right of the header bar, always
present: bright orange while the running version is newer than the recorded
one, neutral once the news have been consulted.

Clicking the link opens a modal listing the release notes of every version
newer than the last seen one, newest first, with no cap — older unseen
versions stay reachable. When nothing is newer, the latest notes are shown
so the link always opens something meaningful. Each version is shown as a
colored heading followed by its bullet-point change notes; versions newer
than the recorded seen marker carry a « Nouveau » badge next to the version
number (the display-only fallback, when nothing is newer, shows no badge).
Opening the modal records the newest shown version as seen; closing it turns
the link neutral. The modal can be closed with the **Fermer** button, by clicking
the backdrop, or with Escape; its scrollable content is keyboard-focusable
so long notes can be scrolled without a mouse, and closing always returns
focus to a visible control.

### 5.9 Bug report

A **Signaler un bug** link sits in the header bar next to **Nouveautés**.
Clicking it opens a modal showing a compact text dump of the current game
state (same format as the `rummikub_dump()` console API), with a **Copier**
button that copies the dump to the clipboard. The player can paste the dump
into a bug report so the exact game position can be reproduced. The dump
carries the diagnostic state (highlight windows, pending relocations,
AI-round flag) and disambiguates duplicate tiles with `#n` occurrence
suffixes, so a reported highlighting or undo bug reloads with the very state
being reported; the modal warns that the dump also reveals the pool order
and the opponents' tiles. The modal
can be closed with **Fermer**, the backdrop, or Escape.

### 5.10 Played-tile highlighting

Two dots show what changed on the table: a small gold dot in a tile's
top-right corner for tiles played from a rack, and a small grey dot in the
top-left corner for table tiles relocated from one group to another. A tile
marked as played is never also marked moved — one dot per tile, played wins.
Only tiles physically moved out of their group count as relocated: playing
a rack tile into a group or reordering within a group is not a relocation,
while a split restructures the whole group and marks all its tiles.

During the human's turn the dots mark the current pending (unvalidated)
moves (`just-played-pending` / `just-moved-pending`). In training mode the
committed dots (`just-played` / `just-moved`) then persist on the human's
last committed turn until they act again (validate or draw resets them). In
AI mode both windows reset when the human's turn ends: the opponents' round
accumulates from a clean slate, so when the human returns the dots show only
what the opponents did since — with several opponents each one's tiles stay
highlighted for the whole round instead of only the last one's, and an
opponent that draws moves no table tile and leaves the highlights untouched.
While the human has unvalidated changes, the committed dots hide so only
their own marks show (a no-op rearrangement that leaves the position
identical keeps them visible); undoing every move brings the committed dots
back. The dots are decorative pseudo-elements, so the tile's accessible name
mirrors the state (« jouée » / « déplacée »), and the light-mode dot colors
keep at least 3:1 contrast against both the tile and the selected-tile tint.

## 6. Screens and user interface

The game presents a single screen:

1. **Header:** back link to the home page, app icon, title « Rummikub »,
   and the **Nouveautés** and **Signaler un bug** links at the top right
   (§5.8, §5.9).
2. **Game section:**
   - **Section head:** **Nouvelle partie** and **Guide** buttons, plus the
     mode title.
   - **Info label:** brief interaction help in French.
   - **Guided-tour panel** (hidden unless the tour is active): progress
     indicator, step title and text, **Précédent**/**Suivant**/**Fermer**
     buttons.
   - **Opponents** (AI mode only): one row per AI opponent showing their
     name and remaining tile count.
   - **Table:** the shared play area where melds are laid out.
   - **Status bar:** turn indicator, messages, and game result.
   - **Controls:** **Nouveau groupe**, **Annuler le coup**, **Valider**,
     **Piocher**, **Indice**, **Jouer le coup**.
   - **Rack:** the player's tiles, with the pool count and initial-meld
     progress label.
3. **History panel:** a scrollable log of committed turns.
4. **New-game modal:** mode, AI options, and game options (§5.4).
5. **Release-notes modal:** version headings and change notes (§5.8).
6. **Bug-report modal:** game-state dump with a copy button (§5.9).

## 7. Presentation

### 7.1 Visual direction

The game uses a clean, modern aesthetic consistent with the other game apps
in the repository:

- **Tiles:** rounded rectangles with the tile number prominent and the color
  shown as the tile's text/border color (noir, rouge, bleu, orange). Jokers
  are visually distinct.
- **Table:** an open area where melds are displayed as grouped tiles with
  subtle grouping backgrounds.
- **Rack:** the player's tiles displayed in a dedicated row below the
  controls.
- **Selected tiles:** accent outline and raised appearance.
- **Hint highlight:** green outline on the suggested tile and target meld.
- **Status bar:** color-coded messages (green for wins/hints, red for
  errors/losses).

### 7.2 Dark mode

A `prefers-color-scheme: dark` media query provides a dark theme: dark
surfaces, light text, and adjusted tile/status colors that maintain
sufficient contrast on dark backgrounds.

### 7.3 Reduced motion

A `prefers-reduced-motion: reduce` media query disables tile-movement
animations, dealing animations, and transition effects. Game state changes
remain fully visible without motion.

### 7.4 Responsive layout

The layout adapts to desktop and mobile screens. Tiles shrink on small
screens while remaining readable. Touch targets are at least 44px. Safe-area
insets are respected on notched devices.

### 7.5 High contrast / forced colors

A forced-colors media query ensures tiles remain distinguishable: each tile
shows its color's first letter (N/R/B/O) as a color-blind cue, and system
colors replace custom backgrounds.

## 8. Accessibility and platforms

- The full game is playable by keyboard with visible focus indicators.
- Tiles are focusable buttons with descriptive ARIA labels (color, number,
  location).
- The table and rack use `role="group"` with labelled relationships.
- Polite live regions announce selections, moves, validations, and outcomes.
- Modals use `role="dialog"` with `aria-modal="true"`, focus trapping, focus
  restoration on close, and Escape-to-close. While a modal is open the page
  scroll is locked (`body.modal-open`) so the content behind the overlay
  cannot be scrolled; the overlay also blocks touch panning
  (`touch-action: none`, with `pan-y` re-enabled on the shared
  `.modal-scroll-content` areas) because iOS Safari ignores body
  `overflow: hidden` for touch scrolling, and
  `overscroll-behavior: contain` prevents scroll chaining.
- Reduced-motion preferences are respected.
- Dark mode and forced-colors (high contrast) modes are supported.
- The layout adapts to desktop and mobile screens with safe-area insets.
- The installable PWA launches standalone and caches its application shell
  for offline play (service worker: `rummikub-v14`).

## 9. Scope exclusions

The current version does not include:

- Online multiplayer or networked play
- Accounts, cloud saves, or cross-device sync
- Online leaderboards or matchmaking
- Tournament or timed play modes
- Custom tile sets or themes
- Non-French locales
- Sound effects or music
- Tile animation beyond movement/dealing feedback
