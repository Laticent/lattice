---
origin: 4645
priority: P1
recorded: 2026-12-27
area: infra
severity: low
swimlane: RELEASE.md §How the workflow works
deferred: blocked — a CI change is the owner's call (CLAUDE.md SECOND FILTER); file it, do not change the workflow
---

# Pin npm in release.yml

why now   — Release (prepare) runs Node 22's bundled npm 10, which dropped 16 `"libc": [...]` lines from
            package-lock.json in #4634 (`release: v1.0.0-rc.2`). The next install with npm 11 adds them back,
            so every release commit churns the lockfile.
where     — .github/workflows/release.yml, before the step that refreshes package-lock.json.
            release-publish.yml already pins `npm install --global npm@11.21.3` ("Upgrade npm for trusted publishing").
done when — release.yml installs the same pinned npm as release-publish.yml, and a Release (prepare) dry run
            leaves the `libc` lines in package-lock.json.
evidence  — `git diff` of package-lock.json after a prepare run: no `libc` lines removed.
verify    — tier 0 after the owner's go-ahead; the next Release (prepare) run is the real surface.
