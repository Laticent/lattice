---
---

The merge gate learns three words, and stops misreading two kinds of message (owner, 2026-12-06, Workflow 1.0):
- `afk` is a standing "merge all very high": until `back`, a full stop or 12 hours, the command center arms through arm-batch every PR whose newest 🚦 card passes `tools/merge-eligible.mjs`'s card rules (the owner's account, unedited, VERY HIGH, MERGE, graded by a checker, naming the current head) on a PR the owner opened. A bot's PR, and a PR the owner stopped by name or with "hold them", are never covered.
- `revert #N` lets `node tools/revert.mjs N --arm` revert #N's squash commit, open the revert PR and arm it, but only when its head is exactly that revert. A revert that conflicts, or a PR that was not squash-merged, stops with one line.
- A delayed or maybe word approves nothing: "maybe merge #N", "merge #N later", "merge #N jk", "the merge #N …". An explanation after a comma ("merge #N, it fixes the broken export"), carve-outs and group words work as before.
- A search for merged PRs is no longer refused: the gate counts a shell expansion only where the shell makes one (nothing in single quotes; only `$` and backticks in double quotes). It never guesses a method from text, so a write dressed as a read is refused as before.

`afk` is no longer a retired word; `good night` still is.
