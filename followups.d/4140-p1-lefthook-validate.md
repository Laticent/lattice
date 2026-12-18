---
origin: 4140
priority: P1
recorded: 2026-12-13
area: infra
severity: low
swimlane: engineering/development.md
deferred: off-path — lefthook.yml is a hook config, which is the owner's call (SECOND FILTER)
source: https://github.com/Laticent/lattice/pull/4140
---

# `lefthook validate` rejects the config over the parked pre-push stage

why now   — `npx lefthook validate` fails with "pre-push-disabled: Value is null but should be
            object" (`lefthook.yml:66`). The parked `pre-push-disabled` key holds only comments, so
            it parses as null. Found by #4140's maker-checker; lefthook 2.2.4 and 2.3.2 both fail
            the same way, and `lefthook dump` is byte-identical between them, so the hooks still run.
            Any future lefthook that enforces the schema at install would stop every hook.
where     — `lefthook.yml` §pre-push-disabled: give the key an empty object (`pre-push-disabled: {}`
            plus the comments, or a `commands: {}` body), or move the parked jobs into a comment block.
done when — `npx lefthook validate` exits 0 and `lefthook dump` is unchanged apart from that key.
evidence  — `npx lefthook validate` output before and after; `lefthook dump` diff.
verify    — tier 1 checker; the owner's word on the hook change.
