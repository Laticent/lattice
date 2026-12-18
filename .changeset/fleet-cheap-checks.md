---
---

`npm run baton -- status` now reads the branch from GitHub's compare API instead of fetching it: about 2 s, where `git fetch origin <branch> main` in a shallow clone took 123.6 s and timed out a tool call. `take` still fetches, and `status --git` reads the old way. A brief now confirms itself: its last line asks the worker to send `ack` to its parent, and a command center or desk with no ack checks `get_session` instead of reading the worker's transcript with `list_events`, which cost 40k–370k characters per check (`engineering/workflow/communication.md` §Briefs, rule 3).
