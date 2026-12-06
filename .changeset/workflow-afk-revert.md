---
---

The merge gate learns three words, and stops misreading two kinds of message (owner, 2026-12-06, Workflow 1.0):
- `afk` is a standing "merge all very high": until `back`, a full stop or 12 hours, the command center arms through arm-batch every PR whose newest 🚦 card passes `tools/merge-eligible.mjs`'s card rules (the owner's account, unedited, VERY HIGH, MERGE, graded by a checker, naming the current head). A bot's PR, and a PR the owner stopped by name or with "hold them", are never covered.
- `revert #N` lets `node tools/revert.mjs N --arm` revert #N's squash commit, open the revert PR and arm it, but only when its head is exactly that revert. A revert that conflicts, or a PR that was not squash-merged, stops with one line.
- A delayed or maybe word approves nothing: "maybe merge #N", "merge #N later", "merge #N jk", "the merge #N …". An explanation after a comma ("merge #N, it fixes the broken export"), carve-outs and group words work as before.
- A read-only GitHub call never counts as a merge, so a search for merged PRs is no longer refused; nothing dressed as a read (a comment, a quoted `-X GET`, curl's `--next`) gets through.

`afk` is no longer a retired word; `good night` still is.
