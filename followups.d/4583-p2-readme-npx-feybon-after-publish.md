---
origin: 4583
priority: P2
recorded: 2026-12-27
area: docs
severity: low
deferred: blocked — the names reach npm only at the next release, and this PR may not publish
swimlane: RELEASE.md
source: https://github.com/Laticent/feybon/pull/4583
---

# Add `npx feybon` to the root README once the unscoped names are on npm

```text
  P2 · [no ticket] advertise `npx feybon deck.md deck.pdf` in README.md's install block
       why now   — #4583 adds the unscoped `feybon` and `faybon` packages, but `npm view feybon`
                   is E404 until the next release publishes them and the owner approves the
                   staged first publish. Advertising the name on GitHub before we hold it would
                   send readers to whoever registers it first, so #4583 left the line out.
       do        — after `npm view feybon versions` lists a real version (not only
                   0.0.0-stage), add under `npx @laticent/feybon deck.md deck.pdf`:
                     # The unscoped `feybon` package forwards to the same CLI, at the same version.
                     npx feybon deck.md deck.pdf
       done when — the line is in README.md and `npx feybon --version` prints the release.
```
