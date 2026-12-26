---
"@laticent/feybon": minor
---

New `feybon layouts` command: the layout catalog for writing a deck without a clone of the repository.

- `feybon layouts` lists every layout, grouped by function, with its capacity, where to go past it, and what it is for. `--charts` lists only the chart kinds, `--no-charts` leaves them out, `--function <f>` keeps one function, and `--json` prints one record per layout.
- `feybon layouts skeleton <name>` prints the slide to paste into a deck, and nothing else.
- `feybon layouts docs <name>` prints a layout's or chart kind's docs. It also takes `plugin/<name>` (`plugin/mermaid`, `plugin/math`, `plugin/chart-family`), `base` for the modifiers and `registers` for the front-matter keys.
- `feybon --help all` now lists `feybon layouts`, `feybon fmt`, `feybon migrate meta|notes` and `feybon packages new plugin`, and Tab completion offers the new command with its layout names.
