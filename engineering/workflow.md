# Lattice — branching and feature workflow

This file is the index. Each topic lives in its own file under `engineering/workflow/`: open the one you need, then read it by section (`grep -n '^## ' <file>`). A `workflow.md §X` reference written before the split names the topic file that holds §X in the table below.

| When you need… | File | Sections |
|---|---|---|
| Starting work, the baton, handoff, rotation, checkpoints | [`relay.md`](workflow/relay.md) | Branch naming · Starting a feature · Working on multiple features in parallel · Relay · The living record · Session rotation · Signatures · Usage checkpoints · Checkpoint rules · The usage watch · The owner's word, relayed from the command center · What the baton does not do |
| Scoping a branch and batching slices into one PR | [`branches.md`](workflow/branches.md) | One feature, one branch · Batch a session's slices into one PR |
| A change a human can see: galleries, feature decks, sharing renders | [`decks.md`](workflow/decks.md) | The gallery decks · Feature decks · Authoring · Build · Iteration cycle · Share · Link the Cloudflare preview in the PR body · When the deck retires |
| Committing, changesets, the gates before a PR | [`before-pr.md`](workflow/before-pr.md) | Commit discipline · Changelog entries · Before opening a PR |
| A performance change or a refactor that must not move output | [`performance.md`](workflow/performance.md) | Performance · The bench tiers, and what each costs · What is guarded automatically, and what is not · A refactor that must not move output |
| Anything that spends the OpenRouter key | [`openrouter.md`](workflow/openrouter.md) | OpenRouter budget · Three things a stand-down must prove before it acts · What the stand-down does NOT fix: the silent night |
| A new authoring transform | [`renderers.md`](workflow/renderers.md) | Two-renderer rule |
| Iterating on an open PR and keeping it mergeable | [`open-pr.md`](workflow/open-pr.md) | Iterating on an open PR · Keeping an open PR mergeable while it waits · "CI passed" is no longer silent |
| The merge ask, the merge gate and the merge queue | [`merging.md`](workflow/merging.md) | Merging · Merge queue |
| Bot PRs, `AUTOMATION_PAT`, dependency updates, pruning stale branches | [`automation.md`](workflow/automation.md) | Automation vs. the main ruleset · The one thing that makes it possible: `AUTOMATION_PAT` · What this costs, and why the mirror is nightly · Dependency updates · Mechanics worth knowing before you automate against this · Branch prune |
| After a merge, going idle, a handoff; the layout all four cards share | [`post-merge.md`](workflow/post-merge.md) | Post-merge standup + continuation brief · Where the cards go · Both cards are always fenced · One layout for all four cards · The standup card · The continuation brief · The handoff issue |
| Before the code: the proof plan. Green PR: the 🚦 card, its grade and the raise loop | [`pre-merge-card.md`](workflow/pre-merge-card.md) | Pre-merge card · The confidence level is derived, not asserted · Proof plan first · The raise loop · Who grades · What the owner is asked · What the PR leaves behind · Growth · Fence |
| A decision is waiting on the owner | [`decision-card.md`](workflow/decision-card.md) | Decision card · When to post it · What goes on it, and what does not · The shape of one item · Writing it so anyone can act on it · Where it goes, and how it stays alive |
| Fanning out, the 🗺️ plan gate, the fleet board, desks | [`fleet.md`](workflow/fleet.md) | Plan gate · Fleet board · Desks |
| Issues, labels, the Definition of Ready, the backlog mirror | [`work-queue.md`](workflow/work-queue.md) | Work queue · Labels · Intake floor · The intake bar · Card lifecycle · Definition of Ready · What the queue actually looked like once someone measured it · backlog.d/ · Board setup |
| Who tells whom what: the owner's word, questions, merges, status, briefs | [`communication.md`](workflow/communication.md) | Communication protocol · Roles · The owner's word · Questions to the owner · Merges · Status · What the command center sends a desk · Briefs · Cost rules |
