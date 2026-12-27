---
origin: 4581
priority: P1
recorded: 2026-12-27
area: website
severity: medium
deferred: off-path — a new site route with its own budgets and screenshots; the owner asked for it as a separate PR after this one merges
swimlane: engineering/development/docs-site.md
source: https://github.com/Laticent/feybon/pull/4581
---

# A feybon.com page for each release's notes

```text
  P1 · [no ticket] /releases/<version>/ page built from release-notes/<version>.md
       why now   — feybon.com links to no release or release notes; GitHub is reached only at the
                   repo root (footer "GitHub"). The owner approved the page on 2026-12-27, to
                   start after #4581 merges, as its own PR from main.
       what      — a generic route that renders release-notes/*.md (one source, no copy), a
                   "What's new" footer link, the hero image served from our own site.
       done when — no startup JavaScript added, route budgets held, 390/820/1440 screenshots in
                   light and dark, site tests, carded to the owner.
       owner     — session_01DPMMjJi6dgXqFx2cBWMEHt (picard), after #4581 merges.
```
