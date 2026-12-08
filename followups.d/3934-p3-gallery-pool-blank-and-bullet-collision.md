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
                     (a) a look tile can be blank at 4 s, rarely, on main and on #3934's head alike. Equal
                         samples (one worker): head 2 of 20 runs, main 0 of 20; earlier batches head 1 of 6 and
                         1 of 3, main 1 of 6, plus one head shot taken under two parallel workers with 4 tiles
                         blank. All counted: head about 4 of 36, main 1 of 28 (Fisher p ≈ 0.38, not a measured
                         difference). Time from opening the looks panel until five of the six look slots show (the
                         timer never matched Default), 10 runs each: head 96-357 ms, main 61-363 ms, the same
                         spread; no timed run reached the blank state. So steady paint latency is unchanged; the blank
                         is a rarer state where a slot goes hidden and waits, up to PENDING_HARD_MS = 6 s
                         (docs/src/components/studio/preview-pool.tsx). Detector and spec: kept in the #3934 PR
                         evidence. Not reproduced on a real phone.
                     (b) the preview runtime's chart-family stub (tools/build-runtime.js, CHART_FAMILY_STUB) selects
                         `section.<kind>` for every chart kind, and `bullet` is both a chart kind and a list variant.
                         A `list principles bullet` slide is marked `data-chart-unbuilt` and warns "a chart the
                         engine did not draw". Nothing reads the marker, so it draws correctly; the warning is false.
       where     — preview-pool.tsx (pending/hard timer); build-runtime.js CHART_FAMILY_STUB selector.
       done when — (a) a measured cause for a slot pending past 4 s, fixed or bounded with evidence at 390px;
                   (b) the stub selects charts by what marks a chart (the meta name), not a bare class, and a
                   `list principles bullet` slide logs nothing.
```
