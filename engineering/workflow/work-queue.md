# Workflow — the work queue

## Work queue — the kanban board (cards, swimlanes, the mirror)

Where work *comes from*. The model is the lean-kanban ADR
(`engineering/decisions/2026-06-14-github-project-management.md`): durable design
stays in markdown; GitHub owns only the **claimable queue**. **Docs are the
brain, issues are the hands.** This section is the operational how-to.

### Labels — the taxonomy (`.github/labels.json`)

Four **required** namespaced dimensions, applied as code. Edit
`.github/labels.json`; the **Sync labels** workflow upserts them on merge (or run
`npm run sync:labels` locally with `gh` auth to bootstrap a repo).

- `area:*` — the 12 buckets + cross-cutting (`engine`, `theming`, `docs`,
  `infra`, `website`). Doubles as the **swimlane** grouping.
- `type:*` — `feat | fix | docs | infra | refactor | spike`.
- `priority:*` — `critical | high | medium | low` (words, **not** `pN` — bare
  `P0`–`P4` already mean marp-program *phase*/severity here).
- `status:*` — the board state machine, below.
- `needs:triage` — a **process flag**, not a dimension: the intake gate
  (below) sets it when a required axis is missing and clears it once complete.
  Filtering the board on a non-empty `needs:triage` is the "unlabelled intake"
  queue — it should normally be empty.

New cards filed via the work-item form get `status:backlog` from the template;
the **Apply work-item form labels** workflow then applies the selected
`area:`/`type:`/`priority:` (a GitHub form doesn't turn dropdown picks into
labels on its own). It's add-only — re-triage stays a human call.

### Intake floor — enforced on every path

The form is the easy path, not the only one. A card can also arrive as a blank
web issue, a `gh issue create`, a REST/MCP **agent** call, or a scheduled
**workflow** — none of which run the form template, so each one used to land
unlabelled (issues #356/#380/#381/#384 were exactly this miss). The **Issue
triage gate** workflow is the universal backstop: on open/edit it adds
`status:backlog` when a card has no lane, and adds `needs:triage` + one comment
when `area:`/`type:`/`priority:` is missing from *both* the labels and the
(optional) parsed form — clearing `needs:triage` automatically once the axes are
filled. So **no card sits on the board unlabelled** — no matter which intake
path filed it (bar the one bot caveat below). The gate **detects and flags**; it
can't *prevent* creation (GitHub has no pre-receive hook for issues), so the
guarantee is "an unlabelled card is auto-flagged within seconds and surfaced
until fixed," not "an unlabelled card can't exist." The flag is also **pushed**
into the mirror (each card's file in `backlog.d/` carries `flags: needs:triage`, and
`npm run backlog` ends with a ⚠ line listing every such card), so it can't hide
behind a board filter no one opened. The decision logic is pure and unit-tested
(`.github/scripts/triage.js`); the YAML is just the wiring.

One gap the gate cannot close *by design*: an issue opened by another workflow
via the repo `GITHUB_TOKEN` does not trigger workflow runs (GitHub's recursion
guard), so **a bot that files issues must self-label at creation** — e.g. the
perf-nightly watch tags its tracking issue
`area:website type:fix priority:high status:backlog`.

**Filing an issue yourself — agents included — apply all four axes.** Don't lean
on the gate; it's the backstop, not the front door. When you open an issue via
the API/MCP/`gh`, set `area:`/`type:`/`priority:`/`status:backlog` (or file
through the **Work item** form). The gate exists to catch a miss, not to excuse
skipping the taxonomy.

#### The intake bar — a card nobody can pull is not on the queue

The four axes decide **which column a card sits in**. They say nothing about
whether anyone can *work* it. That second question is the Definition of Ready —
a governing doc and an acceptance check — and until 2026-09-14 it was asked only
at the `status:ready` promotion, which is a transition nobody performs.

**What that cost, measured over all 318 open cards:** 100 meet the Definition of
Ready and **218 do not** — and every one of those 218 is missing the **swimlane**
(not one fails on the acceptance check alone). That is how the queue reaches 318
open with 6 pickable. The **work-item form already makes both fields required**,
so the entire gap is the paths that skip the form — a blank web issue,
`gh issue create`, a REST/MCP agent — which is where the 218 came from.

So the triage gate now carries a second arm: a card missing either field gets
**`needs:definition`** and one comment naming what to add, clearing automatically
once both are written. Same philosophy as the axes arm — *make the right thing
true* — moved from the promotion nobody performs to the creation everybody
performs. `parseForm` accepts the headings hand-written cards already use, so
this asks for substance, not a template.

**Two exits keep the bar from re-litigating the backlog:**

- **Grandfathered.** Only cards opened on or after `DOR_CUTOFF`
  (`.github/scripts/triage.js`) are judged. Age-blind flagging would have
  commented on up to **218** cards as they were touched and buried the 29-card
  triage banner under them; with the cutoff, the same replay over the real queue
  flags **7**. Re-derive both numbers with `npm run audit:queue` — they move with
  the queue. Sweeping the legacy 218 is a deliberate labeling pass, never a side
  effect of landing a gate. **The cutoff governs what the GATE flags, never what a
  human may flag:** applying `needs:definition` to a pre-cutoff card by hand
  sticks, because that labeling pass is exactly how the 218 get swept.
- **Exempt.** `studio-feedback.yml` files an end-user bug report, and the
  reporter cannot name the decision doc their crash belongs to. Cards labeled
  `feedback` are never asked for a swimlane. **The exemption follows the label, so
  promoting a report into a work item means removing `feedback`** — nothing
  automates that, it is the human triage step, and until it happens the card stays
  outside the bar. The label is also what couples three files: the template that
  applies it, `.github/labels.json` that creates it, and `DOR_EXEMPT_LABELS` that
  honors it. It was missing from the taxonomy when the bar was first written —
  which would have handed every Studio bug reporter a demand for a governing
  decision doc — so the three are pinned together by test.

The flag is pushed into the mirror as its own 📐 line in `npm run backlog`, for the same reason
`needs:triage` is: a flag behind a board filter nobody opened is not surfaced.
The two stay **separate** lines — they answer different questions ("which column
does this belong in" vs "can anyone work it"), and one merged count would mean
neither.

### Card lifecycle (the `status:` columns)

A **card** is one small, claimable unit (links its swimlane doc; doesn't restate
it). It flows left to right:

| `status:` label | Column | Meaning |
|---|---|---|
| `status:backlog` | Backlog | Captured, not yet ready (the default on a new card). |
| `status:ready` | Ready | Meets the Definition of Ready — pickable (**gated**, below). |
| `status:in-progress` | In progress | Claimed: assignee set, branch `claude/issue-<n>-<slug>`. |
| `status:review` | In review | PR open with `Closes #n`, awaiting CI + human merge. |
| *(issue closed)* | Done | PR merged → issue auto-closes. |

### Definition of Ready — enforced

A card is `status:ready` only with **both**: a linked governing doc/spec
(Swimlane) **and** a concrete acceptance check. The work-item issue form
captures them as the two ★ fields; the **Definition of Ready gate** workflow
re-checks on every `status:ready` application and strips the label + comments if
either is missing — so `status:ready` is a guarantee, not a hope.

**The same two fields are now checked at intake** (§ The intake bar), which is
the half that was missing: the gate below guards *promotion*, and promotion is a
step nobody takes, so for 218 of 318 open cards the Definition of Ready was never
asked at all. Both gates read the same `parseForm` fields, so a card that clears
intake clears this one.

**A hand-written card counts too.** The gate reads the two fields out of the
body, and it used to recognize only the headings the *form* renders — so a card
typed into the web UI or opened by an agent, carrying a repro and a
`## Definition of done`, met the bar in substance and failed it on form. That is
why the Ready column could not fill: **6 of 167 open cards on 2026-08-23**, all
of them stale. `parseForm` now also accepts the headings people actually write
(`Definition of done`, `Acceptance criteria`, `Acceptance`, `Done when`;
`Swimlane`, `Governing doc`, `Design doc`), resolved in a second pass that runs
only for a field the form headings left empty — so a form-filed card parses
exactly as before. Grooming a card is therefore *adding what it lacks*, not
reformatting what it already says.

#### What the queue actually looked like once someone measured it

The gate was then run against every open card, and the paragraph above turns out
to have named the wrong cause. Measured 2026-08-23, the evening #1779 merged:
**215 open issues, 64 of which already met the Definition of Ready — and 4 of
those 64 carried `status:ready`.** The Ready column was not empty because the
parser was too strict. It was empty because **nobody had applied the label**, to
sixty cards that had passed the bar all along.

The alias pass is worth keeping and it rescued **zero** of them. All 64 parse on
the canonical form headings; the only card in the queue that needs an alias is
one this pass wrote the aliases into (#1524). That is not an argument against
the aliases — a hand-written card that *does* write `## Done when` now works,
which it did not before — but it does correct what the aliases were sold as.
They were sold as the thing standing between the queue and a full Ready column,
and they were not.

The cards that genuinely fail are failing on **content, not form**. Their
headings are `## The gap`, `## Suggested shape`, `## What happens`,
`## Reproduce` — a vocabulary no alias list will ever cover, because those
sections are not a Definition of Ready. They are missing a swimlane, and
sometimes an acceptance check, and the only fix is to write one. Widening the
alias list further would buy nothing and would raise the odds of a false accept,
which is the one failure the gate exists to prevent.

**Two lessons for the next person who groups a backlog.** First, count before
you build: the "6 of 167" figure that motivated the parser work was itself
undercounted — `GET /issues` returns pull requests too, so a two-page fetch of
100 looks complete at 166 issues while silently dropping page three. Paginate to
exhaustion and filter PRs, or you will measure a subset and generalize from it.
Second, the cheap move dominates: applying a label to cards that already pass
costs one API call each and needs no judgment, and it moved the column from 4 to
64 in about a minute. Rewriting card bodies is the expensive move, and it is only
ever needed for the cards that truly lack the fields.

The gate itself was verified live, in both directions, on real cards rather than
in a harness (HARD RULE #23). Applying `status:ready` to a card missing both
fields stripped it within 30 seconds and left the explanatory comment; adding
only alias headings — deliberately *not* the canonical ones — and re-applying it
left the label on, with `Definition of Ready satisfied.` in the run log. That
second run is the discriminating one: the pre-#1779 parser would have stripped
it. Across all 64 cards the live gate's verdict matched the local parser's
exactly, with no card labeled that the parser rejects and none rejected that it
accepts.

### backlog.d/ — the one-way mirror

`backlog.d/` is a committed, read-only snapshot of the open issues, **one file per
issue** (`backlog.d/<number>.md`), regenerated by `tools/sync-backlog.js` (the **Sync
backlog mirror** workflow runs it **nightly**, and on demand via dispatch). Each file
carries the issue's column, its four taxonomy axes, its `needs:` flags, and its two
Definition of Ready fields (swimlane and acceptance check), read with the triage gate's
own `parseForm`. The render is pure, so a night with no queue movement produces nothing.
Issues own *status*; decision docs own *design*; the mirror never feeds back. If we ever
leave GitHub, the repo still carries the queue.

**Read it with `npm run backlog`**, which lists these issues and every `followups.d/` item
in one view, grouped by area and sorted by severity (`--area`, `--min`, `--issues`,
`--followups`). It replaced the single `BACKLOG.md` on 2026-10-07: that file was ~16.5k
tokens with a 331-line Backlog column, so a session paid for the whole queue to find one
card. Contract: `backlog.d/README.md`.

**Expect it to trail by up to a day, by design** — it is the lock-in snapshot,
not the board. For current status, read the issues. Why nightly rather than
per-event: `engineering/workflow/automation.md` § Automation vs. the main ruleset.

> The mirror reaches `main` by **pull request**, like everything else — it
> opens one on `chore/backlog-sync` and switches auto-merge on, so the queue
> lands it with no human. It needs the `AUTOMATION_PAT` secret to do that (a
> PR opened with the built-in token never starts CI, so it could never merge)
> and fails loudly without it. See `engineering/workflow/automation.md` § Automation vs. the main ruleset.

### Board setup (one-time, manual — needs your GitHub UI)

The GitHub Project (v2) board itself is an org/user resource, so it's created in
the UI, once:

1. **New Project** (Board layout) on the org → name it e.g. *Lattice queue*.
2. Add a **Status** single-select with options *Backlog · Ready · In progress ·
   In review · Done* matching the `status:` labels.
3. Built-in **workflows** (Project → ⚙ → Workflows): *Item added → Backlog*;
   *PR merged → Done*; auto-add issues/PRs from this repo. These cover the board
   *column* automation the ADR describes — no token or Action required.
4. Optionally group/swim-lane by `area:` (the swimlane view).
5. **Add the `AUTOMATION_PAT` repo secret** — a PAT (or App token) with
   `contents: write` + `pull_requests: write`. Without it sync-backlog fails
   loudly: a PR opened with the built-in token never starts CI, so it could
   never merge. Why: `engineering/workflow/automation.md` § Automation vs. the main ruleset.

**Deliberate boundary — the `status:review` *label* has no automated writer.**
The Project's built-in *PR → Done* workflow moves the board **column** when a PR
merges, which covers the visible flow. The ADR's "thin Action covers the rest"
(flip `status:in-progress → status:review` when a PR opens with `Closes #n`) is
**not** shipped here: a robust closes-ref parser (drafts, multiple linked
issues, reopens) needs live validation this sandbox can't give it. Tracked as an
L2 follow-up; for now set `status:review` by hand or lean on the board column.

No WIP limits at first (kanban "start where you are"); add a per-agent cap when
L3 autonomous dispatch lands. See the ADR's *Resolved decisions* and *L3*
sections.
