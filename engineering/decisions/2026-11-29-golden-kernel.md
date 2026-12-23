---
status: proposed
summary: Stop storing goldens and stop blessing them. A PR's baseline is its base commit's render, made on the same machine and environment as its head render, and cached by a hash of the render's inputs plus the environment. Same-environment renders are byte-identical, so an unchanged golden costs one hash compare, with no render and no rasterize. Every visual change is attributed to the merge that changed its inputs, through the hash history and not a bisect. The owner sees only what no merge explains. PDFs leave git going forward. Built on the ⚡ Optimize Desk's affected-set graph, not a second one.
---

# The golden kernel: compute the baseline, never bless it

**Date:** 2026-11-29 · **Desk:** 🖼️ Goldens · **Status:** proposed. Its render store, PDFs out of git and
attribution are carried into `2026-11-29-check-the-seam.md` and are **pending the owner's approval** (slice C4 of
that plan); its per-golden pixel baseline as the decider is superseded by that note. **Builds on:** `2026-11-16-blessing-invariants-attribution.md` (its invariants,
attribution and receipts stand; this note changes how they are computed) and
`2026-10-06-goldens-bot-blessed.md`.

## 1. The owner's question, answered

> Why do we have to bless at all? Why not compare against the last commit and call it good if the
> delta is insignificant?

**We bless because the baseline is a stored file, and a stored file goes stale.** Every cost below
follows from that: a nightly bot to refresh it, a PR to land the refresh, a held golden that turns
the night red, history that grows with every refresh, and a "cross-machine band" to excuse the
nightly machine differing from the one that rendered the file.

**If the baseline is computed instead, nothing goes stale.** The baseline for a PR is a render of
its base commit, made by the same job on the same image. Nothing is left to bless. "Compare against
the last commit" is exactly the right idea. It needs three things to be cheap and correct:

1. **A cache keyed by the render's inputs**, so the base render is almost always free.
2. **Byte equality first.** On one machine, renders are byte-identical: `lib/core/pdf-timestamps.js`
   pinned the only 4 bytes that churned. Equal bytes mean no rasterize and no threshold.
3. **The 16 Nov invariants as the yes or no.** "Insignificant" is a page count, a page size and a
   clip, never a pixel percentage. Pixels only explain.

## 2. Cost profile, measured 2026-11-29

| What | Measured | Source |
|---|---|---|
| Goldens | 655 checked (190 gallery + 465 deck), 668 PDFs tracked, 159 MB at HEAD | `git ls-files`, scout |
| Nightly render | "Check every golden" step **51–56 min** (70–79 min on 11-20 and 11-21); job 54–60 min | golden-bless runs 11-20 → 11-29 |
| Nightly before #3080 | 157–171 min, **6 timeouts** from 11-03 to 11-08 | golden-bless runs |
| Schedule lag | cron 01:07 UTC, runs **created 07:56–10:50** (+6h50m to +9h44m); integration-nightly +8h25m to +10h20m. The lag is in GitHub's dispatch, not runner queueing. The "done before integration-nightly" comment no longer holds. | run `created_at` |
| Red nights | **8 of the last 10** scheduled. All 8 were one golden (`examples/spectrum-canvas-ownership.pdf`, page shape), held and re-raised every night from 11-20 to 11-27 | job logs |
| Bless PR wait | before step 1: #2598 0.5 d, #2624 7.7 d, #2987 10.9 d, #3118 5.7 d, #2751 closed unmerged after 12 d. Since 11-17 (auto-merge): **median 35 min**, outliers 4 h, 24 h, 27 h | PR timestamps |
| PR golden-diff | ran on 18 of 40 PR runs; **median 6.0 min, p90 15.8, max 25.3 (timeout)**. Setup before comparing: ~3 min (npm ci 0.9, build 1.4), about 80% of a typical job. Rename PRs compare for 8–13 min. 153 runner-min over the 40 runs | ci.yml jobs |
| History growth | **+1,049 MB of PDF blobs since 10-01**: blesses 619 MB, PR commits before the 10-07 cutoff 430 MB. The pack grows from 219 MB (shallow) to 741 MB with two months of history. Steady-state bless since 11-17: **15 MB/night mean ≈ 450 MB/month ≈ 5.5 GB/year**, forever, in every full clone | `git diff-tree` + `cat-file` |
| Machinery | **3,390 lines** across 14 files (`golden-bless.mjs`, `golden-diff.mjs`, `regression-gate.mjs`, `tools/lib/golden-{affected,base,bisect,bless-nights,bless-verdict,render,set}.mjs`, `regress-control.mjs`, `base-tree.mjs`, `check-no-pdf-in-pr.mjs`, `golden-bless.yml`); 21 commits to it in two months; 53 follow-ups and 174 decision notes mention goldens or blessing | `wc`, `git log`, `grep` |
| Owner decisions | Not counted directly (the bless PR merges under the owner's PAT, so a person and the bot look alike). Evidence: the 16 Nov week put 5 questions to the owner, 1 of which needed them; the 11-28 `workflow_dispatch` cleared the 8-night hold. **UNVERIFIED** as a weekly rate. | §1 of the 16 Nov note, run list |
| Drift and flake | Cross-machine band 0.1–0.3% of a page; Mermaid anti-aliasing 0.4–0.5% (Mermaid's floor is 1%); the photo-layer band of 0.1–0.3% sits above the flat 0.05% floor, which is why `--control` exists. 4K decks are nondeterministic under CPU load even on one machine (#2563, fix declined). Today's regress drift (`followups.d/3649`) belongs to the 🧪 Flaky Desk and is not taken here. | gotchas, `golden-render.mjs:25-29` |

**Where the time and pain actually go.** Rendering is only part of the cost. Most of it comes from
the stored baseline: refresh PRs, held goldens that redden nights, the band, repo growth, and 3,390
lines that exist to keep a stored file honest.

## 3. The kernel

One library, `tools/lib/golden-kernel/`. It never writes git.

### 3.1 The key

```
key(target, commit) = sha256( env-fingerprint ‖ for f in inputsOf(target): path(f) ‖ blob-sha(f) )
```

- `inputsOf(target)` comes from the shared graph (§4): the forward closure of one deck or gallery.
  When in doubt it over-approximates. An unresolvable edge maps to a declared "everything" node and
  is never dropped.
- Blob SHAs come from `git ls-tree`, so a key costs no file read and works at any commit without a
  checkout.
- `env-fingerprint` covers the Chrome build (from the Puppeteer pin), the OS image ID, a hash of
  `assets/fonts/` and the system font list, the Node major, and a kernel `RENDER_ABI` integer that
  is bumped by hand when the render recipe itself changes.

### 3.2 The store

- **`render(target, commit) → { pdf, meta }`.** Look up the key; on a miss, render and store.
- `meta` holds what the invariants need: page count, page sizes, the clip report when the renderer
  emits one, the byte sha256, and the render time.
- **Main's renders live as assets on one rolling pre-release** (`goldens-store`), each named
  `<key>.pdf` plus `<key>.meta.json`. The main sweep uploads them and prunes keys that no current
  `main` target uses. A PR job downloads base renders by key with its read-only token, and never
  stores its own head renders.
- **Not the Actions cache.** It is already full: 10.25 GB in 54 entries on 2026-11-12, with the
  least recently used entry 84 minutes old (`engineering/gotchas/ci.md:785`). A 160 MB generation
  would evict the apt, Puppeteer and Playwright caches, and itself, within hours.
- Release-asset limits and API rate limits are **UNVERIFIED** and are K2's first check. Fallback:
  an orphan `goldens-store` branch, squashed on each sweep so it keeps no history. A miss only costs
  a render; it never costs correctness.
- Locally the store is `.cache/goldens/<key>/`, so a session gets the same speedup.

### 3.3 Compare

`compare(base, head, targets)` works per target:

1. **Same key:** unchanged, at zero cost. This is most targets on most PRs.
2. **Different key, same bytes:** unchanged. The input changed but did not reach the page.
3. **Different bytes:** the invariants decide. Page count, then page size, then clip (more as the 16
   Nov rollout instruments them). Pixel diff runs only to rank pages and draw the montage.

**No thresholds, no band, no `--control`.** Both sides come from one environment, so environment
noise cancels by construction. The one known exception is 4K decks under load, which render
serially and fall back to the pixel floor (marked as such in `meta`).

### 3.4 Where it runs

| Surface | What it does |
|---|---|
| **PR** (`golden-diff` job) | Renders head for `targetsAffected(base, head)`; base comes from the cache. Posts the same before/after comment as today, plus an invariant line. Shared-closure PRs: the owner's question (§11). |
| **Main sweep** (replaces `golden-bless.yml`), on push to `main`, coalesced to at most one run per hour | Renders the keys missing at `main` HEAD and uploads them to the store that every PR reads, and publishes the human-facing PDFs. Attributes and posts receipts (§5). **Commits nothing and opens no PR.** |
| **Session** | `npm run golden -- compare` uses the same kernel locally |

## 4. One engine with the ⚡ Optimize Desk

The Optimize Desk's affected-set core builds the import graph. I proposed one module with three
queries over one graph. **Agreed 2026-11-29** in one exchange: the ⚡ Optimize Desk owns all of `tools/lib/affected/graph.mjs`, `inputsOf` included (status: pending owner approval of their CI-time design, 2026-11-29):

- `affected({base, head}) → {changed, dependents, tests}`: theirs.
- `targetsAffected({base, head}) → {decks, galleries}`: the same query restricted to render targets.
  It **replaces the path rules** in `golden-affected.mjs`.
- `inputsOf(target) → paths[]`: the forward closure, which this kernel hashes.

Their amendments, which this note adopts:

- **A static edge pass** in the same graph: CSS `@import` and `url()` from `lattice.css` and the
  palette entry points; deck references (images, fonts, `@meta layout` → the layout folder, the
  front-matter palette); and the build map from each `dist/` file to its generator inputs, so a
  `dist/` read resolves to its real inputs instead of "everything". Unresolvable edges become
  declared directory or "everything" edges.
- **Over-approximation is tested.** Deleting any real import, `@import`, `url()` or deck-image edge
  must fail the self-test or widen the result, never shrink it. On a fixture deck, every path
  Chromium requests during a real render (Puppeteer request interception) must be a subset of
  `inputsOf`. That subset check is the guard against a stale cache hit.
- **`targetsAffected` replaces the path rules only after a replay** shows it selects a superset of
  what they pick on the same diffs. `golden-affected.mjs` stays as the comparison arm until then,
  and `RENDER_IRRELEVANT` becomes the graph's tested inert list.

I build no walker of my own. **Dependency:** K1 cannot start until the graph ships `inputsOf`.

**Why the graph matters most.** Of the 548 merges in the last 28 days, 350–359 (about 65%) touched neither
`lib/` nor a deck. But at least 141 (26%; about 179 under `golden-affected.mjs`'s full rules) touched a shared render path, on 23 of 28
days. So with path rules a cache saves little: most days invalidate everything. The savings scale
with how many of `lib/core`'s 363 files the graph proves cannot reach a render (Studio-only code,
for instance). **To measure** as the first exit of step K1.

## 5. Attribution without a bisect

- A target's key changes only at commits that change one of its inputs.
- The main sweep reads the key history since its last run. If a target's key changed at exactly one
  merge, that merge caused the change, exactly, at no cost.
- If the key changed at several merges, the sweep renders the target at only those merges. That is
  a bounded bisect over key changes, not over every merge (the 16 Nov estimate assumed about 4
  renders per drifted golden).
- The cause is then classified as the 16 Nov note says:
  - **A merge a person approved:** the change is attributed and appears on that PR's receipt.
  - **A bot merge** (Dependabot, release, backlog sync) **or an env-fingerprint change:** this is
    platform drift. It is reported **once per fingerprint**, not nightly.
  - **Same key, different bytes:** a determinism defect, routed to the 🧪 Flaky Desk. It is not a
    golden question.

## 6. What the owner sees

- **Unexplained changes only, batched with images:** platform drift (one digest per Chrome, OS or
  font bump), an invariant broken with no `exceptions.d/` entry, and determinism defects.
- **Receipts on each PR** (worst 12 pages, before and after) are seen, never asked, as 16 Nov §8.
- **Export sign-off is unchanged.** A change to exported bytes still ships dark and light demo
  renders to the owner first (CLAUDE.md QUALITY BAR). The kernel makes those renders cheaper; it does
  not replace the sign-off.

## 7. Storage: where the PDFs go

| Option | Stops history growth | Removes blessing | Cost and risk |
|---|---|---|---|
| **Keep in git** (today) | no: about 450 MB/month | no | every full clone pays forever |
| **Git LFS** | moves the growth to LFS | **no**, a stored baseline is still stored | metered storage and bandwidth; every CI checkout pulls PDFs unless skipped; one more tool on every machine |
| **Second repo** | moves the growth | **no** | cross-repo PAT; engine and goldens commits can skew; renders no faster. It moves the problem, it does not solve it |
| **Hash-keyed store + publish** (proposed) | **yes** | **yes** | a rolling release (or a squashed orphan branch) holds main's current renders only; human-facing PDFs are published to the docs site |

Human-facing PDFs (81 component-doc gallery links, `/gallery.pdf`, the landing page's `exemplars/`
links, the showcase WebP sources, HARD RULE #9 demo decks) are **published by the main sweep** to
the docs site (`docs.yml` already deploys it) at stable paths, with a manifest of
`path → key → sha256`. Links move from `./x.pdf` to the site URL. Showcase WebPs already check a
sha256 (`showcase-sources.json`), so they read the manifest instead.

**History is not rewritten.** Rewriting is irreversible and breaks every clone and link. The PDFs
stop being tracked going forward, and the 741 MB of history stays where it is. A rewrite stays
possible later as its own owner decision.

## 8. Correctness: what gets stronger, what gets weaker

- **Stronger.**
  - The baseline is exactly base, never a night or a 9-hour lag stale.
  - No band to hide a real 0.26% change inside (the 2026-08-18 note recorded one).
  - Deck goldens a shared change moved are attributed per merge, not left for "the nightly".
  - A held golden no longer reddens 8 nights for one decision.
- **Same.** Invariants decide, receipts show, and the owner signs off on exports.
- **Weaker, unless the owner picks B or C (§11).** With option A, a shared-closure PR shows its
  reviewer a sample (today's cap of 40, now chosen by the graph). A regression in an unsampled
  target is caught by the main sweep within the hour and attributed to its merge. Today it is caught
  the next day at best and attributed to nobody.

## 9. Plan: two sessions, one commit per item

Each step names what it deletes. CI and workflow changes are marked 🚦 for the owner.

**Session K (kernel)**
1. **K1 `golden-kernel/key.mjs` + `env.mjs`** on the ⚡ graph's `inputsOf` (blocked until it ships), with tests: a failing arm (edit
   an `@import`ed file and the key changes), repeat green, green under load (#34). Exit: the share of
   `lib/core` merges the graph proves render-irrelevant, measured on the 28-day log.
2. **K2 store + `render()`** (local `.cache/`), with a determinism self-test: render twice and get
   the same bytes. Exit: same-machine byte identity holds on all 655 targets, or each exception is
   named.
3. **K3 `compare()`** (key, then bytes, then invariants, then pixels for the montage). Exit: parity
   with `golden-diff` on 5 real PRs (2 rename PRs among them), the timings, and no missed change.
4. **K4 🚦 `golden-diff` job on the kernel, reading base renders from the store.** Deletes the path rules in
   `golden-affected.mjs` (221 lines) and `base-tree.mjs`'s per-golden base render.

**Session S (sweep and storage)**
1. **S1 🚦 main sweep workflow** (push to `main`, hourly coalescing): seeds the cache, attributes,
   posts receipts and the platform-drift digest. Runs **beside** `golden-bless.yml` for one week;
   exit: every change the bless found, the sweep attributed.
2. **S2 publish** human-facing PDFs to the docs site, with the manifest. Repoint the 81 docs links,
   `sync-portal.mjs`, the landing links, showcase sources and `PDF_OWNERSHIP`. The gallery tests
   read `meta` page counts instead of committed PDFs.
3. **S3 🚦 stop tracking PDFs** (`git rm --cached`, `.gitignore`). Deletes `golden-bless.yml` (228),
   `golden-bless.mjs` (431), `golden-bless-verdict.mjs` (335), `golden-bless-nights.mjs` (144),
   `regress-control.mjs` (169), `golden-bisect.mjs` (36), the bless PR class from CLAUDE.md rule 7,
   and `check-no-pdf-in-pr` turns into a plain `.gitignore` rule. It also deletes the CLIs `tools/golden-bisect.mjs` (179) and `tools/golden-bless-nights.mjs` (188), their four unit
   tests and `shard-weights.json` rows, and repoints `development.md:402`. `regression-gate.mjs`
   shrinks to a kernel caller (it imports the verdict and the control today). About **1,700 lines
   deleted** in S3, plus K4's 221, with more as the gate shrinks.
4. **S4 docs.** HARD RULE #9 wording ("CI renders its PDF and the sweep publishes it"),
   `workflow.md`, `development.md`, and this note superseding the bless parts of the 10-06 and 11-16
   notes.

## 10. Predicted savings (estimates, to be confirmed at each exit)

| | Today | After | Confidence |
|---|---|---|---|
| Repo growth | ~450 MB/month (5.5 GB/year) | **0** | high: measured |
| HEAD working tree | 159 MB of PDFs | **0** | high |
| Bless PRs | ~1 per day, 12 merged from 11-17 to 11-29 | **0** | high |
| Red nights from held goldens | 8 of the last 10 | **0**; a hold becomes one digest line | high |
| 9-hour schedule lag | baseline up to ~33 h stale | **irrelevant**: event-driven | high |
| Nightly runner time | 55–60 min/day ≈ 28 h/month | **≤ that**; with path rules about the same, falling with graph precision (K1 measures it) | **low until K1** |
| PR golden-diff | median 6 min, rename PRs 11–16, timeouts at 25 | unchanged-key targets free, same-byte targets free of rasterizing; rename PRs and shared PRs down by roughly the base-render half | medium |
| Machinery | 3,390 lines | about −1,900 lines plus a shrunken gate, with one shared graph | medium |
| Owner questions | page-shape holds, band disputes, bless PRs | platform drift once per bump, unexcused invariant breaks | medium |

**The honest headline:** the large wins are storage, bless PRs, red nights, staleness and owner
attention, all of them high-confidence. Runner hours fall only as far as the shared graph proves
code render-irrelevant, which K1 measures before anything else is built.

## 11. The owner's question: what a shared-closure PR renders

Under today's path rules, 26% of merges touch the shared closure, which means up to 655 head renders
(about 55 min on 4 cores).

- **A. Sample on the PR, sweep on merge (recommended).**
  - Speed: the PR job stays about 6 min.
  - Cost: no more than today.
  - Risk: a regression in an unsampled target lands, then is caught and attributed within about an
    hour.
- **B. Full affected set on every PR push, sharded across about 8 runners.**
  - Speed: about 10 min.
  - Cost: about 80 runner-min per shared push. At roughly 3 pushes per PR, that is on the order of
    1,000 or more runner-min a day.
  - Risk: nothing unshown merges.
- **C. Full affected set once, in the merge queue.**
  - Speed: adds about 10 min to each shared merge.
  - Cost: about 400 runner-min a day.
  - Risk: nothing unshown reaches `main`.

Start with A. Move to C only if the sweep's receipts show post-merge catches.

Also owner calls, per CLAUDE.md's second filter: the 🚦 workflow steps (K4, S1, S3), stopping tracking of committed
PDFs (S3), and whether history is ever rewritten (recommended: no).
