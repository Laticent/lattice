---
---

The owner's `take over <branch>` or `release #N`, typed once in the command center, now frees a branch without being typed again in the session that takes it. `npm run baton -- take --relay` checks the relayed word at its source: the session saves its own `get_event` and `list_sessions` results, and the tool takes the baton only if the event is the owner's typed turn in the one live command center, the words match in full, and the word is newer than the branch tip. Anything else frees nothing (`tools/relay-word.js`).

A finished worker now runs `npm run done-check`, which reads what the harness reads for `unpushed_work` after pruning stale remote refs, plus extra worktrees and a held baton; a rotating worker releases its baton before `done`, and the command center's archive check keeps any session that still holds one. Self-archive is verified (#3657's worker archived itself).

The merge question always ends with a neutral "None yet" option, which the merge gate reads as "merge nothing", so a single ready PR no longer builds a one-option question. A PR at one head and card level is asked about once: `tools/merge-question.mjs` keeps a ledger and leaves out a PR it already asked about. A new hook blocks a merge question the merge gate would misread before the owner sees it, and a merge answer is bound to the head it showed: if the PR moved, the merge is refused. Desks and workers ask the owner only through the command center, with questions that stand alone in the dialog.

Contract: `engineering/workflow.md` §Relay, §Merging, §❓ Decision card and §Desks.
