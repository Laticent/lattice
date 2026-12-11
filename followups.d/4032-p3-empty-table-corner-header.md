---
origin: 4032
priority: P3
recorded: 2026-12-11
area: engine
severity: low
swimlane: engineering/decisions/2026-09-20-table-component.md
deferred: off-path — the fix changes exported bytes for every table with an empty corner, which needs the owner's sign-off on dark and light renders first; #4032 fixes only the Welcome deck's table
source: https://github.com/Laticent/lattice/pull/4032
---

# An empty corner cell renders as an empty `<th>`, which axe flags

why now   — the Studio Welcome deck's comparison table (`| | Slide editor | Lattice |`) tripped
            axe `empty-table-header` on /studio/ in nightly 48636639299. #4032 names the deck's corner
            "Task"; any author table with an empty corner still renders `<th></th>`. The corpus holds
            36 such tables (`lib/core/table-row-label.js`), and the conformance harness reported the
            same finding on `heatmap` and `line`.
where     — the shared markdown table path, both render paths (HARD RULE #1).
done when — a deck with `| | A | B |` renders a corner that axe `empty-table-header` does not flag
            (an empty `<td>`, or a `<th>` with a visually hidden name), in both render paths.
evidence  — axe-site.spec.ts at 1440 px on /studio/, before #4032: `empty-table-header @ th:nth-child(1)`.
verify    — render examples/table-component.md through the CLI and the Studio; axe finds no
            `empty-table-header`, and the dark and light renders match the old ones apart from the corner cell.
