# Workflow — the standup, the brief and the card layout

## Post-merge standup + continuation brief — orient me, every merge

I run many of your sibling sessions in parallel and lose the thread between them.
So **the moment a merge is confirmed and local `main` is synced, post two fenced
cards** — they are the closing beat of every merge, not an optional extra:

1. **📋 Standup** — where this thread now stands. Always.
2. **🎯 Continuation brief** — a paste-ready prompt that lets a *fresh* session
   pick up everything this one leaves pending. Whenever anything is left.

Post both again at the *other* moment a session goes idle: when you park at the
merge gate with a green, review-ready PR waiting on my authorization. Before the
standup after a merge, close what the merge ended: a PR the body said it
`Supersedes`, and your own throwaway PRs (`engineering/workflow/branches.md` §One feature, one branch). Those are
the two points where I come back to a stopped session and need to know, without
reading the transcript, what happened and what to say next.

### Where the cards go — a comment on the PR, not only the transcript

**Both cards go as one comment on the PR, and in chat, same wording.** That is the
contract HARD RULE #28 already sets for the 🚦 pre-merge card, and the argument
behind it — *the transcript is not a durable surface; the PR is* — applies here
with more force. The pre-merge card is read within minutes by the person being
asked. The continuation brief is addressed to a session that **does not exist
yet**, possibly days out. It is the card that suffers most from living only in a
chat log, and until now it was the one with no location rule at all.

**The PR is the surface, because both trigger moments presuppose one**: a merge
just confirmed, or a green PR parked at the gate. A merged PR still takes
comments, and it is the object the standup is about.

- **One comment, both cards**, standup first, each in its own fence. (When a ❓ decision card is posted at the same moment it goes first in that comment; `engineering/workflow/decision-card.md` §❓ Decision card.) Not two
  comments — I read them together or not at all.
- **Same wording as the chat copy.** If the two ever differ, **the comment is the
  record** and the chat copy is the convenience. That ordering is what makes the
  durable surface worth having.
- **Fenced in the comment too.** GitHub re-flows unfenced markdown exactly like
  the terminal does, and the brief is still meant to be copied verbatim.

Three edge cases, with deterministic answers:

| Situation | Where the comment goes |
|---|---|
| The work was claimed from a ticket that **stays open** | The PR comment as above, **plus a one-line pointer comment** on that ticket linking it. A pointer, never a second copy of the cards. |
| The merge **closed** that ticket | PR comment only. A comment on a closed issue is near-invisible, and `pr-autoclose-issues.yml` closes linked issues aggressively by design. |
| **No PR exists** — the session ends with nothing opened | Comment on the ticket being worked, if there is one. If there is neither a PR nor a ticket, chat only — and **say so in the chat card**, so I know this handoff has no durable copy. |

### Both cards are always fenced — no exceptions

Each card goes inside a plain triple-backtick fence, **no language tag**. Not
bullets, not a table, not prose, not "it's only three lines, I'll inline it."
Two reasons, both of which bite in practice:

- **The continuation brief exists to be copied**, verbatim, into a new session's
  first message. Unfenced markdown is re-wrapped and re-styled by the terminal
  renderer, so what I paste is not what you wrote — bullet glyphs, indentation
  and line breaks all move. A fence copies as one block, exactly as written.
- **A fenced card is scannable.** I am reading a dozen of these across parallel
  sessions; they have to look identical every time so my eye lands on the same
  line in each one.

If a card runs long, **shorten the content — never drop the fence.**

### One layout for all four cards

🚦, 📋, 🎯 and ❓ share one layout, so the owner learns it once. It is built for
a phone: **the chat app shows about 38 characters of a fenced block**, and a
fence never re-wraps, so wider lines scroll sideways or break mid-word. Plain
labels only: write `limited by`, not "floor", and name what a pointer points to
("the 🎯 brief", not "see 🎯").

**Build every card with `npm run card`; never wrap or retype one by hand.** Write
the facts as a small YAML file (copy one from `engineering/card-examples/`), run
`npm run card -- card.yml`, and paste the printed card verbatim into the PR comment
and into chat. The tool validates the file against a schema, wraps every line,
puts the layout and the CAPS in place, and fences the result, so the layout is
correct by construction. Quote any value that contains `#` or `: ` (a `#2778`
left bare is read as a YAML comment); the tool refuses a card whose value was cut
at a `#` instead of printing it truncated. `npm run card -- --check card.yml`
only validates.

**The card signs itself.** With `LATTICE_ACTOR` set to a key in `.github/actors.json`
(`picard`, `kirk`), the printed card ends with `— John Luke Picard · session_<id>`
after the closing fence: paste it with the card, above the usual footers. Unset, the
card prints unsigned with a one-line warning; set to a key the roster lacks, the tool
refuses the card (exit 1) and says how to set it. It never guesses a name
(`engineering/decisions/2026-11-22-two-person-relay.md`, D3).

1. **Header lines**: emoji, card name and subject on the first line; how to
   respond on the second.
2. **BOTTOM LINE first.** The ask, your pick and the state come before the detail.
   The reader should be able to stop after that block and still act.
3. **CAPS sections.** Each field is a label on its own line, indented 2, with its
   value below it, indented 4. A 🎯 brief's priorities get an ID (`P1`) so a later
   session can name one; a ❓ card's items are named by their own words. An item's
   fields indent one more step.
4. **38 columns or fewer, wrapped by the tool.** A word wider than a line, such as
   a branch name or a path, breaks at the last `/` or `-` that fits. Each field's
   value takes at most 2 wrapped lines (the lines under an option take 3), so the
   card stays short as well as narrow. If a value needs more, it is two fields,
   and the tool refuses the card until you split it.
5. **CAPS carry the emphasis, because a fence cannot show bold.** The tool puts
   the word that drives the decision in CAPS: the confidence level, the pick, the
   and the first word of a standup `state` (`MERGED`).
   Any CAPS you add yourself follows the same rule: one word or short phrase per
   field, never a whole sentence, or nothing stands out.
6. **Fenced, always** (§Both cards are always fenced).
7. **No unfilled template text.** Fill every field or leave the field out. A card
   with `<sha>` or "omit if none" still in it reads as unfinished.
8. **The card agrees with itself.** The tool builds the reply words in a decision
   card's header from its items, so they cannot disagree, and it refuses
   `raise it: nothing outstanding` while `not run` has anything in it.

**What the tool checks, and what stays on you.** The tool enforces the shape:
required fields, the allowed confidence levels and verdicts, a decision pick that
names a real option, no template text left in, the 38-column width, the line
limits and the cut-off `#`. It cannot judge the writing. You still make sure that
`ran` lists only what has finished (a check still running goes under `not run`),
that cards posted together tell one story (counts, what is live, what is next
match word for word), and that the words are plain. A reader who finds one line
that does not add up re-reads the rest. The chat copy is also yours: paste the
tool's output verbatim, because nothing sits between you and the chat to check it.

The templates below show the printed shape of each card. Render them with the
tool; do not copy them by hand.

The 🎯 brief keeps its STANDING ORDERS block inline on purpose: it hands a cold
session its working rules without a lookup. Tighten the wording, never move it out.

### 📋 The standup card

Keep it to ~5 lines, *derived from signals already in the repo and GitHub* —
there is no separate swimlane/card tracker to maintain:

- **Swimlane** — the line of work this card sits in: the governing
  `engineering/decisions/YYYY-MM-DD-*.md` doc if one exists, else a short, *stable*
  label inferred from the branch/PR theme. Reuse the same label across a session so
  I recognize the thread at a glance (e.g. "agent-workflow hardening").
- **Card** — what this PR set out to do (its title), and the branch.
- **Completed** — the PR just merged (`#N`, squashed sha), plus any sibling PRs
  merged earlier in the *same* thread/session so multi-PR work reads cumulatively.
  Note the `CHANGELOG` / release category if the change is user-visible.
- **On deck (this thread)** — the next concrete step(s) for *this* line of work,
  pulled from the decision doc's remaining steps, branch TODOs, or the obvious
  follow-on. If nothing remains, say so: "thread complete — awaiting direction."
  Scope is deliberately *this thread*, not a cross-session sweep — the breadth
  lives in the continuation brief below.
- **Notes** — the size of the decision corpus, when the merge added or superseded
  a note: `N notes (+X this merge)`, from `ls engineering/decisions/*.md`. Omit the
  line otherwise. This is the one place the corpus total is allowed to appear. It
  deliberately does **not** go in the generated index: a tally over every note is
  precisely the line two concurrent decision-doc PRs cannot both be right about,
  which is what ejected #1535 from the merge queue (#1547). Here it is a spoken
  number in chat, not a committed byte, so it cannot conflict — and it keeps the
  corpus visible now that notes are archived rather than torn down (#1597).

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

The standup's *On deck* is one line about this thread. The brief is the other
half: **everything this session leaves pending, ticketed or not**, written as a
complete instruction for a session that has never seen this one.

**On a relay branch the living handoff comment is the brief** (`engineering/workflow/relay.md` §Relay): build it with
`npm run card -- --living <PR> card.yml` at every checkpoint, and do not post a
second 🎯 card when you go idle.

**Post it whenever anything is pending.** If the thread really is finished and
nothing was set aside, omit the card entirely — the standup's "thread complete"
line already says so. Never post an empty brief for form's sake.

Six rules make it work:

1. **Self-contained.** Assume the reader has no transcript, no scrollback and no
   memory of this session — only the repo and `CLAUDE.md`. Anything you know
   that they need (a half-applied change, a dead end already tried, a file you
   were about to touch) is *only* in your head until you write it into the card.
2. **Ticketed and unticketed items both appear**, and **no item lives only in
   the brief.** Tag an item `[#1234]` when it has an issue. Otherwise write it to
   `followups.d/<origin-pr>-p<n>-<slug>.md` in the same PR and tag it
   `[followups.d/<file>]`. The brief lives in a PR comment and a chat transcript,
   which no session reads by default: 79 `[no ticket]` items piled up that way in
   two months. The file needs no issue, carries the same five fields and is
   deleted by the PR that finishes it. Its front matter also carries `area`,
   `severity` (high | medium | low) and `swimlane` (the governing doc's path), so
   the item can be picked without opening this PR. Contract:
   `followups.d/README.md`; the shape is gated by `checkFollowups`.
3. **Prioritized by downstream impact**, P1 first, and each item says in one
   phrase what it unblocks. Order is an instruction, not a suggestion: the next
   session works the list top-down.
4. **Every item names its evidence** — the artifact that will prove it works,
   picked before the work starts: a rendered PDF via `SendUserFile`,
   `tools/pixel-check.js`, `tools/screenshot.js` at 1440/820/390, `npm run bench`
   before/after numbers. "The tests pass" is not evidence of a visual or
   performance claim (#23).
5. **Every item names its verification tier** — tier 0 gates, tier 1 an
   independent checker, or tier 2 the adversarial trio — *and the reason*. You
   are handing over the blast-radius judgment you already made; making the next
   session re-derive it from scratch is how a shared-kernel edit quietly ships
   self-reviewed. The ladder is `engineering/orchestration.md`.
6. **It stacks the whole list into one PR, one commit per item.** That is the
   point of the shape: I review once, and each item is still independently
   readable and revertible. This satisfies HARD RULE #17 rather than bending it
   — #17 bars stacked PR *chains* (a branch cut from another open PR's branch),
   and explicitly asks you to "increment in place (many commits, one PR)."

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
#25's ~10-agent human gate**, not a loophole an agent invents at spawn time: the
cap is a committed number *here*, in the same way the exempt named workflows
declare theirs in `meta`. It exists because the gate assumes a human is reachable
and this card exists precisely for the case where I am not. The next session
still counts agents cumulatively, still logs the spend, and still needs my OK to
go past 8. Raise or lower the number in a given brief if the work warrants it —
but write the number *in the card*, so the session it governs can read it.

### The handoff issue — when the brief must outlive the session

**A session that leaves work pending files one handoff issue.** The brief on the
PR (§Where the cards go) is durable, but it is still not *claimable*, not
searchable and not dedupable — and a session that dies before it opens a PR has
nowhere to put the brief at all. The handoff issue closes that gap: it is the
continuation brief as a real card on the board, so the next session pulls it from
the queue instead of being handed it by you.

File one when anything is pending at the end of a session. It sits **on top of**
`followups.d/`, not instead of it: each unticketed item still gets its file (brief
rule 2), and the handoff issue is the claimable card that orders them. It is **one issue, not
one per item** — the brief is a single line of work, and splitting it loses the
ordering that makes it work.

**Six rules, and two of them are traps you cannot see from the outside.**

1. **Real H2 headings outside the fence; the fenced brief is the value.** The DoR
   gate reads the two ★ fields out of the body with `parseForm`, and
   `maskFences` blanks every fenced block *before* it looks for headings
   (`.github/scripts/issue-form.js`) — deliberately, so a `# Done when` in a
   pasted log cannot fake a field. The brief is fenced by mandate, so pasting it
   verbatim leaves the gate seeing **no swimlane and no acceptance check**, and it
   strips `status:ready` off the card you just filed. Write
   `## Swimlane / governing decision doc` and `## Acceptance check` as real
   headings *outside* any fence; a fence is fine as a **value** — the parser
   slices values from the comment mask, not the fence mask, so a fenced
   acceptance check counts as filled.
2. **Never reference it with a closing keyword.** `pr-autoclose-issues.yml`
   re-parses a merged PR body and closes **every** issue under a closing
   keyword — it exists to defeat partial-close. A nine-item handoff closed by a
   six-item PR loses three items silently. Link it as `#N` or `Refs #N`, never
   `Closes #N`.
3. **Items are checkboxes in the BODY, capped at five or six.** One swimlane per
   handoff. The cap is not tidiness: HARD RULE #28 derives **one** confidence
   level per PR on the lowest qualifying axis, so nine unrelated items means one
   weak item floors the whole card and the merge ask stops being informative.
   **A later finding gets added to the body, never left in a comment** — the
   acceptance check reads "every item below is ticked", and a comment is not
   below. A cold session ticked the four body boxes in a live test and would have
   closed the card with a fifth item, added by comment, silently unaddressed.
4. **Only off-path findings go in.** On-path defects get fixed in the change that
   found them (#18). A handoff issue is not a place to park a window you created.
   "On the path" includes the surface the change teaches or lints and anything the
   owner hits while testing the PR; when unsure, it is on the path (#18).
5. **Name the base — the sha, the branch, AND any open PR the work sits on.** The
   sha alone is not enough, and this is the rule a live cold-start test broke
   hardest against. If the work the card describes is on an unmerged PR, say so
   and say which base to start from: *continue that branch*, or *wait for it to
   merge and cut a fresh one from `main`*. Otherwise the card names a constant, a
   script or a label that exists only on that branch, while the working agreement
   says "one branch, one PR: `claude/<slug>`" — and a session that cuts from
   `main` finds the target missing, while one that continues the branch is
   stacking on an open PR, which HARD RULE #17 forbids. Neither reading is
   recoverable from the repo; only the author can settle it. Re-stamp the sha
   when you push again — a base naming the commit *before* the one that added the
   card's own evidence tool is worse than no sha.
6. **Close it by hand.** Tick the items a PR delivered, and delete their
   `followups.d/` files in that same PR (the file is the record a session reads;
   the box is the record the board shows, so neither may outlive the other), then — if anything
   remains — rewrite the remainder into a fresh handoff issue and close this one
   with a pointer to it. A partially-done handoff is never left open to rot, and
   never closed with items still unticked.

Label it with all four axes and `status:ready`: it meets the Definition of Ready
by construction, which is the whole point of the shape above.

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
doc`, `Acceptance check` and `Notes / context` are the headings the work-item form
renders, so `parseForm` treats each as a field boundary. Drop `## Notes / context`
and the acceptance check runs to the end of the body, swallowing the items, the
brief and the base sha into the field the gate is checking — it still passes, but
the card stops saying what it means. Everything after it is free-form: the items,
the brief and the base sha sit under H3s inside `Notes / context`.
