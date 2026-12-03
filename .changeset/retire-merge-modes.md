---
---

The merge modes are gone: what is safe to undo merges on its own, and one whole-message `stop` holds every merge until `go`.

- **No mode words.** `auto on` / `auto off`, `turbo on` / `turbo off`, `/desk-night` with "good night" or "afk", and the `/turbo` shortcut are retired, with the night and turbo skills. A word inside an ordinary sentence used to switch auto mode off without telling anyone; now no word in a sentence changes anything.
- **The safe-to-undo flow.** In the command center, the merge gate (`.claude/hooks/owner-merge-gate.mjs`) lets the session merge any PR that `tools/merge-eligible.mjs` (renamed from `tools/night-eligible.mjs`, same rules and roots) finds eligible: the owner's own PR, a checker-graded VERY HIGH card on its current head (or a narrow HIGH), green, not ejected, and only paths outside the control plane and every visual surface. The owner's whole-message `hold #N`, or a merge question about #N answered without it, holds that PR for a day.
- **The merge brake.** `stop`, `halt` or `pause`, as the whole message, holds every merge at once, the owner's own word included; `go`, as the whole message, lifts it. The brake lives on GitHub as the `merge:stop` label on a "Merge brake" issue (`tools/merge-brake.mjs status|stop|go`), so a command-center rotation carries nothing. The gate runs `go` only after the owner's own `go`, and refuses any other shell write to the label; a brake it cannot read refuses every merge.
- **A check that keeps them gone.** `tools/retired-words.mjs`, run by its unit test, fails on any retired word left in a skill, a doc, a tool or a workflow test.
- **The command center's role card.** `engineering/roles/command-center.md` is the first slim role card: what the command center owns, the words it acts on, and what it never does.

No package changes, so this changeset bumps nothing.
