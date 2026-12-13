---
title: 🖥️ Studio Desktop Release Desk
owner: John Luke Picard · session_01DPMMjJ97mSSaeVUXV6uF2R
branch: feat/studio-desktop-release
pr: 4138
role: worker
desk: none
tags:
  - area:studio
  - line:studio-desktop-release
  - plan:issue-4024
line: desktop-release
state: working
updated: 2026-12-13T18:33:40Z
budget: 0 agent runs (Opus)
goal: Linux Print fits the slide; the app updates itself (D2)
waits_on: owner — updater public key; CI-run choice (❓
unblocks: D3 desktop.yml, first lattice-studio-desktop-v tag
---

## Where it stands
P1 (Linux Print) built and verified on the installed debug .deb under Xvfb: Print opens a 6-page PDF, US Legal landscape (1008x612 pt), one whole slide per page, in the system PDF app. Root cause: WebKitGTK 2.52 ignores @page size and margin, prints landscape page setups blank, and does not break pages between flex items; probe scripts in the session scratchpad. P2 (D2 updater) not started.

## Open questions
None.

## Next steps, in order
1. **P2 · D2 auto-update**
   - why: owner wants auto-update in release one
   - where: lib.rs, tauri.conf.json, a lazy prompt
   - done when: an old AppImage updates itself
   - evidence: screenshots before and after
   - verify: AppImage here; test key only
2. **P3 · card and checker for #4138**
   - why: merge ask needs a graded card
   - where: PR #4138
   - done when: card posted on the PR
   - evidence: checker grade on the head
   - verify: npm run queue:precheck

## Gotchas met
- WebKitGTK print signal: a handler that calls op.print() itself prints the MAIN frame; only the default handler prints the iframe that asked.
- Drive the app with tauri-driver (cargo install tauri-driver) + apt webkit2gtk-driver; WebDriver element click, not a JS .click(), on the Share sheet items, and wait for their spinners.

## Do not
- Push to a branch another session holds (HARD RULE #31).
