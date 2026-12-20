---
title: "🛡️ Deck links: harden (schemes, lint, hover, new-tab, PPTX)"
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjHtzSkcjd7wfFrV8Ui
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
checkpoint: 25% (unsigned)
updated: 2026-12-20T14:16:53Z
budget: 4 agent runs (Opus)
goal: safe deck links everywhere, PPTX included
waits_on: owner — size limits and render sign-off (❓ card on
unblocks: none
---

## Where it stands
All five items on #4352; CI all green at f0c4eb9b. Main merged in again after #4377 (baseline blessed lower only).

Four commits, one per item (items 1 and 3 share a kernel):
- 7839d65e: links go only to a slide, https, mailto or tel, and show their real address;
- a103a0ec: lint `link-text-address` and `link-refused`;
- 5506bbcc: one safe new-tab rule for every click;
- 3ae472af: PowerPoint keeps its links.

Every hook is green on each commit. 5244a1d5 answers the first CI run (quality gate, docs-test, CodeQL); the e2e spec reran 16/16 on it. The adversarial trio (red-team, inversion, checker) ran; every blocker and should-fix is fixed and regraded by the same checker. e2e `docs/e2e/link-safety.spec.ts` is 16/16 in Chromium and WebKit, each test run twice. Sign-off page: https://claude.ai/artifact/NBg7E3CausTYvAeGZfUXUt.

87a4bd9e: picture slides keep a link's color and underline (slide camera `keepLinkLook`); a browser test fails without it. Main (with #4359's test fix) is merged in; the baseline is blessed lower only. #4355 merged at 91c27e1c; main merged in at f0c4eb9b. CI all green there: lintCoreGz 0.6 KB under its ceiling, engineJsGz 0.7 KB. Eager growth declared (studio +765, playground +766).

## Open questions
### Size limits again: ANSWERED, raise PR #4401
The owner picked the raise (below). #4401 raises lintCoreGz to 197,386 and engineJsGz to 358,293 (`raise-for: #4352`), labeled ci:run. Once it merges, merge main in here and run ci:run.

### Render sign-off (same card, QUESTIONS)
Re-rendered on #4345's link colors: PDF links are cuoio's --link (#6d5d00 light, #e9bf6f dark); editable .pptx run color and theme hlink both match (6D5D00 / E9BF6F). New sign-off page https://claude.ai/artifact/2qoBQQYL7Vaqi7nuN6JWKh (kirk's page is on the other account); files at claude/link-hardening-signoff-files fa8c1c0. Delete that branch after sign-off.

## Owner answers
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event fc7c8b97-9382-4e81-8c23-7797854046f0] Asked "Links in decks: harden them?", picked "Harden, no click prompt (Rec.)": allow only slide (#anchor), https, mailto, tel; lint a link whose text looks like a different address; show the real address on hover and long-press; the same safe new-tab rule (noopener, noreferrer) for every click including modifier clicks; fix PPTX links (they appear to be dropped). One Security Desk PR, export renders for the owner's sign-off. No "leaving the deck" prompt.
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event ffca7d51-0fca-4aec-ad52-15f6dbf733eb] Deck links sign-off: 1. PDF renders: "Let me look first" (no answer yet). 2. .pptx files: "Throwaway branch (Rec.)": push the four files to claude/link-hardening-signoff-files, no PR, delete it right after sign-off.
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 856a897a-c406-446d-bf78-a88423a815a6] (two iPhone screenshots of the renders page: cuoio PDF light, links in pure blue; cuoio PDF dark, links in periwinkle) "cuoio light and dark links in pdf look like this? why"
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 415adf8b-57d9-4093-8f4c-09b20e855c42] (iPhone screenshot of the renders page's "Editable PowerPoint, as LibreOffice draws it", cuoio light and dark slide 2, links in the deck's accent with underlines) "editable pptx looks right"

- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event d13ee0a7-c8ce-4754-a6e0-4190bdc25ccd] "i opened them in google slides but they look like this. what gives?" (Google Slides iOS, light deck, slide 2: the four links as plain body-color text)
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 8b1aa7c1-614d-4fac-9d4c-d78fd885b735] #4352 route budget: "Raise both by 1.5 KB (Rec.)". Raise studio lintCoreGz and getting-started engineJsGz by 1.5 KB each, in a small separate PR that merges first, with the reason and the measured +1.2/+1.3 KB in route-budget.history.md.
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 94c0c57c-0613-4d34-bb51-788df98997ab] "PPTX looks like this. It checks out. Maybe I made a mistake and opened uneditable light mode in google slides. Let me check the editable ones" (PowerPoint for Windows: the picture files show links as body text; the editable files underline them in the theme's color)
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 3448ec35-db33-42e5-aec7-b49a2554d6fb] "editable pptx look like this in google slides" (Google Slides iPhone, editable files: links underlined in #0000EE light and #9E9EFF dark)
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 3cdc9682-d570-411a-9076-15b5aa1e6cfa] Grow #4355 to cover both (Rec.): "One raise PR: #4355 adds markdown-it's growth (+333 B engine, +290 B lint) on top of deck links' 1.5 KB. One merge clears docs-build on #4352 and #4353." (#4353's final measurement at f5774847: +321 B lint, +333 B engine.)
- [owner, via command center session_015KSkL7f7bUhYBtWr8PkWBd event 305ff734-77a7-4ae9-bb19-5dd77759c11d] "merge #4355 Size ceilings for, VERY HIGH." Queued at eaa7844.

- [owner, via command center session_01DPMMjHboqSrg81guj7AHeg event 52801b73-d6c0-423d-95da-73912ce8cec7] "Raise PR (Recommended)", to "#4352 (safe deck links) goes over two size limits on today's main: the lint core by 417 B and the getting-started engine by 83 B. ... What should happen?"; option read "A small separate PR raises the limits (lint +768 B, engine +384 B) with the measurements; #4352 stays as written." Checked at the source with get_event (owner's own answer). Raise is #4401.

## Unverified
- Verified on the owner's own devices: Google Slides (iOS) draws the editable file's links underlined in the run's color (event 3448ec35); PowerPoint for Windows draws them underlined in the theme's link color (event 94c0c57c). The earlier claim that every office app uses the theme color was wrong: PowerPoint and LibreOffice use the theme's, Google Slides the run's. One token for both comes with #4345 (link colors).
- PowerPoint and Keynote clicking the links: the owner's six checks, with the files on claude/link-hardening-signoff-files.
- Long-press on a real phone, and Lattice Studio Desktop (the tel: hand-off): the 📱 devices desk.

## Next steps, in order
1. **P1 · Size limits**
   - why: docs build (preview) red on two ceilings
   - where: #4401, then merge main in
   - done when: raise merged, main merged in, preview green
   - evidence: the route-budget line in CI
   - verify: `cd docs && npm run build`
2. **P2 · Render sign-off**
   - why: export changes stop for the owner's sign-off
   - where: the sign-off page
   - done when: the owner says yes
   - evidence: the owner's words, recorded below
   - verify: the owner's answer
3. **P3 · Card and merge ask (#28)**
   - why: the owner merges from the card
   - where: #4352, after one ci:run
   - done when: card posted, command center told
   - evidence: the CI run and the card
   - verify: `npm run queue:precheck`

On a baseline conflict: `git checkout --theirs test/quality/baseline.json`, `npm run build`, `npm run quality:check` (only STALE rows), `npm run quality:bless`. How P1 goes: rebuild the PDFs and the four .pptx (light, dark, picture, editable), push them to claude/link-hardening-signoff-files, republish https://claude.ai/artifact/NBg7E3CausTYvAeGZfUXUt, and check a picture export. After sign-off, delete that branch.

## Gotchas met
- The pre-commit hook runs the whole unit suite (about 13 minutes) whenever lib/engine is touched, and it tests the working tree, not the index. A git worktree does not work around this: its symlinked node_modules resolve workspace packages to the main tree.
- A Playwright context route keeps the Stage window from ever setting `data-stage-ready` in Chromium; the Stage test routes nothing.
- Library packages (Calco) may not call `new Function`; a resolver is passed to a page as data (`readLinks`), not as source.
- CI runs on a push only with the `ci:run` label; the label is consumed each run. A push without it shows a failed `ci` ("head not built"), which needs no fix.
- test/unit/tools/proof-plan.test.js reads the real checkout; a staged merge from main fails it until claude/card-check-kinds-hermetic lands. Never skip the hook; back the merge out.
- After merging main, a lowered quality baseline can surface this branch's test clones; compare jscpd-areas against a clean main worktree to find the exact pair.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Add link color in this PR: that's Lente A7's line (#17).
