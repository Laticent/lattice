---
origin: 3523
priority: P1
recorded: 2026-12-18
area: infra
severity: medium
swimlane: docs/scripts/ios-safari/run.sh
deferred: blocked — the owner put the recorders after 1.0 (2026-12-12, event 6cae255d, "After 1.0 (Rec.)"); #3523 closed with its branch kept as reference
source: https://github.com/Laticent/lattice/pull/3523#issuecomment-7412563881
---

# Record host load and the simulator log for a whole iOS run

why now   — The iOS Simulator suites still stall, and each stall is worked around probe by probe. #3523 found that
            Safari held a tap 9.9 s with no page work: the simulator is starved, not the page. Its whole-run
            recorders (host `top` samples, the simulator log read in `run.sh`, `PREVIEW_DIAG`) never landed.
            Without them, a red run on the free runner cannot name what starved it. `3304-p2` waits on this.
where     — `docs/scripts/ios-safari/run.sh` and the platform-suites workflow; #3523's diff on branch
            `claude/ios-tap-stall-trace` for reference. One PR, one commit, on a new branch from `main`, for the
            📱 devices desk. No runner-size change: #3580 settled that.
done when — a dispatched platform-suites run uploads host `top` samples and the simulator log as artifacts.
evidence  — one dispatched run's artifacts.
verify    — one `checker`; the workflow step change needs the owner's word (SECOND FILTER: a CI step).
