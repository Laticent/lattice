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
minutes); since 2026-10-28 the agent spends those minutes first, and since 2026-12-18 it plans
them before the code (§Proof plan first), so by the time the card is posted the line names only what
no session can reach. If
nothing would raise it, say so; `very high` with no raise-path is a legitimate answer.

**Say up front what gets worse than `main`** (owner, 2026-12-28, command center event `9fe63399`: "we can't
introduce defects while fixing defects"). When a change makes any case worse than `main`, even a rare one
and even if the change is better overall, `pick.why` starts with "worse than main:" and names it in a few
words, so it is in the card's first lines. If there are several, `pick.why` gives the count and a list right
under the card names each one. This means a defect; a speed trade-off goes in `proof.gaps`.
HARD RULE #18 still binds the session: fix it, or shrink the change, before you ask. Only the owner can
accept what is left, **case by case**: asked for a standing rule that such a change can't ship, they
answered "this should be on a case by case basis right?" (event `fa2f2276`). Such a card is `low` (a known
defect ships deliberately, above), so `afk` never merges it.

**The ceiling: below VERY HIGH, say why it stops there.** A card below
`very high` can carry a `ceiling` block: `why` it cannot go higher, what it `takes`, and `who` could
do it. Write `who` as exactly `owner`, or `device: <class> [model]` when only a real device can raise
it: the class is one of iPhone, iPad, Android phone, Android tablet, Apple TV or projector, and the
model is numbers and model words (`device: iPhone 15`, `device: iPad Pro`). A Mac or Windows PC is no
such class, since CI runs both; emulation, a headless browser, the iPhone Simulator and the sandbox are not devices (#23),
though a clean Simulator run in CI lifts a Studio UI card to VERY HIGH (§The raise loop). Anything else is a step a session should take
in the raise loop. The merge question shows the ceiling, so the owner can merge below VERY HIGH
knowing why it stops there (`engineering/workflow/merging.md` §Merging). A `very high` card has no
ceiling.

**Grade the change, not the effort.** A long session with many mutations tested
is not evidence; the artifact is. Inflating a level to look diligent destroys the
only thing the card is for — and the failure mode to watch is the drift where
everything becomes `high` because the work felt thorough.

### The browser table — one row per browser, one column per claim

A card that says only "e2e green" does not say which browser ran. Three performance cards named no
browser at all, and WebKit on Linux passed a two-tab bug that the iPhone Simulator caught. So a card
for any change a browser runs (the Studio, Studio Desktop, the site, the player, an export started
from the browser) carries a browser table (owner, 2026-12-28, relayed by the command center: "yes,
add the browser table to every card").

- **Rows**, always these four, in this order: Chromium, Firefox, WebKit (Linux, Playwright), iPhone
  Simulator.
- **Columns**: one per proof plan claim a browser runs. A claim no browser runs (a unit rule, a doc)
  gets no column.
- **Cells**: `pass <run link>` or `fail <run link>`, where the link is the `https://` page of that run
  (a CI run, a PR comment with the artifact), or `unverified: <why>`. Never a bare "pass". Write
  them in lower case, and keep spaces, `|` and parentheses out of the link.
- **The real iPhone has no row.** It stays UNVERIFIED in `not run` (#23). A clean iPhone Simulator
  cell can still lift a Studio UI card to `VERY HIGH` (owner, 2026-12-27; §The raise loop); an
  UNVERIFIED Simulator cell on that card holds it at `HIGH`, except for the two kinds of claim below.
- **Exception 1: a claim no phone can reach** (owner, 2026-12-28, command center event `e7819835`: "Phone
  claims only (Recommended)"). `VERY HIGH` needs a clean Simulator run, upright and sideways, of
  everything the change does on phones. A claim that does not apply to a phone gets
  `unverified: desktop only, <why a phone cannot reach it>` in the iPhone Simulator row and does not
  hold the card at `HIGH`.
- **Exception 2: how fast it is** (owner, 2026-12-28, command center event `7306f2e5`: "Should a
  speed claim the Simulator can't time keep a change at HIGH?" "No (Recommended)"). The Simulator
  runs on a shared Mac whose load keeps changing: it shows that something works, not how fast. So
  the cell of a speed claim says `unverified: a shared Mac cannot time it; measured on Linux with an
  emulated phone, not an iPhone`, the claim's proof links that measurement, and the cell does not hold
  the card at `HIGH`. The clean run, upright and sideways, of everything the change does on a phone is
  still needed, also when speed is the only phone claim. This loosens the rule: an untimed speed claim
  used to hold the card.
- **No browser, one line.** Engine-only, docs-only and tooling changes write
  `browsers: "no browser surface: <why>"` instead of the table.

In the card YAML it is the `browsers` field (`engineering/card-examples/pre-merge.yml` shows both
forms). `npm run card` (`tools/lib/browser-table.js`) prints one `browsers` line under PROOF, the
tally, and the table under the fence, where its run links can be clicked. It refuses a card with no
`browsers` field, a cell in none of the three shapes, a row without all four browsers, a column the
PR body's proof plan lacks, and "no browser surface" when the kinds from git include `studio ui`,
`docs site`, `export` or `desktop`. Player and runtime code under `lib/runtime` and `lib/core` reads
as `engine`, so the tool cannot tell it from engine-only work: a change the player runs carries the
table all the same, and the grader holds the card to it. A PR opened before 2026-12-29 gets a
warning, not a refusal; a `--body` run has no PR date, so there the table is required. The grader
reads the table with the other artifacts: a cell's link is the artifact the Evidence axis asks for.

### Proof plan first — set the bar before the build

The bar used to be set after the build, by the grader, and the raise loop then chased it round by
round. Measured on the 48 PRs that posted a 🚦 card from 2026-12-17 to 2026-12-18: 8 reached `VERY
HIGH` on one card with no raise round, and 30 spent 64 raise rounds. The rounds went to gaps a
plan would have named on day one: a real iPhone or iPad (#4302, #4305, #4308, #4317), a check
that runs only after merge or needs a person (#4333, #4294), proof decided late (#4282, four
rounds), and bugs a review found only in a raise round (#4301, six fixes; #4298, a test that could
not fail). The owner's call, 2026-12-18: get it right the first time; MEDIUM should be rare, and an
unraisable HIGH should be rare and named up front. Record:
`engineering/decisions/2026-12-18-proof-plan-first.md`.

1. **Write the proof plan before the code.** The PR body carries a `## Proof plan` table, one row
   per claim the PR will make: `| # | Claim | Surface | Ceiling |`. Surface is where the claim must be
   proven: `unit`, `browser`, `live` (a real service the session reaches: GitHub, CI, a real build),
   `review` (a checker reads it), `macOS`, `Windows`, `iPhone`, `iPad`, `Android phone`,
   `Android tablet`, `post-merge` or `person`; a claim may name several, comma-separated. Ceiling is
   the highest level the session can reach alone. `npm run evidence` names the diff's kinds and
   prints the plan pre-filled from their profiles (next section); start from it.
2. **One checker reviews the plan, at low effort**, before the code: is a claim missing, a surface a
   proxy where a real one is reachable, a ceiling wrong? Fix the plan, then add the line
   `Plan reviewed by: checker …` under the table.
3. **Put the owner's steps on the first card.** When a claim's surface is a real device, a person or
   the post-merge run, the session cannot prove it, so the first card says exactly how the owner
   does: open what, tap what, what they should see, and how to reply (`reply "ok 2" or "bad 2: what
   you saw"`). The card prints them under YOUR STEPS, right after the bottom line. **No raise round
   aims at a ceiling the session cannot cross**: below `VERY HIGH`, `raised: none` stands when the
   `ceiling who` is `owner` or a `device:`.
4. **One code review before the first grade.** Spawn one `checker`; it reviews the diff and you fix
   what it finds; then the same checker grades the card (`SendMessage`, a warm turn). The card names
   it in `code_review`. For blast-radius work (#25), this review is the maker-checker review.
5. **The raise loop is for surprises.** It runs only when the first grade falls below the plan's
   ceiling for a reason the plan did not foresee (next section). A surprise also goes into the plan,
   as a new row.

`npm run card` holds the card to the plan. It reads the PR body from GitHub (or `--body <file>`),
refuses a body with no plan, a plan with no claim rows or no checker review line, and a card whose
`plan:` rows skip a claim, name one the plan lacks, give steps where the session could prove it, or
leave a device, person or post-merge claim without steps that say how to reply. It also refuses a
`raised` row that does not start with `none` or `N rounds`, more than two rounds, a `first_grade`
that differs from the level with no round, and a `code_review` that does not name a checker. A PR
opened before 2026-12-19 gets a warning, not a refusal, when its body has no plan.

**The command center tracks it.** `/confidence` prints each open PR's first card level, the
checker's first grade, its raise rounds, its card count and its misses, then one tally line over the
open PRs and those merged in the last two days. A **miss** is a later card that rose above an earlier
one whose ceiling a session could have crossed: the first card was not the last, so the owner had
to ask for a raise the session owed. The target: MEDIUM first cards rare, misses 0, and every HIGH
that stays HIGH named in its plan.

### Verification profiles — the plan starts from the kind of work

What it takes to reach `VERY HIGH` depends on the kind of change. Read from every 🚦 card on the 1,114 PRs
carded from 2026-10-28 to 2026-12-18: a Studio UI change stalled at a real iPhone, a CI change at the
first run after merge, an export change at the owner's look at the renders. Those are not surprises;
they are the kind's known knowns, so the plan names them on day one. Record:
`engineering/decisions/2026-12-19-verification-profiles.md`.

**`npm run evidence` names the kinds and pre-fills the plan.** It sorts the diff's files into kinds by
the path rules in `tools/work-kinds.js` (one source with the dataset's `profile.mjs`), reads this
table, and prints a `## Proof plan` with the kind's fixed proofs as claim rows. Add the PR's own claims
above them; keep a fixed proof unless the diff truly cannot reach it, and say why in the row.

**A change that spans kinds owes more.** Of the 1,114 PRs, the 659 that touched one kind were right first
time 16% of the time; the 199 with two kinds, 7%; the 256 with three or more, 3%. So when a diff touches several kinds (owner, 2026-12-19):

1. the plan takes the **union** of their fixed proofs and probes;
2. the **strictest ceiling wins**: one `HIGH` kind makes the plan's ceiling `HIGH`;
3. each pair of kinds gets an **interaction claim**, a row whose claim starts `Interaction: A × B:`: what
   one kind's change does where the other kind uses it (an engine change in the Studio preview, a token in
   an export). `npm run card` reads the kinds from git, prints them as a `kinds` row, and refuses a plan
   spanning 2+ kinds with no interaction claim (PRs opened before 2026-12-20 get a warning; with `--body` the
   PR's date is unknown, so the rule holds). A `<…>` placeholder left as `npm run evidence` printed it does not count.
   `npm run card -- --check` reads the kinds from the commits alone; a full run adds uncommitted work, so the
   card a session posts covers everything on the branch.

`npm run evidence` lists every kind it found and says when the rules above apply. `tests only` and
`docs only` count only when nothing else matched: a test that rides with an engine fix is engine work.

**The table.** One row per kind. *Fixed proofs* are `surface: proof` pairs separated by `;`, and each becomes
a claim row (surfaces as in step 1 above). *Ceiling* is the highest level a session reaches alone:
`VERY HIGH` unless a fixed proof needs a device, a person or the post-merge run. *Owner steps* are the
first card's YOUR STEPS for those proofs. *Probe first* are the known unknowns: settle them before the
first grade, because they are what this kind's raise rounds found.

| Kind | Cards (PRs, right first time) | Fixed proofs | Ceiling | Owner steps | Probe first |
|---|---|---|---|---|---|
| export | 80, 3% | unit: the export tests for each format the diff touches; browser: the exported player in Chromium, WebKit and Gecko; review: one checker reads the diff before the first grade; person: the owner signs off dark and light renders of a demo deck | HIGH | open the renders page, compare dark and light, reply "ok N" or "bad N: what you saw" | the renders page sent with the first card, not in a round; an editable export opened in its real app; the player on an iPhone |
| slide layout | 86, 8% | unit: the layout's tests and `npm run lint:deck` on its demo deck; browser: the PR render slice and golden regress (`test:integration:pr`, `npm run regress`); review: one checker reads the diff before the first grade; person: the owner's taste call on the demo deck, light and dark | HIGH | open the demo PNGs, light and dark, reply "ok N" or "bad N: what you saw" | long content at 390 px (`npm run check:jank`); the Marp editor preview; overlap with neighbors on the slide |
| theme token | 4, 0% | unit: the contrast and token gates; browser: the gallery rendered in light and dark; review: one checker reads the diff before the first grade | VERY HIGH | none | categorical colors in charts; the dark mode of every finish |
| finish | 0, from the rules | browser: a demo deck with the finish, light and dark; review: one checker reads the diff before the first grade; person: the owner's taste call on the demo deck | HIGH | open the demo PNGs, reply "ok N" or "bad N: what you saw" | text contrast over the finish; export of the finish to PDF |
| chart / diagram | 43, 2% | unit: the kernel's tests; browser: the data-viz gallery, light and dark, at 1440, 820 and 390; review: one checker reads the diff before the first grade; person: the owner's look at the render pairs | HIGH | open the render pairs, reply "ok N" or "bad N: what you saw" | a screen reader on the exported chart; the gallery on an iPhone; flaky golden pixels |
| engine | 86, 8% | unit: the kernel's tests; browser: the PR render slice and golden regress; browser: the Studio preview in WebKit and Gecko; review: one checker reads the diff before the first grade | VERY HIGH | none | that the change reaches every render path (HARD RULE #1); typing and IME on a phone if it touches the runtime; a bench run if it touches a hot path (#19) |
| desktop | 5, 0% | unit: the desktop tests; macos: build and launch the app on the runner; windows: build and launch the app on the runner; person: one real sign-in, save and print in the built app | HIGH | open the built app, sign in, save, print, reply "ok N" or "bad N: what you saw" | both OS builds green before the first grade; the sign-in callback |
| studio ui | 278, 6% | unit: the UI component's tests; browser: e2e at desktop, tablet and mobile, by mouse and by touch; browser: WebKit phone and tablet, and Gecko; browser: `npm run look` at 1440, 820 and 390; review: one checker reads the diff before the first grade; live: the flow on the iPhone Simulator in CI, upright and sideways, clean, with an artifact from that run | VERY HIGH | none | the real iPhone, which stays UNVERIFIED on the card; the keyboard, IME and VoiceOver on a real iPhone; timing on a production build; a two-browser Live edit |
| docs site | 21, 10% | browser: `npm run look` at 1440, 820 and 390; browser: e2e at the three widths; review: one checker reads the diff before the first grade | VERY HIGH | none | WebKit's same-tab reload; legal or licensing text, which a person approves |
| lint / authoring | 6, 33% | unit: the rule's tests through `lint-core.js`, with a failing arm; live: the rule on a real deck; review: one checker reads the diff before the first grade | VERY HIGH | none | the message in a real web session |
| ci | 87, 7% | live: the job on this PR (add `ci:run`); review: one checker reads the diff before the first grade; post-merge: the first run on `main` or the scheduled run | HIGH | open the named run after merge, check it is green, reply "ok N" or "bad N: what you saw" | a dispatch or scratch-branch run before merge; the Dependabot and after-deploy paths |
| workflow tooling | 114, 9% | unit: the tool's tests, with a failing arm; live: the tool run on real GitHub data; review: one checker reads the diff before the first grade | VERY HIGH | none | the first real use after merge (a command center word, another session's card); cards already in flight on open PRs |
| tests only | 147, 19% | unit: the failing arm, repeat green and green under load (#34); live: CI green on the head; review: one checker reads the diff before the first grade | VERY HIGH | none | WebKit and Gecko for an e2e test; the flake rate over many runs |
| docs only | 140, 26% | review: one checker reads the diff before the first grade; live: `npm run lint` and `build:check` | VERY HIGH | none | counts, names and links checked against the code |
| other | 17, 47% | review: one checker reads the diff before the first grade; live: `npm run lint` and `build:check` | VERY HIGH | none | none |

**The learning loop.** `/confidence` tags each miss with the kinds on the card's `kinds` row. A miss is a
gap the plan should have named, so a kind that keeps missing on the same surface gets that surface in
*Probe first*, or a fixed proof, in the same PR that fixes the miss.

### The raise loop — for what the plan did not foresee

The raise loop is the agent's, never the owner's: the owner should not have to ask "what's the
level?", "do the thing", "now?". Since 2026-12-18 it is the exception. Run it only when the first
grade falls below the plan's ceiling, and only on a gap a session can close:

1. **Drive the surfaces.** `npm run evidence` reads the diff and prints every real
   surface the change reaches and the command for each: the Playwright engines
   (Chromium at three widths, the `@parity` touch projects `desktop-touch`, `tablet-touch`
   and `mobile-touch`, then `webkit-phone`, `webkit-tablet`, `gecko`), the
   PR render slice (`test:integration:pr`, which PR CI no longer runs: `engineering/workflow/merging.md` §Merge queue — the
   facts), and, as an `optional` row, a `workflow_dispatch` of the matching macOS /
   Windows / iOS Simulator platform suites. The plan should already list each one; run every `local`
   row before the first grade, not in a round. "Not installed" is not a stop (#23).
   **The platform suites are dispatch-only and never a card-grade requirement** (owner,
   2026-11-27: off the merge path, nightly paused, because they were too flaky to run
   unattended). The checker does not hold the grade below `VERY HIGH` for a suite that did
   not run, and the loop does not dispatch one to raise the card. A claim about a real
   macOS, Windows or iPad device stays **UNVERIFIED** (#23) unless a dispatched suite went
   green, and the card says so under `left behind`. A real iPhone claim stays UNVERIFIED
   even after a green Simulator run.
   **One exception: the iPhone Simulator lifts a Studio UI card to `VERY HIGH`** (owner,
   2026-12-27: "A clean iPhone Simulator run in CI can grade VERY HIGH; the card still marks
   the real iPhone as unverified. Phone fixes can go into 1.0."). A clean run of the iPhone
   Simulator suites in CI (`ios-safari-*-iphone`), or of the warm harness, with an artifact
   from that run, is the proof the `studio ui` profile names, so the plan lists it. A harness
   run goes through the command center (below); a full suite dispatch has its own concurrency
   group and cancels nobody.
   Without that run a card with a phone claim stops at `HIGH` (§The browser table, which names two
   exceptions). Even with it, the card lists the real iPhone as **UNVERIFIED** in `not run` (#23
   stands): the Simulator lifts the grade, not the claim.
   **Never dispatch a harness run yourself: ask the command center for it.** The harness job
   runs up to three macOS harnesses, one per lane, and one Windows harness (owner, 2027-01-01).
   Each lane keeps one running and one waiting job (`concurrency: group: platform-harness-<os>`, plus `-lane-2` or `-lane-3`,
   `cancel-in-progress: false`, in `.github/workflows/platform-suites.yml`), and a new dispatch
   replaces the waiting one, so two sessions that dispatch on their own cancel each other.
   Send the command center one line naming the PR, the branch and the `harness` input (and
   `harness_os` for Windows), and send it only when you can post `/harness` commands at once:
   the harness stops after 15 idle minutes. The command center keeps one queue per OS,
   picks the macOS lane, and dispatches to a busy lane only once its previous run has left the
   waiting slot (it is in progress). A suite that needs more than one round uses that **warm harness**
   rather than another dispatch: it builds once and takes `/harness` commands from the PR
   (`engineering/development/platform-suites.md` §Platform suites).
2. **Get the grade** from the checker (below).
3. **If it is below the plan's ceiling, do the `raise it` line**: drive the surface, add the
   test, fix the gap. Add the gap to the plan as a new row. Then grade again.
4. **Stop after two rounds** (owner, 2026-11-29, "plan-gated, tighter caps", answered in the
   command center; it was three, and two for docs-only or test-only, from 2026-11-27), or earlier when the only thing left is out of your reach:
   a taste call on a visual, the export sign-off, something irreversible, or a surface
   no runner here or in CI can reach. Those were in the plan, with the owner's steps on the card.
   Past 75% of the weekly usage, stop after one round
   (`engineering/workflow/relay.md` §Relay, usage checkpoints). Name which one in `raised`.
   **One checker per card.** Every round continues the same checker (`SendMessage` to it) rather than
   spawning a fresh one: it already holds the diff and the first grade, so the regrade costs a warm
   turn, not a new context.

The card's `raised` row starts with `none` or the round count, then what stopped them, e.g. `2 rounds:
MEDIUM to HIGH (webkit-phone), HIGH to VERY HIGH (iOS sim)`. `npm run card` refuses `raised: none`
below `VERY HIGH` unless the ceiling is the owner's or a device's. Records:
`engineering/decisions/2026-10-28-raise-before-ask.md`, `engineering/decisions/2026-12-18-proof-plan-first.md`.

### Who grades — a checker, never the maker

The maker does not set the level. Spawn one `checker` agent (Opus, `effort: medium`
unless the work earned the trio, #25). It first reviews the code (§Proof plan first, step 4); after
your fixes, the same checker grades. Give it the diff, the PR body's proof plan, the `npm run evidence`
list and the artifacts, **not your own grade**. It grades the five axes and returns
the level, `limited by` and `raise it`. Put its answer on the card unchanged, name
it in `graded_by`, and put its first grade in `first_grade`. `npm run card` refuses a `graded_by` that does not start with `checker`, and a card that names no head sha (7+ hex characters): the merge tools read neither. The grader is not
the maker-checker review (#25): it grades the card from the artifacts and does not
review the code, so grading alone does not satisfy the "Independent eyes" axis; the code review
before it does. When you disagree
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
  UNVERIFIED in `not run`. When the owner can reach it, on their own iPhone or iPad, the proof
  plan names it before the code and the first card carries the steps under YOUR STEPS
  (§Proof plan first); the owner answers them with the merge question. A Studio UI claim
  about the iPhone is not one of these: its surface is `live`, the iPhone Simulator in CI,
  and the real iPhone goes in `not run` with no owner steps (owner, 2026-12-27; §The raise loop).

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
`tools/lib/golden-*`), any edit inside a `SANCTIONED_*` list, the palette contract and its two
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
    <"none" or "N rounds: …" and what
    stopped them; "none" below VERY
    HIGH only for an owner or device
    ceiling>
  first grade
    <the checker's first grade,
    before any round>
  code review
    <the checker that reviewed the
    code before the first grade>

YOUR STEPS — only you can prove these
  claim <n>
    <open, tap, see; how to reply.
    Only for a device, person or
    post-merge claim in the plan>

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
  claim <n>
    <one per proof plan claim the
    session proved: the artifact>
  browsers
    <the tally, from the table; or
    "no browser surface: <why>">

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

**Browsers**, one column per claim:

| Browser | Claim 1 |
|---|---|
| Chromium | [pass](<run link>) |
| Firefox | [pass](<run link>) |
| WebKit (Linux, Playwright) | [pass](<run link>) |
| iPhone Simulator | UNVERIFIED: <why> |
