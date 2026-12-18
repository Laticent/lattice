---
origin: 2376
priority: P3
recorded: 2026-09-28
area: chart
severity: medium
swimlane: lib/plugins/chart-family/kinds/waterfall/waterfall.docs.md
source: https://github.com/Laticent/lattice/pull/2376
---

# two shipped waterfalls still print a name cut short: "Contraction" and "Attritional"

why now   — the panes-chart-labels PR made a name painted cut short report as `truncate` on the
            `⚠ CHART LABELS DROPPED` line. Across 1,716 chart renders of the shipped corpus it names
            three decks. One is by design (heatmap.gallery.md's stress slide tests that a long row
            name ellipsizes rather than being culled). Two are not: waterfall.gallery.md prints
            "Receip…", "Tax settl…" and "Facility…" under a nine-step walk, and
            examples/mobile-landscape.md prints "Contract…" under its waterfall. Both are visible in
            the committed PDFs. Pre-existing; this PR only made them reportable.
where     — the two decks' waterfall slides (shorter step names, fewer steps), or waterfall's
            category band (lib/plugins/chart-family/kinds/waterfall/waterfall.transform.js
            fitCategoryLabels), which gives each step two lines of about 12 characters.
status    — narrowed 2026-12-12 (backlog pass 2), rendered on main 0cf9ce4 with `node lattice.js`:
            the nine-step walk's three names ("Receip…", "Tax settl…", "Facility…") were fixed by d740947c8
            (#2951). Two names remain: examples/mobile-landscape.md page 3 prints "Contract…"
            (`"Contraction" (truncate)`, source line 67), and waterfall.gallery.md page 4, the
            lower-is-better slide, now prints "Attritio…" (`"Attritional" (truncate)`, source line 60).
done when — neither deck's export prints a CHART LABELS DROPPED line, and each slide still makes
            its point.
evidence  — the two slides before/after.
verify    — tier 0: a deck edit; tier 1 checker if the waterfall kernel changes.
