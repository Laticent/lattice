---
---

The owner's `stop` now reaches a PR waiting in the merge queue: `node tools/stop-merges.mjs [N…]` turns auto-merge off and takes a queued PR out of the queue as a draft, since GitHub clears a queued PR's auto-merge flag and a bare disarm missed it. `tools/arm-batch.mjs` re-reads every PR it arms and disarms one whose head moved, or was pushed in the two minutes before the run, so a push between the merge gate's check and the arm is never armed (owner, 2026-12-06, Workflow 1.0; both found by the red team). A full stop also sets the repository variable `MERGE_STOP`, and the nightly golden bless does not arm itself while it is set; `node tools/stop-merges.mjs --clear` removes it on the owner's next merge word (owner's option A).
