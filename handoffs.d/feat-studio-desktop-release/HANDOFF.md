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
line: studio-desktop-release
state: working
updated: 2026-12-13T18:31:12Z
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
1. **P1 · Linux Print: paper matches the slide**
   - why: WebKitGTK ignores CSS @page size; GTK defaults to A4, cutting every slide's right edge
   - where: desktop/src-tauri/src/lib.rs (connect_print + PageSetup), docs/src/lib/platform.js, deck-export.js exportPrint
   - done when: Print to File from the .deb gives 960x540 pt pages for a 1280x720 deck
   - evidence: pdfinfo before (595x842 A4) and after; page renders
   - verify: installed .deb under Xvfb here; probe in scratchpad reproduced A4 crop in WebKitGTK 2.52
2. **P2 · D2 auto-update (tauri-plugin-updater + lazy Studio prompt)**
   - why: owner wants auto-update in release one
   - where: desktop/src-tauri, a lazy Studio prompt; endpoint = fixed release lattice-studio-desktop-latest
   - done when: an old AppImage updates from a test release (test key until owner's pubkey)
   - evidence: screenshots before/after update
   - verify: AppImage here; deb/rpm get a link only

## Gotchas met
- WebKitGTK print signal: a handler that calls op.print() itself prints the MAIN frame; only the default handler prints the iframe that asked.
- Drive the app with tauri-driver (cargo install tauri-driver) + apt webkit2gtk-driver; WebDriver element click, not a JS .click(), on the Share sheet items, and wait for their spinners.

## Do not
- Push to a branch another session holds (HARD RULE #31).
