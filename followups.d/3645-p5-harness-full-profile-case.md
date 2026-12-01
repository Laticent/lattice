---
origin: 3645
priority: P5
recorded: 2026-11-30
area: website
severity: medium
swimlane: engineering/decisions/2026-11-29-studio-startup-3644-findings.md
deferred: blocked — lands in its own PR from main after PR 3662 (the startup harness) merges; its owner declined it in 3662 because new seeding code would restart that PR's evidence run
source: https://github.com/Laticent/lattice/pull/3645#issuecomment-7266986591
---

# Add the full-profile case to the Studio startup harness

```text
  P5 · [no ticket] land DECKS=full in docs/scripts/startup-bench.mjs
       why now   — the owner asked whether startup grows with stored data; the case measured it on PR 3645
                   (30 decks x 25 versions, 40 library photos, chat threads, settings, a fake OpenRouter key)
                   and found a pre-existing saved-slide reset (3645-p4). It lives only in a sandbox copy and
                   in a message to PR 3662's session; nothing in the repo can rerun it.
       where     — docs/scripts/startup-bench.mjs (after PR 3662 merges): `DECKS.full`, `seedFullProfile`,
                   `primeFullProfile` (openrouter.ai blocked with CDP Network.setBlockedURLs, not page.route,
                   which switches off the HTTP cache), and a `seen` field on wrong-slide timeouts.
       done when — `DECKS=full` runs both arms green on desktop and phone, and the seeded fake key passes the
                   HARD RULE #24 gate (it starts with `sk-or-v1-`: build it from parts, or pick a shape the
                   gate allows, and say why in the PR).
       evidence  — one A/B run's JSONL and summary in the PR body.
       verify    — tier 0: a benchmark harness, no product code.
```
