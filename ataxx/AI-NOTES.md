# Ataxx AI — research notes

Notes gathered while rewriting the AI opponent of this app (see the session
goal: replace the old search with a new one based on published literature).
Sources are linked at the bottom. Everything below targets our setting: a
pure-JavaScript engine on a 7x7 board, running in the browser (optionally in a
Web Worker), with a few hundred ms to a few seconds of thinking time per move.

## 1. The game and its complexity

- Ataxx (Leland arcade, 1990; originally *Infection*, 1988) is played on 7x7.
  Each player starts with two pieces in opposite corners. A move is a
  **clone** (Chebyshev distance 1, the origin stays) or a **jump** (distance
  2, the origin is emptied); every opponent piece adjacent to the destination
  is converted. A player with no legal move passes. The game ends when the
  board is full, a player has no pieces, or neither can move; most pieces
  wins. (Wikipedia)
- Not Othello: captures are local (only the 8 neighbors of the
  destination) and the piece count can swing by up to 9 in one move, so the
  material count is a crude heuristic on its own — depth helps. (Langkemper)
- Complexity: average game ~100 plies, average branching factor ~60, game-tree
  complexity estimated at ~2.9e198 (branching 61.6, length 110.9) — far beyond
  exhaustive search; heuristic search is required. (Saverese & Ribeiro, ENIAC 2018)

## 2. Strategy: what makes a good move

Recurring advice across strategy pages and engine write-ups:

1. **Corners and edges are strong.** A corner has only 3 neighbors, so a
   piece there can be flipped from at most 3 landing cells and is cheap to
   defend — corners are stable anchors. Edges are the next best.
   (logic-puzzles-online, Melle's Hexxagon blog, GNOME docs)
2. **"Safe" / stable pieces.** A piece is safe when the opponent has no empty
   landing cell adjacent to it — i.e. it cannot be flipped next move. Pieces
   surrounded by their own color at distance 1–2 are hard to take; give them
   a bonus (Langkemper's "surrounded pieces" heuristic). Conversely, **don't
   pile your pieces around an empty square the opponent can land on** — every
   piece around such a "hole" is capturable (GNOME wiki advice: "limit the
   number of pieces that you place around any given empty space").
3. **Prefer clones when they safely add material** — a clone always grows the
   piece count by one; a jump only relocates. Jump to reach a high-value square
   (corner/edge), to escape pressure (save a piece that would be captured), or
   when the clone destination is dominated. (logic-puzzles-online)
4. **Mobility matters.** More legal moves = more options and more future
   captures; being reduced to few moves (forced passes) is bad. Langkemper
   lists "number of possible moves" as a first-class heuristic.
5. **Growth potential early, territory/tempo late.** Early on, maximize
   reachable empty cells (clone targets) and material; late, count empty
   squares and "safe flips", avoid jumping into the last one-square hole which
   frees a surrounded square for the opponent (pressibus strategies).
6. **Blocked squares act as shields** — use them to protect pieces (our
   app's obstacle patterns).
7. **Variety beats predictability.** Pick randomly among the top-scored
   moves (or perturb the weights slightly) so the AI is not exploitable.
   (Langkemper, on gataxx: "adds the moves with the highest score to an array
   and then randomly selects one".)

## 3. Existing engines and what they do

| Engine | Approach | Source |
|---|---|---|
| GNOME `gataxx` (LinuxOnly docs) | Heuristic = number of pieces won by the move (1-ply greedy); hard levels use minimax/alpha-beta. Beatable. | linuxonly.nl/docs/4 |
| Langkemper's write-up (2003) | Depth-limited minimax + alpha-beta; heuristics: piece count, piece diff, surrounded-pieces bonus, mobility; pick randomly among best-scored moves; state space is huge, needs movegen/search optimizations. | sjoerdlangkemper.nl/2003/07/31/ataxx |
| `tiktaxx` / `autaxx` (kz04px, C++) | Alpha-beta with null-move pruning, killer moves, transposition table. | github.com/kz04px |
| `gataxx` (aoflaofl, Java 21, UAI protocol, package `spamalot.gataxx`) | Iterative-deepening NegaMax + alpha-beta + Zobrist TT + quiescence; **dominated-jump cut** (a jump to a cell a clone can also reach converts the same pieces but loses the origin — cut it, +88 Elo in their bench); LMR; learned pattern evaluation (65,536 symmetry-tied weights fit by logistic regression on self-play). Beats TikTaxx ~92% at 100 ms (+418 Elo), ~86% vs Funes. | github.com/aoflaofl/gataxx, release notes, docs/tuning-log.md |
| `ataxx-skeleton` (kz04px) | Teaching skeleton: plain minimax + material-only eval as the baseline. | github.com/kz04px/ataxx-skeleton |
| MCTS studies (Cuppen 2007, Maastricht; Saverese & Ribeiro, ENIAC 2018) | MCTS/UCT works on Ataxx and scales super-linearly with budget, but the standard strong approach remains **alpha-beta with a good evaluation**; MCTS eval choice (win/loss vs domain-knowledge heuristic) strongly affects results. | project.dke.maastrichtuniversity.nl, leoribeiro.github.io/papers/mcts-ataxx-eniac2018.pdf |
| GamesCrafters (UC Berkeley) | Analysis/solving of Ataxx positions; student AIs typically alpha-beta. | gamescrafters.berkeley.edu |
| Arcade Ataxx AI | Alpha-beta / negascout; difficulty = smaller search. | gamedev.net forum |
| Typical student engine (zhangaiyou07) | Minimax + alpha-beta + iterative deepening + TT under 2 s; eval = piece diff ×10 + corners ±30 + frontier mobility ×10; move ordering: captures → corners → clones → jumps. | github.com/zhangaiyou07/ataxx-ai-agent |
| Competitive scene | UAI protocol (UCI-style), engines TikTaxx, Funes, Moonbird, gataxx, match server server.ataxx.org:28028, Elo/LOS harness. | ataxx.org, github.com/aoflaofl/uai-board |

Consensus from the literature: **iterative-deepening alpha-beta (negamax) with
move ordering, quiescence on captures, a transposition table, dominated-jump
pruning, and a material+mobility+stability+corners evaluation** is the
proven recipe for Ataxx. MCTS is a viable but heavier alternative. Learned
pattern weights (gataxx) are the state of the art but need a training pipeline
— out of scope here, hand-tuned weights are fine.

## 4. Design for this app

Constraints: runs in the browser as plain JS (no build step), must also work
on `file://` (where Web Workers are blocked → synchronous fallback), must
never freeze the UI for more than ~1–3 s, and must be unit-testable headless
(Node). The engine (`ataxx-engine.js`) stays pure rules; the AI lives in its
own file `ataxx-ai.js` (pure functions over board arrays, no DOM), loaded by
`index.html` and by an optional worker.

Proposed architecture:

- **Move generation**: reuse `legal_moves_on` from the engine; for the search,
  optionally cut dominated jumps while the board is open (gataxx's JumpCut),
  keeping jumps that save an attackable piece or in the endgame.
- **Search**: iterative-deepening negamax with alpha-beta, a shared deadline
  (`Date.now()` checked every N nodes), move ordering (captures first, then
  corner/edge destinations, clones before jumps), quiescence following
  captures only at the horizon, and a Zobrist transposition table at the
  higher levels. Terminal nodes score by final margin (win/loss = huge ±).
- **Evaluation** (from the player-to-move perspective, negamax style):
  `w_piece * pieceDiff + w_mob * mobilityDiff + w_safe * safeDiff
  + w_corner * cornerEdgeDiff + w_pot * potentialDiff` (potential = reachable
  empty cells, weighted more early), with the "hanging" pieces (own pieces
  adjacent to an enemy-landable empty cell) counted as negative. Phase-blend
  weights by empty-cell count (opening/middlegame/endgame).
- **Difficulty levels** (the UI already offers easy/normal/hard):
  - *easy*: depth 1–2, no TT, plus a blunder chance / random pick among
    near-best moves (stays beatable, per Langkemper's variety trick).
  - *normal*: depth ~4–6 with quiescence, small budget (~300 ms).
  - *hard*: deeper iterative deepening under a ~2–3 s budget, TT + jump cut,
    run in the Web Worker when available (HTTP), synchronously sliced on
    `file://`.
- **Legality safety**: the UI always validates the AI move through
  `apply_move`; the AI only ever proposes moves from `legal_moves_on`.

## 5. References

- Wikipedia — Ataxx (rules, history): https://en.wikipedia.org/wiki/Ataxx
- S. Langkemper, "Ataxx" (2003) — heuristics & algorithms write-up:
  https://www.sjoerdlangkemper.nl/2003/07/31/ataxx/
- LinuxOnly, GNOME Ataxx docs (gataxx AI = pieces-won heuristic; alpha-beta for hard):
  http://www.linuxonly.nl/docs/4/0_Ataxx.html
- GNOME Wiki Archive, Ataxx documentation (strategy tips):
  https://wiki.gnome.org/Attic(2f)Ataxx(2f)Documentation.html
- gataxx engine (aoflaofl, Java/UAI) — README, releases, tuning log:
  https://github.com/aoflaofl/gataxx (docs/tuning-log.md, src/main/java/spamalot/gataxx/eval/)
- tiktaxx / autaxx (kz04px, C++): https://github.com/kz04px/tiktaxx , https://github.com/kz04px/autaxx
- ataxx-skeleton (kz04px): https://github.com/kz04px/ataxx-skeleton
- uai-board + UAI protocol / server: https://github.com/aoflaofl/uai-board , https://www.ataxx.org/
- E. Cuppen, "Using Monte Carlo Techniques in the Game Ataxx" (2007):
  https://project.dke.maastrichtuniversity.nl/games/files/bsc/Cuppen_BSc-paper.pdf
- P. Saverese & L. Ribeiro, "Performance of MCTS Algorithms when Playing Ataxx" (ENIAC 2018):
  https://leoribeiro.github.io/papers/mcts-ataxx-eniac2018.pdf
- GamesCrafters (UC Berkeley) Ataxx analysis: https://gamescrafters.berkeley.edu/analysis/gameanalysis.php?game=ataxx&variant=1
- Strategy pages: https://logic-puzzles-online.com/ataxx/ ,
  https://www.pressibus.org/ataxx/gen/gbstrategies.html ,
  https://www.mellekoning.nl/files/hexxagon/hexxagon.php ,
  https://boardgamegeek.com/forum/945657/ataxx/strategy
- Student engine example (eval weights, move ordering):
  https://github.com/zhangaiyou07/ataxx-ai-agent
- Game complexity figures (branching ~60, ~100 plies): en-academic.com Ataxx;
  2.9e198 tree complexity: Saverese & Ribeiro 2018.
