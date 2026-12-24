# House style — how we write

The rules for the words we write **about** the work: chat replies, issues, PR
bodies, commit messages, changelog fragments, code comments, and the
`engineering/` and `design/` docs.

Two neighbors, so you land in the right file:

- **[design/editorial.md](../design/editorial.md)** covers the words **on a
  slide** — headers as sentences, card titles, cadence across a deck. Different
  surface, different rules. If you are writing a deck, go there.
- **`.claude/agents/prose-checker.md`** is the on-demand auditor for prose that
  ships to strangers (landing copy, the docs site, release notes). This file is
  the standing rule; that agent is the spot check.

This is HARD RULE #30's home. Read it here, not from CLAUDE.md's one-line index
entry.

---

## Why this exists

Two failures, both measured, both invisible to the gates we already had.

**British spellings kept arriving.** HARD RULE #21 used to have a repo-wide
ratchet behind it, and the ratchet scanned **tracked files** — so the surfaces
that drift most were never in scope: a chat reply, an issue body, a PR
description, a commit message. Measured over the last 300 commits: **21 British
spellings**, every one under a green build. The tracked tree has since been swept
to zero and that ratchet deleted; what is left is the rule, a commit-msg
warning, and two blocking test arms over the tracked tree.

**Length is a cost, not a courtesy.** A reply that restates the question, lists
the options it already rejected, and closes with a summary of itself spends
tokens and the reader's attention to deliver the same answer. The reader then
has to find the answer inside the reply. Both prices are paid every turn.

---

## The four rules

### 1. American spellings, everywhere

`color`, `analyze`, `gray`, `license`, `catalog`, `center`, `while`. American
vocabulary too, where the words differ.

This holds on **every** surface, and almost nothing enforces it. The tracked
tree was swept to zero in one pass, and the repo-wide ratchet that had been
holding a 1285-spelling backlog was deleted with it — a gate carrying 1285
standing exceptions was more machinery than the problem.

What survives is `tools/us-english.js`, a word list with three readers. The
commit-msg hook **warns and never blocks**: a message may legitimately quote
British-spelled text — an upstream error string, a dependency's option name — and
HARD RULE #14 forbids `--no-verify` as the escape from a false positive. The other
two are the test-tier arms in `test/unit/tools/us-english-stem-audit.test.js`,
which do block: one stems every word in the tree and fails on a British form the
map cannot see, the other fails on a British segment inside an identifier. Both walk
the tracked tree MINUS `engineering/decisions/**` (a dated archive), `changelog.d/**`,
lockfiles (generated hashes) and the dialect map's own files, so a green run is not a proof of zero. The list
was 170 pairs when this was written and is 237 now, because the first of those arms
keeps finding forms a hand pass missed. Everything else is discipline.

**71 British spellings remained in living prose when this was written, and none was a
backlog.** About 39 were the `progress-centre` Form cell — issue #578 has since renamed
it to `progress-center`, so the largest cluster is gone. That total was deliberately not
restated for a while, because `checkUsEnglish` had been deleted with the ratchet and a
fresh number needs a fresh instrument. There is one now, and it counted living surfaces —
outside the map and the writing about it, tracked files only — at 84 before a 2026-08-30 pass
and 30 after. Every one of the 30 is named in
`engineering/decisions/2026-08-30-british-spellings-remainder.md`. The shape below still
describes them. 15 are DATA a US-English pass must never touch — GitHub's `cancelled` conclusion enum, the
OECD's real legal name, a synonym key an author might type, pre-registered benchmark
fixtures. 4 sit in a lockfile, 3 cite a dated `engineering/decisions/` filename, and
the rest are deliberate mentions in tests and in the rules themselves.

**That external-string carve-out is the sweep's sharpest lesson.** Rewriting three of
them shipped a dead CI allowlist (GitHub emits `cancelled`, so the check compared
against a value it can never see), an unresolvable map region, and a test that had
become `X.toEqual(X)`. Every one passed lint, 7500 unit tests and `build:check`; all
three were caught by review. Before a mechanical pass touches a string, ask whether
anything outside this repo chose its spelling.

### 2. Active voice, named actor

Say who does what.

| Instead of | Write |
|---|---|
| The token is resolved at build time. | `build-css.js` resolves the token. |
| It was determined that the lane clips. | The lane clips its last milestone. |
| Changes were made to the fit spine. | I changed the fit spine's measure step. |

Passive voice earns its place only when the actor is genuinely unknown or
genuinely irrelevant. "The PDF is generated by Chromium" is fine. "It was
decided" is not — decided by whom?

### 3. Plain words, and define a term of art on first use

Write for a junior engineer who joined last week. They are smart and they do not
yet know our vocabulary.

| Instead of | Write |
|---|---|
| leverage the existing abstraction | use what is there |
| the mechanism facilitates | it lets you |
| surface the finding | say what you found |
| in order to | to |
| utilize | use |
| performant | fast |

Our own vocabulary is worth spending, but pay for it once. "The **fit spine** —
the pass that shrinks type until a slide's content fits — runs after layout."
Then use "fit spine" freely for the rest of the document.

Two words that hide the actual claim: **"robust"** and **"seamless."** Say what
survives what, or what no longer breaks.

### 4. Concise: lead with the answer

Put the answer in the first sentence. Support it after. Cut anything that
survives deletion without loss.

Delete these on sight:

- **Preambles.** "Great question." "Let me take a look at that." "I'll start by
  understanding the codebase."
- **Restating the question.** They just asked it.
- **A summary of what you just said.** Scrolling up is cheaper than reading it
  twice.
- **Narrated options you did not take.** "I considered A, B, and C." Name a
  discarded option only when the reader needs to know why it lost.
- **Hedges that carry no information.** "It seems that", "arguably",
  "essentially", "it is worth noting that".

There is **no word limit**, and adding one would be the wrong fix — a real
design explanation would get amputated to hit a number, or split across three
replies to dodge it. The test is not length. It is whether every sentence is
load-bearing.

**Length is set by audience.** A chat reply is read once, by someone who is already
here and already has the context: lead with the answer and stop. A doc, a decision
note, a PR body or a commit message is read many times, by people who were not here
and never will be — it runs as long as it needs to, and trimming it to look tidy
costs a future reader the reconstruction. The same four rules govern both; only the
stopping point moves.

There is a cost argument underneath, and it points the same way. Measured on this
repo's own sessions, a turn is billed for what ENTERS the conversation plus what the
model writes, at roughly the same weight for each — the prefix re-sent every turn is
close to free (`engineering/development/context-cost.md` §Context cost). So a padded reply is paid
once, in full, on the turn that writes it, and a doc is paid once by whoever opens it.
That is a reason to cut filler from a reply, never a reason to under-answer: a gate you
skipped, a caveat you dropped, or a surface you did not verify (HARD RULE #23) is not
concision, it is an omission.

---

## Per-surface contracts

**Chat reply.** Answer first. Then evidence. Then, only if there is one, the
open question. If you ran something and it failed, say so and paste the output.

**A message to the owner: three lines.** Every message the owner reads, in a
session's chat or relayed by the command center, is at most three lines (owner,
2026-12-13: "i need the human workload to 10X faster"). Line 1 says what the
owner must do, or "nothing needed". Lines 2-3 carry the one fact that decides
it. Everything else (evidence, findings, the plan, what was checked) goes on the
PR, and the message links it. A fenced card (🚦, 📋, 🎯, ❓) is a PR artifact:
post it there and name it in one line, never paste it into chat. A question the
owner must answer goes in one `AskUserQuestion` round, each option standing on
its own. The owner asking for more ("explain", "why?") lifts the limit for that
reply only. A complex idea, or a topic the owner has not discussed for 4 hours
or more, goes out as a ❓ item with its explainer (`background` and
`constraints`, `workflow/decision-card.md` §The shape of one item); asked live,
the question carries the background and the constraints in one line each.
Exempt, because a tool reads or prints them whole: the 🔓 Release
digest (`release all` reads it from the command center's chat,
`workflow/relay.md`), the one merge question, and shortcut output pasted as
printed.

**Naming a PR or a session to the owner.** Every time, in every surface the owner
reads (chat, a relay, a PR or issue comment), a PR goes out as a clickable
link with the session that works on it right after, its link text the session's
own name, cut to a few words:
`[#3427](https://github.com/Laticent/lattice/pull/3427) ([Workflow desk: two-person relay](https://claude.ai/code/session_01…))`.
Generic text (`session`, `desk`, `worker`) tells the owner nothing; the name is already
in the `list_sessions` result in hand, so it costs a few words and no extra call.
Several sessions on one PR get one named link each. A session named on its own is a
link too, never a bare `session_…` id. A fenced card (🚦, 📋, 🎯, ❓) renders
links as plain text, so put the links on the line that introduces the card. The owner reads from a phone and should never have to ask "which
session is that?" or copy an id into a URL. If no session is known (a colleague's
PR, a bot's PR), say so: `(session: none on this account)`. Find the session from
`list_sessions` / `get_session`, the PR body's session link, or the `origin:pr-N`
tag. The owner made this a standing rule on 2026-11-22.

**Commit message.** `area(scope): short summary`, imperative, lower case, no
trailing period (HARD RULE #13). The body says what changed and why, not how
hard it was.

**Issue.** A junior engineer should be able to pick it up without asking you
anything. Three things, always:
1. What is wrong or missing, concretely — with the repro or the file:line.
2. Why it matters, in one sentence.
3. The acceptance check: how we will know it is done.

Plus the four axes (`area:` / `type:` / `priority:` / `status:`) and a linked
governing doc, which is what makes a card `status:ready`. See
[workflow.md](workflow.md) § Definition of Ready.

**PR body.** Fill in `.github/pull_request_template.md`. Lead with one or two
plain sentences before the sections. Be explicit about what you did **not**
verify — HARD RULE #23 means an unverified claim is worse than a stated gap.

**Changelog fragment.** Written for someone upgrading who does not know this
repo. Lead with the user-visible effect in bold, then the cause in one or two
sentences. Name the symptom they would have seen.

> - **Fixed: the roadmap lane no longer clips its last milestone.** The lane
>   measured its width before the fit spine had run, so a twelfth milestone
>   landed outside the viewport. It now measures after.

Not: "Refactored lane measurement logic for improved correctness." That tells an
upgrading reader nothing about whether it affects them.

**Engineering doc.** Say what is true now. Put the reasoning next to the rule it
justifies, so the next person can tell a deliberate choice from an accident. A
dated record of how we got here belongs in `engineering/decisions/`, not in the
middle of a reference doc.

**Code comment.** Explain why, not what. The code says what.

**Studio notice (a toast).** One sentence of 60 characters or fewer that says
what happened: "PDF ready.", "Chat compacted.", "Couldn't save a deck to this
browser." Costs, counts, file paths and how-to go in the panel the action came
from, or behind a "Details" action; a name or a number the reader chose can stay
in the sentence. The owner called long toasts an antipattern (2026-12-07), and
`checkNoticeCopy` in `tools/check-ownership.js` fails a literal message over the
limit. It cannot see text held in a variable or a `${…}` part, so keep those
short by hand: a `${…}` that holds a fixed sentence is still a sentence.

---

## Notation — how a record spells its values

A record (`@callout{…}`, `@image{…}`, `@meta{…}`) and a front-matter register are words an
author types, so one character does one job everywhere. These were habits until the
image-callouts audit wrote them down (`decisions/2026-12-09-image-callouts.md` §8). A new
record word follows them; one that cannot says why in its design note.

| Job | Write | Examples |
|---|---|---|
| Separate the words of a record | `,` | `@callout{{Peak, tag, c4}}`. A comma inside a value means quotes. |
| Bind a word to its value | `=` | `focus=3-5`, `side=beside` |
| Walk into a member | `/` | `for=Q2/North`, `for=Feb 2026/M2` (row, then column) |
| A range, first to last | `-` | `focus=3-5`, `for=C3-E4` |
| A list | a space | `focus=3-5 9` |
| A percentage in a record | a bare number | `nimbus=40`, `duotone=60`, `x=62` |
| A two-axis position, long form | two words | `row=…, col=…`, `x=62, y=38` |
| A scheme, an aspect ratio | `:` | `sample:photo-wide.svg`, `16:9` |
| A dimension in prose | `×` | a 2×2 grid. An identifier keeps its spelling: `matrix-2x2`. |

Never give a character a second job: `:` is not a range, `/` is not a coordinate pair.

---

## Capital letters

Sentence case, everywhere: titles, headings, buttons, menus, tabs and labels. The rule and its
exceptions live in `design/type-concepts.md` §Case.

## The checklist

Before you send a reply, open an issue, or write a doc:

- [ ] Is the answer in the first sentence?
- [ ] Every PR or session I name to the owner: a clickable link, the PR with its session?
- [ ] Any sentence I could delete without losing information? Delete it.
- [ ] Every claim: who or what does it? Named?
- [ ] Any term of art used before it was defined?
- [ ] Any American spelling I got wrong?
- [ ] Would a junior engineer who joined last week follow this?
- [ ] Any "verified" that names no surface and carries no artifact? (HARD RULE #23)

---

## What is enforced, and what is not

| Surface | Enforcement |
|---|---|
| Commit messages — spelling | **Warned, never blocked.** `tools/check-commit-msg.sh` via the commit-msg hook — the only check that reaches a commit message, and the only warn-only one. (The same script BLOCKS on the `area(scope):` format; that is #13, not spelling.) |
| Tracked repo text — spelling | **Blocked**, over the walk's reach. Two arms of `test/unit/tools/us-english-stem-audit.test.js`, which `npm test` runs in CI's `unit` job on every PR and in the merge queue: one fails on a word whose stem lands in a British family `UK_TO_US` does not list, the other on a listed British form inside a multi-part identifier. Four sibling arms in the same file keep the map and its allowlists from going stale. The repo-wide ratchet is gone; what the walk cannot reach — `engineering/decisions/**`, `changelog.d/**`, lockfiles, the map's own files — is discipline. |
| Chat, issues, PR bodies — spelling | **Discipline.** Nothing can reach them. |
| Studio notice length | **Blocked for literal text.** `checkNoticeCopy` in `tools/check-ownership.js` fails a literal in the first argument of `notify` / `notifyAction` / `notifySticky` / `voiceNotice` whose fixed text is over 60 characters. **Discipline** for the rest: a `${…}` part, text held in a variable or constant, a raiser under another name, and the `description` line. |
| Voice, plain words, concision | **Discipline**, everywhere. |

There is no gate for voice, or for length outside a Studio notice, and there is unlikely to ever be a good
one — nothing in the tree can tell a load-bearing sentence from a plausible
filler one. The test a reviewer can actually apply: **point at a paragraph and
ask what it would cost to delete.** If the answer is "nothing," it should not
have shipped.
