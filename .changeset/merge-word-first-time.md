---
---

The owner's first merge word now works.

- **Any natural form, in any session.** `merge 3755`, `merge #3755`, `merge 3755 3754` and `merge #3755, #3754` all count. This works even when the session never showed the PR's head: the owner may have seen it on the command center's digest or on GitHub.
- **A pick in the merge dialog counts.** It counts even when the session's permission mode accepts the dialog on its own. It used to count only when the harness recorded the permission as given in person. Only a call whose `answers` the session filled in itself never counts.
- **One check stays.** When nothing in the session showed the head, the merge gate (`.claude/hooks/owner-merge-gate.mjs`) reads the PR's head from GitHub when the call runs. It merges only if the newest 🚦 card names that head. The card must come from the owner's account, never edited, and posted before the owner's word. A PR that changed after its card was graded refuses, in one line. arm-batch pins that head and reports `armed at <sha>`.

No package changes, so this changeset bumps nothing.
