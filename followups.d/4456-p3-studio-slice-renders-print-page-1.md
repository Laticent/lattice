---
origin: 4456
priority: P3
recorded: 2026-12-21
area: website
severity: low
swimlane: engineering/decisions/2026-12-21-lente-code-complete-plan.md §2
deferred: off-path — pre-existing on main (same numbers before and after PR 4); PR 4 changes which section is shown, not the page number printed on it
source: https://github.com/Laticent/lattice/pull/4456
---

# The Studio preview and Present print the wrong page number on a paginated portrait deck

why now   — `examples/lente-pages.md` (portrait, `pagination: true`), walked in the Studio at 1440 px on 2026-12-21: the
            PDF numbers the pages 2 to 7, but the preview and Present print `data-lattice-pagination` 1 on "Three
            things", 1 and 2 on the two heading parts, 1 and 2 on the two panes, and 1 on the close. The split pill
            reads "1 · 1 of 2" on the panes slide, which the PDF numbers 5. Measured the same on `main`.
where     — the slice route's offset (`supplyablePosition`, lib/diagnostics/slice-equivalence-core.mjs) for a deck whose
            map (`paneCounts`, now Lente `pageRuns`) holds runs longer than 1; `panePageReport` reads the printed label.
done when — each page the preview and Present show prints the number the PDF prints.
evidence  — a browser walk of the deck above: printed numbers 2..7 match the PDF.
verify    — the walk at desktop, light and dark.
