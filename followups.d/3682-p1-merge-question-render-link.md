---
origin: 3682
priority: P1
recorded: 2026-11-30
area: infra
severity: medium
swimlane: engineering/workflow/communication.md §Merges
deferred: off-path — a change to tools/merge-question.mjs and both gates' tests; #3682 is docs only
---

# The merge question cannot carry a link to a visual PR's renders

why now   — the owner (2026-11-30): "i need to see them first. i would appreciate a link to the
            session to decide." #3682 puts the renders link in a sign-off question's text, but the
            merge question is built by tools/merge-question.mjs and read by owner-merge-gate.mjs and
            merge-question-gate.mjs, so for now its link sits in the chat line before the dialog,
            which the owner may not see beside the dialog.
where     — tools/merge-question.mjs (option description), .claude/hooks/merge-question-gate.mjs,
            test/unit/tools/owner-merge-gate.test.js.
done when — the builder takes an optional `renders` URL per PR and puts it in that option's
            description, both gates still read every pick as meant, and a test replays a visual PR.
evidence  — a built question with a renders link, passing the question gate.
verify    — tier 1 checker, because it touches the merge gate's inputs.
