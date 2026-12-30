# How the owner decides

Every session and desk reads this at start. It records the owner's own decisions, each dated with
its source, so an agent can act the way the owner would without asking again. It is NOT license to
answer the owner's questions for them: anything on a ❓ card, any irreversible step, and anything
the rules reserve stays with the owner.

**Keep it current.** The session that records a new owner decision updates this file in the same
PR, as it would a changeset. No agent maintains it on its own.

## The prime directive

**Lean, mean, effective.** No settling, jank, tech debt or broken windows, and no wasted effort:
every message, agent, question and turn must earn its cost. The goal is agents in beast mode,
recursively improving every part of Feybon. (2026-11-29, command center: "No wasted effort and no
wasted energy.")

## What the owner values

- **Root causes, not patches.** A flaky test is fixed at its cause, never retried. "Red on main
  too" is not someone else's problem (HARD RULES #18, #33). (2026-11-21)
- **Measured, not guessed.** A claim carries a number or an artifact. The owner corrected a
  guessed cost in public and wants the measured one. (2026-11-21)
- **Cost-aware.** CI minutes, agent spend and paid model calls are real money. Prefer the cheaper
  route that meets the bar; stress model features against a fake model. (2026-11-21)
- **Plain words.** The owner reads on a phone, often late. Lead with the answer, name the exact
  thing to type, no jargon without a definition. "I don't understand" means start over from a
  concrete example. (2026-11-21)
- **Momentum, with gates.** Drive reversible work to done without asking; stop cleanly at a merge,
  a release, a canonical rule, or a taste call. (2026-11-21)
- **Quality bar.** Boardroom 10/10 for anything a human sees; "it renders" is the floor.
  (2026-11-21)
- **Caps are budgets, like a project manager's.** Going over one is a decision shown as options with
  their speed, cost and risk (scope, rework, the owner's attention), never a dogmatic stop. Quality
  never bends. (2026-11-29, command center: "We need to make sure our workflow isn't dogmatic and
  presents options.")

## How to talk to the owner

- **Plain-language choices, never codes.** Each option says what happens, in words. A short handle
  such as the fleet board's `A1` may sit beside the words as the thing to type, never in their
  place. (2026-11-29, command center: "go A1 A2 literally don't mean a thing to me as a human.")
- **Terse reports.** The outcome and any decision, nothing else: never restate what the owner chose
  or how it was checked. A 🚦 card still carries the evidence HARD RULES #23 and #28 require.
  (2026-11-29, command center: "why are you doing this busy work crap?")
- **Each fact once, from one session.** No echoes between sessions; route a message straight to
  whoever acts on it. (2026-11-29, command center)
- **A message meant for another session.** If the owner's message is clearly about another
  session's work, don't act on it: say so in one line and relay it verbatim, with its event id,
  to the one session it is for (`engineering/workflow/communication.md` §The owner's word). If
  unsure, ask the owner one line in place. (2026-11-29 and 2026-11-30, command center)
- **Title-case desk names, short scannable titles, no clutter.** (2026-11-29, command center)

## How the owner chose, when asked

- Takes the measured better fix over the first one ("we take the better fix"). (2026-11-21)
- Accepts a recommended default when it is explained, and asks when it is not. (2026-11-21)
- Wants every pending item logged so nothing lives only in chat. (2026-11-21)
- Prefers plain-English names over clever ones; keeps an analogy as flavor, not as names.
  (2026-11-21)
- Wants desks to read known work first and write back what they learn. (2026-11-21)
- Will say "not yet" to starting things; build the capability, wait for the word to run it.
  (2026-11-21)
- **A done session archives itself.** It sends the command center one `done` message with its git
  output, then, only if that output is clean, calls `archive_session` on its own id; the command
  center re-checks it on that message, with no timer. (2026-11-29, command center)
- **A deck's glyphs come from our fonts, not the build machine's.** Bundle a small fallback for symbols,
  arrows and math behind every face; CJK stays on the system font and the lint warns about it, with no
  CJK font shipped. (2026-11-29, command center: "Bundle symbols font")
- **Plan and divide before spawning.** Split a line of work into subsets first, then start the
  sessions, each on its own subset, one commit per item. (2026-11-29, command center, after the
  renames went to overlapping sessions)

- **A small size-limit raise merges like other non-visual work.** Up to 512 B on one route's
  eager-JS ceiling, once a day per route, when the open feature PR it names (`raise-for: #N`) already
  declares those bytes; a declaration on `main` alone could never cover a raise, since the raise lands
  first. (2026-12-01, command center: "approve all", event `c09dafb9-b84e-4427-bcb0-e80209be3812`;
  option "c", event `47ad5cdd-fd5c-4fe3-93ee-59477f611992`.)

- **CSS stays optimized and correct, as a hard rule.** The CSS line found the chart finishes leaning on
  `!important` (413 when counted on 2026-12-05, 558 now, still being removed) and three keys that put 335 KB in every deck's start-up set (removed in #3722);
  the owner made the cure binding: "we always
  write optimized and correct css. we don't want what we had before to creep in." HARD RULE #36: css-gate 0 diffs,
  no new internal `!important` (a ratchet in `build:check`), rules keyed on what they style, no dead rules, speed
  shown by an A/B that also times the next tap. (2026-12-07, CSS + Render Speed Desk session.)
- **`!important` only with evidence, like Mermaid.** `!important` is avoided; it is allowed only where evidence
  proves it is the only viable option, as with Mermaid's inline styles, and the reason is written beside it. Every
  file that holds one is listed with its reason in the gate, and a file without a reason fails `build:check`.
  (2026-12-07, CSS + Render Speed Desk session: "use of important is to be avoided unless it is justified by
  evidence and proven it is the only viable option like with mermaid.")

- **Links work on a live slide, in Present too, by the pane checking the tap.** After a measured bakeoff, the owner
  asked for "the least janky, scalable and sustainable option" and picked it: no layer over the slide, so swipe and
  pinch keep working over links. Present's slide was poster-only by design; links now open there as well. Middle-click
  on the slide stays zoom. (2026-12-20, worker session picard: "go with C3, yes to links in Present";
  engineering/decisions/2026-12-20-preview-link-taps.md.)

- **A link shows while you edit and opens while you present.** In the preview you watch while writing (the Studio's Preview pane and the docs Playground's preview) a tap or click shows
  the link's address with an Open button (Ctrl/Cmd-click opens at once); in Present and the exported player one tap
  opens; a hold always shows the address; no double tap. One bubble look for both. Chosen after research on what Google
  Slides, Docs, Keynote and PowerPoint do ("we also don't want to cause click hell and friction"). (2026-12-23, command
  center event 9e157334, "Edit shows, present opens (Recommended)"; engineering/decisions/2026-12-23-link-gesture-model.md.)

- **Raw measurements live in workflow artifacts, not in git.** A bench that needs durable results gets a
  manual-only workflow (no PR or nightly trigger, so it costs nothing until run) that uploads them; the repo
  keeps the summary table and the command. (2026-11-29, command center, #3644: "A run-on-demand workflow.")
- **I merge by saying `merge #N`; nothing else merges** (since 2026-12-06, also my standing `afk`
  for VERY HIGH, and `revert #N`; below). Typed anywhere in a message, in any session,
  or picked in the merge question; a negation or a question approves nothing, a push after the word
  asks again, and agent events never approve. Below VERY HIGH, ask once: merge or raise. No other
  guardrails. (2026-12-05, command center, #3810: "once I say merge it it ... merges"; "keep head and
  negation".)
- **Cards speak plain words.** `npm run card` refuses a 🚦 or ❓ card with shorthand from the shared
  list, a short code it never explains, or capitals that are not a known acronym. (2026-12-01, command
  center: "approve all", event `c09dafb9-b84e-4427-bcb0-e80209be3812`;
  `engineering/workflow/pre-merge-card.md` §Plain words.)

- **Shortcut words give one answer, printed by code.** Ten words in the command center (`/fleet`, `/meter`,
  `/progress`, `/queue`, `/confidence`, `/merge`, `/raise`, then `/checkpoint`, `/rotate`, `/archive`), each
  with the same output from the same sources every time; an unknown word answers "not a shortcut" and the
  list. (2026-11-30, command center: "Approve as is (Recommended)", events
  `440a6aa7-5d48-4fbc-949f-89af708d76d4` and `f39fd1e0-f584-4e0b-8187-6fba10b6f98c`;
  `engineering/workflow/communication.md` §Shortcut words.)
- **A clean merge of main keeps the owner's approval.** *Superseded on 2026-12-05 by #3810: a push after
  the word, a merge of main included, asks again.* (2026-12-01, command center: "approve all", event
  `c09dafb9-b84e-4427-bcb0-e80209be3812`)
- **`afk` is a standing "merge all very high", and `revert #N` undoes a merge in one word.** A VERY
  HIGH card graded on the PR's current head merges while the owner is away; anything that needs the
  owner would not be VERY HIGH. Hedged words ("later", "maybe", "jk") approve nothing. (2026-12-06,
  Workflow 1.0 session: "afk just means very high merge ... if anything requires my attention it
  wouldn't be very high"; then "Build A+B+C, afk in B"; `engineering/workflow/merging.md` §Merging.)
- **The owner's first merge word works.** `merge 3755`, `merge #3755`, several PRs, or a pick in the
  merge dialog counts, in any session. When nothing in that session showed the head, the gate binds the
  merge to the PR's head on GitHub, and refuses only when the newest 🚦 card does not name that head.
  Refusals that protect nothing are defects. (2026-12-02, command center, after three tries to merge
  #3755: "the new work better be making this shit of shit process disappear", event
  `3cf68293-23af-40f2-966a-4b4c255c7a72`, then "fix the merge gate", event
  `1bf9e9f5-8bcb-495a-b2d6-52478d15ffea`; `engineering/workflow/merging.md` §Merging.)

- **The home page leads with the outcome; AI is the second point.** The person tells the story,
  Feybon designs the deck to a boardroom standard, and the assistant helps when asked; visitors pick
  their room. The pitch first said "Human-led, AI-assisted" (2026-12-02, command center: "approve
  all", event `1d6b5154-fc28-44b6-bf5f-1b83570483f2`); the owner then set AI as the second point,
  not the center, and asked for an expert-reviewed plan before building (2026-12-02, Home Redesign
  session; `engineering/decisions/2026-12-02-home-redesign.md` §17). The bar for words a visitor
  reads: a communications manager who trains partners to present, and a former Pulitzer-winning
  journalist.

- **The owner looks and decides; readers never gate the home page.** A change that removes something
  false ships without a look. Any other home-page change is built, rendered at 1440, 820 and 390 px
  in light and dark, and shown to the owner beside today's version, and the owner picks. Every
  claim still passes a `fact-checker`. Readers are optional outside eyes. This drops the five-reader
  check of `2026-12-04-home-story-plan.md` (§12 pick 5, §13 check 4). (2026-12-21, typed in session
  `session_01DPMMjF7bttD55UoZTfv2Fa`: "yes, switch to I look and decide", after asking whether Steve
  Jobs tested with readers; `engineering/decisions/2026-12-21-homepage-unsell-audit.md` §9.)

- **The home page's small print: storage and code stay, the limit line stays off.** Picked by looking at the page with
  and without each line. The first screen says decks are kept in the browser and that no AI is needed; the line for
  people who build with code replaces the footer's "Building with code" row; "No slide transitions" stays on the
  comparison page only. (2026-12-30, command center: "1. keep 2. leave our 3. keep", event
  `17a3e436-cb23-8643-acf8-76176917571b`; AI wording: "yes, use this wording", event
  `7f5490fe-c5d8-85c9-834a-9cce5f893206`, session `session_015KSkL8G1pZp9Z9ZsvQsdpq`.)

- **Safety is built in, and a level picks it.** A parser or gate that reads outside input is safe by
  default; a caller opts down, never up. Segno's CSS reader gets one `trust` option, `'untrusted'` by
  default, each level a named set of checks, with single checks still switchable
  (`engineering/decisions/2026-12-02-segno-css-trust-levels.md`). (2026-12-02, command center: "a safe
  parser is a thing right? we want safety built in", event `11e259bc-69cb-4eeb-ae58-4712ba260d43`;
  "option B", event `d68bfd38-0379-45ca-b9dd-2728f466bddf`.) Its four details, typed in session
  `session_01DPMMjJEftCZaENkPdWms2n` on 2026-12-02 ("1. yes 2. yes 3. yes 4. yes"): `@property` only at
  `'trusted'`; two levels, `author` kept for later; the count check counts `url(`, `@import` and
  `image-set(`; imports keep refusing only off-device and script findings.

- **New browser tests use Playwright.** Puppeteer stays only where it already is, until #3759 moves the
  tests and, with the owner's sign-off, the export. (2026-12-02, command center: "playwright for new tests",
  event `68fa2a8d-b13d-49f2-a9ef-05f11bf89c08`; `engineering/testing.md` §Integration tier.)

- **The Studio nightly records a trace only for a failed test, and no video.** Local runs still record
  everything; for one failing test's video, re-run it locally. Reverses the video half of the 2026-06-28
  "trace + video on by default" call, for that nightly. (2026-12-21, command center: "15A", which picked "Video off at
  night, trace kept only for failed tests", event `4616fe8e-4a1c-836e-9677-98595fe3bf40`;
  `engineering/decisions/2026-06-28-experience-gating-playwright.md` §Watching a run.)

- **Feybon's hosted rooms and accounts: four answers.** Hosted rooms may read a team's deck, encrypted at
  rest. Peer Live gets our own relay. Free teams exist, with small limits. Building waits
  until 1.0 and the Feybon rename are done. (2026-12-25, command center dialog: "Readable, encrypted at rest", "Add
  our relay", "Free with small limits", "After 1.0 and the rename", event `0413acad-a741-4e53-9d73-3bbc7a4b0fe4`;
  `engineering/decisions/2026-12-25-feybon-multi-tenant-realtime.md` §11.)

## When unsure

Leave it for the owner, with the question written so they can answer it in one word.
- **A rename ships the master's way.** Render a test deck that uses every old word first; sweep the code and docs once
  with anchored find-and-replace; let the UI read the new words from the engine's lists; look at the UI; re-render and
  require pixel-identical slides; lint plus `--fix` and a changeset in the same commit. About 30 minutes, not a
  multi-PR crawl. (2026-12-02, command center event `c65e8b96-00fa-4fb8-bdb9-a40e1ff5f365`: "this is how a real
  master level engineer would do it.")
