---
title: 🧪 Flake Desk
owner: James Tiberius Kirk · session_015KSkL7ncoXnq7hbcPCLUFw
branch: desk/flaky
pr: 4178
role: desk
desk: flaky
tags:
  - desk:flaky
  - ui:pinned
  - area:ci
  - origin:command-center
line: desk-flaky
state: handed off
reason: usage
checkpoint: 90% (kirk)
updated: 2026-12-19T13:53:05Z
budget: 6 of 5 fix sessions started 12-18 (owner words 02efc077, 3cb8e04a)
goal: every red or flaky test on main has one owner and a root fix
waits_on: none
unblocks: a green merge queue for every desk
---

## Where it stands
Restored 2026-12-18 by session_015KSkL7ncoXnq7hbcPCLUFw (command center event 7d611109). Main at 27021f0.
Since 12-14: PRs 4168, 4181, 4147 and 4150 merged; their claims are released.

Census 12-18. Studio E2E nightly is red 3 of 3 since 12-16 (runs 50039821874, 49835047010, 49685994891). It was green at 868d94e (12-14). Bisect window: f64dd2d..919ba51.
Owners (each session holds its claim:test tags):
- Read-aloud start race: journey-9 author-present:22 (ejected 3 merge-queue runs 12-15 to 12-16) and read-aloud:169. Session 015KSkL7Q8TF2bBHzJ2xTA7A. Suspect: #4269.
- Print frame never built: function-plot:59, saved-finish-export:209, mermaid-unavailable-export:369; watch print-pdf-route:36 webkit-phone (queue, 12-15). Session 015KSkL7fadnHk2HAa4yrR3o. Root found: #4138 dropped the hidden print frame on purpose (owner 12-15), so the specs move onto the printed PDF. No product or export-byte change. print-pdf-route:36 is closed: #4138 already fixed it.
- Live edit: filo-live:309, compose-video-panel:17. Session 015KSkL4msKZDEw2pxUv9fJb.
- UI drift: lint-title-keeps:47/54/66 (#4261), studio-descriptions:75 (#4258), panel-shells:118 (#4236), strip-keyboard:96. Session 015KSkL6cMPQbfwsjA6p2JnG.
The deps desk (015KSkL47VF3VUBRSeaaFEaF) was told about these claims. The lint-tier queue red, run 49551697078, belongs to the deps desk if it recurs.
Closed unless they recur: settings81, chat132, imgcard87, search-desk-8, guide-50, switch-118. None is red on the last 3 nightlies or in the queue.
CodeQL rust: green on 4232; red only on 4016, a finalize fatal. That is its session's call, not a fleet blocker.
Follow-ups: 3340-p1 and 3340-p2 have 30-day clocks that close about 12-20. 3457-p1 is deleted after 3 green nightlies. 3452-p1 can start now (4150 merged at 56a1fe7), but it waits for 12-19 budget.

Status at 12:25Z: merged #4283 (3c7598d), #4286 (d9e646b) and #4290 (8b3ebca), with claims released. Also merged #4292 (2fa030d) and #4306 (940b78a). Open: #4296 (iOS sw.js put backlog, card in progress). New: iOS present-memory arm 1 (a 4K re-import stall, predates #4296), owned by session 015KSkL4upoKG32AzMUrf642 on a new branch. The 6 macOS jobs are spent.

Status at 22:10Z: also merged #4296 (9f2fa75) and #4314 (ae1f008). Perf bench session 015KSkL7nSNqs8UE2KSVQ95A found the cause: the bench's networkidle0 wait in the export tier (60 s per missed idle). Fix on fix/bench-export-load-wait, PR next. 12-19 list: present-guide-handles (#4303 suspect) first, then settings-reopen:81 (quick-scroll:345 on hold with the jank desk), library-image-metadata:294 plus divider gecko, then the followups.

12-19 00:10Z: 4 fix sessions started (budget 4/4): branch-prune ENOTEMPTY 015KSkL6YkLmG7jEx2VDzgGY (merge-queue blocker; #4347 held), present-guide-handles + keepalive probe 015KSkL6quiWfN24UBT5pwcj, Studio reader settings-reopen:81 + quick-scroll:345 015KSkL6NvzHQwj2Hcn2ATnt, library-image-metadata:294 + divider gecko 015KSkL4fqffYZxtGJEqGptV. Perf #4351 (015KSkL7nSNqs8UE2KSVQ95A) is getting its card. Carried to 12-20 (reminder set): 3452-p1, 3368-p1, 2456-p3, #4206.

12-19 05:08Z, usage 78% (raise loop at most 1 round; no new fan-out beyond a mandated checker; owner's standing word cddaae80: keep going to 95%, priority Lente, Storage, Cabina). Merged 12-19: #4360 (92b5dd4), #4370 (5c2a3f157), #4351 (3ef23bed). Open: #4358 in queue; #4362 VERY HIGH; #4367 re-carding; #4368 signed off, raise round; #4369 HIGH (real iPhone ceiling); #4373 stroke-options last 320-run batch, then close or correct. proof-plan.test.js:109 is owned by #4366's session. Reminders: trig_01E1K4uSoyTLBgaLoSpEcs8L 06:40Z (perf-nightly check), trig_01VL143X6FGPBe3vm9zSCjeN 12-20 00:05Z.

12-19 13:05Z nightly check: perf-nightly 50478979847 engine-perf 36 min, so #4351 holds. Studio nightly 50475293423 (36c07f5): 7 reds, down from about 15. All owned: divider→#4392, guide→#4368, quick-scroll:351→#4367, jargon→#4389 (merged); new phone-sheet-tap-after-typing:61 goes to the library session 015KSkL4fqffYZxtGJEqGptV. Shard 7 timed out at 45 min (watch). undo-switch-race:50 was already fixed by #4361. Merged today also: #4358, #4362, #4369, #4389.

12-19 13:33Z, usage 94%; the stop at 95% is near. Merged: #4390. Queued: #4367. Waiting on the owner's merge word: #4392 (VERY HIGH), #4368 (HIGH). Draft #4393 (phone-sheet-tap-after-typing:61) is a real product regression from #4363: sheetBox lost `transition`, so duration-500 animates all properties; fix with a changeset, runs in progress. The checkChromeMotion gate misses a bare duration-* shape; that went to the command center for the motion line (a gate change is the owner's call). Trap: the library session's local e2e used a stale docs/dist until #4393, but its earlier verdicts were test-only.

12-19 13:50Z: STOPPED at 95% usage (owner's line cddaae80). Resume after the 12-25 03:00Z reset with `npm run baton -- take`.
Open at stop:
- #4367: queued at e9298e5, the command center lands it.
- #4392: VERY HIGH, owner's merge word.
- #4368: HIGH, owner's merge word.
- #4393: draft, phone-sheet regression from #4363; the library session 015KSkL4fqffYZxtGJEqGptV finishes its runs and card after the reset.
New unowned, for after the reset: `node tools/verify-narrated-player.mjs` fails on main (PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium): 19 checks pass, then it times out at waitForSelector('#lp-play') on the ltt-timing-track demo player page (line 290). Reported by Lente A9; not caused by #4388.
Deferred followups: 3452-p1, 3368-p1 (+diag notes; the owner deletes the branch), 2456-p3, #4206, branch-prune push-negotiation noise, 4390-p1 (two press sites).
Watch: pill139, raster83, compose-stress581 (1x each); gecko exit and stroke-options (traces on); the iOS fill-stage first-touch hold; shard 7 timeout; branch-prune ENOTEMPTY after 92b5dd4.

## Owner's word
- 2026-12-18, command-center event 930135cb-df6d-4ab8-80fb-2e46b3b75cbe, on diag/first-render-repeat: "Fold notes, then delete (Recommended)". Fold commits 443e522, ca29e93 and e82e38e into followups.d/3368-p1, then delete the branch. The same event also covered "run the macOS iPhone suites" (command center, 12-18).

- 2026-12-18, command-center event 02efc077-af2f-8a35-9e3e-bee0a4722181: "start the iOS 4K reload fix today". It raises the cap to 5/5 for that one session, session_015KSkL4upoKG32AzMUrf642.
- 2026-12-18, command-center event 254d061b-d243-4abc-a7cf-d1cad3117125: #4296 "Run one more job (Recommended)". That is the 6th macOS job; a 7th needs the owner again.
- 2026-12-18, command-center event f3cb7674-2f07-41c3-82d1-fa656e1d67f9, on the stray branches: "I'll delete them". The owner deletes fix/nightly-filo-live-rename and fix/compose-plugin-panel-field-first; the desk takes no action.
- 2026-12-18, command-center event 7ff52165-8af3-42f7-b5eb-844814f4b608: #4314 "Yes, one job (Recommended)". One present-memory macOS job on #4314 after #4296 merges.
- 2026-12-18, command-center event f5b8dfcd-975c-4f44-bbe9-af2b01a8b350: A, one more present-memory job on #4314 at fc26af5 (Library-read stage marks). The command center relayed it to the iOS session.
- 2026-12-18, command-center event 751e7056-7e8f-49bd-a82a-00c45db57f6c: A, one more present-memory job on #4314 at c63a73f (vault-open await marks). The command center relayed it to the iOS session.
- 2026-12-18, event 260d038e-c9df-4e9d-9609-81b2288d53e9 (replaces a1e178b4, which predated the changed options): #4314 arm 1 takes A′+4. metaOnce reads first, the device setup warms at boot, nothing promotes while hidden, and Drive's flush on hide waits until return. This weakens #4203's "sent on leave". One proving device job.
- 2026-12-18, event 3cb8e04a-8ab0-42a7-8ce0-58d4692b93a4: "Start the fix now" for the perf bench past 45 min. Read as authorizing a 6th session today (6/5); started session_015KSkL7nSNqs8UE2KSVQ95A.
- 2026-12-19 ~02:19Z, relayed by the guide session (event id not given): #4368, the Guide declared-handle export change, "Not yet" on the export sign-off, no reason given. Held: no merge ask. present-guide-handles stays red on main until it's signed off.
- 2026-12-19 by ~04:45Z, relayed by the guide session: the owner signed off on #4368's export change, replacing the earlier "Not yet". #4368 continues to its card.

## Open questions
None of the desk's own.

## Next steps, in order
1. **P1 · Drive the open fix PRs to merge**
   - why: each holds a red or flaky test
   - where: #4358 #4362 #4367 #4368 #4369 #4373
   - done when: each merged or closed with evidence
   - evidence: the commit on origin/main, claims released
   - verify: git log origin/main
2. **P1 · Check the 06:40Z perf-nightly and the next Studio nightly**
   - why: proves #4351 and the 12-18/19 fixes on main
   - where: workflow runs on main
   - done when: engine-perf under 45 min; fixed specs green
   - evidence: run URLs
   - verify: the reminder trig_01E1K4uSoyTLBgaLoSpEcs8L
3. **P2 · 12-20: red tests only while usage is past 75%**
   - why: the owner's priority is Lente, Storage, Cabina
   - where: the 12-20 reminder list
   - done when: reds owned; non-red followups deferred
   - evidence: claim tags
   - verify: list_sessions children

## Gotchas met
- create_session works from this desk with tags flaky-test, origin:desk-flaky and claim:test (12-18). A desk:flaky tag on a child is refused by desk-guard.
- To bisect an old commit, run `npm i --no-save fuse.js@^7.5.0` in docs (MiniSearch replaced Fuse in #4133), and uninstall it after.
- A stale local install fakes reds (harfbuzzjs 0.10 vs 1.6.4): run `npm ci` in root and docs before a local census.
- A `#` in a HANDOFF.md front-matter value starts a comment and truncates the field.
- The session tag limit is 16: prune item: tags.
- Finished fix sessions archive fast. Before folding new work into one, check it's alive (get_session).
- Nightly-only evidence misses load-only flakes (settings81). Re-check under load before closing.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start a fix for a test whose claim:test tag another session holds.
- Accept a retry, skip or longer timeout as a fix (#33).
