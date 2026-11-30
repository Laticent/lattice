---
origin: 3661
priority: P7
recorded: 2026-11-29
area: infra
severity: medium
swimlane: engineering/workflow.md §Merging
deferred: off-path — a new hook is a control-plane change the owner decides
---

# Merge questions are still written by hand, and one in four voided the owner's answer

why now   — calibration of tools/fleet-sim.mjs against the real command center
            (session_01DPMMjHmLaEFafCbVsVN52d, 20:08 to 21:41 UTC on 2026-11-29): 4 merge
            questions, and 1 was voided. At 20:37:01 the label "merge #3655 shape hold warns"
            carried "hold", so the gate read no approval and the owner was asked again 53 seconds
            later. The #3661 question at 21:38 was hand-built too (a "None yet" option and a long
            description). `tools/merge-question.mjs` strips holding words and would have built
            neither. The simulator assumes the helper is always used, so it shows 0 voids.
where     — engineering/workflow.md §Merging ("No session writes it by hand"); no machine checks it.
done when — the owner decides whether a PreToolUse hook on AskUserQuestion runs the helper's
            `verify` on any question that starts "Which PRs should merge?" and blocks one the gate
            would misread; then the voided-answer scenario models the hook.
evidence  — the command center's events at 20:37:01 and 20:37:54 (two answers for #3655).
verify    — a hand-written question with "hold" in a label is refused before the owner sees it.
