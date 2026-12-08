---
"@laticent/lattice": minor
---

A deck whose `theme:` names a theme Lattice neither ships nor has installed now renders in the default theme, cuoio, with a warning that names the theme and the command that installs it. Before, the command line refused the deck with "palette not found". The 1.0 spec says a renderer MUST render an unknown theme with cuoio (THEME-1.0 §2, LFM-1.0 §4.2). A theme you name yourself, with `--palette`, the palette argument or `LATTICE_PALETTE`, still fails when it is found nowhere, so a typo there is caught.
