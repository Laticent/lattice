# Workflow — the work queue

## Work queue — the kanban board (cards, swimlanes, the mirror)

Where work *comes from*. The model is the lean-kanban ADR
(`engineering/decisions/2026-06-14-github-project-management.md`): durable design stays in markdown;
GitHub owns only the **claimable queue**. **Docs are the brain, issues are the hands.** This section
is the operational how-to.

### Labels — the taxonomy (`.github/labels.json`)

Four **required** namespaced dimensions, applied as code. Edit `.github/labels.json`; the **Sync
labels** workflow upserts them on merge (or run `npm run sync:labels` locally with `gh` auth to
bootstrap a repo).

- `area:*` — the 12 buckets + cross-cutting (`engine`, `theming`, `docs`, `infra`, `website`).
  Doubles as the **swimlane** grouping.
- `type:*` — `feat | fix | docs | infra | refactor | spike`.
- `priority:*` — `critical | high | medium | low` (words, **not** `pN`: bare `P0`–`P4` already mean
  marp-program *phase*/severity here).
- `status:*` — the board state machine, below.
- `needs:triage` — a **process flag**, not a dimension: the intake gate (below) sets it when a
  required axis is missing and clears it once complete. The board filtered on `needs:triage` is the
  "unlabelled intake" queue; it should normally be empty.

Cards filed via the work-item form get `status:backlog` from the template; the **Apply work-item
form labels** workflow then applies the selected `area:`/`type:`/`priority:` (a GitHub form doesn't
turn dropdown picks into labels itself). It's add-only; re-triage stays a human call.

### Intake floor — enforced on every path

A blank web issue, a `gh issue create`, a REST/MCP **agent** call or a scheduled **workflow** skips
the form template, so each used to land unlabelled (issues #356/#380/#381/#384). The **Issue triage
gate** workflow is the universal backstop: on
open/edit it adds `status:backlog` when a card has no lane, and adds `needs:triage` + one comment
when `area:`/`type:`/`priority:` is missing from *both* the labels and the (optional) parsed form,
clearing `needs:triage` automatically once the axes are filled. So **no card sits on the board
unlabelled**, whatever path filed it (bar the bot caveat below). The gate **detects and flags**; it
can't *prevent* creation (GitHub has no pre-receive hook for issues): "an unlabelled card is
auto-flagged within seconds and surfaced until fixed." The flag is also
**pushed** into the mirror (each card's file in `backlog.d/` carries `flags: needs:triage`, and
`npm run backlog` ends with a ⚠ line listing every such card), so no board filter hides it. The
decision logic is pure and unit-tested (`.github/scripts/triage.js`); the YAML is just wiring.

One gap the gate cannot close *by design*: an issue opened by another workflow via the repo
`GITHUB_TOKEN` triggers no workflow runs (GitHub's recursion guard), so **a bot that files issues
must self-label at creation**; e.g. the perf-nightly watch tags its tracking issue
`area:website type:fix priority:high status:backlog`.

**Filing an issue yourself — agents included — apply all four axes.** Via the API/MCP/`gh`, set
`area:`/`type:`/`priority:`/`status:backlog` (or file through the **Work item** form). The gate is
the backstop for a miss, not the front door.

#### The intake bar — a card nobody can pull is not on the queue

The four axes decide **which column a card sits in**, not whether anyone can *work* it. That is the
Definition of Ready (a governing doc and an acceptance check), and until 2026-09-14 it was asked
only at the `status:ready` promotion, a transition nobody performs.

**Of all 318 open cards**, 100 met the Definition of Ready and **218 did not**, every one missing the
**swimlane** (none failed on the acceptance check alone); 6 were pickable. The **work-item form
already requires both fields**, so the gap is the paths that skip it.

So the triage gate has a second arm, at creation: a card missing either field gets
**`needs:definition`** and one comment naming what to add, clearing automatically once both are
written. `parseForm` accepts the headings hand-written cards already use: substance, not a
template.

**Two exits keep the bar from re-litigating the backlog:**

- **Grandfathered.** Only cards opened on or after `DOR_CUTOFF` (`.github/scripts/triage.js`) are
  judged. Age-blind, the gate would have commented on up to **218** cards, burying the 29-card
  triage banner; with the cutoff, the replay flags **7** (re-derive both with
  `npm run audit:queue`; they move with the queue). Sweeping the legacy 218 is a deliberate labeling
  pass, never a side effect of landing a gate. **The cutoff
  governs what the GATE flags, never what a human may flag:** `needs:definition` applied by hand to
  a pre-cutoff card sticks, because that labeling pass is how the 218 get swept.
- **Exempt.** Cards labeled `feedback` (end-user bug reports `studio-feedback.yml` files, whose
  reporter cannot name a decision doc) are never asked for a swimlane.
  **The exemption follows the label, so promoting a report into a work item means removing
  `feedback`**: a human triage step nothing automates, and until then the card stays outside the
  bar. The label couples three files, pinned together by test: the template that applies it,
  `.github/labels.json` that creates it, and `DOR_EXEMPT_LABELS` that honors it.

Like `needs:triage`, the flag is pushed into the mirror, as its own 📐 line in `npm run backlog`. The
two stay **separate** lines: they answer different questions ("which column does this belong in" vs
"can anyone work it"), and one merged count would mean neither.

### Card lifecycle (the `status:` columns)

A **card** is one small, claimable unit (links its swimlane doc; doesn't restate it). It flows left
to right:

| `status:` label | Column | Meaning |
|---|---|---|
| `status:backlog` | Backlog | Captured, not yet ready (the default on a new card). |
| `status:ready` | Ready | Meets the Definition of Ready — pickable (**gated**, below). |
| `status:in-progress` | In progress | Claimed: assignee set, branch `claude/issue-<n>-<slug>`. |
| `status:review` | In review | PR open with `Closes #n`, awaiting CI + human merge. |
| *(issue closed)* | Done | PR merged → issue auto-closes. |

### Definition of Ready — enforced

A card is `status:ready` only with **both** a linked governing doc/spec (Swimlane) **and** a
concrete acceptance check. The work-item issue form captures them as the two ★ fields; the
**Definition of Ready gate** workflow re-checks on every `status:ready` application and strips the
label + comments if either is missing, so `status:ready` is a guarantee, not a hope.

**The same two fields are checked at intake** (§ The intake bar), since this gate guards only
*promotion*, a step nobody takes. Both gates read the same `parseForm` fields, so a card that clears
intake clears this one.

**A hand-written card counts too.** The gate used to recognize only the *form*'s headings, failing
cards that met the bar in substance (**6 of 167 open cards** were Ready on 2026-08-23, all stale).
`parseForm` now also accepts the headings people write (`Definition of done`,
`Acceptance criteria`, `Acceptance`, `Done when`; `Swimlane`, `Governing doc`, `Design doc`), in a
second pass that runs only for a field the form headings left empty, so a form-filed card parses
exactly as before. Grooming a card is *adding what it lacks*, not reformatting what it says.

#### What the queue actually looked like once someone measured it

Measured over every open card on 2026-08-23, the evening #1779 merged, the cause above was wrong:
**215 open issues, 64 already meeting the Definition of Ready, 4 of those 64 carrying
`status:ready`.** The column was empty because **nobody had applied the label**. The alias pass
rescued **zero**: all 64 parse on the canonical headings, and the only card needing an alias is one
this pass wrote them into (#1524). Aliases still let a hand-written `## Done when` work.

Cards that truly fail, fail on **content, not form**: `## The gap`, `## Suggested shape`,
`## What happens`, `## Reproduce` are not a Definition of Ready, and the only fix is to write the
missing swimlane or acceptance check. Widening the alias list further would buy nothing and would raise
the odds of a false accept, the one failure the gate exists to prevent.

**Two lessons for the next person who groups a backlog.** First, count before you build: the "6 of
167" figure was undercounted, because `GET /issues` returns pull requests too, so a two-page fetch
of 100 looks complete at 166 issues while silently dropping page three. Paginate to exhaustion and
filter PRs. Second, the cheap move dominates: labeling cards that already pass costs one API call
each and moved the column from 4 to 64 in about a minute. Rewrite card bodies only for cards that
truly lack the fields.

The gate was verified live, both ways, on real cards (HARD RULE #23): `status:ready` on a card
missing both fields was stripped within 30 seconds, with the comment; with only alias headings
(deliberately *not* the canonical ones), re-applying it kept the label, logging `Definition of Ready
satisfied.`, which the pre-#1779 parser would have stripped. Across all 64 cards the live gate
matched the local parser exactly, in both directions.

### backlog.d/ — the one-way mirror

`backlog.d/` is a committed, read-only snapshot of the open issues, **one file per issue**
(`backlog.d/<number>.md`), regenerated by `tools/sync-backlog.js` (the **Sync backlog mirror**
workflow runs it **nightly**, and on demand via dispatch). Each file carries the issue's column, its
four taxonomy axes, its `needs:` flags and its two Definition of Ready fields (swimlane and
acceptance check), read with the triage gate's own `parseForm`. The render is pure, so a night with
no queue movement produces nothing. Issues own *status*; decision docs own *design*; the mirror
never feeds back. If we ever leave GitHub, the repo still carries the queue.

**Read it with `npm run backlog`**: these issues and every `followups.d/` item in one view, grouped
by area and sorted by severity (`--area`, `--min`, `--issues`, `--followups`). It replaced the single
`BACKLOG.md` (~16.5k tokens, a 331-line Backlog column) on 2026-10-07. Contract: `backlog.d/README.md`.

**Expect it to trail by up to a day, by design**: it is the lock-in snapshot, not the board. For
current status, read the issues. Why nightly rather than per-event:
`engineering/workflow/automation.md` § Automation vs. the main ruleset.

> The mirror reaches `main` by **pull request**, like everything else — it
> opens one on `chore/backlog-sync` and switches auto-merge on, so the queue
> lands it with no human. It needs the `AUTOMATION_PAT` secret to do that (a
> PR opened with the built-in token never starts CI, so it could never merge)
> and fails loudly without it. See `engineering/workflow/automation.md` § Automation vs. the main ruleset.

### Board setup (one-time, manual — needs your GitHub UI)

The GitHub Project (v2) board is an org/user resource, so it's created in the UI, once:

1. **New Project** (Board layout) on the org → name it e.g. *Lattice queue*.
2. Add a **Status** single-select with options *Backlog · Ready · In progress · In review · Done*
   matching the `status:` labels.
3. Built-in **workflows** (Project → ⚙ → Workflows): *Item added → Backlog*; *PR merged → Done*;
   auto-add issues/PRs from this repo. These cover the ADR's board *column* automation, with no
   token or Action.
4. Optionally group/swim-lane by `area:` (the swimlane view).
5. **Add the `AUTOMATION_PAT` repo secret**: a PAT (or App token) with `contents: write` +
   `pull_requests: write`. Without it sync-backlog fails loudly: a PR opened with the built-in token
   never starts CI, so it could never merge. Why: `engineering/workflow/automation.md` § Automation
   vs. the main ruleset.

**Deliberate boundary — the `status:review` *label* has no automated writer.** The Project's
built-in *PR → Done* workflow moves the board **column** when a PR merges, which covers the visible
flow. The ADR's "thin Action covers the rest" (flip `status:in-progress → status:review` when a PR
opens with `Closes #n`) is **not** shipped: a robust closes-ref parser (drafts, multiple linked
issues, reopens) needs live validation this sandbox can't give. Tracked as an L2 follow-up; for now
set `status:review` by hand or lean on the board column.

No WIP limits at first (kanban "start where you are"); add a per-agent cap when L3 autonomous
dispatch lands. See the ADR's *Resolved decisions* and *L3* sections.
