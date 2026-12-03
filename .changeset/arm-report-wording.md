---
---

The merge gate's report after it arms a batch now leads with the outcome in plain words: `ARMED, not an error`, `NOTHING ARMED, not an error`, `PARTLY ARMED` or `ARM FAILED`. The harness still shows the report as a hook error, because the gate refuses the typed command and arms in its place, so the first words carry the meaning. Contract: `engineering/workflow/merging.md` §Merging.
