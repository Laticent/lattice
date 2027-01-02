---
origin: 4786
priority: P3
recorded: 2026-12-30
area: engine
severity: low
swimlane: engineering/decisions/2026-10-14-engine-spine.md
deferred: off-path — it needs a change to the engine's own bundle, which #4786 leaves byte for byte as it was
source: https://github.com/Laticent/feybon/issues/4786
---
# Ask again for the engine's own lazy files when one gets lost

why now   — #4786 brings back every file the engine imports at its start, and the charts. The engine loads two more by itself,
            later: the splitter for a slide that is too long, and the Marp export. Those have no second try.
what was settled — found by reading, in the review of #4786: when the splitter gets lost, a long slide is drawn unsplit and only
            the console says so. Same on `main`. Not reproduced in a browser.
done when — a lost splitter is asked for again, in the second folder where there is one, and if that fails too the person sees it.
