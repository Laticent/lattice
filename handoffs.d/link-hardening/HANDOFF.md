---
title: "🛡️ Deck links: harden (schemes, lint, hover, new-tab, PPTX)"
owner: James Tiberius Kirk · session_015KSkL7zPURDDBdca9DMXnj
branch: claude/link-hardening
pr: 4352
role: worker
desk: none
tags:
  - line:link-hardening
  - area:security
  - area:export
line: link-hardening
state: working
updated: 2026-12-18T23:17:37Z
budget: 4 agent runs (Opus)
goal: safe deck links everywhere, PPTX included
waits_on: the owner (ceilings, PDF links, PowerPoint)
unblocks: none
---

## Where it stands
All five items on #4352; local gates green.

Four commits, one per item (items 1 and 3 share a kernel):
- 7839d65e: links go only to a slide, https, mailto or tel, and show their real address;
- a103a0ec: lint `link-text-address` and `link-refused`;
- 5506bbcc: one safe new-tab rule for every click;
- 3ae472af: PowerPoint keeps its links.

Every hook is green on each commit. 5244a1d5 answers the first CI run (quality gate, docs-test, CodeQL); the e2e spec reran 16/16 on it. The adversarial trio (red-team, inversion, checker) ran; every blocker and should-fix is fixed and regraded by the same checker. e2e `docs/e2e/link-safety.spec.ts` is 16/16 in Chromium and WebKit, each test run twice. Sign-off page: https://claude.ai/artifact/NBg7E3CausTYvAeGZfUXUt.

## Open questions
### Route-budget ceilings
lintCore is 1.2KB over its ceiling and the getting-started engine 1.3KB over, from the link lint rules and the engine's link rule. Put to the owner through desk:security: (a) raise both by 1.5KB in a small PR that merges first (recommended), (b) drop the lint rules, (c) redesign.

### PDF link color
The PDF draws Chromium's default link color (#0000EE light, #9E9EFF dark), because main's deck CSS colors no link. Lente A7's link tokens fix it. After they land, merge main in, re-render the PDF half and republish the sign-off page.

## Owner answers
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event fc7c8b97-9382-4e81-8c23-7797854046f0] Asked "Links in decks: harden them?", picked "Harden, no click prompt (Rec.)": allow only slide (#anchor), https, mailto, tel; lint a link whose text looks like a different address; show the real address on hover and long-press; the same safe new-tab rule (noopener, noreferrer) for every click including modifier clicks; fix PPTX links (they appear to be dropped). One Security Desk PR, export renders for the owner's sign-off. No "leaving the deck" prompt.
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event ffca7d51-0fca-4aec-ad52-15f6dbf733eb] Deck links sign-off: 1. PDF renders: "Let me look first" (no answer yet). 2. .pptx files: "Throwaway branch (Rec.)": push the four files to claude/link-hardening-signoff-files, no PR, delete it right after sign-off.
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 856a897a-c406-446d-bf78-a88423a815a6] (two iPhone screenshots of the renders page: cuoio PDF light, links in pure blue; cuoio PDF dark, links in periwinkle) "cuoio light and dark links in pdf look like this? why"
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 415adf8b-57d9-4093-8f4c-09b20e855c42] (iPhone screenshot of the renders page's "Editable PowerPoint, as LibreOffice draws it", cuoio light and dark slide 2, links in the deck's accent with underlines) "editable pptx looks right"

## Unverified
- PowerPoint and Keynote clicking the links: the owner's six checks, with the files on claude/link-hardening-signoff-files.
- Long-press on a real phone, and Lattice Studio Desktop (the tel: hand-off): the 📱 devices desk.

## Next steps, in order
1. **P1 · PowerPoint sign-off files**
   - why: the owner checks the links in PowerPoint itself
   - where: claude/link-hardening-signoff-files
   - done when: four .pptx pushed, URLs sent
   - evidence: each pushed file unzips to the tested relationships
   - verify: `node .scratch/pptx-links.js <file>` on each downloaded file
2. **P2 · Drive #4352 green and post the card**
   - why: the merge ask needs a conforming card (#28)
   - where: #4352
   - done when: CI green and the card posted
   - evidence: the CI run and the card comment
   - verify: `npm run queue:precheck`
3. **P3 · Re-render the PDF half on A7's link tokens**
   - why: the owner asked why PDF links are blue (event 856a897a)
   - where: merge main in once A7 lands
   - done when: the sign-off page shows themed links and the owner signs off
   - evidence: the republished renders
   - verify: look at both modes

## Gotchas met
- The pre-commit hook runs the whole unit suite (about 13 minutes) whenever lib/engine is touched, and it tests the working tree, not the index. A git worktree does not work around this: its symlinked node_modules resolve workspace packages to the main tree.
- A Playwright context route keeps the Stage window from ever setting `data-stage-ready` in Chromium; the Stage test routes nothing.
- Library packages (Calco) may not call `new Function`; a resolver is passed to a page as data (`readLinks`), not as source.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Add link color in this PR: that's Lente A7's line (#17).
