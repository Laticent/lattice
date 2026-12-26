---
origin: 4566
priority: P3
recorded: 2026-12-26
area: infra
severity: low
deferred: blocked — workflow files are the owner's call (release desk brief, 2026-12-26); the command center asked for a follow-up, not an edit
swimlane: engineering/decisions/2026-10-07-first-npm-release.md
source: https://github.com/Laticent/feybon/pull/4566
---

# The release-publish.yml header still counts twelve libraries

```text
  P3 · [no ticket] recount the header comment in .github/workflows/release-publish.yml
       why now   — #4566 recounted the release docs: the engine plus thirteen libraries, fourteen
                   packages, since Cartiglio joined PUBLISH_SET (#4011). The workflow's header
                   comment ("PUBLISH_SET (the engine and twelve libraries)") was left alone.
                   Deferred, blocked: workflow files are the owner's call, and the command center asked for a follow-up, not an edit.
       where     — .github/workflows/release-publish.yml, the "What publishes" header comment.
       done when — the header comment counts 13 libraries and 14 packages.
       evidence  — the diff; a comment change runs nothing.
       verify    — grep -n "twelve" .github/workflows/release-publish.yml prints nothing.
```
