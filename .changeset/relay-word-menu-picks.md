---
---

`npm run baton -- take --relay` now accepts the owner's pick in a command-center menu when the picked option's label is itself the command and names the branch or its PR, such as "Take over #4016 and #4013". A vague pick ("Yes, continue") still frees nothing, and the event is still read at its source: the receiving session also passes the command center's turns before it as `--ask`, which must hold the `AskUserQuestion` call with no pre-filled answer, and the answer must be exactly that question's options, so text typed under "Other" frees nothing. For `release all`, the 🔓 Release digest now only has to come before the owner's word, not be the command center's latest message; a newer digest replaces an older one, and a digest more than 7 days older than the word answers nothing (the command center posts a fresh one). Owner's decision, 2026-12-11; contract in `engineering/workflow/relay.md` §Relay, "The owner's word, relayed from the command center".

`release all` now frees only a PR named in the release digest's own list (its lines up to the first blank line), never one the same message names after it for merging or closing.
