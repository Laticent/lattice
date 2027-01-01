---
title: 🧪 Flake Desk
owner: John Luke Picard · session_01DPMMjFe7C6zbE4qbR8qAgG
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
state: working
checkpoint: 97% (picard)
updated: 2026-12-29T01:23:17Z
budget: 12-28 4 of 4 (full); 12-29 0 of 4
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

12-20 13:10Z, restored by session_01DPMMjFe7C6zbE4qbR8qAgG (picard) on the owner's pick "Start the flake desk" (command center event 878ac8e1-156b-494d-8a21-39b1ba0b220c). Took the baton 12-21 at 169c913.
Census of 8 PRs the command center routed (#4338 #4346 #4352 #4353 #4378 #4381 #4394 #4324): none of their reds was a flake. Each was the PR's own change (route-budget bytes, a schema $id, a quality row, a markdown-it pin) or a CI gate (head not built, path filter cancelled). Reported to the command center with job log lines.
Studio nightly 50612956391 (5c2aa1a) had 2 reds; both are now fixed on main, along with 3 more found while fixing:
- library-deck-import:161 phone toast: stale test after #4328. #4399 d8580d4.
- stage-guide-proportion:24 + present-guide-proportion: F4, one runFor per frame under trace. #4400 3368e3d.
- library-deck-import:281/:289 webkit-phone: product bug, Radix DismissableLayer sent Escape to a stale layer. A patch-package patch. #4404 bf6ab1d.
- library-deck-import:277/:285: F3, waited for 'load' before a delayed reload. #4406 6ffd529.
- restore window data loss, found from #4406: a keystroke before the reload overwrote the restored deck. #4409 d70bb7a.
Both 12-20 fix sessions are archived. Dependabot closed #4346 itself (superseded by #4408, the deps lane).
12-21 01:45Z: ios-safari-chat-storage-iphone is red on main (799d3b0, run 50706085020); "no lattice-studio-active after 150 s". Owner: session_01DPMMjEDd25TpvDX1tNUSFG (claim:test:ios-safari-chat-storage-iphone). #4381 is not in #4417's red head fac59bf, so it is not the lone cause. Interim lead: the hub's focus stays -1 on the simulator, so the pointer is never written. Diagnostic draft #4422; 1 macOS runner used so far. If it is a real iPhone bug (a tab never saves its open deck), tell the command center at once.
Lente bench rows (followups 4351-p1, 4382-p1): owned by session_01DPMMjEDDToCs6NoYGGoVpp on fix/lente-bench-noise. Start no second fix.
Watch (witness claims, no artifact): compose-layout-button:85 [gecko], 1x on #4353's branch under full-suite load; undo-switch-race:52 [gecko], 1x on #4381's branch, 40/40 on the branch and on main. Failure body: the boot slot held the restored deck without the keystroke after 15 s. Not red: present-guide, present-beat and present-delivery step one runFor per frame under trace.
Still unowned from 12-19: tools/verify-narrated-player.mjs times out at #lp-play on main. Draft #4393 (phone-sheet, paused session) did not go red in the 12-20 nightly.

12-21 16:10Z, 52% checkpoint.
Verified on main by Studio nightly 50798911860 (eb72800): stage-guide 35.5 s, present-guide, library-deck-import all green.
Merged 12-21, checked on main: #4425 f826956 (iPhone first visit: sw.js cold module fetches no longer wait behind cache writes; simulator main 1/3 red, fix 9/9 green, owner "ok 4425" on a real iPhone), #4424 afb4213 (lint-coverage gate probes in a temp mirror; marp-slide-only ENOENT), #4444 e840e3a, #4445 293ff91, #4446 1296a9c (the 3 test-only reds of the 12-21 nightly).
Open: #4442 (ghost deck after Undo on a restore, product, card HIGH at 1c20499; structural cap: natural race 0/66, a gecko nightly after merge lifts it), waiting on the owner's merge word. Session session_01DPMMjJKBk4a5rhwbdBM7Md.
Owner's question pending via the command center: shards 5/6 hit the 45-min Studio E2E step cap while passing; #4440's docs-test hit its 20-min cap on a slow runner (npm ci 6m vs 1m). A CI decision (cap/split) or a slow-spec census by the optimization desk.
macOS today: 4 diagnosis + 12 on the owner's grant (b9025db6) + 1 lint harness during the hold (reported to the command center).
Rejected as not flakes: player-host-parity (#4403's own fixture rename, re-blessed there); #4440 docs-test cancel (slow runner).

12-22 16:15Z, 75% checkpoint.
Nightly 51052473679 (9902d80): the 12-21 fixes hold (newcomer-bake, deck-drop, scroll-sync), and no shard hit the 45-min cap. 10 new reds in 5 specs, all test contracts made stale by PRs in the window:
- drive-sync-undo:107 (4 projects): #4457's staged "Delete now" purges; the test used it to empty the Trash. #4473 merged 3ff31c6. Not data loss.
- decks:65, read-article-charts:62, present-chunk-hr:67: #4456's intended pages wording and Present stepping by heading. #4476 (session_01DPMMjDxWuuUYgXFfCEJYub).
- toast-clearance:141 gecko (no pointer events in a touch context): #4474. toast-clearance:233/:266 (the 6 s toast expires under load; film() now pins toasts, and a new lifetime spec covers dismissal): #4478. Same session.
#4442 merged 75c3777 (ghost deck); the first nightly with it is 12-23.
#4464 (another session) fixed check-lint-coverage:152 at 8c8ad55; green on main since.
Owner: "Build it" (b26e3f48), stored page count per deck; "Add image list too" (7bc08fae). The deck-chip session builds both after its fix PRs.
CI speed: the owner picked A (54d88b5b): find slow tests, no limit change; session_01DPMMjGF1REUdqJhmdvvZyU has the timings.

12-23 18:15Z, 90% checkpoint.
Merged 12-23 (each checked on main): #4482 81b7084 (page counts), #4487 7cf6a0f (Deleted's first read), #4489 b2fac7b (deck move retries a mid-move save), #4490 4f48fe5 (Drive-sync duplicate line, product), #4495 7a752e5 (compose-stress per-step deadlines), #4484 a51384f (focus steal after a popup fades; a lost keystroke).
Nightly 51324673366 (7a752e5): every 12-22 red is green. New: axe-site:402 (concepts contrast, a real site defect) is #4505 HIGH; gallery-metamorphic:587 (a stale class after #4421) is #4506 VERY HIGH; editor-select-all-replace:42 (Ctrl+A is line-start in CodeMirror's iOS mode) is #4507 VERY HIGH. Shards 7/11 step-cap cuts went to the ⚡ CI speed session (#4502, 16 legs).
Waiting on the owner's merge word: #4494 (photo tests F4, VERY HIGH), #4505, #4506, #4507.
In progress: #4508 (:361 stale-name heal, waits for an in-flight save; clock helper), session_01DPMMjHe2J1cxVM6BcNYoEb, which also has the :108 dump-on-stall PR (a stall, not F4; 0 in ~700 runs). bench:check red on main (boot modules 486→491, dataset drift): session_01DPMMjHQXBSWjWTE14nkUzC, claim:blocker:bench-check-boot-modules. #4505/#4506 session: session_01DPMMjGCwtKyX7vVba6cApj. Undo-switch session_01DPMMjFgXZ4xvxf16Jvq6jg is done, archiving after #4507.
Owner's open question: the studio-smoke 20-min cap (A raise to 25, B cut to 14 min, C both, recommended).
Witness claims: lens-export:98 (runner D-state lookup_slow, 1x); compose-layout-button:85 gecko (1x); studio-deleted:379 (1x); vitest studio under extreme load (starved, 1x).
Routed elsewhere: Delete-click 4.2 s re-render (⚡); concepts graph edges crossing captions (polish); handoff gate without HANDOFF.md (tools gap, command center).

12-24 14:20Z, 97% checkpoint.
Merged since 90% (each checked on main): #4494 d56f9ca, #4508 ef3226a, #4511 63ea54b (:108 dump-on-stall), #4507 80070b9, #4506, #4505 5e710e5, #4522 f95722d (concepts hero edges), #4510 96c6c5d (bench boot modules 491→489; bench:check exit 0 on main), #4513 ed73970 (handoff tool).
Nightly 51579732117 (e340531, 16 shards, none at cap): every 12-23 fix holds. New: present-play-gap:13 [desktop] and studio-scroll-sync:187 [desktop-touch], both with session_01DPMMjFoqadcUPTXj9LgWLY (claims set).
The axe/gallery and undo-switch sessions are done and archived.
Owner's open question: the studio-smoke 20-min cap (A raise to 25, B cut to 14 min, C both, recommended).
Asked of the command center: delete probe/4508-no-wait, probe/4511-forced-stall, probe/studio-deleted-108-dump; a new owner for #4509 (Lente bench re-run).
Watch: studio-deleted:108's next red, then read stalled-move.json from the shard report zip.
Witness claims unchanged: lens-export:98, compose-layout-button:85 gecko, studio-deleted:379, vitest studio under extreme load.

12-25 ~03:50Z (since 97%). Merged: #4527 a640fcd, #4530 ebbcbe2, #4531 673830a, #4524 a889228. #4536 carded VERY HIGH, waits on the Feybon-rename merge freeze (owner event f2f079c0).
Closed, no fix: Present/preview e2e timeouts under CPU load (bakeoff report). Measured on main a8892286 by session_01DPMMjJazVnEciNptWpgdwC: CI shape 93/93; #34's load (4 workers x5, load average 16.6) 155/155, worst 67% of 60 s; nightly worst 29%; only the bakeoff's 6 workers + 4 burners (load average 28.7 on 4 cores) fails, 7 tests. Traces: budget out under 7x oversubscription, nothing stalled. Re-open only on a nightly red or a red at #34's load.
Witness: quick-scroll:665 [webkit-tablet] 1 in 80 (51693489637), 0 in 400+ since; recorder probe on fix/quick-scroll-tall-last-slide (keep). Witness: quick-scroll webkit-phone setup stall (51650794152, 3 workers at once).

12-25 23:15Z. typed-text-invariant:216 (#4534 smoke red): a main defect in deck-shelf-io.ts, where an older cross-tab read lands last and the newer one is discarded. Not rename-caused, no data loss by code reading. Fix: session_01DPMMjHZoXuK8uJJ6tq4mQe. Nightly 12-25 (51780046921, ac4e209) reds: read-article-beacons:172/173 (3 projects), studio-saved-slide:34 webkit-tablet, add-slide-gallery:8 desktop. All three: session_01DPMMjFcE6LGbpFhgkPqTmk. Budget 12-25: 3 of 4.

12-26 20:30Z. All desk lines closed. Merged: #4524 a889228, #4536 838d134, #4542 a5b9e01, #4543 c569455, #4544 7d5d0d2, #4545 13ad4d8, #4553 e3c52dd, #4557 a552700, #4558 d00d771 (a build step stuck past 600 s now fails by name), #4559 38e066c, #4561 81ddeea (a tap on Present's loading cover no longer cancels it).
Open for the desk: the 12-26 build hang's root cause (next deadline abort names the step); the Linux present-fill-stage self-test as-is arm red (a bug in the self-test; the Fullscreen API works); witnesses quick-scroll:665 and the quick-scroll webkit-phone setup stall.
Handed to the devices desk: keepalive and lifecycle once on main; the real-iPhone cover check (UNVERIFIED).
Fleet note: after the Laticent/feybon rename, sessions scoped to Laticent/lattice get 403 on the new name; add_repo Laticent/feybon fixes it (told to the command center).

12-27 20:12Z, 25% checkpoint (new week). Nightlies 12-26 (13ad4d8) and 12-27 (926c178) green.
Merged since: #4571 a69f382 (a preview's 4 s watchdog no longer outlives unmount; it was ejecting queue PRs via vitest "window is not defined"), #4582 4022f18 (a dead tsc or build step names its signal, start error and free memory; memory ruled out for the 12-27 Calco death), #4608 937e086 (Studio's preview box lays out at its settled width the first time; fixes studio-instant-shell:358, 25 of 40 red on main under load).
Witness: checkout `git fetch` stall of 10 min on integration shard 1 (run 52115741486, GitHub-side; only lever is a CI checkout timeout or retry, the owner's call, not raised for 1x). Unknown causes, now self-naming: the 12-26 build hang (#4558) and the 12-27 Calco tsc death (#4582).

12-28 02:15Z, 50% checkpoint.
In flight: checkout stall (owner event ef560f2f): #4631 (low-speed abort in all 44 workflows, HIGH) is in the merge queue with the owner's word; #4639 (sparse checkout per job with a retry, plus a nightly checkout-duration tracker; HIGH) merges AFTER #4631 and needs the owner's word (session_01DPMMjFVby9EeHcBriDj1gK). #4646 (studio-export-shot-weight: the test exported the welcome deck before its import landed; test-only, VERY HIGH) needs the owner's word (session_01DPMMjDuu9tSe359LaULjpU).
On hold: stage-window:779 [webkit-tablet], 2/2 on main 5d55cf8 in one container only, not seen on CI; check the 12-28 nightly, and start a fix session if it reds.

12-28 12:12Z, 50% checkpoint (second ask).
Merged today: #4631 f206870 + #4639 3a06af7 (checkout abort, sparse checkout, tracker), #4646 3501eaf, #4663 1474b21 (reloadAsNewTab waits for load; closed #4657), #4684 de3e041 (preview-engine-load-failure:160 gecko), #4686 a2064a9 (studio.controls:362).
In flight: the checkout slow-transfer guard. #4594's 20-min hang was a slow transfer above the 1 KB/s floor; the owner picked "Guard alone": GIT_HTTP_LOW_SPEED_LIMIT 1000 → 1000000 in 44 workflows (show-progress is a no-op in checkout v4). Built by session_01DPMMjFVby9EeHcBriDj1gK on fix/checkout-slow-transfer.
Witness: Logo-field test 20 s only at ~5× oversubscription (4.4–6.3 s at suite load); one Firefox SIGSEGV in 540 local runs. On hold: stage-window:779 until the 12-28 nightly (not started at 12:12Z).

12-28 18:16Z. The checkout line is closed: #4631, #4639 and #4691 merged with post-merge proof. The checkout-time nightly opens an issue if p95 > 40 s or stalls > 3; the desk owns whatever it raises.
12-28 18:14Z, 75% checkpoint.
Merged since 50%: #4691 d2f0262 (checkout aborts a crawl under 1 MB/s for 60 s). The post-merge checkout tracker is clean (442 steps, median 16 s), and #4691's own queue run had 17 checkouts, max 22 s.
Nightly 12-28 (52306866789, 63d3d81): 1 red, playground-map:401 [desktop] ('controller' of undefined): fix session session_01DPMMjGv7dyrUwwGQW6zEY4, trace first. Shard 3 hit a 29-min checkout (pre-#4691). stage-window:779 green: witness only.
Queued for 12-29 (reminder trig_013mXZtDAwDP6LCEiUjsk9C4 at 00:05Z): preview-engine-load-failure:154 [gecko], 1 of 24 on the current spec. 15 s after Retry the first card still shows, so a Retry click may be lost (product-first). Repro from Perf 1: --project=gecko --repeat-each=12 --workers=3, cores kept busy (load 15–20).

12-28 22:14Z, 90% checkpoint (usage read 94%).
Merged since 75%: #4709 e3cac42 (playground-map:401, the clock installed before load; :391 "bar 14" 1x witness).
Live: Perf 5 (session_01DPMMjH3E2XiYH4yUVHXyXo) is writing #4726 then #4723 (1.0.0 gate; Mac via the command center after #4700). Held after 1.0 (owner): preview-engine-load-failure:154 [gecko].
Witnesses: playground-map:391, stage-window:779, payload-elision.oracle, chat-liveness "Thinking", the Logo-field test at 5×, one Firefox SIGSEGV, the 12-26 build hang, the 12-27 Calco tsc death.
NEXT SUBTASK for a fresh desk session (≤30 min): read this file, then ListAgents/get_session for Perf 5; if #4726 or #4723 has a card, verify it (head = card sha, checks green, comment unedited) and send the command center "card ready #N <sha>"; then check the latest Studio nightly (gh api repos/Laticent/feybon/actions/workflows/<studio nightly>/runs) and give every new red one owner.

12-28 22:48Z. Perf 5 carries #4731 (fixes #4726), #4740 (fixes #4723) and #4736 (slow-Mac preview step) after the reset; its checkpoint is https://github.com/Laticent/feybon/pull/4731#issuecomment-8166471447. CI is green on #4731; its second Mac run and #4740's checker and Mac run are in progress. All of the desk's started sessions are archived.

12-29 00:16Z, 97% checkpoint (second ask). #4740 merged at 5690165 (fixes #4723, the iPhone journeys suite). #4731 (fixes #4726) waits on its iPad run 52406841391, then its card. #4744 (fix in 1.0): Perf 5, plan in the issue, step 1 started. The desk stops new work here and only relays until the 01-03 12:00Z reset.

12-29 00:35Z. Perf 5 paused until 01-03 12:00Z. #4731: HIGH, needs one Mac run of PROBE=deck-delete (on the command center's post-reset list). #4744's fix is #4748 at cba8599b, not ready: re-check, other gestures, one iPhone Simulator run, card. New: #4747 (three iPad-run failures not from #4731: a test fault reproduced on Linux, a Studio-or-Simulator fault, the slow Mac) likely blocks the 1.0 gate; proposed owner Perf 5, after #4731 and #4744, before #4736.

12-29 00:45Z. STOPPED on the owner's word until the 01-03 12:00Z reset. Resume with "NEXT SUBTASK" under Next steps.

12-29 03:32Z. Added for after the reset: payload-elision.oracle.test.ts is now 2x (20 s limit under load; 9.5 s alone), so it's a line, not a witness. The command center is now Kirk (see Owner's word).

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

- 2026-12-20, command-center event 96e8e4b7-7822-84bb-a9b2-78befa0371b7: LATTICE_ACTOR=picard. Sign new commits, comments and cards.
- 2026-12-20, command-center event 878ac8e1-156b-494d-8a21-39b1ba0b220c: "Start the flake desk".

- 2026-12-21, command-center event b9025db6-0e80-4d16-be88-820d3df9370d: "12 runs is fine. didn't we solve this kind of problem before?" (macOS for #4425).
- 2026-12-21, desk event 2a62a556-d3dd-8175-b9de-05a718bfd700: "ok 4425" (real-iPhone first visit on the preview).

- 2026-12-21, command-center event 54d88b5b-5fd7-8765-a019-ce67753f3aeb: "4. A" (find slow tests; no CI limit change).

- 2026-12-23, command-center event 1576bb8a-5659-407e-9bf8-9767111b8a1c: "Start it now" (axe-site + gallery session).
- 2026-12-22, command-center event 3f1d6511-691e-4f65-bf67-5a4061437d58: "Start a fix session now" (undo-switch-race).
- 2026-12-23, command-center event 964be644: keep working past 90%; the final gate is 97%. Relayed to every live started session.
- 2026-12-23, command-center event 7bc08fae: "Add image list too" (deck-chip session).
- 2026-12-25, command-center event 2f9562dd-421c-4c38-9768-a780d2164be1: the owner chose not to block #4534 (Feybon rename) on typed-text-invariant:216. The rename card lists it as a known existing bug; fix/shelf-stale-read (session_01DPMMjHZoXuK8uJJ6tq4mQe) comes for a merge word after the rename.
- 2026-12-24, command-center event f2f079c0-ec55-4682-b0e7-9d6bc23a6abf: "freeze merges. Anything critical can go in though with the understanding of what if any renames it needs to do."
- 2026-12-26, command-center event 6adc5936-8417-8d5a-8710-66ba9c620ffb: "diagram links yes". A Mermaid link in the Reading view opens in a new tab through the shared opener; its own branch from main after #4534. Relayed to session_01DPMMjFcE6LGbpFhgkPqTmk.
- Standing (command-center event e71c6eb2): "i am no longer willing to participate as a tester... use ci, use ios emulator". Cards never carry owner device steps: use the iOS Simulator (platform-suites / harness), else UNVERIFIED with the reason.
- 2026-12-27 ~21:08Z, command-center event ef560f2f-0144-4573-a390-cc7870198947 (after the owner asked "what is the sustainable and scalable and long term solution"): checkout stall, "A plus both extras": "Abort-and-retry in every workflow, smaller downloads per job, and nightly tracking. One small PR for A first (proven with a forced stall), then the extras as a second PR." Fix: session_01DPMMjEgeiHhhTr4iwV6E6R.
- 2026-12-28 ~11:41Z, via command center (event id not given): checkout stall follow-up, "A + progress (Recommended)": raise GIT_HTTP_LOW_SPEED_LIMIT 1000 → 1000000 (60 s) in the 44 workflows, plus show-progress on ci.yml's checkouts. Not B. Builder: session_01DPMMjFVby9EeHcBriDj1gK.
- 2026-12-28 ~11:46Z, via command center: replaces the progress half of the pick above (show-progress turned out to be a no-op in checkout v4): "Guard alone (Recommended)": A only (1000 → 1000000), drop progress; the gotcha records why the log is silent.
- 2026-12-28 ~18:15Z, via command center (asked at 83% usage how to cut back): "we keep going but make sure work is planned and executed so it can be continued with minimal effort. We breakdown tasks into manageable subtasks?" Standing: every session keeps ≤30-min subtasks, each ending at a pushed checkpoint; the NEXT one is written for a fresh session; task tags current. Relayed to every live started session.
- 2026-12-28 ~21:16Z, via command center: preview-engine-load-failure:154 [gecko] (possible lost Retry click): "After 1.0 (Recommended)", held. The release desk counts #4726/#4723 (red iOS suites) as 1.0.0 gate items; Perf 5 (session_01DPMMjH3E2XiYH4yUVHXyXo) writes both.
- 2026-12-28 ~22:43Z, via command center: "at 97% every session should checkpoint. a sessions nearly done and can finish before 100% can keep going and finish up." The usage reset is 2027-01-03 12:00Z.
- 2026-12-28 ~23:13Z, via command center: #4744 (caret lands at deck start after a tap under load; a real Studio bug, no text lost) "Fix in 1.0", against the desk's after-1.0 recommendation. 1.0.0 waits for it. Owner: Perf 5 (pending its yes), plan and checkpoint first.
- 2026-12-29 ~00:45Z, via command center: "all should finish up work asap and checkpoint" (usage 98%). Desk stopped; resume after the 2027-01-03 12:00Z reset.
- 2026-12-29 ~02:45Z, via command center: "Kirk takes over, I stand down". The command center is now Kirk's session (its id is to be posted on #4749, "Command center handoff: Picard → Kirk"); Picard's command center session_01DPMMjHboqSrg81guj7AHeg has stood down. Until Kirk's id is on #4749, post desk relays, Mac-run requests and 🧱 lines as comments on #4749.

## Open questions
None of the desk's own.

## Next steps, in order
1. **P1 · #4744 caret race (owner: fix in 1.0)**
   - why: 1.0.0 waits for it
   - where: Perf 5 (session_01DPMMjH3E2XiYH4yUVHXyXo)
   - done when: the product fix is merged
   - evidence: the PR card; the plan in the issue
   - verify: git log origin/main; issue #4744 closed
2. **P1 · Land #4731 (1.0 gate; #4740 merged)**
   - why: three red iOS suites
   - where: Perf 5; Mac runs via the command center
   - done when: a full suites run is green on main
   - evidence: the run URL
   - verify: platform-suites on main
3. **P2 · After the reset (01-03 12:00Z): preview-engine:154 [gecko]**
   - why: owner held it until after 1.0; a Retry click may be lost
   - where: start a desk session from the repro in this file
   - done when: the cause is named, a fix merged
   - evidence: failing arm, PR card
   - verify: the spec at load, 24 runs

NEXT SUBTASK for a fresh desk session (≤30 min): read this file; get_session Perf 5; verify any "card ready" from it (head = card sha, checks green, comment unedited) and relay it to the command center; read the latest Studio nightly and give every new red one owner (the witness list is above).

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
