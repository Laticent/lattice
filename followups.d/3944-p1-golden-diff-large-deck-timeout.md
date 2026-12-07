---
origin: 3944
priority: P1
recorded: 2026-12-07
area: infra
severity: medium
swimlane: engineering/gotchas/ci.md
deferred: off-path — the golden-diff CI job, a CI change the owner chose to log, not fix, on #3944
---

# golden-diff times out on any PR that touches system-design-foundations

why now   — on #3944, `golden-diff` was cancelled at its 25-minute job cap on both heads
            (`c8912ca`, `a0da282`). The PR edits `examples/system-design-foundations.md`, so
            `--render-affected` renders that 234-page 4K deck. Renders 1–38 finished by about the
            12-minute mark; deck 39 then hung inside ImageMagick `compare` until the cap. One local
            render of the deck alone takes 2m38s. The tool also re-renders the base and diffs every
            page a second time. The job is advisory, but the before/after comment a reviewer relies
            on is lost for every such PR.
where     — tools/golden-diff.mjs (renderAndCompare: pixelDiff vs main, then a base render and a
            second pixelDiff); .github/workflows/ci.yml golden-diff `timeout-minutes: 25`.
done when — a PR that changes one slide of system-design-foundations gets a golden-diff verdict
            and before/after comment inside the job cap.
evidence  — a golden-diff run on a branch that edits one slide of the deck, finishing under the cap.
verify    — tier 1 checker, because it changes what a CI job checks.
