---
"@laticent/lattice": minor
---

**A plain `.html` export carries only the styles its deck uses.** The command line keeps the rules the deck's own elements match and drops the rest, the way the `--player` export already does, and checks every element's computed style before it ships: on any difference it keeps the full sheet. It also drops embedded font faces that no kept rule uses; that step has no check of its own, and a full-page pixel comparison of every example deck found no change. The file is smaller and opens faster: on a phone-class CPU a short deck is ready about 40% sooner, a 120-slide deck about 20%. Slides look the same on screen and in print. Exporting takes a few seconds longer while the check runs. `--fluid` and `--read` keep the full sheet, and so does a plain `.html` with `LATTICE_CSS_TRIM=off`, for tools that swap or measure the whole sheet.
