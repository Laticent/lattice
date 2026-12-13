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
updated: 2026-12-13T19:18:10Z
budget: 0 agent runs (Opus)
goal: Linux Print fits the slide; the app updates itself (D2)
waits_on: owner — updater public key; CI-run choice (❓
unblocks: D3 desktop.yml, first lattice-studio-desktop-v tag
---

## Where it stands
P1 (Linux Print) built and verified on the installed debug .deb under Xvfb: Print opens a 6-page PDF, US Legal landscape (1008x612 pt), one whole slide per page, in the system PDF app. Root cause: WebKitGTK 2.52 ignores @page size and margin, prints landscape page setups blank, and does not break pages between flex items; probe scripts in the session scratchpad. P2 (D2 updater) built and verified with a throwaway test key: a v0.1.0 AppImage replaced itself with v0.1.1 from a local feed and restarted; a .deb install shows Download. tauri.conf.json carries the placeholder key OWNER_PUBLIC_KEY_PENDING; version.mjs refuses a release until the owner's public key replaces it.

## Open questions
None.

## Next steps, in order
1. **P1 · owner key into tauri.conf.json**
   - why: release one must verify updates
   - where: plugins.updater.pubkey
   - done when: version:from-tag accepts a tag
   - evidence: the placeholder test fails
   - verify: node --test desktop-version
2. **P2 · card and checker for #4138**
   - why: merge ask needs a graded card
   - where: PR #4138
   - done when: card posted on the PR
   - evidence: checker grade on the head
   - verify: npm run queue:precheck

## Gotchas met
- tauri-plugin-updater is pinned ~2.12: 2.13+ pulls Tauri 2.12. A plugin config makes generate_context! need serde_json.
- Updater e2e: build with --config (test pubkey, http feed, dangerousInsecureTransportProtocol, createUpdaterArtifacts) and TAURI_SIGNING_PRIVATE_KEY; serve latest.json with python http.server; drive the AppImage with tauri-driver.
- WebKitGTK print signal: a handler that calls op.print() itself prints the MAIN frame; only the default handler prints the iframe that asked.
- Drive the app with tauri-driver (cargo install tauri-driver) + apt webkit2gtk-driver; WebDriver element click, not a JS .click(), on the Share sheet items, and wait for their spinners.

## Do not
- Push to a branch another session holds (HARD RULE #31).
