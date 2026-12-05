---
"@laticent/lattice": minor
---

The theme gate now holds every status color and the neutral to THEME 1.0's contrast rules. A status ink (`--pass` … `--mute`) must read at 4.5:1 on both `--bg` and `--bg-alt`; each status fill, in both intensities, and `--cat-neutral` must stand 3:1 off `--bg`, under an ink that reads at 4.5:1. All 33 shipped themes already met these floors, in both faces, so none of them changes.

A theme the Studio derives from ten colors now solves its pass, warn and fail inks against both pages of each face. Before, it solved them against `--bg` alone, and a derived warn ink could read 4.25:1 on a light `--bg-alt`. Such a theme may now get a slightly deeper ink.

The theme manifest's picker fields, `tier` and `darkCounterpart`, are no longer required for a base theme: they are optional fields a reader ignores.
