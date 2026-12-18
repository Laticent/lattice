---
status: proposed
summary: All 336 open issues classed by cost of delay at origin/main ad129cb (16 classes, A to P), 36 label disagreements, priorities for 50 unlabeled cards, 14 retire candidates and a top 25; plus follow-up pass 1 (115 of 775 notes checked). No label was changed.
---

# Issue queue triage — 2026-12-11

**Date:** 2026-12-11 · **Status:** PROPOSED · By the 📋 backlog desk, classification half, read at `origin/main`
`ad129cb`. Method: `.claude/skills/queue-triage/SKILL.md`. Prior pass: `2026-10-25-issue-queue-triage.md`.

Read-only pass over all 336 open issues. Every card sits in exactly one class; a coverage script proved it (336 rows,
336 open, 0 errors). This is a snapshot, not a mirror: `backlog.d/` is the living view. The per-card table holds the
values from BEFORE any label change; no label was changed.

Classes are re-derived, not inherited. Changes from the A–H prior: **A is not empty**: 9 live alarms, 3 reds reproduced
on an older main that need one re-run (#2254, #2285, #3011), and 4 stale cards to retire (#2133, #2145, #2173, #2911).
**E** is narrowed to visible fit and jank (the check-jank instrument cards moved to F, per the skill's "fix the
instrument first"). Two NEW classes appeared since September: **O** (21 unlabeled strategy initiatives and epics, all
filed 2026-11-24 to 12-03) and **P** (control and tracking issues such as the merge brake #3748, which must never be
ranked or closed by hand). Retire candidates are flagged inside their class with a proposed `retire`.

## (a) Classes ordered by cost of delay

| | class | count | retire | why it sits here |
|---|---|---:|---:|---|
| **A** | Red on main | 16 | 4 | Every branch that runs the gate inherits it; nine are live bot alarms updated 2026-12-10, owned by the flake and deps-nightly desks. |
| **B** | Security, privacy, data loss, merge governance | 7 | 0 | Unbounded blast radius; an evicted workspace or an unapproved merge cannot be recalled. |
| **C** | Silent wrong output | 26 | 0 | The artifact is wrong and nothing tells anyone: dropped words, inert overrides, skipped narration. |
| **D** | Accessibility + contrast | 26 | 0 | Measured sub-AA or unreachable for keyboard, screen-reader or CVD readers today. |
| **E** | Visible fit/jank on shipped decks | 10 | 0 | Clipping or drift a reader sees; the fit-everywhere cross-cut. |
| **F** | Blind instruments | 38 | 0 | A gate that reports green without looking lets A, C and D accumulate. |
| **G** | Verification debt (#23) | 22 | 2 | Honest UNVERIFIED claims; clear in batches by surface (#1956). |
| **H** | Flaky / deterministically red tests | 5 | 0 | Each trains a re-run reflex; owned by the flake desk (#33). |
| **I** | Studio/site defects (loud) | 16 | 1 | User-facing, but the user can see them. |
| **J** | Performance | 13 | 0 | Speed, load and CI cost; costs time, not correctness. |
| **K** | Engine architecture + contracts | 39 | 0 | Refactors and contract consolidation; cost compounds slowly. |
| **L** | Features + roadmap | 44 | 0 | New capability; delay costs opportunity, not breakage. |
| **M** | Docs + public surfaces | 21 | 1 | Stale or missing docs. |
| **N** | Process, infra, handoffs, housekeeping | 28 | 6 | Workflow and repo hygiene; includes most stale handoffs. |
| **O** | Strategy initiatives + epics (NEW) | 21 | 0 | Planning documents that say "not implementation authorization"; rank the slices, not the epic. |
| **P** | Control + tracking issues (NEW) | 4 | 0 | State the tooling reads (merge brake) or a desk's tracker; not work to rank. |
| | **total** | 336 | 14 | |

## (b) Disagreements — the label routes the card opposite to its class

Raise = an A–F defect labeled to sort low. Lower = a card labeled high that its class or evidence does not support
(unstarted refactors, redesign briefs, unconfirmed hunches), or a done card. The rule used: the change crosses the
high/medium line, or moves two steps, or lifts an A–D defect off `low`, or retires a medium+ card.

| # | class | current → proposed | why |
|---|---|---|---|
| #3011 | A | medium → **high** | player shows 4K deck at 1280x720; verify-player-input red on clean main |
| #1754 | B | medium → **high** | #22 sanitizer chokepoint: stylesheet channel reopened 4 times |
| #1075 | C | medium → **high** | cards-stack card clips with no overflow signal: silent clipped text |
| #1678 | C | medium → **high** | imported motion scenes silently discarded |
| #2171 | C | medium → **high** | author's dropped chart label still silent |
| #2286 | C | medium → **high** | word-cloud silently drops a word on two shipped slides |
| #1601 | F | medium → **high** | no gate compares player vs PDF; a player-only defect lived on 87 decks |
| #1878 | F | medium → **high** | theme-surface-aa audits one mode per palette: half of every palette ungated |
| #1633 | J | medium → **high** | state-chart deck never settles: transform pipeline loops forever on idle page |
| #1928 | B | high → **medium** | CodeQL rollout decision; deadlock risk if mis-required |
| #501 | C | low → **medium** | glossary split pages show whole-range pill: wrong label, no signal |
| #1611 | C | low → **medium** | authority-chain tier 5+ loses hue: wrong color, live |
| #1838 | C | high → **medium** | caption may bind wrong page across autosplit; unconfirmed |
| #2087 | C | low → **medium** | Inspector shows wrong toggle state on trailing YAML comment |
| #1442 | F | high → **medium** | equivalence harness for fast preview; label high, but no live defect cited beyond a typing regression |
| #1791 | F | high → **medium** | AI faculties tested only against fake replies; eval matrix (paid calls) |
| #2967 | I | high → **medium** | iPad photo-contrast measurement sometimes never arrives |
| #3005 | K | high → **medium** | chart-tree pilot; unstarted refactor line |
| #3006 | K | high → **medium** | chart tree in host frame; unstarted |
| #3007 | K | high → **medium** | unique figure id prefixes; unstarted |
| #3008 | K | high → **medium** | slide tree as host data; unstarted |
| #3010 | K | high → **medium** | Regia narrator; fixes narration saying what the figure didn't draw |
| #1295 | L | high → **medium** | Present screen rework (owner bug, really a feature redesign) |
| #1853 | L | high → **medium** | no way to export a lens; label high, but a missing feature, not a defect |
| #3763 | L | high → **medium** | home page redesign brief; label high, redesign already shipped (#3765) |
| #3785 | L | high → **medium** | docs rebuild around reader paths; label high, a redesign not a defect |
| #515 | L | high → **low** | Google Drive BYO storage; overtaken by Custode #3527 / vault #3581 (fold?) |
| #2133 | A | high → **retire** | 8-deck snapshot from Sep; superseded by rolling alarm #2060 (dupe lead) |
| #2145 | A | high → **retire** | stale examples PDF; committed PDF now re-rendered by nightly bless (15 pages, #3990 2026-12-08) |
| #2173 | A | high → **retire** | two stale goldens (Sep); goldens are bot-blessed nightly since 2026-11-16 note |
| #2306 | G | medium → **retire** | P1 shipped #2326, P3 settled by #2332 (nightly WebKit audit); fold iOS P2 into #1956 |
| #1558 | I | medium → **retire** | first half fixed by #1580 (merged 2026-08-11); zoom half carried by #1578 |
| #1943 | M | medium → **retire** | landing-promotion critiques overtaken by the Nov home redesign (#3618, #3765; #3763/#3771/#3783 carry the work) |
| #2310 | N | high → **retire** | P1+P2 closed by #2331 (merged 2026-09-24, closed #2305/#2308); P3 answered by #2332 |
| #2731 | N | high → **retire** | all P1-P7 resolved in player-as-library note §11.1-11.7; host-parity test exists; followups deleted |
| #2737 | N | medium → **retire** | superseded: 2026-11-16 note replaced step 4; bless PR auto-merges (golden-bless.yml) |

36 disagreements: 12 raises, 24 lowers or retires.

## (c) Proposed priority for the 50 cards with no `priority:` label

Most are the November–December initiatives, epics and handoffs. Each also needs an `area:` and a `type:` (an
`audit:hygiene` gap); the proposed class is shown so an area can follow.

| # | class | proposed | title |
|---|---|---|---|
| #2834 | F | low | test(studio): cover the overlapping-run race in the split hook's collapse restore |
| #2843 | G | low | Real-device pass: tour and lesson voice on iOS Safari (audio unlock, pan, headphones) |
| #2844 | H | medium | e2e: "a tour started in COMPOSE mode follows its typing too" failed once in four runs unde |
| #2911 | A | retire | Nightly platform suites failed |
| #2958 | H | medium | e2e: [mobile] ios-zoom "playground: the editor and its controls hold the 16px floor" never |
| #3208 | L | low | [Idea] Chat Tools and Capabilities |
| #3449 | P | high | release: 1.0.0 to npm — readiness, merge plan, dispatch steps (after the key renames land; |
| #3518 | N | retire | handoff(command-center): Kirk's shift from Thu Nov 26 night — release-critical work, cards |
| #3522 | O | low | [Epic] Agent-native authoring E2 — Agent knowledge and discovery |
| #3525 | J | medium | Measure and simplify what the Studio costs a phone to boot |
| #3526 | B | high | Ask the browser to keep a person's work (persistent storage) |
| #3527 | L | medium | Custode: a storage and sync library with bring-your-own connectors |
| #3528 | K | medium | Lente: the deck state machine — outline, sections, slides, panes, pages and views |
| #3529 | N | low | Audit and optimize the fit-everywhere work (#2988) after it lands, without weakening fit |
| #3530 | K | low | Audit and optimize the base and component CSS without changing how any slide looks |
| #3531 | O | low | [Initiative] Lattice agent-native authoring and design intelligence |
| #3533 | O | low | [Epic] Agent-native authoring E1 — Inference economics and performance |
| #3534 | O | low | [Epic] Agent-native authoring E3 — Capability foundations |
| #3535 | O | low | [Epic] Agent-native authoring E4 — Semantic document operations |
| #3536 | O | low | [Epic] Agent-native authoring E5 — Transactional composition |
| #3537 | O | low | [Epic] Agent-native authoring E6 — Art direction and craftsmanship |
| #3538 | O | low | [Epic] Agent-native authoring E7 — Verification and evaluation |
| #3539 | O | low | [Epic] Agent-native authoring E8 — Agent interoperability |
| #3540 | O | medium | [Initiative] Lattice pre-1.0 licensing, declarative document runtime and corporate Desktop |
| #3541 | O | medium | [Epic] Pre-1.0 E1 — Licensing architecture, copyright provenance and alternative distribut |
| #3542 | O | medium | [Epic] Pre-1.0 E2 — Apache library ecosystem, package cutover and plugin boundaries |
| #3543 | O | low | [Epic] Pre-1.0 E3 — Declarative Document Runtime: contract reuse and independent realizati |
| #3544 | O | low | [Epic] Pre-1.0 E4 — Runtime execution fidelity: venue, narration, Guide, motion and adapti |
| #3545 | O | low | [Epic] Pre-1.0 E5 — Portable exports, Player/Marp independence and artifact compliance |
| #3546 | O | low | [Epic] Pre-1.0 E6 — Proprietary local Desktop: Community and Commercial edition architectu |
| #3547 | O | low | [Epic] Pre-1.0 E7 — Corporate freeware intake, Black Duck/Xray and release evidence |
| #3581 | P | medium | Storage vault: slices 2–10 |
| #3638 | N | retire | Handoff for Sunday 11-29: merges, renames, home page, rc.1 hold |
| #3642 | O | low | [Initiative] Official finish library — deterministic, composable and generative surface de |
| #3643 | O | low | [Initiative] Lattice Portable Publishing and Enterprise Consumption — strategy and evaluat |
| #3644 | O | medium | Initiative: Studio preview performance, deterministic lifecycle, and subsecond correct ren |
| #3654 | B | high | merge gate: enforce disarming armed PRs when the owner stops auto mode or holds a PR |
| #3656 | J | medium | CI kernel: cut CI time and cost (safe wins, signal-gated builds, then smart tests) |
| #3666 | B | medium | plugins(studio): reach every plugin through the contract; secure inline plugins; one desig |
| #3694 | C | medium | export(pdf): a run in an undeclared face stays in the photo, unselectable |
| #3698 | I | medium | engine: a Rollup ES-format bundle fails on @laticent/markup's missing default export |
| #3748 | P | none | Merge brake |
| #3772 | M | low | docs(typography): make the demo deck demonstrate typography, not describe it |
| #3781 | O | low | [Initiative] Segno standards-conforming parsers and fast language readers |
| #3783 | L | medium | Home page story: make the visitor the hero, with Lattice at their side |
| #3858 | L | medium | studio(import): open a deck from a link, so a chat assistant can hand off in one click |
| #3876 | E | high | kpi: the layout overflows easily and looks unbalanced, even on the shipped sample decks |
| #3879 | G | high | Handoff (Picard): raise or verify the PRs merged below VERY HIGH on Dec 5–6, and fix what |
| #3973 | D | medium | Bigger categorical band labels for dark-mode contrast margin (follow-up to #3937) |
| #4024 | P | medium | Studio desktop: the Tauri app from main (plan for the line replacing #2354) |

## (d) Dupe-lead verdicts (`audit:hygiene`'s 9 pairs; both cards opened)

| pair | verdict | action |
|---|---|---|
| #2133 / #2060 | **Same defect, different age.** #2060 is the live overflow-nightly alarm (updated 2026-12-10); #2133 is a Sep-8 snapshot of 8 decks clipping that the ratchet did not record. The alarm now owns the truth. | Retire #2133 into #2060 (flake desk). |
| #2277 / #1914 | **Not a dupe.** Both involve speaker-note HTML comments, but #2277 is a lint bug (`narrationText` keeps notes) and #1914 is a gotcha doc (fixture prose ships as a note). | Keep both; cross-link. |
| #1893 / #1234 | **Not a dupe.** Same "gaps left open by #N" template; #1893 is highlight-grammar verification (#1884), #1234 is adaptive ADR audit leftovers (#1220). | Keep both. |
| #3530 / #3529 | **Not a dupe; sequenced siblings.** #3530 audits base/component CSS; #3529 audits what #2988 (fit everywhere) added. Shared desks, disjoint scope. | Keep; note #3529 waits on #2988. |
| #1956 / #1398 | **Not a dupe; member and index.** #1398 (narrated audio never heard) is a real-surface verification item, but #1956's 91-claim index does not list it. | Keep #1398; add it to #1956's index. |
| #2301 / #2299 | **Predecessor and successor.** #2300 (merged 2026-09-22) shipped all three #2299 items (gotchas `ROW_CAP` = 280 is in `tools/build-gotchas-index.js:306`). #2301 holds what #2300 left. | Retire #2299; keep #2301. |
| #2154 / #2153 | **Not a dupe.** Two separate false-COLLISION causes in `check-jank` (full-bleed anchor vs rotated AABB). | Keep both; fix both before the #2240 sweep. |
| #1764 / #288 | **Not a dupe.** #288 is the engine's front-matter contract; #1764 is the Playground panel UI folding onto Studio rows. | Keep both. |
| #2160 / #2159 | **Deliberate split.** #2159 was rewritten on 2026-09-13 to move four instrument-limit rules into #2160. | Keep both. |

Not in the hygiene list but found while reading: **#970, #3423 and #1922** are three cards for the same stale-branch
cleanup (all named branches still exist; 252 `claude/*` branches on origin now, up from #1922's 112). Fold #970 and
#3423 into #1922.

## (e) Retire candidates (done, superseded, stale handoffs)

Evidence is from `origin/main` `ad129cb` and the REST API, 2026-12-11.

| # | kind | evidence |
|---|---|---|
| #2299 | done | PR #2300 merged 2026-09-22 ("cap a gotcha's index row, size the thinking lever, settle house-style §1"); `ROW_CAP = 280` at `tools/build-gotchas-index.js:306`; remainder carried by #2301. |
| #2310 | stale handoff, done | P1/P2 were #2305/#2308, both closed `completed` 2026-09-24 by PR #2331 (merged 2026-09-24T02:53Z). P3 (WebKit CI arm) was answered by #2332 (merged 2026-09-24: nightly WebKit baseline audit, report-only). |
| #2731 | stale handoff, done | All seven followups (`2728-p1..p3`) are gone from `followups.d/`; the player-as-library note records each outcome in §11.1–§11.7; `test/integration/export/player-host-parity.test.js` exists; `media.consentOrigins` in `lib/export/player-seal.mjs` is P4. |
| #2737 | superseded | The goldens note is headed "PART SUPERSEDED (2026-11-16)": step 4 was replaced by per-golden self-merging bless; `.github/workflows/golden-bless.yml:109` turns on auto-merge. Followup `2570-p2-…` is gone. |
| #3638 | stale handoff | Dated Sunday 11-29 command-center handoff. Every in-progress PR it names merged: #3597 (11-28), #3620 (11-28), #3633 (11-30), #3632 (11-30), #3572 (11-30), #3639 (12-01), #3637 (12-01). |
| #3518 | stale handoff | Dated Nov 26 shift handoff between accounts; its named sign-off PRs #3510 (11-27) and #3517 (11-27) merged; superseded by #3638 and later checkpoints. |
| #2306 | mostly done | P1 shipped in #2326 (merged 2026-09-24), P3 settled by #2332. Only P2 (iOS Safari UNVERIFIED) is left: move that line into #1956 surface 2, then close. |
| #2449 | mostly done | Its own "Already shipped" note: P1 landed with #2468, P3 with #2580 (both merged). Only real Mac/Windows system-verdict screens remain: move into #1956, then close. |
| #2133 | superseded | Sep-8 snapshot of the overflow baseline; the rolling alarm #2060 is live and owned. |
| #2145 | superseded | Committed `examples/portrait-prose-deboost.pdf` now has 15 pages and the PDF set was last re-rendered by the nightly bless #3990 (2026-12-08); the 28-vs-31 claim no longer describes main. Goldens are bot-blessed since the 2026-11-16 note. |
| #2173 | superseded | Same mechanism: "nothing watches a golden nobody edits" is what the nightly self-merging bless now does. Re-run its two-golden check once before closing. |
| #2911 | stale alarm | `.github/workflows/platform-suites.yml` header: the `schedule` cron was removed, so nothing will append to or close this issue; last of 344 comments is 2026-11-02; the last five dispatch runs on 12-06/12-07 are green except one branch run. Close per its own text ("close when the suites are green again"). |
| #1558 | done (half) + carried | The guard half shipped in #1580 (merged 2026-08-11); #1578 explicitly carries the zoom half. |
| #1943 | superseded | Critiques of the July landing promotion; the home page was redesigned in Nov (#3618, then #3765), and #3763/#3771/#3783 carry the current work. |

Weaker candidates (the owner's call, not proposed): #515 Google Drive BYO storage (likely overtaken by Custode #3527
and the storage vault #3581); #2254 heatmap clipping (Sep; probably now inside #2060's ratchet, re-run before
closing); #2285 and #3011 (reds measured on Oct/Nov main; re-run the three gates and `verify-player-input` before
acting, because each is either a live A or a retire).

Not retire candidates although they look old: #2301, #2337, #2438, #2604 (items still open, checked against
`followups.d/` and the docs), #3879 (Dec 5–6, live), #3658 (owner decisions pending), #3748 (merge brake: control
state, never close by hand).

## (f) Top 25 by cost of delay

1. **#2912** — Studio sandbox specs red on main; the card says treat it as a possible leak until shown otherwise.
2. **#1845** — render-regression nightly red on main; every render-touching branch inherits it.
3. **#2060** — overflow ratchet above baseline: a shipped slide clips.
4. **#4020** — Studio and CLI player files differ: one export path ships different bytes.
5. **#2035** — Studio E2E nightly red on main.
6. **#2989** — fit nightly: a component splits worse than baseline (content clipped or lost).
7. **#3346** — SkillSpector: an agent skill carries an unexcused security finding.
8. **#3072** — Firefox live-session spec red on main.
9. **#3654** — an armed PR still merges after the owner says `hold` or `auto off`: unapproved merges to main.
10. **#3526** — no `navigator.storage.persist()`: the browser may evict a person's work.
11. **#1931** — two Actions secrets may fail silently green after the org rehost.
12. **#2285** — three on-demand gates red on main, including 1.00:1 invisible text on a shipped deck (re-run first).
13. **#3011** — the exported player crushes a 4K deck to 1280×720; its own check is red on clean main.
14. **#1754** — the #22 stylesheet sink has reopened four times; one chokepoint ends the class.
15. **#1513** — narration silently skips most of a slide on the on-device rung.
16. **#1865** — every Studio/AI/Fabricate theme silently loses categorical texture.
17. **#1861** — `--cat-N-fill` overrides are silently inert on nine textured themes.
18. **#1605** — quadrant silently deletes item names that do not fit.
19. **#1901** — two trailing paragraphs abort the coda: the Key Insight prints as body text.
20. **#1075** — cards-stack clips a card's text with no overflow signal.
21. **#2286** — word-cloud silently drops a word on two shipped slides.
22. **#1410** — `<strong>` is dark-on-dark on the inverse title surface.
23. **#2077** — inline code on the compare-prose tag is 1.16:1, effectively invisible.
24. **#1878** — the AA gate audits one mode per palette, so half of every palette is ungated.
25. **#1601** — nothing compares the player to the PDF; the last player-only defect lived on 87 decks.

## Cross-cutting notes

- **Jank lens** (a view, not a partition): E holds 10 cards, but the instrument cards #2153, #2154, #2155, #2160,
  #2168 and #2187 sit in F on purpose. Fix #2153 and #2154 (both false COLLISIONs) before #2240's census sweep, as the
  skill says.
- **Accessibility lens**: D holds 26 cards; also accessibility-shaped but classed elsewhere: #2285 (A, invisible text),
  #1878 and #1937 (F, gates that look at a fraction), #1921 (G, low-vision zoom loss on iOS).
- **Verification debt** (G, 22 cards) mostly clears with one iPhone: #667, #783, #1216, #1541, #1579, #1591, #1617,
  #1921, #2843 and the residues of #2306/#2449. #1398 needs audio, #1906 needs only a browser.
- **Unlabeled strategy cards (O, 21)**: ranking an epic is noise. Propose `priority:low` plus `type:epic` for all
  except the pre-1.0 licensing line (#3540, #3541, #3542 at medium, because the owner chose "ship now") and #3644
  (medium, the Studio preview perf mission).

## (g) Every card

| # | class | current | proposed | reason |
|---|---|---|---|---|
| #1845 | A | critical | critical | nightly render-regression tier red on main (live alarm) |
| #2060 | A | critical | critical | overflow ratchet above baseline on main (live alarm) |
| #2035 | A | high | high | Studio E2E nightly red on main (live alarm) |
| #2285 | A | high | high | three on-demand gates red on main incl. 1.00:1 invisible text (Oct; re-run needed) |
| #2912 | A | high | high | Studio sandbox security specs red on main: treat as possible leak |
| #2989 | A | high | high | fit-nightly: a component splits worse than baseline on main |
| #3011 | A | medium | high | player shows 4K deck at 1280x720; verify-player-input red on clean main |
| #3072 | A | high | high | Firefox live-session spec red on main (live alarm) |
| #3121 | A | high | high | perf-nightly docs regression (live alarm) |
| #3346 | A | high | high | SkillSpector unexcused security finding (live alarm; security-shaped) |
| #4020 | A | high | high | Studio/CLI player parity red on main (live alarm) |
| #2254 | A | medium | medium | heatmap gallery clips p3/p4 on main (Sep, likely in #2060 ratchet) |
| #2133 | A | high | retire | 8-deck snapshot from Sep; superseded by rolling alarm #2060 (dupe lead) |
| #2145 | A | high | retire | stale examples PDF; committed PDF now re-rendered by nightly bless (15 pages, #3990 2026-12-08) |
| #2173 | A | high | retire | two stale goldens (Sep); goldens are bot-blessed nightly since 2026-11-16 note |
| #2911 | A | — | retire | nightly schedule removed from platform-suites.yml; last append 2026-11-02; recent dispatch runs green |
| #1754 | B | medium | high | #22 sanitizer chokepoint: stylesheet channel reopened 4 times |
| #1931 | B | high | high | two Actions secrets may fail silently green after rehost |
| #3526 | B | — | high | no persistent storage: browser may evict a person's work |
| #3654 | B | — | high | armed PRs merge after owner stops auto/holds: unapproved merges |
| #1928 | B | high | medium | CodeQL rollout decision; deadlock risk if mis-required |
| #3652 | B | medium | medium | privacy notice and newsletter compliance before 1.0 |
| #3666 | B | — | medium | plugin contract; secure inline plugins |
| #1075 | C | medium | high | cards-stack card clips with no overflow signal: silent clipped text |
| #1513 | C | high | high | narration silently skips most of a slide on on-device rung |
| #1605 | C | high | high | quadrant silently deletes names that don't fit |
| #1678 | C | medium | high | imported motion scenes silently discarded |
| #1861 | C | high | high | --cat-N-fill overrides silently inert on 9 textured themes |
| #1865 | C | high | high | derive.js emits no texture: every generated theme silently loses channel |
| #1901 | C | high | high | two trailing paragraphs abort coda harvest: Key Insight unstyled |
| #2171 | C | medium | high | author's dropped chart label still silent |
| #2286 | C | medium | high | word-cloud silently drops a word on two shipped slides |
| #501 | C | low | medium | glossary split pages show whole-range pill: wrong label, no signal |
| #1346 | C | medium | medium | wrapped code continues flush-left, reads as a dedent in Python/YAML |
| #1611 | C | low | medium | authority-chain tier 5+ loses hue: wrong color, live |
| #1716 | C | medium | medium | Studio silent when export squares a rounded deck |
| #1838 | C | high | medium | caption may bind wrong page across autosplit; unconfirmed |
| #1932 | C | medium | medium | headline: silent no-op on split-panel/compare |
| #1953 | C | medium | medium | validateEssentials accepts dark bg for light slots |
| #1994 | C | medium | medium | Studio theme named like a built-in replaces it; memo keys on name |
| #2087 | C | low | medium | Inspector shows wrong toggle state on trailing YAML comment |
| #3694 | C | — | medium | undeclared-face text unselectable in PDF, looks fine |
| #1925 | C | low | low | print band pole pin inert on export path; latent |
| #1948 | C | low | low | reveal-only SVG path gets stroke-drawn |
| #2034 | C | low | low | directive scan not CommonMark in containers |
| #2053 | C | low | low | lens CSS by position unchecked; stated bound |
| #2256 | C | low | low | mismatched end tag desyncs walkTopLevel |
| #2278 | C | low | low | word-cloud desc reads counts, caption reads rank |
| #2290 | C | medium | low | state-chart ending decided by two rules |
| #1213 | D | high | high | chart text in raw cqi with no floor: ~9px labels at portrait |
| #1410 | D | high | high | `<strong>` dark-on-dark on inverse title surface: unreadable text |
| #1412 | D | high | high | a11y palettes fail mark-vs-canvas on 9 of 12 slots in dark |
| #1745 | D | high | high | 285 sub-AA text runs in exported players, 148 genuinely low |
| #1862 | D | high | high | pie legend swatch untextured: worse for CVD readers |
| #1864 | D | high | high | categorical fill ramp ΔE 0.013 vs 0.15 floor |
| #1886 | D | high | high | kanban lane tag sub-AA on plain card |
| #1927 | D | high | high | parked preview iframe stays in tab order and a11y tree |
| #2077 | D | high | high | inline code on compare-prose tag 1.16:1: invisible |
| #2274 | D | high | high | Gantt status: no text/glyph/texture channel (color-only) |
| #1431 | D | medium | medium | generator prompt still offers stroke token as text color |
| #1464 | D | medium | medium | confidence meter 10px on a slide: unreadable |
| #1574 | D | medium | medium | chart categorical on-fill ink uncurated |
| #1615 | D | medium | medium | per-slide dark class collapses a11y categorical ramp |
| #1640 | D | medium | medium | export-path cascade fix prerequisites + three off-path defects |
| #1685 | D | medium | medium | a11y --diagram-critical flat on dark slide |
| #1736 | D | medium | medium | color-mode: dark reaches light-only a11y themes |
| #1905 | D | medium | medium | state inks never scored as ink: latent sub-AA in 6 palettes |
| #1929 | D | medium | medium | theme picker unreachable at 820px |
| #1933 | D | medium | medium | toolbar dial wrong ARIA pattern; touch targets under floor |
| #1954 | D | medium | medium | reduced-motion viewer sees empty stage |
| #1975 | D | medium | medium | disabled Save explains itself to pointer only |
| #2225 | D | medium | medium | watermark ink keyed on .dark class, not resolved ground |
| #3973 | D | — | medium | dark-mode band labels thin contrast margin |
| #1355 | D | low | low | --measure-body 36em compatibility value; typographic debt |
| #1847 | D | low | low | status pill border 2.18:1 on mute state |
| #1875 | E | high | high | declared capacity coda-blind: 7 layouts clip an in-budget slide |
| #3876 | E | — | high | kpi overflows on shipped Studio sample deck (owner saw FIX ME badge) |
| #1318 | E | medium | medium | kpi tall capacity never validated; overflow risk |
| #1919 | E | medium | medium | adjacent quadrants render different sizes from lede length |
| #2054 | E | medium | medium | split run's last page shifts content down |
| #2240 | E | low | medium | jank census: 77 leads, 0 verdicts (after #2153/#2154) |
| #1375 | E | low | low | requirement diagram wrapped Text row collides |
| #1429 | E | low | low | move overflow markers to bottom edge (owner decided) |
| #2159 | E | low | low | list-tabular pill rule lacks gallery coverage |
| #2224 | E | low | low | page number ink 4px higher on root frame |
| #1601 | F | medium | high | no gate compares player vs PDF; a player-only defect lived on 87 decks |
| #1878 | F | medium | high | theme-surface-aa audits one mode per palette: half of every palette ungated |
| #1902 | F | high | high | nothing gates who addresses .cell-coda; six families broke silently |
| #2282 | F | high | high | check-chart-fit strips the deck's own size: measures a deck nobody wrote |
| #1270 | F | medium | medium | single-slide vs deck invariant: gate half missing |
| #1308 | F | medium | medium | slice/deck sweep doesn't measure what ships |
| #1405 | F | medium | medium | matrix-grid ::after labels never inspected for clip |
| #1442 | F | high | medium | equivalence harness for fast preview; label high, but no live defect cited beyond a typing regression |
| #1459 | F | medium | medium | theme token contract hand-kept in 4 places, drifted 95 vs 91, carta unchecked |
| #1550 | F | medium | medium | coverWindow fix unguarded: revert passes 5773 tests |
| #1623 | F | medium | medium | theme color change stales artifacts 3 hops deep, no per-PR gate |
| #1791 | F | high | medium | AI faculties tested only against fake replies; eval matrix (paid calls) |
| #1855 | F | medium | medium | bench:check never sets won for browser tiers: wins reported as variance |
| #1871 | F | medium | medium | no gate reads the PDF tag tree |
| #1872 | F | medium | medium | split oracle verified map empty: 28 pinned, none attested |
| #1937 | F | medium | medium | site a11y gate scans 1 of 18 palettes, 12 of 88 routes |
| #1966 | F | medium | medium | style judges calibrated on unvalidated corpus (circular) |
| #2134 | F | medium | medium | E2E runs against a site build would not ship |
| #2153 | F | medium | medium | check-jank AABB on rotated anchor: false COLLISION (fix before sweeping) |
| #2154 | F | low | medium | check-jank no full-bleed notion: false COLLISION (fix before sweeping) |
| #2187 | F | medium | medium | family conformance can't see an inert orientation rule |
| #2283 | F | medium | medium | stalenessAgainstInputs blind to committed-stale PDF |
| #800 | F | low | low | promote @smoke e2e to PR gate; CI-contract decision |
| #1069 | F | medium | low | proseWordCount counts fenced code: lint false positive |
| #1586 | F | low | low | nothing bounds Studio cold first paint |
| #1767 | F | low | low | golden-diff drops montage, blames missing ImageMagick |
| #1856 | F | medium | low | bench comparability contract decision |
| #1889 | F | medium | low | bounded pre-capture wait undetectable (accepted trade) |
| #1898 | F | low | low | pick surface tested only on author's own briefs |
| #1913 | F | low | low | red-team typed-glyph gate |
| #1915 | F | low | low | e2e-ai alarm never run in Actions |
| #1946 | F | low | low | defaultFontSize axis unexercised |
| #2025 | F | low | low | Studio export e2e on per-PR gate? CI decision |
| #2155 | F | low | low | check-jank cannot sweep big-number/quote |
| #2160 | F | low | low | four live rules reported unexercised; instrument blind |
| #2168 | F | low | low | page number position never measured |
| #2277 | F | low | low | lint coaches on speaker notes (FP); not a dupe of #1914 |
| #2834 | F | — | low | split-hook collapse-restore race uncovered |
| #3879 | G | — | high | raise/verify PRs merged below VERY HIGH on Dec 5-6 (owner wants none unfinished) |
| #1906 | G | medium | medium | carbone default-light never opened on web surfaces |
| #667 | G | low | low | debug overlay touch on real iOS: UNVERIFIED (#1956 surface 2) |
| #783 | G | low | low | Explore surface on real iOS: UNVERIFIED (#1956) |
| #1097 | G | low | low | verify parseFinishReply json contract |
| #1216 | G | medium | low | three mobile Studio claims owed a real device (#1956) |
| #1396 | G | low | low | .lattice restore comment misplacement: unreproduced suspicion |
| #1398 | G | low | low | narrated Present audio never heard; sibling of #1956, not in it |
| #1516 | G | low | low | two narration hazards reasoned, not reproduced |
| #1541 | G | low | low | presenter swipe/wheel on real touch: UNVERIFIED (#1956) |
| #1579 | G | low | low | player pinch guard on real phone: UNVERIFIED (#1956) |
| #1591 | G | low | low | iPadOS boot seed: UNVERIFIED (#1956) |
| #1617 | G | low | low | crash report on real iOS: UNVERIFIED (#1956) |
| #1893 | G | medium | low | #1884 verification gaps (unreachable surfaces) |
| #1921 | G | low | low | Studio suppresses Safari pinch: low-vision zoom loss, UNVERIFIED (#1956) |
| #1947 | G | low | low | anima gradients unverified on quadrant/radar/map |
| #1956 | G | low | low | index of 91 UNVERIFIED claims; batch-clear by surface |
| #2189 | G | low | low | tablet Studio crash, unreproducible without device record |
| #2604 | G | low | low | Live: device regency check + TURN decision remain |
| #2843 | G | — | low | tour voice on real iOS: UNVERIFIED |
| #2306 | G | medium | retire | P1 shipped #2326, P3 settled by #2332 (nightly WebKit audit); fold iOS P2 into #1956 |
| #2449 | G | low | retire | P1 #2468, P3 #2580 merged; only Mac/Windows system screens remain: fold into #1956 |
| #1607 | H | low | medium | split.spec component-pick flakes 1 in 4 |
| #1747 | H | medium | medium | docs-build exits 1 on teardown error; intermittent |
| #1748 | H | medium | medium | playground-first-paint flakes on main under load |
| #2844 | H | — | medium | demo-mobile compose tour spec failed 1 in 4 under load |
| #2958 | H | — | medium | ios-zoom mobile spec never finds .cm-content: deterministic red |
| #1621 | I | high | high | crash report invisible after browser's own post-crash reload (real phone report) |
| #1247 | I | medium | medium | stale-deployment `<script>` channel: part of app fails to load |
| #1266 | I | medium | medium | keyboard covers settings rows on phone (one file only) |
| #1585 | I | medium | medium | resting thumb silently disables swipe in exported player |
| #1944 | I | medium | medium | tablet header overflows below ~787px |
| #2192 | I | medium | medium | Library search Clear button unclickable at docked width |
| #2967 | I | high | medium | iPad photo-contrast measurement sometimes never arrives |
| #3698 | I | — | medium | Rollup ES bundle fails on markup default export (consumer break) |
| #634 | I | low | low | AI generator emits inert [x] markers for RAG prompt |
| #983 | I | low | low | de-jargon lens suggester strings |
| #1231 | I | low | low | URL-addressable panels |
| #1241 | I | medium | low | dropdown-menu portal misses lx-ui scope |
| #1267 | I | low | low | free-form panel inputs under keyboard + gate |
| #1284 | I | medium | low | autocomplete not context-aware; owner idea, feature-sized |
| #1995 | I | low | low | invalid theme name disables Save silently |
| #1558 | I | medium | retire | first half fixed by #1580 (merged 2026-08-11); zoom half carried by #1578 |
| #1633 | J | medium | high | state-chart deck never settles: transform pipeline loops forever on idle page |
| #2190 | J | medium | medium | cold paste paints raw Mermaid source 13-27 frames |
| #3525 | J | — | medium | measure Studio phone boot cost (iOS failures) |
| #3648 | J | medium | medium | modulepreload coverage alarm (live, 2026-12-10) |
| #3656 | J | — | medium | CI kernel: ~14.8k runner-min/day |
| #3961 | J | medium | medium | chart code loaded at startup regardless of slide |
| #1077 | J | low | low | offscreen anima scenes don't pause |
| #1162 | J | low | low | keep preview iframe warm |
| #1436 | J | low | low | prefetch Studio assets after home loads |
| #1503 | J | medium | low | narration encoder integration loose ends |
| #1539 | J | low | low | slice cache smaller than preview budget |
| #2191 | J | low | low | typing peaks at 96 documents; unidentified |
| #3149 | J | medium | low | precompress narration clips |
| #1193 | K | medium | medium | manifests drifted from split classifications; no enforcement |
| #1339 | K | medium | medium | four vocabulary enumerations disagree |
| #3005 | K | high | medium | chart-tree pilot; unstarted refactor line |
| #3006 | K | high | medium | chart tree in host frame; unstarted |
| #3007 | K | high | medium | unique figure id prefixes; unstarted |
| #3008 | K | high | medium | slide tree as host data; unstarted |
| #3010 | K | high | medium | Regia narrator; fixes narration saying what the figure didn't draw |
| #3528 | K | — | medium | Lente as deck state machine |
| #180 | K | low | low | epic: resolution-independent charts; architecture, no live defect |
| #283 | K | low | low | !important audit; prerequisite cleanup, no user cost |
| #286 | K | medium | low | variant/component class collisions; latent, no reported break |
| #1087 | K | medium | low | Motion faculty duplicates scene CSS; drift trap |
| #1221 | K | medium | low | decorator-stamped intent spike |
| #1316 | K | low | low | canvas glass pane dead in shipped corpus |
| #1319 | K | medium | low | kpi row count in CSS; refactor |
| #1333 | K | medium | low | preview-route probe over-matches, quadratic scan |
| #1368 | K | low | low | data-class read as identity; latent wrong |
| #1395 | K | low | low | line-ending spike, no demonstrated defect |
| #1494 | K | medium | low | shell CSS in template literals; build trap |
| #1502 | K | low | low | two buildReadAlong exports; naming hazard |
| #1522 | K | medium | low | classify variantAxes for 36 components |
| #1534 | K | medium | low | skeletons hand-mirror components; spike |
| #1542 | K | medium | low | blankCode regex approximation on preview path |
| #1603 | K | low | low | player sizing rules may be redundant |
| #1764 | K | medium | low | fold deck-config.js onto Studio rows |
| #1869 | K | low | low | decide fate of live-DOM mirror render path |
| #1903 | K | low | low | coda.dock per-variant structure |
| #1909 | K | medium | low | two engine sites still type a glyph (#29 objective) |
| #1934 | K | low | low | cq self-reference one tier down; 50 values track viewport |
| #1940 | K | low | low | spectrum bar border-top suppressed ad hoc |
| #1941 | K | low | low | @theme scan bound 4096 chars on published API |
| #2137 | K | low | low | display math line refuses slide position (fallback only) |
| #2172 | K | medium | low | capacity and split are one switch |
| #2258 | K | low | low | epic: one naming construct for set members |
| #2265 | K | medium | low | route hand-rolled h2 regexes through kernel |
| #2295 | K | low | low | narration re-implements list nesting |
| #3009 | K | medium | low | convert other 25 kinds |
| #3012 | K | medium | low | plugin packages |
| #3530 | K | — | low | CSS audit without visual change; distinct from #3529 |
| #506 | L | high | high | live auto-split on preview surfaces (Fluid P2/P4); preview disagrees with export |
| #288 | L | medium | medium | front-matter deck-config contract; planned engine feature |
| #380 | L | medium | medium | narrative step model umbrella; ratified direction |
| #1295 | L | high | medium | Present screen rework (owner bug, really a feature redesign) |
| #1569 | L | medium | medium | lint stray front matter that costs a slide |
| #1790 | L | medium | medium | models may use style:; policy unenforced |
| #1853 | L | high | medium | no way to export a lens; label high, but a missing feature, not a defect |
| #1866 | L | medium | medium | author switch for categorical texture |
| #2281 | L | medium | medium | Present Guide handles: four surfaces left |
| #3527 | L | — | medium | Custode storage library design |
| #3763 | L | high | medium | home page redesign brief; label high, redesign already shipped (#3765) |
| #3771 | L | medium | medium | home page follow-ups incl. two defects |
| #3783 | L | — | medium | home page story (feedback draft) |
| #3785 | L | high | medium | docs rebuild around reader paths; label high, a redesign not a defect |
| #3858 | L | — | medium | open a deck from a link |
| #289 | L | medium | low | $var interpolation grammar; feature, no demand signal on card |
| #476 | L | medium | low | kanban per-card detail reveal; Tier-2 nicety |
| #515 | L | high | low | Google Drive BYO storage; overtaken by Custode #3527 / vault #3581 (fold?) |
| #527 | L | low | low | alignment modifier exploration |
| #554 | L | medium | low | N-up split frame; idea |
| #648 | L | medium | low | render-in-the-loop for Studio-AI; spike |
| #964 | L | low | low | lens suggestions via NLP; spike |
| #982 | L | low | low | AI voice-rewrite behind diff gate |
| #1061 | L | low | low | anima component design spike |
| #1138 | L | low | low | fluid viewer edge-cap follow-ups, non-blocking |
| #1461 | L | medium | low | measure LLM fit judge before recommender UI |
| #1468 | L | medium | low | code-block surface outside .code slides; design question |
| #1492 | L | low | low | per-export audio quality control |
| #1578 | L | medium | low | exported player has no zoom (inert pinch now) |
| #1713 | L | low | low | PPTX rounded corners via background |
| #1765 | L | low | low | UI for narrative grammar directives |
| #1841 | L | medium | low | hand-edit theme CSS / finish recipe |
| #1854 | L | medium | low | player carries no lenses |
| #1892 | L | medium | low | let a component decline the coda |
| #1935 | L | low | low | shared deck has no voice |
| #1938 | L | medium | low | backup carries no asset history; format change |
| #1951 | L | medium | low | three Coach/Chat follow-ups |
| #1973 | L | medium | low | Mermaid ::: classes for categorical tokens |
| #2082 | L | low | low | Marp kit rework; blocked on npm publish |
| #2643 | L | low | low | two-browser Live specs nightly |
| #2644 | L | low | low | stereo high fidelity |
| #3208 | L | — | low | Architect chat tools (feedback idea) |
| #3925 | L | medium | low | five backdrop controls |
| #3992 | L | medium | low | soft-panel edges follow card-spectrum |
| #1784 | M | medium | medium | capacity absent from 40 of 61 components while AGENTS.md leads with it |
| #1945 | M | medium | medium | 54 of 59 components lack agent-contract fields |
| #279 | M | low | low | README says 25 Mermaid types (still true on main), gallery 26 |
| #294 | M | low | low | document pixel-check + hook decision |
| #305 | M | medium | low | two doc-index tables drift; docs hygiene |
| #307 | M | medium | low | treatments ADR status stale; one-line flip |
| #308 | M | medium | low | P4 ADR still reads pre-code; one-line flip |
| #309 | M | low | low | Mermaid contract in 3 docs |
| #310 | M | low | low | legacy Part 1-11 numbering |
| #519 | M | low | low | four portrait demo decks owed (#9 debt) |
| #797 | M | low | low | 28 of 30 showcase WebPs unused; shrink flags |
| #1234 | M | low | low | adaptive ADR audit leftovers |
| #1794 | M | medium | low | owner-only public surfaces state wrong counts |
| #1900 | M | low | low | split studio-playground gotchas file |
| #1908 | M | low | low | palette-audit deck shows carbone dark-only |
| #1910 | M | low | low | decision note cites wrong rule |
| #1914 | M | medium | low | gotcha: fixture prose ships as speaker note |
| #1950 | M | low | low | dated 53-component counts; unrun measurement |
| #2146 | M | low | low | six surfaces say masthead-bay holds logo |
| #3772 | M | — | low | typography demo deck should demonstrate |
| #1943 | M | medium | retire | landing-promotion critiques overtaken by the Nov home redesign (#3618, #3765; #3763/#3771/#3783 carry the work) |
| #1537 | N | medium | medium | SessionStart skips docs install on warm container: stale deps all session |
| #1907 | N | medium | medium | palette:bless destroys hand-written justification notes |
| #1912 | N | medium | medium | enable_pr_auto_merge silently arms MERGE commit: document trap |
| #3658 | N | medium | medium | deferred owner decisions on Kirk PRs |
| #3759 | N | medium | medium | Playwright everywhere, retire Puppeteer |
| #292 | N | medium | low | feature-deck archive policy; housekeeping |
| #293 | N | medium | low | graduation trigger automation; process nicety |
| #970 | N | low | low | delete 3 old-browser branches (still exist); fold into #1922 |
| #1252 | N | medium | low | agent-error clustering spike; process |
| #1369 | N | low | low | 15 test files hand-roll Chromium resolver |
| #1749 | N | low | low | move 3 integration tests to unit |
| #1899 | N | medium | low | gotchas taxonomy rot guard |
| #1922 | N | low | low | 252 stale claude/* branches (was 112); absorb #970, #3423 |
| #2086 | N | low | low | four cuts of component prose in agent kit |
| #2213 | N | low | low | standing DoR sweep of grandfathered cards (owns audit:queue gaps) |
| #2301 | N | low | low | context-cost leftovers: n=1 re-measure, build.js wording |
| #2337 | N | low | low | axis handoff: P1-P3 followups still live |
| #2438 | N | low | low | PDF writer handoff: CI-gate decision + known limits remain |
| #3423 | N | low | low | 8 stale scratch branches (still exist); fold into #1922 |
| #3529 | N | — | low | audit fit work after #2988; not a dupe of #3530 |
| #3660 | N | low | low | workflow kit design inputs; parked |
| #3678 | N | low | low | 2-agent vs trio experiment; parked |
| #2299 | N | low | retire | all three items shipped in #2300 (merged 2026-09-22); remainder lives in #2301 |
| #2310 | N | high | retire | P1+P2 closed by #2331 (merged 2026-09-24, closed #2305/#2308); P3 answered by #2332 |
| #2731 | N | high | retire | all P1-P7 resolved in player-as-library note §11.1-11.7; host-parity test exists; followups deleted |
| #2737 | N | medium | retire | superseded: 2026-11-16 note replaced step 4; bless PR auto-merges (golden-bless.yml) |
| #3518 | N | — | retire | dated shift handoff (Nov 26); named PRs #3510, #3517 merged; superseded by #3638 and later |
| #3638 | N | — | retire | dated Sunday 11-29 handoff; every in-progress PR it names merged (#3597, #3620, #3572, #3633, #3639, #3637, #3632) |
| #3540 | O | — | medium | pre-1.0 licensing initiative; owner said ship now |
| #3541 | O | — | medium | E1 licensing/provenance; gates 1.0 rights |
| #3542 | O | — | medium | E2 Apache library cutover; pre-1.0 |
| #3644 | O | — | medium | Studio preview perf initiative |
| #3522 | O | — | low | E2 epic: agent knowledge |
| #3531 | O | — | low | agent-native initiative (control doc) |
| #3533 | O | — | low | E1 epic |
| #3534 | O | — | low | E3 epic |
| #3535 | O | — | low | E4 epic |
| #3536 | O | — | low | E5 epic |
| #3537 | O | — | low | E6 epic |
| #3538 | O | — | low | E7 epic |
| #3539 | O | — | low | E8 epic |
| #3543 | O | — | low | E3 runtime boundary |
| #3544 | O | — | low | E4 runtime fidelity |
| #3545 | O | — | low | E5 portable exports compliance |
| #3546 | O | — | low | E6 Desktop editions |
| #3547 | O | — | low | E7 corporate intake |
| #3642 | O | — | low | finish library initiative |
| #3643 | O | — | low | portable publishing initiative |
| #3781 | O | — | low | Segno initiative (owner: critical to perf) |
| #3449 | P | — | high | 1.0 npm release tracker (release desk); not ranked work |
| #3581 | P | — | medium | storage vault slice tracker (storage desk) |
| #4024 | P | — | medium | Studio desktop line tracker (fresh) |
| #3748 | P | — | none | merge-brake control issue; never close or relabel by hand |

## Follow-up pass 1

The same day, the desk checked 115 of the 775 `followups.d/` notes against `main`. The selection rule: a note recorded
2026-12-04 to 12-06, a note blocked on a PR that has since closed, or a note that names an open issue.

| outcome | count | where it went |
|---|---:|---|
| done on `main` | 11 | deleted in this PR, each with its proof in the PR body |
| duplicate | 2 | deleted in this PR: 2971-p1 (the rolling issue #2035 covers it) and 2997-p3 (folded into 3050-p1) |
| partly done | 4 | narrowed in this PR to what is left: 2336-p3, 2556-p3, 3830-p2, 3830-p3 |
| large and open | 31 | kept as they are |
| kept | about 67 | still open and correctly described |

Four flaky-test notes went to the 🧪 flake desk (#33), not into this PR: 3045-p1, 3304-p2, 2950-p4 and 2640-p3.

The owner approved this write-back with "a" in the command center (event `e6af937b-419a-4a74-98ae-63350ec71d77`,
2026-12-11 03:49 UTC). The label changes in (b) and (c) and the issue closes in (e) are the backlog desk's to put to
the owner; this note changes no label.

## Follow-up pass 2 (2026-12-12)

The desk checked 180 more notes against `main`: all 34 high-severity notes and the 146 oldest medium ones. The
write-back session re-checked each claim on `main` 0cf9ce4 before acting, and changed four outcomes the desk had
proposed (marked below).

| outcome | count | where it went |
|---|---:|---|
| done on `main` | 5 | deleted: 2595-p1, 2327-p3, 2929-p1, 2992-p2, 2743-p1, each with its proof in the PR body |
| superseded | 1 | deleted: 2466-p2 (both Dependabot groups landed by later PRs) |
| duplicate | 1 | deleted: 2899-p2 (folded into 3021-p14) |
| partly done | 7 | narrowed to what is left: 2962-p5, 2378-p2, 2376-p3, 2361-p3, 2328-p2, 2868-p1 and 2540-p1 |
| flaky test | 7 | sent to the 🧪 flake desk (#33), not changed here |
| needs a real device | about 26 | kept |
| waits on an owner decision | about 25 | kept |
| kept | about 108 | still open and correctly described |

**Changed on re-check:**

- **2852-p2 is not a duplicate of 2556-p3.** 2556-p3 asks for the `::before` tags to lift into the office
  export at all; 2852-p2 asks for a lifted tag to be one shape that holds its text and resizes with it. Both are kept.
- **2868-p1 is narrowed, not deleted.** Issue #3644 owns the Studio's startup, but not the Playground's Lighthouse 60
  bar, the home page's 90, or the CI time-budget decision. The note keeps those three.
- **2540-p1 is narrowed, not deleted.** Issue #2843 owns the iPhone voice pass, but does not list a deep-linked
  lesson speaking after the first tap or the `@webkit-phone` lessons tests. The note keeps those two.
- **Two narrowed notes keep more than the desk expected.** In 2962-p5, topic's eyebrow is fixed, but its basis line
  still prints over the footer note at hall, and the fit probe scores that page readable. In 2376-p3, the waterfall
  gallery still truncates a name: "Attritional" on the lower-is-better slide.

## Follow-up pass 3 (2026-12-13)

The desk checked the 123 medium notes recorded from 2026-11-09 on, except the 2026-12-04 to 12-06 notes pass 1
covered, against `main` `bac932c`. Three checkers read the code for each note. The desk then re-checked every
done and partly claim itself and changed two (marked below).

| outcome | count | where it went |
|---|---:|---|
| done on `main` | 6 | deleted: 3335-p2, 3456-p2, 3454-p1, 3555-p2, 3661-p1, 3659-p1, each with its proof in the PR body |
| partly done | 9 | narrowed with a `status` line: 3287-p1, 3335-p11, 3319-p2, 3335-p3, 3366-p5, 3137-p2, 3513-p1, 3554-p1, 3599-p2 |
| flaky test | 6 | to the 🧪 flake desk (#33), not changed here; 3304-p2 and 3368-p1 were already there |
| needs a real device | 5 | kept |
| waits on an owner decision | 13 | kept |
| kept | 84 | still open and correctly described (3321-p2 was already narrowed in the file) |

**Changed on re-check:**

- **3287-p1 is narrowed, not deleted.** The design note and the slices landed, but `docs/src/lib/deck-lint.ts`
  still cuts the deck with its own `splitSlides`, and the note's evidence (the splitter count, one agreement test)
  is not written.
- **3335-p11 is narrowed, not deleted.** The register is built, but nothing records the owner signing off the
  HTML player renders, which its `done when` requires.

**Unblocked and ready to work:** 3430-p1 (#2988 merged; roadmap still clips at hall in `test/fit/baseline.json`),
3410-p1 (`lib/presets/` does not exist yet), 3427-p1 and 3427-p2 (neither hook exists).

## Issue delta since 2026-12-11 (pass 3)

326 open at `bac932c` (336 at `ad129cb`). 19 closed, including all 14 retire candidates in (e). 9 are new:

| # | class | live | proposed | why |
|---|---|---|---|---|
| #4056 | A | high | high | perf-nightly engine alarm, the same family as #3121 |
| #4076 | A? | none | high | platform suites red (iOS iPad and iPhone) on a fix branch, not on `main`; check `main` before ranking |
| #4111 | M | none | high | six doc claims that say more than the code does, including "WCAG AA across every component" |
| #4103 | D | none | medium | focus lands on `<body>` after printing; the owner asked for it (#4069) |
| #4109 | M | none | medium | the requirements-page plan behind #4111 |
| #4058, #4063 | O | none | none | plans; rank their slices, not the epic |
| #4099, #4100 | O | medium | medium | plans already labeled |

Of the 124 priority changes proposed in (g), 47 now match the live label and 77 do not (9 to high, 19 to medium,
49 to low). The desk puts those 77 to the owner again only if they were never answered.

## Follow-up pass 4 (2026-12-18)

Pass 3 was the 12-13 pass above (#4139). This pass checked 123 more notes against `main` `27021f0`: the 23 recorded
since 2026-12-13, and the 100 oldest low-severity notes that no earlier pass read. Three checkers read the code for
each note. The desk then re-checked every done and superseded claim itself, re-running the note's own evidence
where it had one.

| outcome | count | where it went |
|---|---:|---|
| done on `main` | 5 | deleted: 2219-p2 (#2161 closed with a pointer to #2219), 2321-p3 (the portrait inventory gallery renders with no CONTENT CLIPPED line), 2367-p3 (`check:modifier-effects --only=premise` matches the oracle; the commit that moved it is not named, because this checkout's history is shallow), 2479-p3 (`normalize.ts:219` names `resolve-narration`), 2599-p2 (markdown-it 14.3.3 everywhere: 1 MB of `a <!--` parses in 213 ms) |
| superseded | 1 | deleted: 2361-p2 (#2361 closed unmerged; the talk is not on `main`) |
| partly done | 11 | narrowed with a `status` line: 2571-p3 (the code is done; the fake-media run is not), 4180-p2 (n-up), 2239-p2 (then deleted: see below), 2242-p3, 2417-p5, 2424-p3, 2538-p3, 2547-p3 (presence), 2547-p3 (relay), 2611-p1, 2443-p3 |
| flaky test | 1 | to the 🧪 flake desk (#33), not changed here: 2456-p3 (split seed clamp) |
| needs a real device | 4 | kept: 4138-p2, 4150-p3, 2324-p2, 2620-p4 |
| waits on an owner decision | 13 | kept; 4140-p1 is a live defect: `npx lefthook validate` fails on `pre-push-disabled` |
| kept | 88 | still open and correctly described; three `where` paths updated (2357-p2, 2456-p3 mermaid, 2533-p3) |

**Two leftovers are now tracked:**

- `3523-p1-ios-whole-run-recorders`: #3523 closed on 12-12 and handed its whole-run recorders to a fresh PR after
  1.0, for the 📱 devices desk. Nothing held that brief. `3304-p2` now points at the new note.
- The #4108 typed bare-stop question: #4108 merged with one question open, whether a typed stop that names no PR
  counts only in a merge context. Its session is archived. The question went to the owner again through the
  command center on 2026-12-18, with #4211 and #4237 as new context. The owner answered (below), and #4294 builds
  the answer, so it needs no note.

**Stale facts the checkers found in kept notes:** 2343-p3's capacity numbers (the ceilings are now 6, 2, 3 and 6),
2361-p2's spender count (10, not 9), 2361-p3's `status: proposed` count (150, not 148), and 2385-p2's group syntax
(the grammar now uses `{…}` records). The next session that works each note refreshes them.

## Issue delta since 2026-12-13 (pass 4)

335 open at `27021f0` (326 at `bac932c`). 263 meet the Definition of Ready and 72 fail it (`audit:queue`: 56 miss
both fields, 16 miss the swimlane). No issue carries `go:dispatch`, so the desk dispatched nothing. New since 12-13:

| # | class | live | proposed | why |
|---|---|---|---|---|
| #4278 | K | high | high | pull local save and flush out of `StudioShell`; a slice of #4277 |
| #4279 | K | medium | medium | pull CLI composition and the Chrome fallback out of `renderBody`; a slice of #4277 |
| #4264 | I | none | medium | Compose shows stale text after another tab edits it; the owner hit it on a real iPhone |
| #4273 | O | none | medium | the vocabulary rename; its decision note is still `proposed` on a branch |
| #4206 | H | none | — | a flake: the 🧪 flake desk owns it (#33) |
| #4223, #4224, #4277 | O | high, medium, medium | as labeled | initiatives; rank their slices, not the epic |
| #4270 | N | none | none | a command-center handoff, not work |

**Owner answers (2026-12-18, via the command center):**

- Event `a062120f-1c6d-4772-9296-4818dddedd8b`, "A: merge context + reader (Recommended)": the bare-stop rule for
  #4108's open question. #4294 builds it.
- Event `4a2645c7-130f-4c92-8a75-c38e3754c51a`, yes to all four board actions:
  - #4264 and #4273 now carry `priority:medium`. The desk applied both.
  - The `model:opus` label: auto mode refused the delete in the desk's session. The command center put the
    corrected facts to the owner (the label sat on 9 closed issues), the owner said "Delete it", and the command
    center deleted it. `GET /labels/model:opus` returns 404, so `2239-p2` is deleted here.
  - The ci.yml beacon branch (`2242-p3`) and the lefthook config (`4140-p1`): one PR each, with one `checker`. The
    ci.yml change must be proven on a real run. The command center started the fix session (🔧 Hook + CI Cleanup,
    `session_015KSkL7TdY4nQUKavBGoUnh`).
