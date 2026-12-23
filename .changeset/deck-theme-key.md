---
"@laticent/lattice": minor
---

A deck's whole look is now `theme:`, where it was `preset:`. The values stay the same: `classic`, `editorial`, `brand` and `minimal`.

- `preset:` is no longer read. `lattice lint` reports it as a renamed key and `--fix` rewrites it to `theme:`. Beside an old `theme:` that names a palette, `--fix` gives you both: `theme: brand` and `palette: cuoio`. A `preset:` whose value names no theme, and is not close to one, applied nothing, so `--fix` deletes the line and says so.
- A `theme:` line now gets exactly one fix, and lint and the Studio agree on it:
  - A theme name, in any case, is left alone.
  - A value close to a theme name, such as `theme: editoral`, is a typo: lint reports `unknown-theme` and `--fix` corrects it. The Studio leaves the line for you.
  - Anything else is the old color key. Lint and `--fix` move it to `palette:`, and the Studio does the same when it opens the deck. A known palette is written in its own case, so `theme: Indaco` becomes `palette: indaco`. A palette you installed or saved counts as known, even when its name is close to a theme's.
  - When a deck has more than one such line, the last one becomes `palette:` if the deck sets no palette, and the others go. A `theme:` that names a theme always keeps the look.
- Each theme now names its palette, the house default `cuoio`. A deck that sets `theme:` and no `palette:` renders as it did: in `cuoio` from the command line, and in the site's palette in the Studio and the Playground.
- A palette can't take a theme's name. `lattice packages add` installs a palette called `brand` as `brand-custom` and says why, the Studio saves one the same way, and a palette folder placed in the store by hand under a theme name is not used.
- The Studio's Deck settings label the two rows Palette and Theme.
- The deck facts' `deck.theme` is the deck's look, and `deck.palette` its colors.
