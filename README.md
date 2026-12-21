# Chess

Chess against the iPod, for the Arcade on an iPod running
[PodBox](https://github.com/anthonyfletcher/podbox).

## Playing

Turn the wheel to choose a piece and press **Select**, then turn it to
choose where it goes and press **Select** again. The wheel steps only
through pieces that can move and squares they can go to. **Prev** puts the
piece back. **Next** moves to the list of moves, where the wheel scrolls it;
**Next** again goes back to the board. The pause menu has **New game** and
**Take back**.

The game's settings, in the pause menu:

- **Level**, 1 to 8. Each level looks at about three times as many
  positions as the one before. A level plays as well whatever the iPod is
  doing, but the wait for it depends on the iPod and the music playing:

  | Level | Looks ahead | iPod Classic | iPod Video, no music | iPod Video, MP3 playing |
  |---|---|---|---|---|
  | 3 | about 4 moves | 1 s | 3.5 s | 5 s |
  | 4 | about 5 moves | 3 s | 9 s | 15 s |
  | 5 | about 6 moves | 8 s | 23 s | 36 s |
  | 6 | about 7 moves | 19 s | 1 min | 1.5 min |
  | 8 | 8 or 9 moves | 2 min | 6 min | 9 min |

  Those are the longest waits: book moves are instant, and a reply the
  iPod has already worked out comes sooner.

- **Play As**: White, Black, or Take Turns.
- **Think on Your Time**: the iPod guesses your move and starts its reply
  while you think, answering sooner when it guesses right. It uses more
  battery.

Winning at each level earns an achievement.

## Making it

The game is the `chess` folder. Open it in the
[Arcade IDE](https://anthonyfletcher.github.io/podbox/ide/) in Chrome or
Edge with **Cart > Open folder**. Each push builds it: the `.pbg` is under
**Artifacts** in the latest run on the **Actions** tab. Copy it into the
iPod's `Games` folder and choose **Arcade** on the main menu. Pushing a tag
(`git tag v1 && git push --tags`) attaches the `.pbg` to a release.

- `chess/main.js`: the board, the panel and the turns.
- `chess/chess.js`: the engine.
- `chess/book.js`: the opening book.
- `tools/make_art.py` draws the pieces, the logo and both palettes (the
  four greys are the iPod 4G's): edit a piece's picture there and run
  `python tools/make_art.py`.
- `sh test/run.sh engine` and `sh test/run.sh robot [level]` test the
  engine and the whole game; they need the SDK, which `CLAUDE.md` says how
  to fetch.

## Credits

The engine, the pieces, the panel and the opening book are written for
this game: no code is taken from another project. The engine's methods
are the standard ones the
[Chess Programming Wiki](https://www.chessprogramming.org/) describes: a
0x88 board, alpha-beta search with principal variation search, null-move
pruning, late move reductions and futility pruning, a transposition table
on Zobrist keys, and a capture search at the end of each line.

- **Piece-square tables.** The values in `chess/chess.js` that score each
  piece by its square are Tomasz Michniewski's
  [Simplified Evaluation Function](https://www.chessprogramming.org/Simplified_Evaluation_Function),
  first posted on the Polish chess-programming list progszach, as the Chess
  Programming Wiki gives them under
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **Test positions.** The perft positions and counts in
  `test/engine/main.js` are from the Chess Programming Wiki's
  [Perft Results](https://www.chessprogramming.org/Perft_Results)
  (CC BY-SA 3.0); the second, Kiwipete, is Peter McKenzie's.
- **The opening book** follows the main lines of standard opening theory.
- **The Arcade** is PodBox's, and its `FONT.WORLD` draws the panel's text.
  This repository began as PodBox's game template (0BSD).

## Licence

The game is under the MIT licence (`LICENSE`), except the piece-square
table values in `chess/chess.js`, which come from CC BY-SA 3.0 material and
stay under that licence. The skill in `.claude/skills` is text from the
PodBox manual, under the GPL version 2.
