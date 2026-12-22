---
origin: 4466
priority: P3
recorded: 2026-12-22
area: engine
severity: low
deferred: large — each refusal in the trust check needs its own proof that a per-slide answer equals the whole-body one (its setext test can match across a slide boundary), the size of a slice of its own
swimlane: engineering/decisions/2026-12-21-typing-latency-census.md
source: https://github.com/Laticent/lattice/pull/4466
---

# The slice route's trust check still reads the whole deck on every key

```text
  P3 · [no ticket] answer positionIsTrustworthy per slide, as #4466 did for the deck-context checks
       why now   — after #4466 the deck-context checks re-read one slide per key, but
                   supplyablePosition still runs positionIsTrustworthy over the whole body:
                   the pane-marker count, the setext-heading test and the per-chunk heading
                   count. Node, 1,000-slide gallery deck: about 7 ms per key
                   (pane 1.5, setext 2.5, split directive 1.1, headings 1.3).
       where     — lib/diagnostics/slice-equivalence-core.mjs positionIsTrustworthy.
       catch     — the setext test (`text` over a `---` line) can match across a slide
                   boundary, and the body test refuses on shapes the engine splits on
                   (an html block over `---`), so per-chunk answers can differ from the
                   whole-body one. Keep the refusals exactly; memo per chunk only what is
                   chunk-local (the heading count, the pane markers), and prove it with the
                   same oracle tests #4466 added.
       done when — a one-slide edit re-reads one chunk in the trust check, answers equal to
                   the uncached ones over the corpus and seeded edits.
       evidence  — census before/after (`node tools/typing-latency-census.mjs 1000 chromium`).
       verify    — tier 1 checker.
```
