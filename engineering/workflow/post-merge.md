# Workflow — the standup, the brief and the card layout

## Post-merge standup + continuation brief — orient me, every merge

I lose the thread across parallel sessions. **The moment a merge is confirmed and
local `main` is synced, post two fenced cards**; they close every merge:

1. **📋 Standup** — where this thread now stands. Always.
2. **🎯 Continuation brief** — a paste-ready prompt that lets a *fresh* session
   pick up everything this one leaves pending. Whenever anything is left.

Post both again when you park at the merge gate with a green, review-ready PR
waiting on my authorization. Before the standup after a merge, close what the
merge ended: a PR the body said it `Supersedes`, and your own throwaway PRs
(`engineering/workflow/branches.md` §One feature, one branch). At both moments I
return to a stopped session and must know, without the transcript, what happened
and what to say next.

**Then a worker archives itself** (owner, 2026-12-18: "sessions [should] self-archive once their job is
done. I shouldn't have to keep asking"). After the cards are posted, run `get_session` with no id, save its
output, and run `npm run self-check -- <that file>` (a session with no PR adds `--done` once its task is
finished and every leftover is logged). ARCHIVE: send the command center one `done` line with
the `npm run done-check` output, then call `archive_session` on your own id. STAY: it names what is left;
fix it, or say what waits in the brief and end the turn. A desk or the command center never archives
itself (`engineering/workflow/fleet.md` §Desks, "Pinned desks, self-archiving workers").

### Where the cards go — a comment on the PR, not only the transcript

**Both cards go as one comment on the PR; chat gets one line linking it**
(owner, 2026-12-13, `engineering/house-style.md` §A message to the owner: three lines). HARD
RULE #28 sets the same contract for the 🚦 pre-merge card: the transcript is not
a durable surface; the PR is. The brief needs it most, because it is addressed to a
session that **does not exist yet**, possibly days out.

**The PR is the surface, because both trigger moments presuppose one**; a merged
PR still takes comments.

- **One comment, both cards**, standup first, each in its own fence. (When a ❓ decision card is posted at the same moment it goes first in that comment; `engineering/workflow/decision-card.md` §❓ Decision card.) Not two
  comments — I read them together or not at all.
- **Same wording as the chat copy.** If the two ever differ, **the comment is the
  record**.
- **Fenced in the comment too.** GitHub re-flows unfenced markdown like the
  terminal does.

| Situation | Where the comment goes |
|---|---|
| The work was claimed from a ticket that **stays open** | The PR comment, **plus a one-line pointer comment** on that ticket linking it. A pointer, never a second copy. |
| The merge **closed** that ticket | PR comment only. A comment on a closed issue is near-invisible, and `pr-autoclose-issues.yml` closes linked issues aggressively by design. |
| **No PR exists** | Comment on the ticket being worked, if there is one. With neither PR nor ticket, chat only — and **say so in the chat card**, so I know this handoff has no durable copy. |

### Both cards are always fenced — no exceptions

Each card goes inside a plain triple-backtick fence, **no language tag**. Never
bullets, a table, prose or an inlined "it's only three lines":

- **The brief exists to be copied** verbatim into a new session's first message.
  The terminal re-wraps unfenced markdown, so glyphs, indentation and line breaks
  move. A fence copies exactly.
- **A fenced card is scannable**: identical every time across a dozen sessions.

If a card runs long, **shorten the content — never drop the fence.**

### One layout for all four cards

🚦, 📋, 🎯 and ❓ share one layout, built for a phone: **the chat app shows about
38 characters of a fenced block**, and a fence never re-wraps. Plain labels only:
write `limited by`, not "floor", and name what a pointer points to ("the 🎯
brief", not "see 🎯").

**Build every card with `npm run card`; never wrap or retype one by hand.** Copy a
YAML file from `engineering/card-examples/`, fill in the facts, run
`npm run card -- card.yml`, and paste the printed card verbatim into the PR comment
and into chat. The tool validates against a schema, wraps every line, places the
layout and the CAPS, and fences the result. Quote any value that contains `#` or
`: ` (a bare `#2778` is read as a YAML comment); the tool refuses a value cut at a
`#`. `npm run card -- --check card.yml` only validates.

**The card signs itself.** With `LATTICE_ACTOR` set to a key in `.github/actors.json`
(`picard`, `kirk`), the card ends with `— John Luke Picard · session_<id>` after
the closing fence: paste it with the card, above the usual footers. Unset, the card
prints unsigned with a one-line warning; a key the roster lacks makes the tool
refuse (exit 1) and say how to set it. It never guesses a name
(`engineering/decisions/2026-11-22-two-person-relay.md`, D3).

1. **Header lines**: emoji, card name and subject on line one; how to respond on
   line two.
2. **BOTTOM LINE first.** The ask, your pick and the state come before the detail,
   so a reader can stop there and still act.
3. **CAPS sections.** Each field is a label on its own line, indented 2, its value
   below, indented 4. A 🎯 brief's priorities get an ID (`P1`); a ❓ card's items
   are named by their own words. An item's fields indent one more step.
4. **38 columns or fewer, wrapped by the tool.** A word wider than a line breaks
   at the last `/` or `-` that fits. A value takes at most 2 wrapped lines (lines
   under an option take 3); more means two fields, and the tool refuses the card
   until you split it.
5. **CAPS carry the emphasis, because a fence cannot show bold.** The tool caps
   the confidence level, the pick, and the first word of a standup `state`
   (`MERGED`). CAPS you add follow the same rule: one word or short phrase per
   field, never a whole sentence.
6. **Fenced, always** (§Both cards are always fenced).
7. **No unfilled template text.** Fill every field or leave it out; `<sha>` or
   "omit if none" left in reads as unfinished.
8. **The card agrees with itself.** The tool builds a decision card's header reply
   words from its items, and refuses `raise it: nothing outstanding` while
   `not run` has anything in it.

**What the tool checks, and what stays on you.** The tool enforces the shape
(required fields, allowed confidence levels and verdicts, a pick naming a real
option, no template text, width, line limits, the cut-off `#`), not the writing.
You make sure `ran` lists only finished checks (a running one goes under
`not run`), that cards posted together tell one story (counts, what is live, what
is next match word for word), and that the words are plain. Paste the tool's output into chat verbatim: nothing checks that copy.

The templates below show the printed shape; render them with the tool.

The 🎯 brief keeps its STANDING ORDERS block inline on purpose: it hands a cold
session its working rules without a lookup. Tighten the wording, never move it out.

### 📋 The standup card

About 5 lines, *derived from signals already in the repo and GitHub*; there is no
separate tracker:

- **Swimlane** — the governing `engineering/decisions/YYYY-MM-DD-*.md` doc if one
  exists, else a short, *stable* label from the branch/PR theme (e.g.
  "agent-workflow hardening"). Reuse it across the session.
- **Card** — the PR's title, and the branch.
- **Completed** — the PR just merged (`#N`, squashed sha), plus sibling PRs merged
  earlier in the *same* thread. Note the `CHANGELOG` / release category if the
  change is user-visible.
- **On deck (this thread)** — the next concrete step(s) for *this* line of work,
  from the decision doc, branch TODOs or the obvious follow-on. If none: "thread
  complete — awaiting direction." Only this thread; the breadth lives in the brief.
- **Notes** — `N notes (+X this merge)`, from `ls engineering/decisions/*.md`, only
  when the merge added or superseded a note; omit it otherwise. This is the one
  place the corpus total may appear. It never goes in the generated index: two
  concurrent decision-doc PRs cannot both be right about a committed tally, which
  ejected #1535 from the merge queue (#1547). Spoken in chat it cannot conflict,
  and it keeps the archived corpus visible (#1597).

Template:
```
📋 Standup — merged #N (<sha>)

BOTTOM LINE
  state
    <MERGED, nothing needed from
    you | MERGED, N items left in
    the 🎯 brief>

THREAD
  swimlane
    <decisions doc or stable label>
  card
    <what the PR did>
  branch
    <branch>
  completed
    #N <one line> (+ #M, #K
    earlier this thread)
  on deck
    <next step for this thread,
    or "thread complete">
  notes
    <N notes (+X this merge);
    leave out if none>
```
### 🎯 The continuation brief — the handoff card

The brief holds **everything this session leaves pending, ticketed or not**, as a
complete instruction for a session that has never seen this one.

**On a relay branch the living record is the brief** (`engineering/workflow/relay.md` §Relay): build it with
`npm run card -- --living <PR> card.yml` at every checkpoint, and do not post a
second 🎯 card when you go idle.

**Post it whenever anything is pending.** If nothing is, omit the card; the
standup's "thread complete" says so. Never post an empty brief.

Six rules:

1. **Self-contained.** The reader has only the repo and `CLAUDE.md`. Write down
   what only you know: a half-applied change, a dead end tried, a file you were
   about to touch.
2. **Ticketed and unticketed items both appear**, and **no item lives only in
   the brief.** Tag an item `[#1234]` when it has an issue. Otherwise write it to
   `followups.d/<origin-pr>-p<n>-<slug>.md` in the same PR and tag it
   `[followups.d/<file>]`: no session reads a brief by default, and 79
   `[no ticket]` items piled up that way in two months. The file needs no issue,
   carries the same five fields and is deleted by the PR that finishes it. Its
   front matter carries `area`, `severity` (high | medium | low) and `swimlane`
   (the governing doc's path). Contract: `followups.d/README.md`; gated by
   `checkFollowups`.
3. **Prioritized by downstream impact**, P1 first, each saying in one phrase what
   it unblocks. The next session works the list top-down.
4. **Every item names its evidence**, picked before the work starts: a rendered
   PDF via `SendUserFile`, `tools/pixel-check.js`, `tools/screenshot.js` at
   1440/820/390, `npm run bench` before/after numbers. "The tests pass" is not
   evidence of a visual or performance claim (#23).
5. **Every item names its verification tier** — tier 0 gates, tier 1 an
   independent checker, or tier 2 the adversarial trio — *and the reason*, so a
   shared-kernel edit never ships self-reviewed. Ladder:
   `engineering/orchestration.md`.
6. **It stacks the whole list into one PR, one commit per item.** I review once;
   each item stays readable and revertible. This satisfies HARD RULE #17: #17 bars
   stacked PR *chains* (a branch cut from another open PR's branch), and asks you
   to "increment in place (many commits, one PR)."

Template — everything between the fences is written *to the next session*:
```
🎯 Continuation — <swimlane>
paste into a new session

BOTTOM LINE
  ask
    work P1 to Pn top-down, one
    PR, one commit each
  first
    P1: <the change, one line>

CONTEXT
  swimlane
    <decisions doc path or label>
  shipped
    #N (<sha>): <what it changed>
  read first
    <2-3 docs>, then CLAUDE.md
  state
    <where the tree stands;
    anything half-applied, tried
    and rejected, or left alone>
  decisions
    <unanswered ❓ items with the
    pick, or "none">

PRIORITIES — in this order
  P1 · [#1234] <the change>
    why
      <what it unblocks>
    where
      <file:line, governing doc>
    done when
      <check a reviewer can run>
    evidence
      <PDF | pixel-check |
      screenshot | bench>
    verify
      <tier 0 gates | tier 1
      checker | tier 2 trio>,
      because <reason>
  P2 · [followups.d/<file>]
    <the change>
    …same five fields…

STANDING ORDERS
  • I am away. Decide and
    proceed; a safe default beats
    a question.
  • Gates are the floor. Look at
    visual work before handing it
    back.
  • One branch per line of work, one
    PR, one commit per priority (#13,
    #17). Push only while you hold the
    baton: npm run baton -- take
    (#31). Docs and changelog ride in
    the same commit (#10, #6).
  • Attach each item's evidence
    in the PR body. If a surface
    cannot be reached, write
    UNVERIFIED (#23).
  • Up to 8 agents are
    pre-approved. More needs the
    owner's OK.
  • Run the gates before each
    push. Rebase only on a real
    conflict (#16).
  • If an item is blocked, finish
    the rest and say why in the PR
    body. Never ship a break you
    made (#18).
  • STOP at the merge gate: green,
    no conflict, cards posted. Do
    not merge (#7).

DELIVERABLE
  one green, conflict-free PR
  waiting for review, evidence
  under each item
```
**The 8-agent budget in that card is a pre-registered exemption to HARD RULE
#25's ~10-agent human gate**, committed *here* the way exempt named workflows
declare theirs in `meta`; an agent never invents one at spawn time. The gate
assumes a reachable human; this card exists for when I am not. The next session
still counts agents cumulatively, logs the spend, and needs my OK past 8. A brief
may raise or lower the number, but writes it *in the card*.

### The handoff issue — when the brief must outlive the session

**A session that leaves work pending files one handoff issue.** The brief on the
PR (§Where the cards go) is durable but not claimable, searchable or dedupable, and
a session that dies before a PR has nowhere to put it. The issue is the brief as a
card on the board. It sits **on top of** `followups.d/`: each unticketed item still
gets its file (brief rule 2), and the issue orders them. It is **one issue, not one
per item**; splitting loses the order.

**Six rules, and two of them are traps you cannot see from the outside.**

1. **Real H2 headings outside the fence; the fenced brief is the value.** The DoR
   gate reads the two ★ fields with `parseForm`, and `maskFences` blanks every
   fenced block *before* it looks for headings (`.github/scripts/issue-form.js`),
   so a `# Done when` in a pasted log cannot fake a field. A brief pasted verbatim leaves the gate seeing **no swimlane and no acceptance
   check**, and it strips `status:ready`. Write
   `## Swimlane / governing decision doc` and `## Acceptance check` as real
   headings *outside* any fence. A fence is fine as a **value**: the parser
   slices values from the comment mask, not the fence mask.
2. **Never reference it with a closing keyword.** `pr-autoclose-issues.yml`
   re-parses a merged PR body and closes **every** issue under a closing keyword,
   to defeat partial-close. A nine-item handoff closed by a six-item PR loses
   three items silently. Link it as `#N` or `Refs #N`, never `Closes #N`.
3. **Items are checkboxes in the BODY, capped at five or six.** One swimlane per
   handoff. HARD RULE #28 derives **one** confidence level per PR on the lowest
   axis, so one weak item among nine floors the whole card. **A later finding
   goes in the body, never in a comment**: the acceptance check reads "every item
   below is ticked", and a comment is not below. In a live test a cold session
   ticked the four body boxes and would have closed the card with a fifth,
   comment-added item unaddressed.
4. **Only off-path findings go in.** On-path defects are fixed in the change that
   found them (#18). "On the path" includes the surface the change teaches or
   lints and anything the owner hits while testing the PR; when unsure, it is on
   the path (#18).
5. **Name the base — the sha, the branch, AND any open PR the work sits on.** A
   live cold-start test broke hardest here. If the work is on an unmerged PR, say:
   *continue that branch*, or *wait for it to merge and cut a fresh one from
   `main`*. Otherwise, under "one branch, one PR: `claude/<slug>`", cutting from
   `main` loses the card's constant, script or label, and continuing stacks on an
   open PR (HARD RULE #17). Only the author can
   settle it. Re-stamp the sha when you push again: a sha from *before* the
   commit that added the card's own evidence tool is worse than none.
6. **Close it by hand.** Tick the items a PR delivered and delete their
   `followups.d/` files in that same PR (neither record may outlive the other).
   Rewrite any remainder into a fresh handoff issue and close this one with a
   pointer to it. Never leave a partly done handoff open, and never close one
   with items unticked.

Label it with all four axes and `status:ready`: it meets the Definition of Ready
by construction.

Body template — note where the fence starts:
```
## Summary
<one line: the line of work this hands off>

## Swimlane / governing decision doc
engineering/decisions/YYYY-MM-DD-<topic>.md   (or the stable swimlane label)

## Acceptance check
Every item below is ticked, or rewritten into a fresh handoff issue and this one
closed with a pointer to it.

## Notes / context

### Items
- [ ] P1 · <the change, one line> — done when <acceptance a reviewer can run>
- [ ] P2 · …

### Brief
<the fenced 🎯 continuation brief, verbatim — paste-ready>

### Base
<sha> on <branch>, branched from <sha> on main, <date>
Sits on PR #<N>, <merged | OPEN and unmerged>.
Start from: <continue that branch | wait for #<N> to merge, then branch from main>
Baton: `npm run baton -- status <branch>` says who holds it (engineering/workflow/relay.md §Relay); the PR's living comment is the current state
```
**Use those four H2s, in that order.** `Summary`, `Swimlane / governing decision
doc`, `Acceptance check` and `Notes / context` are the work-item form's headings,
so `parseForm` treats each as a field boundary. Drop `## Notes / context` and the
acceptance check runs to the end of the body, swallowing the items, brief and base
sha: it still passes, but the field stops saying what it means. The items, the
brief and the base sha sit under H3s inside `Notes / context`.
