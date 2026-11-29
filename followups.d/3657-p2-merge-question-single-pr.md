---
origin: 3657
priority: P2
recorded: 2026-11-29
area: infra
severity: medium
deferred: off-path — #3657 does not touch the merge question; it was graded without this tool
swimlane: engineering/workflow.md §Merging; .claude/skills/fleet/SKILL.md step 6
source: https://github.com/Laticent/lattice/pull/3657
---

# The merge question with one PR has one option, and AskUserQuestion needs 2 to 4

why now   — On 2026-11-29 `tools/merge-question.mjs` built a one-option question for a single PR, and
            the command center had to add a second option by hand. The same day, a label built from a PR
            title that contained "hold" voided an owner's answer; the builder strips holding words, but
            only for sessions that use it.
where     — `tools/merge-question.mjs` (the options builder), its unit test, `.claude/skills/fleet/SKILL.md`
            where the merge question is asked.
done when — the builder always appends a neutral non-merge option ("None yet", description "Leave it open
            for now.") with no holding word in any merge label, the parser preflight
            (`answerApproves`) accepts it, a test covers a single PR, and the fleet skill says every merge
            question goes through the builder.
evidence  — the test's output for one PR: two options, and a "None yet" answer that merges nothing.
verify    — `node --test` on the merge-question test; build the question for one PR and read it.
