# Workflow — the pre-merge card

## 🚦 Pre-merge card — the evidence, before I decide

The merge gate is the one place a human is required (HARD RULE #7), and for a
long time the ask arrived as a bare *"it's green, may I merge?"* — which puts the
decision on me while the evidence stays in the agent's head. Green CI is not
evidence of much: it confirms only what CI actually exercises (#23), and the
things that most often should have blocked a merge — an unverified surface, a
claim resting on a proxy, a defect knowingly shipped — are exactly the things it
cannot see.

**So every merge ask carries a pre-merge card, fenced like the other two.** No
card, no ask. The ask is the command center's one merge question (`engineering/workflow/merging.md` §Merging): each
option names its PR's card level, and the card itself is on the PR, one per PR,
trimmed hard — the point is comparability, not volume.

**One format, one parser.** `tools/cabina/core/card-format.mjs` lays the card out and reads it
(the merge gate inlines only its base, `card-read.mjs`):
`npm run card` writes with it, and the merge gate (afk), `merge-eligible` and `cc-query` (the
merge question) read with it, so all of them read the same card. Cabina's card script ships a byte
copy, so its cards read the same way.

**And the card goes on the PR, not only in the ask.** Post it as a comment on the
PR; the worker's `card ready #N <sha>` points the command center at it. A card that lives only in a chat
transcript is invisible to anyone who opens the PR — a reviewer, me on a phone, a
future session picking the branch up cold — which leaves the diff exactly where
this section starts: green CI and no evidence. The transcript is not a durable
surface; the PR is. This is HARD RULE #28.

**Read this section, not the summary.** CLAUDE.md's DEFAULT-OP-MODE row lists the
card's fields in one line as an index entry. It is not the spec, and a card built
from it will be missing the parts that do the work — the four-level scale, the
lowest-axis floor rule, the axis attribution and the raise path. That is not
hypothetical: PR #1834 shipped a card with an invented `medium-high` level, three
per-issue confidences instead of one floor, no axis named and no raise path,
written from that one-liner by a session that never opened this section.

### The confidence level is derived, not asserted

Four levels — `low` · `medium` · `high` · `very high` — and the rule that keeps
them honest: **the lowest qualifying axis wins.** Confidence is a chain, so a
change with beautiful tests and one unverified load-bearing claim is `medium`,
not "high with a caveat". Grade the axes first, then read off the floor:

| Axis | Ask |
|---|---|
| **Evidence** | Does every load-bearing claim carry an artifact from the *real* surface, or does one rest on a proxy — a unit test, a synthetic harness, emulation, "CI green"? |
| **Blast radius** | If this is wrong, what breaks, and how far past the diff does it reach? |
| **Reversibility** | How cheaply is it undone — a revert, or something that has escaped (a release, exported bytes, a migration, a published artifact)? |
| **Unknowns** | Does any caveat bear on the *core* claim, as opposed to an adjacent surface? |
| **Independent eyes** | Did the tier the change earned actually run (#25) — checker, trio — or did it self-review? |

- **`very high`** — reversible, contained blast radius, every load-bearing claim
  has a real-surface artifact, no caveat touches the core claim, and the
  verification tier the work earned actually ran.
- **`high`** — the same, but with named caveats that bear only on adjacent
  surfaces, or a real surface that is reachable and simply was not driven.
- **`medium`** — sound as far as it was tested, but a load-bearing claim rests on
  a proxy, **or** the blast radius is real and nothing independent looked, **or**
  a caveat touches the core claim.
- **`low`** — something material is unverified or unverifiable from here, the
  change is expensive to undo, or a known defect ships deliberately. A `low` card
  is not forbidden; it is a card that must say plainly what I am accepting.

**What the nightly bless verifies after merge does not lower Evidence.** A PR renders the
goldens its diff can affect (golden-diff's cap is 40 galleries plus decks), not the whole
corpus. The rest is checked after merge by the nightly bless against the invariants, and held
there if it breaks one (`engineering/decisions/2026-11-16-blessing-invariants-attribution.md`).
So goldens a PR could not render do not lower its Evidence axis, provided its own renders and the
fast checks it can run passed. Do not render the whole corpus to raise a card.

**Every card names the ONE thing that would raise it.** That line is the most
useful in the card. It used to be an offer to the owner (merge anyway, or spend ten more
minutes); since 2026-10-28 the agent spends those minutes first, in the raise loop below,
so by the time the card is posted the line names only what the loop could not reach. If
nothing would raise it, say so; `very high` with no raise-path is a legitimate answer.

**The ceiling: below VERY HIGH, say why it stops there.** After the raise loop, a card below
`very high` can carry a `ceiling` block: `why` it cannot go higher, what it `takes`, and `who` could
do it. Write `who` as exactly `owner`, or `device: <class> [model]` when only a real device can raise
it: the class is one of iPhone, iPad, Android phone, Android tablet, Apple TV or projector, and the
model is numbers and model words (`device: iPhone 15`, `device: iPad Pro`). A Mac or Windows PC is no
such class, since CI runs both; emulation, a headless browser and the sandbox are not devices (#23); anything else is a step a session should take
in the raise loop. The merge question shows the ceiling, so the owner can merge below VERY HIGH
knowing why it stops there (`engineering/workflow/merging.md` §Merging). A `very high` card has no
ceiling.

**Grade the change, not the effort.** A long session with many mutations tested
is not evidence; the artifact is. Inflating a level to look diligent destroys the
only thing the card is for — and the failure mode to watch is the drift where
everything becomes `high` because the work felt thorough.

### The raise loop — the agent raises the card, the owner does not

The `raise it` line used to end the agent's work: name the next step, then ask. So the
owner ran the loop by hand: "what's the level?", "do the thing", "now?". **The loop is
the agent's.** Below `VERY HIGH`, before any merge ask:

1. **Plan the surfaces.** Run `npm run evidence`. It reads the diff and prints every real
   surface the change reaches and the command for each: the Playwright engines
   (Chromium at three widths, the `@parity` touch projects `desktop-touch`, `tablet-touch`
   and `mobile-touch`, then `webkit-phone`, `webkit-tablet`, `gecko`), the
   PR render slice (`test:integration:pr`, which PR CI no longer runs: `engineering/workflow/merging.md` §Merge queue — the
   facts), and, as an `optional` row, a `workflow_dispatch` of the matching macOS /
   Windows / iOS Simulator platform suites. Run every `local` row and dispatch every
   `dispatch` row (none today: the platform suites, the only dispatch, are `optional`).
   "Not installed" is not a stop (#23).
   **The platform suites are dispatch-only and never a card-grade requirement** (owner,
   2026-11-27: off the merge path, nightly paused, because they were too flaky to run
   unattended). The checker does not hold the grade below `VERY HIGH` for a suite that did
   not run, and the loop does not dispatch one to raise the card. A claim about a real
   macOS, Windows or iOS device stays **UNVERIFIED** (#23) unless a dispatched suite went
   green, and the card says so under `left behind`. If you do dispatch one and it needs more
   than one round, use the **warm harness** rather than re-dispatching: it builds once and
   takes `/harness` commands from the PR (`engineering/development/platform-suites.md` §Platform suites).
2. **Get the grade** from the checker (below).
3. **If it is below `VERY HIGH`, do the `raise it` line**: drive the surface, add the
   test, fix the gap. Then grade again.
4. **Stop after two rounds** (owner, 2026-11-29, "plan-gated, tighter caps", answered in the
   command center; it was three, and two for docs-only or test-only, from 2026-11-27) — or earlier when the only thing left is out of your reach:
   a taste call on a visual, the export sign-off, something irreversible, or a surface
   no runner here or in CI can reach. Past 75% of the weekly usage, stop after one round
   (`engineering/workflow/relay.md` §Relay, usage checkpoints). Name which one in `raised`.
   **One checker per card.** Round two continues the same checker (`SendMessage` to it) rather than
   spawning a fresh one: it already holds the diff and the first grade, so the regrade costs a warm
   turn, not a new context.

The card's `raised` row lists the rounds and what stopped them, e.g. `2 rounds: MEDIUM
to HIGH (webkit-phone), HIGH to VERY HIGH (iOS sim)`. `npm run card` refuses `raised:
none` below `VERY HIGH`. Record: `engineering/decisions/2026-10-28-raise-before-ask.md`.

### Who grades — a checker, never the maker

The maker does not set the level. Spawn one `checker` agent (Opus, `effort: medium`
unless the work earned the trio, #25) and give it the diff, the `npm run evidence`
plan, and the artifacts, **not your own grade**. It grades the five axes and returns
the level, `limited by` and `raise it`. Put its answer on the card unchanged and name
it in `graded_by`. `npm run card` refuses a `graded_by` that does not start with `checker`, and a card that names no head sha (7+ hex characters): the merge tools read neither. The grader is not
the maker-checker review (#25): it grades the card from the artifacts and does not
review the code, so it does not satisfy the "Independent eyes" axis on its own. When you disagree
with the grade, raise the change rather than arguing the grade down.

### Plain words — `npm run card` refuses shorthand

The owner reads the card on a phone and decides from it, so a word they have to decode costs a
question (owner, 2026-12-01, "approve all", event `c09dafb9-b84e-4427-bcb0-e80209be3812`).
`npm run card` checks every 🚦 and ❓ card (`tools/plain-words.js`) and refuses to print one with:

- a word from the shared list, `engineering/fleet/plain-words.json`: "baton", "fence", "parked at
  gate", "armed", D3 and the like. Each entry says what to write instead;
- a short code such as Q6 or P5a that the card never explains. Explain it once, as `Q6 (the rename
  sweep)`, and it may appear anywhere on the card;
- a word in capitals that is not on the list's `acronyms`. CI, PR and JSON pass; CLEAN or CC does not.

Paths, commands, shas and PR numbers are names, not words: text in backticks, links and `#N` pass.
The check is a lint, with no agent per card. When a card makes the owner ask what a word means, add
the word to the list in the same PR. Measured on the 23 🚦 and ❓ cards posted from 2026-11-30 20:43 UTC to
2026-12-01: 19 used shorthand the list catches, most often "arm" (5), D5 (3) and unexplained Q and C
codes.

### What the owner is asked — a decision, never a manual check

The owner is asked to **merge or hold**, nothing else. Never ask the owner to try it,
click through it or confirm it works: if a runner here or in CI can reach the surface,
that is the agent's job (#23). The exceptions are:

- **a taste call on a visual**, with the renders (light and dark) on a claude.ai page that a PR
  comment links, so the spot check takes seconds from GitHub on a phone;
- **export bytes**, the Quality Bar's sign-off, shown the same way;
- **a surface nothing can reach** (a physical device's feel, for example), marked
  UNVERIFIED in `not run`.

The first two fill the card's `see:` block: `session` (the session's link) and `renders` (that PR
comment). `npm run card` refuses a look ask without it (`engineering/workflow/communication.md`
§Merges, rule 2).

### Counts add up — on every card

A card that writes a total and its parts in one of two forms has the parts checked
against the total, and `npm run card` refuses a mismatch (`tools/count-check.js`; the
#3572 card wrote 143 unit and 45 integration tests as 162):

- a sum: `143 + 45 = 188`;
- a breakdown: `188 tests: 143 unit, 45 integration`, a number and a noun, a colon, then
  two or more parts, each a whole number and a word.

Counts that overlap are not a breakdown: write them so they read as overlapping, "of
the 162, 45 were integration tests". Fractions (3/3), percentages, times, asides in
parentheses, and a total with a part bigger than itself (it counts something else) are left
alone.

### What the PR leaves behind

The card's `left behind` row lists the `followups.d/` items this PR adds, and the target
is `none`. Each one needs `deferred: large|blocked|off-path — <why>` (`followups.d/README.md`
§Why it was not done now). Small or moderate work on the path, including jank and broken
windows the PR touched, is fixed in the PR, not filed (#18). The checker reads this row
too: a `large` that is really an afternoon's work lowers the grade.

### Growth — what the PR adds, read from git

`npm run card` adds a GROWTH section to every pre-merge card. You never type it: `tools/pr-growth.js`
reads it from git, for HEAD against its merge base with `origin/main` (`--base <ref>` picks another
base, `--no-growth` leaves it out). Each row is lines added, lines removed and files touched, for one
kind: `docs`, `decks`, `code`, `comments`, `style`, `tests`, `config` and `generated`. A kind with
no change is left out. The `code`, `style` and `tests` rows count non-comment lines, and the
`comments` row counts the comment lines across all three, so no line is counted twice and the total
equals `git diff --numstat`. A real parser finds the comments: TypeScript for JS and TS, the
engine's CSS comment reader for CSS. A `//` inside a string is not a comment. Measured: about 50 ms
for a PR of docs and shell (#3313, 14 files), about 250 ms for one that changes JavaScript, since
loading the TypeScript parser costs about 200 ms. Your own git config cannot move the numbers. It replaced a CI size budget (owner's D3, 2026-11-19): the owner reads the numbers at
the merge gate instead of a gate enforcing a number.

### Fence — a record or measuring tool needs the owner's line

`npm run card` also reads the FENCE from git (`tools/lib/fence.js`), even with `--no-growth`. The
fence lists the files a PR may not edit without the owner's explicit line: oracle records, the route
budget, exception files, the measuring tools (`tools/check-*.js`, `tools/regression-gate.mjs`,
`tools/lib/golden-*`), any edit inside a `SANCTIONED_*` list, the theme contract and its two
baselines, and the fence itself (`engineering/decisions/2026-11-16-blessing-invariants-attribution.md`
§7, `engineering/decisions/2026-11-29-check-the-seam.md` §6, T3). When the branch touches one, the
card prints a FENCE section naming each path and is refused until the YAML carries `fence_ask:`, one
line saying what the owner approves (e.g. "approve 165 frozen seam misses as the starting baseline").
The owner answers it with the merge question. No CI check names these paths, by the owner's
decision of 2026-11-30: the card is the check (`engineering/decisions/2026-11-29-check-the-seam.md` §6, T3).

Template:

```
🚦 Pre-merge — #N <title>
reply: merge | hold

BOTTOM LINE
  ask
    squash-merge #N?
  pick
    <MERGE | HOLD>: <one reason>
  confidence
    <LOW | MEDIUM | HIGH |
    VERY HIGH> · limited by:
    <the axis>
  graded by
    <the checker agent; never the
    maker>
  raise it
    <the one thing that moves it
    up, or "nothing outstanding">
  raised
    <the rounds run and what stopped
    them; "none" only at VERY HIGH>

CHANGE
  what
    <what actually lands>
  why
    <the problem it solves>
  how
    <the mechanism, and anything
    a reviewer would find
    surprising>

PROOF
  ran
    <what finished: the artifact,
    the number, the surface>
  read by
    <who looked, on what surface,
    or "nobody yet">
  not run
    <caveats on this decision,
    or "none">

RISK
  if wrong
    <blast radius>
  revert
    <how it is undone>
  left behind
    <followups.d/ items this PR
    adds, or "none">

GROWTH — vs main, from git
  <filled in by npm run card>
```
