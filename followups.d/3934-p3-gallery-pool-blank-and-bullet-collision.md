---
origin: 3934
priority: P3
recorded: 2026-12-07
area: website
severity: low
swimlane: engineering/decisions/2026-10-16-preview-as-library-audit.md
deferred: off-path — both reproduce on main, outside #3934's add-slide semantics; (a) needs a measured cause on a real phone, (b) touches the preview runtime build
source: https://github.com/Laticent/lattice/pull/3934
---

# Two things the add-slide census saw on `main`, outside PR 3934's path

```text
  P3 · [no ticket] (a) gallery look tiles can sit blank past 4 s at 390px; (b) `list … bullet` trips the chart stub
       why now   — #3934's 390px screenshot pass (desktop Chromium at 390x844, dev server, one worker, gallery
                   searched "list", list looks open, shot at 4 s):
                     (a) main 1 of 6 runs left Default, principles and lettered blank; #3934's head 0 of 6 (one
                         earlier head run left bullet blank). A slot handed a new slide stays hidden until it
                         paints, up to PENDING_HARD_MS = 6 s (docs/src/components/studio/preview-pool.tsx), so a
                         slow paint reads as an empty card. Not reproduced on a real phone.
                     (b) the preview runtime's chart-family stub (tools/build-runtime.js, CHART_FAMILY_STUB) selects
                         `section.<kind>` for every chart kind, and `bullet` is both a chart kind and a list variant.
                         A `list principles bullet` slide is marked `data-chart-unbuilt` and warns "a chart the
                         engine did not draw". Nothing reads the marker, so it draws correctly; the warning is false.
       where     — preview-pool.tsx (pending/hard timer); build-runtime.js CHART_FAMILY_STUB selector.
       done when — (a) a measured cause for a slot pending past 4 s, fixed or bounded with evidence at 390px;
                   (b) the stub selects charts by what marks a chart (the meta name), not a bare class, and a
                   `list principles bullet` slide logs nothing.
```
