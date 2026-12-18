---
title: "🛡️ Desktop: Tauri 2.12 + current updater (clears zip advisories)"
owner: James Tiberius Kirk · session_015KSkL58zK9YdzdkT7Mu1Q7
branch: desktop/tauri-2-12
pr: 4299
role: worker
desk: none
tags:
  - config:session-created
  - desk:security
  - origin:desk-security
line: desktop-tauri-2-12
state: working
updated: 2026-12-18T05:04:15Z
budget: 1 agent run (Opus)
goal: the desktop app on Tauri 2.12, zip 9 (alerts
waits_on: PR A, the desktop CI job (#4295)
unblocks: none
---

## Where it stands
Tauri 2.11.6 -> 2.12.7, updater 2.12.0 -> 2.14.1 (zip 4.6.1 -> 9.10.0), opener 2.7.3, dialog 2.8.4, cookie
0.18.4, CLI 2.12.6. Linux: clean build, 9/9 tests and a .deb bundle pass; logs in artifacts/measurements/.

## Owner answers
- event 86e2a776-189c-4d9e-8e9b-2207a659a4f3 (via command center, relayed by desk:security): Q3, the desktop zip alerts #258–260: "Bump Tauri now (Recommended)". Start one session to move the desktop app to Tauri 2.12 plus the current updater (one checker; desktop build verified on its real CI job).
- event 09efe408-e7e9-4ae2-960d-c7f0483fdaf6 (via command center, relayed by desk:security): To "add a desktop build job to CI, or merge the Tauri bump on the container build alone?": "Add a desktop CI job (Recommended)"

## Unverified
- macOS and Windows: no build here; their cfg blocks were checked against the new APIs only.
- The app at run time on any OS: no window was launched.

## Open questions
None.

## Next steps, in order
1. **P1 · Build on the desktop CI job**
   - why: the owner wants the bump verified on its real CI job
   - where: PR A (#4295) lands first, then this PR runs it
   - done when: `desktop build (Linux)` is green on this PR's head
   - evidence: the job's run link
   - verify: list this PR's check runs

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
