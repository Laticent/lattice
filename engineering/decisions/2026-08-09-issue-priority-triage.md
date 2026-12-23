---
status: proposed
summary: A priority pass over the 156 open issues, run against the actual CI record rather than the issue text. Three corrections change the order. (1) The Studio E2E nightly has been red for 30 consecutive nights and, since 2026-08-06, has not run a single test — its Playwright webServer dies at startup because the workflow installs only `docs/` dependencies while `lib/core/boundary-parser.mjs` resolves `markdown-it` from the repo root. Nothing tracks this; the five filed spec-level cards describe the earlier era and cannot be confirmed or closed while the suite is dark. Restoring it showed the suite fails 16 specs — but the 2026-08-03 baseline failed 15 of the same ones, so the blackout cost four days of signal rather than hiding new breakage, and the uncarded failures are a triage gap that predates it. (2) Three `priority:high` cards — #683, #793, #732 — are rolling nightly markers whose gates have been green for 6–8 straight nights; they are the #441 pattern the 2026-06-26 triage already closed once, and they inflate the high band by 15%. (3) 65 of 156 cards (42%) carry no priority axis at all, so "work the queue by priority" currently addresses under 60% of it. Recommended order: restore the signal, close the false highs, then security (#1458, #617, then a re-scoped #1246), then the one critical card (#1437), then the crashes, then the silent-wrong-output cluster. Written as a recommendation, then authorized and applied: #1498 filed and fixed (#1500), the three false highs closed, all 65 untriaged cards labeled, and the cluster re-triaged (#1507). A later fact-checking pass corrected this note four more times — most importantly that #1246's javascript: vector was ALREADY closed by aa2ca691 on 2026-08-04, so ranking it first in the security band repeated the exact error (trusting a card's text over the code) that this pass exists to catch.
---

# Issue queue: a priority pass against the CI record (2026-08-09)

**Why:** the open queue is at **156** and the `priority:` axis is the only
ordering anyone has. Before working it top-down, the labels themselves need to
be true. This pass checks the highest cards against what CI actually did over
the last 30 nights, rather than against what each issue says.

Method: read every open card's labels, then verify the load-bearing claims —
"failing on main", "red", "regression detected" — against the workflow run
history and job logs. Three of the checks came back different from the label.

---

## The queue as labeled

| Band | Cards |
|---|---|
| `priority:critical` | 1 (#1437) |
| `priority:high` | 20 |
| `priority:medium` / `priority:low` | ~70 |
| **no priority axis** (`needs:triage`) | **65** |

The last line is the headline for anyone planning to work by priority: **42% of
the queue is invisible to that ordering.**

**These five figures are the least-supported claims in this note.** They are my
own count off the live issue list, not a generated artifact, and the only
committed artifact disagrees: `BACKLOG.md` (synced `b9289ad`, 2026-08-09
**14:59Z**) shows **141 open · 58 untriaged · 17 high · 1 critical · 68
medium+low**. The gap is explained by *when* — I counted at ~21:50Z the same
day, and nine cards this note cites (#1458, #1463, #1471, #1491, #1493, #1498,
#1504, #1506, #1507) postdate that sync and appear nowhere in the mirror — but
"explained" is not "verified". Anyone re-deriving these should query the tracker
rather than trust the numbers here; the *shape* of the finding (a large
untriaged fraction) survives either count, the precise percentages do not.

---

## Correction 1 — the Studio E2E nightly is dark, and nothing tracks it

**The suite has failed 30 nights running** (every run back to 2026-07-11, the
full window the API returns). That much is visible from the board. What is not
visible is that the failures split into two different eras:

| Era | What happens | Evidence |
|---|---|---|
| → 2026-08-05 | Tests **run** and some fail | 2026-08-03 run uploads a **1.78 GB** trace/video artifact |
| 2026-08-06 → now | Tests **never start** | 2026-08-09 run dies 2s into the step, uploads **199 KB** |

The boundary is fixed by the clock, not guessed: `fc75546` committed at
**2026-08-05T15:47Z**, and the nightly fires at **04:41Z**, so that morning's run
predates the breaking import and executed normally. The first dark run is
**08-06**, which makes the blackout **four nights** (08-06 → 08-09).

The current failure is not a spec failure at all:

```
[WebServer] Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'markdown-it'
            imported from /home/runner/work/lattice/lattice/lib/core/boundary-parser.mjs
Error: Process from config.webServer was not able to start. Exit code: 1
```

**Cause.** `studio-e2e-nightly.yml` runs `npm ci` with
`working-directory: docs` only — the repo-root dependencies are never
installed. That was survivable while the docs dev server imported nothing from
outside `docs/`. It stopped being survivable on 2026-08-05, when `fc75546`
(#1433) landed `lib/core/boundary-parser.mjs`, which imports `markdown-it`.
Node resolves that from the importing file's own directory upward —
`lib/core/` → `lib/node_modules` → `<root>/node_modules` — and never consults
`docs/node_modules`. `markdown-it` being present in `docs/package.json` is why
this reads as impossible at a glance, and why it is worth writing down: the
package is installed, just not anywhere the importer can see it.

**Consequence for this priority pass.** Five open cards describe specs failing
in the *first* era — #1493, #1424, #1208, #1315 and #1426. None of them can be
confirmed, fixed, or closed until the suite runs again, and one of them (#1493,
filed 2026-08-09) describes a run that could not have happened that night. They
are not independently workable items right now; they are one blocked cluster
behind one workflow fix.

> **Correction (same day).** An earlier draft of this note counted **#1471** as
> a sixth member of that cluster. It is not: #1471 is a **vitest** ordering
> flake in the docs *unit* suite, which the nightly's state never affected. The
> mistake was grouping by the words "Studio suites fail" rather than by which
> runner executes them — the exact substitution of issue text for ground truth
> this pass exists to catch. #1471 stands on its own, unblocked.

This is the single highest-leverage item in the queue and it had **no issue**.
Per HARD RULE #18 a defect found off-path gets logged rather than carried in a
doc, so it is now **#1498**.

## Correction 2 — three `priority:high` cards are stale nightly markers

The nightly workflows open **one rolling self-labeled issue** off a title
marker and append to it; the step is skipped when green, and nothing closes the
issue when the gate recovers. So a green gate leaves a `priority:high` card
sitting on the board forever. Current state:

| Card | Its claim | The gate, last 6–8 nights |
|---|---|---|
| #683 | `[integration-nightly]` render-regression tier failing on main | **green**, 6 for 6 |
| #793 | `[preview-e2e]` playground gallery preview fails to render | **green**, 8 for 8 |
| #732 | `[perf-nightly]` docs perf regression detected | **green**, 8 for 8 |

This is exactly the case the 2026-06-26 triage made for closing #441
("artifact, not a task… it self-reopens on a genuine sustained regression").
The same reasoning retires these three. Closing them removes **15% of the high
band** and, more usefully, stops three green gates from outranking real work.

Between corrections 1 and 2, the `priority:high` band's top entries were
pointing at three gates that are fine and away from the one that is broken.

## Correction 3 — the untriaged 42%

65 cards carry `needs:triage` with no `area:`/`type:`/`priority:`. Several are
plainly not low priority — #1463 (a tab crash), #1281, #1295, #1294 (Present
and navigation defects), #617 (zip-slip on filesystem-backed import), #680 (a
chart unreadable at presentation size). Ordering by priority silently buries
them. Cheapest durable fix is a labeling sweep, not a re-litigation of each.

---

## Recommended order

**P0 — restore the signal.** Nothing else in the queue can be trusted while the
only suite watching the Studio is dark.

1. **#1498** — add a root `npm ci` to `studio-e2e-nightly.yml`. Small,
   mechanical, and it is what makes items 2–3 knowable.
2. **Re-run, then re-triage the spec cluster** — #1493, #1424, #1208, #1315,
   #1426. Expect this to collapse: five cards, one dark suite, and at least
   #1493 duplicates #1424 + #1208 by construction.

   *Outcome (done):* the restored run reported **16 failed · 3 skipped · 226
   passed** in 24.1 min. All five cards confirmed still failing; #1493 closed as
   a duplicate of #1208. Ten of the sixteen have **no card at all**, including
   three PDF-export journeys. Inventory and mapping in **#1507**.

   *And the baseline that reframes it:* the 2026-08-03 run — a pre-blackout
   baseline, and the most recent one whose full logs I pulled; the last run that
   actually executed was 08-05 — failed **15** of the same specs (`173 passed`,
   20.0 min). The only
   new failure is `[tablet] visual.spec.ts:21`, consistent with #1426. So the
   suite was red and largely uncarded *before* it went dark; the blackout cost
   four days of signal, not ten hidden defects. That is worse than it sounds:
   nothing was acting on the suite even while it was still reporting.

   *A caution on weighting these:* two of the sixteen are already confirmed to be
   **ambiguous locators**, not product defects — #1504 (`'Send'` also matching
   "Send feedback") and #1506 (`getByText('Structure')` matching three elements).
   The uncarded ten should be diagnosed before any of them earns priority; on the
   evidence so far the locator class is over-represented, and a spec-side fix is
   cheap while a misfiled product bug is not.
3. **#1324** (docs suite flaky on main, ejecting unrelated PRs) and **#1328**
   (`studio.theme-depth` flakes and masks real failures) — the same family as
   1–2 and worth one window.

**P0 — bookkeeping, minutes, removes false highs.**

4. Close **#683**, **#793**, **#732**.
5. **#1491** — five Dependabot PRs that can never go green (astro 7 gated on
   Starlight). Permanently-red PRs in the merge train are noise the auto-merge
   class cannot clear itself.

**P1 — security.** All three put untrusted input on a same-origin surface that
holds a user's OpenRouter key.

6. **#1458** — untrusted palette CSS reaches the Studio preview.
7. **#617** — zip-slip / path traversal on filesystem-backed (desktop, CLI)
   `.lattice-*.zip` import.
8. **#1246** — **demoted from first to last in this band, and re-scoped.**

   > **Correction.** This note originally ranked #1246 above the other two on
   > the grounds that "Mermaid renders *after* `sanitizeSlideHtml`, so a diagram
   > can put `javascript:` into the preview frame." **That vector was already
   > closed when this pass was written.** `lib/runtime/index.js:456` — the exact
   > line #1246 cites as `securityLevel: "loose"` — has read
   > `securityLevel: 'strict'` since `aa2ca691` (2026-08-04), which is fix
   > direction (1) from #1246's own list. `securityLevel` is additionally on the
   > locked-key list (`lib/integrations/mermaid/init-directive.js:386`), so a
   > deck's `%%{init}%%` cannot opt back out.
   >
   > I reproduced #1246's title verbatim from the board — it matches
   > `BACKLOG.md` exactly — without re-reading the code. **That is the precise
   > failure this pass exists to catch, committed by the pass itself**, and it
   > put a closed vector at the top of the security band.
   >
   > Two things do remain, so the card is re-scoped rather than closed: #1246's
   > **second** vector (a zero-click `<img>` beacon in an `htmlLabels` node
   > label — `htmlLabels: true` is still set at `init-directive.js:308`) is
   > untested under `strict`, and the **gate** its acceptance criteria ask for
   > does not exist. The gate is the durable half: `strict` closes today's
   > vector, but the structural gap — the sanitizer running one step before the
   > render that matters — is still invisible to `checkPreviewHtmlSinks`.
   >
   > Why it went stale unnoticed: the fix rode in on `aa2ca691`
   > *"diagram(band): resolve the diagram band per slide on both render paths
   > (#1373)"* — a diagram change, not a security one. Nothing connected it back
   > to the card.

**P1 — the one critical card.**

9. **#1437** Configure Release Pipeline. Labeled `priority:critical` and
   genuinely gating, but it gates *shipping*, not correctness — which is why it
   sits behind a live XSS and behind restoring CI, not ahead of them.

**P2 — user-facing and broken.** Ordered by whether the user loses work.

10. **#1463** scrolling the add-slide gallery during search crashes the tab.
11. **#1281** reshape broken · **#1295** Present screen · **#1294** navigation ·
    **#1284** autocomplete · **#680** quadrant chart unreadable at size.

**P2 — silent wrong output.** These ship a wrong artifact with no error, which
is the failure mode least likely to be caught downstream.

12. **#1388** a BOM'd deck exports in the wrong palette; a CRLF deck emits a
    CRLF `.md`.
13. **#1406** a relative `logo:` resolves against the output directory, so
    every out-of-tree render silently drops the logo.
14. **#1350** structured comment pragmas leak into every exported
    presenter-notes field.
15. **#1430** 14 base `:root` tokens override the palette's curated values on
    the export path.

**P3 — contrast and a11y correctness.** #1411, #1412, #1348, #1410, #1457 —
one theming window; they share the categorical-token contract.

**P3 — engine and infra debt that buys a gate.** #1442, #287, #1364, #1459.

**P4 — the remainder**, as labeled today.

---

## Recommended actions (gated — nothing here is applied)

1. ~~File the studio-e2e-nightly break as its own card~~ — **done, #1498**
   (`area:infra` · `type:fix` · `priority:high`). Fix it first.
2. **Close** #683, #793, #732 with a one-line note pointing at the green runs
   and at #441's precedent.
3. **Label sweep** over the 65 untriaged cards so the priority axis covers the
   whole queue.
4. ~~Re-triage the five-card studio-e2e cluster once the suite runs~~ —
   **done**; see the outcome under P0 item 2 above.

Steps 2–4 mutate the tracker and are the human's call. Step 1 is logging a
defect found off-path, which HARD RULE #18 already dictates.

## What would make this pass unnecessary next time

Every correction here has the same root: **a card's claim outlived the condition
that produced it, and nothing re-checked it.** A "failing on main" card stays
authoritative-looking for a month; a security card outlives its own fix
(#1246); three `priority:high` markers outlive their gates going green.

Two options — and the first is **already half-built**, which I did not know
when I first wrote this section:

- **Close the rolling issue on a green run.** `perf-nightly.yml:349-367` is a
  *Stand down the rolling issue when measured green* step that does exactly
  this. My original text asserted the nightlies "never close on green" — false
  as a generalization, and I should have read the file before generalizing from
  three cards to a pattern.

  It does not cover #683/#793/#732, so the closes those recommend still stand:
  the step keys on `[perf-nightly-engine]`, a **different marker** from the
  `[perf-nightly]` that #732 carries, and neither `integration-nightly.yml` nor
  `preview-e2e-nightly.yml` has any close path (`grep -rn "issue close"` over
  `.github/workflows/` returns exactly one hit).

  It is also **deliberately narrower than what I proposed**, for a reason my
  naive version missed. It closes *only* a harness-failure thread:

  > `# Close ONLY a harness-failure thread. A real regression stays open:`
  > `# head-vs-base-24h cannot distinguish "fixed" from "the base now carries it too".`

  A green run does not prove a regression was fixed — the baseline may have
  absorbed it. So "close on green" is unsafe in general, and the right extension
  is to widen that existing step's marker coverage under the same constraint,
  not to bolt a naive close onto each workflow.

- **Date-stamp** the claim in `[…-nightly]` card titles, so a stale one reads as
  stale on the board. Still unbuilt, and cheaper than the above.
