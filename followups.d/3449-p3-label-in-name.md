---
origin: 3449
priority: P3
recorded: 2026-12-01
area: website
severity: low
deferred: large — renaming the spoken name of each control moves about 140 e2e and unit queries across the Studio suite, and the owner set the visible names in this PR; the control names are a separate, owner-visible change
swimlane: engineering/decisions/2026-11-21-plain-english-key-renames.md
source: renames-d3-studio-labels
---

# Studio controls whose spoken name no longer contains their visible label

```text
  P3 · [no ticket] give each renamed settings control a name that contains its row label
       why now   — D3 names every deck-settings row after its key (Pagination, Progress Track,
                   Inline Code). The controls kept their old screen-reader names so tests and
                   listeners did not break, so the visible label is not inside the spoken name
                   (WCAG 2.5.3, Label in Name): Pagination's switch is "Page numbers", Progress
                   Track's is "Section rail", Inline Code's is "Inline pills and marks", and the
                   Logo / Progress Track axis selects say "position" / "scope" for Placement /
                   Show On. A voice-control user who says "click Pagination" misses it.
       where     — docs/src/components/studio/StudioShell.tsx (the Toggle `label` and
                   CatalogSelect `ariaLabel` on those rows), plus every e2e / unit query by name
       done when — each control's accessible name starts with its row's label, the specs follow,
                   and a test reads each row's label against its control's name
```
