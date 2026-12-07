---
origin: 3876
priority: P3
recorded: 2026-12-07
area: evidence
severity: low
swimlane: lib/components/evidence/kpi/kpi.docs.md
deferred: off-path — #3894 rebalances the bare and attention kpi; `kpi ops` keeps its own grid (`:not(.ops)`), and this clip is the same before and after #3894
---

# kpi ops clips at story size

why now   — #3894's card grader found it: `kpi.gallery.md` rendered at `--size story` clips page 4,
            the `kpi ops` slide. It clips the same on the pre-#3894 head and on #3894's head
            (8b1416b), and the merge-base source rendered without a build shows it too. #3894
            changes no `ops` rule.
where     — `lib/components/evidence/kpi/kpi.styles.css`, the tall/strip block: `ops` is excluded
            from the linearized ledger (`:not(.ops)`), so at story size its tiles keep their grid.
            Reproduce: `node lattice.js lib/components/evidence/kpi/kpi.gallery.md /tmp/g.html cuoio --size story`,
            then page 4 carries `overflow`.
done when — `kpi ops` fits at story and strip size on the gallery slide, or its manifest says it does
            not hold a tall deck and `lint:deck` warns there; the overflow probe at `--size story`
            reports no kpi page.
