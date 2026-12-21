# Workflow — the decision card

## ❓ Decision card — what is waiting on the owner, in plain words

The ❓ card is **one fenced card that holds only the choices waiting on the owner,
written so a junior engineer or a product owner can answer without opening
anything** ("the owner" is the human, "you" the agent; on the card, "I" is the
agent). Beside 🚦 (whether to merge), 📋 (where the thread stands) and 🎯 (what the
next session does), it holds what only the owner can answer. It exists because
"what are the remaining open items?" never got one answer: in a sampled session the
decision was item five of a CI list, with no recommendation, the undo path
mid-sentence, and codes (`P3`, "the SIZES line", a `followups.d/` path).

**Every ask carries its own context, in the question tool where there is one (the
owner's standing rule, 2026-11-27).** The owner said: "you have to give me more context
when things like this come up and maybe use your question tool. this should be in our
workflow as i hate always asking for clarification." So whoever puts a choice to the
owner (the command center relaying a desk's card included):

- asks it with `AskUserQuestion` when the session has it, batching up to four
  questions in one round;
- writes each question so it stands alone: what the thing is, one concrete example,
  what changes under each option and what it costs, and which option is recommended
  and why;
- never asks with a bare code. "D1 A or B", "W1 keep or rename" or "night D1" with no
  context break this rule, even in a summary list of what is still open. A list of
  open items names each in plain words ("which palette colors the 1.0 spec promises");
- **says where to look when the answer needs a look**: the card's `see:` block names the session's
  link and the PR comment that links the renders page. What counts as a look, and which asks
  `npm run card` refuses without it, is the one list in `engineering/workflow/communication.md`
  §Merges, rule 2;
- **writes the question so the dialog alone is enough.** The owner may see only the
  question dialog, often on a phone, with the chat behind it hidden. So the question and
  each option's description name the PR or session in words (what it is, not only `#N`),
  say what was found, and never point elsewhere: no "see above", "the card", "as
  discussed" or "the raise failed" without saying why;
- **is the command center.** Only it calls `AskUserQuestion`; a desk or worker puts its
  question in a ❓ card on its PR and sends `ask #N` (`communication.md` §Status), and the
  command center asks it, batched. A question in a desk's or worker's own chat waits
  unseen. Exceptions: a session the owner typed in this turn, and the 🗺️ plan gate's one
  question in such a session.

When the owner answers a choice with "I don't understand", ask it again from the
start, with a new example, rather than rewording it.

### Earlier calls — search before you ask

**Before any question to the owner, find what the owner already decided on that subject** (owner,
2026-12-18, event `2a27495f-ce15-44a6-acb9-2da4209a0e0e`: "Add the guard"). Why: a question on 12-12
(`engineering/decisions/2026-12-12-lente-deck-facts.md` §8, question 2) recommended an answer without citing the owner's 11-06 decision on the
same subject. The owner picked it, the pick quietly reversed the 11-06 call, and #4316 was built on the
reversal. Nobody saw the conflict, because the question never showed both calls side by side.

This applies to every ask: a ❓ card, a question sent to the command center, the 🗺️ plan gate.

1. **Search.** Grep `engineering/decisions/` and `engineering/owner-profile.md` for the subject's words
   (and the line's living record or plan issue, where its answers live: `communication.md` §The owner's
   word, rule 2). Example: `grep -rln -i 'deck facts' engineering/decisions/ engineering/owner-profile.md`.
2. **Quote each earlier call** in the question, with its date and where it is written.
3. **Name a reversal plainly.** If the recommendation, or the option the owner is likely to pick,
   would undo an earlier call, the question says "this reverses your call of <date>". The owner may
   still reverse it; the point is that they do it knowingly.

`npm run card` enforces it on every NEED YOU and CAN WAIT item (a default you picked can reverse a call
too) and on the 🗺️ plan card: `earlier_calls` is required, with `searched` (what you grepped) and `calls` (each with `date`,
`said` and `where`). Mark a call the recommendation or default would undo with `reverses: true`, and the
card prints "this reverses your call of <date>". Found nothing? Leave `calls` empty; the card then says
what you searched, so a reader can tell an empty search from a skipped one. `said` holds the owner's
words verbatim, so the plain-words check skips it: never paraphrase inside quotation marks. A QUESTIONS
item asks for a fact and recommends nothing, so it needs no search. A question sent as plain text,
outside a card, carries the same lines.

**Lock a rule with a test.** When the owner's answer sets a rule (something that should hold after the
PR in hand, not a one-off pick), the change that builds it adds a test that fails if the rule is
reversed. No CI gate checks that such a test exists; this rule is the only check. Name the owner's date
and event id in the test's name, so a red test points at the call it protects. A later change that
breaks it then fails CI and has to come back to the owner as "this reverses your call of <date>",
instead of slipping through as a doc edit. Example: the earlier-calls test in
`test/unit/tools/agent-card.test.js` locks this section's own rule. A call no code can check (a taste or
wording call) is written into its decision note with the date, so step 1's search finds it.

### When to post it

- **Automatically**, whenever a session stops with anything open: parked at the
  merge gate, idle with work pending, or ending. If nothing is open, post nothing;
  an empty card is noise (same rule as the 🎯 brief).
- **On request.** If the owner asks for "open items", "open questions" or "open
  decisions", post a fresh card **rebuilt from the current state**, not a copy of
  the last one. Answered items drop off. Never reply with a free-form list.
- **Never as the merge ask.** If a 🚦 merge ask is open at the same moment, the
  card carries one pointer line, `Merge #N: see the 🚦 card`. Otherwise it carries
  no merge line. The ❓ card never repeats the 🚦 card's evidence.

### What goes on it, and what does not

Four kinds of item, in this order, each under its own heading:

| Heading | Item kind | Test |
|---|---|---|
| **NEED YOU** | A decision the owner must make, and the work does not go further without it | It hits a row of CLAUDE.md's second-filter table (shared state, CI or hook contract, a number the owner set, a canonical doc's meaning, anything irreversible) or the direction is genuinely ambiguous. A reversible shared-state call carries `default: <call> at HH:MM UTC` (4 hours out or more) and the command center applies it if unanswered (`engineering/operating-mode.md` §Silence means yes) |
| **CAN WAIT** | A real choice where you picked a safe default and kept going | Reversible, contained to this branch. The default is stated, so silence is an answer |
| **TO VETO** | A judgment call you made inside your own remit that the owner may want to veto | The owner would reasonably want to know. Skip routine work |
| **QUESTIONS** | A fact only the owner knows ("does the iPhone render this?") | It has no options, only the question and what changes with the answer |

**Status never goes on it.** CI state, what shipped and what is next belong to the
📋 card. If a line is not a choice, a veto or a question, delete it.

### The shape of one item

The card follows the shared layout above. **No item ids and no option letters**
(owner, 2026-11-29, in the command center: codes like `go A1 A2` mean nothing to a
person, so cards use words people understand on sight): each item is a plain question, and each option is a plain label.

A NEED YOU item has, in order:

- **the question**, as a sentence a non-specialist can answer. No priority codes,
  file paths or internal names; those go on `ref`.
- **background** (the explainer), when the idea is complex or the owner has not
  discussed the topic for 4 hours or more (owner, 2026-12-13): what they need to know
  first, in up to 4 lines, so the question reads cold. Skip it otherwise.
- **why**: one line on what is at stake.
- **earlier calls**: the owner's earlier calls on the subject, each quoted with its date and where it is
  written, and "this reverses your call of <date>" for one the recommendation would undo; or, when the
  search found none, what you searched (§Earlier calls).
- **constraints** (the explainer), up to 3 constraints, each a `must:` line of up to 3 wrapped lines, that any answer has to respect
  ("no new step for the owner"), so each option can be read against them.
- **two or three options**, one bullet each: the label, what it buys (`gains`) and
  what it costs (`costs`), and optionally what you do next (`next`). Use a measured
  number where you can get one in under a minute ("30s slower nightly", not "a bit
  slower"), and write `about` when it is an estimate.
- **recommend**, the label of the option you pick, and **because**, the one reason.
  An item without a recommendation pushes the analysis back to the owner, which is
  the failure this card fixes. The card marks that option `(recommended)`.
- **default**: what happens if the owner says nothing, and how to undo it.
- **ref**, optional: the issue, PR or file, for whoever wants to dig.

The other kinds are shorter. CAN WAIT is the question, the earlier-calls search and what
you did, with the word that changes it (`change`). TO VETO is one line. QUESTIONS is the question and
what `yes` and `no` each change. A fourth option on a NEED YOU item means the
question is too big, so split it into two items.

### Writing it so anyone can act on it

The test: *could a junior engineer or product owner on a phone answer from the card
alone?* Define a term of art on first use or use the plain word (#30,
`engineering/house-style.md`); active voice with a named actor ("I added a size
check"); US English (#21); a few lines per item, never a page. `npm run card` refuses
shorthand, unexplained short codes and unknown capitals here too (`pre-merge-card.md`
§Plain words).

**Replying.** The owner answers in their own words ("use the generator", "keep
it", "undo the reword") or through the question tool, whose options are the
items' own labels. "all recommended" accepts every recommendation and every
default.

Build it with `npm run card` from `engineering/card-examples/decision.yml`. It
prints, for one decision:

```
❓ Decisions — <PR or topic>
answer in your own words

BOTTOM LINE
  waiting
    1 decision
  ask
    answer the first decision; the
    rest can wait

NEED YOU — blocked until answered
  <the question, in plain words?>
    why: <what is at stake>
    you said, <date>: "<the owner's
      words>"
      in <where it is written>
    this reverses your call of <date>
      (only when one does)
    - <option> (recommended): <gains>;
      but <costs>
    - <option>: <gains>; but <costs>
    because: <one reason>
    if you say nothing: <the default,
      and how to undo it>
```

A CAN WAIT or TO VETO item is a real choice with something the owner can change
or undo. If nothing can be changed, it is not an item, so leave it out. Rules
about how the card works belong in this spec, never on a card.

A section with no items is left out, not printed empty.

### Where it goes, and how it stays alive

- **Same surface rule as the other cards** (the transcript is not durable, as #28
  argues for 🚦): one fenced comment on the PR, and one line in chat linking it; what the owner must
  answer goes to them as one `AskUserQuestion` round (owner, 2026-12-13, three lines). A
  standup or brief posted at the same moment shares the comment, with ❓ **first**
  (the only one needing the owner's action). No PR: the ticket; neither: chat only,
  said on the card.
- **And to the command center** (owner, 2026-11-24), so every open decision is
  answered in one place: send it `ask #N` (no PR: `ask desk:<lane>`); it reads the
  card on the PR or plan issue (`communication.md` §Status) and batches the cards it
  holds into one round. The owner may answer in either session; an answer from the
  command center arrives as a relay, checked before acting (`relay.md` §The owner's
  word, relayed from the command center).
- **Fenced, always**, with no language tag (`post-merge.md` §Both cards are always
  fenced). If it runs long, cut content, never the fence.
- **An unanswered item outlives the session.** When a session ends, every NEED YOU
  and CAN WAIT item without an answer goes to `followups.d/` (one file per item;
  contract in `followups.d/README.md`), and the 🎯 brief lists it on its
  `Decisions:` line with the card's recommendation. A fresh session applies the
  stated default, does not re-ask, and still treats the item as open until the
  owner answers. An unanswered TO VETO item stands, because silence is consent
  there. An unanswered QUESTION goes to `followups.d/` too, since only the owner
  can close it.
- **Live use.** With the owner at the keyboard, the same items go out in one
  `AskUserQuestion` round, same wording; the card is the durable copy.

*(discipline, with no automated gate. The test is whether a reader who was not in
the session can answer every NEED YOU item without a follow-up question. Born from
a chart-fit session where the strip-size decision was item five of a status list
and had to be asked for twice.)*
