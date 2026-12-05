---
origin: 3655
priority: P2
recorded: 2026-11-29
area: theming
severity: medium
deferred: off-path — found by the theme-contract gate the goldens line adds (lib/theme/contract.js); re-tuning the a11y palettes' dark face is a palette change with its own export sign-off, not part of a gate that only measures
swimlane: engineering/decisions/2026-11-29-check-the-seam.md
source: https://github.com/Laticent/lattice/pull/3655
---

# The a11y palettes' categorical marks sit under 3:1 on their dark face

why now   — The new theme-contract gate scores every contract pair on every theme in both modes, with
            tools/composed-contrast.js's resolver. All 5 a11y palettes (a11y-base and its four CVD
            children) miss `cat-1..9-edge` on `bg` in dark mode: 45 pairs, 1.55 to 2.95:1 against the
            3:1 graphical floor (checkCatContrast's CAT_EDGE_FLOOR). The palettes pin
            `color-scheme: light`, but a dark face is still reachable: a per-slide `_class: dark`, the
            status-marker pseudo and the player toggle (themes/a11y-base/a11y-base.css:26-36).
            `--cat-1-edge: #2e2e2e` (a11y-base.css:145) on a near-black canvas contradicts the note at
            :46-47 that the palest step "clears either canvas". checkCatContrast skips these palettes.
            The 45 misses are frozen in test/unit/palette/theme-contract.baseline.json.
where     — themes/a11y-base/a11y-base.css (the grayscale mark ramp), and the four children that inherit it.
done when — the a11y marks clear 3:1 on both canvases, or the dark face is made unreachable for these
            palettes and the gate learns why; each fixed pair's line is deleted from the baseline.
evidence  — node --test test/unit/palette/theme-contract.test.js green with the baseline lines removed;
            a rendered a11y deck with `_class: dark`, before and after, signed off by the owner.
verify    — a render of an a11y-base deck with a `_class: dark` chart slide; the marks must read.
