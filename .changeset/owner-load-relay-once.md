---
---

The owner says a thing once. When the command center relays the owner's own words about a PR parked at the merge gate, and they name it as `#N` ("can we fix #4084 and get it to very high?"), the worker takes the branch back with `npm run baton -- take --relay`, without asking the owner again. Words that hold, stop, merge or approve never free a PR, and a merge still needs the owner's merge word. Words must send work on (fix, raise, continue); a question or a remark frees nothing. The `npm run -s` forms of the relay commands are pre-approved.
