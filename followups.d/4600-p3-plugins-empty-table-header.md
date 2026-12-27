---
origin: 4600
priority: P3
recorded: 2026-12-27
area: website
severity: low
deferred: off-path — found by the axe run on /plugins/ while checking #4600's prose-link change; the plugins hub table is not in that PR's diff
swimlane: engineering/development/docs-site.md
source: https://github.com/Laticent/feybon/pull/4600
---

# The /plugins/ hub table has an empty column header

```text
  P3 · [no ticket] /plugins/ table: first <th scope="col"> is empty (axe empty-table-header)
       why now   — axe (best-practice) flags it at 390, 820 and 1440, light and dark; a screen
                   reader announces the column with no name.
       what      — give the first header a name (or a visually hidden label) in
                   docs/src/pages/plugins/index.astro; add /plugins/ to docs/e2e/axe-site.spec.ts.
       done when — axe reports no violation on /plugins/ at the three widths, both modes.
       owner     — the ♿ accessibility desk.
```
