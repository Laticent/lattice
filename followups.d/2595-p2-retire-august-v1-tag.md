---
origin: 2595
priority: P2
recorded: 2026-10-07
area: infra
severity: medium
swimlane: engineering/decisions/2026-10-07-first-npm-release.md
---

# Slice D: retire the August v1.0.0 tag

why now   — the recut 1.0.0 needs the v1.0.0 name, or per-package tags must explain the old one.
where     — the v1.0.0 tag (5979ae9) and its GitHub Release; the plan's §2 ruling 1 and §5 D.
done when — Release 367506518 and tag v1.0.0 no longer exist; no v0.9.0 is kept (owner, 2026-12-27,
            "Delete it, no rename"). `retire-august-tag.yml` does both; the owner's pick is the go-ahead.
evidence  — the GitHub releases API listing before and after.
verify    — tier 0, after the owner's go-ahead.
