---
origin: 2595
priority: P3
recorded: 2026-10-07
area: infra
severity: medium
swimlane: engineering/decisions/2026-10-07-first-npm-release.md
---

# Slice F: weekly fully automatic releases

why now   — the owner's ruling 4; until it lands, every release is a manual dispatch.
where     — release.yml (a schedule trigger), the version PR's auto-merge, CLAUDE.md rule 7's list
            of PRs that merge themselves; the plan's §5 F. The OIDC publish step is done: release-publish.yml
            upgrades npm for trusted publishing (the PR that closed #3471's follow-up), and RELEASE.md
            § Trusted publishing has the owner's npmjs.com steps.
done when — two consecutive weekly runs: one that releases, one that no-ops with no changeset.
evidence  — the two workflow runs and the published versions.
verify    — tier 1 checker, because it adds a scheduled trigger that publishes without a human.
