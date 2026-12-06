---
---

The owner's `stop` now reaches a PR waiting in the merge queue: `node tools/stop-merges.mjs [N…]` turns auto-merge off and takes a queued PR out of the queue as a draft, since GitHub clears a queued PR's auto-merge flag and a bare disarm missed it. `tools/arm-batch.mjs` does not arm a PR whose head moved or was pushed (or force-pushed) in the two minutes before the run, and disarms one whose head moves while it arms, drafting it when it is already queued, so a push between the merge gate's check and the arm is never armed (owner, 2026-12-06, Workflow 1.0; both found by the red team). A stop does not pause the nightly golden bless (owner, 2026-12-06).
