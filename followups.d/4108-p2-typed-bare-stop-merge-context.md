---
origin: 4108
priority: P2
recorded: 2026-12-18
area: infra
severity: low
swimlane: engineering/workflow/merging.md §Merging
deferred: blocked — waits on the owner's choice, asked on #4108 on 2026-12-12 and not yet answered
source: https://github.com/Laticent/lattice/pull/4108
---

# A typed stop that names no PR still stops every merge, in any context

why now   — Rule 7 in `merging.md`: a typed message that opens with a stop and names no PR ("stop", "hold on,
            fix the hold gate") takes back every live approval, whatever it was about. #4108 measured the
            alternative on 59 typed owner messages: counting a bare stop only in a merge context gave 0 false
            stops. The cost is that a bare "stop!" typed outside a merge context would be lost. #4211 (stop
            words used as names read as talk) and #4237 (a small model reads borderline sentences) cut false
            stops since, but neither covers a clear stop word in a message about something else.
where     — `tools/cabina/core/approval.mjs` (`revocations`) and `tools/cabina/core/words.mjs`, rebuilt into
            `.claude/hooks/owner-merge-gate.mjs`; rule 7 of `engineering/workflow/merging.md`.
done when — the owner picks a rule, and the gate, rule 7 and the gate's tests follow it; or the owner keeps
            today's rule and this note is deleted.
evidence  — the 59-message count re-run on the owner's recent messages, before and after.
verify    — one `checker`, because the change is in the merge gate.
