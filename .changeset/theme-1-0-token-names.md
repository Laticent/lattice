---
"@laticent/lattice": major
---

Theme tokens have their THEME 1.0 names, and `lattice lint --fix` moves a theme or a deck written in the old names onto them.

- **Renamed:** `--chart-catN` is `--cat-N`; `--cat-N-fill`, `--cat-N-mark` and `--cat-N-ink` are `--cat-N-pale`, `--cat-N-edge` and `--cat-N-text`; `--cat-on-fill` and `--cat-on-mark` are `--on-cat-pale` and `--on-cat-edge`; `--chart-neutral-mark` is `--cat-neutral`; `--surface-inverse` is `--bg-inverse`; `--on-dark-primary` is `--on-bg-inverse` (with `--on-bg-inverse-secondary`, `-ghost` and `-watermark`), and `--on-inverse-muted` is `--on-bg-inverse-muted`; `--pass-vivid-mark` … `--info-vivid-mark` are `--pass-mark-vivid` … `--info-mark-vivid`; `--warn-signal-mark` and `--fail-signal-mark` are `--warn-signal` and `--fail-signal`; `--code-inline-fg` is `--code-inline`. The print band's copies follow (`--print-cat-N-pale`, `--print-bg-inverse` …). An old name paints nothing now.
- **New and required: `--on-cat`,** the ink on a category color and the neutral. `--on-mark` stays, as the ink on a status color. Every shipped theme declares both at the same value, so nothing you see changes.
- **If your theme builds on a Lattice theme and sets `--on-mark` alone,** that no longer changes the ink on category colors, only on status colors. `lattice lint` warns about it (`on-mark-split`) and says what to set: `--on-cat`, to the same value, if you want the categories to follow.
- **The migration:** `lattice lint --fix deck.md` renames each old name in a deck's CSS (`retired-token`); `lattice lint --fix theme.css` does the same to a theme file, and adds `--on-cat` beside `--on-mark` when the file sets no `--on-cat` anywhere. It reads only CSS, never prose, comments or code samples, and only THEME 1.0's renames, so a token of your own with an older Lattice name is left alone. `lib/tokens/crosswalk.js` holds every old and new name.
- **If your deck overrides `--chart-on-mark`,** that now moves the ink on category colors only; status colors take `--on-mark`.
- **The theme check measures both inks:** `--on-cat` on each category color and `--on-mark` on each status color (`--pass-mark` … `--mute-mark`), 4.5:1 each.
- **Dropped:** `--bg-warm-mid`, which no engine rule read. A shipped theme that used it for `--accent-soft` now writes the color there. `lattice lint` warns where a deck or theme still uses it (`dropped-token`).
- `--chart-catN-ink` keeps its name.
