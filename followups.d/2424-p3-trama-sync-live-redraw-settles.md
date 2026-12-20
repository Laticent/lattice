---
origin: 2424
priority: P3
recorded: 2026-09-28
area: chart
severity: low
swimlane: engineering/decisions/2026-09-27-trama-graph-chart-library.md
---

# A live preview with no worker still redraws from the remembered fit

```text
  P3 · [no ticket] Settle a synchronous live redraw from a cold fit, as the worker path does.
       why now   — #2424 made a graph chart's drawing at rest a function of its text and
                   stage: the worker path's SETTLE fits from a cold start once the author
                   pauses, and 30 of 30 typed paths on the real Studio now match a paste and
                   the CLI export. A host that blocks blob workers falls back to drawing in
                   place on every edit, and that path still starts its fit from the scale it
                   remembers, so its drawing at rest can differ slightly from the export.
                   The same warm path runs when the worker dies mid-session (it falls back
                   to drawing in place for good) and while dagre's script has not loaded yet.
                   Every tested host has a worker, so no tested surface regressed.
       where     — docs/src/lib/trama/pipeline.ts: the synchronous branch of `draw` (after
                   `liveWorker()` returns null) and the SETTLE in the live branch.
       done when — with `document.__<p>Worker` forced to null, the determinism run
                   (paste, reload, key by key, bursts) gives one drawing, without a
                   keystroke paying for a cold fit on the editor's thread.
       evidence  — the determinism run's table for the no-worker arm, before and after.
       verify    — tier 1.
```
status    — narrowed 2026-12-18 (backlog pass 4): a no-worker cold-fit settle landed
            (`docs/src/lib/trama/pipeline.ts:876`). Left: run the determinism suite with the worker forced to null
            (paste, reload, keys, bursts) and pin one drawing.
