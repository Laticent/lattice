---
origin: 3680
priority: P1
recorded: 2026-11-30
area: infra
severity: medium
swimlane: engineering/workflow/communication.md §Merges
deferred: off-path — a hook change is the owner's call (CLAUDE.md SECOND FILTER)
---

# The merge-question hook still lets a merge question share a dialog

why now   — #3680 makes "the merge question goes in a dialog of its own" a rule (owner's draft,
            2026-11-30: a mixed dialog voided an answer). `.claude/hooks/merge-question-gate.mjs`
            (#3668) checks each merge question's shape and heads but passes a call that mixes one
            with other questions, so the rule rests on the text alone.
where     — .claude/hooks/merge-question-gate.mjs (its header says a merge question may share a call);
            test/unit/tools/merge-question-gate*.test.js.
done when — the owner decides; if yes, the hook refuses an AskUserQuestion call holding a question that
            starts "Which PRs should merge?" plus any other question, and its test replays a mixed call.
evidence  — the hook refusing a mixed call, and passing a lone merge question.
verify    — tier 1 checker, because it edits a hook.
