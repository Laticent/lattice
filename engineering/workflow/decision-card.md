# Workflow — the decision card

## ❓ Decision card — what is waiting on the owner, in plain words

The ❓ card is **one fenced card that holds only the choices waiting on the owner,
written so a junior engineer or a product owner can answer without opening
anything.** In this section "the owner" is the human, and "you" is the agent
writing the card. On the card itself, "I" is the agent.

It is the fourth card, next to 🚦, 📋 and 🎯, and does a job none of them does:

- 🚦 pre-merge: whether to merge this PR.
- 📋 standup: where the thread stands now.
- 🎯 continuation brief: what the *next session* should do.
- ❓ decision: what only the owner can answer.

Why it exists: the owner kept having to ask "what are the remaining open items?"
because the answer never arrived as one thing. In a sampled session the decision
was item five of a CI status list, the choices had a cost but no recommendation,
the undo path sat mid-sentence, and the words were `P3`, "the SIZES line" and a
`followups.d/` path. The reader had to dig the choice out, decode it, and guess
what happens if they said nothing.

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
  open items names each in plain words ("which theme colors the 1.0 spec promises");
- **says where to look when the answer needs a look**: the card's `see:` block names the session's
  link and the PR comment that links the renders page. What counts as a look, and which asks
  `npm run card` refuses without it, is the one list in `engineering/workflow/communication.md`
  §Merges, rule 2;
- **writes the question so the dialog alone is enough.** The owner may see only the
  question dialog, often on a phone, with the chat behind it hidden. So the question and
  each option's description name the PR or session in words (what it is, not only `#N`),
  say what was found, and never point elsewhere: no "see above", "the card", "as
  discussed" or "the raise failed" without saying why;
- **is the command center.** Only the command center calls `AskUserQuestion`. A desk or a
  worker puts its question in a ❓ card on its PR and sends the command center the one
  line `ask #N` (`engineering/workflow/communication.md` §Status); the command center
  reads the card there and asks it, batched with the rest. A question in a desk's or worker's own
  chat waits unseen: the owner reads the command center. The exceptions are a session the
  owner is talking to directly (they typed in it this turn) and the 🗺️ plan gate's one
  question in such a session.

When the owner answers a choice with "I don't understand", ask it again from the
start, with a new example, rather than rewording it.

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
| **NEED YOU** | A decision the owner must make, and the work does not go further without it | It hits a row of CLAUDE.md's second-filter table (shared state, CI or hook contract, a number the owner set, a canonical doc's meaning, anything irreversible) or the direction is genuinely ambiguous |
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
- **why**: one line on what is at stake.
- **two or three options**, one bullet each: the label, what it buys (`gains`) and
  what it costs (`costs`), and optionally what you do next (`next`). Use a measured
  number where you can get one in under a minute ("30s slower nightly", not "a bit
  slower"), and write `about` when it is an estimate.
- **recommend**, the label of the option you pick, and **because**, the one reason.
  An item without a recommendation pushes the analysis back to the owner, which is
  the failure this card fixes. The card marks that option `(recommended)`.
- **default**: what happens if the owner says nothing, and how to undo it.
- **ref**, optional: the issue, PR or file, for whoever wants to dig.

The other kinds are shorter. CAN WAIT is the question and what you did, with the
word that changes it (`change`). TO VETO is one line. QUESTIONS is the question and
what `yes` and `no` each change. A fourth option on a NEED YOU item means the
question is too big, so split it into two items.

### Writing it so anyone can act on it

The audience is a junior engineer or a product owner reading on a phone. The test:
*could they answer from the card alone?* Define a term of art on first use, or use
the plain word (HARD RULE #30, `engineering/house-style.md`). Use active voice with
a named actor ("I added a size check", not "a size check was added") and US English
(#21). Keep it short: a few lines per item, never a page per decision. `npm run card` refuses
shorthand, unexplained short codes and unknown capitals on this card too
(`engineering/workflow/pre-merge-card.md` §Plain words).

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

- **Same surface rule as the other cards.** The PR is where a later reader looks,
  and the transcript is not durable (HARD RULE #28 makes the same argument for
  🚦). Post one fenced comment on the PR **and** the same wording in chat. If a
  standup or a brief is posted at the same moment, they go in the same comment
  with ❓ **first**, because it is the only one that needs action from the owner.
  No PR: comment on the ticket; with neither, chat only, and say so on the card.
- **And to the command center** (owner, 2026-11-24), so the owner can answer every open decision in one
  place: `send_message` the live command center the one line `ask #N` (a desk with no PR: `ask desk:<lane>`),
  and it reads the card on the PR or plan issue (`engineering/workflow/communication.md` §Status). The owner may answer in either
  session. An answer typed in the command center comes back as a relay (`engineering/workflow/relay.md` §Relay, "The owner's word, relayed
  from the command center"), and the session checks it before acting. The command center batches the cards
  it holds into one round.
- **Fenced, always**, with no language tag, for the reasons in `engineering/workflow/post-merge.md` §Both cards are
  always fenced (above). If it runs long, cut content, never the fence.
- **An unanswered item outlives the session.** When a session ends, every NEED YOU
  and CAN WAIT item without an answer goes to `followups.d/` (one file per item;
  contract in `followups.d/README.md`), and the 🎯 brief lists it on its
  `Decisions:` line with the card's recommendation. A fresh session applies the
  stated default, does not re-ask, and still treats the item as open until the
  owner answers. An unanswered TO VETO item stands, because silence is consent
  there. An unanswered QUESTION goes to `followups.d/` too, since only the owner
  can close it.
- **Live use.** When the owner is at the keyboard, the same items can go out
  through one `AskUserQuestion` round (CLAUDE.md's decision filter). The card is
  the durable copy and the form for when the owner is away. The wording is the
  same either way.

*(discipline, with no automated gate. The test is whether a reader who was not in
the session can answer every NEED YOU item without a follow-up question. Born from
a chart-fit session where the strip-size decision was item five of a status list
and had to be asked for twice.)*
